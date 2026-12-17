// src/components/SessionsShow.js
// The Sessions final as a show. Everything the stream, the judges and the host see on the night comes from here:
//   useSessionsLive  the live state (polled every 2 seconds), the acts, and the moments to play (votes, cues)
//   ShowScreen       the picture: the act in the spotlight, the leaderboard, a pop for every vote, and the cue
//                    moments (drumroll, the top 10 reveal, the winner with confetti). Full size for OBS at
//                    /sessions/live/screen, compact inside the live stream page.
//   ShowControls     the host's buttons: run the order from 20 down to 1, spotlight an act, fire the cues,
//                    open and close voting, move to the final 10, crown the winner.
//   JudgePad         a judge's phone: their votes, tap to vote, tap again to take it back.
//   CrowdPad         everyone watching: 3 votes a round, the same as a judge, without leaving the stream.
// Scoring on the night: half the judges, half the audience (see score() below and supabase/sessions_live_crowd.sql).
// Every act can be played right here: the play buttons on the host's controls and the pads play the entry's song.
// Database side: supabase/sessions_voting_v2.sql, supabase/sessions_live_show.sql and supabase/sessions_live_crowd.sql.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Radio, Check, Lock, Trophy, Crown, Mic2, Sparkles, Zap, Eye, SkipForward, RotateCcw, Loader, Volume2, VolumeX, Play, Pause, Users } from 'lucide-react';
import { supabase } from '../supabaseClient';
import useSchoolSessions from '../hooks/useSchoolSessions';

export const SHORTLIST_SIZE = 20;
const POLL_MS = 2000;
const COLOURS = ['#a3e635', '#f472b6', '#facc15', '#38bdf8', '#ffffff', '#fb923c'];

/* ---------- sound: made in the browser, nothing to load ---------- */
let AC = null;
function ac() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; } catch { return null; } }
function tone(freq, at, len, type = 'sine', vol = 0.18) {
  const a = ac(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, a.currentTime + at); g.gain.exponentialRampToValueAtTime(vol, a.currentTime + at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + len); o.connect(g); g.connect(a.destination);
  o.start(a.currentTime + at); o.stop(a.currentTime + at + len + 0.05);
}
function hit(at, vol = 0.35) {
  const a = ac(); if (!a) return;
  const n = a.sampleRate * 0.12, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  s.buffer = buf; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(a.destination); s.start(a.currentTime + at);
}
export const SOUND = {
  vote() { tone(880, 0, 0.18); tone(1320, 0.09, 0.3); },
  spotlight() { tone(196, 0, 0.6, 'triangle', 0.14); tone(294, 0.05, 0.6, 'triangle', 0.1); },
  drumroll() { for (let i = 0; i < 34; i++) hit(i * 0.085, 0.12 + i * 0.008); hit(34 * 0.085 + 0.12, 0.6); },
  reveal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.5, 'triangle', 0.14)); },
  // the top 10 reveal: a hit and a rising chord for each name, a bigger one for number 1
  name(top) { hit(0, 0.45); if (top) { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.05 + i * 0.1, 0.9, 'triangle', 0.13)); tone(262, 0.05, 1.4, 'sawtooth', 0.06); } else { tone(392, 0.03, 0.4, 'triangle', 0.13); tone(587, 0.1, 0.5, 'triangle', 0.1); } },
  winner() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.16, i === 5 ? 1.6 : 0.4, 'sawtooth', 0.08)); [262, 330, 392].forEach(f => tone(f, 0.8, 1.8, 'triangle', 0.1)); },
};

/* ---------- hearing an act: one player for the whole page ---------- */
const PREVIEW = { el: null, id: null, subs: new Set(), problems: new Set() };
// WHY THIS EXISTS
//
// On the night of the first final the host pressed Stage and no song came
// out, and nothing anywhere said why. previewPlay had four ways to give up
// without a word: no file on the entry, and a play() promise that was
// rejected and thrown away by an empty catch. A browser refusing to play
// audio looks exactly like a working button on a quiet track.
//
// Anything that stops the song now says so, out loud, on the host controls.
function previewProblem(msg) { PREVIEW.problems.forEach(f => f(msg)); }
function previewTell() { PREVIEW.subs.forEach(f => f(PREVIEW.id && PREVIEW.el && !PREVIEW.el.paused ? PREVIEW.id : null)); }
export function previewPlay(entry) {
  const url = entry?.track?.file_url;
  if (!url) { previewProblem(`There is no audio file on this entry, so there is nothing to play. Use the TikTok instead.`); return; }
  if (!PREVIEW.el) {
    PREVIEW.el = new Audio();
    PREVIEW.el.addEventListener('ended', () => { PREVIEW.id = null; previewTell(); });
    PREVIEW.el.addEventListener('pause', previewTell);
    PREVIEW.el.addEventListener('play', () => { previewProblem(''); previewTell(); });
    // The file itself failing: a dead link, a file that was moved, a format
    // this browser will not take. The error event is the only place this
    // arrives, because play() has already resolved by then.
    PREVIEW.el.addEventListener('error', () => {
      previewProblem('The song would not load. The file may have moved, or the link has expired.');
    });
  }
  if (PREVIEW.id === entry.id && !PREVIEW.el.paused) { PREVIEW.el.pause(); return; }
  if (PREVIEW.id !== entry.id) { PREVIEW.el.src = url; PREVIEW.id = entry.id; }
  previewProblem('');
  PREVIEW.el.play().catch(err => {
    // NotAllowedError is the browser refusing to start audio that no tap
    // asked for. It is the likeliest one here, because Stage plays the song
    // as a side effect of a button rather than from the tap itself.
    const blocked = err && (err.name === 'NotAllowedError' || /gesture|interact/i.test(err.message || ''));
    previewProblem(blocked
      ? 'The browser blocked the song because it started on its own. Press the play button next to the act.'
      : `The song would not play: ${err?.message || err}`);
  });
}
export function previewStop() { if (PREVIEW.el) PREVIEW.el.pause(); }
export function usePlaying() {
  const [id, setId] = useState(null);
  useEffect(() => { PREVIEW.subs.add(setId); return () => { PREVIEW.subs.delete(setId); }; }, []);
  return id;
}
// The last reason a song did not play, cleared the moment one does.
export function usePreviewProblem() {
  const [msg, setMsg] = useState('');
  useEffect(() => { PREVIEW.problems.add(setMsg); return () => { PREVIEW.problems.delete(setMsg); }; }, []);
  return msg;
}
function PlayBtn({ e, big = false }) {
  const playing = usePlaying() === e.id;
  if (!e?.track?.file_url) return null;
  return (
    <button onClick={ev => { ev.stopPropagation(); previewPlay(e); }} aria-label={playing ? 'Pause' : 'Play the song'}
      className={`${big ? 'w-11 h-11' : 'w-9 h-9'} rounded-full flex items-center justify-center flex-shrink-0 ${playing ? 'bg-lime-400 text-black' : 'bg-white/10 text-white'}`}>
      {playing ? <Pause className={big ? 'w-5 h-5' : 'w-4 h-4'} /> : <Play className={`${big ? 'w-5 h-5' : 'w-4 h-4'} ml-0.5`} />}
    </button>
  );
}

// The night's score: half the judges, half the audience. 100 points shared between the acts.
export function score(id, tally, crowd, tj, ta) {
  return (tj ? 50 * (tally[id] || 0) / tj : 0) + (ta ? 50 * (crowd[id] || 0) / ta : 0);
}

/* ---------- the live state ---------- */
export function useSessionsLive(compId, { onVote, onCue } = {}) {
  const [state, setState] = useState(null);
  const [entries, setEntries] = useState([]);
  const [publicVotes, setPublicVotes] = useState({});
  const seenVotes = useRef(null), seenCue = useRef(undefined);
  const cb = useRef({ onVote, onCue }); cb.current = { onVote, onCue };

  const loadEntries = useCallback(async () => {
    if (!compId) return;
    const { data } = await supabase
      .from('school_sessions_entries')
      .select('id, created_at, entrant_full_name, is_finalist, is_winner, is_group, is_rejected, song:school_sessions_shortlist_songs(title), track:tracks(title, cover_artwork_url, file_url), members:school_sessions_entry_members(member_name)')
      .eq('competition_id', compId);
    // a rejected entry is out of the running, so it never takes a place in the top 20
    setEntries((data || []).filter(e => !e.is_rejected));
    const { data: counts } = await supabase.rpc('get_school_sessions_vote_counts', { p_competition_id: compId });
    const m = {}; (counts || []).forEach(c => { m[c.entry_id] = Number(c.votes); }); setPublicVotes(m);
  }, [compId]);

  const take = useCallback((data) => {
    if (!data) return;
    // votes nobody has seen yet pop (but not the ones already there when the page opened)
    const ids = (data.recent || []).map(r => r.id);
    if (seenVotes.current) for (const r of [...(data.recent || [])].reverse()) if (!seenVotes.current.has(r.id)) cb.current.onVote && cb.current.onVote(r);
    seenVotes.current = new Set([...(seenVotes.current || []), ...ids]);
    if (seenCue.current !== undefined && data.cue_at && data.cue_at !== seenCue.current) cb.current.onCue && cb.current.onCue(data.cue, data);
    seenCue.current = data.cue_at || null;
    setState(data);
  }, []);

  const poll = useCallback(async () => {
    if (!compId) return;
    const { data, error } = await supabase.rpc('sessions_live_state', { p_competition_id: compId });
    if (!error) take(data);
  }, [compId, take]);

  useEffect(() => { loadEntries(); }, [loadEntries]);
  useEffect(() => {
    poll();
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') poll(); }, POLL_MS);
    const back = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [poll]);
  // finalists and the winner change during the show
  useEffect(() => { const t = setInterval(loadEntries, 15000); return () => clearInterval(t); }, [loadEntries]);
  // a new round means new finalists: every screen fetches them straight away, so the top 10 reveal has them
  const roundSeen = useRef(undefined);
  useEffect(() => {
    if (state?.round == null) return;
    if (roundSeen.current !== undefined && roundSeen.current !== state.round) loadEntries();
    roundSeen.current = state.round;
  }, [state?.round, loadEntries]);

  // round one: the People's Choice top 20; once finalists are marked, the finalists
  const pcRank = useMemo(() => { const m = {}; [...entries].sort((a, b) => (publicVotes[b.id] || 0) - (publicVotes[a.id] || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id))).forEach((e, i) => { m[e.id] = i + 1; }); return m; }, [entries, publicVotes]);
  const ballot = useMemo(() => {
    const finalists = entries.filter(e => e.is_finalist);
    // the People's Choice top 20, and anyone level on votes with number 20
    const byRank = [...entries].sort((a, b) => pcRank[a.id] - pcRank[b.id]), last = byRank[SHORTLIST_SIZE - 1], cut = last ? (publicVotes[last.id] || 0) : 0;
    const list = finalists.length ? finalists : entries.filter(e => pcRank[e.id] <= SHORTLIST_SIZE || (cut > 0 && (publicVotes[e.id] || 0) >= cut));
    return [...list].sort((a, b) => pcRank[a.id] - pcRank[b.id]);
  }, [entries, pcRank, publicVotes]);
  const tally = useMemo(() => { const m = {}; (state?.tally || []).forEach(t => { m[t.entry_id] = Number(t.votes); }); return m; }, [state]);
  const crowd = useMemo(() => { const m = {}; (state?.crowd || []).forEach(t => { m[t.entry_id] = Number(t.votes); }); return m; }, [state]);
  const tj = useMemo(() => Object.values(tally).reduce((a, b) => a + b, 0), [tally]);
  const ta = useMemo(() => Object.values(crowd).reduce((a, b) => a + b, 0), [crowd]);
  // round 1 (the top 20 down to 10): half judges, half audience. The final round: the judges decide the winner,
  // as the Sessions terms say; the audience's votes still show, as the crowd favourite.
  const final = (state?.round || 1) > 1;
  const pts = useCallback(id => final ? (tj ? 100 * (tally[id] || 0) / tj : 0) : score(id, tally, crowd, tj, ta), [final, tally, crowd, tj, ta]);
  const byId = useMemo(() => Object.fromEntries(entries.map(e => [e.id, e])), [entries]);

  return { state, setState: take, entries, ballot, tally, crowd, tj, ta, pts, publicVotes, pcRank, byId, reload: loadEntries, poll };
}

/* ---------- confetti and pops ---------- */
const SHOW_CSS = `
@keyframes ssPop { 0% { transform: translate(-50%, 10px) scale(.6); opacity: 0 } 15% { transform: translate(-50%, -10px) scale(1.15); opacity: 1 } 70% { opacity: 1 } 100% { transform: translate(-50%, -90px) scale(1); opacity: 0 } }
@keyframes ssBurst { 0% { transform: translate(0,0) rotate(0); opacity: 1 } 100% { transform: translate(var(--dx), var(--dy)) rotate(540deg); opacity: 0 } }
@keyframes ssFall { 0% { transform: translateY(-10vh) rotate(0) } 100% { transform: translateY(110vh) rotate(720deg) } }
@keyframes ssBump { 0% { transform: scale(1) } 30% { transform: scale(1.035) } 100% { transform: scale(1) } }
@keyframes ssIn { 0% { transform: translateY(24px); opacity: 0 } 100% { transform: none; opacity: 1 } }
@keyframes ssGlow { 0%, 100% { box-shadow: 0 0 0 0 rgba(163,230,53,.0) } 50% { box-shadow: 0 0 60px 6px rgba(163,230,53,.35) } }
@keyframes ssShake { 0%,100% { transform: none } 25% { transform: translateX(-3px) } 75% { transform: translateX(3px) } }
@keyframes ssDot { 0%, 100% { opacity: .2 } 50% { opacity: 1 } }
.ss-bump { animation: ssBump .6s ease-out }
.ss-in { animation: ssIn .55s cubic-bezier(.2,.8,.2,1) both }
.ss-glow { animation: ssGlow 1.6s ease-in-out infinite }
`;

function Burst({ n = 26 }) {
  const parts = useMemo(() => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, r = 60 + Math.random() * 90;
    return { dx: Math.cos(a) * r, dy: Math.sin(a) * r - 30, c: COLOURS[i % COLOURS.length], s: 5 + Math.random() * 6, d: 0.7 + Math.random() * 0.5 };
  }), [n]);
  return (
    <span className="pointer-events-none absolute left-1/2 top-1/2">
      {parts.map((p, i) => (
        <span key={i} className="absolute rounded-sm" style={{ width: p.s, height: p.s * 0.6, background: p.c, '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, animation: `ssBurst ${p.d}s ease-out forwards` }} />
      ))}
    </span>
  );
}

function ConfettiRain({ n = 140 }) {
  const parts = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: Math.random() * 100, c: COLOURS[i % COLOURS.length], s: 6 + Math.random() * 8, d: 3 + Math.random() * 3, delay: Math.random() * 2.5 })), [n]);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-50">
      {parts.map((p, i) => (
        <span key={i} className="absolute top-0 rounded-sm" style={{ left: `${p.x}%`, width: p.s, height: p.s * 0.5, background: p.c, animation: `ssFall ${p.d}s linear ${p.delay}s infinite` }} />
      ))}
    </div>
  );
}

function Cover({ e, size }) {
  const url = e?.track?.cover_artwork_url;
  return url
    ? <img src={url} alt="" className="rounded-xl object-cover flex-shrink-0" style={{ width: size, height: size }} />
    : <div className="rounded-xl bg-white/[0.07] flex items-center justify-center text-white/30 font-bold flex-shrink-0" style={{ width: size, height: size, fontSize: size / 4 }}>FM</div>;
}
const judges = n => `${n || 0} ${(n || 0) === 1 ? 'judge' : 'judges'}`;
const who = e => e ? (e.entrant_full_name || '') + (e.is_group && e.members?.length ? ` + ${e.members.length}` : '') : '';
const song = e => e?.song?.title || e?.track?.title || '';

/* ---------- the picture ---------- */
export function ShowScreen({ live, big = false, sound = false }) {
  const { state, ballot, tally, crowd, pts, pcRank, byId } = live;
  const [pops, setPops] = useState([]);      // { key, entryId, judge }
  const [bumps, setBumps] = useState({});    // entryId -> key, to replay the bump animation
  const [moment, setMoment] = useState(null); // 'drumroll' | 'winner' | 'reveal' | 'spotlight' | 'top10'
  const momentT = useRef(null);
  // the top 10 reveal: the order the acts finished round 1 in (kept while round 1 runs), and how many names are out
  const lastR1 = useRef(null);
  const [step, setStep] = useState(-1);
  const finalists = live.entries.filter(e => e.is_finalist);
  // the order they finished round 1 in: kept by the database (top10), else remembered by this screen, else People's Choice
  const r1 = state?.top10?.length ? state.top10 : lastR1.current;
  const topTen = [...finalists].sort((a, b) => r1 ? (r1.indexOf(a.id) + 1 || 99) - (r1.indexOf(b.id) + 1 || 99) : (pcRank[a.id] || 99) - (pcRank[b.id] || 99));
  const ready = moment === 'top10' && topTen.length > 0;
  useEffect(() => {
    if (!ready) return;
    const n = topTen.length, ts = [];
    setStep(-1);
    for (let i = 0; i < n; i++) ts.push(setTimeout(() => { setStep(i); if (sound) SOUND.name(i === n - 1); }, 2400 + i * 1900));
    ts.push(setTimeout(() => { setMoment(null); setStep(-1); }, 2400 + n * 1900 + 4500));
    return () => ts.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state?.cue_at]);

  // the moments come in through the hook's callbacks, wired by the page (see useShowMoments)
  useEffect(() => {
    live.onVoteRef.current = (r) => {
      const key = r.id + Math.random();
      setPops(p => [...p.slice(-8), { key, entryId: r.entry_id, judge: r.judge }]);
      setBumps(b => ({ ...b, [r.entry_id]: key }));
      setTimeout(() => setPops(p => p.filter(x => x.key !== key)), 2600);
      if (sound) SOUND.vote();
    };
    live.onCueRef.current = (cue, data) => {
      if (cue === 'clear') { setMoment(null); return; }
      clearTimeout(momentT.current);
      // the reveal after round 1 is the top 10, named one at a time from number 10 up to number 1
      if (cue === 'reveal' && (data?.round || 1) > 1) { setMoment('top10'); if (sound) SOUND.reveal(); return; }
      setMoment(cue);
      if (sound && SOUND[cue]) SOUND[cue]();
      if (cue === 'drumroll') momentT.current = setTimeout(() => setMoment(null), 3600);
      if (cue === 'spotlight' || cue === 'reveal' || cue === 'confetti') momentT.current = setTimeout(() => setMoment(null), 4500);
    };
  }, [live, sound]);

  if (!state) return null;
  const stage = state.stage ? byId[state.stage] : null;
  const ranked = [...ballot].sort((a, b) => pts(b.id) - pts(a.id) || pcRank[a.id] - pcRank[b.id]);
  const top = ranked.length ? pts(ranked[0].id) : 0;
  const P = id => Math.round(pts(id));
  // round 1 shows the cut: the top 10 go through, so the board shows a line under number 10 and who is just below it
  const round1 = (state.round || 1) === 1;
  if (round1 && (live.tj || live.ta)) lastR1.current = ranked.map(e => e.id);
  const CUT = 10;
  const showList = ranked.slice(0, round1 ? CUT + 2 : big ? 10 : 6);
  const crowned = state.cue === 'winner' && stage;
  const T = big ? { h1: 'text-5xl', name: 'text-3xl', sub: 'text-lg', num: 'text-5xl', card: 'p-3', cover: 60 } : { h1: 'text-xl', name: 'text-sm', sub: 'text-xs', num: 'text-2xl', card: 'p-2.5', cover: 40 };

  return (
    <div className={`relative ${big ? 'min-h-screen p-10' : 'rounded-2xl p-4 border border-white/10'} bg-black text-white overflow-hidden`}
      style={{ background: big ? 'radial-gradient(1200px 600px at 20% -10%, rgba(163,230,53,.18), transparent), radial-gradient(900px 500px at 110% 110%, rgba(244,114,182,.14), transparent), #000' : undefined }}>
      <style>{SHOW_CSS}</style>

      {/* header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <p className={`${big ? 'text-sm' : 'text-[10px]'} tracking-[0.3em] text-lime-400 font-bold`}>FEELZ MACHINE SESSIONS</p>
          <h2 className={`${T.h1} font-extrabold leading-tight`}>{crowned ? 'Your winner' : state.round > 1 ? 'The final 10' : `The top ${ballot.length || SHORTLIST_SIZE}`}</h2>
        </div>
        {state.open
          ? <span className={`flex items-center gap-1.5 font-bold text-red-300 bg-red-500/15 rounded-full ${big ? 'text-base px-4 py-2' : 'text-[10px] px-2.5 py-1'}`}><Radio className={`${big ? 'w-5 h-5' : 'w-3 h-3'} animate-pulse`} />VOTING OPEN</span>
          : <span className={`flex items-center gap-1.5 font-bold text-white/50 bg-white/5 rounded-full ${big ? 'text-base px-4 py-2' : 'text-[10px] px-2.5 py-1'}`}><Lock className={big ? 'w-5 h-5' : 'w-3 h-3'} />{state.judges_voted ? 'VOTES IN' : 'STARTING SOON'}</span>}
      </div>

      {/* the act on stage */}
      {stage && (
        <div key={state.stage + (state.cue_at || '')} className={`relative ss-in rounded-3xl border border-lime-400/50 bg-lime-400/[0.07] ${big ? 'p-6 mb-6' : 'p-3 mb-4'} flex items-center gap-4 ${crowned ? 'ss-glow' : ''}`}>
          <Cover e={stage} size={big ? 140 : 56} />
          <div className="flex-1 min-w-0">
            <p className={`${big ? 'text-base' : 'text-[10px]'} font-bold tracking-widest text-lime-300`}>{crowned ? 'WINNER' : `ON STAGE · NUMBER ${pcRank[stage.id] || ''} ON THE PEOPLE'S CHOICE`}</p>
            <p className={`${big ? 'text-6xl' : 'text-lg'} font-extrabold leading-tight truncate`}>{who(stage)}</p>
            <p className={`${big ? 'text-2xl' : 'text-xs'} text-white/55 truncate`}>{song(stage)}</p>
          </div>
          <div className="text-right">
            <p className={`${big ? 'text-8xl' : 'text-3xl'} font-black tabular-nums leading-none ${bumps[stage.id] ? 'ss-bump' : ''}`} key={bumps[stage.id]}>{P(stage.id)}</p>
            <p className={`${big ? 'text-lg' : 'text-[10px]'} text-white/50`}>points · {judges(tally[stage.id])} · {crowd[stage.id] || 0} audience</p>
          </div>
          {pops.filter(p => p.entryId === stage.id).map(p => (
            <span key={p.key} className={`absolute top-2 ${big ? 'right-48' : 'right-20'}`}>
              <span className={`absolute whitespace-nowrap font-black text-black bg-lime-400 rounded-full shadow-xl ${big ? 'text-3xl px-6 py-3' : 'text-sm px-3 py-1'}`} style={{ animation: 'ssPop 2.4s ease-out forwards' }}>+1 from {p.judge}</span>
              <Burst n={big ? 36 : 18} />
            </span>
          ))}
        </div>
      )}

      {/* the leaderboard */}
      <div className={big ? 'grid grid-cols-2 gap-3' : 'space-y-2'}>
        {showList.map((e, i) => {
          const v = P(e.id), pct = top ? (pts(e.id) / top) * 100 : 0, lead = v > 0 && pts(e.id) === top, popHere = pops.filter(p => p.entryId === e.id && e.id !== state.stage);
          return (
            <React.Fragment key={e.id}>
            {round1 && i === CUT && (
              <div className={`${big ? 'col-span-2 py-2' : 'py-1'} flex items-center gap-3`}>
                <span className="flex-1 border-t-2 border-dashed border-lime-400/60" />
                <span className={`${big ? 'text-base' : 'text-[10px]'} font-black tracking-[0.25em] text-lime-300 whitespace-nowrap`}>THE TOP 10 GO THROUGH</span>
                <span className="flex-1 border-t-2 border-dashed border-lime-400/60" />
              </div>
            )}
            <div key={e.id + (moment === 'reveal' ? state.cue_at : '')} className={`relative overflow-visible rounded-2xl border ${lead ? 'border-lime-400/60' : 'border-white/[0.08]'} bg-white/[0.03] ${moment === 'reveal' ? 'ss-in' : ''}`}
              style={moment === 'reveal' ? { animationDelay: `${i * 0.18}s` } : undefined}>
              <div className="absolute inset-y-0 left-0 rounded-2xl bg-lime-400/[0.15] transition-all duration-700 ease-out" style={{ width: `${pct}%` }} />
              <div className={`relative flex items-center gap-3 ${T.card} ${bumps[e.id] ? 'ss-bump' : ''}`} key={bumps[e.id]}>
                <span className={`${big ? 'text-2xl w-9' : 'text-sm w-6'} text-center font-black ${lead ? 'text-lime-400' : 'text-white/35'}`}>{i + 1}</span>
                <Cover e={e} size={T.cover} />
                <div className="flex-1 min-w-0">
                  <p className={`${T.name} font-bold truncate`}>{lead && <Trophy className={`inline mr-1 text-lime-400 ${big ? 'w-6 h-6' : 'w-3.5 h-3.5'}`} />}{who(e)}</p>
                  <p className={`${T.sub} text-white/45 truncate`}>{song(e)} · {judges(tally[e.id])} · {crowd[e.id] || 0} audience</p>
                </div>
                <span className={`${T.num} font-black tabular-nums`}>{v}</span>
              </div>
              {popHere.map(p => (
                <span key={p.key} className="absolute left-1/2 top-0 z-10">
                  <span className={`absolute whitespace-nowrap font-black text-black bg-lime-400 rounded-full ${big ? 'text-xl px-4 py-2' : 'text-xs px-2.5 py-1'}`} style={{ animation: 'ssPop 2.4s ease-out forwards' }}>+1 from {p.judge}</span>
                  <Burst n={big ? 24 : 12} />
                </span>
              ))}
            </div>
            </React.Fragment>
          );
        })}
      </div>
      {!showList.length && <p className="text-white/40 text-sm">The acts appear here when the show starts.</p>}
      <p className={`${big ? 'text-base mt-5' : 'text-[10px] mt-3'} text-white/40`}>{state.round > 1 ? 'The final: the judges choose the winner. The audience votes show the crowd favourite.' : 'Points: half from the judges, half from everyone watching. Every act starts on 0 and the board moves as the votes come in.'}</p>

      {/* the moments */}
      {moment === 'drumroll' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm" style={{ animation: 'ssShake .12s linear infinite' }}>
          <Zap className={`${big ? 'w-24 h-24' : 'w-10 h-10'} text-lime-400 mb-4`} />
          <p className={`${big ? 'text-6xl' : 'text-2xl'} font-black tracking-widest flex gap-3`}>
            {[0, 1, 2].map(i => <span key={i} style={{ animation: `ssDot .6s ease-in-out ${i * 0.2}s infinite` }}>●</span>)}
          </p>
        </div>
      )}
      {moment === 'top10' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/95 text-center px-6">
          <p className={`${big ? 'text-2xl' : 'text-xs'} tracking-[0.4em] text-lime-400 font-bold`}>FEELZ MACHINE SESSIONS</p>
          <p className={`${big ? 'text-8xl' : 'text-3xl'} font-black ss-in`}>THE TOP 10</p>
          {!ready && <p className={`${big ? 'text-xl mt-6' : 'text-xs mt-3'} text-white/50`}>Counting the votes</p>}
          {ready && step < 0 && <p className={`${big ? 'text-2xl mt-6' : 'text-sm mt-3'} text-white/60 ss-in`}>Through to the final, from number 10 up to number 1</p>}
          {ready && step >= 0 && (() => {
            const idx = topTen.length - 1 - step, e = topTen[idx], first = idx === 0;
            return (
              <div key={step} className={`relative ss-in ${big ? 'mt-8' : 'mt-4'} flex flex-col items-center`}>
                <p className={`${big ? 'text-3xl' : 'text-sm'} font-black tracking-widest ${first ? 'text-yellow-300' : 'text-lime-300'}`}>{first && <Crown className={`inline mr-2 ${big ? 'w-9 h-9' : 'w-4 h-4'}`} />}NUMBER {idx + 1}</p>
                <div className={`${big ? 'mt-4' : 'mt-2'} ${first ? 'ss-glow rounded-2xl' : ''}`}><Cover e={e} size={big ? 180 : 72} /></div>
                <p className={`${big ? 'text-7xl mt-5' : 'text-2xl mt-2'} font-black leading-tight`}>{who(e)}</p>
                <p className={`${big ? 'text-3xl' : 'text-sm'} text-white/60 mt-1`}>{song(e)}</p>
                <span className="absolute left-1/2 top-1/3"><Burst n={big ? (first ? 60 : 30) : 16} /></span>
              </div>
            );
          })()}
          {ready && step > 0 && (
            <div className={`${big ? 'mt-10 gap-3 max-w-6xl' : 'mt-5 gap-1.5'} flex flex-wrap justify-center`}>
              {topTen.slice(topTen.length - step).reverse().map((e, k) => (
                <span key={e.id} className={`${big ? 'text-lg px-4 py-2' : 'text-[10px] px-2 py-1'} rounded-full bg-white/[0.07] border border-white/10 font-bold`}>{topTen.length - k}. {who(e)}</span>
              ))}
            </div>
          )}
        </div>
      )}
      {moment === 'top10' && ready && step === topTen.length - 1 && <ConfettiRain n={big ? 120 : 40} />}
      {(moment === 'winner' || moment === 'confetti') && <ConfettiRain n={big ? 160 : 60} />}
      {moment === 'winner' && stage && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/70 text-center px-6 ss-in">
          <Crown className={`${big ? 'w-28 h-28' : 'w-12 h-12'} text-yellow-300 mb-3`} />
          <p className={`${big ? 'text-2xl' : 'text-xs'} tracking-[0.4em] text-yellow-200 font-bold`}>THE WINNER OF SESSIONS</p>
          <p className={`${big ? 'text-8xl' : 'text-3xl'} font-black mt-2`}>{who(stage)}</p>
          <p className={`${big ? 'text-3xl' : 'text-sm'} text-white/60 mt-2`}>{song(stage)}</p>
          {(state.places || []).filter(p => p.place > 1 && byId[p.entry_id]).length > 0 && (
            <div className={`${big ? 'mt-10 gap-6' : 'mt-4 gap-2'} flex flex-wrap justify-center`}>
              {(state.places || []).filter(p => p.place > 1 && byId[p.entry_id]).map(p => (
                <div key={p.entry_id} className={`rounded-2xl border ${p.place === 2 ? 'border-white/40 bg-white/10' : 'border-orange-300/40 bg-orange-400/10'} ${big ? 'px-8 py-4' : 'px-3 py-2'}`}>
                  <p className={`${big ? 'text-lg' : 'text-[10px]'} tracking-[0.3em] font-bold ${p.place === 2 ? 'text-white/70' : 'text-orange-200'}`}>{p.place === 2 ? 'RUNNER-UP' : 'SECOND RUNNER-UP'}</p>
                  <p className={`${big ? 'text-4xl' : 'text-base'} font-black`}>{who(byId[p.entry_id])}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// wires the hook's moments to a ShowScreen (both live in the same page)
export function useShowLive(compId) {
  const onVoteRef = useRef(null), onCueRef = useRef(null);
  const live = useSessionsLive(compId, { onVote: r => onVoteRef.current && onVoteRef.current(r), onCue: (c, d) => onCueRef.current && onCueRef.current(c, d) });
  return useMemo(() => ({ ...live, onVoteRef, onCueRef }), [live]);
}

/* ---------- the host's buttons ---------- */
export function ShowControls({ live, compId }) {
  const { state, ballot, tally, crowd, pts, pcRank, byId } = live;
  const [busy, setBusy] = useState(null), [err, setErr] = useState('');
  const [autoPlay, setAutoPlay] = useState(true);
  const playProblem = usePreviewProblem();
  // a button that changes something big asks to be tapped twice, on the button itself (a browser can quietly
  // block pop-up confirm boxes after a few, and then the button would do nothing)
  const [arm, setArm] = useState(null);
  const sure = (k, fn) => { if (arm === k) { setArm(null); fn(); } else { setArm(k); setTimeout(() => setArm(a => (a === k ? null : a)), 5000); } };
  // the results: winner, runner-up, second runner-up, picked by the host (filled in from the judges' votes)
  const [picks, setPicks] = useState([null, null, null]);
  if (!state?.admin) return null;
  const order = [...ballot].sort((a, b) => pcRank[b.id] - pcRank[a.id]);   // from 20 down to 1
  const at = order.findIndex(e => e.id === state.stage);
  const call = async (name, args, label) => {
    setErr(''); setBusy(label);
    const { data, error } = await supabase.rpc(name, args);
    if (error) setErr(error.message); else live.setState(data);
    if (name === 'admin_sessions_next_round' || name === 'admin_sessions_crown' || name === 'admin_sessions_reset_show' || name === 'admin_sessions_results') live.reload();
    setBusy(null);
  };
  const cue = (c, entry) => { if (c === 'clear') previewStop(); if (c === 'spotlight' && entry && autoPlay && byId[entry]) { previewStop(); previewPlay(byId[entry]); } return call('admin_sessions_cue', { p_competition_id: compId, p_cue: c, p_entry_id: entry || null }, c + (entry || '')); };
  const onStage = state.stage ? byId[state.stage] : null;
  const Btn = ({ onClick, label, icon: I, tone = 'plain', k }) => (
    <button onClick={onClick} disabled={!!busy} className={`${arm === k ? 'ring-2 ring-white animate-pulse ' : ''}flex items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-xs font-bold disabled:opacity-50 ${tone === 'lime' ? 'bg-lime-400 text-black' : tone === 'red' ? 'bg-red-500 text-white' : tone === 'gold' ? 'bg-yellow-300 text-black' : 'border border-white/15 text-white/80'}`}>
      {busy === k ? <Loader className="w-4 h-4 animate-spin" /> : I && <I className="w-4 h-4" />}{arm === k ? 'Tap again to confirm' : label}
    </button>
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold">Host controls · round {state.round}</p>
        <a href="/sessions/live/screen" target="_blank" rel="noreferrer" className="text-xs text-lime-400 font-semibold">Open the OBS screen</a>
      </div>

      {/*
        IS VOTING OPEN. THE WHOLE FIRST FINAL CAME DOWN TO THIS.
        ───────────────────────────────────────────────────────
        sessions_live_vote and sessions_live_crowd_vote both refuse with "The
        live round is closed" unless school_sessions_config.live_vote_open is
        true. On the night it was false, so every judge tap and every audience
        tap was turned away and the board finished on nought across the row.

        The only thing that said so was the wording on one button in a grid of
        twelve, which is not something anybody reads while hosting. So the
        state is stated here, in a colour, with the count of votes that have
        actually landed beside it. A row of zeroes while it says OPEN is a
        different problem from a row of zeroes while it says CLOSED, and the
        host can tell them apart at a glance.
      */}
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3 py-2.5 border ${
        state.open ? 'bg-lime-400/10 border-lime-400/40' : 'bg-red-500/10 border-red-500/40'}`}>
        <span className={`text-sm font-black tracking-wide ${state.open ? 'text-lime-300' : 'text-red-300'}`}>
          {state.open ? 'VOTING IS OPEN' : 'VOTING IS CLOSED'}
        </span>
        <span className="text-[11px] text-white/55">
          {state.judges_voted || 0} judge{(state.judges_voted || 0) === 1 ? '' : 's'} voted
          {' · '}
          {state.crowd_voters || 0} in the crowd
        </span>
        {!state.open && (
          <span className="text-[11px] text-white/45">
            Nothing can be voted on until you press Open voting.
          </span>
        )}
      </div>
      {/* the act on stage, and its song: plays here, so the stream hears it (OBS takes the desktop sound) */}
      <div className="flex items-center gap-3 rounded-xl bg-black/40 border border-white/[0.08] p-2.5">
        {onStage ? <PlayBtn e={onStage} big /> : <span className="w-11 h-11 rounded-full bg-white/5 flex-shrink-0" />}
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-bold tracking-widest text-white/40">ON STAGE</p>
          <p className="text-sm font-bold truncate">{onStage ? `${who(onStage)} · ${song(onStage)}` : 'Nobody yet. Press Start.'}</p>
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-white/60 flex-shrink-0"><input type="checkbox" checked={autoPlay} onChange={e => setAutoPlay(e.target.checked)} />Play each act's song when it goes on stage</label>
      </div>
      {playProblem && <p className="text-xs text-amber-300 -mt-2">{playProblem}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {state.open ? <Btn k="close" label="Close voting" icon={Lock} onClick={() => call('admin_sessions_live', { p_competition_id: compId, p_open: false, p_reset: false }, 'close')} />
          : <Btn k="open" tone="red" label="Open voting" icon={Radio} onClick={() => call('admin_sessions_live', { p_competition_id: compId, p_open: true, p_reset: false }, 'open')} />}
        <Btn k={'spotlight' + (order[at + 1]?.id || '')} tone="lime" label={at < 0 ? `Start: #${order[0] ? pcRank[order[0].id] : ''}` : at + 1 < order.length ? `Next act: #${pcRank[order[at + 1].id]}` : 'Last act done'} icon={SkipForward}
          onClick={() => { const n = order[at + 1]; if (n) cue('spotlight', n.id); }} />
        <Btn k="drumroll" label="Drumroll" icon={Zap} onClick={() => cue('drumroll')} />
        <Btn k="confetti" label="Confetti" icon={Sparkles} onClick={() => cue('confetti')} />
        <Btn k="reveal" label={state.round > 1 ? 'Replay the top 10' : 'Reveal the board'} icon={Eye} onClick={() => cue('reveal')} />
        <Btn k="clear" label="Clear the stage" icon={RotateCcw} onClick={() => cue('clear')} />
        {state.round === 1
          ? <Btn k="next" label="Final 10 from these votes" icon={Mic2} onClick={() => sure('next', () => call('admin_sessions_next_round', { p_competition_id: compId, p_keep: 10 }, 'next'))} />
          : null}
        {state.round > 1 && <Btn k="back" label="Back to round 1" icon={RotateCcw} onClick={() => sure('back', () => call('admin_sessions_reset_show', { p_competition_id: compId }, 'back'))} />}
        <Btn k="reset" label="Clear votes" icon={RotateCcw} onClick={() => sure('reset', () => call('admin_sessions_live', { p_competition_id: compId, p_open: state.open, p_reset: true }, 'reset'))} />
      </div>
      {/* what to do next, so the show runs in its order on the night */}
      {(() => { const r1 = state.round === 1, placed = (state.places || []).length > 0;
        const list = r1 ? ['Open voting', 'Bring each act on stage (Start, then Next act)', 'Judges and the audience vote', 'Close voting, then press Final 10 from these votes']
          : ['The top 10 reveal plays on every screen', 'Open voting for the final: the judges vote again on the 10 (3 votes each)', 'Close voting', 'Check the three places below (they follow the judges\u2019 votes), then Announce the results'];
        const at = r1 ? (!state.open && !(state.judges_voted || state.crowd_voters) ? 0 : state.open ? 2 : 3) : placed ? 4 : state.open ? 1 : (state.judges_voted ? 3 : 1);
        return (
          <ol className="rounded-xl bg-black/40 border border-white/[0.08] p-3 space-y-1.5">
            <p className="text-[10px] font-black tracking-widest text-white/40">{r1 ? 'ROUND 1: THE TOP 20 TO THE TOP 10' : 'THE FINAL: THE TOP 10 TO THE WINNERS'}</p>
            {list.map((t, i) => <li key={t} className={`flex gap-2 text-xs ${i === at ? 'text-lime-300 font-bold' : i < at ? 'text-white/35 line-through' : 'text-white/60'}`}><span className="w-4 text-right">{i + 1}.</span>{t}</li>)}
          </ol>); })()}
      {err && <p className="text-xs text-red-400">{err}</p>}
      {state.round > 1 && (() => {
        // the judges' order as the starting picks; the host can change any of them before announcing
        const byPts = [...ballot].sort((a, b) => pts(b.id) - pts(a.id)), placed = Object.fromEntries((state.places || []).map(p => [p.place, p.entry_id]));
        const pick = i => picks[i] || placed[i + 1] || (byPts[i] && byPts[i].id) || '';
        const chosen = [0, 1, 2].map(pick), clash = chosen[0] && (chosen[0] === chosen[1] || chosen[0] === chosen[2] || (chosen[1] && chosen[1] === chosen[2]));
        return (
          <div className="rounded-xl border border-yellow-300/40 bg-yellow-300/[0.06] p-3 space-y-2.5">
            <p className="text-xs font-bold text-yellow-200 flex items-center gap-1.5"><Crown className="w-4 h-4" />The results {(state.places || []).length ? '· announced' : ''}</p>
            {['Winner', 'Runner-up', 'Second runner-up'].map((label, i) => (
              <label key={label} className="flex items-center gap-2 text-xs">
                <span className="w-32 flex-shrink-0 font-semibold text-white/70">{label}</span>
                <select value={chosen[i]} onChange={e => setPicks(p => { const n = p.slice(); n[i] = e.target.value; return n; })}
                  className="flex-1 min-w-0 rounded-lg bg-black border border-white/15 px-2 py-2 text-sm text-white">
                  {i > 0 && <option value="">Nobody</option>}
                  {byPts.map(e => <option key={e.id} value={e.id}>{who(e)} · {Math.round(pts(e.id))} pts · {judges(tally[e.id])}</option>)}
                </select>
              </label>
            ))}
            {clash && <p className="text-xs text-red-400">Each place needs a different act.</p>}
            <Btn k="results" tone="gold" label="Announce the results" icon={Crown} onClick={() => { if (!chosen[0] || clash) return; sure('results', () => call('admin_sessions_results', { p_competition_id: compId, p_first: chosen[0], p_second: chosen[1] || null, p_third: chosen[2] || null }, 'results')); }} />
            <p className="text-[11px] text-white/40">Shows the winner with the crown and confetti on every screen, and lists the runner-up and second runner-up. Marks all three on their entries.</p>
          </div>
        );
      })()}
      <div>
        <p className="text-[11px] text-white/40 mb-2">Running order, People's Choice {order.length ? `#${pcRank[order[0].id]} down to #${pcRank[order[order.length - 1].id]}` : ''}. Play to hear an act here; Stage puts it on stage.</p>
        <div className="grid sm:grid-cols-2 gap-1.5">
          {order.map(e => (
            <div key={e.id} className={`flex items-center gap-2 rounded-lg p-1.5 ${state.stage === e.id ? 'bg-lime-400/15 border border-lime-400/50' : 'bg-white/[0.04]'}`}>
              <PlayBtn e={e} />
              <span className="flex-1 min-w-0 text-[12px] font-semibold truncate">#{pcRank[e.id]} {who(e)}<span className="text-white/40"> · {Math.round(pts(e.id))} pts</span></span>
              <button onClick={() => cue('spotlight', e.id)} disabled={!!busy}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold flex-shrink-0 ${state.stage === e.id ? 'bg-lime-400 text-black' : 'border border-white/15 text-white/80'}`}>{state.stage === e.id ? 'On stage' : 'Stage'}</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- a judge's phone ---------- */
export function JudgePad({ live }) {
  const { state, ballot, tally, pcRank } = live;
  const [busy, setBusy] = useState(null), [err, setErr] = useState('');
  if (!state?.judge) return null;
  const mine = new Set(state.mine || []), per = state.per_judge || 3, left = per - mine.size;
  const toggle = async (e) => {
    setErr(''); setBusy(e.id);
    const { data, error } = await supabase.rpc('sessions_live_vote', { p_entry_id: e.id, p_on: !mine.has(e.id) });
    if (error) setErr(error.message); else live.setState(data);
    setBusy(null);
  };
  const list = [...ballot].sort((a, b) => (state.stage === b.id) - (state.stage === a.id) || pcRank[b.id] - pcRank[a.id]);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold">Your votes</p>
        <span className="flex gap-1.5">{Array.from({ length: per }).map((_, i) => <span key={i} className={`w-3.5 h-3.5 rounded-full ${i < mine.size ? 'bg-lime-400' : 'border border-white/30'}`} />)}</span>
      </div>
      <p className={`text-xs ${state.open ? 'text-lime-300' : 'text-white/45'}`}>
        {state.open ? (left > 0 ? `${left} of ${per} left. Tap an act to vote, tap again to take it back.` : 'All your votes are in. Tap one to take it back.') : 'Voting opens when the host opens it.'}
      </p>
      {err && <p className="text-xs text-red-400">{err}</p>}
      <div className="space-y-1.5">
        {list.map(e => {
          const on = mine.has(e.id), here = state.stage === e.id;
          return (
            <div key={e.id} className={`w-full flex items-center gap-3 rounded-xl p-2.5 text-left border ${on ? 'border-lime-400 bg-lime-400/10' : here ? 'border-white/30 bg-white/[0.05]' : 'border-white/[0.06]'}`}>
              <PlayBtn e={e} />
              <span className="w-8 text-xs font-bold text-white/40">#{pcRank[e.id]}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold truncate">{who(e)}{here && <span className="ml-2 text-[10px] text-lime-300">ON STAGE</span>}</span>
                <span className="block text-[11px] text-white/40 truncate">{song(e)}</span>
              </span>
              <span className="text-sm font-black tabular-nums text-white/60 mr-1">{tally[e.id] || 0}</span>
              <button onClick={() => toggle(e)} disabled={!state.open || busy === e.id || (!on && left <= 0)}
                className={`w-12 h-10 rounded-lg flex items-center justify-center disabled:opacity-50 ${on ? 'bg-lime-400 text-black' : 'border border-white/20 text-white/70'}`}>
                {busy === e.id ? <Loader className="w-4 h-4 animate-spin" /> : on ? <Check className="w-5 h-5" /> : <span className="text-[11px] font-bold">Vote</span>}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- everyone watching: vote without leaving the stream ---------- */
export function CrowdPad({ live }) {
  const { state, ballot, crowd, pts, pcRank } = live;
  const [busy, setBusy] = useState(null), [err, setErr] = useState('');
  if (!state || state.judge) return null;
  const mine = new Set(state.crowd_mine || []), per = state.per_judge || 3, left = per - mine.size;
  const toggle = async (e) => {
    if (!state.signed_in) { window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`; return; }
    setErr(''); setBusy(e.id);
    const { data, error } = await supabase.rpc('sessions_live_crowd_vote', { p_entry_id: e.id, p_on: !mine.has(e.id) });
    if (error) setErr(error.message); else live.setState(data);
    setBusy(null);
  };
  const list = [...ballot].sort((a, b) => (state.stage === b.id) - (state.stage === a.id) || pcRank[b.id] - pcRank[a.id]);
  return (
    <div className="rounded-2xl border border-lime-400/25 bg-lime-400/[0.04] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold flex items-center gap-2"><Users className="w-4 h-4 text-lime-400" />Your votes tonight</p>
        <span className="flex gap-1.5">{Array.from({ length: per }).map((_, i) => <span key={i} className={`w-3.5 h-3.5 rounded-full ${i < mine.size ? 'bg-lime-400' : 'border border-white/30'}`} />)}</span>
      </div>
      <p className={`text-xs ${state.open ? 'text-lime-300' : 'text-white/45'}`}>
        {!state.signed_in ? `Sign in to vote. Everyone watching gets ${per} votes a round. ${state.round > 1 ? 'In the final your votes pick the crowd favourite; the judges choose the winner.' : 'The audience counts for half the score.'}`
          : state.open ? (left > 0 ? `${left} of ${per} left. Tap Vote, tap again to take it back. ${state.round > 1 ? 'Your votes pick the crowd favourite.' : 'The audience counts for half the score.'}` : 'All your votes are in. Tap one to take it back.')
            : 'Voting opens when the host opens it. Play any act to hear it now.'}
      </p>
      {err && <p className="text-xs text-red-400">{err}</p>}
      <div className="space-y-1.5">
        {list.map(e => {
          const on = mine.has(e.id), here = state.stage === e.id;
          return (
            <div key={e.id} className={`flex items-center gap-3 rounded-xl p-2.5 border ${on ? 'border-lime-400 bg-lime-400/10' : here ? 'border-white/30 bg-white/[0.05]' : 'border-white/[0.06]'}`}>
              <PlayBtn e={e} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold truncate">{who(e)}{here && <span className="ml-2 text-[10px] text-lime-300">ON STAGE</span>}</span>
                <span className="block text-[11px] text-white/40 truncate">#{pcRank[e.id]} People's Choice · {Math.round(pts(e.id))} pts · {crowd[e.id] || 0} audience votes</span>
              </span>
              <button onClick={() => toggle(e)} disabled={(state.signed_in && !state.open) || busy === e.id || (!on && left <= 0 && state.signed_in)}
                className={`w-14 h-10 rounded-lg flex items-center justify-center disabled:opacity-50 ${on ? 'bg-lime-400 text-black' : 'border border-white/20 text-white/80'}`}>
                {busy === e.id ? <Loader className="w-4 h-4 animate-spin" /> : on ? <Check className="w-5 h-5" /> : <span className="text-[11px] font-bold">Vote</span>}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// a sound switch for screens people are watching (browsers only allow sound after a tap)
export function SoundToggle({ on, set }) {
  return (
    <button onClick={() => { if (!on) ac(); set(!on); }} className="flex items-center gap-1.5 text-xs font-semibold text-white/60 px-3 py-2 rounded-lg border border-white/10">
      {on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}{on ? 'Sound on' : 'Sound off'}
    </button>
  );
}

// Inside a live stream about Sessions (the stream's title says Sessions): the show, the judges' pad and the
// host's controls, right under the video, so nobody has to leave the stream to vote or watch the tally.
export function SessionsStreamPanel() {
  const gate = useSchoolSessions();
  const comp = gate.config?.competition;
  const live = useShowLive(comp?.id);
  const [sound, setSound] = useState(false);
  if (!comp || !live.state) return null;
  return (
    <div className="mx-4 lg:mx-0 mt-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-lime-400 uppercase tracking-[0.2em] font-black">Sessions live final</p>
        <SoundToggle on={sound} set={setSound} />
      </div>
      <ShowControls live={live} compId={comp.id} />
      <JudgePad live={live} />
      <CrowdPad live={live} />
      <ShowScreen live={live} sound={sound} />
    </div>
  );
}
