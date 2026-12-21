/* FM Studio drop harness. Tests a drop in headless Chrome before it ships.
   Usage (from the repo root, with Playwright and Chrome available):
     node tools/fm-studio/drop-harness.js <repo-root> <drop-id> [out-dir]
   It serves public/ locally with a stand-in Supabase (signed in as an admin),
   loads /studio/?drop=<drop-id>, renders real audio through the drop at every
   preset and at the min, default and max of every param, and reports NaN,
   silence, clipping and clicks. It also screenshots the drop's face. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const [root, dropId, outDir = 'drop-report'] = process.argv.slice(2);
if (!root || !dropId) { console.error('usage: node drop-harness.js <repo-root> <drop-id> [out-dir]'); process.exit(2); }
const pub = path.join(root, 'public');
const types = { '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
fs.mkdirSync(outDir, { recursive: true });
const port = 8000 + Math.floor(Math.random() * 900);
const srv = http.createServer((q, r) => {
  let f = path.join(pub, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep) || f.endsWith('/')) f = path.join(f, 'index.html');
  if (!f.startsWith(pub) || !fs.existsSync(f)) { r.statusCode = 404; return r.end('not found'); }
  r.setHeader('Content-Type', types[path.extname(f)] || 'text/html'); r.end(fs.readFileSync(f));
}).listen(port);
const mock = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');
const admin = { open: true, launched: false, stream_live: true, signed_in: true, is_admin: true, artist_id: 'a1', tier: 'premium', pro: true, singles_used: 0, singles_limit: -1 };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.route('**/run/vendor/supabase-2.45.4/supabase.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.__MOCK=' + JSON.stringify({ access: admin }) + ';' + mock }));
  await page.route('**fonts.g**', r => r.abort());
  await page.goto('http://localhost:' + port + '/studio/?drop=' + encodeURIComponent(dropId));
  await page.waitForTimeout(1500);

  const report = await page.evaluate(async (id) => {
    const def = FMStudio.getPlugin(id) || FMStudio.getInstrument(id);
    if (!def) return { ok: false, problem: 'The drop did not register. Check the id and the console.' };
    const isInst = !!FMStudio.getInstrument(id);
    const sr = 44100, secs = 3;
    async function render(params) {
      const ctx = new OfflineAudioContext(2, sr * secs, sr);
      if (typeof def.load === 'function') await def.load(ctx);
      const inst = def.create(ctx, Object.assign(FMStudio.defaults(def), params));
      if (isInst) {
        inst.output.connect(ctx.destination);
        [[48, 0], [55, 0.5], [60, 1], [64, 1.5], [67, 2]].forEach(([m, t]) => { const v = inst.noteOn(m, 0.8, t); if (v && v.stop) v.stop(t + 0.6); });
      } else {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(110, 0); o.frequency.exponentialRampToValueAtTime(880, secs);
        g.gain.value = 0.4; o.connect(g).connect(inst.input); inst.output.connect(ctx.destination); o.start();
      }
      const buf = await ctx.startRendering();
      if (inst.dispose) inst.dispose();
      const d = buf.getChannelData(0);
      let nan = 0, peak = 0, sum = 0, jump = 0;
      for (let i = 0; i < d.length; i++) {
        const v = d[i]; if (!isFinite(v)) { nan++; continue; }
        const a = Math.abs(v); if (a > peak) peak = a; sum += v * v;
        if (i) { const j = Math.abs(v - d[i - 1]); if (j > jump) jump = j; }
      }
      return { nan, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4), maxJump: +jump.toFixed(3) };
    }
    const runs = [];
    const t0 = performance.now();
    runs.push(Object.assign({ case: 'defaults' }, await render({})));
    for (const p of def.params) for (const [lbl, v] of [['min', p.min], ['max', p.max]]) runs.push(Object.assign({ case: p.key + '=' + lbl }, await render({ [p.key]: v })));
    for (const pr of (def.presets || [])) runs.push(Object.assign({ case: 'preset ' + pr.name }, await render(pr.params)));
    const ms = Math.round(performance.now() - t0);
    const problems = [];
    runs.forEach(r => {
      if (r.nan) problems.push(r.case + ': ' + r.nan + ' NaN samples');
      if (r.peak === 0) problems.push(r.case + ': silent');
      if (r.peak > 1.0) problems.push(r.case + ': clips at ' + r.peak);
      if (r.maxJump > 0.6) problems.push(r.case + ': possible click (jump ' + r.maxJump + ')');
    });
    return { ok: problems.length === 0, kind: isInst ? 'instrument' : 'effect', name: def.name, params: def.params.map(p => p.key), presets: (def.presets || []).map(p => p.name), renders: runs.length, renderMs: ms, problems, runs };
  }, dropId);

  // Face screenshot
  try {
    await page.evaluate((id) => {
      setRackOpen(false);
      if (FMStudio.getInstrument(id)) { const tr = project.tracks.find(t => t.type === 'synth'); tr.instrument = id; tr.instParams = {}; refreshStrip(tr); openFace({ kind: 'inst', trackId: tr.id }); }
      else { const tr = project.tracks[0]; tr.chain = [{ plugin: id, params: {}, enabled: true }]; tr.fx = true; refreshStrip(tr); openFace({ kind: 'fx', trackId: tr.id, index: 0 }); }
    }, dropId);
    await page.waitForTimeout(400);
    await page.locator('#facePanel').screenshot({ path: path.join(outDir, dropId + '-face.png') });
  } catch (e) { errors.push('face: ' + e.message); }

  report.errors = errors;
  fs.writeFileSync(path.join(outDir, dropId + '-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: report.ok && !errors.length, name: report.name, kind: report.kind, renders: report.renders, renderMs: report.renderMs, problems: report.problems, errors }, null, 2));
  await browser.close(); srv.close();
  process.exit(report.ok && !errors.length ? 0 : 1);
})().catch(e => { console.error('HARNESS FAILED', e); process.exit(1); });
