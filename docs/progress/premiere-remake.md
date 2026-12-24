# Premiere remake: progress log

New direction (7 Dec 2026): remake the browser editor to work like Adobe Premiere, with the same panels, workspaces, tools, menus, keys and editing model, while keeping the AI command layer, the element designer and the assistant. The reference spec is in [docs/premiere/](../premiere/).

## 1. Research: the Premiere reference (7 Dec 2026)

- Read Adobe's Premiere desktop help, for **version 27.0 (Nov 2026)**, plus third-party shortcut references for the tool and playback keys that Adobe lists elsewhere.
- Wrote [docs/premiere/](../premiere/) in our own words with links to the sources: interface and workspaces, every panel, tools and editing (patching, targeting, insert/overwrite, three- and four-point edits, all trim types, Trim mode, speed, nesting, markers, multicam, text-based editing), effects/keyframes/transitions/masks/blend modes, color (Lumetri sections, scopes, the new Color Mode), audio (gain, volume, mixers, Essential Sound, ducking), graphics and captions, projects and export, the full menu bar and every default shortcut.
- Things that changed recently and matter for the clone: the Lumetri Color **panel** was retired in 27.0 and Lumetri is now edited in **Properties**; grading moved to **Color Mode** (Edit | Color tabs in the header, Clip Grid instead of the timeline, Adjust/Style/LUT operations at clip, group and sequence level); the Effects panel was reorganised in 26.0 with modern Film Impact effects and old ones under Legacy; text and shape layers are edited in Properties.
- Gap analysis and plan: [07-gap-analysis-and-plan.md](../premiere/07-gap-analysis-and-plan.md). The main finding is that our EDD is built from beats while Premiere is built from tracks, so phase 1 is a track-based **EDD v2** (project → sequences → V/A tracks → clips with source In, speed, an effect stack, keyframes and transitions), with an automatic v1 → v2 migration and a new `SequenceView` renderer. After that come the dockview shell with workspaces and menus, then the core editing panels (Project, Source, Program, Timeline v2, Tools, Trim mode), then effects, audio, color, graphics/captions, and export.
- Also listed: where our current keys differ from Premiere's (Clear In/Out, Duplicate, Enable, Lock, `/`, `[` `]`), to fix in the shell phase.

## 2. Phase 1: the track-based project model (EDD v2) (7–8 Dec 2026)

- **Schema** (`engine/src/seq/schema.ts`): project → items (media, color mattes, adjustment layers, nested sequences) + bins + sequences → video tracks V1…Vn (bottom-up) and audio tracks A1…An → clips with source In, speed, link and group tags, label colour, an effect stack (fixed Motion/Opacity or Volume/Panner first) and head/tail transitions. Any parameter can be keyframed (Linear, Hold, Bezier, Ease In, Ease Out). Sequence markers, In/Out, work area, caption tracks, loudness target. Saved as `studio.json` next to the old `edd.json`.
- **Effect and transition library** (`seq/defs.ts`): 34 video effects in Premiere's categories (Gaussian/Directional Blur, Sharpen, Lumetri Color with basic correction, looks, curves, colour wheels and vignette, Hue/Saturation, Tint, Black & White, Posterize, Find Edges, Emboss, Glow, Drop Shadow, Basic 3D, Transform, Crop, flips, Ultra Key, Linear Wipe, Vignette, Noise, Gradient, Timecode, Clip Name, masks, plus the v1 camera Zoom and Mood as adjustment-layer effects), 12 audio effects (EQ, high/lowpass, DeNoise, DeHummer, DeEsser, compressor, limiter, reverb, delay, pitch, vocal enhancer) and 21 transitions (dissolves, dips, Push, Slide, Whip, Split, Wipe, Barn Doors, Clock/Band Wipe, irises, Cross Zoom, three audio crossfades).
- **Renderer** (`seq/render.tsx`, composition `SequenceVideo`): tracks bottom-up, adjustment layers wrap everything below them (the tree keeps its shape every frame, so video never remounts), effects nest in stack order, transitions resolve at cuts using the clips' handles, captions on top, audio with volume curves, mute/solo and crossfades for the preview.
- **Migration** (`seq/migrate.ts`): footage to V1 (continuous takes joined), stage overlays above it, every camera move as an adjustment-layer Zoom clip, screen overlays, moods on top, narration on A1, sound effects packed on A2…, music after. z-order kept. Checked on all 12 projects on D: (every layer, zoom and sound present, no overlaps, z-order kept) and by rendering the same moments through both renderers (`engine/scripts/compare-v2.ts`): identical overlays, worst difference a one-frame timing offset in the footage at beat boundaries that weren't frame-aligned. Fixed on the way: a layer whose exit was timed past its beat's end ran too long after migration.
- **Command layer v2** (`app/shared/seqops.ts`): place (insert/overwrite with linked video+audio, three-point friendly source In/Out), add clips, paste, replace, move (with track changes and insert-move), trim (regular and ripple, limited by neighbours and media handles), roll, slip, slide, rate stretch, razor (linked parts cut together), delete and ripple delete, close gap, lift, extract, speed with ripple, frame hold, link/unlink, group, nest, effects (add, remove, reorder, enable, reset), parameters and keyframes (stopwatch, add/remove/move, interpolation), paste attributes, transitions, tracks (add, delete, lock, sync lock, eye, mute, solo, volume), markers, In/Out, sequences, items, bins, caption tracks. Locked tracks never change; sync-locked tracks follow inserts and ripples. 12 rule tests + 12 migration tests (`app/test/seq.test.mts`). A link-id collision (two edits in the same millisecond got the same id) was found by the tests and fixed.
- **Export** (`engine/scripts/lib/pipeline2.ts`, `scripts/export-seq.ts`): 10-second video chunks cached by content hash, audio mixed by ffmpeg from the tracks (gain, keyframed volume, crossfades, pan, speed, the audio effects above), two-pass loudness to the sequence target, ranges (entire, In/Out, work area, custom), captions burned in or as SRT. Tested: 20 s of the showcase at 540p, 32 audio clips, -14.9 LUFS, frames match the editor.
- **Server** (`app/server/studio.ts`, `routes2.ts`): `/api/v2/open|ops|undo|redo|import|export|peaks|strip|schema|replan`, live updates over SSE, history in `history2/`.

## 3. Phase 2–3 started: the Premiere interface (8 Dec 2026, in progress, not wired in yet)

- `dockview-react` 8.11.1 added for docking panels and workspaces.
- `app/src/pro/`: the new editor's store (live drag previews run the shared ops in the browser, commit on release), Premiere's editing actions (three/four-point insert and overwrite with Fit Clip, Lift/Extract, Add Edit, Q/W, Extend Edit, copy/paste/paste insert/attributes, nudge/slip/slide by frames, match frame, markers, default transitions, nest, speed, gain), the command registry (menus + Premiere default keys, panel-scoped keys), Source and Program monitors (Remotion Players on the v2 renderer, mini rulers, button bars, direct manipulation of Motion/graphics, Type and shape tools, Trim mode two-up) and an icon set.
- Still to do: the shell (menu bar, header, dockview workspaces), Timeline v2, Project panel, Tools, Effects, Effect Controls/Properties, History/Info/Markers, meters/mixer/Essential Sound, Export mode, dialogs, the v2 assistant, then switching `App.tsx` over and a new browser e2e test. Until then the running editor is still the v1 one.

## 4. Phases 2–3: the Premiere interface goes live (8 Dec 2026)

- **The editor at http://localhost:4173 is now the Premiere-style one** (the old editor stays reachable at `?v1` while this one settles in).
- **Shell** (`app/src/pro/Shell.tsx`): menu bar built from the command table (File, Edit, Clip, Sequence, Markers, Graphics and Titles, View, Window, Help), header with Home, Edit | Color, the workspace bar and Quick Export, docked panels (dockview, themed like Premiere: tab groups, drag to dock, float, close/reopen from Window), eight workspaces (Editing, Assembly, Effects, Audio, Color, Captions and Graphics, Essentials, AI) that remember changes, Reset to Saved Layout, Save as New Workspace, Alt+Shift+0–9, Shift+1–9 panel jumps, ` and Shift+` maximise, blue focus outline, Home screen (new project with presets and optional footage, recent projects).
- **Timeline** (`panels/Timeline.tsx`): Premiere's layout (video up from the middle, audio down), track headers with source patching, targeting, sync lock, lock, eye, mute/solo and drag-to-resize heights; clips in label colours with filmstrips, waveforms, fx badges, opacity/volume rubber bands with keyframes; transitions on cuts; every tool (Selection with Ctrl ripple, Alt one-side and Alt-drag copy, Track Select forward/back, Ripple, Rolling, Rate Stretch, Razor, Slip, Slide, Pen, Hand, Zoom), snapping with a snap line, live previews while dragging, marquee selection, drops of media/effects/transitions/elements, ruler with markers and In/Out, zooming scrollbar, right-click clip menu. Opens centred on the V/A divider.
- **Panels:** Source and Program monitors (mini rulers, button bars, Lift/Extract, Insert/Overwrite, Drag Video/Audio Only, safe margins, zoom, direct manipulation of Motion and graphic layers, Type/Rectangle/Ellipse tools, Trim mode two-up); Project panel (List/Icon views, bins, search, sort, hover scrub, labels, New Item menu, import by button or drop, drag to the timeline); Tools; Effects (Premiere's categories, search, default transition); Effect Controls (fixed + added effects, stopwatches, keyframe navigation, mini timeline with draggable keyframes and interpolation menu, reorder, Lumetri curves and colour wheels, transition settings); Properties (cards, text and shape styling); Graphics Templates (our animated elements + the AI designer); AI Assistant (ops previewed live, Apply/Discard); Export mode and Quick Export.
- **AI assistant on the new model** (`app/server/assistant2.ts`): sees the sequence, playhead, selection, nearby transcript and the frame; answers with typed ops that are validated and dry-run first; can call the element designer. Tested: "add a marker at 3 s called Intro and a cross dissolve at the start of V1" came back as two valid ops in 6 s (Nemotron backup).
- **Antigravity** is building History/Info/Markers, Audio Meters/Mixer/Essential Sound, the Text panel and the dialogs from `docs/premiere/handoff-antigravity.md`; the first ones already show up in the app.
- **Checked in the browser on the showcase project:** panels and tabs render; playhead scrubbing; clicking a clip selects it and shows its Motion box in the Program Monitor; Add Edit cuts V1 at the playhead; undo restores; the Effects panel search and double-click apply Gaussian Blur, which appears in Effect Controls; opening footage in the Source Monitor brings it forward and shows source patching; a three-point insert (source 10–12 s at 5 s) splits V1, shifts the tail, opens a matching gap in sync-locked A1 and parks the playhead after the new clip; Effects workspace switch; Export mode; a 4 s export through the editor's endpoint. Bugs found and fixed on the way: panels drawing over their tab bars, timeline clicks counting the vertical scroll twice, every History entry appearing twice.
- Requested by Antigravity and added: `historyAll` / `historyIndex` in the store.

## 5. Quick Effects: the old one-click effects are back (8 Dec 2026)

The old editor's sidebar effects had no place in the Premiere layout, so they had gone missing. They're back as a **Quick Effects** folder at the top of the Effects panel, as tile grids, working the way they did:

- **Zoom & Focus:** Zoom (drag the region), Zoom + spotlight and Zoom + highlight (one box makes both, grouped; the effect sits under the zoom so it follows the camera), Label (drag around a UI element, type the text), Zoom punch.
- **Highlights & Callouts:** highlight box, circle, underline, spotlight, blur, blackout (drag a box), arrow (drag tail to tip), click ripple (click).
- **Text & Graphics:** title, big word, step header, lower third, step badge, colour chip (click where), code, terminal (drag a box).
- **Transitions & Moments:** flash, dip to black, iris, clock wipe, slats, whip blur, colour wipe, glitch, shake, vignette, letterbox: one click, centred on the playhead.
- **Moods** (shock, anger, sad, happy, confusion), **Captions** (pop words, subtitle line, karaoke over the whole video, from the playhead or the next 10 s), **Logos** (search 3,000 in the panel's search box), **Stickers**, **Sounds** (audition, then add; tagged SFX).
- Clicking a box/point/arrow tile arms it: the Program Monitor shows a hint and takes the drag (Esc cancels). Tiles can also be dragged onto the Program Monitor (placed under the pointer) or onto a timeline track (placed at that time).
- On the track model: "stage" effects go on a free track below the zoom adjustment layer so they follow zooms; screen effects go above everything; zooms and moods are adjustment-layer clips; boxes drawn while zoomed are converted to the unzoomed frame, like v1.
- Verified in the browser on the showcase project (and undone afterwards): Flash at the playhead, a spotlight drawn on the monitor (landed on V3 under the zoom track), Zoom + highlight (two grouped clips, zoom above the highlight), the Python logo from search, the skull sticker, a whoosh sound on a free audio track tagged SFX.
- Fixed on the way: a fast drag on the Program Monitor (box tools, Rectangle/Ellipse) could end before React re-rendered and be ignored.

## 6. Effects that didn't work right: tested and fixed (7 Dec 2026)

- New test: `app/test/effects-render.mts` renders every Quick Effects tile, standard effect, Motion/Opacity setting and
  transition (at cuts and one-sided) and compares the frames with the old editor and with a no-effect baseline. First
  run: 86/92. Full status and the remaining work: `docs/premiere/effects-status.md`.
- **Fixed:**
  - The Program Monitor showed frame 0 after a workspace switch or leaving Trim mode, while the timecode showed the
    playhead, so new effects seemed missing; playback also stopped moving the playhead after Trim mode.
  - One-sided transitions (at the start or end of the sequence) did nothing for wipes, slides, irises, barn doors and
    split; Cross Zoom at the start sat on black for half its length.
  - Zoom punch and Shake now match the old editor's timing and strength.
- **Second pass:**
  - Quick zooms no longer zoom titles and captions above them: zooms go between the stage overlays and the screen
    overlays, reusing the zoom track, and highlights/spotlights stay under the zoom even when a title is already there.
  - Quick effects never land on hidden tracks.
  - Drop Shadow turned out fine (the test drew a black shadow on black).
  - Track placement now has its own checks in the harness.
- Final full run: 129/129 renders and 7/7 placement checks pass. Checked live in the editor too: Cross Zoom at the start,
  a Wipe at the end, a drawn Zoom and a drawn Zoom + spotlight (all undone afterwards).

## 7. Full Premiere QA, Effects Polish & GPU/CPU Hardening (7 Dec 2026)

- **QA & Polish sweep (Antigravity, Task G):** Audited and tested the full Premiere feature matrix in live Chrome (`http://localhost:4173`), logged **26 issues** (`QA-001`–`QA-026`: 6 blockers, 16 majors, 4 minors) in [qa-log.md](../premiere/qa-log.md), and fixed every single one (one commit per fix, pushed to `main`). Full summary in [qa-report.md](../premiere/qa-report.md).
- **Effects, Color, Audio & Editing Gaps Closed:**
  - **Repeat Edge Pixels** (`repeatEdge`) on Gaussian Blur and Directional Blur; **Crop Edge Feather** (`feather`); real chroma **Ultra Key** (`key - max(other1, other2)` + true spill suppression); **Track Matte Key** (Matte track selector, Alpha/Luma/Reverse, auto-hiding matte track).
  - **Lumetri Scopes** (`app/src/pro/panels/Scopes.tsx`: live Waveform Luma/RGB, RGB Parade, Vectorscope YUV with skin-tone I-line, Histogram, IRE stats) and **Color Mode Clip Grid**.
  - **Effect Controls & Masks:** Drop Shadow full-frame hint, single-effect Copy/Paste, and canvas SAD Mask Path motion tracker (`app/src/pro/maskTrack.ts`).
  - **Speed & Transitions:** Reverse Speed, Maintain Audio Pitch, Time Interpolation (`frame_sampling` / `frame_blending` / `optical_flow`), `time_remapping`, draggable transition duration & alignment handles, and insufficient-handles warnings with safe boundary-frame clamping.
  - **Live Audio Preview (`app/src/pro/audioPreview.ts`):** All 12 audio effects + Panner balance + reverse + pitch now render live through Web Audio API during browser playback (previously export-only).
  - **Playback, Media & UX:** Playback Resolution menu (`Full`, `1/2`, `1/4`) + video buffering indicator, focus-scoped J/K/L shuttle in Source Monitor, caption track rippling on Insert / Ripple Delete / Ripple Trim / Extract, Offline Media detection + undoable `Link Media…`, transparent CFR H.264 proxying (`media/_proxies/`) for ProRes/VFR/10-bit/non-H.264 imports, and narrow-window auto-maximize for Quick Effects (`<360×200` stages).
- **GPU & CPU-Only Laptop Support:**
  - Startup-cached hardware probe (`GET /api/v2/system`, `engine/scripts/lib/hw.ts`), `CLS_FORCE_CPU=1` full CPU-laptop simulation mode, and About & Hardware dialog.
  - Auto/GPU/CPU export encoder selector (`h264_nvenc`/`h264_qsv`/`h264_amf`/`libx264`), RAM/core-aware concurrency sizing, Chrome `swangle` fallback + automatic safe-CPU retry with user notice, disk/ffmpeg preflight, smooth intra-chunk frame progress & ETA, and Windows process-tree Cancel (`taskkill /T /F`).
  - **Smart-Render Fast Path & Long-Form Export Hardening:** Plain/captioned video chunks bypass 300-frame Chrome screenshots via direct ffmpeg encoding (`40–83 fps` in 4K GPU, `91–129 fps` in 1080p CPU) with aligned `Main / yuvj420p / pc / 90000` headers; `audioGraph()` deduplicates `-i` inputs via `asplit` and passes `-filter_complex_script` to avoid Windows' 32 KB CLI limit on 60+ clip timelines.
  - Auto GPU/`cpu-int8` ASR (`POST /api/v2/transcribe` + Text panel `Transcribe`) and CPU-safe fast-failing AI Assistant fallback (never stalls on Bonsai/Ollama when VRAM < 6.5 GB or `CLS_FORCE_CPU=1`).
- **Dual-Mode Test & 10-Minute 4K Verification (all passing post-`5e54a2e`):**
  - `seq.test.mts` **28/28**, `effects-render.mts` **140/140 renders + 7/7 placement**, `export-verify.mts` **ALL PASSED** (`40.76 dB` GPU / `40.06 dB` CPU Monitor parity, `45.41 dB` GPU-vs-CPU parity, `0.0 ms` max A/V sync offset across 7 pulses), `e2e-pro.mts` **25/25** in both GPU mode and `CLS_FORCE_CPU=1` mode.
  - 10-minute 4K real edit (`Showcase 10m 4K`, 66 ducked audio clips, keyframed effects, transitions, titles, 99 rippled captions): cold GPU export `~21m 22s` (warm cache `49.7 s`), `42.88 dB` average 4K Monitor-vs-Export PSNR across 8 timestamps, exact `600.0 s` A/V match. Full GPU vs CPU timings in [perf.md](../premiere/perf.md).

## 8. Quick effects done properly, and the documentation put in order (7 Dec 2026)

The user's report: the timeline had disappeared, zooms looked soft and blurry, Zoom + spotlight / highlight blurred
the whole picture, and highlight colours (and most quick-effect settings) couldn't be changed.

- **Timeline ruler:**
  - The ruler and the playhead head are `position: sticky`, but their container had `overflow: hidden`, which made
    it the sticky box. They scrolled away with the tracks, and since the timeline opens centred on the V/A divider,
    they started off-screen.
  - Now `overflow: clip`, so they stick to the scrolling body.
- **Blurred zooms:**
  - The camera's motion blur measured speed by comparing this frame's centre, clamped so the frame stays inside the
    picture, with the previous frame's unclamped centre.
  - For any zoom near an edge (the user's spotlight region, most "Zoom +" boxes) that read as constant motion, so
    the whole frame was blurred for the entire hold.
  - Both centres now go through the same clamp; blur only happens while the camera moves.
- **Soft zooms:**
  - The blur filter sat on the same element as the zoom's scale, so Chrome rasterised the picture at 1× and enlarged
    it.
  - The filter now sits outside the scale. Measured against an ideal bicubic crop-and-scale of the same frame, a
    centred 2.5× zoom is at 98% of the ideal sharpness.
- **Editable quick effects:**
  - New `ComponentEditor` in Effect Controls and Properties builds each component's settings from its own prop
    schema: colours (theme colours that follow the look, or any colour, with live preview), numbers, options,
    switches, text, lines, number lists, plus position, size and rotation.
  - It works for every Quick Effect, title, callout, sticker and AI element, and each change is one undo step.
  - Spotlight gained an outline colour (it was hardwired).
- **Monitor:**
  - Drag boxes of highlights, spotlights and arrows now follow the zoom (they were drawn in unzoomed coordinates and
    dragged at the wrong speed).
  - Drawing a Zoom box previews the frame the camera will land on, with the zoom factor.
- **Checked:**
  - quick-effect and mood renders 41/41, placement 7/7, `seq.test` 28/28;
  - live, on `showcase`: the ruler stays visible while scrolled; colour chips and the picker change a highlight (one
    undo step each);
  - Zoom + spotlight near the bottom edge has no blur filter during its hold, and its drag box sits exactly where the
    zoomed spotlight is drawn.
- **Documentation:**
  - `docs/README.md` indexes everything.
  - New guides: getting started, the editor guide, Quick Effects.
  - New developer docs: architecture, server API, operations (env vars, CPU/GPU paths, files, logs), testing.
  - `app/scripts/gen-docs.mts` generates complete references from the code: the `studio.json` format, every op (v2
    and v1), every effect and transition, every component's settings, every menu command and shortcut.
  - Rewrote the root README for the Premiere-style editor with new screenshots; banners on the v1-era READMEs and
    the blueprint; a changelog index.

## 9. Play and pause made instant, and audio that doesn't repeat (7 Dec 2026)

The user's report: play/pause was laggy and audio "repeated" when pausing and playing.

- **Measured first** (headless Chrome; a hidden browser tab throttles the Player's frame loop and gives wrong
  timings):
  - Play → first frame took 113–214 ms.
  - Every Play rebuilt the audio elements.
  - The sync logic hard-seeked audio up to 2.4 s backwards while playing (the repeats).
- **The lag:**
  - On every Play, Remotion's Player resumes its own AudioContext and waits for it before starting its clock (about
    200 ms on Windows); on every Pause it suspends it again.
  - The Program Player has no audio of its own (it renders with `noAudio`; sound comes from the live audio engine).
    Now `initiallyMuted` with no shared audio tags, so nothing waits.
  - The Source Player does play its own sound, so it keeps its AudioContext awake between plays instead
    (`_experimentalKeepAudioContextAlive`).
- **The repeats:**
  - The live audio engine (`audioPreview.ts`) tore down every audio element on Pause and rebuilt it on Play. The new
    element started late, behind the picture, and the drift check then hard-seeked it.
  - Now slots persist across Pause, and while paused they are loaded and parked on the playhead.
  - During playback, drift is eased out by nudging speed ±4 %; only a real jump (over 0.3 s) seeks.
- **Keys:**
  - A held Space auto-repeats and toggled play/pause over and over; now only stepping, nudging, zooming and undo
    repeat.
  - After clicking the Play button, Space toggled twice (our handler, then the browser "pressing" the focused button);
    the focused button is now blurred first.
- **Result** (`app/test/playback.mts`, 11/11):
  - Play → first frame 47–55 ms in the Program monitor, 47–49 ms in the Source monitor;
  - 0 audio jumps; 0 elements rebuilt on resume; audio within 8–19 ms of the picture;
  - every key case correct; Pause leaves nothing playing.

## 10. The AI on the local Qwen4-35B-A3B, handed to Codex (8 Dec 2026)

- The editor's AI now runs on the user's local **Qwen4-35B-A3B** (llama.cpp on :8081, their own config): local
  first, then the free cloud tier (`CLS_AI`).
- **Assistant:**
  - strict op-schema grammar;
  - the frame only for visual requests (vision runs on the CPU);
  - a repair round for local answers;
  - a message layout the hybrid model can cache (guide / project / request);
  - re-warming after edits.
  - Benchmark (`app/test/ai-bench.mts`): 9/10 at 16.2 s median → **10/10 at 4.3 s**.
- **Element designer:** a strict spec grammar (not yet benchmarked). **Planner gateway:** local-first routing.
- The user asked for the AI system to be made solid for weak models (an understand → plan → act → check → repair loop
  with an id-based intent layer) and for an agent CLI (`cls`) so any AI can drive the studio. Both, plus the rest of
  the Qwen work, are briefed for Codex in `docs/ai/codex-brief.md` (analysis of every AI flow, target design,
  handover state, phases, definition of done).

## 11. Local Qwen designer and assistant benchmarks (8 Dec 2026)

- The designer reuses a stable guide and worked examples. It normalizes generated numeric ternaries before
  verification and retries unfinished responses with a smaller answer request.
- `CLS_AI=qwen` stays local on errors in the Node and sidecar routers. The benchmark accepts a `_qa-*` copy and
  records the provider for assistant and designer results.
- On the QA copy, the assistant passed **10/10 at 4.5 seconds median** and the designer passed **5/5 on the first
  attempt at 10.1 seconds median**. The original designer took 33.5 seconds median, including a 214.7-second ring
  case. [Benchmarks and comparisons](../ai/results.md)

## 12. Effects Research, Procedural Foley & Quick Effect Combos (8 Dec 2026)

- **Measured Reference Study (Antigravity, Task H):** Analyzed Chumps Lab's full 1080p videos (*Is Learning C++ Still Worth It in 2026* & *I Tried Linux… It Tried to Steal My Soul !?* with 48 kHz multi-band audio onset extraction) alongside recommended creators (**Fireship**, **colsto**, **bog**). Documented the complete recipe catalogue, measured audio-visual offsets (`-3 to -2f` whoosh lead, `+4f` slam landing, `-10 to -14 dB` SFX hierarchy), and 11 missing SFX roles in [docs/effects/research.md](../effects/research.md) (`5c3d538`).
- **Procedural CC0 Foley (`sidecar/src/cls_sidecar/foley.py`, `c53b415`):** Synthesized 22 deterministic 48 kHz WAVs across all 11 missing SFX roles (`riser`, `bloom`, `chime`, `knock`, `tock`, `blip`, `mouse_click`, `camera_shutter`, `glitch_stutter`, `stamp_hit`, `whoosh_out`), updating `D:\ChumpsLabStudio\library\sfx\catalog.json` (206 total) and `LICENSES.md`.
- **14 New Motion Components (`engine/src/components/CreatorTitles.tsx`, `CreatorGraphics.tsx`, `9ebb418`, `11a8a59`):**
  - P0 Chumps Lab: `SlideTitle` (directional blur), `TiltedLabel` (`-26°` outlined), `TypewriterTitle`, `Stamp`, `StrikeReplace`.
  - P1 Creators: `CounterRoll`, `CursorGlide`, `ToastCard`, `BracketCallout`, `DiagramFlow`, `DocHighlightCard` (with multi-line CSS highlight sweep), `ProgressBar`, `BeforeAfter`, `ChapterCard`.
- **Declarative Quick Effect Combos & Thumbnails (`app/src/pro/combos.ts`, `quick.ts`, `panels/Library.tsx`, `quickIcons.tsx`, `d22cffd`, `0c1598b`, `d090fac`):**
  - Added optional `audioType` / `srcIn` / fixed-effect merge to `add_clip` in `app/shared/seqops.ts` so video + camera + synced SFX place atomically under one shared `groupId` in one undo step (stage overlays strictly below zoom, screen titles/toasts above zoom, SFX on `A2+` tagged `sfx`).
  - Shipped **21 combos** (**10 P0 + 11 P1**) in a new **Combos (Motion + Sound)** group at the top of Quick Effects, **14 solo tiles**, and **35 new 40×26 SVG thumbnails** (including corner speaker badges on combos).
- **Verification:** `npx tsc --noEmit` (0 errors), `seq.test.mts` **31/31**, `effects-render.mts "creator|combo"` **35/35 renders + 28/28 placement & 1-frame sound-timing checks (`err = 0.0 ms`)**, `playback.mts` **11/11** (`drift 9…12 ms`), `e2e-pro.mts` **25/25**, plus live browser placement/ComponentEditor/1-step-undo verification on `_qa-combos`.

## 13. Local planner and render memory (8 Dec 2026)

- Qwen completed the forced beat and visual tools on the 144-second QA copy. Compact tool arguments and a reusable
  transcript prefix reduced the combined required calls from 352.1 to 196.8 seconds. Extra pacing work brought total
  model time to 502.0 seconds. The compiled edit had 9 reported layout and pacing issues, down from 19.
- The legacy render now sizes concurrency from available RAM and sets an explicit frame cache. The planner worker
  exits before Chrome starts. The full saved Qwen edit rendered 4,320 frames, and a fresh eight-second Qwen replan
  completed planning, rendering, and QA through the isolated runner. [Planner measurements](../ai/results.md#tuned-planner-requests)
- App typecheck, all 19 QA-only sequence checks, the filtered zoom render, and 12 mocked gateway checks passed.

## 14. Live local Qwen verification (8 Dec 2026)

- Restarted Studio on port 4173 with local-only routing. Chrome showed Qwen4-35B-A3B (local) and offered a marker
  preview in 5.1 seconds. Discard cleared the preview on `_qa-codex-ai`.
- An uncached two-second 1080p export completed through NVENC and ANGLE with Qwen resident. FFprobe confirmed all
  60 video frames and matching audio duration.
- The final Phase 1 benchmark passed 15/15, with a 5.0-second assistant median and a 12.5-second designer median.
  [Local model setup](../ai/local-model.md) · [Measurements](../ai/results.md)

## 11. A task board so the AI agents can work together (8 Dec 2026)

- **Why:** three agents on three platforms (Claude, Codex, Antigravity) now work in this folder at once. The user
  wants Claude to plan and **delegate**, not do everything:
  - Codex gets the big, complex engineering;
  - Antigravity gets mass research and usage-heavy work;
  - Claude keeps decisions, briefs and reviews.
- **`board/`:**
  - one Markdown file per task (JSON front matter, brief, log), written only through `node board/board.mjs`
    (no dependencies);
  - a per-task lock (atomic `mkdir`) and exclusive-create ids, so simultaneous agents can't double-claim or clobber;
  - leases (claims expire after 6 h of silence), dependencies, file claims with overlap warnings, and a review step
    (`review` → the reviewer runs `done`);
  - routing by task kind (`board/agents.json`);
  - a Kanban web board (`node board/board.mjs serve`, http://127.0.0.1:4190): drag between columns, task drawer
    with brief, log and notes, new tasks routed by kind, live refresh.
- **Each platform's instruction file points its agent at the board and its role:** `CLAUDE.md` (lead, delegate),
  `AGENTS.md` (Codex and everyone), `GEMINI.md` (Antigravity). Rules: `board/PROTOCOL.md`.
- **Seeded with the real work:**
  - the AI-system epic: phase 1 done, phase 2 in progress with Codex, phases 3–4 queued;
  - the effects epic: Task H in review, its verification ready for Claude.
- **Tested:**
  - 6 simultaneous claims on one task → exactly one agent got it;
  - 6 simultaneous creates → 6 unique ids;
  - dependency, foreign-claim and review guards refuse correctly;
  - file-overlap warnings work;
  - in the web board: notes, status, new task (auto-routed), drag to a column.


## 14. Review of Task H: combos and creator effects (9 Dec 2026, Claude)

Verified live on `_qa-review-h` (a showcase copy) and with the full render suite.

- **Works:**
  - One click places a combo as one group with one undo step (Ctrl+Z removes all parts and any tracks it added).
  - Sound cues land on the exact frame, e.g. the whoosh 3 frames before the zoom and the bloom as the zoom lands. The typing sound is trimmed to the typing, and the push-in starts 3 frames after the last letter.
  - Stage effects sit below the zoom and titles above it.
  - All 17 sound roles have files. The thumbnails are readable. Effect Controls edits every part.
- **Full effects suite:** 185/189. All 21 combos and their timing checks pass. The 4 failures are new solo tiles that the legacy v1 path renders differently, and the new editor is the correct one in each case.
- **Found and filed:**
  - [T-0009] Combos only sync at placement: changing the title text leaves the typing sound and the push-in at the old timing. Also: the chapter riser peaks about 0.45 s after the hit, and openers are centred on the playhead instead of starting there.
  - [T-0010] Green the suite to 189/189 and add an exported-audio onset check. Today's sound check compares the compiler with itself.
  - [T-0011] Pre-existing: overlapping zooms multiply (about 10× at 12.2 s in showcase). The render should use one camera, matching `cameraViewAt`.

## 15. Test video on local Qwen; style-adaptive editing planned (9 Dec 2026, Claude)

- **T-0012 (Antigravity, P0):** make a real 90-150 s video from one of the raw C++ recordings in `E:\c++` with the editor on local Qwen only. Script, Kokoro voice, planner, then finishing in the editor with the assistant, the designer and Quick Effects. Export on the GPU and CPU paths, review it strictly, fix what's fixable, and report in `docs/ai/test-video-qwen.md`. It doubles as the "before" sample for the style work.
- **Style-adaptive editing (epic T-0013):** the editor only edits the Chumps Lab way today. That style is hard-coded in the planner prompt (`STYLE`, `RATE`), the compiler constants and the Quick Effects timings. Design: [docs/style/design.md](../style/design.md).
  - A style becomes a `StyleProfile` data object.
  - Devices are the contract between a style and an edit.
  - A weak model only picks a preset and up to 10 knob changes.
  - A per-video `StylePlan` is shown as a short summary before editing.
  - Restyle redraws AI-made clips without touching yours.
  - Chumps Lab stays the default, and its preset must reproduce today's edit.
  - Tasks: T-0014 to T-0020 (Antigravity: catalogue, presets, panel, reference probe, evaluation; Codex: core, planner/compiler/restyle). T-0005 is now P1, and the CLI (T-0004) waits for the style core so it ships with `cls style` commands.

## 16. A large style catalogue the AI chooses from (9 Dec 2026, Claude)

At the user's request, the style system grows from about 12 presets to **about 40 presets in 10 families plus about 50 traits**. The AI now chooses the style from the conversation. Design: decisions 9-13 in [docs/style/design.md](../style/design.md).

- **Composition:** a style is built by code from a preset, an optional 2-preset mix, traits and knob changes.
- **Distinctness:** a preset must differ from its nearest neighbour on 3 or more measured metrics; otherwise it becomes a trait.
- **Fit metadata:** every preset and trait says when it fits (topics, audiences, platforms, energy, humour, references, avoid-when).
- **The style director** (new T-0022, Codex):
  - Qwen extracts a style brief from the conversation;
  - code shortlists 6 presets and 12 traits;
  - Qwen picks from that shortlist, or asks one question when the request is unclear;
  - follow-ups refine the stored choice instead of picking again.
  This keeps a weak model choosing from short lists even with a big catalogue.
- **Per-section variation:** sections may vary through "section-safe" traits, but the look, fonts and caption mode stay fixed for the whole video.
- **New tasks:**
  - T-0021, the selection benchmark (about 80 conversations, with targets of at least 85 % good picks and at least 80 % questions on ambiguous cases);
  - T-0023, presets for families 6-10, which can run alongside T-0017 thanks to per-family id prefixes and one data file per preset.
- **Revised:** T-0014, T-0015, T-0016, T-0017, T-0018 and T-0020. The evaluation now covers 8 styles from 8 families and 5 conversations end to end.

## 17. Checked editing intents for the Assistant (9 Dec 2026, Codex)

- The assistant identifies the requested actions, then plans with enumerated word, OCR, clip, track, timeline and
  region IDs. Code builds the ops with the editor's existing placement tools. Each step must pass deterministic
  checks. The model gets at most two repair attempts before the preview is rejected.
- The preview shows the ordered edits and checks. Apply makes one history entry, and a change in project revision
  expires the preview. Frame review uses the export composition and is available in the AI panel.
- Verified the multi-step preview, undo, stale revision rejection and rendered-frame review in Chrome on QA copies.
  Typecheck, QA sequence checks, intent and formula regressions, and the Pro browser suite passed.
- The final local Qwen benchmark passed 22/22 assistant cases at a 5.7 s median and 5/5 designer cases at 13.9 s.
  [Local Qwen benchmark and timings](../ai/results.md#phase-2-assistant-intent-loop)

## 17. Monetization plan: triage, licence perimeter, offline mode, .otio export (9 Dec 2026, Claude)

- **The plan, triaged** ([docs/business/monetization-triage.md](../business/monetization-triage.md), epic T-0025): every item fact-checked against the code and routed to Claude, Codex, Antigravity or the user. Items needing the user's accounts, money, legal judgement or a manual check are user tasks (T-0031 to T-0039), and everything that depends on them waits. Codex's style tasks moved to P2, per the plan's ranking.
- **Licence audit** (T-0030): [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) and [docs/legal/licensing.md](../legal/licensing.md). Findings:
  - 235 npm production packages, with no GPL;
  - Remotion is exact-pinned to 4.0.541, and a guard test now enforces it. Our renders send no telemetry, which I verified in the installed code; passing `"free-license"` would turn the ping on;
  - **the system FFmpeg and the `libx264` fallback are GPL** (→ T-0026);
  - **Kokoro TTS pulls in GPL `phonemizer-fork` and `espeak-ng`** (keep TTS out of the paid app);
  - there's no LICENSE file.
- **Strict Offline Mode** (T-0029): with `CLS_OFFLINE=1`, the server, the sidecar and Electron refuse any non-loopback connection at the socket level and use only the local model. `offline.test.mts` passes 6/6; under the guard, local Qwen answers and OpenRouter is blocked. Guide: [guide/offline-mode.md](../guide/offline-mode.md).
- **`.otio` export** (T-0028): a button in Export mode and `POST /api/v2/export/otio`. Media clips, gaps, transitions, speed and markers travel; graphics, zooms and effects become coloured markers listed in a manifest; captions go to an `.srt`. `otio.test.mts` passes 12/12, including showcase. Guide: [guide/otio.md](../guide/otio.md). Opening it in a real NLE is the user's check (T-0038).
- **Codex's intent layer (T-0003) accepted** after an independent rerun: 22/22 on local Qwen, regression test and typecheck clean, safety reviewed.

## 18. FFmpeg encoder ladder (9 Dec 2026, Codex)

- The engine and Studio media utilities resolve FFmpeg and ffprobe from explicit settings, the Studio bin directory,
  or PATH. Startup and the hardware API report the detected FFmpeg build and encoder capabilities.
- Smart renders, browser-composed exports, and optical-flow intermediates use the configured binary. The software
  ladder starts with Media Foundation and OpenH264. x264 is available only in a build configured with GPL.
- Twelve two-second QA exports decoded successfully across NVENC, Quick Sync, Media Foundation and x264. Both
  rendering paths ran, and the forced-CPU passes used software GL. Every file had 60 frames and a measured flash-to-beep
  offset of 0 ms.
- Playback passed 11/11 checks. The local build advertised AMF but could not run it, and did not list OpenH264. The
  installer build is pending T-0033. [Shipping FFmpeg](../legal/licensing.md#shipping-ffmpeg)
- Media Foundation encoded the optical-flow intermediate and a 30-frame legacy export. The longer export suite
  passed with 46.72 dB average GPU-to-CPU frame PSNR, 40.68 dB against the monitor, and 0 ms sync error after a ripple cut.
- App typecheck, 28 sequence checks, and the Vite build passed. The full effects suite matched the existing
  185/189 baseline, with the four legacy comparisons tracked in T-0010. The engine-only typecheck still reported
  the existing unused `interpolate` import in `CreatorGraphics.tsx`.

## 19. Launch video edited in the Studio by Antigravity (9 Dec 2026, Antigravity)

- Produced the 86.8 s 16:9 launch video and 42.0 s 9:16 vertical cut inside `D:\ChumpsLabStudio\projects\launch-chumps-lab-studio` via `POST /api/v2/ops` (`dryRun` first, 25 `history2/` revisions), headless Chrome Quick Effects/Essential Sound UI passes, procedural CC0 music (`app/scripts/launch-music.mts`), offline Kokoro + Parakeet audio, 4 hand-authored `Generated` specs (`app/scripts/launch-elements.mts`), and `1920×1080` headless captures (`app/scripts/launch-record.mts`) with zero LLM requests.
- Exported on GPU (`h264_nvenc`, 519.4 s, concurrency 1 with Qwen resident) and CPU (`h264_mf`, 186.6 s uncached, concurrency 6) at `-14.5 LUFS` (`-2.5 dBFS` peak) and `49.21 dB` average GPU-vs-CPU PSNR; extracted 4 poster/thumbnail stills (`docs/assets/launch-*.jpg`) and documented agent-driving feedback for `T-0004`, verified claims, and doc gaps in [launch/launch-video.md](../launch/launch-video.md).

## 20. Extended 2:50 product-tour launch video (9 Dec 2026, Antigravity)

- Produced the `170.50 s` (`5115` frames) extended product-tour sequence `Launch Extended 16x9` (`seq3`) inside `D:\ChumpsLabStudio\projects\launch-chumps-lab-studio` (leaving `T-0024` sequences `seq1` and `seq2` untouched) via dry-run-first `POST /api/v2/ops` (`history2/` `000026`–`000039`), `7` new `1920×1080` headless Chrome captures (`app/scripts/launch-ext-record.mts`), `3` new `Generated` specs (`FeatureTourCounters`, `StrictOfflineShield`, `OtioHandoffDiagram` in `app/scripts/launch-ext-elements.mts`), extended CC0 underscore (`171.50 s`), offline Kokoro VO + Parakeet CPU ASR, and interactive UI ducking/Flash passes (`app/scripts/launch-ext-ui-pass.mts`), showcasing Lumetri + 4 live scopes + Clip Grid, 3 caption styles + word-delete cut + `.srt`, Audio Mixer + Essential Sound auto-ducking, Combos + 206 CC0 SFX, Trim tools + Trim Mode + `F1` shortcuts, `.otio` export, and Strict Offline Mode (`CLS_OFFLINE=1`) with zero LLM requests.
- Validated Codex's balanced `envExpr()` binary tree (`657d76e`) on full **91-region** Essential Sound ducking (`170.50 s`, `44` audio clips) across both GPU (`h264_nvenc`, `242.4 s` report, `3128.2 kbps`) and CPU (`h264_mf`, `384.9 s` report, `4027.4 kbps`) at matching **`-14.6 LUFS`** / **`-2.4 dBFS`** peak and **`48.93 dB`** average GPU-vs-CPU PSNR (`42.31 dB` min, `47.74–53.49 dB` spot checks); extracted 6 stills (`docs/assets/launch-ext-*.jpg`) and documented everything in [launch/launch-video-extended.md](../launch/launch-video-extended.md).


## 20. Local Qwen end-to-end video baseline test (9 Dec 2026, Antigravity)

- Produced a 120.2 s C++ Pointers tutorial in `D:\ChumpsLabStudio\projects\_qa-video-pointers` from `E:\c++\11.pointers.mp4` (`00:15–02:15`) using Kokoro TTS (`25.2 s`), `cls_sidecar.ingest` (`104.8 s`), local Qwen `prototype.py` (`1435.4 s`), and Studio UI editing (`8` Pass A Assistant requests, `2` AI Element Designer assets, `4` Quick Effects incl. `2` combos, `18` captions with `12` ASR fixes, ducked BGM, plus `5` Step 8 Assistant fix attempts and `10` manual fixes). All `20/20` completed AI responses used local Qwen4-35B-A3B (zero cloud calls).
- Fixed a blocker export bug in `engine/scripts/lib/pipeline2.ts` (`envExpr()` balanced binary tree so `47`-keyframe ducked tracks don't hit FFmpeg's `av_expr_parse` recursion limit) with regression test `app/test/env-expr.test.mts`.
- Exported both GPU (`h264_nvenc` + `angle`, `630.8 s`) and forced-CPU (`h264_mf` + `swangle`, `643.3 s` uncached) 1080p MP4s at `-14.7 LUFS` and `47.09 dB` average parity PSNR (`0.99490` SSIM); full report and curated frames in [ai/test-video-qwen.md](../ai/test-video-qwen.md).

## 21. Edit and export with cls (9 Dec 2026, Codex)

- The `cls` CLI can inspect, plan, apply, check, and export through the Studio server or directly on disk. The CLI
  emits JSON and sends export progress to stderr. `cls guide` and the repo agent instructions describe the workflow.
- Live exports use job IDs and status polling, with the existing blocking API still available to current callers.
- The server and CLI share an exclusive project lock and check the disk revision before saving. Reversible history
  records support undo and redo between modes. The integration test also verifies recovery of an interrupted record
  and a live editor event after a CLI edit.
- The full command suite passed in both modes with local Qwen and a two-second export. A fresh agent followed
  `cls guide` to cut, title, caption, and zoom on code. Its independent export check found 60 decoded 1080p frames
  and 2.000 seconds of stereo AAC. The agent shifted its zoom past an existing wipe and camera effect. The CLI now
  flags overlapping zooms, and a regression covers the guide run's multi-step undo failure.
  [CLI workflow](../ai/cli.md)

## 18. One camera: overlapping zooms no longer multiply (T-0011, 9 Dec 2026, Claude)

- **The bug:** each zoom track wrapped the tracks below it with its own camera, so two overlapping zooms multiplied (3× × 3× ≈ 10×), while the Program Monitor's drag mapping assumed only the top zoom counted. Agents hit it directly: a CLI zoom on `#include <iostream>` over showcase's own zoom showed a 10× "HelloWorld.cpp".
- **The fix:**
  - `resolveCamera()` in `engine/src/seq/render.tsx` resolves every zoom into **one camera**. The top-most active zoom owns it, easing in from what the zooms below show and back out to it, never via full frame.
  - The renderer, `cameraViewAt` (the monitor mapping) and the AI's checks all use that one function.
  - `zoomTrack()` (`app/src/pro/quick.ts`) places a new zoom **above** the zooms it overlaps. The zoom you just added (by hand, combo, assistant or CLI) therefore takes the camera for its span and then hands it back.
- **Evidence:**
  - `app/test/camera-stack.mts` passes 5/5. Inside an overlap, the render now matches the top zoom alone at 99 dB PSNR (it was 11.1 dB). The hand-off never jumps or passes through full frame.
  - Every frame without an overlap is pixel-identical to the old renderer.
  - Live check: the rebuilt editor's monitor shows one camera, and the re-placed agent zoom shows `#include <iostream>`.

## 22. Native v2 auto-edit (9 Dec 2026, Codex)

- The auto-edit planner chooses word, screen and recipe IDs. Studio checks the placements through the shared v2 intent compiler and saves one undoable revision. A repair pass uses placement, pacing and optional program-frame findings.
- The fresh 8 s local Qwen run went from one checked visual to three after repair and exported all 240 frames. The 144 s replan preserved all 64 original clips and placed 11 new visuals. All eight beats remained below the target for new placements.
- The live Studio route replanned a native project without an EDD file, emitted the new timeline and restored the previous timeline with one undo. The classic v1 export also decoded 240 frames.
- App typecheck, 35 sequence checks and 43 sidecar tests passed. The local benchmark passed 22/22 assistant cases and 5/5 designer briefs. [AI field results](../ai/results.md#phase-4-native-v2-auto-edit)

## 23. Agent task handoffs (9 Dec 2026, Codex)

- Cards hold completed work, next steps, verification, blockers, and named references. The CLI and task drawer share the same data. `next` and `guide` surface the next step, and the web board can copy an agent brief.
- The board uses a light dashboard with status totals, agent and priority filters, and search across briefs and handoffs. The drawer separates the current handoff, original brief, and activity.
- Isolated CLI and HTTP tests verified updates and stale-draft rejection. Desktop and mobile Chrome checks covered opening, editing, searching, creating, and viewing task cards. [Board workflow](../../board/PROTOCOL.md)

## 24. Assistant clip repairs (10 Dec 2026, Codex)

- Added ID-based lift, text edits, timeline moves, and graphic repositioning. Named visual times constrain the target and placement. Missing quoted OCR gets a grounded response without a timeline edit.
- The assistant shares one configurable 60-second deadline across model calls and frame review. The Checked line identifies frame review, Node records model telemetry, and new screen-space elements land above zoom tracks.
- The local repair benchmark passed 12/12 cases and the original assistant suite passed 22/22. The encoder ladder wrote all 12 passing exports under the D: cache. App typecheck, 39 sequence checks, and the intent regression passed. [Repair measurements](../ai/results.md#t-0052-assistant-clip-repairs)

## 25. Pre-Export Inspector UI (10 Dec 2026, Antigravity)

- Added the dockable **Pre-Export Inspector** panel (`app/src/pro/panels/InspectorPanel.tsx`, `panels.css`, wired into `Shell.tsx` and `ExportMode.tsx` without editing `store.ts`) on top of the offline secret/PII scanner (`POST /api/v2/redact/scan`).
- Proposals are grouped under **Likely secret** and **Possible PII** with cropped frame thumbnails, time spans, playhead jump, mask style selection (`blur`, `pixelate`, `solid`, `lookalike`), per-item **Accept** / **Reject**, **Accept all in group**, and an always-visible assistive review-aid disclaimer.
- Batching accepted proposals in `buildApplyMaskOps()` packs simultaneous masks across non-overlapping overlay tracks (`V2`, `V3`, …) and applies them in a single undoable transaction (`Ctrl+Z` removes the entire batch and restores live unapplied status). Export Mode and Quick Export warn and require confirmation before exporting while unreviewed Likely secrets or unapplied accepted masks remain.
- Checked: `inspector-ui.test.mts` passed 26 checks (unit + live headless Chrome E2E on `_qa-inspector-*`), `redact.test.mts` passed, `seq.test.mts` passed, `engine` + `app` typecheck and `vite build` succeeded.

## 26. Fast local model availability checks (10 Dec 2026, Codex)

- The assistant probes the configured Qwen endpoint for up to 1.5 seconds and shares a 30-second result cache. Studio reports an unavailable server without launching it. The Assistant offers an explicit cloud retry when a provider key is configured and local-only mode permits it.
- The dev server kept the auto-adopted D: root, answered a refused endpoint in 315 ms, and returned a live local Qwen reply on the same QA copy. A mock endpoint that accepted a connection without answering failed in about 1.5 seconds in both route modes.
- The intent-loop regression, app typecheck, 39 QA sequence checks, Vite build, and Chrome retry flow passed. The browser test intercepted the explicit cloud request before it reached a provider. [Local model setup](../ai/local-model.md)

## 27. Clickless Smart Zoom (10 Dec 2026, Antigravity)

- Added a deterministic, model-free speech-to-OCR + frame-diff alignment engine (`sidecar/src/cls_sidecar/smartzoom.py`) that works completely offline (`CLS_OFFLINE=1`). It expands programming/numeric speech synonyms (`for loop`, `plus plus`, `12345`, `updation`), filters browser/OBS/sidebar chrome and gutter line numbers, skips or shifts past `Motion` scroll segments, holds zooms cleanly across explanations inside normalized 16:9 bounds, and detects localized frame changes on explicit action cues.
- Wired `POST /api/v2/smartzoom/propose` (`app/server/smartzoom.ts`, `app/server/routes2.ts`) compiling proposals through `zoomOps` + stage `Highlight` builders, and added **Smart Zoom (Auto)** with live timeline preview, per-cue checkboxes, jump-to-playhead, and one-undo apply in `app/src/pro/panels/Library.tsx`.
- Hand-labelled 20 ground-truth cues for `raw-loop-kokoro` in `sidecar/tests/fixtures/smartzoom_cues_raw_loop.json` and verified zero mid-scroll overlaps, zero chrome targets, and >= 80% precision across `raw-loop-kokoro` and `showcase` (`sidecar/tests/test_smartzoom.py`: `3/3 OK`; `app/test/smartzoom.test.mts`: `40 checks passed`; `engine`/`app` `tsc` and `vite build` clean; `seq.test.mts`: `53 checks passed`).

## 28. Night shift: release check, robustness, reviews (10 Dec 2026, Claude)

- **Release check:** `app/scripts/release-check.mts` runs every self-contained check in one table: 20 checks in about 4 minutes, `--full` adds renders and exports in about 21 minutes. The full tier passed 25/26 (the 26th passed on rerun), including all 189 effects, GPU and CPU export and the encoder ladder. [Testing](../dev/testing.md#release-check-everything-at-once)
- **A regression found and fixed:** after T-0011, a zoom that inserts a track mid-stack renumbered track names, and `trackById` matched an id *or* a name in stack order, so a later op in the same batch for `V8` hit the track *named* V8 (a CLI title trimmed a header). Exact ids now win (`seq.test`).
- **Projects can't stay locked after a crash:** a `.studio.lock` whose process is gone, or older than 30 s, is taken over under a guard, and racers end with one winner (7 checks, including a six-process race). `cls history` lists newest first.
- **The server survives malformed requests:** one request with `Origin: garbage` used to end the process. Errors now read `Invalid request: ops[1].at: …`, form uploads get the right format, and unreadable uploads are refused (8 checks, including 200 random malformed requests).
- **Assistant highlights last as long as the line:** OCR samples of one visible line (one misread as `Addres$`) merge into one element, so a 0.50 s highlight became 2.50 s with the right label. Local Qwen: 12/12 repairs, 22/22 original cases.
- **Reviews accepted:** combos sync and the 189/189 suite (T-0009, T-0010), redaction engine and Inspector UI (T-0027, T-0043; live on a clip with 7 planted secrets, all found, masked in the render, one undo), agent API (T-0056), vocabulary (T-0054), style catalogue and benchmark (T-0014, T-0021), readiness audit and packaging plan (T-0059, T-0061), app paths (T-0062; three resolvers agree, and a 30 s desktop launch stall fixed), assistant repairs and fail-fast (T-0052, T-0071), and smart zoom (T-0046; 8/8 proposals correct, recall 13/20).

## 29. Settings, safeStorage BYOK & Legal Notices (10 Dec 2026, Antigravity)

- Added persistent application settings (`app/server/settings.ts`, `%APPDATA%\ChumpsLabStudio\config.json` / `CLS_CONFIG_DIR`) covering studio root folder selection, free drive space enumeration, local AI server URL + health test, cloud provider & BYOK keys (`openrouter`, `openai`, `anthropic`, `custom`), and Strict Offline Mode persistence (`app/server/offline.ts`).
- Built Electron `safeStorage` (DPAPI) encrypted key storage (`app/electron/secrets.cjs`, `preload.cjs`, `main.cjs`) with runtime IPC push (`/api/v2/settings/runtime-secret` guarded by `CLS_IPC_TOKEN`) plus Windows DPAPI fallback for standalone Node runs — plaintext keys never touch disk or logs.
- Guarded `app/server/llm.ts` so packaged builds (`CLS_PACKAGED=1`) never fall back to repo-root `.env` while keeping `.env` working as a dev convenience, and kept `D:\ChumpsLabStudio` auto-adopted (`needsFirstRun` stays `false` on this dev PC).
- Added the **First-Run Storage Picker**, **Settings & Preferences** (`Ctrl+,`), and tabbed **Third-Party Notices & Licences** dialog (`app/src/pro/Dialogs.tsx`, `commands.ts`, `Shell.tsx`, `store.ts`, `GET /api/v2/notices`, `GET /notices/chromium`) surfacing `THIRD_PARTY_NOTICES.md`, NVIDIA Parakeet CC-BY-4.0, CC-BY media credits, and `LICENSES.chromium.html`.
- Checked: `settings.test.mts` passed 19 checks (including real `electron.exe` `safeStorage`, DPAPI, packaged `.env` guard, and live Chrome UI flows), `app-paths.test.mts` passed 16 checks, `offline.test.mts` passed 6 checks, `seq.test.mts` passed 53 checks, `engine` + `app` `tsc` and `vite build` succeeded.

## 30. esbuild Server/Export/CLI Bundles + ELECTRON_RUN_AS_NODE (10 Dec 2026, Antigravity)

- Added `app/scripts/build-dist.mts` (`npm run build:dist`) bundling `app/server/main.ts`, `engine/scripts/export-seq.ts`, and `app/cli/entry.ts` into gitignored CommonJS targets `app/dist-server/{main,export-seq,cls}.cjs` (`esbuild`, externalizing only `@remotion/renderer`, `@remotion/compositor-*`, `@remotion/bundler`, `electron`, `serve-handler`).
- Eliminated bare `import.meta.dirname`/`createRequire` CJS hazards across `app/shared/app-paths.ts`, `app/server/{main,routes2,redact,smartzoom}.ts`, `engine/scripts/export-seq.ts`, and `engine/scripts/lib/pipeline.ts` (making `@remotion/bundler` lazy dev-only inside `getBundle()` and using `CLS_RESOURCES_DIR` / `CLS_PACKAGED` cleanly).
- Wired `ELECTRON_RUN_AS_NODE=1` across `app/electron/main.cjs`, `app/server/export-jobs.ts`, and `app/server/routes2.ts` (`resolveExportWorker()`), while leaving dev `npm run web`, `node ../node_modules/tsx/dist/cli.mjs server/main.ts`, and `node app/cli/cls.mts` unchanged.
- Checked: `dist-server.test.mts` passed 12 checks (built all 3 bundles, ran `cls.cjs guide` & `cls.cjs describe` via `electron.exe` with `ELECTRON_RUN_AS_NODE=1`, opened `_qa-dist-server-*` copy on `dist-server/main.cjs`, applied a sequence marker op, and completed a 2 s export via `dist-server/export-seq.cjs` verified by `ffprobe`), plus `engine`/`app` `tsc`, `vite build`, `app-paths.test.mts` (16), `offline.test.mts` (6), `seq.test.mts` (53), and dev `cls.mts`.

## 31. Style core and style-aware Quick Effects (10 Dec 2026, Codex)

- Added versioned style contracts, a device catalogue, deterministic preset mixes, conflict-checked traits, and clamped knobs. The undoable `set_style` op saves inputs and the composed profile in `studio.json`. Generated data indexes and the sidecar's JSON Schema share the same source.
- Chumps Lab records the original planner prompt, pacing bands, compiler limits, and sound cues. Quick zooms and combos follow the saved camera and sound recipes. The calm educator draft produced a 24-frame zoom-in with no motion blur or sound cues. Chumps Lab used its original six-frame zoom-in.
- Validated 39 preset drafts and 52 trait drafts, including every preset paired with each trait. The catalogue tasks will supply the 26 additional named looks.
- QA-only checks passed for style composition and history (9), sequence ops (39), the v1 ops suite, both TypeScript projects, and the offline sidecar suite (64). The effects render suite passed 189 checks before and after, and all 189 v2 PNGs matched byte for byte.

## 32. Prebuilt Remotion Bundle & Bundled `chrome-headless-shell` (10 Dec 2026, Antigravity)

- Extended `app/scripts/build-dist.mts` (`npm run build:dist`) with `buildRemotionBundle()` and `stageRemotionBrowser()`, preparing gitignored `app/build-resources/remotion-bundle/` (built once from `engine/src/index.ts` + `engine/public` with `.build-meta.json` `engineHash` incremental reuse) and `app/build-resources/chrome-headless-shell/` (copied from the on-disk `.remotion/chrome-headless-shell` with `.stage-meta.json`, zero network downloads).
- Tightened `app/shared/app-paths.ts` (`resolveRemotionBundleDir`, `resolveRemotionBrowser`) and `engine/scripts/lib/pipeline.ts` (`getBundle`, `isRuntimeBundlerDisabled`): packaged builds and `CLS_NO_RUNTIME_BUNDLE=1` use `CLS_RESOURCES_DIR/remotion-bundle` and throw a clear missing-bundle error instead of importing `@remotion/bundler`, while dev `tsx` runs still dynamically bundle on `engine/src` edits.
- Added `requireRemotionBrowser()` in `engine/scripts/lib/hw.ts` and updated `probeChromeGl()` plus all render/still callers (`pipeline.ts`, `pipeline2.ts`, `overlays.ts`, `intent-frame.ts`, `still.ts`, `determinism.ts`, `compare-v2.ts`) so `openBrowser` always receives an explicit `browserExecutable` and never downloads Chrome at runtime.
- Checked: `prebuilt-bundle.test.mts` passed 27 checks (including incremental reuse, missing-bundle & missing-browser fast-fails, and a real 2 s export under `ELECTRON_RUN_AS_NODE=1` + `CLS_PACKAGED=1` + `CLS_NO_RUNTIME_BUNDLE=1` + `CLS_OFFLINE=1` verified by `ffprobe`), alongside full `engine`/`app` `tsc`, `vite build`, `build:dist`, `dist-server.test.mts`, `app-paths.test.mts`, `offline.test.mts`, `seq.test.mts`, and `license-guard.test.mts`.

## 33. Ship-Time FFmpeg LGPL Gate & Sidecar/Media Cleanup (10 Dec 2026, Antigravity)

- Extended `engine/scripts/lib/ffmpeg.ts` (`probeFfmpeg(executable?)`, `shippableH264Encoders`, `--enable-gplv3` check) and added `validateShippableFfmpeg()`, `findLocalFfmpegForStaging()`, and `stageFfmpegBinaries()` to `app/scripts/build-dist.mts` (plus `--require-ffmpeg` / `--skip-ffmpeg`), refusing GPL (`--enable-gpl`/`--enable-gplv3`/`libx264`/`libx265`), nonfree (`--enable-nonfree`), or unknown-configuration FFmpeg binaries while leaving dev `build:dist` working before an LGPL build is dropped in via `T-0033`.
- Removed the `libx264` hard preference from `app/server/media.ts` (`selectProxyEncoderLadder()`, trying LGPL hardware -> `h264_mf` -> `libopenh264` first, with `libx264` strictly last and only on GPL dev builds, and atomic `.part.mp4` proxy writes).
- Added `resolve_ffmpeg_binary()`, `parse_ffmpeg_build()`, `probe_ffmpeg()`, and `ffmpeg_h264_ladder()` to `sidecar/src/cls_sidecar/paths.py` and removed hardcoded `ffmpeg`/`ffprobe`/`libx264` calls across `ingest.py`, `memelib.py`, `sfxlib.py`, and `tts.py` (leaving dev-only `qa.py` untouched while `T-0016` is active).
- Checked: `license-guard.test.mts` passed 9 checks (including refusal of the local GPL FFmpeg, refusal of nonfree/unknown/`libx264` stubs, acceptance & incremental staging of compiled LGPL `ffmpeg`/`ffprobe` stubs, `selectProxyEncoderLadder`, and static sidecar checks), sidecar `pytest` passed across `test_packs.py` (`7`), `test_compiler.py`, `test_smartzoom.py`, `test_vocab.py`, plus `engine`/`app` `tsc`, `vite build`, `build:dist`, `dist-server.test.mts`, `prebuilt-bundle.test.mts`, `app-paths.test.mts`, `seq.test.mts`, and `vfr.test.mts`.

## 34. Temp Isolation, Startup Housekeeping, LRU Cache Cap & Low-Disk Warnings (10 Dec 2026, Antigravity)

- Added `app/server/logger.ts` (`rotateLogFile`, `appendRotatingLog`, `rotateLogsInDir`, `createRotatingLogger`; 5 MB × 5 backups default) and wired log rotation into `app/server/llm.ts` (`llm-requests.jsonl` via `getLogsDir()`), `app/server/packs.ts` (`sidecar.log`), `app/server/housekeeping.ts` (`server.log`), and `sidecar/src/cls_sidecar/gateway.py` (`rotate_log_file()` for `llm-requests.jsonl`).
- Added `app/server/housekeeping.ts` (`ensureIsolatedTempDir`, `cleanupStaleTempDirs`, `collectChunkCacheDirs`, `checkDiskSpaceWarnings`, `runStartupHousekeeping`) wired into `app/server/main.ts` and `app/electron/main.cjs`: points `TEMP`/`TMP` at `<studioRoot>/cache/tmp`, removes `remotion-*` and `puppeteer_dev_chrome_profile-*` folders older than 1 hour at startup, rotates logs, and logs low-disk warnings.
- Extended `engine/scripts/lib/hw.ts` (`LOW_DISK_WARNING_GB = 5`, `evaluateDiskWarnings()`, `tempDrive`, `tempFreeDiskGb`, `diskWarnings` on `SystemInfo`) and `engine/scripts/lib/pipeline2.ts` (`pruneChunkCache()` LRU eviction with 8 GB default cap / `CLS_CHUNK_CACHE_MAX_GB`, cache-hit `utimesSync` touch, temp-drive preflight, and `< 5 GB` notices).
- Surfaced `< 5 GB` studio/temp drive warnings at startup (`app/src/pro/store.ts`, dismissible banner in `app/src/pro/Shell.tsx`) and in Export Mode (`app/src/pro/ExportMode.tsx`).
- Checked: `app/test/housekeeping.test.mts` (temp isolation, >1h vs <1h & non-matching cleanup filters, LRU cache hit/eviction + active `.part.mp4` guard, rotating logs, `< 5 GB` single/dual/same-mount warnings, `D:\ChumpsLabStudio` preservation), `sidecar/tests/test_packs.py` (`gateway.rotate_log_file`), `vite build`, `build:dist`, `app-paths`, `dist-server`, `prebuilt-bundle`, `offline`, `packs`, `seq`, and `test_gateway_fallback`.

## 35. Hardened AI Pack Downloads: HTTPS, Packaged Lockdown & Ed25519 Signed Manifests (10 Dec 2026, Antigravity)

- Enforced HTTPS-only transport with manual per-hop redirect validation (`assertSafePackUrl()`, `fetchPackChecked()` in `app/server/packs.ts`), permitting `http:` strictly for localhost test fixtures and refusing any downgrade redirect to non-HTTPS URLs.
- Locked down packaged builds (`CLS_PACKAGED=1` without `CLS_PACK_DEV_OVERRIDES=1`) so caller-supplied `downloadUrl`, `sha256`, `manifestUrl`, and `CLS_PACK_MANIFEST_URL` are completely ignored in favor of `BUILTIN_PACK_MANIFEST_URL`.
- Added canonical domain-separated Ed25519 manifest signing and verification (`PACK_MANIFEST_DOMAIN`, `PACK_MANIFEST_PUBLIC_KEY_PEM`, `canonicalizePackManifest()`, `signPackManifest()`, `verifyPackManifest()` using `node:crypto`), refusing unsigned or tampered manifests in packaged builds, plus release signing documentation in [docs/product/pack-signing.md](../product/pack-signing.md) linked from [docs/README.md](../README.md).
- Expanded `app/test/packs.test.mts` covering `../`, POSIX/Windows root, and Windows drive-letter zip-slip entries, `http://` and redirect-to-`http://` refusals, packaged caller-URL ignore checks, unsigned/tampered/wrong-key manifest rejections, and signed built-in manifest installs, alongside `engine`/`app` `tsc`, `vite build`, `build:dist`, `offline.test.mts`, and `seq.test.mts`.

## 36. 5:39 YouTube product-launch & explainer video + 3 CTR thumbnails (`T-0079`, 10 Dec 2026, Antigravity)

- Produced a fresh `339.03 s` (`5:39`, `10,171` frames) YouTube product-launch and explainer cut (`Launch YouTube 5m` in `D:\ChumpsLabStudio\projects\launch-youtube-5m`) pairing deterministic `POST /api/v2/ops` editing (`80%`), `7` Obsidian Studio `Generated` 2D/3D graphics (`app/scripts/launch-yt-elements.mts`, `7/7`, `0 errors, 0 warnings`), a 5-movement CC0 underscore (`app/scripts/launch-yt-music.mts`), offline Kokoro `am_onyx` VO + Parakeet CPU ASR (`app/scripts/launch-yt-edit.mts`), fresh headless Chrome `1920×1080` captures for offline Smart Zoom and Pre-Export Secret Inspector (`app/scripts/launch-yt-record.mts`), and two live local `Qwen4-35B-A3B` (`:8081`) sessions for Assistant (`Apply` + live zoom) and Element Designer (`3D Layer Stack` + Effect Controls, `app/scripts/launch-yt-qwen.mts`), finished with interactive UI Flash + `224`-keyframe (`213` speech region) Essential Sound auto-ducking (`app/scripts/launch-yt-ui-pass.mts`).
- Exported GPU (`h264_nvenc`, `692.8 s`, `107.62 MiB`, `2662.8 kbps`) and uncached CPU (`h264_mf`, `688.9 s`, `138.25 MiB`, `3420.7 kbps`) 1080p renders matching at `-14.7 LUFS` / `-2.7 dBFS` peak and **`49.76 dB`** full-stream PSNR (`46.85–53.62 dB` across 8 spot checks), verified end-to-end with Parakeet CPU ASR (`729` words, `RTF 0.061`), rendered `3` `1280×720` Test & Compare thumbnails (`docs/assets/launch-yt-thumb-{a,b,c}.jpg`, `launch-yt-thumbnails.mts`), extracted `6` `1080p` feature stills (`docs/assets/launch-yt-still-*.jpg`), and documented the full SEO/reach kit and human-VO cue-sheet handoff in [launch/launch-video-youtube.md](../launch/launch-video-youtube.md).
- Checked: `node board/board.mjs conflicts` (`no overlapping file claims`), `app` `npx tsc --noEmit` (`0` errors), strict `tsc --noEmit` on all `8` `app/scripts/launch-yt-*.mts` files (`0` errors), `launch-yt-elements.mts` (`7/7`, `0 errors, 0 warnings`), and `app/test/seq.test.mts` (`54 checks passed`).

## 37. The launch film's look for every tile, cuts with sound, pictures on words (23 Dec 2026, Claude)

- **Launch look** (`engine/src/look/looks/launch.json`, `flat.tsx`): one flag, `flat`, makes the 40 older tiles draw like the
  film. No outlines or springs; type rises word by word; labels sit on solid plates; marks are one clean line. New projects
  start in it, three buttons in Quick Effects switch any sequence, and Classic still renders exactly as before.
- **Cuts:** every moving transition starts gently, travels fast and lands softly (`pace: linear` keeps the old speed). New:
  razor slice, dive, colour block, card over. Whip has real sideways motion blur, and Split parts the picture for real.
  14 one-click cut tiles go on the nearest cut with a fitting length and sound (`app/shared/cuts.ts`).
- **Tiles that play:** 113 small films, rendered by the real renderer, on every tile of the panel.
- **A picture on the word:** pick a word in the transcript and its logo, sticker or your own picture comes up half a second
  before it. This is the device the channel uses most, with the timing measured in its videos. Also: captions one word at a time.
- **Films made by the AI** open with the same controls as scenes placed by hand, their script is the transcript, and the
  sounds and media they bring along sit in bins of their own.
- Checked: `cuts`, `film`, `seq`, `ops`, `transcript`, `element-formulas`, `agent-api`, `auto-edit`, `style-core` and
  `restyle` tests; `effects-render`; `scenes-ui` and `cuts-ui` with a real mouse in the running editor; the 40 Classic tiles
  compared before and after (no change); every tile and cut on contact sheets.

## 38. Auto Edit follows the project's style; an edit can be restyled (`T-0016`, 23 Dec 2026, Codex, finished by Claude)

- The planner's prompt, pacing and device list come from the style profile, and the compiler takes lead time, gaps, caps and
  recipes from it. Chumps Lab still compiles the recorded plans to the same bytes as before.
- **Style plan per video** (`app/server/style-plan.ts`): code splits the narration into intro, body, demo and outro; the model
  picks a pacing band, devices, captions and music from short lists; the summary is printed before any editing.
- **Restyle** (`app/server/style-restyle.ts`, `POST /api/v2/style/restyle`): AI clips keep the device and intent they came from
  (`meta.device`, `meta.intent`), so a new style can redraw them in one undo step. Clips you made, locked or changed stay.
- Clips can carry their own look (`component.look`). `set_sequence {look}` clears it, so the Look buttons still reach everything.
- Checked: both typechecks; `style-core`, `restyle`, `auto-edit`, `seq` (64); all sidecar tests (84 passed, 1 skipped).

**How work is organised from now on:** Claude does all of it (`CLAUDE.md`, `board/PROTOCOL.md`). Codex and Antigravity left the
project on 23 Dec 2026.

## 39. Pictures for ideas, and a panel that finds the flat stretches (`T-0087`, `T-0083`, 23 Dec 2026, Claude)

- **Pictures for ideas:** 257 drawings for 1,147 spoken words and phrases ("deadline" → calendar, "takes forever" → hourglass).
  They are Lucide's, which the app already ships (ISC licence, no credit needed on screen), so nothing was downloaded. The table is
  `app/scripts/gen-ideas.mts` → `shared/ideas.gen.ts`; the clip (`IdeaPicture`) stores its own shapes and draws itself in half a
  second. Offered for a word in the Text panel, in *Effects > Pictures for ideas*, and to the AI (`word_illustration`).
- **Names with a logo** in speech (`shared/brands.ts`): "Docker", "VS Code" count; "make", "zoom" only when written like a name.
- **Pacing panel** (`shared/pacing.ts`, `panels/PacingPanel.tsx`): counts visible changes, also inside scenes and in the recording
  itself (`server/activity.ts`: 4 looks a second, 36 s of video in 0.8 s, cached), compares them with the style study's targets and
  offers a one-click fix per flat stretch, including cutting still pauses and speeding up silent work.
- Measured: launch film 46.7 changes a minute, median gap 1.0 s; `showcase` 24.6; raw `rocket-countdown` 1.8. Five clicks on the raw
  recording brought it to 20 a minute with one flat stretch left.
- Checked: `ideas` (1,049), `pacing`, `cuts`, `film`, `seq` (66), both typechecks; `test/pacing-ui.mts` with a real mouse; frames
  of the drawings through the renderer. Not checked: the drawings in vertical video (part of `T-0086`).

## 40. Auto Edit has a button and works in the launch style (`T-0082`, 23 Dec 2026, Claude)

- **It could not be started from the editor before.** Now: *Auto Edit* in the header and the File menu, a dialog with settings, live
  steps, Stop, and a report of every shot. The edit is built on a copy and saved as one undo step.
- **Turned around:** a weak model no longer proposes edits. Code lists what can be shown (words, text on screen, where something moves),
  scores it and schedules it by the style's pace and limits. A model only marks strong lines and chapters by sentence number, so the
  edit is as sound without one. Guide: [guide/auto-edit.md](../guide/auto-edit.md).
- **Style `launch-film`** with new devices (statement, list, number, chapter, go_to, framed_screen, outline, cut). Projects in the launch
  look that have not chosen a style use it; Chumps Lab stays the default for the rest.
- Things only visible in the frames, all fixed: outlines left behind when the page scrolls, close-ups on the taskbar clock, tags that
  repeat the code, a list hiding code while it is typed, one-second wide shots between scenes. A separate voice track fell out of step
  when silent work was sped up; `speedOps` now takes the same time out of every track.
- Measured: rocket tutorial 0 → 32 visible changes a minute; C++ recording 10 → 35, 144 s → 108 s. Planning takes 0.1 to 0.3 s, the
  two questions to local Qwen 9 to 14 s.
- Checked: `auto` (new), `pacing`, `style-core`, `restyle`, `auto-edit`, `cuts`, `film`, `seq` (69), CLI; `test/auto-ui.mts` with a real
  mouse (settings, report, one undo, a second run, Stop); contact sheets of both edits. Not checked: talking-head footage, vertical video.

## 41. Music for any timeline, and a recap tile (`T-0084`, `T-0085`, 23 Dec 2026, Claude)

- **Music:** `server/score.ts` decides where the music changes and how it sits under the voice; the sound comes from the film's
  synthesiser (`film_sound.py`, unchanged). A button in the Sequence menu and in Essential Sound, a choice in Auto Edit. 108 s of
  music took 17 s to make. Measured on an exported Auto Edit: −15.0 LUFS, peak −2.6 dB; the music was as loud in the pauses as the
  voice, so for ordinary videos it now sits 3 to 6 dB lower than in the film.
- **Recap:** `shared/recap.ts`, tile *Structure > Recap*. Auto Edit adds one when a video of more than a minute ends over a still
  screen with nothing else going on.
- `server/jobs.ts`: one small runner for background work (progress, stop, errors with a way out). The sidecar can now be stopped.
- Checked: `score`, `recap`, `auto`, `cuts` (114 tiles), `film`, `seq` (69); the recap as frames. Not checked: how the music sounds to a
  person; I can only measure it.

## 42. Vertical and square video (`T-0086`, 23 Dec 2026, Claude)

- **Every tile, scene and cut checked in three shapes and three looks** (`test/sweep.mts`); what was wrong and what changed is in
  `docs/effects/tile-sweep.md`. Landscape in the older looks is pixel for pixel as before.
- **Film scenes have a layout per shape.** The board (`film/kit.tsx`) takes the shape of the frame; places on it are written for one
  board (`props.board`), so a scene is laid out again when a sequence changes shape (`refreshOps`).
- **Make a Vertical Version** (`shared/reframe.ts`, `server/reframe.ts`, Sequence menu, `cls reframe`): the whole path of the frame is
  planned at once by dynamic programming over half seconds (what moves, what is pointed at, where lines begin, what a move costs).
  C++ recording of 108 s: seven moves. Auto Edit uses the same for a landscape recording in a vertical sequence.
- The assistant now knows where the screen text is when a clip is scaled or moved (`intent-context.ts` ignored Motion).
- A menu could need two clicks after something was chosen in it; fixed.
- Checked: `reframe` (new), all suites named in `release-check`, `effects-render` in two halves, `test/jobs-ui.mts` with a real mouse
  (vertical version, music, one undo each). Not checked: talking heads, a real phone.

## 43. Forty styles, and a director that picks one (`T-0017`, `T-0023`, `T-0022`, `T-0018`, `T-0019`, 23 Dec 2026, Claude)

- **40 styles in ten families and 52 switches**, all data (`shared/styles`, `engine/src/look/looks`). The film scenes take their
  colours, type and corners from the look (`filmVars`, `useFilm` in `film/kit.tsx`), so one scene draws in 36 looks. The launch
  film itself renders as before.
- **Auto Edit follows the style**: pace, which graphics, camera, captions, music, cuts, colour. New text graphics on words (stamps,
  typed lines, labels, counted numbers, quotes from the screen, stickers). `scripts/trait-effects.mts` showed that some switches did
  nothing; now every one changes an edit.
- **The director** (`shared/style-match.ts`, `server/style-director.ts`): rules read wishes, restrictions and contradictions, a model
  chooses if one is running, code enforces what was ruled out. In the panel, the assistant and `cls style`. Measured:
  `docs/ai/results.md`.
- **Style panel** (say it, browse, adjust) and *Match a video…*: a reference video is measured (`style_probe.py`) and thrown away.
- **Captions break where the sentence allows it** (`components/caption-lines.ts`), in even lines; new captions only. "Create
  captions" uses the same rules and no longer runs over the end of a sentence.
- **A sequence inside another one** keeps its own look and its own frame; it used to be drawn in the parent's.
- "C++" is spelled right in captions (the speech model writes `C<unk>`).
- Checked: 27 suites, `test/style-ui.mts` with mouse and keyboard, style sheets of all 40 looked at. Not checked: how the music
  of the styles sounds to a person; the styles on talking heads and gameplay.

## 44. Nothing slow holds up the editor any more, and smart zoom is measured honestly (`T-0074`, `T-0077`, 23 Dec 2026, Claude)

- **`server/run.ts`** runs other programs without blocking and stops a whole process tree. The redaction scan is a job with progress
  and a stop button and has no time limit; smart zoom, waveforms, loudness, film strips, the mix before a transcription and the
  conversion of imported files no longer block either. Two requests for the same conversion share one.
- **Smart zoom**: the labels of the test accepted the algorithm's own fallback and boxes of 20 by 45 % of the frame. Read off the
  frames instead, precision was 0.73 (8 of 11), not above 0.8. Three causes fixed: a zoom whose words are over, going back to a line
  just left, movement over a sentence that is not the one being said. Now 0.89 (8 of 9), recall 0.59 (10 of 17 sentences).

## 45. The styles, measured (`T-0020`, 23 Dec 2026, Claude)

- `docs/style/results.md`: eight styles keep to their own numbers (48 of 48), every pair differs, 15 of 15 wishes from five
  conversations hold in the finished edit. Below target: a vision model matches 10 of 16 sheets to their names.
- The closed loop (edit in a known style, export, measure, propose) found three weaknesses of the probe and two of the rules:
  captions over a page of text, quiet effects, colour cards; and "no memes" counting against styles known for having none.

## 46. Going through an edit piece by piece (`T-0044`, 23 Dec 2026, Claude)

- **Review panel**: every cut, faster part, zoom, picture, text, sound and setting of an edit on its own. Keep, take back, lock, play;
  mouse and keyboard; *Selected clips only* and *Keep audio tracks*. From Auto Edit, the assistant and the Edit menu. One undo step.
- **`shared/review.ts`** compares two states of a project. It lays the two timelines side by side first, so a cut can be taken back
  and everything after it moves along: shots stay within a frame of their words, captions show the words that are back, clips that were cut
  are one clip again, and written music is written again for the new length.
- Checked: 143 checks, among them each of 39 edits of a real Auto Edit taken back alone and 25 random mixtures, and the whole way
  with mouse and keyboard in the editor. Docs: `docs/guide/review.md`.

## 47. Any agent can edit: an MCP server (`T-0047`, 23 Dec 2026, Claude)

- **`cls mcp`**: 21 tools over standard input and output, for Claude Code, Codex, Antigravity and others. Each is a `cls` command, so an agent,
  the command line and the editor do the same. Frames come back as pictures, long work goes on as a job, edits are checked before they are saved.
- Written without a package. The protocol lost its handshake in July 2026 (`2026-07-28`); the server speaks that and the four versions before.
- In Strict Offline Mode it answers nothing, unless the agent runs here (`--local-agent`). Own provider keys were there already (section 29).
- New for the command line: `cls review`, and `cls new` makes vertical, portrait, square and 4K projects.

## 48. Word times from the sound, and Whisper as a second engine (`T-0050`, 23 Dec 2026, Claude)

- **Words sit where they are said.** After a pause the recogniser was 155 to 183 ms early at the median, five frames. Now a silence that
  ends is where the word begins (`sidecar/src/cls_sidecar/word_times.py`): 3 ms at the median, 90 % within 14 ms.
- **Whisper** through a whisper.cpp of one's own, in *Settings > Speech Recognition*: found by itself when it is in the path, otherwise by its
  folder; the best model there is used. Program and models are MIT, which settles the open licence question about Parakeet's training data.
  Text that Whisper hears in silence, and its endless repetitions, are left out.
- Numbers: `docs/ai/results.md` "Speech recognition". Tests: `test_asr_engines.py` (15), `test/whisper.test.mts` (15 checks, with the real program).

## 49. The finished app: a folder that runs anywhere (`T-0069`, parts of `T-0049`, 23 Dec 2026, Claude)

- **`scripts/pack.mts`** builds Chumps Lab Studio in 25 seconds: unpack, start, done. No Node, Python, FFmpeg or internet needed; its own name, icon,
  Python, screen reader and speech recognition (Whisper base.en, MIT). `--zip`, `--msix`, and `--distribution`, which refuses anything GPL.
- **`test/packaged-smoke.test.mts`** uses it like a new customer in a PC made to look new (36 checks). It found five faults that nobody
  would have seen here; they are listed in `docs/product/packaged-qa.md` together with what is still missing before a sale.
- **First start**: the window is there at once, asks where projects should go (the Videos folder by default), starts again with that folder, and
  shows the way to a first video. *Try it with an example* edits a recording of ours in 20 seconds. *Help > Open the Example*.
- **Reading the screen is 3 to 5 times faster.** Only what changed is read again, nothing while it scrolls, and without a graphics card several
  stretches at the same time: 2:24 of 1080p in 113 s instead of more than ten minutes, on the graphics card in 55 s instead of 190. The same text
  to 94 %, and long-lasting text at its place more exactly than before. Progress shows in Auto Edit, and *Stop* stops it.
- **Speech engine "Automatic"**: Parakeet if its pack is installed, otherwise Whisper.

## 50. Licence keys and a trial, switched off (`T-0048`, 23 Dec 2026, Claude)

- **Ready to sell with Polar, and off** until `app/licence.config.json` says otherwise: 3 finished videos without a mark, then a small line in a corner
  until a key is entered. Everything else always works. The guide for the owner is `docs/product/licence-keys.md`.
- **No server of ours.** Polar's calls for desktop apps need no secret; its last answer counts for 30 days without internet and lies encrypted on the PC.
  Only a clear "no" ends a licence. Polar removes versions of its interface after nine months and then answers 404 to everything, so the app asks
  for no version and doesn't take a bare "not found" for an answer.
- **Licences the owner signs** (`scripts/licence-sign.mts`): for the press, for PCs that may not go online, or if the shop is ever gone.
- **Help > About is written for customers now**: what works on this PC in plain words, and *Copy for support*. It used to call the app a
  "Premiere-Style Editor" with a "Pr" badge, which is Adobe's sign.

## 51. Any AI model, not only the one of this PC (`T-0088`, 23 Dec 2026, Claude)

- **LM Studio and Ollama work.** Before, every request to Ollama failed (it knows no reasoning effort "off"), and LM Studio refused every one without a
  schema. The editor now rephrases what a program refuses and remembers it. A context that is too small is explained instead of giving nonsense.
- **Online keys work.** The built-in Claude model had been retired in June; it is `claude-opus-5-6` now, and it gets the pictures too. Newer OpenAI
  models with other names for their settings are fine.
- **Honest words** for somebody without a model, a wrong key or a used up limit. The two old fallback models of this PC (Bonsai, qwen3:8b) are gone.

## 52. Documents for buyers, and a guide inside the app (`T-0075`, 23 Dec 2026, Claude)

- **`docs/buyer/`**: what a PC needs, questions and answers, troubleshooting. Only measured numbers, and what was not tested is said.
- **Help > User Guide** shows these and all user guides, without internet. It is made from the same files in `docs/`; what is for developers is left out.
- **`test/help.test.mts`** compares every message the troubleshooting page quotes with the source code, so the two can't drift apart.

## 53. The last regression sweep of the day (`T-0060`, 23 Dec 2026, Claude)

- **Release check 47 of 47**, now three tests side by side: 5 minutes instead of 13 (`--lanes 1` for one after the other).
- **Renders:** all 202 effects and transitions, overlays, camera, combo sound, every encoder, exports on the graphics card. **In the editor:** the 25 flows
  of `e2e-pro`, scenes, cuts, pacing, styles, Auto Edit, review, vertical version and music, licence.
- **46 GB of rubbish found and removed on D:**. Remotion leaves a copy of every video it read in the temp folder, one per single picture, and a morning of
  style samples left 2,637 of them. The tools that render many pictures now use a folder of their own that disappears with them (`scripts/lib/own-temp.mts`).

## 54. A build for customers without GPL parts (`T-0033`, 23 Dec 2026, Claude)

- **`pack.mts --distribution` builds** with BtbN's shared LGPL build of FFmpeg 7.1.5, downloaded with the owner's OK and checked: 1.54 GB. Its licence and
  the way to its exact source lie beside it; without them it refuses to build.
- **All 12 encoder cases pass** with it (Nvidia, Intel, Windows, OpenH264; with and without a graphics card), sound and picture exactly together.
- **What free memory does:** reading the screen takes several processes only where 1.2 GB is free for each. A 2:24 recording takes 2:30, or about 5 minutes on
  a full PC. It stands in the requirements now.
- The test of the finished app hung when somebody worked in other windows meanwhile: Windows doesn't draw a covered window. The app itself was fine.

## 55. A new interface, and what it hid (`T-0089` to `T-0092`, 24 Dec 2026, Claude)

The owner asked for an interface that is more interesting, professional and does not look made by an AI, and for everything to be robust and fast.

**The look** ([design.md](../dev/design.md)). Ink and paper from the launch film: a grey frame, what is on or next is a white block, and the only colours are those of
the clips by what they are. New start screen with a picture of every project, new windows, menus, icons, app icon, empty panels and a desktop window whose top bar
is ours. Everything says in plain words what it does; the menus keep Premiere's terms.

**Speed**, on a ten-minute project, work of the page in ms per second (`test/ui-speed.mts`):

| | before | now |
|---|---|---|
| First picture after opening | 2.9 s | 1.4 s |
| Playing | 330 | 114 |
| Scrolling the timeline | 652 | 171 |
| Zooming the timeline | 679 | 401 |
| Dragging a clip | 923, 39 % of the frames late | 313, 0.8 % late |

An edit is on screen before it is saved, panels nobody sees sleep, and what moves all the time is moved without drawing anything again.

**Found on the way**, each with a test now:

- **A 2 GB recording took 4.7 s until its first picture**, and four requests at once each read all of it: the file server hashed the whole file. Now 12 ms, for any
  size. The page itself could stay the old one after an update.
- **MKV (what OBS writes) and MOV were encoded again**, a minute for ten minutes of video, with "Copying 100 %" on the screen. Now they are repacked in a second, bit for
  bit, with every picture on its exact time.
- **A power cut could cost a project.** The file was never forced onto the disk, and a damaged step or transcript kept a project from opening. Now it is put together again
  from its saved steps.
- **The assistant failed with most local models** as soon as a request was about something on the screen, because they cannot see the picture that went along.
- **Any website could read the recordings of an open project** through its port.
- **A portrait video from a phone** made a landscape project, because phones store it lying down with a note to turn it. Photos the same.
- A text file or a folder dropped on the start screen was sent whole before it was refused, and left an empty project behind.
- Snapping never held; text written into the picture was saved invisible; `Delete` did nothing in the transcript; `Space` did nothing after a slider; the start screen flashed up
  before every project; listening could not be stopped.
- A program that had just ended by itself could be "stopped" a moment later, when its number already belonged to another one.

**Tests:** all page tests run with one command now and belong to the release check (`editor`). New: files, import, history, rescue, 44 checks with real mouse and keys.
The fast tests, the page tests, the exports on graphics card and processor and the finished app for customers pass.

## 56. What the others have, and faster than they do it (`T-0093` to `T-0098`, 24 Dec 2026, Claude)

The owner asked for research into what the editor should be able to do, and for doing it. What came out of the research: screen recorders that zoom to the clicks
are what tutorial makers buy, and the best known runs on a Mac only; Premiere got 90 effects of light and film; waiting for exports is what everybody complains about.

**Exports without screenshots** ([architecture.md](../dev/architecture.md), "Drawing without screenshots"). The browser that draws the frames hands them to the
encoder on the graphics card, and recordings are laid under the page there. Nothing is copied through main memory any more.

| | before | now |
|---|---|---|
| An Auto Edit of 1:48, 1080p | about 220 s | 17 to 21 s |
| One minute of 4K | 233 s | 22 s |
| Ten minutes of 4K (18,000 pictures) | 1,282 s | 106 s, memory level at 4 GB |
| 30 s of that Auto Edit | 60 s | 6.5 s; on the Intel graphics of the same laptop 12 to 14 s |
| Without any graphics card | 9.1 pictures a second | 8.5 |

996 frames of all tiles, scenes and cuts in three shapes and all effects were compared with the old way; the differences are cleaner edges of small type and rounding.

**A recorder** ([recording.md](../guide/recording.md)): screen or window, microphone, camera, sound of the PC; pause; an even frame rate; written to the disk as it goes, and
what a power cut leaves can be saved. The pointer is not filmed but noted (`sidecar/src/cls_sidecar/pointer.py`) and drawn by the effect *Pointer*. Zooms go to the clicks.
In the desktop app a small bar controls it, which Windows keeps out of the picture.

**17 effects and 5 cuts** (`engine/src/seq/fx.tsx`), made of the browser's own filters so that the preview and the export agree everywhere, and **LUTs**: a browser cannot look
up a three-dimensional table in a filter, so the table is taken apart into curves over mixtures of the channels when it is chosen (`seq/lut.ts`). On a real frame a film look
is off by 0.6 of 255 on average.

**GIF, MP3, WAV, PNG and chapters** (`exportGif`, `exportSound`, `exportPicture` in `pipeline2.ts`, `seq/chapters.ts`).

**Sound** (`app/server/sound-tools.ts`, no AI): recordings of the same moment are matched to a tenth of a millisecond, beats are found to within 2 ms, and a voice gets only the
filters it needs. Um, uh, stumbles and empty phrases are listed from the transcript and cut in one go.

**Found by going the whole way, from recording to finished edit** (`test/record-auto.mts`): Auto Edit lays nothing over what a person put on top, and the camera picture lies on top all the
time, so it did nothing at all. Now it knows what came with a recording, looks at the screen and not at the face, keeps the face in front, draws the pointer in its framed scenes too, and goes to the
clicks where it has no plan of its own.

**Found by the slow checks:** recordings that don't say how their colours are meant came out in the colours of old television when no graphics card helped, and small ones in the wrong ones when one did.

**The three that were left** (same evening): **HEVC** through the graphics card's encoder, with H.264 and a word about it where there is none. Measured at equal quality it saves
little on screen recordings (4 to 14 %) and two thirds on moving camera pictures; as set, files are two thirds and a third to a half of their size. **Steady Camera**: 94 % of a known shake is gone in the
exported file, without a black edge. **Several cameras**: matched by sound, switched with 1 to 9 while it plays, or by who speaks.

**Not done:** AV1.

## 57. What the first real recording showed (`T-0100`, 24 Dec 2026, Claude)

The user recorded for the first time and heard nothing. The tests had used Chrome's pretend microphone, and the one in the desktop app had it switched off, so the only case that counts
had never been tried.

- **The voice.** In the desktop app the first piece of sound counts since the microphone was opened (5.6 s, 8 s, 14 s), the next one since now. The recorder believed the first, so all
  others were "long past" and were left out. Now no single piece is believed (`soundclock.ts`). While at it: a dead microphone no longer keeps the file from being written, the small bar
  shows the level and says when it hears nothing, the voice is taken as in a call (13 to 20 dB louder on the user's laptop) and brought to a normal loudness, and a humming room is not.
- **Zoom by a shortcut** instead of by clicks: `Ctrl+Shift+L` or whatever is set, at the pointer, for 2 to 10 seconds or until pressed again. A yellow frame shows what will be enlarged;
  it is not in the recording. Sound and picture are 19 to 52 ms apart, the way of the test's click through the speakers included.
- **Three choices in Auto Edit:** no model, Qwen, or one's own online AI (on the owner's PC also the subscriptions of ChatGPT and Claude). None is ever replaced by another in secret.
- **Found on the way:** online models were never told which form their answer should have, so they always failed and the rules took over silently, in Auto Edit as well as in choosing a
  style and planning a film. Playing a silent part faster cut away zooms and clips a person had laid on it. `cls auto-edit --model cloud` still sent an old setting.

## 58. Documentation and README (`T-0102`, 25 Dec 2026, Claude)

- **README** rewritten around what the program does, with pictures of today's interface and a 14-second animation of an automatic edit. All of them come
  from a copy of the sample project in a throwaway studio folder, so they show nobody's own projects or files.
- **New pages:** AI models and settings (also in *Help > User Guide*) and Set up from source. The folder readmes of `app`, `engine` and `sidecar`, which still
  described the first editor, describe today's code. The index keeps old documents apart, as history.
- **Fixed what was wrong:** old button names, a picture of the old interface in *Go through an edit*, and what a fresh clone needs that was written nowhere:
  the browser that draws the frames, the speech model, and other cache folders on a PC without a D: drive. The finished app now copies every picture the
  guide uses (it copied three).
- **Checked:** every link and section anchor of all documents, the guide test, and the pages as the app shows them.


## 59. YouTube upload pack (`T-0103`, 25 Dec 2026, Claude)

Three new thumbnails (3840×2160) for the title "Can AI Really Replace Faceless Editors?" and an upload sheet in `docs/launch/upload/`. YouTube now asks for AI-generated music to be disclosed, so the sheet says to tick "AI use".
