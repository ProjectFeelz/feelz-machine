// src/pages/AdminCreators.js
// Admin: the media team. Send the invite (preview, test to me, then send) and
// see everyone's answers with their stats screenshots.
import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { Mail, Send, Eye, Check, Video, Users, X, Sparkles } from 'lucide-react';
import AdminCreatorIdeas from '../components/AdminCreatorIdeas';

const PL = { tiktok: 'TikTok', youtube: 'YT Shorts', instagram: 'Reels', facebook: 'FB Reels' };

async function call(mode, extra = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch('/.netlify/functions/send-creator-invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session ? session.access_token : ''}` },
    body: JSON.stringify({ mode, ...extra }),
  });
  return res.json();
}

export default function AdminCreators() {
  const [preview, setPreview] = useState(null);
  const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [apps, setApps] = useState([]);
  const [shot, setShot] = useState(null);
  const [view, setView] = useState('ideas');

  const load = async () => {
    const { data } = await supabase.from('creator_applications').select('*').order('created_at', { ascending: false });
    setApps(data || []);
  };
  useEffect(() => { call('preview').then(setPreview); load(); }, []);

  const test = async () => { setBusy('test'); const r = await call('test'); setBusy(''); setMsg(r.ok ? `Test sent to ${r.to}` : `Test failed: ${r.error}`); if (r.ok) setTested(true); };
  const send = async () => {
    if (!preview || !window.confirm(`Send the invite to ${preview.recipients} affiliates?`)) return;
    setBusy('send'); const r = await call('send', { confirm: 'SEND' }); setBusy('');
    setMsg(r.error ? `Failed: ${r.error}` : `Sent ${r.sent}${r.failed ? `, ${r.failed} failed` : ''}`);
    call('preview').then(setPreview);
  };
  const setStatus = async (id, status) => { await supabase.from('creator_applications').update({ status }).eq('id', id); load(); };
  const openShot = async (path) => {
    const { data } = await supabase.storage.from('creator-proof').createSignedUrl(path, 300);
    if (data) setShot(data.signedUrl);
  };

  return (
    <div className="min-h-screen bg-black text-white p-4 md:p-8 space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-3"><Video className="w-7 h-7 text-lime-300" /><h1 className="text-2xl font-black">Media team</h1></div>
      <div className="flex gap-2">
        {[['ideas', 'Video ideas', Sparkles], ['team', 'Invite and answers', Users]].map(([k, l, I]) => (
          <button key={k} onClick={() => setView(k)} className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm ${view === k ? 'bg-lime-500 text-black' : 'bg-white/10'}`}><I className="w-4 h-4" />{l}</button>
        ))}
      </div>
      {view === 'ideas' && <AdminCreatorIdeas />}
      {view === 'team' && <>

      <div className="rounded-2xl border border-white/10 p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold"><Mail className="w-5 h-5 text-lime-300" />Invite email</div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-2xl font-black">{preview ? preview.recipients : '…'}</div><div className="text-xs text-white/50">will get it</div></div>
          <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-2xl font-black">{apps.length}</div><div className="text-xs text-white/50">answered</div></div>
          <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-2xl font-black">{apps.filter(a => a.status === 'in_team').length}</div><div className="text-xs text-white/50">in the team</div></div>
        </div>
        {preview && preview.html && (
          <iframe title="Invite preview" srcDoc={preview.html} className="w-full h-[520px] rounded-xl border border-white/10 bg-black" />
        )}
        <div className="flex flex-wrap gap-3">
          <button onClick={test} disabled={!!busy} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 font-bold"><Eye className="w-4 h-4" />{busy === 'test' ? 'Sending…' : 'Send a test to me'}</button>
          <button onClick={send} disabled={!tested || !!busy || !preview || !preview.recipients}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-lime-500 text-black font-bold disabled:opacity-30">
            <Send className="w-4 h-4" />{busy === 'send' ? 'Sending…' : `Send to ${preview ? preview.recipients : ''}`}
          </button>
        </div>
        {!tested && <p className="text-xs text-white/40">Send a test to yourself first. That unlocks Send.</p>}
        {msg && <p className="text-sm text-lime-300">{msg}</p>}
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2 font-bold"><Users className="w-5 h-5 text-lime-300" />Answers</div>
        {apps.length === 0 && <p className="text-sm text-white/40">No answers yet.</p>}
        {apps.map(a => (
          <div key={a.id} className="rounded-2xl border border-white/10 p-4 grid md:grid-cols-[1fr_auto] gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2"><b>{a.display_name || 'Creator'}</b>
                <span className={`text-xs px-2 py-0.5 rounded-full ${a.status === 'in_team' ? 'bg-lime-500/20 text-lime-300' : a.status === 'not_now' ? 'bg-white/10 text-white/40' : 'bg-purple-500/20 text-purple-300'}`}>{a.status === 'in_team' ? 'In team' : a.status === 'not_now' ? 'Not now' : 'New'}</span>
                <span className="text-xs text-white/40">{a.posts_per_week}/week · {a.on_camera || '?'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(a.platforms || []).map(p => (
                  <a key={p.key} href={p.link || '#'} target="_blank" rel="noreferrer" className="text-xs px-2.5 py-1.5 rounded-lg bg-white/[0.06]">{PL[p.key] || p.key}{p.followers ? ` · ${p.followers}` : ''}</a>
                ))}
                {(a.styles || []).map(s => <span key={s} className="text-xs px-2.5 py-1.5 rounded-lg bg-lime-500/10 text-lime-200">{s}</span>)}
              </div>
              {a.notes && <p className="text-sm text-white/60">{a.notes}</p>}
              <div className="flex gap-2">{(a.proof_paths || []).map((p, i) => <button key={p} onClick={() => openShot(p)} className="text-xs px-2.5 py-1.5 rounded-lg bg-white/10">Stats {i + 1}</button>)}</div>
            </div>
            <div className="flex md:flex-col gap-2">
              <button onClick={() => setStatus(a.id, 'in_team')} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-lime-500 text-black text-sm font-bold"><Check className="w-4 h-4" />In team</button>
              <button onClick={() => setStatus(a.id, 'not_now')} className="px-3 py-2 rounded-lg bg-white/10 text-sm">Not now</button>
            </div>
          </div>
        ))}
      </div>

      </>}

      {shot && (
        <div className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4" onClick={() => setShot(null)}>
          <img src={shot} alt="Stats screenshot" className="max-h-full max-w-full rounded-xl" />
          <button className="absolute top-4 right-4"><X className="w-7 h-7" /></button>
        </div>
      )}
    </div>
  );
}
