/**
 * netlify/functions/str33t-brand-bank.js
 *
 * A STR33T brand's bank account, saved as a Paystack subaccount on this site's Paystack account,
 * so each sale of that brand's pieces settles straight into the brand's own bank.
 * thestr33t.com reaches it at /api/brand-bank, which its netlify.toml proxies here.
 *
 * Actions (POST JSON):
 *   banks                                  the South African bank list (no sign-in needed)
 *   save   { accountNumber, bankCode }     signed in brand owner only; creates or updates the subaccount
 *
 * The brand is found from the signed in user, never from the request, so nobody can point another
 * brand's money at their own account. The split itself is set per payment by str33t-checkout.js,
 * so the subaccount's own percentage is 0. Only the last four digits are stored here.
 */

const { str33tAdmin } = require('../lib/str33tOrders');

const PAYSTACK_BASE = 'https://api.paystack.co';
const SECRET = process.env.PAYSTACK_SECRET_KEY;

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

async function paystack(path, options = {}) {
  const res = await fetch(PAYSTACK_BASE + path, {
    ...options,
    headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok || !body || body.status !== true) {
    const err = new Error((body && body.message) || `Paystack returned ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body.data;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!SECRET) return json(503, { error: 'paystack_not_configured', message: 'Bank payouts open soon.' });

  let b;
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'invalid_body' }); }
  const db = str33tAdmin();

  if (b.action === 'banks') {
    try {
      const banks = await paystack('/bank?country=south%20africa&currency=ZAR&perPage=100');
      return json(200, {
        banks: (banks || []).filter(x => x && x.active !== false && x.code && x.name)
          .map(x => ({ name: x.name, code: x.code })).sort((a, c) => a.name.localeCompare(c.name)),
      });
    } catch (err) {
      console.error('[str33t-brand-bank] bank list failed:', err.message);
      return json(502, { error: 'bank_list_failed', message: 'The bank list could not load. Try again.' });
    }
  }
  if (b.action !== 'save') return json(400, { error: 'unknown_action' });

  const token = (event.headers.authorization || '').replace('Bearer ', '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: { user } = {} } = await db.auth.getUser(token);
  if (!user) return json(401, { error: 'sign_in_required' });

  const { data: brand, error: bErr } = await db.from('brands').select('id, name, status').eq('owner_id', user.id).order('created_at').limit(1).maybeSingle();
  if (bErr) { console.error('[str33t-brand-bank] brand lookup failed:', bErr.message); return json(500, { error: 'lookup_failed' }); }
  if (!brand) return json(403, { error: 'no_brand', message: 'Start your brand application first.' });

  const accountNumber = String(b.accountNumber || '').replace(/\s+/g, '');
  const bankCode = String(b.bankCode || '');
  if (!/^\d{6,20}$/.test(accountNumber)) return json(400, { error: 'bad_account_number', message: 'Enter the account number, digits only.' });
  if (!bankCode) return json(400, { error: 'bad_bank', message: 'Choose your bank.' });

  const payload = {
    business_name: brand.name,
    account_number: accountNumber,
    percentage_charge: 0,
    description: `STR33T payouts for ${brand.name}`,
    primary_contact_email: user.email || undefined,
    bank_code: bankCode,
    settlement_bank: bankCode,
  };

  const { data: existing } = await db.from('brand_payouts').select('subaccount_code').eq('brand_id', brand.id).maybeSingle();
  let data;
  try {
    data = existing
      ? await paystack(`/subaccount/${existing.subaccount_code}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await paystack('/subaccount', { method: 'POST', body: JSON.stringify(payload) });
  } catch (err) {
    console.error('[str33t-brand-bank] save failed for brand', brand.id, ':', err.message);
    return json(err.status === 400 ? 400 : 502, { error: 'paystack_rejected', message: err.message });
  }

  const row = {
    brand_id: brand.id,
    subaccount_code: data.subaccount_code,
    bank_name: data.settlement_bank || null,
    account_last4: accountNumber.slice(-4),
    updated_at: new Date().toISOString(),
  };
  const { error: sErr } = await db.from('brand_payouts').upsert(row);
  if (sErr) {
    console.error('[str33t-brand-bank] subaccount', data.subaccount_code, 'made at Paystack but not stored:', sErr.message);
    return json(500, { error: 'save_failed', message: 'Saved at Paystack but not here. Contact STR33T.' });
  }
  return json(200, { ok: true, bankName: row.bank_name, last4: row.account_last4, accountName: data.account_name || null });
};
