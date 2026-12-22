/* FM Studio on touch screens: everything the mouse does, done with fingers.
   Long-press   = right-click (menus), and on anything draggable it picks it up:
                  keep your finger down and slide it where it goes.
   Double-tap   = double-click (rename, open the Chopper, reset a knob).
   Pinch        = zoom the playlist and the piano roll.
   Multi / Off-grid switches (bottom left) stand in for holding Shift and Alt:
   Multi adds each clip you tap to the selection, Off-grid places freely. */
'use strict';

const TOUCH = { mods: { shift: false, alt: false }, press: null, drag: null, lastTap: null, synthDbl: 0, pinch: null };
const isTouchDevice = () => window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

/* ---- Shift and Alt switches ---- */
function applyTouchMods(ev) {
  if (ev.pointerType && ev.pointerType !== 'touch' && ev.type.startsWith('pointer')) return;
  if (TOUCH.mods.shift) try { Object.defineProperty(ev, 'shiftKey', { value: true }); } catch (e) {}
  if (TOUCH.mods.alt) try { Object.defineProperty(ev, 'altKey', { value: true }); } catch (e) {}
}
function buildModBar() {
  if ($('touchMods')) return;
  const bar = document.createElement('div'); bar.id = 'touchMods'; bar.className = 'touch-mods';
  bar.innerHTML = '<button data-mod="shift" title="Tap clips to add them to the selection. Drag a clip edge to stretch the audio.">Multi</button><button data-mod="alt" title="Place clips and points off the grid">Off-grid</button>';
  bar.addEventListener('click', ev => {
    const b = ev.target.closest('[data-mod]'); if (!b) return;
    const k = b.dataset.mod; TOUCH.mods[k] = !TOUCH.mods[k]; b.classList.toggle('on', TOUCH.mods[k]);
    showToast(k === 'shift' ? (TOUCH.mods.shift ? 'Multi on: tap clips to select several' : 'Multi off') : (TOUCH.mods.alt ? 'Off-grid on: things land exactly where you put them' : 'Off-grid off: things snap to the grid'));
  });
  document.body.appendChild(bar);
}

/* ---- Drag and drop with a finger ---- */
function fakeDataTransfer() {
  const data = {};
  return { data, dropEffect: 'copy', effectAllowed: 'all', files: [], items: [],
    setData(k, v) { data[k] = String(v); }, getData(k) { return data[k] || ''; }, clearData() { Object.keys(data).forEach(k => delete data[k]); },
    setDragImage() {}, get types() { return Object.keys(data); } };
}
function fireDrag(type, target, x, y, dt) {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: dt });
  Object.defineProperty(ev, 'clientX', { value: x }); Object.defineProperty(ev, 'clientY', { value: y });
  Object.defineProperty(ev, 'pageX', { value: x + window.scrollX }); Object.defineProperty(ev, 'pageY', { value: y + window.scrollY });
  target.dispatchEvent(ev);
  return ev;
}
function startTouchDrag(src, x, y) {
  const dt = fakeDataTransfer();
  const start = fireDrag('dragstart', src, x, y, dt);
  if (start.defaultPrevented || !dt.types.length) return false;
  const ghost = src.cloneNode(true); ghost.className += ' touch-ghost'; ghost.removeAttribute('id');
  const r = src.getBoundingClientRect(); ghost.style.width = Math.min(260, r.width) + 'px';
  document.body.appendChild(ghost);
  TOUCH.drag = { src, dt, ghost, over: null };
  moveTouchDrag(x, y);
  if (navigator.vibrate) navigator.vibrate(12);
  return true;
}
function moveTouchDrag(x, y) {
  const d = TOUCH.drag; if (!d) return;
  d.ghost.style.transform = 'translate(' + (x - 20) + 'px,' + (y - 20) + 'px)';
  d.ghost.style.display = 'none'; const el = document.elementFromPoint(x, y); d.ghost.style.display = '';
  if (el !== d.over) { if (d.over) fireDrag('dragleave', d.over, x, y, d.dt); d.over = el; if (el) fireDrag('dragenter', el, x, y, d.dt); }
  if (el) fireDrag('dragover', el, x, y, d.dt);
  d.x = x; d.y = y;
}
function endTouchDrag(cancel) {
  const d = TOUCH.drag; if (!d) return;
  TOUCH.drag = null; d.ghost.remove();
  if (!cancel && d.over) fireDrag('drop', d.over, d.x, d.y, d.dt);
  fireDrag('dragend', d.src, d.x || 0, d.y || 0, d.dt);
}

/* ---- Long-press, double-tap and pinch ---- */
function wireTouchGestures() {
  const pts = new Map();
  document.addEventListener('pointerdown', ev => {
    applyTouchMods(ev);
    if (ev.pointerType !== 'touch') return;
    TOUCH.touchAt = Date.now();
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size === 2) { startPinch([...pts.values()], ev.target); clearPress(); return; }
    clearPress();
    const target = ev.target, x = ev.clientX, y = ev.clientY;
    TOUCH.press = { target, x, y, id: ev.pointerId, timer: setTimeout(() => {
      const p = TOUCH.press; if (!p) return; p.fired = true;
      const dragEl = target.closest && target.closest('[draggable="true"]');
      if (dragEl && startTouchDrag(dragEl, x, y)) return;
      // A clip gets a menu; on a computer its right-click deletes at once, which a
      // finger resting too long must never do.
      const clipEl = target.closest && target.closest('.pl-clip');
      if (clipEl) { clipMenuAt(clipEl, x, y); if (navigator.vibrate) navigator.vibrate(10); return; }
      // Long-press on everything else opens its right-click menu.
      const cm = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 });
      target.dispatchEvent(cm);
      if (navigator.vibrate) navigator.vibrate(10);
    }, 480) };
  }, true);
  document.addEventListener('pointermove', ev => {
    applyTouchMods(ev);
    if (ev.pointerType !== 'touch') return;
    if (pts.has(ev.pointerId)) pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (TOUCH.pinch && pts.size >= 2) { movePinch([...pts.values()]); ev.preventDefault(); return; }
    if (TOUCH.drag) { moveTouchDrag(ev.clientX, ev.clientY); ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    const p = TOUCH.press; if (p && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > 10) clearPress();
  }, { capture: true, passive: false });
  const up = ev => {
    applyTouchMods(ev);
    if (ev.pointerType !== 'touch') return;
    pts.delete(ev.pointerId);
    if (TOUCH.pinch) { if (pts.size < 2) TOUCH.pinch = null; return; }
    // While carrying something, the finger's own touch events finish the drop (the
    // browser may cancel the pointer when the list underneath wants to scroll).
    if (TOUCH.drag) { if (ev.type === 'pointerup') endTouchDrag(false); ev.stopImmediatePropagation(); return; }
    const p = TOUCH.press; clearPress();
    // The click a phone sends on lift would close the menu the long-press opened.
    if (p && p.fired) { TOUCH.eatClick = Date.now(); return; }
    if (ev.type !== 'pointerup') return;
    // Double-tap: two quick taps in the same spot.
    const now = Date.now(), l = TOUCH.lastTap;
    if (l && now - l.t < 320 && Math.hypot(ev.clientX - l.x, ev.clientY - l.y) < 30) {
      TOUCH.lastTap = null; TOUCH.synthDbl = now;
      const target = ev.target, x = ev.clientX, y = ev.clientY;
      // A tap often redraws what it touched, so the double-tap goes to whatever is
      // under the finger now.
      setTimeout(() => { const el = target.isConnected ? target : document.elementFromPoint(x, y); if (el) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y })); }, 0);
    } else TOUCH.lastTap = { t: now, x: ev.clientX, y: ev.clientY };
  };
  document.addEventListener('pointerup', up, true);
  // Carrying something or pinching: the page must not scroll underneath.
  document.addEventListener('touchmove', ev => {
    if (!TOUCH.drag && !TOUCH.pinch) return;
    ev.preventDefault();
    if (TOUCH.drag && ev.touches[0]) moveTouchDrag(ev.touches[0].clientX, ev.touches[0].clientY);
  }, { passive: false, capture: true });
  document.addEventListener('touchend', ev => { if (TOUCH.drag && !ev.touches.length) endTouchDrag(false); }, true);
  document.addEventListener('touchcancel', () => { if (TOUCH.drag) endTouchDrag(true); }, true);
  document.addEventListener('pointercancel', up, true);
  // The browser's own double-tap double-click would fire a second time.
  document.addEventListener('dblclick', ev => { if (ev.isTrusted && Date.now() - TOUCH.synthDbl < 600) ev.stopImmediatePropagation(); }, true);
  ['click', 'contextmenu'].forEach(t => document.addEventListener(t, applyTouchMods, true));
  document.addEventListener('click', ev => { if (Date.now() - (TOUCH.eatClick || 0) < 500) { TOUCH.eatClick = 0; ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);
  // The phone's own long-press menu and drag would arrive as well as these, so
  // while a finger is in use the browser's versions are set aside.
  const fingerRecently = () => Date.now() - (TOUCH.touchAt || 0) < 1500;
  ['contextmenu', 'dragstart'].forEach(t => document.addEventListener(t, ev => { if (ev.isTrusted && fingerRecently()) { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true));
}
function clipMenuAt(el, x, y) {
  const row = el.closest('.track-row'), tr = row && trackById(row.dataset.id), ci = +el.dataset.ci, c = tr && tr.clips[ci];
  if (!c) return;
  state.selClip = { trackId: tr.id, index: ci }; state.selected = tr.id;
  const items = [{ label: 'Open', run: () => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) }];
  if (c.kind === 'audio') items.push({ label: 'Edit audio', run: () => showDock('audio') });
  items.push({ label: 'Duplicate', run: () => { state.selClip = { trackId: tr.id, index: ci }; duplicateClip(); } });
  items.push({ label: 'Delete', run: () => { commit(); tr.clips.splice(ci, 1); state.selClip = null; state.sel = null; renderAll(); } });
  openCtxMenu(x, y, items);
}
function clearPress() { if (TOUCH.press) { clearTimeout(TOUCH.press.timer); TOUCH.press = null; } }
function startPinch(p, target) {
  const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  const where = target.closest && (target.closest('#rollWrap') ? 'roll' : target.closest('#timelineScroll') ? 'playlist' : null);
  if (!where || d < 10) return;
  TOUCH.pinch = { where, d0: d, w0: BAR_W, z0: ROLL.zoom || 1 };
}
function movePinch(p) {
  const pi = TOUCH.pinch; if (!pi) return;
  const k = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / pi.d0, cx = (p[0].x + p[1].x) / 2;
  if (pi.where === 'playlist') setZoom(pi.w0 * k, cx);
  else { const z = clamp(pi.z0 * k, 0.5, 3); if (Math.abs(z - (ROLL.zoom || 1)) > 0.02) { ROLL.zoom = z; renderPianoRoll(); } }
}

/* ---- Submenus that fit on the screen ---- */
function placeSubMenu(wrap) {
  const m = wrap.querySelector('.sub-menu'); if (!m || isMobile()) return;
  m.style.left = m.style.right = m.style.top = m.style.maxHeight = '';
  const r = wrap.getBoundingClientRect(), mw = Math.max(250, m.offsetWidth || 250), vw = window.innerWidth, vh = window.innerHeight;
  // Open on whichever side has room.
  if (r.left - mw - 6 < 8 && r.right + mw + 6 < vw) { m.style.left = 'calc(100% + 6px)'; m.style.right = 'auto'; }
  const mh = m.offsetHeight || 300, bottom = r.top - 6 + mh;
  if (bottom > vh - 8) m.style.top = Math.max(8 - r.top, vh - 8 - mh - r.top) + 'px';
  if (mh > vh - 16) { m.style.maxHeight = (vh - 16) + 'px'; m.style.overflowY = 'auto'; }
}
function wireSubMenus() {
  document.querySelectorAll('.file-menu .sub-wrap').forEach(w => {
    w.addEventListener('mouseenter', () => requestAnimationFrame(() => placeSubMenu(w)));
    w.querySelector('.sub-trig').addEventListener('click', () => requestAnimationFrame(() => placeSubMenu(w)));
  });
}

/* ---- Alt + scroll pitches the selected audio clips ---- */
function wireWheelPitch() {
  const area = $('timelineScroll'); if (!area) return;
  area.addEventListener('wheel', ev => {
    if (!ev.altKey || ev.ctrlKey) return;
    if (!selectedClips().some(x => x.c.kind === 'audio')) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const now = Date.now(); if (now - (TOUCH.wheelAt || 0) < 70) return; TOUCH.wheelAt = now;
    const d = ev.deltaY || ev.deltaX;
    pitchClips((d < 0 ? 1 : -1) * (ev.shiftKey ? 12 : 1));
  }, { capture: true, passive: false });
}

function wireTouch() {
  if (window.__touchWired) return; window.__touchWired = true;
  const css = document.createElement('style');
  css.textContent =
    '.touch-mods{position:fixed;left:10px;bottom:calc(var(--m-nav-h,0px) + 70px);z-index:90;display:none;gap:6px}' +
    '.touch-mods button{font:600 12px var(--font-sans,system-ui);padding:8px 12px;border-radius:999px;border:1px solid var(--border);background:rgba(20,22,28,.92);color:var(--text-secondary)}' +
    '.touch-mods button.on{background:#8AA82C;color:#0E1115;border-color:#8AA82C}' +
    '@media (pointer: coarse){.touch-mods{display:flex}' +
      // Buttons that a mouse reveals on hover are always there on touch.
      '.sample-item.is-mine .xa[data-x="chop"],.sample-item.is-mine .xa[data-x="trk"],.sample-item.is-mine .xa[data-x="del"]{display:inline-flex}' +
      '#timelineScroll,#rollWrap{touch-action:pan-x pan-y}}' +
    '.touch-ghost{position:fixed;left:0;top:0;z-index:9999;pointer-events:none;opacity:.85;box-shadow:0 10px 30px rgba(0,0,0,.6);border-radius:8px}';
  document.head.appendChild(css);
  wireSubMenus(); wireWheelPitch();
  if (isTouchDevice()) { buildModBar(); wireTouchGestures(); }
}
