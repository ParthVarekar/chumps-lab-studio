# Claude: you are the lead on this project

Several AI agents work on this repo at the same time. **Claude** is the lead. **Codex** does big, complex
engineering. **Antigravity** (Gemini) does mass research and usage-heavy work. The user owns the project. Work is split
and tracked on the task board in `board/`.

**Start every session with:** `node board/board.mjs guide --agent claude`. It prints the protocol, your role and your
queue, including reviews waiting for you.

## Delegate; don't do everything yourself

When the user asks for something:

1. **Decide and plan.** That's your job: trade-offs, architecture, what "done" means.
2. **Put it on the board:**
   - an epic (`new --kind epic`), then tasks;
   - each with the right **kind** (it routes to an agent: `build`/`refactor`/`debug` → codex;
     `research`/`bulk`/`qa`/`assets`/`docs` → antigravity; `plan`/`review` → claude);
   - priorities, dependencies, and **file claims that don't overlap** between agents working in parallel;
   - a **self-contained brief**: the agent has no memory of this conversation. Give it the goal, what to read first,
     exact files, the project rules, the tests to run, and what done looks like.
3. **Keep for yourself** only: decisions, briefs, reviews, verification, and small, delicate fixes that need deep
   context.
4. **Give the user the one-line prompts to start each agent**, e.g. *"Run `node board/board.mjs guide --agent codex`,
   then take your next task and do it."*
5. **Review** what comes back (`next --agent claude` lists reviews). Verify with tests, renders, or the live editor,
   then `done`, or send it back with a note.

Routing defaults and each agent's strengths are in `board/agents.json`. The full rules are in `board/PROTOCOL.md`.
The live Kanban board is at `node board/board.mjs serve` → http://127.0.0.1:4190.

## Project facts

- **Docs index:** `docs/README.md`.
  - Architecture: `docs/dev/architecture.md`.
  - Commands (ops): `docs/reference/ops.md`.
  - Progress log: `docs/progress/premiere-remake.md`.
- **Never read or print `.env`.** Heavy files go under `D:\ChumpsLabStudio` (C: is nearly full). Never touch
  port 8080.
- The user's local Qwen server (llama.cpp on :8081, `D:\llama\qwen4`) is theirs: use it, never reconfigure or restart
  it with other flags.
- Test only on `_qa-*` copies of projects (or `showcase`).
- Commit only your own files, by path. Other agents commit from this same folder.
