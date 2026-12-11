/**
 * netlify/functions/platform-stories.js
 *
 * Keeps the Stories rail from looking abandoned.
 *
 * THE PROBLEM THIS SOLVES
 *
 * The rail at the top of Browse shows whatever artist stories are live. Most
 * nights that is one, sometimes none. A row with a single bubble in it reads
 * as a broken feature rather than a quiet one, and it is the first thing on
 * the page.
 *
 * The platform already has its own artist account for exactly this. Migration
 * 191 creates it (slug 'feelz-machine'), platform_story_artist_id() looks it
 * up, and StoriesRail already pins its stories to the front. Everything was
 * built except the thing that posts.
 *
 * WHAT IT POSTS
 *
 * Nothing invented. Three cards, each one a fact read out of the database
 * that night, and each one skipped entirely when there is no fact to state:
 *
 *   new-this-week   how many songs went up in the last seven days
 *   riser           the track with the most listens this week
 *   featured        somebody currently on the Featured board
 *
 * A card with no data behind it is not posted. An empty rail is better than a
 * rail telling people about nothing.
 *
 * WHY SVG
 *
 * A story needs a media_url, so a platform story needs a real image file. The
 * alternative was adding a canvas or image library to the build to draw three
 * boxes of text. An SVG is text, it is written here with no dependency at all,
 * it is uploaded as image/svg+xml, and StoriesRail renders media_type 'image'
 * in a plain <img>, which displays SVG. Nothing in the app needed changing.
 *
 * IT STEPS BACK WHEN THE ARTISTS SHOW UP
 *
 * It only posts when fewer than TOP_UP_AT artists have a live story, and it
 * tops up to that number rather than filling the rail. On a night when four
 * artists post, this does nothing at all, which is the point. The platform
 * talking over its own artists is worse than a short rail.
 *
 * YOU CANNOT RUN THIS BY HAND OVER HTTP.
 *
 * This said "Manual run: POST to /.netlify/functions/platform-stories" and that is
 * not true. Netlify reserves a SCHEDULED function for its own scheduler: a
 * direct POST comes back 403 with an empty body, which reads exactly like an
 * auth failure and is not one. Verified against production on 11 December,
 * where the unscheduled tiktok-resolve answered the same kind of request with
 * a 200 and this one did not.
 *
 * To run it on demand, either take its schedule out of netlify.toml and
 * deploy, or invoke it locally with the Netlify CLI. The dryRun flag below
 * still works on both of those paths and still writes nothing.
 *
 * Required env vars:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */

const { createClient } = require('@supabase/supabase-js');
const { recordRun } = require('../lib/jobRun');

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const JOB = 'platform-stories';

// Top up to three bubbles. Enough that the rail reads as a row rather than a
// stray circle, few enough that the platform is never most of it.
const TOP_UP_AT  = 3;
const WINDOW_DAYS = 7;
const STORY_HOURS = 24;
const BUCKET = 'stories';

// Steve's palette: black, dark purple, blue, red, chrome. No brown.
const CARDS = {
  'new-this-week': { tint: '#8B5CF6', kicker: 'This week' },
  riser:           { tint: '#3B82F6', kicker: 'Moving fast' },
  // Red, not the amber the Featured board uses elsewhere. Amber at 38% over
  // black renders brown, and brown is off the palette.
  featured:        { tint: '#DC2626', kicker: 'On the Featured board' },
  // Indigo, so it does not read as either the purple weekly card or the red
  // featured one. A competition deadline is its own kind of news.
  sessions:        { tint: '#6366F1', kicker: 'Sessions' },
};

// ── drawing ──────────────────────────────────────────────────────────────────

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * Wrap on words, by character count rather than by measuring text, because
 * there is no text measurement available here and a monospace estimate is
 * close enough for three lines at this size. A single word longer than the
 * limit is left alone rather than broken: a track title cut in half mid-word
 * looks like a bug, a slightly wide one does not.
 */
function wrap(text, perLine, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length > perLine && line) { lines.push(line); line = w; }
    else { line = next; }
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (!lines.length) return [''];
  // If anything was dropped, say so with an ellipsis rather than ending the
  // sentence somewhere arbitrary.
  const used = lines.join(' ').length;
  if (used < String(text || '').trim().length) {
    lines[lines.length - 1] = lines[lines.length - 1].replace(/[\s,.;:]+$/, '') + '...';
  }
  return lines;
}

function card({ kicker, headline, sub, tint }) {
  const lines = wrap(headline, 18, 4);
  const startY = 980 - ((lines.length - 1) * 58);
  const body = lines
    .map((l, i) => `<text x="90" y="${startY + i * 116}" class="h">${esc(l)}</text>`)
    .join('\n    ');

  // No external font. A system stack renders on every device that opens this,
  // and a webfont would need a second request from inside an <img>, where it
  // would not be made.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0" stop-color="${tint}" stop-opacity="0.38"/>
      <stop offset="0.55" stop-color="${tint}" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0"/>
    </linearGradient>
    <style>
      .k { font: 600 38px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           fill: ${tint}; letter-spacing: 6px; text-transform: uppercase; }
      .h { font: 800 104px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           fill: #ffffff; }
      .s { font: 500 42px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           fill: rgba(255,255,255,0.55); }
      .w { font: 600 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           fill: rgba(255,255,255,0.3); letter-spacing: 3px; }
    </style>
  </defs>
  <rect width="1080" height="1920" fill="#000000"/>
  <rect width="1080" height="1920" fill="url(#bg)"/>
  <rect x="90" y="300" width="96" height="8" rx="4" fill="${tint}"/>
  <text x="90" y="420" class="k">${esc(kicker)}</text>
  ${body}
  ${sub ? `<text x="90" y="${startY + lines.length * 116 + 36}" class="s">${esc(sub)}</text>` : ''}
  <text x="90" y="1790" class="w">FEELZ MACHINE</text>
</svg>`;
}

// "15 December", not an ISO string. en-GB because that is the audience.
function readableDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}

// ── what there is to say tonight ─────────────────────────────────────────────

async function gather(since) {
  const out = [];

  // 0. SESSIONS, AND IT LEADS WHEN THERE IS ONE.
  //
  // A deadline is the only card here that stops being true at a known moment,
  // so it is unshifted to the front below rather than competing with "14 new
  // songs" for a slot. Both windows are read off the competition row, so
  // moving a date in the admin panel moves what this says without a deploy.
  //
  // Nothing is said between the phases, or after voting closes. A card
  // telling people to vote in a competition that finished is worse than no
  // card.
  const now = Date.now();
  const { data: comps, error: compErr } = await supabase
    .from('competitions')
    .select('id, title, entries_open_at, entries_close_at, voting_open_at, voting_close_at')
    .eq('is_school_sessions', true)
    .order('created_at', { ascending: false })
    .limit(5);
  if (compErr) console.error('[platform-stories] competitions:', compErr.code, compErr.message);
  else for (const c of comps || []) {
    const within = (a, b) => a && b && Date.parse(a) <= now && now < Date.parse(b);
    if (within(c.voting_open_at, c.voting_close_at)) {
      const when = readableDate(c.voting_close_at);
      out.unshift({
        kind: 'sessions',
        headline: 'Voting is open',
        sub: `Watch the covers and pick your favourite${when ? `. Closes ${when}` : ''}.`,
        trackId: null,
      });
      break;
    }
    if (within(c.entries_open_at, c.entries_close_at)) {
      const when = readableDate(c.entries_close_at);
      out.unshift({
        kind: 'sessions',
        headline: 'Sessions is open for entries',
        sub: `Record your version and enter${when ? `. Closes ${when}` : ''}.`,
        trackId: null,
      });
      break;
    }
  }

  // 1. How much went up this week. Plain count, no embellishment.
  const { count: newCount, error: newErr } = await supabase
    .from('tracks')
    .select('id', { count: 'exact', head: true })
    .eq('is_published', true)
    .gte('created_at', since);
  if (newErr) console.error('[platform-stories] new count:', newErr.code, newErr.message);
  else if ((newCount || 0) > 0) {
    out.push({
      kind: 'new-this-week',
      headline: newCount === 1 ? '1 new song went up this week' : `${newCount} new songs went up this week`,
      sub: 'Have a listen in Browse.',
      trackId: null,
    });
  }

  // 2. The biggest riser. Counted from streams in the window rather than from
  //    stream_count, which is all time and would name the same track forever.
  const { data: recent, error: strErr } = await supabase
    .from('streams')
    .select('track_id')
    .gte('created_at', since)
    .limit(5000);
  if (strErr) console.error('[platform-stories] streams:', strErr.code, strErr.message);
  else if (recent && recent.length) {
    const tally = new Map();
    for (const row of recent) {
      if (!row.track_id) continue;
      tally.set(row.track_id, (tally.get(row.track_id) || 0) + 1);
    }
    const [topId, plays] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0] || [];
    if (topId && plays > 0) {
      const { data: t } = await supabase
        .from('tracks')
        .select('id, title, is_published, is_competition_entry, competition_id, artists!tracks_artist_id_fkey(artist_name)')
        .eq('id', topId)
        .maybeSingle();
      // A competition entry cannot be drawn anywhere else in the app, so the
      // platform must not point at one either. Same rule as migration 261.
      const usable = t && t.is_published === true
        && t.is_competition_entry !== true && !t.competition_id;
      if (usable) {
        out.push({
          kind: 'riser',
          headline: t.title,
          sub: `${t.artists?.artist_name || 'An artist'}, ${plays} ${plays === 1 ? 'listen' : 'listens'} this week`,
          trackId: t.id,
        });
      }
    }
  }

  // 3. Somebody on the Featured board. Newest placement, so it changes as the
  //    board rotates rather than naming whoever sorts first alphabetically.
  const { data: feat, error: featErr } = await supabase
    .from('tracks')
    .select('id, title, featured_reason, featured_at, artists!tracks_artist_id_fkey(artist_name)')
    .eq('featured', true)
    .eq('is_published', true)
    .order('featured_at', { ascending: false })
    .limit(1);
  if (featErr) console.error('[platform-stories] featured:', featErr.code, featErr.message);
  else if (feat && feat.length) {
    const f = feat[0];
    // The reason carries its tier in brackets for the admin board. A person
    // reading a story should not see "[2]".
    const reason = String(f.featured_reason || '').replace(/^\[\d\]\s*/, '');
    out.push({
      kind: 'featured',
      headline: f.title,
      sub: `${f.artists?.artist_name || 'An artist'}${reason ? `, ${reason.toLowerCase()}` : ''}`,
      trackId: f.id,
    });
  }

  return out;
}

// ── the run ──────────────────────────────────────────────────────────────────

exports.handler = async (event) => {
  const started = Date.now();
  let dryRun = false;
  if (event?.httpMethod === 'POST') {
    try { dryRun = !!JSON.parse(event.body || '{}').dryRun; } catch { /* ignore */ }
  }

  try {
    const nowIso = new Date().toISOString();
    const since  = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
    const day    = nowIso.slice(0, 10);

    // Looked up, never hardcoded. Null means migration 191 has not run, and
    // the honest response to that is to do nothing rather than to invent an
    // artist row.
    const { data: platformId, error: pidErr } = await supabase.rpc('platform_story_artist_id');
    if (pidErr || !platformId) {
      const why = pidErr ? `${pidErr.code} ${pidErr.message}` : 'no platform artist row';
      console.warn('[platform-stories] no platform artist:', why);
      if (!dryRun) await recordRun(JOB, { ok: true, items: 0, detail: { skipped: why }, startedAt: started });
      return { statusCode: 200, body: JSON.stringify({ posted: 0, skipped: why }) };
    }

    // How many ARTISTS have a live story right now. Artists, not stories: one
    // person posting six times is still one bubble on the rail, and the rail
    // is what this is measuring.
    const { data: live, error: liveErr } = await supabase
      .from('artist_stories')
      .select('artist_id, media_url, expires_at, publish_at')
      .gt('expires_at', nowIso)
      .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
      .limit(500);
    if (liveErr) throw new Error(`live stories: ${liveErr.code} ${liveErr.message}`);

    const others = new Set(
      (live || []).filter(s => s.artist_id && s.artist_id !== platformId).map(s => s.artist_id)
    );
    // Which of tonight's cards are already up, so a re-run or a manual poke
    // does not stack duplicates. The day and the kind are in the file name,
    // which means no schema change was needed to make this idempotent.
    const alreadyUp = new Set(
      (live || [])
        .filter(s => s.artist_id === platformId)
        .map(s => {
          const m = String(s.media_url || '').match(/\/(\d{4}-\d{2}-\d{2})-([a-z-]+)\.svg/);
          return m && m[1] === day ? m[2] : null;
        })
        .filter(Boolean)
    );

    const want = Math.max(TOP_UP_AT - others.size, 0);
    if (want === 0) {
      const msg = `${others.size} artists already have a live story, nothing needed`;
      console.log(`[platform-stories] ${msg}`);
      if (!dryRun) await recordRun(JOB, { ok: true, items: 0, detail: { artistsLive: others.size }, startedAt: started });
      return { statusCode: 200, body: JSON.stringify({ posted: 0, artistsLive: others.size }) };
    }

    const candidates = (await gather(since)).filter(c => !alreadyUp.has(c.kind)).slice(0, want);
    if (!candidates.length) {
      const msg = 'nothing true to say tonight';
      console.log(`[platform-stories] ${msg}`);
      if (!dryRun) await recordRun(JOB, { ok: true, items: 0, detail: { artistsLive: others.size }, startedAt: started });
      return { statusCode: 200, body: JSON.stringify({ posted: 0, reason: msg }) };
    }

    const posted = [];
    for (const c of candidates) {
      const conf = CARDS[c.kind];
      const svg  = card({ kicker: conf.kicker, headline: c.headline, sub: c.sub, tint: conf.tint });
      const path = `platform/${day}-${c.kind}.svg`;

      if (dryRun) { posted.push({ ...c, path, bytes: svg.length }); continue; }

      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, Buffer.from(svg, 'utf8'), {
        contentType: 'image/svg+xml',
        upsert: true,
        cacheControl: '86400',
      });
      if (upErr) { console.error('[platform-stories] upload failed:', c.kind, upErr.message); continue; }

      const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(path);

      const { error: insErr } = await supabase.from('artist_stories').insert({
        artist_id:       platformId,
        media_url:       publicUrl,
        media_type:      'image',
        caption:         c.sub ? `${c.headline} - ${c.sub}` : c.headline,
        tagged_track_id: c.trackId || null,
        expires_at:      new Date(Date.now() + STORY_HOURS * 3600000).toISOString(),
      });
      if (insErr) { console.error('[platform-stories] insert refused:', c.kind, insErr.code, insErr.message); continue; }

      posted.push({ ...c, path });
    }

    console.log(`[platform-stories]${dryRun ? ' DRY RUN' : ''} ${others.size} artists live, posted ${posted.length}: ${posted.map(p => p.kind).join(', ') || 'none'}`);
    if (!dryRun) {
      await recordRun(JOB, {
        ok: true,
        items: posted.length,
        detail: { artistsLive: others.size, kinds: posted.map(p => p.kind) },
        startedAt: started,
      });
    }

    return { statusCode: 200, body: JSON.stringify({ dryRun, artistsLive: others.size, posted: posted.length, kinds: posted.map(p => p.kind) }) };
  } catch (err) {
    console.error('[platform-stories] unexpected', err);
    if (!dryRun) await recordRun(JOB, { ok: false, error: err.message || String(err), startedAt: started });
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) };
  }
};

// Exported for the render check in the comment at the top of this file and for
// anything that wants to draw a card without posting it.
exports._card = card;
exports._wrap = wrap;
