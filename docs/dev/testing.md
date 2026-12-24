# Testing

Run tests from the folder shown. `tsx` is used through Node directly: `node ../node_modules/tsx/dist/cli.mjs <file>`
from `app/` or `engine/` (written `tsx` below). Browser tests need the server running at http://localhost:4173 and
work on **copies** of projects, never the originals.

## Release check: everything at once

`tsx scripts/release-check.mts` (app) runs every self-contained check one after another (both typechecks, the board, the
command layer, CLI, project lock, intents, OTIO, VFR, offline, licence guard, redaction, combos, and the sidecar) and
prints one pass/fail table, in about 4 minutes. None of them needs the dev server, the local model or the network.
- `--full` adds the render, export and encoder checks (overlays, camera stack, combo audio, encoder ladder,
  export-verify on GPU and CPU, all 236 effects); expect about an hour.
- `--only seq,cli` runs a subset; `--list` shows the names; `--report out.json` saves the results.
- Each run uses its own temp folder under the studio root and deletes it, so render leftovers can't pile up on C:.
- Sidecar modules that need `pytest` (not installed) are reported as skipped, not failed.

## What to run before pushing

| Change touches | Run |
|---|---|
| `app/shared/`, `engine/src/seq/` | `tsx test/seq.test.mts` (app) |
| The renderer, effects, components, `quick.ts` | `tsx test/effects-render.mts <out> [filter]` (app), with a filter for the area you changed |
| UI panels, keys, editing flows, playback | `npx tsc --noEmit`, `npx vite build`, then `tsx test/ui-all.mts` (app): every test in the browser, on a server of its own, in about two minutes. `--only cuts-ui` for one |
| How the interface looks | `tsx test/ui-tour.mts` (app) photographs every panel, window, menu and workspace; `tsx test/ui-speed.mts` measures how smooth it is |
| Export, `pipeline2.ts`, `hw.ts` | `tsx test/export-verify.mts` (app), in normal and `CLS_FORCE_CPU=1` mode |
| Sidecar | `uv run pytest` (sidecar) |
| Schemas, ops, effects, components, commands | `tsx scripts/gen-docs.mts` (app) to regenerate `docs/reference/` |

## The tests

### Model and command layer

| File | What it checks |
|---|---|
| `app/test/seq.test.mts` | v2: migration of every real project, and the editing rules of the command layer (ripple, sync lock, links, transitions, track insertion…). Must stay green. |
| `app/test/ops.test.ts` | v1 command layer (`npm test` in `app/`). |
| `app/test/studio-open.mts <dir> [--remigrate]` | Opens (and if needed migrates) a project and prints a summary. |

| `app/test/styles.test.mts` | All styles and switches: complete, readable, in fonts that are there, really different, with a preview. |
| `app/test/style-director.test.mts` | What the style director reads, asks, changes and never does. `style-bench.mts` and `style-requests.mts [model]` measure how often it is right. |
| `app/test/whisper.test.mts`, `sidecar/tests/test_asr_engines.py` | Both speech engines and the word times. `CLS_WHISPER_CLI` and `CLS_WHISPER_MODEL` try a real whisper.cpp, too; `measure_word_times.py` repeats the measurement. |
| `app/test/review.test.mts` | Taking single pieces of an edit back, on a small timeline and on a real Auto Edit. |
| `app/test/licence.test.mts`, `app/test/licence-ui.mts` | Trial, licence keys and signed licences, against a stand-in for Polar; the windows for it. |
| `app/test/local-models.test.mts` | LM Studio, Ollama, llama.cpp, newer OpenAI models and Claude: stand-ins that refuse what the real ones refuse. |
| `app/test/files.test.mts` | How files are sent to the player and the exporter: parts, changes, nothing outside the project, only pages of this PC, and a 40 GB recording at once. |
| `app/test/import.test.mts`, `vfr.test.mts` | Bringing recordings in: MKV and MOV repacked bit for bit with every picture in its place, others encoded, variable frame rates in step with the sound. |
| `app/test/record.test.mts`, `record-ui.mts`, `record-desktop.mts` | Recording: pieces, pauses, an even rate, the pointer, one that was cut off; in Chrome with pretend devices; in the desktop app with the real screen and the real microphone for five seconds, of which only technical facts are looked at and which are deleted at once: that the voice is on it, that the shortcut zooms where its frame was, and that neither frame nor bar is in the picture (run by hand; `--app folder` tries a finished build). |
| `app/test/minds.test.mts` | The choices of Auto Edit with stand-ins for Qwen, an online model, Codex and Claude Code: whoever is chosen is asked, nobody else, and a failure changes nothing. |
| `app/test/record-auto.mts` | From a recording to a finished Auto Edit: camera and screen at the same moment everywhere, the pointer in framed scenes, the face in front (needs the server; by hand, three minutes). |
| `app/test/steady.test.mts`, `cameras.test.mts`, `extras-ui.mts` | Footage whose shake is known, measured and held still in the export; sets of cameras, switching, who speaks; all of it and HEVC with mouse and keys. |
| `app/test/colour-labels.test.mts` | Recordings that say how their colours are meant, in every way or not at all, look the same in the editor and in both exports. |
| `app/test/lut.test.mts`, `fx-ui.mts` | Colour tables: read as they are meant, shown nearly as they say. The effect tiles in the editor, and that a video is never loaded again while it plays. |
| `app/test/export-kinds.test.mts` | GIF, MP3, WAV, one picture, chapters: what is really in the files. |
| `app/test/sound-tools.test.mts`, `sound-ui.mts` | Beats of made-up songs, a talk and its noisy copy, voices with known faults, fillers; the same with mouse and menus. |
| `app/test/fast-same.mts` | The fast export against screenshots, picture by picture (by hand, on any project). |
| `app/test/history.test.mts` | What can be undone after thousands of steps. |
| `app/test/rescue.test.mts` | Project files that are empty, cut off, full of zeros or missing, damaged steps and transcripts, and a file somebody else is reading: nothing is lost. |
| `app/test/run.test.mts` | Running other programs and work in the background: progress, stopping, and that nothing takes the editor down. |
| `app/test/server-robustness.test.mts` | Broken and hostile requests, events, what may be opened in Windows, and how the page is cached. |
| `app/test/help.test.mts` | The user guide in the app: links, pictures, nothing for developers, and every quoted message is one the program says. |
| `app/test/packaged-smoke.test.mts` | The finished app in a PC made to look new: first start, example, import, edit, export, Auto Edit, command line, agent, closing. Builds it with `scripts/pack.mts` if there is none. |
| `sidecar/tests/test_ocr_scan.py` | Reading the screen: only what changed, and nothing lost by that. |
| `app/test/mcp.test.mts` | The MCP server as a process, in both generations of the protocol. |
| `app/test/style-probe.test.mts`, `sidecar/tests/test_style_probe.py` | A style from a reference video, on clips whose cuts, zooms, captions and sound are known. |
| `app/test/captions.test.mts` | Where captions and subtitles are cut. |
| `app/scripts/trait-effects.mts` | Every switch of a style changes a real edit (needs `projects/_qa-auto2`). |
| `app/test/review-ui.mts` | Going through an Auto Edit with mouse and keyboard (needs the server). |
| `app/test/style-ui.mts` | The Style panel with mouse and keyboard (needs the server). |

### Rendering and effects

| File | What it checks |
|---|---|
| `app/test/effects-render.mts <out> [filter]` | Renders every Quick Effects tile, standard effect, fixed effect and transition (at cuts and one-sided) and compares frames with PSNR:<br>• with the old editor's render of the same tile;<br>• with a no-effect baseline;<br>• plus track-placement checks (zooms never over titles, highlights under the zoom, never onto hidden tracks).<br>Exits non-zero on any failure. PNGs go to `<out>`. Status and history: [premiere/effects-status.md](../premiere/effects-status.md). |
| `engine/scripts/compare-v2.ts <dir> <out> [n]` | A migrated project renders like the original (v1 beat renderer vs v2). |
| `engine/scripts/determinism.ts` | The same frames render identically twice. |
| `engine/scripts/still.ts` | One frame through the real renderer. |
| `app/test/stillcheck.mts`, `gallery.mts`, `elsheet.mts` | Visual contact sheets: effects and elements on real footage. |

### Browser (needs the server)

| File | What it checks |
|---|---|
| `app/test/ui-all.mts` | All of the ones below that belong to the editor, a few at a time. Part of the release check (`--full`). |
| `app/test/ui-work.mts` | One check for every bug found in December 2026: snapping, writing in the picture, dragging, undo while saving, keys after a click… |
| `app/test/e2e-pro.mts` | The editor end to end on a copy of `showcase`: workspaces and panels, tools, In and Out, dragging to the timeline, cuts, undo, effects, each panel. |
| `app/test/e2e.mts`, `e2e-project.mts`, `media.test.mts` | The old editor and project/media setup. |
| `app/test/shot.mts out.png [--project] [--js] [--shot]` | Screenshots of the running editor (used for the docs images). |
| `app/test/playback.mts [project-dir]` | Playback feel in a visible (headless) Chrome:<br>• Play → first frame under 90 ms in the Program and Source monitors;<br>• real-time playback;<br>• audio with no jumps (heard as repeats), not rebuilt on resume, drift under 45 ms;<br>• Space after clicking the Play button, holding Space and quick taps all toggle correctly;<br>• Pause leaves no audio playing. |

### Export and performance

| File | What it checks |
|---|---|
| `app/test/export-verify.mts` | Exports with effects and an A/V-sync test clip in GPU and CPU mode: `ffprobe` (codec, size, fps, duration), frame PSNR against `renderStill`, flash-to-beep offset within one frame, GPU vs CPU parity. |
| `app/test/bench-10m.mts` | A 10-minute real edit: export timings in GPU and CPU mode. |
| `engine/scripts/benchmark.ts` | Render speed by resolution, concurrency and encoder. |

### AI

| File | What it does |
|---|---|
| `app/test/ask.mts` | Talk to the assistant from the command line. |
| `app/test/ai-bench.mts` | Scores 22 real assistant requests and five element briefs on a `_qa-*` copy of `showcase`. Assistant edits must pass both the outcome assertion and the checked dry run. Defaults to local Qwen. |
| `app/test/intent-loop.test.mts` | Exercises intent compilation, grounding and bounded repair without calling a model. |
| `app/test/element-formulas.test.mts` | Checks element formula normalization, literal text, and the cacheable prompt prefix without using a model. |
| `app/test/free-models.mts` | Which free OpenRouter models the key can use (uses one request per model). |
| `app/test/model-bench.mts`, `design.mts` | Element designer quality across models / briefs. |

The cloud free tier allows about 50 requests a day: don't loop AI tests.

Run the local benchmark from `app/` after copying `showcase` to `projects\_qa-ai-bench` under the studio root.

```powershell
node ../node_modules/tsx/dist/cli.mjs test/ai-bench.mts --ai qwen --project D:/ChumpsLabStudio/projects/_qa-ai-bench
```

Use `--only assistant` or `--only elements` to run one suite, `--cases chart,wifi` to select cases, and `--out` to
keep each run in its own results directory under the studio cache on D:. `--element-strict 0|1` compares JSON mode
with the schema grammar. `--element-effort off,low,low` selects the reasoning effort for each of the three attempts.
Assistant overrides are `--assistant-strict 0|1`, `--assistant-effort off|low`, `--frame always|never`, and
`--frame-w 768`. Frame review is off by default. The benchmark prints the pass count and median elapsed time, and saves individual responses and a
JSON summary. Use `seq.test.mts --qa-only` to run the migration checks on `_qa-*` projects along with the synthetic
editing checks.

### Sidecar

`cd sidecar && uv run pytest`: compiler rules, regression fixes, model-gateway fallback. All offline.

For a real local planner run, use a copy of `showcase` at `D:\ChumpsLabStudio\projects\_qa-plan`. From `sidecar/`,
use the existing environment and require Qwen for the entire run.

```powershell
$env:CLS_AI = 'qwen'
$env:PYTHONPATH = 'src'
& 'D:/ChumpsLabStudio/envs/sidecar/Scripts/python.exe' -m cls_sidecar.prototype D:/ChumpsLabStudio/projects/_qa-plan --replan --no-vl
```

`prototype_report.json` includes the model, timing and token counts by request, plus the compiled layout and render
statistics. The QA copy holds the model plans and the MP4. `test_local_qwen.py` exercises local routing and forced
tool schemas with a mocked transport and can be run without the model.

## Test media

- `D:\ChumpsLabStudio\qa-media\` holds generated test clips (4K60, 9:16, 23.976, VFR, ProRes, a 30-minute file, an
  A/V sync flash/beep clip, alpha PNG, WAV/MP3).
- Real footage is in the `showcase` and `demo*` projects.
- Copy a project to `projects\_qa-<name>` before testing on it.
