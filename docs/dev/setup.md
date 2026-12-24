# Set up from source

For whoever changes the program. To use it, see [Getting started](../guide/getting-started.md).

## What you need

| | Why |
|---|---|
| Windows 11 | The recorder and the secret storage use Windows. |
| Node.js 22 or newer | The editor, server and renderer. |
| FFmpeg (`ffmpeg` and `ffprobe` on the PATH, or in `app\bin`) | Video and sound. |
| Chrome or Edge | The editor's window, and recording in a browser. |
| Python 3.12 and [uv](https://docs.astral.sh/uv/) | Listening, reading the screen, the pointer, steadying. |
| Several GB of disk | Node packages, PyTorch and the speech model. |
| A graphics card | Optional. It makes export much faster. |

## Install

The second line fetches the browser that draws the frames for export (about 150 MB). Without it, an export fails.

```powershell
npm install
cd engine; npx remotion browser ensure; cd ..
cd sidecar; uv sync; cd ..
```

`.npmrc` and `sidecar\pyproject.toml` keep the download caches on `D:\ChumpsLabStudio\cache`. On a PC without a D: drive, set your
own folders first, in the same terminal:

```powershell
$env:npm_config_cache = "$env:LOCALAPPDATA\npm-cache"; $env:UV_CACHE_DIR = "$env:LOCALAPPDATA\uv\cache"
```

## The speech model, once

The editor never downloads a model by itself. Fetch Parakeet (about 670 MB) by listening to the example recording once:

```powershell
ffmpeg -y -i app\assets\example\rocket-countdown.mp4 -vn -ac 1 -ar 16000 $env:TEMP\sample.wav
```

```powershell
cd sidecar; uv run python -m cls_sidecar.asr $env:TEMP\sample.wav --out $env:TEMP\words.json
```

Or choose a Whisper program and model under *Settings > Speech*.

## Run

`startup.bat` at the top of the repository builds the editor, starts it and opens http://localhost:4173. By hand:

```powershell
cd app; npx vite build; node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

As a desktop app, with the recording bar and the frame that shows what a zoom will enlarge:

```powershell
cd app; npm start
```

Restart the server after changing `app/server` or `app/shared`. Rebuild (`npx vite build`) after changing `app/src` or `engine/src`.

## Where things are stored

Projects, caches, models and logs are in one folder, the studio folder. `CLS_STUDIO_ROOT` sets it. Without it the editor takes the folder chosen in *Settings*; without that,
`D:\ChumpsLabStudio` if it already holds projects, a library or models, and `%LOCALAPPDATA%\ChumpsLabStudio` otherwise.

The sound effects and stickers are not in the repository: they are in `library\` inside the studio folder. Without them everything
works, and Auto Edit adds no sound effects. All settings that can be given as variables are listed in [operations](operations.md).

## Optional: AI models

A program on your PC works as it does for users ([AI models and settings](../guide/ai-and-settings.md)); how this project runs
Qwen is in [local model](../ai/local-model.md). For the free online models put `CLS_OPENROUTER_API_KEY=...` in a file `.env` at the
top of the repository. That file is not committed; never print or share it.

## Check your changes

```powershell
cd app; npx tsc --noEmit -p .
```

```powershell
cd engine; npx tsc --noEmit -p .
```

The fast checks (about 4 minutes), and the slow ones that export and test the interface (about 6 minutes):

```powershell
cd app; node ../node_modules/tsx/dist/cli.mjs scripts/release-check.mts --lanes 4
```

```powershell
cd app; node ../node_modules/tsx/dist/cli.mjs scripts/release-check.mts --full --lanes 1 --only overlays,encoder-ladder,export-verify:gpu,export-verify:cpu,colour-labels,editor
```

After changing a schema, an operation, an effect or a command, write the reference pages again:

```powershell
cd app; node ../node_modules/tsx/dist/cli.mjs scripts/gen-docs.mts
```

What each test proves is in [testing](testing.md).

## Build the finished app

See [the finished app](../product/packaged-qa.md). It needs the Whisper files and, for a build without GPL parts, an LGPL FFmpeg in the studio
folder.

## Ground rules for this project

Work is planned on the board (`node board/board.mjs guide --agent <you>`). The rules that agents and helpers follow are in
[CLAUDE.md](../../CLAUDE.md) and [AGENTS.md](../../AGENTS.md).
