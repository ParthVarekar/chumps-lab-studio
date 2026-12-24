# Architecture

How the studio is put together: what runs where, how an edit flows from a click to a pixel and to an exported file,
and where each piece of code lives.

```mermaid
flowchart LR
  subgraph Browser
    UI[Editor UI<br>React · zustand · dockview]
    PL[Remotion Player<br>live preview]
  end
  subgraph Server[Node server :4173]
    API[HTTP routes<br>routes2.ts · main.ts]
    CMD[Command layer<br>applySeqOps]
    EXP[Export pipeline<br>pipeline2.ts]
    AI[AI router<br>llm.ts · assistant2.ts]
    HW[Hardware probe<br>hw.ts]
  end
  subgraph Engine[engine/ · Remotion]
    R[SequenceVideo<br>render.tsx]
    C[Components<br>Quick Effects, titles…]
  end
  PY[Python sidecar<br>ASR · OCR · planner · TTS]
  D[(D:\ChumpsLabStudio<br>projects · cache · logs)]
  UI -- ops --> API --> CMD --> D
  CMD -- SSE /api/events --> UI
  UI --> PL --> R --> C
  API --> EXP --> R
  EXP --> FF[ffmpeg<br>audio mix · encode]
  API --> AI
  API --> PY
  HW --> EXP
```

## The pieces

| Piece | Where | Runs in | Job |
|---|---|---|---|
| **Editor UI** | `app/src/pro/` | browser | The Premiere-style interface. Never edits a project directly: it sends ops. |
| **Old editor** | `app/src/App.tsx`, `app/src/ui/` | browser | The v1 editor, still at `?v1`. |
| **Server** | `app/server/` | Node | Serves the UI, opens/saves projects, applies ops, export, AI, media, library. |
| **Command layer** | `app/shared/seqops.ts` (v2), `app/shared/ops.ts` (v1) | both | The only way a project changes. Pure functions, shared by the UI (for live previews), the server, the AI and tests. |
| **Engine** | `engine/src/` | browser + headless Chrome | Remotion compositions that draw a project. The same code draws the live preview and the export. |
| **Export pipeline** | `engine/scripts/lib/pipeline2.ts`, `fast.ts`, `hw.ts`; `engine/src/fast/` | Node + render browser | Chunked, cached drawing and encoding on the graphics card, ffmpeg audio mix, loudness. |
| **Sidecar** | `sidecar/src/cls_sidecar/` | Python | Transcription (Parakeet or a whisper.cpp of one's own), OCR (RapidOCR), footage analysis, the auto-edit planner and compiler, TTS (Kokoro), sound/sticker libraries, model gateway. |

## Data model

A project is a folder: `studio.json` + `media/` + `history2/` (+ `words.json`, the transcript, when there is one).

- **v2 (`studio.json`)** is Premiere's model, defined in `engine/src/seq/schema.ts`:
  - a **Project** has items, bins and sequences;
  - a **Sequence** has video tracks (V1 at the bottom, composited upwards), audio tracks, caption tracks and
    markers;
  - a **Clip** shows a project item, a motion component or a graphic, from `srcIn` at `speed`, and carries an
    effect stack;
  - every parameter can be keyframed (`{ kf: [{ t, v, i }] }`).
  Field-by-field reference: [reference/project-format.md](../reference/project-format.md).
- **v1 (`edd.json`)** was the original Edit Decision Document: beats, each with base footage, camera moves, layers
  and moods. `engine/src/seq/migrate.ts` converts it on first open:
  - footage goes to V1;
  - overlays become component clips (stage-space ones under the zoom track, screen-space ones above);
  - camera moves become adjustment clips with the Zoom effect;
  - moods become adjustment clips with the Mood effect;
  - the voice goes to A1 and SFX to A2 and up.
  `engine/scripts/compare-v2.ts` checks that migrated projects render like the originals.

## How an edit happens

1. The UI (or the assistant, or a script) builds a list of **ops**, e.g.
   `[{ op: 'add_effect', ids: ['c3'], type: 'gaussian_blur' }]`. Every op is a zod-validated object; the full list is
   [reference/ops.md](../reference/ops.md).
2. While you drag, the UI applies the ops locally to a **ghost** copy (`useEd.preview(ops)`). The monitors render the
   ghost, so edits are live before they're committed.
3. On release, `POST /api/v2/ops` sends them to the server. `applySeqOps` applies them to a clone of the project in
   order, collects a note per op (ok or the reason it failed), and saves `studio.json` and a JSON patch in
   `history2/` (the undo/redo stack).
4. The server pushes the new project to every open editor over **server-sent events** (`/api/events`), so the UI and
   any other tab stay in sync. One batch is one undo step; `POST /api/v2/undo` and `redo` walk the patches.

AI changes go through the same path with `author: 'ai'`. Clips the user locked (`meta.locked`) are never changed by
an AI pass.

## How a frame is drawn (`engine/src/seq/render.tsx`)

`SequenceVideo` draws the active sequence. The same component runs in the browser's Remotion Player (preview) and in
headless Chrome (export), which is why the preview and the export match.

- **Tracks** are drawn from V1 upwards. A track holding adjustment clips wraps everything below it in an
  `AdjustmentWrap`. Its shape never changes when no adjustment clip is active, so React doesn't remount the video.
  - **Zoom (camera):** a scale + translate of everything below, with the centre clamped so the picture's edge never
    shows. A motion blur, applied outside the scale, is added only while the camera moves.
  - **Mood:** colour, overlays and shake.
- **Clips** (`ClipView`) nest their effects as wrappers:
  - content (media, component or graphic);
  - then the added effects in order (`applyEffect`: CSS filters, SVG filters for Lumetri, masks, keys…);
  - then Motion and Opacity;
  - then the transition style.
- **Transitions** (`transitionWindows`) are resolved per clip. A cut with `tIn` gives the incoming clip a head window
  and the outgoing clip a tail window. With nothing on the other side, the transition plays against black.
- **Components** (`engine/src/components/`, registry in `registry.ts`) are the motion building blocks: Quick Effects,
  titles, callouts, code, charts, stickers, AI-designed elements (`engine/src/element/`). Reference:
  [reference/components.md](../reference/components.md).
- **Caption tracks** are drawn on top.
- **Light, lens, film and print** (`seq/fx.tsx`): effects made of SVG filters and gradients, so both places show the same. An effect that does
  nothing at the moment still draws its wrapper; if the tree changed its shape, a video would be loaded again during playback (`test/fx-ui.mts`
  watches for that). Cuts can use filters, too: `TStyle.filter`.
- **Colour tables** (`seq/lut.ts`): a `.cube` file becomes a sum of curves over mixtures of the channels, fitted when it is chosen and kept in
  the effect as numbers. `fitLut` takes as few parts as will do, because each filter step rounds to 8 bits.
- **The pointer** of a recording (`seq/pointer.ts`, `components/Pointer.tsx`) is drawn from a file with its path, smoothed when it is read.

- **Steady Camera** (`seq/steady.ts`, `components/Steady.tsx`): `cls_sidecar.steady` notes once how the camera moved from picture to picture; the effect moves each
  picture by the difference to a smoothed way, and enlarges it by what that uncovers, no more than allowed.

## Several cameras (`app/shared/cameras.ts`)

No clip type of its own: the clips of a set lie over each other in time and carry `meta.camera` ("c1/2"). In each piece one is enabled. Switching is a razor cut through
all of them (`alone`, so that the sound stays whole) and `set_clip enabled`. So everything else in the editor, the export included, needs to know nothing about it.

## Recording

`src/pro/record/worker.ts` encodes with the browser's own encoders (WebCodecs) in a worker and sends fragmented MP4 piece by piece to
`POST /api/record/write`, so what is there can always be played. It gives the pictures an even rate: programs that film the screen only deliver
when something changes. `server/record.ts` keeps the pieces in `cache/recording-*`, runs `cls_sidecar.pointer` beside it (positions, clicks, shape of the
pointer, shortcuts, read from Windows without any hook), and moves everything into `media/` at the end. `shared/recording.ts` lays it on the timeline. A folder
that is left over is a recording that was cut off; the editor offers to save it. In the desktop app `electron/record.cjs` lists screens and windows and
shows the bar.

- **Sound** (`soundclock.ts`): every piece says when it was heard, but the browser of the desktop app changes on the way since when it counts. So no single piece is believed: the
  shortest way of the last seconds, from being heard to arriving, says how the two clocks lie to each other. Where nothing comes there is silence, or the file would wait for it and
  nothing would be on the disk. At the end `voiceOf` measures the loudness; the correction is the *Volume* of the clip.
- **The shortcut that zooms:** `electron/record.cjs` takes it from Windows (`globalShortcut`) and draws the frame in a window that recordings leave out. What the edit is made of is noted by
  `cls_sidecar.pointer` alone (`["z", time]`), which sees the keys all the same; `viewAround` in `engine/src/seq/pointer.ts` and `pressed` in `record.cjs` calculate the same frame.
- **Settings** made in windows of the page lie in the browser's storage, which belongs to one address with its port. If the usual port is taken, the app gets another one, so
  `electron/preload.cjs` also keeps them in `prefs.json`.

## Listening without AI (`app/server/sound-tools.ts`)

Beats (onset strength per band, tempo by autocorrelation, the beats themselves by dynamic programming), the distance between two recordings (loudness first,
then the phase of the wave, to a tenth of a millisecond), and what a voice needs (noise in the pauses, lines at 50 or 60 Hz, rumble, hiss). They get numbers and
give numbers; `shared/sound-help.ts` turns those into operations.

## Export (`engine/scripts/lib/pipeline2.ts`)

1. **Hardware** (`hw.ts`): working encoders (NVENC, QSV, AMF, x264, each tested with a real 1-second encode), cores,
   free RAM and disk. The server tells its exports what it found (`CLS_HARDWARE`), so they don't look again.
2. **The plan:** the video in chunks of 10 s. Each is keyed by what it contains, so unchanged chunks come from the cache on
   re-export. Two browsers draw side by side, each a stretch of its own; who is done takes half of what the slowest has left.
3. **Four ways to make a chunk**, the first that works on this computer:

   | Way | How | 1080p on an RTX 5050 |
   |---|---|---|
   | `film` | the render browser draws the frame on the graphics card and encodes it there, too | 100 to 320 frames a second |
   | `fast` | the same drawing, but the pixels go to ffmpeg: no graphics card that encodes, or *Processor* was chosen | 60 to 100 |
   | `plain` | next to `fast`: footage nobody changed goes through ffmpeg alone | 60 to 130 |
   | `shots` | Remotion takes a screenshot of every frame | 10 to 17 |

   All pieces of one video come from the same encoder. If it fails, the whole video starts over with the next one.
4. **Audio** is mixed while the pictures are made: one ffmpeg filter graph with the gain envelope of every clip (volume
   keyframes, crossfades, track volume, ducking), measured on the way and brought to the sequence's loudness.
5. **Join** to MP4 without encoding again, plus an SRT when captions are exported as a file.

Progress and an ETA stream to the Export screen. Cancel stops it cleanly.

### Drawing without screenshots (`engine/src/fast/`)

| File | Job |
|---|---|
| `page.tsx` | Mounts the same `SequenceVideo` as the editor in a page of our own and goes through the frames. |
| `capture.ts` | Chrome's *HTML in canvas* (`drawElementImage`) draws the page into a canvas on the graphics card. A shader lays it over the recording and makes what the encoder wants (BT.709, limited range). |
| `places.ts` | Every place that shows a recording. Best is *under* the page: the page has a hole there, and the shader puts the decoded picture beneath, without a copy. That is only the same if nothing between the recording and the frame changes it (a filter, a mask, a turn in space), nothing lies below it and nothing above mixes with it (`mix-blend-mode`, `backdrop-filter`); it is looked up for every frame. The blur of a moving camera is done in the shader as well. Otherwise the pixels are fetched by a worker and drawn into the page. |
| `frames.ts` | Reads a recording forward with mediabunny and the browser's decoder, a few pictures ahead. Scouts go to the next cuts early. |
| `film.ts` | The browser's encoder at a constant quality, with a limit for the data rate. |
| `../footage.tsx` | The component all recordings go through: Remotion's `OffthreadVideo`, or a canvas when the page brings a reader. |

Node's side is `engine/scripts/lib/fast.ts`: the render browser over a pipe (no port), its beat (`HeadlessExperimental.beginFrame`;
left alone a browser makes 60 pictures a second at most), and a small server for the page and the media.

At the start the page draws and encodes two known colours and looks at what comes back. A graphics card that gets that wrong
is not used; a laptop's other one is tried, then the next way.

What cost time, for whoever changes this (Chrome 158, all measured):

- A canvas inside the page is fetched back from the graphics card for every frame unless it lives in main memory
  (`willReadFrequently`), and it is drawn at the wrong place if its box doesn't start at 0/0, unless it has a transform of its own.
- `texElementSubImage2D`, and `texSubImage2D` into a texture made with `texStorage2D`, go through main memory. `texImage2D` doesn't.
- `fetch` sends raw bytes at 12 pictures a second, the same bytes in a `Blob` at 195.
- `gl.getError()` waits for the graphics card.

**Checking it:** `test/fast-same.mts <project>` compares frames of whole sequences with Remotion's screenshots, `CLS_FAST_SAME=1
test/effects-render.mts` every effect. Run both after changes in `src/fast/` or a new version of the render browser.

The engine bundle used by Remotion is built once per engine version and cached under `cache/bundles/<hash>`; a change
to `engine/src` makes a new hash and rebuilds it.

## The editor UI (`app/src/pro/`)

| File | Job |
|---|---|
| `store.ts` | The zustand store `useEd`: project, ghost, selection, playhead, history. `run(ops, note)` shows an edit at once and saves it in the background, in order with undo and redo; `preview(ops)` only shows it. Parts that did not change stay the same objects, so only what changed is drawn again. Exposed as `window.__ed` for tests. |
| `commands.ts` | The command table behind every menu item and key ([reference/shortcuts.md](../reference/shortcuts.md)), focus-scoped keys, the keyboard handler. |
| `Shell.tsx` | The window: menus, buttons, workspaces (dockview layouts saved in localStorage), quick export, the bar at the bottom. Panels nobody sees sleep (`React.Activity`). |
| `Home.tsx`, `Settings.tsx` | The start screen, and the settings. |
| `ui.tsx`, `icons.tsx`, `kinds.ts` | The building blocks ([design.md](design.md)), the icons, and what a clip is and which colour it has. |
| `actions.ts` | Editing commands that need several ops (three-/four-point edits, lift/extract, add edit, trims, nudges, paste, nest, default transitions…). |
| `quick.ts` | Quick Effects: builds the ops for each tile and picks tracks (stage effects under the zoom, screen effects above, zooms in between). |
| `quickIcons.tsx` | The Quick Effects tile thumbnails: one small SVG per effect showing what it does to the picture. |
| `panels/` | One file per panel group. `ComponentEditor.tsx` builds the settings of any component from its props schema. |
| `Dialogs.tsx`, `ExportMode.tsx`, `exporting.ts` | Windows (new project and sequence, speed, markers…), the export page, and the export that runs. |
| `audioPreview.ts` | The live audio engine (all sound in the Program monitor; the Player itself is muted):<br>• one slot per audible clip at the playhead, kept loaded while paused so Play is instant;<br>• the picture is the clock: drift is eased out by nudging playback speed ±4 %, and only a real jump (over 0.3 s) is corrected with a seek;<br>• all clip audio effects, pan, reverse and pitch. |
| `maskTrack.ts` | Mask tracking. |
| `theme.css`, `shell.css`, `panels.css`, `windows.css` | Styles: values and controls, the window, the panels, dialogs. |

## AI (`app/server/llm.ts`, `assistant2.ts`, `elements.ts`)

- **Router** (`llm.ts`, sidecar `gateway.py`) tries local Qwen4-35B-A3B first in `auto` mode. `CLS_AI=qwen`
  keeps both services on the local endpoint. OpenRouter remains available when the route permits it. The sidecar
  records model, tokens, status, and latency in `logs/llm-requests.jsonl`.
- **Assistant** (`assistant2.ts`, `intent-assistant.ts`) classifies the request, plans typed intents, and previews
  the ops produced by the intent compiler. Instructions, stable sequence summary, and changing candidate IDs sit in
  separate messages. The compiler applies edits to a clone, checks the result, and sends just the failed step back for
  repair. The user applies the checked preview against its original project revision.
- **Who chooses in Auto Edit** (`auto-jobs.ts`, `auto-picks.ts`): nobody (rules), Qwen (`qwenOnly` in `llm.ts`), an online model with a key, or the owner's subscription. Whoever was chosen
  decides, or the job fails and nothing changes; there is no step to somebody else. `subscriptions.ts` asks through the provider's own program (`claude`, `codex`): the question on its input,
  no tools, an empty folder, none of our environment, and without the settings of its user, which can lead Claude Code to another provider. It is on only with `<studio root>/owner.json`
  (`{ "subscriptions": true }`): a product that is sold may not do this with its users' plans (T-0101).
- **The form of an answer:** only the local model is held to a schema by a grammar. Online models are told it in the prompt (`toldForm`).
- **Element designer** (`elements.ts`, `engine/src/element/`) gives the model a stable guide and worked examples,
  then the context and brief. It normalizes common generated numeric expressions and checks the shape, formulas,
  and rendered motion before returning a spec for the `Generated` component.
- **Auto-edit planner** (sidecar `planner.py`) asks for a beat sheet and visual choices through forced tools. Qwen
  sees the numbered narration, target IDs and their visible time ranges. `app/server/auto-edit.ts` compiles the plan
  with the same intent compiler as the assistant. `qa.py` sends invalid placements, sparse beats and optional
  program-frame findings into one repair pass. The project is saved as a single v2 revision with undo history and
  protection for locked and user-edited clips. [Auto-edit workflow](../ai/auto-edit.md)

See [Running on a local model](../ai/local-model.md) for setup and [AI results](../ai/results.md) for measurements.

## Conventions

- Times are seconds (sequence seconds on the timeline, clip-local seconds for keyframes). Component boxes are % of
  the frame; graphic layers are px of the sequence frame.
- Ids are short strings (`c12`, `V3`, `m4`). Track ids are stable even when names are renumbered.
- `meta.origin` says who made a clip (`ai`, `user`, `template`); `meta.locked` protects it from AI passes.
- Heavy files never go on C:. Everything runtime lives under the studio root ([operations](operations.md)).
