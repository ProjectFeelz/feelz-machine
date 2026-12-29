/**
 * netlify/functions/str33t-orders.js
 *
 * A STR33T brand's paid orders: list them with the delivery address, mark packed, add the waybill
 * when it ships, mark delivered. thestr33t.com reaches it at /api/orders (proxied in its netlify.toml).
 *
 * Signed in brand owners act on their own brand's parcels only; STR33T staff can act on any
 * (STR33T's own pieces are packed by staff). The shopper is emailed when a parcel ships and when it
 * is delivered (netlify/lib/str33tMail.js).
 *
 * Actions (POST JSON, Authorization: Bearer <session token>):
 *   list                                  paid orders for my brand (staff: pass brandId for another brand)
 *   pack       { id }                     new -> packed
 *   ship       { id, tracking }           packed or new -> shipped, emails the shopper the waybill
 *   delivered  { id }                     shipped -> delivered, emails the shopper
 */

const { str33tAdmin } = require('../lib/str33tOrders');
const mail = require('../lib/str33tMail');

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });
  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'invalid_body' }); }
  const db = str33tAdmin();

  const token = (event.headers.authorization || '').replace('Bearer ', '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: { user } = {} } = await db.auth.getUser(token);
  if (!user) return json(401, { error: 'sign_in_required' });

  const [{ data: staffRow }, { data: own }] = await Promise.all([
    db.from('staff').select('user_id').eq('user_id', user.id).maybeSingle(),
    db.from('brands').select('id').eq('owner_id', user.id),
  ]);
  const staff = Boolean(staffRow);
  const mine = new Set((own || []).map(x => x.id));
  const allowed = brandId => staff || mine.has(brandId);

  if (b.action === 'list') {
    const brandId = String(b.brandId || [...mine][0] || '');
    if (!brandId || !allowed(brandId)) return json(403, { error: 'not_your_brand' });
    const { data, error } = await db.from('brand_orders')
      .select('id, status, subtotal_zar, fee_zar, payout_zar, tracking_no, shipped_at, delivered_at, created_at, orders!inner(paystack_ref, status, paid_at, courier, ship_to), order_items(name, size, qty, price_zar)')
      .eq('brand_id', brandId).eq('orders.status', 'paid').order('created_at', { ascending: false }).limit(200);
    if (error) { console.error('[str33t-orders] list failed:', error.message); return json(500, { error: 'lookup_failed' }); }
    return json(200, {
      orders: (data || []).map(o => ({
        id: o.id, status: o.status, subtotal: Number(o.subtotal_zar), fee: Number(o.fee_zar), payout: o.payout_zar == null ? null : Number(o.payout_zar),
        tracking: o.tracking_no, shippedAt: o.shipped_at, deliveredAt: o.delivered_at, paidAt: o.orders.paid_at,
        ref: String(o.orders.paystack_ref || '').slice(4, 12).toUpperCase(), courier: mail.COURIERS[o.orders.courier] || null,
        shipTo: o.orders.ship_to || {}, items: o.order_items || [],
      })),
    });
  }

  const id = String(b.id || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return json(400, { error: 'bad_id' });
  const { data: bo } = await db.from('brand_orders').select('id, brand_id, status, orders!inner(status)').eq('id', id).maybeSingle();
  if (!bo || !allowed(bo.brand_id)) return json(403, { error: 'not_your_order' });
  if (bo.orders.status !== 'paid') return json(409, { error: 'not_paid' });

  const now = new Date().toISOString();
  let patch, email = null;
  if (b.action === 'pack' && bo.status === 'new') patch = { status: 'packed' };
  else if (b.action === 'ship' && (bo.status === 'new' || bo.status === 'packed')) {
    const tracking = String(b.tracking || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
    if (tracking.length < 4) return json(400, { error: 'tracking_required', message: 'Enter the waybill number from the courier.' });
    patch = { status: 'shipped', tracking_no: tracking, shipped_at: now }; email = 'shipped';
  } else if (b.action === 'delivered' && bo.status === 'shipped') { patch = { status: 'delivered', delivered_at: now }; email = 'delivered'; }
  else return json(409, { error: 'wrong_step', message: 'That step does not fit this parcel right now.' });

  const { error } = await db.from('brand_orders').update(patch).eq('id', id).eq('status', bo.status);
  if (error) { console.error('[str33t-orders] update failed:', error.message); return json(500, { error: 'save_failed' }); }
  if (email) await mail.parcel(db, id, email);
  return json(200, { ok: true, status: patch.status });
};
