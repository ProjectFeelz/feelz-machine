// tools/gill_talk_record.js
// Writes docs/gill_conversations.md: every conversation the people in G.I.L.L. can have, with who says it and when.
// Run from the repo root after changing CONVOS in the game: node tools/gill_talk_record.js <path to game_talk.js or public/gill/game.js>
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(process.argv[2] || "public/gill/game.js", "utf8");
const grab = name => { const i = src.indexOf("const " + name + " = "); if (i < 0) throw new Error(name + " not found"); let d = 0, j = src.indexOf("=", i) + 1; while (/\s/.test(src[j])) j++; const k0 = j;
  for (; j < src.length; j++) { const ch = src[j]; if (ch === '"' ) { j++; while (src[j] !== '"') { if (src[j] === "\\") j++; j++; } continue; } if ("[{".includes(ch)) d++; else if ("]}".includes(ch)) { d--; if (!d) break; } }
  return eval("(" + src.slice(k0, j + 1) + ")"); };
const CONVOS = grab("CONVOS"), NAMES = grab("TALK_NAMES");
const songs = ["Hold Me Down", "Selina", "Put It On Me", "Free ride", "Where You Dey", "Baddest", "To My Angels", "Not at All", "Can't Copy You", "That Juice", "Thinking of You", "Run"];
const when = w => { if (!w) return "Any time"; const o = [];
  if (w.time) o.push(w.time); if (w.song != null) o.push(Array.isArray(w.song) ? `songs ${songs[w.song[0]]} to ${songs[w.song[1]]}` : `during ${songs[w.song]}`);
  if (w.free) o.push("free roam"); if (w.lit != null) o.push(`${w.lit}+ prayer points lit`); if (w.litMax != null) o.push(`at most ${w.litMax} lit`);
  if (w.broke) o.push("under 20 credits"); if (w.rich) o.push("200+ credits"); if (w.driving) o.push("your car nearby"); if (w.place) o.push(`near "${w.place}"`); return o.join(", "); };
const who = c => c.who.map(r => r === "any" ? "Anyone" : NAMES[r] || r).join(", ");
const groups = {}; for (const c of CONVOS) (groups[c.id.split("-")[0]] = groups[c.id.split("-")[0]] || []).push(c);
let md = `# G.I.L.L. conversations\n\nEvery conversation people in the city can have with Koda: ${CONVOS.length} in all. Walk up to anyone and press ACTION; they pick the one that fits best right now (time of day, place, song, prayer points, money, car), ones you haven't heard first. Each one you have is kept in your save and shown again under Talks on the pause screen.\n\nThe lines live in CONVOS in the game's game_talk.js. This file is made from them by tools/gill_talk_record.js, so run that again after adding or changing any.\n\n`;
for (const [g, list] of Object.entries(groups)) { md += `## ${g}\n\n`; for (const c of list) { md += `### ${c.id}\n\nWho: ${who(c)}. When: ${when(c.when)}.\n\n`; for (const [s, l] of c.lines) md += `- **${s === "k" ? "Koda" : "Them"}:** ${l}\n`; md += "\n"; } }
fs.mkdirSync("docs", { recursive: true }); fs.writeFileSync(path.join("docs", "gill_conversations.md"), md); console.log("wrote docs/gill_conversations.md:", CONVOS.length, "conversations");
