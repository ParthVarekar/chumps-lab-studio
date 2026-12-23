# Board protocol

The task board in `board/` is how work on this repo is planned, tracked and picked up again. Since 23 December 2026 one
agent does all of it: **Claude**. Codex and Antigravity worked here before; older cards carry their names. Use the board
through `node board/board.mjs …` (or the web board, `node board/board.mjs serve`). Never edit `board/tasks/*.md` by hand.

## Who does what

- **Claude.** Everything: plans, builds, researches, tests, documents and reviews its own work.
- **The user.** Decisions and taste, and what only a person can do: accounts, purchases, licences, prices, downloads,
  publishing. Tasks of kind `human` wait for them.

## The loop

1. **Start of a session:** `node board/board.mjs guide --agent claude`. It prints this protocol and the queue. Anything
   *in progress* comes first: read its handoff (`show <id> --handoff`) and carry on from there.
2. **Take work:** `next --agent claude --claim` takes the highest-priority ready task whose dependencies are done, or
   `claim <id> --agent claude` a chosen one. A request that isn't on the board gets a card first (`new`).
3. **Work, and keep the card current**, because a session can end at any moment:
   - `handoff <id> --agent claude --completed "…" --next "…"` after every step that would be hard to redo;
   - `note <id> "…" --agent claude` for decisions and findings;
   - `block <id> --agent claude --reason "…"` when only the user can move it on. Say exactly what is needed: names,
     sources, sizes, prices.
4. **Check it yourself.** There is no second reviewer. Run the tests the change touches, look at rendered frames or the
   live editor, and read the diff once more as if someone else wrote it.
5. **Finish:** commit by path and push, then `done <id> --agent claude --note "what changed, what was checked, what was not"`.

## Card handoff

Use `show <id>` for the full brief and history, `show <id> --handoff` for the current handoff, or `show <id> --json` for the same card as data. `next` and `guide` surface the current next step. In the web board, open a card and select **Add handoff** or **Edit handoff**. **Copy agent brief** includes the handoff, file claims, dependencies and original brief.

Record what changed under **Completed**, the first concrete action under **Next steps**, checks and results under **Verification**, and unresolved decisions under **Blockers**. Add named references for diffs, docs, test output, project paths, or other task IDs. A reference records its location so the next session can find it. The board only stores the reference text.

```powershell
node board/board.mjs handoff T-0005 --agent claude --completed "Committed the checked planner" --next "Review the QA examples" --verification "43 sidecar tests passed" --ref docs/ai/results.md --label "Test results"
node board/board.mjs show T-0005 --handoff
```

Handoff updates keep fields that you omit. Pass an empty string for a field to clear it, use `--remove-ref <target>` to drop a reference, or pass `--handoff-file <json>` for multiline context. The JSON keys are `completed`, `next`, `verification`, `blockers`, and `references` (an array of `{ "label": "…", "target": "…" }` objects). `new` and `review` accept the same handoff options.

## One folder, not only ours

The user, or another tool they opened, may have changes in this folder too:

- stage and commit by path (never `git add -A`), and check `git status` and `git diff` first;
- never stash, reset, rebase or revert changes you didn't make;
- **board files are small and separate** (one per task), so committing `board/tasks/<id>.md` with your work is fine.

## Project ground rules (always)

- Never read or print `.env`.
- Heavy files go under `D:\ChumpsLabStudio` (C: is nearly full).
- Never touch port 8080.
- Don't reconfigure or restart the user's local Qwen server (llama.cpp on :8081; `D:\llama\qwen4`).
- Never edit the user's own projects: test on `D:\ChumpsLabStudio\projects\_qa-*` copies (or `showcase`).
- No downloads (programs, models, packages) without the user's yes: name the file, the source and the size.
- Before pushing: `cd app && npx tsc --noEmit` and `node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts`, plus
  the tests your brief names.
- **Docs:** `docs/README.md` is the index. Update what you change, and add a progress-log entry in
  `docs/progress/premiere-remake.md`.
