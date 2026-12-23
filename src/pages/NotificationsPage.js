import { coverUrl } from '../utils/coverUrl';
import { Helmet } from 'react-helmet-async';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import useGoBack from '../hooks/useGoBack';
import { supabase } from '../supabaseClient';
import { tap, screen } from '../utils/track';
import { useAuth } from '../contexts/AuthContext';
import { usePlayer } from '../contexts/PlayerContext';
import {
  Bell, Users, Heart, MessageCircle, TrendingUp,
  UserPlus, Check, X, ChevronLeft, Loader,
  CheckCheck, Trash2, Music, Download, Megaphone,
  Radio, FileText, Play, DollarSign, Send, ChevronDown,
  Star, Zap, Award, Gift, Disc3,
  ExternalLink, Settings,
} from 'lucide-react';
import useNotifications from '../contexts/useNotifications';
import { useTier } from '../contexts/useTier';
import NotificationPreferences from '../components/NotificationPreferences';
import { downloadTrack } from '../utils/downloadTrack';
import WrappedCard from '../components/WrappedCard';

// ─── Type config ──────────────────────────────────────────────────────────────
// A COLOUR PER KIND OF NEWS.
//
// Thirty six notification types all sat on the same flat panel, so a busy
// inbox was a wall of identical cards and the only way to tell a sale from a
// follow was to read every line. The icon was already coloured per type; the
// card was not, which meant the colour was a 20px dot doing a job the whole
// row should be doing.
//
// Grouped by FAMILY rather than by type, on purpose. Thirty six tints is a
// swatch book, not a signal. Seven is something you learn without being
// taught: money is green, people are pink, the platform is purple.
//
// WHY NO TEXT COLOURS CHANGE
//
// Every tone is laid over near black at 11% or less and fades out by 62%, so
// the darkest point of any card is still far darker than the white text on
// it. The contrast that was fine on a flat panel is fine here. Tints heavy
// enough to need lighter type would also be heavy enough to turn the page
// into a fruit salad, which is the other failure mode.
const FAMILY_RGB = {
  collab:    '56,132,255',    // blue, somebody wants to work with you
  social:    '236,72,153',    // pink, somebody reacted to you
  milestone: '246,207,87',    // gold, you passed something
  money:     '34,197,94',     // green, you were paid
  platform:  '139,92,246',    // purple, this is us talking
  music:     '45,212,191',    // teal, there is something new to hear
  report:    '120,120,135',   // chrome, numbers, read it when you like
};

function familyOf(type) {
  if (!type) return 'report';
  if (type.startsWith('collab_') || type === 'paid_collab' || type === 'remix') return 'collab';
  if (type.startsWith('milestone_') || type === 'streak' || type === 'top_supporter') return 'milestone';
  if (['purchase', 'sale', 'split_confirmed', 'split_settled', 'payout', 'tip', 'subscription'].includes(type)) return 'money';
  if (['new_follower', 'track_liked', 'track_commented', 'new_comment', 'first_listener', 'artist_thought'].includes(type)) return 'social';
  if (['new_track', 'new_album', 'new_stream', 'new_in_genre', 'playlist_add', 'download', 'presave'].includes(type)) return 'music';
  if (['announcement', 'admin_message', 'admin_reminder', 'new_post', 'session_live', 'featured_placement', 'tier_granted', 'chat_message'].includes(type)) return 'platform';
  return 'report';
}

// Read ones keep the colour at less than half strength. Losing it entirely
// would mean a card changes category the moment you open it, which is the one
// thing a colour code must never do.
function cardTone(type, isRead) {
  const rgb = FAMILY_RGB[familyOf(type)] || FAMILY_RGB.report;
  const a = isRead ? 0.07 : 0.18;
  return `linear-gradient(135deg, rgba(${rgb},${a}) 0%, rgba(${rgb},${a * 0.28}) 58%, rgba(0,0,0,0) 100%)`;
}

// THE RAIL IS WHERE THE COLOUR ACTUALLY LANDS.
//
// A wash across a card at 18% is still mostly black, so the page read as grey
// whatever the tint was doing. A solid 3px edge at full strength is a small
// amount of colour in one place instead of a large amount of colour spread
// thin, and it is the thing the eye picks up while scrolling past.
//
// It also survives the thing a wash does not: a card with artwork or an avatar
// on it has something competing with the background, and the rail sits outside
// all of it.
function cardRail(type, isRead) {
  const rgb = FAMILY_RGB[familyOf(type)] || FAMILY_RGB.report;
  return `3px solid rgba(${rgb},${isRead ? 0.3 : 0.85})`;
}

const TYPE_CONFIG = {
  collab_request:     { icon: Users,         color: 'text-blue-400',   bg: 'bg-blue-500/10',    label: 'Collab Request' },
  collab_accepted:    { icon: Check,         color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Collab Accepted' },
  collab_declined:    { icon: X,             color: 'text-white/30',   bg: 'bg-white/[0.06]',   label: 'Collab Declined' },
  new_follower:       { icon: UserPlus,      color: 'text-pink-400',   bg: 'bg-pink-500/10',    label: 'New Follower' },
  track_liked:        { icon: Heart,         color: 'text-red-400',    bg: 'bg-red-500/10',     label: 'Track Liked' },
  track_commented:    { icon: MessageCircle, color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'Comment' },
  new_comment:        { icon: MessageCircle, color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'Comment' },
  milestone_100:      { icon: TrendingUp,    color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Milestone' },
  milestone_500:      { icon: TrendingUp,    color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Milestone' },
  milestone_1k:       { icon: TrendingUp,    color: 'text-orange-400', bg: 'bg-orange-500/10',  label: 'Milestone' },
  milestone_10k:      { icon: TrendingUp,    color: 'text-orange-400', bg: 'bg-orange-500/10',  label: 'Milestone' },
  milestone_stream:   { icon: TrendingUp,    color: 'text-orange-400', bg: 'bg-orange-500/10',  label: 'Milestone' },
  download:           { icon: Download,      color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Download' },
  announcement:       { icon: Megaphone,     color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Announcement' },
  new_stream:         { icon: Radio,         color: 'text-cyan-400',   bg: 'bg-cyan-500/10',    label: 'New Stream' },
  new_post:           { icon: FileText,      color: 'text-indigo-400', bg: 'bg-indigo-500/10',  label: 'New Post' },
  mention:            { icon: MessageCircle, color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'Mention' },
  tier_granted:       { icon: Star,          color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Tier Update' },
  new_track:          { icon: Music,         color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'New Track' },
  new_album:          { icon: Disc3,         color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'New Release' },
  playlist_add:       { icon: Music,         color: 'text-blue-400',   bg: 'bg-blue-500/10',    label: 'Playlist Add' },
  competition_winner: { icon: Award,         color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Winner!' },
  engagement:         { icon: Zap,           color: 'text-purple-400', bg: 'bg-purple-500/10',  label: 'For You' },
  monthly_wrapped:    { icon: Gift,          color: 'text-pink-400',   bg: 'bg-pink-500/10',    label: 'Monthly Wrapped' },
  year_wrapped:       { icon: Gift,          color: 'text-lime-400',   bg: 'bg-lime-500/10',    label: 'Wrapped' },
  top_supporter:      { icon: Heart,         color: 'text-orange-400', bg: 'bg-orange-500/10',  label: 'Top Supporter' },
  streak:             { icon: Zap,           color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Streak' },
  session_live:       { icon: Radio,         color: 'text-red-400',    bg: 'bg-red-500/10',     label: 'Live Now' },
  weekly_report:      { icon: TrendingUp,    color: 'text-cyan-400',   bg: 'bg-cyan-500/10',    label: 'Weekly Report' },
  first_listener:     { icon: Heart,         color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'First! 🎯' },
  tip:                { icon: DollarSign,    color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Tip Received' },
  // Receipts. A purchase or a subscription that tells you nothing afterwards
  // is how somebody ends up unsure whether they were charged at all, these
  // are the durable half of the confirmation sheet, written by the server so
  // they survive a closed tab.
  purchase:           { icon: Download,      color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Purchase' },
  sale:               { icon: DollarSign,    color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Sale' },
  subscription:       { icon: Star,          color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Subscription' },
  payout_pending:     { icon: DollarSign,    color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Payout' },
  admin_message:      { icon: Megaphone,     color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'From Admin' },
  bug_report:         { icon: MessageCircle, color: 'text-red-400',    bg: 'bg-red-500/10',     label: 'Bug Report' },
  artist_thought:     { icon: MessageCircle, color: 'text-pink-400',   bg: 'bg-pink-500/10',    label: 'Thought' },
  wheel_challenge:    { icon: TrendingUp,    color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Challenge' },

  // Written by live code and missing from this map, which meant every one of
  // them rendered with the fallback below, a bug report reply arriving
  // labelled "New Stream", a leaderboard win labelled "New Stream".
  wheel_winner:       { icon: Award,         color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Winner!' },
  competition_result: { icon: Award,         color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Result' },
  bug_reply:          { icon: MessageCircle, color: 'text-red-400',    bg: 'bg-red-500/10',     label: 'Bug Reply' },
  challenge_xp:       { icon: Zap,           color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'XP' },
  fan_leaderboard:    { icon: Award,         color: 'text-orange-400', bg: 'bg-orange-500/10',  label: 'Leaderboard' },
  beat_purchase:      { icon: DollarSign,    color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Beat Sale' },
  paid_download:      { icon: DollarSign,    color: 'text-green-400',  bg: 'bg-green-500/10',   label: 'Sale' },
  admin_reminder:     { icon: Megaphone,     color: 'text-yellow-400', bg: 'bg-yellow-500/10',  label: 'Reminder' },

  // Written by rotate_featured_tracks() (migration 128) when a track earns a
  // week on the Featured board.
  featured_placement: { icon: Star,          color: 'text-purple-300', bg: 'bg-purple-500/10',  label: 'Featured' },
};

// Everything in TYPE_CONFIG that goes NOWHERE when tapped, so the row can stop
// advertising itself as tappable. A card with a chevron and a hover state that
// does nothing is the thing that makes an app feel broken, worse than a card
// that plainly is not a link.
const INERT_TYPES = new Set(['streak', 'bug_report']);

// Tapping does nothing for these, so the row drops the pointer cursor and the
// hover lift rather than advertising a link that is not there.
function isInert(n) {
  if (INERT_TYPES.has(n?.type)) return true;
  // A MILESTONE HAS NOWHERE TO SEND YOU.
  //
  // "You just listened to 10 tracks" was opening a track page, and "your song
  // passed 100 streams" was opening analytics. Neither is what the card is
  // about. The card IS the news; it has already told you the whole thing by
  // the time you have read it, so a tap that moves the page is a tap that
  // took something away. It marks itself read and stays put now.
  if (n?.type?.startsWith('milestone_')) return true;
  // An announcement carries its destination in metadata. Without one there is
  // nothing behind the tap.
  if (n?.type === 'announcement' || n?.type === 'admin_message') {
    const m = n.metadata || {};
    return !m.action_url && !m.cta_url;
  }
  return false;
}

const FILTERS = [
  { key: 'all',        label: 'All' },
  { key: 'collabs',    label: 'Collabs' },
  { key: 'social',     label: 'Social' },
  { key: 'milestones', label: 'Milestones' },
  { key: 'money',      label: 'Money' },
];

// SOCIAL IS THE REMAINDER, NOT A LIST.
//
// Every tab used to be a hardcoded list of type strings, and anything on none
// of the lists appeared in All and nowhere else. That is why Social showed a
// badge in All and then opened empty: the rows behind the badge were types
// like dm, message, story, new_track, new_release, post, room, comments,
// mention_text, engagement, fan_leaderboard and challenge_xp, none of which
// anybody remembered to add when the type was introduced.
//
// A list of everything that IS social has to be updated every time somebody
// adds a notification, and the failure when they forget is silent and
// invisible: a notification that exists, is counted, and cannot be opened.
//
// So the three precise buckets stay lists, because money, milestones and
// collabs genuinely are closed sets, and Social becomes everything else. A
// type added next year lands somewhere a person can find it without anybody
// having to remember this file exists.
const MONEY = ['tip','download','payout_pending','beat_purchase','purchase','sale',
               'subscription','paid_download','paid','earned','payout',
               // Collaborator shares. These were in no category at all, so a
               // person looking under Money for the share they are owed did
               // not find it there.
               'split_settled','split_confirmed','split_reminder'];
//
// MILESTONES also covers the prefix milestone_, which is what the database
// trigger writes (milestone_100, milestone_500, milestone_1k, milestone_10k,
// milestone_stream), so those have never needed listing here.
//
// These three did need listing and were missing, which sent them to Social:
//   featured_placement  a week on the Featured board, written by
//                       rotate_featured_tracks() in migration 128
//   wheel_winner        winning the wheel
//   competition_result  the result of a competition, where only
//                       competition_winner was listed
// All three are the same kind of thing as the rest of this list: something
// the platform is telling you that you achieved.
const MILESTONES = ['top_supporter','streak','first_listener','competition_winner',
                    'weekly_report','monthly_wrapped','year_wrapped','fan_leaderboard','challenge_xp',
                    'featured_placement','wheel_winner','competition_result'];

function filterMatch(type, filter) {
  if (filter === 'all')        return true;
  if (filter === 'collabs')    return type?.startsWith('collab_') || type === 'paid_collab' || type === 'remix';
  if (filter === 'milestones') return type?.startsWith('milestone_') || MILESTONES.includes(type);
  if (filter === 'money')      return MONEY.includes(type);
  if (filter === 'social') {
    // Everything that is not one of the three above. Collabs are excluded as
    // well so an artist does not see the same row in two tabs.
    if (!type) return true;
    if (type.startsWith('collab_') || type === 'paid_collab' || type === 'remix') return false;
    if (type.startsWith('milestone_') || MILESTONES.includes(type)) return false;
    if (MONEY.includes(type)) return false;
    return true;
  }
  return true;
}

// Types to completely hide from the list (not useful to users)
const HIDDEN_TYPES = new Set(['wheel_challenge', 'bug_report']);

function formatDate(date) {
  const d = new Date(date);
  const now = new Date();
  const diffMs = now - d;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs  = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1)  return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHrs < 24)  return `${diffHrs}h ago`;
  if (diffDays < 7)  return `${diffDays}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// ─── Quick reply box ──────────────────────────────────────────────────────────
// replyType: 'post' → artist_post_comments, 'track' → track_comments
// A reply from here is a REPLY, not a new comment.
//
// It wrote track_comments without parent_comment_id, so a reply typed into a
// notification arrived on the track as a standalone top-level comment with no
// connection to the thing it answered, since the comment thread renders its replies
// purely from that column (TrackCommentSheet builds topLevel from
// `!c.parent_comment_id`). The person who was answered saw an unrelated remark.
//
// The parent comes from the notification's own metadata. Older notifications
// were written before comment_id was recorded, so it can be missing; in that
// case this still posts, as a top-level comment, because losing what somebody
// typed is worse than losing the threading.
function QuickReply({ postId, trackId, parentCommentId = null, replyType = 'post', onSent }) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed]   = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const send = async () => {
    if (!text.trim() || sending || !user) return;
    setSending(true);
    try {
      if (replyType === 'track' && trackId) {
        const { error: replyErr } = await supabase.from('track_comments').insert({
          track_id:          trackId,
          user_id:           user.id,
          content:           text.trim(),
          parent_comment_id: parentCommentId || null,
          created_at:        new Date().toISOString(),
        });
        if (replyErr) throw replyErr;
      } else if (postId) {
        await supabase.from('artist_post_comments').insert({
          post_id:    postId,
          user_id:    user.id,
          content:    text.trim(),
          created_at: new Date().toISOString(),
        });
      }
      setText('');
      onSent?.();
    } catch (err) {
      // It used to warn and clear the box, so a refused reply looked sent.
      console.error('[notifications] reply failed:', err?.code, err?.message || err);
      setFailed(true);
    }
    setSending(false);
  };

  return (
    <div
      className="flex items-center space-x-2 mt-2"
      onClick={e => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        placeholder="Write a reply…"
        className="flex-1 bg-white/[0.06] border border-white/[0.08] rounded-xl px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-purple-500/40"
      />
      <button
        onClick={send}
        disabled={!text.trim() || sending}
        className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center flex-shrink-0 transition active:scale-95 disabled:opacity-30"
      >
        {sending
          ? <Loader className="w-3.5 h-3.5 animate-spin text-purple-400" />
          : <Send className="w-3.5 h-3.5 text-purple-400" />}
      </button>
      {failed && (
        <p className="text-[11px] text-red-400 flex-shrink-0">Not sent, try again</p>
      )}
    </div>
  );
}

// ─── "I received this" on a settled split ─────────────────────────────────────
//
// WHY THIS IS HERE AND NOT ONLY ON /splits
//
// A collaborator's share is paid outside the platform: the sale settles into
// the track owner's account and the owner pays the collaborator themselves.
// The owner marks it paid, split_mark_settled writes this notification, and
// its last line says "Confirm when it reaches you."
//
// There was nothing to confirm with. The whole app linked to /splits from one
// place, a text link on the Payments tab of /profile, and tapping the
// notification did nothing at all, because split_settled had no branch in the
// router below. So the message asked someone to do a thing and then gave them
// no way to do it, which is how the first real collaborator on the platform
// read it.
//
// The button is here rather than only on /splits because this is where the
// person already is when they are told. /splits is still the full ledger and
// the notification now opens it, but confirming one payment should not
// require finding a page first.
function SplitConfirmAction({ notif, onActioned }) {
  const [loading, setLoading] = useState(false);
  const [done, setDone]       = useState(false);
  const [failed, setFailed]   = useState('');
  const splitId = (notif.metadata || {}).split_id || null;

  const confirm = async () => {
    setLoading(true);
    setFailed('');
    try {
      // The database decides. split_confirm_received checks that the caller is
      // the collaborator on this split, so a confirmation cannot be made by
      // anyone else, the person who owes the money included.
      const { error } = await supabase.rpc('split_confirm_received', { p_split_id: splitId });
      if (error) throw new Error(error.message);
      setDone(true);
      await supabase.from('notifications').update({ read: true }).eq('id', notif.id);
      setTimeout(() => onActioned?.(), 1200);
    } catch (e) {
      // Shown, not swallowed. Confirming receipt of money is exactly the
      // action where "it looked like it worked" is worst.
      setFailed(e.message || 'That did not go through.');
    }
    setLoading(false);
  };

  // split_mark_settled always writes split_id, so it is there on any new row.
  // An older row without it gets no button rather than one that cannot work.
  if (!splitId) return null;

  if (done) {
    return <div className="mt-2 text-xs text-emerald-300/70 italic">✓ Confirmed as received</div>;
  }

  return (
    <div className="mt-2" onClick={e => e.stopPropagation()}>
      <button
        onClick={confirm}
        disabled={loading}
        className="flex items-center space-x-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 transition active:scale-95 disabled:opacity-40"
      >
        {loading ? <Loader className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
        <span>{loading ? 'Saving…' : 'I received this'}</span>
      </button>
      {failed && <p className="mt-1 text-[11px] text-red-400">{failed}</p>}
    </div>
  );
}

// ─── Collab action buttons ─────────────────────────────────────────────────────
function CollabActions({ notif, onActioned }) {
  const { artist } = useAuth();
  const [loading, setLoading] = useState(null);
  const [done, setDone]       = useState(null);
  const meta = notif.metadata || {};

  const act = async (action) => {
    setLoading(action);
    try {
      let reqId = meta.collab_request_id || meta.request_id || null;

      // Fallback: find the request by artist IDs if no request_id in metadata
      if (!reqId && meta.from_artist_id && artist?.id) {
        const { data: found } = await supabase
          .from('collab_requests')
          .select('id')
          .eq('from_artist_id', meta.from_artist_id)
          .eq('to_artist_id', artist.id)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        reqId = found?.id || null;
      }

      if (!reqId) { console.warn('No request_id found'); setLoading(null); return; }
      const newStatus = action === 'accept' ? 'accepted' : 'declined';
      const { data: reqData, error: updateErr } = await supabase
        .from('collab_requests')
        .update({ status: newStatus, responded_at: new Date().toISOString() })
        .eq('id', reqId)
        .select('collaboration_id')
        .maybeSingle();
      // Also update the collaborations table
      if (reqData?.collaboration_id) {
        await supabase.from('collaborations')
          .update({ status: newStatus, ...(action === 'accept' ? { accepted_at: new Date().toISOString() } : {}) })
          .eq('id', reqData.collaboration_id);
      }

      // Notify the requester
      // Nothing here on purpose. The status change written above fires
      // notify_collab_event (migration 96), which sends this from inside the
      // database. This insert was a duplicate and a 403, it is addressed to
      // the requesting artist, which the INSERT policy does not permit.
      setDone(action);
      // Update the notification type so it no longer shows action buttons after refetch
      await supabase.from('notifications')
        .update({ type: action === 'accept' ? 'collab_accepted' : 'collab_declined', read: true })
        .eq('id', notif.id);
      setTimeout(() => onActioned?.(), 1200);
    } catch (err) {
      console.warn('Collab action failed:', err);
    }
    setLoading(null);
  };

  if (done) {
    return (
      <div className="mt-2 text-xs text-white/30 italic">
        {done === 'accept' ? '✓ Accepted' : '✗ Declined'}
      </div>
    );
  }

  return (
    <div
      className="flex items-center space-x-2 mt-2"
      onClick={e => e.stopPropagation()}
    >
      <button
        onClick={() => act('accept')}
        disabled={!!loading}
        className="flex-1 py-2 rounded-xl bg-green-500/15 border border-green-500/25 text-green-400 text-xs font-semibold transition active:scale-95 disabled:opacity-40 flex items-center justify-center space-x-1"
      >
        {loading === 'accept' ? <Loader className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
        <span>Accept</span>
      </button>
      <button
        onClick={() => act('decline')}
        disabled={!!loading}
        className="flex-1 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400/70 text-xs font-semibold transition active:scale-95 disabled:opacity-40 flex items-center justify-center space-x-1"
      >
        {loading === 'decline' ? <Loader className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
        <span>Decline</span>
      </button>
    </div>
  );
}

// ─── Follow back button ────────────────────────────────────────────────────────
// A receipt for a track you bought should let you download it from the
// receipt. Having to find the track, open its menu and press Buy & Download
// again for something you have already paid for is a chore, and it reads as
// though the purchase did not stick. Same server check as everywhere else:
// get-download-url confirms the purchase before handing out the file.
function PurchaseDownloadButton({ trackId, title }) {
  const [state, setState] = useState('idle');   // idle | busy | done | error
  const [msg, setMsg] = useState('');

  const go = async (e) => {
    e.stopPropagation();
    if (state === 'busy') return;
    setState('busy'); setMsg('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await downloadTrack(trackId, title, session?.access_token);
      setState('done');
    } catch (err) {
      const m = err?.message || '';
      setState('error');
      setMsg(
        m === 'not_released_yet'        ? 'Not released yet. It will download on release day.'
        : m === 'artists_cannot_download' ? 'This is your own track.'
        : m === 'purchase_required' || m === 'insufficient_payment'
          ? 'We could not find this purchase on your account. Contact us with the receipt.'
        : 'Download failed. Try again in a moment.'
      );
    }
  };

  return (
    <div className="mt-2" onClick={e => e.stopPropagation()}>
      <button
        onClick={go}
        disabled={state === 'busy'}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-green-500/15 text-green-300 border border-green-500/25 hover:bg-green-500/25 transition disabled:opacity-60"
      >
        {state === 'busy'
          ? <Loader className="w-3.5 h-3.5 animate-spin" />
          : state === 'done' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        {state === 'busy' ? 'Downloading' : state === 'done' ? 'Downloaded' : 'Download'}
      </button>
      {state === 'error' && <p className="text-[11px] text-red-300/80 mt-1">{msg}</p>}
    </div>
  );
}

function FollowBackButton({ artistId }) {
  const { user } = useAuth();
  const [following, setFollowing]   = useState(false);
  const [checked,   setChecked]     = useState(false);
  const [loading,   setLoading]     = useState(false);

  useEffect(() => {
    if (!user || !artistId) return;
    supabase.from('follows')
      .select('id')
      .eq('follower_id', user.id)
      .eq('artist_id', artistId)
      .maybeSingle()
      .then(({ data }) => { setFollowing(!!data); setChecked(true); });
  }, [user, artistId]);

  if (!checked || !artistId) return null;

  const toggle = async (e) => {
    e.stopPropagation();
    if (loading) return;
    setLoading(true);
    if (following) {
      await supabase.from('follows').delete().eq('follower_id', user.id).eq('artist_id', artistId);
      setFollowing(false);
    } else {
      await supabase.from('follows').upsert(
        { follower_id: user.id, artist_id: artistId },
        { onConflict: 'follower_id,artist_id', ignoreDuplicates: true }
      );
      setFollowing(true);
    }
    setLoading(false);
  };

  return (
    <button
      onClick={toggle}
      className={`mt-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition active:scale-95 ${
        following
          ? 'bg-white/[0.06] text-white/40 border border-white/[0.08]'
          : 'bg-pink-500/15 text-pink-400 border border-pink-500/25'
      }`}
    >
      {loading ? '…' : following ? 'Following' : 'Follow back'}
    </button>
  );
}

// ─── The digest strip ─────────────────────────────────────────────────────────
// What is waiting, and the way into each of it.
//
// This is the half of the old summary worth keeping. The counts were the
// useful part; burying the actual notifications behind them was not. It shows
// only categories that have something unread, so a quiet week renders nothing
// at all rather than a row of zeroes.
const FILTER_FAMILY = {
  collabs: 'collab', social: 'social', milestones: 'milestone', money: 'money',
};

function DigestStrip({ notifs, active, onPick }) {
  const rows = FILTERS.slice(1)
    .map(f => ({
      ...f,
      unread: notifs.filter(n => !n.read && !HIDDEN_TYPES.has(n.type) && filterMatch(n.type, f.key)).length,
    }))
    .filter(r => r.unread > 0);

  if (rows.length < 2) return null;   // one category is not a digest

  return (
    <div className="flex flex-wrap gap-2 mb-1">
      {rows.map(r => {
        const rgb = FAMILY_RGB[FILTER_FAMILY[r.key]] || FAMILY_RGB.report;
        const on  = active === r.key;
        return (
          <button
            key={r.key}
            type="button"
            onClick={() => onPick(r.key)}
            style={{
              background: `linear-gradient(135deg, rgba(${rgb},${on ? 0.28 : 0.14}) 0%, rgba(0,0,0,0) 85%)`,
              borderLeft: `3px solid rgba(${rgb},${on ? 1 : 0.75})`,
            }}
            className="flex items-center space-x-2 pl-3 pr-3.5 py-2 rounded-lg border border-white/[0.06] hover:border-white/[0.14] transition"
          >
            <span className="text-[15px] font-black text-white leading-none">{r.unread}</span>
            <span className="text-[12px] font-semibold text-white/55">{r.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Did you know ─────────────────────────────────────────────────────────────
// THE FIRST NUDGE ON THIS PLATFORM THAT DOES NOT WAIT TO BE TRIPPED OVER.
//
// There are thirty eight upgrade prompts in the app and every one of them is
// reactive: it fires when somebody walks into a wall. That works for an artist
// with forty songs who keeps hitting the upload cap. It does nothing at all
// for a student who put up one song and never came close to a limit, and that
// is most of the five hundred. They never see a wall, so they never see a
// reason, so twenty four of them reached the plans page in a month.
//
// This one arrives on a page they already open, says one plain thing they
// cannot do yet, and goes away when they say so. It is not a paywall, because
// nothing is being blocked here. It is the part nobody told them.
//
// Rules it follows, so it stays a nudge and not nagging:
//   - free accounts only, and nothing at all while the tier is still loading
//   - one card, at the top, never between somebody's real notifications
//   - dismissed is permanent for that line, kept per browser
//   - the line rotates weekly, so the same sentence is not the first thing
//     you read every single day
const ARTIST_NUDGES = [
  { id: 'a_album',    line: 'You can put up a whole album, not just singles.',
    sub: 'Albums need Pro. Your songs stay yours either way.' },
  { id: 'a_sell',     line: 'You can sell your songs as downloads and keep the money.',
    sub: 'Pro turns on download sales.' },
  { id: 'a_chat',     line: 'You can open a chat room and talk to the people who listen.',
    sub: 'Pro gives you one room. Premium gives you as many as you want.' },
  { id: 'a_browse',   line: 'Paid artists get pushed higher in browse.',
    sub: 'Pro gets some priority. Premium goes to the top.' },
  { id: 'a_tipgoal',  line: 'You can set a tip goal and let people help you reach it.',
    sub: 'Tip goals come with Premium.' },
  { id: 'a_merch',    line: 'You can sell merch straight from your page.',
    sub: 'Merch comes with Premium.' },
  { id: 'a_live',     line: 'You can go live from the app.',
    sub: 'Live streaming comes with Premium.' },
];

const FAN_NUDGES = [
  { id: 'f_offline',  line: 'You can keep songs on your phone and play them with no signal.',
    sub: 'Free gives you three. Fan Pro takes the cap off.' },
  { id: 'f_stats',    line: 'You can see your full top artists list, not just your number one.',
    sub: 'Fan Pro opens the rest of it.' },
  { id: 'f_gill',     line: 'You can build your own missions in G.I.L.L.',
    sub: 'Building comes with Fan Pro. Playing is free.' },
];

const NUDGE_HIDDEN_KEY = 'fm_nudge_hidden';

function readHiddenNudges() {
  // Wrapped because storage throws outright in a locked down browser, and a
  // notification page that crashes over a nudge is a bad trade.
  try { return JSON.parse(localStorage.getItem(NUDGE_HIDDEN_KEY) || '[]'); }
  catch { return []; }
}

function DidYouKnowCard({ nudge, onDismiss, onGo }) {
  const rgb = FAMILY_RGB.platform;
  return (
    <div
      style={{
        background: `linear-gradient(135deg, rgba(${rgb},0.22) 0%, rgba(${rgb},0.07) 58%, rgba(0,0,0,0) 100%)`,
        borderLeft: `3px solid rgba(${rgb},0.9)`,
      }}
      className="relative w-full px-4 py-3.5 rounded-xl border border-purple-400/20"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide this"
        className="absolute top-2.5 right-2.5 p-1 text-white/25 hover:text-white/70 transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
      <p className="text-[10px] uppercase tracking-wider text-purple-300/70 font-semibold mb-1">Did you know</p>
      <p className="text-[15px] leading-snug font-semibold text-white pr-7">{nudge.line}</p>
      {nudge.sub && <p className="text-[12px] text-white/45 mt-1 pr-7">{nudge.sub}</p>}
      <button
        type="button"
        onClick={onGo}
        className="mt-2.5 px-3 py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 transition-colors text-[12px] font-bold text-white"
      >
        See what you get
      </button>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function NotificationsPage() {
  // One line, and the reports on /admin/app-usage have something to say.
  React.useEffect(() => screen('notifications'), []);

  const navigate = useNavigate();
  // Back that works on a cold deep link. navigate(-1) does nothing when
  // this page IS the first history entry, which is every shared link and
  // every tapped push notification. See src/hooks/useGoBack.js.
  const goBack = useGoBack('/hub');
  const { artist, user } = useAuth();
  const { isFree, tierLoading } = useTier();
  const { playTrack, replaceQueue, showNotice } = usePlayer();
  // Seeded from storage once, so a dismissal taken on a previous visit is
  // already applied on the first paint rather than flashing the card and
  // then pulling it away.
  const [hiddenNudges, setHiddenNudges] = useState(readHiddenNudges);
  // The settings sheet. See where it renders, near the filter tabs.
  const [showPrefs, setShowPrefs] = useState(false);
  const { unreadCount, markAsRead, markAllRead, clearAll } = useNotifications();
  const [filter,      setFilter]      = useState('all');
  const [expandedIds, setExpandedIds] = useState([]);
  const [replyingTo,  setReplyingTo]  = useState(null);   // notif.id with open reply box
  // Track id whose pill was tapped but is no longer available, so the pill can
  // say so instead of swallowing the tap.
  const [unavailableTrackId, setUnavailableTrackId] = useState(null);
  const [allNotifs,   setAllNotifs]   = useState([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [page,        setPage]        = useState(0);
  const [hasMore,     setHasMore]     = useState(false);
  const PAGE_SIZE = 30;

  const toggleExpand = (id) => setExpandedIds(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  // Fill in the cover art a notification did not store.
  //
  // The playable pill renders `meta.track_artwork`, and only some producers
  // write it: a "new stream" notification carries it, a "liked your track"
  // or a comment one does not. Same pill, same track, artwork on one and a
  // grey music note on the other.
  //
  // Resolved here rather than fixed at each producer, because that would
  // only help notifications sent from now on, every one already in
  // somebody's list would stay blank. One query per page covers both.
  const withTrackArtwork = async (rows) => {
    const needing = rows.filter(n => {
      const m = n.metadata || {};
      return m.track_id && !m.track_artwork;
    });
    if (needing.length === 0) return rows;

    const ids = [...new Set(needing.map(n => n.metadata.track_id))];
    const { data: tracks, error } = await supabase
      .from('tracks')
      .select('id, cover_artwork_url, title')
      .in('id', ids);

    // Read, not swallowed: without artwork the pill still renders with its
    // placeholder, so a failure here is cosmetic, but silent cosmetic bugs
    // are how this one survived in the first place.
    if (error) {
      console.error('[notifications] artwork lookup failed:', error.code, error.message);
      return rows;
    }

    const art = Object.fromEntries((tracks || []).map(t => [t.id, t]));
    return rows.map(n => {
      const m = n.metadata || {};
      const hit = m.track_id && !m.track_artwork ? art[m.track_id] : null;
      if (!hit) return n;
      return {
        ...n,
        metadata: {
          ...m,
          track_artwork: hit.cover_artwork_url || null,
          // A pill needs a title to render at all, so backfill that too
          // where it is missing.
          track_title: m.track_title || hit.title || null,
        },
      };
    });
  };

  // `firstLoadDone` is what stops the list jumping to the top.
  //
  // Every refresh, whether marking one read, a realtime insert or accepting a collab,
  // called fetchAll(0), which set pageLoading, which swapped the entire list
  // for a centred spinner. The document collapsed to one screen, the browser
  // clamped the scroll to zero, and the list came back at the top. With
  // thousands of notifications that is the difference between reading your
  // list and fighting it.
  //
  // The spinner is for the FIRST load, when there is genuinely nothing to
  // look at. After that the list stays mounted and the rows update underneath
  // the reader.
  const firstLoadDone = useRef(false);

  const fetchAll = useCallback(async (pageNum = 0) => {
    if (!user) return;
    if (pageNum === 0 && !firstLoadDone.current) setPageLoading(true);
    try {
      let query = supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .range(pageNum * PAGE_SIZE, (pageNum + 1) * PAGE_SIZE - 1);

      if (artist) {
        query = query.or(`artist_id.eq.${artist.id},user_id.eq.${user.id}`);
      } else {
        query = query.eq('user_id', user.id);
      }

      const { data, error } = await query;
      if (error) {
        if (error.code === '42P01') console.warn('notifications table does not exist yet');
        else console.error('Notifications fetch error:', error);
        setAllNotifs([]);
      } else {
        const incoming = await withTrackArtwork(data || []);
        setAllNotifs(prev => pageNum === 0 ? incoming : [...prev, ...incoming]);
        setHasMore(incoming.length === PAGE_SIZE);
      }
    } catch (err) {
      console.error('Notifications fetch error:', err);
    }
    firstLoadDone.current = true;
    setPageLoading(false);
  }, [artist, user]);

  // ONE FETCH, then keep the list in step by hand.
  //
  // This was `[fetchAll, unreadCount]`, so every time you read a notification
  // the unread count changed and the whole list refetched from page zero. And
  // fetchAll replaces the array on page zero, so three pages of loaded history
  // silently collapsed back to one. Read a notification near the bottom and
  // everything below it disappeared.
  //
  // Depending on unreadCount here was never about freshness. It was a way of
  // saying "something changed", and it answered by throwing the list away.
  useEffect(() => { setPage(0); fetchAll(0); }, [fetchAll]);

  // Marking read is a local edit. The write still goes to the database
  // through markAsRead; this is what the reader sees, immediately, without
  // the row moving or the page below it vanishing.
  const markAllReadLocal = useCallback(() => {
    setAllNotifs(prev => prev.map(n => (n.read ? n : { ...n, read: true })));
  }, []);

  const markReadLocal = useCallback((id) => {
    setAllNotifs(prev => prev.map(n => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  // Dismissing one row.
  //
  // Removed from the list first, then deleted. The other way round means
  // watching a row sit there for the length of a round trip after you have
  // told it to go, which reads as the button not working.
  //
  // A collapsed group dismisses everything it stands for, because that is what
  // the reader thinks they are dismissing.
  const dismissOne = useCallback(async (notif) => {
    const ids = notif._groupRows ? notif._groupRows.map(r => r.id) : [notif.id];
    setAllNotifs(prev => prev.filter(n => !ids.includes(n.id)));
    const { error } = await supabase.from('notifications').delete().in('id', ids);
    if (error) {
      console.error('[notifications] dismiss failed:', error.code, error.message);
      // Put it back rather than leaving the reader believing it is gone. It
      // will reappear on the next load anyway, and a row that returns without
      // explanation is worse than one that never left.
      setAllNotifs(prev => [...notif._groupRows || [notif], ...prev]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
    }
  }, []);

  // Realtime: re-fetch when notifications are inserted OR updated (digest updates)
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('notifications-page')
      .on('postgres_changes', {
        event: '*', // INSERT and UPDATE
        schema: 'public',
        table: 'notifications',
        filter: artist ? `artist_id=eq.${artist.id}` : `user_id=eq.${user.id}`,
      }, (payload) => {
        // Prepend the new row rather than refetching. A refetch here reset
        // pagination and discarded everything the reader had loaded, which on
        // a busy account meant the list rearranged itself while being read.
        if (payload.eventType === 'INSERT' && payload.new) {
          setAllNotifs(prev => (
            prev.some(n => n.id === payload.new.id) ? prev : [payload.new, ...prev]
          ));
          return;
        }
        // An UPDATE is a digest being rewritten in place. Patch that one row.
        if (payload.eventType === 'UPDATE' && payload.new) {
          setAllNotifs(prev => prev.map(n => (n.id === payload.new.id ? { ...n, ...payload.new } : n)));
          return;
        }
        if (payload.eventType === 'DELETE' && payload.old) {
          setAllNotifs(prev => prev.filter(n => n.id !== payload.old.id));
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, artist, fetchAll]);

  const loadMore = () => {
    const next = page + 1;
    setPage(next);
    fetchAll(next);
  };

  const filtered = useMemo(
    () => {
      const list = allNotifs.filter(n => filterMatch(n.type, filter) && !HIDDEN_TYPES.has(n.type));
      if (filter !== 'all') return list;

      // ALL IS A SUMMARY, NOT A FIRE HOSE.
      //
      // Every other tab is a list of one kind of thing. All was a list of
      // everything, which on a busy week is forty rows of four different
      // subjects interleaved, and the only way to find the one that mattered
      // was to read all forty.
      //
      // So All now shows the MOST RECENT of each kind and says how many more
      // there are behind it. Tapping the counter switches to that tab, where
      // the full list already lives. Nothing is hidden, it is one tap further
      // away, and the tap lands somewhere that was built for it.
      //
      // Newest first is preserved: the groups come out in the order their
      // newest member arrived, so the most recent thing that happened is
      // still the first thing you see.
      // ALL IS THE PAGE NOW, NOT A TABLE OF CONTENTS.
      //
      // The rule above was: show the most recent of each kind and a "26 more
      // in Social" pill. On paper that is a tidy summary. In practice it
      // meant twenty unread notifications rendered as TWO cards, both of
      // which mostly said "your news is somewhere else", and you had to pick
      // a tab before you could read anything. A landing page whose whole job
      // is to send you somewhere else is a menu, not a page.
      //
      // So All is the full list, newest first, already grouped by day below.
      // The tabs still narrow it, and the digest strip above the list carries
      // the counts and the one-tap route into each one. Nothing is hidden and
      // nothing needs a tap before it can be read.
      return list;
    },
    [allNotifs, filter]
  );

  // COLLAPSING REPEATS.
  //
  // Twenty people liking one track was twenty rows. For an artist with any
  // traction the list stops being readable at exactly the moment it starts
  // being good news, which is the wrong way round.
  //
  // Only UNREAD rows of the same type and subject collapse, and only while
  // there are three or more. Read rows stay individual because somebody
  // scrolling back through history is looking for one specific thing, and a
  // group is harder to find in than a list. A group of two saves no space and
  // costs a tap.
  const groupKeyOf = (n) => {
    const m = n.metadata || {};
    const subject = m.track_id || m.track_title || m.playlist_id || m.post_id || '';
    return `${n.type}::${subject}`;
  };

  // WHICH LINE TO SHOW, IF ANY.
  //
  // Weekly rotation rather than random, so the card is the same all week. A
  // line that changes on every visit reads as an advert; one that sits still
  // for a week reads as a notice you have not got round to.
  const nudge = useMemo(() => {
    if (tierLoading || !isFree) return null;
    const pool = artist ? ARTIST_NUDGES : FAN_NUDGES;
    const open = pool.filter(n => !hiddenNudges.includes(n.id));
    if (!open.length) return null;
    const week = Math.floor(Date.now() / 604800000);
    return open[week % open.length];
  }, [artist, isFree, tierLoading, hiddenNudges]);

  const dismissNudge = (id) => {
    const next = [...new Set([...hiddenNudges, id])];
    setHiddenNudges(next);
    try { localStorage.setItem(NUDGE_HIDDEN_KEY, JSON.stringify(next)); } catch { /* fine */ }
    tap('nudge_dismissed', { id });
  };

  // Date buckets, built once per change rather than on every render. This was
  // rebuilt inline with a fresh `new Date()` per row, on a component that used
  // to refetch constantly, so it ran far more than anybody intended.
  const grouped = useMemo(() => {
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    const todayStr = today.toDateString();
    const yesterdayStr = yesterday.toDateString();

    const out = {};
    filtered.forEach(n => {
      const d = new Date(n.created_at);
      const ds = d.toDateString();
      const key = ds === todayStr ? 'Today'
                : ds === yesterdayStr ? 'Yesterday'
                : d.toLocaleDateString('en-GB', { month: 'long', day: 'numeric' });
      if (!out[key]) out[key] = [];
      out[key].push(n);
    });

    // Collapse within each day, never across days: "20 people liked this"
    // spanning a week is not one event and should not read as one.
    Object.keys(out).forEach(day => {
      const seen = new Map();
      out[day].forEach(n => {
        if (n.read) return;
        const k = groupKeyOf(n);
        if (!seen.has(k)) seen.set(k, []);
        seen.get(k).push(n);
      });

      const collapsed = new Map();
      seen.forEach((rows, k) => { if (rows.length >= 3) collapsed.set(k, rows); });
      if (collapsed.size === 0) return;

      const used = new Set();
      out[day] = out[day].flatMap(n => {
        if (n.read) return [n];
        const k = groupKeyOf(n);
        const rows = collapsed.get(k);
        if (!rows) return [n];
        if (used.has(k)) return [];
        used.add(k);
        // The newest row carries the group, so the artwork, the link and the
        // copy are all real rather than synthesised.
        return [{ ...rows[0], _groupCount: rows.length, _groupRows: rows }];
      });
    });

    return out;
  }, [filtered]);

  // Types that have inline actions (don't navigate on tap)
  const INLINE_ACTION_TYPES = new Set(['collab_request']);
  // A type in here marks itself read and goes nowhere.
  //
  // weekly_report and monthly_wrapped were in this set AND had navigate()
  // branches further down that could never run, the early return beat them
  // to it. So tapping "Your week: 55 streams" did nothing at all, which
  // reads as a dead app rather than a deliberate choice. Both now fall
  // through to their pages.
  //
  // streak and top_supporter genuinely have nowhere to go: they are about
  // you, not about a track or a person, so they stay read-only.
  //
  // top_supporter is OUT of this set. It has a perfectly good destination,
  // the artist you are a top supporter of, and a branch further down that
  // navigates there, which this early return made unreachable. A dead branch
  // and a dead tap, from one line.
  const READ_ONLY_TYPES = new Set([
    'streak',
    'bug_report',
  ]);

  // Play the track a notification points at, by resolving the LIVE row first.
  //
  // This pill used to play straight from notification metadata:
  //
  //   playTrack({ id: meta.track_id, file_url: meta.file_url, ... })
  //
  // metadata is a snapshot taken when the notification was created. file_url
  // is copied into it, so once a notification existed the track played from
  // that URL forever, including after the artist unpublished it to hide it
  // from fans. The database was never consulted, so RLS never got a say.
  //
  // Going through the tracks table fixes it properly rather than adding a
  // second rule to keep in step: the SELECT policy is is_published = true, so
  // an unpublished track simply is not there for a listener, and the artist
  // still sees their own. The playback gate in PlayerContext then handles the
  // unreleased pre-order case, which it can, because a real row carries
  // is_preorder and release_date and metadata does not.
  //
  // handleClick already did this for 'new_track'. The pill is the path that
  // was missed.
  const playPillTrack = async (meta) => {
    const { data: live, error } = await supabase
      .from('tracks')
      .select('id, title, slug, file_url, cover_artwork_url, duration, artist_id, is_published, is_preorder, release_date, artists!tracks_artist_id_fkey(artist_name, slug)')
      .eq('id', meta.track_id)
      .maybeSingle();

    if (error) {
      console.warn('[notifications] could not resolve track for playback:', error.code, error.message);
      return;
    }
    // Gone, or no longer visible to this listener. Say so rather than doing
    // nothing: a pill that silently ignores a tap reads as a broken app.
    if (!live?.file_url) {
      setUnavailableTrackId(meta.track_id);
      setTimeout(() => setUnavailableTrackId(null), 4000);
      return;
    }

    playTrack({
      ...live,
      artist_name: live.artists?.artist_name || meta.artist_name || '',
      artist_slug: live.artists?.slug || meta.artist_slug || '',
    }, []);
  };

  const handleClick = async (notif) => {
    markAsRead(notif.id);
    markReadLocal(notif.id);
    if (INLINE_ACTION_TYPES.has(notif.type)) return;
    if (READ_ONLY_TYPES.has(notif.type)) return;
    // Same rule as isInert, enforced where the navigation actually happens.
    // Two lists that have to agree is how one of them ends up out of date.
    if (notif.type?.startsWith('milestone_')) return;

    const type = notif.type;
    const meta = notif.metadata || {};

    if (type === 'year_wrapped') { navigate(meta.url || (meta.code ? '/wrapped/' + meta.code : '/wrapped/me')); return; }

    if (type === 'session_live') {
      if (meta.url) { navigate(meta.url); return; }
      if (meta.session_id) { navigate(`/session/${meta.session_id}`); return; }
      if (meta.artist_slug) { navigate(`/artist/${meta.artist_slug}`); return; }
      navigate('/browse');
      return;
    }

    if (type === 'new_stream') {
      // new_stream is sent to the track's artist, take them to their own track
      const streamTrackId = meta.track_id || notif.track_id;
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (streamTrackId) { navigate(`/track/${streamTrackId}`); return; }
      if (artist?.slug) { navigate(`/artist/${artist.slug}`); return; }
      navigate('/browse');
      return;
    }

    if (type === 'track_commented' || type === 'new_comment') {
      const commentTrackId = meta.track_id || notif.track_id;
      if (meta.post_id) { navigate(`/feed?post=${meta.post_id}`); return; }
      // Carry the comment id through, not just the track.
      //
      // Tapping "So-and-so commented on your track" opened the thread at the
      // top and left you to find the comment yourself. On a track with three
      // comments that is fine. On a track with sixty it means the notification
      // told you something happened and then refused to show you what.
      //
      // The id is already on the notification (TrackCommentSheet writes it when
      // it posts), so this is only a matter of passing it along.
      const commentId = meta.comment_id || null;
      if (commentTrackId) {
        navigate(`/?openComments=${commentTrackId}${commentId ? `&comment=${commentId}` : ''}`);
        return;
      }
      if (meta.track_slug) { navigate(`/?openCommentsSlug=${meta.track_slug}`); return; }
      if (meta.artist_slug) { navigate(`/artist/${meta.artist_slug}`); return; }
      navigate('/browse');
      return;
    }

    if ((type === 'new_post' || type === 'mention') && meta.post_id) { navigate(`/feed?post=${meta.post_id}`); return; }
    if (type === 'new_post' && !meta.post_id) { navigate(meta.artist_slug ? `/artist/${meta.artist_slug}` : '/browse'); return; }
    if (meta.post_like && meta.post_id) { navigate(`/feed?post=${meta.post_id}`); return; }
    if (type === 'playlist_add' || meta.playlist_add) {
      if (meta.playlist_id) { navigate(`/library/playlists?playlist=${meta.playlist_id}`); return; }
      navigate('/library/playlists');
      return;
    }

    if (type === 'track_liked') {
      // For story likes, no track involved
      // `/artist/` with an empty slug is a real navigation to a broken route,
      // a blank page, which is worse than staying put.
      if (meta.story_id) {
        const storySlug = notif.from_artist?.slug || meta.from_artist_slug;
        if (storySlug) { navigate(`/artist/${storySlug}`); return; }
        return;
      }
      // Use notification row track_id as fallback (most reliable)
      const likedTrackId = meta.track_id || notif.track_id;
      const likedTrackSlug = meta.track_slug || null;
      if (likedTrackSlug) { navigate(`/track/${likedTrackSlug}`); return; }
      if (likedTrackId) { navigate(`/track/${likedTrackId}`); return; }
      if (meta.artist_slug) { navigate('/artist/' + meta.artist_slug); return; }
      if (artist?.slug) { navigate(`/artist/${artist.slug}`); return; }
      navigate('/hub');
      return;
    }

    if (type === 'new_follower') {
      if (meta.from_artist_slug) { navigate('/artist/' + meta.from_artist_slug); return; }
      if (notif.from_artist?.slug) { navigate('/artist/' + notif.from_artist.slug); return; }
      // A LISTENER followed you, so there is no artist page to open, and
      // there is no public listener page either: UserProfilePage is mounted
      // at /profile/edit, which is the viewer's OWN edit screen.
      //
      // This used to fall through to navigate('/community'), so tapping
      // "someone started following you" threw you into the chat rooms for
      // no reason. Now it does what the read-only types do: the tap marks
      // it read and you stay where you are.
      return;
    }

    // An album opens the album page rather than playing something.
    //
    // A track notification starts the song, because that is the whole of a
    // single and there is nothing else to decide. An album is twelve of
    // them: autoplaying track one would pick for the listener, and the page
    // is where the artwork, the tracklist and the buy button are.
    if (type === 'new_album') {
      const albumId   = meta.album_id;
      const albumSlug = meta.album_slug;
      const artistSlug = meta.artist_slug;
      if (!albumId && !albumSlug) return;
      // Two segments when both parts are known, because an album slug is
      // only unique per artist. The id route is the fallback and always
      // resolves.
      navigate(albumSlug && artistSlug
        ? `/album/${artistSlug}/${albumSlug}`
        : `/album/${albumId}`);
      return;
    }

    if (type === 'new_track') {
      // Resolve track_id from metadata or notification row directly (handles old format)
      const trackId    = meta.track_id    || notif.track_id;
      const trackTitle = meta.track_title || notif.message;
      if (trackId && trackTitle) {
        // Verify track still exists and is published before playing
        const { data: liveTrack } = await supabase
          .from('tracks')
          .select('id, title, file_url, cover_artwork_url, slug, artist_id, is_published, artists!tracks_artist_id_fkey(artist_name, slug)')
          .eq('id', trackId)
          .eq('is_published', true)
          .maybeSingle();

        if (!liveTrack?.file_url) return; // track deleted or unpublished, bail silently

        const seedTrack = {
          id:                liveTrack.id,
          title:             liveTrack.title,
          file_url:          liveTrack.file_url,
          cover_artwork_url: liveTrack.cover_artwork_url || meta.track_artwork || null,
          artist_name:       liveTrack.artists?.artist_name || meta.artist_name || '',
          artist_slug:       liveTrack.artists?.slug || meta.artist_slug || '',
          slug:              liveTrack.slug || meta.track_slug || null,
        };
        // Start playing immediately, then build artist queue in background
        playTrack(seedTrack, [seedTrack]);
        (async () => {
          try {
            const { data: trackRow } = await supabase
              .from('tracks').select('artist_id').eq('id', trackId).maybeSingle();
            if (!trackRow?.artist_id) return;
            const { data: artistTracks } = await supabase
              .from('tracks')
              .select('id, title, file_url, cover_artwork_url, slug, artist_id, artists!tracks_artist_id_fkey(artist_name, slug)')
              .eq('artist_id', trackRow.artist_id)
              .eq('is_published', true)
              .order('engagement_score', { ascending: false })
              .limit(20);
            if (!artistTracks?.length) return;
            const queue = artistTracks.map(t => ({
              ...t,
              artist_name: t.artists?.artist_name || meta.artist_name || '',
              artist_slug: t.artists?.slug || meta.artist_slug || '',
            }));
            const idx = queue.findIndex(t => t.id === trackId);
            if (idx > 0) { queue.splice(idx, 1); queue.unshift(seedTrack); }
            else if (idx === -1) { queue.unshift(seedTrack); }
            if (window.__feelz_replaceQueue) window.__feelz_replaceQueue(queue, 0);
          } catch {}
        })();
        if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
        if (meta.artist_slug) { navigate(`/artist/${meta.artist_slug}`); return; }
        return;
      }
      navigate(meta.artist_slug ? `/artist/${meta.artist_slug}` : '/browse');
      return;
    }

    if (type === 'tier_granted')                         { navigate('/profile'); return; }
    // A receipt opens the thing it is a receipt FOR where there is one, and
    // the library otherwise, a dead-end receipt is barely better than none.
    // `/track/:slug` is resolved by TrackPage, which queried tracks by SLUG and
    // nothing else. A track id is not a slug, so this sent every purchase
    // receipt to a page that found no row and rendered "Track not found" on
    // black, which on a phone reads as a blank page, and is exactly what a
    // buyer saw when she tapped the receipt for a track she had just paid for.
    //
    // Every other branch in this handler already tries meta.track_slug first.
    // This one did not. TrackPage now also falls back to an id, so both halves
    // of the bug are closed; the slug is still preferred because it is the URL
    // a person can read and share.
    if (type === 'purchase') {
      if (meta.album_slug)  { navigate(`/album/${meta.album_slug}`); return; }
      if (meta.album_id)    { navigate(`/album/${meta.album_id}`); return; }
      if (meta.track_slug)  { navigate(`/track/${meta.track_slug}`); return; }
      if (notif.track_id)   { navigate(`/track/${notif.track_id}`); return; }
      navigate('/library/downloads'); return;
    }
    if (type === 'sale')         { navigate('/dashboard?tab=analytics&section=earnings'); return; }
    // The splits ledger. None of these had a branch, so tapping any of them
    // did nothing, and /splits was reachable from exactly one text link on
    // the Payments tab of /profile. A notification that says "confirm when it
    // reaches you" has to lead somewhere a person can do that.
    if (type === 'split_settled' || type === 'split_confirmed' || type === 'split_reminder') {
      navigate('/splits'); return;
    }
    if (type === 'subscription') { navigate(meta.audience === 'artist' ? '/upgrade' : '/listener/upgrade'); return; }
    if (type === 'weekly_report') {
      // weekly-listener-recap.js sends this to LISTENERS, who have no artist
      // dashboard. They were being sent to one anyway.
      navigate(artist ? '/dashboard?tab=analytics&section=stats' : '/listener/stats');
      return;
    }
    if (type === 'monthly_wrapped')                       { navigate('/dashboard?tab=analytics&section=stats'); return; }
    if (type === 'download') {
      const dlTrackId = meta.track_id || notif.track_id;
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (dlTrackId) { navigate(`/track/${dlTrackId}`); return; }
      navigate(artist ? '/dashboard?tab=analytics&section=downloads' : '/library/downloads');
      return;
    }
    // Straight into the room the message was posted in. Chat notifications
    // only exist from fm_chat_notifications.sql onwards: before that, a
    // message in a room notified nobody, and the only way to find out was to
    // open the room and look.
    if (type === 'chat_message') {
      if (meta.room_id) { navigate(`/chat/${meta.room_id}`); return; }
      navigate('/community');
      return;
    }
    if (type === 'tip')                                  { navigate('/dashboard?tab=analytics&section=earnings'); return; }
    if (type === 'payout_pending')                       { navigate('/dashboard?tab=analytics&section=earnings'); return; }
    if (type === 'announcement' || type === 'admin_message') {
      if (meta.action_url) { window.open(meta.action_url, '_blank'); return; }
      if (meta.cta_url) { window.open(meta.cta_url, '_blank'); return; }
      return;
    }
    if (type === 'first_listener') {
      const flTrackId = meta.track_id || notif.track_id;
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (flTrackId) { navigate(`/track/${flTrackId}`); return; }
      // "You are the first person to listen to this track" with no track
      // recorded on the row. Older rows are like this. Sending someone to
      // Browse is worse than doing nothing: it looks like the app lost the
      // song rather than never having stored it.
      if (artist) { navigate('/dashboard?tab=analytics&section=tracks'); return; }
      return;
    }
    if (type?.startsWith('collab_')) {
      const collabTrackId = meta.track_id || notif.track_id;
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (collabTrackId) { navigate(`/track/${collabTrackId}`); return; }
      // A listener got sent to the CHAT ROOM LIST for a collaboration
      // notification. Those two have nothing to do with each other, and
      // landing somewhere unrelated reads as the app losing the thing you
      // tapped. Artists still go to their collabs tab; for anyone else there
      // is no better destination than staying put.
      if (artist) { navigate('/dashboard?tab=collabs'); }
      return;
    }
    if (type?.startsWith('milestone_')) {
      const msTrackId = meta.track_id || notif.track_id;
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (msTrackId) { navigate(`/track/${msTrackId}`); return; }

      // A LISTENER milestone is about the listener, not about a track.
      //
      // "You just listened to 500 tracks!" is written by
      // check_listener_stream_milestones, whose metadata carries
      // listener_streams and milestone_type and no track at all, so it always
      // fell past both lines above and landed on the artist dashboard's
      // analytics, or on Browse. Tapping a message about your own listening and
      // arriving at a stats page for somebody's catalogue is the app losing
      // what you tapped.
      //
      // Their own listening history is a real page and the right one. An
      // artist's milestone about their own catalogue still goes to their stats.
      if (meta.listener_streams != null || meta.listener_likes != null) {
        navigate('/listener/stats');
        return;
      }
      if (artist) { navigate('/dashboard?tab=analytics&section=stats'); }
      return;
    }
    if (type === 'competition_winner' || type === 'competition_result') {
      // A Sessions prize letter carries its own page (the season's winners).
      if (meta.url) { navigate(meta.url); return; }
      if (meta.competition_id) { navigate(`/competition/${meta.competition_id}`); return; }
      navigate('/competitions');
      return;
    }
    if (type === 'engagement') {
      if (meta.url) { navigate(meta.url); return; }
      navigate(artist ? '/hub' : '/browse');
      return;
    }
    if (type === 'top_supporter') {
      if (meta.artist_slug) { navigate(`/artist/${meta.artist_slug}`); return; }
      navigate(artist ? '/dashboard?tab=analytics&section=followers' : '/browse');
      return;
    }
    if (type === 'wheel_challenge') { navigate('/competitions'); return; }
    if (type === 'wheel_winner') {
      if (meta.competition_id) { navigate(`/competition/${meta.competition_id}`); return; }
      navigate('/competitions');
      return;
    }
    if (type === 'tier_upgrade' || type === 'tier_downgrade') { navigate('/listener/upgrade'); return; }

    // ── The ones that fell off the end of this function ────────────────────
    //
    // Every type below is written by live code and had no branch here at all,
    // so tapping one marked it read and did nothing. They were also rendered
    // with the fallback badge, which is "New Stream". A bug report reply
    // arriving labelled New Stream.
    if (type === 'bug_reply') {
      // Straight into the bug room, which is where the reply is.
      if (meta.room_id) { navigate(`/chat/${meta.room_id}`); return; }
      if (meta.report_id) { navigate(`/hub?bug=${meta.report_id}`); return; }
      navigate('/hub');
      return;
    }
    if (type === 'challenge_xp')     { navigate('/competitions'); return; }
    if (type === 'featured_placement') {
      // Take them to the board they are on, not to their own dashboard,
      // the whole reward is being seen next to everyone else.
      navigate('/browse?tab=featured');
      return;
    }
    if (type === 'fan_leaderboard') {
      if (meta.artist_slug) { navigate(`/artist/${meta.artist_slug}/fans`); return; }
      return;
    }
    if (type === 'beat_purchase' || type === 'paid_download') {
      const soldTrackId = meta.track_id || notif.track_id;
      if (artist) { navigate('/dashboard?tab=analytics&section=earnings'); return; }
      if (meta.track_slug) { navigate(`/track/${meta.track_slug}`); return; }
      if (soldTrackId) { navigate(`/track/${soldTrackId}`); return; }
      navigate('/library/downloads');
      return;
    }
    if (type === 'admin_reminder') {
      // Written by paid-collab-reminder.js, which is nagging an artist about
      // an unpaid collaboration.
      if (meta.action_url) { navigate(meta.action_url); return; }
      if (artist) { navigate('/dashboard?tab=collabs'); }
      return;
    }
    if (type === 'artist_thought') { navigate(meta.artist_slug ? `/artist/${meta.artist_slug}` : '/browse'); return; }
  };

  // Unread count badge for filter tabs
  const unreadByFilter = {};
  allNotifs.filter(n => !n.read).forEach(n => {
    FILTERS.forEach(f => {
      if (filterMatch(n.type, f.key)) unreadByFilter[f.key] = (unreadByFilter[f.key] || 0) + 1;
    });
  });

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <p className="text-white/40 text-sm">Sign in to view notifications</p>
      </div>
    );
  }

  return (
    <div className="px-4 pb-32">
      <Helmet>
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/logo192.png" />
        <title>Notifications · Feelz Machine</title>
        <meta name="description" content="Your Feelz Machine notifications, followers, collabs, likes and milestones." />
        <link rel="canonical" href="https://www.feelzmachine.com/notifications" />
      </Helmet>

      {/* Header */}
      <div className="flex items-center justify-between mb-5 sticky top-0 z-20 bg-black/95 backdrop-blur-xl pt-14 md:pt-4 pb-3 -mx-4 px-4 border-b border-white/[0.04]">
        <div className="flex items-center space-x-3">
          <button onClick={() => goBack()}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.1] transition">
            <ChevronLeft className="w-5 h-5 text-white" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-white">Notifications</h1>
            {/* 99+ rather than a number, past the cap. The count is capped in
                useNotifications.js so the badge query stays bounded; saying
                "100 unread" when it is really 500 would be the one place that
                cap became a lie. Every badge in the app already stopped at
                9+, so the exact count this replaced was never once shown. */}
            {unreadCount > 0 && (
              <p className="text-xs text-white/40">
                {unreadCount > 99 ? '99+' : unreadCount} unread
              </p>
            )}
          </div>
        </div>
        {/* Header actions */}
        <div className="flex items-center space-x-1">
          {/* Notification settings. This page is where somebody comes when
              they are thinking about notifications, so it is where the switch
              to change them belongs. Before this there was no switch anywhere
              in the app and the only lever was the browser's block button. */}
          <button onClick={() => setShowPrefs(true)}
            className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition"
            title="Notification settings" aria-label="Notification settings">
            <Settings className="w-4 h-4 text-white/40" />
          </button>
          {/* MARK ALL READ HAD NO EFFECT ON SCREEN. markAllRead writes to the
              database and clears the badge in the context, and that was all.
              allNotifs, the list this page is actually drawing, was never
              told, so every card stayed unread-looking until a refetch
              happened for some other reason. Pressing a button and watching
              nothing change is what makes people press it four more times. */}
          {unreadCount > 0 && (
            <button onClick={async () => { await markAllRead(); markAllReadLocal(); }}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] transition"
              title="Mark all read">
              <CheckCheck className="w-4 h-4 text-white/40" />
            </button>
          )}
          {allNotifs.length > 0 && (
            <button onClick={async () => { await clearAll(); fetchAll(0); }}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-red-500/10 transition"
              title="Clear all">
              <Trash2 className="w-4 h-4 text-white/30 hover:text-red-400" />
            </button>
          )}
        </div>
      </div>

      {/* ── Notification settings ──
          A sheet rather than a route: it is a short list of switches, and
          sending somebody to another page to flip one and then find their way
          back is more navigation than the task deserves. */}
      {showPrefs && (
        <div className="fixed inset-0 z-[600] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setShowPrefs(false)}>
          <div
            className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5"
            style={{ backgroundColor: '#0f0f0f', border: '1px solid rgba(255,255,255,0.08)' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-white/40 uppercase tracking-wider">Settings</span>
              <button onClick={() => setShowPrefs(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-white/[0.08] hover:bg-white/[0.12] transition">
                <X className="w-4 h-4 text-white/60" />
              </button>
            </div>
            <NotificationPreferences user={user} onToast={showNotice} />
          </div>
        </div>
      )}

      {/* Filter tabs with unread badges */}
      <div className="flex space-x-1 bg-white/[0.03] rounded-xl p-1 mb-5 overflow-x-auto no-scrollbar">
        {FILTERS.filter(f => artist || f.key !== 'collabs').map(f => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`relative flex-shrink-0 flex-1 py-2 px-3 rounded-lg text-xs font-medium transition whitespace-nowrap ${
              filter === f.key ? 'bg-white text-black' : 'text-white/40 hover:text-white/60'
            }`}>
            {f.label}
            {unreadByFilter[f.key] > 0 && filter !== f.key && (
              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-purple-500 text-white text-[8px] flex items-center justify-center font-bold">
                {unreadByFilter[f.key] > 9 ? '9+' : unreadByFilter[f.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      {pageLoading ? (
        <div className="flex justify-center py-16">
          <Loader className="w-5 h-5 animate-spin text-white/30" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 px-6">
          <Bell className="w-10 h-10 mx-auto text-white/10 mb-3" />
          <p className="text-white/30 text-sm">
            {filter === 'all' ? 'No notifications yet' : `Nothing in ${filter} yet`}
          </p>
          {/* An empty tab is the moment to say what would put something in it.
              Every tab but All used to stop at "No social notifications",
              which tells somebody the tab works and nothing else. */}
          <p className="text-white/20 text-xs mt-2 max-w-xs mx-auto leading-relaxed">
            {filter === 'all'
              ? (artist
                  ? 'Follows, comments, sales and milestones all land here.'
                  : 'Follow artists to hear when they drop new music.')
              : filter === 'social'
              ? (artist
                  ? 'Follows, comments, messages and posts about you show up here.'
                  : 'Follows, replies and messages show up here.')
              : filter === 'money'
              ? (artist
                  ? 'Tips, sales, downloads and payouts land here as they happen.'
                  : 'Anything you buy or tip shows up here.')
              : filter === 'milestones'
              ? 'Streaks, first listeners and the numbers worth stopping for.'
              : filter === 'collabs'
              ? 'Collaboration invites and remix requests arrive here.'
              : ''}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Only on All. Inside a category the count is the list. */}
          {filter === 'all' && (
            <DigestStrip
              notifs={allNotifs}
              active={filter}
              onPick={(key) => { tap('notif_digest_open', key); setFilter(key); }}
            />
          )}
          {Object.entries(grouped).map(([date, notifs], groupIndex) => (
            <div key={date}>
              <p className="text-[10px] uppercase tracking-wider text-white/20 font-semibold mb-2 px-1">{date}</p>
              <div className="space-y-1">
                {/* Top of the newest day only. Putting it between real
                    notifications is how a nudge becomes an advert. */}
                {groupIndex === 0 && nudge && (
                  <DidYouKnowCard
                    nudge={nudge}
                    onDismiss={() => dismissNudge(nudge.id)}
                    onGo={() => {
                      tap('nudge_opened', { id: nudge.id });
                      navigate(artist ? '/upgrade' : '/listener/upgrade');
                    }}
                  />
                )}
                {notifs.map((notif) => {
                  // An unknown type used to borrow new_stream's icon and
                  // label, so anything not in the map arrived claiming to be a
                  // New Stream. A neutral badge is honest; the type is at
                  // least readable rather than actively wrong.
                  const config = TYPE_CONFIG[notif.type] || {
                    icon: Bell, color: 'text-white/40', bg: 'bg-white/[0.06]', label: 'Update',
                  };
                  const Icon   = config.icon;
                  const meta   = notif.metadata || {};
                  const isRead = notif.read;
                  const isReplyOpen   = replyingTo === notif.id;
                  const isExpandable  = (notif.message?.length > 80);
                  const isExpanded    = expandedIds.includes(notif.id);
                  const hasTrackPill  = !!meta.track_title && !!meta.track_id;
                  // ALBUMS HAD NO ARTWORK AND NOTHING TO TAP.
                  //
                  // The pill below only ever fired on track_title + track_id,
                  // so "X released a new album" arrived as a line of text with
                  // no cover and no way in, while a single got a cover and a
                  // play button. An album release is the bigger event of the
                  // two and it was the one that looked like nothing.
                  //
                  // The artwork key is read loosely on purpose: these rows are
                  // written by several different senders and they do not all
                  // agree on the name. A missing key falls through to the note
                  // icon rather than an empty frame.
                  const albumId       = meta.album_id || meta.albumId || null;
                  const albumTitle    = meta.album_title || meta.albumTitle || null;
                  const albumArt      = meta.album_artwork || meta.album_cover
                                     || meta.album_cover_url || meta.cover_artwork_url || null;
                  const hasAlbumPill  = !hasTrackPill && !!albumId && !!albumTitle;
                  const hasActionUrl  = !!meta.action_url || !!meta.cta_url || !!meta.url || !!meta.link_url;
                  // Orphaned stream notification, has no track data
                  const isOrphanStream = notif.type === 'new_stream' && !meta.track_title;
                  const isCollabReq   = notif.type === 'collab_request';
                  // Only while it is still unconfirmed. split_confirm_received
                  // writes split_confirmed to the owner, not back to here, so
                  // the row itself is what says whether this is still open.
                  const isSplitToConfirm = notif.type === 'split_settled';
                  const isEngagement  = notif.type === 'engagement' || notif.type === 'announcement' || notif.type === 'admin_message';
                  const isNewFollower = notif.type === 'new_follower';
                  const isComment     = notif.type === 'track_commented' || notif.type === 'new_comment';
                  const canReply      = isComment && (meta.post_id || meta.track_id);
                  const actionUrl     = meta.action_url || meta.cta_url || meta.url || meta.link_url || null;
                  const actionLabel   = meta.cta_label || meta.action_label || meta.link_label || (meta.feature_education ? 'Open Feature' : 'Learn more');

                  // Skip orphaned stream notifications (no track data - old DB trigger leftovers)
                  if (isOrphanStream) return null;

                  // Monthly wrapped gets its own card
                  if (notif.type === 'monthly_wrapped') {
                    return (
                      <div key={notif.id} onClick={() => { if (!notif.read) { markAsRead(notif.id); markReadLocal(notif.id); } }}>
                        <WrappedCard notification={notif} compact />
                      </div>
                    );
                  }

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleClick(notif)}
                      style={{ background: cardTone(notif.type, isRead), borderLeft: cardRail(notif.type, isRead) }}
                      className={`group relative w-full flex items-start space-x-3 px-4 py-3.5 rounded-xl transition-all text-left border ${
                        isInert(notif) ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        !isRead
                          ? 'border-white/[0.09] hover:border-white/[0.16]'
                          : 'border-white/[0.04] hover:border-white/[0.09]'
                      }`}
                    >
                      {/* Avatar / Icon */}
                      {meta.from_artist_image ? (
                        <div className="relative flex-shrink-0">
                          <img src={coverUrl(meta.from_artist_image, 120)} alt=""
                            className="w-11 h-11 rounded-full object-cover" />
                          <div className={`absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full ${config.bg} flex items-center justify-center border-2 border-black`}>
                            <Icon className={`w-2.5 h-2.5 ${config.color}`} />
                          </div>
                        </div>
                      ) : (
                        <div className={`w-11 h-11 rounded-full ${config.bg} flex items-center justify-center flex-shrink-0`}>
                          <Icon className={`w-5 h-5 ${config.color}`} />
                        </div>
                      )}

                      {/* Body */}
                      <div className="flex-1 min-w-0">

                        {/* Title */}
                        {/* pr-4 only when unread, because that is the only
                            time the dot is in the top right corner for a long
                            title to run underneath. */}
                        <p className={`text-[15px] leading-snug font-semibold ${!isRead ? 'text-white pr-4' : 'text-white/60'}`}>
                          {notif.title}
                        </p>
                        {/* What a collapsed group stands for. Without this the
                            reader sees one like and has no idea nineteen more
                            are behind it. */}
                        {notif._groupCount > 1 && (
                          <p className="text-[11px] font-semibold text-white/40 mt-0.5">
                            and {notif._groupCount - 1} more like this
                          </p>
                        )}

                        {/* Message */}
                        {notif.message && (
                          <div className="mt-0.5">
                            <p className={`text-sm text-white/45 leading-relaxed ${isExpanded ? 'whitespace-pre-line' : 'line-clamp-2'}`}>
                              {notif.message}
                            </p>
                            {isExpandable && (
                              <button
                                onClick={e => { e.stopPropagation(); toggleExpand(notif.id); }}
                                className="flex items-center space-x-0.5 text-[10px] text-white/20 hover:text-white/40 mt-0.5 transition"
                              >
                                {/* "Show more", not "Read more". The CTA pill
                                    directly below takes its label from the
                                    notification's own metadata, and the live
                                    lyrics announcement sets that label to
                                    "Read more", so the row carried two
                                    controls with identical words doing
                                    different things: one unfolds the text,
                                    one leaves the page. Seen on the live site,
                                    not guessed at. */}
                                <span>{isExpanded ? 'Show less' : 'Show more'}</span>
                                <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                              </button>
                            )}
                          </div>
                        )}

                        {/* YouTube embed for announcements */}
                        {notif.type === 'announcement' && meta.youtube_id && (
                          <div className="mt-3 rounded-xl overflow-hidden bg-black"
                            style={{ aspectRatio: meta.is_short ? '9/16' : '16/9', maxHeight: meta.is_short ? 360 : 220 }}>
                            <iframe
                              src={`https://www.youtube.com/embed/${meta.youtube_id}`}
                              className="w-full h-full"
                              allowFullScreen title="Video"
                              onClick={e => e.stopPropagation()}
                            />
                          </div>
                        )}

                        {/* THE REST OF THIS GROUP, one tap away.
                            Only on the All tab, where the row stands in for
                            several. The tab it points at was built to show
                            them, so this does not need its own list. */}
                        {notif._moreInGroup > 0 && (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              tap('notif_group_open', notif._group);
                              setFilter(notif._group);
                            }}
                            className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-[11px] font-semibold text-white/60 hover:text-white transition"
                          >
                            <span>
                              {notif._moreInGroup} more in{' '}
                              {(FILTERS.find(f => f.key === notif._group)?.label || notif._group)}
                            </span>
                            <ChevronDown className="w-3 h-3 -rotate-90" />
                          </button>
                        )}

                        {/* Album pill. Opens the album; it is a record, not
                            one song, so tapping it should show you the record. */}
                        {hasAlbumPill && (
                          <div
                            className="flex items-center space-x-2 mt-2 p-2.5 bg-white/[0.04] rounded-xl border border-white/[0.06] cursor-pointer hover:bg-white/[0.07] transition active:scale-[0.98]"
                            onClick={e => {
                              e.stopPropagation();
                              markAsRead(notif.id); markReadLocal(notif.id);
                              navigate(`/album/${meta.album_slug || albumId}`);
                            }}
                          >
                            {albumArt
                              ? <img src={coverUrl(albumArt, 120)} alt="" className="w-9 h-9 rounded-lg object-cover flex-shrink-0" />
                              : <div className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                                  <Music className="w-4 h-4 text-white/30" />
                                </div>}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">{albumTitle}</p>
                              <p className="text-[10px] text-white/40 truncate">
                                {meta.album_artist || meta.artist_name || 'Album'}
                              </p>
                            </div>
                            <ChevronDown className="w-4 h-4 text-white/30 flex-shrink-0 -rotate-90" />
                          </div>
                        )}

                        {/* Playable track pill */}
                        {hasTrackPill && (
                          <div
                            className="flex items-center space-x-2 mt-2 p-2.5 bg-white/[0.04] rounded-xl border border-white/[0.06] cursor-pointer hover:bg-white/[0.07] transition active:scale-[0.98]"
                            onClick={e => {
                              e.stopPropagation();
                              if (meta.track_id) playPillTrack(meta);
                            }}
                          >
                            {meta.track_artwork
                              ? <img src={meta.track_artwork} alt="" className="w-9 h-9 rounded-lg object-cover flex-shrink-0" />
                              : <div className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                                  <Music className="w-4 h-4 text-white/30" />
                                </div>}
                            <div className="flex-1 min-w-0">
                              <p className="text-xs text-white/80 font-semibold truncate">{meta.track_title}</p>
                              {unavailableTrackId === meta.track_id
                                ? <p className="text-[11px] text-amber-400/80 truncate">No longer available</p>
                                : meta.artist_name && <p className="text-[11px] text-white/30 truncate">{meta.artist_name}</p>}
                            </div>
                            <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0">
                              <Play className="w-3.5 h-3.5 text-white/60 ml-0.5" />
                            </div>
                          </div>
                        )}

                        {/* Download what you just bought */}
                        {notif.type === 'purchase' && notif.track_id && !meta.album_id && (
                          <PurchaseDownloadButton
                            trackId={notif.track_id}
                            title={(notif.title || '').replace(/^You bought "(.*)"$/, '$1') || 'track'}
                          />
                        )}

                        {/* Follow back button */}
                        {isNewFollower && meta.from_artist_id && (
                          <FollowBackButton artistId={meta.from_artist_id} />
                        )}

                        {/* Collab accept/decline */}
                        {isCollabReq && (
                          <CollabActions notif={notif} onActioned={() => fetchAll(0)} />
                        )}

                        {/* "I received this" on a share the owner marked paid */}
                        {isSplitToConfirm && (
                          <SplitConfirmAction notif={notif} onActioned={() => fetchAll(0)} />
                        )}

                        {actionUrl && !isCollabReq && (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              if (actionUrl.startsWith('http')) window.open(actionUrl, '_blank');
                              else navigate(actionUrl);
                            }}
                            className="mt-2 flex items-center space-x-1 text-xs font-semibold px-3 py-1.5 rounded-lg transition"
                            style={{ background: 'rgba(167,139,250,0.12)', border: '1px solid rgba(167,139,250,0.2)', color: '#c4b5fd' }}
                          >
                            <span>{actionLabel}</span>
                          </button>
                        )}

                        {/* Quick reply for comments */}
                        {canReply && (
                          <div className="mt-2">
                            {!isReplyOpen ? (
                              <button
                                onClick={e => { e.stopPropagation(); setReplyingTo(notif.id); }}
                                className="flex items-center space-x-1.5 px-3 py-1.5 bg-purple-500/10 border border-purple-500/20 rounded-xl text-xs text-purple-400 font-medium transition hover:bg-purple-500/15 active:scale-95"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Reply</span>
                              </button>
                            ) : (
                              <QuickReply
                                postId={meta.post_id}
                                trackId={meta.track_id}
                                parentCommentId={meta.comment_id || null}
                                replyType={meta.track_id ? 'track' : 'post'}
                                onSent={() => setReplyingTo(null)}
                              />
                            )}
                          </div>
                        )}

                        {/* Meta row: type badge, timestamp, dismiss.
                            DISMISS LIVES HERE, IN THE FLOW, NOT IN A CORNER.
                            The blue dot owns the top right corner, so an
                            absolutely positioned X there would sit on top of
                            it. Floating the X anywhere else over the card is
                            worse: this body also renders accept and decline
                            buttons, a download button and a reply box, and an
                            overlay has no way of knowing what is underneath
                            it. In the meta row it cannot overlap anything,
                            because the layout is doing the placing rather than
                            me guessing coordinates.
                            ml-auto pushes it to the right edge, so it still
                            reads as the row's own control rather than another
                            action on the notification.
                            gap-2 rather than space-x-2, and this is not a
                            style preference. space-x-2 compiles to a
                            margin-left on every child after the first, at a
                            higher specificity than ml-auto, so ml-auto lost
                            and the button rendered tight against the
                            timestamp in the middle of the row. Measured, not
                            assumed. */}
                        <div className="flex items-center gap-2 mt-2">
                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${config.bg} ${config.color}`}>
                            {config.label}
                          </span>
                          <span className="text-[11px] text-white/25">{formatDate(notif.created_at)}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); dismissOne(notif); }}
                            aria-label={notif._groupRows ? `Dismiss these ${notif._groupRows.length}` : 'Dismiss'}
                            title="Dismiss"
                            className="ml-auto flex-shrink-0 w-7 h-7 -my-1 rounded-lg flex items-center justify-center
                                       text-white/30 hover:text-white/80 hover:bg-white/[0.08] transition"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* UNREAD DOT.
                          Back where it was. The edge bar I had put on the left
                          is gone with it: one state deserves one marker, and
                          this is the one people already know from the rest of
                          the app. */}
                      {!isRead && (
                        <span
                          className="absolute right-3 top-4 w-2 h-2 rounded-full bg-blue-400 flex-shrink-0"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Load more */}
          {hasMore && (
            <button
              onClick={loadMore}
              className="w-full py-3 text-sm text-white/30 hover:text-white/50 transition flex items-center justify-center space-x-2"
            >
              <ChevronDown className="w-4 h-4" />
              <span>Load older notifications</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
