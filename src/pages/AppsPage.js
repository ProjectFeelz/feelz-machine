// src/pages/AppsPage.js
//
// All Feelz apps at /apps: Feelz Machine, FM Studio, Feelz Games and Feelz Retail.
// Each one installs as its own app with its own icon (they all live inside Feelz
// Machine and share your account). Open an app, then install it from there.
// FM Studio and Feelz Retail show for everyone: until they open they say
// Coming soon and lead to their waiting list (/studio-soon, /retail-soon).
// Admins open them as normal.

import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, Download, Smartphone } from 'lucide-react';
import useStudioAccess, { STUDIO_URL } from '../hooks/useStudioAccess';
import { useAuth } from '../contexts/AuthContext';
import useWhispaAccess, { WHISPACUTS_URL } from '../hooks/useWhispaAccess';
import { screen, tap } from '../utils/track';

const APPS = [
  { id: 'feelz-machine', name: 'Feelz Machine', icon: '/icon-192.png', color: '#90AF2F', to: '/', line: 'Stream, upload and sell your music. Your fans, your money.' },
  { id: 'studio', name: 'FM Studio', icon: '/studio-icon-192.png?v=2', color: '#A78BFA', href: STUDIO_URL, line: 'A free DAW in your browser. Make beats, record and release.', studio: true, soonTo: '/studio-soon', soonLine: 'Coming Mon 4 January.', soonRest: ' A free DAW in your browser.' },
  { id: 'games', name: 'Feelz Games', icon: '/games-icon-192.png', color: '#F5A524', to: '/games', line: 'Feelz Run and G.I.L.L., games set to Feelz Machine music.' },
  { id: 'retail', name: 'Feelz Retail', icon: '/retail-icon-192.png?v=2', color: '#F5F5F5', to: '/retail', line: 'Background music for shops, pubs and venues, paid to artists.', soonTo: '/retail-soon', soonLine: 'Coming soon.', soonRest: ' Music for shops, pubs and venues.' },
];

export default function AppsPage() {
  const navigate = useNavigate();
  const studioOpen = useStudioAccess();
  const { isAdmin } = useAuth();
  const isSoon = app => app.soonTo && (app.studio ? !studioOpen : !isAdmin);
  // WhispaCuts, the team's content app, only for people it lets in.
  const whispaOpen = useWhispaAccess();
  const list = whispaOpen
    ? [...APPS, { id: 'whispacuts', name: 'WhispaCuts', icon: '/whispacuts-icon-192.png', color: '#38BDF8', newTab: WHISPACUTS_URL, line: 'The team content studio. Only you and the team see this.' }]
    : APPS;
  const [canInstall, setCanInstall] = useState(null);
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => { screen('apps'); }, []);
  // This page installs Feelz Machine itself; every other app installs from its own page.
  useEffect(() => {
    const h = e => { e.preventDefault(); setCanInstall(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  const open = app => {
    tap('apps_' + app.id);
    if (app.newTab) window.open(app.newTab, '_blank', 'noopener');
    else if (isSoon(app)) navigate(app.soonTo);
    else if (app.href) window.location.assign(app.href);
    else navigate(app.to);
  };


  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white pb-32">
      <Helmet><title>Feelz apps | Feelz Machine</title></Helmet>
      <div className="max-w-3xl mx-auto px-4 pt-8 md:pt-12">
        <h1 className="text-2xl md:text-3xl font-black tracking-tight">Feelz apps</h1>
        <p className="mt-1 text-sm text-white/50">One account, an app for each thing you do. Each one gets its own icon on your home screen.</p>

        <div className="mt-6 grid gap-3">
          {list.map(app => {
            const soon = isSoon(app);
            return (
            <div key={app.id} className="flex items-center gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
              <img src={app.icon} alt="" className="w-14 h-14 md:w-16 md:h-16 rounded-2xl flex-none" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-base md:text-lg">{app.name}</p>
                <p className="text-xs md:text-sm text-white/55">{soon ? <><span className="font-semibold" style={{ color: app.color }}>{app.soonLine}</span>{app.soonRest}</> : app.line}</p>
              </div>
              <button onClick={() => open(app)}
                className="flex-none inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-bold text-black active:scale-95 transition"
                style={{ backgroundColor: app.color }}>
                {soon ? <><Bell className="w-4 h-4" />Notify me</> : <>Open <ArrowRight className="w-4 h-4" /></>}
              </button>
            </div>
            );
          })}
        </div>

        <div className="mt-6 p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex gap-3">
          <Smartphone className="w-5 h-5 text-white/60 flex-none mt-0.5" />
          <div className="text-sm text-white/65">
            <p className="font-semibold text-white">Put an app on your home screen</p>
            {isIOS
              ? <p className="mt-1">Open the app, tap Share, then Add to Home Screen.</p>
              : <p className="mt-1">Open the app, then tap Install in your browser menu (the three dots).</p>}
            {canInstall && (
              <button onClick={async () => { canInstall.prompt(); await canInstall.userChoice.catch(() => {}); setCanInstall(null); }}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 text-white text-sm font-semibold">
                <Download className="w-4 h-4" /> Install Feelz Machine
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
