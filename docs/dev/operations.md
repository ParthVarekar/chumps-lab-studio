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
| `CLS_STUDIO_ROOT` | `D:\ChumpsLabStudio` | Root of projects, caches, logs, environments and models (Node and Python). |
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
| `CLS_LOCAL_MODEL` | | Overrides the local model choice. |
| `CLS_LLAMA_DIR`, `CLS_LLAMA_MODEL`, `CLS_LLAMA_PORT` | `D:/llama-prism/bin`, the Bonsai 2 GGUF, `8089` | Local model server (PrismML's llama.cpp build). Port 8080 is taken by other software on this PC. |
| `CLS_FORCE_CPU` | off | `1` makes every path behave like a 4-core CPU-only laptop: no CUDA, x264 only, software GL, capped render concurrency, no local LLM. For testing the CPU experience on a GPU PC. |

## CPU and GPU laptops

The server probes the hardware at startup (`engine/scripts/lib/hw.ts`, `GET /api/v2/system`, shown in the About
panel and on the Export screen) and picks paths by itself:

| Work | GPU laptop | CPU-only laptop |
|---|---|---|
| Export encode | NVENC / QSV / AMF (each verified with a real 1 s test encode) | libx264 |
| Export render | Remotion in Chrome with GPU GL (ANGLE) | Software GL (`swangle`), fewer render threads |
| Render concurrency | from cores and free RAM | from cores and free RAM, capped |
| Failure | retries once on the CPU path | clear message |
| Transcription | GPU | CPU int8 |
| AI assistant | local Qwen when configured, with cloud fallback in `auto` | cloud route when `CLS_FORCE_CPU=1` |
| Preview | browser GPU | lower **playback resolution** (1/2, 1/4) for smooth playback |

Export has an **Encoder** setting (Auto / GPU / CPU). Measured timings for both modes are in
[premiere/perf.md](../premiere/perf.md).

## Files

| Path (under the studio root) | What |
|---|---|
| `projects\<name>\studio.json` | The edit (v2). Saved after every change. |
| `projects\<name>\edd.json` | The original v1 document (kept, migrated on first open). |
| `projects\<name>\history2\NNNNNN.patch.json` | One JSON patch per change: the undo/redo stack and an audit trail (who, when, note). |
| `projects\<name>\media\`, `media\_proxies\` | Imported files; browser-ready proxies for ProRes/VFR/odd codecs. |
| `projects\<name>\words.json` | Word-level transcript. |
| `cache\bundles\<hash>\` | Built engine bundle for exports. |
| `cache\…` | Render chunks, filmstrips, waveforms, export work files, test outputs. Safe to delete (they rebuild). |
| `library\` | Sound effects, stickers, icons. |
| `logs\` | `llama-server.log`, `llm-requests.jsonl` (AI request metadata), export logs. |
| `envs\sidecar\` | Python virtual environment (linked as `sidecar\.venv`). |

Keep heavy files on D:. The C: drive on this PC is nearly full.

## Logs and troubleshooting

- Server output: the server's console window (or wherever you redirect it).
- Local model: `logs\llama-server.log`. It loads ~6 GB onto the GPU in about a minute on first use.
- AI requests: `logs\llm-requests.jsonl` (metadata only, for request budgets).
- Export: progress and errors on the Export screen; work files under `cache\`.
- A project that won't open: `node ../node_modules/tsx/dist/cli.mjs test/studio-open.mts <dir>` (from `app/`)
  prints what's wrong; `--remigrate` rebuilds `studio.json` from `edd.json`.
