/**
 * netlify/functions/send-creator-invite.js
 *
 * Invites Feelz Machine affiliates to the media team questionnaire (/creators).
 * Admin only. Three modes, so nothing goes out by accident:
 *   preview  returns the email HTML and how many people would get it
 *   test     sends it to the admin's own address only
 *   send     sends to every active affiliate not yet invited (creator_invites
 *            records each one, so a second press never mails anyone twice)
 */
const { createClient } = require('@supabase/supabase-js');
const { sendOne } = require('../lib/email');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SITE = process.env.URL || 'https://www.feelzmachine.com';
const SUBJECT = 'Want to be on the Feelz media team?';

function esc(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function buildEmail(name) {
  // Through /affiliates: an older saved copy of the site knows that page, the new one forwards to /creators.
  const link = `${SITE}/affiliates?go=creators`;
  const hi = name ? `Hey ${esc(name)},` : 'Hey,';
  const row = (icon, text) => `<tr><td style="padding:8px 0;font-size:22px;width:40px;vertical-align:top;">${icon}</td><td style="padding:8px 0;font-size:15px;color:#e5e5e5;line-height:1.45;">${text}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${SUBJECT}</title></head>
<body style="margin:0;padding:0;background:#0a0a0a;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#141414;border:1px solid #262626;border-radius:18px;">
<tr><td style="padding:28px 26px 8px;">
  <div style="font-size:12px;letter-spacing:.14em;color:#8AA82C;font-weight:bold;">FEELZ MACHINE</div>
  <h1 style="margin:10px 0 6px;font-size:26px;color:#ffffff;">Feelz media team</h1>
  <p style="margin:0;font-size:15px;color:#bdbdbd;">${hi} you already share Feelz Machine. We want to build a team of creators who make short videos with us.</p>
</td></tr>
<tr><td style="padding:12px 26px;"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">
  ${row('🎬', 'We send you video ideas that already got views.')}
  ${row('🎤', 'You film them in your own style, face or no face.')}
  ${row('💸', 'Your affiliate link is in every one, so every video can earn.')}
</table></td></tr>
<tr><td style="padding:10px 26px 6px;"><p style="margin:0;font-size:15px;color:#e5e5e5;">Seven quick taps: where you post, what you make, and a screenshot of your stats.</p></td></tr>
<tr><td align="center" style="padding:20px 26px 30px;">
  <a href="${link}" style="display:inline-block;background:#8AA82C;color:#0a0a0a;font-weight:bold;font-size:17px;text-decoration:none;padding:15px 34px;border-radius:12px;">I'm in, show me</a>
</td></tr>
<tr><td style="padding:0 26px 24px;"><p style="margin:0;font-size:12px;color:#777;">You're getting this because you're a Feelz Machine affiliate. Steve, Project Feelz</p></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${hi.replace(/&[a-z]+;/g, '')}\n\nWe're building a Feelz media team: we send you video ideas that already got views, you film them your way, and your affiliate link earns from every one.\n\nSeven quick taps: ${link}\n\nSteve, Project Feelz`;
  return { html, text };
}

async function adminFrom(event) {
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await supabase.auth.getUser(token);
  if (!data || !data.user) return null;
  const { data: a } = await supabase.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return a ? data.user : null;
}

async function pendingRecipients() {
  const { data: affs, error } = await supabase.from('affiliates').select('user_id').eq('status', 'active');
  if (error) throw error;
  const { data: sent } = await supabase.from('creator_invites').select('user_id');
  const done = new Set((sent || []).map(r => r.user_id));
  const { data: answered } = await supabase.from('creator_applications').select('user_id');
  (answered || []).forEach(r => done.add(r.user_id));
  return [...new Set((affs || []).map(a => a.user_id))].filter(id => id && !done.has(id));
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'POST only' };
  const admin = await adminFrom(event);
  if (!admin) return { statusCode: 403, body: JSON.stringify({ error: 'Admins only' }) };
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) {}
  const mode = body.mode || 'preview';

  try {
    if (mode === 'preview') {
      const ids = await pendingRecipients();
      return { statusCode: 200, body: JSON.stringify({ subject: SUBJECT, html: buildEmail('').html, recipients: ids.length }) };
    }
    if (mode === 'test') {
      const { html, text } = buildEmail('Steve');
      const r = await sendOne({ to: admin.email, subject: '[TEST] ' + SUBJECT, html, text });
      return { statusCode: r.ok ? 200 : 502, body: JSON.stringify({ ok: r.ok, to: admin.email, error: r.error }) };
    }
    if (mode === 'send') {
      if (body.confirm !== 'SEND') return { statusCode: 400, body: JSON.stringify({ error: 'confirm must be SEND' }) };
      const ids = await pendingRecipients();
      let sent = 0, failed = 0;
      for (const id of ids) {
        const { data: u } = await supabase.auth.admin.getUserById(id);
        const email = u && u.user && u.user.email;
        if (!email) { failed++; continue; }
        const { data: art } = await supabase.from('artists').select('artist_name').eq('user_id', id).maybeSingle();
        const { html, text } = buildEmail(art && art.artist_name);
        // Record first, so a timeout and a second press never send twice.
        const { error: insErr } = await supabase.from('creator_invites').insert({ user_id: id, email });
        if (insErr) { failed++; continue; }
        const r = await sendOne({ to: email, subject: SUBJECT, html, text });
        if (r.ok) sent++; else { failed++; await supabase.from('creator_invites').delete().eq('user_id', id); }
      }
      return { statusCode: 200, body: JSON.stringify({ sent, failed }) };
    }
    return { statusCode: 400, body: JSON.stringify({ error: 'mode must be preview, test or send' }) };
  } catch (e) {
    console.error('[creator-invite]', e);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};
