/**
 * netlify/functions/year-wrapped.js
 *
 * Feelz Machine Wrapped for the year. Admins only (signed-in token checked
 * against public.admins), or the internal secret.
 *
 * POST { action: 'status', year }  counts: built, public, emailed, waiting
 * POST { action: 'build',  year }  builds or refreshes everyone's Wrapped
 * POST { action: 'test',   year }  sends ONE email, your own Wrapped (or the
 *                                  busiest one if you have none), to YOUR
 *                                  sign-in address only
 *
 * Sending to everyone is year-wrapped-email-background.js.
 */
const { createClient } = require('@supabase/supabase-js');
const { sendOne } = require('../lib/email');
const { unsubscribeUrl } = require('../lib/unsubscribeToken');
const { buildWrappedEmail } = require('../lib/wrappedEmail');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SITE_URL = process.env.URL || 'https://www.feelzmachine.com';
const json = (code, body) => ({ statusCode: code, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function adminFrom(event) {
  const internal = event.headers['x-internal-secret'];
  if (internal && process.env.INTERNAL_FUNCTION_SECRET && internal === process.env.INTERNAL_FUNCTION_SECRET) return { internal: true };
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data || !data.user) return null;
  const { data: adm } = await supabase.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return adm ? { user: data.user } : null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'POST only' });
  const who = await adminFrom(event);
  if (!who) return json(401, { error: 'Admins only' });
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) {}
  const year = Number(body.year) || new Date().getFullYear();

  if (body.action === 'build') {
    const { data, error } = await supabase.rpc('build_year_wrapped', { p_year: year });
    if (error) return json(500, { error: error.message });
    return json(200, data);
  }

  if (body.action === 'test') {
    if (!who.user || !who.user.email) return json(400, { error: 'Sign in to send yourself a test' });
    let { data: row } = await supabase.from('year_wrapped').select('code, display_name, payload, artist_payload').eq('year', year).eq('user_id', who.user.id).maybeSingle();
    if (!row) ({ data: row } = await supabase.from('year_wrapped').select('code, display_name, payload, artist_payload').eq('year', year).order('view_count', { ascending: false }).limit(1).maybeSingle());
    if (!row) return json(404, { error: 'Build Wrapped first' });
    const msg = buildWrappedEmail({ code: row.code, name: row.display_name, payload: row.payload, artist_payload: row.artist_payload }, SITE_URL, unsubscribeUrl(SITE_URL, who.user.email, 'platform'));
    const out = await sendOne({ to: who.user.email, subject: '[Test] ' + msg.subject, html: msg.html, text: msg.text });
    return json(out.ok ? 200 : 502, { sent_to: who.user.email, ok: out.ok, error: out.error || null, link: msg.link });
  }

  // status
  const count = async q => { const { count: c } = await q; return c || 0; };
  const base = () => supabase.from('year_wrapped').select('id', { count: 'exact', head: true }).eq('year', year);
  const [built, pub, emailed, failed] = await Promise.all([
    count(base()), count(base().eq('is_public', true)), count(base().not('emailed_at', 'is', null)), count(base().not('email_error', 'is', null)),
  ]);
  const { data: waiting } = await supabase.rpc('wrapped_email_recipients', { p_year: year, p_limit: 5000 });
  return json(200, { year, built, public: pub, emailed, failed, waiting: (waiting || []).length });
};
