// src/pages/WrappedPage.js
//
// Feelz Machine Wrapped for the year, played as a story: tap the right side
// for the next slide, the left side to go back, hold to pause. Each person's
// top song plays underneath once they tap Start.
//
// /wrapped/:code  opens one person's Wrapped (public unless they hid it)
// /wrapped/me     opens your own
// ?hide=1         opens your own with the Hide from Stories switch ready
//
// From the Stories row the next person's Wrapped starts when one ends
// (location.state.queue holds the codes in order).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { X, Volume2, VolumeX, Share2, Play, EyeOff, Eye, Music, Sparkles } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';

const SLIDE_MS = 6500;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Lime, teal, blue, violet and emerald: the Feelz look, no pinks or browns.
const BG = [
  'radial-gradient(120% 80% at 20% 10%, #8AA82C 0%, #2d3a0e 45%, #0a0c06 100%)',
  'radial-gradient(120% 80% at 80% 0%, #14b8a6 0%, #0b3b37 45%, #05100f 100%)',
  'radial-gradient(120% 80% at 10% 90%, #3b82f6 0%, #10264d 50%, #060a14 100%)',
  'radial-gradient(120% 80% at 90% 80%, #7c3aed 0%, #2a1458 50%, #0a0614 100%)',
  'radial-gradient(120% 80% at 50% 0%, #10b981 0%, #083d2c 50%, #04100c 100%)',
];
const n = v => Number(v || 0).toLocaleString('en-ZA');
const hourLabel = h => { if (h == null) return null; const hh = ((h + 11) % 12) + 1; return hh + (h < 12 ? ' AM' : ' PM'); };
const hourWord = h => (h == null ? '' : h < 5 ? 'a late-night listener' : h < 12 ? 'a morning listener' : h < 17 ? 'an afternoon listener' : h < 21 ? 'an evening listener' : 'a night owl');

function Big({ children }) { return <div className="text-[64px] leading-none font-black tracking-tight">{children}</div>; }
function Kicker({ children }) { return <p className="text-xs font-bold uppercase tracking-[0.22em] text-white/70">{children}</p>; }
function Cover({ src, round, size = 'w-48 h-48' }) {
  return src
    ? <img src={src} alt="" className={`${size} object-cover shadow-2xl ${round ? 'rounded-full' : 'rounded-2xl'}`} />
    : <div className={`${size} ${round ? 'rounded-full' : 'rounded-2xl'} bg-white/10 flex items-center justify-center`}><Music className="w-12 h-12 text-white/60" /></div>;
}
function Row({ i, img, title, sub, plays, round }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="w-6 text-right font-black text-white/60">{i}</span>
      {img ? <img src={img} alt="" className={`w-11 h-11 object-cover ${round ? 'rounded-full' : 'rounded-lg'}`} /> : <div className={`w-11 h-11 bg-white/10 ${round ? 'rounded-full' : 'rounded-lg'}`} />}
      <div className="min-w-0 flex-1"><p className="font-bold truncate">{title}</p>{sub && <p className="text-xs text-white/60 truncate">{sub}</p>}</div>
      <span className="text-xs font-semibold text-white/70">{n(plays)} plays</span>
    </div>
  );
}

function buildSlides(w) {
  const p = w.payload || {}, a = w.artist, year = w.year, first = (w.name || '').split(' ')[0] || 'Your';
  const s = [];
  const listener = (p.plays || 0) > 0;
  s.push(<div className="text-center"><Kicker>Feelz Machine Wrapped</Kicker><div className="mt-6 text-6xl font-black leading-[0.95]">{year}</div><p className="mt-4 text-2xl font-bold">{w.name}</p><p className="mt-2 text-white/70">{listener ? 'This is the year you heard.' : 'This is the year your music was heard.'}</p></div>);
  if (listener) {
    s.push(<div><Kicker>You listened for</Kicker><Big>{n(p.minutes)}</Big><p className="text-2xl font-bold mt-1">minutes</p><p className="mt-6 text-white/80">That is {n(p.plays)} plays across {n(p.days)} days.{p.streak > 1 ? ` Your longest run was ${p.streak} days in a row.` : ''}</p></div>);
    if (p.first_play && p.first_play.title) s.push(<div><Kicker>It all started</Kicker><p className="mt-4 text-3xl font-black leading-tight">{new Date(p.first_play.date).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}</p><p className="mt-4 text-white/80">Your first play of the year was</p><p className="text-2xl font-bold mt-1">{p.first_play.title}</p>{p.first_play.artist && <p className="text-white/70">by {p.first_play.artist}</p>}</div>);
    const ta = (p.top_artists || [])[0];
    if (ta) s.push(<div className="flex flex-col items-center text-center"><Kicker>Your number 1 artist</Kicker><div className="mt-6"><Cover src={ta.image} round /></div><p className="mt-5 text-3xl font-black">{ta.name}</p><p className="mt-1 text-white/70">{n(ta.plays)} plays</p></div>);
    if ((p.top_artists || []).length > 1) s.push(<div><Kicker>Your top artists</Kicker><div className="mt-4">{p.top_artists.map((x, i) => <Row key={x.id} i={i + 1} img={x.image} title={x.name} plays={x.plays} round />)}</div></div>);
    const tt = (p.top_tracks || [])[0];
    if (tt) s.push(<div className="flex flex-col items-center text-center"><Kicker>Your song of the year</Kicker><div className="mt-6"><Cover src={tt.cover} size="w-56 h-56" /></div><p className="mt-5 text-3xl font-black leading-tight">{tt.title}</p><p className="text-white/70">{tt.artist}</p><p className="mt-2 text-sm text-white/60">You played it {n(tt.plays)} times</p></div>);
    if ((p.top_tracks || []).length > 1) s.push(<div><Kicker>Your top songs</Kicker><div className="mt-4">{p.top_tracks.map((x, i) => <Row key={x.id} i={i + 1} img={x.cover} title={x.title} sub={x.artist} plays={x.plays} />)}</div></div>);
    if ((p.genres || []).length) s.push(<div><Kicker>Your sound</Kicker><div className="mt-5 flex flex-wrap gap-2">{p.genres.map(g => <span key={g} className="px-4 py-2 rounded-full bg-white/15 text-xl font-black">{g}</span>)}</div>{p.mood && <p className="mt-6 text-lg">Mostly <b>{p.mood}</b>.</p>}<p className="mt-2 text-white/75">{n(p.tracks)} songs by {n(p.artists)} independent artists.</p></div>);
    if (p.peak_hour != null) s.push(<div><Kicker>When you listen</Kicker><Big>{hourLabel(p.peak_hour)}</Big><p className="mt-4 text-xl font-bold">You are {hourWord(p.peak_hour)}.</p>{p.peak_month && <p className="mt-2 text-white/75">{MONTHS[p.peak_month - 1]} was your biggest month.</p>}</div>);
    if (p.first_listens > 0) s.push(<div><Kicker>Early ears</Kicker><Big>{n(p.first_listens)}</Big><p className="mt-3 text-xl font-bold">songs you heard before almost anyone else.</p><p className="mt-3 text-white/75">You found them first.</p></div>);
    s.push(<div><Kicker>Supporter</Kicker><p className="mt-4 text-5xl font-black leading-none">Top {p.top_pct}%</p><p className="mt-3 text-xl font-bold">of Feelz Machine listeners in {year}.</p><p className="mt-4 text-white/75">{p.likes ? `${n(p.likes)} songs liked. ` : ''}{p.follows ? `${n(p.follows)} artists followed. ` : ''}Every play backed an independent artist.</p></div>);
  }
  if (a) {
    s.push(<div className="flex flex-col items-center text-center"><Kicker>{first === 'Your' ? 'Your music' : first + "'s music"} in {year}</Kicker><div className="mt-5"><Cover src={a.image} round size="w-36 h-36" /></div><Big>{n(a.plays)}</Big><p className="text-xl font-bold mt-1">plays</p><p className="mt-3 text-white/80">from {n(a.listeners)} listeners, {n(a.minutes)} minutes of your music.</p></div>);
    if (a.top_track) s.push(<div className="flex flex-col items-center text-center"><Kicker>The one they loved most</Kicker><div className="mt-6"><Cover src={a.top_track.cover} size="w-56 h-56" /></div><p className="mt-5 text-3xl font-black">{a.top_track.title}</p><p className="text-white/70">{n(a.top_track.plays)} plays</p></div>);
    if (a.countries > 0) s.push(<div><Kicker>Heard around the world</Kicker><Big>{n(a.countries)}</Big><p className="text-xl font-bold mt-1">{a.countries === 1 ? 'country' : 'countries'}</p><div className="mt-5 space-y-2">{(a.top_countries || []).map((c, i) => <p key={c} className="text-2xl font-black"><span className="text-white/50 mr-2">{i + 1}</span>{c}</p>)}</div></div>);
    s.push(<div><Kicker>Your people</Kicker><Big>{n(a.new_followers)}</Big><p className="text-xl font-bold mt-1">new followers</p>{a.top_fan_plays > 1 && <p className="mt-4 text-white/80">Your biggest fan played you {n(a.top_fan_plays)} times.</p>}{a.first_listens > 0 && <p className="mt-2 text-white/80">{n(a.first_listens)} people found your songs first, on Feelz Machine.</p>}</div>);
  }
  return s;
}

export default function WrappedPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const { user } = useAuth();
  const [w, setW] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | hidden | missing | signin
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const audio = useRef(null);
  const queue = (loc.state && loc.state.queue) || [];
  const wantHide = new URLSearchParams(loc.search).get('hide') === '1';

  useEffect(() => {
    let off = false;
    setState('loading'); setI(0); setStarted(false);
    (async () => {
      if (code === 'me' && !user) { setState('signin'); return; }
      const { data, error } = await supabase.rpc('wrapped_open', { p_code: code });
      if (off) return;
      if (error || !data) { setState('missing'); return; }
      if (data.hidden) { setState('hidden'); return; }
      setW(data); setState('ready');
      const t = (data.payload && data.payload.top_tracks && data.payload.top_tracks[0]) || (data.artist && data.artist.top_track);
      if (t && t.id) {
        const { data: tr } = await supabase.from('tracks').select('file_url').eq('id', t.id).maybeSingle();
        if (!off && tr && tr.file_url) { const el = new Audio(tr.file_url); el.loop = true; el.volume = 0; el.preload = 'auto'; audio.current = el; }
      }
    })();
    return () => { off = true; if (audio.current) { audio.current.pause(); audio.current = null; } };
  }, [code, user && user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const slides = useMemo(() => (w ? buildSlides(w) : []), [w]);
  const total = slides.length + 1; // + the closing card

  const next = useCallback(() => {
    setI(x => {
      if (x + 1 < total) return x + 1;
      const at = queue.indexOf(w && w.code);
      const nxt = at >= 0 ? queue[at + 1] : null;
      if (nxt) navigate('/wrapped/' + nxt, { state: { queue }, replace: true });
      return x;
    });
  }, [total, queue, w, navigate]);
  const prev = () => setI(x => Math.max(0, x - 1));

  // Time left on this slide, so a pause picks up where it stopped
  const rem = useRef(SLIDE_MS);
  useEffect(() => { rem.current = SLIDE_MS; }, [i]);
  useEffect(() => {
    if (!started || paused || i >= total - 1) return;
    const t0 = Date.now(), t = setTimeout(next, rem.current);
    return () => { clearTimeout(t); rem.current = Math.max(200, rem.current - (Date.now() - t0)); };
  }, [started, paused, i, total, next]);

  useEffect(() => { const el = audio.current; if (el) el.muted = muted; }, [muted]);

  const start = () => {
    setStarted(true);
    const el = audio.current;
    if (el) {
      try { el.currentTime = 30; } catch (e) {}
      el.play().then(() => { let v = 0; const f = setInterval(() => { v = Math.min(0.6, v + 0.05); el.volume = v; if (v >= 0.6) clearInterval(f); }, 120); }).catch(() => {});
    }
  };
  const share = async () => {
    const url = window.location.origin + '/wrapped/' + w.code;
    const text = (w.mine ? 'My ' : w.name + "'s ") + w.year + ' on Feelz Machine';
    try { if (navigator.share) await navigator.share({ title: text, url }); else { await navigator.clipboard.writeText(url); alert('Link copied'); } } catch (e) {}
  };
  const setPublic = async on => {
    setBusy(true);
    const { data } = await supabase.rpc('wrapped_set_public', { p_code: w.code, p_public: on });
    setBusy(false);
    if (data !== null && data !== undefined) setW(x => ({ ...x, is_public: !!data }));
  };

  const shell = inner => (
    <div className="fixed inset-0 z-[200] bg-black flex items-center justify-center">
      <Helmet><title>{w ? `${w.name}'s ${w.year} Wrapped | Feelz Machine` : 'Wrapped | Feelz Machine'}</title><meta name="robots" content="noindex" /></Helmet>
      <div className="relative w-full h-full max-w-[460px] md:h-[min(92vh,860px)] md:rounded-3xl overflow-hidden text-white" style={{ background: BG[i % BG.length], transition: 'background .6s ease' }}>
        {inner}
        <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))} aria-label="Close" className="absolute top-4 right-3 z-30 p-2 rounded-full bg-black/30"><X className="w-5 h-5" /></button>
      </div>
    </div>
  );

  if (state === 'loading') return shell(<div className="h-full flex items-center justify-center"><div className="w-10 h-10 rounded-full border-2 border-white/30 border-t-white animate-spin" /></div>);
  if (state !== 'ready') {
    const msg = { signin: ['Sign in to see your Wrapped', 'Your year in music is waiting.'], hidden: ['This Wrapped is private', 'Its owner keeps it to themselves.'], missing: ['No Wrapped here', 'Listen to a few songs and yours arrives next year.'] }[state];
    return shell(<div className="h-full flex flex-col items-center justify-center text-center px-8"><Sparkles className="w-10 h-10 text-[#c7e06b]" /><p className="mt-4 text-2xl font-black">{msg[0]}</p><p className="mt-2 text-white/70">{msg[1]}</p>
      {state === 'signin' ? <button onClick={() => navigate('/login?redirect=' + encodeURIComponent('/wrapped/me'))} className="mt-6 px-6 py-3 rounded-full bg-white text-black font-bold">Sign in</button>
        : <button onClick={() => navigate('/wrapped/me')} className="mt-6 px-6 py-3 rounded-full bg-white text-black font-bold">See your own Wrapped</button>}</div>);
  }

  if (!started) return shell(
    <div className="h-full flex flex-col items-center justify-center text-center px-8">
      {w.avatar ? <img src={w.avatar} alt="" className="w-28 h-28 rounded-full object-cover ring-4 ring-white/30" /> : <div className="w-28 h-28 rounded-full bg-white/10 flex items-center justify-center text-4xl font-black">{(w.name || '?')[0]}</div>}
      <Kicker><span className="block mt-6">Feelz Machine Wrapped {w.year}</span></Kicker>
      <p className="mt-3 text-3xl font-black">{w.mine ? 'Your year in music' : w.name}</p>
      <button onClick={start} className="mt-8 inline-flex items-center gap-2 px-8 py-4 rounded-full bg-white text-black text-lg font-black active:scale-95 transition"><Play className="w-5 h-5 fill-black" /> Start</button>
      <p className="mt-3 text-xs text-white/60">With sound. Tap the sides to move, hold to pause.</p>
      {w.mine && wantHide && <button disabled={busy} onClick={() => setPublic(!w.is_public)} className="mt-8 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-black/40 border border-white/20 text-sm font-semibold">{w.is_public ? <><EyeOff className="w-4 h-4" />Hide from Stories</> : <><Eye className="w-4 h-4" />Show in Stories</>}</button>}
    </div>
  );

  const last = i === total - 1;
  const p = w.payload || {};
  return shell(
    <>
      <div className="absolute top-3 left-3 right-14 z-20 flex gap-1">
        {Array.from({ length: total }).map((_, k) => (
          <div key={k} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
            {k < i || (k === i && last) ? <div className="h-full w-full bg-white" />
              : k === i ? <div key={'bar' + i} className="h-full bg-white" style={{ width: 0, animation: `wrBar ${SLIDE_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }} />
              : null}
          </div>
        ))}
      </div>
      {audio.current && <button onClick={() => setMuted(m => !m)} aria-label={muted ? 'Sound on' : 'Sound off'} className="absolute top-12 right-3 z-30 p-2 rounded-full bg-black/30">{muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}</button>}

      {!last && (
        <>
          <div className="absolute inset-0 z-10 flex">
            <button aria-label="Back" className="w-1/3 h-full" onClick={prev} onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)} />
            <button aria-label="Next" className="w-2/3 h-full" onClick={next} onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)} />
          </div>
          <div key={i} className="absolute inset-0 flex flex-col justify-center px-8 pt-16 pb-12 pointer-events-none" style={{ animation: 'wrUp .5s ease-out' }}>{slides[i]}</div>
        </>
      )}

      {last && (
        <div className="absolute inset-0 overflow-y-auto px-6 pt-16 pb-10" style={{ animation: 'wrUp .5s ease-out' }}>
          <Kicker>{w.year} in one card</Kicker>
          <div className="mt-4 rounded-3xl bg-black/35 border border-white/15 p-5">
            <div className="flex items-center gap-3">
              {w.avatar ? <img src={w.avatar} alt="" className="w-12 h-12 rounded-full object-cover" /> : <div className="w-12 h-12 rounded-full bg-white/10" />}
              <div><p className="font-black text-lg leading-tight">{w.name}</p><p className="text-xs text-white/60">Feelz Machine Wrapped {w.year}</p></div>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-5">
              {p.plays > 0 && <><Stat k="Minutes" v={n(p.minutes)} /><Stat k="Top" v={'Top ' + p.top_pct + '%'} /><Stat k="Top artist" v={(p.top_artists || [])[0] ? p.top_artists[0].name : '-'} /><Stat k="Top song" v={(p.top_tracks || [])[0] ? p.top_tracks[0].title : '-'} /></>}
              {w.artist && <><Stat k="Plays of my music" v={n(w.artist.plays)} /><Stat k="Listeners" v={n(w.artist.listeners)} /></>}
            </div>
          </div>
          <div className="mt-5 grid gap-2">
            <button onClick={share} className="inline-flex items-center justify-center gap-2 py-3.5 rounded-full bg-white text-black font-black"><Share2 className="w-5 h-5" />Share {w.mine ? 'your' : 'this'} Wrapped</button>
            {(p.top_tracks || [])[0] && p.top_tracks[0].slug && <button onClick={() => navigate('/track/' + p.top_tracks[0].slug)} className="py-3 rounded-full bg-black/35 border border-white/20 font-bold">Play {p.top_tracks[0].title}</button>}
            {!w.mine && <button onClick={() => navigate('/wrapped/me')} className="py-3 rounded-full bg-black/35 border border-white/20 font-bold">See your own Wrapped</button>}
            {w.mine && <button disabled={busy} onClick={() => setPublic(!w.is_public)} className="inline-flex items-center justify-center gap-2 py-3 rounded-full bg-black/35 border border-white/20 font-semibold text-sm">{w.is_public ? <><EyeOff className="w-4 h-4" />Hide it from Stories</> : <><Eye className="w-4 h-4" />Show it in Stories</>}</button>}
            {w.mine && <p className="text-center text-xs text-white/60">{w.is_public ? 'Others can find it in Stories on Feelz Machine.' : 'Only you can see it.'}</p>}
            <button onClick={() => setI(0)} className="py-2 text-sm text-white/70 font-semibold">Watch again</button>
          </div>
        </div>
      )}
      <style>{'@keyframes wrUp{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}@keyframes wrBar{from{width:0}to{width:100%}}'}</style>
    </>
  );
}

function Stat({ k, v }) {
  return <div className="rounded-2xl bg-white/10 p-3 min-w-0"><p className="text-[10px] uppercase tracking-widest text-white/60">{k}</p><p className="font-black text-lg leading-tight truncate">{v}</p></div>;
}
