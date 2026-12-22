/* FM Studio build tracker. Used inside the DAW (Builds) and on roadmap.html.
   Needs a Supabase client; admins can update status, hours, cost and prompts in place. */
'use strict';

const RUNSHEET = [
  { from: 0, to: 15, title: 'Open', cap: 'Recap and today\'s drop', icon: 'mic', color: '#64748B', ai: false, text: 'Recap last week, read the vote, name today\'s drop. Built with AI, debugged by a human.' },
  { from: 15, to: 45, title: 'Spec with chat', cap: 'Plan the knobs with chat', icon: 'chat', color: '#00E5FF', ai: false, text: 'Knobs, ranges, the sound it should make and the presets, written on screen with chat.' },
  { from: 45, to: 85, title: 'Design the wallpaper', cap: 'Make the face in Canva', icon: 'brush', color: '#A855F7', ai: false, text: 'Face wallpaper in Canva at 1440 x 840, saved as face.png in the drop folder.' },
  { from: 85, to: 100, title: 'The prompt', cap: 'AI builds the drop', icon: 'spark', color: '#8AA82C', ai: true, text: 'One complete request: engine, face, presets, tests, live check and deploy, all from the spec.' },
  { from: 100, to: 130, title: 'Beat challenge while it builds', cap: 'Chat makes beats', icon: 'beat', color: '#334155', ai: false, text: 'Chat makes beats while the AI builds and tests the whole drop.' },
  { from: 130, to: 190, title: 'Tune and debug by ear', cap: 'Play it, break it, fix it', icon: 'ear', color: '#3B82F6', ai: false, text: 'Hands on: listen, push it to breaking point, move knobs in the face editor, log every bug and tweak.' },
  { from: 190, to: 230, title: 'Chat tests it live', cap: 'Everyone tries it', icon: 'people', color: '#00E5FF', ai: false, text: 'FM Studio opens to everyone while the stream is live. Chat makes beats and reports bugs.' },
  { from: 230, to: 245, title: 'Bug sweep (if needed)', cap: 'AI fixes the bug list', icon: 'bug', color: '#8AA82C', ai: true, text: 'Every bug in one list, fixed in one pass. Only when bugs remain.' },
  { from: 245, to: 265, title: 'Verify on the live site', cap: 'Check on PC and phone', icon: 'check', color: '#FF9F0A', ai: false, text: 'Check every fix on feelzmachine.com, on PC and phone. Nothing ships on trust.' },
  { from: 265, to: 285, title: 'Drop it', cap: 'It goes live', icon: 'rocket', color: '#EF4444', ai: false, text: 'Push. Chat taps Load it now as soon as Netlify publishes. Nobody loses their beat.' },
  { from: 285, to: 300, title: 'Wrap', cap: 'Hours and cost logged', icon: 'flag', color: '#64748B', ai: false, text: 'Mark it Dropped: hours and cost fill in, the next drop is picked from the vote.' }
];
const RS_ICONS = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  chat: '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  brush: '<path d="M14 4l6 6-8 8H6v-6z"/><path d="M4 20c2 0 3-1 3-3"/>',
  spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
  beat: '<rect x="3" y="4" width="5" height="5" rx="1"/><rect x="10" y="4" width="5" height="5" rx="1"/><rect x="17" y="4" width="4" height="5" rx="1"/><rect x="3" y="12" width="5" height="5" rx="1"/><rect x="10" y="12" width="5" height="5" rx="1"/>',
  ear: '<path d="M7 10a5 5 0 0 1 10 0c0 4-4 4-4 8a3 3 0 0 1-6 0"/><path d="M10 10a2 2 0 0 1 4 0"/>',
  people: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M12 20c0-3 2-5 5-5s5 2 5 5"/>',
  bug: '<rect x="8" y="7" width="8" height="12" rx="4"/><path d="M12 7V4M4 12h4M16 12h4M5 7l3 2M19 7l-3 2M5 18l3-2M19 18l-3-2"/>',
  check: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 10l3 3 5-5M9 20h6"/>',
  rocket: '<path d="M12 3c4 2 6 6 6 11l-3 3H9l-3-3c0-5 2-9 6-11z"/><circle cx="12" cy="10" r="2"/><path d="M9 17l-2 4M15 17l2 4"/>',
  flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  folder: '<path d="M3 6h7l2 2h9v11H3z"/>'
};
function rsIcon(k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (RS_ICONS[k] || RS_ICONS.spark) + '</svg>'; }
const RUNSHEET_RULES = [
  'One build prompt per stream that covers the whole drop. A bug sweep only when bugs remain, always batched.',
  'Spec before prompting, tune and debug by hand after. The thinking happens on stream.',
  'A drop is one folder in stream-drops. The FM Studio core never changes during a stream.',
  'Every bug found gets logged. The bug count is the proof that AI builds can be solid.'
];

const STATUS_LABEL = { planned: 'Planned', next: 'Next up', building: 'Building', testing: 'Testing', shipped: 'Shipped' };
const statusLabel = b => (b.status === 'shipped' && b.kind === 'drop') ? 'Dropped' : STATUS_LABEL[b.status];
const fmtR = v => 'R' + Math.round(v).toLocaleString('en-ZA');

async function loadTrackerData(db) {
  const [b, c, me, budget] = await Promise.all([
    db.from('fm_studio_builds').select('*').order('sort'),
    db.rpc('fm_studio_vote_counts'),
    db.auth.getSession().then(r => r.data && r.data.session ? db.from('fm_studio_votes').select('build_id').maybeSingle() : { data: null }),
    db.rpc('fm_studio_budget')
  ]);
  const counts = {}; (c.data || []).forEach(r => { counts[r.build_id] = Number(r.votes) || 0; });
  return { builds: b.data || [], counts, myVote: me && me.data ? me.data.build_id : null, budget: Array.isArray(budget.data) ? budget.data : [], error: b.error };
}

function trackerThumb(id) { return (window.FM_TRACKER_BASE || '') + 'thumbs/' + id + '.svg'; }

let trackerTab = 'overview';
async function renderTracker(container, opts) {
  const db = opts.db, access = opts.access || {};
  container.innerHTML = '<div class="bt-wrap"><div class="fx-note">Loading the build tracker...</div></div>';
  let data;
  try { data = await loadTrackerData(db); } catch (e) { data = { builds: [], counts: {}, budget: [], error: e }; }
  if (data.error || !data.builds.length) { container.innerHTML = '<div class="bt-wrap"><div class="fx-note">The build tracker opens with FM Studio.</div></div>'; return; }
  const drops = data.builds.filter(b => b.kind === 'drop'), core = data.builds.filter(b => b.kind === 'core');
  const shipped = data.builds.filter(b => b.status === 'shipped');
  const hours = data.builds.reduce((a, b) => a + (Number(b.hours) || 0), 0);
  const cost = data.builds.reduce((a, b) => a + (Number(b.cost_zar) || 0), 0);
  const prompts = data.builds.reduce((a, b) => a + (Number(b.ai_prompts) || 0), 0);
  const bugs = data.builds.reduce((a, b) => a + (Number(b.bugs_fixed) || 0), 0);
  const monthly = data.budget.reduce((a, b) => a + (Number(b.zar_month) || 0), 0);
  const next = drops.find(b => b.status === 'next') || drops.find(b => b.status === 'building');
  const admin = !!access.is_admin;

  const card = b => {
    const votable = b.kind === 'drop' && (b.status === 'planned' || b.status === 'next');
    return '<div class="bt-card ' + b.status + '" data-id="' + esc(b.id) + '">' +
      '<img class="bt-thumb" src="' + trackerThumb(b.id) + '" alt="" loading="lazy" />' +
      '<div class="bt-body">' +
        '<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;"><span class="bt-title">' + esc(b.title) + '</span><span class="bt-chip ' + b.status + '">' + statusLabel(b) + '</span></div>' +
        '<div class="bt-sum">' + esc(b.summary || '') + '</div>' +
        (b.alternative_to ? '<div class="bt-insp" style="color:var(--fm-lime);font-style:normal;font-weight:700;">Free alternative to ' + esc(b.alternative_to) + '</div>' : '') +
        (b.inspired_by ? '<div class="bt-insp">' + esc(b.inspired_by) + '</div>' : '') +
        '<div class="bt-meta"><span>' + (b.session_no ? 'Stream ' + b.session_no : b.session_no === 0 ? 'Groundwork' : '') + '</span><span>' +
          (b.hours ? b.hours + ' h' : '') + (b.cost_zar ? ' &bull; ' + fmtR(b.cost_zar) : '') + (b.ai_prompts ? ' &bull; ' + b.ai_prompts + ' prompts' : '') + (b.bugs_fixed ? ' &bull; ' + b.bugs_fixed + ' bugs fixed' : '') + '</span></div>' +
        (votable ? '<div class="bt-vote"><button data-vote="' + esc(b.id) + '" class="' + (data.myVote === b.id ? 'mine' : '') + '">' + (data.myVote === b.id ? 'Your vote' : 'Vote next') + '</button><span class="fx-note">' + (data.counts[b.id] || 0) + ' votes</span></div>' : '') +
        (admin ? '<div class="bt-admin">' +
          '<select data-f="status">' + Object.keys(STATUS_LABEL).map(s => '<option value="' + s + '"' + (s === b.status ? ' selected' : '') + '>' + (s === 'shipped' && b.kind === 'drop' ? 'Dropped' : STATUS_LABEL[s]) + '</option>').join('') + '</select>' +
          '<input data-f="session_no" type="number" placeholder="Stream" value="' + (b.session_no == null ? '' : b.session_no) + '" />' +
          '<input data-f="hours" type="number" step="0.25" placeholder="Hours" value="' + (b.hours == null ? '' : b.hours) + '" />' +
          '<input data-f="cost_zar" type="number" step="1" placeholder="Cost R" value="' + (b.cost_zar == null ? '' : b.cost_zar) + '" />' +
          '<input data-f="ai_prompts" type="number" step="1" placeholder="AI prompts" value="' + (b.ai_prompts == null ? '' : b.ai_prompts) + '" />' +
          '<input data-f="bugs_fixed" type="number" step="1" placeholder="Bugs fixed" value="' + (b.bugs_fixed == null ? '' : b.bugs_fixed) + '" />' +
          (b.kind === 'drop' ? '<button class="mini-btn" data-prompts="' + esc(b.id) + '" title="Draft the one prompt that builds this drop from start to finish">Stream prompts</button>' + (opts.onLoadBuild ? '<button class="mini-btn" data-loadbuild="' + esc(b.id) + '" title="Try the work-in-progress build of this drop in FM Studio. Your project stays as it is.">Try build</button>' : '') : '') +
          '</div>' : '') +
      '</div></div>';
  };

  const hm = m => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  // Cards, not paragraphs: a strip that shows the 5 hours at a glance, then one card
  // per step with a picture, its start time and a few words. The full sentence is on hover.
  const total = 300;
  const runsheet =
    '<div class="rs2-strip">' + RUNSHEET.map(s => '<i style="flex:' + (s.to - s.from) + ';background:' + s.color + '" title="' + esc(hm(s.from) + ' ' + s.title) + '">' + (s.ai ? '<b>AI</b>' : '') + '</i>').join('') + '</div>' +
    '<div class="rs2-ticks">' + [0, 60, 120, 180, 240, 300].map(m => '<span style="left:' + (m / total * 100) + '%">' + hm(m) + '</span>').join('') + '</div>' +
    '<div class="rs2-grid">' + RUNSHEET.map((s, i) => '<div class="rs2-card' + (s.ai ? ' ai' : '') + '" style="--c:' + s.color + '" title="' + esc(s.text) + '">' +
      '<div class="rs2-top"><span class="rs2-n">' + (i + 1) + '</span><span class="rs2-time">' + hm(s.from) + '</span>' + (s.ai ? '<span class="rs-ai">AI</span>' : '') + '</div>' +
      '<div class="rs2-ico">' + rsIcon(s.icon) + '</div><b>' + esc(s.title) + '</b><span>' + esc(s.cap || '') + '</span>' +
      '<em>' + Math.round(s.to - s.from) + ' min</em></div>').join('') + '</div>' +
    '<div class="rs2-rules">' + RUNSHEET_RULES.map((r, i) => '<div class="rs2-rule" title="' + esc(r) + '"><div class="rs2-ico sm">' + rsIcon(['spark', 'ear', 'folder', 'check', 'flag', 'chat'][i % 6]) + '</div><span>' + esc(r) + '</span></div>').join('') + '</div>';

  const budgetRows = data.budget.map((b, i) => '<div class="budget-row"><span>' + esc(b.label) + '</span>' + (admin ? '<input type="number" data-budget="' + i + '" value="' + (b.zar_month == null ? '' : b.zar_month) + '" placeholder="Rand per month" title="What the AI plan costs you each month, in rand" />' : '<b>' + (b.zar_month == null ? 'to be added' : fmtR(b.zar_month) + ' / month') + '</b>') + '</div>').join('');
  // Everything still to come, most voted first, so the next stream never sits alone.
  const upcoming = drops.filter(b => b !== next && b.status !== 'shipped').sort((x, y) => (data.counts[y.id] || 0) - (data.counts[x.id] || 0) || x.sort - y.sort);
  // The public sees the roadmap and the drops. How a stream runs, the core features
  // list and the AI cost are yours only.
  const PRIVATE = ['plan', 'core', 'cost'];
  const tabs = [['overview', 'Overview'], ['drops', 'Plugin drops'], ['suggest', 'Suggest'], ['plan', 'How a stream runs'], ['core', 'Core features'], ['cost', 'AI cost']].filter(([k]) => admin || !PRIVATE.includes(k));
  let tab = opts.tab || trackerTab || 'overview';
  if (!tabs.some(([k]) => k === tab)) tab = 'overview';

  const panes = {
    overview: '<div class="bt-stats">' +
        '<div class="bt-stat"><b>' + drops.filter(b => b.status === 'shipped').length + '/' + drops.length + '</b><span>Plugin drops dropped</span></div>' +
        '<div class="bt-stat"><b>' + bugs + '</b><span>Bugs found and fixed</span></div>' +
        '<div class="bt-stat"><b>' + core.filter(b => b.status === 'shipped').length + '/' + core.length + '</b><span>Core features shipped</span></div>' +
        '<div class="bt-stat"><b>' + (hours ? hours.toFixed(hours % 1 ? 1 : 0) : 0) + ' h</b><span>Hours on stream</span></div>' +
        (admin ? '<div class="bt-stat"><b>' + fmtR(cost) + '</b><span>AI cost so far</span></div>' +
        '<div class="bt-stat"><b>' + prompts + '</b><span>AI prompts used</span></div>' : '') +
      '</div>' +
      '<div class="bt-next">' + (next ? '<div><div class="bt-h"><span>Next stream</span></div>' + card(next) + '</div>' : '') +
        '<div class="bt-queue"><div class="bt-h"><span>Coming up</span><span class="fx-note">Vote to move one up' + (access.signed_in ? '' : ' (sign in first)') + '</span></div>' +
        '<div class="bt-qlist">' + upcoming.map((b, i) => '<div class="bt-q" data-id="' + esc(b.id) + '"><span class="bt-qn">' + (i + 2) + '</span><img src="' + trackerThumb(b.id) + '" alt="" loading="lazy" /><div><b>' + esc(b.title) + '</b><small>' + esc(b.alternative_to ? 'Free alternative to ' + b.alternative_to : b.summary || '') + '</small></div><span class="fx-note">' + (data.counts[b.id] || 0) + ' votes</span><button data-vote="' + esc(b.id) + '" class="' + (data.myVote === b.id ? 'mine' : '') + '">' + (data.myVote === b.id ? 'Your vote' : 'Vote') + '</button></div>').join('') + '</div></div></div>',
    drops: '<div class="bt-grid">' + drops.map(card).join('') + '</div>',
    suggest: '<div class="sg-wrap" id="sgWrap"><div class="fx-note">Loading ideas...</div></div>',
    plan: runsheet,
    core: '<div class="bt-grid">' + core.map(card).join('') + '</div>',
    cost: '<p class="rs-intro">The only running cost shown here is the AI that builds FM Studio. Each drop\'s cost is the AI plan for the week it was built.</p><div class="budget-list">' + budgetRows + '</div>' +
      (admin ? '<button class="action-btn" id="saveBudgetBtn" style="align-self:flex-start;">Save</button>' : '')
  };
  container.innerHTML = '<div class="bt-wrap">' +
    '<div class="bt-hero"><b>Built with AI. Debugged by a human, live on stream.</b><span>One free plugin drop a week, each a free alternative to a plugin producers already love.</span></div>' +
    '<div class="bt-tabs" role="tablist">' + tabs.map(([k, l]) => '<button role="tab" data-tab="' + k + '" class="' + (k === tab ? 'on' : '') + '"' + (PRIVATE.includes(k) ? ' title="Only you see this tab"' : '') + '>' + l + (PRIVATE.includes(k) ? ' <span class="bt-only">ONLY YOU</span>' : '') + '</button>').join('') + '</div>' +
    '<div class="bt-pane">' + panes[tab] + '</div>' +
  '</div>';
  container.querySelectorAll('[data-tab]').forEach(t => t.addEventListener('click', () => { trackerTab = t.dataset.tab; renderTracker(container, Object.assign({}, opts, { tab: trackerTab })); }));
  if (tab === 'suggest') renderSuggest(container.querySelector('#sgWrap'), db, access, opts, admin);
  container.querySelectorAll('[data-loadbuild]').forEach(btn => btn.addEventListener('click', () => opts.onLoadBuild(btn.dataset.loadbuild)));
  container.querySelectorAll('[data-vote]').forEach(b => b.addEventListener('click', async () => {
    if (!access.signed_in) { if (opts.onSignIn) opts.onSignIn(); return; }
    const { error } = await db.from('fm_studio_votes').upsert({ user_id: access.user_id, build_id: b.dataset.vote }, { onConflict: 'user_id' });
    if (error) { (opts.toast || alert)('Your vote did not go through. Try again.'); return; }
    (opts.toast || (() => {}))('Vote counted');
    renderTracker(container, opts);
  }));
  if (admin) {
    container.querySelectorAll('.bt-admin [data-f]').forEach(inp => inp.addEventListener('change', async () => {
      const id = inp.closest('.bt-card').dataset.id, f = inp.dataset.f;
      const val = inp.value === '' ? null : (f === 'status' ? inp.value : Number(inp.value));
      const patch = { [f]: val, updated_at: new Date().toISOString() };
      if (f === 'status' && val === 'shipped') patch.shipped_at = new Date().toISOString();
      const { error } = await db.from('fm_studio_builds').update(patch).eq('id', id);
      (opts.toast || (() => {}))(error ? 'Not saved: ' + error.message : 'Saved');
      if (!error && f === 'status') renderTracker(container, opts);
    }));
    container.querySelectorAll('[data-prompts]').forEach(btn => btn.addEventListener('click', () => {
      const b = data.builds.find(x => x.id === btn.dataset.prompts); if (b) openStreamPrompts(b, db, opts);
    }));
    const sb = container.querySelector('#saveBudgetBtn');
    if (sb) sb.addEventListener('click', async () => {
      const next = data.budget.map((b, i) => { const inp = container.querySelector('[data-budget="' + i + '"]'); return { label: b.label, zar_month: inp && inp.value !== '' ? Number(inp.value) : null }; });
      const { error } = await db.rpc('fm_studio_set_budget', { p_budget: next });
      (opts.toast || (() => {}))(error ? 'Not saved: ' + error.message : 'Budget saved');
      if (!error) renderTracker(container, opts);
    });
  }
}


/* ============================================================
   STREAM PROMPT: one prompt that builds the whole drop, plus an optional bug sweep
============================================================ */
const SPEC_EXAMPLE = 'Free Air Exciter: adds sparkle and breath to vocals without harshness.\nKnobs: AIR (0 to 100%), PRESENCE (0 to 100%), FREQUENCY (2 kHz to 16 kHz), MIX (0 to 100%).\nSound: smooth top end at low settings, bright and airy at high, never hissy.\nPresets: Subtle Air, Bright Vocal, Whisper Lift, Full Sparkle.';
function draftPrompts(b) {
  const spec = (b.spec || 'Write the spec here: knobs, ranges, the sound it should make, presets.').trim();
  const alt = b.alternative_to ? ', a free alternative to ' + b.alternative_to : '';
  const folder = 'public/studio/stream-drops/' + b.id + '/';
  const files = folder + 'drop.js' + (b.id === 'pitch-fix' ? ' and ' + folder + 'worklet.js' : '');
  return [
    { title: 'The prompt (paste into a new chat)', text:
'Use the fm-studio-drop skill. Today is Music Dev stream ' + (b.session_no || '?') + ': build the whole ' + b.title + ' drop (id: ' + b.id + ')' + alt + ' in one go, start to finish, without stopping to ask me anything you can check yourself.\n\n' +
'SPEC\n' + spec + '\n\n' +
'1. SET UP. Connect to C:\\dev\\feelz-machine, get a sandbox clone, read docs/FM_STUDIO_DROPS.md, the scaffold in ' + folder + ' and the templates in public/studio/stream-drops/_template/. Set the tracker to Building.\n\n' +
'2. SOUND ENGINE. Build the full DSP in ' + files + ' from the spec. Every knob becomes a param with a musical range, a default and a display format. Peak stays under 1.0 at every preset and every knob extreme. Do not change the FM Studio core.\n\n' +
'3. FACE. The wallpaper is ' + folder + 'face.png (1440 x 840; the top 112 px is the name and preset bar). Place every control on it yourself so nothing covers the artwork\'s text, the main knob is the biggest, and related knobs sit together. If I paste face code below, use mine instead.\n\n' +
'4. PRESETS. Make the presets named in the spec (at least four if it names none), each one a real musical starting point.\n\n' +
'5. TEST AND SWEEP. Run the drop harness on real audio: no clicks, NaN, silence, clipping or runaway CPU, and screenshot the face. Fix everything you find in one pass and run it again until it is clean. Count every bug you fixed.\n\n' +
'6. DEPLOY AND CHECK LIVE. Write the files to my machine and give me the PowerShell deploy block. Once Netlify has published, open www.feelzmachine.com/studio/?drop=' + b.id + ' in my Chrome, test it on desktop and phone size with the console clean, and show me the screenshots.\n\n' +
'7. SHIP. When the live check is clean, add it to public/studio/stream-drops/manifest.json, give me that deploy block, then mark it Dropped on the tracker with the bugs fixed and prompts used.\n\n' +
'Extras from me (leave blank if none):\nFace code from the layout editor:\n\nTweaks from tuning:\n- \n\nBugs chat and I found:\n- ' },
    { title: 'Bug sweep (only if bugs remain after the stream tests)', text:
'Bug sweep for ' + b.title + '. Every bug chat and I found:\n- [bug]\n\nFix all of them in one pass, test each fix in the sandbox, deploy, check them on www.feelzmachine.com/studio/?drop=' + b.id + ' in my Chrome on desktop and phone size, show me the screenshots, and update the bug count on the tracker.' }
  ];
}
function openStreamPrompts(b, db, opts) {
  const body = document.getElementById('promptsBody');
  if (!body) { alert(draftPrompts(b).map(p => p.title + '\n\n' + p.text).join('\n\n----\n\n')); return; }
  document.getElementById('promptsTitle').textContent = 'Stream prompts: ' + b.title;
  const ps = draftPrompts(b);
  body.innerHTML = '<div class="fx-note">Edit the spec, save it, and the prompt redraws. Copy it into a new chat: it builds, tests, deploys and ships the whole drop.</div>' +
    '<div class="field"><label>Drop spec: what this plugin is, in plain words</label><textarea id="promptSpec" rows="7" placeholder="' + esc(SPEC_EXAMPLE) + '">' + esc(b.spec || '') + '</textarea></div>' +
    '<div class="spec-help"><span>Write four things: what it does, the knobs and their ranges, how it should sound, and the presets. The prompt below fills itself in from it.</span><button class="action-btn ghost" id="promptSpecEx">Start from an example</button></div>' +
    '<button class="action-btn" id="promptSpecSave" style="align-self:flex-start;">Save spec and redraw</button>' +
    ps.map((p, i) => '<div class="field"><label>' + esc(p.title) + '</label><textarea rows="' + (i === 0 ? 22 : 6) + '" data-prompt="' + i + '">' + esc(p.text) + '</textarea><button class="action-btn primary" data-copy="' + i + '" style="align-self:flex-start;margin-top:4px;">Copy</button></div>').join('');
  body.querySelectorAll('[data-copy]').forEach(btn => btn.addEventListener('click', async () => {
    const t = body.querySelector('[data-prompt="' + btn.dataset.copy + '"]').value;
    try { await navigator.clipboard.writeText(t); (opts.toast || (() => {}))('Copied'); } catch (e) { prompt('Copy this', t); }
  }));
  body.querySelector('#promptSpecEx').addEventListener('click', () => { const t = body.querySelector('#promptSpec'); if (!t.value.trim() || confirm('Replace the spec with the example?')) t.value = SPEC_EXAMPLE.replace('Free Air Exciter', b.title); });
  body.querySelector('#promptSpecSave').addEventListener('click', async () => {
    b.spec = body.querySelector('#promptSpec').value;
    const { error } = await db.from('fm_studio_builds').update({ spec: b.spec }).eq('id', b.id);
    (opts.toast || (() => {}))(error ? 'Spec not saved: ' + error.message : 'Spec saved');
    openStreamPrompts(b, db, opts);
  });
  document.getElementById('promptsModal').classList.add('open');
}

/* ---------- Suggest: ideas from producers, with +1 votes ---------- */
const SG_KIND = { plugin: ['🎛️', 'Plugin'], feature: ['✨', 'Feature'], fix: ['🛠️', 'Fix'] };
const SG_STATUS = { new: 'New', planned: 'Planned', not_now: 'Not now', shipped: 'Shipped' };
async function renderSuggest(box, db, access, opts, admin) {
  if (!box) return;
  const toast = opts.toast || (() => {});
  let list = [];
  try { const { data, error } = await db.rpc('fm_studio_suggestions_list'); if (error) throw error; list = data || []; } catch (e) { box.innerHTML = '<div class="fx-note">Ideas could not load. Try again soon.</div>'; return; }
  let kind = 'plugin';
  const form = access.signed_in
    ? '<div class="sg-form"><div class="sg-kinds">' + Object.keys(SG_KIND).map(k => '<button data-sgk="' + k + '" class="' + (k === kind ? 'on' : '') + '">' + SG_KIND[k][0] + ' ' + SG_KIND[k][1] + '</button>').join('') + '</div>' +
      '<input id="sgTitle" maxlength="120" placeholder="Your idea, in a few words" />' +
      '<input id="sgAlt" maxlength="80" placeholder="Free alternative to which plugin? (optional)" />' +
      '<textarea id="sgDetail" maxlength="600" rows="2" placeholder="Anything else? (optional)"></textarea>' +
      '<button class="action-btn primary" id="sgSend">Send idea</button></div>'
    : '<div class="sg-form"><div class="fx-note">Sign in to send an idea and vote.</div></div>';
  const row = s => '<div class="sg-row" data-id="' + s.id + '">' +
    '<button class="sg-vote' + (s.mine ? ' mine' : '') + '" data-sgv="' + s.id + '" title="' + (s.mine ? 'Take your +1 back' : 'Want this too') + '"><b>' + s.votes + '</b><span>+1</span></button>' +
    '<div class="sg-body"><div class="sg-top"><span class="sg-k">' + SG_KIND[s.kind][0] + ' ' + SG_KIND[s.kind][1] + '</span>' + (s.status !== 'new' ? '<span class="sg-st sg-' + s.status + '">' + SG_STATUS[s.status] + '</span>' : '') + (s.by_me ? '<span class="sg-me">Yours</span>' : '') + '</div>' +
    '<b>' + esc(s.title) + '</b>' + (s.alternative_to ? '<small>Free alternative to ' + esc(s.alternative_to) + '</small>' : '') + (s.detail ? '<p>' + esc(s.detail) + '</p>' : '') +
    (admin ? '<div class="sg-admin">' + Object.keys(SG_STATUS).map(k => '<button data-sgs="' + k + '" class="' + (s.status === k ? 'on' : '') + '">' + SG_STATUS[k] + '</button>').join('') + '</div>' : '') +
    '</div></div>';
  box.innerHTML = form + '<div class="sg-list">' + (list.length ? list.map(row).join('') : '<div class="fx-note">No ideas yet. Be the first.</div>') + '</div>';
  box.querySelectorAll('[data-sgk]').forEach(b => b.onclick = () => { kind = b.dataset.sgk; box.querySelectorAll('[data-sgk]').forEach(x => x.classList.toggle('on', x === b)); });
  const send = box.querySelector('#sgSend');
  if (send) send.onclick = async () => {
    const title = box.querySelector('#sgTitle').value.trim();
    if (title.length < 3) { toast('Write your idea first'); return; }
    send.disabled = true;
    const { error } = await db.from('fm_studio_suggestions').insert({ kind, title, alternative_to: box.querySelector('#sgAlt').value.trim() || null, detail: box.querySelector('#sgDetail').value.trim() || null });
    send.disabled = false;
    if (error) { toast(/five a day/.test(error.message) ? 'That is five ideas today. Send more tomorrow.' : 'Your idea did not send. Try again.'); return; }
    toast('Idea sent. Thank you!'); renderSuggest(box, db, access, opts, admin);
  };
  box.querySelectorAll('[data-sgv]').forEach(b => b.onclick = async () => {
    if (!access.signed_in) { if (opts.onSignIn) opts.onSignIn(); return; }
    const s = list.find(x => x.id === b.dataset.sgv);
    const q = s.mine ? db.from('fm_studio_suggestion_votes').delete().eq('suggestion_id', s.id).eq('user_id', access.user_id) : db.from('fm_studio_suggestion_votes').insert({ suggestion_id: s.id });
    const { error } = await q; if (error) { toast('That did not go through'); return; }
    renderSuggest(box, db, access, opts, admin);
  });
  if (admin) box.querySelectorAll('[data-sgs]').forEach(b => b.onclick = async () => {
    const id = b.closest('.sg-row').dataset.id;
    const { error } = await db.from('fm_studio_suggestions').update({ status: b.dataset.sgs }).eq('id', id);
    toast(error ? 'Not saved' : 'Saved'); if (!error) renderSuggest(box, db, access, opts, admin);
  });
}
