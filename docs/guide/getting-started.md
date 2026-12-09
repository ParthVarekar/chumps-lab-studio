# Getting started

Chumps Lab Studio runs on your own PC: a Node server serves the editor to your browser at http://localhost:4173 and
does the heavy work (rendering, export, transcription, AI) locally.

## What you need

- **Windows 10/11** (the scripts and paths assume Windows; the code itself is cross-platform).
- **Node.js 22+** and **ffmpeg/ffprobe** on the PATH.
- **Google Chrome** installed (exports render through Remotion's headless Chrome).
- **Python 3.12 + [uv](https://docs.astral.sh/uv/)** for the sidecar (transcription, OCR, the auto-edit pipeline).
  You don't need it for manual editing and export.
- A GPU is optional. The editor detects it and uses it when present:
  - NVENC/QSV/AMF encoding;
  - GPU transcription;
  - the local Qwen4-35B-A3B model (llama.cpp) on an 8 GB NVIDIA GPU ([local model](../ai/local-model.md)).
  On a CPU-only laptop everything still works, on CPU paths ([operations](../dev/operations.md#cpu-and-gpu-laptops)).

## Start the editor

**Windows, the easy way:** double-click `startup.bat` in the repository folder. On first run it installs the
dependencies, then it builds the editor, starts the server and opens the browser. Close its window to stop the
studio.

**By hand:**

```powershell
npm install
cd app
npx vite build
node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

Then open http://localhost:4173. The old editor is still reachable at `http://localhost:4173/?v1`.

**Optional, free cloud AI:** put `CLS_OPENROUTER_API_KEY=...` in a `.env` file at the repository root. Without it
the assistant and element designer use the local model (if your GPU can hold it) or tell you they're unavailable.
The free tier allows about 50 requests a day.

## Where your files go

Everything heavy lives under the studio root, `D:\ChumpsLabStudio` by default (change it with `CLS_STUDIO_ROOT`):

| Folder | What |
|---|---|
| `projects\<name>\` | One folder per project: `studio.json` (the edit), `media\` (imported files and `_proxies\`), `history2\` (every change as a patch), and the transcript (`words.json`) when there is one |
| `cache\` | Render chunks, engine bundles, waveforms, filmstrips, export work files |
| `library\` | Sound effects, stickers and icons used by Quick Effects |
| `logs\` | Server, export, local-model and AI request logs |
| `envs\`, `models\` | The Python environment and local model weights |

Every change is saved the moment you make it. There's no Save step.

## Your first edit

1. On the **Home** screen, choose **New Project**: give it a name, pick a preset (YouTube 1080p, 4K, vertical,
   square or custom) and optionally your footage.
2. Footage lands in the **Project** panel. Drag it to the **Timeline**, or double-click it to open it in the
   **Source** monitor, mark In (`I`) and Out (`O`), and press `,` (insert) or `.` (overwrite).
3. Cut with `Ctrl+K` at the playhead (or the Razor tool, `C`), trim edges with the Selection tool (`V`) or the
   Ripple tool (`B`), and remove gaps with `Shift+Delete`.
4. Add effects from the **Effects** panel. Under **Quick Effects**, click a tile, then drag a box on the Program
   Monitor; or drag a standard effect onto a clip. Tune everything in **Effect Controls**.
5. Press `Ctrl+M` (or **Export**) to export, or **Quick Export** for a one-click H.264 file.

Next: the [editor guide](editor-guide.md) walks through every part of the interface, and
[Quick Effects](quick-effects.md) covers the one-click effects.

## Troubleshooting

| Problem | Fix |
|---|---|
| The page doesn't load | Is the server running (its window open, or `node … server/main.ts`)? Port 4173 can be changed with `CLS_WEB_PORT`. |
| Blank or old interface after an update | Rebuild the UI (`cd app && npx vite build`) and reload the page. |
| Video shows black in a monitor | Wait for the buffering indicator. Very unusual formats are converted to proxies on import (`media/_proxies`). |
| A clip shows **Offline** | Its file was moved or deleted. Right-click it in the Project panel → **Link Media…**. |
| Export fails | Read the message on the Export screen, and `D:\ChumpsLabStudio\logs`. The export retries once on the safe CPU path by itself. Check free disk space. |
| The assistant says no model is available | Add the `.env` key or check your free-tier quota (it resets daily). The local model needs an 8 GB NVIDIA GPU. |
