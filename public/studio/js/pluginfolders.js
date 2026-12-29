/* FM Studio plugins, sorted the way producers look for them.
   In the Track Explorer, instruments and effects sit together under Plugins, in folders by what they do:
   Instruments, Pitch and Tuning, Vocal, EQ, Dynamics, Reverb, Delay, Modulation, Saturation, Lo-Fi.
   The folders match the effect drawers in the Mixer. Stream Drops land in the folder for what they do
   (and stay under Stream Drops too). Tune is listed under Pitch and Tuning, and in the Mixer's Vocal drawer:
   click it to tune the selected vocal track.
   Wraps library.js and mixer.js from the outside (explorerTree, itemText, itemActions, itemPrimary,
   itemAction, dropExplorerItem, drawerPanel). */
'use strict';

const PLUG_FOLDERS = ['Instruments', 'Pitch and Tuning', 'Vocal', 'EQ', 'Dynamics', 'Reverb', 'Delay', 'Modulation', 'Saturation', 'Lo-Fi', 'More'];
const TUNE_TOOL = { kind: 'tool', id: 'tune', name: 'Tune', sub: 'Move sung notes in pitch and time' };

function plugFolderOf(p) {
  const t = p.type || '', txt = (p.id + ' ' + p.name + ' ' + (p.alternativeTo || '')).toLowerCase();
  if (/pitch|tune|tuner|autotune|melod/.test(txt)) return 'Pitch and Tuning';
  if (PLUG_FOLDERS.includes(t)) return t;
  if (/noise|vocal|voice|de-?ess|sibil/.test(txt)) return 'Vocal';
  if (/verb|space|room|hall/.test(txt)) return 'Reverb';
  if (/delay|echo/.test(txt)) return 'Delay';
  if (/eq\b|filter/.test(txt)) return 'EQ';
  if (/comp|limit|gate|dynam/.test(txt)) return 'Dynamics';
  if (/chorus|flang|phase|wobble|trem/.test(txt)) return 'Modulation';
  if (/crush|lo-?fi|tape|vinyl/.test(txt)) return 'Lo-Fi';
  if (/drive|dist|satur|fuzz/.test(txt)) return 'Saturation';
  return 'More';
}
function plugTuneTarget() {
  const has = t => t && Array.isArray(t.clips) && t.clips.some(c => c.kind === 'audio');
  const sel = trackById(state.selected);
  return has(sel) ? sel : project.tracks.find(has) || null;
}
function plugOpenTune(tr) {
  const t = tr && Array.isArray(tr.clips) && tr.clips.some(c => c.kind === 'audio') ? tr : plugTuneTarget();
  if (!t) { showToast('Tune works on a vocal. Record or drop audio on a track, then open Tune.'); return; }
  state.selected = t.id;
  openTuneTrack(t);
}

function wirePluginFolders() {
  if (window.__plugfolders || typeof explorerTree !== 'function') return; window.__plugfolders = true;

  const _tree = window.explorerTree;
  window.explorerTree = function () {
    const tree = _tree.apply(this, arguments);
    try {
      const byF = {}; PLUG_FOLDERS.forEach(f => { byF[f] = []; });
      FMStudio.listInstruments().forEach(i => byF.Instruments.push({ kind: 'inst', i }));
      byF['Pitch and Tuning'].push(TUNE_TOOL);
      FMStudio.listPlugins().forEach(p => byF[plugFolderOf(p)].push({ kind: 'plugin', p }));
      const byName = (a, b) => ((a.i || a.p || a).name || '').localeCompare((b.i || b.p || b).name || '');
      const children = PLUG_FOLDERS.filter(f => byF[f].length).map(f => ({ id: 'plug:' + f, label: f, items: f === 'Pitch and Tuning' ? [TUNE_TOOL].concat(byF[f].filter(x => x !== TUNE_TOOL).sort(byName)) : byF[f].sort(byName) }));
      const at = tree.findIndex(n => n.id === 'Instruments');
      const out = tree.filter(n => n.id !== 'Instruments' && n.id !== 'Plugins');
      out.splice(at >= 0 ? at : out.length, 0, { id: 'Plugins', pill: 'PLUGINS', children });
      return out;
    } catch (e) { console.warn('[plugins] folders', e); return tree; }
  };

  const _text = window.itemText;
  window.itemText = function (it) { return it && it.kind === 'tool' ? [it.name, it.sub] : _text.apply(this, arguments); };
  const _acts = window.itemActions;
  window.itemActions = function (it) { return it && it.kind === 'tool' ? '<button class="xa" data-x="tune" title="Tune the selected vocal track">OPEN</button>' : _acts.apply(this, arguments); };
  const _prim = window.itemPrimary;
  window.itemPrimary = function (it, row) { if (it && it.kind === 'tool') { if (row) { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 240); } plugOpenTune(); return; } return _prim.apply(this, arguments); };
  const _act = window.itemAction;
  window.itemAction = function (it, x) { if (it && it.kind === 'tool') { plugOpenTune(); return; } return _act.apply(this, arguments); };
  const _drop = window.dropExplorerItem;
  if (_drop) window.dropExplorerItem = function (it, tr, bar) { if (it && it.kind === 'tool') { plugOpenTune(tr); return; } return _drop.apply(this, arguments); };

  // Mixer: Tune sits at the top of the Vocal drawer
  const _dp = window.drawerPanel;
  if (_dp) window.drawerPanel = function (id) {
    const html = _dp.apply(this, arguments);
    if (id !== 'Vocal') return html;
    const btn = '<button class="dw-item" data-dwtune="1"><b>&#127908; Tune</b><small>Move sung notes in pitch and time</small><span>Open</span></button>';
    return html.replace('<div class="dw-list">', '<div class="dw-list">' + btn).replace('<div class="list-empty">More of these arrive as Stream Drops.</div>', '');
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('[data-dwtune]'); if (!b) return;
    const tr = typeof mixer !== 'undefined' && mixer.sel !== 'master' && typeof stripOwner === 'function' ? stripOwner(mixer.sel) : null;
    plugOpenTune(tr);
  });
}
