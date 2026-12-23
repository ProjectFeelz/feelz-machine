/**
 * netlify/functions/year-wrapped-email-background.js
 *
 * Sends Feelz Machine Wrapped to everyone with a Wrapped and an opted-in
 * address, 100 at a time, and drops the same link in their notifications.
 * Admins only. A background function: it answers 202 at once and keeps
 * going for up to 15 minutes. Run it again to pick up anyone left; nobody
 * is emailed twice (emailed_at is set as each one goes).
 *
 * POST { year }
 */
const { createClient } = require('@supabase/supabase-js');
const { sendMany } = require('../lib/email');
const { unsubscribeUrl } = require('../lib/unsubscribeToken');
const { buildWrappedEmail } = require('../lib/wrappedEmail');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SITE_URL = process.env.URL || 'https://www.feelzmachine.com';

async function isAdmin(event) {
  const internal = event.headers['x-internal-secret'];
  if (internal && process.env.INTERNAL_FUNCTION_SECRET && internal === process.env.INTERNAL_FUNCTION_SECRET) return true;
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data } = await supabase.auth.getUser(token);
  if (!data || !data.user) return false;
  const { data: adm } = await supabase.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return !!adm;
}

exports.handler = async (event) => {
  if (!(await isAdmin(event))) { console.error('[wrapped-email] not an admin, nothing sent'); return; }
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) {}
  const year = Number(body.year) || new Date().getFullYear();
  const stopAt = Date.now() + 13 * 60 * 1000;
  let sent = 0, failed = 0;

  while (Date.now() < stopAt) {
    const { data: list, error } = await supabase.rpc('wrapped_email_recipients', { p_year: year, p_limit: 100 });
    if (error) { console.error('[wrapped-email] recipients failed:', error.message); break; }
    if (!list || !list.length) break;

    const byEmail = new Map(list.map(r => [r.email, r]));
    const out = await sendMany(
      list.map(r => ({ email: r.email, unsubscribeUrl: unsubscribeUrl(SITE_URL, r.email, 'platform'), oneClick: true })),
      rec => { const r = byEmail.get(rec.email); const m = buildWrappedEmail({ code: r.code, name: r.name, payload: r.payload, artist_payload: r.artist_payload }, SITE_URL, rec.unsubscribeUrl); return { subject: m.subject, html: m.html, text: m.text }; }
    );

    const now = new Date().toISOString();
    for (const res of out.results) {
      const r = byEmail.get(res.email); if (!r) continue;
      // Marked either way, so a bad address is not retried on every run
      await supabase.from('year_wrapped').update({ emailed_at: now, email_error: res.ok ? null : String(res.error || 'failed').slice(0, 300) }).eq('id', r.wrapped_id);
      if (res.ok) sent++; else failed++;
    }
    // The same link in each person's notifications on the platform
    const ids = list.map(r => r.wrapped_id);
    const { data: owners } = await supabase.from('year_wrapped').select('id, user_id, code').in('id', ids);
    if (owners && owners.length) {
      await supabase.from('notifications').insert(owners.map(o => ({
        user_id: o.user_id, type: 'year_wrapped', title: `Your ${year} Wrapped is here`,
        message: 'Your year on Feelz Machine, played as a story. Tap to watch.', metadata: { code: o.code, year, url: '/wrapped/' + o.code },
      })));
    }
    console.log(`[wrapped-email] batch done: ${sent} sent, ${failed} failed so far`);
  }
  console.log(`[wrapped-email] finished: ${sent} sent, ${failed} failed`);
};
