// src/components/admin/PayoutBlastPanel.js
//
// A button for payout-details-blast, which until now could only be run by
// opening the browser console and pasting a fetch with your own access token
// into it. That is a fine way to run something once and a bad way to run
// something again, which is how it sat unused from the day it was written.
//
// THE SHAPE IS DELIBERATE: PREVIEW, READ, THEN SEND.
//
// The send cannot be reached until a preview has been run, because the
// audience is a query and a query can be wrong. Reading the list first is the
// difference between telling a hundred artists something useful and telling a
// hundred artists something you did not mean.
//
// The function refuses to write to the same person twice, so there is no
// resend. Everyone it reaches is tagged and skipped next time. That makes the
// preview the only chance to notice a mistake.

import React, { useState } from 'react';
import { supabase } from '../../supabaseClient';
import { Loader, Mail, AlertTriangle, Check, Eye } from 'lucide-react';

const FN = '/.netlify/functions/payout-details-blast';

async function callBlast({ dryRun, audience }) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Not signed in.');

  const res = await fetch(FN + (dryRun ? '?dry_run=true' : ''), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ audience, ...(dryRun ? { dry_run: true } : {}) }),
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 300) }; }
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

export default function PayoutBlastPanel() {
  const [audience, setAudience] = useState('published');
  const [busy, setBusy]         = useState(null);   // 'preview' | 'send'
  const [preview, setPreview]   = useState(null);
  const [sent, setSent]         = useState(null);
  const [error, setError]       = useState('');
  const [confirming, setConfirming] = useState(false);

  // A preview of one audience says nothing about another, so changing the
  // audience throws the preview away rather than leaving a stale number
  // sitting above a Send button.
  const changeAudience = (next) => {
    setAudience(next);
    setPreview(null);
    setSent(null);
    setConfirming(false);
  };

  const runPreview = async () => {
    setBusy('preview'); setError(''); setSent(null); setConfirming(false);
    try { setPreview(await callBlast({ dryRun: true, audience })); }
    catch (e) { setError(e.message); }
    setBusy(null);
  };

  const runSend = async () => {
    setBusy('send'); setError('');
    try {
      setSent(await callBlast({ dryRun: false, audience }));
      setPreview(null);
    } catch (e) { setError(e.message); }
    setBusy(null);
    setConfirming(false);
  };

  const who = preview?.who || [];

  return (
    <div className="px-4 py-5 space-y-4">
      <div>
        <h2 className="text-base font-black text-white flex items-center gap-2">
          <Mail className="w-4 h-4 text-green-400" /> Ask artists for a payout account
        </h2>
        <p className="text-xs text-white/45 mt-1 leading-relaxed">
          Writes to artists who have no way of being paid, in the app and by email.
          Nobody is written to twice: everyone reached is tagged and skipped on the
          next run, so this reaches only people who have joined or published since
          the last one.
        </p>
      </div>

      <div className="flex gap-2">
        {[
          { key: 'published', label: 'Published only', sub: 'Music actually for sale' },
          { key: 'all',       label: 'Every artist',   sub: 'Published or not' },
        ].map(o => (
          <button key={o.key} type="button" onClick={() => changeAudience(o.key)}
            className={`flex-1 text-left px-3 py-2.5 rounded-xl border transition ${
              audience === o.key
                ? 'bg-white text-black border-white'
                : 'bg-white/[0.03] text-white/60 border-white/[0.07]'
            }`}>
            <span className="block text-xs font-bold">{o.label}</span>
            <span className={`block text-[10px] ${audience === o.key ? 'text-black/60' : 'text-white/35'}`}>{o.sub}</span>
          </button>
        ))}
      </div>

      <button type="button" onClick={runPreview} disabled={!!busy}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/[0.07] border border-white/[0.09] text-sm font-semibold text-white disabled:opacity-50">
        {busy === 'preview' ? <Loader className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        {preview ? 'Preview again' : 'Preview the list'}
      </button>

      {error && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25">
          <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-200">{error}</p>
        </div>
      )}

      {preview && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.06] flex flex-wrap gap-x-5 gap-y-1">
            <Stat label="artists" value={preview.artistsTargeted} />
            <Stat label="reachable by email" value={preview.emailable} />
            <Stat label="no address" value={preview.noAddress} tint={preview.noAddress > 0 ? 'text-amber-300' : undefined} />
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.04]"
            style={{ scrollbarWidth: 'none' }}>
            {who.map((a, i) => (
              <div key={i} className="px-4 py-2 flex items-center justify-between gap-3">
                <span className="text-xs text-white/75 truncate">{a.artist}</span>
                <span className="text-[10px] text-white/35 flex-shrink-0">
                  {a.publishedTracks} track{a.publishedTracks === 1 ? '' : 's'}
                  {a.reachable ? '' : ' · no email'}
                </span>
              </div>
            ))}
          </div>
          <div className="px-4 py-3 border-t border-white/[0.06]">
            <p className="text-[11px] text-white/40 mb-2">
              Subject: {preview.subject}
            </p>
            {!confirming ? (
              <button type="button" onClick={() => setConfirming(true)} disabled={!preview.artistsTargeted}
                className="w-full py-2.5 rounded-xl bg-green-500 text-black text-sm font-bold disabled:opacity-40">
                Send to {preview.artistsTargeted} {preview.artistsTargeted === 1 ? 'artist' : 'artists'}
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-amber-200">
                  This cannot be undone and cannot be sent to the same people again.
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setConfirming(false)} disabled={!!busy}
                    className="flex-1 py-2.5 rounded-xl bg-white/[0.07] text-sm font-semibold text-white/70">
                    Back
                  </button>
                  <button type="button" onClick={runSend} disabled={!!busy}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-green-500 text-black text-sm font-bold disabled:opacity-50">
                    {busy === 'send' ? <Loader className="w-4 h-4 animate-spin" /> : null}
                    Yes, send it
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {sent && (
        <div className="rounded-2xl border border-green-500/25 bg-green-500/[0.06] p-4 space-y-3">
          <p className="text-sm font-bold text-white flex items-center gap-2">
            <Check className="w-4 h-4 text-green-400" /> Sent
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <Stat label="notified in app" value={sent.notified} />
            <Stat label="emails sent" value={sent.emailSent} />
            <Stat label="failed" value={(sent.emailFailed || []).length}
              tint={(sent.emailFailed || []).length ? 'text-amber-300' : undefined} />
          </div>
          {/* The reasons, not just the addresses. A failure here is retryable:
              nobody who failed was tagged, so running this again picks them up. */}
          {(sent.emailFailed || []).length > 0 && (
            <div className="space-y-1 max-h-48 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
              {sent.emailFailed.map((f, i) => (
                <p key={i} className="text-[11px] text-white/50">
                  {typeof f === 'string' ? f : `${f.email} — ${f.error}${f.status ? ` (${f.status})` : ''}`}
                </p>
              ))}
              <p className="text-[11px] text-amber-200 pt-1">
                These were not tagged. Run it again to try them.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tint }) {
  return (
    <span>
      <span className={`text-lg font-black tabular-nums ${tint || 'text-white'}`}>{value ?? 0}</span>
      <span className="ml-1.5 text-[10px] text-white/40">{label}</span>
    </span>
  );
}
