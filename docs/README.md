# Chumps Lab Studio documentation

Start with **Getting started**, then the **Editor guide**. Developers: **Architecture**, then the references.

## For editors (using the app)

| Doc | What's in it |
|---|---|
| [guide/getting-started.md](guide/getting-started.md) | Install, start, where files go, your first edit, troubleshooting |
| [guide/editor-guide.md](guide/editor-guide.md) | The whole interface: workspaces, every panel, editing, effects and keyframes, audio, captions, graphics, the AI assistant, export |
| [guide/recording.md](guide/recording.md) | **Record** the screen, a camera and the microphone, and zoom in with a shortcut while you do |
| [guide/quick-effects.md](guide/quick-effects.md) | The one-click effects: placing, editing their settings, what follows the zoom, every tile |
| [guide/auto-edit.md](guide/auto-edit.md) | **Auto Edit**: a raw recording becomes an edited video with one button |
| [guide/review.md](guide/review.md) | **Go through an edit**: keep or take back each cut, zoom, picture and sound the AI made |
| [guide/styles.md](guide/styles.md) | **Styles**: 40 of them, how to choose one by saying what the video is for, and how to change it |
| [style/results.md](style/results.md) | How well the styles work: adherence, differences, a blind check, a style from a video |
| [guide/vertical.md](guide/vertical.md) | **Vertical, portrait and square**: make one from a landscape video, or start in it |
| [guide/film-scenes.md](guide/film-scenes.md) | The launch film's effects: scenes that follow your voice, cuts with sound, pictures on words, one-click looks |
| [reference/shortcuts.md](reference/shortcuts.md) | Every menu command and keyboard shortcut |
| [guide/otio.md](guide/otio.md) | Hand an edit to Premiere Pro or DaVinci Resolve (OpenTimelineIO) |
| [guide/offline-mode.md](guide/offline-mode.md) | Strict Offline Mode: nothing leaves your computer |

## For customers

| Doc | What's in it |
|---|---|
| [buyer/README.md](buyer/README.md) | What a buyer reads: requirements, questions and answers, troubleshooting. With the guides above, these are *Help > User Guide* in the app (`app/server/help.ts`) |

## For developers (changing the app)

| Doc | What's in it |
|---|---|
| [dev/architecture.md](dev/architecture.md) | What runs where, the data model, how an edit flows, how a frame is drawn, the export pipeline, the UI code, the AI |
| [dev/design.md](dev/design.md) | How the interface looks and speaks: colours, type, movement, words, building blocks |
| [dev/server-api.md](dev/server-api.md) | Every HTTP route, with its body and answer |
| [dev/operations.md](dev/operations.md) | Environment variables, CPU vs GPU paths, files on disk, logs |
| [dev/testing.md](dev/testing.md) | Every test and script, and what to run before pushing |
| [product/packaged-qa.md](product/packaged-qa.md) | **The finished app**: how to build it, what was tested, and what is missing before the first customer |
| [product/licence-keys.md](product/licence-keys.md) | **Selling**: the trial, licence keys through Polar, how to switch it on, licences you sign yourself |
| [product/packaging-plan.md](product/packaging-plan.md) | Windows standalone packaging blueprint, user data migration, and optional AI packs |
| [product/pack-signing.md](product/pack-signing.md) | Signing and verifying hosted AI pack manifests with Ed25519 |

## Reference (generated from the code)

These are written by `app/scripts/gen-docs.mts` and are always complete. Re-run it after changing a schema, op,
effect, component or command: `cd app && node ../node_modules/tsx/dist/cli.mjs scripts/gen-docs.mts`.

| Doc | What's in it |
|---|---|
| [reference/project-format.md](reference/project-format.md) | `studio.json`, field by field |
| [reference/ops.md](reference/ops.md) | Every command the editor, the AI and scripts use (v2 and v1) |
| [reference/intents.md](reference/intents.md) | ID-based editing intents and their arguments |
| [reference/effects.md](reference/effects.md) | Every effect and transition with its parameters |
| [reference/components.md](reference/components.md) | Every motion component (Quick Effects, titles, callouts…) with its settings |
| [reference/shortcuts.md](reference/shortcuts.md) | Menus and keyboard shortcuts |

## Premiere reference and the remake

| Doc | What's in it |
|---|---|
| [premiere/README.md](premiere/README.md) | How Adobe Premiere 27 works (interface, panels, tools, effects, export, every shortcut) and the gap analysis that drove the remake |
| [premiere/effects-status.md](premiere/effects-status.md) | Effects test harness, results, everything fixed |
| [premiere/qa-report.md](premiere/qa-report.md), [premiere/perf.md](premiere/perf.md) | Results of the full QA pass, and GPU vs CPU-laptop timings |
| [premiere/qa-brief-antigravity.md](premiere/qa-brief-antigravity.md), [premiere/qa-log.md](premiere/qa-log.md) | The QA pass's brief and its issue-by-issue log |
| [premiere/handoff-antigravity.md](premiere/handoff-antigravity.md) | Work split between Claude and Antigravity |

## AI system, effects work and coordination

| Doc | What's in it |
|---|---|
| [../board/PROTOCOL.md](../board/PROTOCOL.md) | **The task board for the AI agents**, with task claims, handoffs, verification, references, and review. Live board command `node board/board.mjs serve` |
| [workboard.md](workboard.md) | The earlier hand-written work board (superseded by the task board) |
| [effects/antigravity-brief.md](effects/antigravity-brief.md) | Research and build the effects creators need: Chumps Lab's style first, combos of motion + camera + sound |
| [ai/codex-brief.md](ai/codex-brief.md) | How the AI edits today (pipeline, assistant, designer), the plan → act → check design for weak local models, the agent CLI, and the local Qwen4-35B-A3B handover |
| [ai/local-model.md](ai/local-model.md) | Run the assistant, designer, and planner on local Qwen |
| [ai/auto-edit.md](ai/auto-edit.md) | The older, model-driven auto-edit that runs from the sidecar |
| [ai/results.md](ai/results.md) | Benchmarks and QA measurements for the AI editing paths |
| [ai/report.md](ai/report.md) | AI editing project report with phase results and remaining work |
| [ai/test-video-qwen.md](ai/test-video-qwen.md) | End-to-end local Qwen video baseline test, issues table, and editor review (T-0012) |
| [launch/launch-video.md](launch/launch-video.md) | Launch video production report (edited in Studio without LLM calls), renders, agent API notes |
| [launch/launch-video-extended.md](launch/launch-video-extended.md) | Extended 2:50 product-tour launch video (all shipped features, no LLM), GPU/CPU parity, stills |
| [launch/launch-video-youtube.md](launch/launch-video-youtube.md) | The earlier 5:39 YouTube cut (`T-0079`), replaced by the director's cut; kept for its captures and measurements |
| [business/monetization-triage.md](business/monetization-triage.md) | The monetization plan, fact-checked against the code, and who does each part |
| [legal/licensing.md](legal/licensing.md), [../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) | Licences we ship, the risks (Remotion, FFmpeg, TTS) and decisions to make; the full dependency inventory |
| [style/design.md](style/design.md) | **Style-adaptive editing**: any style from words, presets or a reference video. The `StyleProfile`, devices, how a request flows, how we test it, the work split |
| [ai/intents.md](ai/intents.md) | How the assistant plans, checks, repairs, and previews edits |
| [ai/mcp.md](ai/mcp.md) | **MCP**: let Claude Code, Codex or Antigravity edit your projects |
| [ai/cli.md](ai/cli.md) | Edit and export through the cls agent CLI, with or without the Studio server |

## History

| Doc | What's in it |
|---|---|
| [progress/README.md](progress/README.md) | Changelog: every progress note, newest first |
| [blueprint/README.md](blueprint/README.md) | The original research and design blueprint (5 Nov 2026): style study, architecture, stack and models, pipeline, costs and licences, roadmap. Historical: the editor has since become the Premiere-style one. |

Component READMEs: [app/README.md](../app/README.md) (v1 editor and elements), [engine/README.md](../engine/README.md)
(renderer), [sidecar/README.md](../sidecar/README.md) (Python side).
