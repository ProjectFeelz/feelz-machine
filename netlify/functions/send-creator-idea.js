/**
 * netlify/functions/send-creator-idea.js
 *
 * Tells the media team about a new video idea (a pitch). Admin only, and the same three
 * steps as the invite, so nothing goes out by accident:
 *   preview  the email and how many people would get it
 *   test     sends it to the admin's own address only
 *   send     to every active affiliate not yet told about this idea (creator_idea_notices
 *            records each one first, so a second press never mails anyone twice)
 * Every affiliate is handed one version of the script, spread evenly across the versions.
 * The dashboard opens on the same version (versionFor in src/components/AffiliateVideos.js).
 *
 * POST { idea_id, mode: 'preview' | 'test' | 'send', confirm: 'SEND' }
 */
const { createClient } = require('@supabase/supabase-js');
const { sendOne } = require('../lib/email');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SITE = process.env.URL || 'https://www.feelzmachine.com';

// Same as versionFor() on the dashboard: a steady pick per person and idea
function versionFor(userId, ideaId, count) {
  if (!count) return 0;
  const s = String(userId) + ':' + String(ideaId);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h % count;
}

function esc(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function buildEmail(idea, name, version) {
  const vars = idea.variations || [];
  const v = vars[version] || vars[0] || {};
  const link = `${SITE}/affiliates?tab=ideas`;
  const subject = `New video to film: ${idea.title}`;
  const hi = name ? `Hey ${esc(name)},` : 'Hey,';
  const shots = (v.shots || []).slice(0, 6).map((s, i) => `<tr><td style="padding:4px 0;font-size:13px;color:#8AA82C;width:22px;vertical-align:top;font-weight:bold;">${i + 1}</td><td style="padding:4px 0;font-size:13px;color:#d4d4d4;line-height:1.4;">${esc(s)}</td></tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#0a0a0a;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#141414;border:1px solid #262626;border-radius:18px;">
<tr><td style="padding:28px 26px 6px;">
  <div style="font-size:12px;letter-spacing:.14em;color:#8AA82C;font-weight:bold;">FEELZ MEDIA TEAM</div>
  <h1 style="margin:10px 0 6px;font-size:24px;color:#ffffff;">${esc(idea.title)}</h1>
  <p style="margin:0;font-size:15px;color:#bdbdbd;">${hi} this one is getting views right now. Here's your version to film.</p>
</td></tr>
<tr><td style="padding:14px 26px 4px;">
  <div style="background:#0d0d0d;border:1px solid #262626;border-radius:12px;padding:14px;">
    <div style="font-size:11px;color:#8AA82C;font-weight:bold;letter-spacing:.08em;">YOUR VERSION${v.style ? ': ' + esc(String(v.style).toUpperCase()) : ''}</div>
    <p style="margin:8px 0 0;font-size:16px;color:#ffffff;font-weight:bold;">${esc(v.hook || idea.hook || '')}</p>
    ${shots ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:10px;">${shots}</table>` : ''}
  </div>
</td></tr>
<tr><td style="padding:12px 26px 0;"><p style="margin:0;font-size:14px;color:#bdbdbd;">The full script, the caption and the example video are on your dashboard. Post it, then paste your link there.</p></td></tr>
<tr><td align="center" style="padding:20px 26px 28px;">
  <a href="${link}" style="display:inline-block;background:#8AA82C;color:#0a0a0a;font-weight:bold;font-size:17px;text-decoration:none;padding:15px 34px;border-radius:12px;">Open my script</a>
</td></tr>
<tr><td style="padding:0 26px 24px;"><p style="margin:0;font-size:12px;color:#777;">You're getting this because you're a Feelz Machine affiliate. Your affiliate link earns from every video. Steve, Project Feelz</p></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${hi.replace(/&[a-z]+;/g, '')}\n\n${idea.title} is getting views right now. Your version${v.style ? ' (' + v.style + ')' : ''}:\n\n${v.hook || ''}\n\n${(v.shots || []).map((s, i) => (i + 1) + '. ' + s).join('\n')}\n\nThe full script, caption and example are on your dashboard: ${link}\n\nSteve, Project Feelz`;
  return { subject, html, text };
}

async function adminFrom(event) {
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await supabase.auth.getUser(token);
  if (!data || !data.user) return null;
  const { data: a } = await supabase.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return a ? data.user : null;
}

async function pendingRecipients(ideaId) {
  const { data: affs, error } = await supabase.from('affiliates').select('user_id').eq('status', 'active');
  if (error) throw error;
  const { data: done } = await supabase.from('creator_idea_notices').select('user_id').eq('idea_id', ideaId);
  const told = new Set((done || []).map(r => r.user_id));
  return [...new Set((affs || []).map(a => a.user_id))].filter(id => id && !told.has(id));
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'POST only' };
  const admin = await adminFrom(event);
  if (!admin) return { statusCode: 403, body: JSON.stringify({ error: 'Admins only' }) };
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) {}
  const mode = body.mode || 'preview';
  if (!body.idea_id) return { statusCode: 400, body: JSON.stringify({ error: 'idea_id is required' }) };

  try {
    const { data: idea } = await supabase.from('creator_ideas').select('id,title,hook,status,variations').eq('id', body.idea_id).maybeSingle();
    if (!idea) return { statusCode: 404, body: JSON.stringify({ error: 'Idea not found' }) };
    if (idea.status !== 'active') return { statusCode: 400, body: JSON.stringify({ error: 'Put the idea live first' }) };
    const count = (idea.variations || []).length;

    if (mode === 'preview') {
      const ids = await pendingRecipients(idea.id);
      const e = buildEmail(idea, '', 0);
      return { statusCode: 200, body: JSON.stringify({ subject: e.subject, html: e.html, recipients: ids.length, versions: count }) };
    }
    if (mode === 'test') {
      const e = buildEmail(idea, 'Steve', versionFor(admin.id, idea.id, count));
      const r = await sendOne({ to: admin.email, subject: '[TEST] ' + e.subject, html: e.html, text: e.text });
      return { statusCode: r.ok ? 200 : 502, body: JSON.stringify({ ok: r.ok, to: admin.email, error: r.error }) };
    }
    if (mode === 'send') {
      if (body.confirm !== 'SEND') return { statusCode: 400, body: JSON.stringify({ error: 'confirm must be SEND' }) };
      const ids = await pendingRecipients(idea.id);
      let sent = 0, failed = 0;
      // Six at a time, so the whole team fits inside the function's time limit
      const queue = [...ids];
      const one = async (id) => {
        const { data: u } = await supabase.auth.admin.getUserById(id);
        const email = u && u.user && u.user.email;
        if (!email) { failed++; return; }
        const { data: art } = await supabase.from('artists').select('artist_name').eq('user_id', id).maybeSingle();
        const e = buildEmail(idea, art && art.artist_name, versionFor(id, idea.id, count));
        // Record first, so a timeout and a second press never send twice.
        const { error: insErr } = await supabase.from('creator_idea_notices').insert({ idea_id: idea.id, user_id: id, email });
        if (insErr) { failed++; return; }
        const r = await sendOne({ to: email, subject: e.subject, html: e.html, text: e.text });
        if (r.ok) sent++; else { failed++; await supabase.from('creator_idea_notices').delete().eq('idea_id', idea.id).eq('user_id', id); }
      };
      await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { try { await one(queue.shift()); } catch (e) { failed++; } } }));
      if (sent) await supabase.from('creator_ideas').update({ emailed_at: new Date().toISOString() }).eq('id', idea.id);
      return { statusCode: 200, body: JSON.stringify({ sent, failed }) };
    }
    return { statusCode: 400, body: JSON.stringify({ error: 'mode must be preview, test or send' }) };
  } catch (e) {
    console.error('[creator-idea]', e);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};

exports.versionFor = versionFor;
