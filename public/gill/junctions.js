/* public/gill/junctions.js: what every junction gets. One rule, used by the game (built into game.js) and the map
   maker (loaded by mapmaker.html), so the two can never disagree.
   legs: one entry per way into the junction, { cls: "street" | "main" | "highway" | "lane" | "gravel" | "driveway",
   through: true when the same road carries on out the other side }.
   Returns { kind: "lights" | "stop" | "none", stops: [indices of the legs that must stop] }.
     - a main road or highway meeting another main road or highway: traffic lights;
     - a side road ending on a road that carries on (a T): a stop sign on the side road; the through road flows;
     - small streets crossing, or every road ending at one spot: a stop sign on every way in;
     - driveways and gravel lanes just join (they're left out). */
window.GILL_JUNCTION = function (legs) {
  const BIG = c => c === "main" || c === "highway";
  const L = legs.map((l, i) => ({ ...l, i })).filter(l => l.cls !== "driveway" && l.cls !== "gravel");
  if (L.length < 3) return { kind: "none", stops: [] };
  const through = L.filter(l => l.through), side = L.filter(l => !l.through), big = L.filter(l => BIG(l.cls)).length;
  if (big >= 2 && (L.length >= 4 || side.some(l => BIG(l.cls)))) return { kind: "lights", stops: [] };
  if (through.length >= 2 && side.length) return { kind: "stop", stops: side.map(l => l.i) };
  return { kind: "stop", stops: L.filter(l => !BIG(l.cls) || big < 2).map(l => l.i) };
};
