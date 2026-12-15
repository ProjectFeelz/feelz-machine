// src/pages/GamesPage.js
//
// Feelz Games, at /games: every game on Feelz Machine in one place.
//
// Phones get a stack of big game cards, each one a poster with its own Play
// button. G.I.L.L. comes first, then Feelz Run (a moving hero on bigger
// screens), then the games still to come. Missions, leaderboards and artist
// levels live inside each game.
//
// Each game is one entry in GAMES below. A game that lives outside the React
// app (Feelz Run is a static game in public/run) opens with a full page load,
// which keeps it inside the installed app's window because it is the same site.
// Adding a game later is adding an entry here.

import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import {
  Gamepad2, Play, Users, Music, Sparkles, Ticket, Radio, Lock, ChevronRight, Map as MapIcon, Swords,
} from 'lucide-react';

const RUN = '/run/';
const GILL = '/gill/';

// The painting each mission opens on: the hero shows these on their own, with dancing Koda in front.
const PAINTINGS = [
  'm1-loc-01-thoroughfare', 'm2-loc-02-street-crossing', 'm3-loc-01-market-night', 'm4-loc-01-loading-docks', 'm5-loc-02-crowded-promenade',
  'm6-loc-01-fountain-dusk', 'm7-loc-01-rain-alley', 'm8-loc-01-plaza-fountain-day', 'm9-loc-03-middle-city-rooftops', 'm10-loc-03-street-shrines',
  'm2-loc-04-checkpoint-vent', 'm12-loc-01-outer-wall-tunnel', 'm13-loc-01-cracked-fountain', 'm14-loc-01-rose-terraces', 'm15-loc-03-mud-return',
];

const MISSIONS = [
  'Against The Storm', 'Get Out The Way', 'Ghetto Gospel', 'Blessings', 'Chemistry',
  'God Is My Woman', 'Close To My Heart', 'Patience', "Head's Up", 'I Pray',
  'Letting Off Steam', 'My Brothers', 'Roses & Butterflies', 'Shine Olive Gem', 'Thugs In Love',
].map((title, i) => {
  const id = 'm' + String(i + 1).padStart(2, '0');
  return { id, n: String(i + 1).padStart(2, '0'), title, image: `${RUN}assets/missions/${id}.webp`, painting: `${RUN}assets/worlds/loc/${PAINTINGS[i]}.webp` };
});

const GAMES = [
  {
    id: 'feelz-run',
    title: 'Feelz Run',
    tagline: 'Run the album',
    description: 'A platformer set to the songs of First Impressions Last Longest. Beat each part of the song to its checkpoint, collect records and notes, and turn them into money off songs on Feelz Machine.',
    image: `${RUN}assets/missions/m01.webp`,
    href: RUN,
    external: true,
    tags: [
      { icon: Music, text: '15 missions' },
      { icon: Users, text: 'Online co-op for up to 6' },
      { icon: Sparkles, text: 'Artist runs' },
    ],
  },
  {
    id: 'gill',
    title: 'G.I.L.L.',
    tagline: 'Good Intentions Last Longest, by Big Feelz',
    description: 'An open city set to the songs of Big Feelz. Bring each quadrant back to life to the music, roam free, ride, build, and play together with your family and friends.',
    image: `${GILL}cover-action.webp`,
    href: GILL,
    external: true,
    status: 'Live · Updated often',
    tags: [
      { icon: MapIcon, text: 'Open city' },
      { icon: Swords, text: 'Ride, fight, work' },
      { icon: Users, text: 'Play together' },
    ],
  },
];

// G.I.L.L.'s own scenes, shot in the game: Koda at it, each with its word, taking turns behind the banner.
const GILL_SCENES = [
  { src: `${GILL}posters/a-drive.webp`, word: 'Drive', line: 'Take any car on the street' },
  { src: `${GILL}posters/a-ride.webp`, word: 'Ride & farm', line: 'Horses, fields, your own farm' },
  { src: `${GILL}posters/a-fight.webp`, word: 'Fight', line: 'Take the city back' },
];

function useScene(n, ms = 4500) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) return undefined;
    const t = setInterval(() => setShown(s => (s + 1) % n), ms);
    return () => clearInterval(t);
  }, [n, ms]);
  return [shown, setShown];
}

function GillScenes({ className = '', shown }) {
  return GILL_SCENES.map((s, i) => (
    <img key={s.src} src={s.src} alt="" loading={i < 2 ? 'eager' : 'lazy'}
      className={`${className} object-cover transition-opacity duration-[1200ms] ${i === shown ? 'opacity-100 fg-kenburns' : 'opacity-0'}`} />
  ));
}

// The word for what Koda is doing in the scene behind it: big, slanted, in G.I.L.L.'s own violet
function SceneWord({ shown, className = '' }) {
  const s = GILL_SCENES[shown];
  return (
    <div key={s.word} className={`gl-word ${className}`}>
      <p className="gl-big">{s.word}</p>
      <p className="mt-1 text-[11px] md:text-xs font-bold tracking-[0.25em] uppercase text-[#c9b2ff]">{s.line}</p>
    </div>
  );
}

// Every game page item a controller can reach carries data-pad. The d-pad or left stick moves between them by
// where they sit on screen, A (or Cross) opens the one that's lit, B goes back. Only on this page.
function usePadNav() {
  useEffect(() => {
    let raf = 0, last = 0, focus = null, prev = {};
    const items = () => [...document.querySelectorAll('[data-pad]')].filter(el => el.offsetParent !== null);
    const light = el => { if (focus) focus.classList.remove('pad-on'); focus = el; if (el) { el.classList.add('pad-on'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } };
    const move = (dx, dy) => {
      const list = items(); if (!list.length) return;
      if (!focus || !list.includes(focus)) { light(list[0]); return; }
      const a = focus.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      let best = null, bd = Infinity;
      for (const el of list) { if (el === focus) continue; const r = el.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay;
        const along = x * dx + y * dy; if (along <= 4) continue; const side = Math.abs(x * dy - y * dx), d = along + side * 2.5; if (d < bd) { bd = d; best = el; } }
      if (best) light(best);
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []; if (!pads.length) return;
      const g = pads[0], b = i => !!(g.buttons[i] && g.buttons[i].pressed), ax = g.axes[0] || 0, ay = g.axes[1] || 0;
      const now = { up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6, a: b(0), back: b(1) };
      const fresh = k => now[k] && !prev[k], held = k => now[k] && t - last > 260;
      if (fresh('up') || held('up')) { move(0, -1); last = t; } else if (fresh('down') || held('down')) { move(0, 1); last = t; }
      else if (fresh('left') || held('left')) { move(-1, 0); last = t; } else if (fresh('right') || held('right')) { move(1, 0); last = t; }
      if (fresh('a')) { if (focus) focus.click(); else move(0, 1); }
      if (fresh('back')) window.history.back();
      prev = now;
    };
    const connect = () => { if (!focus) move(0, 1); };
    window.addEventListener('gamepadconnected', connect);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('gamepadconnected', connect); if (focus) focus.classList.remove('pad-on'); };
  }, []);
}

// Choose your game: the two side by side (stacked on a phone), each in its own colours, so they read as two
// different games at a glance.
function GamePicker({ open }) {
  const [shown] = useScene(GILL_SCENES.length);
  const gill = GAMES.find(g => g.id === 'gill'), run = GAMES.find(g => g.id === 'feelz-run');
  return (
    <section className="px-5 md:px-8 pt-5 md:pt-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-white/15 bg-white/[0.04] text-[10px] font-bold tracking-[0.25em] text-white/70 uppercase">
          <Gamepad2 className="w-3.5 h-3.5" /> Feelz Games
        </span>
        <span className="hidden md:inline text-[11px] text-white/40">Got a controller? Use the d-pad and A.</span>
      </div>
      <div className="mt-4 grid md:grid-cols-[1.35fr_1fr] gap-4 md:gap-5">
        {/* G.I.L.L.: violet and teal, the open city */}
        <button type="button" data-pad onClick={() => open(gill)}
          className="gl-card relative block text-left rounded-3xl overflow-hidden aspect-[4/5] md:aspect-auto md:h-[520px] focus:outline-none">
          <GillScenes className="absolute inset-0 w-full h-full" shown={shown} />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0614] via-[#0b0614]/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0b0614]/70 via-transparent to-transparent" />
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#59f0d0] text-[#0b0614] text-[10px] font-black tracking-[0.2em] uppercase">
              <Radio className="w-3 h-3" /> {gill.status}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-black/50 backdrop-blur text-[10px] font-black tracking-[0.2em] text-[#c9b2ff] uppercase">Open city</span>
          </div>
          <div className="absolute left-5 right-5 md:left-8 bottom-5 md:bottom-8">
            <SceneWord shown={shown} />
            <p className="mt-4 text-[52px] md:text-[76px] leading-[0.85] font-black uppercase gl-title">{gill.title}</p>
            <p className="mt-2 text-[10px] md:text-[11px] uppercase tracking-[0.3em] text-white/70 font-bold">{gill.tagline}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {gill.tags.map(({ icon: Icon, text }) => (
                <span key={text} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur border border-[#b48cff]/30 text-[10px] text-white/90">
                  <Icon className="w-3 h-3 text-[#59f0d0]" /> {text}
                </span>
              ))}
            </div>
            <span className="gl-play mt-4 w-full md:w-auto inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full text-[#0b0614] text-sm md:text-base font-black tracking-wide">
              <Play className="w-4 h-4 fill-[#0b0614]" /> PLAY G.I.L.L.
            </span>
            <p className="mt-2 text-[10px] text-white/55">{PLAY_NOTE} <PlayingNow className="ml-1" /></p>
          </div>
        </button>
        {/* Feelz Run: amber, the platformer */}
        <button type="button" data-pad onClick={() => open(run)}
          className="fr-card relative block text-left rounded-3xl overflow-hidden aspect-[4/5] md:aspect-auto md:h-[520px] focus:outline-none">
          <img src={run.image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover fg-drift" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-black/10" />
          <div className="absolute inset-0 fg-scan pointer-events-none opacity-30" />
          <div className="absolute right-0 bottom-28 md:bottom-32 pointer-events-none"><DancingKoda height={230} /></div>
          <div className="absolute top-4 left-4 right-4 flex items-center justify-end">
            <span className="px-2.5 py-1 rounded-full bg-black/50 backdrop-blur text-[10px] font-black tracking-[0.2em] text-amber-200 uppercase">Platformer</span>
          </div>
          <div className="absolute left-5 right-5 bottom-5 md:bottom-8">
            <p className="text-[48px] md:text-[60px] leading-[0.85] font-black italic uppercase"><span className="fg-title">Feelz</span> <span className="text-white">Run.</span></p>
            <p className="mt-2 text-[10px] md:text-[11px] uppercase tracking-[0.3em] text-amber-200/90 font-bold">Run the album. Beat the song.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {run.tags.map(({ icon: Icon, text }) => (
                <span key={text} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur border border-white/[0.1] text-[10px] text-white/85">
                  <Icon className="w-3 h-3 text-amber-300" /> {text}
                </span>
              ))}
            </div>
            <span className="fg-play mt-4 w-full md:w-auto inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black text-sm md:text-base font-black tracking-wide">
              <Play className="w-4 h-4 fill-black" /> PLAY FEELZ RUN
            </span>
          </div>
        </button>
      </div>
      <div className="mt-3"><MapBuilderButton className="w-full md:w-auto" /></div>
    </section>
  );
}

// The map builder for G.I.L.L.: only platform admins see the way in. The page itself also checks before saving.
function useIsAdmin() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data: s } = await supabase.auth.getSession(); if (!s || !s.session) return;
        const { data } = await supabase.rpc('is_platform_admin'); if (live) setAdmin(data === true);
      } catch (e) { /* not an admin */ }
    })();
    return () => { live = false; };
  }, []);
  return admin;
}
function MapBuilderButton({ className = '' }) {
  const admin = useIsAdmin();
  if (!admin) return null;
  return (
    <a href={`${GILL}mapmaker.html`} data-pad onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-black/60 backdrop-blur border border-amber-300/50 text-amber-200 text-sm font-black tracking-wide hover:bg-black/80 ${className}`}>
      <MapIcon className="w-4 h-4" /> MAP BUILDER
    </a>
  );
}

// How many people are in G.I.L.L. right now: every open game joins one presence channel.
// One channel for the whole page, however many places show the count: the realtime client hands
// back the same channel for the same name, and a second listener can't be added once it has joined.
const playing = { ch: null, n: 0, subs: new Set() };
function usePlaying() {
  const [n, setN] = useState(playing.n);
  useEffect(() => {
    playing.subs.add(setN);
    if (!playing.ch) {
      try {
        const ch = supabase.channel('ghosthouse-online');
        ch.on('presence', { event: 'sync' }, () => {
          playing.n = Object.keys(ch.presenceState()).length;
          playing.subs.forEach(f => f(playing.n));
        }).subscribe();
        playing.ch = ch;
      } catch (e) { /* the count is a nicety: the page never fails over it */ }
    }
    return () => {
      playing.subs.delete(setN);
      if (!playing.subs.size && playing.ch) { supabase.removeChannel(playing.ch); playing.ch = null; }
    };
  }, []);
  return n;
}

function PlayingNow({ className = '' }) {
  const n = usePlaying();
  if (!n) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300 ${className}`}>
      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> {n} playing now
    </span>
  );
}

const PLAY_NOTE = 'Runs best on newer phones and on PC.';

const COMING = 1;   // empty spaces on the phone shelf, so it reads as a catalogue that grows

const FEATURES = [
  { icon: Users,  title: 'Online co-op',        text: 'Up to 6 friends, one mission, each on their own phone.' },
  { icon: Music,  title: 'Run to the song',     text: 'Every part of the song is a checkpoint. Beat the music there.' },
  { icon: Ticket, title: 'Money off music',     text: 'Spend the credits you win on songs by your favourite artists.' },
  { icon: Radio,  title: 'Every finish counts', text: 'Finish a mission signed in and it counts as a stream for the artist.' },
];

function go(href) { window.location.href = href; }

/* Koda dancing, straight from the game's own finish-screen sheets (16 frames of 295 x 520 each).
   He runs through every dance in the game: Two-Step, B-Boy, Swing and Robot, two loops each. */
const KODA_DANCES = ['default', 'bboy', 'swing', 'robot'];
const danceSrc = (name) => `${RUN}assets/sprites/dance3d-${name}.webp`;

function DancingKoda({ height = 340 }) {
  const w = Math.round(height * 295 / 520);
  const [step, setStep] = useState(0);
  useEffect(() => {
    KODA_DANCES.forEach((name) => { const im = new Image(); im.src = danceSrc(name); });
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) return undefined;
    const t = setInterval(() => setStep((v) => (v + 1) % KODA_DANCES.length), 3200);
    return () => clearInterval(t);
  }, []);
  const name = KODA_DANCES[step];
  return (
    <div className="relative" style={{ width: w, height }}>
      <div className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[140%] h-10 rounded-[50%] bg-amber-400/25 blur-2xl" />
      <div key={name} className="absolute inset-0 fg-dance"
        style={{
          backgroundImage: `url(${danceSrc(name)})`,
          backgroundSize: `${w * 16}px ${height}px`,
          '--fg-dance-end': `-${w * 16}px`,
        }} />
    </div>
  );
}

/* The full games page, for tablets and computers. */
function DesktopGames() {
  const [shown, setShown] = useState(0);            // which mission's painting is behind the hero

  useEffect(() => {
    const t = setInterval(() => setShown(s => (s + 1) % MISSIONS.length), 5000);
    return () => clearInterval(t);
  }, []);

  const current = MISSIONS[shown];

  return (
    <div className="hidden md:block">
      <div className="pt-8" />
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative h-[560px] overflow-hidden">
        {MISSIONS.map((m, i) => (
          <img key={m.id} src={m.painting} alt="" loading={i < 2 ? 'eager' : 'lazy'}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ${i === shown ? 'opacity-100 fg-kenburns' : 'opacity-0'}`} />
        ))}
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/75 to-black/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-black/40" />
        <div className="absolute inset-0 fg-scan pointer-events-none opacity-40" />

        <div className="relative h-full max-w-6xl mx-auto px-8 flex items-center">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-300/30 bg-amber-400/10 text-[10px] font-bold tracking-[0.25em] text-amber-200 uppercase">
              <Gamepad2 className="w-3.5 h-3.5" /> Feelz Games
            </span>
            <h1 className="mt-4 text-[88px] leading-[0.85] font-black italic tracking-tight uppercase">
              <span className="fg-title">Feelz</span><br /><span className="text-white">Run.</span>
            </h1>
            <p className="mt-4 text-[13px] font-bold tracking-[0.3em] text-amber-200/90 uppercase">Run the album. Beat the song.</p>
            <p className="mt-3 text-sm text-white/65 leading-relaxed max-w-md">
              A platformer set to the songs of First Impressions Last Longest. Every part of the song is a checkpoint.
              Get there before the music does, with up to five friends.
            </p>
            <div className="mt-7 flex items-center gap-3">
              <button type="button" data-pad onClick={() => go(RUN)}
                className="fg-play inline-flex items-center gap-2 px-8 py-4 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black text-base font-black tracking-wide">
                <Play className="w-5 h-5 fill-black" /> PLAY NOW
              </button>
              <button type="button" data-pad onClick={() => go(`${RUN}?mission=${current.id}`)}
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full border border-white/20 bg-black/40 backdrop-blur text-sm font-bold hover:border-amber-300/50 transition">
                Mission {current.n} · {current.title} <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {GAMES[0].tags.map(({ icon: Icon, text }) => (
                <span key={text} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/[0.08] text-[11px] text-white/75">
                  <Icon className="w-3.5 h-3.5 text-amber-300" /> {text}
                </span>
              ))}
            </div>
          </div>
          <div className="hidden lg:flex flex-1 justify-end items-end self-end pb-6 pr-6">
            <DancingKoda height={380} />
          </div>
        </div>

        {/* which painting is showing */}
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex gap-1.5">
          {MISSIONS.map((m, i) => (
            <button key={m.id} type="button" aria-label={`Show mission ${m.n}`} onClick={() => setShown(i)}
              className={`h-1.5 rounded-full transition-all ${i === shown ? 'w-6 bg-amber-300' : 'w-1.5 bg-white/30 hover:bg-white/60'}`} />
          ))}
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-8">
        {/* ── What it is ─────────────────────────────────────────────────── */}
        <section className="-mt-10 relative grid grid-cols-4 gap-4">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-2xl border border-white/[0.08] bg-[#0d0d10]/95 backdrop-blur p-5 hover:border-amber-300/30 transition">
              <div className="w-10 h-10 rounded-xl bg-amber-400/15 flex items-center justify-center">
                <Icon className="w-5 h-5 text-amber-300" />
              </div>
              <p className="mt-3 text-sm font-black">{title}</p>
              <p className="mt-1 text-xs text-white/50 leading-relaxed">{text}</p>
            </div>
          ))}
        </section>

        {/* ── What is coming ─────────────────────────────────────────────── */}
        <section className="mt-14 rounded-3xl border border-white/[0.08] overflow-hidden relative">
          <div className="absolute inset-0 bg-gradient-to-r from-amber-500/10 via-fuchsia-500/10 to-sky-500/10" />
          <div className="relative p-8 flex items-center gap-8">
            <div className="flex-1">
              <p className="text-[10px] font-bold tracking-[0.3em] text-white/50 uppercase">Next on Feelz Games</p>
              <h2 className="text-2xl font-black mt-1">More games are on the way</h2>
              <p className="text-sm text-white/55 mt-2 max-w-md">New games played to the music, built on the same engine as Feelz Run, so your account and progress come with you.</p>
            </div>
            <div className="flex gap-3">
              {['m08', 'm13'].map((id, i) => (
                <div key={id} className="relative w-36 aspect-[3/4] rounded-2xl overflow-hidden border border-white/[0.1]">
                  <img src={`${RUN}assets/missions/${id}.webp`} alt="" className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-60" />
                  <div className="absolute inset-0 bg-black/40" />
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <Lock className="w-6 h-6 text-white/70" />
                    <p className="mt-2 text-xs font-black tracking-[0.3em] text-white/60">GAME {String(i + 3).padStart(2, '0')}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <p className="mt-8 text-[11px] text-white/35 leading-relaxed">
          Feelz Games use flashing lights and screen shake. If you or anyone in your family has had seizures, read the
          {' '}<a href="/terms-of-use" className="underline text-white/55">health note in our Terms</a> before playing.
        </p>
      </div>

    </div>
  );
}

/* Phones: under the two games, what's coming. */
function PhoneGames() {
  return (
    <div className="md:hidden">
      <div className="pt-6" />
      <div className="px-5">
        {/* What's coming */}
        <p className="mt-8 text-[10px] font-bold tracking-[0.3em] text-white/45 uppercase">Next on Feelz Games</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {['m08', 'm13'].slice(0, COMING + 1).map((id, i) => (
            <div key={id} className="relative aspect-[3/4] rounded-2xl overflow-hidden border border-white/[0.1]">
              <img src={`${RUN}assets/missions/${id}.webp`} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-60" />
              <div className="absolute inset-0 bg-black/40" />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <Lock className="w-6 h-6 text-white/70" />
                <p className="mt-2 text-xs font-black tracking-[0.3em] text-white/60">GAME {String(i + 3).padStart(2, '0')}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="mt-6 text-[11px] text-white/35 leading-relaxed">
          Feelz Games use flashing lights and screen shake. If you or anyone in your family has had seizures, read the
          {' '}<a href="/terms-of-use" className="underline text-white/55">health note in our Terms</a> before playing.
        </p>
      </div>
    </div>
  );
}

export default function GamesPage() {
  const navigate = useNavigate();
  usePadNav();
  const open = (g) => {
    if (g.external) window.location.href = g.href;
    else navigate(g.href);
  };

  return (
    <div className="min-h-screen bg-black text-white pb-28 overflow-x-hidden">
      <Helmet>
        <title>Feelz Games · Feelz Machine</title>
        <meta name="description" content="Games on Feelz Machine, played to the music." />
      </Helmet>
      <GamePicker open={open} />
      <PhoneGames />
      <DesktopGames />
      <style>{`
        @keyframes fgDance { to { background-position: var(--fg-dance-end) 0; } }
        .fg-dance { animation: fgDance 1.6s steps(16) infinite; background-repeat: no-repeat; }
        @keyframes fgKen { from { transform: scale(1.04); } to { transform: scale(1.14) translateX(-1.5%); } }
        .fg-kenburns { animation: fgKen 9s ease-out both; }
        @keyframes fgDrift { from { transform: scale(1.06) translateX(0); } to { transform: scale(1.12) translateX(-2%); } }
        .fg-drift { animation: fgDrift 14s ease-in-out infinite alternate; }
        .fg-title {
          background: linear-gradient(180deg, #fde68a 0%, #f59e0b 60%, #b45309 100%);
          -webkit-background-clip: text; background-clip: text; color: transparent;
          filter: drop-shadow(0 4px 0 #3a2206) drop-shadow(0 0 28px rgba(245, 158, 11, 0.35));
          padding-right: 0.08em;
        }
        .fg-scan { background: repeating-linear-gradient(0deg, rgba(0,0,0,0.25) 0 1px, transparent 1px 3px); }
        @keyframes fgPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(251,191,36,0.55), 0 10px 30px -8px rgba(251,191,36,0.6); } 50% { box-shadow: 0 0 0 10px rgba(251,191,36,0), 0 10px 30px -8px rgba(251,191,36,0.6); } }
        .fg-play { animation: fgPulse 2.2s ease-in-out infinite; transition: transform .15s; }
        .fg-play:hover { transform: translateY(-1px) scale(1.02); }
        .gl-card { box-shadow: 0 0 0 1px rgba(180,140,255,.35), 0 20px 60px -20px rgba(124,43,208,.6); background: #0b0614; }
        .fr-card { box-shadow: 0 0 0 1px rgba(252,211,77,.3), 0 20px 60px -24px rgba(245,158,11,.45); background: #000; }
        .gl-title { color: #fff; letter-spacing: -0.01em; text-shadow: 0 0 24px rgba(180,140,255,.65), 0 4px 0 #3b1a6e; }
        .gl-big { font-weight: 900; font-style: italic; text-transform: uppercase; line-height: .85; font-size: clamp(40px, 8vw, 84px);
          background: linear-gradient(180deg, #e9dcff 0%, #b48cff 55%, #59f0d0 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
          filter: drop-shadow(0 4px 0 #2a0f55); transform: skewX(-6deg); padding-right: .1em; }
        @keyframes glIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .gl-word { animation: glIn .6s cubic-bezier(.2,.8,.2,1) both; }
        .gl-play { background: linear-gradient(180deg, #8ff7e0, #59f0d0); box-shadow: 0 10px 30px -8px rgba(89,240,208,.6); transition: transform .15s; }
        .gl-card:hover .gl-play, .gl-card.pad-on .gl-play { transform: translateY(-1px) scale(1.03); }
        .pad-on { outline: 3px solid #59f0d0 !important; outline-offset: 3px; transform: scale(1.015); transition: transform .15s; }
        @media (prefers-reduced-motion: reduce) { .fg-dance, .fg-kenburns, .fg-play, .fg-drift, .gl-word { animation: none; } }
      `}</style>
    </div>
  );
}
