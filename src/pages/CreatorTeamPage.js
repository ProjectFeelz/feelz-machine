// src/pages/CreatorTeamPage.js
// The Feelz media team: creators who post short videos tell us where they post
// and what they make. Saved to creator_applications (one row per person).
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { screen } from '../utils/track';
import {
  ArrowLeft, Video, Mic, EyeOff, Check, Upload, X, Sparkles,
  MessageCircle, Laugh, GraduationCap, Music, Film, Users,
} from 'lucide-react';

const PLATFORMS = [
  { key: 'tiktok',    label: 'TikTok',          color: 'from-pink-500/30 to-cyan-400/20' },
  { key: 'youtube',   label: 'YouTube Shorts',  color: 'from-red-600/30 to-red-400/10' },
  { key: 'instagram', label: 'Instagram Reels', color: 'from-fuchsia-500/30 to-amber-400/20' },
  { key: 'facebook',  label: 'Facebook Reels',  color: 'from-blue-600/30 to-blue-400/10' },
];

const STYLES = [
  { key: 'talking',   label: 'Talk to camera', icon: MessageCircle },
  { key: 'skits',     label: 'Skits',          icon: Laugh },
  { key: 'tutorials', label: 'How-to',         icon: GraduationCap },
  { key: 'music',     label: 'Music & beats',  icon: Music },
  { key: 'reactions', label: 'Reactions',      icon: Film },
  { key: 'dance',     label: 'Dance',          icon: Users },
];

const CAMERA = [
  { key: 'face',     label: 'My face',     icon: Video },
  { key: 'voice',    label: 'Voice only',  icon: Mic },
  { key: 'faceless', label: 'No face, no voice', icon: EyeOff },
];

const POSTS = [
  { key: 'yes',       label: 'Yes, often' },
  { key: 'sometimes', label: 'Sometimes' },
  { key: 'not_yet',   label: 'Not yet' },
];

function Card({ n, title, children }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-3">
      <div className="flex items-center gap-3">
        <span className="w-7 h-7 rounded-full bg-lime-500/20 text-lime-300 text-sm font-bold flex items-center justify-center">{n}</span>
        <h2 className="font-bold">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function Chip({ on, onClick, icon: Icon, children }) {
  return (
    <button type="button" onClick={onClick}
      className={`flex items-center justify-start gap-2 min-h-[52px] px-3 py-2.5 rounded-xl border text-left text-sm font-semibold leading-tight transition
        ${on ? 'bg-lime-500/20 border-lime-400/60 text-lime-200' : 'bg-white/[0.04] border-white/[0.08] text-white/70'}`}>
      {Icon && <Icon className="w-4 h-4 shrink-0" />}<span className="flex-1 min-w-0">{children}</span>{on && <Check className="w-4 h-4 shrink-0" />}
    </button>
  );
}

export default function CreatorTeamPage() {
  const navigate = useNavigate();
  const { user, artist } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [posts, setPosts] = useState('');
  const [camera, setCamera] = useState('');
  const [styles, setStyles] = useState([]);
  const [perWeek, setPerWeek] = useState(3);
  const [platforms, setPlatforms] = useState({});
  const [proofs, setProofs] = useState([]);
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => { screen('creator-team'); }, []);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    (async () => {
      const { data } = await supabase.from('creator_applications').select('*').eq('user_id', user.id).maybeSingle();
      if (data) {
        setPosts(data.posts_short_form || '');
        setCamera(data.on_camera || '');
        setStyles(data.styles || []);
        setPerWeek(data.posts_per_week ?? 3);
        const p = {};
        (data.platforms || []).forEach(x => { p[x.key] = { link: x.link || '', followers: x.followers || '' }; });
        setPlatforms(p);
        setProofs(data.proof_paths || []);
        setNotes(data.notes || '');
        setDone(true);
      }
      setLoading(false);
    })();
  }, [user]);

  const togglePlatform = (k) => setPlatforms(p => {
    const n = { ...p };
    if (n[k]) delete n[k]; else n[k] = { link: '', followers: '' };
    return n;
  });
  const setPlat = (k, field, v) => setPlatforms(p => ({ ...p, [k]: { ...p[k], [field]: v } }));
  const toggleStyle = (k) => setStyles(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k]);

  const addProof = async (files) => {
    if (!files || !files.length || !user) return;
    setUploading(true); setErr('');
    const added = [];
    for (const f of Array.from(files).slice(0, 4)) {
      if (f.size > 10 * 1024 * 1024) { setErr('Each picture must be under 10 MB.'); continue; }
      const ext = (f.name.split('.').pop() || 'png').toLowerCase();
      const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const { error } = await supabase.storage.from('creator-proof').upload(path, f, { contentType: f.type });
      if (error) setErr('A picture did not upload. Try a PNG or JPG.'); else added.push(path);
    }
    setProofs(p => [...p, ...added].slice(0, 8));
    setUploading(false);
  };
  const removeProof = async (path) => {
    setProofs(p => p.filter(x => x !== path));
    await supabase.storage.from('creator-proof').remove([path]);
  };

  const save = async () => {
    setErr('');
    if (!posts) { setErr('Pick an answer in card 1.'); return; }
    setSaving(true);
    let affiliateId = null;
    const { data: aff } = await supabase.from('affiliates').select('id').eq('user_id', user.id).maybeSingle();
    if (aff) affiliateId = aff.id;
    const row = {
      user_id: user.id,
      affiliate_id: affiliateId,
      display_name: (artist && (artist.artist_name || artist.name)) || user.email,
      posts_short_form: posts,
      on_camera: camera || null,
      styles,
      posts_per_week: Number(perWeek) || 0,
      platforms: Object.entries(platforms).map(([key, v]) => ({ key, link: (v.link || '').trim(), followers: (v.followers || '').trim() })),
      proof_paths: proofs,
      notes: notes.trim() || null,
    };
    const { error } = await supabase.from('creator_applications').upsert(row, { onConflict: 'user_id' });
    setSaving(false);
    if (error) { setErr('That did not save. Try again in a moment.'); return; }
    setDone(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) return <div className="min-h-screen bg-black" />;

  if (!user) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-white/[0.06] p-6 text-center space-y-4">
          <Sparkles className="w-10 h-10 text-lime-300 mx-auto" />
          <h1 className="text-xl font-bold">Join the Feelz media team</h1>
          <p className="text-sm text-white/50">Sign in first, then tell us where you post.</p>
          <button onClick={() => navigate('/login?redirect=/creators')} className="w-full py-3 rounded-xl bg-lime-500 text-black font-bold">Sign in</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white pb-32">
      <div className="max-w-xl mx-auto px-4 pt-6 space-y-4">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-white/50 text-sm"><ArrowLeft className="w-4 h-4" />Back</button>

        <div className="rounded-3xl p-6 bg-gradient-to-br from-lime-500/25 via-purple-600/20 to-black border border-lime-400/20 space-y-2">
          <Video className="w-9 h-9 text-lime-300" />
          <h1 className="text-2xl font-black">Feelz media team</h1>
          <p className="text-white/70 text-sm">We send you short video ideas that already work. You film them your way. Your link earns from every one.</p>
        </div>

        {done && (
          <div className="rounded-2xl border border-lime-400/40 bg-lime-500/10 p-4 flex items-center gap-3">
            <Check className="w-6 h-6 text-lime-300" />
            <div className="text-sm"><b>Got it, thank you.</b> <span className="text-white/60">You can change your answers any time.</span></div>
          </div>
        )}

        <Card n="1" title="Do you post short videos?">
          <div className="grid grid-cols-3 gap-2">
            {POSTS.map(o => <Chip key={o.key} on={posts === o.key} onClick={() => setPosts(o.key)}>{o.label}</Chip>)}
          </div>
        </Card>

        <Card n="2" title="Where do you post?">
          <div className="grid grid-cols-2 gap-2">
            {PLATFORMS.map(p => <Chip key={p.key} on={!!platforms[p.key]} onClick={() => togglePlatform(p.key)}>{p.label}</Chip>)}
          </div>
          {PLATFORMS.filter(p => platforms[p.key]).map(p => (
            <div key={p.key} className={`rounded-xl p-3 bg-gradient-to-r ${p.color} space-y-2`}>
              <p className="text-xs font-bold uppercase tracking-wide text-white/80">{p.label}</p>
              <input value={platforms[p.key].link} onChange={e => setPlat(p.key, 'link', e.target.value)} placeholder="Link to your page"
                className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-white/10 text-sm" />
              <input value={platforms[p.key].followers} onChange={e => setPlat(p.key, 'followers', e.target.value)} placeholder="Followers (rough is fine)"
                className="w-full px-3 py-2.5 rounded-lg bg-black/50 border border-white/10 text-sm" />
            </div>
          ))}
        </Card>

        <Card n="3" title="What do you make?">
          <div className="grid grid-cols-2 gap-2">
            {STYLES.map(s => <Chip key={s.key} icon={s.icon} on={styles.includes(s.key)} onClick={() => toggleStyle(s.key)}>{s.label}</Chip>)}
          </div>
        </Card>

        <Card n="4" title="On camera">
          <div className="grid grid-cols-3 gap-2">
            {CAMERA.map(c => <Chip key={c.key} icon={c.icon} on={camera === c.key} onClick={() => setCamera(c.key)}>{c.label}</Chip>)}
          </div>
        </Card>

        <Card n="5" title="Videos a week">
          <div className="flex items-center gap-4">
            <input type="range" min="0" max="21" value={perWeek} onChange={e => setPerWeek(e.target.value)} className="flex-1 accent-lime-400" />
            <span className="w-12 text-center text-2xl font-black text-lime-300">{perWeek}</span>
          </div>
        </Card>

        <Card n="6" title="Your stats (screenshots)">
          <p className="text-xs text-white/50">A screenshot of your views or followers page. Only our team sees it.</p>
          <div className="flex flex-wrap gap-2">
            {proofs.map(p => (
              <span key={p} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/[0.06] text-xs">
                <Check className="w-3.5 h-3.5 text-lime-300" />{p.split('/').pop().slice(0, 18)}
                <button onClick={() => removeProof(p)}><X className="w-3.5 h-3.5 text-white/50" /></button>
              </span>
            ))}
          </div>
          <label className="flex items-center justify-center gap-2 py-3 rounded-xl border border-dashed border-white/20 text-sm text-white/70 cursor-pointer">
            <Upload className="w-4 h-4" />{uploading ? 'Uploading…' : 'Add screenshots'}
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e => addProof(e.target.files)} />
          </label>
        </Card>

        <Card n="7" title="Anything else? (optional)">
          <textarea value={notes} onChange={e => setNotes(e.target.value.slice(0, 1000))} rows={3} placeholder="Ideas, your best video, languages you speak..."
            className="w-full px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-sm" />
        </Card>

        {err && <p className="text-sm text-red-400 text-center">{err}</p>}
        <button onClick={save} disabled={saving || uploading}
          className="w-full py-4 rounded-2xl bg-lime-500 text-black font-black text-lg disabled:opacity-40">
          {saving ? 'Saving…' : done ? 'Update my answers' : 'Send'}
        </button>
      </div>
    </div>
  );
}
