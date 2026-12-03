/**
 * AdminGameWatch.js
 * The watchtower for GHOST-HOUSE: who's online, everything said and done with other
 * players, what the server flagged, what players reported, and who is muted or banned.
 * Lives as the "Game watch" tab on /admin/content. Every call is an admin-only RPC.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { Loader, Search, Flag, Radio, ShieldOff, Shield, Users, RefreshCw, History, CheckCircle, XCircle } from 'lucide-react';

const KIND_STYLE = {
  chat: 'bg-white/[0.06] text-white/70',
  blocked: 'bg-orange-500/15 text-orange-300',
  report: 'bg-red-500/15 text-red-300',
  market: 'bg-emerald-500/10 text-emerald-300',
  theft: 'bg-amber-500/15 text-amber-300',
  pet: 'bg-amber-500/15 text-amber-300',
  zap: 'bg-violet-500/15 text-violet-300',
  build: 'bg-sky-500/10 text-sky-300',
  join: 'bg-white/[0.04] text-white/50',
  leave: 'bg-white/[0.04] text-white/50',
  session: 'bg-white/[0.04] text-white/40',
};
const when = (t) => {
  const d = new Date(t), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

function Stat({ icon: Icon, label, value, tone = 'text-white' }) {
  return (
    <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl px-3 py-2.5 min-w-[120px]">
      <div className="flex items-center space-x-1.5 text-[10px] uppercase tracking-wider text-white/40"><Icon className="w-3 h-3" /><span>{label}</span></div>
      <div className={`text-xl font-bold mt-0.5 ${tone}`}>{value ?? '·'}</div>
    </div>
  );
}

export default function AdminGameWatch() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('flagged');
  const [q, setQ] = useState('');
  const [userFilter, setUserFilter] = useState(null);
  const [rows, setRows] = useState([]);
  const [reports, setReports] = useState([]);
  const [sanctions, setSanctions] = useState([]);
  const [stats, setStats] = useState(null);
  const [online, setOnline] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState('');
  const [openEvidence, setOpenEvidence] = useState(null);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const { data: st } = await supabase.rpc('admin_gill_stats');
      setStats(st || null);
      if (tab === 'flagged' || tab === 'live') {
        const { data, error } = await supabase.rpc('admin_gill_feed', { p_flagged: tab === 'flagged', p_q: q || null, p_user: userFilter ? userFilter.id : null, p_limit: 300 });
        if (error) throw error;
        setRows(data || []);
      } else if (tab === 'reports') {
        const { data, error } = await supabase.rpc('admin_gill_reports', { p_status: 'open' });
        if (error) throw error;
        setReports(data || []);
      } else {
        const { data, error } = await supabase.rpc('admin_gill_sanctions');
        if (error) throw error;
        setSanctions(data || []);
      }
    } catch (e) {
      setMsg('Could not load: ' + (e.message || 'try again'));
    }
    setLoading(false);
  }, [isAdmin, tab, q, userFilter]);

  useEffect(() => { load(); }, [load]);
  // The live views keep themselves current.
  useEffect(() => {
    if (tab !== 'live' && tab !== 'flagged') return undefined;
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [tab, load]);

  // Who's in the world right now: watch the same channel the game joins, without counting ourselves.
  useEffect(() => {
    const ch = supabase.channel('gill-world');
    ch.on('presence', { event: 'sync' }, () => setOnline(Object.keys(ch.presenceState()).length));
    ch.subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const sanction = async (userId, who, kind, hours) => {
    if (!userId) { setMsg('That one was a guest with no account, so there is no one to mute or ban.'); return; }
    const label = kind === 'mute' ? `Mute ${who} for ${hours} hours?` : hours ? `Ban ${who} from online play for ${Math.round(hours / 24)} days?` : `Ban ${who} from online play for good?`;
    if (!window.confirm(label)) return;
    const reason = window.prompt('Reason (kept with the record):', '') || '';
    setBusy(userId + kind);
    const { error } = await supabase.rpc('admin_gill_sanction', { p_user: userId, p_kind: kind, p_hours: hours || 0, p_reason: reason });
    setBusy(null);
    setMsg(error ? 'Could not do that: ' + error.message : kind === 'mute' ? `${who} is muted.` : `${who} is banned from online play.`);
    load();
  };
  const resolve = async (id, status) => {
    setBusy('r' + id);
    const { error } = await supabase.rpc('admin_gill_resolve', { p_id: id, p_status: status, p_note: null });
    setBusy(null);
    if (error) setMsg('Could not update the report: ' + error.message);
    load();
  };
  const lift = async (id, who) => {
    if (!window.confirm(`Lift this for ${who}?`)) return;
    const { error } = await supabase.rpc('admin_gill_lift', { p_id: id });
    if (error) setMsg('Could not lift it: ' + error.message);
    load();
  };

  if (!isAdmin) return null;

  const Actions = ({ userId, who }) => (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {userId && <button onClick={() => { setUserFilter({ id: userId, who }); setTab('live'); }} className="text-[11px] px-2 py-1 rounded-md bg-white/[0.06] text-white/70 flex items-center space-x-1"><History className="w-3 h-3" /><span>Everything they did</span></button>}
      <button disabled={busy === userId + 'mute'} onClick={() => sanction(userId, who, 'mute', 24)} className="text-[11px] px-2 py-1 rounded-md bg-orange-500/15 text-orange-300">Mute 24 h</button>
      <button disabled={busy === userId + 'ban'} onClick={() => sanction(userId, who, 'ban', 24 * 7)} className="text-[11px] px-2 py-1 rounded-md bg-red-500/15 text-red-300">Ban 7 days</button>
      <button disabled={busy === userId + 'ban'} onClick={() => sanction(userId, who, 'ban', 0)} className="text-[11px] px-2 py-1 rounded-md bg-red-600/25 text-red-200">Ban for good</button>
    </div>
  );

  return (
    <div className="px-4 pt-4 max-w-3xl mx-auto">
      <div className="flex flex-wrap gap-2 mb-4">
        <Stat icon={Radio} label="Online now" value={online} tone="text-emerald-300" />
        <Stat icon={Users} label="Players today" value={stats?.players_today} />
        <Stat icon={Flag} label="Flagged today" value={stats?.flagged_today} tone={stats?.flagged_today ? 'text-orange-300' : 'text-white'} />
        <Stat icon={ShieldOff} label="Open reports" value={stats?.open_reports} tone={stats?.open_reports ? 'text-red-300' : 'text-white'} />
      </div>

      <div className="flex space-x-1 p-1 bg-white/[0.03] rounded-xl border border-white/[0.06] mb-3 overflow-x-auto scrollbar-hide">
        {[['flagged', 'Flagged'], ['reports', 'Reports'], ['live', 'Everything'], ['sanctions', 'Muted and banned']].map(([k, l]) => (
          <button key={k} onClick={() => { setTab(k); if (k !== 'live') setUserFilter(null); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap ${tab === k ? 'bg-white text-black' : 'text-white/40 hover:text-white/60'}`}>{l}</button>
        ))}
        <button onClick={load} className="ml-auto px-2 text-white/40 hover:text-white/70" aria-label="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>

      {(tab === 'flagged' || tab === 'live') && (
        <div className="flex items-center space-x-2 mb-3">
          <div className="flex-1 flex items-center bg-white/[0.04] border border-white/[0.06] rounded-lg px-2">
            <Search className="w-4 h-4 text-white/30" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search words, players or room codes" className="flex-1 bg-transparent px-2 py-2 text-sm text-white outline-none" />
          </div>
          {userFilter && <button onClick={() => setUserFilter(null)} className="text-xs px-2 py-2 rounded-lg bg-violet-500/20 text-violet-200 whitespace-nowrap">{userFilter.who} ✕</button>}
        </div>
      )}

      {msg && <div className="mb-3 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2" onClick={() => setMsg('')}>{msg}</div>}
      {loading && !rows.length && !reports.length && !sanctions.length && <div className="flex justify-center py-10"><Loader className="w-5 h-5 text-white/40 animate-spin" /></div>}

      {(tab === 'flagged' || tab === 'live') && (
        <div className="space-y-2 pb-10">
          {!loading && !rows.length && <p className="text-sm text-white/40 py-8 text-center">{tab === 'flagged' ? 'Nothing flagged. All quiet.' : 'Nothing logged yet.'}</p>}
          {rows.map(r => (
            <div key={r.id} className={`rounded-xl border px-3 py-2.5 ${r.flagged ? 'border-orange-500/30 bg-orange-500/[0.06]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                <span className={`px-1.5 py-0.5 rounded font-semibold uppercase tracking-wider ${KIND_STYLE[r.kind] || KIND_STYLE.chat}`}>{r.kind}</span>
                <span className="font-semibold text-white">{r.who}</span>
                {r.player && <span className="text-white/40">as {r.player}</span>}
                {r.room && <span className="text-white/40">room {r.room}</span>}
                {r.adult === false && <span className="text-sky-300/80">under 18 or age not given</span>}
                <span className="text-white/30 ml-auto">{when(r.at)}</span>
              </div>
              {r.body && <p className="text-sm text-white/85 mt-1 break-words">{r.body}</p>}
              {r.flagged && <p className="text-[11px] text-orange-300 mt-1 flex items-center space-x-1"><Flag className="w-3 h-3" /><span>Flagged: {r.flag_reason}</span></p>}
              {(r.flagged || tab === 'flagged') && <Actions userId={r.user_id} who={r.who} />}
            </div>
          ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-2 pb-10">
          {!loading && !reports.length && <p className="text-sm text-white/40 py-8 text-center">No open reports.</p>}
          {reports.map(r => (
            <div key={r.id} className="rounded-xl border border-red-500/25 bg-red-500/[0.05] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 text-[11px]">
                <span className="text-white/50">{r.reporter_name} reported</span>
                <span className="font-semibold text-white">{r.reported_who}</span>
                <span className="text-white/40">({r.reported_name}, room {r.room || 'none'})</span>
                <span className="text-white/30 ml-auto">{when(r.at)}</span>
              </div>
              <p className="text-sm text-white/85 mt-1 break-words">{r.reason}</p>
              <button onClick={() => setOpenEvidence(openEvidence === r.id ? null : r.id)} className="text-[11px] text-white/50 underline mt-1">{openEvidence === r.id ? 'Hide the chat' : `Show the chat (${(r.evidence || []).length} lines)`}</button>
              {openEvidence === r.id && (
                <div className="mt-2 bg-black/40 rounded-lg p-2 space-y-1">
                  {(r.evidence || []).map((e, i) => <p key={i} className="text-xs"><span className={`font-semibold ${e.me ? 'text-sky-300' : 'text-white/80'}`}>{e.name}{e.me ? ' (reporter)' : ''}:</span> <span className="text-white/70">{e.text}</span></p>)}
                </div>
              )}
              <Actions userId={r.reported} who={r.reported_who} />
              <div className="flex gap-1.5 mt-1.5">
                <button disabled={busy === 'r' + r.id} onClick={() => resolve(r.id, 'actioned')} className="text-[11px] px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-300 flex items-center space-x-1"><CheckCircle className="w-3 h-3" /><span>Dealt with</span></button>
                <button disabled={busy === 'r' + r.id} onClick={() => resolve(r.id, 'dismissed')} className="text-[11px] px-2 py-1 rounded-md bg-white/[0.06] text-white/60 flex items-center space-x-1"><XCircle className="w-3 h-3" /><span>Nothing wrong</span></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'sanctions' && (
        <div className="space-y-2 pb-10">
          {!loading && !sanctions.length && <p className="text-sm text-white/40 py-8 text-center">Nobody is muted or banned.</p>}
          {sanctions.map(s => (
            <div key={s.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm text-white"><span className="font-semibold">{s.who}</span> <span className={s.kind === 'ban' ? 'text-red-300' : 'text-orange-300'}>{s.kind === 'ban' ? 'banned' : 'muted'}</span> <span className="text-white/40">{s.until ? 'until ' + new Date(s.until).toLocaleString() : 'for good'}</span></p>
                {s.reason && <p className="text-xs text-white/50 mt-0.5">{s.reason}</p>}
                <p className="text-[11px] text-white/30 mt-0.5">{when(s.at)}</p>
              </div>
              <button onClick={() => lift(s.id, s.who)} className="text-[11px] px-2 py-1 rounded-md bg-white/[0.06] text-white/70 flex items-center space-x-1 shrink-0"><Shield className="w-3 h-3" /><span>Lift</span></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
