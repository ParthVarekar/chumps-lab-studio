# Server API

The Node server (`app/server/main.ts`, v2 routes in `app/server/routes2.ts`) listens on **http://localhost:4173**
(`CLS_WEB_PORT`). Bodies and answers are JSON. `dir` is a project folder (absolute path, e.g.
`D:\ChumpsLabStudio\projects\showcase`). The server only binds to localhost.

## v2: the Premiere-style editor (`studio.json`)

| Method and path | Body / query | What it does |
|---|---|---|
| `GET /api/v2/cli` | | The CLI protocol version and the folder of the projects. |
| `GET /api/v2/projects` | | Every project with an edit: name, folder, when it was changed, how long it is. |
| `POST /api/v2/reveal` | `{ file, how? }` | Opens the folder of a project's file in Windows with the file marked, or plays it (`how: "play"`, media only). |
| `POST /api/v2/open` | `{ dir, reload? }` | Loads `studio.json` and migrates `edd.json` on first open. Returns the project, transcript, session `rev` and disk `version`. `reload` re-reads from disk. |
| `POST /api/v2/ops` | `{ dir, ops, note?, author?, dryRun?, expectedRev? }` | Applies a batch of [ops](../reference/ops.md) as one undo step. Returns a note per op. `dryRun` validates without saving. Pass `expectedRev` to apply the whole batch atomically to the previewed revision. |
| `POST /api/v2/undo`, `POST /api/v2/redo` | `{ dir, expectedRev? }` | Walks the reversible `history2/` entries. |
| `POST /api/v2/review` | `{ dir, ops? }` | What an edit changed, piece by piece: the last saved one, or a proposal (`ops`). Returns `before`, `after`, `rev`, and `list` with an `id`, `kind`, `at`, `end`, `title` and `detail` per change; `whole` says why an edit cannot be taken apart. |
| `POST /api/v2/review/apply` | `{ dir, expectedRev, ops?, reject?, lock?, only?, keepAudio?, note? }` | Saves the edit without the changes in `reject`, as one undo step (a saved edit is replaced). `lock` protects changes from the AI, `only` keeps what was done to these clips, `keepAudio` leaves the audio tracks alone. |
| `POST /api/v2/history` | `{ dir, limit? }` | Returns recent history summaries and available undo and redo counts. |
| `POST /api/v2/frame` | `{ dir, time, width? }` | Renders a program still, returning a JPEG data URI and the session `rev`. |
| `GET /api/v2/offline` | `?dir` | Items whose media file is missing (shown as Offline). |
| `GET /api/v2/schema` | | The ops schema as JSON Schema (for the AI and tools). |
| `GET /api/v2/intents/schema` | | The intent catalogue and plan schema. |
| `POST /api/v2/intents` | `{ dir, steps, time?, dryRun?, expectedRev?, note? }` | Compiles an ID-based plan to v2 ops. `dryRun` defaults to `true`. A commit applies the checked batch as one undo step. |
| `POST /api/v2/style/restyle` | `{ dir, style, replan?, dryRun?, expectedRev? }` | Redraws saved visual intents with the supplied style. `style` takes the same payload as `set_style`. `dryRun` defaults to `true`. Returns the proposed project, redrawn and removed groups, skipped groups, and the count of untagged clips. Applying it records one undo step. |
| `GET /api/v2/system` | `?refresh=1` | Hardware probe: GPU and VRAM, CPU cores and RAM, free disk, working encoders, Chrome GL, the recommended export settings, and whether `CLS_FORCE_CPU` is on. Cached; `refresh` re-probes. |
| `POST /api/v2/import` | `{ dir, paths, binId? }` | Registers media files that are already in the project's `media/` folder as Project items (probed, and proxied when the browser can't play them). It copies nothing: put files in `media/` first, or upload them from the browser with `POST /api/media/upload`. `paths` limits it to those files. |
| `POST /api/v2/export` | `{ dir, seq, name, range, scale, crf, preset, captions, loudness, encoder, useCache, async? }` | Exports a sequence to MP4. With `async: true` the server immediately returns `jobId` and current status. Calls that omit it wait for completion. Progress events include the job ID in both modes. |
| `GET /api/v2/export/<id>` | | Returns job status, frame counters and the completed output path or failure message. |
| `POST /api/v2/export/cancel` | `{ jobId? }` | Stops the running export. A supplied job ID must match the active job. |
| `POST /api/v2/export/otio` | `{ dir, seq?, name?, overlays?, overlayMarkers? }` | `overlays: true` also pre-renders graphics to transparent ProRes 4444 files on a "CL Overlays" track (slower: it renders frames). Writes `renders/<name>.otio` (OpenTimelineIO, for Premiere Pro and DaVinci Resolve), `<name>.otio.manifest.json` and, when the sequence has captions, `<name>.srt`. Returns the manifest: what was exported, what became markers and why, and the media files used. See [guide/otio.md](../guide/otio.md). |
| `GET /api/v2/peaks` | `?dir&path` | Audio waveform peaks of a media file (cached). |
| `GET /api/v2/loudness` | `?dir&path&from&to` | Integrated loudness of a range (LUFS). |
| `GET /api/v2/strip` | `?dir&path` | One sheet with up to 120 pictures of a video, ten in a row, and how many and how wide they are (cached). |
| `POST /api/v2/library` | `{ dir, kind, id }` | Library assets for Quick Effects. `kind` `icon` / `sticker` returns component content to place; `sfx` copies the sound into `media/` and returns its path, duration and role. |
| `POST /api/v2/assistant` | `{ dir, message, time, selection, history?, route?, vision? }` | Returns checked preview ops and their base `rev`. `vision: true` adds rendered-frame checks. A failed local health probe returns empty ops and, when allowed and configured, `retryRoute: "cloud"` for an explicit retry. Pass `expectedRev` to `/api/v2/ops` to apply the preview. |
| `POST /api/v2/transcribe` | `{ dir }` | Listens to the active sequence and writes `words.json` (GPU or CPU, Parakeet or Whisper). One at a time for a project; whoever asks meanwhile gets the same answer. The event `listen` tells how far it is. |
| `POST /api/v2/transcribe/stop` | `{ dir }` | Stops it. The transcript that is there stays. |
| `POST /api/v2/replan` | `{ dir }` | Runs checked auto-edit on the active sequence. Returns the planner exit `code` and emits `doc2` after a successful update. The timeline changes in one undo step and export is a separate action. |

## Shared

| Method and path | What it does |
|---|---|
| `GET /api/events?client=…` | Server-sent events: `doc2` after every edit, undo and redo, so that all open windows stay in step; `export`, `auto`, `listen`, `import` (a recording is being made playable) and the other jobs with their progress. A client that sends the same name as `X-Client` with its edits gets those only as the answer, not as an event too. |
| `POST /api/media/upload?dir=…&name=…` | Raw file upload into a project's `media/` (the drop-files path): the file itself is the request body (`application/octet-stream`). A form upload (`multipart/form-data`) gets 415 with the format; a file that ffprobe finds no picture (or, for audio, no sound) in is refused and removed. |
| `POST /api/media/room` | `{ dir, name, bytes }`: says so when a file does not fit on the drive. Ask before a large upload. |
| `GET /api/projects` | The project list for the Home screen. |
| `POST /api/projects/new` | Creates a project folder (name, sequence size, frame rate, optional footage). |
| `GET /api/media`, `POST /api/media/delete` | A project's media folder: list, delete a file. |
| `GET /api/library`, `GET /api/icons?q` | Sound/sticker library, icon search (about 3,000 icons). |
| `GET /api/components`, `GET /api/elements` | Component catalogue, saved AI elements. |
| `POST /api/elements/design`, `/refine`, `/save` | The AI element designer: design from a brief, refine with an instruction, save to the gallery. |

## v1: the old editor (`edd.json`, at `?v1`)

`POST /api/open`, `POST /api/ops` (v1 [ops](../reference/ops.md#v1-ops)), `POST /api/undo`, `POST /api/redo`,
`GET /api/ops-schema`, `GET /api/items`, `GET /api/waveform`, `POST /api/library/add`, `POST /api/render` (beat
render to MP4), `POST /api/replan`, `POST /api/assistant`. Same shapes as v2, on the old document model.

## Calling it from a script

Errors come back as JSON `{ error }` with a sentence you can show or act on. Validation errors start with
`Invalid request:` and name the field, for example `ops[1].at: Invalid input: expected number, received string`, and
also carry the structured list in `issues` (`{ path, message }[]`). Bad JSON is 400, an unexpected server fault is 500
(details in the server log); a malformed request never stops the server (`app/server/http-guard.ts`).

```powershell
$dir = 'D:\ChumpsLabStudio\projects\_qa-showcase'
$body = @{ dir = $dir; note = 'Add a marker'; ops = @(@{ op = 'add_marker'; at = 3; name = 'Intro' }) } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri http://localhost:4173/api/v2/ops -Headers @{ 'X-Studio' = '1' } -ContentType 'application/json' -Body $body
```

`app/test/ask.mts` talks to the assistant from the command line the same way the editor does.
