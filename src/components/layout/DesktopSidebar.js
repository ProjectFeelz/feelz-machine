import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Search, Library, User, Sparkles, Gamepad2, Radio, Coins, Upload, Trophy, SlidersHorizontal } from 'lucide-react';
import useStudioAccess, { STUDIO_URL } from '../../hooks/useStudioAccess';
import useWhispaAccess, { WhispaIcon, WHISPACUTS_URL } from '../../hooks/useWhispaAccess';
import { useAuth } from '../../contexts/AuthContext';
import { Bell } from 'lucide-react';
import useNotifications from '../../contexts/useNotifications';
import { myAvatar, myName, myInitial } from '../../utils/me';
import useLiveStreams from '../../hooks/useLiveStreams';
import useSchoolSessions from '../../hooks/useSchoolSessions';

// navItems built dynamically in component based on role

function Logo() {
  return (
    <svg width="36" height="36" viewBox="0 0 64 64" fill="none">
      <rect width="64" height="64" rx="14" fill="#0d0d0d"/>
      <rect x="1" y="1" width="62" height="62" rx="13" stroke="#8CAB2E" strokeWidth="2.5"/>
      <text x="32" y="40" fontFamily="Arial Black, Impact, sans-serif" fontSize="26" fontWeight="900" fill="#8CAB2E" textAnchor="middle" letterSpacing="-2">FM</text>
      <rect x="16" y="44" width="32" height="2.5" rx="1.25" fill="#8CAB2E" opacity="0.4"/>
    </svg>
  );
}

function DesktopNotifButton() {
  const { unreadCount } = useNotifications();
  const navigate = useNavigate();
  return (
    <button
      onClick={() => navigate('/notifications')}
      aria-label="Notifications"
      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-white/[0.04] transition">
      <span className="text-xs text-white/55 font-medium">Notifications</span>
      <div className="relative">
        <Bell className="w-4 h-4 text-white/55" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-red-500 flex items-center justify-center text-[8px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </div>
    </button>
  );
}

// The Google Play and App Store buttons lived here. Feelz Machine is a PWA and
// is staying one, so there is nothing to send anyone to a store for. The
// platform_settings keys play_store_url and app_store_url are no longer read by
// anything in the app; they are left in the database rather than dropped, so
// this is a code change and not a data migration.

export default function DesktopSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, artist, listener, isBeatmaker } = useAuth();
  // ABOVE navItems, NOT BELOW IT.
  //
  // This sat next to useLiveStreams further down, which is where the other
  // hooks live, and navItems reads it. A const is in the temporal dead zone
  // until its own line runs, so building the array threw "Cannot access 'd'
  // before initialization" and the router caught it as a screen that failed
  // to load. The whole sidebar, and the page with it, went down.
  const sessionsGate = useSchoolSessions();
  // FM Studio, the browser DAW. Shown to everyone once it launches, and to
  // platform admins before that. It is its own page, not a route in this app.
  const studioOpen = useStudioAccess();
  // WhispaCuts, the team's content app: only for people it lets in.
  const whispaOpen = useWhispaAccess();

  // GROUPED, BECAUSE TEN ITEMS IN A COLUMN IS A LIST, NOT A STRUCTURE.
  //
  // The nav grew from six to ten tonight and every one of them sat at the
  // same weight, so finding anything meant reading all of it. The groups are
  // the three reasons somebody opens this app, in the order they apply:
  // make something, listen to something, see what is on right now, then your
  // own things.
  //
  // Upload has no heading and sits above the first one. It is the only item
  // that is an ACTION rather than a place, and giving it a heading of its own
  // would be a label on a group of one.
  const navGroups = [
    {
      heading: null,
      // UPLOADING HAD NO FRONT DOOR ON THE WEB, AND IT GOES FIRST.
      //
      // On a phone the create menu has Upload Track in it. On a desktop there
      // is no create menu, so the only way in was Profile, then the Catalog
      // tab, which nobody works out on their own. The one thing an artist
      // comes here to DO was the one thing with no button.
      //
      // Artists and beat makers only, so a listener never sees it and the nav
      // stays short for the people who are here to listen.
      items: [
        ...(artist || isBeatmaker
          ? [{ path: '/dashboard?tab=catalog', icon: Upload, label: isBeatmaker ? 'Upload Beat' : 'Upload' }]
          : []),
        // Directly under Upload, above For You.
        ...(studioOpen ? [{ path: STUDIO_URL, icon: SlidersHorizontal, label: 'FM Studio', external: true }] : []),
      ],
    },
    {
      heading: 'Listen',
      items: [
        { path: '/',        icon: Sparkles, label: 'For You' },
        { path: '/home',    icon: Home,     label: 'Home' },
        { path: '/browse',  icon: Search,   label: 'Browse' },
        { path: '/library', icon: Library,  label: 'Library' },
      ],
    },
    {
      heading: 'Happening',
      items: [
        { path: '/live',  icon: Radio,    label: 'Live' },
        // SESSIONS EARNED THIS OFF THE NUMBERS.
        //
        // Over 60 days app_events recorded 4,650 views across sessions,
        // sessions_entry and sessions_vote, out of roughly 7,800 tracked
        // views in total. The most used thing on the platform had no entry
        // in the nav at all.
        //
        // Gated exactly as the create menu gates it, so it appears while a
        // competition is open to this person and disappears afterwards
        // rather than becoming a permanent link to a finished event.
        ...(sessionsGate.enabled && sessionsGate.allowed && !sessionsGate.loading
          ? [{ path: '/sessions', icon: Trophy, label: 'Sessions' }]
          : []),
        { path: '/games', icon: Gamepad2, label: 'Games' },
      ],
    },
    {
      heading: 'Yours',
      items: [
        { path: '/profile',    icon: User,  label: isBeatmaker ? 'Studio' : 'Profile' },
        // The one way to earn here that nobody stumbles across: it pays for
        // bringing people in, and it was buried three taps deep in Settings.
        { path: '/affiliates', icon: Coins, label: 'Affiliates' },
        ...(whispaOpen ? [{ path: WHISPACUTS_URL, icon: WhispaIcon, label: 'WhispaCuts', external: true, newTab: true }] : []),
      ],
    },
  ];

  // The Live item says when somebody is live or about to be.
  const liveNow = useLiveStreams();

  const handleNav = (path, external, newTab) => {
    if (newTab) { window.open(path, '_blank', 'noopener'); return; }
    if (external) { window.location.assign(path); return; }
    if ((path === '/library' || path === '/profile') && !user) {
      navigate('/login');
      return;
    }
    navigate(path);
  };

  return (
    <aside
      className="hidden md:flex flex-col w-64 fixed left-0 bottom-0 z-40 overflow-hidden border-r border-white/[0.06]"
      style={{
        // top comes from --fm-titlebar rather than being pinned at 0, so the
        // sidebar starts below the app's own title bar when the installed
        // desktop app is drawing one. The variable is 0px everywhere else, so
        // this is the same top-0 it has always been in a browser tab and on a
        // phone.
        top: 'var(--fm-titlebar, 0px)',
        // Frosted glass with a faint brand tint: green at the top, violet
        // settling at the bottom, so the bar reads as part of the app rather
        // than a grey slab.
        background: 'linear-gradient(180deg, rgba(144,175,47,0.07) 0%, rgba(14,14,18,0.78) 28%, rgba(14,14,18,0.78) 70%, rgba(124,58,237,0.08) 100%)',
        backdropFilter: 'blur(28px) saturate(150%)',
        WebkitBackdropFilter: 'blur(28px) saturate(150%)',
        borderRight: '1px solid rgba(255,255,255,0.08)',
        boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.03), 8px 0 40px rgba(0,0,0,0.45)',
      }}>
      {/* A soft glow behind the logo */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-16 -left-10 w-56 h-56 rounded-full blur-3xl" style={{ background: 'rgba(144,175,47,0.10)' }} />

      {/* Logo */}
      <div className="relative flex items-center space-x-3 px-6 py-6 flex-shrink-0">
        <Logo />
        <div>
          <span className="text-sm font-bold text-white tracking-tight">Feelz Machine</span>
          <p className="text-xs text-white/55">Music Platform</p>
        </div>
      </div>

      {/* Divider */}
      <div className="mx-6 mb-4 h-px" style={{ background: 'linear-gradient(90deg, rgba(144,175,47,0.35), rgba(255,255,255,0.04))' }} />

      {/* Nav links */}
      <nav className="relative flex-1 px-4 space-y-1 overflow-y-auto">
        {navGroups.map(({ heading, items }) => (
          items.length === 0 ? null : (
          <div key={heading || 'top'} className={heading ? 'pt-3 first:pt-0' : ''}>
            {heading && (
              // White at 20 percent over black is not a colour, it is a
              // smudge. The headings are the only thing telling you the nav
              // is grouped, so they get the brand green and enough size to
              // land, with a hairline to carry the eye across.
              <div className="flex items-center gap-2 px-3 pb-2 pt-1">
                <p
                  className="text-[11px] font-bold uppercase tracking-[0.14em] whitespace-nowrap"
                  style={{ color: '#A6C73A' }}
                >
                  {heading}
                </p>
                <span
                  className="h-px flex-1"
                  style={{ background: 'linear-gradient(90deg, rgba(166,199,58,0.30), rgba(166,199,58,0))' }}
                />
              </div>
            )}
            <div className="space-y-1">
        {items.map(({ path, icon: Icon, label, external, newTab }) => {
          const isActive = location.pathname === path || (path !== '/' && location.pathname.startsWith(path)) || (path === '/' && location.pathname === '/for-you');
          return (
            <button
              key={path}
              onClick={() => handleNav(path, external, newTab)}
              // Profile carries a visible edge even when it is not the page
              // you are on. Everything above it is somewhere to go; Profile is
              // YOUR stuff, and it was reading as one more item in a list of
              // nine. A border is enough to separate it without shouting.
              className={`relative w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl transition-all text-left group border ${
                isActive
                  ? 'text-white border-white/[0.09]'
                  : path === '/profile'
                    ? 'text-white/75 hover:text-white border-white/[0.14] hover:border-white/[0.22] hover:bg-white/[0.04]'
                    : 'text-white/60 hover:text-white/85 border-transparent hover:bg-white/[0.04] hover:border-white/[0.05]'
              }`}
              style={isActive ? {
                background: 'linear-gradient(90deg, rgba(144,175,47,0.16), rgba(255,255,255,0.05) 70%)',
                backdropFilter: 'blur(10px)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06), 0 4px 18px rgba(0,0,0,0.25)',
              } : {}}>
              {isActive && <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ background: '#90AF2F', boxShadow: '0 0 10px rgba(144,175,47,0.8)' }} />}
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 transition-all ${
                isActive ? '' : 'group-hover:bg-white/[0.05]'
              }`} style={isActive ? { background: 'rgba(144,175,47,0.18)', color: '#b5d34a' } : {}}>
                <Icon className="w-4 h-4 flex-shrink-0 transition-colors" strokeWidth={isActive ? 2.2 : 1.6} />
              </div>
              <span className={`flex-1 min-w-0 truncate text-sm transition-all ${isActive ? 'font-semibold' : 'font-normal'}`}>
                {label}
              </span>
              {path === '/live' && (liveNow.live > 0 || liveNow.soon > 0) ? (
                <span className={`ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-black tracking-wider flex-shrink-0 ${liveNow.live ? 'bg-red-500 text-white' : 'bg-amber-400/90 text-black'}`}>
                  {liveNow.live ? <><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> LIVE</> : 'SOON'}
                </span>
              ) : isActive && (
                <div className="ml-auto w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#90AF2F' }} />
              )}
            </button>
          );
        })}
            </div>
          </div>
          )
        ))}
      </nav>

      {/* Bottom section */}
      <div className="relative px-4 pb-6 space-y-2 flex-shrink-0">
        <div className="mx-2 mb-3 h-px bg-white/[0.06]" />

        {/* Notifications */}
        <DesktopNotifButton />

        {/* About moved into Profile, under Legal. It is read once, if ever,
            and it was holding a permanent slot next to things people use every
            day. Affiliates took the space, which somebody can actually earn
            from. */}

        {/* Account card.
            Was gated on `{artist && ...}`, so a listener got no card at all:
            no picture, no name, nothing to click. It renders for anybody
            signed in now, and the picture and name come from the shared
            resolver in src/utils/me.js rather than from the artist row. */}
        {user && (
          <button
            onClick={() => navigate(artist?.slug ? `/artist/${artist.slug}` : `/listener/${user.id}`)}
            className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] transition-all group"
            style={{ border: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.03)', backdropFilter: 'blur(10px)' }}>
            <div className="w-8 h-8 rounded-full overflow-hidden bg-white/10 flex-shrink-0 ring-2 ring-white/10">
              {myAvatar({ artist, listener, user })
                ? <img src={myAvatar({ artist, listener, user })} alt="" className="w-full h-full object-cover" />
                : <div className="w-full h-full flex items-center justify-center">
                    <span className="text-xs font-bold text-white/60">{myInitial({ artist, listener, user })}</span>
                  </div>
              }
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-xs font-semibold text-white/70 group-hover:text-white truncate transition-colors">
                {myName({ artist, listener, user })}
              </p>
              <p className="text-xs text-white/25">View profile →</p>
            </div>
          </button>
        )}

        {!user && (
          <button
            onClick={() => navigate('/login')}
            className="w-full px-4 py-3 rounded-xl text-sm font-bold text-black transition hover:opacity-90 active:scale-[0.98]"
            style={{ background: 'white' }}>
            Sign in
          </button>
        )}
      </div>
    </aside>
  );
}