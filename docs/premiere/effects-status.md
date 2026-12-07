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

## Open items (in order)

1. **Quick zooms also zoom titles** (`app/src/pro/quick.ts`). `zoomOps` puts the zoom adjustment clip with
   `pickTrack(..., 'screen')` = above every clip overlapping that time, so a zoom added under a title, header, caption
   or other screen-space overlay zooms that overlay too. v1 only ever zoomed the footage and stage-space overlays
   (highlights, spotlight, arrows, labels). On `showcase`, any quick zoom in the first 18 s zooms the "Why loops exist"
   header on V7.
   - Fix: a `zoomTrack(p, seq, at, len, minIndex?)` that looks at the clips overlapping `[at, at+len)` on V2 and up:
     - lowest allowed index (`lo`) = one above the highest track holding footage, a video/image clip or a stage-space
       component (`c.component?.space === 'stage'`);
     - highest allowed index (`hi`) = the lowest track holding a screen-space component (`space !== 'stage'`) or a
       graphic clip (`c.graphic`);
     - ignore adjustment clips (zooms, moods) and hidden tracks.
   - Use a free existing zoom track in `[lo, hi)` first (`isZoomTrack`), then any free track in `[lo, hi)`, otherwise
     insert a new track at `hi` with `{ op: 'add_track', kind: 'video', index: hi }`, or append when `hi` is the top.
   - Predict the new track's id the way seqops makes it (`V${length + 1}`, bumped while taken).
   - `focusOps` (Zoom + spotlight/highlight) needs the zoom above its own effect clip. Plan it on a dry run: apply the
     effect ops with `applySeqOps` (already used by the store), then call `zoomTrack` on the result with
     `minIndex` = the effect's track index + 1.
   - Stage placement in `pickTrack('stage')` has the mirror problem: when no track below the zoom track is free it
     falls through to "above everything" (no longer follows the camera). Insert a track just below the zoom track
     instead.
   - Add harness cases: a title on V2 with a quick zoom over it (the title must not move, i.e. that region matches the
     baseline), and Zoom + spotlight when V2 is already taken.
2. **Drop Shadow shows nothing** (`engine/src/seq/render.tsx`, `applyEffect` case `drop_shadow`). Even on a clip
   scaled to 60% with Motion, the frame is identical to the same clip without it (harness case `effect Drop Shadow`,
   whose baseline is the scaled clip).
   - Effects are applied before Motion (Premiere's order too), so a full-frame clip's shadow lands outside the frame.
   - Note that `Fill` doesn't clip, so something else suppresses it. Render a still to find out.
   - The effect's description promises it works on scaled-down clips. Likely fix: apply `drop_shadow` after the Motion
     wrapper in `ClipView`, or give the Fill an explicit filter region.
3. **Glitch noise uses a different frame base**: v1 passes components the beat-local `frame`, v2's `ComponentClip`
   passes the clip-local frame, so Glitch's 2-frame noise steps differ. Cosmetic (it still glitches). Either accept it
   (compare Glitch only against the baseline) or pass `frame` from the clip start consistently and document it.
4. **Harness sampling for Flash**: v1 shows Flash only from its start to 5 frames before its end, so sample moment
   tiles at `T0 - len/3` instead of `T0 - len/6` (the current code) to compare inside v1's visible window.
5. **Full harness run plus `seq.test.mts`**, then browser checks on `showcase`:
   - a quick zoom under the header (header must stay put);
   - Zoom + spotlight;
   - Cross Zoom at the sequence start;
   - a Wipe at the sequence end;
   - Drop Shadow on a scaled clip.
   Undo everything, log in `docs/progress/premiere-remake.md`, push.

## Rules for whoever continues

- Never print or read `.env` (API key). Heavy files stay on D:. Don't kill whatever is on port 8080.
- Commit only the files you changed, with a clear message; push to `main` after each finished item.
- The studio server must be restarted after server or shared code changes (`app/server`, `app/shared`); the UI needs
  `npx vite build` and a reload.
