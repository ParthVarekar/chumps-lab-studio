# Chumps Lab Studio documentation

New here? Read [Getting started](guide/getting-started.md), then [The editor](guide/editor-guide.md). The user pages are also in the app
under **Help > User Guide**.

## Using the editor

| Page | What you find in it |
|---|---|
| [Getting started](guide/getting-started.md) | From the first start to the first video |
| [Record](guide/recording.md) | Screen, camera and voice, and the shortcut that zooms |
| [Auto Edit](guide/auto-edit.md) | A recording becomes an edited video, and who chooses the lines |
| [Go through an edit](guide/review.md) | Keep or take back each cut, zoom, picture and sound |
| [The editor](guide/editor-guide.md) | Every part of the window: panels, cutting, effects, sound, captions, export |
| [Quick Effects](guide/quick-effects.md) | The one-click effects |
| [Film scenes, cuts and looks](guide/film-scenes.md) | The launch film's effects: scenes that follow your voice |
| [Styles](guide/styles.md) | 40 looks for a whole video, and how to change one |
| [Vertical and square](guide/vertical.md) | Versions for phones and feeds |
| [Films](ai/film.md) | A launch video or explainer written from your facts (needs a model on your PC and the Kokoro voices) |
| [AI models and settings](guide/ai-and-settings.md) | Which model is asked, a model on your PC, your own online key, speech recognition |
| [Keyboard shortcuts](reference/shortcuts.md) | Every menu command and its keys |
| [All effects](reference/effects.md) | Every effect and transition with its settings |
| [Premiere and Resolve](guide/otio.md) | Hand an edit over as an OpenTimelineIO file |
| [Strict Offline Mode](guide/offline-mode.md) | Nothing leaves the computer |

## For people who buy it

| Page | What you find in it |
|---|---|
| [Welcome](buyer/README.md) | What it does, in a few lines |
| [What your PC needs](buyer/system-requirements.md) | Requirements and how long things take |
| [Questions and answers](buyer/faq.md) | What it is for, what leaves your PC, what you may do with your videos |
| [Troubleshooting](buyer/troubleshooting.md) | What the program's messages mean |

## Changing the program

| Page | What you find in it |
|---|---|
| [Set up from source](dev/setup.md) | Requirements, installing, running, checking |
| [Architecture](dev/architecture.md) | What runs where, how an edit flows, how a frame is drawn, the AI |
| [Interface design](dev/design.md) | Colours, type, words and building blocks of the interface |
| [Operations](dev/operations.md) | Environment variables, files on disk, logs |
| [Server API](dev/server-api.md) | Every HTTP route |
| [Testing](dev/testing.md) | Every test and what it proves |
| [Command line](ai/cli.md) and [MCP](ai/mcp.md) | Editing from the terminal, or with an AI agent |
| [Local model](ai/local-model.md), [intents](ai/intents.md) | Qwen on this PC, and how the assistant plans edits |
| [Style design](style/design.md), [style results](style/results.md), [selection benchmark](style/selection-benchmark.md) | How styles work and how well |
| [The finished app](product/packaged-qa.md), [packaging plan](product/packaging-plan.md) | Building the installer-free app, and what was tested |
| [Licence keys](product/licence-keys.md), [pack signing](product/pack-signing.md) | For selling: built, not switched on |
| [Licensing](legal/licensing.md) | The licences of what ships |

### Generated from the code

Written by `app/scripts/gen-docs.mts`. Run it again after changing a schema, operation, effect, component or command.

| Page | What you find in it |
|---|---|
| [Project format](reference/project-format.md) | `studio.json`, field by field |
| [Operations](reference/ops.md) | Every command the editor, the AI and scripts use |
| [Intents](reference/intents.md) | Editing intents and their arguments |
| [Components](reference/components.md) | Every motion component with its settings |

Folder READMEs: [app](../app/README.md), [engine](../engine/README.md), [sidecar](../sidecar/README.md).

## Running the project

| Page | What you find in it |
|---|---|
| [CLAUDE.md](../CLAUDE.md), [AGENTS.md](../AGENTS.md) | The rules for whoever works on it |
| [Task board](../board/PROTOCOL.md) | Claims, handoffs and checks; `node board/board.mjs serve` shows it |
| [Progress notes](progress/README.md) | What was built, when, and how it was checked |
| [Business](business/monetization-triage.md) | The plan for earning money with it, with [prospects](business/prospects.md) and the [offer](business/offer/offer-page.md) |
| [Launch videos](launch/youtube-pack.md) | The launch film's [scripts](launch/directors-cut.md) and YouTube material |

## History: how it was

These describe earlier states and are kept for reference. **They are not how the program works now.**

| Page | What it was |
|---|---|
| [Original blueprint](blueprint/README.md) | The research and design of 5 November 2026, before the Premiere-style editor |
| [Premiere reference and remake](premiere/README.md) | How Premiere works, and the gap analysis that drove the remake, with [effects status](premiere/effects-status.md), [QA report](premiere/qa-report.md) and [timings](premiere/perf.md) |
| [Earlier AI notes](ai/results.md) | [Measurements](ai/results.md), the [report](ai/report.md), the [first Qwen video test](ai/test-video-qwen.md), and the [older sidecar pipeline](ai/auto-edit.md) |
| [Briefs for other agents](ai/codex-brief.md) | For [Codex](ai/codex-brief.md) and Antigravity ([effects](effects/antigravity-brief.md), [research](effects/research.md), [handover](premiere/handoff-antigravity.md), [QA brief](premiere/qa-brief-antigravity.md), [QA log](premiere/qa-log.md)), and the [earlier work board](workboard.md) |
| [Tile sweep](effects/tile-sweep.md) | A check of all effect tiles |
