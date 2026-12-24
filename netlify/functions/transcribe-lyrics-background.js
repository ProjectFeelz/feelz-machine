/**
 * netlify/functions/transcribe-lyrics-background.js
 *
 * THE MACHINE WRITES THE FIRST DRAFT OF THE LYRICS.
 *
 * The artist presses one button on their own song. This listens to the audio
 * and writes enhanced LRC into tracks.lyrics, which the player already reads.
 * The artist then fixes the words it got wrong. It will get some wrong: a sung
 * voice inside a full mix is a much harder listen than a podcast. The hundred
 * timestamps are the part worth having, and they survive a few wrong words.
 *
 * A background function, not a normal one. A normal Netlify function has 26
 * seconds; transcription of a four minute song takes longer than that on a bad
 * day. Background functions get up to 15 minutes and return 202 at once, so the
 * app polls tracks.lyrics_status instead of waiting on the response. Same shape
 * convert-to-mp4-background.js uses.
 *
 * The audio is never downloaded here. The track already sits in the
 * feelz-samples bucket, so this signs a short-lived URL and hands the provider
 * the link. Nothing large moves through the function.
 *
 * POST { track_id }   with the caller's Supabase token in Authorization.
 * No useful response body: Netlify answers 202 before this finishes.
 *
 * Needs DEEPGRAM_API_KEY in the Netlify environment.
 */

const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.REACT_APP_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// ── the provider ────────────────────────────────────────────────────────────
// Deepgram, because its free credit is $200 with no card: about 700 hours, or
// twelve thousand songs, which at this platform's size is free for years.
// AssemblyAI is cheaper per hour once that runs out ($0.15 against $0.29), so
// this is kept to one function with one job: audio in, words with times out.
// Swapping provider is this block and nothing else.
//
// Returns { words: [{ word, start, end, confidence }], confidence }
async function transcribe(audioUrl, model) {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error('DEEPGRAM_API_KEY is not set in the Netlify environment');

  // smart_format off: it adds punctuation and capitals meant for speech, which
  // read oddly in a lyric. punctuate off for the same reason.
  // language is named rather than detected. Deepgram's language detection is not
  // offered on every model, and asking for it where it is not supported is a way
  // to get a polite empty answer instead of an error. The music here is sung in
  // English, so say so.
  const q = new URLSearchParams({
    model,
    language: 'en',
    punctuate: 'false',
    smart_format: 'false',
    filler_words: 'false',
  });

  const res = await fetch('https://api.deepgram.com/v1/listen?' + q, {
    method: 'POST',
    headers: { Authorization: 'Token ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: audioUrl }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('Transcription failed (' + res.status + '): ' + text.slice(0, 300));
  }

  const json = await res.json();
  const alt = json?.results?.channels?.[0]?.alternatives?.[0];
  // what it thought it was listening to, kept for when the answer comes back empty:
  // a transcriber that read no audio and one that read audio and heard no words are
  // two very different problems and they look the same from here.
  const heard = {
    seconds: json?.metadata?.duration ?? null,
    channels: json?.metadata?.channels ?? null,
    models: (json?.metadata?.models || []).length,
    transcript: typeof alt?.transcript === 'string' ? alt.transcript.length : null,
  };
  if (!alt) throw new Error('Nothing came back from the transcriber. ' + JSON.stringify(heard));

  const words = (alt.words || []).map(w => ({
    word: String(w.punctuated_word || w.word || '').trim(),
    start: Number(w.start),
    end: Number(w.end),
    confidence: typeof w.confidence === 'number' ? w.confidence : null,
  })).filter(w => w.word && isFinite(w.start) && isFinite(w.end));

  return { words, confidence: typeof alt.confidence === 'number' ? alt.confidence : null, heard };
}

// ── words into lines ────────────────────────────────────────────────────────
// A transcriber returns a river of words. A lyric is lines. The break is made
// on the gap between words, because that is what a sung line actually is: a
// phrase, then a breath. A long gap always breaks; a line that has run on for
// too many words or too many seconds breaks at the next gap worth using.
const GAP_BREAK   = 0.70;   // seconds of silence that always ends a line
const SOFT_GAP    = 0.28;   // a smaller gap, good enough once a line is long
const MAX_WORDS   = 9;
const MAX_SECONDS = 6.0;
// AND A LINE THAT HAS TO END. The two rules above both need a gap to break on, and
// a verse delivered fast has no gaps worth the name: the first draft of GAS came
// back with a line of thirty words because no pause ever reached a quarter of a
// second. Past this, the line ends at the widest gap it can find, and if there is
// no gap at all it ends anyway. A lyric is lines; a paragraph is not a lyric.
const HARD_WORDS   = 14;
const HARD_SECONDS = 9.0;

function toLines(words) {
  const lines = [];
  let cur = [];
  for (let i = 0; i < words.length; i++) {
    cur.push(words[i]);
    const next = words[i + 1];
    if (!next) break;
    const gap  = next.start - words[i].end;
    const span = words[i].end - cur[0].start;
    const longEnough = cur.length >= MAX_WORDS || span >= MAX_SECONDS;
    const tooLong    = cur.length >= HARD_WORDS || span >= HARD_SECONDS;
    if (gap >= GAP_BREAK || (longEnough && gap >= SOFT_GAP)) { lines.push(cur); cur = []; continue; }
    if (tooLong) {
      // break at the widest gap in the back half of the line, so the split lands
      // between phrases rather than in the middle of one
      let at = cur.length - 1, best = -1;
      for (let k = Math.floor(cur.length / 2); k < cur.length - 1; k++) {
        const g = cur[k + 1].start - cur[k].end;
        if (g > best) { best = g; at = k; }
      }
      lines.push(cur.slice(0, at + 1));
      cur = cur.slice(at + 1);
    }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

// HOW MUCH OF THE SONG ACTUALLY HAS WORDS IN IT.
//
// GAS came back at 0.984 confidence with half the song missing: three sections,
// the whole second chorus among them, simply absent. Confidence cannot see that
// — it rates what was heard, not what was not. So the song's running time is cut
// into five second slices and we count how many hold a word, and we measure the
// longest stretch with none. An instrumental intro, a break and an outro are
// normal and will always keep this under 1; a hole in the middle of a verse is
// the thing worth telling an artist about.
const SLICE = 5;
function coverageOf(words, seconds) {
  if (!words.length || !(seconds > 0)) return { coverage: null, gap: null };
  const slices = Math.max(1, Math.ceil(seconds / SLICE));
  const hit = new Uint8Array(slices);
  for (const w of words) {
    const a = Math.max(0, Math.floor(w.start / SLICE)), b = Math.min(slices - 1, Math.floor(w.end / SLICE));
    for (let i = a; i <= b; i++) hit[i] = 1;
  }
  let on = 0; for (const h of hit) on += h;
  // the longest run of silence between the first word and the last, which is
  // where a missing verse shows up (silence before the first word or after the
  // last is an intro and an outro, not a hole)
  let gap = 0;
  for (let i = 1; i < words.length; i++) gap = Math.max(gap, words[i].start - words[i - 1].end);
  return { coverage: +(on / slices).toFixed(3), gap: +gap.toFixed(1) };
}

const stamp = (t) => {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return String(m).padStart(2, '0') + ':' + rest.toFixed(2).padStart(5, '0');
};

// Enhanced LRC: a line timestamp, then a timestamp before each word. The app's
// own parser (src/utils/lyrics.js) reads exactly this and sweeps word by word.
function toLrc(lines) {
  return lines.map(line => {
    const head = '[' + stamp(line[0].start) + ']';
    const body = line.map(w => '<' + stamp(w.start) + '> ' + w.word).join(' ');
    return head + body;
  }).join('\n');
}

// ── the job ─────────────────────────────────────────────────────────────────
// The artist gets a sentence they can act on. The real reason goes in
// lyrics_error, because a missing key, an unreadable file, a provider refusing
// the request and a song that genuinely cannot be heard all look identical from
// outside, and without this every failure is mute.
async function fail(trackId, why) {
  console.error('lyrics draft failed for', trackId, why);
  await supabase.from('tracks')
    .update({ lyrics_status: 'failed', lyrics_confidence: null, lyrics_error: String(why || '').slice(0, 400) })
    .eq('id', trackId);
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Use POST' };

  let trackId = null;
  try {
    const body = JSON.parse(event.body || '{}');
    trackId = body.track_id;
    if (!trackId) return { statusCode: 400, body: 'track_id is required' };

    // WHO IS ASKING, AND WHETHER THEY MAY.
    //
    // The gate is request_lyrics_draft in the database: it checks the caller
    // owns the song, that their plan allows lyrics at all, and that they have
    // not used up the month, and only it can set lyrics_status to 'queued'.
    // The app runs that under the artist's own identity before calling here,
    // which is also how the artist gets a sentence they can read when they are
    // not allowed, since a background function answers 202 and nothing else.
    //
    // So this does not run the gate a second time: it would trip its own
    // 'already being written' check. It verifies the gate was passed, which is
    // the same thing from the other side. Someone calling this function
    // directly with a track they do not own, or one nobody queued, gets
    // nowhere, and nothing is spent.
    const token = (event.headers.authorization || event.headers.Authorization || '')
      .replace(/^Bearer\s+/i, '').trim();
    if (!token) return { statusCode: 401, body: 'Sign in first' };

    const { data: who } = await supabase.auth.getUser(token);
    const userId = who?.user?.id;
    if (!userId) return { statusCode: 401, body: 'Sign in first' };

    const { data: track, error: trackError } = await supabase
      .from('tracks')
      .select('id, title, file_url, lyrics_status, artist_id, artists!inner(user_id)')
      .eq('id', trackId).maybeSingle();
    if (trackError || !track) return { statusCode: 404, body: 'No such song' };

    const owns = track.artists && track.artists.user_id === userId;
    if (!owns) {
      const { data: admin } = await supabase.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
      if (!admin) return { statusCode: 403, body: 'That is not your song' };
    }
    if (track.lyrics_status !== 'queued') {
      return { statusCode: 409, body: 'Nothing is queued for this song' };
    }

    await supabase.from('tracks').update({ lyrics_status: 'running', lyrics_error: null }).eq('id', trackId);

    // the audio, as a link the provider can read for the next ten minutes
    const match = String(track.file_url || '').match(/\/object\/public\/feelz-samples\/(.+)/);
    if (!match) { await fail(trackId, 'file_url is not a feelz-samples path'); return { statusCode: 202, body: '' }; }

    const { data: signed, error: signError } = await supabase
      .storage.from('feelz-samples').createSignedUrl(match[1], 600);
    if (signError || !signed?.signedUrl) { await fail(trackId, 'could not sign the audio URL'); return { statusCode: 202, body: '' }; }

    // A SECOND LISTEN WHEN THE FIRST ONE MISSED TOO MUCH.
    //
    // Nova is quick, cheap and excellent on speech. On GAS it came back at 0.98
    // confidence having heard a third of the song: the drums did not make the
    // words wrong, they made whole passages inaudible to it. Whisper is slower
    // and costs a little more, and it is far better at a voice buried in music,
    // because it was trained on a great deal of it.
    //
    // So: Nova first, because most of the time it is right and it is cheapest.
    // If what comes back covers too little of the song, or has a hole in the
    // middle big enough to be a missing verse, listen again with Whisper and
    // keep whichever heard more. Two passes cost about two cents instead of one,
    // and only on the songs that need it.
    // WHISPER FIRST, MEASURED NOT GUESSED.
    //
    // Nova ran first at the start, because it is cheaper and faster. Three
    // songs in, it has not won once:
    //
    //   GAS                 nova 0.345 coverage  ->  whisper 0.862
    //   Sauce & Dip         nova poor            ->  whisper 0.771
    //   Roses & Butterflies nova poor            ->  whisper 0.938
    //
    // Every one needed the second pass, so Nova was costing a wasted cent and
    // a wasted minute on every single song. This platform is entirely music,
    // which is the case Whisper is good at and Nova is not. So lead with
    // Whisper and keep Nova as the fallback for the rare song Whisper cannot
    // hear. If Nova starts winning, the order should move back.
    const MODELS = ['whisper-large', 'nova-3'];
    let best = null;
    for (const model of MODELS) {
      let attempt;
      try {
        const { words, confidence, heard } = await transcribe(signed.signedUrl, model);
        const { coverage, gap } = coverageOf(words, heard.seconds);
        attempt = { model, words, confidence, heard, coverage, gap };
      } catch (e) {
        console.warn('lyrics draft:', model, 'failed —', e.message);
        if (best) break;           // the first pass already gave us something usable
        if (model === MODELS[MODELS.length - 1]) throw e;
        continue;
      }
      if (!attempt.words.length) { if (!best) { best = attempt; } continue; }
      // keep the one that heard more of the song
      if (!best || !best.words.length || attempt.coverage > best.coverage) best = attempt;
      const goodEnough = attempt.coverage !== null && attempt.coverage >= 0.5 && (attempt.gap === null || attempt.gap < 25);
      if (goodEnough) break;       // no reason to pay for a second listen
    }

    const { words, confidence, heard, coverage, gap, model } = best || {};
    if (!words || !words.length) {
      await fail(trackId, 'no words came back — ' + JSON.stringify(heard || {}));
      return { statusCode: 202, body: '' };
    }

    const lrc = toLrc(toLines(words));

    // The draft goes in, whatever it is, with how well it was heard beside it.
    // A low number means the mix was busy, and the app says so above the editor
    // rather than presenting a mangled draft as finished work. It is not refused:
    // the artist is the one person who knows the right words, and even a poor
    // draft hands them the timings.
    const { error: saveError } = await supabase.from('tracks').update({
      lyrics: lrc,
      lyrics_status: 'done',
      lyrics_source: 'machine:' + model,
      lyrics_confidence: confidence,
      lyrics_coverage: coverage,
      lyrics_gap: gap,
      lyrics_done_at: new Date().toISOString(),   // the month is counted from drafts that arrived
      lyrics_error: null,
    }).eq('id', trackId);

    if (saveError) { await fail(trackId, saveError.message); return { statusCode: 202, body: '' }; }

    console.log('lyrics draft written for', trackId, 'by', model + ':', words.length, 'words, confidence', confidence, 'coverage', coverage, 'biggest gap', gap);
    return { statusCode: 202, body: '' };
  } catch (e) {
    if (trackId) await fail(trackId, e.message);
    return { statusCode: 202, body: '' };
  }
};
