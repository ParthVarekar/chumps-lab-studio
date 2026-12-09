# Chumps Lab Studio — Windows Packaging & Distribution Plan (`T-0061`)

Architecture and shipping blueprint for distributing **Chumps Lab Studio** as a standalone installable Windows desktop application (portable `.exe` / NSIS first, Microsoft Store MSIX second; signing and Store submission tracked under `T-0049`, `T-0031`, `T-0032`).

All sizes and file references below are measured directly against this repository and `D:\ChumpsLabStudio` on Windows 11 (x64).

---

## 1. Bill of Materials & Footprint Budget

### 1.1 What Ships Inside the Core Windows Installer

| Component | Dev Measurement | Packaged Target & Source Path | Ship Size (Uncompressed) | Est. Installer (Compressed) | Notes & Compliance |
|---|---:|---|---:|---:|---|
| **Electron 45 Runtime** | `356.8 MB` (`node_modules/electron/dist`) | `Chumps Lab Studio.exe` + Chromium/Node DLLs + `LICENSES.chromium.html` | `~357 MB` | `~115–135 MB` | MIT / BSD; keep `LICENSES.chromium.html` alongside binary (`docs/legal/licensing.md:20`). |
| **Renderer UI (`app/dist`)** | `2.5 MB` (includes `@fontsource` fonts + `engine/public` `0.1 MB`) | `resources/app.asar/dist/` (from `vite build`) | `2.5 MB` | `~0.8 MB` | Self-contained fonts (`Archivo Black`, `Inter`, `JetBrains Mono` — OFL-1.1). Zero external CDN fetches. |
| **Bundled Server + Export + CLI** | `app/server` `0.3 MB` + `engine/src` `0.3 MB` + `app/electron` `<0.1 MB` | `resources/dist-server/{main,export-seq,cls}.cjs` via `esbuild` | `~2–4 MB` | `~0.7 MB` | Replaces `tsx` + TypeScript + workspace source trees at runtime. |
| **Native Renderer & Compositor** | `@remotion/renderer` (`2.9 MB`) + `@remotion/compositor-win32-x64-msvc` (`28.4 MB`) + `serve-handler` (`node_modules`) | `resources/app.asar.unpacked/node_modules/@remotion/{renderer,compositor-win32-x64-msvc}` | `~32–36 MB` | `~12–15 MB` | Native Rust/FFI binaries (`remotion.exe`, `.dll`) must be unpacked from `asar`. Never bundle `@remotion/bundler` or `@remotion/studio`. |
| **Prebuilt Remotion Bundle** | `34.8 MB` (`D:\ChumpsLabStudio\cache\bundles\f9f20755d19634a1`) | `resources/remotion-bundle/` (`index.html`, chunked JS, fonts) | `~35 MB` | `~10–13 MB` | Eliminates runtime `webpack` / `@remotion/bundler` (`6 MB`) and read-only `Program Files` failures (`engine/scripts/lib/pipeline.ts:68-76`). |
| **`chrome-headless-shell`** | `0.0 MB` hoisted (downloaded lazily by Remotion into `node_modules/.remotion`) | `resources/chrome-headless-shell/chrome-headless-shell.exe` + libs | `~155–190 MB` | `~60–75 MB` | **Must be bundled** at build time so `findRemotionBrowser()` (`engine/scripts/lib/hw.ts:111-130`) never fails in offline or read-only `Program Files`. |
| **LGPL FFmpeg + FFprobe** | Dev WinGet GPL `216.9 + 216.7 = 433.6 MB` (**CANNOT SHIP**) | `resources/bin/{ffmpeg,ffprobe}.exe` (custom LGPL-2.1+ build) | `~65–110 MB` | `~25–45 MB` | Built without `--enable-gpl` / `--enable-nonfree`. Uses OS Media Foundation (`h264_mf`) + NVENC/QSV/AMF dynamic stubs + audio/AAC (`engine/scripts/lib/ffmpeg.ts`). OpenH264 optional first-run Cisco download. |
| **CC0 Sound Effects Library** | `77.4 MB` (`D:\ChumpsLabStudio\library\sfx`, 206 WAVs) | `resources/library/sfx/` | `77.4 MB` | `~45–55 MB` | All CC0 (`docs/legal/licensing.md:22`). Can trim/compress 48 kHz mono stems in a later pass if needed (~35 MB FLAC/compressed WAV), or ship all 206 as-is. |
| **Notices & EULA** | `<0.1 MB` (`THIRD_PARTY_NOTICES.md`, `LICENSE-COMMERCIAL.txt`) | `resources/THIRD_PARTY_NOTICES.md` + `resources/LICENSES.chromium.html` | `<0.2 MB` | `<0.1 MB` | Required attributions (MPL-2.0 `mediabunny`, OFL-1.1 fonts, Electron/Chromium). |
| **Total Core Installer** | *(dev workspace + `.venv` + models was >8.5 GB)* | **Single offline desktop installer** | **`~725–810 MB`** | **`~270–340 MB`** | Completely functional timeline, effects, scopes, captions, `.otio`, and GPU/CPU MP4 export with zero downloads. |

### 1.2 Excluded from Core Installer (Optional AI Packs, Content Packs, or Removed for Licensing)

| Component | Dev Measurement | Status in Packaged App | Delivery Mechanism | Licensing / Practical Reason |
|---|---:|---|---|---|
| **Reaction Memes & Sounds (`library/memes`)** | `19.9 MB` (31 stickers, 7 sounds) | Optional Content Pack (or bundled only with in-UI credit enforcement) | Optional download or `resources/library/memes` with export credit helper | Stickers are **CC-BY-4.0** and 3 of 7 meme sounds are CC-BY (`docs/legal/licensing.md:23`), requiring end-card/description attribution. |
| **Dev Sidecar `.venv` (`D:\ChumpsLabStudio\envs\sidecar`)** | **`3,472.7 MB` (`3.47 GB`)** | **DO NOT SHIP** | Replaced by optional `python-build-standalone` AI Packs | Bloated by `torch==2.14.1+cu130` + ~12 `nvidia-*-cu13` CUDA wheels (`sidecar/pyproject.toml:7-32`) that `asr.py` and `ocr.py` do not even need on CPU. |
| **CPU Python AI Pack (`python-build-standalone`)** | *(est.)* `260–380 MB` (`~110 MB` zip) | **Optional Pack 1 (Speech) / Pack 2 (OCR)** | Explicit user opt-in download into `%LOCALAPPDATA%\ChumpsLabStudio\packs\` | `python-build-standalone` 3.12 + `onnxruntime` CPU + `onnx-asr` + `rapidocr` + `numpy`/`pillow`/`httpx`/`pydantic`/`psutil`. **Zero `torch`, zero CUDA.** |
| **NVIDIA GPU AI Add-on Pack** | *(est.)* `1.2–1.6 GB` (`~650 MB` zip) | **Optional Pack 3 (CUDA)** | Offered only when `nvidia-smi` / DXGI detects NVIDIA GPU | `onnxruntime-gpu` + required CUDA/cuDNN DLLs for faster Parakeet fp32 / OCR on large GPUs. |
| **Parakeet TDT 0.6B v3 (`models/parakeet-tdt-0.6b-v3-onnx`)** | **`3,071.0 MB`** (holds both fp32 `~2.5 GB` + int8 `~0.65 GB`) | **Optional Download (int8 default `~650 MB`)** | Explicit opt-in prompt on first Captions/Transcribe click (never silent!) | CC-BY-4.0 (`docs/legal/licensing.md:18`); must ship NVIDIA attribution. Clean MIT alternative tracked in `T-0050` (`whisper.cpp`/`faster-whisper`). |
| **Kokoro TTS (`models/kokoro`)** | **`337.4 MB`** | **DO NOT SHIP** | Stripped from commercial sidecar | Runtime uses `phonemizer-fork` (**GPL-3.0**) + `espeak-ng.dll` (**GPL-3.0+**, `docs/legal/licensing.md:17`). |
| **RapidOCR ONNX Weights** | `~15–20 MB` | **Optional Pack 2 (OCR)** | Bundled inside OCR pack download | Powers Smart Zoom (`T-0046`) and Pre-Export Secret/PII scan (`T-0027`). |
| **Local LLM (`Qwen4-35B-A3B` / `llama-server`)** | `~20+ GB` external (`D:\llama\qwen4`) | **BYO / Optional Pack 4** | Connect `:8081` / Ollama / LM Studio, optional small `llama-server` + GGUF download, or BYOK cloud API | Hardware varies widely (8 GB–32 GB VRAM / CPU); keep external or user-selectable tier. |

---

## 2. Running the Server, Export Workers & CLI Without `node` or `tsx`

### 2.1 Current Runtime Dependencies (Why Dev Spawn Fails Packaged)

Today the app cannot run outside a repo checkout with Node + `tsx` installed:
1. `app/electron/main.cjs:35-36` spawns `process.execPath.includes('electron') ? 'node' : process.execPath` with `../node_modules/tsx/dist/cli.mjs server/main.ts` (`cwd: APP`).
2. `app/server/export-jobs.ts:40` and `app/server/routes2.ts:158` spawn `process.execPath` with `['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', dir, ...]` (`cwd: ENGINE`).
3. `engine/scripts/lib/pipeline.ts:68-76` (`getBundle`) dynamically runs Remotion's webpack bundler (`import { bundle } from '@remotion/bundler'`) over `engine/src/index.ts` on first render.
4. Multiple modules hardcode repo-relative parent walks via `import.meta.dirname` / `__dirname` or hardcoded `D:\ChumpsLabStudio`.

### 2.2 Build Pipeline: `esbuild` Bundles (`dist-server/`)

Add an `esbuild` build script (`app/scripts/build-dist.mts`) producing three standalone CommonJS entrypoints under `app/dist-server/` (copied into `resources/dist-server/`):
- `dist-server/main.cjs` ← entry: `app/server/main.ts`
- `dist-server/export-seq.cjs` ← entry: `engine/scripts/export-seq.ts`
- `dist-server/cls.cjs` ← entry: `app/cli/cls.mts`

**Bundler settings (`esbuild`):**
- `platform: 'node'`, `target: 'node22'` (matches Electron 45's embedded Node), `format: 'cjs'` (avoids `.mjs`/ESM loader resolution edge cases inside packaged Electron resources and keeps `import.meta.dirname` cleanly shimmed or replaced by explicit path helpers).
- **Externalize only native/binary or dynamic-asset packages:** `@remotion/renderer`, `@remotion/compositor-*`, `electron`, `serve-handler`.
- **Replace/alias `@remotion/bundler` with a tiny stub in production (`alias` / `--external` unused branch)** or lazy-load it ONLY in dev (`if (!process.env.CLS_PACKAGED) ...`) so webpack/esbuild-meta/babel/terser never get dragged into `export-seq.cjs`.

### 2.3 Dynamic Import & `require()` Audit (`main.ts` & `routes2.ts`)

Audited every `import()` and `createRequire` across `app/server/` and `engine/scripts/`:

| Location | Statement | Static / Dynamic | Packaging Verdict |
|---|---|---|---|
| `app/server/main.ts:32-34` | `createRequire(import.meta.url)` → `require('serve-handler')`, `require('../electron/core.cjs')` | Static literal | **Change `../electron/core.cjs`** to an ordinary TS/JS module import (`import { createCore } from '../electron/core.cjs'`) or shared `appPaths` module; keep `serve-handler` external. |
| `app/server/routes2.ts:113` | `await import('./intent-compiler')` | Static literal | `esbuild` bundles cleanly into `main.cjs`. |
| `app/server/routes2.ts:131` | `await import('./intent-frame')` | Static literal | `esbuild` bundles cleanly into `main.cjs`. |
| `app/server/routes2.ts:226` | `await import('./library')` | Static literal | `esbuild` bundles cleanly; fix `ROOT` in `library.ts:6,21` so `@iconify-json/simple-icons/icons.json` resolves in packaged mode! |
| `app/server/routes2.ts:243` | `await import('./assistant2')` | Static literal | `esbuild` bundles cleanly into `main.cjs`. |
| `app/server/intent-compiler.ts` | `await import('@cls/engine/src/element/spec')` | Static literal | `esbuild` resolves via workspace alias and bundles cleanly. |
| `engine/scripts/lib/pipeline2.ts` | `await import('./overlays')`, `@remotion/renderer` | Static literal | `./overlays` bundles cleanly; `@remotion/renderer` stays external in `node_modules` (unpacked from `asar`). |
| `engine/scripts/lib/pipeline.ts:6` | Static top-level `import { bundle } from '@remotion/bundler'` | Top-level | **MUST convert to lazy dev-only `await import('@remotion/bundler')`** inside `getBundle()` only when no prebuilt bundle exists! |

No computed/variable-path dynamic `import(varPath)` exists anywhere in `app/server/` or `engine/scripts/lib/`.

### 2.4 Critical `ELECTRON_RUN_AS_NODE=1` Spawn Contract

Using Electron's own executable (`Chumps Lab Studio.exe` = `process.execPath`) with `ELECTRON_RUN_AS_NODE=1` removes the external `node` and `tsx` requirements completely, **provided BOTH spawn sites set it**:

1. **`app/electron/main.cjs:33-38`** (Electron main → local HTTP server):
   ```js
   const packaged = app.isPackaged;
   const resDir = packaged ? process.resourcesPath : path.resolve(APP, '..');
   const entry = packaged
     ? path.join(resDir, 'dist-server', 'main.cjs')
     : path.resolve(APP, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
   const args = packaged ? [] : ['server/main.ts'];
   const env = {
     ...process.env,
     ELECTRON_RUN_AS_NODE: '1',
     CLS_PACKAGED: packaged ? '1' : '',
     CLS_RESOURCES_DIR: resDir,
   };
   // Note: when packaged, launch process.execPath directly with shell: false!
   server = spawn(packaged ? process.execPath : (process.execPath.includes('electron') ? 'node' : process.execPath),
     packaged ? [entry] : [entry, ...args],
     { cwd: packaged ? resDir : APP, stdio: 'inherit', shell: false, windowsHide: true, env });
   ```
2. **`app/server/routes2.ts:156-172` + `app/server/export-jobs.ts:40`** (Server → export worker):
   - In `routes2.ts`: when `process.env.CLS_PACKAGED === '1'`, construct `args = [path.join(resourcesDir(), 'dist-server', 'export-seq.cjs'), dir, ...]` instead of `['../node_modules/tsx/dist/cli.mjs', 'scripts/export-seq.ts', dir, ...]`.
   - **CRITICAL in `export-jobs.ts:40`:** `spawn(process.execPath, args, { cwd, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TEMP: tmpDir, TMP: tmpDir } })`. Without `ELECTRON_RUN_AS_NODE: '1'`, `process.execPath` inside packaged builds equals `Chumps Lab Studio.exe` and spawning it opens a second Electron browser window instead of executing JS! Setting `TEMP`/`TMP` here also keeps Remotion/Chrome/FFmpeg temp files out of `C:\Users\...\AppData\Local\Temp`.

### 2.5 Path Anchors to Replace with One `appPaths` Resolver

Create one shared helper (`engine/scripts/lib/paths.ts` or `app/shared/app-paths.ts` consumed by server, engine, CLI, and Electron `core.cjs`) replacing these hardcoded dev anchors:

| File & Line | Current Hardcoded Assumption | Replacement via `appPaths` |
|---|---|---|
| `app/server/main.ts:37` | `DIST = path.join(import.meta.dirname, '..', 'dist')` | `CLS_WEB_DIST` env → `<app.asar>/dist` (if packaged) → `<repo>/app/dist`. |
| `app/server/routes2.ts:33-34` | `ENGINE = path.resolve(APP, '..', 'engine')`, `SIDECAR = ...` | `exportWorkerCmd()` (`dist-server/export-seq.cjs` vs `tsx`), `sidecarRunner()` (optional pack under `<studioRoot>/packs/sidecar` vs dev `uv run`). |
| `app/server/library.ts:6-7,21` | `ROOT = path.resolve(import.meta.dirname, '..', '..')`, `icons()` reads `ROOT/node_modules/@iconify-json/simple-icons/icons.json` | Bundle `icons.json` (`2.7 MB`) into `resources/library/simple-icons.json` (or bundle JSON in `esbuild`) and resolve built-in `SFX` from `resources/library/sfx` merged with user `<studioRoot>/library/sfx`. |
| `engine/scripts/lib/ffmpeg.ts:5-12` | `appDir = path.resolve(import.meta.dirname, '../../../app')` → `app/bin/ffmpeg.exe` | `CLS_FFMPEG` env → `<resources>/bin/ffmpeg.exe` → `<repo>/app/bin/ffmpeg.exe` → PATH. |
| `engine/scripts/lib/hw.ts:112-117` | Searches `node_modules/.remotion/chrome-headless-shell` in 3 dev locations | Check `CLS_BROWSER_EXECUTABLE` → `<resources>/chrome-headless-shell/chrome-headless-shell.exe` → existing `.remotion` dev paths. |
| `engine/scripts/lib/pipeline.ts:21,68-76` | `getBundle()` hashes `engine/src` + `engine/public` and calls `@remotion/bundler` | Return `{ serveUrl: prebuiltDir, engineHash: 'prebuilt' }` immediately if `CLS_REMOTION_BUNDLE` or `<resources>/remotion-bundle/index.html` exists! |
| `engine/scripts/lib/pipeline2.ts` + `overlays.ts` | Calls `getBundle()` (check any `engine/` static paths) | Reuses prebuilt `getBundle()` + `findRemotionBrowser()`; write temp frame/concat artifacts strictly under `studioTmpDir()`. |
| `app/electron/core.cjs:9-13` | `STUDIO_ROOT = process.env.CLS_STUDIO_ROOT \|\| 'D:\\ChumpsLabStudio'` | Use the same `resolveStudioRoot()` rules (§3 below). |
| `sidecar/src/cls_sidecar/paths.py:13` | `STUDIO_ROOT = Path(os.environ.get("CLS_STUDIO_ROOT", r"D:\ChumpsLabStudio"))` | Parent process (`routes2.ts`) always passes resolved `CLS_STUDIO_ROOT` in env, and `paths.py` falls back to the same OS-standard default (`%LOCALAPPDATA%\ChumpsLabStudio` if `D:\ChumpsLabStudio` doesn't exist). |

---

## 3. User Data Layout, Settings, Caches, Logs & `D:\ChumpsLabStudio` Migration

### 3.1 Windows Directory Separation (Read-Only Program Files vs Writable User Data)

Install binaries (`Program Files\Chumps Lab Studio` or Portable extraction dir) must remain strictly **read-only**. Split writable state into standard Windows directories:

1. **Configuration & Encrypted Secrets (`%APPDATA%\ChumpsLabStudio\` — Roaming, tiny):**
   - `config.json`:
     - `studioRoot`: active data directory path,
     - `encoder`: `'auto' | 'gpu' | 'cpu'`,
     - `offlineMode`: boolean (`CLS_OFFLINE`),
     - `aiMode`: `'auto' | 'local' | 'cloud' | 'off'`, `localEndpoint` (default `http://127.0.0.1:8081/v1`),
     - `installedPacks`: manifest of installed AI packs + SHA-256 versions.
   - `secrets.bin`: BYOK provider API keys (`OPENROUTER_API_KEY`, etc.) encrypted via Electron **`safeStorage.encryptString()`** (Windows DPAPI tied to user login — replaces plaintext `.env`, fixing the secret-handling gap found in `T-0059`).

2. **Studio Root — Projects, Caches, Models, Temp, Logs (default `%LOCALAPPDATA%\ChumpsLabStudio\` or user-chosen drive during first-run setup):**
   - `projects/<name>/`: `studio.json`, `history2/`, `media/`, `media/_thumbs/`, `media/_proxies/`, `renders/`
   - `cache/tmp/`: injected as `TEMP` & `TMP` into Remotion, headless Chrome, and FFmpeg worker environments (`pipeline2.ts`, `export-jobs.ts`, `ffmpeg.ts`), auto-pruned of stale `remotion-*` dirs older than 24 h on startup
   - `cache/seq-chunks/`: sequence render chunk cache (`pipeline2.ts`), pruned with configurable LRU cap (default `8 GB`)
   - `cache/huggingface/`, `cache/cuda/`: sidecar caches (off `C:` if user picked `D:\...`)
   - `models/`: downloaded AI weights (`parakeet-tdt-0.6b-v3-onnx/`, `rapidocr/`)
   - `packs/`: downloaded optional sidecar runtimes (`sidecar-cpu/`, `sidecar-cuda/`)
   - `library/`: optional user-added SFX/icons/stickers merged with read-only `<resources>/library/`
   - `logs/`: rotating logs (`main.log`, `server.log`, `export.log`, `sidecar.log`, max 5 files × 5 MB)

### 3.2 Resolution Order & Migration Path for Existing `D:\ChumpsLabStudio` Setups

`resolveStudioRoot()` executes cleanly in this deterministic order:
1. **`process.env.CLS_STUDIO_ROOT`** (explicit override for dev scripts, portable USB drives, or QA clean-root testing).
2. **`%APPDATA%\ChumpsLabStudio\config.json` → `studioRoot`** (user's chosen/persisted root).
3. **Existing dev/legacy root detection:** if `D:\ChumpsLabStudio\projects` already exists on disk (as on this PC and early tester machines), automatically select `D:\ChumpsLabStudio` and write it into `config.json` (zero surprise migration, existing projects/renders/models stay live immediately!).
4. **Fresh customer default:** first-run welcome dialog lets users confirm `%LOCALAPPDATA%\ChumpsLabStudio` (default) OR browse to a secondary drive (e.g. `D:\ChumpsLabStudio`) if their `C:` free space is under `20 GB`, displaying available disk space per drive.
5. **Safe Folder Relocation ("Settings → Storage → Move Studio Folder"):** copies `projects/`, `models/`, `packs/` to the destination, verifies file count/bytes, updates `config.json.studioRoot`, and only deletes source after verification succeeds (or leaves source untouched if cancelled).

---

## 4. Offline Core vs Optional "AI Packs"

### 4.1 What Works 100% Without Python, Sidecar, Models, or Internet

Everything in the core editor runs purely on Node + Electron + Remotion + LGPL FFmpeg:
- Project creation, import/transcode/VFR-conform (`media.ts`), offline media relink, proxy generation.
- Dual monitors (Source + Program), J/K/L shuttle, In/Out, markers, playback resolution scaling, Lumetri Scopes.
- Full Premiere Timeline (insert/overwrite/ripple/roll/slip/slide/rate-stretch/razor/close-gap/nest, track lock/sync-lock/mute/solo).
- All **45 built-in Remotion components** (`REGISTRY` in `engine/src/components/registry.ts`), Effect Controls + keyframe interpolation, Track Matte Key, Chroma/Ultra Key, Lumetri Color, transitions (`set_transition`).
- All **Quick Effects & Synced Combos** (`app/src/pro/combos.ts`), CC0 SFX library (`206` sounds), Essential Sound manual controls & deterministic **`duck`** op (when no speech detection needed or manual regions), Audio Meters & Track Mixer.
- Captions editor (manual segments, SRT/VTT import & export, live styling/burn-in), OpenTimelineIO (`.otio`) export/import (`app/server/otio.ts`).
- Full hardware (`h264_nvenc`, `h264_qsv`, `h264_amf`) and software (`h264_mf`, OpenH264) H.264 MP4 export with EBU R128 loudness normalization (`-14 LUFS`), plus `cls` CLI and `/api/v2/ops` HTTP automation.

### 4.2 Graceful Missing-Pack Behavior (Replacing `T-0059` Blockers)

Today, missing sidecar/models hang for minutes (silently downloading `2.5 GB` from HF) or leak raw Python tracebacks (`read_text` / stack dumps). Under the packaged architecture:
- `GET /api/v2/system` returns `{ packs: { asr: 'missing'|'ready', ocr: 'missing'|'ready', cuda: 'missing'|'ready' }, ai: { localUrl, localUp, cloudConfigured } }`.
- Clicking **Transcribe / Generate Captions**, **Smart Zoom**, or **Secret/PII Scan** when a pack is `'missing'` never downloads silently and never spawns Python — it opens an inline modal showing exact disk download size, free space on `studioRoot`, licence attribution, and **Download Pack** / **Import SRT Manually** buttons.
- Clicking **AI Assistant** when neither local Qwen (`:8081`) nor a cloud key is configured offers 3 clear options: *Configure Local Model URL (`:8081` / Ollama)*, *Enter Cloud API Key (DPAPI-encrypted)*, or *Continue Editing Manually*.

### 4.3 Optional Downloadable "AI Packs" Architecture

Hosted as versioned `.zip` archives with a signed/checksummed `packs-manifest.json` (`sha256`, `sizeBytes`, `extractedBytes`, `licenseSummary`), downloaded via streaming HTTPS with progress %, cancel/resume, SHA-256 verification, and atomic extraction into `<studioRoot>/packs/` + `<studioRoot>/models/`:

| Pack ID | Contents | Download / Disk Size | Enables | License Obligations Shown on Install |
|---|---|---:|---|---|
| **`pack-speech-cpu`** | `python-build-standalone` (Win x64) + `onnxruntime` CPU + `onnx-asr` + `numpy` + `psutil` + **Parakeet TDT v3 int8** | `~550 MB` zip / `~880 MB` disk | One-click captions & word-level transcript editing (CPU-compatible on any laptop) | Parakeet CC-BY-4.0 (NVIDIA credit) + Python PSF + MIT/Apache wheels (`Whisper.cpp` MIT option once `T-0050` lands). |
| **`pack-ocr`** | `rapidocr` + PP-OCRv4 ONNX weights *(shares Python runtime with `pack-speech-cpu` or standalone minimal runtime)* | `~18 MB` add-on (`~120 MB` if standalone) | Screen OCR context, Clickless Smart Zoom (`T-0046`), Local Secret/PII Inspector (`T-0027`) | Apache-2.0 (`RapidOCR`, `PaddleOCR` models). |
| **`pack-cuda-addon`** | `onnxruntime-gpu` + slim CUDA 12/13 & cuDNN DLLs + optional Parakeet fp32 | `~750 MB` zip / `~1.5 GB` disk | Fast GPU ASR (`<5s` per minute of video) when NVIDIA GPU is present | NVIDIA CUDA EULA / ONNX Runtime MIT; gated on `hardware.gpus` containing NVIDIA. |
| **`pack-llm-local` *(opt.)*** | `llama-server.exe` + user-selected GGUF tier (7B–35B Q4) OR connect external `:8081` | User-picked (`4–22 GB`) | Local AI Assistant & Element Designer with zero cloud calls | Model license per chosen weights (Qwen Apache-2.0, etc.). |

*Note:* Kokoro TTS (`GPL-3.0`) is deliberately **omitted** from all shippable AI packs.

---

## 5. `electron-builder` Configuration Sketch & Build Commands

*(Design specification only — do **not** run publishing or signing steps until `T-0031`/`T-0032`/`T-0049`.)*

### 5.1 Staging Directory & Build Pipeline (`app/scripts/build-dist.mts`)

Before invoking `electron-builder`, a deterministic build script prepares:
1. `app/dist/` — Vite production build (`npm run build`).
2. `app/dist-server/{main,export-seq,cls}.cjs` — `esbuild` CJS bundles (`external: @remotion/renderer, @remotion/compositor-*, electron, serve-handler`).
3. `app/build-resources/remotion-bundle/` — one-off Remotion bundle of `engine/src/index.ts` + `engine/public`.
4. `app/build-resources/chrome-headless-shell/` — staged exact-pinned `chrome-headless-shell.exe` folder matching Remotion `4.0.541`.
5. `app/build-resources/bin/{ffmpeg,ffprobe}.exe` — verified LGPL binaries (validated by running `parseFfmpegBuild()` and failing the build if `--enable-gpl` or `--enable-nonfree` is present!).
6. `app/build-resources/library/{sfx,simple-icons.json}` — CC0 SFX catalog/WAVs + Simple Icons SVG JSON.

### 5.2 `app/electron-builder.yml` Sketch (Portable First, MSIX Ready)

```yaml
appId: com.chumpslab.studio
productName: Chumps Lab Studio
copyright: Copyright © 2026 Chumps Lab
directories:
  output: ../dist-installers
  buildResources: assets

files:
  - dist/**/*
  - electron/main.cjs
  - electron/core.cjs
  - package.json
  # Keep only runtime deps needed by Electron main + @remotion/renderer
  - "!node_modules/@remotion/bundler/**"
  - "!node_modules/@remotion/studio/**"
  - "!node_modules/@remotion/cli/**"
  - "!node_modules/typescript/**"
  - "!node_modules/vite/**"
  - "!node_modules/esbuild/**"
  - "!node_modules/tsx/**"
  - "!node_modules/puppeteer-core/**"

asar: true
asarUnpack:
  - "node_modules/@remotion/renderer/**"
  - "node_modules/@remotion/compositor-win32-x64-msvc/**"
  - "**/*.node"
  - "**/*.exe"
  - "**/*.dll"

extraResources:
  - from: dist-server
    to: dist-server
  - from: build-resources/remotion-bundle
    to: remotion-bundle
  - from: build-resources/chrome-headless-shell
    to: chrome-headless-shell
  - from: build-resources/bin
    to: bin
  - from: build-resources/library
    to: library
  - from: ../THIRD_PARTY_NOTICES.md
    to: THIRD_PARTY_NOTICES.md

win:
  icon: assets/icon.ico
  target:
    - target: portable
      arch: [x64]
    - target: nsis
      arch: [x64]
    # Add 'appx' once Partner Center identity & Remotion 4.x confirmation (T-0031, T-0049) are complete

portable:
  artifactName: "ChumpsLabStudio-${version}-win-x64-portable.${ext}"

nsis:
  oneClick: false
  perMachine: false
  allowToChangeInstallationDirectory: true
  artifactName: "ChumpsLabStudio-${version}-win-x64-setup.${ext}"

appx:
  identityName: "ChumpsLab.ChumpsLabStudio"
  publisher: "CN=REPLACE_WITH_PARTNER_CENTER_SUBJECT"
  publisherDisplayName: "Chumps Lab"
  applicationId: "ChumpsLabStudio"
  displayName: "Chumps Lab Studio"
  languages: ["en-US"]
  addAutoLaunchExtension: false
```

### 5.3 Package Scripts Sketch (`app/package.json`)

```json
{
  "scripts": {
    "build:ui": "vite build",
    "build:server": "node ../node_modules/tsx/dist/cli.mjs scripts/build-dist.mts",
    "build:app": "npm run build:ui && npm run build:server",
    "pack:dir": "npm run build:app && electron-builder --config electron-builder.yml --win dir --publish never",
    "pack:portable": "npm run build:app && electron-builder --config electron-builder.yml --win portable --publish never",
    "pack:nsis": "npm run build:app && electron-builder --config electron-builder.yml --win nsis --publish never",
    "pack:msix": "npm run build:app && electron-builder --config electron-builder.yml --win appx --publish never"
  }
}
```

---

## 6. Board-Ready Engineering Tasks (Recommended Breakdown)

| Order | Suggested Title | Target Files | Depends On | Effort | Priority |
|---:|---|---|---|---:|---|
| 1 | **Unified `appPaths` + `CLS_RESOURCES_DIR` + `%LOCALAPPDATA%`/`%APPDATA%` Storage & `D:` Auto-Adoption** | `app/shared/app-paths.ts` (new), `app/electron/core.cjs`, `app/server/main.ts`, `app/server/routes2.ts`, `app/server/library.ts`, `engine/scripts/lib/{ffmpeg,hw,pipeline}.ts`, `sidecar/src/cls_sidecar/paths.py` | — | **M** (1–2 d) | **P0** |
| 2 | **DPAPI Secrets (`safeStorage`) & First-Run Storage Picker / Settings Config** | `app/electron/main.cjs`, `app/server/{llm,routes2}.ts`, `app/src/pro/Dialogs.tsx` | #1 | **M** (1–2 d) | **P0** |
| 3 | **Build Standalone Server/Export/CLI with `esbuild` + Fix `ELECTRON_RUN_AS_NODE=1` Spawn** | `app/scripts/build-dist.mts` (new), `app/electron/main.cjs`, `app/server/{export-jobs,routes2}.ts`, `app/package.json` | #1 | **M** (1–2 d) | **P0** |
| 4 | **Prebuilt Remotion Bundle + Bundled `chrome-headless-shell` Offline Export** | `engine/scripts/lib/{pipeline,pipeline2,hw}.ts`, `app/scripts/build-dist.mts` | #3 | **S** (0.5–1 d) | **P0** |
| 5 | **Stage & Verify LGPL FFmpeg/FFprobe + Pre-Pack License Gate** | `engine/scripts/lib/ffmpeg.ts`, `app/scripts/build-dist.mts`, `app/test/license-guard.test.mts`, `THIRD_PARTY_NOTICES.md` | #3 | **S** (1 d) | **P0** |
| 6 | **Graceful Missing-Pack UI + Opt-In Streaming AI Pack Downloader (CPU Parakeet int8 & OCR; Strip Kokoro)** | `app/server/{routes2,packs}.ts` (new), `sidecar/src/cls_sidecar/{asr,ocr}.py`, `sidecar/pyproject.toml`, `app/src/pro/panels/{TextPanel,Assistant}.tsx`, `app/src/pro/Dialogs.tsx` | #1 | **L** (2–3 d) | **P1** |
| 7 | **Child `TEMP`/`TMP` Isolation, Chunk Cache LRU Pruning & Rotating Disk Logs** | `app/server/{export-jobs,logger}.ts`, `engine/scripts/lib/pipeline2.ts`, `app/electron/main.cjs` | #1, #4 | **S** (1 d) | **P1** |
| 8 | **Add `electron-builder.yml` & Portable Win64 Build + Unpacked-Dir Smoke Test** | `app/electron-builder.yml` (new), `app/package.json`, `app/test/packaged-smoke.test.mts` (new) | #3, #4, #5 | **M** (1–2 d) | **P1** |
| 9 | **Clean Windows Sandbox/VM Verification (Zero Node, Zero Python, Zero HF Cache)** | `docs/product/packaged-qa.md` (new), clean Windows Sandbox test run | #6, #7, #8 | **M** (1 d) | **P1** |
| 10 | **Attribution Enforcement for CC-BY Assets (`library/memes`, `Parakeet`)** | `app/src/pro/panels/Export.tsx` or `Credits` helper, `app/server/library.ts`, `THIRD_PARTY_NOTICES.md` | #6 | **S** (0.5 d) | **P2** |
