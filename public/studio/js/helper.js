/* FM Studio Helper link. The helper is an optional Windows app that lists the
   plugins installed on this PC (VST3, VST2, CLAP) on 127.0.0.1:47800. FM Studio
   uses it to show what you have and to spot a plugin you just downloaded from
   Plugin Gallery. It also runs the VST3 ones on your tracks. */
'use strict';

const HELPER = { url: 'http://127.0.0.1:47800', up: false, list: [], ver: '', watch: null, dl: 'helper/FMStudioHelper.exe' };
async function helperGet(path) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 1500);
  try { const r = await fetch(HELPER.url + path, { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function helperProbe() {
  try { const s = await helperGet('/status'); HELPER.up = s.app === 'fm-studio-helper'; HELPER.ver = s.version; HELPER.host = !!s.host; HELPER.folders = s.folders || []; if (HELPER.up) try { localStorage.setItem('fm-helper-on', '1'); if (s.launch) localStorage.setItem('fm-helper-launch', '1'); } catch (e) {} }
  catch (e) { HELPER.up = false; }
  return HELPER.up;
}
async function helperScan(fresh) {
  if (!HELPER.up && !(await helperProbe())) return null;
  try { const d = await helperGet('/plugins' + (fresh ? '?fresh=1' : '')); const had = HELPER.list.length; HELPER.list = d.plugins || []; if (had !== HELPER.list.length && typeof renderSamples === 'function') renderSamples(); return HELPER.list; }
  catch (e) { HELPER.up = false; return null; }
}
const normName = s => String(s || '').toLowerCase().replace(/\(x64\)|x64|vst3?|clap|[^a-z0-9]/g, '');

async function openHelperPanel() {
  let m = $('helperModal');
  if (!m) { m = document.createElement('div'); m.id = 'helperModal'; m.className = 'modal-backdrop'; document.body.appendChild(m); m.addEventListener('click', ev => { if (ev.target === m) m.classList.remove('open'); }); }
  const head = '<div class="modal-head"><h3>Plugins on this PC</h3><button class="mini-btn" data-x aria-label="Close">&#10005;</button></div>';
  m.innerHTML = '<div class="modal hist-modal helper-modal">' + head + '<p class="fx-note">Looking for the FM Studio Helper...</p></div>'; m.classList.add('open');
  const wire = () => { const x = m.querySelector('[data-x]'); if (x) x.onclick = () => m.classList.remove('open'); };
  wire();
  const list = await helperScan(true);
  if (!list) {
    m.innerHTML = '<div class="modal hist-modal helper-modal" role="dialog" aria-label="FM Studio Helper">' + head +
      '<p>The FM Studio Helper is a small optional Windows app. While it runs, FM Studio can see the plugins installed on your PC and tell you when a plugin you downloaded from Plugin Gallery has landed.</p>' +
      '<div class="helper-warn"><b>Please read before you download</b><span>The helper is not code signed yet. Chrome may say the file is not commonly downloaded: open your downloads and choose <i>Keep</i>. Windows may then say it is from an unknown publisher: click <i>More info</i>, then <i>Run anyway</i>. It finds your plugins and runs the VST3 ones you add to a track. It never changes or uploads them, and it only talks to FM Studio on this computer.</span></div>' +
      '<div class="helper-note">VST3 plugins play inside FM Studio while the helper is open. FM Studio\'s own effects and instruments work with or without it.</div>' +
      '<div class="helper-acts">' + (helperCanLaunch() ? '<button class="action-btn primary" id="hpOpen">Open the helper</button>' : '') + '<a class="action-btn ' + (helperCanLaunch() ? 'ghost' : 'primary') + '" href="' + HELPER.dl + '" download>Download the helper for Windows</a><button class="action-btn ghost" id="hpRetry">I started it, check again</button></div>' +
      '<p class="fx-note">Keep it open while you work; it can sit minimised. Tick Start with Windows in its window and it is always ready. Close the window to stop it.</p></div>';
    wire(); $('hpRetry').onclick = openHelperPanel; if ($('hpOpen')) $('hpOpen').onclick = () => { helperLaunch(); setTimeout(openHelperPanel, 2500); }; return;
  }
  const by = { VST3: [], VST2: [], CLAP: [] }; list.forEach(p => (by[p.format] = by[p.format] || []).push(p));
  m.innerHTML = '<div class="modal hist-modal helper-modal" role="dialog" aria-label="Plugins on this PC">' + head +
    '<div class="helper-on"><span class="pl-dot"></span>Helper ' + esc(HELPER.ver) + ' is running · ' + list.length + ' plugin' + (list.length === 1 ? '' : 's') + ' found</div>' +
    '<input class="helper-search" id="hpSearch" placeholder="Search your plugins">' +
    '<div class="hist-list" id="hpList"></div>' +
    (HELPER.host ? '<p class="fx-note">Instrument puts a VST3 on a new channel you can play. Effect adds it to the selected track. The plugin\'s own window opens on your PC. Missing a folder? Add it to fm-helper-folders.json next to the helper.</p></div>' : '<div class="helper-warn"><b>Get the new helper to play these in FM Studio</b><span>This helper lists your plugins. The new one also runs your VST3 plugins on your tracks. <a href="' + HELPER.dl + '" download>Download it</a>, close this one, and open the new one.</span></div></div>');
  wire();
  const draw = q => { q = normName(q); $('hpList').innerHTML = Object.keys(by).filter(f => by[f].length).map(f => { const rows = by[f].filter(p => !q || normName(p.name + p.vendor).includes(q)); return rows.length ? '<div class="hp-grp">' + f + ' <small>' + rows.length + '</small></div>' + rows.map(p => '<div class="hist-row hp-row"><span class="hist-n">' + f + '</span><span class="hp-name">' + esc(p.name) + '<small>' + esc(p.vendor || '') + '</small></span>' + (HELPER.host && p.format === 'VST3' ? '<span class="vst-add"><button class="mini-btn" data-vstadd="inst" data-path="' + esc(p.path) + '" title="Put it on a new channel and play it">Instrument</button><button class="mini-btn" data-vstadd="fx" data-path="' + esc(p.path) + '" title="Add it to the selected track">Effect</button></span>' : '') + '</div>').join('') : ''; }).join('') || '<p class="fx-note">Nothing matches.</p>'; };
  draw(''); $('hpSearch').oninput = e => draw(e.target.value);
}

/* Opening the helper: helper 2.1 and later adds an fmhelper:// link to Windows.
   If this PC has run it before and it is not open, FM Studio opens it on your first
   click (Chrome asks once; tick Always allow). */
const helperCanLaunch = () => { try { return localStorage.getItem('fm-helper-launch') === '1'; } catch (e) { return false; } };
function helperLaunch() {
  const f = document.createElement('iframe'); f.style.display = 'none'; f.src = 'fmhelper://start';
  document.body.appendChild(f); setTimeout(() => f.remove(), 3000);
  let n = 0; const t = setInterval(async () => { n++; if (await helperProbe()) { clearInterval(t); helperScan(); showToast('FM Studio Helper is running'); } else if (n > 15) clearInterval(t); }, 1000);
}
function wireHelperLaunch() {
  if (!helperCanLaunch()) return;
  const once = async () => { document.removeEventListener('pointerdown', once, true); if (!(await helperProbe())) helperLaunch(); };
  document.addEventListener('pointerdown', once, true);
}

/* Download watch: clicking Download in Plugin Gallery remembers the plugin. When
   you come back to FM Studio, the helper checks your folders for it. */
function wireHelper() {
  wireHelperLaunch();
  document.addEventListener('click', async ev => {
    const a = ev.target.closest('#galGrid a[target="_blank"]'); if (!a) return;
    const card = a.closest('.gal-card'), side = a.closest('.gd-side');
    const name = card ? (card.querySelector('b') || {}).textContent : side ? (side.querySelector('h3') || {}).textContent : '';
    if (!name) return;
    let on = false; try { on = localStorage.getItem('fm-helper-on') === '1'; } catch (e) {}
    if (!on) return;
    const before = await helperScan(true);
    HELPER.watch = { name, at: Date.now(), before: before ? before.map(p => p.path) : null, tries: 0 };
  }, true);
  const check = async () => {
    const w = HELPER.watch; if (!w || document.hidden || Date.now() - w.at > 45 * 60000) return;
    const list = await helperScan(true); if (!list) return;
    const target = normName(w.name);
    const hit = list.find(p => { const n = normName(p.name); return n && (n === target || n.includes(target) || target.includes(n)); });
    const fresh = w.before ? list.filter(p => !w.before.includes(p.path)) : [];
    if (hit) { HELPER.watch = null; showToast(hit.name + ' is installed (' + hit.format + (hit.vendor ? ', ' + hit.vendor : '') + '). Find it in Plugins on this PC.'); }
    else if (fresh.length) { HELPER.watch = null; showToast('New on your PC: ' + fresh.slice(0, 3).map(p => p.name).join(', ')); }
    else if (++w.tries === 1) showToast('Still looking for ' + w.name + '. Run its installer and FM Studio will spot it.');
  };
  addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  setInterval(() => { if (HELPER.watch) check(); }, 30000);
  // Only look for the helper on PCs where it has run before, so nobody else
  // gets a "connection refused" line in their console.
  let on = false; try { on = localStorage.getItem('fm-helper-on') === '1'; } catch (e) {}
  if (on) helperProbe();
}

/* The big "use your own plugins" card at the top of the Track Explorer
   (All and Plugins), on computers only. */
function helperCtaHtml() {
  if (isMobile()) return '';
  const n = HELPER.up ? HELPER.list.length : 0;
  return '<div class="vst-cta" id="vstCta"><div class="vst-cta-art" aria-hidden="true"><span>VST</span></div><div class="vst-cta-txt"><b>' + (HELPER.up ? n + ' plugin' + (n === 1 ? '' : 's') + ' on this PC' : 'Use your own VST plugins') + '</b>' +
    '<span>' + (HELPER.up ? 'The FM Studio Helper is running. Put any VST3 on a track.' : 'Install the free FM Studio Helper for Windows and play your VST3 plugins right here in FM Studio.') + '</span></div>' +
    '<button class="vst-cta-btn" data-vstcta="1">' + (HELPER.up ? 'Open' : 'Get the helper') + '</button></div>';
}
(function () {
  const _rs = window.renderSamples;
  if (typeof _rs !== 'function') return;
  window.renderSamples = function () {
    const r = _rs.apply(this, arguments);
    const list = $('sampleList'), pill = state.activeCat;
    if (list && (pill === 'ALL' || pill === 'PLUGINS') && !($('sampleSearch').value || '').trim()) {
      const html = helperCtaHtml(); if (html) list.insertAdjacentHTML('afterbegin', html);
    }
    return r;
  };
  document.addEventListener('click', ev => { if (ev.target.closest('[data-vstcta], #vstCta')) { ev.preventDefault(); ev.stopPropagation(); openHelperPanel(); } }, true);
})();
