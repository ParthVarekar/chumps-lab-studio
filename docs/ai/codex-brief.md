# Codex brief: a solid AI editing system, operable by weak local models, plus an agent CLI

You are joining **Chumps Lab Studio**, a local-first video editor for screen-recording tutorials. It works like Adobe
Premiere (panels, tools, keys, a track timeline) and has AI built in: an assistant that edits on request, an element
designer that draws animated graphics, and an auto-edit pipeline that turns a raw recording into a first cut.

Your job has three parts:

1. **Finish the local-model work in progress** (section 4): make every AI feature run well on **Qwen4-35B-A3B**, the
   user's local model.
2. **Make the AI system solid** (section 3): a clear *understand → plan → act → check → repair* loop, built so that
   even a weak model gets correct edits.
3. **Build a CLI that any AI agent can operate** (section 5), so the studio can be plugged into any model or
   subscription (Codex, Claude Code, Gemini CLI, a local model) and asked to edit a video.

Read this whole brief before changing anything. Work in the phases of section 6, commit and push after each finished
step, and keep the progress log current.

---

## 0. Orientation (read these first, in order)

1. `docs/README.md`: the documentation index.
2. `docs/dev/architecture.md`: what runs where, the data model, how an edit flows, how a frame is drawn.
3. `docs/reference/project-format.md` (`studio.json`) and `docs/reference/ops.md`: every command (op). Both are
   generated from the code.
4. `docs/dev/server-api.md`, `docs/dev/operations.md` (env vars, CPU/GPU, files) and `docs/dev/testing.md`.
5. The AI code:
   - `app/server/llm.ts`: the model router;
   - `app/server/assistant2.ts`: the assistant;
   - `app/server/elements.ts`: the element designer;
   - `sidecar/src/cls_sidecar/`: `gateway.py`, `planner.py`, `compiler.py`, `qa.py` and `prototype.py`, which make up
     the auto-edit pipeline.
6. `app/src/pro/quick.ts`: deterministic placement of Quick Effects (zoom, highlight, spotlight, labels…). This is
   the "how" layer you will reuse.
7. `docs/progress/premiere-remake.md`: what was built and verified, newest at the bottom.

**Repository map:**
- `app/`: the editor. React UI in `src/pro/`; Node server in `server/`; the command layer in `shared/seqops.ts`;
  tests in `test/`.
- `engine/`: Remotion renderer (`src/seq/render.tsx`), motion components, the export pipeline (`scripts/lib/`).
- `sidecar/`: Python (ASR, OCR, planner, compiler, QA, TTS).

**The one rule of the architecture:** every change to a project is a list of typed **ops**, validated and applied by
`applySeqOps(project, ops, author)`. The UI, the AI and scripts all use it. Each batch is one undo step, saved as a
JSON patch in `history2/`. Keep it that way: the CLI and every AI path must go through ops.

**Running things (Windows, Git Bash):**
- Studio server: `cd app && node ../node_modules/tsx/dist/cli.mjs server/main.ts` (port 4173).
  - Rebuild the UI with `npx vite build`.
  - Restart the server after changing `app/server` or `app/shared` (stop the node process on 4173, start it again).
- Run any `.mts`/`.ts` script with `node ../node_modules/tsx/dist/cli.mjs <file>` from `app/` or `engine/`.
- Python: the sidecar environment is `D:\ChumpsLabStudio\envs\sidecar` (linked as `sidecar\.venv`). `pytest` isn't
  installed there; ask the user before installing anything. Plain test functions can be called directly:
  `PYTHONPATH="src;tests" D:/ChumpsLabStudio/envs/sidecar/Scripts/python.exe -c "import test_x; test_x.test_y()"`.
- The model server: see section 4.

## 0.5 Another agent is working in this folder: read `docs/workboard.md`

**Antigravity** is researching and building new **Quick Effects and combos** (brief: `docs/effects/antigravity-brief.md`).
Combos are effects such as zoom + whoosh and typing + key clicks + a camera push.

- It owns `app/src/pro/combos.ts` (new: combos as declarative recipes), new `engine/src/components/*` files,
  `quickIcons.tsx`, the Quick Effects groups in `Library.tsx`, `app/src/ui/tiles.ts`, and the sound library.
- **`app/src/pro/quick.ts` is shared.** You may reuse its builders and add exports. Don't rename, move or change
  existing ones; Antigravity's combos call them. If your intent layer needs the builders outside the UI code, add
  wrappers that import from `quick.ts` instead of moving code, or write a request on the workboard first.
- Antigravity's combos are plain data, so your intent layer can offer them to the AI as intents (for example
  `combo {id, anchor}`). Plan for that.
- Keep your row on the workboard current, and stage only your own files.

## 1. Ground rules

- **Never open, print or log `.env`** (it holds the OpenRouter key).
- The cloud free tier is about 50 requests a day (resets 05:30 IST), so use the local Qwen for development and
  benchmarks. Never loop cloud calls.
- **The local model server belongs to the user.** It lives in `D:\llama\qwen4` (llama.cpp, port **8081**, control
  panel on 8082), with settings they tuned in `D:\llama\qwen4\config\config.json`.
  - Never edit its config or scripts. Never restart it with different flags.
  - If it's down, the editor starts it with `D:\llama\qwen4\scripts\start.ps1` and **no arguments**. Do the same, or
    ask the user to run their `startup.bat`.
  - Its README (`D:\llama\qwen4\docs\README.md`) documents the model, the flags and the measured speeds.
- **GPU:** an RTX 5050 with 8 GB. Qwen holds about 6.8 GB.
  - Never start another local model (Bonsai on 8089, Ollama) while Qwen is up.
  - Exports and the browser preview also use the GPU; check an export still works while Qwen is loaded.
- **Port 8080** belongs to other Windows software. Never touch it.
- **Storage:** C: is nearly full. Put test media, renders, caches and logs under `D:\ChumpsLabStudio`.
- **Projects:** never edit the user's own projects (`qwen` and anything not named `_qa-*`, `showcase` or `demo*`).
  Copy one to `D:\ChumpsLabStudio\projects\_qa-<name>` and test on the copy.
- **A shared working tree:** other agents (Claude, Antigravity) commit to `main` from this same folder.
  - Before each commit run `git status` and `git diff`, and stage only your own files, by path. Never `git add -A`.
  - Never stash, reset or rebase other people's work.
  - Check `git log -3 -- <file>` before editing a file someone touched in the last hour.
- **Commits:** small, one logical change each, clear message, pushed to `main`.
  - Use the repository's configured git identity.
  - Don't put personal details (names, emails) in files.
- **Before pushing:**
  - `npx tsc --noEmit` (app);
  - `test/seq.test.mts`;
  - the AI benchmark for AI changes (section 6);
  - `test/effects-render.mts` with a filter if you touch the renderer;
  - `test/playback.mts` if you touch the monitors;
  - `test/e2e-pro.mts` for UI changes.
- **Docs:** after changing a schema, op, effect, component or command, regenerate the references with
  `cd app && node ../node_modules/tsx/dist/cli.mjs scripts/gen-docs.mts`. Document new behaviour in `docs/`.

## 2. How the AI edits today (analysis)

### The model router: `app/server/llm.ts` (Node) and `sidecar/src/cls_sidecar/gateway.py` (Python)

- All Node AI calls go through `chatJson(messages, options)`.
- `CLS_AI=auto` (the default) tries **local Qwen first**, then the OpenRouter free tier. `qwen` means local only;
  `cloud` means cloud first, then local.
- For Qwen it sends:
  - a **strict JSON schema** (`strictSchema`), which llama.cpp turns into a grammar so field names and enum values
    can't drift (pass schemas through `grammarSchema()`: llama.cpp rejects zod's `items: false`);
  - a per-request **reasoning effort** (`localEffort`: off, low, high);
  - images, unchanged.
- `gateway.py` has the same local-first routing for the planner (`to_local_params` translates OpenRouter fields).

### Flow A: the auto-edit pipeline (sidecar, `prototype.py`)

1. **Perceive:** word-level transcript (Parakeet ASR, `words.json`), on-screen text with ids and boxes (RapidOCR),
   footage motion.
2. **Plan, part 1:** `plan_beats` makes a beat sheet (per beat: first word, intent, pacing, tone) as a forced tool
   call.
3. **Plan, part 2:** `plan_visuals` makes a visual plan. Each visual names a *device* (zoom_hold, ui_label, title,
   kinetic_caption, word_illustration, stat_chart, terminal, code, meme, mood…) and points at **ids, not
   coordinates**: `anchor_word` (a word index) and `ocr_target` (an on-screen text id like `o70`).
4. **Compile (deterministic):** `compiler.py` (~960 lines) resolves ids into placed layers, camera moves and timing.
   It retargets a target that isn't on screen at that moment, converts what can't be placed, and drops the
   impossible, recording why.
5. **Self-check pacing:** beats short of their pacing target get a `plan_topup` request, then a recompile.
6. **Merge:** `preserve_user_edits` keeps locked and hand-made items on a re-plan.
7. **Render**, then **QA:** `qa.geometry` (overlaps, pacing) and `qa.vl_review` (a vision model reviews contact
   sheets of rendered frames).
   **The QA findings are only reported** (`prototype_report.md`); nothing fixes them.
8. The output is the **old v1 document** (`edd.json`), migrated into v2 (`studio.json`) by
   `engine/src/seq/migrate.ts`. The editor's re-plan button (`POST /api/v2/replan`) runs this pipeline.

### Flow B: the assistant (`app/server/assistant2.ts`, `POST /api/v2/assistant`)

- One shot: a request goes in, JSON `{reply, ops}` comes out. The prompt is:
  - a prose guide (~1,500 tokens) listing about 20 ops and the effect catalogue;
  - a text description of the whole project;
  - the playhead, selection, nearby transcript and request;
  - optionally the current frame.
- Ops are zod-validated and dry-run. Local answers get **one repair round** with the exact errors. The UI previews
  the ops, and the user applies or discards them.
- A `design_element` pseudo-op calls the element designer.

### Flow C: the element designer (`app/server/elements.ts`)

Generate a spec (a small declarative animation format, `engine/src/element/spec.ts`), then **verify** it:

- schema;
- formulas evaluated at several times;
- render checks: it draws something, it moves, the shapes stay inside the box.

Up to 3 attempts, each repair fed the exact failures. This is the best-built loop in the system; copy its shape.

### Flow D: Quick Effects (no AI, `app/src/pro/quick.ts`)

- Deterministic builders turn "zoom on this box", "highlight this region" or "title at this time" into correct ops.
- They also decide which track each effect goes on: stage effects under the zoom, screen effects above it.
- That's exactly the "how" layer an AI should call instead of computing coordinates itself.

### Strengths to keep

- One command layer with validation, dry-run and undo.
- Ids instead of numbers in the planner.
- A deterministic compiler.
- The designer's verify-and-repair loop.
- Grammar-constrained output on the local model.

### Weaknesses, especially for weak models

| # | Weakness | Effect with a weak model |
|---|---|---|
| W1 | The assistant has no **plan** step | A multi-step request ("make the intro punchier") goes straight to ops: partial or random edits |
| W2 | No **check against intent or outcome**: the dry run only proves the ops are valid | Nothing notices "zoomed on the wrong thing", "title covers the code" or "did only half of what was asked" |
| W3 | The assistant makes the model **compute numbers**: zoom regions `[x,y,w,h]`, keyframe times, positions in px | Weak models are bad at arithmetic and geometry; the planner avoids this with ids, the assistant doesn't |
| W4 | **One big prompt**: the whole op guide plus the whole project, every time | The model gets lost; most of it is irrelevant to the request |
| W5 | **Two worlds**: the pipeline writes v1, the assistant writes v2 ops | Re-planning goes through a migration; improvements must be made twice |
| W6 | **QA findings are never fed back** | Known problems ship |
| W7 | **Model differences are scattered** (response_format support, grammars, reasoning, vision, context size) | Each feature special-cases models differently |
| W8 | **No interface for outside agents**: only the HTTP API and `app/test/ask.mts` | Another AI can't drive the studio without reverse-engineering it |

## 3. Target design: a loop that works with the weakest model

**Principle: the model decides *what* and *why*, code decides *how*.** A weak model should only ever:

- pick from **enumerated choices** (ids of words, on-screen text, clips and tracks; names of intents and effects);
- fill **short, typed fields** (a title's text, a duration in seconds);
- answer **small, single-purpose questions**.

Geometry, timing, track placement and validation belong to code.

### 3.1 The intent layer (new)

A small vocabulary of high-level, id-based **intents**, each compiled deterministically into ops (reuse `quick.ts`
builders and the compiler's resolution logic; port to TypeScript what you need, or call it). For example:

- `zoom_on {target: ocr_id | clip_id | region, from: word_index | seconds, until?: word_index | seconds}`
- `highlight {target, style: box|circle|underline}`, `spotlight {target}`, `label {target, text}`, `blur {target}`
- `title {text, at}`, `lower_third {title, subtitle, at}`
- `cut {at}`, `remove {from, to, ripple}`, `remove_silences {min_gap}`, `speed {clip_id, factor}`
- `transition {at_cut | clip_id, type}`, `captions {from, to, style}`, `duck_music {under: track}`,
  `element {brief, at}` (the designer)

Each intent:

- validates its arguments against the project (ids exist, times are in range, the target is on screen at that time:
  use the OCR timeline);
- returns ops plus notes (what it chose and why).

The **context the model sees** becomes a list of candidates with ids, not raw data. For example:

- on-screen text near the playhead: `o70 "HelloWorld.cpp" (top-left)`;
- words: `w812 "loops"`;
- clips: `c3 V1 footage 0–144 s`.

Expose the intents through the same `/api/v2/ops` path. Either add an op type that expands server-side, or keep them
as a separate `/api/v2/intents` route that returns ops. Raw ops remain available for strong models.

### 3.2 The loop

1. **Understand:** classify the request (single action / multi-step / question / impossible) and pick the relevant
   intents. This is a small schema: an enum of intents. A weak model handles this well.
2. **Plan:** a short ordered list of steps, each an intent with arguments chosen from the candidates (strict schema).
   Show the plan to the user for big requests.
3. **Act:** compile each step to ops, then validate and dry-run. Stop on a hard error and repair that step only.
4. **Check:**
   - deterministic checks on the result: nothing on locked tracks, no overlaps of callouts with the target, nothing
     outside the frame, no new gaps in the sequence, durations in range, titles readable (duration ≥ words / 3 s);
   - optionally a **vision check**: render stills at the changed times (`renderStill`, see
     `app/test/effects-render.mts`) and ask a yes/no rubric question per change ("is the zoomed area showing the
     code?"). Qwen has vision, but its encoder runs on the CPU (~4 s at 640–768 px), so keep it to 1–3 frames.
5. **Repair:** bounded (at most 2 rounds), feeding back only the failed checks.
6. **Present:** the preview, a plain summary of what changed, and what was checked.

Every stage is a separate, small, strictly-typed call:

- `strictSchema` + low or off reasoning on Qwen;
- tool calls or `response_format` on cloud models.

Put each stage's fixed instructions in the system message, the stable project context in its own message, and the
per-request part last. Section 4 explains why.

### 3.3 Model profiles

Add a profile per model or provider:

- supports grammar or json_schema; supports tools; has vision (and its cost per frame);
- context size; reasoning effort levels;
- speed (prefill and decode tok/s);
- a **strength tier** (weak / medium / strong).

The loop reads the profile:

- weak models get more decomposition, fewer candidates per step, strict schemas and the intent layer only;
- strong models may also use raw ops.

### 3.4 One world

Move the auto-edit pipeline onto v2:

- the planner's visual plan becomes **intents**, compiled to v2 ops on a fresh or existing sequence;
- QA findings feed a repair pass (W5, W6).

Keep `preserve_user_edits` semantics: never overwrite locked or hand-made clips. This phase is larger; do it after the
CLI.

## 4. Handover: the local Qwen work (state as of commit `22a7afb`)

**The model:**
- Qwen4-35B-A3B, Unsloth UD-IQ2_S: a mixture of experts with 3B active, plus vision.
- Served by llama.cpp b12994 at `http://127.0.0.1:8081/v1`, model id `qwen4-35b-a3b`.
- The user's config runs a **128K context**, an expert cache of 2,400 MiB, reasoning auto (per-request
  `reasoning_effort`), about 27–31 tok/s decode, 200–240 tok/s prefill, using about 6.8 GB VRAM.

**Done:**

- **`llm.ts`:**
  - Qwen provider (`qwenJson`). `ensureQwen()` starts the user's server if it's down (no overrides) and waits.
  - `CLS_AI` routing; `strictSchema` and `localEffort` options; `grammarSchema()`.
  - `warmLocal()` pre-reads a prompt (1 token) only when Qwen is already up.
  - Qwen's sampling: `top_p` 0.8/0.95, `top_k` 20. `presence_penalty` is set to 0, because penalising repeats
    hurts JSON.
- **`assistant2.ts`:**
  - strict grammar of `{reply, ops: (SeqOp | design_element)[]}`;
  - the frame is attached only when the request is visual (a regex), at 768 px;
  - one repair round for local answers;
  - guide fixes (one-sided transitions; do clear requests and mention side effects instead of refusing);
  - **cache-friendly message layout** (see below) and `warmAssistant()` after every edit (hooked in
    `routes2.ts`, `commit` and `step`).
- **`elements.ts`:** strict `ElementSpec` grammar and per-attempt effort `off,low,low`. **Not benchmarked yet.**
- **`gateway.py`:** local-first routing for the planner, plus tests (`sidecar/tests/test_local_qwen.py`;
  `conftest.py` pins the cloud route so the mocked gateway tests stay deterministic).
- **`app/test/ai-bench.mts`:** the benchmark. It runs the real assistant (10 cases on `showcase`, dry-run only) and
  the real designer (5 briefs). Flags: `--only`, `--cases`, `--assistant-effort`, `--assistant-strict`, `--frame`,
  `--frame-w`, `--element-effort`, `--element-strict`, `--ai qwen` (the default; never touches the cloud).

**Measured (assistant, `ai-bench --only assistant`):**

| Version | Pass | Median latency |
|---|---|---|
| First (one big user message, frame always) | 9/10 | 16.2 s |
| Guide and project in the system message | 9/10 | 4.7 s |
| Guide / project / request as separate messages + prompt fixes | **10/10** | **4.3 s** |

The first request of a session takes about 20 s while it builds the cache.

**What was learned (keep these in mind):**

1. **Prompt caching on a hybrid model:**
   - Qwen4 mixes linear attention with full attention, so llama.cpp can resume only from saved states, which it
     creates at **message boundaries** (and near the end of each prompt). It can't resume from an arbitrary shared
     prefix.
   - So put fixed instructions in the system message and the stable project in its own message (followed by a short
     assistant acknowledgement), and anything that changes per request **last**.
   - One changing character early in a message (the playhead used to be on the description's first line) costs a
     full re-read: about 3,000 tokens, about 13 s.
2. **Vision runs on the CPU** (`--no-mmproj-offload`, to save VRAM):
   - per frame: 3.2 s at 480 px, 3.9 s at 640 px, 9 s at 960 px, 19 s at 1280 px;
   - only 960 px read small window titles exactly;
   - the same image sent again is cached (about 0.3 s).
   Send frames only when needed, and reuse the same frame.
3. **Without a schema, Qwen invents field names** (`time`/`label` instead of `at`/`name`). Always use
   `strictSchema` for structured output.
4. **The element designer:**
   - with reasoning off, Qwen writes C-style ternaries (`i==0?a:b`) and quoted strings inside formulas, which the
     expression language doesn't allow (it has `if(c,a,b)`), even though the guide says so;
   - attempts take about 20–50 s (a 3–4K-token prompt; 600–1,100 output tokens at about 35–40 tok/s);
   - whitespace is not the problem (about 1% of the output).
5. **Reasoning effort:** `off` is fast and fine for the assistant with a grammar. `low` adds 5–15 s and helped
   rule-following.

**Left to do (phase 1):**

1. **Element designer:**
   - run `ai-bench --only elements`;
   - compare `--element-effort off,low,low` with `low,low,low` and `--element-strict 0|1`;
   - fix the ternary/string problem: a deterministic rewrite of `a?b:c` → `if(a,b,c)` before `verify()`, a regex
     `pattern` on formula strings in the grammar, or both;
   - apply the cache layout (stable system guide and examples; the brief last);
   - aim for at least 4/5 valid on the first or second attempt, and a median under 40 s.
2. **Planner:** run the auto-edit on a copy of `showcase`. Copy the folder to `projects\_qa-plan`, then run
   `cd sidecar && D:/ChumpsLabStudio/envs/sidecar/Scripts/python.exe -m cls_sidecar.prototype D:\ChumpsLabStudio\projects\_qa-plan --replan --no-vl`
   with `PYTHONPATH=src`.
   - Check the forced tool calls work on Qwen and the plan is sensible.
   - Record time and quality. Tune effort and context. The 128K context fits whole transcripts.
3. **The studio server is still running the pre-Qwen code.** Restart it, then try the AI Assistant panel in the
   browser on a copy. It should say it was answered by "Qwen4-35B-A3B (local)".
4. **VRAM:** with Qwen loaded, run an export (`test/export-verify.mts` or a short export through the API).
   - If GPU rendering fails or slows, make `engine/scripts/lib/hw.ts` pick software GL when free VRAM is below
     about 1.5 GB, and say so on the Export screen.
5. **Docs:**
   - `docs/dev/operations.md`: `CLS_AI`, `CLS_QWEN_URL`, `CLS_QWEN_START`, `CLS_QWEN_START_ARGS`, `CLS_QWEN_MODEL`
     and the assistant/element tuning variables;
   - the AI section of `docs/dev/architecture.md`;
   - `docs/dev/testing.md` (`ai-bench`);
   - a new `docs/ai/` page: "Running on a local model";
   - the progress log.

## 5. The agent CLI (`cls`)

**Why:** coding agents (Codex, Claude Code, Gemini CLI, local agents) are best at running commands and reading
their output. A CLI turns the studio into a tool any model or subscription can drive, and it gives scripts and tests
a stable surface. Every action still goes through ops, so everything stays validated, previewable and undoable.

**Design:**

- **Entry:** `app/cli/` (TypeScript, run with tsx), exposed as `node app/cli/cls.mts …` and as an npm bin `cls`.
- **Two modes, the same commands:**
  - when the studio server is running, it talks to the HTTP API, so the open editor updates live;
  - otherwise it works directly on the project folder through the same `loadStudio` / `applySeqOps` / `saveStudio`
    code, writing `history2` patches. Use a lock file so the two modes never write at once.
- **Output:**
  - JSON by default (`{"ok": true, ...}`), with `--human` for people;
  - errors are `{"ok": false, "error", "hint"}` with a non-zero exit code;
  - every command has `--help` with examples.
- **Commands** (refine as needed):
  - `cls projects` / `cls new <name> --preset yt1080 [--media file]` / `cls open <dir>`
  - `cls describe [--at s] [--window s] [--track V1]`: a compact project summary with ids.
  - `cls transcript [--from s --to s]` (words with ids) / `cls screen --at s` (on-screen text with ids and boxes, from
    OCR) / `cls frame --at s [--out f.jpg]` (a still through the real renderer, for agents with vision).
  - `cls ops list` / `cls ops schema [op]` / `cls ops apply <file|->` with `--dry-run`, `--note`.
  - `cls intents list` / `cls intent <name> --arg value…` / `cls plan apply <plan.json>`: the intent layer of 3.1.
  - `cls undo` / `cls redo` / `cls history`
  - `cls check [--at s…]`: deterministic QA plus optional frame review.
  - `cls export [--preset yt1080] [--range in-out] [--encoder auto] [--out file]` (progress on stderr).
  - `cls ai "<request>" [--model local|cloud] [--yes]`: run the built-in loop of 3.2 with the configured model.
    Shows the plan and the preview summary; `--yes` applies.
  - `cls guide`: prints the agent workflow (below), so any agent can learn the tool from the tool itself.
- **The agent workflow** (put it in `cls guide`, in `AGENTS.md` at the repo root and in `docs/ai/cli.md`):
  1. `describe` (and `transcript` / `screen` / `frame` as needed);
  2. write a plan of intents;
  3. `apply --dry-run`;
  4. `apply`;
  5. `check` (and `frame` at the changed times);
  6. fix;
  7. `export`.
  Never edit `studio.json` by hand.
- **Optional, after the CLI works:** a small MCP server exposing the same commands as tools, so chat apps with MCP
  can use it.
- **Tests:** `app/test/cli.test.mts` runs every command on a copy of `showcase` in both modes. An "agent task" test
  performs a scripted edit through the CLI only (cut, zoom on a word's on-screen text, title, captions, export
  2 s) and checks the result.

## 6. Phases and definition of done

1. **Phase 1, finish Qwen** (section 4).
   Done when: assistant 10/10 at a median under 6 s; designer at least 4/5; the planner runs end to end on Qwen; the
   live editor answers through Qwen; an export works with Qwen loaded; docs are updated.
2. **Phase 2, intent layer and loop** (3.1–3.3).
   Done when:
   - the assistant uses understand → plan → act → check → repair;
   - the benchmark has at least 20 cases, including multi-step ("make the intro punchier", "remove the silences and
     add captions") and visual ("zoom on the code he's talking about") ones;
   - on Qwen with effort off or low: at least 90% pass and none of the passes break a deterministic check;
   - results are in `docs/ai/results.md`.
3. **Phase 3, the CLI** (section 5).
   Done when every command works in both modes, `cli.test.mts` passes, and the scripted agent task passes. Then hand
   the CLI to a fresh agent with only `cls guide`: it can edit a video end to end.
4. **Phase 4, one world** (3.4): the auto-edit on v2 intents, with the QA repair pass.

**After each phase:**
- `npx tsc --noEmit`, `seq.test.mts`, `ai-bench.mts`, and the other relevant tests from section 1;
- regenerate `docs/reference/` if needed;
- add a progress-log entry;
- commit your files only, and push.

Write `docs/ai/report.md` at the end: what changed, the numbers before and after, and what's left.
