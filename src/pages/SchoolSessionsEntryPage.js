// src/pages/SchoolSessionsEntryPage.js
// /sessions/entry/:id (and the /schoolsessions/entry/:id alias)
//
// One entry, on its own page, so an entrant has something to send people.
//
//
// WHY THIS EXISTS SEPARATELY FROM THE VOTE PAGE
//
// The vote page is a list you scroll. That is the wrong thing to paste into a
// TikTok bio: the person arrives, sees nine entries and has to find yours.
// This is the page for "vote for me": one name, one song, one button.
//
//
// IT WORKS BEFORE VOTING OPENS, ON PURPOSE
//
// Entries close on 30 November and voting runs after that, so for most of the
// competition a shared link is pointing at something nobody can vote on yet.
// That is fine and it is the point: the page still plays the song, still
// names the entrant, and says when the button comes alive. A link that works
// the day you record is worth far more than one that only exists in December,
// because the sharing happens while the excitement is there.
//
//
// WHO CAN SEE IT VERSUS WHO CAN VOTE
//
// Sessions is gated to South Africa. That gate stays on the VOTE, because
// R10,000 and open worldwide voting do not belong in the same sentence. It is
// deliberately NOT on the page: an entrant with family abroad should be able
// to send them the song, and a share that opens on "not available in your
// country" is a share nobody makes twice.

import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader, Play, Pause, Check, ThumbsUp, Trophy, Share2, Lock, ArrowLeft } from 'lucide-react';
import { supabase } from '../supabaseClient';
import TikTokEmbed from '../components/TikTokEmbed';
import { screen } from '../utils/track';
import { useAuth } from '../contexts/AuthContext';
import { usePlayer } from '../contexts/PlayerContext';
import useSchoolSessions from '../hooks/useSchoolSessions';

const BASE_URL = 'https://www.feelzmachine.com';

function phaseFromDates(comp) {
  if (!comp) return 'unknown';
  const now = Date.now();
  const opens  = comp.voting_open_at  ? new Date(comp.voting_open_at).getTime()  : null;
  const closes = comp.voting_close_at ? new Date(comp.voting_close_at).getTime() : null;
  if (closes && now > closes) return 'closed';
  if (opens  && now < opens)  return 'not_open';
  return 'open';
}

const longDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' }) : 'soon';

export default function SchoolSessionsEntryPage() {
  React.useEffect(() => screen('sessions_entry'), []);

  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromVote = location.state?.from === 'vote';
  const { user } = useAuth();
  const gate = useSchoolSessions();
  const { playTrack, currentTrack, isPlaying } = usePlayer();

  const [entry, setEntry]       = useState(null);
  const [comp, setComp]         = useState(null);
  const [votes, setVotes]       = useState(0);
  // every entry this person has voted for (judges and admins get 3), and how many votes they get
  const [myVotes, setMyVotes] = useState({ allowance: 1, entries: [] });
  const [loading, setLoading]   = useState(true);
  const [voting, setVoting]     = useState(false);
  const [copied, setCopied]     = useState(false);
  const [error, setError]       = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);

    // The artists embed is named. There is more than one foreign key between
    // these tables and an unnamed embed answers 300 the day a second one is
    // added, which has taken parts of this site down before.
    const { data: e, error: entryErr } = await supabase
      .from('school_sessions_entries')
      .select(`
        id, competition_id, entrant_full_name, is_group, entrant_tiktok_handle,
        tiktok_video_url, tiktok_video_id,
        is_finalist, is_winner, created_at,
        song:school_sessions_shortlist_songs(title),
        track:tracks(id, title, slug, cover_artwork_url, file_url, duration, artist_id,
                     artists!tracks_artist_id_fkey(artist_name, slug)),
        members:school_sessions_entry_members(member_name)
      `)
      .eq('id', id)
      .maybeSingle();

    if (entryErr) console.error('[sessions entry] load failed:', entryErr.code, entryErr.message);
    if (!e) { setEntry(null); setLoading(false); return; }
    setEntry(e);

    // Fetched by id rather than taken from the gate config, so the dates are
    // right even for a visitor the gate turns away.
    if (e.competition_id) {
      const { data: c } = await supabase
        .from('competitions')
        .select('id, title, voting_open_at, voting_close_at')
        .eq('id', e.competition_id)
        .maybeSingle();
      setComp(c || null);

      const { data: counts } = await supabase.rpc('get_school_sessions_vote_counts', {
        p_competition_id: e.competition_id,
      });
      const mine = (counts || []).find(c2 => c2.entry_id === e.id);
      setVotes(mine ? Number(mine.votes) : 0);

      if (user) {
        const { data: v } = await supabase.rpc('sessions_my_votes', { p_competition_id: e.competition_id });
        if (v) setMyVotes(v);
      }
    }

    setLoading(false);
  }, [id, user]);

  useEffect(() => { load(); }, [load]);

  const shareUrl = `${BASE_URL}/sessions/entry/${id}`;
  const phase = phaseFromDates(comp);
  const track = entry?.track;
  const isThis = track && currentTrack?.id === track.id;
  const votedForThis = !!entry && (myVotes.entries || []).includes(entry.id);
  const votesLeft = Math.max(0, (myVotes.allowance || 1) - (myVotes.entries || []).length);
  const votedElsewhere = !!entry && !votedForThis && votesLeft === 0;

  const play = () => {
    if (!track?.id) return;
    window.__feelz_play_source = 'school_sessions';
    window.__feelz_play_source_at = Date.now();
    playTrack({
      ...track,
      artist_name: track.artists?.artist_name || entry.entrant_full_name,
      artist_slug: track.artists?.slug || null,
    }, [track]);
  };

  const share = async () => {
    const title = `${entry?.entrant_full_name} on Feelz Machine Sessions`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url: shareUrl });
        return;
      }
    } catch { /* the sheet was dismissed, fall through to copying */ }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy. The link is in your address bar.');
    }
  };

  const castVote = async () => {
    if (!user) { navigate(`/login?redirect=${encodeURIComponent(`/sessions/entry/${id}`)}`); return; }
    setVoting(true);
    setError('');
    const { data, error: voteErr } = await supabase.rpc('sessions_cast_vote', { p_entry_id: entry.id });
    if (voteErr) setError(voteErr.message || 'Could not cast your vote. Try again in a moment.');
    else { setMyVotes(data); setVotes(v => v + 1); }
    setVoting(false);
  };

  // a wrong tap is never permanent while voting is open
  const takeBack = async () => {
    setVoting(true);
    setError('');
    const { data, error: backErr } = await supabase.rpc('sessions_take_back_vote', { p_entry_id: entry.id });
    if (backErr) setError(backErr.message || 'Could not take that vote back.');
    else { setMyVotes(data); setVotes(v => Math.max(0, v - 1)); }
    setVoting(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader className="w-5 h-5 text-white/30 animate-spin" />
      </div>
    );
  }

  if (!entry) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center px-6 text-center space-y-3">
        <h1 className="text-lg font-bold text-white">That entry is not here</h1>
        <p className="text-sm text-white/40 max-w-xs">
          It may have been withdrawn, or the link was copied short.
        </p>
        <Link to="/sessions" className="text-sm text-lime-400">Back to Sessions</Link>
      </div>
    );
  }

  const who = entry.entrant_full_name
    + (entry.is_group && entry.members?.length ? ` + ${entry.members.length} more` : '');
  const cardTitle = `Vote for ${entry.entrant_full_name} · Feelz Machine Sessions`;
  const cardDesc = entry.song?.title
    ? `${who} on "${entry.song.title}". ${phase === 'open' ? 'Vote now.' : `Voting opens ${longDate(comp?.voting_open_at)}.`}`
    : `${who} in Feelz Machine Sessions.`;

  return (
    <div className="min-h-screen bg-black text-white">
      <Helmet>
        <title>{cardTitle}</title>
        <meta name="description" content={cardDesc} />
        <link rel="canonical" href={shareUrl} />
      </Helmet>

      {/* SIDE BY SIDE ON A DESKTOP, UNCHANGED ON A PHONE.
          Same reasoning as the Sessions page: stacked, the vote and the share
          button sit below the fold on the one page whose entire job is to get
          somebody to vote and to share. On lg the performance is on the left
          and everything you can DO is on the right, so nothing that matters
          needs scrolling to. Below lg it is one column in the order it
          already had. */}
      <div className="px-6 pt-14 pb-28 max-w-xl lg:max-w-5xl mx-auto">
      <div className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
      <div className="space-y-6 lg:col-span-7">
        {/* Back goes where they came from. Opened from the voting list, it
            returns to that list where they left it; while voting is open,
            anyone else (a shared link) is sent to all the entries too. */}
        {fromVote ? (
          <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70">
            <ArrowLeft className="w-3.5 h-3.5" /> All entries
          </button>
        ) : (
          <Link to={phase === 'open' ? '/sessions/vote' : '/sessions'} className="inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70">
            <ArrowLeft className="w-3.5 h-3.5" /> {phase === 'open' ? 'All entries' : 'Sessions'}
          </Link>
        )}

        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg border border-lime-400 flex items-center justify-center text-lime-400 font-bold text-xs">FM</div>
          <div>
            <p className="font-bold text-sm leading-none">FEELZ MACHINE</p>
            <p className="text-[10px] text-white/30 tracking-wider mt-0.5">SESSIONS</p>
          </div>
        </div>

        {/* The entry itself */}
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] overflow-hidden">
          {track?.cover_artwork_url && (
            <img src={track.cover_artwork_url} alt="" className="w-full aspect-square object-cover" />
          )}

          <div className="p-5 space-y-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {entry.is_winner && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-lime-400 bg-lime-400/10 px-1.5 py-0.5 rounded">
                  <Trophy className="w-3 h-3" /> WINNER
                </span>
              )}
              {entry.is_finalist && !entry.is_winner && (
                <span className="text-[10px] font-bold text-lime-400 bg-lime-400/10 px-1.5 py-0.5 rounded">FINALIST</span>
              )}
            </div>

            <div>
              <h1 className="text-2xl font-bold leading-tight">{who}</h1>
              {entry.song?.title && (
                <p className="text-sm text-white/50 mt-1">
                  Their verses on <span className="text-white/80">{entry.song.title}</span>
                </p>
              )}
            </div>

            {track && (
              <button onClick={play}
                className="w-full flex items-center gap-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.08] transition px-4 py-3 text-left">
                <span className="w-10 h-10 rounded-full bg-lime-400 text-black flex items-center justify-center flex-shrink-0">
                  {isThis && isPlaying
                    ? <Pause className="w-4 h-4" fill="currentColor" />
                    : <Play className="w-4 h-4 ml-0.5" fill="currentColor" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold truncate">{track.title}</span>
                  <span className="block text-xs text-white/40">
                    {isThis && isPlaying ? 'Playing' : 'Listen to the entry'}
                  </span>
                </span>
              </button>
            )}

            {/* THEIR PERFORMANCE, ON THE PAGE.
                The link was already on every entry because the form demands
                one, and this is the page people share, so this is where it is
                worth watching. Nothing loads until it is tapped. */}
            {entry.tiktok_video_url && (
              <TikTokEmbed
                url={entry.tiktok_video_url}
                videoId={entry.tiktok_video_id}
                title={`${entry.entrant_full_name} on TikTok`}
              />
            )}

            {entry.entrant_tiktok_handle && (
              <a href={`https://tiktok.com/@${entry.entrant_tiktok_handle}`}
                target="_blank" rel="noopener noreferrer"
                className="inline-block text-[11px] text-lime-400/70 hover:text-lime-300">
                @{entry.entrant_tiktok_handle} on TikTok
              </a>
            )}
          </div>
        </div>

      </div>

      {/* ── Right column: the things you can do ─────────────────────────── */}
      <div className="space-y-6 lg:col-span-5">

        {/* The vote */}
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5 space-y-3">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-semibold">People&rsquo;s Choice</p>
            <p className="text-xs text-white/40">{votes} vote{votes === 1 ? '' : 's'}</p>
          </div>

          {phase === 'not_open' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
              <Lock className="w-4 h-4 text-white/30 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-white/50">
                Voting opens <span className="text-white">{longDate(comp?.voting_open_at)}</span>.
                Send this link to anyone who will vote for {entry.entrant_full_name.split(' ')[0]} then.
              </p>
            </div>
          )}

          {phase === 'closed' && (
            <p className="text-sm text-white/50">Voting has closed. Final count above.</p>
          )}

          {phase === 'open' && !gate.loading && !gate.allowed && (
            <p className="text-sm text-white/50">
              Voting is open to South Africa only. You can still listen and share.
            </p>
          )}

          {phase === 'open' && gate.allowed && (
            votedForThis ? (
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-1.5 text-sm text-lime-400 font-semibold">
                  <Check className="w-4 h-4" /> You voted for this entry
                </p>
                <button onClick={takeBack} disabled={voting}
                  className="px-3 py-2 rounded-lg border border-white/15 text-xs font-semibold text-white/70 disabled:opacity-50">
                  Take back
                </button>
              </div>
            ) : votedElsewhere ? (
              <p className="text-sm text-white/40">
                Your vote is already in. Take it back on the{' '}
                <Link to="/sessions/vote" className="text-lime-400">vote page</Link> to vote for this entry instead.
              </p>
            ) : (
              <button onClick={castVote} disabled={voting}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-lime-400 text-black text-sm font-bold disabled:opacity-50">
                {voting ? <Loader className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
                {user ? `Vote for ${entry.entrant_full_name.split(' ')[0]}` : 'Sign in to vote'}
              </button>
            )
          )}

          <p className="text-[11px] text-white/25">
            One vote per person (judges get 3), and you can take it back while voting is open. The top 20 go through to the judges.
          </p>

          {error && <p className="text-xs text-red-400">{error}</p>}
        </div>

        <button onClick={share}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] transition text-sm font-semibold">
          {copied ? <Check className="w-4 h-4 text-lime-400" /> : <Share2 className="w-4 h-4" />}
          {copied ? 'Link copied' : 'Share this entry'}
        </button>

        <p className="text-center text-xs text-white/25">
          <Link to="/sessions/vote" className="hover:text-white/50">See every entry</Link>
        </p>
      </div>

      </div>
      </div>
    </div>
  );
}
