/* FM Studio on phones: light on memory and battery.
   - Lite mode on phones and low-memory devices: flatter shadows, no blur, meters at 30 fps.
   - The audio engine sleeps when the tab is hidden and nothing is playing or recording.
   - Generated loop audio is kept for the last few loops only.
   - Portrait and landscape both get their own layout (see the CSS). */
'use strict';
const PERF = { lite: false, lastSound: 0, metersAlways: false };
function wirePerformance() {
  const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 4;
  PERF.lite = isMobile() || lowMem || matchMedia('(pointer: coarse)').matches;
  document.documentElement.classList.toggle('lite', PERF.lite);
  ['pointerdown', 'keydown'].forEach(t => window.addEventListener(t, () => { PERF.lastSound = performance.now(); }, true));
  document.addEventListener('visibilitychange', () => {
    if (!live) return;
    if (document.hidden && !state.isPlaying && !state.recording) live.ctx.suspend().catch(() => {});
    else if (!document.hidden) live.ctx.resume().catch(() => {});
  });
  // Keep only the newest generated loops in memory.
  setInterval(() => { if (typeof loopCache !== 'undefined' && loopCache.size > 6) Array.from(loopCache.keys()).slice(0, loopCache.size - 6).forEach(k => loopCache.delete(k)); }, 15000);
  const orient = () => document.documentElement.dataset.orient = innerWidth > innerHeight ? 'land' : 'port';
  window.addEventListener('resize', orient); orient();
}
