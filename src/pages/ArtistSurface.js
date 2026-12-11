// src/pages/ArtistSurface.js
//
// ONE PAGE FOR AN ARTIST, REACHED BY THREE ADDRESSES.
//
// Hub, Profile and Dashboard were three separate pages holding one person's
// stuff, and the questions coming in were the kind somebody would have
// answered themselves if they had known which of the three to look at. The
// answer was always on one of them. Having to pick first is the problem.
//
// ArtistDashboard already absorbed all three as tabs. What is left is the
// addresses, and there are 75 links into them across the app: 54 to /hub, 14
// to /profile, 7 to /dashboard, 22 of which are admin back-buttons. Editing
// 75 call sites is how a refactor breaks a tour step nobody tested.
//
// So the addresses converge first and the call sites are left alone. /hub and
// /profile now render the unified page on the right tab. Every existing link,
// bookmark, push notification and admin back-button keeps working and lands
// somewhere better than it used to. The call sites can be repointed later, at
// no risk, because by then they already go to the same place.
//
// WHY THIS IS NOT A REDIRECT
//
// A <Navigate> to /dashboard?tab=profile would work and would also rewrite
// the address bar, which breaks the back button in a way people notice: you
// tap Profile, go back, and land on Profile again because the redirect fires
// a second time. Rendering the page at the address it was asked for keeps
// history honest.
//
// WHY THE FALLBACK EXISTS
//
// /profile is not artist-only. A listener with no artist row uses it as their
// own profile, and sending them to an artist dashboard would be a worse bug
// than the one being fixed. So a non-artist gets the page that was there
// before, unchanged.

import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import ArtistDashboard from './ArtistDashboard';

// WHAT A COLD LOAD LOOKS LIKE.
//
// This returned null while auth was still loading, which is a blank screen.
// Tolerable on a lazy route nobody links to directly, but /hub and /profile
// are in the sidebar and in the tours, so they ARE loaded cold, and a blank
// frame on the page you just tapped reads as the app failing rather than the
// app loading.
//
// Shaped like the page it is standing in for: the back chevron, the name
// line, and the four tab bar. The eye lands where the real thing will be, so
// the swap is a fill rather than a jump. Nothing animates in a direction,
// because a skeleton that moves draws more attention than the content.
function SurfaceSkeleton() {
  return (
    <div className="animate-pulse px-4 md:px-0 pt-4" aria-hidden="true">
      <div className="flex items-center space-x-3 mb-5">
        <div className="w-9 h-9 rounded-full bg-white/[0.06] flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="h-5 w-40 rounded bg-white/[0.08] mb-1.5" />
          <div className="h-3 w-24 rounded bg-white/[0.05]" />
        </div>
      </div>
      <div className="flex space-x-1 bg-white/[0.03] rounded-xl p-1">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="flex-1 h-9 rounded-lg bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}

export default function ArtistSurface({ tab = 'analytics', profileTab = null, fallback = null }) {
  const { artist, loading } = useAuth();

  // Nothing is known yet. The fallback cannot be rendered here either: that
  // would flash a listener's profile page at an artist for a frame before
  // swapping, which is a worse glitch than a pause. So neither page, and a
  // skeleton of the one that is coming.
  if (loading) return <SurfaceSkeleton />;

  if (!artist) return fallback;

  return <ArtistDashboard defaultTab={tab} profileTab={profileTab} />;
}
