import { Helmet } from 'react-helmet-async';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useStreakContext } from '../contexts/StreakContext';
import { useTier } from '../contexts/useTier';
import useSchoolSessions from '../hooks/useSchoolSessions';
import { supabase } from '../supabaseClient';
import { screen } from '../utils/track';
import FollowUs from '../components/FollowUs';
import CollabThread from '../components/CollabThread';
import ProfileCompletionBanner from '../components/ProfileCompletionBanner';
import RoleConfirmationPrompt from '../components/RoleConfirmationPrompt';
import {
  Shield, Users, BarChart3, Music, Flame,
  Upload, HeartHandshake, Bell, Palette, MessageCircle,
  ChevronRight, Crown, Zap, Star, LayoutDashboard,
  User, LogOut, DollarSign, Radio, Mic2,
  Loader, X, Youtube, Info, Search,
  Plus, MessageSquare, Check, Send, Store, Trophy, EyeOff, Bug, Newspaper, MailCheck,
  SlidersHorizontal} from 'lucide-react';
import { sendNotification } from '../utils/notify';

function LinkCard({ icon: Icon, label, description, path, color, onClick }) {
  const navigate = useNavigate();


  return (
    <button
      onClick={() => onClick ? onClick() : navigate(path)}
      className="w-full flex items-center space-x-4 p-4 bg-white/[0.05] rounded-xl border border-white/[0.10] hover:bg-white/[0.08] active:bg-white/[0.10] transition text-left group"
    >
      <div className={`w-11 h-11 rounded-lg ${color} flex items-center justify-center flex-shrink-0`}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-white">{label}</p>
        {description && <p className="text-xs text-white/50 mt-0.5">{description}</p>}
      </div>
      <ChevronRight className="w-4 h-4 text-white/15 group-hover:text-white/30 transition flex-shrink-0" />
    </button>
  );
}

function SectionHeader({ title, icon: Icon }) {
  return (
    <div className="flex items-center space-x-2 mb-3 px-1">
      <Icon className="w-4 h-4 text-white/30" />
      <h2 className="text-xs uppercase tracking-wider text-white/30 font-semibold">{title}</h2>
    </div>
  );
}

function Section({ title, icon: Icon, children }) {
  return (
    <div className="mb-6">
      <SectionHeader title={title} icon={Icon} />
      <div className="space-y-2 md:grid md:grid-cols-2 md:gap-2 md:space-y-0">{children}</div>
    </div>
  );
}

const ARTIST_TABS = [
  { key: 'home',    label: 'Home' },
  { key: 'collabs', label: 'Collabs' },
];

export default function HubPage() {
  // One line, and the reports on /admin/app-usage have something to say.
  React.useEffect(() => screen('hub'), []);

  const navigate = useNavigate();

  // Resolved by name rather than a hardcoded id, so recreating the room
  // does not silently break this button. If it has been deleted the person
  // is told, instead of being dropped on a blank chat screen.
  const openBugRoom = async () => {
    const { data, error } = await supabase
      .from('chat_rooms')
      .select('id, name')
      .ilike('name', '%bug%')
      .limit(1)
      .maybeSingle();
    if (error) { console.error('[hub] bug room lookup failed:', error.code, error.message); }
    if (data?.id) { navigate(`/chat/${data.id}`); return; }
    navigate('/community');
  };

  const { user, artist, isAdmin, isArtist, signOut } = useAuth();
  const { tierSlug, tierLoading, isPremium, trackCount, uploadsRemaining, isFree } = useTier();

  // WHAT THE PLAN CARD SAYS.
  //
  // It used to say "Upgrade to unlock more features", which tells the reader
  // nothing they did not know and sounds like a paywall. This is the only
  // place every artist passes, so it says where they actually are instead.
  //
  // Somebody with no songs up is NOT asked for money. Telling an artist about
  // a paid plan before they have put anything out is asking before giving.
  const planLine = () => {
    if (!isFree) return 'Manage your subscription';
    const used = Number(trackCount) || 0;
    const left = typeof uploadsRemaining === 'function' ? Number(uploadsRemaining()) : null;
    if (used === 0)  return 'Your first two songs are free. Put one up.';
    if (left === 1)  return 'One free upload left. Pro makes it unlimited.';
    if (left === 0)  return 'Both free uploads used. Pro makes it unlimited.';
    return 'Albums, download sales and chat rooms come with Pro.';
  };
  const { streak } = useStreakContext();
  const [activeTab, setActiveTab] = useState('home');
  const [isRetailVenue, setIsRetailVenue] = useState(false);
  const [retailStaffRole, setRetailStaffRole] = useState(null);
  const [isNewsletterEditor, setIsNewsletterEditor] = useState(false);
  const [isSchoolSessionsJudge, setIsSchoolSessionsJudge] = useState(false);
  // THE ONLY WAY INTO SESSIONS FROM INSIDE THE APP.
  //
  // Until now the only links to it anywhere were the admin cards and the
  // judge card below, both of which a listener never sees. So a competition
  // with a public vote could be reached only by somebody who already knew the
  // URL, which is most of why nobody has voted. The gate is the same one the
  // landing page uses and it fails closed, so nothing appears when the
  // competition is off or the viewer is outside the region.
  const sessionsGate = useSchoolSessions();
  const sessionsOpen = sessionsGate.enabled && sessionsGate.allowed && !sessionsGate.loading;
  const sessionsClosed = (() => {
    const c = sessionsGate.config?.competition;
    return !!(c?.voting_close_at && Date.now() > new Date(c.voting_close_at).getTime());
  })();
  const sessionsVotingOpen = (() => {
    const c = sessionsGate.config?.competition;
    if (!c) return false;
    const now = Date.now();
    const opens  = c.voting_open_at  ? new Date(c.voting_open_at).getTime()  : null;
    const closes = c.voting_close_at ? new Date(c.voting_close_at).getTime() : null;
    if (closes && now > closes) return false;
    if (opens && now < opens) return false;
    return !!(opens || closes);
  })();

  useEffect(() => {
    if (!user) return;
    supabase.from('school_sessions_judges').select('id').eq('user_id', user.id).limit(1)
      .then(({ data }) => setIsSchoolSessionsJudge((data || []).length > 0));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase.from('newsletter_editors').select('id').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setIsNewsletterEditor(!!data));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase.from('retail_venues').select('id').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => setIsRetailVenue(!!data));
  }, [user]);

  // Retail staff who are not platform admins. Before this they had access to
  // /retail-admin and no way to reach it, the Hub only offered the panel to
  // admins, so the only route in was a URL someone had to send them.
  useEffect(() => {
    if (!user) return;
    supabase.from('retail_admins').select('id, role').eq('user_id', user.id).maybeSingle()
      .then(({ data, error }) => {
        // 42703 means migration 122 has not run yet; treat any row as full
        // access, which is what it meant before levels existed.
        if (error && error.code === '42703') {
          supabase.from('retail_admins').select('id').eq('user_id', user.id).maybeSingle()
            .then(({ data: d2 }) => setRetailStaffRole(d2 ? 'manager' : null));
          return;
        }
        setRetailStaffRole(data ? (data.role === 'manager' ? 'manager' : 'editor') : null);
      });
  }, [user]);

  const [showDMModal, setShowDMModal]           = useState(false);
  const [dmUserId, setDmUserId]                 = useState('');
  const [dmArtistId, setDmArtistId]             = useState('');
  const [dmUserName, setDmUserName]             = useState('');
  const [dmMessage, setDmMessage]               = useState('');
  const [dmSending, setDmSending]               = useState(false);
  const [dmSent, setDmSent]                     = useState(false);
  const [dmSearch, setDmSearch]                 = useState('');
  const [dmResults, setDmResults]               = useState([]);
  const [dmSearching, setDmSearching]           = useState(false);
  const fmtDuration = (s) => {
    if (!s) return '';
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };

  const searchDMUsers = async (q) => {
    setDmSearch(q);
    if (q.length < 2) { setDmResults([]); return; }
    setDmSearching(true);
    const { data } = await supabase.from('artists')
      .select('id, user_id, artist_name, profile_image_url')
      .ilike('artist_name', `%${q}%`).limit(8);
    setDmResults(data || []);
    setDmSearching(false);
  };

  const sendAdminDM = async () => {
    if (!dmUserId || !dmMessage.trim() || dmSending) return;
    setDmSending(true);
    try {
      // Migration 106. admin_message is an admin-only type there, checked
      // against the admins table rather than trusted from the client, so this
      // now delivers instead of 403ing.
      await sendNotification(supabase, 'admin_message (HubPage)', {
        type:            'admin_message',
        recipientUserId: dmUserId,
        artistId:        dmArtistId || null,
        title:           'Message from Feelz Machine',
        message:         dmMessage.trim(),
        metadata:        { from_admin: true },
      });
      setDmSent(true);
      setTimeout(() => {
        setDmSent(false); setShowDMModal(false);
        setDmMessage(''); setDmUserId(''); setDmArtistId(''); setDmUserName(''); setDmSearch(''); setDmResults([]);
      }, 2000);
    } catch (err) { console.error('Admin DM error:', err); }
    setDmSending(false);
  };
  const tierConfig = {
    premium: { label: 'Premium', color: 'text-yellow-400', bg: 'bg-yellow-500/10', icon: Crown },
    pro:     { label: 'Pro',     color: 'text-purple-400', bg: 'bg-purple-500/10', icon: Zap },
    free:    { label: 'Free',    color: 'text-white/30',   bg: 'bg-white/[0.04]',  icon: Star },
  };
  const tier     = tierConfig[tierSlug] || tierConfig.free;
  const TierIcon = tier.icon;

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center px-6">
        <User className="w-12 h-12 text-white/10 mb-4" />
        <h2 className="text-lg font-semibold text-white mb-2">Sign in to continue</h2>
        <p className="text-sm text-white/30 mb-4">Access your dashboard, library and more</p>
        <button onClick={() => navigate('/login')}
          className="px-6 py-2.5 bg-white text-black rounded-lg font-medium text-sm">
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="pb-32 px-4 md:px-0">
      <Helmet>
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/logo192.png" />
        <title>Hub · Feelz Machine</title>
        <meta name="description" content="Your Feelz Machine control center, access your dashboard, library, community and settings." />
        <link rel="canonical" href="https://www.feelzmachine.com/hub" />
        <meta property="og:title" content="Hub · Feelz Machine" />
        <meta property="og:url" content="https://www.feelzmachine.com/hub" />
      </Helmet>

      {/* Header */}
      <div className="mb-6 sticky top-0 z-20 bg-black/95 backdrop-blur-xl md:relative md:top-auto md:bg-transparent md:backdrop-blur-none pt-14 md:pt-4 pb-3 -mx-4 px-4 border-b border-white/[0.04] md:border-none">
        <div className="flex items-center space-x-3 mb-1">
          <LayoutDashboard className="w-6 h-6 text-white/60" />
          <h1 className="text-2xl font-bold text-white">Hub</h1>
        </div>
        <p className="text-sm text-white/40">Your control center</p>

        {streak > 1 && (
          <div className="flex items-center space-x-1.5 mt-1">
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            <span className="text-xs font-semibold text-orange-400">{streak}-day streak</span>
            {streak >= 7 && <span className="text-[10px] text-orange-400/50">🔥</span>}
          </div>
        )}

        {isArtist && (
          <div className="flex space-x-1 mt-4 bg-white/[0.03] rounded-lg p-1">
            {ARTIST_TABS.map(({ key, label }) => (
              <button key={key} onClick={() => setActiveTab(key)}
                className={`flex-1 py-2 rounded-md text-sm font-medium transition ${
                  activeTab === key ? 'bg-white text-black' : 'text-white/40 hover:text-white/70'
                }`}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Collabs tab */}
      {isArtist && activeTab === 'collabs' && (
        <div className="space-y-4">
          <CollabThread />
        </div>
      )}

      {/* Home tab */}
      {(!isArtist || activeTab === 'home') && (
        <>
          {isArtist && <RoleConfirmationPrompt />}
          {isArtist && <ProfileCompletionBanner />}

          {/* Tier card */}
          {isArtist && !tierLoading && (
            <button
              onClick={() => navigate('/upgrade')}
              className={`w-full flex items-center justify-between p-4 rounded-xl border border-white/[0.06] ${tier.bg} mb-6 transition hover:brightness-110`}
            >
              <div className="flex items-center space-x-3">
                <TierIcon className={`w-5 h-5 ${tier.color}`} />
                <div className="text-left">
                  <p className={`text-sm font-semibold ${tier.color}`}>{tier.label} Plan</p>
                  <p className="text-[11px] text-white/30">{planLine()}</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-white/20" />
            </button>
          )}

          {/* The platform's own channels. Sits above the admin block so it is
              the same position for everybody, and below the plan card so it
              never gets between somebody and their subscription. */}
          <FollowUs className="mt-2" />

          {/* Admin */}
          {isAdmin && (
            <>
            {/* NINE CARDS DOWN TO TWO.
                
                Every admin page now carries a grouped nav bar across the top
                (src/components/AdminNav.js), so the seven cards that pointed
                at individual admin screens were a second menu for a menu that
                already exists, sitting in the middle of the page an artist
                uses to run their own music.
                
                What stays: the one door in, and Newsletter. Newsletter is not
                an admin screen at all, it is /newsletter/compose, and it is
                the one thing here somebody opens to do a job rather than to
                go looking for a setting.
                
                Nothing was removed from the app. Home Hero, What's New, Cold
                Start, Feed Weights, Guardian Consents, Seed Personas and
                Creator Deals are all one click from the bar, under Content
                and People, and every old path still works. */}
            <Section title="Platform Admin" icon={Shield}>
              <LinkCard icon={Shield} label="Admin Panel" description="Everything, grouped. Money · People · Content · Platform · Sessions" path="/admin" color="bg-yellow-500/20" />
              <LinkCard icon={Send} label="Newsletter" description="Compose updates for the app or retail venues" path="/newsletter/compose" color="bg-yellow-500/20" />
            </Section>

            {/* Two cards, deliberately. Venue Invites, Retail Playlists and
                Retail Staff were removed from here because they are tabs
                INSIDE /retail-admin, Playlists, Venues and Staff in its own
                tab bar, so they were five doors into two rooms. Nothing was
                orphaned; the panel still opens on Playlists by default and
                every ?sub= link it used to point at still works if you have
                one bookmarked. */}
            <Section title="Retail Admin" icon={Store}>
              <LinkCard icon={Store} label="Retail Admin" description="Playlists · venues · staff · ads" path="/retail-admin" color="bg-purple-500/20" />
              <LinkCard icon={Radio} label="Retail Player" description="The venue-facing player, admin preview" path="/retail/player" color="bg-purple-500/20" />
            </Section>

            <Section title="Sessions" icon={Trophy}>
              {/* The control panel leads, because it is the one you reach for
                  most and it was the one you could not reach at all. The route
                  has existed since the panel was built but nothing in the app
                  ever linked to it, so it was only findable by typing
                  /admin/school-sessions into the address bar. The path is
                  unchanged, so any bookmark still works. */}
              <LinkCard icon={SlidersHorizontal} label="Run the Competition" description="Dates, schools, shortlist, courses, entries" path="/admin/school-sessions" color="bg-lime-500/20" />
              {/* Only while the competition is switched off, which is the
                  whole point of a preview. With it on, the public Sessions
                  section below shows every eligible viewer a card to the same
                  /sessions page, so an admin saw the identical link twice. */}
              {!sessionsOpen && (
                <LinkCard icon={Trophy} label="Public Page Preview" description="See it even while it's switched off" path="/sessions" color="bg-lime-500/20" />
              )}
              <LinkCard icon={Trophy} label="Judge Panel" description="Mark finalists and pick the winner" path="/sessions/judge" color="bg-lime-500/20" />
            </Section>
            </>
          )}

          {/* Newsletter editor, non-admin */}
          {!isAdmin && isNewsletterEditor && (
            <Section title="Newsletter" icon={Send}>
              <LinkCard icon={Send} label="Compose" description="Write an update for the app or retail venues" path="/newsletter/compose" color="bg-purple-500/20" />
            </Section>
          )}

          {/* Retail staff, non-admin. An editor gets Playlists and Pitches
              inside the panel; a manager gets Venues and Staff as well. The
              panel and the database both enforce that, so this card is the
              same door for both and the level decides what is behind it. */}
          {!isAdmin && retailStaffRole && (
            <Section title="Feelz Retail" icon={Store}>
              <LinkCard
                icon={Store}
                label="Retail Admin"
                description={retailStaffRole === 'manager'
                  ? 'Playlists · submissions · venues · staff'
                  : 'Build playlists and review artist submissions'}
                path="/retail-admin"
                color="bg-purple-500/20"
              />
              <LinkCard icon={Radio} label="Retail Player" description="Hear what venues hear" path="/retail/player" color="bg-purple-500/20" />
            </Section>
          )}

          {/* Sessions judge, non-admin. Admins already get this in
              the Admin section above, so this would otherwise double up. */}
          {!isAdmin && isSchoolSessionsJudge && (
            <Section title="Sessions" icon={Trophy}>
              <LinkCard icon={Trophy} label="Judge Panel" description="Mark finalists and pick the winner" path="/sessions/judge" color="bg-lime-500/20" />
            </Section>
          )}

          {/* Retail venue. Admins get the player under Retail Admin above, so
              this is gated to non-admins to avoid the same link twice. A real
              venue owner is not an admin and still needs this. */}
          {isRetailVenue && !isAdmin && !retailStaffRole && (
            <Section title="Feelz Retail" icon={Store}>
              <LinkCard icon={Store} label="Retail Player" description="Pick a mood, play music for your venue" path="/retail/player" color="bg-purple-500/20" />
            </Section>
          )}

          {/* SESSIONS, FOR EVERYONE.
              Its own section rather than a card inside Discover, because
              Discover renders only for listeners and an artist needs to find
              this at least as much: they are the ones who enter it. Shown
              only when the gate says the competition is on and this viewer is
              eligible, so it disappears between seasons without anyone having
              to remember to take it down. */}
          {sessionsOpen && (
            <Section title="Sessions" icon={Trophy}>
              <LinkCard icon={Trophy} label={sessionsVotingOpen ? 'Vote, People\u2019s Choice' : 'Sessions'}
                description={sessionsVotingOpen ? 'Hear the finalists and cast your vote'
                  : sessionsClosed ? `Meet the Season ${sessionsGate.config?.season || 1} winners` : 'The cover competition, open to everyone'}
                path={sessionsVotingOpen ? '/sessions/vote' : '/sessions'}
                color="bg-lime-500/20" />
              {sessionsVotingOpen && (
                <LinkCard icon={Trophy} label="About Sessions" description="How it works and who is in it"
                  path="/sessions" color="bg-lime-500/20" />
              )}
            </Section>
          )}

          {/* Listener */}
          {!isArtist && (
            <Section title="Discover" icon={Music}>
              <LinkCard icon={Music}         label="Browse Music"     description="Find new tracks and artists"   path="/browse"             color="bg-purple-500/20" />
              <LinkCard icon={Mic2}          label="Discover Artists" description="Find and follow new artists"   path="/browse?tab=artists" color="bg-indigo-500/20" />
              <LinkCard icon={Users}         label="Following"        description="Artists you follow"            path="/library/following"  color="bg-cyan-500/20" />
              {/* Was one card labelled "Community, Feed, posts and artist
                  updates" pointing at /community, which renders the CHAT ROOM
                  LIST, not the feed. Two different things wearing one name.
                  Split, so each label matches where it goes, and this is now
                  the only route to /feed anywhere in the app. */}
              <LinkCard icon={MessageCircle} label="Chat Rooms"      description="Talk to artists and other fans" path="/community"          color="bg-teal-500/20" />
              <LinkCard icon={Newspaper}     label="Feed"            description="Posts and artist updates"       path="/feed"               color="bg-sky-500/20" />
              <LinkCard icon={Star}          label="Liked Songs"      description="Your saved tracks"             path="/library/likes"      color="bg-pink-500/20" />
            </Section>
          )}

          {/* Artist Tools */}
          {isArtist && (
            <Section title="Artist Tools" icon={Music}>
              <LinkCard icon={Upload}         label="Upload Track"   description="Upload and publish new music"           path="/dashboard?tab=upload"    color="bg-green-500/20" />
              <LinkCard icon={Radio}          label="Collab Radar"   description="Find artists who vibe with your sound"  onClick={() => navigate('/collab-radar')} color="bg-purple-500/20" />
              <LinkCard icon={HeartHandshake} label="Collaborations" description="Manage collab requests and credits"     onClick={() => setActiveTab('collabs')}   color="bg-cyan-500/20" />
              <LinkCard icon={BarChart3}      label="Analytics"      description="Track performance and stream data"      path="/dashboard?tab=analytics" color="bg-indigo-500/20" />
              {/* Artists had NO route to chat rooms at all.
                  The Chat Rooms card lives in the Discover section, which is
                  wrapped in {!isArtist}. The Chat button on an artist profile
                  is hidden on your OWN profile. So an artist who had never
                  joined a room could not reach the room list, and therefore
                  could not create the room their fans are meant to find -
                  the same dead end that killed chat for listeners, rebuilt on
                  the artist side. */}
              <LinkCard icon={MessageCircle}  label="Your Fan Chat"  description="Talk to your fans, or start a room"     path="/community"               color="bg-teal-500/20" />
            </Section>
          )}

          {/* Account, Privacy Policy and Terms moved to About page */}
          <Section title="Account" icon={User}>
            <LinkCard icon={Palette}    label="Profile & Appearance" description="Edit bio, socials, and theme"   path="/profile"      color="bg-pink-500/20" />
            <LinkCard icon={Bell}       label="Notifications"         description="Collabs, followers, milestones" path="/notifications" color="bg-orange-500/20" />
            {isArtist && (
              <LinkCard icon={DollarSign} label="Payments" description="PayPal settings and earnings" path="/profile" color="bg-emerald-500/20" />
            )}
            <LinkCard icon={EyeOff} label="Hidden" description="Artists and tracks you took out of your feed" path="/hidden" color="bg-white/[0.06]" />
            {/* /contact-preferences had a route and NO link, anywhere in the
                app. The only way anyone reached it was by typing the URL or
                following an unsubscribe link from an email they had already
                been sent. A consent page nobody can find is not consent, and
                POPIA section 11(3) requires the objection to be as easy to
                make as it was to be signed up. This is that way in. */}
            <LinkCard icon={MailCheck} label="Email Preferences" description="Choose what artists and the platform may send you" path="/contact-preferences" color="bg-white/[0.06]" />
            <LinkCard icon={Info} label="About" description="App info, plans, privacy and terms" path="/about" color="bg-white/[0.06]" />
            {/* The one deliberate way in.
                The bug room is a pinned chat room, so it used to sit at the
                top of Chat Rooms and anyone could wander into it, which is
                how confused messages ended up buried in with real reports.
                It is hidden from that list now and reached from here. */}
            <LinkCard icon={Bug} label="Report a Bug" description="Something broken? Tell us here" onClick={() => openBugRoom()} color="bg-red-500/15" />
          </Section>

          {/* Sign out */}
          <button
            onClick={async () => { await signOut(); navigate('/'); }}
            className="w-full flex items-center justify-center space-x-2 py-3 rounded-xl bg-red-500/10 text-red-400 text-sm font-medium hover:bg-red-500/15 transition mt-2"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </>
      )}

      {/* ── Admin DM modal ───────────────────────────────────────────────────── */}
      {showDMModal && isAdmin && (
        <div className="fixed inset-0 z-[600] flex items-center justify-center px-6 bg-black/80 backdrop-blur-sm" onClick={() => setShowDMModal(false)}>
          <div className="w-full overflow-hidden rounded-3xl p-5 space-y-4" style={{ maxWidth: 360, backgroundColor: '#0f0f0f', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 32px 64px rgba(0,0,0,0.6)' }} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <MessageSquare className="w-4 h-4 text-blue-400" />
                <h2 className="text-base font-semibold text-white">Message a User</h2>
              </div>
              <button onClick={() => setShowDMModal(false)} className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center hover:bg-white/10 transition">
                <X className="w-4 h-4 text-white/60" />
              </button>
            </div>
            {!dmUserId ? (
              <div className="space-y-2">
                <p className="text-xs text-white/30">Search for the user to message:</p>
                <div className="relative">
                  <input value={dmSearch} onChange={e => searchDMUsers(e.target.value)}
                    placeholder="Search by artist name..."
                    className="w-full px-3 py-2.5 bg-white/[0.06] border border-white/[0.08] rounded-xl text-sm text-white placeholder-white/20 focus:outline-none focus:border-blue-500/40" />
                  {dmSearching && <Loader className="absolute right-3 top-3 w-4 h-4 animate-spin text-white/30" />}
                </div>
                {dmResults.length > 0 && (
                  <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl overflow-hidden">
                    {dmResults.map(u => (
                      <button key={u.id} onClick={() => { setDmUserId(u.user_id); setDmUserName(u.artist_name); setDmArtistId(u.id); }}
                        className="w-full flex items-center space-x-3 px-3 py-2.5 hover:bg-white/[0.06] transition text-left border-b border-white/[0.04] last:border-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-white/10 flex-shrink-0 flex items-center justify-center">
                          {u.profile_image_url
                            ? <img src={u.profile_image_url} alt="" className="w-full h-full object-cover" />
                            : <span className="text-xs font-bold text-white/40">{u.artist_name[0]}</span>}
                        </div>
                        <span className="text-sm text-white">{u.artist_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between px-3 py-2 bg-blue-500/10 border border-blue-500/20 rounded-xl">
                  <span className="text-sm text-blue-300 font-medium">To: {dmUserName}</span>
                  <button onClick={() => { setDmUserId(''); setDmArtistId(''); setDmUserName(''); }} className="text-white/30 hover:text-white/60 text-xs">change</button>
                </div>
                <textarea value={dmMessage} onChange={e => setDmMessage(e.target.value)}
                  placeholder="Your message to this user..."
                  rows={4} maxLength={500}
                  className="w-full px-3 py-2.5 bg-white/[0.06] border border-white/[0.08] rounded-xl text-sm text-white placeholder-white/20 focus:outline-none focus:border-blue-500/40 resize-none" />
                <button onClick={sendAdminDM} disabled={!dmMessage.trim() || dmSending || dmSent}
                  className="w-full flex items-center justify-center space-x-2 py-3 bg-blue-600 disabled:opacity-40 hover:bg-blue-500 rounded-xl text-sm font-semibold text-white transition">
                  {dmSent ? <Check className="w-4 h-4" /> : dmSending ? <Loader className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span>{dmSent ? 'Sent!' : 'Send Message'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}