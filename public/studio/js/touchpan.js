/* Touch scrolling on phones for the piano roll and the playlist.
   One finger that moves scrolls sideways (and up and down).
   A quick tap does what a click does: place a note, select a clip.
   Press and hold, then move, to drag notes and clips as before. */
'use strict';
const TPAN = { replay: new WeakSet(), hold: 300, slop: 8 };

function tpanReplay(target, type, src) {
  const e = new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, clientX: src.clientX, clientY: src.clientY, screenX: src.screenX, screenY: src.screenY,
    pointerId: src.pointerId, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, width: src.width, height: src.height, pressure: type === 'pointerup' ? 0 : 0.5,
  });
  TPAN.replay.add(e);
  target.dispatchEvent(e);
}

function touchPan(scroller, accept) {
  if (!scroller) return;
  let g = null;
  scroller.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch' || TPAN.replay.has(ev) || !matchMedia('(max-width: 900px)').matches || !accept(ev)) return;
    ev.stopImmediatePropagation(); ev.preventDefault();
    const sc = typeof scroller.__sc === 'function' ? scroller.__sc() : scroller;
    g = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, sl: sc.scrollLeft, st: sc.scrollTop, sc, target: ev.target, down: ev, mode: 'wait' };
    g.timer = setTimeout(() => { if (g && g.mode === 'wait') { g.mode = 'edit'; try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} tpanReplay(g.target, 'pointerdown', g.down); } }, TPAN.hold);
  }, true);
  window.addEventListener('pointermove', ev => {
    if (!g || ev.pointerId !== g.id) return;
    if (g.mode === 'wait' && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) > TPAN.slop) {
      g.mode = 'pan'; clearTimeout(g.timer);
      // Lock to the direction the finger started in, so a sideways swipe does not also drift up or down
      const ax = Math.abs(ev.clientX - g.x), ay = Math.abs(ev.clientY - g.y);
      g.axis = ax > ay * 1.6 ? 'x' : ay > ax * 1.6 ? 'y' : 'xy';
    }
    if (g.mode === 'pan') {
      if (g.axis !== 'y') g.sc.scrollLeft = g.sl - (ev.clientX - g.x);
      if (g.axis !== 'x') g.sc.scrollTop = g.st - (ev.clientY - g.y);
      ev.preventDefault();
    }
  }, { passive: false });
  const end = ev => {
    if (!g || ev.pointerId !== g.id) return;
    clearTimeout(g.timer);
    if (g.mode === 'wait' && ev.type === 'pointerup') { const t = g.target, d = g.down; g = null; tpanReplay(t, 'pointerdown', d); tpanReplay(t, 'pointerup', ev); return; }
    g = null;
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

function wireTouchPan() {
  // A replayed tap can arrive after the finger has lifted; capture then has nothing to hold
  const spc = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { return spc.call(this, id); } catch (e) { return undefined; } };

  const wrap = $('rollWrap'), cv = $('rollCanvas');
  touchPan(wrap, ev => ev.target === cv && (() => { try { return rollCell(ev).x >= ROLL.keysW; } catch (e) { return false; } })());

  wirePhoneRoll();

  const tl = $('timelineScroll');
  touchPan(tl, ev => !!ev.target.closest('.track-lane') && !ev.target.closest('[data-act], .fade-h, button, input, select, .th-name'));
}

/* Piano roll on a phone: Key, Scale and Chord up top, everything else behind More,
   and One-key chords on so each white key plays a whole chord in your key. */
function wirePhoneRoll() {
  const phone = () => matchMedia('(max-width: 900px)').matches;
  const tools = $('rollTools'), panel = $('rollPanel');
  if (tools && panel && !$('rtMore')) {
    const b = document.createElement('button');
    b.className = 'mini-btn'; b.id = 'rtMore'; b.textContent = 'More \u25BE'; b.title = 'Every piano roll tool';
    const chord = tools.children[2]; chord ? chord.after(b) : tools.appendChild(b);
    b.addEventListener('click', () => { const on = panel.classList.toggle('m-more'); b.textContent = on ? 'Less \u25B4' : 'More \u25BE'; });
  }
  const key = 'fm-onekey-phone';
  setTimeout(() => {
    if (!phone() || typeof setOneKey !== 'function' || typeof ONEKEY === 'undefined' || ONEKEY.on) return;
    try { if (localStorage.getItem(key) === 'off') return; } catch (e) {}
    const t = window.showToast; window.showToast = () => {};
    try { setOneKey(true); } finally { window.showToast = t; }
  }, 0);
  // Turning it off on a phone is remembered
  document.addEventListener('click', ev => {
    if (!ev.target.closest('#rtOneKey') || !phone()) return;
    setTimeout(() => { try { localStorage.setItem(key, ONEKEY.on ? 'on' : 'off'); } catch (e) {} }, 0);
  });
}
