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

export default function ArtistSurface({ tab = 'analytics', profileTab = null, fallback = null }) {
  const { artist, loading } = useAuth();

  // Nothing is known yet. Rendering the fallback here would flash a
  // listener's profile page at an artist for a frame before swapping, which
  // reads as a glitch. The app is already behind a Suspense boundary, so a
  // blank moment is what every other lazy route does.
  if (loading) return null;

  if (!artist) return fallback;

  return <ArtistDashboard defaultTab={tab} profileTab={profileTab} />;
}
