/* FM Studio build tracker. Used inside the DAW (Builds) and on roadmap.html.
   Needs a Supabase client; admins can update status, hours, cost and prompts in place. */
'use strict';

const RUNSHEET = [
  { from: 0, to: 15, title: 'Open', color: '#64748B', ai: false, text: 'Recap the last drop, read the vote, name today\'s target on screen.' },
  { from: 15, to: 45, title: 'Spec with chat', color: '#00E5FF', ai: false, text: 'Write the drop spec together: knobs, ranges, the sound it should make, presets.' },
  { from: 45, to: 60, title: 'Prompt 1: DSP core', color: '#8AA82C', ai: true, text: 'One complete request with the full spec. Never drip-feed: one big ask costs less than ten small ones.' },
  { from: 60, to: 105, title: 'Tune by ear', color: '#3B82F6', ai: false, text: 'Adjust ranges and curves by hand in the drop file. Chat listens and votes on settings.' },
  { from: 105, to: 120, title: 'Break', color: '#334155', ai: false, text: 'Beat challenge for chat with the drop in progress.' },
  { from: 120, to: 135, title: 'Prompt 2: face and presets', color: '#8AA82C', ai: true, text: 'Batch every change found while tuning into one request.' },
  { from: 135, to: 195, title: 'Make a beat with it', color: '#A855F7', ai: false, text: 'Use the drop in a real track. Chat tests it in their own browsers and reports bugs.' },
  { from: 195, to: 210, title: 'Prompt 3: bug sweep', color: '#8AA82C', ai: true, text: 'Every bug from chat in one message. This is the last AI prompt of the stream.' },
  { from: 210, to: 255, title: 'Ship', color: '#FF9F0A', ai: false, text: 'Add the drop to the manifest, push, and it is live for everyone. Chat installs it.' },
  { from: 255, to: 285, title: 'Community chains', color: '#00E5FF', ai: false, text: 'Build and share chains that use the new drop.' },
  { from: 285, to: 300, title: 'Wrap', color: '#64748B', ai: false, text: 'Log hours, cost and prompts on this tracker. Open the vote for the next drop.' }
];
const RUNSHEET_RULES = [
  'Three AI prompts per stream, each one batched. Two spare for emergencies only.',
  'Spec before prompting, tune by hand after. The thinking happens on stream, not in the prompt.',
  'A drop is one file in stream-drops. The core never changes during a stream.',
  'Log hours, cost and prompts at the end of every stream, so the budget proof stays honest.'
];

const STATUS_LABEL = { planned: 'Planned', next: 'Next up', building: 'Building', testing: 'Testing', shipped: 'Shipped' };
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
  const monthly = data.budget.reduce((a, b) => a + (Number(b.zar_month) || 0), 0);
  const next = drops.find(b => b.status === 'next') || drops.find(b => b.status === 'building');
  const admin = !!access.is_admin;

  const card = b => {
    const votable = b.kind === 'drop' && (b.status === 'planned' || b.status === 'next');
    return '<div class="bt-card ' + b.status + '" data-id="' + esc(b.id) + '">' +
      '<img class="bt-thumb" src="' + trackerThumb(b.id) + '" alt="" loading="lazy" />' +
      '<div class="bt-body">' +
        '<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;"><span class="bt-title">' + esc(b.title) + '</span><span class="bt-chip ' + b.status + '">' + STATUS_LABEL[b.status] + '</span></div>' +
        '<div class="bt-sum">' + esc(b.summary || '') + '</div>' +
        (b.inspired_by ? '<div class="bt-insp">' + esc(b.inspired_by) + '</div>' : '') +
        '<div class="bt-meta"><span>' + (b.session_no ? 'Stream ' + b.session_no : b.session_no === 0 ? 'Groundwork' : '') + '</span><span>' +
          (b.hours ? b.hours + ' h' : '') + (b.cost_zar ? ' &bull; ' + fmtR(b.cost_zar) : '') + (b.ai_prompts ? ' &bull; ' + b.ai_prompts + ' prompts' : '') + '</span></div>' +
        (votable ? '<div class="bt-vote"><button data-vote="' + esc(b.id) + '" class="' + (data.myVote === b.id ? 'mine' : '') + '">' + (data.myVote === b.id ? 'Your vote' : 'Vote next') + '</button><span class="fx-note">' + (data.counts[b.id] || 0) + ' votes</span></div>' : '') +
        (admin ? '<div class="bt-admin">' +
          '<select data-f="status">' + Object.keys(STATUS_LABEL).map(s => '<option value="' + s + '"' + (s === b.status ? ' selected' : '') + '>' + STATUS_LABEL[s] + '</option>').join('') + '</select>' +
          '<input data-f="session_no" type="number" placeholder="Stream" value="' + (b.session_no == null ? '' : b.session_no) + '" />' +
          '<input data-f="hours" type="number" step="0.25" placeholder="Hours" value="' + (b.hours == null ? '' : b.hours) + '" />' +
          '<input data-f="cost_zar" type="number" step="1" placeholder="Cost R" value="' + (b.cost_zar == null ? '' : b.cost_zar) + '" />' +
          '<input data-f="ai_prompts" type="number" step="1" placeholder="AI prompts" value="' + (b.ai_prompts == null ? '' : b.ai_prompts) + '" />' +
          '</div>' : '') +
      '</div></div>';
  };

  const total = 300;
  const runsheet = '<div class="rs-track">' + RUNSHEET.map(s => '<div class="rs-block' + (s.ai ? ' ai' : '') + '" style="flex:' + (s.to - s.from) + ';background:' + s.color + '" title="' + esc(s.title) + '">' + ((s.to - s.from) >= 30 ? esc(s.title) : '') + '</div>').join('') + '</div>' +
    '<div class="rs-list">' + RUNSHEET.map(s => '<div class="rs-item"><span class="rs-dot" style="background:' + s.color + '"></span><div><b>' + Math.floor(s.from / 60) + ':' + String(s.from % 60).padStart(2, '0') + ' to ' + Math.floor(s.to / 60) + ':' + String(s.to % 60).padStart(2, '0') + '</b> ' + esc(s.title) + (s.ai ? ' <span class="pro-tag" style="background:var(--fm-lime);color:#0E1115">AI</span>' : '') + '<br />' + esc(s.text) + '</div></div>').join('') + '</div>' +
    '<div class="rs-list">' + RUNSHEET_RULES.map(r => '<div class="rs-item"><span class="rs-dot" style="background:var(--fm-lime)"></span><div>' + esc(r) + '</div></div>').join('') + '</div>';

  const budgetRows = data.budget.map((b, i) => '<div class="budget-row"><span>' + esc(b.label) + '</span>' + (admin ? '<input type="number" data-budget="' + i + '" value="' + (b.zar_month == null ? '' : b.zar_month) + '" placeholder="R per month" />' : '<b>' + (b.zar_month == null ? 'to be added' : fmtR(b.zar_month) + ' / month') + '</b>') + '</div>').join('');

  container.innerHTML = '<div class="bt-wrap">' +
    '<div class="bt-stats">' +
      '<div class="bt-stat"><b>' + drops.filter(b => b.status === 'shipped').length + '/' + drops.length + '</b><span>Plugin drops shipped</span></div>' +
      '<div class="bt-stat"><b>' + core.filter(b => b.status === 'shipped').length + '/' + core.length + '</b><span>Core features shipped</span></div>' +
      '<div class="bt-stat"><b>' + (hours ? hours.toFixed(hours % 1 ? 1 : 0) : 0) + ' h</b><span>Hours on stream</span></div>' +
      '<div class="bt-stat"><b>' + fmtR(cost) + '</b><span>Spent on builds so far</span></div>' +
      '<div class="bt-stat"><b>' + (monthly ? fmtR(monthly) : 'R0') + '</b><span>Monthly running stack</span></div>' +
      '<div class="bt-stat"><b>' + prompts + '</b><span>AI prompts used</span></div>' +
    '</div>' +
    (next ? '<div class="bt-h"><span>Next stream</span></div><div class="bt-grid" style="grid-template-columns:minmax(210px,320px)">' + card(next) + '</div>' : '') +
    '<div class="bt-h"><span>The 5-hour stream plan</span><span class="fx-note">3 AI prompts per stream, each one batched</span></div>' + runsheet +
    '<div class="bt-h"><span>Plugin drops</span><span class="fx-note">Vote for the next drop' + (access.signed_in ? '' : ' after signing in') + '</span></div>' +
    '<div class="bt-grid">' + drops.map(card).join('') + '</div>' +
    '<div class="bt-h"><span>Core features</span></div><div class="bt-grid">' + core.map(card).join('') + '</div>' +
    '<div class="bt-h"><span>The budget</span><span class="fx-note">What it costs to run all of this each month</span></div><div class="budget-list">' + budgetRows + '</div>' +
    (admin ? '<button class="action-btn" id="saveBudgetBtn" style="align-self:flex-start;">Save budget</button>' : '') +
  '</div>';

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
    const sb = container.querySelector('#saveBudgetBtn');
    if (sb) sb.addEventListener('click', async () => {
      const next = data.budget.map((b, i) => { const inp = container.querySelector('[data-budget="' + i + '"]'); return { label: b.label, zar_month: inp && inp.value !== '' ? Number(inp.value) : null }; });
      const { error } = await db.rpc('fm_studio_set_budget', { p_budget: next });
      (opts.toast || (() => {}))(error ? 'Not saved: ' + error.message : 'Budget saved');
      if (!error) renderTracker(container, opts);
    });
  }
}
