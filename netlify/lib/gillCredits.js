/**
 * netlify/lib/gillCredits.js
 *
 * GHOST-HOUSE credit packs bought with real money. Shared by
 * netlify/functions/gill-credits.js (checkout, return page, PayPal capture) and
 * netlify/functions/paystack-webhook.js (the rand payment confirmed in the background),
 * so both ends add credits the same way.
 *
 * Credits are added only by the database function gill_credit_settle, which:
 *  - finds the order this site created for that exact reference,
 *  - checks the amount and currency the provider confirmed match the order,
 *  - adds the credits once (a second call for the same reference adds nothing).
 * Prices come from the gill_credit_packs table and never from the browser.
 */

// References this site issues: gcr_ for rand through Paystack, gcp_ for dollars through PayPal.
const PAYSTACK_PREFIX = 'gcr_';
const PAYPAL_PREFIX = 'gcp_';

function newReference(prefix) {
  const rand = require('crypto').randomBytes(9).toString('hex');
  return `${prefix}${Date.now().toString(36)}_${rand}`;
}

async function settle(admin, reference, amountMinor, currency, providerRef) {
  const { data, error } = await admin.rpc('gill_credit_settle', {
    p_ref: reference,
    p_amount_minor: amountMinor,
    p_currency: currency,
    p_provider_ref: providerRef || null,
  });
  if (error) {
    console.error('[gill-credits] settle failed', reference, error.code, error.message);
    return { ok: false, retry: true, note: 'settle_failed' };
  }
  if (data && data.note === 'mismatch') {
    console.error('[gill-credits] AMOUNT MISMATCH, no credits added', reference, amountMinor, currency);
  }
  return { ok: !!(data && data.ok), retry: false, note: (data && data.note) || 'unknown', data };
}

/**
 * A Paystack transaction already verified with Paystack (tx = the verify response's data).
 * Only a successful, live transaction adds credits.
 */
async function settlePaystack({ admin, reference, tx, allowTest }) {
  if (!tx || tx.status !== 'success') return { ok: false, retry: false, note: 'not_success:' + (tx && tx.status) };
  if (!allowTest && tx.domain !== 'live') {
    console.error('[gill-credits] REFUSED Paystack charge on domain', tx.domain, reference);
    return { ok: false, retry: false, note: 'not_live' };
  }
  return settle(admin, reference, Number(tx.amount), String(tx.currency || ''), String(tx.id || ''));
}

module.exports = { PAYSTACK_PREFIX, PAYPAL_PREFIX, newReference, settle, settlePaystack };
