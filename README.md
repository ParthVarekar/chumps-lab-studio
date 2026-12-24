<a id="top"></a>

<h1 align="center">🎬 Chumps Lab Studio</h1>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/typescript-5-f5c400?style=flat-square&labelColor=eef1f5&logo=typescript&logoColor=3178c6">
  <img alt="Remotion" src="https://img.shields.io/badge/remotion-4-f5c400?style=flat-square&labelColor=eef1f5">
  <img alt="React 19" src="https://img.shields.io/badge/react-19-f5c400?style=flat-square&labelColor=eef1f5&logo=react&logoColor=149eca">
  <img alt="Python 3.12" src="https://img.shields.io/badge/python-3.12-f5c400?style=flat-square&labelColor=eef1f5&logo=python&logoColor=3776ab">
  <img alt="Runs locally" src="https://img.shields.io/badge/AI-runs%20locally-12a26a?style=flat-square&labelColor=eef1f5">
  <img alt="Effects harness: all 236 render checks pass" src="https://img.shields.io/badge/effects-236%20of%20236%20render%20checks-12a26a?style=flat-square&labelColor=eef1f5">
</p>

<p align="center">
  <b>A Premiere-style video editor with AI built in, made for screen-recording tutorials.</b><br>
  Same panels, tools and keys as Adobe Premiere, plus one-click Quick Effects, an assistant that edits,<br>
  and an AI that can make the first cut. Runs on your own PC, on a GPU or a CPU-only laptop.
</p>

<p align="center">
  <a href="#features"><b>Features</b></a> ·
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="docs/README.md"><b>Documentation</b></a> ·
  <a href="docs/assets/showcase.mp4"><b>Watch an edit with sound</b></a>
</p>

<br>

<p align="center">
  <img alt="The editor with a finished edit: files on the left, the picture in the middle, the settings of a title on the right, the timeline below" src="docs/assets/pro-editing.jpg" width="100%">
</p>
<p align="center">
  <sub><b>The editor.</b> Premiere's panels, tools and keys. The colour of a clip says what it is, and nothing else has a colour.</sub>
</p>

<p align="center">
  <img alt="The Effects workspace: scenes and Quick Effects on the right, the settings of a highlight on the left" src="docs/assets/pro-effects.jpg" width="100%">
</p>
<p align="center">
  <sub><b>Effects.</b> Scenes and Quick Effects, each with a small film of what it does, and the settings of the highlight in the picture.</sub>
</p>

## Features

- **Works like Premiere.**
  - **Workspaces:** Edit, Two Monitors, Effects, Color, Sound, Text, Assistant.
  - **Panels:** Project, Source and Program monitors, Timeline, Tools, Effects, Effect Controls, Properties, Scopes,
    Mixer, Sound, Text, History, Markers.
  - **Editing:** insert/overwrite, three- and four-point edits, ripple, roll, slip, slide, rate stretch, razor, trim
    mode, nesting, speed/duration with reverse and time remapping.
  - **Keys:** Premiere's default shortcuts.
- **Records too.** Screen or window, microphone, camera and the sound of the PC. The pointer is drawn afresh: smooth, as large
  as you like, with a ring where it clicks. A shortcut you choose zooms in where it is while you record ([guide](docs/guide/recording.md)).
- **A full effects stack:**
  - Motion and Opacity with keyframes;
  - blurs, colour (light, curves, wheels and looks, with scopes), keying (Ultra Key, Track Matte Key), masks
    with tracking, transforms, stylize and more;
  - light, lens, film and print: frame on a background, light leaks, VHS, halftone, tilt-shift and more, drawn the same in the
    editor and in the export;
  - LUTs (`.cube`);
  - 27 video transitions with duration handles, one-sided at sequence edges;
  - audio effects that play live in the preview.
- **Quick Effects:** the tutorial-maker's one-click effects.
  - Drag a box on the picture to zoom, highlight, circle, underline, spotlight, blur or label.
  - Drag an arrow from tail to tip. Click for titles, badges and click ripples.
  - One click for flashes, dips, irises, wipes, glitches, punch-ins and moods.
  - Highlights follow the zoom; titles never do.
  - Every setting (colour, size, shape, text) is editable afterwards.
- **Captions** from the transcript: pop words, subtitle lines or karaoke, burned in or exported as SRT. Delete words
  in the transcript to cut the video.
- **An assistant that edits.** *"zoom into the code at 0:12 and add a whoosh"*. It answers with the same commands the
  editor uses, previewed live until you Apply.
- **Several cameras.** Matched by their sound, cut with the number keys while it plays, or by who speaks. **Shaky footage** is held still
  ([guide](docs/guide/editor-guide.md#several-cameras)).
- **Sound helps cutting.** Match camera and screen by their sound, mark the beats of a song and move cuts onto them, set a voice by
  listening to it, take out um and uh. All of it is arithmetic on your PC.
- **AI-designed animated elements.** *"a speedometer at 78%"*: the model writes a checked spec (never code) that you
  can tune with sliders.
- **Exports that match the monitor:**
  - drawn and encoded on the graphics card, without screenshots: a 1080p edit of 1:48 in under 20 seconds, 4K in a third of its length;
  - chunked, cached rendering (re-exports only redo what changed);
  - an ffmpeg fast path for plain footage;
  - loudness normalisation;
  - HEVC for smaller files, GIF, MP3, WAV, a single picture, chapters for YouTube;
  - NVENC/QSV/AMF on a GPU, x264 on a CPU, chosen automatically with a safe CPU retry.
- **Hand off to Premiere Pro or DaVinci Resolve:** export the timeline as OpenTimelineIO (`.otio`). Cuts, tracks,
  media, transitions, speed and markers carry over, and graphics and zooms arrive as markers
  ([guide](docs/guide/otio.md)).
- **Local first.** The assistant, element designer and auto-edit planner run on your own Qwen4-35B-A3B (llama.cpp),
  with free cloud models only as an optional fallback ([local model](docs/ai/local-model.md)). **Strict Offline Mode**
  (`CLS_OFFLINE=1`) makes sure nothing leaves your computer ([guide](docs/guide/offline-mode.md)). Parakeet
  transcription, Kokoro TTS, CC0 sound library, CC-BY animated stickers. Licences:
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<p align="center">
  <img alt="An edited clip: an AI-designed counter, karaoke captions, a zoom with a kinetic word, a colour wipe, a highlight, an arrow and blur" src="docs/assets/showcase.webp" width="100%">
</p>
<p align="center">
  <sub><b>What it makes.</b> 18 s from a raw recording: AI-designed counter, karaoke captions, zoom + kinetic word, blur over third-party thumbnails, colour wipe, highlight and arrow.</sub>
</p>

## Quick start

**Windows:** double-click `startup.bat`. It installs on first run, builds the editor, starts it and opens
http://localhost:4173.

**By hand:**

```bash
npm install
cd app && npx vite build && node ../node_modules/tsx/dist/cli.mjs server/main.ts
```

- **AI:** run the local Qwen server ([local model](docs/ai/local-model.md)). Optionally, put `CLS_OPENROUTER_API_KEY=...` in
  `.env` to use the free cloud models as a fallback.
- Projects, caches and logs live under `D:\ChumpsLabStudio` (set `CLS_STUDIO_ROOT` to move them).
- Full setup and your first edit: [Getting started](docs/guide/getting-started.md).

## Documentation

| | |
|---|---|
| **Use it** | [Getting started](docs/guide/getting-started.md) · [Editor guide](docs/guide/editor-guide.md) · [Quick Effects](docs/guide/quick-effects.md) · [Shortcuts](docs/reference/shortcuts.md) |
| **Change it** | [Architecture](docs/dev/architecture.md) · [Server API](docs/dev/server-api.md) · [Operations](docs/dev/operations.md) · [Testing](docs/dev/testing.md) |
| **Look it up** | [Project format](docs/reference/project-format.md) · [Ops](docs/reference/ops.md) · [Effects](docs/reference/effects.md) · [Components](docs/reference/components.md) (generated from the code) |
| **Background** | [Premiere reference](docs/premiere/README.md) · [Changelog](docs/progress/README.md) · [Original blueprint](docs/blueprint/README.md) |

Everything is indexed in [docs/README.md](docs/README.md).

## How it works

```mermaid
flowchart LR
  A[Raw recording] --> B[Sidecar<br>ASR · OCR · motion · TTS]
  B --> C[AI planner]
  C --> D[(studio.json<br>tracks · clips · effects)]
  D <--> E[Editor + assistant<br>one command layer]
  D --> F[Remotion renderer<br>same code for preview and export]
  F --> G[Final MP4<br>−14 LUFS]
```

- Every change, from the UI, the assistant or a script, is a list of typed **ops** applied by one function. Each batch
  is one undo step, and AI passes never touch clips you locked.
- The project file is plain JSON: a Premiere-style project with sequences, tracks, clips and effect stacks.

| Folder | What |
|---|---|
| `app/` | The editor (React, in `src/pro/`), the server, the command layer, the assistant, the element designer |
| `engine/` | Remotion compositions and renderer, motion components, export pipeline |
| `sidecar/` | Python: ingest, transcription, OCR, planning, compiler, TTS |
| `docs/` | Guides, developer docs, generated references, the Premiere reference, the changelog |

## The original editor

The first version of the editor (a beat-based timeline with lanes for camera, overlays and sound) is still at
`http://localhost:4173/?v1`, and its projects open in the new editor automatically.

<p align="center">
  <img alt="The original editor: draw a zoom, draw effects, add transitions and captions, place and tune an animated element, ask the assistant" src="docs/assets/editor-demo.webp" width="100%">
</p>

## Built with

[Remotion](https://www.remotion.dev) · React · zustand · dockview · FFmpeg · llama.cpp
([PrismML](https://github.com/PrismML-Eng/llama.cpp)) · Kokoro TTS · Parakeet ASR · RapidOCR

<p align="right"><a href="#top">Back to top ↑</a></p>
