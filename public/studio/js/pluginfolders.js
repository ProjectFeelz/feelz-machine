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
// Plugins on this PC (from the FM Studio Helper): the Helper says instrument or effect; effects go in a
// folder by their name (Pro-Q to EQ, Valhalla to Reverb), anything it can't tell goes in More.
const PC_FX = [
  ['More', /meter|analy[sz]|tuner\b|utility|scope|spectrum|imager|\bgain\b|\btrim\b/],
  ['Pitch and Tuning', /tune|pitch|melodyne|auto-?tune|harmon|formant|vocoder/],
  ['Vocal', /vocal|vox|de-?ess|sibil|doubler|nectar|voice|breath/],
  ['EQ', /\beq\b|eq\d|pro-?q|equali|filter|pultec|tilt/],
  ['Dynamics', /comp|limit|gate|clip|maxim|cla-?\d|\b76\b|la-?[23]a|\bssl\b|\bapi\b|\bl[1-3]\b|transient|1176|la-?2a|glue|ott|expander|duck|multiband|loud/],
  ['Reverb', /verb|room|hall|plate|space|valhalla|shimmer|ambien/],
  ['Delay', /delay|echo|repeat/],
  ['Saturation', /satur|tube|drive|dist|decapitator|culture|trash|heat|warm|amp\b|fuzz|crush/],
  ['Modulation', /chorus|flang|phase|trem|vibrato|dimension|wobble|rotary|ensemble/],
  ['Lo-Fi', /lo-?fi|vinyl|rc-?20|bitcrush|tape|cassette|degrade/],
]
const VST_CAT = [
  ['Pitch and Tuning', /pitch/], ['EQ', /\beq\b|filter/], ['Dynamics', /dynamics/], ['Reverb', /reverb/], ['Delay', /delay/],
  ['Modulation', /modulation/], ['Saturation', /distortion/], ['Lo-Fi', /restoration/], ['More', /analyzer|tools|spatial|surround|mastering|generator/],
]
const PC_INST = /synth|keys|piano|drum|bass|sampler|kontakt|serum|vital|omnisphere|nexus|pigments|massive|sylenth|spire|keyscape|analog lab|addictive|superior|xpand|organ|strings|orchestra|808/
function pcPluginItems() {
  if (typeof HELPER === 'undefined' || !HELPER.up || !HELPER.host || !Array.isArray(HELPER.list)) return []
  const have = new Set(FMStudio.listPlugins().concat(FMStudio.listInstruments()).map(d => d.id))
  return HELPER.list.filter(p => p && p.format === 'VST3' && p.loadable !== false && p.path && !have.has(vstIdFor(p.path))).map(p => {
    const cat = String(p.category || '').toLowerCase()
    const txt = ((p.name || '') + ' ' + (p.vendor || '')).toLowerCase()
    const kind = p.kind === 'instrument' || p.kind === 'effect' ? p.kind : PC_INST.test(txt) ? 'instrument' : 'effect'
    // The plugin's own VST3 category (Fx|EQ, Fx|Reverb, Fx|Pitch Shift) wins over its name.
    const byCat = cat && kind === 'effect' ? (VST_CAT.find(([, re]) => re.test(cat)) || [null])[0] : null
    const folder = kind === 'instrument' ? 'Instruments' : byCat || (PC_FX.find(([, re]) => re.test(txt)) || ['More'])[0]
    return { kind: 'pcvst', p, pk: kind, folder, sure: !!p.kind }
  })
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
      pcPluginItems().forEach(it => byF[it.folder].push(it));
      const byName = (a, b) => ((a.i || a.p || a).name || '').localeCompare((b.i || b.p || b).name || '');
      const children = PLUG_FOLDERS.filter(f => byF[f].length).map(f => ({ id: 'plug:' + f, label: f, items: f === 'Pitch and Tuning' ? [TUNE_TOOL].concat(byF[f].filter(x => x !== TUNE_TOOL).sort(byName)) : byF[f].sort(byName) }));
      const at = tree.findIndex(n => n.id === 'Instruments');
      const out = tree.filter(n => n.id !== 'Instruments' && n.id !== 'Plugins');
      out.splice(at >= 0 ? at : out.length, 0, { id: 'Plugins', pill: 'PLUGINS', children });
      return out;
    } catch (e) { console.warn('[plugins] folders', e); return tree; }
  };

  const _text = window.itemText;
  window.itemText = function (it) {
    if (it && it.kind === 'tool') return [it.name, it.sub];
    if (it && it.kind === 'pcvst') return [it.p.name, (it.p.vendor ? it.p.vendor + ' \u2022 ' : '') + (it.pk === 'instrument' ? 'Instrument' : 'Effect') + ' on this PC'];
    return _text.apply(this, arguments);
  };
  const _acts = window.itemActions;
  window.itemActions = function (it) {
    if (it && it.kind === 'tool') return '<button class="xa" data-x="tune" title="Tune the selected vocal track">OPEN</button>';
    if (it && it.kind === 'pcvst') return (it.pk === 'instrument' || !it.sure ? '<button class="xa" data-x="pcinst" title="Put it on a new channel and play it">+TRK</button>' : '') + (it.pk === 'effect' || !it.sure ? '<button class="xa" data-x="pcfx" title="Add it to the selected track">+FX</button>' : '');
    return _acts.apply(this, arguments);
  };
  const pcAdd = (it, how) => { if (how === 'pcinst' || (!how && it.pk === 'instrument')) addVstInstrument(it.p.path); else addVstEffect(it.p.path); };
  const _prim = window.itemPrimary;
  window.itemPrimary = function (it, row) { if (it && it.kind === 'pcvst') { pcAdd(it); return; } if (it && it.kind === 'tool') { if (row) { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 240); } plugOpenTune(); return; } return _prim.apply(this, arguments); };
  const _act = window.itemAction;
  window.itemAction = function (it, x) { if (it && it.kind === 'tool') { plugOpenTune(); return; } if (it && it.kind === 'pcvst') { pcAdd(it, x); return; } return _act.apply(this, arguments); };
  const _drop = window.dropExplorerItem;
  if (_drop) window.dropExplorerItem = function (it, tr, bar) { if (it && it.kind === 'tool') { plugOpenTune(tr); return; } if (it && it.kind === 'pcvst') { if (tr && it.pk === 'effect') state.selected = tr.id; pcAdd(it); return; } return _drop.apply(this, arguments); };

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
