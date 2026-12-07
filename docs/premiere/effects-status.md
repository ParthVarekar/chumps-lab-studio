# Effects: test results, fixes, and what's left

Living status of the "some effects don't work correctly anymore" fix (started 7 Dec 2026). Whoever picks this up
(Claude or Antigravity) continues from **Open items** below and ticks them off here.

## How to test

Everything is checked by rendering real frames, not by reading code.

1. **Effect harness:** `app/test/effects-render.mts`. It builds each case through the real command layer (`applySeqOps`
   and the quick-effect builders in `app/src/pro/quick.ts`), renders one frame with Remotion's `renderStill` and compares
   the frames with ffmpeg PSNR.

   ```
   cd app
   node ../node_modules/tsx/dist/cli.mjs test/effects-render.mts D:/ChumpsLabStudio/cache/effects-check [regex filter]
   ```

   - Run it without a filter for the full set (~100 cases, about 20 minutes). With a filter, e.g. `"Flash|Drop|trans-"`,
     only matching cases run (it matches against `"<group> <name>"`).
   - Groups:
     - `quick`: every Quick Effects tile. Each one is compared with the old editor's render of the same tile (v1
       `EddBeat` composition), which must match, and with a no-effect baseline, which must differ.
     - `effect`: every standard video effect, which must differ from the baseline.
     - `fixed`: Motion, Opacity, blend and keyframes.
     - `transition`: each transition at a cut.
     - `trans-head` / `trans-tail`: each transition one-sided, at the sequence start and at the end.
   - A case fails with `NO VISIBLE EFFECT` (PSNR vs baseline > 42 dB) or `DIFFERS FROM OLD EDITOR` (PSNR vs v1 < 26 dB).
   - PNGs are written to the output folder (`NNN-group-name-v2.png`, `-v1.png`, `_base-*.png`): look at them, not only
     the numbers.
   - The engine bundle is cached by a hash of `engine/src`, so engine edits are picked up automatically.
2. **Migration parity:** `engine/scripts/compare-v2.ts <project-dir> <out-dir> [count]` renders an old project through
   v1 and through the migrated v2 sequence. On `showcase`: 29 of 31 frames are the same. t=5.20 differs only because the
   footage is a frame apart while scrolling (overlays identical); t=19.17 is close.
3. **Model tests:** `cd app && node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts` (24 checks) must stay green.
4. **In the browser:** http://localhost:4173 (server: `node node_modules/tsx/dist/cli.mjs app/server/main.ts` from
   the repo root; rebuild the UI with `cd app && npx vite build`, then reload). Use the `showcase` project and undo
   your test edits afterwards. `window.__ed` is the store (`getState().seek(t)`, `.run(ops)`).

## Results of the first full run (92 cases)

86 passed. The six failures and what they turned out to be:

| Case | Verdict |
|---|---|
| Zoom punch | **Real regression**: v2 used a 4-frame in, 8-frame out, 0.57 s punch; v1 was a 6-frame in, 0.37 s hold, 10-frame out (0.9 s). Fixed. |
| Shake | **Real regression**: intensity 0.8 instead of v1's 0.6. Fixed. |
| Mood anger, Glitch | Seeded noise: v1 seeds with the beat/layer id, v2 with the clip id. The harness now gives the v2 clip the v1 id. Anger then matches exactly; Glitch still differs (see open items). |
| Flash | v1 bug, not v2: v1's `cut` exit hid every moment effect 5 frames early, so its Flash showed for only 4 frames. v2 plays the whole fade. Harness sampling still needs adjusting (open items). |
| Drop Shadow | Shows nothing, even on a scaled-down clip. Real bug, still open. |

What the user actually ran into (from `D:\ChumpsLabStudio\projects\qwen\history2`): they deleted both migrated zooms,
tried Cross Zoom on the first clip (undone 13 s later: one-sided, it showed half a second of black), then drew a new
zoom. Both of those are covered below.

## Fixed (7 Dec 2026)

- **Program Monitor showed the wrong frame after a remount** (`app/src/pro/panels/Monitors.tsx`, ProgramMonitor). After
  a workspace switch, re-docking the panel or leaving Trim mode, the new `<Player>` started at frame 0 while the
  timecode showed the playhead, so effects added at the playhead seemed missing. After Trim mode the `frameupdate`
  listener also stayed on the dead Player, so playback stopped moving the playhead. Now: `initialFrame` from the store
  time, a `seekTo` on mount, and `trimMode` in the effect's dependencies. Verified in the browser: switching workspace
  at 12:00 keeps showing the 12:00 frame.
- **One-sided transitions did nothing** (`engine/src/seq/render.tsx`, `transitionStyle`). With no clip on the other
  side (sequence start or end, or a gap), Wipe, Slide, Barn Doors, Clock Wipe, Band Wipe, Iris (round, box, diamond) at
  a tail and Split at a head returned no style. They are now mirrored (`p → 1 − p`) onto the side that exists, and Cross
  Zoom has a proper one-sided form (zooms in from black instead of half its length on black). All 38 `trans-head` /
  `trans-tail` cases pass.
- **Zoom punch and Shake** (`app/src/pro/quick.ts`, `tileOps` / `moodOps`) now use v1's numbers (see table).
- **`add_track` can insert at a position** (`app/shared/seqops.ts`): optional `index` (0 = V1). Default track names
  stay in order. This is groundwork for the zoom placement fix below.

## Fixed in the second pass (7 Dec 2026)

- **Quick zooms no longer zoom titles** (`app/src/pro/quick.ts`). New `zoomTrack()` puts a zoom in the band above the
  footage and every stage overlay it overlaps (they follow the camera) and below every screen overlay it overlaps
  (titles, captions, graphics: v1 never zoomed those). It reuses a free zoom track there first, then any free track
  there, otherwise it inserts a track with `add_track {index}`.
  - `pickTrack('stage')` now stays below the zoom track *and* below overlapping screen overlays, inserting a track there
    when none is free (it used to fall through to "on top", where it stopped following the camera).
  - `focusOps` plans its zoom on a dry run (`applySeqOps`) so the zoom always lands above its own spotlight/highlight.
  - Quick effects never land on hidden tracks (they used to, and were then invisible).
  - Harness group `placement` (7 checks, no rendering) covers all of this; render case `quick Zoom under a title`
    matches the old editor exactly.
  - Checked in the browser on `showcase`: a zoom drawn at 0:05 landed on the existing zoom track V5, under the Header
    (V7) and Captions (V8); undone afterwards.
- **Drop Shadow was fine**: the test used a black shadow on the black sequence background. With a white shadow the
  harness sees it clearly (PSNR 17.7 vs the same scaled clip). The harness now uses the white shadow.
- **Harness sampling**:
  - Moment tiles are sampled a third of the way in, inside v1's visible window; Flash now matches v1 (48.8 dB).
  - Glitch is compared only against the baseline: its noise steps on the clip-local frame, v1's on the beat frame.
    Cosmetic; the glitch still plays.

## Fixed in the third pass (7 Dec 2026)

From the user's screenshots (qwen project):

- **Zooms blurred for their whole hold** (`engine/src/seq/render.tsx`, `cameraFrom`).
  - Motion-blur speed compared a clamped centre with an unclamped one, so zooms near an edge (and Zoom +
    spotlight/highlight) were blurred the whole time.
  - Both centres now go through the same clamp.
- **Soft zooms:** the blur filter moved outside the scale, so the zoom is rasterised at full size.
- **Quick-effect settings weren't editable** (colour, thickness, shape, text…). New `app/src/pro/panels/ComponentEditor.tsx`
  in Effect Controls and Properties; Spotlight gained an outline colour.
- **Drag boxes under a zoom** were in unzoomed coordinates. Now mapped through the camera (`cameraViewAt`).
- **Timeline ruler hidden** when scrolled: `overflow: clip` on `.tl-lanes`.
- Renders after the fix: quick + moods 41/41, placement 7/7.

## Open items

1. ~~Full harness run after the second pass~~ done: **129/129 renders and 7/7 placement checks pass**
   (log: `D:/ChumpsLabStudio/cache/effects-check-full.log`).
2. ~~Live Player checks~~ done on `showcase` (then undone):
   - Cross Zoom at the sequence start zooms in from black: 3.5× and fading at 0.15 s, 2.2× at 0.6 s, settled by 1.2 s.
   - A Wipe on the last clip's tail clips the picture away: 20% at −0.8 s, 70% at −0.3 s.
   - Zoom + spotlight drawn on the monitor at 0:05: Spotlight on V3, Zoom on the zoom track V5, grouped, under the
     Header (V7) and Captions (V8).
3. ~~Optional: pass components a `frame` counted from the clip start in v1 too (or document the difference) so Glitch
   compares 1:1.~~ **Decided (QA-017):** Keep v2's clip-local frame seeding for `Glitch` so moving or trimming a Glitch clip on the timeline preserves its exact animation (Premiere-style clip-local effect time) instead of shifting visuals whenever a clip is moved. The harness keeps `v1Loose: true` for Glitch and still verifies it visibly differs from the no-effect baseline.

## Rules for whoever continues

- Never print or read `.env` (API key). Heavy files stay on D:. Don't kill whatever is on port 8080.
- Commit only the files you changed, with a clear message; push to `main` after each finished item.
- The studio server must be restarted after server or shared code changes (`app/server`, `app/shared`); the UI needs
  `npx vite build` and a reload.
