// src/components/SchoolSessionsEntry.js
// Toggle + form shown inside the main track upload flow. Renders nothing at
// all, not just hidden, unless Sessions is switched on AND this
// visitor passes the region/school gate, so people not taking part never
// see it in the page source.
//
// Entrants write and record their OWN VERSES over a backing track that
// already has the chorus on it, solo or as a group (the prize splits evenly
// across group members if they win).
//
// The wording matters more than it looks. While this said "cover" and the
// download said "beat", entrants were taking the instrumental and entering a
// brand new song of their own. The chorus is the thing that makes every entry
// the same song, so every string a person reads now says so.

import React, { useState, useEffect } from 'react';
import { GraduationCap, Plus, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { entriesAreOpen, currentPhase, phaseDate } from '../utils/schoolPhase';
import ShortlistSongs from './ShortlistSongs';
import useSchoolSessions from '../hooks/useSchoolSessions';
import { isPlayableTikTok, tiktokUrlProblem } from '../utils/tiktokUrl';

// All confirmed real. feelz.machineza is the main channel (required);
// sfmza is Steve's personal channel, mentioned as an optional extra for
// session-specific updates that won't necessarily post on the main one.
const OFFICIAL_TIKTOK_HANDLE = 'feelzmachine';
const OFFICIAL_YOUTUBE_HANDLE = 'feelz.machine';   // youtube.com/@feelz.machine
const PERSONAL_YOUTUBE_HANDLE = 'sfmza';

const BLANK_FORM = {
  songId: '',
  isGroup: false,
  groupMembers: [''],
  verificationCode: '',
  entrantFullName: '',
  entrantEmail: '',
  tiktokHandle: '',
  tiktokVideoUrl: '',
  tiktokTaggedConfirmed: false,
  youtubeSubscribedConfirmed: false,
  isMinor: true,
  guardianName: '',
  guardianContact: '',
  guardianRelationship: '',
  guardianConsented: false,
  termsAccepted: false,
};

function Toggle({ value, onChange }) {
  return (
    <div
      className={`w-8 h-5 rounded-full transition-colors flex items-center px-0.5 cursor-pointer ${value ? 'bg-lime-400' : 'bg-white/10'}`}
      onClick={onChange}>
      <div className={`w-4 h-4 rounded-full transition-transform ${value ? 'translate-x-3 bg-black' : 'translate-x-0 bg-white/30'}`} />
    </div>
  );
}

function Label({ children }) {
  return <label className="block text-xs text-white/40 mb-1.5">{children}</label>;
}

function Input(props) {
  return (
    <input {...props}
      className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none focus:bg-white/[0.1] transition" />
  );
}

// exported so the upload panel can validate before submit and build the
// insert payload without re-deriving this logic
export function schoolSessionsFormValid(enabled, form) {
  if (!enabled) return true;
  if (!form.entrantFullName.trim()) return false;
  // The verification code is NO LONGER REQUIRED, and this was not a
  // preference, it was a wall. Codes are only ever minted by
  // generate_verification_codes, which an admin runs per school, and zero
  // codes have ever been issued. redeem_verification_code returns null for
  // anything that is not a real unused code, and the upload panel threw on
  // null, so every entrant on earth hit "ask at school reception for a new
  // one" for a code that did not exist. Entries have been impossible since
  // launch, which is most of why the count is zero.
  //
  // The field stays, because a school that does hand out codes can still use
  // them and the entry records which code was redeemed. It is just optional.
  if (!/^\S+@\S+\.\S+$/.test(form.entrantEmail.trim())) return false;
  if (!form.tiktokHandle.trim()) return false;
  if (!form.tiktokVideoUrl.trim()) return false;
  // Not just non-empty. Six of December's 49 entries carried a username, a
  // profile link or the literal string None, and every one of those people
  // was emailed to say their video was live on the Sessions page when it
  // was not. Refused here, while they are still on TikTok and can go and
  // copy the right link.
  if (!isPlayableTikTok(form.tiktokVideoUrl)) return false;
  if (!form.tiktokTaggedConfirmed) return false;
  if (!form.youtubeSubscribedConfirmed) return false;
  // School is optional now that anyone may enter. Asking a grown adult which
  // school they attend is the clearest possible signal that a competition is
  // not meant for them.
  if (!form.songId) return false;
  if (form.isGroup && form.groupMembers.filter(m => m.trim()).length === 0) return false;
  // The terms say entering means you agree to them. Until now nothing on this
  // form said so, linked to them, or asked. See the note by the checkbox.
  if (!form.termsAccepted) return false;
  if (form.isMinor) {
    if (!form.guardianName.trim() || !form.guardianContact.trim() || !form.guardianConsented) return false;
  }
  return true;
}

// WHICH ONE THING IS WRONG.
//
// TrackUploadPanel has imported and called this since the entry form was
// built, and it was never written. An "Attempted import error" is only a
// warning in development, so the form worked locally and the production
// build failed the moment one was attempted, which is why this surfaced on a
// deploy rather than in use.
//
// It mirrors schoolSessionsFormValid above, same checks in the same order,
// and returns the FIRST failure as a phrase that completes the caller's
// sentence: "Almost there. For your Sessions entry, ...". Null when the form
// is fine, so the caller's `|| 'check the Sessions entry details'` fallback
// stays as the belt and braces it was meant to be.
//
// CHANGE BOTH TOGETHER. A check added above without a phrase here means
// somebody is told to "check the Sessions entry details" with no idea which
// one, which is the exact problem this function exists to solve.
export function schoolSessionsMissing(enabled, form) {
  if (!enabled) return null;
  if (!form.entrantFullName.trim()) return 'we still need your full name';
  if (!/^\S+@\S+\.\S+$/.test(form.entrantEmail.trim())) return 'that email address does not look right';
  if (!form.tiktokHandle.trim()) return 'we still need your TikTok handle';
  if (!form.tiktokVideoUrl.trim()) return 'we still need the link to your TikTok video';
  if (!isPlayableTikTok(form.tiktokVideoUrl)) {
    return 'that TikTok link does not point at a video, open the video itself, tap Share, then Copy link';
  }
  if (!form.tiktokTaggedConfirmed) return 'tick the box to confirm you tagged us in the post';
  if (!form.youtubeSubscribedConfirmed) return 'tick the box to confirm you subscribed on YouTube';
  if (!form.songId) return 'pick which song you covered';
  if (form.isGroup && form.groupMembers.filter(m => m.trim()).length === 0) {
    return 'add at least one group member';
  }
  if (!form.termsAccepted) return 'accept the competition terms';
  if (form.isMinor) {
    if (!form.guardianName.trim()) return 'we need a parent or guardian name';
    if (!form.guardianContact.trim()) return 'we need a parent or guardian contact';
    if (!form.guardianConsented) return 'your parent or guardian needs to give consent';
  }
  return null;
}

export { BLANK_FORM as SCHOOL_SESSIONS_BLANK_FORM };

export default function SchoolSessionsEntry({ enabled, setEnabled, form, setForm }) {
  const gate = useSchoolSessions();
  const [songs, setSongs] = useState([]);

  useEffect(() => {
    if (!gate.allowed) return;
    // The school list query was removed along with the field it populated.

    const compId = gate.config?.competition?.id;
    if (compId) {
      supabase.from('school_sessions_shortlist_songs')
        .select('id, title, reference_url, lyrics, beat_url, beat_filename, beat_size_bytes, reference_track:tracks(id, title, slug, file_url, cover_artwork_url, duration, artist_id, is_published, is_preorder, release_date, artists!tracks_artist_id_fkey(artist_name, slug))')
        .eq('competition_id', compId)
        .eq('is_active', true)
        .order('display_order')
        .then(({ data }) => setSongs(data || []));
    }
  }, [gate.allowed, gate.config?.competition?.id]);

  const set = (key, value) => setForm({ ...form, [key]: value });

  const setMember = (i, value) => {
    const next = [...form.groupMembers];
    next[i] = value;
    set('groupMembers', next);
  };
  const addMember = () => set('groupMembers', [...form.groupMembers, '']);
  const removeMember = (i) => set('groupMembers', form.groupMembers.filter((_, idx) => idx !== i));

  // Nothing to see here, literally nothing rendered, if it's off or this
  // visitor doesn't pass the gate.
  if (gate.loading || !gate.enabled || !gate.allowed) return null;

  const comp = gate.config?.competition;

  // THE PHASE GATE.
  //
  // This component checked whether the feature was on and whether the district
  // was allowed, and never whether entries were actually open. So a student
  // could file an entry a month before the opening date, burning a single-use
  // verification code on an email address that can only be used once.
  //
  // Before the date, the toggle is replaced by a plain statement of when it
  // opens. After entries close, the same, so somebody who left it to the last
  // night is told plainly rather than shown a control that will fail.
  if (comp && !entriesAreOpen(comp)) {
    const phase = currentPhase(comp);
    const opens = phaseDate(comp.entries_open_at);
    const closed = phaseDate(comp.entries_close_at);
    return (
      <div className="rounded-lg border border-lime-400/15 bg-lime-400/[0.03] p-4">
        <p className="text-sm font-semibold text-white">Sessions</p>
        <p className="text-xs text-white/40 mt-1">
          {phase === 'awareness'
            ? (opens
                ? `Entries open on ${opens}. Record your verses now and it is ready to go.`
                : 'Entries are not open yet.')
            : (closed
                ? `Entries closed on ${closed}. Judging is under way.`
                : 'Entries are closed. Judging is under way.')}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-lime-400/20 bg-lime-400/[0.04] overflow-hidden">
      <label className="flex items-center justify-between p-4 cursor-pointer">
        <div className="flex items-center space-x-2.5">
          <GraduationCap className="w-4 h-4 text-lime-400 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-white">Enter into {comp?.title || 'Sessions'}</p>
            <p className="text-[11px] text-white/40 mt-0.5">
              {comp?.prize_description || 'R10,000 CASH'}
            </p>
          </div>
        </div>
        <Toggle value={enabled} onChange={() => setEnabled(!enabled)} />
      </label>

      {enabled && (
        <div className="p-4 pt-0 space-y-3.5 border-t border-lime-400/10">

          {/* THE SECOND PRIZE, SAID AT THE MOMENT OF ENTERING.
              It is on the landing page already, which is where somebody
              decides whether to enter at all. This is the other moment it
              earns its keep: a student who scrolled past it there, or who
              arrived straight at the upload panel from the dashboard, would
              otherwise file their entry never knowing the card exists.
              Deliberately two sentences and no numbers. The thresholds live in
              the database and are stated in full on /sessions; repeating
              them here would be a second copy to keep in step, and the first
              time it drifts is the first time a student is told the wrong
              target. */}
          <div className="rounded-lg border border-white/[0.09] bg-white/[0.04] p-3">
            <p className="text-[11px] font-bold tracking-wider uppercase text-lime-300/70">
              There is a second prize
            </p>
            <p className="text-[11px] text-white/55 mt-1 leading-relaxed">
              Entering also puts you in the running for a VIP card: a seat in one of
              the judging rounds, earned by bringing people to the platform rather
              than by winning. Two per school, and it is yours whether or not your
              entry places.{' '}
              <a href="/sessions#vip" className="text-lime-300 underline underline-offset-2">
                How it works
              </a>
            </p>
          </div>

          <div>
            <Label>Which song are you writing to?</Label>
            <select value={form.songId}
              onChange={e => set('songId', e.target.value)}
              className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none">
              <option value="">Select a song from the shortlist…</option>
              {songs.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
            {songs.length === 0 && (
              <p className="text-[11px] text-white/30 mt-1">Shortlist isn't loaded yet, check back shortly.</p>
            )}
            {/* Play, lyrics and the beat, right here. Tapping one plays the
                whole shortlist, and nothing navigates, so a half-filled entry
                form is never lost. */}
            {songs.length > 0 && (
              <div className="mt-2">
                <ShortlistSongs songs={songs} compact />
              </div>
            )}
          </div>

          <div>
            <Label>Verification code <span className="text-white/30 font-normal">(optional)</span></Label>
            <Input value={form.verificationCode}
              onChange={e => set('verificationCode', e.target.value.toUpperCase())}
              placeholder="Only if you were given one" />
            <p className="text-[11px] text-white/30 mt-1">
              Only if you were handed one. Leave it blank otherwise, it is not needed to enter.
            </p>
          </div>

          <div>
            <Label>Entrant's full name</Label>
            <Input value={form.entrantFullName}
              onChange={e => set('entrantFullName', e.target.value)}
              placeholder="As it should appear if they win" />
          </div>

          <div>
            <Label>Entrant's email</Label>
            <Input type="email" value={form.entrantEmail}
              onChange={e => set('entrantEmail', e.target.value)}
              placeholder="For prize/finalist notifications" />
          </div>

          <div>
            <Label>TikTok handle</Label>
            <Input value={form.tiktokHandle}
              onChange={e => set('tiktokHandle', e.target.value.replace(/^@/, ''))}
              placeholder="username (without the @)" />
            <p className="text-[11px] text-white/30 mt-1">
              Part of entering, post your version. Judges pick the winner; the public vote adds a People's Choice pick.
            </p>
          </div>

          <div>
            <Label>Link to your TikTok video</Label>
            <Input value={form.tiktokVideoUrl}
              onChange={e => set('tiktokVideoUrl', e.target.value)}
              placeholder="Paste the link to your posted video" />
            {tiktokUrlProblem(form.tiktokVideoUrl) ? (
              <p className="text-[11px] text-red-300 mt-1">{tiktokUrlProblem(form.tiktokVideoUrl)}</p>
            ) : (
              <p className="text-[11px] text-white/30 mt-1">
                Post a video of your version to TikTok and paste the link here, this is how we track and verify real entries.
              </p>
            )}
          </div>

          <label className="flex items-start space-x-2.5 cursor-pointer">
            <input type="checkbox" checked={form.tiktokTaggedConfirmed}
              onChange={e => set('tiktokTaggedConfirmed', e.target.checked)}
              className="mt-0.5 rounded border-white/20" />
            <span className="text-xs text-white/60">
              I tagged <span className="text-lime-400 font-semibold">@{OFFICIAL_TIKTOK_HANDLE}</span> in my TikTok post.
            </span>
          </label>

          <label className="flex items-start space-x-2.5 cursor-pointer">
            <input type="checkbox" checked={form.youtubeSubscribedConfirmed}
              onChange={e => set('youtubeSubscribedConfirmed', e.target.checked)}
              className="mt-0.5 rounded border-white/20" />
            <span className="text-xs text-white/60">
              I'm subscribed to <span className="text-lime-400 font-semibold">youtube.com/@{OFFICIAL_YOUTUBE_HANDLE}</span> to follow the journey. For session-specific updates that don't always make the main channel, you can also subscribe to <span className="text-lime-400 font-semibold">youtube.com/@{PERSONAL_YOUTUBE_HANDLE}</span>.
            </span>
          </label>

          {/* THE SCHOOL FIELD IS GONE, deliberately and entirely.
              It was already optional, which was not enough. A competition that
              opens by asking which school you attend tells every adult reading
              it that the competition is not for them, and that impression is
              not undone by the word "optional" beside it. The columns are left
              alone in the database so the first season's records keep their
              meaning; nothing new writes to them. */}

          <div>
            <Label>Entering solo or as a group?</Label>
            <div className="flex space-x-2">
              {[[false, 'Solo'], [true, 'Group']].map(([val, lbl]) => (
                <button key={lbl} type="button" onClick={() => set('isGroup', val)}
                  className={`flex-1 py-2 rounded-lg text-xs font-medium transition ${
                    form.isGroup === val ? 'bg-lime-400 text-black' : 'bg-white/[0.06] text-white/50'
                  }`}>{lbl}</button>
              ))}
            </div>
            <p className="text-[11px] text-white/30 mt-1">
              If your group wins, the prize splits evenly across everyone listed below.
            </p>
          </div>

          {form.isGroup && (
            <div className="space-y-2">
              <Label>Group members</Label>
              {form.groupMembers.map((m, i) => (
                <div key={i} className="flex space-x-2">
                  <Input value={m} onChange={e => setMember(i, e.target.value)}
                    placeholder={`Member ${i + 1} name`} />
                  {form.groupMembers.length > 1 && (
                    <button type="button" onClick={() => removeMember(i)}
                      className="w-9 h-9 flex items-center justify-center rounded-lg bg-white/[0.06] text-white/40 flex-shrink-0">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" onClick={addMember}
                className="flex items-center space-x-1 text-[11px] text-lime-400/70 hover:text-lime-400">
                <Plus className="w-3 h-3" /><span>Add member</span>
              </button>
            </div>
          )}

          <div className="flex items-center space-x-2.5 pt-1">
            <Toggle value={form.isMinor} onChange={() => set('isMinor', !form.isMinor)} />
            <span className="text-xs text-white/50">Entrant is under 18</span>
          </div>

          {form.isMinor && (
            <div className="space-y-3 p-3 rounded-lg bg-white/[0.03] border border-white/[0.06]">
              <p className="text-[11px] text-white/40">
                Required for entrants under 18, this stays private and is never shown publicly.
              </p>
              <div>
                <Label>Parent/guardian name</Label>
                <Input value={form.guardianName} onChange={e => set('guardianName', e.target.value)} />
              </div>
              <div>
                <Label>Parent/guardian phone or email</Label>
                <Input value={form.guardianContact} onChange={e => set('guardianContact', e.target.value)} />
              </div>
              <div>
                <Label>Relationship <span className="text-white/20">(optional)</span></Label>
                <Input value={form.guardianRelationship} onChange={e => set('guardianRelationship', e.target.value)}
                  placeholder="e.g. Mother, Father, Legal guardian" />
              </div>
              <label className="flex items-start space-x-2.5 cursor-pointer pt-1">
                <input type="checkbox" checked={form.guardianConsented}
                  onChange={() => set('guardianConsented', !form.guardianConsented)}
                  className="mt-0.5 rounded border-white/20" />
                <span className="text-[11px] text-white/50">
                  I confirm I have my parent/guardian's permission to enter this competition and to be contacted about it.
                </span>
              </label>
            </div>
          )}

          {/* The terms.
           *
           * Section 3 of /sessions/terms says that entering means you
           * agree to them. Nothing on this form said that, nothing linked to
           * them, and nobody was asked. So the document claimed an agreement
           * that was never put in front of anyone, which is not an agreement.
           *
           * It is last on purpose. A person reads it once the rest is filled
           * in and they know what they are agreeing about.
           *
           * target="_blank" matters more than it looks. Navigating away from
           * this page throws away a half-filled entry, the audio file and the
           * artwork along with it. Opening in a new tab is the difference
           * between reading the terms and losing twenty minutes of work.
           */}
          <label className="flex items-start space-x-2.5 cursor-pointer pt-1">
            <input type="checkbox" checked={form.termsAccepted}
              onChange={e => set('termsAccepted', e.target.checked)}
              className="mt-0.5 rounded border-white/20" />
            <span className="text-xs text-white/60">
              I have read and agree to the{' '}
              <a href="/sessions/terms" target="_blank" rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                className="text-lime-400 font-semibold underline underline-offset-2">
                Sessions terms
              </a>
              . They open in a new tab, so nothing you have typed here is lost.
            </span>
          </label>
        </div>
      )}
    </div>
  );
}