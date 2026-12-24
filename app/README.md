# @cls/app: the editor

The editor itself: the interface, the local server, the desktop shell, and the command line. How it all fits together is in
[architecture](../docs/dev/architecture.md); setting it up is in [set up from source](../docs/dev/setup.md).

| Folder | What is in it |
|---|---|
| `src/pro/` | The interface: panels, windows, the recorder (`src/pro/record/`) |
| `server/` | The local server: routes, Auto Edit, recording, export jobs, the sound library, AI models, licence |
| `shared/` | Code that both sides use, above all the command layer (`seqops.ts`) and the styles |
| `electron/` | The desktop app: window, recording bar, the frame that shows what a zoom will enlarge, saved keys |
| `cli/` | The `cls` command line ([guide](../docs/ai/cli.md)) |
| `mcp/` | The server that lets AI agents edit ([guide](../docs/ai/mcp.md)) |
| `scripts/` | Building the app, writing the reference pages, release checks |
| `test/` | The tests; what each proves is in [testing](../docs/dev/testing.md) |

```powershell
npm start            # the desktop app
npm run web          # build the interface, start the server, open http://localhost:4173
npm run typecheck
```

Every change to a project, whether from a click, the assistant or a script, is a list of typed operations applied in one place, so
each is one undo step. All routes are in [server API](../docs/dev/server-api.md). Requests need the header `X-Studio: 1` and come
from this PC.

**Animated elements.** In the Graphics panel you describe one ("a speedometer showing 78 %"). A model writes a *specification*
(shapes, animation and settings, never code), checks in code test it, and `engine/src/element/` draws it. You get its settings as
sliders.

**The first editor** is still at http://localhost:4173/?v1; its projects open in the new editor by themselves.
