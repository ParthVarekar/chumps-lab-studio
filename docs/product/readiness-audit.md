# Chumps Lab Studio — Product Readiness Audit (**T-0059**)

Comprehensive codebase and clean-root runtime audit identifying everything that breaks when shipping **Chumps Lab Studio** as a paid Windows desktop app on a customer's PC rather than this development machine.

- **Scope audited:** `app/electron/`, `app/server/`, `app/cli/`, `app/shared/`, `app/src/`, `app/scripts/`, `engine/scripts/`, `engine/src/`, `sidecar/src/cls_sidecar/`, `sidecar/pyproject.toml`, `package.json`, `.npmrc`, `startup.bat`, cross-checked against [docs/legal/licensing.md](../legal/licensing.md) and [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).
- **Dynamic verification:** Tested live against an isolated clean studio root (`CLS_STUDIO_ROOT=D:\ChumpsLabStudio\_fresh-root`, `CLS_WEB_PORT=4178`, `TEMP`/`TMP=D:\ChumpsLabStudio\tmp`).

---

## Minimum to Ship a Beta

Before distributing a closed Windows beta to external users, every item below **must** be resolved:

1. **[Legal / Blocker] Add a root `LICENSE` & commercial EULA** (`T-0034`) and obtain **Remotion 4.x confirmation** ([licensing.md §Remotion](../legal/licensing.md#remotion)).
2. **[Legal / Blocker] Replace GPL FFmpeg & exclude GPL Kokoro TTS from shipped runtime:** Bundle an **LGPL** `ffmpeg.exe` + `ffprobe.exe` in `app/bin/`, remove `libx264` preference in [`app/server/media.ts:151-161`](../../app/server/media.ts#L151-L161) and hardcoded `ffmpeg` / `libx264` calls in `sidecar/src/cls_sidecar/`, and keep `kokoro-onnx` / `phonemizer-fork` (GPL-3.0) / `espeakng-loader` (GPL-3.0+) out of the customer build ([licensing.md:16-17](../legal/licensing.md#L16-L17)).
3. **[Runtime / Blocker] Eliminate runtime `node` + `tsx` + source-tree spawns:** Pre-bundle `app/server`, `engine/scripts/export-seq.ts`, `app/cli`, and pre-build the Remotion bundle (`engine/scripts/lib/pipeline.ts:68-76`), launching Node subprocesses via `ELECTRON_RUN_AS_NODE=1` (`app/electron/main.cjs:35-36`, `app/server/routes2.ts:158`, `app/server/export-jobs.ts:40`).
4. **[Runtime / Blocker] Bundle `chrome-headless-shell`:** Package Chrome Headless Shell under Electron `resources/` and update `findRemotionBrowser()` (`engine/scripts/lib/hw.ts:111-129`) so exports never download a browser or fail offline/in read-only `Program Files`.
5. **[Runtime / Blocker] Package standalone CPU Python ASR (no `uv run`):** Replace `spawn('uv', ['run', 'python', '-m', 'cls_sidecar.asr', ...])` (`app/server/routes2.ts:272`) and CUDA-pinned `sidecar/uv.lock` with a self-contained sidecar binary (or clear opt-in download prompt with progress — never a silent multi-GB Hugging Face download blocking HTTP `POST /api/v2/transcribe`).
6. **[Paths & Port / Blocker] Replace hardcoded `D:\ChumpsLabStudio` defaults and fixed `:4173`:** Default user projects/caches/models to `%LOCALAPPDATA%\ChumpsLabStudio` across `core.cjs`, `library.ts`, `client.ts`, `pipeline.ts`, `hw.ts`, `paths.py`; bind an ephemeral free port in Electron (`:4173` fallback cleanly handled instead of attaching to a foreign service on `:4173`).
7. **[Temp Leaks & Safety / Blocker] Confine Remotion `%TEMP%` + atomic writes + server `try/catch`:** Override `TEMP`/`TMP` into `<STUDIO_ROOT>/cache/tmp` before `@remotion/renderer` runs (fixing C: drive `remotion-*` & `puppeteer_dev_chrome_profile-*` leaks), wrap `http.createServer` & `decodeURIComponent` in top-level `try/catch` (`app/server/main.ts:278-332`), and write proxies/thumbs/JSON caches via `.tmp` + `renameSync`.
8. **[Legal & UX / Major] Surface third-party notices (`LICENSES.chromium.html`, CC-BY-4.0 stickers/sounds, Parakeet CC-BY-4.0) & BYOK AI settings UI:** Add Notices + OpenRouter BYOK key entry inside Settings instead of referencing `.env` (`app/server/llm.ts:468`).

---

## Dynamic Clean-Root Verification (`CLS_STUDIO_ROOT=D:\ChumpsLabStudio\_fresh-root`)

Tested live on port `4178` with an empty studio root, `TEMP`/`TMP` on `D:\ChumpsLabStudio\tmp`:

| Check | Endpoint / Flow | Observed Result | Customer / Product Finding |
|---|---|---|---|
| Empty project list | `GET /api/projects` | `200 OK` `[]` | Cleanly handles missing `projects/` directory on startup. |
| Create & open project | `POST /api/projects/new` (`CleanTest`) → `POST /api/v2/open` | `200 OK`, created `cleanTest\studio.json`, `edd.json`, `project.json` | Works cleanly; `open` still reports `migratedFrom: "edd.json v1"` even on brand-new v2 projects. |
| Raw upload + import | `POST /api/media/upload?dir=...&name=clip.mp4` (`av-sync.mp4`) → `/api/v2/import` | `200 OK`, probed `10 s 1280x720 30fps h264 yuv420p hasAudio=true`, generated `_thumbs/clip.mp4.jpg`, added `i1` | Works when `?name=` is passed cleanly with raw body; rejects `FormData` multipart uploads with HTTP `400`. |
| Timeline edit + captions | `POST /api/v2/ops` (bad op then valid `place` + `Title` + `set_captions`) | Bad op returned `400` with raw `ZodError` JSON text; valid batch returned `200 OK` | Raw Zod JSON error text exposed on validation failures. |
| **Clean-root Transcribe (no cached models)** | `POST /api/v2/transcribe` (first attempt) | **Hung > 180 s** (`encoder-model.onnx.data` ~2.5 GB download started automatically into `_fresh-root/models/` via `uv run`!) | **Blocker:** Clicking Transcribe on a clean PC triggers an unprompted multi-GB synchronous Hugging Face download over HTTP with no consent modal or progress/cancel support. |
| **Offline Transcribe (missing models)** | `POST /api/v2/transcribe` (`CLS_OFFLINE=1`, empty `models/`) | `200 OK` `{ "error": "Transcription failed: File \"C:\\Users\\Parth\\Desktop\\...\\huggingface_hub\\_snapshot_download.py\" ... set 'HF_HUB_OFFLINE=0'" }` | **Major:** Leaks developer filesystem traceback and instructs user to set `HF_HUB_OFFLINE=0`. |
| Async Export (`cpu`, 2 s) | `POST /api/v2/export` (`async: true`, `scale: 0.25`) → `GET /api/v2/export/:id` | `200 OK` `state: "done"`, `renders/clean-export.mp4` created (`60 frames in 3.9 s`, using system `ffmpeg` + `node` + `tsx`) | Succeeds on dev PC only because `node`, `tsx`, Remotion webpack cache, `chrome-headless-shell`, and PATH `ffmpeg` (GPL) exist here. |
| **Dead Qwen (`CLS_QWEN_URL=http://127.0.0.1:9`)** | `POST /api/v2/assistant` then `POST /api/v2/ops` & `/api/v2/export` | Assistant **stalled for full `60,000 ms`** (`via: "timeout"`, `"The assistant reached its 60-second time limit..."`), while editing (`200 OK`) and exporting (`2.4 s`) still succeeded! | **Major:** Dead/refused local Qwen endpoint burns the entire 60 s assistant deadline before failing; core editing & export remain unaffected. |
| `CLS_AI=cloud` (no env key) | `POST /api/v2/assistant` with empty env key | `200 OK` via `nvidia/nemotron-3.5-super-vl:free` | `llm.ts:35` fell back to reading repo-root `.env` directly (`path.join(ROOT, '.env')`), bypassing empty env var; on a clean customer PC without repo `.env`, `cloudJson()` fails with `"no API key (CLS_OPENROUTER_API_KEY in .env)"`. |

---

## 1. Machine-Specific Paths, Ports & Assumptions

### 1.1 Hardcoded `D:\ChumpsLabStudio` Defaults & Drive Letters

| Location | Default / Hard-wired Value | Override | Clean PC Impact | Severity | Effort |
|---|---|---|---|---|---|
| `app/electron/core.cjs:9` | `'D:\\ChumpsLabStudio'` (`STUDIO_ROOT`) | `CLS_STUDIO_ROOT` | Crashes project creation/uploads (`ENOENT`/`WinError 3`) if customer lacks `D:` or write permissions. | **Blocker** | M |
| `app/server/library.ts:7` | `'D:\\ChumpsLabStudio'` (`LIB`) | `CLS_STUDIO_ROOT` | SFX/meme catalogs return empty; `saveElement` fails writing `D:\ChumpsLabStudio\library\elements`. | **Blocker** | M |
| `app/cli/client.ts:21-23` | `'D:/ChumpsLabStudio'` | `CLS_STUDIO_ROOT` | `cls open` / `cls new` fail `realpathSync` (`ENOENT`). | **Blocker** | M |
| `engine/scripts/lib/pipeline.ts:22,70` | `'D:\\ChumpsLabStudio'` (`STUDIO_ROOT`) | `CLS_STUDIO_ROOT` | `getBundle()` crashes export/frame checks when `D:` is absent. | **Blocker** | M |
| `sidecar/src/cls_sidecar/paths.py:13` | `r"D:\ChumpsLabStudio"` (`STUDIO_ROOT`) | `CLS_STUDIO_ROOT` | Sidecar ASR/OCR/TTS/logs fail with `OSError` without `D:`. | **Blocker** | M |
| `sidecar/pyproject.toml:24` | `cache-dir = "D:/ChumpsLabStudio/cache/uv"` | `UV_CACHE_DIR` | Any `uv run` invocation (including `routes2.ts:272`) attempts to write cache on `D:`. | **Blocker** | S |
| `engine/scripts/lib/hw.ts:217` | `existsSync('D:/ChumpsLabStudio') ? ... : process.cwd()` | **None** | Ignores `CLS_STUDIO_ROOT`; probes `C:` install dir disk space instead of data drive. | **Major** | S |
| `.npmrc:1` | `cache=D:\ChumpsLabStudio\cache\npm` | `npm_config_cache` | Dev `npm install` (`startup.bat:18`) fails on machines without `D:`. | **Major** | S |
| `app/server/llm.ts:105,340,361` | `LIB/logs` + hard-wired `'see D:\\ChumpsLabStudio\\logs\\llama-server.log'` | Partial (`LIB`) | Error text misleads user to non-existent `D:` path; `mkdirSync` errors swallowed (`:123`). | **Minor** | S |
| `app/cli/commands.ts:17` | `'cls open "D:/ChumpsLabStudio/projects/Demo"'` | **None** | Machine-specific path in CLI help text. | **Minor** | S |
| `app/scripts/license-audit.mts:12,174,182,198`, `launch-*.mts`, `samples/*.ts`, `export-schema.ts:27` | Hardcoded `D:/ChumpsLabStudio` | Partial | Dev/internal scripts break outside author's PC. | **Minor** | S |

### 1.2 Hardcoded Local LLM & Chrome Paths

- **Qwen4 script (`app/server/llm.ts:194,244,254`):** Defaults to `D:/llama/qwen4/scripts/start.ps1` (`CLS_QWEN_START`). Fails under `CLS_OFFLINE=1` (`offline.ts:51`) with raw path error. **Severity:** **Major** (Blocker for `CLS_OFFLINE=1`) | **Effort:** M.
- **Bonsai llama.cpp (`app/server/llm.ts:320-321`):** Defaults to `D:/llama-prism/bin` and `D:/Ollama/models/blobs/sha256-...` (`CLS_LLAMA_DIR`/`CLS_LLAMA_MODEL`). **Severity:** **Major** | **Effort:** M.
- **Ollama URL (`app/server/llm.ts:149,173,253,339`):** Hard-wired `http://127.0.0.1:11434` (`OLLAMA_HOST` ignored). **Severity:** **Minor** | **Effort:** S.
- **Chrome headless (`engine/scripts/lib/hw.ts:111-129`):** Only searches `<repo>/{engine,app,}/node_modules/.remotion/chrome-headless-shell`. Returns `null` in packaged layout -> runtime download or failure. **Severity:** **Blocker** | **Effort:** M.
- **Dev Chrome scripts (`app/scripts/launch-*.mts`):** Hardcodes `C:/Program Files/Google/Chrome/Application/chrome.exe`. **Severity:** **Minor** | **Effort:** S.
- **Repo/Author strings:** GitHub handle `ParthVarekar/chumps-lab-studio` in `app/server/llm.ts:475` (`HTTP-Referer`) and `app/src/pro/commands.ts:242` (`Help → Premiere`), username `parth@zorin` in `make-tech-demo.ts:32`, `C:/Users/Parth/...` in `.claude/launch.json:17`, RTX 5050 compute check in `sidecar/src/cls_sidecar/gpu_check.py:1,69`. **Severity:** **Minor** | **Effort:** S.

### 1.3 Fixed Ports & Port-Collision Hazards

- **`4173` (`app/electron/main.cjs:8,12,33`, `app/server/main.ts:36`, `app/cli/client.ts:57`, `startup.bat:27,30,48`):** If anything else binds `4173`, `server/main.ts` crashes with `EADDRINUSE` while `electron/main.cjs:12` assumes Studio is already running and **loads the foreign port-4173 app inside Electron**. **Severity:** **Blocker** | **Effort:** M.
- **`8080` ban (`app/cli/client.ts:58`):** Hardcodes refusal of `port === 8080` due to author's PC conflict. **Severity:** **Minor** | **Effort:** S.
- **`8081` (`app/server/llm.ts:193`, `gateway.py:48`), `8089` (`llm.ts:322`), `11434` (`llm.ts:149`), `7777` (`engine/src/context.tsx:10`):** Collisions on `8081` (any OpenAI `/v1/models` server) or `8089` cause misrouted AI calls or bind failures. **Severity:** **Minor** | **Effort:** S.

---

## 2. Missing Customer Runtime Dependencies

| Dependency | Resolution & Call Sites | Fallback When Missing | Impact | Severity | Effort |
|---|---|---|---|---|---|
| **`node` + `tsx`** | `app/electron/main.cjs:35-36` spawns `node ../node_modules/tsx/dist/cli.mjs`; `core.cjs:102-103` spawns `npx.cmd tsx`; `routes2.ts:158`/`export-jobs.ts:40` spawn `process.execPath` (`electron.exe` in Electron!) + `tsx`; `cli/cls.mts:2-3` imports `tsx`; `prototype.py:29` hardcodes `TSX`; `tsx` is only in `devDependencies` (`app/package.json:39`). | None (hard `ENOENT` / `MODULE_NOT_FOUND`). | App cannot start server, export MP4, run CLI, or auto-edit. | **Blocker** | L |
| **Runtime Remotion Webpack (`@remotion/bundler`)** | `engine/scripts/lib/pipeline.ts:68-76` (`getBundle()`) compiles `engine/src/index.ts` at runtime into `cache/bundles/`. Called by `pipeline2.ts:316`, `pipeline.ts:110`, `overlays.ts:69`, `intent-frame.ts:12`. | None. | All exports, OTIO overlay pre-renders, `cls frame`, and AI vision fail without `engine/src` + webpack loader stack. | **Blocker** | M |
| **`chrome-headless-shell`** | `hw.ts:111-129`, `hw.ts:137`, `pipeline2.ts:366`, `pipeline.ts:116`, `overlays.ts:72`, `intent-frame.ts:21`. | Attempts live download at runtime; fails offline or in read-only install dirs (`pipeline2.ts` opens browser even for smart-render timelines!). | All MP4 exports, OTIO overlays, `cls frame`, AI frame checks fail. | **Blocker** | M |
| **FFmpeg & FFprobe** | `engine/scripts/lib/ffmpeg.ts:7-15` looks for `CLS_FFMPEG`, nonexistent `app/bin/`, then `PATH`. Sidecar (`ingest.py`, `tts.py`, `sfxlib.py`, `memelib.py`, `qa.py`) bypasses `ffmpeg.ts` and calls bare `'ffmpeg'`/`'ffprobe'`. | `media.ts:probe` returns nulls; `pipeline2.ts` throws; **`routes2.ts:186` & `main.ts:102` crash (`TypeError` reading `r.stdout.buffer` on `ENOENT`)**. | Media probing, VFR proxy, thumbs, waveforms, loudness, transcribe prep, exports all break. | **Blocker** | M |
| **Python 3.12 + `uv` + Sidecar Venv + CUDA** | `routes2.ts:272` (`uv run` **without `--no-sync`**), `core.cjs:112` (`uv run --no-sync`), `pyproject.toml:5-32` (pins **`torch+cu130`**, **`onnxruntime-gpu`**, ~12 `nvidia-*-cu13` packages, while `scipy` for `foley.py:17` & `kokoro-onnx` for `tts.py:43` are undeclared). | Auto-falls back CUDA -> CPU int8 for ASR/OCR if Python/venv exists; if `uv` missing, transcribe/replan return error. Manual edit & export still work. | Captions transcription (`POST /api/v2/transcribe`), auto-edit (`replan`), OCR/TTS fail on clean PC. | **Blocker** | L |
| **Local Qwen / Ollama / Bonsai** | `llm.ts:148-380`, `gateway.py:48-130`. | Falls back to OpenRouter cloud if `CLS_OPENROUTER_API_KEY` exists; no in-app UI for BYOK key (`llm.ts:468` tells user `.env`). | AI Assistant & Designer unavailable offline or without OpenRouter key. | **Major** | M |
| **`git` / Playwright / `puppeteer-core`** | Zero `git`/Playwright runtime calls; `puppeteer-core` (`devDependencies`) used only by dev scripts in `app/scripts/launch-*.mts`. | Remotion bundles its own Puppeteer cleanly. | Dev-only scripts shouldn't ship in installer. | **Minor** | S |

---

## 3. Clean-Machine First-Run UX Findings

Observed in dynamic testing + code inspection (`app/src/pro/`, `app/server/`):
1. **Unprompted multi-GB model download blocks Transcribe (Blocker, L):** First click on Captions → **Generate** (`POST /api/v2/transcribe` -> `asr.py:100-108`) immediately starts downloading ~2.5 GB (`fp32`) / ~0.65 GB (`int8`) Parakeet ONNX weights from Hugging Face over a single blocking HTTP request with no confirmation or progress bar.
2. **Offline AI hard-locked to developer's `D:\llama\qwen4` (Major, M):** Setting `CLS_OFFLINE=1` fails AI Assistant cleanly for users without Qwen4 even if Ollama or Bonsai is available, and dead Qwen endpoints (`CLS_QWEN_URL` connection refused) block `/api/v2/assistant` for the full 60,000 ms deadline (`ms: 60000, via: "timeout"`).
3. **No onboarding / preflight status banner or BYOK key UI (Major, M):** When FFmpeg, headless Chrome, ASR model, or OpenRouter key is missing on first launch, users discover failures only after importing media or starting an export (`llm.ts:468` directs them to edit `.env`).
4. **Silent auto-import & raw Zod error strings (Minor, S):** `store.ts:165` swallows auto-import failures; `routes2.ts` returns raw JSON `ZodError` text on `400` responses.

---

## 4. Error Handling

| Finding | Locations | Impact | Severity | Effort |
|---|---|---|---|---|
| **No `unhandledRejection`/`uncaughtException` handlers & unguarded `async` HTTP listener** | `app/server/main.ts:1-335` (`new URL(origin)` `:278-285`, `decodeURIComponent` `:320`, unawaited `handler` `:332`), `app/electron/web.cjs:41-48,70`, `app/electron/main.cjs:1-45` | Malformed `Origin: null`, bad `/library/%` URL, or async throw crashes entire backend server. | **Blocker** | S |
| **`routes2.ts:peaks` / `main.ts:waveform` crash if `ffmpeg` missing** | `app/server/routes2.ts:186`, `app/server/main.ts:102` | `r.stdout` is `null` on `spawnSync` `ENOENT`; `.stdout.buffer` throws uncaught `TypeError`. | **Major** | S |
| **Raw Python tracebacks leaked in HTTP JSON** | `app/server/routes2.ts:280` (`slice(-3)` of traceback returned in `{ error }`) | Verified in clean-root test: exposes `C:\Users\Parth\Desktop\...` traceback & `HF_HUB_OFFLINE=0` env hint to user. | **Major** | S |
| **Core `run()` permanently wedges `job` on `spawn` `'error'`** | `app/electron/core.cjs:39-56` | If `npx`/`uv` throws `ENOENT`, Promise never resolves and `job` stays locked (`"a job is already running"`). | **Major** | S |
| **No React `ErrorBoundary`** | `app/src/main.tsx:13-27`, `app/src/pro/Shell.tsx:40-49,380-428` | Any render throw blanks the entire editor window with no recovery UI. | **Major** | S |
| **Unbounded/missing subprocess & `readBody` timeouts** | `app/server/media.ts:168,255,270` (`spawnSync` no timeout blocks event loop!), `routes2.ts:185,216,260,272`, `export-jobs.ts:40`, `main.ts:117-131` (`readBody` lacks `error`/timeout & `req.destroy()` on `>50 MB`), `sidecar` `subprocess.run` | Corrupt/huge files freeze single-threaded server or hang exports indefinitely. | **Major** | M |
| **Silent `catch` & unchecked `fetch` caching HTTP errors** | `Monitors.tsx:601-616`, `AudioPanels.tsx:340,480`, `Dialogs.tsx:333`, `Shell.tsx:296`, `ExportMode.tsx:80`, `Library.tsx:31,164`, `store.ts:165`, `media.ts:172`, `studio.ts:69` | Failed waveform/strip fetches (`400`/`500`) get permanently cached; export UI stays stuck on `"Exporting…"` after error. | **Major** | M |
| **Raw lockfile/log paths & uniform `400` status** | `studio.ts:30`, `main.ts:314`, `web.cjs:65`, `llm.ts:281,361` | Internal `D:\...` paths leak into status bar; locks/not-found/disk-full all return HTTP 400. | **Minor** | S |
| **Unguarded SSE `write()` on closing sockets** | `app/server/main.ts:49`, `app/electron/web.cjs:12` | Abrupt SSE client disconnect can trigger unhandled stream error. | **Minor** | S |

---

## 5. Data Safety

| Finding | Locations | Impact | Severity | Effort |
|---|---|---|---|---|
| **Non-atomic proxy/thumb/cache writes (`ENOSPC` / crash corruption)** | `app/server/media.ts:238-257,266-270` (writes directly to `_proxies/<name>.mp4` / `_thumbs/<name>.jpg` without `.part`), `media.ts:325-333` (`receiveUpload` orphans file after `renameSync` if `thumb`/`proxy` throws `ENOSPC`), `createProject` `:377`, `routes2.ts:192`, `main.ts:111`, `elements.ts:64`, `otio.ts:217`, `pipeline2.ts:561,569`, `sidecar/*.py` | A disk-full `ENOSPC` mid-transcode leaves a truncated `_proxies/*.mp4` with valid mtime so future opens permanently load corrupted proxy video; truncated JSON caches crash subsequent opens. | **Blocker** | M |
| **Legacy v1 `edd.json` writes have no lock, no revision check, shared `.tmp`** | `app/electron/core.cjs:86-97`, `app/server/main.ts:63-86` | Concurrent v1 edits overwrite `edd.json.tmp` and collide on `history/` patch filenames. | **Blocker** | M |
| **`.studio.lock` lacks PID liveness check & retry (`crash` permanently locks project)** | `app/server/studio.ts:25-40,58,115,137` | Crash/SIGKILL inside `withStudioLock` leaves `.studio.lock` on disk forever, blocking every future save until deleted manually; zero backoff hurts concurrent CLI/UI calls; lacks `fsyncSync`. | **Major** | M |
| **`saveStudio` / `docs2` split-brain on patch write failure & `reload` race** | `app/server/routes2.ts:61-70,95-98`, `studio.ts:139-140` | If `studio.json` succeeds and `finishHistory` throws `ENOSPC`, disk advances while in-memory `Doc2` stays stale. | **Major** | M |
| **Unbounded `history/` + `history2/` disk growth & full synchronous load** | `studio.ts:132-180,194`, `cli/client.ts:149,158` | Thousands of `.patch.json` files accumulate forever and are synchronously `JSON.parse()`d on every `openDoc2`. | **Major** | M |
| **`pipeline2.ts` `ENOSPC` preflight underestimates true space needed** | `engine/scripts/lib/pipeline2.ts:297-301` | Ignores `.frames-*`, `optflow`, `TEMP` Remotion artifacts, and 2x-3x `.video.mp4` + `.mp4` peak disk usage. | **Minor** | S |

---

## 6. Temp-file Leaks & Unbounded Disk Growth

| Finding | Locations | Impact | Severity | Effort |
|---|---|---|---|---|
| **Remotion writes uncleaned `remotion-*` & `puppeteer_dev_chrome_profile-*` to OS `C:` `%TEMP%`** | Verified in `render-h264.ts:19`, `overlays.ts:86`, `intent-frame.ts:21,28`, `hw.ts:137`, `pipeline2.ts:366,422` + `@remotion/renderer/dist/{tmp-dir,open-browser,render-frames}.js` | No `TEMP`/`TMP` override to `<STUDIO_ROOT>/cache/tmp`; `taskkill` cancel (`export-jobs.ts:106`) or crashes bypass Remotion cleanup hooks, explaining **tens of GBs leaking on C:**. | **Blocker** | M |
| **Intermediate export files leaked on error or cancel** | `engine/scripts/lib/pipeline.ts:170-213`, `pipeline2.ts:525-529`, `export-jobs.ts:106` (`taskkill /T /F`), `qa.py:187-208` (`tile_*.png`), `memelib.py:155-176` (`_raw/`) | Multi-GB `.video.mp4`, `.concat.txt`, `.frames-*`, `*.part.mp4`, and `*.cap*.png` remain inside `<project>/renders/` and `cache/`. | **Major** | M |
| **Unbounded caches & orphaned per-item analysis/strip files** | `pipeline2.ts:289,323,406` (`seq-chunks`, `optflow`), `pipeline.ts:68-76` (`bundles/`), `media.ts:291-298` (`deleteMedia` misses `analysis/peaks/` and `strip-*`), v2 has no unused-media delete, `llm.ts:116,342` (`logs/*.jsonl` unrotated), module-level `Map`s (`probeCache`, `peakCache`, `stripCache`) | Steady disk & RAM growth over multi-project usage. | **Major** | M |

---

## 7. Security

| Finding | Locations | Impact | Severity | Effort |
|---|---|---|---|---|
| **Media HTTP server exposes ENTIRE project directory with `Access-Control-Allow-Origin: *`** | `app/electron/core.cjs:29-34`, `engine/scripts/lib/media-server.ts:9-14` | Any open web tab can probe localhost ports and read `studio.json`, `edd.json`, full transcripts (`words.json`), `ocr.json`, and `history2/*` cross-origin. | **Major** | S |
| **Arbitrary file read via `studio.json` item `path` in `frameAt`, `otio.ts`, `pipeline.ts`, `pipeline2.ts`** | `app/server/routes2.ts:308` (`path.join(dir, it.path)` unchecked!), `otio.ts:140,187`, `pipeline.ts:132,179,184`, `pipeline2.ts:66,199,330,401` | Malicious `studio.json` or path traversal can read files outside project dir (`frameAt` extracts JPEGs and can exfiltrate to cloud vision models). | **Major** | M |
| **`POST /api/v2/export` CLI flag injection (`--out` hijack)** | `app/server/routes2.ts:159-165` + `engine/scripts/export-seq.ts:11` | Passing `seq: "--out"` or crafted flag value in body alters `flag('--out')` output destination via `args.indexOf('--out')`. | **Major** | S |
| **`safeDir` & `/library/` lack `realpathSync` symlink guard + Windows case normalization** | `app/electron/core.cjs:15-19`, `app/server/main.ts:320-321` (compare with `app/cli/client.ts:33-37`), `media.ts:53-56` (`sanitizeName` allows `CON`/`NUL`/`COM1`) | Symlinks/junctions inside `projects/` bypass `startsWith`; lowercase `d:\...` is wrongly rejected on Windows; reserved DOS filenames break `media/` writes. | **Major** | M |
| **Electron `BrowserWindow` missing `will-navigate` + unvalidated `shell.openExternal`** | `app/electron/main.cjs:39-42`, dead `app/electron/preload.cjs:1-18` | `webPreferences: { sandbox: true }` is good, but `setWindowOpenHandler` passes arbitrary non-HTTP schemes directly to `shell.openExternal(url)`, and missing `will-navigate` allows off-localhost navigation. | **Major** | S |
| **`Origin` port wildcard + static `X-Studio: 1` + cloud egress without notice** | `app/server/main.ts:280-285`, `app/electron/web.cjs:43-48`, `app/server/llm.ts:426,473`, `export-jobs.ts:40` | Any other local port passes `Origin`; child non-LLM processes inherit `CLS_OPENROUTER_API_KEY`; default `auto` mode silently sends transcripts/OCR/frames to `openrouter.ai` when local Qwen isn't running. | **Major** | M |

---

## 8. Licensing & Strict Offline Cross-Check

Cross-checked against [docs/legal/licensing.md](../legal/licensing.md) and [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md):

| Finding | Locations | Gap vs Docs / Law | Severity | Effort |
|---|---|---|---|---|
| **No root `LICENSE` / EULA file** | Repo root (`licensing.md:13`) | Code is unlicensed / all-rights-reserved (`T-0034`). | **Blocker** | S |
| **GPL FFmpeg & `libx264` hardcoded outside LGPL ladder** | `app/server/media.ts:151-161` (`pickProxyEncoder` puts `libx264` FIRST!), `sidecar/src/cls_sidecar/{ingest,tts,memelib,qa,sfxlib}.py`, missing `app/bin/` | Bypasses `hw.ts`'s `gpl` check (`T-0026`), relies on system GPL FFmpeg (`licensing.md:16`), blocks closed distribution. | **Blocker** | M |
| **GPL-3.0 Kokoro TTS (`phonemizer-fork` GPL-3.0, `espeakng-loader` GPL-3.0+) + guard excludes Python** | `sidecar/src/cls_sidecar/tts.py:43`, `app/scripts/license-audit.mts:245`, `app/test/license-guard.test.mts` | Paid bundle must exclude Kokoro/espeak-ng; current CI guard skips Python packages cleanly (`r.source !== 'python'`). | **Blocker** | M |
| **Missing in-app Third-Party Notices, `LICENSES.chromium.html`, & exported CC-BY credits** | `app/src/pro/Dialogs.tsx:856-910` (`AboutDialog`), `app/src/pro/panels/Library.tsx:245-247`, `app/server/library.ts:55-68`, `sidecar/src/cls_sidecar/memelib.py:74-76` (`sad`/`rimshot`/`laugh` are CC-BY, not CC0 as summarized in `licensing.md:22`), `ExportMode.tsx` | Violates Chromium MIT/notices, Parakeet CC-BY-4.0, OFL-1.1, MPL-2.0, and Meme Sticker/Sound CC-BY attribution requirements. Export does not emit `<out>.credits.txt` for users. | **Major** | M |
| **`CLS_OFFLINE=1` UX & unguarded browser download paths** | `offline.ts:51`, `still.ts:19`, `determinism.ts:26`, `compare-v2.ts:44`, `app/electron/web.cjs` (doesn't import `offline.ts`) | `CLS_OFFLINE=1` forces Qwen4 only (ignores Bonsai/Ollama); engine helper scripts & `openBrowser` attempt `remotion.media` download when cache missing; no upfront offline model/browser readiness check. | **Major** | M |
| **Remotion telemetry & 4.x compliance** | `render-h264.ts:19`, `overlays.ts:86`, `intent-frame.ts:28`, `determinism.ts:32` | Exact-pinned `4.0.541` with no `licenseKey` (telemetry off). `determinism.ts:32` misses `logLevel: 'error'`. Company/developer license email (`hi@remotion.dev`, `T-0031`) remains open. | **Minor** | S |
