# Testing

Run tests from the folder shown. `tsx` is used through Node directly: `node ../node_modules/tsx/dist/cli.mjs <file>`
from `app/` or `engine/` (written `tsx` below). Browser tests need the server running at http://localhost:4173 and
work on **copies** of projects, never the originals.

## What to run before pushing

| Change touches | Run |
|---|---|
| `app/shared/`, `engine/src/seq/` | `tsx test/seq.test.mts` (app) |
| The renderer, effects, components, `quick.ts` | `tsx test/effects-render.mts <out> [filter]` (app), with a filter for the area you changed |
| UI panels, keys, editing flows | `npx tsc --noEmit` (app), then `tsx test/e2e-pro.mts` (app) |
| Monitors, playback, keys, `audioPreview.ts` | `tsx test/playback.mts` (app) |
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
| `app/test/e2e-pro.mts` | The Premiere-style editor end to end on a copy of `showcase`: workspaces and panels, tools, I/O/lift, drag to timeline, add edit, undo, effects in Effect Controls, each panel renders. |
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
| `app/test/free-models.mts` | Which free OpenRouter models the key can use (uses one request per model). |
| `app/test/model-bench.mts`, `design.mts` | Element designer quality across models / briefs. |

The cloud free tier allows about 50 requests a day: don't loop AI tests.

### Sidecar

`cd sidecar && uv run pytest`: compiler rules, regression fixes, model-gateway fallback. All offline.

## Test media

- `D:\ChumpsLabStudio\qa-media\` holds generated test clips (4K60, 9:16, 23.976, VFR, ProRes, a 30-minute file, an
  A/V sync flash/beep clip, alpha PNG, WAV/MP3).
- Real footage is in the `showcase` and `demo*` projects.
- Copy a project to `projects\_qa-<name>` before testing on it.
