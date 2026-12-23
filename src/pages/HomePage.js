import { coverUrl } from '../utils/coverUrl';
import { Helmet } from 'react-helmet-async';
import React, { useState, useEffect, useRef } from 'react';
import { screen } from '../utils/track';
import { supabase } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { useStreakContext } from '../contexts/StreakContext';
import { usePlayer } from '../contexts/PlayerContext';
import PreorderTag from '../components/PreorderTag';
import { Flame, Play, Pause, Music, MoreHorizontal, Disc, Sparkles, Users, Trophy, Compass, Headphones, Radio, Zap, ListMusic } from 'lucide-react';
import VerifiedBadge from '../components/VerifiedBadge';
import { useNavigate } from 'react-router-dom';
import TrackActionSheet from '../components/TrackActionSheet';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import PullToRefreshIndicator from '../components/PullToRefreshIndicator';
import { HomeSkeleton } from '../components/SkeletonLoader';
import { StoriesRail } from '../components/ArtistStories';
import WrappedRail from '../components/WrappedRail';
import { CollabRail } from '../components/CollaborationsSpotlight';
import WrappedCard from '../components/WrappedCard';
import OnThisDay from '../components/OnThisDay';
import { fetchArtistFallbackCovers, artistImage } from '../utils/artistAvatar';

function getArtistLimit(totalArtists) {
  if (totalArtists < 10) return 3;
  if (totalArtists < 50) return 2;
  return 1;
}

// How many cards a horizontal row tries to show before it stops looking thin.
const ROW_TARGET = 12;

// Artists of the Day. Must match SPOTLIGHT_PER_DAY in
// netlify/functions/daily-spotlight.js.
const SPOTLIGHT_PER_DAY = 3;

/**
 * Spread a row across artists WITHOUT letting it go half empty.
 *
 * The old limitPerArtist() was a plain filter, and every caller sliced the
 * list to its display length BEFORE filtering. So a row that fetched 8 tracks
 * and capped 2 per artist showed 4 cards when 3 artists had uploaded that
 * week. That is the empty-looking home page: the catalogue was there, the
 * filter threw it away and nothing backfilled.
 *
 * Now: first pass takes up to `max` per artist in the order given, which is
 * the diversity rule unchanged. If that leaves the row short of `target`, a
 * second pass adds the overflow back round robin, one per artist per lap, so
 * the row fills from the widest spread available instead of stopping.
 */
function diversify(items, totalArtists, target = ROW_TARGET) {
  const max   = getArtistLimit(totalArtists);
  const keyOf = (i) => i.artist_slug || i.artist_name || 'unknown';

  const counts = {};
  const picked = [];
  const overflowByArtist = {};

  for (const item of items || []) {
    const k = keyOf(item);
    counts[k] = (counts[k] || 0) + 1;
    if (counts[k] <= max) picked.push(item);
    else (overflowByArtist[k] = overflowByArtist[k] || []).push(item);
  }

  if (picked.length >= target) return picked.slice(0, target);

  const queues = Object.values(overflowByArtist);
  let addedThisLap = true;
  while (picked.length < target && addedThisLap) {
    addedThisLap = false;
    for (const q of queues) {
      if (!q.length) continue;
      picked.push(q.shift());
      addedThisLap = true;
      if (picked.length >= target) break;
    }
  }
  return picked.slice(0, target);
}

function formatNumber(n) {
  if (!n) return '0';
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
  return n.toString();
}

// ── One row of the home page ────────────────────────────────────────────────
//
// WHAT WAS WRONG
//
// Every row with a gradient got exactly the same treatment: full bleed, a
// hairline along the top and bottom, twenty pixels of padding, no corners. Put
// two of those next to each other and they do not read as two rows. They read
// as one tall block with a line through the middle of it, and that is before
// you notice that "You Haven't Heard This Yet" and "Trending" were both teal,
// so the colour did not separate them either.
//
// WHAT SEPARATES THEM NOW
//
// Two different shapes, alternating. A `band` row keeps the full bleed
// gradient. A plain row has no background at all and carries its colour as a
// short bar beside the title instead. Because they alternate, two rows of the
// same shape can never end up touching, and the eye gets a rhythm to count
// rather than a wall to scan.
//
// The gap between rows went from 32 to 48 pixels as well. On a phone, 32 was
// less than the height of one card, so the space between two rows read as
// padding inside one row rather than the end of anything.
const TONES = {
  amber:   { band: 'linear-gradient(135deg, rgba(120,53,15,0.18) 0%, rgba(30,20,10,0.4) 60%, transparent 100%)', line: 'rgba(245,158,11,0.12)', bar: '#F59E0B' },
  purple:  { band: 'linear-gradient(135deg, rgba(88,28,135,0.18) 0%, rgba(30,27,75,0.35) 60%, transparent 100%)', line: 'rgba(139,92,246,0.15)', bar: '#A78BFA' },
  teal:    { band: 'linear-gradient(135deg, rgba(13,148,136,0.15) 0%, rgba(10,30,30,0.4) 60%, transparent 100%)',  line: 'rgba(20,184,166,0.15)', bar: '#2DD4BF' },
  rose:    { band: 'linear-gradient(135deg, rgba(136,19,55,0.18) 0%, rgba(30,10,20,0.4) 60%, transparent 100%)',   line: 'rgba(244,63,94,0.15)',  bar: '#FB7185' },
  emerald: { band: 'linear-gradient(135deg, rgba(6,78,59,0.20) 0%, rgba(8,28,22,0.4) 60%, transparent 100%)',      line: 'rgba(16,185,129,0.15)', bar: '#34D399' },
};

function Section({ title, icon: Icon, onSeeAll, children, gradient, band = false }) {
  const t = TONES[gradient];
  const banded = band && t;
  return (
    <div
      className="mb-12"
      style={banded
        ? { borderRadius: 0, padding: '24px 0', background: t.band, borderTop: `1px solid ${t.line}`, borderBottom: `1px solid ${t.line}` }
        : {}}
    >
      <div className="flex items-center justify-between mb-3 px-6">
        <div className="flex items-center space-x-2">
          {/* The colour bar is what a plain row has instead of a background.
              Same identity, a fraction of the ink. */}
          {!banded && t && (
            <span className="w-[3px] h-3.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.bar }} />
          )}
          {Icon && <Icon className="w-3.5 h-3.5 text-white/30" />}
          <span className="section-label">{title}</span>
        </div>
        {onSeeAll && (
          <button onClick={onSeeAll} className="text-[10px] text-white/25 hover:text-white/50 transition uppercase tracking-wider font-semibold">
            See All →
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function NewReleaseBadge() {
  return (
    <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-bold tracking-widest uppercase bg-purple-600/90 text-white backdrop-blur z-10">
      NEW
    </span>
  );
}

function ReleaseDateBadge({ dateStr }) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  const now = new Date();
  const diffDays = Math.floor((now - d) / 86400000);
  if (diffDays > 30) return null;
  const label = diffDays === 0 ? 'Today' : diffDays === 1 ? 'Yesterday' : `${diffDays}d ago`;
  return (
    <span className="text-[9px] text-white/30 mt-0.5 block">{label}</span>
  );
}

function SquareCard({ item, itemList = [], isAlbum = false, showNew = false, onPlay, onMore, currentTrack, isPlaying }) {
  const navigate = useNavigate();
  const [imgLoaded, setImgLoaded] = useState(false);
  const isActive         = !isAlbum && currentTrack?.id === item.id;
  const isCurrentPlaying = isActive && isPlaying;

  return (
    <div className="flex-shrink-0 w-40 md:w-52 cursor-pointer group relative">
      <div
        className="aspect-square rounded-xl overflow-hidden bg-white/[0.06] mb-2 relative"
        onClick={() => isAlbum ? navigate(`/album/${item.slug || item.id}`) : onPlay(item, itemList)}
      >
        {/* One placement covers every rail on this page, Featured, New,
            Trending and the rest all render through this card. */}
        {!isAlbum && <PreorderTag track={item} />}
        {item.cover_artwork_url ? (
          <>
            {!imgLoaded && (
              <div className="absolute inset-0 bg-white/[0.06]">
                <div className="absolute inset-0" style={{
                  background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.04) 50%, transparent 100%)',
                  animation: 'skeleton-shimmer 1.4s infinite',
                }} />
              </div>
            )}
            <img
              src={coverUrl(item.cover_artwork_url, 400)}
              alt={item.title ? item.title.trim() : ''}
              loading="lazy"
              decoding="async"
              onLoad={() => setImgLoaded(true)}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              style={{ opacity: imgLoaded ? 1 : 0, transition: 'opacity 0.3s ease' }}
            />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white/10 to-white/5">
            {isAlbum ? <Disc className="w-8 h-8 text-white/20" /> : <Music className="w-8 h-8 text-white/20" />}
          </div>
        )}

        <div className={`absolute inset-0 flex items-center justify-center bg-black/40 transition rounded-xl ${
          isCurrentPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}>
          <div className="w-10 h-10 rounded-full bg-white/20 backdrop-blur flex items-center justify-center">
            {isCurrentPlaying
              ? <Pause className="w-5 h-5 text-white" />
              : <Play className="w-5 h-5 text-white ml-0.5" />}
          </div>
        </div>

        {isAlbum && (
          <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-black/60 text-white/60 backdrop-blur">
            {item.release_type?.toUpperCase() || 'ALBUM'}
          </div>
        )}
        {showNew && !isAlbum && <NewReleaseBadge />}

        <button
          onClick={(e) => { e.stopPropagation(); onMore(item); }}
          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 backdrop-blur flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
          aria-label={`More options for ${item.title}`}
        >
          <MoreHorizontal className="w-3.5 h-3.5 text-white" />
        </button>
      </div>

      <p className="text-sm font-medium text-white truncate">{item.title}</p>
      <button
        onClick={(e) => { e.stopPropagation(); if (item.artist_slug) navigate(`/artist/${item.artist_slug}`); }}
        className="text-xs text-white/40 truncate hover:text-white/70 transition text-left w-full block"
      >
        {item.artist_name}
      </button>
      {showNew && <ReleaseDateBadge dateStr={item._date || item.created_at} />}
    </div>
  );
}

const HERO_ACCENTS = {
  lime:   { text: '#C6FF3D', bg: 'linear-gradient(135deg, rgba(198,255,61,0.20) 0%, rgba(20,30,10,0.95) 100%)' },
  purple: { text: '#A78BFA', bg: 'linear-gradient(135deg, rgba(167,139,250,0.22) 0%, rgba(25,15,45,0.95) 100%)' },
  amber:  { text: '#FBBF24', bg: 'linear-gradient(135deg, rgba(251,191,36,0.20) 0%, rgba(40,25,5,0.95) 100%)' },
  rose:   { text: '#FB7185', bg: 'linear-gradient(135deg, rgba(251,113,133,0.20) 0%, rgba(45,12,20,0.95) 100%)' },
};

export default function HomePage() {
  // Counted so the sidebar can one day be ordered by what people
  // actually open, instead of by somebody's guess. screen() returns the
  // function that records how long they stayed.
  React.useEffect(() => screen('home'), []);

  const { user, artist } = useAuth();
  const { playTrack, currentTrack, isPlaying, togglePlay, replaceQueue } = usePlayer();
  const { discoveryStreak, recordDiscovery } = useStreakContext();
  const navigate = useNavigate();

  const [newReleases, setNewReleases]               = useState([]);
  // Sessions entries get their own row. They are left out of New Singles and
  // the other rows (is_competition_entry), so this is where they are seen.
  const [sessionsEntries, setSessionsEntries]       = useState([]);

  useEffect(() => {
    let cancelled = false;
    supabase.from('school_sessions_entries')
      .select('id, entrant_full_name, created_at, is_rejected, track:tracks(*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url))')
      .order('created_at', { ascending: false })
      .limit(30)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.warn('[home] sessions entries:', error.message); return; }
        const list = (data || [])
          .filter(e => !e.is_rejected && e.track && e.track.is_published)
          .map(e => ({
            ...e.track,
            artist_name: e.track.artists?.artist_name || e.entrant_full_name || 'Sessions entrant',
            artist_slug: e.track.artists?.slug || null,
            _isAlbum: false,
            _date: e.created_at,
          }));
        setSessionsEntries(list);
      });
    return () => { cancelled = true; };
  }, []);
  const [newAlbums, setNewAlbums]                   = useState([]);
  const [trending, setTrending]                     = useState([]);
  const [topArtists, setTopArtists]                 = useState([]);
  const [recommended, setRecommended]               = useState([]);
  const [hero, setHero]                             = useState(null);
  const [libraryPeek, setLibraryPeek]               = useState([]);
  const [topArtistCovers, setTopArtistCovers]      = useState(() => new Map());
  const [followedReleases, setFollowedReleases]     = useState([]);
  const [loading, setLoading]                       = useState(true);
  const [actionSheetTrack, setActionSheetTrack]     = useState(null);
  const [activeCompetitions, setActiveCompetitions] = useState([]);
  const [wrappedNotif, setWrappedNotif]             = useState(null);
  const [spotlightArtists, setSpotlightArtists]     = useState([]);
  const [unheardTracks, setUnheardTracks]           = useState([]);
  // Read by fetchRecommendations, which runs in a callback where the state
  // value would be whatever it was when that function was created.
  const unheardRef = useRef([]);
  const [weeklyDiscoveries, setWeeklyDiscoveries]   = useState(0);
  const [liveSessions, setLiveSessions]             = useState([]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Pools are deliberately deeper than the rows that display them. The
      // per-artist spread is applied to the pool and THEN cut to length, so a
      // row only runs short when the catalogue genuinely is.
      const [
        { data: recentTracks },
        { data: recentAlbums },
        { data: trendingRaw },
        { data: artists },
        { count: publishedArtistCount },
      ] = await Promise.all([
        supabase.from('tracks')
          .select('*, albums(title, cover_artwork_url, price), artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
          .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false).order('created_at', { ascending: false }).limit(60),
        supabase.from('albums')
          .select('*, artists!albums_artist_id_fkey(artist_name, slug, profile_image_url)')
          .eq('is_published', true).order('created_at', { ascending: false }).limit(40),
        supabase.from('tracks')
          .select('*, albums(title, cover_artwork_url, price), artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url, is_verified, tier)')
          .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false).order('engagement_score', { ascending: false }).limit(60),
        supabase.from('artists')
          .select('id, artist_name, slug, profile_image_url, is_verified, follower_count, display_follower_count, total_streams, tier')
          // The "must have a photo" filter has been lifted. An artist with
          // music has artwork, the cover of their last release, and showing
          // that is better than leaving them out of the platform's own
          // "Artists to Follow" row for want of a headshot. Over-fetched and
          // then trimmed below to the ones that have something to show, so
          // the row is never padded with empty circles.
          // Seed personas being wound down stop appearing here first, which is
          // the "gradual" in gradually decommissioning them: they keep playing
          // and stay in the Feelz Retail playlists, they just stop being
          // promoted as artists to follow. seed_status is NOT NULL with a
          // default of 'active' (migration 177), so this never drops a real
          // artist.
          .eq('seed_status', 'active')
          .order('display_follower_count', { ascending: false }).limit(48),
        // The tuning number for the spread. It used to be the LENGTH of the
        // query above, which is capped at 24, so a 200 artist platform was
        // being tuned as if it had 24 artists.
        supabase.from('artists')
          .select('id', { count: 'exact', head: true })
          .not('profile_image_url', 'is', null)
          .neq('profile_image_url', ''),
      ]);

      const normTrack = (list) => (list || []).map(t => ({
        ...t, artist_name: t.artists?.artist_name || 'Unknown Artist',
        artist_slug: t.artists?.slug || t.artist_slug || null,
      }));
      const normAlbum = (list) => (list || []).map(a => ({
        ...a, artist_name: a.artists?.artist_name || 'Unknown Artist',
        artist_slug: a.artists?.slug || null, _isAlbum: true,
      }));

      // Albums get their own dedicated row, no longer merged with singles
      const albumList = normAlbum(recentAlbums);

      // New Releases = tracks only, sorted by date. No slice here: diversify()
      // does the cutting, after the spread, so the row reaches its length.
      const trackList = normTrack(recentTracks)
        .map(t => ({ ...t, _isAlbum: false, _date: t.created_at }))
        .sort((a, b) => new Date(b._date) - new Date(a._date));

      const trendingBoosted = (trendingRaw || [])
        .map(t => ({
          ...t, artist_name: t.artists?.artist_name || 'Unknown Artist',
          artist_slug: t.artists?.slug || t.artist_slug || null,
          _boosted: (t.engagement_score || 0) * (
            t.artists?.tier === 'premium' ? 1.5 : t.artists?.tier === 'pro' ? 1.2 : 1
          ),
        }))
        .sort((a, b) => b._boosted - a._boosted);

      const artistCount = publishedArtistCount || (artists || []).length;
      setNewReleases(diversify(trackList, artistCount));
      // "Albums & EPs" means albums and EPs. Every release lives in the albums
      // table whatever it is called, and since the release type floors
      // (migrations 169 and 173) a two track release, or six versions of one
      // song, is correctly labelled a single. So this row was showing cards
      // with a SINGLE badge on them under a heading saying otherwise. Singles
      // have their own rows above this one.
      //
      // Filtered here rather than in the query on purpose: `not.in` in
      // PostgREST drops rows where release_type is null as well, and a release
      // with no type set should still show up as an album.
      setNewAlbums(diversify(
        albumList.filter(a => !['single', 'beat'].includes(a.release_type)),
        artistCount));
      setTrending(diversify(trendingBoosted, artistCount));
      // Photo first, release cover second, and anybody with neither is left
      // out. The row is 24 wide as it always was; the query now fetches 48 so
      // that dropping the empty ones does not leave it short.
      const artistList = artists || [];
      const artistFallbacks = await fetchArtistFallbackCovers(
        artistList.filter(a => !a.profile_image_url).map(a => a.id)
      );
      setTopArtistCovers(artistFallbacks);
      setTopArtists(
        artistList
          .filter(a => a.profile_image_url || artistFallbacks.has(a.id))
          .sort((a, b) => (a.profile_image_url ? 0 : 1) - (b.profile_image_url ? 0 : 1))
          .slice(0, 24)
      );

      // artistCount is passed down rather than read off topArtists state. The
      // setter above has not applied yet inside this function, so the old code
      // read [] here and tuned every personalised row as a zero artist site.
      if (user) {
        await Promise.all([
          fetchRecommendations(artistCount),
          fetchFollowedReleases(artistCount),
          fetchCompetitions(), fetchWrapped(), fetchLiveSessions(),
        ]);
      } else {
        await Promise.all([fetchCompetitions(), fetchLiveSessions()]);
      }
    } catch (err) {
      console.error('Failed to fetch:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchLiveSessions = async () => {
    try {
      // Live now first, then streams scheduled in the next week.
      const { data: sessions, error: sessErr } = await supabase
        .from('listening_sessions')
        .select('id, title, artist_id, status, scheduled_at, youtube_url, thumbnail_url')
        .or(`status.eq.live,and(status.eq.scheduled,scheduled_at.gte.${new Date(Date.now() - 3600e3).toISOString()},scheduled_at.lte.${new Date(Date.now() + 7 * 86400e3).toISOString()})`)
        .order('status', { ascending: true })
        .order('scheduled_at', { ascending: true, nullsFirst: true })
        .limit(10);

      // RLS policy may block the query, fail silently so the rest of the page loads
      if (sessErr) {
        console.warn('Live sessions unavailable:', sessErr.message);
        setLiveSessions([]);
        return;
      }

      if (!sessions || sessions.length === 0) { setLiveSessions([]); return; }

      // Enrich with artist data via separate query (avoids FK join 400 error)
      const artistIds = [...new Set(sessions.map(s => s.artist_id).filter(Boolean))];
      const { data: artists } = await supabase
        .from('artists')
        .select('id, artist_name, slug, profile_image_url')
        .in('id', artistIds);

      const artistMap = Object.fromEntries((artists || []).map(a => [a.id, a]));
      setLiveSessions(sessions.map(s => ({
        ...s,
        artist_name:  artistMap[s.artist_id]?.artist_name  || 'Unknown Artist',
        artist_slug:  artistMap[s.artist_id]?.slug         || null,
        artist_image: artistMap[s.artist_id]?.profile_image_url || null,
      })));
    } catch (err) { console.error('Live sessions fetch error:', err); }
  };


  const fetchCompetitions = async () => {
    try {
      const { data } = await supabase
        .from('competitions')
        .select('id, title, status, brief, prize_description, entries_close_at, voting_close_at, wheel_challenge, paid_collab')
        .in('status', ['open', 'voting'])
        .order('created_at', { ascending: false })
        .limit(4);
      setActiveCompetitions(data || []);
    } catch (err) { console.error('Competitions fetch error:', err); }
  };

  const fetchWrapped = async () => {
    if (!user) return;
    try {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const { data } = await supabase
        .from('notifications')
        // metadata, which this did not select.
        //
        // That is the whole reason the card on Home showed 0 streams, 0m and
        // 0 artists under a title saying "283 minutes well spent": the title
        // and message came through, and every number the card draws lives in
        // metadata, which was never fetched. The card read undefined and fell
        // back to zero for each of them.
        //
        // The notifications page selects * and has always shown the real
        // figures, which is why the same recap looked right there and empty
        // here.
        .select('id, title, message, metadata, created_at')
        .eq('user_id', user.id)
        .eq('type', 'monthly_wrapped')
        .gte('created_at', startOfMonth)
        .order('created_at', { ascending: false })
        .limit(1);
      if (data?.length > 0) setWrappedNotif(data[0]);
    } catch (err) { console.error('Wrapped fetch error:', err); }
  };

  const fetchFollowedReleases = async (artistCount = 0) => {
    try {
      // Get artist IDs the user follows
      const { data: follows } = await supabase
        .from('follows').select('artist_id').eq('follower_id', user.id);
      if (!follows?.length) return;

      const artistIds = follows.map(f => f.artist_id);

      // Get recent tracks from those artists
      const { data: tracks } = await supabase
        .from('tracks')
        .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
        .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false)
        .in('artist_id', artistIds)
        .order('created_at', { ascending: false })
        .limit(48);

      setFollowedReleases(diversify((tracks || []).map(t => ({
        ...t,
        artist_name: t.artists?.artist_name || 'Unknown Artist',
        artist_slug: t.artists?.slug || null,
      })), artistCount));
    } catch (err) { console.error('Followed releases error:', err); }
  };

  const fetchRecommendations = async (artistCount = 0) => {
    try {
      // 500, not 50.
      //
      // This limit was doing two jobs and only suited one of them. Fifty
      // streams is plenty to work out somebody's top three genres. It is not
      // enough to work out what they have already heard, and `listenedIds`
      // below is built from this same list, so the exclusion only covered the
      // fifty most recent plays. Anything heard before that was free to come
      // back as a recommendation. A regular listener was being recommended
      // songs they play often, under a heading that implies the opposite.
      const { data: streamData } = await supabase
        .from('streams').select('track_id, tracks(genre, mood)')
        .eq('user_id', user.id).limit(500);
      let genreTags = [], listenedIds = [];
      if (streamData?.length > 0) {
        const tagCounts = {};
        streamData.forEach(s => {
          const g = s.tracks?.genre; const m = s.tracks?.mood;
          if (g) tagCounts[g] = (tagCounts[g] || 0) + 1;
          if (m) tagCounts[m] = (tagCounts[m] || 0) + 1;
        });
        listenedIds = streamData.map(s => s.track_id).filter(Boolean);
        genreTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);
      }
      if (genreTags.length === 0) {
        const { data: prefData } = await supabase
          .from('user_profiles').select('genre_preferences').eq('user_id', user.id).maybeSingle();
        genreTags = prefData?.genre_preferences || [];
      }
      if (genreTags.length === 0) return;
      const orFilter = genreTags.map(t => `genre.eq.${t},mood.eq.${t}`).join(',');
      let query = supabase.from('tracks')
        .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
        .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false).or(orFilter)
        .order('engagement_score', { ascending: false }).limit(40);
      if (listenedIds.length > 0) query = query.not('id', 'in', `(${listenedIds.join(',')})`);
      const { data: recData } = await query;
      // Kept apart from "You Haven't Heard This Yet" rather than merged.
      //
      // The two rows were converging: both query published tracks, both order
      // by engagement_score, both exclude what you have streamed. The only
      // difference was that this one narrows to your top three tags. So the
      // highest-engagement unheard track in your favourite genre qualified for
      // both, and appeared in both, a few hundred pixels apart.
      //
      // They are different questions and worth keeping separate: one is "more
      // of what you like", the other is "something you have not tried". The
      // overlap was an accident of them sharing a sort key, not a sign that
      // one of them is redundant. So this drops anything the row above has
      // already shown, and the two stay distinct on the page.
      const alreadyShown = new Set(unheardRef.current.map(t => t.id));
      setRecommended(diversify((recData || [])
        .filter(t => !alreadyShown.has(t.id))
        .map(t => ({
          ...t, artist_name: t.artists?.artist_name || 'Unknown Artist',
          artist_slug: t.artists?.slug || null,
        })), artistCount));
    } catch (err) { console.error('Recommendations error:', err); }
  };

  // fetchFeaturedPlaylists() lived here, and the Artist Playlists row it fed
  // lived near the bottom of this page. Both have moved to the Browse page,
  // where somebody is already looking for something to put on. Two queries
  // per signed-in load, one of them with a second lookup for owner names,
  // gone from the home path entirely.

  // fetchSimilarArtists() lived here. It ran two queries on every signed in
  // load and wrote to similarArtists, which nothing on this page has
  // rendered since the row was removed. Same for the featured tracks query.
  // Both are gone: they were pure load time.

  useEffect(() => {
    fetchData();
  }, [user]);

  // ── Artists of the Day ────────────────────────────────────────────────────
  // Three now, not one. daily-spotlight.js writes up to SPOTLIGHT_PER_DAY rows
  // per user per day (migration 136 widened the unique key to include
  // artist_id, which is what previously made a second row impossible).
  //
  // The fallback matters as much as the picks. If the nightly function has not
  // run for this user yet, a brand new account, or a listener outside the 60
  // day active window, the row used to be simply absent. It now fills from the
  // same pool the function draws from, so the section is never a blank.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const fetchSpotlight = async () => {
      const today = new Date().toISOString().split('T')[0];

      const { data } = await supabase
        .from('daily_artist_spotlight')
        .select('artist_id, artists(id, artist_name, slug, profile_image_url, total_streams, follower_count, is_verified)')
        .eq('user_id', user.id)
        .eq('spotlight_date', today)
        .limit(SPOTLIGHT_PER_DAY);

      const picked = (data || []).map(r => r.artists).filter(Boolean);
      if (picked.length >= SPOTLIGHT_PER_DAY) {
        if (!cancelled) setSpotlightArtists(picked.slice(0, SPOTLIGHT_PER_DAY));
        return;
      }

      // Top up from the same eligibility rule the scheduled function uses:
      // a real profile image, not suspended, at least one track. Rotated by
      // date so it is stable for the whole day and different tomorrow.
      const { data: pool } = await supabase
        .from('artists')
        .select('id, artist_name, slug, profile_image_url, total_streams, follower_count, is_verified')
        .not('profile_image_url', 'is', null)
        .neq('profile_image_url', '')
        .eq('is_suspended', false)
        .gt('track_count', 0)
        .order('total_streams', { ascending: false })
        .limit(60);

      const already = new Set(picked.map(a => a.id));
      const candidates = (pool || []).filter(a => !already.has(a.id));

      if (candidates.length) {
        // THE BUG THIS FIXES
        //
        // The offset used to be the day number and nothing else. The candidate
        // list is the same for everybody, ordered by total streams, so every
        // account on the platform started at the same index and got the same
        // three artists. Two people sitting next to each other saw an
        // identical "Artists of the Day", which is the opposite of what a
        // personal row is for, and it always led with whoever is top of the
        // streams table.
        //
        // The user id is now mixed in, so the starting point differs per
        // account while still being stable for that account all day: same
        // person, same picks until tomorrow. Anyone comparing two accounts
        // sees two different sets, which is the whole point.
        //
        // Cheap string hash rather than anything cryptographic. This decides
        // which musician somebody is shown, not anything that needs to resist
        // an attacker, and it has to run on every home page load.
        let seed = 0;
        const key = `${user.id}:${today}`;
        for (let i = 0; i < key.length; i++) {
          seed = ((seed << 5) - seed + key.charCodeAt(i)) | 0;
        }
        const offset = ((seed % candidates.length) + candidates.length) % candidates.length;

        // The stride walks the list rather than taking three in a row, so two
        // accounts that land near each other do not get near-identical sets.
        //
        // It has to be coprime with the list length or it revisits the same
        // few positions and never covers the rest: a stride of 7 over exactly
        // 7 candidates lands on the same artist every single time, which would
        // have replaced one bug with a worse one. So take the first candidate
        // stride that shares no factor with the length, falling back to 1,
        // which always works and is just the old walk.
        const gcd = (a, b) => (b ? gcd(b, a % b) : a);
        const stride = [7, 5, 3].find(s => candidates.length > s && gcd(s, candidates.length) === 1) || 1;
        for (let i = 0; picked.length < SPOTLIGHT_PER_DAY && i < candidates.length; i++) {
          const pick = candidates[(offset + i * stride) % candidates.length];
          if (!picked.some(p => p.id === pick.id)) picked.push(pick);
        }
      }

      if (!cancelled) setSpotlightArtists(picked.slice(0, SPOTLIGHT_PER_DAY));
    };

    fetchSpotlight();
    return () => { cancelled = true; };
  }, [user]);

  // ── Fetch "You haven't heard this yet" tracks ────────────────────────────
  useEffect(() => {
    if (!user) return;
    const fetchUnheard = async () => {
      try {
        const { data: streamData } = await supabase
          .from('streams').select('track_id').eq('user_id', user.id).limit(500);
        const heardIds = (streamData || []).map(s => s.track_id).filter(Boolean);

        let query = supabase
          .from('tracks')
          .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
          .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false)
          .order('engagement_score', { ascending: false })
          .limit(heardIds.length > 0 ? 40 : 20);

        if (heardIds.length > 0) {
          query = query.not('id', 'in', `(${heardIds.join(',')})`);
        }

        const { data } = await query;
        const rows = (data || []).slice(0, ROW_TARGET).map(t => ({
          ...t,
          artist_name: t.artists?.artist_name || 'Unknown Artist',
          artist_slug: t.artists?.slug || null,
        }));
        unheardRef.current = rows;
        setUnheardTracks(rows);
      } catch (err) { console.error('Unheard fetch error:', err); }
    };
    fetchUnheard();
  }, [user]);

  // ── Smart radio queue ─────────────────────────────────────────────────────
  // When a track is tapped on the Home page we build a "radio" queue of similar
  // tracks (matching genre or mood) instead of using the raw section list.
  // This lets listeners press play once and keep listening without interaction.
  const buildRadioQueue = async (track) => {
    try {
      const filters = [];
      if (track.genre) filters.push(`genre.eq.${track.genre}`);
      if (track.mood)  filters.push(`mood.eq.${track.mood}`);

      // Fall back to engagement-sorted tracks if no genre/mood metadata
      if (filters.length === 0) {
        const { data } = await supabase
          .from('tracks')
          .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
          .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false)
          .neq('id', track.id)
          .order('engagement_score', { ascending: false })
          .limit(20);
        return normaliseTracks(data, track);
      }

      const { data } = await supabase
        .from('tracks')
        .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
        .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false)
        .neq('id', track.id)
        .or(filters.join(','))
        .order('engagement_score', { ascending: false })
        .limit(20);

      // If fewer than 3 similar tracks, pad with top engagement tracks
      if (!data || data.length < 3) {
        const existingIds = (data || []).map(t => t.id).concat(track.id);
        const { data: padData } = await supabase
          .from('tracks')
          .select('*, artists!tracks_artist_id_fkey(artist_name, slug, profile_image_url)')
          .eq('is_published', true).eq('is_podcast', false).is('competition_id', null).eq('is_competition_entry', false)
          .not('id', 'in', `(${existingIds.join(',')})`)
          .order('engagement_score', { ascending: false })
          .limit(20 - (data?.length || 0));
        return normaliseTracks([...(data || []), ...(padData || [])], track);
      }

      return normaliseTracks(data, track);
    } catch (err) {
      console.error('Radio queue error:', err);
      return [track];
    }
  };

  const normaliseTracks = (list, seedTrack) => {
    const normalised = (list || []).map(t => ({
      ...t,
      artist_name: t.artists?.artist_name || t.artist_name || 'Unknown Artist',
      artist_slug: t.artists?.slug || t.artist_slug || null,
    }));
    // Seed track always plays first
    return [seedTrack, ...normalised.filter(t => t.id !== seedTrack.id)];
  };

  const handlePlay = async (track, _list) => {
    if (currentTrack?.id === track.id) { togglePlay(); return; }
    // Start playback immediately with a single-track queue as a placeholder,
    // then patch the queue once the async radio fetch resolves, without
    // calling playTrack a second time (which would hit the same-track guard
    // and toggle pause instead of updating the queue).
    playTrack(track, [track]);
    const radioQueue = await buildRadioQueue(track);
    const idx = radioQueue.findIndex(t => t.id === track.id);
    replaceQueue(radioQueue, idx >= 0 ? idx : 0);

    // Check if this is a new artist for the user, if so, record discovery
    if (user && track.artist_id) {
      try {
        const { data: prior } = await supabase
          .from('streams')
          .select('id')
          .eq('user_id', user.id)
          .eq('track_id', track.id)
          .limit(1);
        // No prior streams of ANY track by this artist = new discovery
        const { data: artistPrior } = await supabase
          .from('streams')
          .select('tracks!inner(artist_id)')
          .eq('user_id', user.id)
          .eq('tracks.artist_id', track.artist_id)
          .limit(1);
        if (!artistPrior?.length) recordDiscovery(track.artist_id);
      } catch {}
    }
  };

  const handleMore = (item) => {
    if (item._isAlbum) return;
    setActionSheetTrack(item);
  };

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good Morning';
    if (h < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  const { pullProps, pullProgress, isRefreshing } = usePullToRefresh(fetchData);

  // Small library shortcut on Home: your own playlists first, then artists
  // you follow. Own effect and state, so a failure here leaves Home intact.
  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const [{ data: pls }, { data: fols }] = await Promise.all([
        supabase.from('playlists')
          .select('id, name, cover_url, playlist_tracks(id, tracks(cover_artwork_url))')
          .eq('user_id', user.id).order('created_at', { ascending: false }).limit(4),
        supabase.from('follows')
          .select('artist:artists(id, artist_name, slug, profile_image_url)')
          .eq('follower_id', user.id).limit(4),
      ]);

      // An artist with no profile picture was drawn as a grey music note,
      // which reads as a broken or empty account rather than as somebody who
      // simply has not uploaded a photo. They have artwork: the cover of
      // whatever they put out last. One batched lookup for the ones that
      // need it, so a rail of six is not six extra requests.
      const artists = (fols || []).map(f => f.artist).filter(Boolean);
      const covers = await fetchArtistFallbackCovers(
        artists.filter(a => !a.profile_image_url).map(a => a.id)
      );

      const items = [
        ...(pls || []).map(p => ({
          key: `pl-${p.id}`, kind: 'playlist', label: p.name,
          image: p.cover_url || p.playlist_tracks?.find(t => t.tracks?.cover_artwork_url)?.tracks?.cover_artwork_url,
          path: `/library/playlists/${p.id}`,
        })),
        ...artists.map(a => ({
          key: `ar-${a.id}`, kind: 'artist', label: a.artist_name,
          image: artistImage(a, covers),
          path: `/artist/${a.slug || a.id}`,
        })),
      ];
      setLibraryPeek(items.slice(0, 6));
    };
    load();
  }, [user]);

  // Manually-controlled hero. Its own effect and state so if this fails or
  // nothing is live, Home simply renders without a hero.
  useEffect(() => {
    supabase.from('home_hero').select('*').eq('is_active', true).maybeSingle()
      .then(({ data }) => setHero(data));
  }, []);

  if (loading) return <HomeSkeleton />;

  return (
    <div className="pb-4 scroll-page" {...pullProps}>
      <Helmet>
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/logo192.png" />
        <title>Home · Feelz Machine</title>
        <meta name="description" content="Discover independent music, trending tracks and artists on Feelz Machine." />
        <link rel="canonical" href="https://www.feelzmachine.com/" />
        <meta property="og:title" content="Home · Feelz Machine" />
        <meta property="og:url" content="https://www.feelzmachine.com/" />
      </Helmet>

      <PullToRefreshIndicator pullProgress={pullProgress} isRefreshing={isRefreshing} />

      {hero && (
        <div className="px-6 pt-2 pb-6">
          <button
            onClick={() => hero.cta_path && navigate(hero.cta_path)}
            className="w-full text-left rounded-2xl overflow-hidden relative group"
            style={{ minHeight: '200px' }}
          >
            {hero.image_url && (
              <img src={coverUrl(hero.image_url, 400)} alt="" className="absolute inset-0 w-full h-full object-cover" />
            )}
            <div className="absolute inset-0" style={{
              background: hero.image_url
                ? 'linear-gradient(90deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.6) 55%, rgba(0,0,0,0.25) 100%)'
                : HERO_ACCENTS[hero.accent]?.bg || HERO_ACCENTS.lime.bg,
            }} />
            <div className="relative p-7 sm:p-9 max-w-xl">
              {hero.eyebrow && (
                <p className="text-[11px] font-bold tracking-[0.2em] uppercase mb-2"
                  style={{ color: HERO_ACCENTS[hero.accent]?.text || HERO_ACCENTS.lime.text }}>
                  {hero.eyebrow}
                </p>
              )}
              <h2 className="text-2xl sm:text-3xl font-black text-white leading-tight">{hero.title}</h2>
              {hero.subtitle && <p className="text-sm text-white/60 mt-2 leading-relaxed">{hero.subtitle}</p>}
              {hero.cta_label && (
                <span className="inline-block mt-5 px-5 py-2.5 rounded-xl text-sm font-bold text-black group-hover:scale-105 transition"
                  style={{ background: HERO_ACCENTS[hero.accent]?.text || HERO_ACCENTS.lime.text }}>
                  {hero.cta_label}
                </span>
              )}
            </div>
          </button>
        </div>
      )}

      {/* Library shortcut: jump back into your own playlists and the artists
          you follow, without leaving Home. */}
      {libraryPeek.length > 0 && (
        <div className="px-6 mb-6">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] uppercase tracking-widest text-white/25 font-semibold">Your library</p>
            <button onClick={() => navigate('/library')}
              className="text-[11px] text-white/30 hover:text-white/60 transition">Open library &rarr;</button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {libraryPeek.map(item => (
              <button key={item.key} onClick={() => navigate(item.path)}
                className="flex items-center space-x-2.5 p-2 rounded-xl bg-white/[0.03] border border-white/[0.05] hover:bg-white/[0.07] transition text-left group">
                <div className={`w-10 h-10 flex-shrink-0 overflow-hidden bg-white/[0.06] flex items-center justify-center ${item.kind === 'artist' ? 'rounded-full' : 'rounded-md'}`}>
                  {item.image
                    ? <img src={item.image} alt="" className="w-full h-full object-cover" />
                    : <ListMusic className="w-4 h-4 text-white/20" />}
                </div>
                <p className="text-xs font-medium text-white truncate">{item.label}</p>
              </button>
            ))}
          </div>
        </div>
      )}


      <div className="greeting-hero px-6 pt-14 md:pt-6 pb-6 border-b border-white/[0.05] mb-6">
        <div className="flex items-center justify-between mb-1">
          <p className="section-label">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          {user && discoveryStreak > 1 && (
            <div className="flex items-center space-x-1 px-2 py-1 rounded-full bg-blue-500/10 border border-blue-500/20">
              <Compass className="w-3 h-3 text-blue-400" />
              <span className="text-xs font-bold text-blue-400">{discoveryStreak}</span>
            </div>
          )}
        </div>
        <h1 className="text-2xl font-bold text-white">
          {user ? greeting() : 'Feelz Machine'}
        </h1>
        <p className="text-sm text-white/40 mt-1">
          {user ? `Welcome back${artist ? ', ' + artist.artist_name : ''}` : 'Discover music from independent artists'}
        </p>
      </div>


      {/* Stories rail, followed artists' 24hr clips */}
      {/* Everyone's Wrapped for the year, December to February */}
      <WrappedRail userId={user?.id} />
      <StoriesRail userId={user?.id} />


      {/* Trending, highest social proof, works for every visitor */}
      {trending.length > 0 && (
        <Section title="Trending" icon={Flame} gradient="teal" band onSeeAll={() => navigate('/browse?tab=trending')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {trending.map(track => (
              <SquareCard key={track.id} item={track} itemList={trending}
                onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}


      {/* Sessions entries, newest first */}
      {sessionsEntries.length > 0 && (
        <Section title="Sessions entries" icon={Trophy} gradient="amber" onSeeAll={() => navigate('/sessions')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {sessionsEntries.map(item => (
              <SquareCard
                key={`session-${item.id}`}
                item={item} itemList={sessionsEntries}
                isAlbum={false} onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}

      {/* New Releases, tracks only, with NEW badge + date */}
      {newReleases.length > 0 && (
        <Section title="New Singles" gradient="purple" onSeeAll={() => navigate('/browse?tab=new')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {newReleases.map(item => (
              <SquareCard
                key={`track-${item.id}`}
                item={item} itemList={newReleases}
                isAlbum={false} showNew onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}


      {/* Albums, dedicated row so they don't drown in singles */}
      {newAlbums.length > 0 && (
        <Section title="Albums & EPs" gradient="amber" band onSeeAll={() => navigate('/browse?tab=new')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {newAlbums.map(album => (
              <SquareCard
                key={`album-${album.id}`}
                item={album} itemList={[]}
                isAlbum showNew={false} onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}



      {/* Artists of the Day, three undiscovered artists picked for this user */}
      {user && spotlightArtists.length > 0 && (
        <div className="mx-6 mb-6">
          <div className="flex items-center space-x-2 mb-3">
            <Compass className="w-3.5 h-3.5 text-blue-400/60" />
            <span className="section-label">
              {spotlightArtists.length > 1 ? 'Artists of the Day' : 'Artist of the Day'}
            </span>
          </div>
          <div className="space-y-2">
            {spotlightArtists.map(artist => (
              <button
                key={artist.id}
                onClick={() => navigate(`/artist/${artist.slug}`)}
                className="w-full flex items-center space-x-4 p-4 rounded-2xl border border-blue-500/15 bg-gradient-to-r from-blue-500/8 to-transparent hover:border-blue-500/25 transition group"
              >
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white/[0.06] flex-shrink-0">
                  {artist.profile_image_url
                    ? <img src={coverUrl(artist.profile_image_url, 400)} alt={artist.artist_name || ''} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    : <div className="w-full h-full flex items-center justify-center"><Music className="w-6 h-6 text-white/20" /></div>
                  }
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <div className="flex items-center space-x-1.5 mb-0.5">
                    <p className="text-base font-semibold text-white truncate">{artist.artist_name}</p>
                    {artist.is_verified && <VerifiedBadge size="md" />}
                  </div>
                  <p className="text-xs text-white/35">
                    {artist.total_streams > 0
                      ? `${formatNumber(artist.total_streams)} streams · You haven't heard them yet`
                      : 'An artist worth discovering'}
                  </p>
                  <span className="inline-block mt-2 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                    Discover →
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}


      {/* You haven't heard this yet */}
      {user && unheardTracks.length > 0 && (
        <Section title="You Haven't Heard This Yet" icon={Headphones} gradient="emerald" band>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {unheardTracks.map(track => (
              <SquareCard key={track.id} item={track} itemList={unheardTracks}
                onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}


      {/* From artists you follow, personal pull, logged-in users only */}
      {followedReleases.length > 0 && (
        <Section title="From Artists You Follow" icon={Users} gradient="rose" onSeeAll={() => navigate('/browse?tab=new')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {followedReleases.map(track => (
              <SquareCard key={track.id} item={track} itemList={followedReleases}
                onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}


      {/* Recommended */}
      {recommended.length > 0 && (
        <Section title="Recommended For You" icon={Sparkles} gradient="purple" band onSeeAll={() => navigate('/browse?tab=tracks')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {recommended.map(track => (
              <SquareCard key={track.id} item={track} itemList={recommended}
                onPlay={handlePlay} onMore={handleMore}
                currentTrack={currentTrack} isPlaying={isPlaying} />
            ))}
          </div>
        </Section>
      )}



      {/* Artists to Follow */}
      {topArtists.length > 0 && (
        <Section title="Artists to Follow" gradient="rose" onSeeAll={() => navigate('/browse?tab=artists')}>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {topArtists.map(a => (
              <button key={a.id} onClick={() => navigate(`/artist/${a.slug}`)}
                className="flex-shrink-0 w-40 md:w-52 text-center group">
                <div className="w-40 h-40 md:w-52 md:h-52 rounded-full overflow-hidden bg-white/[0.06] mb-2 mx-auto">
                  {/* Their photo, or the cover of their last release. Nobody
                      without one of the two reaches this row, so there is no
                      empty-circle case to draw. */}
                  <img src={coverUrl(artistImage(a, topArtistCovers), 400)} alt={a.artist_name || ''}
                    loading="lazy" decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                </div>
                <div className="flex items-center justify-center space-x-1">
                  <p className="text-sm font-medium text-white truncate max-w-[140px]">{a.artist_name}</p>
                  {a.is_verified && <VerifiedBadge size="sm" />}
                </div>
                <p className="text-xs text-white/30 mt-0.5">{formatNumber(a.display_follower_count ?? a.follower_count)} followers</p>
              </button>
            ))}
          </div>
        </Section>
      )}



      {/* 🔴 Live Now, artists currently streaming */}
      {liveSessions.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3 px-6">
            <div className="flex items-center space-x-2">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
              </span>
              <span className="section-label text-red-400">
                {liveSessions.some(s => s.status === 'live') ? 'Live now' : 'Coming up live'}
              </span>
            </div>
            <button onClick={() => navigate('/live')} className="text-xs text-white/40 hover:text-white/70 transition">See all</button>
          </div>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            {liveSessions.map(session => (
              <button
                key={session.id}
                onClick={() => navigate(`/session/${session.id}`)}
                className="flex-shrink-0 w-40 md:w-52 text-left group"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden bg-white/[0.06] mb-2">
                  {session.thumbnail_url
                    ? <img src={session.thumbnail_url} alt={session.title || session.artist_name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    : session.artist_image
                    ? <img src={coverUrl(session.artist_image, 400)} alt={session.artist_name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    : <div className="w-full h-full flex items-center justify-center"><Radio className="w-8 h-8 text-white/20" /></div>
                  }
                  {session.status === 'live' ? (
                    <>
                      <div className="absolute inset-0 bg-red-500/10 rounded-xl" />
                      <div className="absolute top-2 left-2 flex items-center space-x-1 px-2 py-0.5 rounded-full bg-red-500/90 backdrop-blur">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
                        </span>
                        <span className="text-[9px] font-bold text-white uppercase tracking-widest">Live</span>
                      </div>
                    </>
                  ) : (
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black">
                      {new Date(session.scheduled_at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                </div>
                <p className="text-sm font-medium text-white truncate">{session.artist_name}</p>
                {session.title && (
                  <p className="text-xs text-white/40 truncate mt-0.5">{session.title}</p>
                )}
              </button>
            ))}
          </div>
        </div>
      )}


      {/* Active Competitions */}
      {activeCompetitions.filter(c => !c.wheel_challenge).length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3 px-6">
            <div className="flex items-center space-x-2">
              <Trophy className="w-3.5 h-3.5 text-yellow-400/60" />
              <span className="section-label">Competitions</span>
            </div>
          </div>
          <div className="flex space-x-3 overflow-x-auto px-6 scrollbar-hide">
            {activeCompetitions.filter(c => !c.wheel_challenge).map(comp => (
              <button
                key={comp.id}
                onClick={() => navigate(`/competition/${comp.id}`)}
                className="flex-shrink-0 w-52 p-3.5 rounded-2xl border text-left transition active:scale-[0.98]"
                style={{
                  borderColor: comp.paid_collab ? 'rgba(245,158,11,0.25)' : 'rgba(255,255,255,0.08)',
                  background: comp.paid_collab
                    ? 'linear-gradient(135deg, rgba(245,158,11,0.08), transparent)'
                    : 'rgba(255,255,255,0.02)',
                }}
              >
                <div className="flex items-center space-x-2 mb-2">
                  <span className="text-base">{comp.paid_collab ? '💰' : '🏆'}</span>
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                    comp.status === 'voting'
                      ? 'bg-blue-500/20 text-blue-400'
                      : 'bg-green-500/20 text-green-400'
                  }`}>
                    {comp.status === 'voting' ? 'Vote Now' : 'Enter Now'}
                  </span>
                </div>
                <p className="text-sm font-semibold text-white truncate mb-1">{comp.title}</p>
                {comp.brief && <p className="text-[11px] text-white/35 truncate">{comp.brief}</p>}
                {comp.paid_collab && (
                  <p className="text-[10px] font-bold mt-1.5" style={{ color: '#F59E0B' }}>$50 USD Prize</p>
                )}
              </button>
            ))}
          </div>
        </div>
      )}


      {/* Collaborations get their own row. They existed only at the bottom of
          an artist's own profile before this, which meant the platform's own
          argument, that artists here work together, was the thing hardest
          to see. */}
      <CollabRail limit={12} />





      {/* On This Day, resurface a track from exactly 1 year ago */}
      <OnThisDay user={user} />


      {/* Monthly Wrapped card */}
      {wrappedNotif && (
        <div className="mx-6 mb-6">
          <WrappedCard notification={wrappedNotif} compact startOpen />
        </div>
      )}

      {actionSheetTrack && (
        <TrackActionSheet
          track={actionSheetTrack}
          artist={{ artist_name: actionSheetTrack.artist_name, slug: actionSheetTrack.artist_slug }}
          onClose={() => setActionSheetTrack(null)}
        />
      )}

      <style>{`
        @keyframes skeleton-shimmer {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
      `}</style>
    </div>
  );
}
