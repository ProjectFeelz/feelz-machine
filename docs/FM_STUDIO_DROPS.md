# FM Studio Drops: the build playbook

Read this at the start of every Music Dev stream chat. It holds everything needed to build, test, ship and log one FM Studio drop without a handover.

## What a drop is

- FM Studio is the free browser DAW at `www.feelzmachine.com/studio/`. Every instrument, plugin and drop in it is free.
- A drop is a free alternative to a plugin producers already love, built live on a Music Dev stream. One drop a week.
- The story of every stream: built with AI, debugged by a human. Every bug found is logged on the tracker. That count is the proof that AI builds can be solid.
- A drop is one folder in `public/studio/stream-drops/<drop-id>/`. The FM Studio core (`public/studio/js/`) never changes during a stream.

## Standing rules for Steve

- No em dashes anywhere: replies, copy, code comments, UI text.
- Give file paths from the repo root.
- Hand over whole files, never snippets to paste in, and never zips.
- Verify before asserting: read the file or query the database first.
- Batch: all fixes in one pass, all findings in one list.
- Operational steps as numbered PowerShell blocks he can paste.
- Never defer work because of the time of day. He says when to stop.
- Diagnostic SQL: one query per file.
- In user-facing copy, say what a thing does. Never mention problems the reader never had.

## Set up at the start of the chat

1. Connect to Steve's PC: `get_device_info`, then `device_request_folder_access` for `C:\dev` if it is not connected. The repo is `C:\dev\feelz-machine`.
2. Get a sandbox copy for testing: `add_repo` for `ProjectFeelz/feelz-machine` (read), then a shallow `git clone`. Copy the drop files you write into that clone before testing.
3. Supabase: the Feelz Machine project is `bycdnwenbjusxpowojdb`. Read the tracker with `select * from fm_studio_builds where kind = 'drop' order by sort;` and set today's drop to `building`.
4. Read the scaffold in `public/studio/stream-drops/<drop-id>/` and the templates in `public/studio/stream-drops/_template/`.
5. The prompt Steve pastes already holds the spec and every step, so carry on straight into the build.

## The one prompt

Steve copies one prompt from Builds, Stream prompts. It holds the spec and every step, and the chat works through all of them without stopping:

1. Set up (repo, sandbox clone, this doc, the scaffold, tracker to Building).
2. Sound engine from the spec: every knob a param with a musical range, default and `fmt`.
3. Face: place every control on `face.png` (or use the face code Steve pastes).
4. Presets from the spec.
5. Harness, fix everything in one pass, repeat until clean, count the bugs.
6. Write the files, deploy block, then check the live site in Steve's Chrome on desktop and phone size, with screenshots.
7. Ship: manifest entry, deploy block, mark it Dropped with bugs fixed and prompts used.

A bug sweep prompt is used only when bugs remain after the stream tests, always batched.

## The drop API

Effect (`public/studio/stream-drops/<drop-id>/drop.js`):

```js
export default function register(FMStudio) {
  FMStudio.registerPlugin({
    id: 'drop-id', name: 'Drop Name', category: 'Stream Drops', version: '1.0.0',
    alternativeTo: 'what producers use today',
    params: [{ key: 'mix', label: 'Mix', min: 0, max: 1, def: 1, fmt: v => Math.round(v * 100) + '%' }],
    presets: [{ name: 'Preset', params: { mix: 0.8 } }],
    face: { accent: '#90AF2F', wallpaper: new URL('face.png', import.meta.url).href, controls: [] },
    async load(ctx) { await ctx.audioWorklet.addModule(new URL('worklet.js', import.meta.url).href); }, // optional
    create(ctx, p) { return { input, output, set(key, v) {}, dispose() {} }; }
  });
}
```

Instrument: `FMStudio.registerInstrument({ ... create(ctx, p) { return { output, noteOn(midi, vel, time) { return { stop(time) {} }; }, set(key, v) {}, dispose() {} }; } })`. It plays from the piano roll, MIDI keyboards and the computer keyboard.

Rules for the engine:
- `create()` is synchronous. Anything async (AudioWorklet modules) goes in `load(ctx)`, which FM Studio runs once per audio context, including the offline bounce.
- Load files next to the drop with `new URL('file', import.meta.url).href`.
- `dispose()` disconnects every node and stops every oscillator.
- Never clip: keep the peak under 1.0 at every preset and every param extreme.
- Instruments return a voice with `stop(time)` from `noteOn`.

## Faces

- Every face is 720 x 420. Wallpapers are designed in Canva at 1440 x 840 (2x) and saved as `face.png` in the drop folder. The top 112 px of the design (56 px on screen) is the name and preset bar: keep it plain and dark. Leave 48 px margins at the sides and bottom.
- Guide image for Canva: `public/studio/stream-drops/_template/face-guide.png`.
- Steve designs the wallpaper, opens the drop in FM Studio, presses Face, then Edit face (admins only). He uploads the wallpaper to preview it, drags the controls into place, scrolls on a control to resize it, sets each control to knob, slider or toggle, and presses Copy face code. That code goes into the drop's `face`.
- Without a layout, FM Studio lays the knobs out in neat rows in the FM style.

### Face controls (FM Studio 0.5)
- Kinds: `knob` (size 40 to 160), `slider` (w 96 to 480), `fader` (w 36 to 96, h 96 to 340), `toggle` (w and h), and the visual meters `meter`, `hmeter`, `vu` (they show sound, with `src: 'in'` or `'out'`, and need no `param`).
- Everything snaps to the designer grid (8, 16 or 24 px). Use Edit face, drag and stretch, then Copy face code: it writes `x`, `y`, `size` or `w`/`h`, and `press`.
- `press` makes a right-click on the control offer a deeper panel (another plugin on the track, the instrument, or the master Space or Delay).
- Every control can be automated by right-clicking it. Instruments should implement `set(key, value, isAuto)` and `clearAuto()` so automation never overwrites the saved setting; effects just need `set(key, value)`.

## Testing

1. Sandbox first: `node tools/fm-studio/drop-harness.js <clone-root> <drop-id> <out-dir>`. It renders real audio through the drop at the defaults, every preset and the min and max of every param, and fails on NaN, silence, clipping or clicks. It also screenshots the face. Fix everything it reports before deploying.
2. Live site: after Netlify publishes, open `www.feelzmachine.com/studio/?drop=<drop-id>` in Steve's Chrome (he is signed in as an admin). Check the sound, the face, presets, the console, and phone size. Show him the screenshots.

## Deploy

1. Write files to `C:\dev\feelz-machine` with the device file tools (check the file on disk first, and pass its mtime when replacing it).
2. Give Steve this block, with the real paths and message:

```powershell
cd C:\dev\feelz-machine
git status --short
git add public/studio/stream-drops/<drop-id>
git diff --cached --stat
git commit -m "<Drop name>: <what changed>"
git push
```

3. Netlify builds and publishes in a few minutes. Another window may commit staged files first: if `git commit` says nothing to commit, check the latest commit before doing anything else.

## Ship it

1. Add the drop to `public/studio/stream-drops/manifest.json`: `{ "id": "<drop-id>", "name": "<Drop name>", "module": "<drop-id>/drop.js", "version": "1.0.0" }`.
2. Deploy. Within a minute of Netlify publishing, everyone in FM Studio sees a "Load it now" banner. The drop loads without a refresh, so nobody loses their beat. FM Studio also keeps a recovery copy of the project in the tab.
3. Mark it Dropped on the tracker (Builds, or `update fm_studio_builds set status = 'shipped', ai_prompts = <n>, bugs_fixed = <n> where id = '<drop-id>';`). Hours, cost and the stream number fill in by themselves, the next drop is picked from the vote, and the vote resets.

## Stream mode

While a Music Dev stream is live on Steve's account (`listening_sessions.live_kind = 'music_dev'`), FM Studio, the roadmap and voting open to everyone, so chat can test the drop and vote before the official launch. Only host accounts can start a Music Dev stream.

## Where things live

| Path | What it is |
|---|---|
| `public/studio/index.html` | The app page |
| `public/studio/js/core.js` | Config, plugin and instrument registry, in-house plugins, project model, undo |
| `public/studio/js/engine.js` | Audio engine, FM Synth, scheduler, recording, bounce |
| `public/studio/js/faces.js` | Plugin faces and the face editor |
| `public/studio/js/library.js` | Track Explorer: sounds, loops, My Sounds |
| `public/studio/js/cloud.js` | Access, cloud projects, presets, publishing, drops banner, recovery |
| `public/studio/js/tracker.js` | Build tracker, stream plan, stream prompts |
| `public/studio/stream-drops/` | Drops, the manifest and the templates |
| `tools/fm-studio/drop-harness.js` | The drop test harness |
| `fm_studio_builds`, `fm_studio_votes`, `fm_studio_presets`, `fm_studio_settings` | Tracker, votes, presets, launch switch and budget |
