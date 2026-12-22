/**
 * netlify/functions/creator-idea-variations-background.js
 *
 * Admin only, background (writing 5 scripts takes longer than a normal
 * function may run). Takes what Steve says in his example video (transcribed
 * in his browser) plus a few still frames, asks Claude for script variations
 * the media team can film in their own style, and saves them on the idea:
 * creator_ideas.variations, with gen_status 'ready' or 'failed'. The admin
 * page watches the row.
 *
 * POST { idea_id, transcript, frames: [base64 jpeg], title?, notes?, count? }
 */
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const MODEL = 'claude-sonnet-4-6';

async function isAdmin(event) {
  const token = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const { data } = await supabase.auth.getUser(token);
  if (!data || !data.user) return false;
  const { data: a } = await supabase.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return !!a;
}

const SYSTEM = `You write short-form video scripts (TikTok, YouTube Shorts, Reels) for Feelz Machine, a South African music platform, and FM Studio, its free browser music studio.
You are given what the creator said in a video that worked, and a few frames from it.
Write variations other creators can film in their own voice and style. Keep what made the original work (the hook, the pacing, the payoff) but change the words, the angle and the setting so no two videos look copied.
Rules: plain, spoken English; short sentences; every script fits in 15 to 45 seconds; the first line is the hook and must work in under 2 seconds; never use em dashes; never invent features or prices that are not in the original; mention Feelz Machine or FM Studio the way the original does; end with a simple call to action.
Answer with JSON only, no prose, in exactly this shape:
{"title": "...", "hook": "the original hook", "summary": "one line on why the original works",
 "variations": [{"style": "e.g. Talk to camera | Skit | Screen record | Faceless text-on-screen | Reaction | Day in the life", "hook": "...", "script": "the words to say, line by line", "shots": ["shot 1", "shot 2"], "caption": "post caption with 3 to 5 hashtags"}]}`;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return;
  if (!(await isAdmin(event))) return;
  let body = {}; try { body = JSON.parse(event.body || '{}'); } catch (e) {}
  const ideaId = body.idea_id; if (!ideaId) return;
  const fail = async (msg) => { await supabase.from('creator_ideas').update({ gen_status: 'failed', gen_error: String(msg).slice(0, 300) }).eq('id', ideaId); };
  if (!process.env.ANTHROPIC_API_KEY) return fail('ANTHROPIC_API_KEY is not set in Netlify');
  const transcript = String(body.transcript || '').slice(0, 8000).trim();
  const frames = (Array.isArray(body.frames) ? body.frames : []).slice(0, 4).filter(f => typeof f === 'string' && f.length < 400000);
  const count = Math.max(3, Math.min(8, Number(body.count) || 5));
  if (!transcript && !frames.length) return fail('Add the video first');

  const content = [];
  frames.forEach(f => content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.replace(/^data:image\/\w+;base64,/, '') } }));
  content.push({ type: 'text', text:
    (body.title ? 'Working title: ' + String(body.title).slice(0, 120) + '\n' : '') +
    (body.notes ? 'Notes from Steve: ' + String(body.notes).slice(0, 1000) + '\n' : '') +
    'What is said in the original video:\n"""\n' + (transcript || '(no speech, music only)') + '\n"""\n' +
    'Write ' + count + ' variations, each in a different style.' });

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, system: SYSTEM, messages: [{ role: 'user', content }] }),
    });
    const j = await res.json();
    if (!res.ok) return fail((j.error && j.error.message) || 'The AI did not answer');
    const text = (j.content || []).map(c => c.text || '').join('');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return fail('The AI answer could not be read. Try again.');
    const out = JSON.parse(m[0]);
    out.variations = (out.variations || []).slice(0, count).map(v => ({
      style: String(v.style || '').slice(0, 60), hook: String(v.hook || '').slice(0, 300),
      script: String(v.script || '').slice(0, 2000), shots: (v.shots || []).slice(0, 10).map(s => String(s).slice(0, 200)),
      caption: String(v.caption || '').slice(0, 400),
    }));
    const patch = { variations: out.variations, gen_status: 'ready', gen_error: null };
    if (out.hook) patch.hook = String(out.hook).slice(0, 300);
    if (out.summary) patch.tips = String(out.summary).slice(0, 1000);
    await supabase.from('creator_ideas').update(patch).eq('id', ideaId);
  } catch (e) {
    console.error('[creator-idea-variations]', e);
    await fail(e.message);
  }
};
