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

// G.I.L.L.'s own scenes, shot in the game: they take turns behind its banner with a slow zoom.
const GILL_SCENES = ['p1', 'p2'].map(n => `${GILL}posters/${n}.webp`);

function GillScenes({ className = '' }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setShown(s => (s + 1) % GILL_SCENES.length), 5000);
    return () => clearInterval(t);
  }, []);
  return GILL_SCENES.map((src, i) => (
    <img key={src} src={src} alt="" loading={i < 2 ? 'eager' : 'lazy'}
      className={`${className} object-cover transition-opacity duration-[1500ms] ${i === shown ? 'opacity-100 fg-kenburns' : 'opacity-0'}`} />
  ));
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
    <a href={`${GILL}mapmaker.html`} onClick={(e) => e.stopPropagation()}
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
      <div className="max-w-6xl mx-auto px-8 pt-8 pb-10">
        {/* ── G.I.L.L. ───────────────────────────────────────────────────── */}
        {GAMES.filter(g => g.status).map(g => (
          <section key={g.id} className="relative h-[460px] rounded-3xl overflow-hidden border border-amber-300/25 group cursor-pointer" onClick={() => go(g.href)}>
            {g.id === 'gill'
              ? <GillScenes className="absolute inset-y-0 right-0 w-[78%] h-full" />
              : <img src={g.image} alt="" loading="lazy" className="absolute inset-y-0 right-0 w-[78%] h-full object-cover fg-drift" />}
            <div className="absolute inset-0 bg-gradient-to-r from-black via-black/60 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
            <div className="relative h-full p-10 flex flex-col justify-center max-w-lg">
              <span className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400 text-black text-[10px] font-black tracking-[0.25em] uppercase">
                <Radio className="w-3.5 h-3.5" /> {g.status}
              </span>
              <h2 className="mt-4 text-[72px] leading-[0.85] font-black italic tracking-tight uppercase fg-title">{g.title}</h2>
              <p className="mt-3 text-[12px] font-bold tracking-[0.3em] text-amber-200/90 uppercase">{g.tagline}</p>
              <p className="mt-3 text-sm text-white/75 leading-relaxed">{g.description}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {g.tags.map(({ icon: Icon, text }) => (
                  <span key={text} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/50 backdrop-blur border border-white/[0.12] text-[11px] text-white/85">
                    <Icon className="w-3.5 h-3.5 text-amber-300" /> {text}
                  </span>
                ))}
              </div>
              <button type="button" onClick={(e) => { e.stopPropagation(); go(g.href); }}
                className="fg-play mt-6 self-start inline-flex items-center gap-2 px-8 py-4 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black text-base font-black tracking-wide">
                <Play className="w-5 h-5 fill-black" /> PLAY {g.title}
              </button>
              {g.id === 'gill' && <MapBuilderButton className="mt-3 self-start" />}
              {g.id === 'gill' && <PlayingNow className="mt-3" />}
              <p className="mt-3 text-[11px] text-white/45">Free for everyone. New things land every week.{g.id === 'gill' && ` ${PLAY_NOTE}`}</p>
            </div>
          </section>
        ))}

      </div>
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
              <button type="button" onClick={() => go(RUN)}
                className="fg-play inline-flex items-center gap-2 px-8 py-4 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black text-base font-black tracking-wide">
                <Play className="w-5 h-5 fill-black" /> PLAY NOW
              </button>
              <button type="button" onClick={() => go(`${RUN}?mission=${current.id}`)}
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

/* Phones: a moving poster for Feelz Run with its Play button up top, then each game as a big
   poster card you tap to play, then what's coming. */
function PhoneGames({ open }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setShown(s => (s + 1) % MISSIONS.length), 4500);
    return () => clearInterval(t);
  }, []);
  const run = GAMES[0];
  return (
    <div className="md:hidden">
      <div className="px-5 pt-5 pb-6">
        {/* The other games, as posters */}
        {GAMES.slice(1).map(g => (
          <button key={g.id} type="button" onClick={() => open(g)}
            className="block w-full text-left relative aspect-[4/5] rounded-3xl overflow-hidden border border-amber-300/25">
            {g.id === 'gill'
              ? <GillScenes className="absolute inset-0 w-full h-full" />
              : <img src={g.image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover fg-drift" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/35 to-transparent" />
            {g.status && (
              <span className="absolute top-4 left-4 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-black text-[10px] font-black tracking-[0.2em] uppercase">
                <Radio className="w-3 h-3" /> {g.status}
              </span>
            )}
            <div className="absolute left-5 right-5 bottom-5">
              <p className="text-[10px] uppercase tracking-[0.25em] text-amber-200/90 font-bold">{g.tagline}</p>
              <p className="mt-1 text-[44px] leading-[0.9] font-black italic uppercase fg-title">{g.title}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {g.tags.map(({ icon: Icon, text }) => (
                  <span key={text} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur border border-white/[0.1] text-[10px] text-white/85">
                    <Icon className="w-3 h-3 text-amber-300" /> {text}
                  </span>
                ))}
              </div>
              <span className="mt-4 w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-full bg-white text-black text-sm font-black tracking-wide">
                <Play className="w-4 h-4 fill-black" /> PLAY {g.title}
              </span>
              {g.id === 'gill' && <p className="mt-2 text-center text-[10px] text-white/55">{PLAY_NOTE} <PlayingNow className="ml-1" /></p>}
            </div>
          </button>
        ))}
        {GAMES.slice(1).some(g => g.id === 'gill') && <MapBuilderButton className="mt-3 w-full" />}

      </div>
      {/* Feelz Run */}
      <section className="relative h-[78svh] min-h-[520px] overflow-hidden" onClick={() => open(run)}>
        {MISSIONS.map((m, i) => (
          <img key={m.id} src={m.painting} alt="" loading={i < 2 ? 'eager' : 'lazy'}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-[1500ms] ${i === shown ? 'opacity-100 fg-kenburns' : 'opacity-0'}`} />
        ))}
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-black/30" />
        <div className="absolute inset-0 fg-scan pointer-events-none opacity-30" />
        <div className="absolute right-0 bottom-28 opacity-95 pointer-events-none"><DancingKoda height={250} /></div>
        <div className="absolute left-5 right-5 top-6 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-300/30 bg-black/50 backdrop-blur text-[10px] font-bold tracking-[0.25em] text-amber-200 uppercase">
            <Gamepad2 className="w-3.5 h-3.5" /> Feelz Games
          </span>
          <span className="px-2.5 py-1 rounded-full bg-black/50 backdrop-blur text-[10px] font-bold text-white/80">Mission {MISSIONS[shown].n}</span>
        </div>
        <div className="absolute left-5 right-5 bottom-8">
          <h1 className="text-[64px] leading-[0.85] font-black italic tracking-tight uppercase">
            <span className="fg-title">Feelz</span><br /><span className="text-white">Run.</span>
          </h1>
          <p className="mt-3 text-[11px] font-bold tracking-[0.3em] text-amber-200/90 uppercase">Run the album. Beat the song.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {run.tags.map(({ icon: Icon, text }) => (
              <span key={text} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur border border-white/[0.1] text-[10px] text-white/85">
                <Icon className="w-3 h-3 text-amber-300" /> {text}
              </span>
            ))}
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); open(run); }}
            className="fg-play mt-5 w-full inline-flex items-center justify-center gap-2 py-4 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-black text-base font-black tracking-wide">
            <Play className="w-5 h-5 fill-black" /> PLAY NOW
          </button>
        </div>
      </section>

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
      <PhoneGames open={open} />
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
        @media (prefers-reduced-motion: reduce) { .fg-dance, .fg-kenburns, .fg-play, .fg-drift { animation: none; } }
      `}</style>
    </div>
  );
}
