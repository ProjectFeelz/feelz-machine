// src/pages/AdminCreators.js
// Admin: the media team, in the same look as the affiliate dashboard.
//   Videos:  every video the team posted, playing right here, with who made it,
//            which pitch and version it came from, and its views. Mark Seen or Featured.
//   Pitches: make a new pitch, and see how each one is doing (videos, views, creators).
//            Email the team about a live pitch: preview, test to me, then send. Each person
//            is handed one version (packs KB makes from trending videos land here too).
//   Answers: everyone's questionnaire, with their stats screenshots and videos.
//   Invite:  the invite email (preview, test to me, then send).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import {
  Mail, Send, Eye, Check, Video, Users, X, Sparkles, Star, Play, ExternalLink, Trash2,
  BarChart2, Film, Camera, Mic, EyeOff, Archive, RotateCcw, Image as ImageIcon, ChevronDown, ChevronUp,
} from 'lucide-react';
import { NewIdea } from '../components/AdminCreatorIdeas';

const PLAT = {
  tiktok: { label: 'TikTok', cls: 'from-pink-500/30 to-cyan-400/20' },
  youtube: { label: 'YouTube Shorts', cls: 'from-red-600/30 to-red-400/10' },
  instagram: { label: 'Instagram Reels', cls: 'from-fuchsia-500/30 to-amber-400/20' },
  facebook: { label: 'Facebook Reels', cls: 'from-blue-600/30 to-blue-400/10' },
  other: { label: 'Video', cls: 'from-white/10 to-white/5' },
};
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const PL_SHORT = { tiktok: 'TikTok', youtube: 'YT Shorts', instagram: 'Reels', facebook: 'FB Reels' };
const SHORT_FORM = { yes: 'Posts short videos', sometimes: 'Posts sometimes', not_yet: 'Not posting yet' };
const ON_CAMERA = { face: ['On camera', Camera], voice: ['Voice only', Mic], faceless: ['Faceless', EyeOff] };
const STATUS = {
  submitted: ['New', 'bg-purple-500/20 text-purple-300'],
  approved: ['Seen', 'bg-white/15 text-white/70'],
  featured: ['Featured', 'bg-lime-500 text-black'],
};

async function callIdea(ideaId, mode, extra = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/.netlify/functions/send-creator-idea', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session ? session.access_token : ''}` },
    body: JSON.stringify({ idea_id: ideaId, mode, ...extra }),
  });
  return res.json().catch(() => ({ error: 'No answer from the server' }));
}

function EmailTeam({ idea }) {
  const [preview, setPreview] = useState(null);
  const [show, setShow] = useState(false);
  const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => callIdea(idea.id, 'preview').then(setPreview);
  useEffect(() => { load(); }, [idea.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const test = async () => { setBusy('test'); const r = await callIdea(idea.id, 'test'); setBusy(''); setMsg(r.ok ? `Test sent to ${r.to}` : `Test failed: ${r.error}`); if (r.ok) setTested(true); };
  const send = async () => {
    if (!preview || !window.confirm(`Email this pitch to ${preview.recipients} affiliates?`)) return;
    setBusy('send'); const r = await callIdea(idea.id, 'send', { confirm: 'SEND' }); setBusy('');
    setMsg(r.error ? `Failed: ${r.error}` : `Sent ${r.sent}${r.failed ? `, ${r.failed} failed` : ''}`);
    load();
  };
  const left = preview ? preview.recipients : null;
  return (
    <div className="rounded-xl bg-white/[0.03] border border-lime-400/20 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-bold text-sm"><Mail className="w-4 h-4 text-lime-300" />Email the team</span>
        <span className="text-xs text-white/40">{left == null ? '...' : left ? `${left} not told yet` : 'Everyone has it'}</span>
      </div>
      {show && preview && preview.html && <iframe title="Pitch email preview" srcDoc={preview.html} className="w-full h-[440px] rounded-xl border border-white/10 bg-black" />}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setShow(s => !s)} className="px-3 py-2 rounded-lg bg-white/10 text-sm">{show ? 'Hide email' : 'See the email'}</button>
        <button onClick={test} disabled={!!busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 text-sm font-bold"><Eye className="w-4 h-4" />{busy === 'test' ? 'Sending...' : 'Test to me'}</button>
        <button onClick={send} disabled={!tested || !!busy || !left} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-lime-500 text-black text-sm font-black disabled:opacity-30"><Send className="w-4 h-4" />{busy === 'send' ? 'Sending...' : `Send to ${left || 0}`}</button>
      </div>
      {!tested && left > 0 && <p className="text-xs text-white/40">A test to yourself unlocks Send. Each person gets their own version.</p>}
      {msg && <p className="text-sm text-lime-300">{msg}</p>}
    </div>
  );
}

async function callInvite(mode, extra = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/.netlify/functions/send-creator-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session ? session.access_token : ''}` },
    body: JSON.stringify({ mode, ...extra }),
  });
  return res.json();
}

// The address a video plays from inside the page, or null when the platform has none
export function embedOf(url, platform) {
  const u = String(url || '');
  if (platform === 'tiktok') { const m = u.match(/\/video\/(\d+)/); return m ? `https://www.tiktok.com/embed/v2/${m[1]}` : null; }
  if (platform === 'youtube') {
    const m = u.match(/(?:shorts\/|youtu\.be\/|[?&]v=|embed\/)([\w-]{11})/);
    return m ? `https://www.youtube.com/embed/${m[1]}?rel=0&modestbranding=1` : null;
  }
  if (platform === 'instagram') { const m = u.match(/instagram\.com\/(?:reel|reels|p)\/([\w-]+)/); return m ? `https://www.instagram.com/reel/${m[1]}/embed` : null; }
  if (platform === 'facebook') return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false`;
  return null;
}
function thumbOf(url, platform) {
  if (platform !== 'youtube') return null;
  const m = String(url).match(/(?:shorts\/|youtu\.be\/|[?&]v=|embed\/)([\w-]{11})/);
  return m ? `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg` : null;
}
const ago = iso => {
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (h < 1) return 'just now'; if (h < 24) return Math.round(h) + 'h ago';
  const d = Math.round(h / 24); return d < 30 ? d + 'd ago' : new Date(iso).toLocaleDateString();
};

function StatCard({ icon: Icon, label, value, color = 'text-lime-300' }) {
  return (
    <div className="bg-white/[0.03] rounded-2xl p-4 border border-white/[0.06]">
      <div className="flex items-center justify-between mb-2">
        <Icon className={`w-5 h-5 ${color}`} />
        <span className={`text-2xl font-black ${color}`}>{value}</span>
      </div>
      <p className="text-xs text-white/40">{label}</p>
    </div>
  );
}

function Chips({ value, onChange, options }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)}
          className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border ${value === k ? 'bg-lime-500/20 border-lime-400/60 text-lime-200' : 'bg-white/[0.04] border-white/10 text-white/60'}`}>{l}</button>
      ))}
    </div>
  );
}

function Empty({ icon: Icon, title, text }) {
  return (
    <div className="text-center py-10 rounded-2xl border border-white/[0.06] bg-white/[0.02]">
      <Icon className="w-8 h-8 mx-auto mb-2 text-lime-300 opacity-60" />
      <p className="text-sm font-bold">{title}</p>
      {text && <p className="text-xs text-white/40 mt-1 max-w-xs mx-auto">{text}</p>}
    </div>
  );
}

// ── Videos ──────────────────────────────────────────────────────────────────
function VideoCard({ p, who, pitch, onStatus, onRemove }) {
  const [play, setPlay] = useState(false);
  const pl = PLAT[p.platform] || PLAT.other;
  const embed = embedOf(p.url, p.platform), thumb = thumbOf(p.url, p.platform);
  const st = STATUS[p.status] || STATUS.submitted;
  const variation = pitch && p.variation != null ? (pitch.variations || [])[p.variation] : null;
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] overflow-hidden flex flex-col">
      <div className="relative bg-black aspect-[9/16]">
        {play && embed
          ? <iframe title={`Video by ${who}`} src={embed} className="absolute inset-0 w-full h-full" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          : (
            <button onClick={() => embed ? setPlay(true) : window.open(p.url, '_blank', 'noopener')}
              className={`absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-b ${pl.cls}`}>
              {thumb && <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" />}
              <span className="relative w-14 h-14 rounded-full bg-black/60 flex items-center justify-center"><Play className="w-6 h-6 ml-0.5" /></span>
              <span className="relative text-xs font-bold">{embed ? 'Play here' : `Open on ${pl.label}`}</span>
            </button>
          )}
        <span className={`absolute top-2 left-2 text-[10px] font-black px-2 py-0.5 rounded-full ${st[1]}`}>{p.status === 'featured' && <Star className="w-3 h-3 inline -mt-0.5 mr-0.5" />}{st[0]}</span>
        <span className="absolute top-2 right-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/70">{PL_SHORT[p.platform] || 'Video'}</span>
        <div className="absolute bottom-2 right-2 flex gap-1.5">
          <a href={p.url} target="_blank" rel="noreferrer" title="Open on the platform" className="w-8 h-8 rounded-full bg-black/70 flex items-center justify-center"><ExternalLink className="w-3.5 h-3.5" /></a>
          <button onClick={() => onRemove(p)} title="Remove from the list" className="w-8 h-8 rounded-full bg-black/70 flex items-center justify-center"><Trash2 className="w-3.5 h-3.5 text-white/70" /></button>
        </div>
      </div>
      <div className="p-3 space-y-2 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <b className="text-sm truncate">{who}</b>
          <span className="flex items-center gap-1 text-xs text-white/70 shrink-0"><Eye className="w-3.5 h-3.5" />{(p.views || 0).toLocaleString()}</span>
        </div>
        <p className="text-xs text-white/50 leading-snug">
          {pitch ? <><span className="text-lime-200">{pitch.title}</span>{variation ? ` · version ${p.variation + 1}${variation.style ? `, ${variation.style}` : ''}` : ''}</> : 'Their own idea'}
          <span className="text-white/30"> · {ago(p.created_at)}</span>
        </p>
        <div className="mt-auto flex gap-1.5 pt-1">
          <button onClick={() => onStatus(p, 'approved')} className={`flex-1 py-2 rounded-lg text-xs font-bold ${p.status === 'approved' ? 'bg-white text-black' : 'bg-white/10'}`}>Seen</button>
          <button onClick={() => onStatus(p, p.status === 'featured' ? 'approved' : 'featured')} className={`flex-1 py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1 ${p.status === 'featured' ? 'bg-lime-500 text-black' : 'bg-white/10'}`}><Star className="w-3.5 h-3.5" />Feature</button>
        </div>
      </div>
    </div>
  );
}

function VideosTab({ posts, nameOf, ideaById, reload }) {
  const [plat, setPlat] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('new');
  const list = useMemo(() => {
    let l = posts.filter(p => (plat === 'all' || p.platform === plat) && (status === 'all' || p.status === status));
    return sort === 'views' ? [...l].sort((a, b) => (b.views || 0) - (a.views || 0)) : l;
  }, [posts, plat, status, sort]);
  const setPost = async (p, s) => { await supabase.from('creator_posts').update({ status: s }).eq('id', p.id); reload(); };
  const remove = async p => { if (!window.confirm(`Remove this video by ${nameOf(p.user_id)}? It only leaves the list; the video stays on ${PLAT[p.platform].label}.`)) return; await supabase.from('creator_posts').delete().eq('id', p.id); reload(); };
  if (!posts.length) return <Empty icon={Film} title="No videos yet" text="When the team posts from a pitch and adds the link, it plays here." />;
  return (
    <div className="space-y-3">
      <Chips value={plat} onChange={setPlat} options={[['all', 'Every platform'], ...Object.entries(PL_SHORT).filter(([k]) => posts.some(p => p.platform === k))]} />
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <Chips value={status} onChange={setStatus} options={[['all', 'All'], ['submitted', 'New'], ['approved', 'Seen'], ['featured', 'Featured']]} />
        <Chips value={sort} onChange={setSort} options={[['new', 'Newest'], ['views', 'Most views']]} />
      </div>
      {list.length === 0
        ? <Empty icon={Film} title="Nothing matches" />
        : <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">{list.map(p => <VideoCard key={p.id} p={p} who={nameOf(p.user_id)} pitch={ideaById[p.idea_id]} onStatus={setPost} onRemove={remove} />)}</div>}
    </div>
  );
}

// ── Pitches ─────────────────────────────────────────────────────────────────
function PitchCard({ idea, posts, nameOf, onStatus }) {
  const [open, setOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState(null);
  const mine = posts.filter(p => p.idea_id === idea.id);
  const views = mine.reduce((a, p) => a + (p.views || 0), 0);
  const creators = new Set(mine.map(p => p.user_id)).size;
  const vars = idea.variations || [];
  const byVar = vars.map((_, i) => mine.filter(p => p.variation === i));
  useEffect(() => {
    if (!open || !idea.example_path || videoUrl) return;
    supabase.storage.from('creator-examples').createSignedUrl(idea.example_path, 3600).then(({ data }) => data && setVideoUrl(data.signedUrl));
  }, [open, idea.example_path, videoUrl]);
  return (
    <div className={`rounded-2xl border overflow-hidden ${idea.status === 'active' ? 'border-white/[0.08] bg-white/[0.02]' : 'border-white/[0.04] bg-white/[0.01] opacity-70'}`}>
      <button onClick={() => setOpen(o => !o)} className="w-full p-4 text-left flex items-center gap-3">
        <Sparkles className="w-5 h-5 text-lime-300 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2"><b className="truncate">{idea.title}</b>
            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${idea.status === 'active' ? 'bg-lime-500/20 text-lime-300' : 'bg-white/10 text-white/50'}`}>{idea.status === 'active' ? 'Live' : 'Retired'}</span></div>
          <p className="text-xs text-white/40">{plural(vars.length, 'version', 'versions')} · {new Date(idea.created_at).toLocaleDateString()}</p>
        </div>
        <div className="hidden sm:grid grid-cols-3 gap-4 text-center">
          <div><p className="font-black">{mine.length}</p><p className="text-[10px] text-white/40">{mine.length === 1 ? 'video' : 'videos'}</p></div>
          <div><p className="font-black">{views.toLocaleString()}</p><p className="text-[10px] text-white/40">views</p></div>
          <div><p className="font-black">{creators}</p><p className="text-[10px] text-white/40">{creators === 1 ? 'creator' : 'creators'}</p></div>
        </div>
        {open ? <ChevronUp className="w-4 h-4 text-white/40" /> : <ChevronDown className="w-4 h-4 text-white/40" />}
      </button>
      <div className="sm:hidden grid grid-cols-3 gap-2 px-4 pb-3 text-center">
        <div className="rounded-xl bg-white/[0.03] py-2"><p className="font-black">{mine.length}</p><p className="text-[10px] text-white/40">{mine.length === 1 ? 'video' : 'videos'}</p></div>
        <div className="rounded-xl bg-white/[0.03] py-2"><p className="font-black">{views.toLocaleString()}</p><p className="text-[10px] text-white/40">views</p></div>
        <div className="rounded-xl bg-white/[0.03] py-2"><p className="font-black">{creators}</p><p className="text-[10px] text-white/40">{creators === 1 ? 'creator' : 'creators'}</p></div>
      </div>
      {open && (
        <div className="border-t border-white/[0.06] grid md:grid-cols-[200px_1fr]">
          <div className={`bg-black flex items-center justify-center ${videoUrl ? 'aspect-[9/16] md:aspect-auto md:min-h-[320px]' : 'h-24 md:h-auto md:min-h-[200px]'}`}>
            {videoUrl ? <video src={videoUrl} controls playsInline className="w-full h-full object-contain" />
              : idea.reference_url ? <a href={idea.reference_url} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-2 text-white/60"><Play className="w-10 h-10" /><span className="text-xs">Your example</span></a>
              : <Video className="w-10 h-10 text-white/20" />}
          </div>
          <div className="p-4 space-y-3">
            {idea.source_url && <a href={idea.source_url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs text-white/50"><ExternalLink className="w-3.5 h-3.5" />Made by KB from your video{idea.source_views ? ` on ${Number(idea.source_views).toLocaleString()} views` : ''}</a>}
            {idea.hook && <p className="text-sm text-white/70"><span className="text-lime-300 font-bold">Hook: </span>{idea.hook}</p>}
            {idea.status === 'active' && <EmailTeam idea={idea} />}
            {vars.map((v, i) => (
              <div key={i} className="rounded-xl bg-black/40 border border-white/[0.06] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-lime-200">{i + 1}. {v.style || 'Version'}</span>
                  <span className="text-[11px] text-white/50">{plural(byVar[i].length, 'video', 'videos')} · {plural(byVar[i].reduce((a, p) => a + (p.views || 0), 0), 'view', 'views')}</span>
                </div>
                <p className="text-sm font-bold">{v.hook}</p>
                <p className="text-xs text-white/60 whitespace-pre-line line-clamp-4">{v.script}</p>
              </div>
            ))}
            {mine.length > 0 && <p className="text-xs text-white/50">Made by {[...new Set(mine.map(p => nameOf(p.user_id)))].join(', ')}</p>}
            <div className="flex gap-2">
              {idea.status === 'active'
                ? <button onClick={() => onStatus(idea, 'archived')} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 text-sm"><Archive className="w-4 h-4" />Retire</button>
                : <button onClick={() => onStatus(idea, 'active')} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-lime-500 text-black text-sm font-bold"><RotateCcw className="w-4 h-4" />Bring back</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PitchesTab({ ideas, posts, nameOf, reload }) {
  const [making, setMaking] = useState(false);
  const setIdea = async (i, status) => { await supabase.from('creator_ideas').update({ status }).eq('id', i.id); reload(); };
  const shown = ideas.filter(i => i.status !== 'draft');
  return (
    <div className="space-y-3">
      {making
        ? <div className="space-y-2"><NewIdea onSaved={() => { setMaking(false); reload(); }} /><button onClick={() => setMaking(false)} className="text-xs text-white/40">Close</button></div>
        : <button onClick={() => setMaking(true)} className="w-full py-3 rounded-xl bg-lime-500 text-black font-black flex items-center justify-center gap-2"><Sparkles className="w-4 h-4" />New pitch from one of your videos</button>}
      {shown.length === 0
        ? <Empty icon={Sparkles} title="No pitches yet" text="Drop one of your videos that did well. KB writes versions for the team to film their way." />
        : shown.map(i => <PitchCard key={i.id} idea={i} posts={posts} nameOf={nameOf} onStatus={setIdea} />)}
    </div>
  );
}

// ── Answers ─────────────────────────────────────────────────────────────────
function Shot({ path, onOpen }) {
  const [url, setUrl] = useState(null);
  useEffect(() => { supabase.storage.from('creator-proof').createSignedUrl(path, 600).then(({ data }) => data && setUrl(data.signedUrl)); }, [path]);
  return (
    <button onClick={() => url && onOpen(url)} className="w-20 h-28 rounded-lg overflow-hidden bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0">
      {url ? <img src={url} alt="Stats screenshot" className="w-full h-full object-cover" /> : <ImageIcon className="w-5 h-5 text-white/30" />}
    </button>
  );
}

function AnswerCard({ a, posts, onStatus, onShot }) {
  const theirs = posts.filter(p => p.user_id === a.user_id);
  const views = theirs.reduce((s, p) => s + (p.views || 0), 0);
  const cam = ON_CAMERA[a.on_camera];
  const st = a.status === 'in_team' ? ['In team', 'bg-lime-500/20 text-lime-300'] : a.status === 'not_now' ? ['Not now', 'bg-white/10 text-white/40'] : ['New', 'bg-purple-500/20 text-purple-300'];
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-full bg-lime-500/15 text-lime-300 font-black flex items-center justify-center shrink-0">{(a.display_name || 'C').slice(0, 1).toUpperCase()}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap"><b>{a.display_name || 'Creator'}</b><span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${st[1]}`}>{st[0]}</span></div>
          <p className="text-xs text-white/40">Answered {ago(a.created_at)}{theirs.length ? ` · ${plural(theirs.length, 'video', 'videos')}, ${plural(views, 'view', 'views')}` : ''}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-2 py-2.5"><p className="text-sm font-black text-lime-300">{a.posts_per_week ?? '?'}</p><p className="text-[11px] text-white/50">a week</p></div>
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-2 py-2.5 flex flex-col items-center">{cam ? React.createElement(cam[1], { className: 'w-4 h-4 text-lime-300' }) : <span className="text-sm font-black">?</span>}<p className="text-[11px] text-white/50 mt-0.5">{cam ? cam[0] : 'Camera'}</p></div>
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-2 py-2.5"><Film className="w-4 h-4 text-lime-300 mx-auto" /><p className="text-[11px] text-white/50 mt-0.5 leading-tight">{SHORT_FORM[a.posts_short_form] || 'Short videos'}</p></div>
      </div>
      {(a.platforms || []).length > 0 && (
        <div className="space-y-1.5">
          {(a.platforms || []).map(p => (
            <a key={p.key} href={p.link || undefined} target="_blank" rel="noreferrer" className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-gradient-to-r ${(PLAT[p.key] || PLAT.other).cls}`}>
              <span className="text-xs font-bold">{PL_SHORT[p.key] || p.key}</span>
              <span className="text-xs text-white/80">{p.followers ? `${p.followers} followers` : ''}{p.link ? ' ↗' : ''}</span>
            </a>
          ))}
        </div>
      )}
      {(a.styles || []).length > 0 && <div className="flex flex-wrap gap-1.5">{a.styles.map(s => <span key={s} className="text-xs px-2.5 py-1 rounded-full bg-lime-500/10 text-lime-200 border border-lime-400/20">{s}</span>)}</div>}
      {a.notes && <p className="text-sm text-white/70 bg-black/30 rounded-xl p-3 whitespace-pre-line">{a.notes}</p>}
      {(a.proof_paths || []).length > 0 && (
        <div><p className="text-[10px] uppercase tracking-wide font-bold text-white/40 mb-1.5">Their stats</p>
          <div className="flex gap-2 overflow-x-auto">{a.proof_paths.map(p => <Shot key={p} path={p} onOpen={onShot} />)}</div></div>
      )}
      <div className="flex gap-2">
        <button onClick={() => onStatus(a, 'in_team')} className={`flex-1 flex items-center justify-center gap-1 py-2.5 rounded-xl text-sm font-black ${a.status === 'in_team' ? 'bg-lime-500 text-black' : 'bg-white/10'}`}><Check className="w-4 h-4" />In the team</button>
        <button onClick={() => onStatus(a, 'not_now')} className={`flex-1 py-2.5 rounded-xl text-sm font-bold ${a.status === 'not_now' ? 'bg-white text-black' : 'bg-white/10'}`}>Not now</button>
      </div>
    </div>
  );
}

function AnswersTab({ apps, posts, reload, onShot }) {
  const [f, setF] = useState('all');
  const setStatus = async (a, status) => { await supabase.from('creator_applications').update({ status }).eq('id', a.id); reload(); };
  const list = apps.filter(a => f === 'all' || a.status === f);
  if (!apps.length) return <Empty icon={Users} title="No answers yet" text="When affiliates fill in the questionnaire from the invite, they show up here." />;
  return (
    <div className="space-y-3">
      <Chips value={f} onChange={setF} options={[['all', `All ${apps.length}`], ['new', 'New'], ['in_team', 'In the team'], ['not_now', 'Not now']]} />
      <div className="grid md:grid-cols-2 gap-3">{list.map(a => <AnswerCard key={a.id} a={a} posts={posts} onStatus={setStatus} onShot={onShot} />)}</div>
    </div>
  );
}

// ── Invite ──────────────────────────────────────────────────────────────────
function InviteTab({ invited, answered, inTeam }) {
  const [preview, setPreview] = useState(null);
  const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { callInvite('preview').then(setPreview); }, []);
  const test = async () => { setBusy('test'); const r = await callInvite('test'); setBusy(''); setMsg(r.ok ? `Test sent to ${r.to}` : `Test failed: ${r.error}`); if (r.ok) setTested(true); };
  const send = async () => {
    if (!preview || !window.confirm(`Send the invite to ${preview.recipients} affiliates?`)) return;
    setBusy('send'); const r = await callInvite('send', { confirm: 'SEND' }); setBusy('');
    setMsg(r.error ? `Failed: ${r.error}` : `Sent ${r.sent}${r.failed ? `, ${r.failed} failed` : ''}`);
    callInvite('preview').then(setPreview);
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[[invited, 'invited'], [answered, 'answered'], [inTeam, 'in the team']].map(([n, l]) => (
          <div key={l} className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-2 py-2.5"><p className="text-lg font-black text-lime-300">{n}</p><p className="text-[11px] text-white/50">{l}</p></div>
        ))}
      </div>
      <div className="bg-white/[0.03] rounded-2xl p-4 border border-white/[0.06] space-y-3">
        <div className="flex items-center justify-between"><span className="flex items-center gap-2 font-bold text-sm"><Mail className="w-4 h-4 text-lime-300" />Invite email</span><span className="text-xs text-white/40">{preview ? `${preview.recipients} not invited yet` : '...'}</span></div>
        {preview && preview.html && <iframe title="Invite preview" srcDoc={preview.html} className="w-full h-[480px] rounded-xl border border-white/10 bg-black" />}
        <div className="flex flex-wrap gap-2">
          <button onClick={test} disabled={!!busy} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/10 font-bold text-sm"><Eye className="w-4 h-4" />{busy === 'test' ? 'Sending...' : 'Send a test to me'}</button>
          <button onClick={send} disabled={!tested || !!busy || !preview || !preview.recipients} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-lime-500 text-black font-black text-sm disabled:opacity-30">
            <Send className="w-4 h-4" />{busy === 'send' ? 'Sending...' : `Send to ${preview ? preview.recipients : ''}`}
          </button>
        </div>
        {!tested && <p className="text-xs text-white/40">A test to yourself unlocks Send.</p>}
        {msg && <p className="text-sm text-lime-300">{msg}</p>}
      </div>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function AdminCreators() {
  const [tab, setTab] = useState(() => { const t = new URLSearchParams(window.location.search).get('tab'); return ['videos', 'pitches', 'answers', 'invite'].includes(t) ? t : 'videos'; });
  const [apps, setApps] = useState([]);
  const [posts, setPosts] = useState([]);
  const [ideas, setIdeas] = useState([]);
  const [invited, setInvited] = useState(0);
  const [names, setNames] = useState({});
  const [shot, setShot] = useState(null);

  const load = useCallback(async () => {
    const [a, p, i, inv] = await Promise.all([
      supabase.from('creator_applications').select('*').order('created_at', { ascending: false }),
      supabase.from('creator_posts').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('creator_ideas').select('id,title,hook,status,variations,example_path,reference_url,created_at,source_url,source_views,emailed_at').order('created_at', { ascending: false }),
      supabase.from('creator_invites').select('user_id', { count: 'exact', head: true }),
    ]);
    const A = a.data || [], P = p.data || [];
    setApps(A); setPosts(P); setIdeas(i.data || []); setInvited(inv.count || 0);
    // Names: their answer first, then their artist name
    const map = {}; A.forEach(x => { if (x.display_name) map[x.user_id] = x.display_name; });
    const missing = [...new Set(P.map(x => x.user_id))].filter(u => !map[u]);
    if (missing.length) {
      const { data: ar } = await supabase.from('artists').select('user_id,artist_name').in('user_id', missing);
      (ar || []).forEach(x => { if (x.artist_name && !map[x.user_id]) map[x.user_id] = x.artist_name; });
    }
    setNames(map);
  }, []);
  useEffect(() => { load(); }, [load]);

  const nameOf = u => names[u] || 'Affiliate';
  const ideaById = useMemo(() => Object.fromEntries(ideas.map(i => [i.id, i])), [ideas]);
  const views = posts.reduce((s, p) => s + (p.views || 0), 0);
  const newVideos = posts.filter(p => p.status === 'submitted').length;
  const newAnswers = apps.filter(a => a.status === 'new').length;
  const tabs = [
    ['videos', 'Videos', Film, newVideos],
    ['pitches', 'Pitches', Sparkles, 0],
    ['answers', 'Answers', Users, newAnswers],
    ['invite', 'Invite', Mail, 0],
  ];

  return (
    <div className="min-h-screen bg-black text-white pb-24">
      <div className="max-w-5xl mx-auto">
        <div className="px-4 pt-6 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-lime-500/15 flex items-center justify-center"><Video className="w-6 h-6 text-lime-300" /></div>
          <div><h1 className="text-xl font-black">Media team</h1><p className="text-xs text-white/40">Your pitches, their videos, their answers</p></div>
        </div>

        <div className="px-4 mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={Film} label="Videos posted" value={posts.length} />
          <StatCard icon={BarChart2} label="Views on them" value={views.toLocaleString()} color="text-purple-400" />
          <StatCard icon={Users} label="In the team" value={apps.filter(a => a.status === 'in_team').length} color="text-blue-400" />
          <StatCard icon={Sparkles} label="Pitches live" value={ideas.filter(i => i.status === 'active').length} color="text-yellow-400" />
        </div>

        <div className="flex space-x-1 mx-4 mt-4 bg-white/[0.03] rounded-lg p-1 overflow-x-auto">
          {tabs.map(([key, label, Icon, n]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex-1 shrink-0 min-w-[84px] flex items-center justify-center space-x-1 py-2 px-2 rounded-md text-xs font-medium transition whitespace-nowrap ${tab === key ? 'bg-white text-black' : 'text-white/40 hover:text-white/60'}`}>
              <Icon className="w-3.5 h-3.5" /><span>{label}</span>
              {n > 0 && <span className={`ml-1 text-[10px] font-black px-1.5 rounded-full ${tab === key ? 'bg-black text-white' : 'bg-lime-500 text-black'}`}>{n}</span>}
            </button>
          ))}
        </div>

        <div className="px-4 mt-4">
          {tab === 'videos' && <VideosTab posts={posts} nameOf={nameOf} ideaById={ideaById} reload={load} />}
          {tab === 'pitches' && <PitchesTab ideas={ideas} posts={posts} nameOf={nameOf} reload={load} />}
          {tab === 'answers' && <AnswersTab apps={apps} posts={posts} reload={load} onShot={setShot} />}
          {tab === 'invite' && <InviteTab invited={invited} answered={apps.length} inTeam={apps.filter(a => a.status === 'in_team').length} />}
        </div>
      </div>

      {shot && (
        <div className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4" onClick={() => setShot(null)}>
          <img src={shot} alt="Stats screenshot" className="max-h-full max-w-full rounded-xl" />
          <button className="absolute top-4 right-4" aria-label="Close"><X className="w-7 h-7" /></button>
        </div>
      )}
    </div>
  );
}
