/* public/gill/world/live.js: the map as it is right now. The map maker saves every town and the world map to
   Supabase (table gill_maps); this fetches them as the game opens and builds the world from them, so a change saved
   in the map maker reaches every player the next time they open the game. If that can't be reached quickly, the
   world/gauteng.js copy that ships with the game is used. Loaded after world.js and clues.js, before gauteng.js. */
(function () {
  const SB_URL = "https://bycdnwenbjusxpowojdb.supabase.co", KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ5Y2Rud2VuYmp1c3hwb3dvamRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk1MjIzOTYsImV4cCI6MjA4NTA5ODM5Nn0.ixUISqTydgNOKJn9w_p7po15mG9kE25yL0HbHprRHj4";
  window.GILL_WORLD_ORIG = window.GILL_WORLD; window.GILL_CLUES_ORIG = window.GILL_CLUES;
  const local = !/^https?:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (local || /[?&]world=(classic|file)/.test(location.search)) { window.GILL_WORLD_READY = Promise.resolve(false); return; }
  // The map is fetched and built off the main thread (a worker), so however big the saved maps get, the page never
  // stops answering while it happens. If it takes longer than BUILD_MS, the copy that ships with the game is used.
  const BUILD_MS = 9000;
  const base = new URL(".", document.currentScript ? document.currentScript.src : location.href).href;   // .../gill/world/
  const src = `
    self.window = self;
    onmessage = async (e) => {
      try {
        importScripts(e.data.root + "world.js", e.data.root + "clues.js", e.data.root + "world/build_world.js?v=" + e.data.v);
        const rows = await fetch(e.data.url + "/rest/v1/gill_maps?select=id,map,saved_at&id=neq.fixtures_auto", { headers: { apikey: e.data.key, Authorization: "Bearer " + e.data.key } }).then(r => r.ok ? r.json() : null);
        if (!rows || !rows.length || !rows.some(r => r.id === "world")) { postMessage(null); return; }
        const maps = {}; let newest = 0;
        for (const r of rows) { maps[r.id] = typeof r.map === "string" ? JSON.parse(r.map) : r.map; newest = Math.max(newest, Date.parse(r.saved_at) || 0); }
        const b = self.GILL_BUILD_WORLD(maps, self.GILL_WORLD, self.GILL_CLUES);
        postMessage({ G: b.G, world: b.world, clues: b.clues, newest });
      } catch (err) { postMessage({ error: String(err && err.message || err) }); }
    };`;
  window.GILL_WORLD_READY = new Promise(resolve => {
    let w = null, done = false;
    const finish = v => { if (done) return; done = true; try { w && w.terminate(); } catch (e) { } resolve(v); };
    try {
      w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      w.onmessage = e => {
        const b = e.data;
        if (!b || b.error) { if (b && b.error) console.warn("live map", b.error); finish(false); return; }
        window.GILL_GAUTENG = b.G; window.GILL_WORLD = b.world; window.GILL_REAL = {}; window.GILL_CLUES = b.clues; window.GILL_MAP_SAVED = b.newest;
        finish(true);
      };
      w.onerror = e => { console.warn("live map", e.message); finish(false); };
      w.postMessage({ root: base.replace(/world\/$/, ""), v: 10, url: SB_URL, key: KEY });
    } catch (e) { console.warn("live map", e); finish(false); }
    setTimeout(() => finish(false), BUILD_MS);
  });
})();
