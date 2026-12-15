// src/pages/SchoolSessionsPage.js
// Public landing page at /schoolsessions. Linked from the flyer/card QR
// codes. ALWAYS visible to anyone, regardless of the enabled/region gate,
// that gate now only controls the "enter" / "vote" call to action, not the
// page itself, since schools outside the current season need to be able to
// see this and nominate their district for next time.
//
// Format: entrants cover a song from a curated shortlist as a vocal
// performance, solo or as a group. Judges pick finalists and the winner
// directly; the public vote is a separate People's Choice pick. Winning
// the winner gets R5,000 cash and R5,000 in studio equipment (split across
// if applicable).

import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, Link } from 'react-router-dom';
import {
  Loader, ArrowRight, Megaphone, Share2, Check,
  Upload as UploadIcon, ThumbsUp, PlayCircle, BookOpen, Music, Trophy,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import SchoolVipPrize from '../components/SchoolVipPrize';
import useSchoolSessions from '../hooks/useSchoolSessions';
import SessionsWinnersBanner from '../components/SessionsWinnersBanner';
import SessionsSeasonResults, { SessionsPastSeasons } from '../components/SessionsSeasonResults';
import DistrictNomination from '../components/DistrictNomination';
import ShortlistSongs from '../components/ShortlistSongs';
import SchoolCourseCard from '../components/SchoolCourseCard';
import SchoolLessonList from '../components/SchoolLessonList';
import { currentPhase, entryCta, phaseDate } from '../utils/schoolPhase';
import { supabase } from '../supabaseClient';
import { screen, step } from '../utils/track';

// Prominent hero countdown, ticks every second, shown as separate
// day/hour/min/sec boxes.
function BigCountdown({ to, label }) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!to) return null;
  const diff = new Date(to).getTime() - now;
  if (diff <= 0) return null;
  const units = [
    { label: 'Days', value: Math.floor(diff / 86400000) },
    { label: 'Hrs', value: Math.floor((diff % 86400000) / 3600000) },
    { label: 'Min', value: Math.floor((diff % 3600000) / 60000) },
    { label: 'Sec', value: Math.floor((diff % 60000) / 1000) },
  ];
  return (
    <div className="space-y-2">
      {label && <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">{label}</p>}
      <div className="flex space-x-2 lg:space-x-3">
        {units.map(u => (
          <div key={u.label} className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] py-2.5 lg:py-3.5 text-center">
            <p className="text-2xl lg:text-4xl font-bold text-white tabular-nums">{String(u.value).padStart(2, '0')}</p>
            <p className="text-[10px] lg:text-xs text-white/40 mt-0.5">{u.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// YOUR OWN ENTRY, WITH THE LINK TO SEND PEOPLE.
//
// Without this an entrant has no way to find their own share link: they would
// have to open the gallery and hunt for themselves among everybody else. The
// link is the whole point of entering early, so it belongs at the top of the
// page the moment they have one, not buried in a list.
//
// Renders nothing at all for anybody who has not entered, which is most
// people most of the time.
function YourEntryCard({ compId, user }) {
  const [entry, setEntry] = React.useState(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    let dead = false;
    if (!compId || !user) { setEntry(null); return undefined; }
    (async () => {
      // Via the artist row, because an entry is owned by the artist profile
      // rather than by the login.
      const { data: mine } = await supabase
        .from('artists').select('id').eq('user_id', user.id).limit(1).maybeSingle();
      if (!mine || dead) return;
      const { data } = await supabase
        .from('school_sessions_entries')
        .select('id, entrant_full_name, song:school_sessions_shortlist_songs(title)')
        .eq('competition_id', compId)
        .eq('artist_id', mine.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!dead) setEntry(data || null);
    })();
    return () => { dead = true; };
  }, [compId, user]);

  if (!entry) return null;

  const url = `https://www.feelzmachine.com/sessions/entry/${entry.id}`;

  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Vote for me on Feelz Machine Sessions', url }); return; }
    } catch { /* dismissed, fall through to copying */ }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* nothing to do, the link is shown below anyway */ }
  };

  return (
    <div className="rounded-xl border border-lime-400/30 bg-lime-400/[0.05] p-4 space-y-2.5">
      <p className="text-lime-400 text-xs font-bold tracking-widest uppercase">You are in</p>
      <p className="text-sm text-white">
        {entry.entrant_full_name}
        {entry.song?.title ? <span className="text-white/50"> on {entry.song.title}</span> : null}
      </p>
      <p className="text-xs text-white/50">
        This is your link. Put it in your TikTok bio and send it to anyone who will vote for you.
      </p>
      <p className="text-[11px] text-white/30 break-all font-mono">{url.replace('https://www.', '')}</p>
      <div className="flex items-center gap-2">
        <button onClick={share}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-lime-400 text-black text-xs font-bold">
          {copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Share my entry'}
        </button>
        <Link to={`/sessions/entry/${entry.id}`}
          className="px-3 py-2 rounded-lg border border-white/10 text-xs font-semibold text-white/60 hover:text-white">
          See the page
        </Link>
      </div>
    </div>
  );
}

// Public gallery of all entries, not just finalists. Paginated so a large
// competition doesn't load everything at once.
const PAGE_SIZE = 12;
function EntryGallery({ compId, heading = 'Entries so far' }) {
  const [entries, setEntries] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [hasMore, setHasMore] = React.useState(true);

  const loadPage = React.useCallback((from) => {
    return supabase.from('school_sessions_entries')
      // is_winner was missing from this select, which is why a winner kept
      // reading as "Finalist" on the public page after being marked in admin:
      // a winner IS still a finalist, so the only badge this page could draw
      // was the finalist one. The vote page has always read both.
      .select('id, entrant_full_name, is_group, is_finalist, is_winner, created_at, school:school_sessions_schools(name), school_name_freetext, song:school_sessions_shortlist_songs(title), track:tracks(title, cover_artwork_url), members:school_sessions_entry_members(member_name)')
      .eq('competition_id', compId)
      // Winner first, then the other finalists, then everyone else newest
      // first. Somebody opening this page after the announcement should not
      // have to scroll to page three to find out who won.
      .order('is_winner', { ascending: false })
      .order('is_finalist', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
  }, [compId]);

  React.useEffect(() => {
    if (!compId) return;
    setLoading(true);
    loadPage(0).then(({ data }) => {
      setEntries(data || []);
      setHasMore((data || []).length === PAGE_SIZE);
      setLoading(false);
    });
  }, [compId, loadPage]);

  const loadMore = async () => {
    setLoadingMore(true);
    const { data } = await loadPage(entries.length);
    setEntries(prev => [...prev, ...(data || [])]);
    setHasMore((data || []).length === PAGE_SIZE);
    setLoadingMore(false);
  };

  // The strip loads the next page on its own once you are near the end of
  // it, so the only reason to reach for the tile at the end is impatience.
  const onScroll = (ev) => {
    if (!hasMore || loadingMore) return;
    const el = ev.currentTarget;
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 240) loadMore();
  };

  if (loading) {
    return <div className="flex justify-center py-8"><Loader className="w-4 h-4 text-white/30 animate-spin" /></div>;
  }
  if (entries.length === 0) return null;

  return (
    <div className="space-y-3 lg:space-y-4">
      {/* This gallery used to be a vertical grid. On a phone twelve entries
          stacked six rows deep, which pushed the rest of the page, and the
          entry call to action with it, a long way below the fold. Somebody
          who came here to enter had to scroll past everybody else first.
          Rolling it sideways gives the entries the same space while costing
          the page one card's height. */}
      <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">{heading}</p>

      {/* The bleed is a PHONE thing.
          Running the strip past the page padding is what tells a thumb there
          is more to the right. In the two column layout there is no page edge
          on that side, only the other column, so on lg it stops bleeding and
          lines up with the heading above it. */}
      <div className="relative -mx-6 lg:mx-0">
        {/* The bar itself is hidden. Firefox and old Edge take it from the
            inline style, Chrome and Safari need the pseudo element, and that
            cannot be written inline, so it ships with the component rather
            than depending on a global utility class being present. */}
        <style>{`.ss-roll::-webkit-scrollbar{display:none;height:0}`}</style>
        <div onScroll={onScroll}
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          className="ss-roll flex gap-2.5 lg:gap-3 overflow-x-auto snap-x snap-mandatory px-6 lg:px-0 pb-1">
          {entries.map(e => (
            <Link key={e.id} to={`/sessions/entry/${e.id}`}
              className={`block w-36 lg:w-44 flex-shrink-0 snap-start rounded-xl overflow-hidden border transition hover:border-white/20 ${
              e.is_winner   ? 'border-lime-400 bg-lime-400/[0.10]'
              : e.is_finalist ? 'border-lime-400/40 bg-lime-400/[0.04]'
              : 'border-white/[0.06] bg-white/[0.02]'}`}>
              <div className="aspect-square bg-white/[0.04] flex items-center justify-center">
                {e.track?.cover_artwork_url ? (
                  <img src={e.track.cover_artwork_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                ) : (
                  <Music className="w-6 h-6 text-white/20" />
                )}
              </div>
              <div className="p-2.5">
                <p className="text-xs font-semibold text-white truncate">
                  {e.entrant_full_name}{e.is_group && e.members?.length > 0 ? ` +${e.members.length}` : ''}
                </p>
                {/* Only first season entries carry a school. Without the guard
                    every new entry rendered an empty line in the card. */}
                {(e.school?.name || e.school_name_freetext) && (
                  <p className="text-[10px] text-white/40 truncate mt-0.5">
                    {e.school?.name || e.school_name_freetext}
                  </p>
                )}
                <p className="text-[10px] text-white/30 truncate">
                  "{e.song?.title || e.track?.title}"
                </p>
                {(e.is_winner || e.is_finalist) && (
                  <p className="text-[9px] font-bold text-lime-400 uppercase tracking-wide mt-1 flex items-center gap-1">
                    {e.is_winner && <Trophy className="w-2.5 h-2.5" />}
                    {e.is_winner ? 'Winner' : 'Finalist'}
                  </p>
                )}
              </div>
            </Link>
          ))}

          {hasMore && (
            <button onClick={loadMore} disabled={loadingMore}
              className="w-36 lg:w-44 flex-shrink-0 snap-start rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04] transition disabled:opacity-40 flex flex-col items-center justify-center gap-2 text-white/50 hover:text-white">
              {loadingMore
                ? <Loader className="w-4 h-4 animate-spin" />
                : <ChevronRight className="w-5 h-5" />}
              <span className="text-[11px] font-semibold">{loadingMore ? 'Loading…' : 'More entries'}</span>
            </button>
          )}
        </div>

        {/* Tells you there is more to the right without taking a row to say
            so. Sits above the strip and ignores taps. */}
        <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 lg:w-14 bg-gradient-to-l from-black to-transparent" />
      </div>
    </div>
  );
}


// SECTIONS YOU CAN SEE THE EDGES OF.
//
// Numbering the steps told you the order. It did not tell you where one
// section stops and the next begins, because every block sat on the same flat
// black and the only separator was empty space. On a two column page that
// reads as one long scroll of unrelated boxes.
//
// So the left column is a single surface, which is what makes it read as a
// column rather than four stacked cards, and each section on the right gets
// its own wash. The tones stay inside the platform palette: deep blue, deep
// purple, a red that stays red rather than drifting warm, and chrome. No
// brown anywhere, which is why every tone is laid over near black at low
// opacity instead of being mixed into a mid tone.
//
// Faint on purpose. At these opacities the page is still black; the tint is
// only doing the job a border would do, without drawing nine more lines.
const TONES = {
  column:  'linear-gradient(180deg, rgba(88,101,242,0.07) 0%, rgba(20,20,28,0.5) 45%, rgba(0,0,0,0) 100%)',
  steps:   'linear-gradient(135deg, rgba(163,230,53,0.07) 0%, rgba(0,0,0,0) 62%)',
  need:    'linear-gradient(135deg, rgba(120,120,135,0.10) 0%, rgba(0,0,0,0) 62%)',
  judging: 'linear-gradient(135deg, rgba(139,92,246,0.10) 0%, rgba(0,0,0,0) 62%)',
  entries: 'linear-gradient(135deg, rgba(56,132,255,0.09) 0%, rgba(0,0,0,0) 62%)',
  phases:  'linear-gradient(135deg, rgba(236,72,99,0.08) 0%, rgba(0,0,0,0) 62%)',
  courses: 'linear-gradient(135deg, rgba(45,212,191,0.08) 0%, rgba(0,0,0,0) 62%)',
};

function Panel({ tone, children, className = '', id }) {
  return (
    <div
      id={id}
      className={`rounded-2xl p-5 lg:p-6 ${id ? 'scroll-mt-20' : ''} ${className}`}
      style={{ background: TONES[tone], border: '1px solid rgba(255,255,255,0.05)' }}
    >
      {children}
    </div>
  );
}


// One numbered step. The number is a filled circle rather than "1." in the
// text, because on a page this dense a bare digit at the start of a line is
// read as part of the sentence.
//
// THE INDENT IS DESKTOP ONLY.
//
// Hanging the content off the circle costs about 42px of width. On a desktop
// column that is nothing. On a 360px phone it squeezes the song row inside
// step one, which carries artwork, a title, Lyrics and Backing track, and
// that row has no space to give. So on a phone the number sits on the title
// line and the content below runs the full width, which numbers the step
// just as clearly and takes nothing away from it.
function Step({ n, title, children }) {
  return (
    <div className="lg:flex lg:gap-4">
      <div className="flex items-center gap-3 lg:block lg:flex-shrink-0">
        <span className="w-7 h-7 lg:w-9 lg:h-9 rounded-full bg-lime-400 text-black font-bold text-sm lg:text-base flex items-center justify-center flex-shrink-0">
          {n}
        </span>
        <p className="text-base font-bold text-white leading-tight lg:hidden">{title}</p>
      </div>
      <div className="min-w-0 flex-1 space-y-2.5 mt-2.5 lg:mt-0">
        <p className="hidden lg:block text-lg font-bold text-white leading-tight pt-0.5">{title}</p>
        {children}
      </div>
    </div>
  );
}


// currentPhase moved to src/utils/schoolPhase.js. It used to live here, which
// meant it decided what this page SAID and nothing else: the entry toggle and
// the insert never consulted it, so a student could file an entry a month
// early. A rule about who may submit has to be readable from wherever
// submitting happens.

// THE BUTTON THAT IS ALWAYS THERE.
// Pinned to the top of the screen the whole way down the page, so nobody has to
// hunt for it. While voting is on it is the Vote button, for everyone. While
// entries are open it only unlocks once the reader has scrolled through how to
// enter and the rules (the marker after the phases panel); before that it takes
// them there. Read once is remembered for the season on this device.
function SessionsActionBar({ phase, comp, eligible, rulesRead, onEnter, onRules, season }) {
  const voting = phase === 'voting' || phase === 'done';
  if (!voting && !eligible) return null;
  const closes = voting ? comp?.voting_close_at : comp?.entries_close_at;
  const left = closes ? new Date(closes).getTime() - Date.now() : 0;
  const days = Math.floor(left / 86400000), hours = Math.floor((left % 86400000) / 3600000);
  const clock = left > 0 ? (days > 0 ? `${days}d ${hours}h left` : `${hours}h left`) : null;
  const label = voting ? (phase === 'done' ? `Season ${season || 1} is closed` : 'Voting is open')
    : phase === 'submissions' ? 'Entries are open' : `Season ${season || 1} is coming`;
  return (
    <div className="sticky top-0 z-30 -mx-6 lg:-mx-10 px-6 lg:px-10 py-3 mb-6 bg-black/90 backdrop-blur border-b border-white/[0.06] fm-sessions-bar">
      {/* On a phone the app's floating header (live, bell, profile) sits over the top right of every page,
          so the bar starts below it and its button is never under the profile picture. */}
      <style>{`.fm-sessions-bar { padding-top: calc(max(env(safe-area-inset-top, 0px), 12px) + 52px); } @media (min-width: 768px) { .fm-sessions-bar { padding-top: calc(0.75rem + env(safe-area-inset-top, 0px)); } }`}</style>
      <div className="flex items-center gap-3 max-w-7xl mx-auto">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-white truncate">{label}</p>
          {clock && <p className="text-[11px] text-white/45">{clock}</p>}
        </div>
        {voting ? (
          <Link to={phase === 'done' ? '/sessions/winners' : '/sessions/vote'} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-lime-400 text-black text-sm font-extrabold whitespace-nowrap">
            {phase === 'done' ? <><Trophy className="w-4 h-4" />See the winners</> : <><ThumbsUp className="w-4 h-4" />Vote now</>}
          </Link>
        ) : rulesRead ? (
          <button onClick={onEnter} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-lime-400 text-black text-sm font-extrabold whitespace-nowrap">
            {entryCta(comp, { signedIn: true }).label}<ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button onClick={onRules} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-lime-400/60 text-lime-300 text-sm font-bold whitespace-nowrap">
            Read the rules to enter<ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
      {!voting && !rulesRead && (
        <p className="text-[11px] text-white/40 mt-1.5 max-w-7xl mx-auto">Scroll down through how to enter and the rules. The Enter button unlocks when you reach the end.</p>
      )}
    </div>
  );
}

export default function SchoolSessionsPage() {
  // One line, and the reports on /admin/app-usage have something to say.
  React.useEffect(() => { step('sessions_viewed'); return screen('sessions'); }, []);

  const navigate = useNavigate();
  const { user } = useAuth();
  const gate = useSchoolSessions();
  // Has this reader been through the rules? (see SessionsActionBar)
  const rulesKey = `fm_sessions_rules_read_s${gate.config?.season || 1}`;
  const [rulesRead, setRulesRead] = React.useState(false);
  const rulesEndRef = React.useRef(null);
  React.useEffect(() => { try { if (localStorage.getItem(rulesKey) === '1') setRulesRead(true); } catch { /* private window */ } }, [rulesKey]);
  React.useEffect(() => {
    const el = rulesEndRef.current; if (!el || rulesRead) return undefined;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setRulesRead(true); try { localStorage.setItem(rulesKey, '1'); } catch { /* private window */ } io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  });
  // Lessons, if a course has been broken into them. Declared up here with the
  // other hooks rather than beside the courses they belong to, because this
  // component returns early while the gate is loading and a hook below that
  // return would not run on every render.
  //
  // Its own state and its own effect: if this query fails or the table is not
  // there yet, both courses fall back to the playlist card they have always
  // been and nothing else on the page notices. The page is reachable logged
  // out and the read policy allows anon, so a student sees the course before
  // making an account.
  const [lessons, setLessons] = React.useState([]);
  React.useEffect(() => {
    let cancelled = false;
    supabase.from('school_course_lessons')
      .select('id, course_key, position, title, url, duration_s')
      .eq('is_active', true)
      .order('position')
      .then(({ data, error }) => {
        if (error) { console.warn('[school] lessons unavailable:', error.code, error.message); return; }
        if (!cancelled) setLessons(data || []);
      });
    return () => { cancelled = true; };
  }, []);

  const [songs, setSongs] = React.useState([]);
  const [entryCount, setEntryCount] = React.useState(null);

  const compId = gate.config?.competition?.id;
  React.useEffect(() => {
    if (!compId) return;
    supabase.from('school_sessions_shortlist_songs')
      .select('id, title, reference_url, lyrics, beat_url, beat_filename, beat_size_bytes, reference_track:tracks(id, title, slug, file_url, cover_artwork_url, duration, artist_id, is_published, is_preorder, release_date, artists!tracks_artist_id_fkey(artist_name, slug))')
      .eq('competition_id', compId)
      .eq('is_active', true)
      .order('display_order')
      .then(({ data }) => setSongs(data || []));
  }, [compId]);

  React.useEffect(() => {
    if (!compId) return;
    supabase.from('school_sessions_entries')
      .select('id', { count: 'exact', head: true })
      .eq('competition_id', compId)
      .then(({ count }) => setEntryCount(count ?? 0));
  }, [compId]);

  if (gate.loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader className="w-5 h-5 text-white/30 animate-spin" />
      </div>
    );
  }

  // Eligible = the current season is switched on AND this visitor passes
  // the region/school gate. Everything below this point renders regardless
  // Eligibility only changes which call-to-action shows at the bottom.
  const eligible = gate.enabled && gate.allowed;
  const comp = gate.config?.competition;
  const phase = currentPhase(comp);
  const viralCourseUrl = gate.config?.viral_course_url;
  const platformCourseUrl = gate.config?.platform_course_url;

  const platformLessons = lessons.filter(l => l.course_key === 'platform');
  const viralLessons    = lessons.filter(l => l.course_key === 'viral');
  const hasCourses = !!(viralCourseUrl || platformCourseUrl);
  const nextSeason = (gate.config?.season || 1) + 1;

  const BASE_URL = 'https://www.feelzmachine.com';
  // /sessions is the canonical URL now. /schoolsessions still serves this
  // page and always will, so nothing anybody has shared or printed breaks,
  // but the canonical tag has to name one of the two and it should name the
  // one the competition is actually called.
  const pageUrl = `${BASE_URL}/sessions`;
  const pageTitle = phase === 'done' ? `Sessions Season ${gate.config?.season || 1} winners · Feelz Machine` : 'Sessions, write your verse · Feelz Machine';
  const pageDesc = phase === 'done' ? `Season ${gate.config?.season || 1} of Sessions is closed. Meet the winners, watch every performance, and see when Season ${nextSeason} opens.`
    : comp?.prize_breakdown_text || comp?.prize_description
    || 'The chorus is done. Write your own verses over the backing track. Cash prizes. The public vote picks the top 20 and the judges choose the winner live.';

  // THE BUTTON, DEFINED ONCE AND PLACED TWICE.
  //
  // On a phone it belongs at the foot of the page, where it has always been,
  // after somebody has read what they are entering. On a desktop it belongs in
  // the left column beside the prize, where it stays on screen. Those are two
  // different positions in the DOM, so it is built here and each copy is
  // hidden at the breakpoint it does not serve. Duplicating the JSX instead
  // would mean two buttons that drift apart the first time one is edited.
  const ctaBlock = (!eligible && phase !== 'voting' && phase !== 'done') ? null
    : (phase === 'voting' || phase === 'done') ? (
      <button
        onClick={() => navigate(phase === 'done' ? '/sessions/winners' : '/sessions/vote')}
        className="w-full lg:w-full lg:py-4 py-3.5 bg-lime-400 text-black font-bold lg:text-lg rounded-xl flex items-center justify-center space-x-2 hover:bg-lime-300 transition">
        <span>{phase === 'done' ? 'See the winners' : "Vote, People's Choice"}</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    ) : (
      // The button stops promising something it will not do.
      //
      // With 32 days on the clock it read "Upload your entry" and took a
      // student to the upload panel, where the toggle now refuses them.
      // Sending somebody to a door you have just locked is worse than the old
      // bug it replaced.
      <button
        onClick={() => {
          // Keyed on the anchor instead of the path, so it cannot drift again
          // with a rename: if the target is an id on this page, scroll to it,
          // otherwise go wherever it points.
          const cta = entryCta(comp, { signedIn: !!user });
          const hash = cta.to.includes('#') ? cta.to.slice(cta.to.indexOf('#') + 1) : '';
          const target = hash ? document.getElementById(hash) : null;
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            navigate(cta.to);
          }
        }}
        className="w-full lg:w-full lg:py-4 py-3.5 bg-lime-400 text-black font-bold lg:text-lg rounded-xl flex items-center justify-center space-x-2 hover:bg-lime-300 transition">
        <span>{entryCta(comp, { signedIn: !!user }).label}</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    );

  const head = (
    <Helmet>
      <title>{pageTitle}</title>
      <meta name="description" content={pageDesc} />
      <link rel="canonical" href={pageUrl} />
      <meta property="og:title" content={pageTitle} />
      <meta property="og:description" content={pageDesc} />
      <meta property="og:url" content={pageUrl} />
      <meta property="og:image" content={`${BASE_URL}/og-default.png`} />
      <meta property="og:type" content="website" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={pageTitle} />
      <meta name="twitter:description" content={pageDesc} />
      <meta name="twitter:image" content={`${BASE_URL}/og-default.png`} />
    </Helmet>
  );

  // SEASON CLOSED.
  //
  // Between seasons the page is about the season that just finished: who won and what they won, every
  // performance, and when the next season opens. How to enter, the rules and the clocks come back with the
  // next season's competition, because they describe a season you can still take part in.
  // The opening line reads from school_sessions_config: next_season_opens_at (a countdown once the date is set)
  // or next_season_note (the words used until then, such as "at the end of January 2027").
  if (phase === 'done') {
    const season = gate.config?.season || 1;
    const opensAt = gate.config?.next_season_opens_at;
    const opensSoon = opensAt && new Date(opensAt).getTime() > Date.now();
    const note = gate.config?.next_season_note;
    return (
      <div className="min-h-screen bg-black text-white">
        {head}
        <div className="max-w-lg lg:max-w-7xl mx-auto px-6 lg:px-10 pt-0 pb-24">
          <SessionsActionBar phase={phase} comp={comp} eligible={eligible} rulesRead={rulesRead} season={season} onRules={() => {}} onEnter={() => {}} />
          <div className="pt-8 lg:pt-10" />
          <style>{`@media (min-width: 1024px) { .ss-col { background: ${TONES.column}; } }`}</style>
          <div className="space-y-10 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-12 lg:items-start">
            <div className="ss-col space-y-8 lg:col-span-5 lg:rounded-2xl lg:p-7 lg:border lg:border-white/[0.05]">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg border border-lime-400 flex items-center justify-center text-lime-400 font-bold text-xs">FM</div>
                <div>
                  <p className="font-bold text-sm leading-none">FEELZ MACHINE</p>
                  <p className="text-[10px] text-white/30 tracking-wider mt-0.5">MUSIC PLATFORM</p>
                </div>
              </div>

              <div className="space-y-3 lg:space-y-4">
                <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-[0.2em] uppercase">Cover Competition · Season {season}</p>
                <h1 className="text-4xl lg:text-6xl font-bold leading-[0.98] uppercase"><span className="text-lime-400">Sessions</span></h1>
                <p className="text-white/60 text-sm lg:text-xl lg:max-w-xl leading-relaxed">
                  Season {season} is closed. Thank you to everyone who entered, voted and watched the live final.
                </p>
                {entryCount !== null && entryCount > 0 && (
                  <p className="text-xs lg:text-sm text-white/40 font-medium">
                    <span className="text-lime-400 font-bold">{entryCount}</span> {entryCount === 1 ? 'entry' : 'entries'} in Season {season}
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-lime-400/40 bg-lime-400/[0.06] p-5 lg:p-6 space-y-3">
                <p className="text-lime-400 text-xs font-black tracking-[0.25em] uppercase">Season {nextSeason}</p>
                {opensSoon ? (
                  <>
                    <BigCountdown to={opensAt} label={`Season ${nextSeason} opens in`} />
                    <p className="text-xs text-white/50">That is {phaseDate(opensAt)}.</p>
                  </>
                ) : (
                  <p className="text-2xl lg:text-3xl font-bold leading-tight">Opens {note || 'soon'}</p>
                )}
                <p className="text-sm text-white/55 leading-relaxed">
                  {opensSoon ? 'Entries open then, with a new song to cover.' : 'The exact date goes up here first.'} Watch the Season {season} performances below to see what the judges loved.
                </p>
              </div>
            </div>

            <div className="space-y-10 lg:space-y-8 lg:col-span-7">
              <SessionsSeasonResults compId={compId} season={season} />
              {compId && (
                <Panel tone="entries">
                  <EntryGallery compId={compId} heading={`Every Season ${season} performance`} />
                </Panel>
              )}
              <SessionsPastSeasons currentCompId={compId} />
              <DistrictNomination nextSeason={nextSeason} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      {head}
      {/* ONE SCREEN ON A DESKTOP, UNCHANGED ON A PHONE.
          Stacked, this page was fourteen sections deep and the entry button
          sat below all of them, so the thing somebody came to do was the last
          thing they could reach. On lg and up it splits: the pitch, the clock,
          the prize and the button on the left where they stay put, and
          everything you actually DO on the right.
          Below lg nothing changes. The two columns are one column again, in
          the order they were already in, which is why the button is rendered
          twice and each copy is hidden at the other breakpoint. */}
      <div className="max-w-lg lg:max-w-7xl mx-auto px-6 lg:px-10 pt-0 pb-24">
      <SessionsActionBar phase={phase} comp={comp} eligible={eligible} rulesRead={rulesRead} season={gate.config?.season}
        onRules={() => { const el = document.getElementById('how-to-enter'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
        onEnter={() => {
          const cta = entryCta(comp, { signedIn: !!user });
          const hash = cta.to.includes('#') ? cta.to.slice(cta.to.indexOf('#') + 1) : '';
          const target = hash ? document.getElementById(hash) : null;
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' }); else navigate(cta.to);
        }} />
      <div className="pt-8 lg:pt-10" />
      {/* The column wash is desktop only. On a phone there is one column
          already and tinting it just makes the page muddy. */}
      <style>{`@media (min-width: 1024px) { .ss-col { background: ${TONES.column}; } }`}</style>
      <div className="space-y-10 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-12 lg:items-start">

      {/* NOT STICKY, AND NOT CAPPED.
          Both were tried. A sticky column taller than the window pins its top
          and puts its bottom somewhere you cannot reach; capping it with an
          inner scroll was worse, because hiding the scrollbar is a house rule
          and an invisible scroll region is a part of the page nobody knows is
          there. Measured on the live site it was burying 1040 pixels, the
          prize, the VIP card and the entry button among them.
          A plain column cannot do that. The height saving comes from the two
          columns, not from pinning one of them. */}
      <div className="ss-col space-y-10 lg:space-y-7 lg:col-span-5 lg:rounded-2xl lg:p-7 lg:border lg:border-white/[0.05]">

        {/* Brand */}
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg border border-lime-400 flex items-center justify-center text-lime-400 font-bold text-xs">FM</div>
          <div>
            <p className="font-bold text-sm leading-none">FEELZ MACHINE</p>
            <p className="text-[10px] text-white/30 tracking-wider mt-0.5">MUSIC PLATFORM</p>
          </div>
        </div>

        <SessionsWinnersBanner compId={comp?.id} />

        {gate.adminPreview && (
          <div className="mb-4 lg:mb-6 rounded-xl border border-yellow-500/20 bg-yellow-500/10 px-4 py-2.5">
            <p className="text-xs text-yellow-400">Admin preview: the public toggle is off, you're seeing this because you're an admin or judge. No one else can see this page right now.</p>
          </div>
        )}

        {/* Hero */}
        <div className="space-y-3 lg:space-y-4">
          {/* THE NAME, AND WHO IT IS FOR.
              This read "High School Competition" over a headline that said
              "School Sessions", and the entry form underneath no longer asks
              anybody what school they attend. A page that calls itself a high
              school competition turns away the grown adults who are the ones
              actually showing up, which is the whole reason the gate came
              down. The school angle is not gone, it is just no longer the
              price of entry. */}
          <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-[0.2em] uppercase">
            Cover Competition {gate.config?.season ? `· Season ${gate.config.season}` : ''}
          </p>
          <h1 className="text-4xl lg:text-6xl font-bold leading-[0.98] uppercase">
            <span className="text-lime-400">Sessions</span>
          </h1>
          {/* "Pick a song from the shortlist" sent people hunting for a list
              before they had any idea what the task was. The download is the
              first thing they do, so it is the first thing the page says, and
              remix is named alongside sing because plenty of entries are not
              sung at all. */}
          <p className="text-white/55 text-sm lg:text-xl lg:max-w-xl leading-relaxed">
            Download the song below and sing or remix it in your own voice. Open to anyone in South Africa, and there is cash for the winner.
          </p>
          {entryCount !== null && entryCount > 0 && (
            <p className="text-xs lg:text-sm text-white/40 font-medium">
              <span className="text-lime-400 font-bold">{entryCount}</span> {entryCount === 1 ? 'entry' : 'entries'} submitted so far
            </p>
          )}
          {!eligible && (
            <p className="text-xs text-white/30">
              {!gate.enabled ? "Not currently running. See below to put your district forward for next time." : "Not running in your district right now, nominate it below."}
            </p>
          )}
        </div>

        {/* A clock AND a date.
            "32 days" creates urgency and tells a student nothing they can put
            in a calendar or weigh against an exam. The countdown stays because
            urgency is the point; the date is what lets somebody plan. Both, or
            the page is asking them to do arithmetic. */}
        {eligible && phase === 'awareness' && comp?.entries_open_at && (
          <div>
            <BigCountdown to={comp.entries_open_at} label="Entries open in" />
            <p className="text-xs text-white/40 mt-2">
              That is {phaseDate(comp.entries_open_at)}
              {comp.entries_close_at ? `. You have until ${phaseDate(comp.entries_close_at)} to submit.` : '.'}
            </p>
          </div>
        )}
        {eligible && phase === 'submissions' && comp?.entries_close_at && (
          <div>
            <BigCountdown to={comp.entries_close_at} label="Time left to submit" />
            <p className="text-xs text-white/40 mt-2">Entries close {phaseDate(comp.entries_close_at)}.</p>
          </div>
        )}
        {eligible && phase === 'voting' && comp?.voting_close_at && (
          <div>
            <BigCountdown to={comp.voting_close_at} label="Time left to vote" />
            <p className="text-xs text-white/40 mt-2">Voting closes {phaseDate(comp.voting_close_at)}.</p>
          </div>
        )}

        {/* Prize pot */}
        <div className="rounded-xl border border-white/10 bg-lime-400/[0.04] p-5 lg:p-8">
          <p className="text-3xl lg:text-5xl font-bold text-lime-400">{comp?.prize_description || 'R10,000 CASH'}</p>
          <p className="text-xs lg:text-base text-white/50 mt-2 lg:mt-3 leading-relaxed lg:max-w-md">
            {comp?.prize_breakdown_text || 'R5,000 in cash and R5,000 in studio equipment. Split evenly if you enter as a group.'} Delivered 3 to 5 days after the final.
          </p>
          <p className="text-xs lg:text-sm text-white/70 mt-3 leading-relaxed">
            <span className="text-lime-300 font-semibold">Winner:</span> also 6 months of Feelz Machine Premium, a studio recording with Steve C-SA released on Feelz Machine, and a home for their own songs on feelzmachine.com.{' '}
            <span className="text-lime-300 font-semibold">Runner-up:</span> 6 months of Premium.{' '}
            <span className="text-lime-300 font-semibold">Second runner-up:</span> 3 months of Premium.
          </p>
        </div>

        {/* The VIP card, directly under the cash.
            Placed here on purpose. It is a second prize, not a rule, and a
            student has to know it exists BEFORE they decide whether to enter,
            which means it belongs beside the thing that made them read this
            far rather than in the small print further down. */}
        <div id="vip" className="scroll-mt-20">
          <SchoolVipPrize signedIn={!!user} />
        </div>

        {/* Desktop copy of the button. See ctaBlock above. */}
        {ctaBlock && <div className="hidden lg:block pt-1">{ctaBlock}</div>}

      </div>

      {/* ── Right column: everything you actually do ────────────────────── */}
      <div className="space-y-10 lg:space-y-8 lg:col-span-7">

        <YourEntryCard compId={compId} user={user} />

        {/* ── HOW TO ENTER, NUMBERED ───────────────────────────────────────
            Stacked, the order of this page WAS the instructions: you met the
            song, then the rule, then the checklist, then the button, in that
            order, because there was only one column to meet them in. Side by
            side that reading order is gone, and what is left is a wall of
            boxes with no telling which one you are supposed to act on first.
            So the sequence is said out loud instead of being implied by
            position. It survives any future layout change for the same
            reason. */}
        <Panel tone="steps" id="how-to-enter" className="space-y-6 lg:space-y-7">
          <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">How to enter</p>

          <Step n={1} title="Get the song">
            {songs.length > 0 && <ShortlistSongs songs={songs} />}
            {gate.config?.youtube_playlist_url && (
              <a href={gate.config.youtube_playlist_url} target="_blank" rel="noopener noreferrer"
                className="flex items-center space-x-3 rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 hover:bg-white/[0.05] transition">
                <PlayCircle className="w-4 h-4 text-lime-400 flex-shrink-0" />
                <div>
                  <p className="text-sm lg:text-base font-semibold text-white">Watch the playlist on YouTube</p>
                  <p className="text-xs lg:text-sm text-white/40 mt-0.5">Hear the songs before you pick one</p>
                </div>
              </a>
            )}
          </Step>

          {/* THE SENTENCE THAT DECIDES WHETHER AN ENTRY IS VALID.
              Entrants were downloading the instrumental and writing a brand
              new song over it, then entering that. Nothing said in plain words
              that the chorus is the song's and only the verses are theirs. */}
          <Step n={2} title="Record your verses over it">
            <p className="text-xs lg:text-base text-white/50 leading-relaxed">
              The chorus is already on the file and it stays as it is, that is the part that makes every entry the same song. The verses are yours: your words, your voice, your take. Sing it or remix it. Solo or as a group, and if your group wins the prize splits evenly across everyone listed.
            </p>
            <p className="text-xs lg:text-sm text-white/40 leading-relaxed">
              Writing a completely new song over the backing track is the one thing that does not count, however good it is.
            </p>
          </Step>

          <Step n={3} title="Post it on TikTok and tag us">
            <p className="text-xs lg:text-base text-white/50 leading-relaxed">
              Do this before the next step. You paste the link to that post when you enter, so it has to exist first. This one is required.
            </p>
          </Step>

          <Step n={4} title="Upload it here">
            <p className="text-xs lg:text-base text-white/50 leading-relaxed">
              Upload your track like any other, and switch <span className="text-white font-semibold">Enter into Sessions</span> on while you do. That toggle is your entry. There is no code to fetch from anyone.
            </p>
          </Step>
        </Panel>

        {/* WHAT YOU'LL NEED
            Above the courses, because the courses are twenty minutes and this
            is ten seconds, and the thing that lost entrants was discovering a
            requirement at the end rather than the beginning.
            The TikTok post is the one that matters. It is mandatory on the
            entry form and was mentioned nowhere until the final screen, so a
            student who does not use TikTok recorded a cover and then found out
            they could not enter. */}
        <Panel tone="need" id="what-you-need">
          <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase mb-3">
            What you will need
          </p>
          <ul className="space-y-2.5">
            {[
              ['An account here', user ? 'Done, you are signed in.' : 'Free, takes a minute.'],
              // The school line is gone rather than softened. It was already
              // marked optional and that was not enough: a checklist is where
              // somebody decides whether a competition is meant for them, and
              // naming a school at all answers that question wrongly. The form
              // no longer asks either.
              ['Your verses over the backing track', 'The chorus on the file stays; the verses are yours. Solo or as a group.'],
              ['A TikTok post of it, tagging us', 'This one is required. You paste the link when you enter, so post it before you upload.'],
            ].map(([what, why]) => (
              <li key={what} className="flex items-start gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-lime-400 flex-shrink-0 mt-1.5" />
                <span className="min-w-0">
                  <span className="block text-sm lg:text-base text-white">{what}</span>
                  <span className="block text-xs lg:text-sm text-white/40 mt-0.5">{why}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] lg:text-sm text-white/30 mt-3.5 leading-relaxed">
            There is no code to fetch from anyone. The system gives you one when you enter.
          </p>
        </Panel>

        {/* Judges + public vote */}
        <Panel tone="judging" className="flex items-start space-x-3">
          <ThumbsUp className="w-4 h-4 text-lime-400 flex-shrink-0 mt-0.5" />
          <p className="text-xs lg:text-base text-white/50 leading-relaxed">
            <span className="text-white font-semibold">Your votes pick the top 20.</span> The judges and everyone watching cut them to 10, and the judges pick the winner <span className="text-white font-semibold">live on the stream</span>. Post your cover on TikTok and rally votes.
          </p>
        </Panel>

        {compId && (
          <Panel tone="entries">
            <EntryGallery compId={compId} />
          </Panel>
        )}

        {/* Earlier seasons' winners, so they stay on the page while a new season runs. */}
        <SessionsPastSeasons currentCompId={compId} />

        {/* Three-phase timeline */}
        <Panel tone="phases" className="space-y-3 lg:space-y-4">
          <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">Three months, three phases</p>
          <div className="space-y-3 lg:space-y-0 lg:grid lg:grid-cols-3 lg:gap-4">
            {[
              // The courses block below is conditional on the two urls being
            // set in school_sessions_config, and this line was not. With the
            // urls empty the page told a student to "take the courses below"
            // and then showed no courses, which reads as something failing to
            // load rather than as something not published yet.
            { key: 'awareness', icon: Megaphone, title: 'Awareness',
              when: comp?.entries_open_at ? `Until ${phaseDate(comp.entries_open_at)}` : null,
              desc: hasCourses
                ? 'Get ready, take the courses below, check the song shortlist, spread the word.'
                : 'Get ready, learn the chorus, and start writing your verses.' },
              { key: 'submissions', icon: UploadIcon, title: 'Submissions',
                when: comp?.entries_open_at && comp?.entries_close_at
                  ? `${phaseDate(comp.entries_open_at)} to ${phaseDate(comp.entries_close_at)}`
                  : null,
                desc: 'Download the backing track, record your verses over it, and toggle "Enter into Sessions" when you upload.' },
              { key: 'voting', icon: ThumbsUp, title: 'Voting',
                when: comp?.voting_close_at ? `Ends ${phaseDate(comp.voting_close_at)}` : null,
                desc: 'The public vote picks the top 20. The judges and the live audience cut them to 10, then the judges choose the winner, live on the stream.' },
            ].map((p, i) => {
              const active = eligible && p.key === phase;
              return (
                <div key={p.key} className={`flex items-start space-x-3 lg:flex-col lg:space-x-0 lg:space-y-3 rounded-xl p-3.5 lg:p-4 border h-full ${active ? 'border-lime-400/40 bg-lime-400/[0.06]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${active ? 'bg-lime-400 text-black' : 'bg-white/[0.06] text-white/40'}`}>
                    <p.icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className={`text-sm lg:text-base font-semibold ${active ? 'text-lime-400' : 'text-white'}`}>
                      {i + 1}. {p.title} {active && <span className="text-[10px] font-bold uppercase tracking-wide ml-1">· Now</span>}
                    </p>
                    {/* The dates are the whole point of this strip. Three
                        cards labelled Awareness, Submissions and Voting with
                        no dates on them describe a shape, not a schedule. */}
                    {p.when && (
                      <p className={`text-[11px] lg:text-sm font-semibold mt-0.5 ${active ? 'text-lime-400/80' : 'text-white/30'}`}>
                        {p.when}
                      </p>
                    )}
                    <p className="text-xs lg:text-sm text-white/40 mt-0.5">{p.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
        {/* the end of the rules: reaching here unlocks the Enter button in the bar at the top */}
        <div ref={rulesEndRef} aria-hidden="true" />


        {/* Courses */}
        {(viralCourseUrl || platformCourseUrl) && (
          <Panel tone="courses" className="space-y-3 lg:space-y-4">
            <p className="text-lime-400 text-xs lg:text-sm font-bold tracking-widest uppercase">Free courses to get you ready</p>
            <div className="grid lg:grid-cols-2 gap-2.5 lg:gap-3">
              {/* Plays in place. A YouTube link becomes an inline player that
                  loads nothing until it is tapped; anything else stays the
                  link card it always was. See src/components/SchoolCourseCard.js */}
              {/* Both marked vertical. The audience comes from TikTok on a
                  phone, and the platform course is a screen recording of a
                  phone, so 9:16 is the frame that does not waste half its
                  width on black bars. Drop `vertical` from either one if that
                  course ends up shot wide. */}
              {/* A course broken into lessons shows the list; one that has
                  not been shows the playlist card exactly as before. Both
                  paths are live at once, so a course can be split up whenever
                  somebody gets round to it rather than all of them having to
                  move together. */}
              {platformLessons.length > 0 ? (
                <SchoolLessonList
                  lessons={platformLessons}
                  title="How to Use Feelz Machine"
                  desc="Recording, uploading, splits, so nobody's at a disadvantage."
                />
              ) : (
                <SchoolCourseCard
                  url={platformCourseUrl}
                  icon={PlayCircle}
                  vertical
                  title="How to Use Feelz Machine"
                  desc="Recording, uploading, splits, so nobody's at a disadvantage."
                />
              )}
              {viralLessons.length > 0 ? (
                <SchoolLessonList
                  lessons={viralLessons}
                  title="How to Make Viral Content"
                  desc="Get your song seen on TikTok and bring in votes."
                />
              ) : (
                <SchoolCourseCard
                  url={viralCourseUrl}
                  icon={BookOpen}
                  vertical
                  title="How to Make Viral Content"
                  desc="Get your song seen on TikTok and bring in votes."
                />
              )}
            </div>
          </Panel>
        )}

        {/* Phone copy of the button, in the place it has always been. On a
            desktop the one in the left column is the one you see. */}
        {ctaBlock && <div className="lg:hidden">{ctaBlock}</div>}

        {/* Always visible, regardless of eligibility, this is the whole
            point: schools outside the current run need a way in too. */}
        <DistrictNomination nextSeason={nextSeason} />

        {/* The line that used to sit here asked whoever was at a school to
            have their teacher get in touch. It was the last thing on the page
            and it re-framed the whole competition as a school thing on the way
            out. Running a tutorial somewhere is still worth doing, it just
            does not belong at the foot of the public entry page. */}
      </div>

      </div>
      </div>
    </div>
  );
}