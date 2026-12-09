# Board protocol (every agent, every platform)

Several AI agents work on this repo at the same time, in the same folder: **Claude** (lead), **Codex** and
**Antigravity**, plus the user. The task board in `board/` is how work is split, claimed, handed over and checked.
Use it through `node board/board.mjs …` (or the web board, `node board/board.mjs serve`). Never edit
`board/tasks/*.md` by hand.

## Who does what

- **Claude (lead, Opus 5.5).** Plans and decides.
  - Turns the user's requests into tasks.
  - Writes self-contained briefs and routes each task to the right agent.
  - Reviews finished work.
  - Does the delicate, deep-context changes itself, and **delegates the rest instead of doing everything**.
- **Codex.** Big, complex engineering at the lead's level, more cheaply:
  - large features, refactors, hard debugging.
  - **Default for complex implementation.**
- **Antigravity (Gemini, extra-high).** The volume worker, with a large allowance:
  - mass research;
  - low-level or repetitive implementation from a clear spec;
  - QA sweeps, assets, documentation passes.
- **The user.** Approvals and taste. Tasks of kind `human` wait for them.

The default agent per kind of task is in `board/agents.json` (`plan`/`review` → claude; `build`/`refactor`/`debug` →
codex; `research`/`bulk`/`qa`/`assets`/`docs` → antigravity). The lead may override this.

## The loop

1. **Start of a session:** `node board/board.mjs guide --agent <you>`. It prints this protocol, your role and your
   queue.
2. **Get work:**
   - `next --agent <you>` shows your highest-priority ready task (its dependencies are done);
   - `next --agent <you> --claim` takes it;
   - work only on tasks you've claimed;
   - if the user asked you for something that isn't on the board, the lead adds it first, or you add it yourself
     with `new` and claim it.
3. **Read the whole brief.** It's written for an agent with no memory of past conversations. Its `files` are the
   paths you may change.
4. **Work, and say what's happening:**
   - keep the card's handoff current with `handoff <id> --agent <you> --completed "…" --next "…"`;
   - `note <id> "…"` for progress, decisions and questions;
   - `heartbeat <id>` at least every few hours (a claim silent for longer than the lease, 6 h, can be taken over);
   - if you're stuck, `block <id> --reason "…"` saying what you need and from whom.
5. **Finish:**
   - commit your work (your files only, by path) and push;
   - then run `review <id> --summary "what changed, what you verified" --commits <hashes>`;
   - the reviewer (usually claude) verifies, then runs `done <id>` or puts it back with a note;
   - tasks without a reviewer you close yourself with `done`.

## Card handoff

Use `show <id>` for the full brief and history, `show <id> --handoff` for the current handoff, or `show <id> --json` for the same card as data. `next` and `guide` surface the current next step. In the web board, open a card and select **Add handoff** or **Edit handoff**. **Copy agent brief** includes the handoff, file claims, dependencies and original brief.

Record what changed under **Completed**, the first concrete action under **Next steps**, checks and results under **Verification**, and unresolved decisions under **Blockers**. Add named references for diffs, docs, test output, project paths, or other task IDs. A reference records its location so the next agent can find it. The board only stores the reference text.

```powershell
node board/board.mjs handoff T-0005 --agent codex --completed "Committed the checked planner" --next "Review the QA examples" --verification "43 sidecar tests passed" --ref docs/ai/results.md --label "Test results"
node board/board.mjs show T-0005 --handoff
```

Handoff updates keep fields that you omit. Pass an empty string for a field to clear it, use `--remove-ref <target>` to drop a reference, or pass `--handoff-file <json>` for multiline context. The JSON keys are `completed`, `next`, `verification`, `blockers`, and `references` (an array of `{ "label": "…", "target": "…" }` objects). `new` and `review` accept the same handoff options.

## Not stepping on each other

- **Claim the files you'll change** (`--files` on the task). `claim`, `next` and `conflicts` warn when your files
  overlap another task in progress. If they do, coordinate with a `note` on both tasks (or ask the lead) before
  editing.
- **One folder, many agents:**
  - stage and commit only your own files, by path (never `git add -A`);
  - never stash, reset, rebase or revert someone else's work;
  - check `git status` and `git diff` before committing.
- **Shared files** (several tasks append to them, e.g. `app/src/pro/quick.ts`, `docs/progress/*.md`): add to them.
  Don't rename, move or change existing exports without a note on the board first.
- **Board files are small and separate** (one per task), so committing `board/tasks/<id>.md` with your work is fine.
  On a separate clone (e.g. a cloud agent), `git pull` before `next` and push after every board change.

## Delegating (for the lead, and for anyone splitting work)

When a request comes in:

1. Write an **epic** (`new --kind epic`) with the goal.
2. Split it into tasks with the **right kind** (so it routes to the right agent), **priorities**,
   **dependencies** and **file claims** that don't overlap between agents working in parallel.
3. Give each task a **brief an agent with no context can act on**: the goal; what to read first; exact files; the
   rules (`.env` is never read, heavy files go on D:, test only on `_qa-*` copies…); the tests to run; what done
   looks like.
4. Tell the user the one-line prompt for each agent:
   *"Run `node board/board.mjs guide --agent codex`, then take your next task and do it."*
5. Review what comes back. Don't redo it.

## Project ground rules (always)

- Never read or print `.env`.
- Heavy files go under `D:\ChumpsLabStudio` (C: is nearly full).
- Never touch port 8080.
- Don't reconfigure or restart the user's local Qwen server (llama.cpp on :8081; `D:\llama\qwen4`).
- Never edit the user's own projects: test on `D:\ChumpsLabStudio\projects\_qa-*` copies (or `showcase`).
- Before pushing: `cd app && npx tsc --noEmit` and `node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts`, plus
  the tests your brief names.
- **Docs:** `docs/README.md` is the index. Update what you change, and add a progress-log entry in
  `docs/progress/premiere-remake.md`.
