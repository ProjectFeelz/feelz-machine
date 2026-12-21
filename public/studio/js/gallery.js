/* Plugin Gallery inside FM Studio.
   Search the whole Plugin Gallery catalogue without leaving the studio, see what producers
   download most (KB picks), and only step out to the developer's own site to download.
   Reads Plugin Gallery's public, read-only search functions. */
'use strict';

const GALLERY = { db: null, q: '', free: null, kind: null, need: 'vocal' };
function galleryDb() {
  if (!GALLERY.db && window.supabase) GALLERY.db = window.supabase.createClient(FM_CONFIG.gallery.url, FM_CONFIG.gallery.key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'fm-pjf' } });
  return GALLERY.db;
}
const KB_NEEDS = [['vocal', 'Vocals'], ['piano', 'Keys'], ['drum', 'Drums'], ['bass', '808 and bass'], ['synth', 'Synths'], ['reverb', 'Reverb'], ['saturat', 'Warmth'], ['master', 'Mastering']];
function pgIcon(size) { return '<img class="pg-ico" src="' + FM_CONFIG.gallery.icon + '" alt="" width="' + (size || 16) + '" height="' + (size || 16) + '">'; }
function pgButtonHtml(label, q) { return '<button class="pg-btn" data-pg="' + esc(q || '') + '" title="Search Plugin Gallery for third-party plugins">' + pgIcon() + '<span>' + esc(label || 'Find plugins on Plugin Gallery') + '</span></button>'; }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-pg]'); if (b) { ev.preventDefault(); openGallery(b.dataset.pg); } });

function galleryPanel() {
  let m = $('galleryModal');
  if (!m) {
    m = document.createElement('div'); m.id = 'galleryModal'; m.className = 'modal-backdrop';
    m.innerHTML = '<div class="modal gal-modal" role="dialog" aria-label="Plugin Gallery"><div class="gal-head">' + pgIcon(28) + '<b>Plugin Gallery</b><input id="galQ" placeholder="Search plugins, developers, what it is good for" title="Search the Plugin Gallery catalogue"><div class="gal-f">' +
      '<button data-gf="free" title="Only free plugins">Free</button><button data-gf="paid" title="Only paid plugins">Paid</button><button data-gk="effect" title="Mixing and effects">Effects</button><button data-gk="instrument" title="Instruments and synths">Instruments</button><button data-gk="preset" title="Presets and libraries">Presets</button></div>' +
      '<button class="mini-btn" data-x aria-label="Close" title="Close">&#10005;</button></div>' +
      '<div class="gal-kb"><span title="What producers on Plugin Gallery downloaded most in the last 90 days">Producers use most for</span>' + KB_NEEDS.map(([k, l]) => '<button data-need="' + k + '">' + l + '</button>').join('') + '</div>' +
      '<div class="gal-note fx-note">Download opens the developer\'s own site in a new tab. Install it, then use it in FM Studio through the FM Studio helper app.</div>' +
      '<div class="gal-grid" id="galGrid"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', ev => { if (ev.target === m || ev.target.closest('[data-x]')) m.classList.remove('open'); });
    let t = 0;
    m.querySelector('#galQ').addEventListener('input', ev => { clearTimeout(t); t = setTimeout(() => { GALLERY.q = ev.target.value.trim(); GALLERY.need = null; gallerySearch(); }, 250); });
    m.querySelectorAll('[data-gf]').forEach(b => b.addEventListener('click', () => { const v = b.dataset.gf === 'free'; GALLERY.free = GALLERY.free === v ? null : v; GALLERY.need = null; gallerySearch(); }));
    m.querySelectorAll('[data-gk]').forEach(b => b.addEventListener('click', () => { GALLERY.kind = GALLERY.kind === b.dataset.gk ? null : b.dataset.gk; GALLERY.need = null; gallerySearch(); }));
    m.querySelectorAll('[data-need]').forEach(b => b.addEventListener('click', () => { GALLERY.need = b.dataset.need; galleryPicks(); }));
  }
  return m;
}
function openGallery(q) {
  const m = galleryPanel(); m.classList.add('open');
  if (q) { GALLERY.q = q; m.querySelector('#galQ').value = q; GALLERY.need = null; gallerySearch(); }
  else galleryPicks();
}
function syncGalleryChips() {
  const m = $('galleryModal'); if (!m) return;
  m.querySelectorAll('[data-gf]').forEach(b => b.classList.toggle('on', GALLERY.free === (b.dataset.gf === 'free')));
  m.querySelectorAll('[data-gk]').forEach(b => b.classList.toggle('on', GALLERY.kind === b.dataset.gk));
  m.querySelectorAll('[data-need]').forEach(b => b.classList.toggle('on', GALLERY.need === b.dataset.need));
}
async function gallerySearch() {
  syncGalleryChips();
  const grid = $('galGrid'); grid.innerHTML = '<div class="fx-note">Searching...</div>';
  const db = galleryDb(); if (!db) { grid.innerHTML = '<div class="fx-note">Plugin Gallery could not be reached.</div>'; return; }
  const { data, error } = await db.rpc('fm_studio_plugin_search', { p_q: GALLERY.q, p_free: GALLERY.free, p_kind: GALLERY.kind, p_limit: 48 });
  renderGalleryCards(error ? [] : data, error ? 'Plugin Gallery could not be reached.' : 'Nothing matches that search.');
}
async function galleryPicks() {
  syncGalleryChips();
  const grid = $('galGrid'); grid.innerHTML = '<div class="fx-note">Loading what producers use...</div>';
  const db = galleryDb(); if (!db) return;
  const { data, error } = await db.rpc('fm_studio_kb_picks', { p_need: GALLERY.need || 'vocal', p_limit: 12 });
  renderGalleryCards(error ? [] : data, 'No picks for that yet.', true);
}
function renderGalleryCards(list, empty, picks) {
  const grid = $('galGrid');
  if (!list || !list.length) { grid.innerHTML = '<div class="fx-note">' + esc(empty) + '</div>'; return; }
  grid.innerHTML = list.map((p, i) => '<div class="gal-card">' +
    '<div class="gal-thumb" style="background-image:url(\'' + String(p.thumbnail_url || '').replace(/'/g, '%27') + '\')">' + (picks ? '<span class="gal-rank">#' + (i + 1) + '</span>' : '') + '</div>' +
    '<b title="' + esc(p.name) + '">' + esc(p.name) + '</b><small>' + esc(p.developer || '') + '</small>' +
    '<span class="gal-for">' + esc(p.best_for || p.category || '') + '</span>' +
    '<div class="gal-acts"><span class="gal-price ' + (Number(p.price) > 0 ? '' : 'free') + '">' + (Number(p.price) > 0 ? '$' + Number(p.price).toFixed(2) : 'Free') + '</span>' +
    (p.download_url ? '<a class="action-btn primary" href="' + esc(p.download_url) + '" target="_blank" rel="noopener" title="Opens the developer\'s own download page">Download</a>' : '') +
    '<button class="action-btn ghost" data-pgpage="' + esc(p.slug) + '" title="Read about it on Plugin Gallery, inside FM Studio">Details</button></div></div>').join('');
  grid.querySelectorAll('[data-pgpage]').forEach(b => b.addEventListener('click', () => openInApp(FM_CONFIG.gallery.site + '/plugin/' + encodeURIComponent(b.dataset.pgpage), 'Plugin Gallery')));
}
/* KB picks for one track, shown where you add effects. */
async function kbPicksFor(tr) {
  const need = !tr ? 'mix' : tr.group === 'Voice' ? 'vocal' : tr.type === 'synth' ? 'synth' : tr.group === 'Drums' ? 'drum' : 'mix';
  const db = galleryDb(); if (!db) return [];
  const { data } = await db.rpc('fm_studio_kb_picks', { p_need: need, p_limit: 3 });
  return data || [];
}
