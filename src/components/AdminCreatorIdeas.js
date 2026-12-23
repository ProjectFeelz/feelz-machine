// src/components/AdminCreatorIdeas.js
// Admin: make a video idea for the media team.
// 1. Drop your example video.  2. It is heard in your browser (Whisper, free, nothing uploaded for this)
// and 4 still frames are taken.  3. Claude writes script variations in different styles.
// 4. Check them, then Publish: the team sees it under Video ideas.
// Also: every video the team posted, with views, to mark Seen or Featured.
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { Upload, Sparkles, Loader, Trash2, Send, Archive, Star, Eye, Video } from 'lucide-react';

const WHISPER_MODELS = ['Xenova/whisper-base', 'onnx-community/whisper-base', 'Xenova/whisper-tiny'];
let asrPromise = null;
async function getAsr(onStatus) {
  if (!asrPromise) asrPromise = (async () => {
    const { pipeline } = await import(/* webpackIgnore: true */ 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2');
    let last;
    for (const m of WHISPER_MODELS) {
      try { onStatus('Loading the listener (first time only)...'); return await pipeline('automatic-speech-recognition', m); } catch (e) { last = e; }
    }
    throw last;
  })().catch(e => { asrPromise = null; throw e; });
  return asrPromise;
}
async function transcribe(file, onStatus) {
  const asr = await getAsr(onStatus);
  onStatus('Listening to your video...');
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  ctx.close();
  const audio = buf.getChannelData(0);
  const out = await asr(audio, { chunk_length_s: 30, stride_length_s: 5 });
  return (out && out.text ? out.text : '').trim();
}
async function grabFrames(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video'); v.src = url; v.muted = true; v.playsInline = true;
  await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
  const frames = [];
  for (const f of [0.1, 0.35, 0.6, 0.85]) {
    v.currentTime = Math.max(0, v.duration * f);
    await new Promise(res => { v.onseeked = res; });
    const w = 360, h = Math.round(w * v.videoHeight / v.videoWidth) || 640;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    frames.push(c.toDataURL('image/jpeg', 0.72).split(',')[1]);
  }
  URL.revokeObjectURL(url);
  return { frames, duration: v.duration };
}

function NewIdea({ onSaved }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [count, setCount] = useState(5);
  const [transcript, setTranscript] = useState('');
  const [frames, setFrames] = useState([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [idea, setIdea] = useState(null);
  const poll = useRef(null);
  useEffect(() => () => clearInterval(poll.current), []);

  const pickFile = async (f) => {
    if (!f) return;
    if (f.size > 50 * 1048576) { setStatus('Videos must be under 50 MB. Export a shorter or smaller copy.'); return; }
    setFile(f); setPreview(URL.createObjectURL(f)); setIdea(null); setTranscript(''); setBusy(true);
    try {
      setStatus('Taking stills...'); const g = await grabFrames(f); setFrames(g.frames);
      const t = await transcribe(f, setStatus); setTranscript(t);
      setStatus(t ? 'Got it. Check the words, then write the scripts.' : 'No words heard. Type what you say, or write scripts from the pictures only.');
    } catch (e) {
      setStatus('The listener could not run here. Type what you say in the video below.');
    }
    setBusy(false);
  };

  const write = async () => {
    if (!file) return;
    setBusy(true); setStatus('Saving your video...');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
      const path = session.user.id + '/' + Date.now() + '.' + ext;
      const up = await supabase.storage.from('creator-examples').upload(path, file, { contentType: file.type || 'video/mp4' });
      if (up.error) throw up.error;
      const { data: row, error } = await supabase.from('creator_ideas').insert({
        title: title.trim() || 'New video idea', example_path: path, transcript: transcript.slice(0, 8000),
        status: 'draft', gen_status: 'working',
      }).select('*').single();
      if (error) throw error;
      setIdea(row); setStatus('Claude is writing ' + count + ' scripts. About a minute...');
      fetch('/.netlify/functions/creator-idea-variations-background', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ idea_id: row.id, transcript, frames, title, notes, count }),
      });
      clearInterval(poll.current);
      poll.current = setInterval(async () => {
        const { data } = await supabase.from('creator_ideas').select('*').eq('id', row.id).single();
        if (!data || data.gen_status === 'working') return;
        clearInterval(poll.current); setIdea(data); setBusy(false);
        setStatus(data.gen_status === 'ready' ? 'Done. Check the scripts, then Publish.' : 'That did not work: ' + (data.gen_error || 'try again'));
      }, 3000);
    } catch (e) { setBusy(false); setStatus('That did not work: ' + (e.message || 'try again')); }
  };

  const dropVar = async (i) => {
    const vars = (idea.variations || []).filter((_, j) => j !== i);
    const { data } = await supabase.from('creator_ideas').update({ variations: vars }).eq('id', idea.id).select('*').single();
    if (data) setIdea(data);
  };
  const publish = async () => {
    await supabase.from('creator_ideas').update({ status: 'active', title: title.trim() || idea.title }).eq('id', idea.id);
    setFile(null); setPreview(null); setIdea(null); setTranscript(''); setTitle(''); setNotes(''); setStatus('Published. The team sees it under Video ideas.');
    onSaved && onSaved();
  };

  return (
    <div className="rounded-2xl border border-lime-400/30 p-5 space-y-4">
      <div className="flex items-center gap-2 font-bold"><Sparkles className="w-5 h-5 text-lime-300" />New video idea</div>
      <div className="grid md:grid-cols-[220px_1fr] gap-4">
        <label className="aspect-[9/16] rounded-xl border border-dashed border-white/20 bg-black flex flex-col items-center justify-center gap-2 cursor-pointer overflow-hidden">
          {preview ? <video src={preview} controls playsInline className="w-full h-full object-contain" />
            : <><Upload className="w-8 h-8 text-white/50" /><span className="text-sm text-white/60 text-center px-3">Drop your video that worked</span></>}
          <input type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={e => pickFile(e.target.files[0])} />
        </label>
        <div className="space-y-3">
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Name it (e.g. 'Made this beat in a browser')"
            className="w-full px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-sm" />
          <div>
            <p className="text-xs text-white/40 mb-1">What you say in the video (fix any words it got wrong)</p>
            <textarea value={transcript} onChange={e => setTranscript(e.target.value)} rows={5}
              className="w-full px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-sm" />
          </div>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Notes for the scripts (optional): who it's for, what to push"
            className="w-full px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-sm" />
          <div className="flex items-center gap-3">
            <span className="text-sm text-white/60">Scripts</span>
            {[3, 5, 8].map(n => <button key={n} onClick={() => setCount(n)} className={`w-10 h-9 rounded-lg font-bold text-sm ${count === n ? 'bg-lime-500 text-black' : 'bg-white/10'}`}>{n}</button>)}
          </div>
          <button onClick={write} disabled={!file || busy} className="w-full py-3 rounded-xl bg-lime-500 text-black font-black flex items-center justify-center gap-2 disabled:opacity-30">
            {busy ? <Loader className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}Write the scripts
          </button>
          {status && <p className="text-sm text-lime-300">{status}</p>}
        </div>
      </div>
      {idea && (idea.variations || []).length > 0 && (
        <div className="space-y-3">
          <div className="grid md:grid-cols-2 gap-3">
            {idea.variations.map((v, i) => (
              <div key={i} className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between"><span className="text-xs font-black px-2 py-0.5 rounded-full bg-lime-500/20 text-lime-200">{i + 1}. {v.style}</span>
                  <button onClick={() => dropVar(i)} title="Remove this one"><Trash2 className="w-4 h-4 text-white/40" /></button></div>
                <p className="font-bold text-sm">{v.hook}</p>
                <p className="text-sm text-white/75 whitespace-pre-line">{v.script}</p>
                {v.caption && <p className="text-xs text-white/50">{v.caption}</p>}
              </div>
            ))}
          </div>
          <button onClick={publish} className="w-full py-3 rounded-xl bg-lime-500 text-black font-black flex items-center justify-center gap-2"><Send className="w-4 h-4" />Publish to the team</button>
        </div>
      )}
    </div>
  );
}

export default function AdminCreatorIdeas() {
  const [ideas, setIdeas] = useState([]);
  const [posts, setPosts] = useState([]);
  const load = useCallback(async () => {
    const [{ data: i }, { data: p }] = await Promise.all([
      supabase.from('creator_ideas').select('id,title,status,variations,created_at').neq('status', 'draft').order('created_at', { ascending: false }),
      supabase.from('creator_posts').select('*').order('created_at', { ascending: false }).limit(200),
    ]);
    setIdeas(i || []); setPosts(p || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const setIdea = async (id, status) => { await supabase.from('creator_ideas').update({ status }).eq('id', id); load(); };
  const setPost = async (id, status) => { await supabase.from('creator_posts').update({ status }).eq('id', id); load(); };
  const title = id => (ideas.find(i => i.id === id) || {}).title || 'Own idea';

  return (
    <div className="space-y-6">
      <NewIdea onSaved={load} />
      <div className="space-y-2">
        <div className="flex items-center gap-2 font-bold"><Video className="w-5 h-5 text-lime-300" />Ideas</div>
        {ideas.length === 0 && <p className="text-sm text-white/40">No ideas published yet.</p>}
        {ideas.map(i => (
          <div key={i.id} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
            <div className="flex-1"><b>{i.title}</b><p className="text-xs text-white/50">{(i.variations || []).length} scripts · {posts.filter(p => p.idea_id === i.id).length} videos posted</p></div>
            {i.status === 'active'
              ? <button onClick={() => setIdea(i.id, 'archived')} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white/10 text-sm"><Archive className="w-4 h-4" />Retire</button>
              : <button onClick={() => setIdea(i.id, 'active')} className="px-3 py-2 rounded-lg bg-lime-500 text-black text-sm font-bold">Bring back</button>}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <div className="flex items-center gap-2 font-bold"><Eye className="w-5 h-5 text-lime-300" />Videos the team posted</div>
        {posts.length === 0 && <p className="text-sm text-white/40">None yet.</p>}
        {posts.map(p => (
          <div key={p.id} className="flex items-center gap-3 rounded-xl border border-white/10 p-3">
            <div className="flex-1 min-w-0"><p className="text-xs text-white/50">{title(p.idea_id)} · {p.platform} · {(p.views || 0).toLocaleString()} views</p>
              <a href={p.url} target="_blank" rel="noreferrer" className="text-sm truncate block text-lime-200">{p.url}</a></div>
            <button onClick={() => setPost(p.id, 'approved')} className={`px-3 py-2 rounded-lg text-sm ${p.status === 'approved' ? 'bg-white/20' : 'bg-white/10'}`}>Seen</button>
            <button onClick={() => setPost(p.id, 'featured')} className={`flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-bold ${p.status === 'featured' ? 'bg-lime-500 text-black' : 'bg-white/10'}`}><Star className="w-4 h-4" />Feature</button>
          </div>
        ))}
      </div>
    </div>
  );
}

export { NewIdea };
