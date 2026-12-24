// src/components/AffiliateVideos.js
// The media team tabs on the affiliate dashboard:
//   VideoIdeas: Steve's example video plus script variations, each ready to film.
//               Everyone opens on their own version, so the team's videos don't all match.
//   MyVideos:   paste the TikTok, Short or Reel you posted, and keep its views up to date.
import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { Video, Copy, Check, Link as LinkIcon, Play, Eye, Trash2, Sparkles, Star } from 'lucide-react';

export function platformOf(url) {
  const u = (url || '').toLowerCase();
  if (/tiktok\.com/.test(u)) return 'tiktok';
  if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
  if (/instagram\.com/.test(u)) return 'instagram';
  if (/facebook\.com|fb\.watch/.test(u)) return 'facebook';
  return 'other';
}
const PLAT = {
  tiktok: { label: 'TikTok', cls: 'from-pink-500/30 to-cyan-400/20' },
  youtube: { label: 'YouTube Shorts', cls: 'from-red-600/30 to-red-400/10' },
  instagram: { label: 'Instagram Reels', cls: 'from-fuchsia-500/30 to-amber-400/20' },
  facebook: { label: 'Facebook Reels', cls: 'from-blue-600/30 to-blue-400/10' },
  other: { label: 'Video', cls: 'from-white/10 to-white/5' },
};

// A steady pick per person and idea, spread evenly over the versions.
// The same as versionFor() in netlify/functions/send-creator-idea.js, which names it in the email.
export function versionFor(userId, ideaId, count) {
  if (!count || !userId) return 0;
  const s = String(userId) + ':' + String(ideaId);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h % count;
}

function CopyBtn({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch (e) {} }}
      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] text-xs font-semibold text-white/70">
      {done ? <Check className="w-3.5 h-3.5 text-lime-300" /> : <Copy className="w-3.5 h-3.5" />}{done ? 'Copied' : 'Copy'}
    </button>
  );
}

function PasteLink({ ideaId, variation, onDone }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    const u = url.trim();
    if (!/^https:\/\//i.test(u)) { setErr('Paste the full link, starting with https://'); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.from('creator_posts').insert({ url: u, platform: platformOf(u), idea_id: ideaId || null, variation: variation == null ? null : variation });
    setBusy(false);
    if (error) { setErr(/duplicate|unique/i.test(error.message) ? 'You already added that video' : 'That did not save. Try again.'); return; }
    setUrl(''); onDone && onDone();
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input value={url} onChange={e => setUrl(e.target.value)} placeholder="Paste your TikTok, Short or Reel link"
          className="flex-1 min-w-0 px-3 py-2.5 rounded-lg bg-black/50 border border-white/10 text-sm" />
        <button onClick={save} disabled={busy} className="px-4 rounded-lg bg-lime-500 text-black font-bold text-sm disabled:opacity-40">{busy ? '...' : 'Add'}</button>
      </div>
      {err && <p className="text-xs text-red-400">{err}</p>}
    </div>
  );
}

function IdeaCard({ idea, userId, onPosted }) {
  const vars = idea.variations || [];
  const mineV = versionFor(userId, idea.id, vars.length);
  const [videoUrl, setVideoUrl] = useState(null);
  const [pick, setPick] = useState(mineV);
  const [posting, setPosting] = useState(false);
  useEffect(() => { setPick(mineV); }, [mineV]);
  useEffect(() => {
    if (!idea.example_path) return;
    supabase.storage.from('creator-examples').createSignedUrl(idea.example_path, 3600).then(({ data }) => data && setVideoUrl(data.signedUrl));
  }, [idea.example_path]);
  const v = vars[pick];
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
      <div className="grid md:grid-cols-[220px_1fr]">
        <div className="bg-black aspect-[9/16] md:aspect-auto md:min-h-[360px] flex items-center justify-center">
          {videoUrl ? <video src={videoUrl} controls playsInline className="w-full h-full object-contain" />
            : idea.reference_url ? <a href={idea.reference_url} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-2 text-white/60"><Play className="w-10 h-10" /><span className="text-xs">Watch the example</span></a>
            : <Video className="w-10 h-10 text-white/20" />}
        </div>
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-lime-300" /><h3 className="font-black text-lg">{idea.title}</h3></div>
          {idea.hook && <p className="text-sm text-white/70"><span className="text-lime-300 font-bold">Hook: </span>{idea.hook}</p>}
          {idea.tips && <p className="text-xs text-white/50">{idea.tips}</p>}
          {vars.length > 1 && <p className="text-xs text-lime-300/80">Your version is picked for you so the team's videos all look different. You can still film another one.</p>}
          {vars.length > 0 && (
            <>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {[mineV, ...vars.map((_, i) => i).filter(i => i !== mineV)].map(i => [vars[i], i]).map(([x, i]) => (
                  <button key={i} onClick={() => setPick(i)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border ${i === pick ? 'bg-lime-500/20 border-lime-400/60 text-lime-200' : 'bg-white/[0.04] border-white/10 text-white/60'}`}>
                    {i === mineV ? 'Yours: ' : (i + 1) + '. '}{x.style || 'Version'}
                  </button>
                ))}
              </div>
              {v && (
                <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2"><p className="font-bold text-sm">{v.hook}</p><CopyBtn text={v.hook + '\n\n' + v.script} /></div>
                  <p className="text-sm text-white/80 whitespace-pre-line">{v.script}</p>
                  {v.shots && v.shots.length > 0 && (
                    <div className="pt-1">
                      <p className="text-[10px] uppercase tracking-wide font-bold text-white/40 mb-1">Shot list</p>
                      <ol className="text-xs text-white/65 space-y-1 list-decimal pl-4">{v.shots.map((s, i) => <li key={i}>{s}</li>)}</ol>
                    </div>
                  )}
                  {v.caption && <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/[0.06]"><p className="text-xs text-white/60">{v.caption}</p><CopyBtn text={v.caption} /></div>}
                </div>
              )}
            </>
          )}
          {idea.script && !vars.length && <p className="text-sm text-white/80 whitespace-pre-line">{idea.script}</p>}
          {posting
            ? <PasteLink ideaId={idea.id} variation={vars.length ? pick : null} onDone={() => { setPosting(false); onPosted && onPosted(); }} />
            : <button onClick={() => setPosting(true)} className="w-full py-3 rounded-xl bg-lime-500 text-black font-black flex items-center justify-center gap-2"><LinkIcon className="w-4 h-4" />I posted this, add my link</button>}
        </div>
      </div>
    </div>
  );
}

export function VideoIdeas({ onPosted }) {
  const [ideas, setIdeas] = useState(null);
  const [userId, setUserId] = useState(null);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data && data.user ? data.user.id : null));
    supabase.from('creator_ideas').select('*').eq('status', 'active').order('created_at', { ascending: false })
      .then(({ data }) => setIdeas(data || []));
  }, []);
  if (ideas === null) return <div className="h-32 rounded-2xl bg-white/[0.03] animate-pulse" />;
  if (!ideas.length) return (
    <div className="rounded-2xl border border-white/[0.06] p-6 text-center space-y-2">
      <Video className="w-8 h-8 text-lime-300 mx-auto" />
      <p className="font-bold">Video ideas land here</p>
      <p className="text-sm text-white/50">Each one comes with an example and scripts you can film your way.</p>
    </div>
  );
  return <div className="space-y-4">{ideas.map(i => <IdeaCard key={i.id} idea={i} userId={userId} onPosted={onPosted} />)}</div>;
}

export function MyVideos() {
  const [posts, setPosts] = useState(null);
  const load = useCallback(() => {
    supabase.from('creator_posts').select('*').order('created_at', { ascending: false }).then(({ data }) => setPosts(data || []));
  }, []);
  useEffect(() => { load(); }, [load]);
  const setViews = async (p, val) => {
    const n = Math.max(0, parseInt(String(val).replace(/\D/g, ''), 10) || 0);
    await supabase.from('creator_posts').update({ views: n }).eq('id', p.id);
    setPosts(ps => ps.map(x => x.id === p.id ? { ...x, views: n } : x));
  };
  const remove = async (p) => { await supabase.from('creator_posts').delete().eq('id', p.id); load(); };
  const total = (posts || []).reduce((a, p) => a + (p.views || 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-white/[0.06] p-4"><p className="text-2xl font-black">{posts ? posts.length : '...'}</p><p className="text-xs text-white/50">Videos posted</p></div>
        <div className="rounded-2xl border border-white/[0.06] p-4"><p className="text-2xl font-black">{total.toLocaleString()}</p><p className="text-xs text-white/50">Views</p></div>
      </div>
      <div className="rounded-2xl border border-white/[0.06] p-4 space-y-2">
        <p className="text-xs text-white/40 uppercase tracking-wide font-bold">Add a video</p>
        <PasteLink onDone={load} />
      </div>
      {(posts || []).map(p => (
        <div key={p.id} className={`rounded-2xl p-3 bg-gradient-to-r ${PLAT[p.platform].cls} flex items-center gap-3`}>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold">{PLAT[p.platform].label}</span>
              {p.status === 'featured' && <span className="flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-lime-500 text-black"><Star className="w-3 h-3" />Featured</span>}
              {p.status === 'approved' && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/20">Seen by the team</span>}
            </div>
            <a href={p.url} target="_blank" rel="noreferrer" className="text-xs text-white/70 truncate block">{p.url}</a>
          </div>
          <label className="flex items-center gap-1 bg-black/40 rounded-lg px-2 py-1.5" title="How many views it has now">
            <Eye className="w-3.5 h-3.5 text-white/60" />
            <input defaultValue={p.views || ''} onBlur={e => setViews(p, e.target.value)} placeholder="views" inputMode="numeric" className="w-16 bg-transparent text-sm text-right" />
          </label>
          <button onClick={() => remove(p)} title="Remove" className="p-2 rounded-lg bg-black/30"><Trash2 className="w-4 h-4 text-white/60" /></button>
        </div>
      ))}
    </div>
  );
}
