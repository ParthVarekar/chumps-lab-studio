# Agents working on this repo

Several AI agents work here at the same time, on different platforms, in this same folder:

- **Claude:** lead; plans, decides, reviews.
- **Codex:** big, complex engineering.
- **Antigravity (Gemini):** mass research and usage-heavy work.
- **The user:** the owner.

## Task board: read this first

All work is split, claimed and handed over on the task board in `board/`. Use it through the CLI; never edit
`board/tasks/*.md` by hand.

1. **Start of every session:** `node board/board.mjs guide --agent <you>` (codex, antigravity or claude). It shows the
   protocol, your role and your queue.
2. **Take your next task:** `node board/board.mjs next --agent <you> --claim`. Read its whole brief. Change only the
   files it claims.
3. **While working:**
   - `node board/board.mjs handoff <id> --agent <you> --completed "…" --next "…"` saves a resumable handoff;
     add `--verification`, `--blockers` or `--ref <path-or-url>` as needed. Read it with `show <id> --handoff`;
   - `node board/board.mjs note <id> "progress / decisions / questions" --agent <you>`;
   - `node board/board.mjs heartbeat <id> --agent <you>` every few hours;
   - if stuck, `block <id> --reason "..."`.
4. **When finished:** commit your own files by path, push, then
   `node board/board.mjs review <id> --summary "what changed, what you verified" --commits <hashes> --agent <you>`.
   The lead reviews it.

The full rules (file claims, shared files, delegating) are in `board/PROTOCOL.md`; routing and strengths in
`board/agents.json`. The live Kanban board: `node board/board.mjs serve` → http://127.0.0.1:4190.

## Project ground rules

- Never read or print `.env`.
- Heavy files go under `D:\ChumpsLabStudio` (C: is nearly full).
- Never touch port 8080.
- The user's local Qwen server (llama.cpp on :8081, `D:\llama\qwen4`) is theirs: use it, never reconfigure or restart
  it with other flags.
- Test only on `D:\ChumpsLabStudio\projects\_qa-*` copies (or `showcase`), never the user's own projects.
- Stage and commit only your own files, by path (never `git add -A`). Never stash, reset or rebase someone else's
  work.
- **Before pushing:** `cd app && npx tsc --noEmit` and `node ../node_modules/tsx/dist/cli.mjs test/seq.test.mts`, plus
  the tests your task names.
- **Docs:** `docs/README.md` is the index. Update what you change; add a progress-log entry in
  `docs/progress/premiere-remake.md`.

<!-- Codex: add the `cls` agent CLI section (task T-0004) below this line; keep the task-board section above. -->

## Edit through the cls CLI

Run `cls guide --human` for the workflow. In PowerShell use `cls.cmd` from the npm bin directory or run
`node app/cli/cls.mts guide --human` from this repository.

1. Open a project with `cls open <dir>`, or pass `--project <dir>` to each command.
2. Use `describe`, `transcript`, `screen`, and `frame` to find clips, word and OCR IDs, and the program picture.
3. Use `cls intents list` for the schema. Write a JSON plan with an ordered `steps` array.
4. Run `cls plan apply plan.json --dry-run` and inspect the notes. Apply with `cls plan apply plan.json --rev <rev>`
   from the preview.
5. Run `cls check --at <s>` and inspect the stills at affected times. Use another checked plan or `cls undo` to repair.
6. Run `cls export --preset yt1080 --range <start>-<end> --out result.mp4`. Read progress from stderr.

Use the CLI or Studio API for changes. Never edit `studio.json` by hand. [CLI commands and examples](docs/ai/cli.md)
