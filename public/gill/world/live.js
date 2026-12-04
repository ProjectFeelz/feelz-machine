/* public/gill/world/live.js: the map as it is right now. The map maker saves every town and the world map to
   Supabase (table gill_maps); this fetches them as the game opens and builds the world from them, so a change saved
   in the map maker reaches every player the next time they open the game. If that can't be reached quickly, the
   world/gauteng.js copy that ships with the game is used. Loaded after world.js and clues.js, before gauteng.js. */
(function () {
  const URL = "https://bycdnwenbjusxpowojdb.supabase.co", KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ5Y2Rud2VuYmp1c3hwb3dvamRiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk1MjIzOTYsImV4cCI6MjA4NTA5ODM5Nn0.ixUISqTydgNOKJn9w_p7po15mG9kE25yL0HbHprRHj4";
  window.GILL_WORLD_ORIG = window.GILL_WORLD; window.GILL_CLUES_ORIG = window.GILL_CLUES;
  const local = !/^https?:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (local || /[?&]world=(classic|file)/.test(location.search)) { window.GILL_WORLD_READY = Promise.resolve(false); return; }
  const timeout = new Promise(r => setTimeout(() => r(null), 4500));
  const load = fetch(URL + "/rest/v1/gill_maps?select=id,map,saved_at&id=neq.fixtures_auto", { headers: { apikey: KEY, Authorization: "Bearer " + KEY } }).then(r => r.ok ? r.json() : null).catch(() => null);
  window.GILL_WORLD_READY = Promise.race([load, timeout]).then(rows => {
    if (!rows || !rows.length || !rows.some(r => r.id === "world")) return false;
    try {
      const maps = {}; let newest = 0;
      for (const r of rows) { maps[r.id] = typeof r.map === "string" ? JSON.parse(r.map) : r.map; newest = Math.max(newest, Date.parse(r.saved_at) || 0); }
      const b = window.GILL_BUILD_WORLD(maps, window.GILL_WORLD_ORIG, window.GILL_CLUES_ORIG);
      window.GILL_GAUTENG = b.G; window.GILL_WORLD = b.world; window.GILL_REAL = {}; window.GILL_CLUES = b.clues; window.GILL_MAP_SAVED = newest;
      return true;
    } catch (e) { console.warn("live map", e); return false; }
  });
})();
