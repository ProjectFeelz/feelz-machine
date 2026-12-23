// src/hooks/useAppManifest.js
//
// Lets a part of Feelz Machine install as its own app with its own icon,
// the same way useRetailManifest does for Feelz Retail. While the page is
// open, the one manifest link in index.html points at that app's manifest
// (a browser reads only the first manifest link, so this swaps it rather
// than adding a second), and the tab icon and iPhone home screen name follow.
// Everything goes back when you leave the page.
//
// Usage: useAppManifest({ manifest: '/games-manifest.json', title: 'Feelz Games',
//                         icon: '/games-icon-192.png', appleIcon: '/games-icon-180.png' })

import { useEffect } from 'react';

const MAIN_MANIFEST = '/manifest.json';

export default function useAppManifest({ manifest, title, icon, appleIcon }) {
  useEffect(() => {
    const link = document.querySelector('link[rel="manifest"]');
    const previous = link?.getAttribute('href');
    if (link) link.setAttribute('href', manifest);

    // iOS ignores the manifest for the name under the icon
    let appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const previousTitle = appleTitle?.getAttribute('content');
    let addedTitle = false;
    if (!appleTitle) {
      appleTitle = document.createElement('meta');
      appleTitle.setAttribute('name', 'apple-mobile-web-app-title');
      document.head.appendChild(appleTitle);
      addedTitle = true;
    }
    appleTitle.setAttribute('content', title);

    const apple = document.querySelector('link[rel="apple-touch-icon"]');
    const previousApple = apple?.getAttribute('href');
    if (apple) apple.setAttribute('href', appleIcon || icon);

    const favicon = document.querySelector('link[rel="icon"]');
    const previousFavicon = favicon?.getAttribute('href');
    if (favicon) favicon.setAttribute('href', icon);

    return () => {
      if (link) link.setAttribute('href', previous || MAIN_MANIFEST);
      if (addedTitle) appleTitle.remove();
      else if (previousTitle) appleTitle.setAttribute('content', previousTitle);
      if (apple && previousApple) apple.setAttribute('href', previousApple);
      if (favicon && previousFavicon) favicon.setAttribute('href', previousFavicon);
    };
  }, [manifest, title, icon, appleIcon]);
}
