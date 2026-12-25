/**
 * netlify/functions/jam-ice.js
 *
 * The relay login for FM Studio Jam voice. Voice goes straight between producers' browsers
 * when the network allows it; when a network blocks that (common on mobile data and some
 * office and campus Wi-Fi), the call runs through Cloudflare's TURN relay instead.
 *
 * The long-term TURN key stays here on the server. Signed-in producers get a login that
 * expires after 6 hours, made fresh by Cloudflare for each request.
 *
 * Needs, on Netlify: CF_TURN_KEY_ID and CF_TURN_API_TOKEN (Cloudflare dashboard, Realtime, TURN).
 * Without them it answers with the free direct-route servers only, so Jam keeps working.
 *
 * POST, with the producer's Supabase access token as Authorization: Bearer <token>
 * Answers { iceServers: [...], relay: true|false }
 */
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const DIRECT = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
const TTL = 6 * 3600;

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });

// Browsers refuse port 53, so those addresses are left out
const usable = urls => (Array.isArray(urls) ? urls : [urls]).filter(u => typeof u === 'string' && !/:53(\?|$)/.test(u));

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'POST only' });
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Sign in first' });
  const { data } = await supabase.auth.getUser(token);
  const user = data && data.user;
  if (!user) return json(401, { error: 'Sign in first' });

  const keyId = process.env.CF_TURN_KEY_ID, apiToken = process.env.CF_TURN_API_TOKEN;
  if (!keyId || !apiToken) return json(200, { iceServers: DIRECT, relay: false });

  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    });
    if (!r.ok) { console.error('[jam-ice] cloudflare', r.status, (await r.text()).slice(0, 300)); return json(200, { iceServers: DIRECT, relay: false }); }
    const j = await r.json();
    // Cloudflare answers with a list of servers (this endpoint) or one server object (the older one)
    const list = Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [];
    const servers = list.map(s => ({ ...s, urls: usable(s.urls) })).filter(s => s.urls.length);
    if (!servers.length) return json(200, { iceServers: DIRECT, relay: false });
    return json(200, { iceServers: servers, relay: servers.some(s => s.username) });
  } catch (e) {
    console.error('[jam-ice]', e.message);
    return json(200, { iceServers: DIRECT, relay: false });
  }
};
