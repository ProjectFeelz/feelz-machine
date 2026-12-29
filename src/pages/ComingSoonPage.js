// src/pages/ComingSoonPage.js
//
// Feelz apps before they open: FM Studio at /studio-soon (opens Mon 4 January
// 2027, with a countdown) and Feelz Retail at /retail-soon. What the app is,
// and the waiting list (join_app_waitlist). People an app is already open to
// get a button straight into it.

import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Check, Loader, Music, Mic, Rocket, Sliders, Store, ListMusic, Coins, ShieldCheck } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import useStudioAccess, { STUDIO_URL } from '../hooks/useStudioAccess';
import { screen, tap } from '../utils/track';

export const STUDIO_LAUNCH = new Date('2027-01-04T19:00:00+02:00');

const APPS = {
  studio: {
    name: 'FM Studio', tag: 'A free DAW in your browser', icon: '/studio-icon-192.png?v=2', color: '#A78BFA',
    launch: STUDIO_LAUNCH, when: 'Mon 4 January', openHref: STUDIO_URL, title: 'FM Studio, opening 4 January',
    features: [
      { icon: Sliders, title: 'Make beats', line: 'Channel rack, piano roll, pads and mixer' },
      { icon: Mic, title: 'Record', line: 'Vocals and instruments, right in the browser' },
      { icon: Music, title: 'Free sounds', line: 'Feelz Packs and plugins built on stream' },
      { icon: Rocket, title: 'Release', line: 'Straight onto Feelz Machine' },
    ],
  },
  retail: {
    name: 'Feelz Retail', tag: 'Music for shops, pubs and venues', icon: '/retail-icon-192.png?v=2', color: '#F5F5F5',
    launch: null, when: null, openHref: '/retail', title: 'Feelz Retail, coming soon',
    features: [
      { icon: ListMusic, title: 'Ready playlists', line: 'Made for the mood of your space' },
      { icon: Store, title: 'Plays all day', line: 'A player that runs in your browser' },
      { icon: Coins, title: 'Artists paid', line: 'Independent artists get paid for it' },
      { icon: ShieldCheck, title: 'One account', line: 'Your Feelz Machine login works here' },
    ],
  },
};

function left(launch, now) {
  const ms = Math.max(0, launch.getTime() - now);
  return { d: Math.floor(ms / 86400000), h: Math.floor(ms / 3600000) % 24, m: Math.floor(ms / 60000) % 60 };
}

export default function ComingSoonPage({ app: id = 'studio' }) {
  const app = APPS[id] || APPS.studio;
  const LIME = app.color;
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const studioOpen = useStudioAccess();
  const open = id === 'studio' ? studioOpen : !!isAdmin;
  const [now, setNow] = useState(Date.now());
  const [email, setEmail] = useState(user?.email || '');
  const [state, setState] = useState('idle'); // idle | busy | done
  const [error, setError] = useState('');

  useEffect(() => { screen(id + '_soon'); }, [id]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { if (user?.email) setEmail(e => e || user.email); }, [user]);
  useEffect(() => { try { setState(localStorage.getItem('feelz-waitlist-' + id) ? 'done' : 'idle'); } catch (e) {} }, [id]);

  const join = async ev => {
    ev.preventDefault();
    setError(''); setState('busy');
    const { error: e } = await supabase.rpc('join_app_waitlist', { p_app: id, p_email: email, p_source: 'feelz_machine' });
    if (e) { setError(/valid email/i.test(e.message) ? 'Enter a valid email address.' : 'That did not go through. Try again in a moment.'); setState('idle'); return; }
    tap(id + '_waitlist_joined');
    try { localStorage.setItem('feelz-waitlist-' + id, '1'); } catch (x) {}
    setState('done');
  };

  const t = app.launch ? left(app.launch, now) : null;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white pb-32">
      <Helmet><title>{app.title} | Feelz Machine</title></Helmet>
      <div className="max-w-xl mx-auto px-4 pt-5 md:pt-10">
        <button onClick={() => navigate(-1)} aria-label="Back"
          className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.1] transition">
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div className="mt-4 flex flex-col items-center text-center">
          <img src={app.icon} alt="" className="w-20 h-20 rounded-[22px]" />
          <h1 className="mt-3 text-3xl font-black tracking-tight">{app.name}</h1>
          <p className="text-sm text-white/55">{app.tag}</p>
          <span className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-black" style={{ backgroundColor: LIME }}>
            {app.when ? `Coming soon · ${app.when}` : 'Coming soon'}
          </span>
        </div>

        {t && <div className="mt-5 grid grid-cols-3 gap-2">
          {[[t.d, 'days'], [t.h, 'hours'], [t.m, 'minutes']].map(([v, k]) => (
            <div key={k} className="rounded-2xl bg-white/[0.04] border border-white/10 py-3 text-center">
              <p className="text-3xl font-black tabular-nums" style={{ color: LIME }}>{v}</p>
              <p className="text-[11px] text-white/45 uppercase tracking-wider">{k}</p>
            </div>
          ))}
        </div>}

        <div className="mt-4 rounded-2xl bg-white/[0.04] border border-white/10 p-4">
          {state === 'done' ? (
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-full flex items-center justify-center flex-none" style={{ backgroundColor: LIME }}>
                <Check className="w-5 h-5 text-black" />
              </span>
              <div>
                <p className="font-bold">You are on the list</p>
                <p className="text-xs text-white/55">We will email you the moment {app.name} opens.</p>
              </div>
            </div>
          ) : (
            <form onSubmit={join}>
              <p className="font-bold flex items-center gap-2"><Bell className="w-4 h-4" style={{ color: LIME }} />Join the waiting list</p>
              <p className="text-xs text-white/55 mt-0.5">Get an email the day it opens.</p>
              <div className="mt-3 flex flex-col sm:flex-row gap-2">
                <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@email.com"
                  className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-black/40 border border-white/15 text-sm outline-none focus:border-white/40" />
                <button type="submit" disabled={state === 'busy'}
                  className="px-5 py-3 rounded-xl text-sm font-bold text-black inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  style={{ backgroundColor: LIME }}>
                  {state === 'busy' ? <Loader className="w-4 h-4 animate-spin" /> : 'Notify me'}
                </button>
              </div>
              {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
            </form>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          {app.features.map(({ icon: Icon, title, line }) => (
            <div key={title} className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5">
              <Icon className="w-5 h-5" style={{ color: LIME }} />
              <p className="mt-2 font-bold text-sm">{title}</p>
              <p className="text-[11px] text-white/50 leading-snug">{line}</p>
            </div>
          ))}
        </div>

        {open && (
          <button onClick={() => (/^(https:\/\/[^/]+)?\/studio/.test(app.openHref) ? window.location.assign(app.openHref) : navigate(app.openHref))}
            className="mt-4 w-full py-3 rounded-xl border border-white/15 text-sm font-semibold text-white/80">
            You have early access: open {app.name}
          </button>
        )}
      </div>
    </div>
  );
}
