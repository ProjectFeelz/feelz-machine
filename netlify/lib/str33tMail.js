/**
 * netlify/lib/str33tMail.js
 *
 * STR33T order emails, sent through Resend (netlify/lib/email.js):
 *   paid      the shopper's receipt, and each brand's "new order to pack" with the delivery address
 *   shipped   the shopper gets the courier and waybill number for that brand's parcel
 *   delivered the shopper is told that brand's parcel arrived
 *
 * They go out under the name STR33T. from the address this site already sends from (Resend has that
 * domain verified), or from STR33T_FROM if it is set. Replies go to STR33T_REPLY_TO if it is set.
 * An email that fails is logged and never blocks the order: the order page always has the same facts.
 */

const { sendOne, fromAddress } = require('./email');

const SHOP = 'https://thestr33t.com';
// Same verified address the site already sends from, under the STR33T. name, unless STR33T_FROM says otherwise
const FROM = () => {
  if (process.env.STR33T_FROM) return process.env.STR33T_FROM;
  const m = String(fromAddress()).match(/<([^>]+)>/);
  return `STR33T. <${m ? m[1] : fromAddress()}>`;
};
const REPLY_TO = () => process.env.STR33T_REPLY_TO || undefined;
const COURIERS = { pudo: 'Pudo locker', courier_guy: 'The Courier Guy' };
const WITH = { pudo: 'Pudo', courier_guy: 'The Courier Guy' };
const TRACK_URL = 'https://portal.thecourierguy.co.za/track';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const zar = n => 'R ' + Number(n || 0).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = ref => String(ref || '').slice(4, 12).toUpperCase();

// One look for every STR33T email: black card, red sun line, mono labels
function shell(title, body, button) {
  return `<!doctype html><html><body style="margin:0;background:#0b0b0c;font-family:Arial,Helvetica,sans-serif;color:#e9e7e3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0b0c"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#141416;border:1px solid #2a2a2d">
<tr><td style="padding:22px 24px 6px;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:4px;font-size:15px"><span style="color:#8a8a8f">[ </span>STR33T.<span style="color:#8a8a8f"> ]</span></td></tr>
<tr><td style="padding:0 24px"><div style="height:3px;width:60px;background:#d7322b"></div></td></tr>
<tr><td style="padding:18px 24px 4px;font-size:22px;font-weight:bold">${esc(title)}</td></tr>
<tr><td style="padding:6px 24px 18px;font-size:14px;line-height:1.55">${body}</td></tr>
${button ? `<tr><td style="padding:0 24px 24px"><a href="${esc(button.url)}" style="display:block;text-align:center;background:#d7322b;color:#ffffff;text-decoration:none;font-family:'Courier New',monospace;font-weight:bold;letter-spacing:2px;font-size:13px;padding:14px">${esc(button.label)}</a></td></tr>` : ''}
<tr><td style="padding:14px 24px 20px;border-top:1px solid #2a2a2d;font-family:'Courier New',monospace;font-size:10px;letter-spacing:1px;color:#8a8a8f">VERIFIED SOUTH AFRICAN STREETWEAR · THESTR33T.COM</td></tr>
</table></td></tr></table></body></html>`;
}
const label = t => `<div style="font-family:'Courier New',monospace;font-size:11px;letter-spacing:2px;color:#8a8a8f;margin:14px 0 6px">${esc(t)}</div>`;
const row = (l, r, bold) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:3px 0;${bold ? 'font-weight:bold' : ''}">${l}</td><td align="right" style="padding:3px 0;font-family:'Courier New',monospace;${bold ? 'font-weight:bold' : ''}">${r}</td></tr></table>`;
const items = list => (list || []).map(i => row(`${esc(i.name)} <span style="color:#8a8a8f">${esc(i.size)} x${i.qty}</span>`, zar(i.price_zar * i.qty))).join('');
const address = s => [s.name, s.street, s.suburb, s.city, s.code, s.province].filter(Boolean).map(esc).join('<br>') +
  (s.phone ? `<br>${esc(s.phone)}` : '') + (s.note ? `<br><span style="color:#8a8a8f">${esc(s.note)}</span>` : '');

async function send(to, subject, html, what) {
  if (!to) return;
  try {
    const r = await sendOne({ to, subject, html, from: FROM(), replyTo: REPLY_TO() });
    if (!r.ok) console.error('[str33t-mail]', what, 'to', to, 'failed:', r.status, r.error);
  } catch (e) {
    console.error('[str33t-mail]', what, 'to', to, 'failed:', e.message);
  }
}

// The whole order, as the emails need it
async function loadOrder(db, where) {
  const { data } = await db.from('orders')
    .select('id, email, ship_to, courier, delivery_zar, total_zar, paystack_ref, status, brand_orders(id, brand_id, subtotal_zar, payout_zar, status, tracking_no, brands(name, owner_id), order_items(name, size, qty, price_zar))')
    .match(where).maybeSingle();
  return data;
}

async function ownerEmail(db, userId) {
  try { const { data } = await db.auth.admin.getUserById(userId); return data && data.user && data.user.email; } catch { return null; }
}

// Paid: the shopper's receipt and each brand's packing slip
async function paid(db, reference) {
  const o = await loadOrder(db, { paystack_ref: reference });
  if (!o) return;
  const link = `${SHOP}/order?ref=${reference}`;
  const parts = (o.brand_orders || []).map(b => `${label((b.brands && b.brands.name || '') + ' · PACKS AND SHIPS THIS')}${items(b.order_items)}`).join('');
  await send(o.email, `Your STR33T. order ${short(reference)} is paid`, shell('Paid. Thank you.',
    `Order <b>${short(reference)}</b>. Each brand packs its own pieces and sends them with ${esc(WITH[o.courier] || 'the courier')}. You get an email with the waybill number for each parcel as it ships.
    ${parts}${label('TOTAL')}${row('Delivery', zar(o.delivery_zar))}${row('Total paid', zar(o.total_zar), true)}
    ${label('DELIVERING TO')}${address(o.ship_to || {})}`, { url: link, label: 'SEE MY ORDER' }), 'receipt');

  for (const b of o.brand_orders || []) {
    const to = b.brands && await ownerEmail(db, b.brands.owner_id);
    await send(to, `New STR33T. order ${short(reference)} to pack`, shell('New order to pack',
      `A shopper paid for these pieces. ${b.payout_zar == null ? 'They are STR33T. pieces, so the money stays with STR33T.' : `Paystack pays ${zar(b.payout_zar)} into your bank, after STR33T's fee.`}
      ${label('PACK')}${items(b.order_items)}${row('Your pieces', zar(b.subtotal_zar), true)}
      ${label('SEND WITH ' + (WITH[o.courier] || 'THE COURIER').toUpperCase() + ' TO')}${address(o.ship_to || {})}
      <p style="color:#8a8a8f">When it ships, add the waybill number in your Orders tab. The shopper gets it by email.</p>`,
      { url: `${SHOP}/brand/`, label: 'OPEN MY ORDERS' }), 'packing slip');
  }
}

// One brand's parcel shipped or arrived
async function parcel(db, brandOrderId, kind) {
  const { data: bo } = await db.from('brand_orders').select('order_id').eq('id', brandOrderId).maybeSingle();
  if (!bo) return;
  const o = await loadOrder(db, { id: bo.order_id });
  const b = o && (o.brand_orders || []).find(x => x.id === brandOrderId);
  if (!b) return;
  const brand = (b.brands && b.brands.name) || 'Your brand';
  const link = `${SHOP}/order?ref=${o.paystack_ref}`;
  if (kind === 'shipped') {
    await send(o.email, `${brand} shipped your STR33T. order`, shell('Your parcel is on its way',
      `${esc(brand)} sent your pieces with ${esc(WITH[o.courier] || 'the courier')}.
      ${label('WAYBILL NUMBER')}<div style="font-family:'Courier New',monospace;font-size:18px;font-weight:bold;letter-spacing:2px">${esc(b.tracking_no)}</div>
      <p>Track it on The Courier Guy's tracking page (Pudo parcels too) with this number: <a href="${TRACK_URL}" style="color:#e9e7e3">${TRACK_URL.replace('https://', '')}</a></p>
      ${label('IN THIS PARCEL')}${items(b.order_items)}`, { url: link, label: 'SEE MY ORDER' }), 'shipped');
  } else {
    await send(o.email, `${brand} parcel delivered`, shell('Delivered',
      `${esc(brand)} marked your parcel as delivered. Enjoy the pieces.
      ${label('IN THIS PARCEL')}${items(b.order_items)}`, { url: link, label: 'SEE MY ORDER' }), 'delivered');
  }
}

module.exports = { paid, parcel, COURIERS, TRACK_URL };
