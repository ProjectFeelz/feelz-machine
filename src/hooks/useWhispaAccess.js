// src/hooks/useWhispaAccess.js
//
// Whether the signed-in person may use WhispaCuts, the team's content app.
// The WhispaCuts server answers from its own access list (the core team plus
// anyone invited from WhispaCuts, Settings, Team), so the WhispaCuts button
// shows only for them. The answer is kept for 6 hours per person on this
// device, so the button appears straight away and the server, which sleeps
// when idle, is only asked now and then.

import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';

// Straight to the app's own address, so it opens in its own window or installed app.
export const WHISPACUTS_URL = 'https://pjf-whispacuts.netlify.app/';
const CHECK = 'https://whispacuts-api.onrender.com/api/access/whispacuts?app=fm';
const KEEP_MS = 6 * 60 * 60 * 1000;

const read = id => { try { return JSON.parse(localStorage.getItem('wc-access-' + id) || 'null'); } catch (e) { return null; } };

export default function useWhispaAccess() {
  const { user } = useAuth();
  const id = user?.id;
  const [allowed, setAllowed] = useState(() => !!(id && read(id)?.v));

  useEffect(() => {
    if (!id) { setAllowed(false); return; }
    const c = read(id);
    setAllowed(!!c?.v);
    if (c && Date.now() - c.t < KEEP_MS) return;
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (!token) return;
        const r = await fetch(CHECK, { headers: { Authorization: 'Bearer ' + token } });
        const j = await r.json();
        const v = j?.allowed === true;
        try { localStorage.setItem('wc-access-' + id, JSON.stringify({ v, t: Date.now() })); } catch (e) {}
        if (alive) setAllowed(v);
      } catch (e) { /* keep whatever we had */ }
    })();
    return () => { alive = false; };
  }, [id]);

  return allowed;
}

/** The WhispaCuts tile, sized like the menu icons. */
export function WhispaIcon({ className = 'w-5 h-5' }) {
  return <img src="/whispacuts-icon-192.png" alt="" className={className + ' rounded-[5px]'} />;
}

export function openWhispaCuts() {
  window.open(WHISPACUTS_URL, '_blank', 'noopener');
}
