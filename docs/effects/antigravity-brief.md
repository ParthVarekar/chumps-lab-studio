# Antigravity brief: the effects creators actually need, as one-click Quick Effects

**Goal:** find out which effects editors reach for again and again, first in **Chumps Lab's own style**, then in the
creators the user recommended, then for creators in general. Then build them into the editor as Quick Effects,
especially **combos**: several things that belong together, placed in one click and timed to each other. For example:

- text that **types on, then the camera pushes in** on it;
- a **zoom-in with a whoosh** timed to the push and a soft pop when it lands;
- a **title slam** with a thud and a tiny shake;
- a **cursor glide → click ripple → click sound → toast**.

Research first and build second, in that order, and measure instead of guessing.

---

## 0. Codex is working in this folder too: stay out of its way

Codex (another AI agent) is rebuilding the **AI system** right now (brief: `docs/ai/codex-brief.md`):

- tuning the local Qwen4-35B-A3B model;
- an understand → plan → act → check loop;
- an **intent layer** (named, id-based actions such as `zoom_on`, `highlight` and `title`, compiled into ops by code);
- a `cls` command-line tool that lets any AI drive the studio.

**Read `docs/workboard.md` before you start, and keep your row on it current.** In short:

- **Don't edit Codex's files:**
  - `app/server/llm.ts`, `assistant2.ts`, `elements.ts`, and the assistant/replan parts of `app/server/routes2.ts`;
  - `sidecar/src/cls_sidecar/gateway.py`, `planner.py`, `compiler.py`, `qa.py`, `prototype.py`;
  - anything under `app/cli/`, `app/shared/intents*`, `docs/ai/`, plus `AGENTS.md`, `app/test/ai-bench.mts` and
    `engine/scripts/lib/hw.ts`.
- **`app/src/pro/quick.ts` is shared.** Codex reuses its builders (`zoomOps`, `focusOps`, `tileOps`, `pickTrack`,
  `zoomTrack`, `labelOps`, `moodOps`, `captionOps`, `componentContent`…).
  - You may **add** new functions and exports there.
  - Don't rename, move or change the behaviour or signature of an existing one. If you must, write a request on the
    workboard first.
  - Put your new work in **new files**: `app/src/pro/combos.ts` for recipes, and new component files under
    `engine/src/components/`.
- **Make your combos plain data** (section 3.1), so Codex's intent layer can offer them to the AI later.
- **The local model server belongs to the user and Codex is benchmarking on it.**
  - It's llama.cpp on port 8081, using about 6.8 GB of the 8 GB GPU, with a single slot.
  - Don't stop or restart it, and don't send it requests: this work doesn't need the AI.
  - Rendering also uses the GPU, so avoid many renders running in parallel.
- **Commits:**
  - stage only your own files, by path (never `git add -A`), and never stash, reset or rebase;
  - check `git status` and `git diff` before every commit;
  - small commits, pushed to `main`.

## 1. Ground rules

- Never read or print `.env`.
- Heavy files (renders, frames, analysis output) go under `D:\ChumpsLabStudio` (C: is nearly full).
- Don't touch port 8080.
- Never edit the user's own projects. Test on copies named `D:\ChumpsLabStudio\projects\_qa-*`, or on `showcase`.
- **Assets:** only CC0, or made by you (procedural), recorded with their licence in
  `D:\ChumpsLabStudio\library\sfx\LICENSES.md`. Don't put anything from the reference videos into the library: they
  are for study only.
- **Before pushing:**
  - `cd app && npx tsc --noEmit`;
  - `node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts`;
  - your new `test/effects-render.mts` cases (with a filter);
  - `test/playback.mts` and `test/e2e-pro.mts` if you touch the UI.
- After adding components, regenerate the references:
  `cd app && node ../node_modules/tsx/dist/cli.mjs scripts/gen-docs.mts`.
- Rebuild the UI with `npx vite build` and reload the page. Restart the server only if you change `app/server` or
  `app/shared`.

## 2. Part 1: research (write `docs/effects/research.md`)

### 2.1 The references, in this order

The user's own channel comes first; it is the style to serve. All five videos are downloaded in
`D:\ChumpsLabStudio\library\reference\`:

| # | Channel | Video | Local files |
|---|---|---|---|
| 1 | **Chumps Lab** | *Is Learning C++ Still Worth It in 2026, My Beginner Journey* (8:08), https://www.youtube.com/watch?v=kAWrJT7vjlI | `1080p\kAWrJT7vjlI.mp4` + `1080p\kAWrJT7vjlI.audio.m4a`; `kAWrJT7vjlI.mp4` (360p) |
| 2 | **Chumps Lab** | *I Tried Linux… It Tried to Steal My Soul !?* (17:15), https://www.youtube.com/watch?v=c-5v6ywR7Pw | `1080p\c-5v6ywR7Pw.mp4` + `1080p\c-5v6ywR7Pw.audio.m4a`; `c-5v6ywR7Pw.mp4` (360p) |
| 3 | Fireship (recommended) | *China just dropped a new frontier model…* (6:25), https://www.youtube.com/watch?v=G_em1hHPnXY | `G_em1hHPnXY.mp4` (360p, no audio) |
| 4 | colsto (recommended) | *I discovered a sound that leaks your exact location* (29:12), https://www.youtube.com/watch?v=UytYrhYLOKI | `UytYrhYLOKI.mp4` (360p, no audio) |
| 5 | bog (recommended) | *Noob with infinite queens VS best chess AI* (20:32), https://www.youtube.com/watch?v=JfTrU4aV7AA | `JfTrU4aV7AA.mp4` (360p, no audio) |

**Read `docs/blueprint/01-style-study.md` first.** It already measured these five videos:

- the cut rate and visual changes per minute; Chumps Lab's C++ video is the densest at 61.6 changes per minute;
- contact-sheet notes;
- principles in section 1.4;
- the Linux baseline from 9:19 in section 1.6.

Build on it; don't redo it. The three creator videos have no audio locally. If sound timing in them matters, ask the
user before downloading their audio. Your own two videos' audio is there.

After the references, look wider at what tutorial, tech-explainer and commentary creators commonly use, and at
YouTube Shorts and Reels. Use web research for this, citing sources.

### 2.2 How to research (measured, not guessed)

For each reference, and Chumps Lab's two videos in full:

1. **Find the moments.**
   - Scene and visual-change detection (ffmpeg `select='gt(scene,0.1)'`, as in
     `docs/blueprint/evidence/cutrate.py`).
   - Contact sheets around each change.
   - For the Chumps Lab videos, **audio onsets** too (transients in the `.audio.m4a`: `ffmpeg` `silencedetect`, or a
     small numpy onset detector). Separate narration from SFX by spectrum and duration where you can.
2. **Name every technique** seen, with timestamps:
   - zooms, push-ins and camera tilts;
   - text entrances and styles;
   - labels, highlights and arrows;
   - transitions;
   - stickers, memes and logos;
   - sound effects and what they're tied to;
   - captions, b-roll and stat cards.
3. **Measure each technique's recipe:**
   - durations (entrance frames, hold, exit);
   - easing (snap or smooth);
   - size and position on screen; colours;
   - **what sound goes with it, and the offset in frames** between the visual and the sound (whoosh before the motion
     peak? impact on the landing frame?);
   - SFX loudness relative to the voice.
4. **Count frequency** per minute and per video, so you can rank by real use.

### 2.3 What `docs/effects/research.md` must contain

- **A catalogue table**, one row per effect or combo:

  | Column | Content |
  |---|---|
  | name | short |
  | looks like | one line; add a frame grab path for each |
  | when it's used | the trigger in the narration or footage |
  | recipe | components + camera + sound + timing in frames |
  | placement | box / point / arrow / moment / text |
  | settings | what an editor would change |
  | seen in | which videos, how often |
  | priority | **P0** = Chumps Lab uses it; P1 = the recommended creators; P2 = common elsewhere |
  | status | exists already / needs a combo of existing parts / needs a new component |

  For the status, check the current Quick Effects in `app/src/ui/tiles.ts` and `app/src/pro/quick.ts`, and the
  components in `engine/src/components/`.
- **Sound-design rules** taken from the measurements, as a table: event → sound role → offset (frames) → level
  (dB below the voice). For example:
  - movement → whoosh, starting 2–4 frames before the motion peak;
  - landing or slam → thud, pop or impact on the landing frame;
  - typing → key ticks at the character rate;
  - reveal → riser into an impact;
  - UI click → mouse click on the exact frame;
  - success → chime; error → error buzz;
  - count-up → ticks, then a chime.
- **Gaps in the sound library.**
  - The library has 184 CC0 sounds in 31 roles: `whoosh_short`, `whoosh`, `whoosh_long`, `key`, `typing`,
    `typing_fast`, `pop`, `drop`, `impact`, `boom`, `thud`, `click`, `tick`, `select`, `confirm`, `error`, `ui_open`,
    `ui_close`, `zap`, `glass`, `coin`, `sparkle`, `scratch`, `scroll`…
  - See `D:\ChumpsLabStudio\library\sfx\catalog.json`, plus meme sounds in `library\memes\catalog.json`.
  - List what the techniques need that isn't there: likely **riser, bloom, chime, knock, tock, blip, mouse click,
    camera-shutter, glitch stutter**.

## 3. Part 2: build (P0 first, then P1, then P2)

### 3.1 Combos as recipes (new file `app/src/pro/combos.ts`)

A combo is **data**: a named list of steps, each placed relative to an anchor, compiled into ops by the builders that
already exist. That's one undo step, one group (shared `groupId`), so the parts move together. An outline of the
format (refine it):

```ts
interface Combo {
  id: string; label: string; hint: string;
  placement: 'region' | 'point' | 'vector' | 'moment';  // how the user places it (like tiles today)
  steps: ComboStep[];
}
type ComboStep =
  | { kind: 'zoom'; at: number; len: number; to?: 'anchor' | Region; inFrames?: number; outFrames?: number }
  | { kind: 'component'; at: number; len: number; component: string; props: Record<string, unknown>; box?: 'anchor' | Region }
  | { kind: 'sfx'; at: number | { after: string; offsetFrames: number }; role: string; volumeDb?: number }
  | { kind: 'mood'; at: number; len: number; mood: string }
  // `at` = seconds from the anchor time; steps may name an id and refer to each other ("after typing ends").
```

- **Compile with the existing builders:**
  - `zoomOps` / `zoomTrack` for camera moves, so they respect the zoom band (above footage and stage overlays, below
    titles);
  - `componentContent` + `pickTrack` for components (stage or screen space);
  - `moodOps`;
  - for sounds, the same path as the Sounds group (`POST /api/v2/library {kind:'sfx'}` copies the file and returns
    its path), then an audio clip on a free audio track tagged `audioType: 'sfx'`, at a sensible level, so Essential
    Sound ducks it under the voice.
- **Timing is part of the recipe:**
  - a whoosh offset from the zoom's start;
  - key clicks for exactly the typing duration (the `typing` loop trimmed, or `key` hits at the character rate);
  - the camera push starting when the typing ends.

  Use the measured offsets from your research.
- **After placing,** each part stays editable in Effect Controls. `ComponentEditor` builds settings from a
  component's zod props, so give every prop a sensible default and range, and colour props a name ending in `color`.
- **One combo can come in variants** (e.g. "Zoom + whoosh" vs "Zoom + whoosh + pop on land"). Prefer settings over
  duplicate tiles where it makes sense.

### 3.2 New components where needed (new files in `engine/src/components/`, registered in `registry.ts`)

Build what the research shows is missing. Likely candidates from the Chumps Lab videos and the creators:

- **Section title slide-in** with motion blur (the C++ video's look).
- **Tilted, outlined label** (about −30°).
- **3D perspective camera tilt** on the footage.
- **Typewriter title or terminal with a blinking cursor.**
- **Counter / number roll.**
- **Stamp** ("FAILED" / "WORKS" slammed at an angle).
- **Strikethrough old → new.**
- **Evidence document card** with a highlight sweep and **logos popping in at the corners** (Fireship).
- **Progressive bracket annotations** (Fireship).
- **Diagram from primitives:** boxes plus an arrow that draws.
- **Toast / notification.**
- **Cursor glide to a target, then click.**
- **Before/after split.**
- **Progress bar.**
- **Chapter card.**

Follow the existing components' conventions:

- props validated by zod;
- sizes relative to the frame (work at 1080p and 4K);
- theme colours via the look (`accent`, `text`…) or any CSS colour;
- deterministic (driven by `frame` / `elapsed` / `length`, no timers or randomness without a seed);
- it lands and holds still: no idle wobble unless it's a setting.

### 3.3 Missing sounds: make them (procedural, CC0 by construction)

- Synthesise what's missing (riser, bloom, chime, knock, tock, blip, mouse click…) with a small Python/numpy or Node
  script you commit (e.g. `sidecar/src/cls_sidecar/foley.py` or `engine/scripts/make-sfx.ts`).
- Output 48 kHz WAV or OGG into `D:\ChumpsLabStudio\library\sfx\`, with entries in `catalog.json` (id, role, file,
  duration). Write "generated, CC0" in `LICENSES.md`.
- Keep them short, clean, and normalised to a consistent peak.

### 3.4 In the editor

- Add a **Combos** group (or a better name from your research) to Quick Effects in
  `app/src/pro/panels/Library.tsx`.
- Add new single effects to the right existing group.
- Every new tile gets a thumbnail in `app/src/pro/quickIcons.tsx`, following its convention: a 40×26 mini screen
  with the effect drawn in its default colours.
  - A combo's thumbnail should show its parts (a small sound wave or speaker mark when it includes sound).
  - Check new thumbnails with a contact sheet at 4×, as was done for the existing ones.
- Placement works like today:
  - click, then draw (box / point / arrow) or a one-click moment;
  - drag onto the monitor or the timeline;
  - Esc cancels.

## 4. Tests

- **`app/test/effects-render.mts`:** add a render case per new component and per combo, at the moments that matter
  (mid-typing, after the push lands…). Each must differ from the baseline.
- **Placement checks in the same file:**
  - a combo's parts share one group;
  - its camera is in the zoom band;
  - stage parts sit under the zoom, screen parts above;
  - SFX land on an audio track tagged `sfx`;
  - **each sound starts within one frame of its visual cue.**
- **In the browser:** place each combo on a `showcase` copy, play it, check the parts are grouped and editable, and
  undo in one step.
  - Use `app/test/shot.mts` for screenshots.
  - `test/playback.mts` and `test/e2e-pro.mts` must still pass.

## 5. Deliverables and definition of done

1. `docs/effects/research.md`, with the catalogue, sound rules and library gaps, plus frame grabs under
   `D:\ChumpsLabStudio\cache\effects-research\`.
2. **Every P0 effect built** (what Chumps Lab's videos actually use), then **at least 8 P1** from the recommended
   creators, each placed in one click, editable, grouped, undoable, and timed to its sound.
3. The missing sounds generated and catalogued.
4. Tests green: typecheck, `seq.test`, the new effects-render cases and placement checks, `playback`, `e2e-pro`.
5. Docs:
   - `docs/guide/quick-effects.md` (every new tile and combo: how to place it, what it does, its settings);
   - regenerated `docs/reference/components.md`;
   - a progress-log entry in `docs/progress/premiere-remake.md`;
   - your row on `docs/workboard.md` marked done.
6. Commits per effect group, pushed to `main`, your files only.
