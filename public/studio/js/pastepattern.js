/* FM Studio: Paste pattern, the way FL Studio works.
   The whole pattern (every channel with steps or notes) goes onto the playlist as one block,
   at the playhead. Whatever was under it on those tracks makes room. One undo takes it back.
   A single channel still goes on its own with its row's SEND TO TRK button. */
'use strict';

function patternHasContent(tr) {
  if (!tr || tr.type === 'audio') return false;
  if (tr.type === 'synth') return (tr.notes || []).length > 0;
  const n = patSteps();
  return (tr.steps || []).slice(0, n).some(v => v);
}

function pastePatternAt(at) {
  const chans = project.tracks.filter(patternHasContent);
  if (!chans.length) { showToast('This pattern is empty. Click some steps first.'); return; }
  at = clamp(Math.floor(at), 0, TOTAL_BARS - 1);
  // The block is the pattern's length (Pattern: 1/2/4/8/16 bars), the same for every channel
  const len = project.patBars || 1;
  const end = Math.min(TOTAL_BARS, at + len), L = end - at;
  commit();
  chans.forEach(tr => {
    const keep = [];
    tr.clips.forEach(c => {
      const cEnd = c.start + c.len;
      if (cEnd <= at || c.start >= end) { keep.push(c); return; }
      if (c.start < at) keep.push(Object.assign({}, c, { len: at - c.start }));
      if (cEnd > end) keep.push(Object.assign({}, c, { start: end, len: cEnd - end, offset: c.kind === 'audio' ? (c.offset || 0) + secondsBetween(c.start, end) : (c.offset || 0) + (end - c.start) }));
    });
    keep.push({ start: at, len: L, kind: 'pattern', offset: 0, pat: project.pat });
    tr.clips = keep.sort((a, b) => a.start - b.start);
  });
  setCursor(end >= TOTAL_BARS ? TOTAL_BARS - 1 : end);
  renderAll();
  showToast('Pattern pasted at bar ' + (at + 1) + ': ' + chans.length + ' channel' + (chans.length > 1 ? 's' : '') + ', ' + L + ' bar' + (L > 1 ? 's' : '') + (L < len ? ' (trimmed to fit)' : ''));
  const lane = $('timelineScroll'), x = at * BAR_W;
  if (lane && (x < lane.scrollLeft || x > lane.scrollLeft + lane.clientWidth - 200)) lane.scrollLeft = Math.max(0, x - 40);
}

function pastePatternHere() {
  pastePatternAt((state.isPlaying && state.mode === 'song') ? state.bar : state.cursorBar);
}

function wirePastePattern() {
  const old = $('placeBtn');
  if (!old) return;
  // The button now pastes the whole pattern (a fresh node drops the old one-channel click)
  const btn = old.cloneNode(true);
  btn.title = 'Paste the whole pattern on the playlist at the playhead. Click the playlist ruler to move the playhead.';
  old.replaceWith(btn);
  btn.addEventListener('click', pastePatternHere);
  const dec = $('cursorDec'), inc = $('cursorInc');
  if (dec) dec.title = 'Move the playhead one bar back';
  if (inc) inc.title = 'Move the playhead one bar on';

  const _footer = window.updateRackFooter;
  window.updateRackFooter = function () {
    if (!project) return;
    const r = _footer.apply(this, arguments);
    const lbl = $('cursorLabel');
    if (lbl) lbl.textContent = 'Paste pattern at bar ' + (state.cursorBar + 1);
    const tabs = $('pageTabs');
    if (tabs) tabs.querySelectorAll('[data-page]').forEach(b => { b.title = 'Show the steps of bar ' + (+b.dataset.page + 1) + ' of this pattern'; });
    return r;
  };
  // Boot runs before a project is open: the label fills in when the rack first draws
  if (project) { try { updateRackFooter(); } catch (e) {} }
}
