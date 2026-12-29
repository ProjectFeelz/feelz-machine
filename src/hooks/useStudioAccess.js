import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';

// Whether FM Studio is open to this person: everyone once it launches,
// platform admins before that. One database call per signed-in user,
// shared by every nav and menu that asks.
const cache = new Map();

export default function useStudioAccess() {
  const { user } = useAuth();
  const key = user?.id || 'anon';
  const [open, setOpen] = useState(cache.get(key)?.value ?? false);

  useEffect(() => {
    let alive = true;
    let entry = cache.get(key);
    if (!entry) {
      entry = { promise: supabase.rpc('fm_studio_is_open').then(({ data }) => data === true, () => false) };
      cache.set(key, entry);
    }
    entry.promise.then(v => { entry.value = v; if (alive) setOpen(v); });
    return () => { alive = false; };
  }, [key]);

  return open;
}

// FM Studio has its own address on the live site, so it installs as its own app.
export const STUDIO_URL = /(^|\.)feelzmachine\.com$/.test(window.location.hostname) ? 'https://studio.feelzmachine.com/studio/' : '/studio/';
