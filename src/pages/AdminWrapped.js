// src/pages/AdminWrapped.js
//
// Feelz Machine Wrapped, admin: build everyone's Wrapped, send yourself a
// test email, then send it to everyone. Sending runs in the background and
// never emails anyone twice, so pressing it again only picks up who is left.

import React, { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Gift, RefreshCw, Mail, Send, Loader, Eye } from 'lucide-react';
import { supabase } from '../supabaseClient';

const YEAR = new Date().getMonth() <= 1 ? new Date().getFullYear() - 1 : new Date().getFullYear();

async function call(fn, body) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch('/.netlify/functions/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok && r.status !== 202) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}

function Tile({ label, value, tone }) {
  return <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4"><p className="text-[11px] uppercase tracking-widest text-white/50">{label}</p><p className={`text-3xl font-black mt-1 ${tone || ''}`}>{value == null ? '-' : Number(value).toLocaleString()}</p></div>;
}

export default function AdminWrapped() {
  const navigate = useNavigate();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);

  const load = useCallback(async () => { try { setSt(await call('year-wrapped', { action: 'status', year: YEAR })); } catch (e) { setNote(e.message); } }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn) => { setBusy(key); setNote(''); try { await fn(); } catch (e) { setNote(e.message); } setBusy(''); load(); };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white pb-32">
      <Helmet><title>Wrapped {YEAR} | Admin</title></Helmet>
      <div className="max-w-3xl mx-auto px-4 pt-6">
        <button onClick={() => navigate('/admin')} className="inline-flex items-center gap-1 text-sm text-white/50 hover:text-white"><ArrowLeft className="w-4 h-4" />Admin</button>
        <h1 className="mt-3 text-2xl md:text-3xl font-black flex items-center gap-2"><Gift className="w-7 h-7 text-lime-400" />Wrapped {YEAR}</h1>
        <p className="text-sm text-white/50 mt-1">Everyone's year as a story. It shows in the Wrapped row on Home and goes out by email with a button to watch it.</p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
          <Tile label="Built" value={st && st.built} />
          <Tile label="In Stories" value={st && st.public} />
          <Tile label="Emailed" value={st && st.emailed} tone="text-lime-400" />
          <Tile label="Still to email" value={st && st.waiting} />
        </div>
        {st && st.failed > 0 && <p className="mt-2 text-xs text-amber-300">{st.failed} addresses bounced or were refused.</p>}

        <div className="mt-6 grid gap-3">
          <Step n="1" title="Build everyone's Wrapped" line="Reads the whole year's listening. Run it again to refresh the numbers.">
            <button disabled={!!busy} onClick={() => run('build', async () => { const r = await call('year-wrapped', { action: 'build', year: YEAR }); setNote(`Built ${r.total} Wrapped (${r.listener_rows} listeners, ${r.artist_rows} artists).`); })} className="btn-l">{busy === 'build' ? <Loader className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}Build</button>
          </Step>
          <Step n="2" title="Watch one and send yourself a test" line="The test goes to your own sign-in email only.">
            <button onClick={() => navigate('/wrapped/me')} className="btn-g"><Eye className="w-4 h-4" />Watch mine</button>
            <button disabled={!!busy} onClick={() => run('test', async () => { const r = await call('year-wrapped', { action: 'test', year: YEAR }); setNote(r.ok ? `Test sent to ${r.sent_to}.` : `Test failed: ${r.error}`); })} className="btn-g">{busy === 'test' ? <Loader className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}Send me a test</button>
          </Step>
          <Step n="3" title="Send to everyone" line={`${st ? Number(st.waiting).toLocaleString() : '...'} people with a Wrapped and an email they agreed to. Each also gets it in their notifications.`}>
            {!confirm
              ? <button disabled={!!busy || !st || !st.waiting} onClick={() => setConfirm(true)} className="btn-l"><Send className="w-4 h-4" />Send to everyone</button>
              : <><button disabled={!!busy} onClick={() => run('send', async () => { await call('year-wrapped-email-background', { year: YEAR }); setConfirm(false); setNote('Sending now. Refresh in a few minutes to see the count go up.'); })} className="btn-l">{busy === 'send' ? <Loader className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}Yes, send {st ? Number(st.waiting).toLocaleString() : ''} emails</button><button onClick={() => setConfirm(false)} className="btn-g">Cancel</button></>}
          </Step>
        </div>
        {note && <p className="mt-4 text-sm text-white/80 bg-white/[0.04] border border-white/10 rounded-xl p-3">{note}</p>}
      </div>
      <style>{'.btn-l{display:inline-flex;align-items:center;gap:6px;padding:10px 18px;border-radius:999px;background:#8AA82C;color:#0b0b0f;font-weight:800;font-size:14px}.btn-l:disabled{opacity:.45}.btn-g{display:inline-flex;align-items:center;gap:6px;padding:10px 16px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);font-weight:700;font-size:14px}.btn-g:disabled{opacity:.45}'}</style>
    </div>
  );
}

function Step({ n, title, line, children }) {
  return (
    <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 flex flex-col md:flex-row md:items-center gap-3">
      <span className="w-8 h-8 rounded-full bg-lime-400/15 text-lime-300 font-black flex items-center justify-center flex-none">{n}</span>
      <div className="flex-1 min-w-0"><p className="font-bold">{title}</p><p className="text-xs text-white/50 mt-0.5">{line}</p></div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
