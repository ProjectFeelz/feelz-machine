/* FM Studio resizing. Every floating panel stretches from its edges and corner,
   the Track Explorer widens from its edge, and the bottom deck grows from its top.
   Sizes are remembered on this device. The Channel Rack, Piano Roll and Mixer share
   one size, because they are one panel. */
'use strict';

const PANEL_MIN = { w: 420, h: 260 };
const sizeKey = el => 'fm-size-' + (['channelRackPanel', 'rollPanel', 'mixerPanel'].includes(el.id) ? 'dock' : el.id);
function saveSize(el) {
  try { localStorage.setItem(sizeKey(el), JSON.stringify({ l: el.style.left, t: el.style.top, w: el.style.width, h: el.style.height })); } catch (e) {}
}
function applySavedSize(el) {
  if (isMobile()) return;
  try {
    const s = JSON.parse(localStorage.getItem(sizeKey(el)) || 'null'); if (!s || !s.w) return;
    el.style.transform = 'none'; el.style.left = s.l; el.style.top = s.t; el.style.width = s.w; el.style.height = s.h; el.style.maxHeight = 'none';
  } catch (e) {}
}
function afterPanelResize(el) {
  if (el.id === 'rollPanel' && isPanelOpen('rollPanel')) renderPianoRoll();
  if (el.id === 'facePanel' && isPanelOpen('facePanel')) renderFace();
  drawWaves();
}
function makeResizable(el) {
  ['e', 's', 'w', 'se', 'sw'].forEach(dir => {
    const h = document.createElement('div');
    h.className = 'rz-handle rz-' + dir; h.setAttribute('aria-hidden', 'true');
    el.appendChild(h);
    h.addEventListener('pointerdown', ev => {
      if (isMobile()) return;
      ev.preventDefault(); ev.stopPropagation();
      const r = el.getBoundingClientRect();
      el.style.transform = 'none'; el.style.left = r.left + 'px'; el.style.top = r.top + 'px';
      el.style.width = r.width + 'px'; el.style.height = r.height + 'px'; el.style.maxHeight = 'none';
      const sx = ev.clientX, sy = ev.clientY, o = { l: r.left, t: r.top, w: r.width, h: r.height };
      h.setPointerCapture(ev.pointerId);
      document.body.classList.add('resizing');
      const mv = e2 => {
        const dx = e2.clientX - sx, dy = e2.clientY - sy;
        if (dir.includes('e')) el.style.width = clamp(o.w + dx, PANEL_MIN.w, window.innerWidth - o.l - 4) + 'px';
        if (dir.includes('s')) el.style.height = clamp(o.h + dy, PANEL_MIN.h, window.innerHeight - o.t - 4) + 'px';
        if (dir.includes('w')) { const w = clamp(o.w - dx, PANEL_MIN.w, o.l + o.w - 4); el.style.width = w + 'px'; el.style.left = (o.l + o.w - w) + 'px'; }
        if (el.id === 'rollPanel') renderPianoRoll();
      };
      const up = () => {
        h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        document.body.classList.remove('resizing');
        saveSize(el); afterPanelResize(el);
      };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
  });
}

/* Track Explorer width and bottom deck height */
function setLayoutVar(name, px) { document.documentElement.style.setProperty(name, px + 'px'); }
function wireWorkspaceResize() {
  try {
    const sw = parseInt(localStorage.getItem('fm-side-w'), 10); if (sw) setLayoutVar('--side-w', sw);
    const dh = parseInt(localStorage.getItem('fm-deck-h'), 10); if (dh) setLayoutVar('--deck-h', dh);
  } catch (e) {}
  const side = document.querySelector('.sidebar'), deck = document.querySelector('.bottom-deck');
  const sh = document.createElement('div'); sh.className = 'side-rz'; sh.title = 'Drag to resize'; side.appendChild(sh);
  const dhh = document.createElement('div'); dhh.className = 'deck-rz'; dhh.title = 'Drag to resize'; deck.appendChild(dhh);
  const drag = (handle, onMove, key, read) => handle.addEventListener('pointerdown', ev => {
    if (isMobile()) return;
    ev.preventDefault(); handle.setPointerCapture(ev.pointerId); document.body.classList.add('resizing');
    const sx = ev.clientX, sy = ev.clientY, start = read();
    const mv = e2 => onMove(start, e2.clientX - sx, e2.clientY - sy);
    const up = () => {
      handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
      try { localStorage.setItem(key, String(read())); } catch (e) {}
      drawWaves(); if (isPanelOpen('rollPanel')) renderPianoRoll();
    };
    handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
  });
  const left = () => $('workspace').classList.contains('explorer-left');
  drag(sh, (s, dx) => setLayoutVar('--side-w', clamp(s + (left() ? dx : -dx), 180, 520)), 'fm-side-w', () => side.getBoundingClientRect().width);
  drag(dhh, (s, dx, dy) => setLayoutVar('--deck-h', clamp(s - dy, 120, Math.round(window.innerHeight * 0.6))), 'fm-deck-h', () => deck.getBoundingClientRect().height);
}

function wireResize() {
  ['facePanel', 'trackerPanel'].forEach(id => { makeResizable($(id)); applySavedSize($(id)); });
  // The tools panel docks along the bottom: drag its top edge to make it taller or shorter.
  try { const h = parseInt(localStorage.getItem('fm-dock-h'), 10); if (h) setLayoutVar('--dock-h', h); } catch (e) {}
  DOCK_TABS.forEach(t => {
    const el = $(t.el); el.style.cssText = '';
    const hnd = document.createElement('div'); hnd.className = 'dock-rz'; hnd.title = 'Drag to make the panel taller or shorter'; el.appendChild(hnd);
    hnd.addEventListener('pointerdown', ev => {
      if (isMobile()) return;
      ev.preventDefault(); hnd.setPointerCapture(ev.pointerId); document.body.classList.add('resizing');
      const sy = ev.clientY, h0 = el.getBoundingClientRect().height;
      const mv = e2 => { setLayoutVar('--dock-h', clamp(h0 + (sy - e2.clientY), 180, window.innerHeight - 140)); if (t.id === 'roll') renderPianoRoll(); if (t.id === 'chop' && typeof drawChop === 'function' && chop.buf) drawChop(); };
      const up = () => { hnd.removeEventListener('pointermove', mv); hnd.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); try { localStorage.setItem('fm-dock-h', String(Math.round(el.getBoundingClientRect().height))); } catch (e) {} drawWaves(); };
      hnd.addEventListener('pointermove', mv); hnd.addEventListener('pointerup', up);
    });
  });
  wireWorkspaceResize();
}
