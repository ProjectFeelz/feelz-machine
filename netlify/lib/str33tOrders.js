/**
 * netlify/lib/str33tOrders.js
 *
 * STR33T (thestr33t.com) orders paid through this site's Paystack account.
 * References start st3_. The checkout is netlify/functions/str33t-checkout.js;
 * the payment is confirmed here, from paystack-webhook.js, and nowhere else.
 *
 * STR33T's data lives in its own schema (str33t) on this same Supabase project.
 * The order row was written by the checkout before the shopper left for
 * Paystack, with the total the server worked out. A payment only counts when
 * Paystack's own verify says it succeeded, on the live domain, in rand, for
 * exactly that total. str33t.mark_paid() then marks the order and takes the
 * pieces off the shelf in one go, and only once.
 */

const { createClient } = require('@supabase/supabase-js');

const PREFIX = 'st3_';

function str33tAdmin() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { db: { schema: 'str33t' } });
}

async function settlePaystack({ reference, tx, allowTest }) {
  if (!tx || tx.status !== 'success') return { ok: false, retry: false, note: 'not_success:' + (tx && tx.status) };
  if (!allowTest && tx.domain !== 'live') {
    console.error('[str33t] REFUSED Paystack charge on domain', tx.domain, reference);
    return { ok: false, retry: false, note: 'not_live' };
  }
  if (String(tx.currency || '').toUpperCase() !== 'ZAR') {
    console.error('[str33t] currency is', tx.currency, 'not ZAR, for', reference);
    return { ok: false, retry: false, note: 'wrong_currency' };
  }
  const db = str33tAdmin();
  const { data, error } = await db.rpc('mark_paid', {
    p_ref: reference, p_amount_minor: Number(tx.amount), p_paystack_id: String(tx.id || ''),
  });
  if (error) {
    console.error('[str33t] mark_paid failed for', reference, ':', error.code, error.message);
    return { ok: false, retry: true, note: 'mark_paid_failed' };
  }
  // The receipt and each brand's packing slip go out once, on the delivery that marked it paid
  if (data === 'paid') {
    try { await require('./str33tMail').paid(db, reference) } catch (e) { console.error('[str33t] order emails failed for', reference, ':', e.message) }
  }
  if (data === 'amount_mismatch' || data === 'unknown') {
    console.error('[str33t] NOT MARKED PAID:', data, 'reference=', reference, 'amount=', tx.amount);
  } else {
    console.log('[str33t]', data, reference);
  }
  return { ok: data === 'paid' || data === 'already_paid', retry: false, note: data };
}

module.exports = { PREFIX, str33tAdmin, settlePaystack };
