/**
 * ForYouPage.js
 *
 * TikTok-style vertical swipe feed.
 * Each card is fullscreen. Swipe up = next, swipe down = previous.
 * Tracks with youtube_url show the YouTube video instead of the vinyl.
 * Tracks without show the spinning VinylRecord exactly as in the full player.
 *
 * Right side action bar: Like · Comment · Add to Playlist · Follow · Share
 * Bottom: track title, artist name, genre pill, reason tag
 */

import { coverUrl } from '../utils/coverUrl';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { screen } from '../utils/track';
import { makeSessionsCoverTest } from '../utils/sessionsCovers';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import ReactPlayer from 'react-player';
import { supabase } from '../supabaseClient';
import { TRACK_COLUMNS } from '../constants/trackColumns';
import VerifiedBadge from '../components/VerifiedBadge';
import { visibleNow } from '../utils/stories';
import { resolveStreamSrc, resolveVideoSrc, warmStreamUrls } from '../utils/streamUrl';
import { parseLyrics, activeLineIndex, wordProgress, lyricTheme } from '../utils/lyrics';
import { sendNotification } from '../utils/notify';
import TrackCommentSheet from '../components/TrackCommentSheet';
import { useAuth } from '../contexts/AuthContext';
import { usePlayer } from '../contexts/PlayerContext';
import VinylRecord from '../components/VinylRecord';
import HomeAsideCard from '../components/HomeAsideCard';
import { WrappedPill } from '../components/WrappedRail';
import FeedTransportBar from '../components/FeedTransportBar';
import PreorderTag from '../components/PreorderTag';

import { ArtistStoryView, storyAvatarSrc, storyAvatarClass } from '../components/ArtistStories';
import ShareCard from '../components/ShareCard';
import { askNotificationPermission } from '../utils/askNotificationPermission';
import spreadByArtist from '../utils/spreadByArtist';
import {
  Heart, MessageCircle, ListMusic, UserCheck,
  Share2, Loader, X, Send, ChevronUp,
  Sparkles, Volume2, VolumeX, Info, EyeOff,
  Film, Disc3,
} from 'lucide-react';

// True when this page is running inside the phone on the sign-in page.
const IN_PHONE_PREVIEW = typeof window !== 'undefined' && (
  (() => { try { return window.self !== window.top; } catch { return true; } })()
  || new URLSearchParams(window.location.search).get('preview') === 'phone'
);

// Search engines and link previews must still see the feed at "/".
const IS_BOT = typeof navigator !== 'undefined' && /bot|crawl|spider|slurp|facebookexternalhit|lighthouse|headless|preview/i.test(navigator.userAgent || '');

// spreadByArtist moved to src/utils/spreadByArtist.js, imported at the top of
// this file. It was needed on the Library rails too and a second copy would
// have drifted from this one. Behaviour is unchanged.

// Every listener_feedback write in this file was fire-and-forget: no await, no
// .then, no error read. So the 400 they have all been returning was invisible,
// and Hide *looked* like it worked, the card slid away, the row was never
// written, and the track came back next session. Same for the skip and
// deep-listen signals the recommender is supposed to be learning from.
//
// One reporter rather than four, so a new call site cannot quietly be added
// without error handling.
function reportFeedbackWrite(label, promise) {
  Promise.resolve(promise)
    .then(({ error }) => {
      if (error) {
        console.error(
          `[ForYou] listener_feedback ${label} failed:`,
          error.code, error.message, error.details || '', error.hint || ''
        );
      }
    })
    .catch(err => console.error(`[ForYou] listener_feedback ${label} threw:`, err));
}

const SWIPE_THRESHOLD = 60;
const PRELOAD_AHEAD   = 2;
const PAGE_SIZE       = 20;
// How many curated picks lead the first page for a listener who already has
// recommendations. Small enough that their own feed still starts near the top,
// big enough that the list in /admin/cold-start is actually seen.
const LEAD_PICKS      = 4;

// ── Comment sheet ─────────────────────────────────────────────────────────────

// ── Keyboard-aware bottom offset ─────────────────────────────────────────────
// Works on both iOS (visual viewport) and Android (resize event)
function useKeyboardOffset() {
  const [offset, setOffset] = React.useState(0);
  React.useEffect(() => {
    if (!window.visualViewport) return;
    const update = () => {
      const keyboardHeight = window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop;
      setOffset(Math.max(0, keyboardHeight));
    };
    window.visualViewport.addEventListener('resize', update);
    window.visualViewport.addEventListener('scroll', update);
    return () => {
      window.visualViewport.removeEventListener('resize', update);
      window.visualViewport.removeEventListener('scroll', update);
    };
  }, []);
  return offset;
}

// ── Playlist sheet ────────────────────────────────────────────────────────────
function PlaylistSheet({ track, user, onClose, navigate }) {
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [added, setAdded]         = useState(new Set());

  useEffect(() => {
    if (!user) return;
    supabase.from('playlists').select('id, name').eq('user_id', user.id).order('name')
      .then(({ data }) => { setPlaylists(data || []); setLoading(false); });
  }, [user]);

  const add = async (playlistId) => {
    const { data: existing } = await supabase.from('playlist_tracks').select('id')
      .eq('playlist_id', playlistId).eq('track_id', track.id).maybeSingle();
    if (!existing) {
      const { data: last } = await supabase.from('playlist_tracks').select('position')
        .eq('playlist_id', playlistId).order('position', { ascending: false }).limit(1).maybeSingle();
      await supabase.from('playlist_tracks').insert({
        playlist_id: playlistId, track_id: track.id, position: (last?.position ?? -1) + 1,
      });
    }
    setAdded(prev => new Set([...prev, playlistId]));
  };

  return (
    <div className="flex flex-col w-full" style={{ maxHeight: '60vh' }}
      onClick={e => e.stopPropagation()}>
      <div className="flex justify-between items-center px-5 py-4 border-b border-white/[0.06] flex-shrink-0">
        <p className="text-sm font-bold text-white">Add to Playlist</p>
        <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full bg-white/[0.06]">
          <X className="w-3.5 h-3.5 text-white/60" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex justify-center py-8"><Loader className="w-5 h-5 animate-spin text-white/20" /></div>
        ) : playlists.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm text-white/30">No playlists yet</p>
            <button onClick={() => { onClose(); navigate('/library/playlists'); }}
              className="text-xs text-purple-400 hover:text-purple-300 transition">Create one →</button>
          </div>
        ) : playlists.map(pl => (
          <button key={pl.id} onClick={() => add(pl.id)}
            className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/[0.04] transition border-b border-white/[0.04]">
            <p className="text-sm text-white">{pl.name}</p>
            {added.has(pl.id)
              ? <span className="text-[10px] text-green-400 font-bold">Added ✓</span>
              : <span className="text-[10px] text-white/30">Add</span>}
          </button>
        ))}
      </div>
    </div>
  );
}



// The LRC parser that lived here read only bracketed [mm:ss.xx] and treated
// anything else as untimed, so lyrics pasted as "00:33.88 text" or as a range
// showed their own timestamps to the listener. Replaced by the shared parser
// in src/utils/lyrics.js so the feed and the full player agree.


// ── Caption overlay ───────────────────────────────────────────────────────────
function LyricsCaption({ lyrics, currentTime, isActive, duration, themeKey }) {
  // Parsed once per track, not on every tick.
  const { synced, lines } = React.useMemo(() => parseLyrics(lyrics), [lyrics]);
  const theme = lyricTheme(themeKey);

  if (!lyrics || !isActive || !lines.length) return null;

  if (synced) {
    const i = activeLineIndex(lines, currentTime);
    const line = i >= 0 ? lines[i] : null;
    const next = i >= 0 && i + 1 < lines.length ? lines[i + 1] : null;
    if (!line?.text && !next?.text) return null;

    return (
      <div className="absolute bottom-44 left-0 right-0 z-20 pointer-events-none text-center px-8">
        {line?.text && (
          <p key={i} className="text-center text-base font-bold leading-snug mb-1"
            style={{ textShadow: `0 2px 8px rgba(0,0,0,0.9), 0 0 20px ${theme.glow}`, animation: 'lyricFade 0.3s ease' }}>
            {/* Word by word, same sweep as the full player. */}
            {(line.words || [{ text: line.text, start: line.start, end: line.end }]).map((w, k) => {
              const p = wordProgress(w, currentTime);
              if (p <= 0) return <span key={k} style={{ color: 'rgba(255,255,255,0.45)' }}>{w.text}</span>;
              if (p >= 1) return <span key={k} style={{ color: theme.sung }}>{w.text}</span>;
              const pct = Math.max(0, Math.min(100, p * 100));
              return (
                <span key={k} style={{
                  backgroundImage: `linear-gradient(90deg, ${theme.singing} ${pct}%, rgba(255,255,255,0.45) ${pct}%)`,
                  WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
                  display: 'inline-block', whiteSpace: 'pre',
                }}>{w.text}</span>
              );
            })}
          </p>
        )}
        {next?.text && (
          <p className="text-center text-white/35 text-sm leading-snug"
            style={{ textShadow: '0 2px 8px rgba(0,0,0,0.9)' }}>
            {next.text}
          </p>
        )}
      </div>
    );
  }

  // Plain text, no timestamps. Spread the lines across the song itself rather
  // than a fixed four seconds a line: a two minute song with forty lines used
  // to run out of lyrics after two and a half minutes of nothing, and a short
  // one finished its words long before the music did.
  const plain = lines.map(l => l.text.trim()).filter(Boolean);
  if (!plain.length) return null;
  const LEAD_IN = 2;
  const span    = Math.max((duration || plain.length * 4) - LEAD_IN, plain.length);
  const perLine = span / plain.length;
  const idx = currentTime < LEAD_IN ? 0
    : Math.min(Math.floor((currentTime - LEAD_IN) / perLine), plain.length - 1);
  const text = plain[idx];
  if (!text) return null;
  return (
    <div className="absolute bottom-44 left-0 right-0 z-20 pointer-events-none text-center px-8">
      <p key={idx} className="text-center text-base font-bold leading-snug"
        style={{ color: theme.sung, textShadow: `0 2px 8px rgba(0,0,0,0.9), 0 0 20px ${theme.glow}`, animation: 'lyricFade 0.3s ease' }}>
        {text}
      </p>
    </div>
  );
}


// ── Floating hearts ──────────────────────────────────────────────────────────
//
// WHAT THIS USED TO DO, AND WHY IT DOES NOT ANY MORE
//
// It fired bursts on a timer whose interval was derived from the track's TOTAL
// like count, and each burst showed the name of somebody who had liked the
// track at some point in the past. No new like had to happen. On screen it
// read as "these people are liking this right now", and they were not. It was
// a simulation of activity dressed as the thing itself.
//
// Steve's call, and the right one: honesty builds trust. A listener who works
// out that the names are recycled loses more faith in everything else on the
// page than the animation was ever worth, and it is the sort of thing people
// do work out, because the same name comes round again.
//
// So now:
//
//   A heart flies when somebody actually likes the track, and not otherwise.
//   On arriving at a card, ONE pill says how many people have liked it, in the
//   past tense, which is a fact rather than a performance.
//
// The page is quieter. That is the correct amount of noise for what is
// happening, and when a heart does fly it means something.
const HEART_COLORS = ['#ef4444', '#f472b6', '#fb923c', '#a78bfa', '#f43f5e'];

// THE FIVE COLOURS USED TO DO NOTHING.
//
// The glyph was the emoji ❤️, which carries a variation selector forcing
// emoji presentation, so it renders from the colour font and CSS `color` is
// ignored. Every heart came out the same red however carefully the colour was
// picked. Rendered and checked rather than assumed. The lucide Heart is a
// plain SVG, so `fill` is real, it looks identical on every device, and it is
// cheaper than an emoji glyph.

function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch { return false; }
}

function FloatingHearts({ trackId, isActive }) {
  const [hearts, setHearts]   = React.useState([]);
  const [bubbles, setBubbles] = React.useState([]);
  const pollRef    = React.useRef(null);
  // Every timeout this component starts, so unmounting can clear the lot.
  // They used to be fire and forget, which left them running against a card
  // that had been swiped away.
  const timeoutsRef = React.useRef(new Set());
  // The time of the newest like already shown. The old poll ran every 10
  // seconds and asked for anything from the last 12, so the same like fell
  // inside two checks and flew twice. Asking for likes newer than the last one
  // shown cannot repeat itself.
  const sinceRef   = React.useRef(null);

  const later = React.useCallback((fn, ms) => {
    const id = setTimeout(() => { timeoutsRef.current.delete(id); fn(); }, ms);
    timeoutsRef.current.add(id);
    return id;
  }, []);

  React.useEffect(() => {
    if (!trackId || !isActive) return;
    const reduced = prefersReducedMotion();
    let cancelled = false;
    // Copied into the effect so the cleanup clears the set this run created,
    // not whatever the ref points at by the time cleanup fires.
    const timeouts = timeoutsRef.current;

    const spawn = (liker) => {
      if (cancelled) return;
      if (!reduced) {
        const n = 2 + Math.floor(Math.random() * 3);
        const batch = Array.from({ length: n }, (_, i) => ({
          id:    `${Date.now()}-${i}-${Math.random()}`,
          x:     10 + Math.random() * 70,
          color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
          size:  14 + Math.random() * 12,
          delay: i * 120,
        }));
        setHearts(prev => [...prev, ...batch]);
        later(() => setHearts(prev => prev.filter(h => !batch.some(b => b.id === h.id))), 3000);
      }
      if (liker?.name) {
        const bubble = { id: `${Date.now()}-${Math.random()}`, name: liker.name, avatar: liker.avatar, x: 8 + Math.random() * 40 };
        setBubbles(prev => [...prev, bubble]);
        later(() => setBubbles(prev => prev.filter(b => b.id !== bubble.id)), 3500);
      }
    };

    // ONE query, not four.
    //
    // Resolving a name used to mean hitting artists, user_profiles and
    // listeners separately and taking the first that answered, on every card.
    // It now asks only for the handful of people involved in a real like, and
    // only when one happens, so the cost is paid where the value is.
    const namesFor = async (ids) => {
      if (!ids.length) return {};
      const [{ data: artists }, { data: profiles }, { data: listeners }] = await Promise.all([
        supabase.from('artists').select('user_id, artist_name, profile_image_url').in('user_id', ids),
        // Other people's profiles: the public view, not the base table.
        supabase.from('user_profiles_public').select('user_id, name, avatar_url').in('user_id', ids),
        supabase.from('listeners').select('user_id, display_name, avatar_url').in('user_id', ids),
      ]);
      const out = {};
      for (const a of (artists   || [])) out[a.user_id] = { name: a.artist_name,   avatar: a.profile_image_url };
      for (const p of (profiles  || [])) if (!out[p.user_id]) out[p.user_id] = { name: p.name,         avatar: p.avatar_url };
      for (const l of (listeners || [])) if (!out[l.user_id]) out[l.user_id] = { name: l.display_name, avatar: l.avatar_url };
      return out;
    };

    // ── On arrival: one honest line ────────────────────────────────────────
    //
    // A count, in the past tense. It says what is true about the track rather
    // than implying anybody is doing anything at this moment.
    const intro = async () => {
      try {
        const { count, error } = await supabase
          .from('track_likes')
          .select('user_id', { count: 'exact' })
          .eq('track_id', trackId)
          .limit(1);
        // `head: true` turned this into a HEAD request, which is the call that
        // was returning 503 in the console. A normal GET asking for one row
        // still carries the exact count in the range header and does not.
        if (error || cancelled || !count) return;
        setBubbles(prev => [...prev, {
          id: `intro-${trackId}`, intro: true, x: 8,
          name: `${count.toLocaleString()} ${count === 1 ? 'person has' : 'people have'} liked this`,
        }]);
        later(() => setBubbles(prev => prev.filter(b => b.id !== `intro-${trackId}`)), 4200);
      } catch {}
    };

    // ── Then: real likes only ──────────────────────────────────────────────
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;   // nothing to animate to
      try {
        let q = supabase.from('track_likes')
          .select('user_id, created_at')
          .eq('track_id', trackId)
          .order('created_at', { ascending: false })
          .limit(5);
        if (sinceRef.current) q = q.gt('created_at', sinceRef.current);
        const { data } = await q;
        if (cancelled || !data?.length) return;
        sinceRef.current = data[0].created_at;
        const names = await namesFor(data.map(d => d.user_id).filter(Boolean));
        if (cancelled) return;
        data.slice(0, 3).reverse().forEach((d, i) => later(() => spawn(names[d.user_id]), i * 700));
      } catch {}
    };

    // The high water mark starts at now, so arriving at a card does not replay
    // likes that happened before the viewer got here. Those are the intro's
    // job, and it states them as history.
    sinceRef.current = new Date().toISOString();
    intro();

    // Paused while the tab is hidden. It used to keep querying every ten
    // seconds on a phone in somebody's pocket.
    pollRef.current = setInterval(poll, 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(pollRef.current);
      document.removeEventListener('visibilitychange', onVisible);
      timeouts.forEach(clearTimeout);
      timeouts.clear();
    };
  }, [trackId, isActive, later]);

  if (!hearts.length && !bubbles.length) return null;

  return (
    <div className="absolute inset-0 pointer-events-none z-40 overflow-hidden">
      {hearts.map(h => (
        <div key={h.id} className="absolute bottom-36"
          style={{ left: `${h.x}%`, animation: `floatHeart 2.5s ease-out ${h.delay}ms forwards` }}>
          <Heart style={{ width: h.size, height: h.size, color: h.color, fill: h.color }} />
        </div>
      ))}

      {bubbles.map(b => (
        <div key={b.id}
          className="absolute flex items-center space-x-1.5 rounded-full px-2.5 py-1.5"
          style={{
            bottom: '144px',
            left: `${b.x || 8}%`,
            maxWidth: '72%',
            // Flat black instead of backdrop-filter: blur(10px). Backdrop blur
            // is one of the more expensive things to composite on a mobile
            // GPU, and this sits inside a full screen scrolling feed where
            // several can be on at once. At 78% opacity over artwork the
            // difference is not visible and the jank is.
            background: 'rgba(0,0,0,0.78)',
            border: '1px solid rgba(255,255,255,0.14)',
            animation: 'bubbleFloat 3.2s ease forwards',
            zIndex: 41,
          }}>
          {!b.intro && (
            <div className="w-5 h-5 rounded-full overflow-hidden bg-white/10 flex-shrink-0">
              {b.avatar
                // Through coverUrl. A raw profile image on this catalogue has
                // been measured at 3MB, and this draws it at twenty pixels.
                ? <img src={coverUrl(b.avatar, 80)} alt="" className="w-full h-full object-cover" />
                : <div className="w-full h-full flex items-center justify-center text-[9px] font-bold text-white/50">{b.name?.[0] || '?'}</div>}
            </div>
          )}
          <span className="text-[11px] font-semibold text-white/90 truncate">{b.name}</span>
          <Heart style={{ width: 12, height: 12, color: '#f43f5e', fill: '#f43f5e' }} className="flex-shrink-0" />
        </div>
      ))}

      <style>{`
        @keyframes floatHeart {
          0%   { transform: translateY(0) scale(0.5) rotate(-15deg); opacity: 1; }
          50%  { transform: translateY(-120px) scale(1.1) rotate(10deg); opacity: 0.9; }
          100% { transform: translateY(-240px) scale(0.7) rotate(-5deg); opacity: 0; }
        }
        @keyframes bubbleFloat {
          0%   { opacity: 0; transform: translateY(12px) scale(0.85); }
          12%  { opacity: 1; transform: translateY(0) scale(1); }
          60%  { opacity: 1; transform: translateY(-60px); }
          100% { opacity: 0; transform: translateY(-130px) scale(0.9); }
        }
        @media (prefers-reduced-motion: reduce) {
          /* Somebody who has asked their device for less movement gets the
             names and the count and none of the flying. */
          @keyframes floatHeart { from { opacity: 0 } to { opacity: 0 } }
          @keyframes bubbleFloat {
            0%   { opacity: 0 }
            12%  { opacity: 1; transform: none }
            88%  { opacity: 1; transform: none }
            100% { opacity: 0 }
          }
        }
      `}</style>
    </div>
  );
}

// ── Story feed card ───────────────────────────────────────────────────────────
// Story cards in the For You feed (see the note where they would be dealt in). Off.
const STORIES_IN_FEED = false;
function StoryFeedCard({ item, isActive, onOpen, navigate }) {
  const { artist, stories } = item;
  const first = stories[0];
  const thumb = first?.media_url;

  return (
    <div className="relative w-full h-full flex items-center justify-center select-none"
      onClick={onOpen}>
      <div className="absolute inset-0 overflow-hidden">
        {thumb && first?.media_type === 'image' && (
          <img src={thumb} alt="" className="w-full h-full object-cover"
            style={{ filter: 'blur(30px) brightness(0.3)', transform: 'scale(1.15)' }} />
        )}
        <div className="absolute inset-0 bg-black/50" />
      </div>
      <div className="absolute top-16 left-4 z-20">
        <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full"
          style={{ background: 'linear-gradient(135deg,#a855f7,#ec4899)', color: '#fff' }}>
          STORY
        </span>
      </div>
      <div className="relative z-10 flex flex-col items-center space-y-4 px-8">
        <div className="w-24 h-24 rounded-full p-0.5 bg-gradient-to-tr from-purple-500 to-pink-400">
          <div className="w-full h-full rounded-full overflow-hidden bg-black border-2 border-black">
            {/* Same fallback as the rail, so the platform account shows the
                FM mark here too rather than a letter. coverUrl still resizes
                an artist's own uploaded picture; the logo is a local file and
                is used as it is. */}
            {artist.profile_image_url
              ? <img src={coverUrl(artist.profile_image_url, 400)} alt={artist.artist_name} className="w-full h-full object-cover" />
              : storyAvatarSrc(artist)
                ? <img src={storyAvatarSrc(artist)} alt={artist.artist_name} className={storyAvatarClass(artist)} />
                : <div className="w-full h-full bg-purple-500/30 flex items-center justify-center text-2xl font-bold text-white">{artist.artist_name?.[0]}</div>}
          </div>
        </div>
        <div className="flex flex-col items-center space-y-1">
          <p className="text-base font-bold text-white">{artist.artist_name}</p>
          <span className="text-xs text-white/50">{stories.length} new {stories.length === 1 ? 'story' : 'stories'}</span>
        </div>
        {stories.length > 1 && (
          <div className="flex space-x-2">
            {stories.slice(0, 3).map(s => (
              <div key={s.id} className="w-16 h-16 rounded-xl overflow-hidden bg-white/10 border border-white/20">
                {s.media_type === 'image'
                  ? <img src={s.media_url} alt="" className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-2xl">{s.media_type === 'audio' ? '🎵' : '▶️'}</div>}
              </div>
            ))}
          </div>
        )}
        <div className="px-6 py-3 rounded-2xl text-sm font-bold text-white"
          style={{ background: 'linear-gradient(135deg,rgba(139,92,246,0.4),rgba(236,72,153,0.3))', border: '1px solid rgba(167,139,250,0.4)' }}>
          Tap to view
        </div>
      </div>
      <div className="absolute bottom-8 left-4 right-4 z-20 text-center">
        <button onClick={e => { e.stopPropagation(); navigate('/artist/' + artist.slug); }}
          className="text-xs text-white/40 hover:text-white/70 transition">
          @{artist.slug}
        </button>
      </div>
    </div>
  );
}

// ── Single card ───────────────────────────────────────────────────────────────
function ForYouCard({ track, isActive, user, navigate, onOpenSheet, onShare, onNext, onHide, queue, queueIndex, storyArtists, seenStories, onOpenStory }) {
  const [justHid, setJustHid] = React.useState(null); // { id, title } for undo
  const { currentTrack, isPlaying, currentTime, setIsMinimized, togglePlay } = usePlayer();
  const { artist: myArtist } = useAuth();
  const isOwnTrack = myArtist?.id === track.artist_id;

  // Extract dominant color from cover art for background tinting
  const [dominantColor, setDominantColor] = React.useState('0,0,0');
  React.useEffect(() => {
    if (!track.cover_artwork_url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 8; canvas.height = 8;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < d.length; i += 16) {
          // Skip near-black and near-white pixels
          const pr = d[i], pg = d[i+1], pb = d[i+2];
          const brightness = (pr + pg + pb) / 3;
          if (brightness > 20 && brightness < 235) {
            r += pr; g += pg; b += pb; count++;
          }
        }
        if (count > 0) setDominantColor(`${Math.round(r/count)},${Math.round(g/count)},${Math.round(b/count)}`);
      } catch {}
    };
    img.src = track.cover_artwork_url;
  }, [track.cover_artwork_url]);
  const hasVideo   = !!track.youtube_url;
  const isYouTube  = hasVideo && (track.youtube_url.includes('youtube') || track.youtube_url.includes('youtu.be'));
  const isUploadedVideo = hasVideo && track.youtube_url.includes('supabase');

  // Signed URL for an uploaded MP4, so the track-videos bucket can be private
  // the way feelz-samples is. Returns the stored URL unchanged when signing is
  // off or fails; a YouTube link never reaches it.
  const [uploadedVideoSrc, setUploadedVideoSrc] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!isUploadedVideo || !track?.id) { setUploadedVideoSrc(null); return undefined; }
    resolveVideoSrc(track).then(src => { if (!cancelled) setUploadedVideoSrc(src); });
    return () => { cancelled = true; };
  }, [isUploadedVideo, track?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const isThisOne = currentTrack?.id === track.id;
  const playing   = isThisOne && isPlaying;

  const [liked, setLiked]             = useState(false);
  const [likeCount, setLikeCount]     = useState(0);
  const [following, setFollowing]     = useState(null); // null = loading, false = not following, true = following
  const [commentCount, setCommentCount] = useState(0);

  // ── The record comes first, the video is asked for ──────────────────────────
  //
  // A card used to show the video automatically whenever the track had one, and
  // the record only when it did not. Two problems with that.
  //
  // The look. Videos are made by whoever made them, at whatever quality they
  // could manage. Scrolling through the feed meant the app changed character
  // every few cards, and the record, which is the one thing that looks like
  // Feelz Machine and nothing else, was the exception rather than the rule.
  //
  // The phone. Every video card that scrolled past started decoding video and
  // pulling data whether anyone wanted to watch it or not. That is a large part
  // of why iPhones were giving up on this page.
  //
  // So every card shows the record. A track with a video gets a Watch button in
  // the bar on the right, and the video only starts once somebody presses it.
  // Nothing is hidden, the video is one tap away, and the feed holds its look.
  const [watching, setWatching] = useState(false);

  // Scrolling away puts the card back to the record. Without this, a card left
  // on video keeps its video when you swipe back to it later, and it keeps
  // decoding in the background while you are three cards further down.
  useEffect(() => { if (!isActive) setWatching(false); }, [isActive]);

  const showVideo = hasVideo && isActive && watching;

  useEffect(() => {
    if (!track.id) return;
    supabase.from('track_likes').select('*', { count: 'exact', head: true }).eq('track_id', track.id)
      .then(({ count }) => setLikeCount(count || 0));
    if (user) {
      supabase.from('track_likes').select('id').eq('track_id', track.id).eq('user_id', user.id).maybeSingle()
        .then(({ data }) => setLiked(!!data));
      if (track.artist_id) {
        supabase.from('follows').select('id').eq('artist_id', track.artist_id).eq('follower_id', user.id).maybeSingle()
          .then(({ data }) => setFollowing(!!data));
      }
    }
    supabase.from('track_comments').select('*', { count: 'exact', head: true }).eq('track_id', track.id)
      .then(({ count }) => setCommentCount(count || 0));
  }, [track.id, user?.id, track.artist_id]);

  const handleLike = async () => {
    if (!user) { navigate('/login'); return; }
    if (liked) {
      await supabase.from('track_likes').delete().eq('track_id', track.id).eq('user_id', user.id);
      setLiked(false); setLikeCount(p => Math.max(0, p - 1));
    } else {
      await supabase.from('track_likes').insert({ track_id: track.id, user_id: user.id });
      setLiked(true); setLikeCount(p => p + 1);
      // Notify the track artist, unless the track is yours.
      //
      // This read `track.artist_id !== user.id`, which compares an ARTIST id
      // against a USER id. They are different id spaces, so the two are never
      // equal, so the condition was always true and the guard it looks like
      // never blocked anything. Liking your own song sent you a notification
      // saying you had liked your own song.
      //
      // isOwnTrack is defined at the top of this component as
      // `myArtist?.id === track.artist_id`, artist id against artist id, and
      // is already what the follow button uses to refuse to follow yourself.
      // The same comparison in TrackDetailPage.js is correct because it uses
      // artist.user_id, a user id, on both sides.
      if (track.artist_id && !isOwnTrack) {
        try {
          const [{ data: liker }, { data: listenerProfile }, { data: artistRow }] = await Promise.all([
            supabase.from('artists').select('id, artist_name, profile_image_url, slug').eq('user_id', user.id).maybeSingle(),
            supabase.from('listeners').select('display_name, avatar_url').eq('user_id', user.id).maybeSingle(),
            supabase.from('artists').select('user_id').eq('id', track.artist_id).maybeSingle(),
          ]);
          if (artistRow?.user_id) {
            const likerName = liker?.artist_name || listenerProfile?.display_name || 'Someone';
            // Check for recent existing like notification for same track to group
            const since = new Date(Date.now() - 30 * 60 * 1000).toISOString(); // last 30 min
            const { data: recent } = await supabase
              .from('notifications')
              .select('id, title, metadata')
              .eq('user_id', artistRow.user_id)
              .eq('type', 'track_liked')
              .eq('track_id', track.id)
              .gte('created_at', since)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (recent) {
              // Update existing notification, group it
              const count = (recent.metadata?.like_count || 1) + 1;
              const firstLiker = recent.metadata?.first_liker_name || likerName;
              await supabase.from('notifications').update({
                title: `${firstLiker} and ${count - 1} other${count - 1 !== 1 ? 's' : ''} liked "${track.title}"`,
                read: false,
                metadata: { ...(recent.metadata || {}), like_count: count, track_title: track.title, track_id: track.id },
                updated_at: new Date().toISOString(),
              }).eq('id', recent.id);
            } else {
              // Migration 106, see TrackDetailPage for the same conversion.
              await sendNotification(supabase, 'track_liked (for you)', {
                type:     'track_liked',
                artistId: track.artist_id,
                title:    `${likerName} liked "${track.title}"`,
                trackId:  track.id,
                metadata: {
                  track_id:          track.id,
                  track_title:       track.title,
                  track_slug:        track.slug || null,
                  like_count:        1,
                  first_liker_name:  likerName,
                  from_artist_id:    liker?.id || null,
                  from_artist_name:  likerName,
                  from_artist_image: liker?.profile_image_url || null,
                  from_artist_slug:  liker?.slug || null,
                },
              });
            }
          }
        } catch {}
      }
    }
  };

  const handleFollow = async () => {
    if (!user) { navigate('/login'); return; }
    if (!track.artist_id) return;
    if (isOwnTrack) return; // can't follow yourself
    if (following) {
      await supabase.from('follows').delete().eq('artist_id', track.artist_id).eq('follower_id', user.id);
      setFollowing(false);
    } else {
      // Prevent duplicate follows
      const { data: existing } = await supabase.from('follows')
        .select('id').eq('artist_id', track.artist_id).eq('follower_id', user.id).maybeSingle();
      if (!existing) {
        await supabase.from('follows').insert({ artist_id: track.artist_id, follower_id: user.id });
      }
      setFollowing(true);
      askNotificationPermission();
    }
  };

  const handleShare = () => {
    // The handle form. Short, and it is what a person recognises.
    //
    // It is kept. It was briefly swapped for /artist/<slug> to get a picture
    // on the link, which worked but made the link long and ugly for no good
    // reason: the right fix was to give /@ a preview, not to stop using it.
    // netlify/edge-functions/social-preview-handle.js does that now.
    const url = `${window.location.origin}/@${track.artist_slug}`;
    onShare({
      artist: {
        artist_name:       track.artist_name,
        slug:              track.artist_slug,
        profile_image_url: track.artist_image,
      },
      url,
      track,
    });
  };

  const goToArtist = () => {
    // Guarded. Without a slug this navigated to /artist/null, which renders
    // the "artist not found" page, so a track whose artist row is missing a
    // slug gave the credit the look of a working link and the behaviour of a
    // dead end.
    if (!track.artist_slug) return;
    setIsMinimized(true);
    navigate(`/artist/${track.artist_slug}`);
  };

  // What the credit on the card actually says.
  //
  // This used to be `@{track.artist_slug || track.artist_name}`, slug FIRST,
  // so the card showed a database key in preference to the name the artist
  // typed in. On any account created during the old signup race that key is
  // something like `eon-jams-mooqa3lj`, a real name with a random suffix
  // welded on. The name comes first now, and the `@` goes with it only when
  // there is no name and a handle is genuinely all we have: `@` prefixes a
  // handle, it does not prefix "EON Jams".
  const artistLabel = (track.artist_name || '').trim()
    || (track.artist_slug ? `@${track.artist_slug}` : 'Unknown artist');

  // ── Does this artist have a story running, and has it been watched ───────
  //
  // Stories reach this page as their own injected cards, but only from artists
  // the viewer already FOLLOWS and only on the first page of the feed. So an
  // artist you have just discovered here can be mid-story and give no sign of
  // it. The credit pill carries the signal.
  //
  // THE PILL USED TO GLOW AND THEN GO TO THE PROFILE
  //
  // Which meant noticing the glow, guessing what it meant, landing on a
  // profile, finding the ring and tapping that. Three steps to watch a thing
  // that lasts fifteen seconds, and every one of them a place to give up. An
  // unwatched story now opens on the first tap.
  //
  // Once watched it goes back to being a name. Same pill, quieter, and it
  // opens the profile again, because at that point the profile is what
  // somebody tapping an artist's name actually wants. A new story from the
  // same artist lights it up again, since "seen" is recorded as the timestamp
  // of what was seen rather than as a flag.
  const storyInfo   = (track.artist_id && storyArtists) ? storyArtists.get(track.artist_id) : null;
  const hasStory    = !!storyInfo;
  const seenAt      = (storyInfo && seenStories) ? seenStories[track.artist_id] : null;
  const storyUnseen = hasStory && (!seenAt || (storyInfo.latest && seenAt < storyInfo.latest));

  const handleTap = () => {
    togglePlay();
  };

  const vinylSize = Math.min(window.innerWidth - 120, window.innerHeight * 0.42);
  const fmt = n => n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n);
  const videoRef = React.useRef(null);

  // The video starts where the song starts.
  //
  // It used to be left wherever it was and only nudged once it had drifted
  // more than half a second, so a card you came back to carried on from the
  // middle of the clip while the song started from the top. This puts it back
  // to the song's position the moment this card becomes the playing one, and
  // again whenever the track changes.
  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    try { video.currentTime = isThisOne ? (currentTime || 0) : 0; } catch {}
    // showVideo is in here because the element does not exist until Watch is
    // pressed. Without it this effect runs against nothing, returns early, and
    // the video that then appears starts at zero while the song is a minute in.
  }, [track.id, isThisOne, showVideo]); // eslint-disable-line

  // Then keep the two together while they run.
  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      if (Math.abs(video.currentTime - currentTime) > 0.3) {
        try { video.currentTime = currentTime; } catch {}
      }
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [playing, currentTime]);

  return (
    <div className="relative w-full h-full flex items-center justify-center select-none" onClick={handleTap}>

      {/* Blurred background with dominant color tint */}
      <div className="absolute inset-0 overflow-hidden">
        {track.cover_artwork_url && (
          <img src={coverUrl(track.cover_artwork_url, 400)} alt=""
            className="w-full h-full object-cover"
            style={{ filter: 'blur(48px) brightness(0.3) saturate(1.4)', transform: 'scale(1.2)' }} />
        )}
        {/* Color tint overlay, pulls the dominant color through */}
        <div className="absolute inset-0" style={{
          background: `linear-gradient(180deg,
            rgba(${dominantColor},0.45) 0%,
            rgba(${dominantColor},0.25) 40%,
            rgba(0,0,0,0.7) 100%)`
        }} />

        {/* Desktop only: settle the bottom onto true black.
            On a phone the bottom of the card is covered by the player bar and
            the nav, so 0.7 black over a warm blurred cover never shows. On a
            computer nothing covers it, and the column sat as a bright amber
            strip between the dark sidebar and the dark card on the right , 
            the "sandwich". Landing on #000 means the feed meets both panels
            with no seam instead of glowing between them.
            Inside the background wrapper on purpose, so it stays under the
            record (z-10) and the title and buttons (z-20). */}
        <div className="hidden md:block absolute inset-0 pointer-events-none" style={{
          background: `linear-gradient(180deg,
            rgba(0,0,0,0) 30%,
            rgba(0,0,0,0.35) 58%,
            rgba(0,0,0,0.75) 80%,
            rgba(0,0,0,0.94) 92%,
            #000 100%)`
        }} />
      </div>

      {/* YouTube video */}
      {showVideo && (
        <div className="absolute inset-0 z-10">
          {isUploadedVideo ? (
            /* Native video for Supabase-hosted MP4s, synced to audio player */
            <video
              ref={videoRef}
              src={uploadedVideoSrc || undefined}
              playsInline
              muted
              onEnded={isActive ? onNext : undefined}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : isYouTube ? (
            /* ReactPlayer only for actual YouTube URLs */
            <ReactPlayer
              url={track.youtube_url}
              playing={playing}
              muted
              playsinline
              onEnded={isActive ? onNext : undefined}
              width="100%"
              height="100%"
              style={{ position: 'absolute', top: 0, left: 0 }}
              config={{
                youtube: {
                  playerVars: {
                    controls: 0, modestbranding: 1, rel: 0,
                    showinfo: 0, iv_load_policy: 3, playsinline: 1,
                    autoplay: 1, mute: 1,
                  },
                },
              }}
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/70 z-10 pointer-events-none" />

        </div>
      )}

      {/* The record. Shown on every card now, not only the ones with no video. */}
      {!showVideo && (
        <div className="relative z-10 flex items-center justify-center" style={{ marginTop: '-12vh' }}>
          <VinylRecord coverUrl={track.cover_artwork_url} isPlaying={playing} size={vinylSize} />

        </div>
      )}

      {/* Lyrics captions */}
      {isThisOne && track.lyrics && (
        <LyricsCaption lyrics={track.lyrics} currentTime={currentTime} isActive={isActive}
          duration={track.duration || 0} themeKey={track.lyrics_theme} />
      )}

      {/* Floating hearts, only on active card */}
      {isActive && isThisOne && <FloatingHearts trackId={track.id} isActive={isActive} />}

      {/* Right action bar */}
      <div className="absolute bottom-32 z-20 flex flex-col items-center space-y-5" style={{ right: "16px" }}
        onClick={e => e.stopPropagation()}>

        {/* Watch. Only on the cards that have something to watch.
         *
         * It sits at the top of the bar rather than under the record so that
         * the shape of every card stays the same whether the track has a video
         * or not. The label changes rather than the button moving, so pressing
         * it twice gets you back to where you started. */}
        {hasVideo && (
          <button onClick={() => setWatching(v => !v)} className="flex flex-col items-center space-y-1">
            <div className="w-11 h-11 flex items-center justify-center">
              {watching
                ? <Disc3 className="w-7 h-7 text-white/90" strokeWidth={2} />
                : <Film  className="w-7 h-7 text-white/90" strokeWidth={2} />}
            </div>
            <span className="text-[11px] font-semibold text-white/80">{watching ? 'Record' : 'Watch'}</span>
          </button>
        )}

        {/* Like */}
        <button onClick={handleLike} className="flex flex-col items-center space-y-1">
          <div className="w-11 h-11 flex items-center justify-center">
            <Heart className="w-7 h-7 transition-transform active:scale-125"
              fill={liked ? '#ef4444' : 'none'}
              color={liked ? '#ef4444' : 'rgba(255,255,255,0.9)'}
              strokeWidth={liked ? 0 : 2} />
          </div>
          <span className="text-[11px] font-semibold text-white/80">{fmt(likeCount)}</span>
        </button>

        {/* Comment */}
        <button onClick={() => onOpenSheet({ type: 'comments', track })}
          className="flex flex-col items-center space-y-1">
          <div className="w-11 h-11 flex items-center justify-center">
            <MessageCircle className="w-7 h-7 text-white/90" strokeWidth={2} />
          </div>
          <span className="text-[11px] font-semibold text-white/80">{fmt(commentCount)}</span>
        </button>

        {/* Playlist */}
        <button onClick={() => onOpenSheet({ type: 'playlist', track })}
          className="flex flex-col items-center space-y-1">
          <div className="w-11 h-11 flex items-center justify-center">
            <ListMusic className="w-7 h-7 text-white/90" strokeWidth={2} />
          </div>
          <span className="text-[11px] font-semibold text-white/80">Save</span>
        </button>

        {/* Share */}
        <button onClick={handleShare} className="flex flex-col items-center space-y-1">
          <div className="w-11 h-11 flex items-center justify-center">
            <Share2 className="w-6 h-6 text-white/90" strokeWidth={2} />
          </div>
          <span className="text-[11px] font-semibold text-white/80">Share</span>
        </button>

        {/* Detail page */}
        <button onClick={() => navigate(track.is_beat ? `/beat/${track.slug}` : `/track/${track.slug}`)}
          className="flex flex-col items-center space-y-1">
          <div className="w-11 h-11 flex items-center justify-center">
            <Info className="w-6 h-6 text-white/90" strokeWidth={2} />
          </div>
          <span className="text-[11px] font-semibold text-white/80">{track.is_beat ? 'Buy' : 'Info'}</span>
        </button>



      </div>

      {/* Undo hide toast, fixed centered above nav */}
      {justHid && (
        <div
          style={{
            position: 'fixed',
            bottom: '90px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 900,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 16px',
            borderRadius: '20px',
            background: 'rgba(20,20,30,0.95)',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 4px 24px rgba(0,0,0,0.6)',
            whiteSpace: 'nowrap',
          }}
          onClick={e => e.stopPropagation()}
        >
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>Song hidden</span>
          <button
            onClick={e => {
              e.stopPropagation();
              clearTimeout(window.__feelz_hide_timer);
              reportFeedbackWrite('undo hide', supabase.from('listener_feedback')
                .delete()
                .eq('user_id', user.id)
                .eq('track_id', justHid.id));
              setJustHid(null);
            }}
            style={{
              fontSize: 12,
              fontWeight: 700,
              padding: '4px 12px',
              borderRadius: '10px',
              background: 'rgba(139,92,246,0.25)',
              color: '#a78bfa',
              border: '1px solid rgba(139,92,246,0.4)',
            }}
          >
            Undo
          </button>
        </div>
      )}

      {/* Bottom info */}
      <div className="absolute bottom-24 left-4 right-16 z-20" onClick={e => e.stopPropagation()}>
        {/* min-w-0 on the row, so the credit pill below is allowed to shrink.
            A flex child will not go narrower than its content unless it can,
            and without this the long-name truncation never engages, the pill
            just pushes Follow and the hide button off the right edge. */}
        <div className="flex items-center space-x-2 mb-1 min-w-0">
          {/* The credit, as a pill.
              Deliberately the QUIET one. Follow beside it is the action and
              keeps the loud red treatment; identity should not compete with
              it, so this is neutral glass, it reads as a pill and as
              tappable without pulling the eye off the button that matters.
              No max-width on purpose: `min-w-0` plus `truncate` lets flex give
              the pill whatever the row has left after Follow and the hide
              button (both flex-shrink-0), so a name is cut ONLY when it
              genuinely does not fit. A fixed cap would have clipped
              "EON Jams Collective" on a phone that had room for all of it.
              The full name stays available on long-press via `title`. */}
          <button
            onClick={storyUnseen && onOpenStory
              ? (e) => { e.stopPropagation(); onOpenStory(track.artist_id); }
              : goToArtist}
            title={storyUnseen
              ? `Watch ${artistLabel}'s story`
              : hasStory ? `${artistLabel}, story already watched` : artistLabel}
            className={`min-w-0 truncate px-2.5 py-0.5 rounded-full
                       text-[12px] font-bold text-left transition active:scale-95
                       ${hasStory ? 'text-white' : 'text-white/75 hover:text-white hover:bg-white/[0.14]'}`}
            style={storyUnseen
              // Unwatched: the loud one. This is the only state that opens a
              // story, so it is the only one that gets to shout.
              ? {
                  background: 'linear-gradient(90deg, rgba(217,70,239,0.30), rgba(236,72,153,0.26))',
                  border: '1px solid rgba(244,114,182,0.60)',
                  boxShadow: '0 0 10px rgba(236,72,153,0.45)',
                }
              : hasStory
                // Watched, still running: a ring without the glow. It says the
                // story is there if they want it again without pulling at
                // them, which is the difference a seen state is for.
                ? { background: 'rgba(236,72,153,0.10)', border: '1px solid rgba(244,114,182,0.28)' }
                : { background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.16)' }}>
            {artistLabel}
            {/* Earned and never shown. The tick was a column on artists that
                no track card selected, so the one screen everybody uses was
                the one screen it could not appear on. */}
            {track.artist_verified && (
              <span className="ml-1 inline-flex align-middle"><VerifiedBadge size="sm" /></span>
            )}
          </button>
          {user && !isOwnTrack && following === false && (
            <button onClick={e => { e.stopPropagation(); handleFollow(); }}
              className="flex-shrink-0 flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold text-white transition active:scale-95"
              style={{ background: 'rgba(239,68,68,0.25)', border: '1px solid rgba(239,68,68,0.4)' }}>
              <span>+ Follow</span>
            </button>
          )}
          {user && !isOwnTrack && (
            <button
              onClick={e => {
                e.stopPropagation();
                setJustHid({ id: track.id, title: track.title });
                reportFeedbackWrite('hide', supabase.from('listener_feedback').upsert({
                  user_id:    user.id,
                  track_id:   track.id,
                  artist_id:  track.artist_id,
                  signal:     'not_interested',
                  listen_pct: 0,
                  updated_at: new Date().toISOString(),
                }, { onConflict: 'user_id,track_id' }));
                const t = setTimeout(() => {
                  if (onHide) onHide(track.id); else onNext();
                }, 3000);
                window.__feelz_hide_timer = t;
              }}
              className="flex-shrink-0 flex items-center space-x-1 opacity-40 hover:opacity-70 transition active:scale-90"
            >
              <EyeOff className="w-3.5 h-3.5 text-white/70" strokeWidth={2} />
              <span className="text-[11px] text-white/60">Hide</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 min-w-0 mb-2">
          <p className="text-lg font-black text-white leading-tight truncate">{track.title}</p>
          <PreorderTag track={track} variant="inline" />
        </div>
        <div className="flex items-center flex-wrap gap-1.5">
          {track.is_beat && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(234,179,8,0.15)', color: '#facc15', border: '1px solid rgba(234,179,8,0.25)' }}>
              BEAT{track.bpm ? ` · ${track.bpm} BPM` : ''}
            </span>
          )}
          {track.beat_key && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.4)' }}>
              {track.beat_key} {track.beat_scale || ''}
            </span>
          )}
          {track.genre && !track.is_beat && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(167,139,250,0.2)', color: '#a78bfa', border: '1px solid rgba(167,139,250,0.3)' }}>
              {track.genre}
            </span>
          )}
          {/* THERE IS A VIDEO HERE.
            *
            * Six of 163 published tracks have one, and until now the only
            * sign of it was a film icon in the right hand rail, which is a
            * column of icons people tap for liking and sharing rather than
            * read. So a video could sit behind a record for months and never
            * be opened, which is roughly what happened.
            *
            * It sits with the genre pill because that row is already the
            * place the card says what this track IS. Blue against the genre
            * pill's purple, so the two read as different kinds of fact.
            *
            * It is a button, not a label: tapping the badge is the same as
            * tapping Watch, which gives the video a second way in that is
            * where somebody is already looking. It disappears once the video
            * is running, because at that point the rail button says Record
            * and the badge would only be telling you what you can see.
            *
            * stopPropagation because the card itself handles taps. */}
          {hasVideo && !watching && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setWatching(true); }}
              className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(96,165,250,0.18)', color: '#93c5fd', border: '1px solid rgba(96,165,250,0.35)' }}
            >
              <Film className="w-3 h-3" strokeWidth={2.5} />
              Video
            </button>
          )}
          {(() => {
            // AI label, same rule as Browse and the track page: an admin
            // override wins over what the artist declared.
            const ai = track.ai_content_admin_override || track.ai_content;
            if (!ai || ai === 'human') return null;
            return (
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(236,72,153,0.15)', color: '#f9a8d4', border: '1px solid rgba(236,72,153,0.3)' }}>
                {ai === 'ai_generated' ? 'AI generated' : 'AI assisted'}
              </span>
            );
          })()}
          {track.reason && !['coldstart','recommended'].includes(track.reason) && (
            <span className="text-[10px] text-white/30 font-medium">
              {track.reason === 'from_following' ? '· Following'
                : track.reason === 'new_release' ? '· Just dropped'
                : track.reason === 'hidden_gem'  ? '· Hidden gem'
                : track.reason === 'trending'    ? '· Trending'
                : ''}
            </span>
          )}
        </div>
      </div>

      {/* First card swipe hint */}
      {track._isFirst && (
        <div className="absolute bottom-36 left-0 right-0 flex justify-center pointer-events-none z-30"
          style={{ animation: 'swipeHint 2.5s ease 2s forwards', opacity: 0 }}>
          <div className="flex flex-col items-center space-y-1 text-white/40">
            <ChevronUp className="w-6 h-6" />
            <span className="text-xs font-medium">Swipe up</span>
          </div>
        </div>
      )}



      <style>{`
        @keyframes fadeOutHint {
          0%   { opacity: 1; }
          60%  { opacity: 1; }
          100% { opacity: 0; }
        }
        @keyframes lyricFade {
          from { opacity: 0; transform: translateY(4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes swipeHint {
          0%   { opacity: 0; transform: translateY(0); }
          20%  { opacity: 1; }
          80%  { opacity: 1; transform: translateY(-14px); }
          100% { opacity: 0; transform: translateY(-14px); }
        }
      `}</style>
    </div>
  );
}

// ── Main feed ─────────────────────────────────────────────────────────────────

// ── Keyboard-aware comment sheet overlay ─────────────────────────────────────
function CommentSheetOverlay({ track, user, onClose, focusComment = null }) {
  return (
    // The backdrop covers the same area the feed does, and no more.
    //
    // It used to be `inset: 0`, the whole window, so opening comments on a
    // computer dimmed the sidebar and the Artist Highlight column as well. They
    // are not part of what you are commenting on, and darkening them makes the
    // sheet look like it belongs to the window rather than to the song.
    //
    // The offsets are the same ones the feed itself uses a few lines below:
    // md:left-64 for the 256px sidebar, xl:right-[380px] for the aside, which
    // only exists at xl. Same numbers on purpose. If the feed's bounds ever
    // change, these have to change with them, and having them written the same
    // way in both places is what makes that obvious.
    <div
      className="fixed top-0 bottom-0 left-0 right-0 md:left-64 xl:right-[380px]"
      style={{
        zIndex: 800,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        background: 'rgba(0,0,0,0.5)',
        // Isolate this layer, prevent iOS from reflowing the page beneath
        transform: 'translateZ(0)',
        WebkitTransform: 'translateZ(0)',
      }}
      onClick={onClose}
      onTouchStart={e => e.stopPropagation()}
      onTouchMove={e => e.stopPropagation()}
      onTouchEnd={e => e.stopPropagation()}
    >
      {/* data-feelz-scroll: see the wheel handler. Touch was already handled
          by the stopPropagation calls above; the mouse wheel was not, so on a
          computer scrolling a long comment thread moved the feed behind it.

          THE SIZE IS A DESKTOP-ONLY CHANGE.

          On a phone this is a sheet that slides up over a full-width card, and
          480px wide by 65vh tall is right. On a computer the card is eight
          hundred or more pixels wide and the sheet was a small box floating in
          the middle of it, touching nothing, with dimmed feed on both sides.

          At md and up it now fills the feed column instead: the full width it
          is given, and 78% of the height. It reads as part of the song rather
          than as a dialog that happens to be in front of it. Below md nothing
          changes. */}
      <div
        data-feelz-scroll
        onClick={e => e.stopPropagation()}
        className="w-full max-w-[480px] h-[65vh] md:max-w-none md:h-[78vh]"
        style={{
          maxHeight: 'calc(100vh - 80px)',
          display: 'flex',
          flexDirection: 'column',
          background: 'rgba(10,10,10,0.98)',
          borderTop: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '24px 24px 0 0',
          // No marginBottom here, TrackCommentSheet's fixed input handles keyboard
          transform: 'translateZ(0)',
          WebkitTransform: 'translateZ(0)',
        }}>
        <TrackCommentSheet track={track} user={user} onClose={onClose} focusComment={focusComment} />
      </div>
    </div>
  );
}

export default function ForYouPage() {
  // Counted so the sidebar can one day be ordered by what people
  // actually open, instead of by somebody's guess. screen() returns the
  // function that records how long they stayed.
  React.useEffect(() => screen('for_you'), []);

  const { user, artist, isBeatmaker, loading: authLoading } = useAuth();
  const navigate    = useNavigate();
  const {
    playTrack, setIsMinimized, currentTrack,
    // For the desktop transport bar at the bottom of the feed. On "/" the
    // app deliberately does not render DesktopPlayer (AppLayout checks the
    // path), so without this bar a person on a computer has no play button,
    // no scrubber and no idea how far through a song they are.
    isPlaying, togglePlay, seek, currentTime, duration,
    shuffle, toggleShuffle, repeat, toggleRepeat,
  } = usePlayer();

  // On a computer, signed-out visitors get the sign-in page with the app
  // running in a phone beside it, instead of the feed under a sign-in banner.
  // Phones keep the feed. Never inside the preview itself, never for bots.
  React.useEffect(() => {
    if (authLoading || user || IN_PHONE_PREVIEW || IS_BOT) return;
    if (window.matchMedia && window.matchMedia('(min-width: 1024px)').matches) {
      navigate('/login', { replace: true });
    }
  }, [authLoading, user, navigate]);

  // Inside the phone on the sign-in page the feed is look-only: swipe and
  // scroll to move between tracks, but taps and clicks do nothing. Only for
  // the preview URL the sign-in page loads, so the real app is never affected.
  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get('preview') !== 'phone') return;
    let startX = 0, startY = 0, moved = false;
    const block = (e) => { e.preventDefault(); e.stopPropagation(); };
    const onStart = (e) => { const t = e.touches[0]; startX = t.clientX; startY = t.clientY; moved = false; };
    const onMove  = (e) => { const t = e.touches[0]; if (Math.abs(t.clientY - startY) > 8 || Math.abs(t.clientX - startX) > 8) moved = true; };
    // A tap (no movement) is swallowed; a swipe carries on to the feed.
    const onEnd   = (e) => { if (!moved) block(e); };
    const onKey   = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') block(e); };
    const opts = { capture: true, passive: false };
    const clickTypes = ['click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup', 'pointerup'];
    clickTypes.forEach(t => window.addEventListener(t, block, opts));
    window.addEventListener('touchstart', onStart, { capture: true, passive: true });
    window.addEventListener('touchmove', onMove, { capture: true, passive: true });
    window.addEventListener('touchend', onEnd, opts);
    window.addEventListener('keydown', onKey, opts);
    document.documentElement.style.cursor = 'default';
    return () => {
      clickTypes.forEach(t => window.removeEventListener(t, block, opts));
      window.removeEventListener('touchstart', onStart, { capture: true });
      window.removeEventListener('touchmove', onMove, { capture: true });
      window.removeEventListener('touchend', onEnd, opts);
      window.removeEventListener('keydown', onKey, opts);
    };
  }, []);



  // Keep screen awake while on the feed
  React.useEffect(() => {
    let wakeLock = null;
    const acquire = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch {}
    };
    acquire();
    // Re-acquire if page becomes visible again (e.g. user switches tabs)
    const onVisible = () => { if (document.visibilityState === 'visible') acquire(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      wakeLock?.release().catch(() => {});
    };
  }, []);


  const [tracks, setTracks]           = useState([]);
  const [feedFilter, setFeedFilter]   = useState('all');

  // THE COMPETITION SONG, ELEVEN TIMES IN A ROW.
  //
  // During a Sessions competition the catalogue fills with other people's
  // versions of the shortlist song: some are proper entries, some are ordinary
  // uploads by people who meant to enter and never found the toggle. Entries
  // are already out of the feed. The accidental ones were not, and they play
  // back to back.
  //
  // Read from the competition itself rather than written down here, so the
  // next competition needs no code change. reference_track is the original,
  // which stays.
  const [shortlistRows, setShortlistRows] = useState([]);
  useEffect(() => {
    let cancelled = false;
    supabase.from('school_sessions_shortlist_songs')
      .select('title, reference_track:tracks(id)')
      .eq('is_active', true)
      .then(({ data }) => { if (!cancelled) setShortlistRows(data || []); });
    // Failing open on purpose: no competition, a renamed column or a refused
    // request all mean "hide nothing", never "show nothing".
    return () => { cancelled = true; };
  }, []);
  const isSessionsCover = useMemo(() => makeSessionsCoverTest(shortlistRows), [shortlistRows]);
  const [idx, setIdx]                 = useState(0);
  const [loading, setLoading]         = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewingStory, setViewingStory] = useState(null); // { artist, stories }
  const [activeSheet, setActiveSheet]   = useState(null); // { type, track }

  // ── Who has a story running right now ────────────────────────────────────
  //
  // Every artist with a live story, whether or not the viewer follows them.
  // The story CARDS injected into this feed are follow-gated and first page
  // only; this is the wider set, so the credit pill on any card can light up.
  //
  // A Map rather than a Set, because the pill now needs to know more than
  // "yes": how many, and when the newest one went up, which is what decides
  // whether this viewer has seen it.
  const [storyArtists, setStoryArtists] = useState(() => new Map());

  // WHY THIS REFRESHES AND DID NOT USED TO
  //
  // It ran once on mount with an empty dependency array. People sit on this
  // feed for a long time, so a story that went up ten minutes into a session
  // never lit up, and one that expired kept glowing until a reload. The pill
  // said "story running now" about something that had finished.
  //
  // Two triggers, and both are needed. The interval catches a story going up
  // while somebody scrolls. Coming back to the tab catches the case the
  // interval cannot, because a backgrounded tab has its timers throttled hard
  // and someone returning after an hour would otherwise see an hour-old
  // picture of who is live.
  const loadStoryArtists = React.useCallback(async () => {
    const { data, error } = await visibleNow(
      supabase.from('artist_stories').select('artist_id, created_at')).limit(500);
    if (error) { console.error('[foryou] active stories failed:', error.code, error.message); return; }
    const m = new Map();
    for (const row of (data || [])) {
      if (!row.artist_id) continue;
      const prev = m.get(row.artist_id);
      const at = row.created_at || null;
      if (!prev) m.set(row.artist_id, { count: 1, latest: at });
      else m.set(row.artist_id, { count: prev.count + 1, latest: (at > prev.latest ? at : prev.latest) });
    }
    setStoryArtists(m);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = () => { if (!cancelled) loadStoryArtists(); };
    run();
    const timer = setInterval(run, 90000);
    const onVisible = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadStoryArtists]);

  // ── Which of them this viewer has already watched ────────────────────────
  //
  // Stored as artist id to the timestamp of the newest story they had seen at
  // the time, not as a plain "seen" flag. That way a NEW story from the same
  // artist lights the pill again, which a flag could not do without being
  // cleared by something, and nothing was going to clear it.
  //
  // localStorage rather than a table: it is a per device convenience about a
  // thing that expires in 24 hours, and a round trip to record it would be
  // more machinery than the fact deserves. Keyed per user so two accounts on
  // one phone do not inherit each other's history.
  const seenKey = user ? `fm_seen_stories_${user.id}` : null;
  const [seenStories, setSeenStories] = useState(() => {
    try { return JSON.parse(localStorage.getItem(seenKey) || '{}'); } catch { return {}; }
  });

  const markStorySeen = React.useCallback((artistId, latest) => {
    setSeenStories(prev => {
      const next = { ...prev, [artistId]: latest || new Date().toISOString() };
      try { if (seenKey) localStorage.setItem(seenKey, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [seenKey]);

  // Opening a story from the credit pill. The pill only knows an artist id, so
  // the stories and the artist row are fetched at the moment of the tap rather
  // than held for every artist on the feed, which would be a query for people
  // whose pill nobody ever presses.
  const openStoryForArtist = React.useCallback(async (artistId) => {
    if (!artistId) return;
    try {
      const [{ data: stories, error: sErr }, { data: artist }] = await Promise.all([
        visibleNow(
          supabase.from('artist_stories')
            .select('*, tracks:tagged_track_id(*), artists(*)')
            .eq('artist_id', artistId)
            .order('created_at', { ascending: true })).limit(30),
        supabase.from('artists')
          .select('id, artist_name, slug, profile_image_url, is_verified')
          .eq('id', artistId).maybeSingle(),
      ]);
      if (sErr) { console.error('[foryou] story open failed:', sErr.code, sErr.message); return; }
      if (!stories?.length) {
        // It expired between the pill lighting up and the tap. Refresh the set
        // so it stops glowing rather than leaving them tapping a dead pill.
        loadStoryArtists();
        return;
      }
      const latest = stories[stories.length - 1]?.created_at || null;
      markStorySeen(artistId, latest);
      setViewingStory({ artist: artist || stories[0]?.artists || null, stories });
    } catch (err) {
      console.error('[foryou] story open threw:', err?.message);
    }
  }, [loadStoryArtists, markStorySeen]);

  // One pass at the welcome for people who already have an account.
  //
  // OnboardingGuard only fires for an account with no profile row at all, and
  // AuthContext creates a listeners row on first login, so in practice that
  // window is a second or two. Everybody who signed up before today would never
  // see it.
  //
  // This is the catch. It asks once per device, the check is a local flag
  // before it is ever a query, and it does nothing at all if the person has
  // already set themselves up. Deliberately not in OnboardingGuard: that runs
  // on every route change, and this only needs to happen where people land.
  // The welcome redirect that used to live here is gone.
  //
  // It ran after this page had mounted, so a new account saw the feed, then
  // got pulled to /welcome a beat later, which read as onboarding not
  // happening at all. OnboardingGuard in AppRouter makes that call now, before
  // any page renders. One owner, one moment.

  // Deep-link support, notifications land here with ?openComments=<trackId>
  // or ?openCommentsSlug=<slug> instead of going to the separate track page
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const trackId = params.get('openComments');
    const trackSlug = params.get('openCommentsSlug');
    // Which comment the notification was actually about, when it knows.
    const focusComment = params.get('comment');
    if (!trackId && !trackSlug) return;
    (async () => {
      let query = supabase.from('tracks').select('id, title, slug, cover_artwork_url, artists!tracks_artist_id_fkey(artist_name)');
      query = trackId ? query.eq('id', trackId) : query.eq('slug', trackSlug);
      const { data } = await query.maybeSingle();
      if (data) {
        setActiveSheet({
          type: 'comments',
          track: { ...data, artist_name: data.artists?.artist_name || '' },
          focusComment,
        });
      }
      window.history.replaceState({}, '', '/');
    })();
  }, []); // eslint-disable-line


  const [shareCard, setShareCard]         = useState(null);  // { artist, url }

  // The card/player sync used to live here. It has moved down next to the
  // playback effect it has to cooperate with, see "Keeping the card in step
  // with the player" below.

  // Podcast episodes are excluded from every branch, including the unfiltered
  // one, and that is the point: this feed is where somebody goes to find
  // music, so a forty minute episode competing with songs for the same slot
  // distorts both. There is deliberately no podcast chip here. Episodes are
  // found on the artist's page and through links, not by scrolling the feed.
  //
  // Belt and braces with the server side filters: the queries below exclude
  // them too, but some rows arrive through the recommendation tables, so the
  // last word is here.
  // Sessions entries are filtered on the same line and for the same
  // reason. Fifteen people singing the same backing track is a
  // competition, not a feed, and while entries are open they would crowd
  // out every other release. The winner's track has the flag cleared the
  // moment it is marked, so the one song the competition exists to
  // produce arrives here like any other.
  const noPods = tracks.filter(t => !t.is_podcast && !t.is_competition_entry && !isSessionsCover(t));
  const filteredTracks = feedFilter === 'music' ? noPods.filter(t => !t.is_beat)
    : feedFilter === 'beats' ? noPods.filter(t => t.is_beat)
    : noPods;

  const touchStartY  = useRef(null);
  const touchStartX  = useRef(null);
  const touchStartT  = useRef(0);      // timestamp for velocity calc
  const lastY        = useRef(0);       // last Y position
  const dragging     = useRef(false);
  const dragYRef     = useRef(0);
  const velocityRef  = useRef(0);       // px/ms at release
  const preloadedRef = useRef(new Set()); // track IDs already preloaded
  const [dragOffset, setDragOffset]   = useState(0);
  const [loadError, setLoadError]     = useState('');

  // Persistent hidden IDs ref, survives across loadTracks calls and page re-renders
  const hiddenIdsRef = React.useRef(new Set());
  // Every track already dealt into this feed, so a later page never deals it
  // again, and the songs skipped in the last day, which stay out of the feed.
  const seenIdsRef = React.useRef(new Set());
  const skippedIdsRef = React.useRef(new Set());
  // Tracks played three or more times in the last week. Lead picks only.
  const heardOftenRef = React.useRef(new Set());

  const loadTracks = useCallback(async (offset = 0) => {
    if (offset === 0) setLoading(true); else setLoadingMore(true);
    try {
      let fetched = [];
      if (offset === 0) seenIdsRef.current = new Set();
      let hiddenIds = [...hiddenIdsRef.current]; // start with locally known hidden IDs

      if (user) {
        // Fetch hidden track IDs so we can exclude them
        const { data: hiddenData } = await supabase
          .from('listener_feedback')
          .select('track_id')
          .eq('user_id', user.id)
          .eq('signal', 'not_interested');
        const dbHiddenIds = (hiddenData || []).map(h => h.track_id).filter(Boolean);
        dbHiddenIds.forEach(id => hiddenIdsRef.current.add(id));

        // A SKIP USED TO BUY EXACTLY ONE DAY, HOWEVER MANY TIMES YOU SKIPPED.
        //
        // The old rule was a flat 24 hours: skip something, it leaves the feed
        // until tomorrow, then it is eligible again. Skip it again tomorrow and
        // it rests another day. A track you have rejected eight times comes
        // back on the ninth morning exactly like one you skipped once by
        // accident, which is the whole of "I always skip them and they keep
        // coming back".
        //
        // The rest now grows with the count that record_skip() keeps. One skip
        // is still a day, because skipping once usually means not right now.
        // Four separate skips of the same song is not a mood, so it stops
        // coming back at all.
        if (offset === 0) {
          const { data: skipData } = await supabase
            .from('listener_feedback')
            .select('track_id, skip_count, updated_at')
            .eq('user_id', user.id)
            .eq('signal', 'skip')
            .order('updated_at', { ascending: false })
            .limit(500);
          // TRACKS THIS LISTENER HAS ALREADY HEARD, REPEATEDLY, THIS WEEK.
          //
          // Used below to keep them out of the curated lead block. A cold
          // start pick exists to introduce somebody to something. Once they
          // have played it five times it is not an introduction any more, it
          // is the song that opens the app every morning whether they want it
          // or not.
          supabase
            .from('listening_events')
            .select('track_id')
            .eq('user_id', user.id)
            .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
            .limit(2000)
            .then(({ data }) => {
              const tally = {};
              (data || []).forEach(r => {
                if (r.track_id) tally[r.track_id] = (tally[r.track_id] || 0) + 1;
              });
              heardOftenRef.current = new Set(
                Object.keys(tally).filter(id => tally[id] >= 3)
              );
            });

          const nowMs = Date.now();
          const REST_DAYS = [1, 7, 30];   // 1st, 2nd, 3rd skip; 4th is forever
          (skipData || []).forEach(r => {
            if (!r.track_id) return;
            const times = r.skip_count > 0 ? r.skip_count : 1;
            if (times >= 4) { skippedIdsRef.current.add(r.track_id); return; }
            const restMs = REST_DAYS[times - 1] * 24 * 60 * 60 * 1000;
            if (nowMs - new Date(r.updated_at).getTime() < restMs) {
              skippedIdsRef.current.add(r.track_id);
            }
          });
        }
        hiddenIds = [...new Set([...hiddenIdsRef.current, ...skippedIdsRef.current])];

        // ── Session re-rank ──────────────────────────────────────────────
        // get_ranked_feed reorders the stored candidate pool using what the
        // listener has done in the last 45 minutes. Only on the first page:
        // the function applies a random serendipity nudge, so calling it per
        // page would reshuffle between pages and produce duplicates. Deeper
        // pages continue on the stable stored ordering below.
        //
        // Any failure falls through to that same stored ordering, so a bad
        // RPC degrades to exactly today's behaviour rather than an empty feed.
        let rankedIds = null;
        if (offset === 0) {
          try {
            const { data: ranked, error: rankErr } = await supabase
              .rpc('get_ranked_feed', { p_limit: PAGE_SIZE });
            if (!rankErr && ranked?.length > 0) {
              rankedIds = ranked.map(r => ({ id: r.track_id, reason: r.reason }));
            }
          } catch {
            // Fall through to the stored ordering.
          }
        }

        if (rankedIds) {
          const idList = rankedIds.map(r => r.id);
          const { data: rankedTracks, error: rankedErr } = await supabase
            .from('tracks')
            .select(TRACK_COLUMNS)
            .in('id', idList)
            // Competition entries are not catalogue songs. See migration 233.
            .is('competition_id', null);

          if (rankedErr) console.error('[ForYou] ranked tracks query failed:', rankedErr.code, rankedErr.message, rankedErr.hint || '');

          if (rankedTracks?.length > 0) {
            // Restore the order the RPC returned. The `in` filter does not
            // preserve it and the order is the entire point here.
            const byId = Object.fromEntries(rankedTracks.map(t => [t.id, t]));
            const REASON_LABELS_RANKED = {
              from_following: 'Following', genre_match: 'Your genre',
              mood_match: 'Your mood', new_release: 'New release',
              hidden_gem: 'Hidden gem', trending: 'Trending',
              top_artist: 'Your fave', feat_following: 'Features who you follow',
              your_beats: 'Your kind of beat', recommended: 'For you',
              playlisted_artist: 'In your playlists', downloaded_artist: 'You downloaded them',
              editors_pick: "Editor's pick",
            };
            fetched = rankedIds
              .map(r => {
                const t = byId[r.id];
                if (!t || hiddenIdsRef.current.has(t.id)) return null;
                return {
                  ...t,
                  artist_name:  t.artists?.artist_name || 'Unknown',
                  artist_slug:  t.artists?.slug || null,
                  artist_image: t.artists?.profile_image_url || null,
                  artist_verified: t.artists?.is_verified === true,
                  reason:       r.reason || 'recommended',
                  reason_label: REASON_LABELS_RANKED[r.reason] || 'For you',
                };
              })
              .filter(Boolean);
          }
        }

        let recQuery = supabase
          .from('listener_recommendations')
          .select(`score, reason, tracks(${TRACK_COLUMNS})`)
          .eq('user_id', user.id)
          .order('score', { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1);

        if (hiddenIds.length > 0) {
          recQuery = recQuery.not('track_id', 'in', `(${hiddenIds.join(',')})`);
        }

        const { data: recData } = fetched.length > 0 ? { data: null } : await recQuery;

        if (recData?.length > 0) {
          const REASON_LABELS = {
            from_following: 'Following', genre_match: 'Your genre',
            mood_match: 'Your mood', new_release: 'New release',
            hidden_gem: 'Hidden gem', trending: 'Trending',
            top_artist: 'Your fave', feat_following: 'Features who you follow',
            your_beats: 'Your kind of beat', recommended: 'For you',
            playlisted_artist: 'In your playlists', downloaded_artist: 'You downloaded them',
            editors_pick: "Editor's pick",
          };
          fetched = recData.filter(r => r.tracks).map(r => ({
            ...r.tracks,
            artist_name:  r.tracks.artists?.artist_name || 'Unknown',
            artist_slug:  r.tracks.artists?.slug || null,
            artist_image: r.tracks.artists?.profile_image_url || null,
            artist_verified: r.tracks.artists?.is_verified === true,
            reason:       r.reason,
            reason_label: REASON_LABELS[r.reason] || 'For you',
          }));
        }
      }

      // The curated opening.
      //
      // This used to run only when the recommender returned nothing at all,
      // which in practice meant only a brand new listener ever saw it. Anyone
      // with a single recommendation row, which is everyone the nightly job
      // has ever scored, skipped it entirely, so the list built in
      // /admin/cold-start was invisible on the platform.
      //
      // Now it always leads the first page. Two cases:
      //
      //   no recommendations   the curated list fills the page, as before.
      //   recommendations      the first LEAD_PICKS picks lead, in the order
      //                        they were put in, and the recommender fills
      //                        the rest of the page behind them.
      //
      // The leading picks are held apart in `leadPicks` rather than pushed
      // into `fetched`, because `fetched` is shuffled and dealt out by artist
      // further down and the curated order is the whole point of this list.
      // They are re-joined at the very end.
      let leadPicks = [];
      if (offset === 0) {
        const { data: picks, error: picksErr } = await supabase
          .from('cold_start_picks')
          .select(`position, tracks(${TRACK_COLUMNS})`)
          .eq('is_active', true)
          .order('position');

        if (picksErr) console.error('[ForYou] cold start picks query failed:', picksErr.code, picksErr.message, picksErr.hint || '');

        const pickTracks = (picks || [])
          .map(p => p.tracks)
          // Not hidden, and not something they have already heard to death.
          // See heardOftenRef: a pick that keeps opening the app for somebody
          // who has played it five times is not introducing them to anything.
          .filter(t => t && t.is_published
            && !hiddenIdsRef.current.has(t.id)
            && !heardOftenRef.current.has(t.id))
          .map(t => ({
            ...t,
            artist_name:  t.artists?.artist_name || 'Unknown',
            artist_slug:  t.artists?.slug || null,
            artist_image: t.artists?.profile_image_url || null,
            reason:       'editors_pick',
            reason_label: "Editor's pick",
          }));

        if (pickTracks.length > 0) {
          // ROTATE, DO NOT ALWAYS START AT ONE.
          //
          // Taking picks 1 to 4 every time means the same song opens the app
          // on every refresh. That track then collects every first play on the
          // platform, its engagement score runs away from everything else, and
          // the feed genuinely does become rigged towards it. It also just
          // gets irritating.
          //
          // So the window moves. The whole list still gets shown, in the order
          // it was built, it just starts somewhere different each time and
          // wraps around, so no pick is permanently first and none is
          // permanently unseen. Random rather than a stored cursor because a
          // cursor is one more thing to keep per listener for no gain here.
          const start = Math.floor(Math.random() * pickTracks.length);
          const rotate = (list, n) => list.slice(n).concat(list.slice(0, n));
          const rotated = rotate(pickTracks, start);

          if (fetched.length === 0) {
            // Nothing from the recommender: the curated list is the feed.
            fetched = rotated.slice(0, PAGE_SIZE);
          } else {
            // THE ROTATION ONLY WORKS IF THE WINDOW IS SMALLER THAN THE LIST.
            //
            // The note above is right that the window should move so no pick
            // is permanently first. It quietly assumed a long list. With five
            // active picks and a window of four, every load leads with four of
            // the same five songs: the rotation changes their ORDER and almost
            // nothing else.
            //
            // That is how one track opened the app six times in a day for the
            // same listener. Nothing was rigged and nothing was broken; the
            // window had simply grown to nearly the size of the list.
            //
            // Never more than half the list, so there is always something to
            // rotate THROUGH, and at least one so a short list still leads.
            const window = Math.max(1, Math.min(LEAD_PICKS, Math.floor(rotated.length / 2)));
            leadPicks = rotated.slice(0, window);
            // A pick the recommender also chose must not appear twice, and the
            // curated position wins.
            const leadIds = new Set(leadPicks.map(t => t.id));
            fetched = fetched.filter(t => !leadIds.has(t.id));
          }
        }
      }

      // The curated picks already count towards the page, so the top-up asks
      // for what is left after them. Without this the first page would come
      // back LEAD_PICKS cards longer than every other page.
      const pageRoom = PAGE_SIZE - leadPicks.length;

      if (fetched.length < pageRoom) {
        const existingIds = fetched.map(t => t.id);
        // Combine with hidden IDs, and the leading picks, so the fallback
        // query cannot hand back a track that is already on the page.
        // Plus what this feed has already dealt (the most recent 150, to keep
        // the request a sensible length), so a later page cannot repeat it.
        const alreadyDealt = [...seenIdsRef.current].slice(-150);
        const allExcludeIds = [...new Set([...existingIds, ...leadPicks.map(t => t.id), ...hiddenIds, ...alreadyDealt])];
        // Mix: half by engagement, half by recency so new releases get exposure
        const halfPage = Math.ceil((pageRoom - fetched.length) / 2);
        const existingIdsStr = allExcludeIds.length > 0 ? `(${allExcludeIds.join(',')})` : null;

        let recentQuery = supabase.from('tracks')
          .select(TRACK_COLUMNS)
          .eq('is_published', true).is('competition_id', null)
          .order('created_at', { ascending: false })
          .limit(halfPage);
        if (existingIdsStr) recentQuery = recentQuery.not('id', 'in', existingIdsStr);

        // Fallback: mix engagement + recency so new users get a meaningful feed.
        // Ordered by engagement_score, which as of migration 60 has a single
        // writer (the nightly update-engagement-scores job, normalised 0-100).
        // Before that three functions fought over this column and it drifted
        // through the day, so stream_count was the safer proxy. It is no
        // longer, stream_count ignores likes, comments and downloads entirely.
        // stream_count stays as the tiebreak for tracks not yet scored.
        let topQuery = supabase.from('tracks')
          .select(TRACK_COLUMNS)
          .eq('is_published', true).is('competition_id', null)
          .order('engagement_score', { ascending: false, nullsFirst: false })
          .order('stream_count', { ascending: false })
          .limit(pageRoom - fetched.length);

        const [{ data: recentTracks, error: recentErr }, { data: topTracks, error: topErr }] =
          await Promise.all([recentQuery, topQuery]);

        // This fallback is the last line of defence for this page. When it
        // failed silently the feed was empty with a clean console, which is
        // exactly how the ambiguous artists embed hid for so long.
        if (recentErr) console.error('[ForYou] recent fallback query failed:', recentErr.code, recentErr.message, recentErr.hint || '');
        if (topErr)    console.error('[ForYou] top fallback query failed:', topErr.code, topErr.message, topErr.hint || '');

        // Merge deduped
        const seen = new Set(existingIds);
        const merged = [];
        for (const t of [...(recentTracks || []), ...(topTracks || [])]) {
          if (!seen.has(t.id)) { seen.add(t.id); merged.push(t); }
        }

        let query = { then: (fn) => fn({ data: merged.slice(0, pageRoom - fetched.length) }) };
        const { data: trending } = await query;
        fetched = [...fetched, ...(trending || []).map(t => ({
          ...t,
          artist_name:  t.artists?.artist_name || 'Unknown',
          artist_slug:  t.artists?.slug || null,
          artist_image: t.artists?.profile_image_url || null,
          reason: 'trending',
        }))];
      }

      // Stories from followed artists used to be dealt into the feed every 5 tracks. They're off: For You opens
      // on music and stays music (a story card has no song, so the first thing you met could be silence).
      // A followed artist's story still shows as the ring on their name, one tap away.
      if (STORIES_IN_FEED && offset === 0 && user) {
        try {
          const { data: follows } = await supabase
            .from('follows').select('artist_id').eq('follower_id', user.id).limit(20);
          if (follows?.length) {
            const artistIds = follows.map(f => f.artist_id);
            const { data: stories } = await visibleNow(
              supabase
                .from('artist_stories')
                .select('id, media_url, media_type, caption, expires_at, view_count, artist_id, artists(id, artist_name, slug, profile_image_url)')
                .in('artist_id', artistIds))
              .order('created_at', { ascending: false })
              .limit(10);
            if (stories?.length) {
              // Group by artist
              const byArtist = {};
              stories.forEach(s => {
                const aid = s.artist_id;
                if (!byArtist[aid]) byArtist[aid] = { artist: s.artists, stories: [] };
                byArtist[aid].stories.push(s);
              });
              // Build story cards and splice every 5 tracks
              const storyCards = Object.values(byArtist).map(g => ({
                _type: 'story',
                _id: `story-${g.artist.id}`,
                artist: g.artist,
                stories: g.stories,
              }));
              let result = [...fetched];
              storyCards.forEach((card, i) => {
                const pos = Math.min((i + 1) * 5, result.length);
                result.splice(pos, 0, card);
              });
              fetched = result;
            }
          }
        } catch {}
      }

      // Never deal a track twice in one feed, and never a hidden or recently
      // skipped one, whichever source it came from.
      const keep = (t) => t && (t._type === 'story' || (t.id
        && !seenIdsRef.current.has(t.id)
        && !hiddenIdsRef.current.has(t.id)
        && !skippedIdsRef.current.has(t.id)));
      fetched = fetched.filter(keep);
      leadPicks = leadPicks.filter(keep);
      const dealtNow = new Set();
      fetched = fetched.filter(t => t._type === 'story' || (dealtNow.has(t.id) ? false : (dealtNow.add(t.id), true)));
      leadPicks.forEach(t => seenIdsRef.current.add(t.id));
      fetched.forEach(t => { if (t._type !== 'story') seenIdsRef.current.add(t.id); });

      // Shuffle so feed feels fresh on every open
      if (offset === 0) {
        for (let i = fetched.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [fetched[i], fetched[j]] = [fetched[j], fetched[i]];
        }
      }

      // Spread first, then put the curated picks back on the front in the
      // order they were chosen, then mark the swipe hint, so the hint lands on
      // whatever card actually ends up first. The picks are deliberately not
      // shuffled and not dealt out by artist: an ordered opening is the point.
      // THE CURATED PICKS ARE THE FALLBACK, NOT THE FRONT PAGE.
      //
      // cold_start_picks exists for the listener the recommender cannot help
      // yet: brand new, no history, nothing to go on. For everybody else the
      // algorithm is supposed to drive discovery, and a hand-picked list sat
      // in front of it was quietly overriding that every single load.
      //
      // The fallback branch above already does the right thing: with nothing
      // from the recommender the curated list simply IS the feed. This is the
      // other half. When the recommender DID return something, its choices
      // lead, and a pick is slipped in a few cards down as seasoning rather
      // than as the opening statement.
      //
      // AFTER_LEAD is deliberately past the first screen. A pick that lands at
      // position one is the thing somebody opens the app to, which is how one
      // track opened it six times in a day for the same listener.
      const AFTER_LEAD = 3;
      const ordered = spreadByArtist(fetched);
      let spread;
      if (leadPicks.length === 0) {
        spread = ordered;
      } else if (ordered.length <= AFTER_LEAD) {
        // Too little from the recommender to bury anything behind. Fall back
        // to the old behaviour rather than hiding the picks completely.
        spread = [...leadPicks, ...ordered];
      } else {
        spread = [
          ...ordered.slice(0, AFTER_LEAD),
          ...leadPicks,
          ...ordered.slice(AFTER_LEAD),
        ];
      }
      if (offset === 0 && spread.length > 0) spread[0]._isFirst = true;
      if (offset === 0) setTracks(spread);
      else setTracks(prev => [...prev, ...spread]);
    } catch (err) {
      // This catch used to swallow everything and leave the feed empty, so a
      // thrown query looked exactly like "no music available". Every other
      // page worked, which made it look like a data problem when it was not.
      console.error('ForYou load error:', err, err?.message, err?.details, err?.hint);
      if (offset === 0) setLoadError(err?.message || 'Could not load your feed.');
    }
    setLoading(false);
    setLoadingMore(false);
  }, [user]);

  useEffect(() => { loadTracks(0); }, [loadTracks]);

  // If the whole chain failed and the feed is empty, fall back to plain
  // published tracks. Recommendations, ranking and cold start are all
  // improvements on top of "show the music"; none of them should be able to
  // take the music away.
  useEffect(() => {
    if (loading || tracks.length > 0 || !loadError) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('tracks')
        .select(TRACK_COLUMNS)
        .eq('is_published', true).is('competition_id', null)
        .order('created_at', { ascending: false })
        .limit(30);
      if (cancelled || !data?.length) return;
      setTracks(data.map(t => ({
        ...t,
        artist_name:  t.artists?.artist_name || 'Unknown',
        artist_slug:  t.artists?.slug || null,
        artist_image: t.artists?.profile_image_url || null,
        reason_label: 'New',
      })));
      setLoadError('');
    })();
    return () => { cancelled = true; };
  }, [loading, tracks.length, loadError]);

  useEffect(() => {
    // Measured against the filtered list, because that is what the viewer is
    // moving through. Against the raw list, a feed heavy in podcasts or beats
    // would stop fetching while the viewer was three cards from the end of
    // what they can actually see.
    if (idx >= filteredTracks.length - 3 && !loadingMore && tracks.length > 0) loadTracks(tracks.length);
  }, [idx, filteredTracks.length, tracks.length, loadingMore, loadTracks]);

  // SIGN THE CARD THAT IS ON SCREEN, NOT JUST THE ONE AFTER IT.
  //
  // PlayerContext signs ahead too, but only once a queue exists, which is at
  // the moment of the tap. So the very first track of a cold load was signed
  // from scratch while the listener waited, and that is a measured second on
  // a Johannesburg connection: the whole reason the first song is slow to
  // start when nothing else is.
  //
  // This fires as soon as the feed has rendered, which is the earliest a
  // browser can know what to sign, and it batches the visible card and the two
  // behind it into one request rather than three. By the time anybody presses
  // anything, playbackSrc() has the URL in hand and assignPlaybackSrc never
  // awaits.
  //
  // Free of charge when REACT_APP_PRIVATE_AUDIO is unset: warmStreamUrls
  // returns immediately and asks for nothing.
  useEffect(() => {
    const ids = filteredTracks
      .slice(Math.max(0, idx), Math.max(0, idx) + 3)
      .map(t => t?.id)
      .filter(Boolean);
    if (ids.length) warmStreamUrls(ids);
  }, [idx, filteredTracks]);

  // Preload next track's audio so it starts instantly when swiped to
  useEffect(() => {
    const next = filteredTracks[idx + 1];
    if (next?.file_url && !next.youtube_url && !preloadedRef.current.has(next.id)) {
      preloadedRef.current.add(next.id);
      // Resolved rather than read straight off the row, so this keeps working
      // when feelz-samples goes private. With REACT_APP_PRIVATE_AUDIO unset it
      // resolves to file_url synchronously enough to be the same preload.
      resolveStreamSrc(next).then(src => {
        if (!src) return;
        const audio = new Audio();
        audio.preload = 'metadata';
        audio.src = src;
      });
    }
  }, [idx, tracks]);

  // Single source of truth for playback, fires when idx changes
  const lastPlayedIdx = React.useRef(-1);
  // Reset lastPlayedIdx when the track at current idx changes (e.g. after hide)
  const currentTrackId = filteredTracks[idx]?.id;
  React.useEffect(() => {
    // If the track at current index changed (hide removed it), force playback
    if (lastPlayedIdx.current === idx) lastPlayedIdx.current = -1;
  }, [currentTrackId]); // eslint-disable-line

  const hasUserGestured = React.useRef(false);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const [showTapToPlay, setShowTapToPlay] = useState(false);

  // Show tap-to-play prompt on iOS until first gesture
  useEffect(() => {
    if (isIOS && filteredTracks.length > 0 && !hasUserGestured.current) {
      setShowTapToPlay(true);
    }
  }, [filteredTracks.length]); // eslint-disable-line

  // True once playback has been started FROM this feed. Used below to decide
  // whether a track the player moved to on its own belongs to this feed.
  const startedHereRef = React.useRef(false);

  const unlockAndPlay = () => {
    hasUserGestured.current = true;
    setShowTapToPlay(false);
    const item = filteredTracks[idx];
    if (item && item.file_url) {
      window.__feelz_play_source = 'for_you';
      // Stamped so PlayerContext can tell a fresh click from a stale global.
      window.__feelz_play_source_at = Date.now();
      startedHereRef.current = true;
      const playableQueue = filteredTracks.filter(t => t?.file_url);
      playTrack(item, playableQueue);
      lastPlayedIdx.current = idx;
      setIsMinimized(true);
    }
  };

  useEffect(() => {
    if (!filteredTracks.length) return;
    const item = filteredTracks[idx];
    if (!item || item._type === 'story') return;
    if (idx === lastPlayedIdx.current) return;
    // Already the playing track, nothing to start. This matters because
    // playTrack treats a second call for the current track as play/pause, so
    // without this line every time the card caught up to the player (lock
    // screen next, headset next, track ended) the page would immediately
    // pause the song it had just caught up to.
    if (item.id && item.id === currentTrack?.id) { lastPlayedIdx.current = idx; return; }
    // iOS: skip useEffect auto-play until unlocked via tap or swipe
    if (isIOS && !hasUserGestured.current) return;
    lastPlayedIdx.current = idx;
    if (item.file_url) {
      window.__feelz_play_source = 'for_you';
      // Stamped so PlayerContext can tell a fresh click from a stale global.
      window.__feelz_play_source_at = Date.now();
      startedHereRef.current = true;
      const playableQueue = filteredTracks.filter(t => t?.file_url);
      playTrack(item, playableQueue);
      setIsMinimized(true);
    }
  }, [idx, filteredTracks]); // eslint-disable-line

  // ── Keeping the card in step with the player ──────────────────────────
  //
  // Three things move the audio without this page being touched: the track
  // ending, next from the lock screen / headset / car, and PlayerContext
  // quietly appending suggestions when the queue runs low
  // (extendQueueWithSuggestions). The old version only looked the track up in
  // this feed's own list, so the third case, which is the common one after a
  // few tracks, always came back -1 and the card sat on the song that had
  // finished while the audio carried on. That is the "next changes the song
  // but not the page" report.
  //
  // So: if the player is on something this feed knows, move to it. If it is on
  // something appended behind our back, adopt that track into the feed and move
  // to it, so the card, the credits, the comments and the like button all
  // describe what is actually in the speakers.
  useEffect(() => {
    if (!currentTrack?.id || !filteredTracks.length) return;

    const known = filteredTracks.findIndex(t => t?.id === currentTrack.id);
    if (known > -1) {
      if (known !== idx) setIdx(known);
      return;
    }

    // Unknown track. Only adopt it if this feed is what started playback , 
    // otherwise the player is being driven from somewhere else and the feed
    // should stay where the person left it.
    if (!startedHereRef.current) return;
    if (!currentTrack.file_url) return;

    // It also has to belong under the filter the person is looking at.
    const passesFilter =
      feedFilter === 'all' ||
      (feedFilter === 'music' && !currentTrack.is_beat) ||
      (feedFilter === 'beats' && !!currentTrack.is_beat);
    if (!passesFilter) return;

    const newIdx = filteredTracks.length;   // it lands at the end
    setTracks(prev => (prev.some(t => t?.id === currentTrack.id) ? prev : [...prev, currentTrack]));
    setIdx(newIdx);
  }, [currentTrack?.id]); // eslint-disable-line

  const trackStartTime = React.useRef(null);

  const goTo = useCallback((newIdx) => {
    if (newIdx < 0 || newIdx >= tracks.length) return;
    // Capture listen depth for the track being left
    const currentItem = filteredTracks[idx];
    if (currentItem && user && trackStartTime.current) {
      const elapsed = (Date.now() - trackStartTime.current) / 1000;
      const duration = currentItem.duration || 180;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      // Log as implicit signal: < 10% = skip, > 70% = deep listen
      if (pct < 10 && elapsed < 15 && !hiddenIdsRef.current.has(currentItem.id)) {
        // Quick skip, negative signal, record in listener_feedback. Never for
        // a hidden song: this upsert shares its row with "not interested", and
        // writing "skip" over it is what brought hidden songs back.
        skippedIdsRef.current.add(currentItem.id);
        // THROUGH record_skip SO REPEATS ACCUMULATE.
        //
        // This was an upsert, which overwrites. The row holds one skip per
        // listener per track, so skipping the same song twenty times left the
        // same single row behind and the engine could not tell the twentieth
        // from the first.
        //
        // Incrementing from here would mean reading the row, adding one and
        // writing it back, and skips arrive in bursts, so the next one lands
        // in the gap and the count drifts low with nothing reporting it. The
        // function does it in one statement instead, and refuses to write over
        // a 'not_interested' row, which is the guard the ref below is also
        // doing. Belt and braces on the bug that brought hidden songs back.
        reportFeedbackWrite('skip', supabase.rpc('record_skip', {
          p_track_id:   currentItem.id,
          p_artist_id:  currentItem.artist_id,
          p_listen_pct: pct,
        }));
      } else if (pct >= 70 && !hiddenIdsRef.current.has(currentItem.id)) {
        // Deep listen, positive signal
        reportFeedbackWrite('deep listen', supabase.from('listener_feedback').upsert({
          user_id:    user.id,
          track_id:   currentItem.id,
          artist_id:  currentItem.artist_id,
          signal:     'deep_listen',
          listen_pct: pct,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,track_id' }));
      }
    }
    hasUserGestured.current = true;
    trackStartTime.current = Date.now();
    // iOS fix: call playTrack synchronously here (inside user gesture)
    // rather than waiting for the useEffect to fire after setIdx
    const nextItem = filteredTracks[newIdx];
    if (nextItem && nextItem.file_url && nextItem._type !== 'story') {
      window.__feelz_play_source = 'for_you';
      // Stamped so PlayerContext can tell a fresh click from a stale global.
      window.__feelz_play_source_at = Date.now();
      startedHereRef.current = true;
      const playableQueue = filteredTracks.filter(t => t?.file_url);
      playTrack(nextItem, playableQueue);
      lastPlayedIdx.current = newIdx;
    }
    setIdx(newIdx);
    setDragOffset(0);
  }, [tracks.length, filteredTracks, idx, user, playTrack]);

  const onTouchStart = useCallback((e) => {
    touchStartY.current = e.touches[0].clientY;
    touchStartX.current = e.touches[0].clientX;
    touchStartT.current = Date.now();
    lastY.current = e.touches[0].clientY;
    dragging.current = false;
    dragYRef.current = 0;
    velocityRef.current = 0;
  }, []);

  const onTouchMove = useCallback((e) => {
    if (touchStartY.current === null) return;
    const dy = e.touches[0].clientY - touchStartY.current;
    const dx = e.touches[0].clientX - touchStartX.current;
    if (!dragging.current) {
      if (Math.abs(dx) > Math.abs(dy)) return;
      dragging.current = true;
    }
    e.preventDefault();
    // Track velocity: px per ms over last move
    const now = Date.now();
    const dt  = now - touchStartT.current;
    if (dt > 0) velocityRef.current = (e.touches[0].clientY - lastY.current) / Math.max(dt, 16);
    lastY.current = e.touches[0].clientY;
    touchStartT.current = now;
    dragYRef.current = dy;
    // Clamp at boundaries, resist pulling past first/last card
    let clamped = dy;
    if (idx === 0 && dy > 0) clamped = dy * 0.12; // rubber band top
    if (idx >= filteredTracks.length - 1 && dy < 0) clamped = dy * 0.12; // rubber band bottom
    setDragOffset(clamped * 0.35);
  }, []);

  const onTouchEnd = useCallback(() => {
    if (!dragging.current) return;
    const dy  = dragYRef.current;
    const vel = velocityRef.current; // px/ms, negative = moving up (next)
    // Fast flick (>0.3px/ms) only needs 20px. Slow drag needs full threshold.
    const speed     = Math.abs(vel);
    const threshold = speed > 0.3 ? 20 : SWIPE_THRESHOLD;
    if      (dy < -threshold && idx < filteredTracks.length - 1) goTo(idx + 1);
    else if (dy >  threshold && idx > 0) goTo(idx - 1);
    else setDragOffset(0);
    dragging.current = false;
    touchStartY.current = null;
    velocityRef.current = 0;
  }, [idx, goTo]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowUp')   goTo(idx - 1);
      if (e.key === 'ArrowDown') goTo(idx + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, goTo]);

  // Mouse wheel / trackpad scroll on desktop
  //
  // The listener is on WINDOW, not on the feed, because the feed is a stack of
  // absolutely positioned cards with nothing for the browser to scroll, the
  // wheel has to be caught globally and turned into "next song".
  //
  // The cost of that is every other panel on the page. Scrolling the card on
  // the right was flipping the song instead of scrolling the card, and the
  // preventDefault below meant it could not scroll at all. So anything that
  // does its own scrolling marks itself with data-feelz-scroll and keeps its
  // wheel events. One attribute, checked in one place, rather than a list of
  // selectors here that goes stale the next time a panel is added.
  const wheelLocked = React.useRef(false);
  useEffect(() => {
    const onWheel = (e) => {
      const t = e.target;
      if (t && t.nodeType === 1 && t.closest && t.closest('[data-feelz-scroll]')) return;
      e.preventDefault();
      if (wheelLocked.current) return;
      wheelLocked.current = true;
      if (e.deltaY > 30)       goTo(idx + 1); // scroll down = next
      else if (e.deltaY < -30) goTo(idx - 1); // scroll up = prev
      // Debounce, prevent rapid firing on trackpad momentum
      setTimeout(() => { wheelLocked.current = false; }, 600);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [idx, goTo]);

  // ── ONE LIST. THIS WAS TWO, AND THE FEED WAS SHOWING THE WRONG TRACKS ──
  //
  // visibleRange was built from `tracks`, every position and key in the render
  // loop read `tracks[i]`, and the music card read `filteredTracks[i]`. Those
  // are two arrays of different lengths indexed by the same i.
  //
  // With one podcast in the list, everything after it was off by one: the card
  // on screen and the audio playing were different tracks. idx, goTo, the
  // playable queue and the swipe bounds all ran on filteredTracks while the
  // card positions ran on tracks, so they disagreed about what track 7 even
  // was. The podcast was the visible symptom; the misalignment was the bug,
  // and it applied to the beats filter too.
  //
  // filteredTracks is the feed now, everywhere. It keeps story cards, because
  // a story row has no is_podcast and no is_beat, so it survives every filter.
  const visibleRange = useMemo(() => {
    const start = Math.max(0, idx - 1);
    const end   = Math.min(filteredTracks.length - 1, idx + PRELOAD_AHEAD);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [idx, filteredTracks.length]);

  const vh = window.innerHeight;

  if (loading) return (
    <div className="fixed inset-0 bg-black flex flex-col items-center justify-center">
      <Sparkles className="w-8 h-8 text-purple-400 mb-3" />
      <p className="text-sm text-white/40">Building your feed…</p>
    </div>
  );

  if (!tracks.length) return (
    <div className="fixed inset-0 bg-black flex flex-col items-center justify-center px-8 text-center">
      <Sparkles className="w-10 h-10 text-white/10 mb-4" />
      <p className="text-white/40 text-sm mb-2">No tracks yet</p>
      <button onClick={() => navigate('/browse')}
        className="mt-3 px-5 py-2.5 bg-white text-black rounded-xl text-sm font-semibold">Explore Music</button>
    </div>
  );

  return (
    <>
    {/* The PC-only card. A sibling of the feed, never a child of it: the card
        stack is translated as one block on every swipe, so anything inside it
        would slide away with the feed. */}
    <HomeAsideCard />

    <div
      // Positioning moved from inline style to classes so the breakpoints are
      // real media queries. The old version read window.innerWidth once at
      // render and never again, so resizing a browser window left the feed
      // under the sidebar until something else forced a re-render.
      //   md:left-64      clears the 256px desktop sidebar
      //   xl:right-[380px] clears the aside card, which only exists at xl
      className="fixed top-0 bottom-0 left-0 right-0 md:left-64 xl:right-[380px] bg-black overflow-hidden"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      style={{
        touchAction: 'none',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      <Helmet><title>For You · Feelz Machine</title><link rel="icon" href="/favicon.ico" /><link rel="apple-touch-icon" href="/logo192.png" /></Helmet>

      {/* Card stack */}
      <div
        className="relative w-full h-full"
        style={{
          transform: `translateY(${-idx * vh + dragOffset}px)`,
          // Snappy spring, 0.2s feels instant, still smooth
          transition: dragging.current ? 'none' : 'transform 0.2s cubic-bezier(0.32,0.72,0,1)',
          willChange: 'transform',
        }}
      >
        {visibleRange.map(i => {
          const item = filteredTracks[i];
          const isStoryCard = item?._type === 'story';
          const isCurrentCard = i === idx;
          const isDraggingDown = dragOffset > 0;
          const isDraggingUp   = dragOffset < 0;
          // Current card scales down slightly while dragging, confirms gesture
          const scale = isCurrentCard && Math.abs(dragOffset) > 8
            ? Math.max(0.96, 1 - Math.abs(dragOffset) / (vh * 6))
            : 1;
          // Next/prev card fades in from edge as you drag toward it
          const isNextCard = i === idx + 1;
          const isPrevCard = i === idx - 1;
          const peekOpacity = isNextCard && isDraggingUp
            ? Math.min(1, Math.abs(dragOffset) / 80)
            : isPrevCard && isDraggingDown
              ? Math.min(1, dragOffset / 80)
              : isCurrentCard ? 1 : 0.6;
          return (
            <div key={item?.id ?? `slot-${i}`} className="absolute inset-x-0"
              style={{
                top: i * vh, height: vh,
                transform: `scale(${scale})`,
                opacity: peekOpacity,
                transition: dragging.current ? 'none' : 'transform 0.2s ease, opacity 0.2s ease',
                borderRadius: isCurrentCard && scale < 1 ? '16px' : '0',
                overflow: 'hidden',
              }}>
              {isStoryCard ? (
                <StoryFeedCard
                  item={item}
                  isActive={i === idx}
                  onOpen={() => setViewingStory({ artist: item.artist, stories: item.stories })}
                  navigate={navigate}
                />
              ) : (
                filteredTracks[i] ? <ForYouCard track={filteredTracks[i]} isActive={i === idx} user={user} navigate={navigate} onOpenSheet={setActiveSheet} onShare={setShareCard} onNext={() => setIdx(i + 1)} onHide={async (id) => {
                    hiddenIdsRef.current.add(id);
                    setTracks(prev => prev.filter(t => t.id !== id));
                    setIdx(prev => prev);
                    if (user) {
                      // THIS is the 400 in the console.
                      //
                      // It sent `created_at`, and listener_feedback has no such
                      // column, verified against the live API: every other
                      // column returns 200, created_at returns
                      // 42703 "column listener_feedback.created_at does not
                      // exist". The table's timestamp is updated_at, which is
                      // what the other three writes in this file use.
                      //
                      // It was hidden twice over: an awaited Supabase call
                      // returns { error } rather than throwing, so the empty
                      // `catch {}` never even ran, the error was simply
                      // discarded. Hiding a track from this card therefore
                      // never persisted, and the track returned next session.
                      //
                      // artist_id and listen_pct added to match the other hide
                      // path, so the recommender sees the same shape whichever
                      // control the person used.
                      const hidden = filteredTracks.find(t => t?.id === id);
                      reportFeedbackWrite('hide (card)', supabase.from('listener_feedback').upsert({
                        user_id:    user.id,
                        track_id:   id,
                        artist_id:  hidden?.artist_id ?? null,
                        signal:     'not_interested',
                        listen_pct: 0,
                        updated_at: new Date().toISOString(),
                      }, { onConflict: 'user_id,track_id' }));
                    }
                  }} queue={filteredTracks} queueIndex={i} storyArtists={storyArtists} seenStories={seenStories} onOpenStory={openStoryForArtist} /> : null
              )}
            </div>
          );
        })}
      </div>

      {/* Empty state for a filter that matched nothing. Without this, picking
          Beats when the loaded page happens to contain none just shows a
          blank screen with no explanation of why. */}
      {!loading && filteredTracks.length === 0 && (
        <div className="absolute inset-0 z-40 flex items-center justify-center px-8 pointer-events-none">
          <div className="text-center pointer-events-auto">
            <p className="text-white/50 text-sm mb-1">
              {feedFilter === 'beats' ? 'No beats in your feed right now.'
                : feedFilter === 'music' ? 'No songs in your feed right now.'
                : 'Nothing to show yet.'}
            </p>
            {feedFilter !== 'all' && (
              <button onClick={() => setFeedFilter('all')}
                className="text-xs text-lime-400 hover:text-lime-300 transition mt-1">
                Show everything instead
              </button>
            )}
          </div>
        </div>
      )}

      {/* Status bar gradient */}
      <div className="absolute top-0 inset-x-0 h-20 pointer-events-none z-30"
        style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0.5), transparent)' }} />

      {/* Transport, desktop only. Inside the feed container on purpose, so it
          spans the column and not the window, and so it stops where the card
          on the right begins. */}
      <FeedTransportBar
        track={filteredTracks[idx]}
        isPlaying={isPlaying}
        togglePlay={togglePlay}
        seek={seek}
        currentTime={currentTime}
        duration={duration}
        shuffle={shuffle}
        toggleShuffle={toggleShuffle}
        repeat={repeat}
        toggleRepeat={toggleRepeat}
        onPrev={() => goTo(idx - 1)}
        onNext={() => goTo(idx + 1)}
        hasPrev={idx > 0}
        hasNext={idx < filteredTracks.length - 1}
        nextTitle={filteredTracks[idx + 1]?.title || ''}
      />

      {/* Feed filter tabs, fixed so they never move. Centered on the
          content column, not the full viewport: on mobile there's no
          sidebar so those are the same thing, but on desktop the sidebar
          eats 256px off the left, so viewport-center and content-center
          are different points.

          The column is bounded on BOTH sides now. Sidebar 256 → shift right
          by half of it, 128. Aside card 380 → shift left by half of it, 190.
          At xl the two net out to 62px LEFT of centre, which is why the pill
          was sitting to the right of the record until this line existed. */}
      <div className="fixed left-1/2 -translate-x-1/2 md:left-[calc(50%+128px)] xl:left-[calc(50%_-_62px)] z-[55] flex space-x-1 rounded-full p-0.5"
        style={{
          top: 'calc(max(env(safe-area-inset-top, 0px), 14px) + 56px)',
          background: 'rgba(20,20,20,0.7)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
        }}>
        {[
          { id: 'all',    label: 'All' },
          { id: 'music',  label: 'Music' },
          { id: 'beats',  label: 'Beats' },
        ].map(f => (
          <button key={f.id} onClick={() => { setFeedFilter(f.id); setIdx(0); lastPlayedIdx.current = -1; }}
            className={`px-3 py-1 rounded-full text-xs font-bold transition ${
              feedFilter === f.id ? 'bg-white text-black' : 'text-white/50 hover:text-white/80'
            }`}>
            {f.label}
          </button>
        ))}
      </div>

      {/* "Your 2026" Wrapped, December to February, for anyone who has one.
          For You is where everyone lands (phone and desktop), and the Wrapped
          rail only lives on Home, so this is how listeners find theirs. Top
          left on the phone, where the top bar has nothing; on desktop it sits
          just right of the sidebar. */}
      {user && (
        <div className="fixed z-[61] left-4 md:left-[272px]"
          style={{ top: 'calc(max(env(safe-area-inset-top, 0px), 12px) + 4px)' }}>
          <WrappedPill userId={user.id} />
        </div>
      )}

      {/* Sign-in nudge for unauthenticated users. Not shown inside the phone
          preview on the sign-in page (src/pages/LoginPage.js), where the
          sign-in form is right next to it. */}
      {!user && !IN_PHONE_PREVIEW && (
        <div className="absolute inset-0 z-40 flex items-center justify-center px-6 pointer-events-none">
          <div className="w-full max-w-sm rounded-2xl overflow-hidden pointer-events-auto"
            style={{ background: 'rgba(10,10,10,0.85)', backdropFilter: 'blur(20px)', border: '1px solid rgba(255,255,255,0.1)' }}>
            <div className="px-5 py-4 flex items-center space-x-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-white">Join Feelz Machine</p>
                <p className="text-[11px] text-white/40 mt-0.5">Follow artists, like tracks & more</p>
              </div>
              <button onClick={() => navigate('/login')}
                className="flex-shrink-0 px-4 py-2 rounded-xl text-sm font-bold text-black transition active:scale-95"
                style={{ background: 'white' }}>
                Sign in
              </button>
            </div>
          </div>
        </div>
      )}

      {loadingMore && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30">
          <Loader className="w-4 h-4 animate-spin text-white/30" />
        </div>
      )}

      {/* Comment sheet, keyboard-aware wrapper component */}
      {activeSheet?.type === 'comments' && (
        <CommentSheetOverlay
          key={activeSheet.track?.id}
          track={activeSheet.track}
          user={user}
          focusComment={activeSheet.focusComment || null}
          onClose={() => setActiveSheet(null)}
        />
      )}

      {/* Playlist sheet, fixed overlay */}
      {activeSheet?.type === 'playlist' && (
        <div className="fixed inset-0 z-[800] flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setActiveSheet(null)}>
          {/* data-feelz-scroll: see the wheel handler. A long playlist list
              was scrolling the FEED behind it instead of itself. */}
          <div data-feelz-scroll onClick={e => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '480px',
              // Centred with air around it, not pinned to the bottom edge.
              // Pinned, the last row of a long playlist list sat under the
              // iPhone home bar, half drawn, with nothing saying there was
              // more. Centred, the sheet always has a visible top AND bottom,
              // so you can see where it ends.
              maxHeight: 'min(78dvh, calc(100dvh - 32px))',
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(10,10,10,0.98)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '24px',
            }}>
            <PlaylistSheet track={activeSheet.track} user={user} onClose={() => setActiveSheet(null)} navigate={navigate} />
          </div>
        </div>
      )}

      {/* ShareCard overlay */}
      {shareCard && (
        <ShareCard
          artist={shareCard.artist}
          track={shareCard.track}
          shareUrl={shareCard.url}
          onClose={() => setShareCard(null)}
        />
      )}

      {/* Full-screen story viewer, rendered at root level so fixed inset-0 takes full screen */}
      {viewingStory && (
        <ArtistStoryView
          stories={viewingStory.stories}
          artist={viewingStory.artist}
          onClose={() => setViewingStory(null)}
        />
      )}

      {/* iOS tap-to-play, positioned over the vinyl area (~center of screen minus 12vh) */}
      {showTapToPlay && (
        <div
          className="fixed inset-0 z-[900]"
          style={{ background: 'transparent' }}
          onClick={e => { e.stopPropagation(); unlockAndPlay(); }}
          onTouchEnd={e => { e.preventDefault(); e.stopPropagation(); unlockAndPlay(); }}
        >
          {/* Circle positioned to exactly match vinyl: center of screen offset by -12vh */}
          <div style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, calc(-50% - 6vh))',
            width: `min(calc(100vw - 120px), 42vh)`,
            height: `min(calc(100vw - 120px), 42vh)`,
            borderRadius: '50%',
            background: 'rgba(0,0,0,0.3)',
            backdropFilter: 'blur(4px)',
            border: '2px solid rgba(255,255,255,0.15)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}>
            <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
              <circle cx="26" cy="26" r="25" fill="rgba(255,255,255,0.15)" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5"/>
              <polygon points="21,16 21,36 38,26" fill="white"/>
            </svg>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', margin: 0 }}>Tap to play</p>
          </div>
        </div>
      )}
    </div>
    </>
  );
}
