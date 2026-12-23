# Agents working on this repo

Since 23 December 2026 **Claude does all the work here**: plans, builds, research, tests, docs and reviews. The user
moved Codex and Antigravity off this repo.

**If you are another agent** and the user opened you in this folder: do what the user asks and nothing more. Don't take
tasks from the board. Commit only your own files, by path, and leave a line for Claude:
`node board/board.mjs note <id> "what I changed" --agent <you>` (or a new card with `new`).

The task board is in `board/` (`node board/board.mjs guide --agent claude`, rules in `board/PROTOCOL.md`, live view with
`node board/board.mjs serve` → http://127.0.0.1:4190). Never edit `board/tasks/*.md` by hand.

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
