# Let your own agent edit (MCP)

Claude Code, Codex, Antigravity and other agents can drive Chumps Lab Studio through the **Model Context Protocol**. The agent you
already pay for does the thinking; the editor does the work and checks it. If the project is open in the editor, you watch every change
appear, and every change is one undo step.

> **What leaves your computer.** The editor itself sends nothing. But an agent works by reading: the transcript, the text on the
> screen and the frames it looks at go to the company that runs its model. In [Strict Offline Mode](../guide/offline-mode.md) the server
> therefore answers no tool, unless you start it with `--local-agent` because your agent runs on this computer, too.

## Set it up

Replace the path with the folder of this repository. Node.js 22 or newer is needed.

**Claude Code**

```powershell
claude mcp add chumps-lab --scope user -- node "C:/path/to/vid_editor_claude/app/cli/cls.mts" mcp
```

**Codex**

```powershell
codex mcp add chumps-lab -- node "C:/path/to/vid_editor_claude/app/cli/cls.mts" mcp
```

**Antigravity**: `agy mcp add chumps-lab -- node "C:/path/to/vid_editor_claude/app/cli/cls.mts" mcp`, or in the app
*MCP Servers > Copy Config File Path* and add to `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "chumps-lab": { "command": "node", "args": ["C:/path/to/vid_editor_claude/app/cli/cls.mts", "mcp"] }
  }
}
```

Other clients (Claude Desktop, Cursor, …) take the same entry in their own configuration file.

**Then say**, for example: *“Open my project loops-tutorial, auto-edit it as a calm tutorial without memes, and show me the first ten
seconds.”*

Start Chumps Lab Studio first if you want to watch, and for Auto Edit, vertical versions and music. Everything else also works on the
project files alone.

## The tools

| Tool | What it does |
|---|---|
| `list_projects`, `open_project`, `new_project` | Find a project, choose it, make one |
| `read_timeline`, `read_transcript`, `read_screen` | Clips, spoken words and the text on the screen, with the ids that edits use |
| `see_frame` | A picture of the finished video at a moment |
| `list_edits` | The edits there are, and what each one needs |
| `edit`, `edit_raw` | One or more edits. Without `save` they are only checked |
| `review_edit` | The last edit piece by piece; takes single pieces back ([how that works](../guide/review.md)) |
| `check` | Missing files, holes in the picture, graphics off the frame, with pictures |
| `undo`, `history` | One step back or forward; what was done, and by whom |
| `list_styles`, `set_style` | The [styles](../guide/styles.md); choose one by id or in your own words |
| `auto_edit` | [Auto Edit](../guide/auto-edit.md) |
| `make_vertical`, `make_music` | Another shape of the video; music for it |
| `export_video` | A finished file |
| `job` | Waits for work that takes longer than an agent waits for one answer |

- **Checked first.** `edit` compiles each step against the timeline and says what would happen. Saving with the `rev` of that check is
  refused if you or anyone else changed the project in between.
- **Same rules as in the editor.** The tools run the same commands as the [command line](cli.md) and the assistant. Locked clips stay
  as they are.
- **Long work** answers after 40 seconds at the latest: with the result, or with the number of a job. Progress goes to clients that ask for it.
- Only projects in the projects folder can be opened. Exports and imports use the paths that the agent names, with your rights.

## For developers

`app/mcp/tools.ts` (the tools: a name, a description, a schema and a `cls` command each), `app/mcp/protocol.ts` (the protocol, without a
package), `app/mcp/server.ts` (standard input and output). Test: `app/test/mcp.test.mts`.

Two generations of the protocol are spoken: `2026-07-28`, which has no handshake (`server/discover`, the version in every request), and
`2024-11-05` to `2025-11-25`, which open with `initialize`. Only the tool part is there; there is no HTTP server, so nothing listens on the
network. Checked against Claude Code 2.1.281 on 23 December 2026: connected, 21 tools.
