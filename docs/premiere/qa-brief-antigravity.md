# QA and polish brief: make the editor flawless from an editor's point of view

For Antigravity. Goal: every feature of the Premiere-style editor works correctly. That means effects, editing, playback,
export, rendering and AI processing, on a **GPU laptop** (this PC: RTX 5050 8 GB) and on a **CPU-only laptop**. An
experienced Premiere editor should be able to cut a real video in it without hitting a bug, a confusing moment or a
result that differs from what they saw in the monitor.

Read first: `docs/premiere/README.md` (the Premiere reference and plan), `docs/premiere/effects-status.md` (the effects
test harness and what was just fixed), `docs/progress/premiere-remake.md` (what exists).

## Ground rules

- Never print or read `.env` (it holds the API key). Cloud AI is the free tier only (50 requests/day, resets 05:30 IST),
  so don't burn it in loops.
- C: is nearly full: all test media, renders, caches and logs go under `D:\ChumpsLabStudio`.
- Don't kill whatever owns port 8080 (Apache/AgentService). Don't change Windows system or security settings.
- Never edit the user's own projects (`qwen` and anything that isn't `_qa-*`, `showcase` or `demo*`). Test on copies:
  `D:\ChumpsLabStudio\projects\_qa-<name>`.
- One fix per commit, clear message, push to `main` after each finished fix. Run `test/seq.test.mts` and the relevant
  `test/effects-render.mts` filter before pushing anything that touches the engine, `app/shared` or `app/src/pro/quick.ts`.
- You may change any file needed for a fix. Keep the code style (tabs, small helpers, comments that say why).
- Restart the server after changing `app/server` or `app/shared`: `node node_modules/tsx/dist/cli.mjs
  app/server/main.ts` from the repo root (port 4173). Rebuild the UI after changing `app/src` with
  `cd app && npx vite build`, then reload the page.

## How to work

1. **Test** a feature the way an editor would use it: real clicks and keys in the browser at http://localhost:4173, not
   only API calls. `window.__ed` is the store if you need to read state.
2. **Log** every problem in `docs/premiere/qa-log.md` (create it). One row each: ID, area, steps to reproduce,
   expected (what Premiere does), actual, severity (blocker / major / minor / polish), status, fixing commit.
3. **Fix** the root cause, add a regression check where practical, re-test, push, mark the row fixed.
4. Work in priority order: blockers (data loss, crash, wrong export) → wrong results → missing basics an editor reaches
   for → UX friction → polish.
5. At the end, write `docs/premiere/qa-report.md`: what was tested, what passed, what was fixed, CPU vs GPU timings and
   known remaining issues.

## Test material (make it once, keep it on D:)

Create `D:\ChumpsLabStudio\qa-media\`. Real footage is in the existing projects. Fill the gaps with ffmpeg
(`testsrc2`, `sine`, `color`):
- 1080p30 and 4K60 H.264, a 9:16 phone-style clip, 23.976 fps, a variable-frame-rate screen recording, ProRes or DNxHR
  if ffmpeg can make it.
- A 30-minute file (long-timeline and memory test).
- WAV and MP3 audio, a PNG with transparency, a JPEG still.
- **An A/V sync clip:** a white flash plus a beep on the same frame every second. Use it to prove exports keep audio in
  sync to within one frame.

## 1. Feature test matrix

For every item, ask: does it do what Premiere does? Is it discoverable? Does it give feedback? Does undo restore it
exactly? Does the export look identical to the Program Monitor?

**Project and media:** new project presets, import (button, drag-drop, folders), bins, search, sort, list/icon views,
hover scrub, labels, missing/moved media (relink), unusual sources from the test set (VFR, 4K60, 9:16, alpha PNG,
audio-only), and a large project with 200+ items.

**Source monitor:** In/Out, Insert (,) and Overwrite (.), Drag Video/Audio Only, JKL shuttle, frame stepping, Match
Frame (F), source patching and track targeting.

**Timeline editing:**
- Every tool: Selection, Track Select forward/back, Ripple, Rolling, Rate Stretch, Razor, Slip, Slide, Pen, Hand, Zoom.
- Snapping, linked selection, sync lock, lift/extract, ripple delete and closing gaps, Add Edit (Ctrl+K) on targeted vs
  all tracks.
- Nested sequences, copy/paste and paste attributes, markers, In/Out and work area.
- Every op on a multi-track edit with audio, checked for sync after each.
- 300+ clips: scrolling, zooming and dragging must stay smooth.
- Keyboard shortcuts must match Premiere defaults. The list is in `docs/premiere/`; check each one.

**Playback:**
- Real-time playback of 1080p and 4K sequences with effects; frame-accurate seeking; J/K/L speeds.
- Audio stays in sync over a long play; scrubbing is smooth.
- The monitor matches the playhead after workspace switches, panel moves and Trim mode (just fixed; keep it fixed).
- Missing basics to add: a **playback resolution** menu (Full, 1/2, 1/4, like Premiere) so weak laptops can play
  heavy timelines, and a loading indicator instead of a black frame while video buffers.

**Effects and transitions:** see section 3. This is the area the user cares about most.

**Graphics and titles:** Type tool on the monitor, text and shape styling in Properties, Graphics Templates, AI
elements, editing a graphic after placing it, and how it looks in export.

**Audio:** clip gain, volume keyframes, track volume, mute/solo, crossfades (constant power and constant gain),
Essential Sound (dialogue, music, SFX, ambience) with ducking, loudness normalisation on export, the meters, and
audio sync after every kind of edit.

**Captions:** generate from the transcript, edit text and timing, styles, burn-in vs SRT on export, behaviour after
ripple edits.

**AI assistant:** ops are previewed live and applied or discarded; it is clear which model answered. Offline or
quota-exhausted cases must fail gracefully with a human message, never a hang. The local model must not be required
on a CPU laptop (section 2).

**UX across the app:**
- Narrow and small windows: with a ~470 px wide page the Program Monitor's drawing area was only 90×50 px. Set sensible
  minimum sizes, or maximise the monitor automatically while a Quick Effect waits for a drag.
- Keyboard focus outlines, tooltips with shortcuts, a status message for every action, error toasts, empty and loading
  states.
- The first-run Home screen, workspace reset, and no console errors.

**Export:**
- Every preset; Entire / In-Out range; captions burn / SRT / none; loudness target; cancel mid-way; progress and ETA.
- File naming and location; re-export using the cache; a 4K export; a 30-minute export.
- A full disk or missing ffmpeg must give a clear message.
- Proofs per export:
  - frames at 10 timestamps compared with the Program Monitor and with `renderStill` (PSNR, like the effects harness);
  - the A/V sync clip within one frame;
  - audio and video duration equal;
  - `ffprobe` shows the expected codec, size and fps.

## 2. CPU laptops and GPU laptops

Everything must work on both, choosing the best path by itself and saying which one it uses. Current state, all of
it written for this PC:

| Area | Today | Problem on a CPU-only laptop |
|---|---|---|
| Export (`engine/scripts/lib/pipeline2.ts`, used by `/api/v2/export`) | libx264 only, `concurrency: 6`, Chrome `gl: 'angle'` | Too many render tabs for 4 cores or 8 GB RAM; GL may fail without a GPU. No GPU encoding on GPU laptops either: the old `pipeline.ts` had an NVENC path (`hw` option) that never came across. |
| Transcription (`sidecar/src/cls_sidecar/asr.py`, `transcribe(use_gpu=True)`) | GPU by default; a `--cpu --int8` path exists | Callers don't pick the CPU path automatically. |
| Local AI (`app/server/llm.ts`, `llama-server -ngl all -t 8`) | Bonsai 27B wholly on an 8 GB NVIDIA GPU, paths on D: | Unusable without that GPU; must be skipped, not waited on. |
| Preview (Remotion Player in the browser) | Uses the browser's GPU | Heavy effects (blurs, glow, Lumetri SVG filters) may stutter: needs the playback-resolution option. |

Build this:

1. **Hardware probe** (server, cached at startup, `GET /api/v2/system`):
   - NVIDIA GPU and VRAM (`nvidia-smi`), CPU cores and RAM (`os`), free space on the output drive;
   - ffmpeg encoders that actually work (try a 1-second test encode of `h264_nvenc`, `h264_qsv`, `h264_amf`, then
     `libx264`);
   - whether Chrome GL works.
   Show it in an About/Settings panel and on the Export screen, e.g. "Encoder: NVENC (RTX 5050)" or "x264 on CPU, 3
   render threads".
2. **Export:**
   - Encoder setting Auto / GPU / CPU. Auto = first working hardware encoder, else x264.
   - Render concurrency from cores and free RAM (measure memory per render tab at 1080p and 4K, leave headroom).
   - Chrome GL falls back to software (`swangle`) when GL fails.
   - On any failure, retry once on the safe CPU path before giving up, and tell the user what happened.
   - GPU and CPU exports of the same sequence must look the same: PSNR > 38 dB on frames and identical duration.
3. **Transcription and AI:** pick GPU or CPU automatically from the probe (CPU means int8 ASR). The assistant uses the
   local model only when the GPU can hold it, otherwise the free cloud tier, and says which one answered.
4. **CPU-laptop mode for testing on this PC:** an env var `CLS_FORCE_CPU=1` that makes every path behave as on a
   CPU-only laptop:
   - `CUDA_VISIBLE_DEVICES=-1` for the sidecar, x264 for export, software GL, no local LLM;
   - render concurrency capped as for a 4-core machine.
   Run the full test pass in both modes.
5. **Timings table** in `docs/premiere/perf.md` for both modes:
   - 1-minute 1080p export, 1-minute 4K export, 10-minute export;
   - transcription of 5 minutes of audio;
   - time to first frame after opening a project;
   - an assistant reply.
   Note anything that is too slow to be pleasant and fix the worst.

**Done when:** in both modes, the `showcase` sequence and a fresh project made from the test media export correctly
(frame checks, sync clip, ffprobe), transcription and the assistant work or fail gracefully, and the UI says which
hardware path is in use.

## 3. Effects, thought through as an editor

The harness `app/test/effects-render.mts` passes 129/129 (renders) and 7/7 (track placement); see
`docs/premiere/effects-status.md`. Passing renders isn't the bar. The bar is "an editor gets what they expect, fast".
For **every** standard effect, transition and Quick Effect:

- **Applying:** by drag onto a clip, double-click with clips selected, and onto several selected clips at once. It
  appears in Effect Controls, and the timeline fx badge updates.
- **Defaults:** visible but tasteful on first apply. Compare with Premiere's defaults where Premiere has the effect.
- **Parameters:** sensible ranges and units, scrubbable values, typing works, reset works. Names match Premiere's.
- **Keyframes:** stopwatch, add/remove, navigation, ease/bezier, graph; correct values between keys in preview and in
  export.
- **Order and stacking:** reordering changes the result the way Premiere's does, including fixed effects (Motion,
  Opacity) rendering after standard effects. Effects work on adjustment layers and nested sequences.
- **Copy and paste:** effects and attributes between clips; enable/disable toggles; presets if we add them.
- **Preview = export:** frame-identical in the Program Monitor, `renderStill` and the final file.
- **Undo:** each change is one undo step with a sensible History name.

Known gaps to check and close (fill in more as you find them):
- **Gaussian / Directional Blur:** a "Repeat Edge Pixels" option, so frame edges don't darken or turn transparent.
- **Crop:** edge feather. **Masks:** feather, expansion, opacity, invert, and ideally tracking (forward/back).
- **Drop Shadow:** works, but on a full-frame clip the shadow falls outside the frame (Premiere behaves the same).
  Consider a hint in Effect Controls.
- **Lumetri:** Basic Correction, Creative, Curves, Color Wheels, Vignette, LUT/Look loading. Add **Lumetri Scopes**
  (waveform, vectorscope, RGB parade, histogram); they're missing and colour work needs them. The Color workspace's
  clip grid is unfinished too.
- **Track Matte Key** and a working **Ultra Key** (real keying with spill suppression): both are basics for YouTube
  edits.
- **Speed:** Speed/Duration dialog (reverse, maintain audio pitch, ripple), Rate Stretch, time remapping, frame
  blending vs optical flow.
- **Transitions:**
  - duration handles on the timeline, alignment (centre/start/end), default transition (Ctrl+D, Shift+D);
  - what happens without enough media handles (Premiere warns and repeats frames);
  - one-sided transitions at sequence edges (just fixed: keep the `trans-head`/`trans-tail` cases green).
- **Quick Effects** (the user's favourite feature):
  - every tile by click-then-draw, by drag onto the monitor and by drag onto the timeline;
  - drawn while a zoom is active (the box must land on what you see);
  - each one editable afterwards (move or resize on the monitor, props in Effect Controls);
  - grouped pairs move together; undo is one step;
  - zooms never zoom titles or captions; highlights follow the zoom;
  - nothing ever lands on a hidden or locked track.
  - Glitch's noise uses the clip-local frame while v1 used the beat frame. That's cosmetic; decide and document.
- **Audio effects:** they must be audible in playback, not only in export.

Add regression cases to `effects-render.mts` for every effect bug you fix. Extend `app/test/e2e-pro.mts` (your
task E) with the editor flows above. Add an export test that compares exported frames with `renderStill` frames, run
in GPU mode and in `CLS_FORCE_CPU=1` mode.

## Definition of done

- `docs/premiere/qa-log.md` has no open blocker or major rows.
- The effects harness, `seq.test.mts`, `e2e-pro.mts` and the export test pass in GPU mode and in CPU mode.
- A 10-minute real edit on a `_qa-` copy of `showcase` uses cuts, ripples, quick effects, standard effects with
  keyframes, transitions, titles, captions, music ducking and a 4K export. It's done start to finish with no bug, and
  the export matches the monitor.
- `docs/premiere/qa-report.md` and `docs/premiere/perf.md` are written, the progress log is updated, and everything is
  pushed.
