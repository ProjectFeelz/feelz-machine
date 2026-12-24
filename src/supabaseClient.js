import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

let client = null;

// Many parts of a page ask the database the very same question at the same moment
// (the player and a card both checking a like, two banners checking the live show).
// Identical reads that are already on their way share one answer instead of going twice.
const inFlight = new Map();
function sharedFetch(input, init = {}) {
  const method = (init.method || 'GET').toUpperCase();
  const url = typeof input === 'string' ? input : input.url;
  if ((method !== 'GET' && method !== 'HEAD') || !/\/rest\/v1\//.test(url) || init.signal) return fetch(input, init);
  const h = new Headers(init.headers || {});
  const key = [method, url, h.get('Authorization'), h.get('Accept'), h.get('Prefer'), h.get('Range'), h.get('Accept-Profile')].join('|');
  let p = inFlight.get(key);
  if (!p) {
    p = fetch(input, init).finally(() => inFlight.delete(key));
    inFlight.set(key, p);
  }
  return p.then(r => r.clone());
}

export const supabase = (() => {
  if (client) return client;

  client = createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
    global: { fetch: sharedFetch },
  });

  return client;
})();

// Helper to refresh session before heavy operations (like bulk uploads)
export async function ensureFreshSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  
  if (error || !session) {
    // no session at all — nothing to refresh, and the caller decides what to do about it
    return null;
  }

  // If token expires in less than 5 minutes, refresh it
  const expiresAt = session.expires_at || 0;
  const now = Math.floor(Date.now() / 1000);
  const fiveMinutes = 5 * 60;

  if (expiresAt - now < fiveMinutes) {
    console.log('Token expiring soon, refreshing...');
    const { data, error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) {
      console.error('Failed to refresh session:', refreshError);
      return null;
    }
    return data.session;
  }

  return session;
}