# Operations: configuration, hardware, files and logs

## Running the server

```powershell
cd app
npx vite build                                   # after any change under app/src
node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

- Restart the server after changing `app/server/` or `app/shared/`.
- `engine/src` changes reach the browser through the Vite build, and reach exports through the engine bundle, which
  rebuilds by itself.
- `startup.bat` at the repo root does install + build + start + open the browser.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `CLS_STUDIO_ROOT` | see [setup](setup.md#where-things-are-stored) | Root of projects, caches, logs, environments and models (Node and Python). |
| `CLS_WEB_PORT` | `4173` | Port of the editor. |
| `CLS_AI` | `auto` | `auto` tries local Qwen first and allows cloud fallback. `qwen` uses Qwen exclusively in both services. `cloud` starts with OpenRouter. |
| `CLS_OFFLINE` | off | `1` turns on **Strict Offline Mode**: the server, the Python sidecar and the Electron window can reach only this computer, enforced at the socket level. It also forces `CLS_AI=qwen` and stops model downloads. See [guide/offline-mode.md](../guide/offline-mode.md). |
| `CLS_OFFLINE_ALLOW` | none | Extra hosts Strict Offline Mode allows, comma-separated (for example a model server on your LAN). |
| `CLS_QWEN_URL` | `http://127.0.0.1:8081` | Qwen's llama.cpp endpoint. The origin and OpenAI-compatible `/v1` base are both accepted. |
| `CLS_QWEN_START` | `D:/llama/qwen4/scripts/start.ps1` | PowerShell script the Node router can use when Qwen is down. The sidecar connects to the running server. |
| `CLS_QWEN_START_ARGS` | empty | Optional arguments for a separate deployment. Leave empty for the user-managed Qwen installation. |
| `CLS_QWEN_MODEL` | advertised by `/v1/models` | Override the model alias sent to the local endpoint. |
| `CLS_ASSISTANT_EFFORT`, `CLS_ASSISTANT_STRICT` | `off`, `1` | Local intent-assistant reasoning (`off` or `low`) and schema grammar. |
| `CLS_ASSISTANT_FRAME`, `CLS_ASSISTANT_FRAME_W` | `auto`, `640` | Set `always` to request vision for API calls that leave frame review unspecified. Set the rendered frame width in pixels. The Assistant panel has its own review toggle. |
| `CLS_AI_STRENGTH` | provider profile | `strong` enables the raw-ops assistant fallback for configured cloud models. |
| `CLS_ELEMENT_EFFORT`, `CLS_ELEMENT_STRICT` | `off,low,low`, `1` | Local element reasoning by attempt and schema grammar. A compact retry for an unfinished answer uses reasoning off. |
| `CLS_OPENROUTER_API_KEY` | from `.env` | Credential for cloud routes. The sidecar also recognises `OPENROUTER_API_KEY`. Local-only mode skips credential lookup. |
| `CLS_MODEL`, `CLS_FAST_MODEL`, `CLS_BIG_MODEL` | Inkling 2 Small (free) | Cloud models for the assistant and planner. |
| `CLS_ELEMENT_MODEL` | dots-3-note-preview (free) | The element designer's model (chosen by `app/test/model-bench.mts`). |
| `CLS_FFMPEG`, `CLS_FFPROBE` | Studio `app/bin`, then PATH | Override the respective media executable. On Windows the installer layout is `app/bin/ffmpeg.exe` and `app/bin/ffprobe.exe`. Set both to test a separate build. |
| `CLS_H264_ENCODER` | automatic | Force a working H.264 encoder for export tests. A missing encoder or GPU encoder with CPU mode produces an error. |
| `CLS_EXPORT_WAY` | automatic | `shots` makes every export by screenshots, as before 24 Dec 2026: slow, for comparing or if a graphics card draws nonsense. |
| `CLS_FAST_GPU` | the strong one | `weak` lets the export draw on the built-in graphics of a laptop with two (for tests; it goes there by itself if the strong one fails). |
| `CLS_FORCE_CPU` | off | `1` tests the 4-core CPU-only laptop path with software encoding and GL, capped render concurrency, and no local LLM. |

## CPU and GPU laptops

The server probes the hardware at startup (`engine/scripts/lib/hw.ts`, `GET /api/v2/system`, shown in the About
panel and on the Export screen) and picks paths by itself:

| Work | GPU laptop | CPU-only laptop |
|---|---|---|
| Export encode | in the render browser on the graphics card; else NVENC, then QSV, then AMF (each verified with a real one-second encode) | Media Foundation, then OpenH264, then x264 if the configured build enables GPL |
| Export render | the render browser draws on the graphics card (`engine/src/fast/`), else Remotion's screenshots | Software GL (`swangle`), fewer render threads |
| Render concurrency | from cores and free RAM | from cores and free RAM, capped |
| Failure | tries the next working encoder and can retry frame rendering with software GL | tries the next working software encoder, then reports the failure |
| Transcription | GPU | CPU int8 |
| AI assistant | local Qwen when configured, with cloud fallback in `auto` | cloud route when `CLS_FORCE_CPU=1` |
| Preview | browser GPU | lower **playback resolution** (1/2, 1/4) for smooth playback |

Export has an **Encoder** setting (Auto / GPU / CPU). The same FFmpeg settings encode smart-rendered and
browser-composed chunks. The optical-flow cache uses the selected encoder too. If an encoder fails after rendering
has started, the export switches the whole video to the next working encoder. The forced encoder setting disables
that switch so QA can verify the intended encoder.

Startup logs the detected FFmpeg licence configuration once, and `GET /api/v2/system` exposes the advertised
encoder list, GPL and nonfree flags, and the encoders that passed a real probe. Licence detection describes the
running build. See [Shipping FFmpeg](../legal/licensing.md#shipping-ffmpeg).

## Files

| Path (under the studio root) | What |
|---|---|
| `projects\<name>\studio.json` | The edit (v2). Saved after every change. |
| `projects\<name>\edd.json` | The original v1 document (kept, migrated on first open). |
| `projects\<name>\history2\NNNNNN.patch.json` | One JSON patch per change: undo, redo and a record of who changed what. `base.N.json` beside them is the whole project after step N, written when it is opened (the last two are kept). If `studio.json` is damaged, it is put together again from the two, and the damaged one stays as `studio.damaged-….json`. |
| `projects\<name>\media\`, `media\_proxies\` | Copies of the recordings. What the browser cannot play is made playable (`app/server/media.ts`): only repacked, without loss, when nothing but the container is wrong (MKV from OBS, MOV), and encoded to H.264 at a constant rate when the codec is unusual or the frame rate varies. A dropped file that was repacked is kept once; a file somebody put into `media\` stays, with the playable one in `_proxies\`. |
| `projects\<name>\words.json` | Word-level transcript. |
| `cache\bundles\<hash>\` | Built engine bundle for exports. |
| `cache\…` | Render chunks, filmstrips, waveforms, export work files, test outputs. Safe to delete (they rebuild). |
| `library\` | Sound effects, stickers, icons. |
| `logs\` | `llama-server.log`, `llm-requests.jsonl` (AI request metadata), export logs. |
| `envs\sidecar\` | Python virtual environment (linked as `sidecar\.venv`). |

Keep heavy files on D:. The C: drive on this PC is nearly full.

## Logs and troubleshooting

- Server output: the server's console window (or wherever you redirect it).
- The main Qwen server is yours and logs where its own start script puts them (`D:\llama\qwen4`).
- AI requests: `logs\llm-requests.jsonl` (metadata only, for request budgets).
- Export: progress and errors on the Export screen; work files under `cache\`.
- A project that won't open: `node ../node_modules/tsx/dist/cli.mjs test/studio-open.mts <dir>` (from `app/`)
  prints what's wrong; `--remigrate` rebuilds `studio.json` from `edd.json`.
