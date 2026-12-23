/* My plugins: VST3 plugins you have used stay loaded in FM Studio on this PC.
   Each one you add as an Instrument or an Effect is remembered, and from then on it is
   listed like FM Studio's own plugins in every project: the Plugins browser, the mixer's
   effect menus and the instrument picker. Star or unstar them in Plugins on this PC. */
'use strict';
const MYVST = { key: 'fm-my-plugins', list: [] };

function myVstLoad() { try { MYVST.list = JSON.parse(localStorage.getItem(MYVST.key) || '[]').filter(p => p && p.path); } catch (e) { MYVST.list = []; } }
function myVstSave() { try { localStorage.setItem(MYVST.key, JSON.stringify(MYVST.list)); } catch (e) {} }
function myVstHas(path) { return MYVST.list.some(p => p.path === path); }

// Register one with FM Studio so it shows up in every list
function myVstRegister(p) {
  const id = vstIdFor(p.path);
  if (p.kind !== 'fx') FMStudio.getInstrument(id);
  if (p.kind !== 'inst') FMStudio.getPlugin(id);
}
function myVstRemember(path, kind) {
  const cur = MYVST.list.find(p => p.path === path);
  if (cur) { if (cur.kind !== kind) cur.kind = 'both'; }
  else MYVST.list.push({ path, name: vstNameOf(path), kind, added: Date.now() });
  myVstSave(); myVstRegister(MYVST.list.find(p => p.path === path));
  if (typeof renderSamples === 'function') renderSamples();
}
function myVstForget(path) {
  MYVST.list = MYVST.list.filter(p => p.path !== path); myVstSave();
  showToast(vstNameOf(path) + ' is off My plugins. It reappears next time FM Studio opens only if you add it again.');
}

// My plugins at the top of Plugins on this PC, and a star on every VST3 row
function myVstDecorate(m) {
  const list = m.querySelector('#hpList'); if (!list) return;
  list.querySelectorAll('.hp-row').forEach(row => {
    const add = row.querySelector('[data-vstadd]'); if (!add || row.querySelector('.mv-star')) return;
    const path = add.dataset.path, on = myVstHas(path);
    const b = document.createElement('button');
    b.className = 'mini-btn mv-star' + (on ? ' on' : ''); b.dataset.mvstar = path;
    b.title = on ? 'On My plugins: listed in every project. Click to take it off.' : 'Keep it in every project';
    b.textContent = on ? '\u2605' : '\u2606';
    row.querySelector('.vst-add').prepend(b);
  });
  let box = m.querySelector('#mvBox');
  if (!MYVST.list.length) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'mvBox'; box.className = 'mv-box'; const s = m.querySelector('#hpSearch'); s.parentNode.insertBefore(box, s); }
  box.innerHTML = '<div class="mv-head">My plugins <small>in every project on this PC</small></div><div class="mv-chips">' +
    MYVST.list.map(p => '<span class="mv-chip"><b>' + esc(p.name) + '</b>' +
      (p.kind !== 'fx' ? '<button class="mini-btn" data-vstadd="inst" data-path="' + esc(p.path) + '">Instrument</button>' : '') +
      (p.kind !== 'inst' ? '<button class="mini-btn" data-vstadd="fx" data-path="' + esc(p.path) + '">Effect</button>' : '') +
      '<button class="mv-x" data-mvstar="' + esc(p.path) + '" title="Take it off My plugins">\u2715</button></span>').join('') + '</div>';
}

function wireMyVst() {
  myVstLoad();
  MYVST.list.forEach(myVstRegister);
  const fx = window.addVstEffect, inst = window.addVstInstrument;
  window.addVstEffect = function (path) { const r = fx.apply(this, arguments); myVstRemember(path, 'fx'); return r; };
  window.addVstInstrument = function (path) { const r = inst.apply(this, arguments); myVstRemember(path, 'inst'); return r; };
  // The Plugins on this PC list is redrawn while you search; decorate it each time
  const open = window.openHelperPanel;
  window.openHelperPanel = async function () {
    const r = await open.apply(this, arguments);
    const m = $('helperModal'); if (!m) return r;
    myVstDecorate(m);
    const list = m.querySelector('#hpList');
    if (list && !list.dataset.mv) { list.dataset.mv = '1'; new MutationObserver(() => myVstDecorate(m)).observe(list, { childList: true }); }
    return r;
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-mvstar]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const path = b.dataset.mvstar;
    if (myVstHas(path)) myVstForget(path);
    else { MYVST.list.push({ path, name: vstNameOf(path), kind: 'both', added: Date.now() }); myVstSave(); myVstRegister(MYVST.list[MYVST.list.length - 1]); showToast(vstNameOf(path) + ' is on My plugins: it is in every project now.'); }
    const m = $('helperModal'); if (m) { m.querySelectorAll('.mv-star').forEach(s => s.remove()); myVstDecorate(m); }
    if (typeof renderSamples === 'function') renderSamples();
  }, true);
  const css = document.createElement('style');
  css.textContent = '.mv-box{border:1px solid var(--border);background:#121215;border-radius:12px;padding:10px 12px;margin:10px 0}' +
    '.mv-head{font-weight:800;font-size:13px;color:var(--fm-lime);margin-bottom:8px}.mv-head small{color:var(--text-muted);font-weight:500;margin-left:6px}' +
    '.mv-chips{display:flex;flex-wrap:wrap;gap:6px}.mv-chip{display:inline-flex;align-items:center;gap:4px;padding:4px 4px 4px 10px;border-radius:999px;background:#1b1d22;border:1px solid var(--border)}' +
    '.mv-chip b{font-size:12px;margin-right:4px}.mv-x{background:none;border:0;color:var(--text-muted);cursor:pointer;padding:0 6px}.mv-x:hover{color:#fff}' +
    '.mv-star{min-width:28px;font-size:14px;line-height:1}.mv-star.on{color:var(--fm-lime);border-color:var(--fm-lime)}';
  document.head.appendChild(css);
}
