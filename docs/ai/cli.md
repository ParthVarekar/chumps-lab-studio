# Edit a project with cls

Run `node app/cli/cls.mts` from the repository, or use the `cls` npm bin from the installed Studio workspace.
`cls guide --human` prints the workflow. Commands return one JSON document on stdout by default, and failures
return an error and hint with a nonzero exit code. Use `--human` for formatted output. Every command has
`--help` and an example.

In PowerShell, `cls` is also the alias for Clear-Host. Use `cls.cmd` from the npm bin directory or the direct
`node app/cli/cls.mts` command.

When Studio listens on `CLS_WEB_PORT` (4173 by default), cls uses the local HTTP API. Applied edits appear in open
editors through the existing project events. When the port has no listener, the same commands use the project
files under `CLS_STUDIO_ROOT` and the same ops, intent compiler, and renderer. The client reports the mode.

## Workflow

1. Run `cls projects`, then `cls open <dir>`. The active CLI project is stored under the Studio cache. Use
   `--project <dir>` per command when switching between projects. `CLS_PROJECT` also selects a project.
2. Inspect the timeline with `cls describe --at 12 --window 4 --track V1`, and find IDs with
   `cls transcript --from 10 --to 16` and `cls screen --at 12`. Use `cls frame --at 12 --out frame.jpg` to inspect
   the actual program picture. OCR candidates can span a scene change, so use the frame to verify the visible target.
3. Use `cls intents list` for a machine-readable plan schema. A four-step plan can look like this.

   ```json
   {
     "steps": [
       {"intent": "cut", "track": "V1", "at": 1},
       {"intent": "zoom_on", "target": "o27", "from": 12, "duration": 1},
       {"intent": "title", "text": "Three Loops", "at": 0.5, "duration": 1.5},
       {"intent": "captions", "from": 0, "until": 6}
     ]
   }
   ```

   Replace the sample OCR ID with one returned by `screen`. For one edit use
   `cls intent marker --at 12 --name Review --dry-run`.
4. Run `cls plan apply plan.json --dry-run`. Review the ordered summary, ops and checks. Use
   `cls plan apply plan.json --rev <rev>` with the preview's revision to commit the batch. For generated elements,
   you can apply the returned checked ops through `cls ops apply` to preserve the previewed graphic.
5. Run `cls check --at 1 --at 12` to see diagnostics and program frames. Review the frames at the changed times.
   Apply a correction if needed, or run `cls undo`. `cls history` shows recent actions, newest first (`--limit`, default 20), and `cls redo` reapplies an undo.
6. Run `cls export --preset yt1080 --range 0-2 --encoder auto --out result.mp4`. Progress goes to stderr.
   Use `--range in-out` to export the sequence's marked range. For a live Studio export, the CLI starts a job
   and polls its status. The job ID appears on stderr and in the completed JSON result.

## Other entry points

| Command | Result |
|---|---|
| `cls new Demo --preset yt1080 --media footage.mp4` | Creates a project and imports an optional file into its bin. Sizes: `yt1080`, `yt720`, `yt2160`, `shorts`, `portrait`, `square`. |
| `cls review`, then `cls review --take-back <id>,<id>` | The last edit piece by piece, and that edit without some of the pieces ([guide](../guide/review.md)). `--lock <id>` protects a piece, `--keep-audio` leaves the audio tracks alone. |
| `cls style list`, `describe`, `refine`, `set`, `restyle` | The [style](../guide/styles.md) of a project. `describe` and `refine` only propose; add `--yes`. |
| `cls mcp` | Stays open and answers an agent over the Model Context Protocol ([setup](mcp.md)). |
| `cls ops list` and `cls ops schema razor` | Lists raw commands and returns the schema for one command. |
| `cls ops apply edits.json --dry-run --note "Preview cut"` | Previews a raw op array or an object with an `ops` array. Use `-` as the file to read from stdin. |
| `cls ai "Add a title at 12 seconds" --model local` | Runs the built-in assistant. It previews by default. Add `--yes` to apply its checked ops. `--model cloud` requires a configured cloud route. |
| `cls check --at 12 --out-dir checks` | Reports missing media, picture gaps and off-frame graphics. Overlapping zooms are listed as `level: "info"` with the `owner`, the zoom that takes the camera for the overlap: it's a supported hand-off, not an error. It can also save a program still. |

The server and standalone CLI share a project lock, version checks, and undoable history. A lock left by a process
that died mid-save (or one older than 30 s) is taken over automatically, with a warning on stderr. New history entries
work across both modes. Older records remain visible in `history`. An older entry without an inverse patch marks
the start of the available undo range. Edit only through cls or the Studio editor.
