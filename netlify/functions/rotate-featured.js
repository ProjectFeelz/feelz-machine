/**
 * netlify/functions/rotate-featured.js
 *
 * Runs nightly (schedule in netlify.toml). Takes down anything whose week on
 * the Featured board is up, then fills the free slots from whoever earned one
 * this week.
 *
 * Deliberately thin. Every rule — what counts as earning a slot, one per
 * artist, locked rows, the board size — lives in rotate_featured_tracks()
 * (migration 128), so it can be read, dry-run and corrected in the SQL editor
 * without a deploy. This file's only job is to call it on a timer and say what
 * happened in the log.
 *
 * YOU CANNOT RUN THIS BY HAND OVER HTTP.
 *
 * This said "Manual run: POST to /.netlify/functions/rotate-featured" and that is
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
 *   SUPABASE_SERVICE_ROLE_KEY   (the RPC is service_role only, on purpose —
 *                                nothing in a browser can feature anything)
 */

const { createClient } = require('@supabase/supabase-js');
const { recordRun } = require('../lib/jobRun');

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Settled with Steve, 24 Sep: 16 slots, a slot lasts a week, earning is
// measured over the last 7 days, and "small" means under 2,000 total streams
// so a big catalogue cannot win the risers category on volume alone.
//
// REVISED 10 DEC, twice, and the second time on real numbers.
//
// First pass said: the platform passed 500 artists, so go to 32 slots. That
// was wrong, because 500 is the number of ARTIST ACCOUNTS. The catalogue is
// 227 published tracks from 122 artists who have actually released anything.
// A 32 slot board is a quarter of them on display at once, and a badge a
// quarter of people hold is not a badge.
//
// The real problem was never the board size. Half the board was being eaten
// by competition entries the app refuses to draw (see migration 261), so 16
// slots were really about 7. Fixing that gives the slots back without
// printing more of them.
//
// So the board stays at 16 and only the TURNOVER changes:
//
//   BOARD_SIZE x (30 / SLOT_DAYS) = placements a month
//     16 slots, 7 days   ->   68    (about 1 artist in 2 per month)
//     16 slots, 4 days   ->  120    (nearly every releasing artist, monthly)
//
// Same 16 names on screen at any moment, a different 16 twice as often. That
// is more artists reached and a board that still means something.
//
// WINDOW_DAYS stays at 7. It is how far back earning is measured, not how
// long a slot lasts, and a 4 day slot judged on 4 days of listening would
// swing on a single good night.
const BOARD_SIZE     = 16;
const SLOT_DAYS      = 4;
const WINDOW_DAYS    = 7;
const SMALL_CEILING  = 2000;

// The name in netlify.toml and in job_expectations, so the schedule, the run
// record and the watchdog all refer to the same thing.
const JOB = 'rotate-featured';

exports.handler = async (event) => {
  const started = Date.now();
  const manual = event?.httpMethod === 'POST';
  let dryRun = false;
  if (manual) {
    try { dryRun = !!JSON.parse(event.body || '{}').dryRun; } catch { /* ignore */ }
  }

  try {
    const { data, error } = await supabase.rpc('rotate_featured_tracks', {
      p_board_size:    BOARD_SIZE,
      p_slot_days:     SLOT_DAYS,
      p_window_days:   WINDOW_DAYS,
      p_small_ceiling: SMALL_CEILING,
      p_dry_run:       dryRun,
    });

    if (error) {
      console.error('[rotate-featured]', error.code, error.message, error.hint || '');
      if (!dryRun) await recordRun(JOB, { ok: false, error: `${error.code} ${error.message}`, startedAt: started });
      return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
    }

    // The RPC returns one row.
    const row = Array.isArray(data) ? data[0] : data;
    console.log(
      `[rotate-featured]${dryRun ? ' DRY RUN' : ''} expired=${row?.expired} added=${row?.added} board=${row?.board}\n${row?.detail || ''}`
    );

    // Slots filled is the number worth watching: a board that stops taking
    // anybody new looks identical in the log to one that is simply full.
    // A dry run deliberately records nothing, because it changed nothing and
    // a dry run that counted would make the board look rotated when it is not.
    if (!dryRun) {
      await recordRun(JOB, {
        ok: true,
        items: Number(row?.added) || 0,
        detail: { expired: row?.expired ?? null, board: row?.board ?? null },
        startedAt: started,
      });
    }

    return { statusCode: 200, body: JSON.stringify({ dryRun, ...row }) };
  } catch (err) {
    console.error('[rotate-featured] unexpected', err);
    if (!dryRun) await recordRun(JOB, { ok: false, error: err.message || String(err), startedAt: started });
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) };
  }
};