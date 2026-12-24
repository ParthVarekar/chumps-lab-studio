# Chumps Lab Studio

A video editor for tutorials and screen recordings, for Windows. Record your screen while you talk. **Auto Edit** takes out
the pauses and the sentences you said twice, moves the camera to what you are talking about, and puts words, pictures and
sound where they belong. Then you decide what stays, on a timeline that works like Adobe Premiere's.

It runs on your own PC. There is no account, and nothing is uploaded unless you choose to use an online AI model.

![The editor with a finished edit open: the files on the left, the picture in the middle, the settings of the selected title on the right, the timeline below](docs/assets/pro-editing.jpg)

**Where it stands:** version 0.1.0. It is not for sale yet: there is no installer to download, and no licence has been chosen,
so all rights are reserved.

## What an edit looks like

![Fourteen seconds of an automatic edit of a short Python lesson](docs/assets/demo.webp)

A short sample lesson after one press of Auto Edit, with no AI model: big words on the opening sentence, the camera going to
the code that is being talked about, an outline and a tag on it. The captions come from the transcript.

## What it does

- **Records.** A screen or a window, with your voice, a camera and the sound of the PC. Press `Ctrl` + `Shift` + `L`, or keys of
  your own, and the video zooms in where your pointer is. [Record](docs/guide/recording.md)
- **Edits by itself.** One press of Auto Edit. You choose who picks the lines that matter: fixed rules (no AI), Qwen on your
  PC, or an online model with your own key. One undo takes it all back. [Auto Edit](docs/guide/auto-edit.md)
- **Lets you check its work.** Keep or take back each cut, zoom, picture and sound, one by one.
  [Go through an edit](docs/guide/review.md)
- **Is a real editor.** Premiere's panels, tools and keys; keyframes, masks, colour and LUTs; 51 video effects, 12 audio
  effects and 30 transitions; several cameras; cutting by deleting words. [The editor](docs/guide/editor-guide.md)
- **Has 40 styles.** Say what the video is for and how it should feel, and pick one. [Styles](docs/guide/styles.md)
- **Makes other shapes.** A vertical or square version that follows what happens on the screen.
  [Vertical and square](docs/guide/vertical.md)
- **Exports** MP4 (or smaller HEVC files where the graphics card can make them), GIF, MP3, WAV, a picture for the thumbnail,
  chapters for YouTube, and an OpenTimelineIO file for Premiere Pro or DaVinci Resolve (not yet tried inside those programs).
  On a laptop with an RTX 5050, an edit of 1:48 exports in about 20 seconds; without a graphics card it is slower but works.

## A look around

| Auto Edit: the three ways to choose | Record: the zoom shortcut |
|---|---|
| ![The Auto Edit window with its style, pace and the choice of who chooses the lines that matter](docs/assets/auto-edit.jpg) | ![The Record window with the microphone, the shortcut for zooming and the other choices](docs/assets/record.jpg) |

| Effects, with a film of each one | Going through an edit |
|---|---|
| ![The Effects workspace with the film scenes and the settings of a framed screen](docs/assets/pro-effects.jpg) | ![The list of everything an edit changed, next to the picture and the timeline](docs/assets/review.jpg) |

## Run it

There is no installer to download yet, so it runs from the source.

**You need:** Windows 11, [Node.js](https://nodejs.org) 22 or newer, FFmpeg on the PATH, and Chrome or Edge. For listening and
reading the screen also Python 3.12 with [uv](https://docs.astral.sh/uv/). A graphics card is optional.

```powershell
git clone https://github.com/ParthVarekar/chumps-lab-studio.git
cd chumps-lab-studio
# No D: drive? First run: $env:npm_config_cache="$env:LOCALAPPDATA\npm-cache"; $env:UV_CACHE_DIR="$env:LOCALAPPDATA\uv\cache"
npm install
cd engine; npx remotion browser ensure; cd ..
cd sidecar; uv sync; cd ..
.\startup.bat
```

`startup.bat` builds the editor, starts it and opens http://localhost:4173. Auto Edit listens to your recording, which needs a
speech model: [fetch it once](docs/dev/setup.md#the-speech-model-once). [Set up from source](docs/dev/setup.md) also covers the
sound effects and the desktop app.

## An AI model is optional

Recording, Auto Edit, the styles and all effects work without one. With a model, Auto Edit can let it choose the lines to show,
and you can ask the **Assistant** for changes in words. It can be a program on your PC (LM Studio, Ollama, llama.cpp) or an
online service with your own key. [AI models and settings](docs/guide/ai-and-settings.md)

## Documentation

| | |
|---|---|
| **Start** | [Getting started](docs/guide/getting-started.md) · [The editor](docs/guide/editor-guide.md) · [Keyboard shortcuts](docs/reference/shortcuts.md) · [Troubleshooting](docs/buyer/troubleshooting.md) |
| **Make a video** | [Record](docs/guide/recording.md) · [Auto Edit](docs/guide/auto-edit.md) · [Go through an edit](docs/guide/review.md) · [Styles](docs/guide/styles.md) · [Quick Effects](docs/guide/quick-effects.md) |
| **Develop** | [Set up from source](docs/dev/setup.md) · [Architecture](docs/dev/architecture.md) · [Testing](docs/dev/testing.md) · [Server API](docs/dev/server-api.md) |

Everything else is listed in [docs/README.md](docs/README.md). The same user pages are in the app under **Help > User Guide**.

## How it works

```mermaid
flowchart LR
  R[Recording] --> S["Listening, reading the screen,<br>following the pointer (Python)"]
  S --> A["Auto Edit<br>rules, optionally a model for key lines"]
  A --> P[("studio.json<br>tracks, clips, effects")]
  P <--> E[Editor and assistant]
  P --> X["Renderer: the same code<br>for preview and export"]
  X --> V[MP4]
```

Every change, from the mouse, the assistant or a script, is a list of typed operations applied by one function, so each one
is a single undo step. The project is one readable JSON file.

| Folder | What is in it |
|---|---|
| `app/` | The editor (React), the server, the Electron shell, the `cls` command line and the server for AI agents (MCP) |
| `engine/` | The compositions, effects and the export |
| `sidecar/` | Python: listening, reading the screen, following the pointer, steadying shaky footage |
| `docs/`, `board/` | The documentation and the task board |

## Licence

No licence has been chosen yet, so all rights are reserved. The parts it is built from have their own licences:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
