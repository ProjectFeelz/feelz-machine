/**
 * netlify/functions/gill-credits.js
 *
 * GHOST-HOUSE: buy a pack of game credits with real money.
 *   Rand (South Africa): Paystack checkout, the same Paystack account the rest of the site uses.
 *   Dollars (everywhere else): PayPal checkout.
 *
 * POST body: { token, action, ... }
 *   action "packs"           -> the packs on sale, with both prices
 *   action "paystack"        { pack }        -> { url, reference }   open url to pay in rand
 *   action "paypal"          { pack }        -> { url, reference }   open url to pay with PayPal
 *   action "paypal_capture"  { reference, order } -> { status, credits, balance }   after PayPal sends the player back
 *   action "status"          { reference }   -> { status, credits, balance }   after Paystack sends the player back
 *
 * Credits are added by netlify/lib/gillCredits.js only after the provider confirms the payment.
 * Prices are read from the gill_credit_packs table, never from the browser.
 */

const { createClient } = require('@supabase/supabase-js');
const paypalEnv = require('../lib/paypal-env');
const gc = require('../lib/gillCredits');

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SITE = process.env.URL || 'https://www.feelzmachine.com';
const GAME = `${SITE}/gill/`;

const PAYSTACK_BASE = 'https://api.paystack.co';
const PS_SECRET = process.env.PAYSTACK_SECRET_KEY;
const ALLOW_TEST = process.env.PAYSTACK_ALLOW_TEST === 'true';
const PAYSTACK_IS_LIVE = String(PS_SECRET || '').startsWith('sk_live_') || ALLOW_TEST;
const PP_BASE = 'https://' + paypalEnv.hostApiM;

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

async function packs() {
  const { data, error } = await admin.from('gill_credit_packs')
    .select('id, name, credits, zar_cents, usd_cents, sort').eq('active', true).order('sort');
  if (error) throw new Error(error.message);
  return data || [];
}

async function balance(userId) {
  const { data } = await admin.from('game_players').select('credits').eq('user_id', userId).maybeSingle();
  return data ? data.credits : null;
}

async function ppToken() {
  const creds = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${PP_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${creds}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  const body = await res.json().catch(() => null);
  if (!body || !body.access_token) throw new Error('paypal_auth_failed');
  return body.access_token;
}

async function pp(method, path, body, token) {
  const res = await fetch(`${PP_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => null);
  return { http: res.status, body: out };
}

// The amount PayPal says it captured, in cents, and its currency.
function ppCaptured(order) {
  const units = (order && order.purchase_units) || [];
  for (const u of units) {
    const caps = (u.payments && u.payments.captures) || [];
    for (const c of caps) {
      if (c.status === 'COMPLETED' && c.amount) {
        return { cents: Math.round(Number(c.amount.value) * 100), currency: c.amount.currency_code, id: c.id };
      }
    }
  }
  return null;
}

async function ownOrder(reference, userId) {
  const { data } = await admin.from('gill_credit_orders').select('*').eq('reference', reference).maybeSingle();
  return data && data.user_id === userId ? data : null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'bad_json' }); }
  const { token, action } = body;

  if (action === 'packs') {
    try { return json(200, { packs: await packs(), rand: !!PS_SECRET && PAYSTACK_IS_LIVE, paypal: !!process.env.PAYPAL_CLIENT_ID }); }
    catch (e) { return json(500, { error: 'packs_failed' }); }
  }

  if (!token) return json(401, { error: 'sign_in', message: 'Sign in with your Feelz Machine account first.' });
  const { data: { user } = {} } = await admin.auth.getUser(token).catch(() => ({ data: {} }));
  if (!user) return json(401, { error: 'sign_in', message: 'Sign in with your Feelz Machine account first.' });

  // ── Start a rand payment through Paystack ──────────────────────────────────
  if (action === 'paystack') {
    if (!PS_SECRET || !PAYSTACK_IS_LIVE) return json(503, { error: 'not_ready', message: 'Paying in rand is not switched on yet.' });
    if (!user.email) return json(400, { error: 'no_email', message: 'Your account needs an email address to pay.' });
    const pack = (await packs()).find(p => p.id === body.pack);
    if (!pack) return json(400, { error: 'no_pack' });
    const reference = gc.newReference(gc.PAYSTACK_PREFIX);
    const { error: insErr } = await admin.from('gill_credit_orders').insert({
      reference, user_id: user.id, pack_id: pack.id, provider: 'paystack',
      amount_minor: pack.zar_cents, currency: 'ZAR', credits: pack.credits,
    });
    if (insErr) { console.error('[gill-credits] order insert failed', insErr.message); return json(500, { error: 'order_failed' }); }
    const res = await fetch(`${PAYSTACK_BASE}/transaction/initialize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${PS_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        amount: pack.zar_cents,
        currency: 'ZAR',
        reference,
        callback_url: `${GAME}?credits=${encodeURIComponent(reference)}`,
        metadata: { item_kind: 'gill_credits', pack: pack.id, credits: pack.credits },
      }),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => null) : null;
    if (!out || out.status !== true || !out.data) {
      await admin.from('gill_credit_orders').update({ status: 'abandoned', settled_at: new Date().toISOString() }).eq('reference', reference);
      console.error('[gill-credits] paystack initialize refused', out && out.message);
      return json(502, { error: 'paystack_rejected', message: (out && out.message) || 'Paystack did not answer.' });
    }
    return json(200, { url: out.data.authorization_url, reference });
  }

  // ── Start a dollar payment through PayPal ──────────────────────────────────
  if (action === 'paypal') {
    if (!process.env.PAYPAL_CLIENT_ID) return json(503, { error: 'not_ready', message: 'PayPal is not switched on yet.' });
    const pack = (await packs()).find(p => p.id === body.pack);
    if (!pack) return json(400, { error: 'no_pack' });
    const reference = gc.newReference(gc.PAYPAL_PREFIX);
    const { error: insErr } = await admin.from('gill_credit_orders').insert({
      reference, user_id: user.id, pack_id: pack.id, provider: 'paypal',
      amount_minor: pack.usd_cents, currency: 'USD', credits: pack.credits,
    });
    if (insErr) { console.error('[gill-credits] order insert failed', insErr.message); return json(500, { error: 'order_failed' }); }
    try {
      const t = await ppToken();
      const r = await pp('POST', '/v2/checkout/orders', {
        intent: 'CAPTURE',
        purchase_units: [{
          reference_id: reference,
          custom_id: reference,
          description: `GHOST-HOUSE ${pack.name}: ${pack.credits} credits`,
          amount: { currency_code: 'USD', value: (pack.usd_cents / 100).toFixed(2) },
        }],
        application_context: {
          brand_name: 'Feelz Machine',
          user_action: 'PAY_NOW',
          shipping_preference: 'NO_SHIPPING',
          return_url: `${GAME}?ppref=${encodeURIComponent(reference)}`,
          cancel_url: `${GAME}?ppcancel=${encodeURIComponent(reference)}`,
        },
      }, t);
      const approve = r.body && (r.body.links || []).find(l => l.rel === 'approve' || l.rel === 'payer-action');
      if (!approve) throw new Error('no approve link: ' + JSON.stringify(r.body || {}).slice(0, 300));
      await admin.from('gill_credit_orders').update({ provider_ref: r.body.id }).eq('reference', reference);
      return json(200, { url: approve.href, reference });
    } catch (e) {
      console.error('[gill-credits] paypal create failed', e.message);
      await admin.from('gill_credit_orders').update({ status: 'abandoned', settled_at: new Date().toISOString() }).eq('reference', reference);
      return json(502, { error: 'paypal_rejected', message: 'PayPal did not answer. Try again.' });
    }
  }

  // ── PayPal sent the player back: take the payment and add the credits ─────
  if (action === 'paypal_capture') {
    const o = await ownOrder(String(body.reference || ''), user.id);
    if (!o || o.provider !== 'paypal') return json(404, { error: 'no_order' });
    if (o.status === 'paid') return json(200, { status: 'paid', credits: o.credits, balance: await balance(user.id) });
    if (!o.provider_ref || (body.order && body.order !== o.provider_ref)) return json(400, { error: 'order_mismatch' });
    try {
      const t = await ppToken();
      let r = await pp('POST', `/v2/checkout/orders/${encodeURIComponent(o.provider_ref)}/capture`, {}, t);
      let got = ppCaptured(r.body);
      if (!got) {
        // Already captured on an earlier try: read the order instead.
        const g = await pp('GET', `/v2/checkout/orders/${encodeURIComponent(o.provider_ref)}`, null, t);
        got = ppCaptured(g.body);
      }
      if (!got) {
        console.error('[gill-credits] paypal capture not completed', o.reference, JSON.stringify(r.body || {}).slice(0, 400));
        return json(400, { status: 'not_paid', message: 'PayPal did not complete the payment.' });
      }
      const s = await gc.settle(admin, o.reference, got.cents, got.currency, got.id);
      if (s.retry) return json(500, { status: 'pending', message: 'Paid. Your credits are on their way.' });
      return json(200, { status: s.ok ? 'paid' : s.note, credits: o.credits, balance: await balance(user.id) });
    } catch (e) {
      console.error('[gill-credits] paypal capture threw', e.message);
      return json(502, { status: 'pending', message: 'PayPal did not answer. Try again in a moment.' });
    }
  }

  // ── Paystack sent the player back: has the payment landed? ─────────────────
  if (action === 'status') {
    const o = await ownOrder(String(body.reference || ''), user.id);
    if (!o) return json(404, { error: 'no_order' });
    if (o.status === 'pending' && o.provider === 'paystack' && PS_SECRET) {
      const res = await fetch(`${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(o.reference)}`, {
        headers: { Authorization: `Bearer ${PS_SECRET}` },
      }).catch(() => null);
      const v = res ? await res.json().catch(() => null) : null;
      if (v && v.status === true && v.data) {
        const s = await gc.settlePaystack({ admin, reference: o.reference, tx: v.data, allowTest: ALLOW_TEST });
        if (s.ok) return json(200, { status: 'paid', credits: o.credits, balance: await balance(user.id) });
        if (s.note === 'mismatch') return json(200, { status: 'mismatch' });
      }
      return json(200, { status: 'pending' });
    }
    return json(200, { status: o.status, credits: o.credits, balance: await balance(user.id) });
  }

  return json(400, { error: 'unknown_action' });
};
