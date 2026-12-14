// src/pages/AdminSchoolSessions.js
// /admin/school-sessions, toggle the whole feature on/off, edit dates and
// prize copy, manage the shortlist of songs entrants can cover, manage the
// participating-school allow-list, mark finalists and the judges' winner,
// and see/export entries.

import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { supabase } from '../supabaseClient';
import SchoolLessonsEditor from '../components/SchoolLessonsEditor';
import { useAuth } from '../contexts/AuthContext';
import {
  GraduationCap, ArrowLeft, Loader, Plus, X, Download, Check, Trophy, Music,
  Pencil, Save, Upload, Trash2, ChevronUp, ChevronDown, Banknote,
} from 'lucide-react';

// The instrumentals live with the rest of the audio. Public, like the songs
// themselves: entrants are not signed in while they browse the shortlist.
const BEAT_BUCKET = 'feelz-samples';
const BEAT_FOLDER = 'school-sessions/beats';
const MAX_BEAT_MB = 60;

const prettySize = (bytes) => {
  if (!bytes) return '';
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
};

const CONFIG_ID = '00000000-0000-0000-0000-000000000001';

function Toggle({ value, onChange }) {
  return (
    <div
      className={`w-10 h-6 rounded-full transition-colors flex items-center px-0.5 cursor-pointer flex-shrink-0 ${value ? 'bg-lime-400' : 'bg-white/10'}`}
      onClick={onChange}>
      <div className={`w-5 h-5 rounded-full transition-transform ${value ? 'translate-x-4 bg-black' : 'translate-x-0 bg-white/30'}`} />
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <div>
      <label className="block text-xs text-white/40 mb-1.5">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-white/25 mt-1">{hint}</p>}
    </div>
  );
}

const inputCls = "w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none focus:bg-white/[0.1] transition";

// ── Paying the winner ────────────────────────────────────────────────────────
//
// The only box on this page that moves real money, so it is deliberately
// boring. It reads sessions_payout_status() rather than working anything out
// itself, it says in full what it is about to do and to whom, and it will not
// show a send button at all while the database can name a reason not to.
//
// The rail is PayPal and only PayPal. The bank details artists add on their
// payments page create a Paystack subaccount, which splits a SALE at the
// moment a buyer pays. A prize has no sale to split, so it cannot go that way.
// If the winner has no PayPal address this says so and points at the prize log
// below, where an EFT gets recorded by hand.
function PayWinnerPanel({ showToast, onPaid }) {
  const [status, setStatus]         = useState(null);
  const [loading, setLoading]       = useState(true);
  const [amount, setAmount]         = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending]       = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('sessions_payout_status');
    if (error) {
      // 42883 is "function does not exist", which just means migration 230 has
      // not been run yet. Not worth shouting about on a page that still works.
      if (error.code !== '42883') {
        console.error('[school sessions] payout status failed:', error.code, error.message);
      }
      setStatus(null);
      setLoading(false);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    setStatus(row || null);
    if (row?.prize_amount != null) setAmount(String(row.prize_amount));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // There is nothing for an admin to override here, and that is deliberate.
  //
  // This used to be a tick box saying "a guardian signed", which is an honour
  // system sitting in front of ten thousand rand going to a child. Now the
  // signature is a real record a real parent made on a real page, and the
  // route simply is not open until it exists. The admin's job is to get them
  // the link, not to vouch for them.
  const canSend = !!status?.entry_id
    && status.payout_route === 'paypal'
    && status.paid_status === 'unpaid'
    && parseFloat(amount) > 0;

  const send = async () => {
    setSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/.netlify/functions/sessions-pay-winner', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          entry_id: status.entry_id,
          amount: parseFloat(amount),
        }),
      });
      const out = await res.json();
      if (!res.ok) { showToast(out.error || 'The payout was refused'); return; }
      showToast(`Sent to ${out.to}`);
      setConfirming(false);
      await load();
      onPaid?.();
    } catch (e) {
      // Deliberately not "failed". A thrown fetch leaves it unknown whether
      // PayPal took the batch, and a second click on a maybe is how somebody
      // gets paid twice.
      showToast('The call did not come back. Check PayPal for a batch before sending again.');
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
        <Loader className="w-4 h-4 text-white/30 animate-spin" />
      </div>
    );
  }
  if (!status) return null;

  const money = (v) =>
    `${status.prize_currency || 'ZAR'} ${Number(v || 0).toLocaleString('en-ZA')}`;

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
      <div className="flex items-center space-x-2">
        <Trophy className="w-4 h-4 text-lime-400" />
        <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Pay the winner</p>
      </div>

      {!status.entry_id ? (
        <p className="text-[11px] text-white/30">{status.blocker}</p>
      ) : (
        <>
          <div className="space-y-1">
            <p className="text-sm text-white">
              {status.winner_name}
              {status.is_group && <span className="text-white/40 text-xs"> (group entry)</span>}
            </p>
            <p className="text-[11px] text-white/30">
              Cash to send: {money(status.prize_amount)}
              {Number(status.equipment_amount) > 0 &&
                ` · plus ${money(status.equipment_amount)} of equipment, handed over by you and recorded below`}
            </p>
            {status.payout_route === 'paypal' ? (
              <p className="text-[11px] text-white/40">
                Goes to {status.payout_target} by PayPal
                {status.is_minor && status.guardian_name ? `, held by ${status.guardian_name}` : ''}.
              </p>
            ) : (
              <p className="text-[11px] text-red-300/80">No PayPal address to send to yet.</p>
            )}
          </div>

          {/* Under 18. The consent link is the whole of the admin's job here:
              copy it, send it however you actually reach this parent, which in
              practice is WhatsApp and not email. */}
          {status.is_minor && status.consent_token && (
            <div className="rounded-lg border border-indigo-400/20 bg-indigo-500/[0.06] p-3 space-y-2">
              {status.guardian_signed_at ? (
                <p className="text-[11px] text-indigo-200/80">
                  {status.guardian_name} signed for this prize on{' '}
                  {new Date(status.guardian_signed_at).toLocaleDateString('en-ZA')}.
                </p>
              ) : (
                <>
                  <p className="text-[11px] text-white/50">
                    Under 18. {status.guardian_name || 'Their guardian'} has to sign before this can go out. Send them this link.
                  </p>
                  <div className="flex items-center space-x-2">
                    <input
                      readOnly
                      onFocus={e => e.target.select()}
                      className={`${inputCls} text-[11px]`}
                      value={`${window.location.origin}/sessions/prize-consent/${status.consent_token}`}
                    />
                    <button
                      onClick={() => {
                        navigator.clipboard
                          ?.writeText(`${window.location.origin}/sessions/prize-consent/${status.consent_token}`)
                          .then(() => showToast('Link copied'))
                          .catch(() => showToast('Could not copy, select it and copy by hand'));
                      }}
                      className="px-3 py-2.5 rounded-lg bg-white/[0.08] text-white text-xs font-semibold flex-shrink-0">
                      Copy
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {status.paid_status === 'success' && (
            <p className="text-[11px] text-lime-300/80">Already paid. Nothing more to do here.</p>
          )}
          {status.paid_status === 'processing' && (
            <p className="text-[11px] text-lime-300/80">A payout is on its way. PayPal has it.</p>
          )}

          {status.paid_status === 'unpaid' && status.blocker && (
            <p className="text-[11px] text-red-300/80">{status.blocker}</p>
          )}

          {status.paid_status === 'unpaid' && status.payout_route === 'paypal' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <input
                  className={inputCls}
                  type="number"
                  min="0"
                  value={amount}
                  onChange={e => { setAmount(e.target.value); setConfirming(false); }}
                  placeholder="Amount"
                />
                {!confirming ? (
                  <button
                    disabled={!canSend}
                    onClick={() => setConfirming(true)}
                    className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black font-semibold text-sm disabled:opacity-30 disabled:cursor-not-allowed">
                    Send the prize
                  </button>
                ) : (
                  <button
                    disabled={sending}
                    onClick={send}
                    className="px-3.5 py-2.5 rounded-lg bg-red-500 text-white font-semibold text-sm disabled:opacity-50">
                    {sending ? 'Sending...' : 'Yes, send it'}
                  </button>
                )}
              </div>

              {confirming && (
                <p className="text-[11px] text-white/50">
                  Sending {money(amount)} to {status.payout_target}. This cannot be undone from here.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default function AdminSchoolSessions({ embedded = false }) {
  // Back that works on a cold deep link. navigate(-1) does nothing when
  // this page IS the first history entry, which is every shared link and
  // every tapped push notification. See src/hooks/useGoBack.js.
  const goBack = useGoBack('/admin');
  const { isAdmin } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [config, setConfig] = useState(null);
  const [competition, setCompetition] = useState(null);
  const [schools, setSchools] = useState([]);
  const [newSchool, setNewSchool] = useState('');
  const [songs, setSongs] = useState([]);
  const [newSong, setNewSong] = useState({ title: '', referenceUrl: '', referenceTrackId: '', referenceTrackTitle: '' });
  // Editing an existing shortlist song, and uploading its beat.
  const [editSongId, setEditSongId] = useState(null);
  const [editSong, setEditSong]     = useState({ title: '', referenceUrl: '', lyrics: '' });
  const [savingSong, setSavingSong] = useState(false);
  const [beatBusy, setBeatBusy]     = useState(null); // song id being uploaded
  const [trackSearch, setTrackSearch] = useState('');
  const [trackResults, setTrackResults] = useState([]);
  const [trackSearching, setTrackSearching] = useState(false);
  const [prizes, setPrizes] = useState([]);
  const [prizesLoading, setPrizesLoading] = useState(false);
  const [newPrize, setNewPrize] = useState({ entryId: '', recipientType: 'student', recipientName: '', amount: '', method: 'eft', guardian: '', reference: '', note: '' });
  const [entries, setEntries] = useState([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [judges, setJudges] = useState([]);
  const [judgesLoading, setJudgesLoading] = useState(false);
  const [newJudgeEmail, setNewJudgeEmail] = useState('');
  const [newJudgeName, setNewJudgeName] = useState('');
  const [nominations, setNominations] = useState([]);
  const [vipCandidates, setVipCandidates] = useState([]);
  const [codeStats, setCodeStats] = useState({ total: 0, used: 0 });
  const [genCount, setGenCount] = useState('20');
  const [genSchoolId, setGenSchoolId] = useState('');
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState(null);
  const [newVip, setNewVip] = useState({ name: '', refCode: '' });
  const [issuingVip, setIssuingVip] = useState(false);
  const [nominationsLoading, setNominationsLoading] = useState(false);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2500); };

  const load = useCallback(async () => {
    setLoading(true);
    const { data: cfg } = await supabase
      .from('school_sessions_config').select('*').eq('id', CONFIG_ID).maybeSingle();
    setConfig(cfg);

    if (cfg?.competition_id) {
      const { data: comp } = await supabase
        .from('competitions').select('*').eq('id', cfg.competition_id).maybeSingle();
      setCompetition(comp);
    }

    const { data: sc } = await supabase
      .from('school_sessions_schools').select('*').order('name');
    setSchools(sc || []);

    if (cfg?.competition_id) {
      const { data: sg } = await supabase
        .from('school_sessions_shortlist_songs').select('*, reference_track:tracks(id, title, slug)')
        .eq('competition_id', cfg.competition_id).order('display_order');
      setSongs(sg || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadEntries = useCallback(async () => {
    if (!config?.competition_id) return;
    setEntriesLoading(true);
    // Through the function, not the table.
    //
    // This selected entrant_email and candidate_card_no using the signed-in
    // person's own session, so Postgres saw it arrive as the role
    // `authenticated`, exactly like a request from any other logged-in account.
    // For this page to work, those columns had to be readable by every signed-in
    // user on the platform, including the other children in the competition.
    //
    // admin_school_entries is SECURITY DEFINER and checks is_platform_admin()
    // itself, which lets migration 224 take the columns away from authenticated
    // altogether. It returns the same shape this page already renders.
    const { data, error } = await supabase
      .rpc('admin_school_entries', { p_competition_id: config.competition_id });
    if (error) {
      console.error('[admin/school] entries load failed:', error.code, error.message);
      setEntries([]);
    } else {
      setEntries(data || []);
    }
    setEntriesLoading(false);
  }, [config?.competition_id]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  const loadJudges = useCallback(async () => {
    if (!config?.competition_id) return;
    setJudgesLoading(true);
    const { data } = await supabase
      .from('school_sessions_judges')
      .select('id, user_id, judge_name, created_at')
      .eq('competition_id', config.competition_id)
      .order('created_at', { ascending: false });
    setJudges(data || []);
    setJudgesLoading(false);
  }, [config?.competition_id]);

  useEffect(() => { loadJudges(); }, [loadJudges]);

  const addJudge = async () => {
    if (!newJudgeEmail.trim()) return;
    if (!config?.competition_id) {
      showToast('No active competition to add a judge to, check the Sessions config is set up.');
      return;
    }
    const { data: foundUserId, error: lookupError } = await supabase
      .rpc('admin_find_user_by_email', { p_email: newJudgeEmail.trim() });
    if (lookupError || !foundUserId) {
      showToast('No account found with that email');
      return;
    }
    const { data, error } = await supabase
      .from('school_sessions_judges')
      .insert({
        competition_id: config.competition_id,
        user_id: foundUserId,
        judge_name: newJudgeName.trim() || null,
      })
      .select().single();
    if (error) {
      if (error.message?.includes('duplicate') || error.code === '23505') {
        showToast('That person is already a judge for this competition');
      } else {
        showToast('Error: ' + error.message);
      }
      return;
    }
    setJudges(prev => [data, ...prev]);
    setNewJudgeEmail('');
    setNewJudgeName('');
    showToast('Judge added');
  };

  const removeJudge = async (id) => {
    const { error } = await supabase.from('school_sessions_judges').delete().eq('id', id);
    if (error) { showToast(`Judge not removed: ${error.message}`); return; }
    setJudges(prev => prev.filter(j => j.id !== id));
  };

  const loadNominations = useCallback(async () => {
    setNominationsLoading(true);
    // Same reason as the entries above. This read `*`, which includes
    // submitted_by_email, as the caller's own role.
    const { data, error } = await supabase.rpc('admin_school_nominations');
    if (error) {
      console.error('[admin/school] nominations load failed:', error.code, error.message);
      setNominations([]);
    } else {
      setNominations(data || []);
    }
    setNominationsLoading(false);
  }, []);

  useEffect(() => { loadNominations(); }, [loadNominations]);

  // Both of these wrote straight to the table, and the table's insert policy is
  // WITH CHECK (true), so nothing anywhere checked that an approver was an
  // admin. The functions do.
  //
  // The results are read, too. These were unchecked writes that updated the
  // screen regardless, so a refused approval looked exactly like a successful
  // one until somebody reloaded.
  const approveNomination = async (id) => {
    const { error } = await supabase.rpc('admin_set_district_nomination', { p_id: id, p_approved: true });
    if (error) {
      console.error('[admin/school] approve failed:', error.code, error.message);
      return;
    }
    setNominations(prev => prev.map(n => n.id === id ? { ...n, is_approved: true } : n));
  };

  const rejectNomination = async (id) => {
    const { error } = await supabase.rpc('admin_delete_district_nomination', { p_id: id });
    if (error) {
      console.error('[admin/school] reject failed:', error.code, error.message);
      return;
    }
    setNominations(prev => prev.filter(n => n.id !== id));
  };

  const loadVipCandidates = useCallback(async () => {
    const { data } = await supabase.from('school_sessions_vip_candidates')
      .select('*').order('candidate_number', { ascending: false });
    setVipCandidates(data || []);
  }, []);

  useEffect(() => { loadVipCandidates(); }, [loadVipCandidates]);

  const issueVipCandidate = async () => {
    if (!newVip.name.trim()) return;
    setIssuingVip(true);
    const { error } = await supabase.rpc('issue_vip_candidate', {
      p_name: newVip.name.trim(),
      p_ref_code: newVip.refCode.trim() || null,
    });
    setIssuingVip(false);
    if (error) { showToast('Error: ' + error.message); return; }
    setNewVip({ name: '', refCode: '' });
    showToast('Candidate issued');
    loadVipCandidates();
  };

  const loadCodeStats = useCallback(async () => {
    const [{ count: total }, { count: used }] = await Promise.all([
      supabase.from('school_sessions_verification_codes').select('id', { count: 'exact', head: true }),
      supabase.from('school_sessions_verification_codes').select('id', { count: 'exact', head: true }).eq('is_used', true),
    ]);
    setCodeStats({ total: total || 0, used: used || 0 });
  }, []);

  useEffect(() => { loadCodeStats(); }, [loadCodeStats]);

  const generateCodes = async () => {
    const count = parseInt(genCount, 10);
    if (!count || count < 1) return;
    setGeneratingCodes(true);
    const { data, error } = await supabase.rpc('generate_verification_codes', {
      p_count: count,
      p_school_id: genSchoolId || null,
    });
    setGeneratingCodes(false);
    if (error) { showToast('Error: ' + error.message); return; }
    setGeneratedCodes(data || []);
    loadCodeStats();
  };

  const saveConfig = async (patch) => {
    setSaving(true);
    const next = { ...config, ...patch, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('school_sessions_config').update(patch).eq('id', CONFIG_ID);
    if (error) { showToast('Error: ' + error.message); }
    else { setConfig(next); showToast('Saved'); }
    setSaving(false);
  };

  const saveCompetition = async (patch) => {
    if (!competition?.id) return;
    setSaving(true);
    const next = { ...competition, ...patch };
    const { error } = await supabase.from('competitions').update(patch).eq('id', competition.id);
    if (error) { showToast('Error: ' + error.message); }
    else { setCompetition(next); showToast('Saved'); }
    setSaving(false);
  };

  const addSchool = async () => {
    if (!newSchool.trim()) return;
    const { data, error } = await supabase
      .from('school_sessions_schools')
      .insert({ name: newSchool.trim() })
      .select().single();
    if (error) { showToast('Error: ' + error.message); return; }
    setSchools(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    setNewSchool('');
  };

  const toggleSchoolActive = async (school) => {
    const { error } = await supabase.from('school_sessions_schools').update({ is_active: !school.is_active }).eq('id', school.id);
    if (error) { showToast(`School not changed: ${error.message}`); return; }
    setSchools(prev => prev.map(s => s.id === school.id ? { ...s, is_active: !s.is_active } : s));
  };

  const removeSchool = async (id) => {
    const { error } = await supabase.from('school_sessions_schools').delete().eq('id', id);
    if (error) { showToast(`School not removed: ${error.message}`); return; }
    setSchools(prev => prev.filter(s => s.id !== id));
  };

  // judge_set_finalist and judge_set_winner already existed, already SECURITY
  // DEFINER, and were not being used here. The page wrote to the table instead,
  // which meant the entries UPDATE policy had to be loose enough to allow it,
  // and an entrant could set their own is_finalist.
  const toggleFinalist = async (entry) => {
    const { error } = await supabase.rpc('judge_set_finalist', { p_entry_id: entry.id, p_value: !entry.is_finalist });
    if (error) {
      console.error('[admin/school] finalist toggle failed:', error.code, error.message);
      return;
    }
    setEntries(prev => prev.map(e => e.id === entry.id ? { ...e, is_finalist: !e.is_finalist } : e));
  };

  const toggleWinner = async (entry) => {
    const { error } = await supabase.rpc('judge_set_winner', { p_entry_id: entry.id, p_value: !entry.is_winner });
    if (error) {
      console.error('[admin/school] winner toggle failed:', error.code, error.message);
      return;
    }
    setEntries(prev => prev.map(e => e.id === entry.id ? { ...e, is_winner: !e.is_winner } : e));
  };

  const addSong = async () => {
    if (!newSong.title.trim() || !config?.competition_id) return;
    const { data, error } = await supabase
      .from('school_sessions_shortlist_songs')
      .insert({
        competition_id: config.competition_id,
        title: newSong.title.trim(),
        reference_url: newSong.referenceUrl.trim() || null,
        reference_track_id: newSong.referenceTrackId || null,
        display_order: songs.length,
      })
      .select('*, reference_track:tracks(id, title, slug)').single();
    if (error) { showToast('Error: ' + error.message); return; }
    setSongs(prev => [...prev, data]);
    setNewSong({ title: '', referenceUrl: '', referenceTrackId: '', referenceTrackTitle: '' });
    setTrackSearch(''); setTrackResults([]);
  };

  const searchTracks = async (q) => {
    setTrackSearch(q);
    if (!q.trim()) { setTrackResults([]); return; }
    setTrackSearching(true);
    const { data } = await supabase
      .from('tracks')
      .select('id, title, artist:artists(artist_name)')
      .ilike('title', `%${q.trim()}%`)
      .limit(8);
    setTrackResults(data || []);
    setTrackSearching(false);
  };

  const pickTrack = (track) => {
    setNewSong(prev => ({
      ...prev,
      referenceTrackId: track.id,
      referenceTrackTitle: track.title,
      title: prev.title.trim() || track.title,
    }));
    setTrackSearch(''); setTrackResults([]);
  };

  const unlinkNewSongTrack = () => {
    setNewSong(prev => ({ ...prev, referenceTrackId: '', referenceTrackTitle: '' }));
  };

  const unlinkSongTrack = async (song) => {
    const { error } = await supabase.from('school_sessions_shortlist_songs').update({ reference_track_id: null }).eq('id', song.id);
    if (error) { showToast(`Track not unlinked: ${error.message}`); return; }
    setSongs(prev => prev.map(s => s.id === song.id ? { ...s, reference_track_id: null, reference_track: null } : s));
  };

  const toggleSongActive = async (song) => {
    const { error } = await supabase.from('school_sessions_shortlist_songs').update({ is_active: !song.is_active }).eq('id', song.id);
    if (error) { showToast(`Song not changed: ${error.message}`); return; }
    setSongs(prev => prev.map(s => s.id === song.id ? { ...s, is_active: !s.is_active } : s));
  };

  const removeSong = async (id) => {
    const { error } = await supabase.from('school_sessions_shortlist_songs').delete().eq('id', id);
    if (error) { showToast(`Song not removed: ${error.message}`); return; }
    setSongs(prev => prev.filter(s => s.id !== id));
  };

  // Prize money (migration 168). Nothing here moves money. It is the record of
  // what was owed, how it was paid and the proof, because Sessions
  // prizes go out by EFT to a school and to a guardian, not through PayPal.
  const loadPrizes = useCallback(async () => {
    if (!config?.competition_id) return;
    setPrizesLoading(true);
    const { data, error } = await supabase
      .from('school_sessions_prizes')
      .select('*, entry:school_sessions_entries(entrant_full_name)')
      .eq('competition_id', config.competition_id)
      .order('created_at', { ascending: false });
    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      console.error('[school sessions] prizes read failed:', error.code, error.message);
    }
    setPrizes(data || []);
    setPrizesLoading(false);
  }, [config?.competition_id]);

  useEffect(() => { loadPrizes(); }, [loadPrizes]);

  const addPrize = async () => {
    const amount = parseFloat(newPrize.amount);
    if (!newPrize.recipientName.trim() || !(amount > 0)) {
      showToast('A prize needs a recipient and an amount');
      return;
    }
    const { data, error } = await supabase.from('school_sessions_prizes').insert({
      competition_id: config.competition_id,
      entry_id: newPrize.entryId || null,
      recipient_type: newPrize.recipientType,
      recipient_name: newPrize.recipientName.trim(),
      amount_zar: amount,
      method: newPrize.method,
      guardian_name: newPrize.guardian.trim() || null,
      reference: newPrize.reference.trim() || null,
      note: newPrize.note.trim() || null,
    }).select('*, entry:school_sessions_entries(entrant_full_name)').single();
    if (error) { showToast('Error: ' + error.message); return; }
    setPrizes(prev => [data, ...prev]);
    setNewPrize({ entryId: '', recipientType: 'student', recipientName: '', amount: '', method: 'eft', guardian: '', reference: '', note: '' });
    showToast('Prize recorded as owed');
  };

  const markPrizePaid = async (prize, paid) => {
    const { data, error } = await supabase.from('school_sessions_prizes')
      .update({ status: paid ? 'paid' : 'owed' })
      .eq('id', prize.id)
      .select('*, entry:school_sessions_entries(entrant_full_name)').single();
    if (error) { showToast('Error: ' + error.message); return; }
    setPrizes(prev => prev.map(p => p.id === prize.id ? data : p));
  };

  const savePrizeReference = async (prize, reference) => {
    if ((prize.reference || '') === reference) return;
    const { error } = await supabase.from('school_sessions_prizes')
      .update({ reference: reference.trim() || null }).eq('id', prize.id);
    if (error) { showToast('Error: ' + error.message); return; }
    setPrizes(prev => prev.map(p => p.id === prize.id ? { ...p, reference } : p));
  };

  const removePrize = async (id) => {
    const { error } = await supabase.from('school_sessions_prizes').delete().eq('id', id);
    if (error) { showToast('Error: ' + error.message); return; }
    setPrizes(prev => prev.filter(p => p.id !== id));
  };

  const startEditSong = (song) => {
    setEditSongId(song.id);
    setEditSong({ title: song.title || '', referenceUrl: song.reference_url || '', lyrics: song.lyrics || '' });
  };

  const saveSong = async (song) => {
    const title = editSong.title.trim();
    if (!title) { showToast('A song needs a title'); return; }
    setSavingSong(true);
    const patch = {
      title,
      reference_url: editSong.referenceUrl.trim() || null,
      lyrics: editSong.lyrics.trim() || null,
    };
    const { error } = await supabase.from('school_sessions_shortlist_songs').update(patch).eq('id', song.id);
    setSavingSong(false);
    if (error) { showToast('Error: ' + error.message); return; }
    setSongs(prev => prev.map(s => s.id === song.id ? { ...s, ...patch } : s));
    setEditSongId(null);
    showToast('Song updated');
  };

  // Link a track to a song that already exists, not only to a new one.
  const linkTrackToSong = async (song, track) => {
    const { error } = await supabase.from('school_sessions_shortlist_songs')
      .update({ reference_track_id: track.id }).eq('id', song.id);
    if (error) { showToast('Error: ' + error.message); return; }
    setSongs(prev => prev.map(s => s.id === song.id
      ? { ...s, reference_track_id: track.id, reference_track: { id: track.id, title: track.title, slug: track.slug } }
      : s));
    setTrackSearch(''); setTrackResults([]);
    showToast('Track linked');
  };

  // Order is what entrants see, so it is worth being able to change it.
  const moveSong = async (song, delta) => {
    const ordered = [...songs];
    const i = ordered.findIndex(s => s.id === song.id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ordered.length) return;
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    const renumbered = ordered.map((s, idx) => ({ ...s, display_order: idx }));
    setSongs(renumbered);
    await Promise.all(renumbered.map(s =>
      supabase.from('school_sessions_shortlist_songs').update({ display_order: s.display_order }).eq('id', s.id)));
  };

  // The beat itself. Uploaded here, downloaded inside the app by entrants.
  const uploadBeat = async (song, file) => {
    if (!file) return;
    if (file.size > MAX_BEAT_MB * 1024 * 1024) {
      showToast(`That file is over ${MAX_BEAT_MB}MB. Export a smaller MP3.`);
      return;
    }
    setBeatBusy(song.id);
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${BEAT_FOLDER}/${song.id}-${Date.now()}-${safe}`;
    const { error: upErr } = await supabase.storage.from(BEAT_BUCKET)
      .upload(path, file, { cacheControl: '31536000', contentType: file.type || 'audio/mpeg' });
    if (upErr) {
      setBeatBusy(null);
      showToast('Upload failed: ' + upErr.message);
      return;
    }
    const { data: { publicUrl } } = supabase.storage.from(BEAT_BUCKET).getPublicUrl(path);
    const patch = {
      beat_url: publicUrl,
      beat_filename: safe,
      beat_size_bytes: file.size,
      beat_uploaded_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('school_sessions_shortlist_songs').update(patch).eq('id', song.id);
    setBeatBusy(null);
    if (error) { showToast('Saved the file but could not attach it: ' + error.message); return; }
    setSongs(prev => prev.map(s => s.id === song.id ? { ...s, ...patch } : s));
    showToast('Beat added');
  };

  // The row is cleared, the file is left in storage. Deleting it would break
  // the download for anyone who is mid-download, and it costs nothing to keep.
  const removeBeat = async (song) => {
    const patch = { beat_url: null, beat_filename: null, beat_size_bytes: null, beat_uploaded_at: null };
    const { error } = await supabase.from('school_sessions_shortlist_songs').update(patch).eq('id', song.id);
    if (error) { showToast('Error: ' + error.message); return; }
    setSongs(prev => prev.map(s => s.id === song.id ? { ...s, ...patch } : s));
    showToast('Beat removed');
  };

  const exportCsv = () => {
    const rows = [
      ['Entrant', 'Email', 'TikTok', 'Song Covered', 'Group?', 'Group Members', 'School', 'Finalist', 'Winner', 'Track', 'Artist Profile', 'Submitted'],
      ...entries.map(e => [
        e.entrant_full_name,
        e.entrant_email || '',
        e.entrant_tiktok_handle ? `@${e.entrant_tiktok_handle}` : '',
        e.song?.title || '',
        e.is_group ? 'Yes' : 'No',
        (e.members || []).map(m => m.member_name).join('; '),
        e.school?.name || e.school_name_freetext || '',
        e.is_finalist ? 'Yes' : '',
        e.is_winner ? 'Yes' : '',
        e.track?.title || '',
        e.artist?.artist_name || '',
        new Date(e.created_at).toLocaleString(),
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'school-sessions-entries.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!isAdmin) return null;

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader className="w-5 h-5 text-white/30 animate-spin" /></div>;
  }

  const groupCount = entries.filter(e => e.is_group).length;

  return (
    <div className={embedded ? "pb-8" : "min-h-screen pb-24"}>
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/10 text-sm text-white font-medium shadow-lg">
          {toast}
        </div>
      )}

      {!embedded && (
      <div className="flex items-center space-x-3 px-5 pt-14 md:pt-4 pb-4 sticky top-0 z-20 bg-black/90 backdrop-blur-sm border-b border-white/[0.04]">
        <button onClick={() => goBack()} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/[0.06]">
          <ArrowLeft className="w-4 h-4 text-white" />
        </button>
        <GraduationCap className="w-5 h-5 text-lime-400" />
        <h1 className="text-base font-bold text-white">Sessions</h1>
      </div>
      )}

      <div className="px-5 py-5 space-y-6">

        {/* Master toggle */}
        <div className="flex items-center justify-between rounded-xl border border-lime-400/20 bg-lime-400/[0.04] p-4">
          <div>
            <p className="text-sm font-semibold text-white">
              {config?.is_enabled ? 'Live, visible in the app' : 'Off, hidden everywhere'}
            </p>
            <p className="text-xs text-white/40 mt-0.5">
              Controls the upload-flow section, the /sessions landing page, and the entry gate, all at once.
            </p>
          </div>
          <Toggle value={config?.is_enabled} onChange={() => saveConfig({ is_enabled: !config?.is_enabled })} />
        </div>

        {/* Region gate */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-4">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Region lock</p>
          <Field label="Allowed country code" hint="ISO 3166-1 alpha-2, e.g. ZA for South Africa. Visitors outside this country only get in via a listed school.">
            <input className={inputCls} value={config?.allowed_country_code || ''}
              onChange={e => setConfig({ ...config, allowed_country_code: e.target.value.toUpperCase() })}
              onBlur={e => saveConfig({ allowed_country_code: e.target.value.toUpperCase() })} />
          </Field>
          <label className="flex items-center space-x-2.5 cursor-pointer">
            <Toggle value={config?.require_school_allowlist}
              onChange={() => saveConfig({ require_school_allowlist: !config?.require_school_allowlist })} />
            <span className="text-xs text-white/50">Also allow visitors whose school is on the allow-list below, regardless of region</span>
          </label>
        </div>

        {/* Timeline: awareness → submissions → voting */}
        {competition && (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-4">
            <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Timeline, one month each</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Awareness starts" hint="Courses + promo go live">
                <input type="datetime-local" className={inputCls}
                  value={competition.entries_open_at ? competition.entries_open_at.substring(0, 16) : ''}
                  onChange={e => setCompetition({ ...competition, entries_open_at: e.target.value })}
                  onBlur={e => saveCompetition({ entries_open_at: e.target.value || null })} />
              </Field>
              <Field label="Submissions close" hint="Voting phase begins right after">
                <input type="datetime-local" className={inputCls}
                  value={competition.entries_close_at ? competition.entries_close_at.substring(0, 16) : ''}
                  onChange={e => setCompetition({ ...competition, entries_close_at: e.target.value })}
                  onBlur={e => saveCompetition({ entries_close_at: e.target.value || null })} />
              </Field>
              <Field label="Voting opens" hint="Leave blank to start right when submissions close">
                <input type="datetime-local" className={inputCls}
                  value={competition.voting_open_at ? competition.voting_open_at.substring(0, 16) : ''}
                  onChange={e => setCompetition({ ...competition, voting_open_at: e.target.value })}
                  onBlur={e => saveCompetition({ voting_open_at: e.target.value || null })} />
              </Field>
              <Field label="Voting closes / winner decided">
                <input type="datetime-local" className={inputCls}
                  value={competition.voting_close_at ? competition.voting_close_at.substring(0, 16) : ''}
                  onChange={e => setCompetition({ ...competition, voting_close_at: e.target.value })}
                  onBlur={e => saveCompetition({ voting_close_at: e.target.value || null })} />
              </Field>
            </div>
          </div>
        )}

        {/* Season + courses */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-4">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Season &amp; courses</p>
          <Field label="Season" hint="Bump this each time you re-run Sessions (roughly every 6 months)">
            <input type="number" className={inputCls} value={config?.season || 1}
              onChange={e => setConfig({ ...config, season: e.target.value })}
              onBlur={e => saveConfig({ season: parseInt(config.season) || 1 })} />
          </Field>
          {/* The hints used to say "Hosted on projectfeelz.com", which stopped
              being true when these started embedding. A YouTube link now
              plays inside the Sessions page; anything else still opens
              in a new tab exactly as before. A playlist is usually the better
              answer for a long tutorial: it breaks into segments and
              auto-advances, and the student never leaves the page.
              The playlist has to be Public or Unlisted. Private embeds as a
              blank box with no error. */}
          <Field label='"How to Use Feelz Machine" course URL'
                 hint="A YouTube video or playlist plays inline on the page. Any other link opens in a new tab. Playlists must be Public or Unlisted.">
            <input className={inputCls} value={config?.platform_course_url || ''}
              onChange={e => setConfig({ ...config, platform_course_url: e.target.value })}
              onBlur={e => saveConfig({ platform_course_url: e.target.value || null })}
              placeholder="https://youtube.com/playlist?list=..." />
          </Field>
          <SchoolLessonsEditor courseKey="platform" label="How to Use Feelz Machine, lessons" />

          <Field label='"How to Make Viral Content" course URL'
                 hint="Same again. Short segments in a playlist beat one long video on a phone.">
            <input className={inputCls} value={config?.viral_course_url || ''}
              onChange={e => setConfig({ ...config, viral_course_url: e.target.value })}
              onBlur={e => saveConfig({ viral_course_url: e.target.value || null })}
              placeholder="https://youtube.com/playlist?list=..." />
          </Field>
          <SchoolLessonsEditor courseKey="viral" label="How to Make Viral Content, lessons" />
          <Field label="YouTube playlist URL" hint="Shown as a clickable link on the Sessions page, the shortlist songs or entry compilation, whichever you're linking">
            <input className={inputCls} value={config?.youtube_playlist_url || ''}
              onChange={e => setConfig({ ...config, youtube_playlist_url: e.target.value })}
              onBlur={e => saveConfig({ youtube_playlist_url: e.target.value || null })}
              placeholder="https://youtube.com/playlist?list=..." />
          </Field>
        </div>

        {/* Prize copy */}
        {competition && (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-4">
            <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Prize copy</p>
            <Field label="Prize summary (shown on landing page)">
              <input className={inputCls} value={competition.prize_description || ''}
                onChange={e => setCompetition({ ...competition, prize_description: e.target.value })}
                onBlur={e => saveCompetition({ prize_description: e.target.value })} />
            </Field>
            <Field label="Prize breakdown (subtext under the headline)" hint='e.g. "R5,000 in cash and R5,000 in studio equipment"'>
              <textarea className={inputCls} rows={2} value={competition.prize_breakdown_text || ''}
                onChange={e => setCompetition({ ...competition, prize_breakdown_text: e.target.value })}
                onBlur={e => saveCompetition({ prize_breakdown_text: e.target.value })} />
            </Field>
            <Field label="Total cash prize amount (ZAR)">
              <input type="number" className={inputCls} value={competition.cash_prize_amount || 0}
                onChange={e => setCompetition({ ...competition, cash_prize_amount: e.target.value })}
                onBlur={e => saveCompetition({ cash_prize_amount: parseFloat(competition.cash_prize_amount) || 0 })} />
            </Field>
          </div>
        )}

        {/* Song shortlist */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Song shortlist ({songs.length})</p>
          <p className="text-[11px] text-white/30">The songs entrants can choose to cover. Link an uploaded track so students can listen right here in the app, and add the beat so they can download the instrumental to sing over without leaving Feelz Machine. Tap the pencil to change a song after you have added it.</p>
          <div className="space-y-2">
            <input className={inputCls} placeholder="Song title" value={newSong.title}
              onChange={e => setNewSong({ ...newSong, title: e.target.value })} />

            {newSong.referenceTrackId ? (
              <div className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-lime-400/[0.08] border border-lime-400/20">
                <div className="flex items-center space-x-2 min-w-0">
                  <Music className="w-3.5 h-3.5 text-lime-400 flex-shrink-0" />
                  <span className="text-sm text-white truncate">Linked: {newSong.referenceTrackTitle}</span>
                </div>
                <button onClick={unlinkNewSongTrack} className="text-white/40 hover:text-red-400 flex-shrink-0 ml-2">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <input className={inputCls} placeholder="Search your uploaded tracks to link one…" value={trackSearch}
                  onChange={e => searchTracks(e.target.value)} />
                {(trackSearching || trackResults.length > 0) && trackSearch && (
                  <div className="absolute z-10 mt-1 w-full rounded-lg bg-[#161616] border border-white/10 max-h-48 overflow-y-auto shadow-lg">
                    {trackSearching && <p className="text-xs text-white/30 px-3 py-2">Searching…</p>}
                    {!trackSearching && trackResults.map(t => (
                      <button key={t.id} onClick={() => pickTrack(t)}
                        className="w-full text-left px-3 py-2 hover:bg-white/[0.06] flex items-center justify-between">
                        <span className="text-sm text-white truncate">{t.title}</span>
                        <span className="text-[11px] text-white/30 ml-2 flex-shrink-0">{t.artist?.artist_name}</span>
                      </button>
                    ))}
                    {!trackSearching && trackResults.length === 0 && (
                      <p className="text-xs text-white/30 px-3 py-2">No matching tracks, upload the original first, or use an external link below.</p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex space-x-2">
              <input className={inputCls} placeholder="External link (optional, used if no track is linked)" value={newSong.referenceUrl}
                onChange={e => setNewSong({ ...newSong, referenceUrl: e.target.value })}
                onKeyDown={e => e.key === 'Enter' && addSong()} />
              <button onClick={addSong} className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black flex-shrink-0">
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="max-h-[420px] overflow-y-auto space-y-1.5">
            {songs.map((s, i) => {
              const editing = editSongId === s.id;
              return (
              <div key={s.id} className={`px-3 py-2.5 rounded-lg space-y-2 ${editing ? 'bg-white/[0.06] border border-lime-400/30' : 'bg-white/[0.03]'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2 min-w-0 flex-1">
                    <button onClick={() => toggleSongActive(s)} title={s.is_active ? 'Showing to entrants' : 'Hidden from entrants'}
                      className={`w-4 h-4 rounded flex items-center justify-center border flex-shrink-0 ${s.is_active ? 'bg-lime-400 border-lime-400' : 'border-white/20'}`}>
                      {s.is_active && <Check className="w-3 h-3 text-black" />}
                    </button>
                    <Music className="w-3.5 h-3.5 text-white/20 flex-shrink-0" />
                    {editing ? (
                      <input className={inputCls} value={editSong.title} autoFocus
                        onChange={e => setEditSong({ ...editSong, title: e.target.value })}
                        onKeyDown={e => e.key === 'Enter' && saveSong(s)} />
                    ) : (
                      <span className={`text-sm truncate ${s.is_active ? 'text-white' : 'text-white/30 line-through'}`}>{s.title}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button onClick={() => moveSong(s, -1)} disabled={i === 0}
                      className="text-white/20 hover:text-white/60 disabled:opacity-20" title="Move up"><ChevronUp className="w-3.5 h-3.5" /></button>
                    <button onClick={() => moveSong(s, 1)} disabled={i === songs.length - 1}
                      className="text-white/20 hover:text-white/60 disabled:opacity-20" title="Move down"><ChevronDown className="w-3.5 h-3.5" /></button>
                    {editing ? (
                      <>
                        <button onClick={() => saveSong(s)} disabled={savingSong}
                          className="text-lime-400 hover:text-lime-300 disabled:opacity-40" title="Save">
                          {savingSong ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        </button>
                        <button onClick={() => setEditSongId(null)} className="text-white/30 hover:text-white" title="Cancel">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => startEditSong(s)} className="text-white/30 hover:text-white" title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => removeSong(s.id)} className="text-white/20 hover:text-red-400" title="Delete">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* The original, to listen to */}
                <div className="pl-6 space-y-1.5">
                  {s.reference_track?.id ? (
                    <div className="flex items-center space-x-1.5">
                      <span className="text-[11px] text-lime-400/70 truncate">Listenable in-app: {s.reference_track.title}</span>
                      <button onClick={() => unlinkSongTrack(s)} className="text-[11px] text-white/20 hover:text-red-400 flex-shrink-0">Unlink</button>
                    </div>
                  ) : editing ? (
                    <div className="relative">
                      <input className={inputCls} placeholder="Search your tracks to link the original..." value={trackSearch}
                        onChange={e => searchTracks(e.target.value)} />
                      {trackSearch && (trackSearching || trackResults.length > 0) && (
                        <div className="absolute z-10 mt-1 w-full rounded-lg bg-[#161616] border border-white/10 max-h-48 overflow-y-auto shadow-lg">
                          {trackSearching && <p className="text-xs text-white/30 px-3 py-2">Searching...</p>}
                          {!trackSearching && trackResults.map(t => (
                            <button key={t.id} onClick={() => linkTrackToSong(s, t)}
                              className="w-full text-left px-3 py-2 hover:bg-white/[0.06] flex items-center justify-between">
                              <span className="text-sm text-white truncate">{t.title}</span>
                              <span className="text-[11px] text-white/30 ml-2 flex-shrink-0">{t.artist?.artist_name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : s.reference_url ? (
                    <a href={s.reference_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-white/30 hover:text-white/50 truncate block">External link only</a>
                  ) : (
                    <span className="text-[11px] text-white/20">No listening link yet</span>
                  )}

                  {editing && (
                    <>
                      <input className={inputCls} placeholder="External link (used if no track is linked)" value={editSong.referenceUrl}
                        onChange={e => setEditSong({ ...editSong, referenceUrl: e.target.value })} />
                      <textarea className={inputCls} rows={6} placeholder="Lyrics, one line per line. Entrants read these while the song plays."
                        value={editSong.lyrics}
                        onChange={e => setEditSong({ ...editSong, lyrics: e.target.value })} />
                    </>
                  )}

                  {!editing && (
                    <span className={`text-[11px] ${s.lyrics ? 'text-white/40' : 'text-white/20'}`}>
                      {s.lyrics ? `Lyrics added, ${s.lyrics.split('\n').filter(Boolean).length} lines` : 'No lyrics yet'}
                    </span>
                  )}

                  {/* The beat, to sing over */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {s.beat_url ? (
                      <>
                        <span className="text-[11px] text-sky-300 flex items-center min-w-0">
                          <Download className="w-3 h-3 mr-1 flex-shrink-0" />
                          <span className="truncate">Beat: {s.beat_filename}</span>
                          {s.beat_size_bytes ? <span className="text-white/25 ml-1.5 flex-shrink-0">{prettySize(s.beat_size_bytes)}</span> : null}
                        </span>
                        <label className="text-[11px] text-white/40 hover:text-white cursor-pointer">
                          Replace
                          <input type="file" accept="audio/*" className="hidden"
                            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; uploadBeat(s, f); }} />
                        </label>
                        <button onClick={() => removeBeat(s)} className="text-[11px] text-white/20 hover:text-red-400 flex items-center">
                          <Trash2 className="w-3 h-3 mr-0.5" />Remove
                        </button>
                      </>
                    ) : (
                      <label className="text-[11px] text-sky-300/80 hover:text-sky-200 cursor-pointer flex items-center">
                        {beatBusy === s.id ? <Loader className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
                        {beatBusy === s.id ? 'Uploading...' : 'Add the beat (MP3 or WAV)'}
                        <input type="file" accept="audio/*" className="hidden" disabled={beatBusy === s.id}
                          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; uploadBeat(s, f); }} />
                      </label>
                    )}
                    {beatBusy === s.id && s.beat_url && <Loader className="w-3 h-3 animate-spin text-white/40" />}
                  </div>
                </div>
              </div>
              );
            })}
            {songs.length === 0 && <p className="text-xs text-white/30 py-2">No songs added yet, entrants won't see anything to choose from until you add some.</p>}
          </div>
        </div>

        {/* School allow-list */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Participating schools ({schools.length})</p>
          <div className="flex space-x-2">
            <input className={inputCls} placeholder="Add a school…" value={newSchool}
              onChange={e => setNewSchool(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addSchool()} />
            <button onClick={addSchool} className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black flex-shrink-0">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {schools.map(s => (
              <div key={s.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03]">
                <div className="flex items-center space-x-2">
                  <button onClick={() => toggleSchoolActive(s)}
                    className={`w-4 h-4 rounded flex items-center justify-center border ${s.is_active ? 'bg-lime-400 border-lime-400' : 'border-white/20'}`}>
                    {s.is_active && <Check className="w-3 h-3 text-black" />}
                  </button>
                  <span className={`text-sm ${s.is_active ? 'text-white' : 'text-white/30 line-through'}`}>{s.name}</span>
                </div>
                <button onClick={() => removeSchool(s.id)} className="text-white/20 hover:text-red-400">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {schools.length === 0 && <p className="text-xs text-white/30 py-2">No schools added yet.</p>}
          </div>
        </div>

        <PayWinnerPanel showToast={showToast} onPaid={loadPrizes} />

        <RunnerUpPremium entries={entries} showToast={showToast} onGiven={loadPrizes} />

        {/* Prize money. Nothing here pays anybody: it is the record of what
            was owed and how it was actually sent. */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <div className="flex items-center space-x-2">
            <Banknote className="w-4 h-4 text-lime-400" />
            <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Prize money ({prizes.length})</p>
          </div>
          <p className="text-[11px] text-white/30">
            This is the record of anything paid by hand: an EFT, cash, a voucher, or equipment handed over. The cash prize can go out from the box above instead, so what belongs here is everything that box cannot send. Put down who, how much, the proof of payment or delivery reference, and the guardian who received it for a minor.
          </p>

          {entries.filter(e => e.is_winner).length > 0 && (
            <p className="text-[11px] text-lime-300/70">
              Marked as winner: {entries.filter(e => e.is_winner).map(e => e.entrant_full_name).join(', ')}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <select className={inputCls} value={newPrize.recipientType}
              onChange={e => setNewPrize({ ...newPrize, recipientType: e.target.value })}>
              <option value="student">Student</option>
              <option value="school">School</option>
              <option value="group_member">Group member</option>
              <option value="beatmaker">Beatmaker</option>
              <option value="other">Other</option>
            </select>
            <select className={inputCls} value={newPrize.method}
              onChange={e => setNewPrize({ ...newPrize, method: e.target.value })}>
              <option value="eft">EFT</option>
              <option value="cash">Cash</option>
              <option value="voucher">Voucher</option>
              <option value="paypal">PayPal</option>
              <option value="other">Other</option>
            </select>
            <input className={inputCls} placeholder="Who is being paid" value={newPrize.recipientName}
              onChange={e => setNewPrize({ ...newPrize, recipientName: e.target.value })} />
            <input className={inputCls} type="number" min="0" placeholder="Amount in rand" value={newPrize.amount}
              onChange={e => setNewPrize({ ...newPrize, amount: e.target.value })} />
            <select className={inputCls} value={newPrize.entryId}
              onChange={e => setNewPrize({ ...newPrize, entryId: e.target.value })}>
              <option value="">Not linked to an entry</option>
              {entries.map(e => (
                <option key={e.id} value={e.id}>{e.entrant_full_name}{e.is_winner ? ' (winner)' : ''}</option>
              ))}
            </select>
            <input className={inputCls} placeholder="Guardian, if a minor" value={newPrize.guardian}
              onChange={e => setNewPrize({ ...newPrize, guardian: e.target.value })} />
            <input className={inputCls} placeholder="Payment reference" value={newPrize.reference}
              onChange={e => setNewPrize({ ...newPrize, reference: e.target.value })} />
            <button onClick={addPrize} className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black font-semibold text-sm">
              Record prize
            </button>
          </div>

          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {prizesLoading ? (
              <div className="flex justify-center py-4"><Loader className="w-4 h-4 text-white/30 animate-spin" /></div>
            ) : prizes.map(p => (
              <div key={p.id} className="px-3 py-2.5 rounded-lg bg-white/[0.03] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-white truncate">
                      {p.recipient_name}
                      <span className="text-[10px] text-white/30 ml-1.5 capitalize">{String(p.recipient_type).replace('_', ' ')}</span>
                    </p>
                    <p className="text-[11px] text-white/30">
                      R{Number(p.amount_zar).toFixed(2)} by {String(p.method).toUpperCase()}
                      {p.guardian_name ? ` · received by ${p.guardian_name}` : ''}
                      {p.entry?.entrant_full_name ? ` · ${p.entry.entrant_full_name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button onClick={() => markPrizePaid(p, p.status !== 'paid')}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                        p.status === 'paid' ? 'bg-green-500/15 text-green-400' : 'bg-amber-500/15 text-amber-300'
                      }`}>
                      {p.status === 'paid' ? `Paid ${p.paid_at ? new Date(p.paid_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) : ''}` : 'Mark paid'}
                    </button>
                    <button onClick={() => removePrize(p.id)} className="text-white/20 hover:text-red-400">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <input className={inputCls} defaultValue={p.reference || ''} placeholder="Proof of payment reference"
                  onBlur={e => savePrizeReference(p, e.target.value)} />
              </div>
            ))}
            {!prizesLoading && prizes.length === 0 && (
              <p className="text-xs text-white/30 py-2">Nothing recorded yet. Add a row when you pay a winner.</p>
            )}
          </div>
        </div>

        {/* Judges */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Judges ({judges.length})</p>
          <p className="text-[11px] text-white/30">
            Add someone by the email on their Feelz Machine account. They'll get access to a judge panel that only lets them mark finalists and pick the winner, nothing else on the platform.
          </p>
          <div className="flex space-x-2">
            <input className={inputCls} placeholder="Judge's email…" value={newJudgeEmail}
              onChange={e => setNewJudgeEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addJudge()} />
            <input className={inputCls} placeholder="Name (optional)" value={newJudgeName}
              onChange={e => setNewJudgeName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addJudge()} />
            <button onClick={addJudge} className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black flex-shrink-0">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-1.5">
            {judgesLoading ? (
              <div className="flex justify-center py-4"><Loader className="w-4 h-4 text-white/30 animate-spin" /></div>
            ) : judges.map(j => (
              <div key={j.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03]">
                <span className="text-sm text-white">{j.judge_name || j.user_id}</span>
                <button onClick={() => removeJudge(j.id)} className="text-white/20 hover:text-red-400">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {!judgesLoading && judges.length === 0 && <p className="text-xs text-white/30 py-2">No judges added yet, you're the only one who can mark finalists and winners until you add some.</p>}
          </div>
        </div>

        {/* Verification codes */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">
            Verification codes ({codeStats.used} used / {codeStats.total} generated)
          </p>
          <p className="text-[11px] text-white/30">
            Hand these out in person, at the introduction event, or from school reception afterward. No email needed; having a real, unused code is the verification. Each one works exactly once.
          </p>
          <div className="flex space-x-2">
            <input type="number" min="1" max="500" className={inputCls} placeholder="How many?" value={genCount}
              onChange={e => setGenCount(e.target.value)} />
            <select className={inputCls} value={genSchoolId} onChange={e => setGenSchoolId(e.target.value)}>
              <option value="">No specific school</option>
              {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button onClick={generateCodes} disabled={generatingCodes}
              className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black flex-shrink-0 disabled:opacity-40 text-sm font-bold whitespace-nowrap">
              {generatingCodes ? '…' : 'Generate'}
            </button>
          </div>
          {generatedCodes && (
            <div className="rounded-lg bg-white/[0.04] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-white/40">{generatedCodes.length} new codes, copy or write these down now, they aren't shown again here.</p>
                <button onClick={() => { navigator.clipboard.writeText(generatedCodes.join('\n')); showToast('Copied'); }}
                  className="text-[10px] font-bold px-2 py-1 rounded-full bg-white/[0.08] text-white/60 hover:bg-white/[0.12] transition flex-shrink-0">Copy all</button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto">
                {generatedCodes.map(c => (
                  <div key={c} className="text-center text-xs font-mono py-1.5 rounded bg-black/40 text-lime-400">{c}</div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* VIP Candidate Cards */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">
            VIP candidate cards ({vipCandidates.length}{config?.vip_candidate_cap ? ` / ${config.vip_candidate_cap}` : ''})
          </p>
          <p className="text-[11px] text-white/30">
            For real, qualified entrants only, submitted an entry, signed up as an affiliate, and got at least one referral. Numbers are sequential and permanent once issued.
          </p>
          <div className="flex space-x-2">
            <input className={inputCls} placeholder="Full name" value={newVip.name}
              onChange={e => setNewVip({ ...newVip, name: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && issueVipCandidate()} />
            <input className={inputCls} placeholder="Their ref code (optional)" value={newVip.refCode}
              onChange={e => setNewVip({ ...newVip, refCode: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && issueVipCandidate()} />
            <button onClick={issueVipCandidate} disabled={issuingVip}
              className="px-3.5 py-2.5 rounded-lg bg-lime-400 text-black flex-shrink-0 disabled:opacity-40">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {vipCandidates.map(v => (
              <div key={v.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03]">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-lime-400 mr-2">#{String(v.candidate_number).padStart(3, '0')}</span>
                  <span className="text-sm text-white">{v.name}</span>
                  {v.ref_code && <span className="text-[10px] text-white/30 ml-2">{v.ref_code}</span>}
                </div>
                <a href={`/admin/vip-card-print/${v.id}`} target="_blank" rel="noopener noreferrer"
                  className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white/[0.06] text-white/50 hover:bg-white/[0.1] transition flex-shrink-0">
                  Print
                </a>
              </div>
            ))}
            {vipCandidates.length === 0 && <p className="text-xs text-white/30 py-2">No candidates issued yet.</p>}
          </div>
        </div>

        {/* Entries */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-white/50 uppercase tracking-wide">
              Entries ({entries.length})
              {entries.length > 0 && (
                <span className="text-white/30 font-normal normal-case ml-2">
                  {groupCount} group · {entries.length - groupCount} solo
                </span>
              )}
            </p>
            <div className="flex items-center space-x-2">
              <Link to="/sessions/vote" target="_blank"
                className="text-xs text-lime-400/70 hover:text-lime-400 px-2">View voting page</Link>
              <button onClick={exportCsv} disabled={entries.length === 0}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] text-xs text-white/60 disabled:opacity-30">
                <Download className="w-3.5 h-3.5" /><span>Export CSV</span>
              </button>
            </div>
          </div>
          {entriesLoading ? (
            <Loader className="w-4 h-4 text-white/30 animate-spin" />
          ) : (
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {entries.map(e => (
                <div key={e.id} className={`px-3 py-2.5 rounded-lg text-xs border ${e.is_winner ? 'bg-lime-400/[0.08] border-lime-400/40' : e.is_finalist ? 'bg-lime-400/[0.04] border-lime-400/20' : 'bg-white/[0.03] border-transparent'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">
                      {e.entrant_full_name}{e.is_group ? ' (Group)' : ''}
                    </span>
                    <div className="flex items-center space-x-1.5 flex-shrink-0">
                      <button onClick={() => toggleFinalist(e)}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${e.is_finalist ? 'bg-lime-400/20 text-lime-400' : 'bg-white/[0.06] text-white/40'}`}>
                        {e.is_finalist ? 'Finalist' : 'Mark finalist'}
                      </button>
                      <button onClick={() => toggleWinner(e)}
                        className={`flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${e.is_winner ? 'bg-lime-400 text-black' : 'bg-white/[0.06] text-white/40'}`}>
                        <Trophy className="w-2.5 h-2.5" /><span>{e.is_winner ? 'Winner' : 'Mark winner'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-white/40 mt-0.5">
                    Covering: {e.song?.title || 'No song selected'} · {e.school?.name || e.school_name_freetext || 'No school'}
                  </p>
                  {e.is_group && e.members?.length > 0 && (
                    <p className="text-white/30 mt-0.5">
                      Members: {e.members.map(m => m.member_name).join(', ')}
                    </p>
                  )}
                  <p className="text-white/25 mt-0.5">
                    {e.entrant_email}{e.entrant_tiktok_handle ? ` · @${e.entrant_tiktok_handle} on TikTok` : ''}
                  </p>
                  <div className="flex items-center flex-wrap gap-1.5 mt-1">
                    {e.tiktok_video_url && (
                      <a href={e.tiktok_video_url} target="_blank" rel="noopener noreferrer"
                        className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/50 rounded hover:text-white transition">Video link</a>
                    )}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${e.tiktok_tagged_confirmed ? 'bg-lime-400/10 text-lime-400' : 'bg-red-500/10 text-red-400'}`}>
                      {e.tiktok_tagged_confirmed ? 'Tagged us' : 'Not tagged'}
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${e.youtube_subscribed_confirmed ? 'bg-lime-400/10 text-lime-400' : 'bg-red-500/10 text-red-400'}`}>
                      {e.youtube_subscribed_confirmed ? 'Subbed YT' : 'Not subbed'}
                    </span>
                    {e.needs_school_verification && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/10 text-yellow-400">School unverified</span>
                    )}
                  </div>
                </div>
              ))}
              {entries.length === 0 && <p className="text-xs text-white/30 py-2">No entries yet.</p>}
            </div>
          )}
        </div>

        {/* District nominations for next season */}
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wide">
            Next-season district nominations ({nominations.filter(n => !n.is_approved).length} pending)
          </p>
          <p className="text-[11px] text-white/30">
            Submitted from the always-open section on the public landing page, approve to show them for voting.
          </p>
          {nominationsLoading ? (
            <Loader className="w-4 h-4 text-white/30 animate-spin" />
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {nominations.map(n => (
                <div key={n.id} className={`px-3 py-2.5 rounded-lg text-xs border ${n.is_approved ? 'bg-lime-400/[0.05] border-lime-400/20' : 'bg-white/[0.03] border-transparent'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{n.district_name}</span>
                    <span className="text-white/30">Season {n.season_requested}</span>
                  </div>
                  <p className="text-white/40 mt-0.5">
                    {n.school_name || 'No school given'} · {n.submitted_by_name || 'Anonymous'}
                    {n.submitted_by_email ? ` · ${n.submitted_by_email}` : ''}
                  </p>
                  {!n.is_approved && (
                    <div className="flex space-x-2 mt-2">
                      <button onClick={() => approveNomination(n.id)}
                        className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-lime-400 text-black text-[11px] font-bold">
                        <Check className="w-3 h-3" /><span>Approve</span>
                      </button>
                      <button onClick={() => rejectNomination(n.id)}
                        className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white/[0.06] text-white/50 text-[11px] font-bold">
                        <X className="w-3 h-3" /><span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {nominations.length === 0 && <p className="text-xs text-white/30 py-2">No nominations yet.</p>}
            </div>
          )}
        </div>

        {saving && <p className="text-xs text-white/30 flex items-center space-x-1.5"><Loader className="w-3 h-3 animate-spin" /><span>Saving…</span></p>}
      </div>
    </div>
  );
}

// Premium prizes: 6 months each for the winner and the runner-up, 3 for the second runner-up.
// Pick each from the entries and press Give. It goes on the entrant's own account and runs out by itself,
// and a line is written in the prize log below. Goes through admin_sessions_grant_premium (admins only).
function RunnerUpPremium({ entries, showToast, onGiven }) {
  const pool = (entries || []).filter(e => !e.is_rejected)
    .sort((a, b) => (b.is_winner ? 1 : 0) - (a.is_winner ? 1 : 0) || (b.is_finalist ? 1 : 0) - (a.is_finalist ? 1 : 0) || String(a.entrant_full_name).localeCompare(String(b.entrant_full_name)));
  const winnerId = (entries || []).find(e => e.is_winner && !e.is_rejected)?.id || '';
  const [pick, setPick] = useState({ w: '', 6: '', 3: '' });
  useEffect(() => { if (winnerId) setPick(p => (p.w ? p : { ...p, w: winnerId })); }, [winnerId]);
  const [busy, setBusy] = useState(0);
  const give = async (slot) => {
    const id = pick[slot]; if (!id) { showToast('Choose who gets it first'); return; }
    const months = slot === 'w' ? 6 : slot;
    setBusy(slot);
    const { data, error } = await supabase.rpc('admin_sessions_grant_premium', { p_entry_id: id, p_months: months });
    setBusy(0);
    if (error) { showToast('Error: ' + error.message); return; }
    if (data && data.ok === false) { showToast('That entrant has no Feelz Machine account to give Premium to'); return; }
    showToast(`${months} months of Premium given`);
    setPick(p => ({ ...p, [slot]: '' }));
    onGiven && onGiven();
  };
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
      <p className="text-xs font-bold text-white/50 uppercase tracking-wide">Premium prizes</p>
      <p className="text-[11px] text-white/30">The winner and the runner-up each get 6 months of Feelz Machine Premium and the second runner-up gets 3. It goes on their own account, ends by itself, and is written in the prize log.</p>
      {[['w', 'Winner · 6 months'], [6, 'Runner-up · 6 months'], [3, 'Second runner-up · 3 months']].map(([m, label]) => (
        <div key={m} className="flex items-center gap-2">
          <span className="text-xs text-white/60 w-48 flex-shrink-0">{label}</span>
          <select value={pick[m]} onChange={e => setPick(p => ({ ...p, [m]: e.target.value }))}
            className="flex-1 min-w-0 bg-black border border-white/10 rounded-lg px-2 py-2 text-xs text-white">
            <option value="">Choose the entrant</option>
            {pool.map(e => <option key={e.id} value={e.id}>{e.entrant_full_name}{e.is_winner ? ' · winner' : e.is_finalist ? ' · finalist' : ''}</option>)}
          </select>
          <button onClick={() => give(m)} disabled={!!busy}
            className="px-3 py-2 rounded-lg bg-lime-400 text-black text-xs font-bold disabled:opacity-50">{busy === m ? 'Giving…' : 'Give'}</button>
        </div>
      ))}
    </div>
  );
}

