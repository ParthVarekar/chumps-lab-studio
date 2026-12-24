# @cls/engine

What draws the video: the data model, the compositions, the effects and the export. The same code draws the preview in the editor
and the exported file. See [architecture](../docs/dev/architecture.md) and the [project format](../docs/reference/project-format.md).

| Folder | What is in it |
|---|---|
| `src/seq/` | The track model (`schema.ts`), effects and transitions (`defs.ts`, `fx.tsx`), drawing a sequence (`render.tsx`), the pointer, LUTs, chapters |
| `src/film/` | The launch film's scenes |
| `src/components/`, `src/motion/`, `src/look/` | Titles, callouts and other graphics, their movement, looks and fonts |
| `src/element/` | Draws the animated elements a model describes |
| `src/fast/` | Exporting without screenshots, on the graphics card |
| `scripts/lib/` | The export pipeline (`pipeline2.ts`), FFmpeg, hardware detection |
| `src/edd/`, `src/compositions/` | The first editor's model, still used to open its projects |

```powershell
npx tsx scripts/export-seq.ts <project-folder>     # export a project from the command line
npm run studio                                     # Remotion Studio with a built-in example
npm run schema                                     # JSON schemas of the first editor's model, for the Python side
```

Rules the code follows:

- **Everything is a function of the frame.** No `Math.random()` (seeded `random()` only), no clock time, fonts bundled and loaded before
  anything measures text.
- **Media is never in `public/`.** On Windows Remotion copies `public/` into every bundle, so project media is served from the project
  folder (`scripts/lib/media-server.ts`), and paths are relative to the project.
- **Only what changed is exported again.** Finished parts are kept and reused.
