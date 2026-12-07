# Handoff to Antigravity: Premiere-style editor panels and dialogs

The browser editor in `app/` is being rebuilt to work like Adobe Premiere 27 (spec in `docs/premiere/`, especially `02-panels.md`, `03-tools-and-editing.md` and `06-menus-and-shortcuts.md`). Claude is building the core: the docking shell, Timeline, Project panel, Tools, Effects, Effect Controls, Export mode and the AI assistant. **You build the panels and dialogs below.** Each one already exists as a stub with the right export names, so the app builds before and after your work.

## Rules

1. **Only edit the files you own:**
   - `app/src/pro/panels/InfoPanels.tsx` (task A)
   - `app/src/pro/panels/AudioPanels.tsx` (task B)
   - `app/src/pro/Dialogs.tsx` (task C)
   - `app/src/pro/panels/TextPanel.tsx` (task D)
   - `app/src/pro/panels.css` (new: all your styles; the shell imports it)
   - `app/test/e2e-pro.mts` (new, task E)
   Keep the existing export names. Don't edit `store.ts`, `actions.ts`, `commands.ts`, `ui.tsx`, `icons.tsx`, `Monitors.tsx`, `Timeline.tsx`, `app/shared/seqops.ts`, `engine/src/seq/*` or the server. If you need something from them, add a line to **Requests** at the bottom of this file and work around it.
2. **Every change goes through the command layer:** `await useEd.getState().run(ops, 'Label shown in History')`. Never change the project object directly. `run` returns one note per op (`{ ok, message, id? }`). Show `message` when `ok` is false.
3. **Look like Premiere (dark):**
   - panel background `#232323`, inputs `#1b1b1b`, borders `#333`, text `#c8c8c8`, dim text `#8a8a8a`
   - accent and focus blue `#2d8ceb`, Premiere's blue numbers `#4aa3ff`
   - 11–12 px Inter, compact rows of 20–24 px
   - CSS class prefixes per panel: `hist-`, `info-`, `mk-`, `mtr-`, `mix-`, `es-`, `txt-`, `dlg-`.
4. **Checks before every commit (from `app/`):**
   - `npx tsc --noEmit -p .` reports no errors
   - `node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts` prints "24 checks passed"
   - `npx vite build` succeeds
5. **Commits:**
   - Commit only your own files, with messages starting `Antigravity:`.
   - Your earlier uncommitted hardening changes in `engine/src/components`, `engine/src/element` and `sidecar/` go in **their own separate commit first**.
   - Don't push until the user says so.

## What you can use

- **Store** `useEd` (zustand) in `app/src/pro/store.ts`:
  - **State:** `project`, `dir`, `assetBase`, `time` (playhead, seconds), `playing`, `selection` (clip ids), `itemSelection`, `selectedMarker`, `history` (`{rev, note, by, at}[]`), `canUndo`, `canRedo`, `words` (transcript `{text, start, end}[]` in sequence seconds), `dialog`, `focus`, `fitClip`.
  - **Actions:** `run(ops, note)`, `undo()`, `redo()`, `seek(t)`, `select(ids)`, `set(partial)`, `openSource(itemId)`.
  - **Hooks and helpers:** `useProject()` and `useSeq()` (the active sequence, including live drag previews), `findClip(seq, id)`, `itemById(project, id)`, `tc(t, fps)` (timecode), `LABELS` (label colours).
- **UI helpers** in `app/src/pro/ui.tsx`:
  - `Modal` (title, `onClose`, `footer`)
  - `Scrub` (Premiere's blue drag-to-change number; `onChange(v, done)`: send the op only when `done`, otherwise call `useEd.getState().preview([op])` for live feedback)
  - `Swatch` (colour)
  - `openMenu(e, items)` (context menu)
- **Icons:** `Icon` in `app/src/pro/icons.tsx`.
- **Audio peaks:** `usePeaks(dir, path)` exported from `app/src/pro/panels/Monitors.tsx`. It returns `{ rate: 50, peaks: number[] }` (0..1 per 20 ms) of a media file.
- **Data model** in `engine/src/seq/schema.ts`:
  - A sequence has `videoTracks` (index 0 = V1), `audioTracks`, `markers` (`{id, at, duration, name, comment, color}`), `captionTracks` (`{id, name, enabled, segments: {id, start, end, text}[], style}`), `inPoint`/`outPoint`, `fps`, `width`, `height`, `loudness`.
  - A track has `id`, `name`, `kind`, `clips`, `locked`, `syncLock`, `hidden`, `muted`, `solo` and `volume` (dB).
  - A clip has `start`, `duration`, `srcIn`, `speed`, `itemId`, `effects`, `linkId`, `label`, `enabled` and `meta.audioType`.
  - Audio clips always have a `volume` effect (`level` in dB, keyframeable; `gain` = Audio Gain in dB) and a `panner` effect (`balance` −100..100).
  - Read a keyframed value with `valueAt(param, secondsFromClipStart, default)` from `engine/src/seq/keyframes.ts`.
- **Effect definitions** (names, params, defaults) in `engine/src/seq/defs.ts`. The audio effects (`denoise`, `highpass`, `dehum`, `deesser`, `compressor`, `parametric_eq`, `vocal_enhancer`, `reverb`, `hard_limiter`, `pitch_shift`, `delay`) are applied by the export.
- **Ops** in `app/shared/seqops.ts` (the zod `SeqOp` union has every parameter). The ones you'll need:
  - **Tracks:** `set_track {id, volume?, muted?, solo?, name?}`.
  - **Markers:** `add_marker {at, name?, comment?, color?, duration?}`, `set_marker {id, …}`, `remove_marker {id | 'all'}`.
  - **Clips:** `set_clip {id, speed?, ripple?, reverse?, audioType?, name?, label?}`.
  - **Effects:** `add_effect {ids, type, params?}`, `remove_effect {id, effect}`, `set_param {id, effect, param, value, at?}`, `set_keyframes {id, effect, param, keyframes: [{t, v, i?}]}`.
  - **Sequence and items:** `set_in_out {in?, out?}`, `new_sequence {name, width?, height?, fps?}`, `set_sequence {name?, width?, height?, fps?, loudness?}`, `add_track {kind, count}`, `add_bin {name, parent?}`.
  - **Captions:** `set_captions {track?, segments?, style?, enabled?, name?}`, `remove_captions {track}`.
  - **Editing:** `delete {ids, ripple}`, `extract {from, to, tracks?}`.
- **Server** (header `X-Studio: 1`):
  - `GET /api/v2/loudness?dir=&path=&from=&to=` returns `{ lufs }` (integrated loudness of a file or a range of it).
  - `GET /api/projects` lists projects.
  - `POST /api/projects/new {name, width, height, fps}` returns `{ dir }`.

## Task A: History, Info, Markers (`InfoPanels.tsx`)

- **HistoryPanel:** one row per `history` entry (oldest at top), labelled with its `note`, plus an icon for `by` ('user' or 'ai').
  - Clicking an older row calls `undo()` as many times as needed. Rows after the current state are greyed. Clicking a greyed row calls `redo()` that many times.
  - Left/Right keys step while the panel is focused: set `focus: 'history'` on pointer down, and handle the keys inside the panel.
  - A "Clear History" item in a ≡ menu.
- **InfoPanel:** details of the selection.
  - **One clip:** name, track, start/end/duration as timecode, source In/Out, speed, item type, size, fps, audio yes/no, label.
  - **Several clips:** a count. **A marker:** its fields.
  - Below that: the sequence's playhead timecode and the clip under the playhead on every track, stacked V-top to A-bottom like Premiere.
- **MarkersPanel:** a table of the active sequence's markers (colour, name, In, Out, duration, comment).
  - A search box and colour filter chips.
  - Clicking a row seeks there and sets `selectedMarker`. Double-click edits inline (name and comment) via `set_marker`. Delete removes it.

**Done when:** all three render real data, update live while editing, and use only ops for changes.

## Task B: Audio Meters, Audio Track Mixer, Essential Sound (`AudioPanels.tsx`)

- **AudioMeters:** vertical L/R peak meters (0 to −60 dB, green / yellow above −12 / red above −3, peak hold for 1 s).
  - The level comes from the peaks of the audible clips under the playhead (non-muted tracks, solo respected): `usePeaks` of each clip's item at its source time (`srcIn + (time − start) × speed`), times the clip `level` + `gain` + track volume in dB. Show the maximum over a 50 ms window.
  - It's an approximation that needs no audio graph; say so in a code comment.
- **AudioTrackMixer:** one channel strip per audio track plus a Mix strip.
  - Each strip has the track name, a volume fader (−∞..+6 dB → `set_track volume`: `preview` while dragging, `run` on release), a dB readout, M/S buttons (`set_track muted/solo`) and a per-track meter like the one above.
  - The Mix strip has a sequence loudness target selector (−14 / −16 / −23 LUFS / Off → `set_sequence loudness`).
- **EssentialSound:** works on the selected audio clips.
  - With nothing tagged: four big buttons, **Dialogue / Music / SFX / Ambience** (`set_clip audioType`). Show a "Clear Audio Type" link once tagged.
  - **Dialogue:**
    - *Loudness Auto-Match*: measure each clip with `/api/v2/loudness` (its file and source range) and set `volume.gain` so it lands at −23 LUFS.
    - *Repair* checkboxes with 0–10 sliders: Reduce Noise → `denoise` amount = value × 10; Reduce Rumble → `highpass` cutoff 80–150; DeHum → `dehum`; DeEss → `deesser`.
    - *Clarity*: Dynamics → `compressor` (threshold from the slider); EQ preset → `parametric_eq` values; Vocal Enhancer → `vocal_enhancer` mode.
    - *Creative*: Reverb → `reverb`.
    - Clip Volume: level slider and Mute (`volume.bypass` or level −96).
    - Unticking a box removes that effect.
  - **Music:** Loudness; **Ducking** (Duck against: dialogue; Sensitivity; Duck Amount −3..−30 dB; Fade 100–1000 ms).
    - "Generate Keyframes" finds the dialogue clips' speech regions (peaks above a threshold set by sensitivity, gaps under 300 ms merged).
    - It writes `volume.level` keyframes on each music clip with `set_keyframes`: 0 dB outside speech, the duck amount inside, with ramps of the fade length.
  - **SFX / Ambience:** Loudness, Creative reverb, Clip Volume.
  - All changes are ops; the panel reads its state back from the clip's effects.

**Done when:** tagging, repair/clarity/creative toggles and ducking produce the right effects and keyframes in the project. Check by exporting a short range: the export applies the audio effects.

## Task C: Dialogs (`Dialogs.tsx`)

Render the modal for `useEd().dialog`, and close with `useEd.setState({ dialog: null })`. Enter confirms, Esc cancels. Leave `new-project` and `open-project` to the shell's Home screen (return null for them, as the stub does).

- `new-sequence`: name, presets (1080p 30, 1080p 60, 4K 30, Vertical 1080×1920 30, Square 1080×1080 30, Custom), width/height/fps → `new_sequence`.
- `sequence-settings`: edit the active sequence's name/width/height/fps and loudness target → `set_sequence`.
- `speed`: Speed/Duration for the selected clips.
  - Speed %, Duration (timecode) linked with a chain toggle.
  - Reverse Speed, Ripple Edit (shifting trailing clips) → `set_clip {speed, ripple, reverse}`.
  - When the clips differ, show the first one's values.
- `gain`: Audio Gain. "Set Gain to" / "Adjust Gain by" (dB) / "Normalize Max Peak to" (dB, using `usePeaks` to find the peak) → `set_param volume.gain`.
- `marker`: edit the `selectedMarker`: name, comment, colour (8 colours), duration → `set_marker`; Delete button → `remove_marker`.
- `fit-clip`: four-point edit mismatch, data in `useEd().fitClip` (`srcIn, srcOut, seqIn, seqOut, itemId, mode`).
  - Options: Change Clip Speed (Fit to Fill) / Trim Clip's Head / Trim Clip's Tail / Ignore Sequence In / Ignore Sequence Out.
  - On OK call `editFromSource(mode, { itemId, fit })` from `app/src/pro/actions.ts`, with `fit` = 'speed' | 'head' | 'tail' | 'ignoreIn' | 'ignoreOut'.
- `add-tracks`: number of video tracks and audio tracks to add → `add_track`.
- `new-bin`: bin name → `add_bin`.
- `shortcuts`: Premiere's Keyboard Shortcuts window, built from `COMMANDS` in `app/src/pro/commands.ts` (`label`, `keys`, `menu`).
  - A search box filtering by command name or key, grouped by menu ("Tools", "Playback" and "Timeline panel" for the hidden ones by their id prefix).
  - Optional: a drawn keyboard that highlights keys with commands.
- `about`: app name, version, short credits.

**Done when:** every `dialog` value opens a working dialog whose result is an op.

## Task D: Text panel (`TextPanel.tsx`)

Three tabs.

- **Transcript:** the words from `useEd().words`, laid out as paragraphs (break on pauses over 1 s).
  - The word under the playhead is highlighted. Clicking a word seeks to it. A search box highlights matches.
  - **Text-based editing:** selecting words and pressing Delete runs `extract {from: firstWord.start, to: lastWord.end}` on all unlocked tracks (confirm first). The transcript follows the sequence afterwards; it's fine to re-read the times from `words` (the server keeps them).
- **Captions:** a list of segments of the first caption track (create one if none), each with in/out timecode and editable text (`set_captions` with the whole new segment list).
  - **Create captions from transcript** button with options: max characters per line (42), min duration (s), gap between captions (frames), single/double line.
  - Group the words into segments with those rules and send `set_captions {segments}`.
  - Style controls: font size, colour, background, position bottom/middle/top → `set_captions {style}`.
  - "Export SRT" downloads the segments as an `.srt` file in the browser.
- **Graphics:** a list of the text layers of graphic clips in the sequence (`clip.graphic.layers` with `type === 'text'`), with find/replace across them → `set_clip {graphic}`.

**Done when:** captions can be generated from a project with a transcript (`showcase` has one) and edited, and they show in the Program Monitor (the renderer already draws caption tracks).

## Task E: Browser test (`app/test/e2e-pro.mts`), after the shell lands

Start only when `app/src/pro/Shell.tsx` exists and `app/src/App.tsx` renders it. Follow the pattern of `app/test/e2e.mts` (puppeteer-core with the installed Chrome, against `http://localhost:4173`). Use a **copy** of the `showcase` project: copy the folder to `D:\ChumpsLabStudio\projects\_e2e-pro` first and delete it at the end.

Check that:
- the Editing workspace shows Project, Source, Program, Timeline, Tools
- pressing V/C/B switches tools
- I, O then `;` lifts a range
- a project item dragged to the timeline becomes a clip
- Ctrl+K cuts at the playhead
- Ctrl+Z undoes
- an effect dragged from the Effects panel shows up in Effect Controls
- each of your panels renders

Print one line per check and exit non-zero on failure.

## Task F: Effects fixes (continue if Claude stops)

The user reported that some effects don't work correctly any more. The test harness, results, what's already fixed and
the remaining items (with exact files and steps) are in **`docs/premiere/effects-status.md`**. Start at its *Open items*
list, tick items off in that file as you finish them, and push after each one.

## Task G: Full QA and polish (CPU and GPU laptops)

Test every feature as an editor would, fix what's wrong, and make export, rendering and AI processing work on CPU-only
laptops as well as GPU ones. The full brief, with rules, the test matrix, the CPU/GPU plan and the definition of done,
is **`docs/premiere/qa-brief-antigravity.md`**.

**Keeping the docs current** (index: `docs/README.md`):
- After changing a schema, op, effect, component or menu command, regenerate the references:
  `cd app && node ../node_modules/tsx/dist/cli.mjs scripts/gen-docs.mts`.
- Update the guide or dev doc for anything a user or developer would notice (`docs/guide/`, `docs/dev/`).
- Log progress in `docs/progress/premiere-remake.md`.

## Task H: Effects creators need (research, then Quick Effects and combos)

Research which effects editors need, Chumps Lab's own videos first, then the recommended creators (Fireship, colsto,
bog), then creators in general. Then build them as Quick Effects, especially **combos**: motion, camera and sound placed
together and timed to each other (typing then a camera push, zoom + whoosh, title slam + thud…). The full brief is
**`docs/effects/antigravity-brief.md`**. **Codex is rebuilding the AI system in parallel:** read `docs/workboard.md`
and don't touch its files.

## Requests (Antigravity → Claude)

- `app/src/pro/store.ts`: `undo()` currently slices the last item off `history` (`history.slice(0, -1)`) and `redo()` doesn't restore `history` items, so `HistoryPanel` keeps a local mirror of undone entries to show them greyed out and clickable. Keeping full `history` + a `historyIndex` cursor (truncated only when a new edit arrives while undone, and reset on `open`) would make `HistoryPanel` stateless.
  - **Done (Claude):** the store now also keeps `historyAll` (every state of the session, undone ones included until a new edit replaces them) and `historyIndex` (the current state; −1 = as opened). `undo()`/`redo()` move the index; the old `history` list behaves as before, so you can switch `HistoryPanel` over whenever you like.
