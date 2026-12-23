# Monetization plan: triage (Claude, 9 Dec 2026)

Source: the user's *Chumps Lab Rapid Monetization Plan* (Dec 2026). Its strategy:

- **Earn first with a service.** Sell done-for-you 60-90 s SaaS demo videos through ProtoVinci, made with Chumps Lab Studio.
- **Make the editor a paid product.** Turn it into an offline-first **tutorial finisher and Premiere/Resolve companion**: `.otio` handoff, VFR repair, local secret redaction, clickless smart zoom, diff-style AI review, BYOK + MCP.
- **Clear legal and distribution blockers** before selling it.

Board epic: **T-0025**. Every item below is a board task, so its status is live at http://127.0.0.1:4190 (`node board/board.mjs serve`).

## What the plan gets right or wrong about the repo

The plan's authors couldn't read the repo ("relies on your documented case study"), so Claude checked each claim against the code:

| Plan says | Actually | Consequence |
|---|---|---|
| Electron app | True: `app/electron/main.cjs`, Electron 45.2.3 | MSIX packaging applies (T-0049) |
| "Pin Remotion to 4.x" | Already exact-pinned to 4.0.541 everywhere | Guard test added so it can't drift to 5.0 (T-0030) |
| "Cloud-first OpenRouter routing" | Outdated. Since 7 Dec the router tries local Qwen first, but `auto` mode still falls back to the cloud | A **hard** offline switch is still needed (T-0029) |
| Ship LGPL FFmpeg | Today it calls whatever `ffmpeg` is on PATH (here a **GPL** build) and falls back to `libx264` (GPL) | Must change before any paid binary ships (T-0026, T-0033) |
| "30-second atomic autosave" | Already better: every edit is saved atomically (temp file + rename) with a history patch | Nothing to do |
| "Chunked Parakeet to avoid OOM" | Already chunked at quiet points, 24 s or less per chunk (`asr.py`) | Nothing to do |
| Two-tier VFR gate + CFR proxy | A one-tier header check and a CFR proxy exist (`media.ts`); no audio resync, and it uses the deprecated `-vsync` | Upgrade (T-0040) |
| A licence for the code | There's **no LICENSE file** in the repo | User decision (T-0034) |
| MCP server, diff review | Partly started: the intent layer (T-0003) previews checked edits; the CLI is planned (T-0004) | MCP on top of the CLI (T-0047); review queue UI (T-0044) |
| Smart zoom from speech + OCR | The planner already aims zooms at OCR boxes, **through the model** | Add a deterministic, model-free path (T-0046) |

The plan's market facts (competitor prices, payment-rail fees, tax rules, Remotion 5 terms) were not re-researched here. The tax items are explicitly "confirm with a CA" (T-0035).

## Who does what

**Claude (now):**
- T-0030: licence and dependency audit, `THIRD_PARTY_NOTICES.md`, the Remotion pin guard;
- T-0029: Strict Offline Mode, a hard egress guard proven by a test;
- T-0028: `.otio` export.

Claude also reviews everything the agents hand back.

**Codex (complex engineering):**

| Task | Priority |
|---|---|
| T-0026 LGPL-ready FFmpeg and encoder ladder | P1 |
| T-0045 overlay pre-render (ProRes 4444 alpha) for `.otio` | P1, after T-0028 |
| T-0027 secret/PII detection engine | P2 |
| T-0046 model-free smart zoom | P2, after T-0005 |
| T-0047 MCP server + BYOK | P2, after T-0004 |
| T-0048 Polar licensing | Built 23 Dec, switched off: needs your Polar account and price (`docs/product/licence-keys.md`) |
| T-0049 MSIX packaging + model wizard | Built 23 Dec as far as possible without accounts (`docs/product/packaged-qa.md`) |

**Antigravity (volume, research, UI):**

| Task | Priority |
|---|---|
| T-0041 ProtoVinci offer drafts | P0 |
| T-0042 prospect list | P0 |
| T-0040 VFR gate | P1 |
| T-0043 redaction review UI | P2, after T-0027 |
| T-0044 AI-edit review queue | P2, after T-0003 |
| T-0050 alternative ASR engine | P2, blocked on downloads |

The test video (T-0012) and the launch video (T-0024), already in progress, double as the plan's first spec demo and dogfooding.

**Halted until you act:**

| Task | What you do |
|---|---|
| T-0031 | Decide the Remotion licence path for a paid desktop app (read `docs/legal/licensing.md`) |
| T-0032 | Open the Polar.sh, Xflow/Razorpay MoneySaver and Microsoft Store accounts (KYC) |
| T-0033 | Approve downloads (an LGPL FFmpeg build, a Whisper model) |
| T-0034 | Repo visibility and the licence/EULA |
| T-0035 | Talk to a CA about GST, EDF and tax |
| T-0036 | Decide pricing |
| T-0037 | Publish the ProtoVinci offer and send pitches (after T-0041/T-0042) |
| T-0038 | Check an `.otio` import in Premiere/Resolve (after T-0028) |
| T-0039 | Pick 2 startups for spec demos and get UI access |

## Re-ranking

The plan ranks style profiles ("Style DNA") as P3 and rules out work that doesn't pay soon. So Codex's style tasks (T-0015, T-0016, T-0022) moved to **P2**, behind this plan's P0/P1 items. The CLI (T-0004) no longer waits for the style core. Antigravity's style research (T-0014, T-0021) can still run in spare capacity.

Its anti-roadmap matches what we're doing: no live screen recorder, no Tauri rewrite, no Remotion 5.
