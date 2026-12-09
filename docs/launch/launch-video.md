# Chumps Lab Studio Launch Video — Production Report (`T-0024`)

This launch video was planned, scripted, edited, and reviewed **inside Chumps Lab Studio itself** (`D:\ChumpsLabStudio\projects\launch-chumps-lab-studio`), with **Antigravity acting as the sole AI editor**. **Zero LLM calls** were made to local Qwen (`:8081`), OpenRouter, `/api/v2/assistant`, `/api/elements/design`, or `/api/replan`; offline speech models only (Kokoro TTS + Parakeet CPU ASR) generated the voiceover and word timestamps.

Every programmatic edit went through `POST /api/v2/ops` (`X-Studio: 1`, `dryRun: true` first, `author: 'ai'`, descriptive `note`), paired with interactive headless Chrome UI passes (clicking Quick Effects `Flash` and Essential Sound auto-ducking) and lossless `1920×1080` headless Chrome screen captures (`CLS_WEB_PORT=4174`).

---

## 1. Final Renders & Export Metrics

All final MP4 exports and reports live on `D:` under `D:\ChumpsLabStudio\renders\launch\`:

| Output | Path | Resolution & FPS | Duration (Frames) | Size | Encoder (`concurrency`, GL) | Export Time | Loudness / Peak (`ebur128`) |
|---|---|---|---|---|---|---|---|
| **GPU 16:9 Master** | `D:\ChumpsLabStudio\renders\launch\chumps-lab-studio-launch-1080p-gpu.mp4` | `1920×1080`, `30 fps` | `86.80 s` (`2604 f`) | `43.42 MB` (`4001.5 kbps`) | `h264_nvenc` (`concurrency: 1`, `angle`) | `519.4 s` (`.report.json`) / `530.7 s` HTTP | `-14.5 LUFS`, `2.3 LU`, `-2.5 dBFS` |
| **CPU 16:9 Parity** | `D:\ChumpsLabStudio\renders\launch\chumps-lab-studio-launch-1080p-cpu.mp4` | `1920×1080`, `30 fps` | `86.80 s` (`2604 f`) | `51.92 MB` (`4785.4 kbps`) | `h264_mf` (`concurrency: 6`, `angle`, `hardware: false`, uncached) | `186.6 s` (`.report.json`) / `187.8 s` HTTP | `-14.5 LUFS`, `2.3 LU`, `-2.5 dBFS` |
| **Vertical 9:16 Cut** | `D:\ChumpsLabStudio\renders\launch\chumps-lab-studio-launch-vertical-9x16.mp4` | `1080×1920`, `30 fps` | `42.00 s` (`1260 f`) | `11.07 MB` (`2109.2 kbps`) | `h264_nvenc` (`concurrency: 1`, `angle`) | `221.6 s` (`.report.json`) / `222.8 s` HTTP | `-14.5 LUFS`, `2.0 LU`, `-2.5 dBFS` |

> **GPU vs CPU Parity (`ffprobe` + `ffmpeg psnr`):**
> - Full-stream PSNR (`chumps-lab-studio-launch-1080p-gpu.mp4` vs `chumps-lab-studio-launch-1080p-cpu.mp4`): **`49.21 dB` average** (`Y: 48.67`, `U: 50.30`, `V: 50.82`, `min: 42.61`, `max: 87.86`).
> - Spot timestamps: `t=2.8s` **`48.52 dB`** · `t=13.5s` **`54.53 dB`** · `t=35.8s` **`50.71 dB`** · `t=47.0s` **`52.16 dB`** · `t=64.5s` **`52.42 dB`** · `t=82.5s` **`51.96 dB`**.
> - Note on speed: while Qwen4-35B-A3B sat resident on the RTX 5050 Laptop GPU (`~827 MiB` VRAM free out of `8151 MiB`), Remotion dropped GPU render concurrency to `1`, whereas `encoder: 'cpu'` used 6 workers (`concurrency: 6`) + Windows Media Foundation `h264_mf` (from `T-0026`) and finished uncached **2.78× faster** (`186.6 s` vs `519.4 s`).

### Poster & Thumbnail Stills (`docs/assets/launch-*.jpg`)

| Poster (`t = 76.0 s`) | Before / After Proof (`t = 47.0 s`) |
|---|---|
| ![Launch Poster — Edited Inside Chumps Lab Studio](../assets/launch-poster.jpg) | ![Before / After Split-Screen Over Real Showcase](../assets/launch-thumb-before-after.jpg) |

| Quick Effects Combo Preview (`t = 35.8 s`) | CTA Wordmark & Tagline (`t = 82.5 s`) |
|---|---|
| ![Quick Effects Zoom + Highlight + SFX Drag Preview](../assets/launch-thumb-combo.jpg) | ![Chumps Lab Studio Wordmark & CTA End Card](../assets/launch-thumb-wordmark.jpg) |

---

## 2. Taglines (3 Options + Chosen Pick)

1. **"Premiere's timeline. AI's first cut. On your own machine."** ← **PICK** (used on CTA card & final spoken line)
2. *"Edit screen recordings in minutes, not hours — without leaving your laptop."*
3. *"The local-first AI editor built like Premiere, for faceless tech videos."*

**Why #1 wins:** Seven short words per beat (`Premiere` familiarity + `AI` speed + `local` trust), zero fluff, easy to read cleanly above `[link] · [date]` at thumbnail scale.

---

## 3. Voiceover Scripts, Pronunciation Fix & Music

- **Voice synthesis:** Offline Kokoro CPU (`python -m cls_sidecar.tts --voice am_michael --rate 1.13`).
- **ASR word timestamps:** Offline Parakeet CPU int8 (`python -m cls_sidecar.asr --cpu --int8`) after downsampling Kokoro's 48 kHz mono WAV to 16 kHz mono PCM WAV.
- **Kokoro pronunciation fix:** Passing literal `"Qwen"` caused Kokoro to read `"Q-N"` (`QN`). Switching the TTS input string to phonetic `"Kwen"` produced clean `"Qwen"` pronunciation (confirmed by Parakeet ASR hearing `"Quen"`), while transcript normalization restored `"Qwen"` in all on-screen captions.
- **Music (`app/scripts/launch-music.mts`):** Deterministic CC0-1.0 stereo 48 kHz WAV synthesizer (`generateMusicBed()`), `Dm9 → Fmaj7 → Bbmaj7 → C6` at `112 BPM`, double-pass `1650 Hz` low-pass filtered, dynamic quiet hook (`0..2.4 s`), lift on snap, gentle fade-out, normalized to `-3.0 dBFS` peak (`-14.6 LUFS` bed).

### 16:9 Script (`85.65 s` narration / `86.80 s` sequence)

| # | Start (s) | Spoken Line (caption spelling) |
|---|---|---|
| 1 | `0.15` | Raw screen recordings are boring. |
| 2 | `2.00` | Until they aren't. |
| 3 | `3.50` | Making faceless tech videos is a grind. |
| 4 | `6.40` | Zooms, sound effects, captions, cutting silence. It eats hours before you publish. |
| 5 | `12.20` | Meet Chumps Lab Studio. A Premiere-style video editor with AI built in, for screen-recording tutorials. |
| 6 | `19.00` | Same panels, tools, and shortcuts you know — plus an AI that plans your first cut. |
| 7 | `24.80` | It runs locally on your own machine: local Qwen model, local transcription, local rendering. Zero uploads. |
| 8 | `32.40` | Pick a Quick Effects combo, drag a box, and it places zoom, highlight, and synced sound in one undo step. |
| 9 | `40.40` | Tweak colour, timing, or text anytime in Effect Controls. |
| 10 | `45.00` | Here is real proof. Plain recording on the left. On the right, an AI-planned edit: counter, karaoke captions, zooms, blur, and arrows. |
| 11 | `55.20` | Generate captions from the transcript — pop words, karaoke, or S R T — and delete words to cut video. |
| 12 | `62.20` | Every change flows through one typed command layer for UI, AI, and scripts. |
| 13 | `67.80` | Exports match your monitor on GPU or CPU, normalized to minus 14 LUFS. |
| 14 | `73.60` | In fact, this entire launch video was edited inside Chumps Lab Studio itself. |
| 15 | `78.60` | Premiere's timeline. AI's first cut. On your own machine. Try it at the link below. |

### 9:16 Vertical Script (`41.21 s` narration / `42.00 s` sequence)

1. `0.15`: Raw screen recordings are boring. Until they aren't.
2. `3.40`: Zooms, captions, and sound effects eat hours before you ever hit publish.
3. `7.60`: Meet Chumps Lab Studio. A Premiere-style video editor with AI built in, running locally on your own machine.
4. `14.20`: Pick a Quick Effects combo, drag a box on the monitor, and it places the zoom, highlight, and sound together in one undo step.
5. `21.80`: Here is real proof: raw screen recording on the left, an AI-planned edit on the right — counter, karaoke captions, zooms, blur, and arrows.
6. `30.20`: Export on GPU or CPU, matched to your monitor. Try Chumps Lab Studio at the link below.

---

## 4. Beat-by-Beat Shot Lists & Custom Elements

### Four Hand-Authored `Generated` Elements (`app/scripts/launch-elements.mts`)

All four specs pass `ElementSpec.parse()` and `checkSpec()` with **0 errors, 0 warnings**, matching `footage-first` tokens (`#FFD60A` yellow accent, `#FF453A` coral red, `Archivo Black` / `Inter`):

1. **`ChumpsLabWordmark`** (`720×260` viewBox) — **Placeholder logo** built from playhead-across-tracks glyph + `CHUMPS LAB` / `STUDIO · LOCAL AI VIDEO EDITOR`. Must be replaced by the user's final brand mark.
2. **`EditingHoursClock`** (`500×300` viewBox) — Spinning clock face beside staggered chore pills (`ZOOMS & PANS`, `SYNCING SFX`, `TIMING CAPTIONS`, `CUTTING SILENCE`).
3. **`LocalStackDiagram`** (`800×260` viewBox) — Animated 3-node pipeline (`LOCAL AI: Qwen4-35B-A3B` → `ASR + EDITOR: Parakeet + Remotion` → `EXPORT: NVENC or x264 CPU`) under `YOUR OWN MACHINE · ZERO UPLOAD`.
4. **`OpsCommandPulse`** (`780×260` viewBox) — Diagram converging `EDITOR UI`, `AI EDITOR`, and `SCRIPTS` into `51 TYPED OPS (studio.json + undo)` → `LIVE PREVIEW` / `MATCHED MP4`.

### 16:9 Shot List (`seq1`, `Launch 16x9`, `0.00–86.80 s`)

| Beat | Time (s) | Visuals & Camera (V1–V6) | Audio & SFX (A1–A4) |
|---|---|---|---|
| **1. Hook** | `0.00–4.00` | Genuine raw `showcase` IDE (`RAW SCREEN RECORDING`) → at `2.35s` `Flash` + `Glitch` + `SlideTitle` (`UNTIL THEY AREN'T.` at `y=22`) snapping into edited `showcase` clip. | `riser` (`1.68s`) → `impact` + `whoosh_short` (`2.30s`) |
| **2. Problem** | `4.00–12.15` | Dimmed raw footage (`-0.75` exposure) + `TiltedLabel` (`HOURS OF GRIND`, stage) + `EditingHoursClock` (`V5`, `4.15–11.85s`) → `whip` transition into headless Premiere timeline (`02-timeline-edit.mp4`) + `StrikeReplace` (`V4`, `HOURS OF MANUAL EDITS` → `ONE STUDIO WORKFLOW`). | `tock` (`4.35, 5.80, 7.20s`), `whoosh_short` (`8.15s`), `pop` (`8.70s`) |
| **3. Product Reveal** | `12.15–24.70` | Dark matte + `ChumpsLabWordmark` → `01-home.mp4` + `LowerThird` (`Chumps Lab Studio`) → `02-timeline-edit.mp4` with `Zoom` into Timeline/Tools + `Header` (`PREMIERE PANELS, TOOLS & SHORTCUTS`). | `riser` → `bloom` (`12.22s`), `chime` (`13.05s`), `whoosh_short` (`19.55s`) |
| **4. Local-First** | `24.70–32.30` | Gaussian-blurred dimmed UI + `LocalStackDiagram` → crisp `05-program-playback.mp4` + `ToastCard` (`Runs 100% Locally`). | `blip` (`25.0s`), `confirm` (`27.2s`), `pop` (`29.4s`) |
| **5. Quick Effects & EC** | `32.30–44.80` | `03-combo-place.mp4` zoomed into Program Monitor showing live dashed `2.2×` zoom-frame preview + click placement → `04-effect-controls-color.mp4` zoomed into Effect Controls live title colour change (`#FFD60A` → `#FF453A` → `#FFD60A`). | `whoosh` (`33.35s`), `mouse_click` (`35.6s`), `knock` (`37.6s`), `blip`, `pop` |
| **6. Real Proof** | `44.80–55.10` | `ChapterCard` (`01 · REAL AI OUTPUT`) → true animated pixel split-screen wipe (`V1` edited `showcase`, `V2` raw `showcase` keyframed via `inOutCubic` `crop.right` tracking `V5` `BeforeAfter` `85%→12%` divider) + top-positioned captions clearing `showcase` built-in captions → full `showcase` colour-wipe/highlight/arrow segment with top-right `Header`. | `riser`, `impact` (`44.8s`), `whoosh_out` (`46.3s`) |
| **7. Captions, Ops, Export** | `55.10–73.60` | `06-captions-text.mp4` zoomed into Text panel + `SlideTitle` (`TRANSCRIPT & CAPTIONS`) → blurred backdrop + `OpsCommandPulse` → `07-export-dialog.mp4` zoomed into Hardware/Encoder/`-14 LUFS` controls + `ToastCard`. | `blip`, `pop`, `bloom`, `confirm`, `whoosh` |
| **8. Meta & CTA** | `73.60–86.80` | `08-launch-timeline.mp4` (`srcIn: 0`, headless Chrome playing `launch-chumps-lab-studio` itself!) + `SlideTitle` (`EDITED IN CHUMPS LAB STUDIO`) → cross dissolve + UI-clicked `Flash` (`79.17s`) → End Card on separate tracks (`V3` `ChumpsLabWordmark`, `V4` `Title` tagline, `V5` `ToastCard` with `[link] · [date]`, `V6` `FadeBlack`). | `chime` (`73.9s`), `riser` (`78.75s`), `impact` (`79.32s`), music gentle swell into end (`rev 25` 12-keyframe curve) |

### 9:16 Vertical Cut (`seq2`, `Launch Vertical 9x16`, `0.00–42.00 s`)

Recut at `1080×1920` (`30 fps`, `footage-first`, `-14 LUFS`) with top-zone titles / `Generated` diagrams (`y: 10–24%`), centered 16:9 screen footage (`01–03, 05, 07` + synced `BeforeAfter` split-screen at `y: 34, h: 32`), lower-third word-pop captions (`V5`), and multi-track CTA end card (`V2` Wordmark, `V3` Card, `V4` Tagline, `V5` FadeBlack) at `37.40–42.00 s`.

---

## 5. Claims Verification & Doc Inconsistencies

### Verified Claims Checklist

| Claim in Launch Video | Verification Source in Repo / Studio | Status |
|---|---|---|
| Works like Premiere (panels, tools, shortcuts) | `app/src/pro/Shell.tsx` (8 workspaces), `commands.ts` (Premiere default shortcuts), `Timeline.tsx` (razor, ripple, roll, slip, slide, rate stretch) | True |
| Quick Effects Combo places Zoom + Highlight + SFX in 1 undo step | `app/src/pro/combos.ts` (21 combos with shared `groupId`), `app/shared/seqops.ts` | True |
| Every setting editable in Effect Controls | `app/src/pro/panels/EffectControls.tsx` + `ComponentEditor` | True |
| 51 typed v2 ops (`studio.json` + single undo batch + AI authorship) | `app/shared/seqops.ts` (51 ops in `SeqOp` union), `history2/` JSON patches | True |
| Local Qwen4-35B-A3B first + Parakeet ASR + Kokoro TTS + CC0 SFX | `app/server/llm.ts:1` (local Qwen first, OpenRouter optional fallback; updated in `b04e5b9`), `sidecar/src/cls_sidecar/asr.py`, `tts.py`, `D:\ChumpsLabStudio\library\sfx\catalog.json` (206 files) | True |
| Genuine before/after proof (`showcase`) | `D:\ChumpsLabStudio\projects\showcase\media\footage.mp4` vs `renders\edd-1080p-x264-veryfast-crf18.mp4` | True |
| Transcript-to-captions (pop, line, karaoke, SRT) & delete words to cut video | `app/src/pro/panels/TextPanel.tsx`, `engine/src/components/Captions.tsx` | True |
| GPU (`h264_nvenc`) or CPU (`h264_mf` / x264) export normalized to `-14 LUFS` | `engine/scripts/lib/hw.ts`, `pipeline2.ts`, tested in this task (`49.21 dB` PSNR, `-14.5 LUFS`) | True |
| Style system (`docs/style/design.md`) & Agent CLI (`T-0004`) omitted from claims | Explicitly omitted from script and captions | Compliant |

### Documentation Inconsistencies Found

| Doc & Line | Inaccuracy Observed | Reality in Codebase |
|---|---|---|
| `README.md:11` | Badge displays `effects-140 of 140 render checks` | Full suite has expanded to 189 checks (`185/189`, 4 legacy comparisons tracked in `T-0010`; see `docs/progress/premiere-remake.md:266`). (Note: `b04e5b9` fixed `README.md`'s local Qwen/offline/`.otio` prose.) |
| `docs/dev/server-api.md:53-55` | PowerShell snippet omits the mandatory `X-Studio: 1` header | All mutating `/api/` routes enforce `X-Studio: 1` (`403 forbidden` without it). |
| `docs/dev/server-api.md:19` | Says `POST /api/v2/import` *"Imports files (copied into `media/`, ...)"* | Actually scans files already in `media/` (top-level only); callers must copy into `media/` first or use `POST /api/media/upload`. |
| `docs/guide/editor-guide.md:110` | Says *"Music ducks under dialogue automatically"* | Not automatic on clip drop — user must select the music clip in Essential Sound and click **Generate Keyframes**. |
| `docs/guide/editor-guide.md:128` | Says AI Assistant *"uses free cloud models first, then the local model"* | Outdated vs `app/server/llm.ts:1`: `auto` mode tries local Qwen4-35B-A3B first, cloud free tier as fallback. |
| `docs/guide/getting-started.md:16` | Still cites *"the local Bonsai model"* | Local model is now **Qwen4-35B-A3B**. |
| `docs/dev/operations.md:37,86` | Still names `the Bonsai 2 GGUF` (`8089`) and `~6 GB onto the GPU in about a minute` | Local LLM is Qwen4-35B-A3B on `:8081`. |

---

## 6. Shots to Record Later With the Real Model

Because no Qwen or OpenRouter requests were allowed in `T-0024`, live model shots were omitted rather than faked:
1. **Live AI Assistant edit preview + Apply/Discard:** Open `_qa-launch-showcase`, ask `"zoom into the code at 0:12 and add a whoosh"`, record the real streamed/previewed ops and monitor preview before clicking **Apply**.
2. **Live Element Designer (`POST /api/elements/design`):** Type `"a speedometer at 78%"` in Graphics Templates on Qwen4-35B-A3B, show the generated `Generated` element appear on the canvas, and tweak a live slider.
3. *(Optional addendum)* **Strict Offline Mode (`CLS_OFFLINE=1`)** & **OpenTimelineIO (`.otio`) handoff button**, both of which landed on `main` while `T-0024` ran.

---

## 7. Driving the Editor as an AI Agent (Input for `T-0004`)

### What Worked Well
- **`dryRun: true` + atomic `POST /api/v2/ops` batches:** Catching invalid track names, bad IDs, or out-of-range times before touching `studio.json`, with one undo step per batch and full `history2/` JSON patch auditing (`25` clean patches recorded).
- **Rich typed surface (51 ops):** Clip placement, Effect Controls parameter changes, keyframe curves, transitions, tracks, markers, and multiple sequences (`seq1` + `seq2`) worked reliably without UI fragility.
- **`ElementSpec` + `checkSpec()`:** Validating `Generated` SVG diagrams deterministically before pushing specs eliminated runtime surprises.

### Pain Points, Missing Routes & Errors Hit

| # | Area | Exact Friction / Error | Impact & Suggested CLI/API Improvement |
|---|---|---|---|
| 1 | `POST /api/v2/library` + `/api/v2/import` | `POST /api/v2/library` (`kind: 'sfx'`) copies `.wav` into `media/sfx/` **without** creating a Project `Item`, and `POST /api/v2/import` ignores subdirectories like `media/sfx/`. | Forces agents to manually construct `add_item` ops. Option `addItem: true` or subdirectory scan in `import` fixes this cleanly. |
| 2 | `POST /api/v2/export` blocking HTTP | Export blocks the single HTTP response until the whole render finishes (`188–531 s`), tripping Node/undici `fetch()`'s default `300 s` `headersTimeout` (`HeadersTimeoutError` / `UND_ERR_HEADERS_TIMEOUT`). | `launch-export.mts` had to use raw `node:http` with `timeout: 0`. Long-running agent exports need an async job ID + status endpoint or SSE/NDJSON progress streaming. |
| 3 | `add_clip` silent `overwrite` truncation | `add_clip` defaults to `mode: 'overwrite'` (`clearRange`), silently trimming or deleting earlier overlays on the same track (`CTA · Wordmark` trimmed to `0.40 s`, `EditingHoursClock` truncated by `StrikeReplace`) with **zero warning** in `notes`. | Agents placing simultaneous overlays expect compositing or at least a `note` warning `"trimmed 2 overlapping clips on V5"`. |
| 4 | Unchecked component `props` in `add_clip` / `set_clip` | Passing wrong prop keys or omitting `spec` does **not** fail `dryRun` — broken props only appear visually as dashed red error boxes during render. | Validate component `props` against `engine/src/seq/defs.ts` / `ElementSpec` inside `applySeqOps` validation. |
| 5 | Essential Sound ducking is UI-only + overwrites `volume.level` | No `/api/v2/duck` route or `auto_duck` op exists; driving Essential Sound required headless Puppeteer clicking into Audio workspace, and ducking overwrites clip `volume.level` keyframes (forcing baseline attenuation onto track volume). | Expose deterministic ducking in `/api/v2/ops` or `/api/v2/duck` so CLI agents don't need Puppeteer for audio mixing. |
| 6 | Essential Sound 48 keyframes crashed FFmpeg export | On our 86.8 s timeline, Essential Sound's `48` keyframes expanded in `pipeline2.ts` `envelope()` (`k.t + i*0.05` → ~288 points), exceeding FFmpeg `av_expr_parse` recursion depth in the linear `if(lt(t,...))` chain (`[AVFilterGraph] Error initializing filters: Invalid argument`). | Simplifying to 12 phrase-level keyframes (`rev 25`) bypassed it; **concurrently fixed** by Codex in working tree via balanced `O(log N)` binary tree in `envExpr()`. |
| 7 | `BeforeAfter` & sidecar audio mismatch | `BeforeAfter` component draws only the divider line + dim rectangle (not dual-clip cropping), so agents must compute 14 `crop.right` keyframes manually; also `cls_sidecar.tts` outputs `48 kHz` WAV while `cls_sidecar.asr` fails unless downsampled to `16 kHz` (`ValueError: must be 16 kHz mono 16-bit PCM`). | Document `BeforeAfter` dual-track requirement clearly; accept 48 kHz input inside `cls_sidecar.asr` automatically. |

---

## 8. Issues Table & Project Edit Log

### Issues Found & Resolutions

| Severity | Issue | Reproduction | File | Status |
|---|---|---|---|---|
| **High (Env Bug)** | Essential Sound 48-keyframe ducking crashed FFmpeg filter graph (`Error: Invalid argument`) | Run Essential Sound ducking on an ~85 s track with 50+ speech regions, then export | `engine/scripts/lib/pipeline2.ts:135` | **Workaround applied in project (`rev 25`, 12 phrase keyframes)**; balanced `O(log N)` `envExpr()` tree concurrently implemented by Codex in working tree (not touched by `T-0024`) |
| **High (Visual)** | `CTA · Wordmark` (`0.40s`) & `CTA · Tagline` (`0.90s`) truncated on `V5` by overlapping `ToastCard`; `EditingHoursClock` truncated at `7.40s` by `StrikeReplace` | Place adjacent overlapping overlays on same `V5` track via `add_clip` (default `mode: 'overwrite'`) | `app/scripts/launch-edit.mts` → fixed in `launch-fix.mts` | **Fixed in project (`rev 27`, `rev 29`, `rev 30`)** across `seq1` and `seq2` (`V3`–`V6` separated); verified on `v3-16x9` and `v1-vertical` |
| **Medium (Visual)** | Text clipping in `LocalStackDiagram` header pill, `OpsCommandPulse` center box, & `EditingHoursClock` bottom status | Inspect `v1-16x9` contact sheets `sheet-02` & `sheet-05` | `app/scripts/launch-elements.mts` | **Fixed (`rev 27` / `rev 28`)** — widened SVG boxes & `viewBox`; 0 errors, 0 warnings |
| **Medium (Visual)** | `Hook Title` (`y: 9`) overlapped `showcase` header; `Header · Real Showcase` overlapped `"Why loops exist"`; `08-launch-timeline.mp4` `srcIn: 0.2` overran `5.833 s` clip | Inspect `v1-16x9` sheets `01`, `04`, `06` | `app/scripts/launch-fix.mts` | **Fixed (`rev 27`)** (`Hook Title` `y: 22`, proof header top-right, `srcIn: 0`) |
| **Medium (Audio/Captions)** | Kokoro pronounced `"Qwen"` as `"Q-N"`; Parakeet ASR emitted `"AI plan edit"`, `"type command"`, `"LUFs"`, `"Premier's"` | Run TTS + ASR on literal `"Qwen"` script | `launch-edit.mts`, `launch-fix.mts` | **Fixed (`rev 27` / `rev 28`)** — phonetic `"Kwen"` for TTS (`"Quen"` heard) + cleaned caption word tokens |
| **Low (Visual, Open)** | Vertical 9:16 lower-third captions (`size: 0.036`) render slightly compact on `1080×1920` phone viewports | Inspect `D:\ChumpsLabStudio\cache\launch-review\v1-vertical\sheet-01..03.jpg` | `app/scripts/launch-edit.mts:517` | **Open (Low)** — readable on full 1080p vertical; bump to `~0.048` in a future pass |

### `history2/` Audit Summary (`D:\ChumpsLabStudio\projects\launch-chumps-lab-studio\history2\`)

- **25 sequential JSON patches (`000001.patch` – `000025.patch`)**: `000001` import, `000002`–`000017` scripted AI edit batches (`author: 'ai'`, beats 1–8 + captions + 9:16 vertical cut), `000018`–`000020` interactive Chrome UI pass (`author: 'user'`, `A2` gain, Quick Effects `Flash`, Essential Sound auto-ducking), `000021`–`000025` strict contact-sheet review & fix batches (`author: 'ai'`).
- Dedicated automation scripts committed in `app/scripts/`: [`launch-music.mts`](../../app/scripts/launch-music.mts), [`launch-record.mts`](../../app/scripts/launch-record.mts), [`launch-elements.mts`](../../app/scripts/launch-elements.mts), [`launch-edit.mts`](../../app/scripts/launch-edit.mts), [`launch-ui-pass.mts`](../../app/scripts/launch-ui-pass.mts), [`launch-fix.mts`](../../app/scripts/launch-fix.mts), [`launch-export.mts`](../../app/scripts/launch-export.mts).
- **Pre-push verification:** `app/` `npx tsc --noEmit` (`0` errors), strict `tsc --noEmit` across all 7 `app/scripts/launch-*.mts` files (`0` errors), and `scripts/launch-elements.mts` (`4/4` elements, `0` errors, `0` warnings) passed; `test/seq.test.mts` passed `43/44` checks, with the single failure caused by Codex's unrelated leftover temp fixture `D:\ChumpsLabStudio\projects\_qa-legacy-encoder-lsV55o` (`duration 6.77 vs 1`, left untouched per multi-agent ground rules).

---

## 9. Honest Verdict, Upgrades & User Deliverables

### Public Launch Score: **7.5 / 10**

- **Strong (what earns 7.5):** Tight `86.8 s` pacing with zero dead frames, authentic `1080p` headless Studio UI footage with highlighted cursor movement, crisp synchronized split-screen `Before/After` proof over genuine AI output, clean audio mix (`-14.5 LUFS`, `-2.5 dBFS` peak, GPU=CPU `49.21 dB` PSNR), and zero invented claims.
- **Held back (-2.5):** Synthetic Kokoro narration and procedural underscore sound noticeably clean-but-synthetic compared to human voice/mastered music; lacks live Qwen Assistant / Element Designer generation shots (banned in `T-0024`); placeholder `ChumpsLabWordmark`; vertical caption scale `0.036` is slightly modest for mobile.

### Top 5 Upgrades to Reach 9.5/10
1. Replace `04-effect-controls-color` / static explanation with **2 real live Qwen4-35B-A3B shots** (AI Assistant Apply/Discard + Element Designer generation).
2. Re-record narration with a **human voiceover artist** while keeping existing `-14.5 LUFS` mix levels and SFX timing.
3. Swap the procedural Rhodes bed for a **human-produced or licensed studio underscore** stem with a sharper hook-to-drop build.
4. Swap `ChumpsLabWordmark` for the **final vector/animated SVG brand logo**.
5. Bump vertical 9:16 caption `size` (`0.036 → 0.050`) and crop the vertical screen captures tighter around active UI panels (`scale` ~135% centered on active panel).

### User Deliverables Checklist Before Publishing
- [ ] Replace `ChumpsLabWordmark` placeholder with final Chumps Lab Studio logo.
- [ ] Decide between Kokoro VO + CC0 procedural bed (ready to ship today) or human VO + scored track.
- [ ] Fill `[link]` and `[date]` placeholders on `CTA · Placeholder Link` (`seq1` V5 `80.70 s`, `seq2` V3 `37.80 s`) and re-export.
- [ ] Optionally capture and splice the 2 live local-Qwen shots (AI Assistant + Element Designer).
