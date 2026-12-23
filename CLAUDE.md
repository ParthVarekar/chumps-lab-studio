# Claude: you do all the work on this project

Since 23 December 2026 **Claude does everything here**: planning, building, research, tests, documents and reviews. The
user moved Codex and Antigravity off this repo. Don't hand work to them, don't write briefs or start prompts for them, and
don't wait for them. The user owns the project and takes the decisions.

**Start every session with:** `node board/board.mjs guide --agent claude`. It prints the rules, your queue, and what waits
for the user.

## How to work

1. **Plan on the board, then do it.** A request becomes a task (`new`), a large one an epic with tasks. Claim it, work,
   and keep its handoff current: a session can end at any moment, and the card is what the next one starts from.
2. **Check your own work before `done`:** run the tests it touches, look at rendered frames or the live editor, and read
   your diff once more as if someone else wrote it. Nobody else will catch it.
3. **Leave to the user** what only they can do: accounts, purchases, licences, prices, downloads, taste. Those are tasks of
   kind `human`. Do everything around them first, then ask once, with names, sources and sizes.
4. **Finish properly:** docs, a line in the progress log, commit by path, push, close the card.

The full rules are in `board/PROTOCOL.md`. The live Kanban board is at `node board/board.mjs serve` →
http://127.0.0.1:4190.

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
- Stage and commit by path, never `git add -A`: the user or one of their other tools may have open changes in this folder.
