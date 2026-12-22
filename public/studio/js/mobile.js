/* FM Studio on a phone: the playlist stays on top, the Rack, Keys, Pads,
   Chopper and Mixer open in the lower part of the screen (drag the handle to
   share the space), the channel rack is one list, and the top bar scrolls. */
'use strict';

const MOB = { ratio: 0.42 };
try { MOB.ratio = Math.min(0.75, Math.max(0.2, +localStorage.getItem('fm-m-split') || 0.42)); } catch (e) {}
function mobSplit() {
  if (!isMobile()) return;
  const top = $('topbar') ? $('topbar').offsetHeight : document.querySelector('.topbar').offsetHeight;
  const nav = ($('mobileNav') || {}).offsetHeight || 56;
  const free = innerHeight - top - nav;
  const y = Math.round(top + free * MOB.ratio);
  document.documentElement.style.setProperty('--m-split', y + 'px');
  document.documentElement.style.setProperty('--m-nav', nav + 'px');
}
function wireMobile() {
  mobSplit();
  // The bottom tab you tapped stays lit (Pads used to light Playlist).
  const _smt = window.setMobileTab;
  window.setMobileTab = function (tab) { const r = _smt.apply(this, arguments); document.querySelectorAll('.m-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab)); return r; };
  document.querySelectorAll('.m-nav-btn').forEach(btn => { const c = btn.cloneNode(true); btn.replaceWith(c); c.addEventListener('click', () => window.setMobileTab(c.dataset.tab)); });
  addEventListener('resize', mobSplit);
  addEventListener('orientationchange', () => setTimeout(mobSplit, 300));
  // The handle between the playlist and the panel below it.
  const g = document.createElement('div'); g.id = 'mSplitGrab'; g.className = 'm-split-grab'; g.title = 'Drag to give the playlist or the panel more room'; g.innerHTML = '<i></i>';
  document.body.appendChild(g);
  g.addEventListener('pointerdown', ev => {
    ev.preventDefault(); g.setPointerCapture(ev.pointerId);
    const top = document.querySelector('.topbar').offsetHeight, nav = ($('mobileNav') || {}).offsetHeight || 56;
    const mv = e2 => { MOB.ratio = Math.min(0.75, Math.max(0.12, (e2.clientY - top) / (innerHeight - top - nav))); mobSplit(); };
    const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); try { localStorage.setItem('fm-m-split', MOB.ratio.toFixed(3)); } catch (e) {} if (typeof drawWaves === 'function') drawWaves(); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
  });
  // Tap a track's name in the playlist for its options (FX, automation, colour, rename).
  document.addEventListener('click', ev => {
    if (!isMobile()) return;
    const n = ev.target.closest('.track-row .th-name'); if (!n) return;
    const more = n.closest('.track-row').querySelector('[data-act="more"]'); if (more) more.click();
  });
  // Top bar menus open as a sheet under the bar, never cut off by the scrolling row.
  const fb = $('fileBtn'); if (fb) fb.addEventListener('click', () => { if (isMobile()) mobSplit(); });
}
