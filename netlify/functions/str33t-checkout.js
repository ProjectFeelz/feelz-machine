/**
 * netlify/functions/str33t-checkout.js
 *
 * Checkout for STR33T (thestr33t.com), through this site's Paystack account.
 * thestr33t.com reaches it at /api/checkout, which its netlify.toml proxies here.
 *
 * One payment for the whole bag. Paystack splits it as it settles:
 *   each brand gets its pieces less STR33T's fee, straight into its own bank (a subaccount);
 *   STR33T's fee, the delivery charge and STR33T's own pieces stay on the main account.
 * Who carries Paystack's card fee is the card_fee_bearer setting (all-proportional: everyone
 * carries it in proportion to what they receive).
 *
 * Nothing about money comes from the browser: prices, brands, bank accounts, the fee and the
 * delivery charge are all read from the database. The browser only says which pieces, which
 * sizes, how many, and where to send them.
 *
 * Actions (POST JSON):
 *   quote   { items, courier }                    what it costs, and anything that cannot be bought
 *   pay     { items, courier, email, shipTo }      writes the order, starts Paystack, returns the link
 *   status  { reference }                          pending / paid, and what was in the order
 *
 * The order is only marked paid by paystack-webhook.js (netlify/lib/str33tOrders.js).
 */

const crypto = require('crypto');
const { str33tAdmin, PREFIX } = require('../lib/str33tOrders');

const PAYSTACK_BASE = 'https://api.paystack.co';
const SECRET = process.env.PAYSTACK_SECRET_KEY;
const ALLOW_TEST = process.env.PAYSTACK_ALLOW_TEST === 'true';
const IS_LIVE = String(SECRET || '').startsWith('sk_live_') || ALLOW_TEST;
const SHOP = 'https://thestr33t.com';
const COURIERS = { pudo: 'Pudo locker', courier_guy: 'The Courier Guy' };

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});
const cents = zar => Math.round(Number(zar) * 100);
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

async function settings(db) {
  const { data, error } = await db.from('settings').select('key, value')
  if (error) throw error
  const s = Object.fromEntries((data || []).map(r => [r.key, r.value]))
  return {
    feePct: Math.max(0, Math.min(50, Number(s.fee_pct) || 0)),
    bearer: ['all', 'all-proportional', 'account'].includes(s.card_fee_bearer) ? s.card_fee_bearer : 'all-proportional',
    delivery: s.delivery_zar || {},
    houseBrandId: s.house_brand_id || null,
  }
}

// Work out the bag from the database. Returns { lines, brands, problems }.
async function priceBag(db, items, cfg) {
  if (!Array.isArray(items) || !items.length || items.length > 30) return { problems: ['Your bag is empty.'] }
  const want = []
  for (const it of items) {
    const id = clean(it && it.id, 40), size = clean(it && it.size, 20), qty = Math.floor(Number(it && it.qty))
    if (!/^[0-9a-f-]{36}$/.test(id) || !size || !(qty >= 1 && qty <= 10)) return { problems: ['Something in your bag is not right. Remove it and add it again.'] }
    want.push({ id, size, qty })
  }
  const ids = [...new Set(want.map(w => w.id))]
  const { data: products, error } = await db.from('products')
    .select('id, name, price_zar, sizes, live, brand_id, brands(id, name, status)').in('id', ids)
  if (error) throw error
  const { data: stock } = await db.from('stock').select('product_id, size, qty').in('product_id', ids)
  const { data: payouts } = await db.from('brand_payouts').select('brand_id, subaccount_code')
  const left = new Map((stock || []).map(s => [s.product_id + '|' + s.size, s.qty]))
  const paidTo = new Map((payouts || []).map(p => [p.brand_id, p.subaccount_code]))
  const byId = new Map((products || []).map(p => [p.id, p]))

  const problems = [], lines = [], brands = new Map()
  for (const w of want) {
    const p = byId.get(w.id)
    if (!p || !p.live || !p.brands || p.brands.status !== 'verified') { problems.push('A piece in your bag is no longer on sale.'); continue }
    if (!(Number(p.price_zar) > 0)) { problems.push(`${p.name} has no price yet.`); continue }
    if (!(p.sizes || []).includes(w.size)) { problems.push(`${p.name} does not come in ${w.size}.`); continue }
    const k = p.id + '|' + w.size, have = left.get(k) || 0
    if (have < w.qty) { problems.push(have ? `Only ${have} of ${p.name} (${w.size}) left.` : `${p.name} (${w.size}) is sold out.`); continue }
    left.set(k, have - w.qty)
    const house = p.brand_id === cfg.houseBrandId
    const sub = house ? null : paidTo.get(p.brand_id)
    if (!house && !sub) { problems.push(`${p.brands.name} cannot take payments yet.`); continue }
    lines.push({ product_id: p.id, name: p.name, size: w.size, qty: w.qty, price_zar: Number(p.price_zar), brand_id: p.brand_id })
    const b = brands.get(p.brand_id) || { brand_id: p.brand_id, name: p.brands.name, house, subaccount_code: sub, subtotal: 0 }
    b.subtotal += cents(p.price_zar) * w.qty
    brands.set(p.brand_id, b)
  }
  // STR33T's fee on each brand's part (none on STR33T's own pieces)
  for (const b of brands.values()) {
    b.fee = b.house ? 0 : Math.round(b.subtotal * cfg.feePct / 100)
    b.payout = b.house ? 0 : b.subtotal - b.fee
  }
  return { lines, brands: [...brands.values()], problems }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' })
  let b
  try { b = JSON.parse(event.body || '{}') } catch { return json(400, { error: 'invalid_body' }) }
  const action = String(b.action || '')
  const db = str33tAdmin()

  if (action === 'status') {
    const reference = String(b.reference || '')
    if (!/^st3_[0-9a-f]{18}$/.test(reference)) return json(400, { error: 'bad_reference' })
    const { data: o } = await db.from('orders')
      .select('id, status, total_zar, delivery_zar, courier, paid_at, brand_orders(subtotal_zar, status, tracking_no, brands(name), order_items(name, size, qty, price_zar))')
      .eq('paystack_ref', reference).maybeSingle()
    if (!o) return json(200, { status: 'unknown' })
    return json(200, {
      status: o.status, total: Number(o.total_zar), delivery: Number(o.delivery_zar), courier: COURIERS[o.courier] || null,
      parts: (o.brand_orders || []).map(x => ({ brand: x.brands && x.brands.name, status: x.status, tracking: x.tracking_no, items: x.order_items })),
    })
  }

  if (action !== 'quote' && action !== 'pay') return json(400, { error: 'unknown_action' })

  let cfg
  try { cfg = await settings(db) } catch (e) {
    console.error('[str33t-checkout] settings read failed:', e.message)
    return json(500, { error: 'lookup_failed' })
  }
  const courier = String(b.courier || 'pudo')
  if (!COURIERS[courier] || !(Number(cfg.delivery[courier]) >= 0)) return json(400, { error: 'bad_courier', message: 'Choose Pudo or The Courier Guy.' })
  const deliveryMinor = cents(cfg.delivery[courier])

  let bag
  try { bag = await priceBag(db, b.items, cfg) } catch (e) {
    console.error('[str33t-checkout] bag lookup failed:', e.message)
    return json(500, { error: 'lookup_failed' })
  }
  const subtotal = bag.brands ? bag.brands.reduce((n, x) => n + x.subtotal, 0) : 0
  const total = subtotal + deliveryMinor
  const live = Boolean(SECRET) && IS_LIVE

  if (action === 'quote') {
    return json(200, {
      ok: !bag.problems.length && subtotal > 0 && live,
      live, problems: bag.problems, subtotal: subtotal / 100, delivery: deliveryMinor / 100, total: total / 100,
      couriers: Object.fromEntries(Object.keys(COURIERS).map(k => [k, { name: COURIERS[k], zar: Number(cfg.delivery[k]) }])),
    })
  }

  // ── pay ──
  if (!live) return json(503, { error: 'paystack_not_live', message: 'Checkout opens soon.' })
  if (bag.problems.length) return json(409, { error: 'bag_changed', problems: bag.problems })
  if (!(subtotal > 0)) return json(400, { error: 'empty' })

  const email = clean(b.email, 120).toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: 'email_required', message: 'Enter your email for the receipt and tracking.' })
  const s = b.shipTo || {}
  const shipTo = {
    name: clean(s.name, 80), phone: clean(s.phone, 20), street: clean(s.street, 120), suburb: clean(s.suburb, 80),
    city: clean(s.city, 80), code: clean(s.code, 10), province: clean(s.province, 40), note: clean(s.note, 200),
  }
  if (shipTo.name.length < 2 || !/^[+0-9 ()-]{9,20}$/.test(shipTo.phone)) return json(400, { error: 'ship_to', message: 'Enter your name and a phone number for the courier.' })
  if (!shipTo.street || !shipTo.city || !/^\d{4}$/.test(shipTo.code)) return json(400, { error: 'ship_to', message: 'Enter your street, city and 4 digit postal code.' })

  // Signed in shoppers see the order on their account; signed out shoppers can still pay
  let shopperId = null
  const token = (event.headers.authorization || '').replace('Bearer ', '').trim()
  if (token) { try { const { data } = await db.auth.getUser(token); if (data && data.user) shopperId = data.user.id } catch {} }

  const reference = PREFIX + crypto.randomBytes(9).toString('hex')

  // The order goes in first, so the webhook always finds what it was for
  const { data: order, error: oErr } = await db.from('orders').insert({
    shopper_id: shopperId, email, ship_to: shipTo, courier, delivery_zar: deliveryMinor / 100,
    total_zar: total / 100, paystack_ref: reference, status: 'pending',
  }).select('id').single()
  if (oErr) {
    console.error('[str33t-checkout] order insert failed:', oErr.code, oErr.message)
    return json(500, { error: 'could_not_start', message: 'Checkout could not start. Nothing was charged. Try again.' })
  }
  for (const x of bag.brands) {
    const { data: bo, error: bErr } = await db.from('brand_orders').insert({
      order_id: order.id, brand_id: x.brand_id, subtotal_zar: x.subtotal / 100, fee_zar: x.fee / 100,
      payout_zar: x.house ? null : x.payout / 100, subaccount_code: x.subaccount_code,
    }).select('id').single()
    const items = bErr ? [] : bag.lines.filter(l => l.brand_id === x.brand_id)
      .map(l => ({ brand_order_id: bo.id, product_id: l.product_id, name: l.name, size: l.size, qty: l.qty, price_zar: l.price_zar }))
    const iErr = bErr || (await db.from('order_items').insert(items)).error
    if (iErr) {
      console.error('[str33t-checkout] order lines failed:', iErr.code, iErr.message, reference)
      await db.from('orders').update({ status: 'cancelled' }).eq('id', order.id)
      return json(500, { error: 'could_not_start', message: 'Checkout could not start. Nothing was charged. Try again.' })
    }
  }

  const subs = bag.brands.filter(x => !x.house)
  const payload = {
    email, amount: total, currency: 'ZAR', reference,
    callback_url: `${SHOP}/order?ref=${reference}`,
    metadata: { shop: 'str33t', order_id: order.id, brands: bag.brands.map(x => x.name).join(', ') },
  }
  if (subs.length) {
    payload.split = {
      type: 'flat', bearer_type: cfg.bearer, currency: 'ZAR',
      subaccounts: subs.map(x => ({ subaccount: x.subaccount_code, share: x.payout })),
    }
  }

  let res, body
  try {
    res = await fetch(PAYSTACK_BASE + '/transaction/initialize', {
      method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    })
    body = await res.json().catch(() => null)
  } catch (e) { body = null }
  if (!res || !res.ok || !body || body.status !== true || !body.data || !body.data.authorization_url) {
    console.error('[str33t-checkout] Paystack initialize refused:', res && res.status, body && body.message, reference)
    await db.from('orders').update({ status: 'cancelled' }).eq('id', order.id)
    return json(502, { error: 'paystack_refused', message: 'Paystack could not start the payment. Nothing was charged. Try again.' })
  }
  return json(200, { ok: true, url: body.data.authorization_url, reference })
}
