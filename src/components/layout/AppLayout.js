import React, { useEffect, useState, useRef } from 'react';
import { Outlet, useNavigate, useLocation, useNavigationType } from 'react-router-dom';
import MobileNav from './MobileNav';
import WindowControlsOverlay from './WindowControlsOverlay';
import DesktopSidebar from './DesktopSidebar';
import AdminNav from '../AdminNav';
import DesktopPlayer from './DesktopPlayer';
import MiniPlayer from './MiniPlayer';
import FullPlayer from './FullPlayer';
import { usePlayer } from '../../contexts/PlayerContext';
import { useAuth } from '../../contexts/AuthContext';
import { myAvatar } from '../../utils/me';
import { useAppThemeInit } from '../../hooks/useAppTheme';
import { ListenerThemeProvider } from '../../contexts/ListenerThemeContext';
import { Bell, UserCircle, Radio } from 'lucide-react';
import useLiveStreams from '../../hooks/useLiveStreams';
import useNotifications from '../../contexts/useNotifications';
import { OfflineBanner } from '../../hooks/useOffline';
import ErrorBoundary from '../ErrorBoundary';
import CoursePrompt from '../CoursePrompt';
import SessionsVoteBanner from '../SessionsVoteBanner';
import { useStreak } from '../../hooks/useStreak';
import { StreakContext } from '../../contexts/StreakContext';
import InstallPrompt from '../InstallPrompt';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import CreateMenuModal from '../CreateMenuModal';
import ListenerCreateMenu from '../ListenerCreateMenu';

const NAV_HEIGHT         = 64;
const MINI_PLAYER_HEIGHT = 64;
const NAV_WITH_PLAYER    = NAV_HEIGHT + MINI_PLAYER_HEIGHT;

// ── Dynamic title map ─────────────────────────────────────────────────────────
const PAGE_TITLES = {
  '/':                    'Home',
  '/browse':              'Browse',
  '/library':             'Library',
  '/library/likes':       'Liked Songs',
  '/library/downloads':   'Downloads',
  '/library/recent':      'Recently Played',
  '/library/following':   'Following',
  '/library/playlists':   'Playlists',
  '/community':           'Community',
  '/hub':                 'Hub',
  '/profile':             'Profile',
  '/profile/edit':        'Edit Profile',
  '/notifications':       'Notifications',
  '/chat':                'Chat',
  '/dashboard':           'Artist Dashboard',
  '/upgrade':             'Upgrade',
  '/about':               'About',
  '/admin':               'Admin',
  '/admin/artists':       'All Artists · Admin',
  '/admin/analytics':     'Analytics · Admin',
  '/admin/moderation':    'Moderation · Admin',
  '/admin/boost':         'Boost Manager · Admin',
  '/admin/broadcast':     'Broadcast · Admin',
  '/admin/behavior':      'User Behavior · Admin',
  '/privacy-policy':      'Privacy Policy',
  '/terms-of-use':        'Terms of Use',
};

const BASE_TITLE = 'Feelz Machine';

function getTitle(pathname) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  if (pathname.startsWith('/artist/')) {
    const slug = pathname.split('/artist/')[1]?.split('/')[0];
    if (slug) return slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }
  if (pathname.startsWith('/album/'))             return 'Album';
  if (pathname.startsWith('/library/playlists/')) return 'Playlist · Library';
  if (pathname.startsWith('/chat/'))              return 'Chat Room';
  const prefix = Object.keys(PAGE_TITLES).find(k => k !== '/' && pathname.startsWith(k + '/'));
  if (prefix) return PAGE_TITLES[prefix];
  return null;
}

// ── Splash screen ─────────────────────────────────────────────────────────────
function SplashScreen() {
  return (
    <div className="fixed inset-0 z-[9999] bg-black flex flex-col items-center justify-center" style={{ left: 0, top: 0, right: 0, bottom: 0 }}>
      <div className="flex flex-col items-center space-y-4">
        <img src="/logo.png" alt="Feelz Machine" className="w-20 h-20 rounded-2xl shadow-2xl" />
        <div className="space-y-1 text-center">
          <p className="text-white font-bold text-xl tracking-tight">Feelz Machine</p>
          <p className="text-white/30 text-xs">Loading...</p>
        </div>
        <div className="flex space-x-1 mt-2">
          {[0, 1, 2].map(i => (
            <div key={i} className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce"
              style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── LIVE chip ────────────────────────────────────────────────────────────────
// In the phone's top bar, beside the bell, on every page: red and pulsing with the
// host's picture while somebody is live, amber when a stream is about to
// start, and a quiet LIVE button to the Live page the rest of the time, so
// streams and replays can always be found on a phone.
function LiveChip() {
  const { live, soon, first } = useLiveStreams({ withFirst: true });
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (pathname === '/live' || pathname.startsWith('/session/')) return <span />;
  if (!live && !soon) {
    return (
      <button onClick={() => navigate('/live')} aria-label="Live streams and replays"
        className="pointer-events-auto flex items-center gap-1.5 h-8 px-2.5 rounded-full border bg-white/[0.06] border-white/15">
        <Radio className="w-3.5 h-3.5 text-white/70" />
        <span className="text-[11px] font-black tracking-wide text-white/80">LIVE</span>
      </button>
    );
  }
  const isLive = live > 0;
  const host = first?.artists;
  const go = () => navigate(first && (isLive ? live === 1 : soon === 1) ? `/session/${first.id}` : '/live');
  return (
    <button onClick={go} aria-label={isLive ? 'Watch the live stream' : 'See the upcoming stream'}
      className={`pointer-events-auto flex items-center gap-1.5 h-8 pl-1 pr-2.5 rounded-full border ${isLive ? 'bg-red-500/15 border-red-500/40' : 'bg-amber-400/10 border-amber-400/30'}`}>
      <span className={`relative w-6 h-6 rounded-full overflow-hidden flex-shrink-0 ring-2 ${isLive ? 'ring-red-500 fm-live-ring' : 'ring-amber-400'}`}>
        {host?.profile_image_url
          ? <img src={host.profile_image_url} alt="" className="w-full h-full object-cover" />
          : <span className={`block w-full h-full ${isLive ? 'bg-red-500' : 'bg-amber-400'}`} />}
      </span>
      <span className={`text-[11px] font-black tracking-wide ${isLive ? 'text-red-300' : 'text-amber-300'}`}>
        {isLive ? (live > 1 ? `${live} LIVE` : 'LIVE') : 'SOON'}
      </span>
      <style>{`
        .fm-live-ring { animation: fm-live-ring 1.6s ease-in-out infinite; }
        @keyframes fm-live-ring { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.6); } 50% { box-shadow: 0 0 0 5px rgba(239,68,68,0); } }
        @media (prefers-reduced-motion: reduce) { .fm-live-ring { animation: none; } }
      `}</style>
    </button>
  );
}

// ── Bell button ───────────────────────────────────────────────────────────────
function MobileBellButton() {
  const { unreadCount } = useNotifications();
  const { user, artist, listener, isArtist } = useAuth();
  const navigate = useNavigate();

  const profilePath = isArtist && artist?.slug
    ? `/artist/${artist.slug}`
    : '/profile';

  if (!user) return null;

  return (
    <div
      className="md:hidden fixed top-0 left-0 right-0 z-[60] flex items-center justify-between px-4 pointer-events-none"
      style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)', height: 'calc(max(env(safe-area-inset-top, 0px), 12px) + 44px)' }}
    >
      <span />
      <div className="flex items-center space-x-1.5 pointer-events-auto">
        {/* The LIVE button sits where the streak badges were, next to the bell,
            so it never lands on a page's own title on the left. Streaks are
            reported in notifications instead. */}
        <LiveChip />

        {/* Notifications bell */}
        <button
          onClick={() => navigate('/notifications')}
          aria-label="Notifications"
          className="relative w-9 h-9 flex items-center justify-center rounded-full hover:bg-white/[0.06] transition"
        >
          <Bell className="w-5 h-5 text-white/60" />
          {unreadCount > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 flex items-center justify-center text-[9px] font-bold text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        {/* Profile shortcut */}
        <button
          onClick={() => navigate(profilePath)}
          aria-label="Profile"
          className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-white/[0.06] transition overflow-hidden"
        >
          {/* Was `isArtist ? artist?.profile_image_url : null`, which handed
              every listener a null and then the default icon, however good a
              picture they had uploaded. See src/utils/me.js. */}
          {myAvatar({ artist, listener, user }) ? (
            <img
              src={myAvatar({ artist, listener, user })}
              alt="Profile"
              className="w-full h-full object-cover rounded-full"
            />
          ) : (
            <UserCircle className="w-5 h-5 text-white/60" />
          )}
        </button>
      </div>
    </div>
  );
}

// ── Main layout ───────────────────────────────────────────────────────────────
export default function AppLayout() {
  const { currentTrack, isMinimized, isPlaying } = usePlayer();
  const { user, artist, loading, isArtist, isBeatmaker, viewAs, setViewAs } = useAuth();
  const location                    = useLocation();
  const [splashDone, setSplashDone] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  // Any page can open the create menu, optionally on a panel:
  //   window.dispatchEvent(new CustomEvent('fm:open-create', { detail: { tab: 'live' } }))
  const [createTab, setCreateTab] = useState('menu');
  useEffect(() => {
    const onOpen = (e) => { setCreateTab(e.detail?.tab || 'menu'); setShowCreateMenu(true); };
    window.addEventListener('fm:open-create', onOpen);
    return () => window.removeEventListener('fm:open-create', onOpen);
  }, []);

  // ONE BACK PRESS SHOULD NOT END THE MUSIC.
  //
  // People back out of the app and then report that playback does not
  // continue in the background. Backing out is not minimising: it closes the
  // page, and a closed page has no audio to continue. The app had no way to
  // say so at the only moment it matters.
  //
  // This asks once, and only when it is actually about to cost something.
  //
  // WHY IT CANNOT EAT NORMAL NAVIGATION, WHICH WOULD BE WORSE THAN THE BUG:
  //
  //   depthRef counts how deep into the app they have navigated. Above zero
  //   there is somewhere to go back TO, so back is ordinary navigation and
  //   this stays out of the way entirely.
  //
  //   It only speaks when depth is zero AND something is playing. Not
  //   playing, nothing to lose, they leave with one press as always.
  //
  //   The second press inside two and a half seconds always goes through, so
  //   even if the depth count is ever wrong the cost is one extra press, not
  //   a trapped user.
  const navType    = useNavigationType();
  const depthRef   = useRef(0);
  const lastBackRef = useRef(0);
  const isPlayingRef = useRef(false);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => {
    if (navType === 'PUSH') depthRef.current += 1;
    else if (navType === 'POP') depthRef.current = Math.max(0, depthRef.current - 1);
  }, [location.key, navType]);

  useEffect(() => {
    // Standalone only. In a browser tab, back belongs to the tab and the
    // person has other ways out; interfering there is rude.
    let standalone = false;
    try {
      standalone = window.matchMedia?.('(display-mode: standalone)')?.matches === true
        || window.navigator.standalone === true;
    } catch { standalone = false; }
    if (!standalone) return undefined;

    let armed = true;
    // One sentinel, pushed once. Pushing per state change would pile up
    // entries and take several presses to escape.
    try { window.history.pushState({ feelzBackGuard: true }, ''); } catch {}

    const onPop = () => {
      if (!armed) return;
      if (depthRef.current > 0) return;
      if (!isPlayingRef.current) return;
      const now = Date.now();
      if (now - lastBackRef.current < 2500) return;   // they meant it
      lastBackRef.current = now;
      try {
        window.showToast?.('Press back again to leave. Minimise instead and the music keeps playing.');
      } catch {}
      try { window.history.pushState({ feelzBackGuard: true }, ''); } catch {}
    };

    window.addEventListener('popstate', onPop);
    return () => { armed = false; window.removeEventListener('popstate', onPop); };
  }, []);

  // Load and apply saved listener theme on startup
  useAppThemeInit();

  // Daily streak, fires ONCE here; all other components read from StreakContext
  const streakValue = useStreak(user);

  // Tour, fires once per account type after first sign-up

  // Splash: wait for auth, then small buffer to avoid flash
  useEffect(() => {
    if (!loading) {
      const t = setTimeout(() => setSplashDone(true), 300);
      return () => clearTimeout(t);
    }
  }, [loading]);

  // THE REDIRECT THAT WAS SENDING EVERYBODY TO /setup IS GONE FROM HERE.
  //
  // There were TWO guards watching the same condition and sending people to
  // two different places:
  //
  //   AppRouter.OnboardingGuard  user with no profile -> /welcome
  //   this one                   user with no profile -> /setup
  //
  // /welcome is the onboarding. /setup is a settings page full of fields. This
  // effect runs on every location change, so in the race between them this one
  // usually won, which means new accounts were being dropped into settings and
  // never saw onboarding at all. That is why signing up appeared to skip it.
  //
  // It was also firing at people who HAVE a profile. hasProfile is
  // `!!artist || !!listener`, computed from two reads that can simply fail. A
  // 503 from Supabase, which your console has been showing, makes both reads
  // come back empty, hasProfile goes false, and a returning account with years
  // of history gets bounced to /setup as though it were brand new. The guard
  // could not tell "this person has no profile" from "we could not load it".
  //
  // OnboardingGuard owns this decision now. It checks the same tables AND
  // hasSeenWelcome(), so somebody who has already been through the flow is let
  // into the app even when the rows do not come back, which is the right
  // failure: a thin profile they can fix in settings beats an account that
  // cannot be used.
  //
  // Nothing replaces it here on purpose. One guard, one destination.

  // Dynamic page titles
  useEffect(() => {
    const title = getTitle(location.pathname);
    document.title = title ? `${title} · ${BASE_TITLE}` : BASE_TITLE;
  }, [location.pathname]);

  // Push notifications, auto-subscribe on load if permission already granted,
  // or prompt if this user follows artists but hasn't granted permission yet.
  const { supported, subscribed, subscribe } = usePushNotifications(user);
  useEffect(() => {
    if (!user || !supported || subscribed || !splashDone) return;
    try {
      if (typeof Notification === 'undefined') return;

      if (Notification.permission === 'granted') {
        // Already granted, re-upsert existing sub in case it went stale
        navigator.serviceWorker.ready.then(reg =>
          reg.pushManager.getSubscription()
        ).then(async (existingSub) => {
          if (existingSub) {
            const { supabase: sb } = await import('../../supabaseClient');
            const p256dh = btoa(String.fromCharCode(...new Uint8Array(existingSub.getKey('p256dh'))));
            const auth   = btoa(String.fromCharCode(...new Uint8Array(existingSub.getKey('auth'))));
            await sb.from('push_subscriptions').upsert(
              { user_id: user.id, endpoint: existingSub.endpoint, p256dh, auth },
              { onConflict: 'user_id,endpoint' }
            );
          } else {
            subscribe().catch(() => {});
          }
        }).catch(() => {});

      }
      // Deliberately no prompt here. Asking on app load gets denied
      // permanently by most people, and the browser gives no second chance.
      // The ask now happens right after a follow, via
      // utils/askNotificationPermission.js, where it connects to something
      // the person just chose to do.
    } catch {}
  }, [user, supported, subscribed, splashDone]);

  const mobilePaddingBottom = currentTrack ? NAV_WITH_PLAYER : NAV_HEIGHT;

  if (!splashDone) return <SplashScreen />;

  return (
    <ListenerThemeProvider>
    <StreakContext.Provider value={streakValue}>
      <div className="min-h-screen bg-black text-white">
        {/* The installed desktop app's own title bar. Renders nothing at all
            unless Window Controls Overlay is actually on, which means a
            browser tab and a phone are untouched by it. */}
        <WindowControlsOverlay />

        {/* Offline detection, fixed banner, renders above everything */}
        <OfflineBanner />

        {/* Listener mode banner */}
        {viewAs === 'listener' && (
          <div className="fixed top-0 inset-x-0 z-[200] flex items-center justify-between px-4 py-2 fm-wco-offset-top"
            style={{ background: 'rgba(139,92,246,0.95)', backdropFilter: 'blur(8px)' }}>
            <p className="text-xs font-semibold text-white">🎧 Listening as fan</p>
            <button onClick={() => setViewAs(null)}
              className="text-xs font-bold text-white/80 hover:text-white transition px-2 py-1 rounded-lg bg-white/20">
              Switch back
            </button>
          </div>
        )}

        <DesktopSidebar />
        <MobileBellButton />

        <main
          className="w-full md:w-[calc(100%-256px)] md:ml-64"
          style={{
            paddingBottom: `calc(${mobilePaddingBottom}px + var(--safe-area-bottom, 0px))`,
            WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain',
          }}
        >
          <style>{`
            @media (min-width: 768px) {
              main { padding-bottom: ${currentTrack ? '100px' : '0px'} !important; }
            }
            /* When the docked desktop player is expanded it sits fixed at
               right-0 over 400px. Reserve that space so it pushes content
               aside instead of covering it, otherwise "browse while
               listening" doesn't actually work, the player just hides
               whatever is on the right of the page. */
            @media (min-width: 1024px) {
              main { padding-right: ${currentTrack && !isMinimized ? '400px' : '0px'}; transition: padding-right 0.18s ease; }
            }
          `}</style>
          {/* Waits for the welcome tour to finish, then offers the course
              once. Dismissed for good on the X. See src/components/CoursePrompt.js */}
          <CoursePrompt userId={user?.id} />

          {/* The admin bar belongs INSIDE this column, not above the app.
              
              It was rendered in AppRouter above <Routes>, which put it outside
              AppLayout entirely. Out there it knew nothing about the layout:
              on desktop it started at x=0 and the first third of it rendered
              underneath the fixed 256px sidebar, and on mobile it sat above
              the app header and covered the streak badge, the bell and the
              avatar.
              
              In here it inherits md:ml-64 from <main>, so it clears the
              sidebar without needing a number of its own, and it sits below
              the header on a phone like any other page content. */}
          <AdminNav />

          {/* Sessions voting, flagged on every page while it is open (or the final is live). */}
          <SessionsVoteBanner />

          <div className="md:px-8 md:pt-8 w-full">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>

        {location.pathname !== "/" && <FullPlayer />}
        {location.pathname !== "/" && <DesktopPlayer />}
        {location.pathname !== "/" && <MiniPlayer />}
        <MobileNav onOpenCreateMenu={() => { setCreateTab('menu'); setShowCreateMenu(true); }} />


        {/* Rendered as a sibling of MobileNav, not a child, MobileNav
            unmounts itself when the on-screen keyboard opens (sensible for
            a bottom nav bar on its own), which was taking this modal down
            with it the instant someone tried to type into it. */}
        {showCreateMenu && (isArtist || isBeatmaker) && (
          <CreateMenuModal
            artist={artist}
            user={user}
            initialTab={createTab}
            onClose={() => { setShowCreateMenu(false); setCreateTab('menu'); }}
          />
        )}
        {showCreateMenu && !isArtist && !isBeatmaker && (
          <ListenerCreateMenu onClose={() => setShowCreateMenu(false)} />
        )}

        {/* The welcome tour is gone. It was thirty slides, sixteen for a
            listener and fourteen for an artist, firing after somebody had
            already answered five questions and before they had got anything
            out of the app. That is where people left.
            The same material now lives in the course at /learn, offered by
            CoursePrompt and reachable from both plus menus and About, so it
            is there when somebody wants it instead of standing between them
            and the music. */}
        <InstallPromptForApp />
      </div>
    </StreakContext.Provider>
    </ListenerThemeProvider>
  );
}

// The install card offers the app you are in: Feelz Games on the games pages,
// Feelz Machine everywhere else. Each has its own "not now", so dismissing
// one never hides the other.
function InstallPromptForApp() {
  const { pathname } = useLocation();
  if (pathname === '/games' || pathname.startsWith('/games/')) {
    return <InstallPrompt key="games" appName="Feelz Games" iconSrc="/games-icon-192.png" storageKey="install_prompt_games_dismissed" blurb="Feelz Run and G.I.L.L. with their own icon, straight from your home screen." />;
  }
  return <InstallPrompt key="main" />;
}
