# Auto-edit from the sidecar (the older, model-driven way)

> The editor's **Auto Edit** button works differently and is what you want for a video: [guide/auto-edit.md](../guide/auto-edit.md). This page is about
> the pipeline in which the model proposes every edit. It serves research and the style evaluation.

Auto-edit uses timed narration and on-screen text from a screen recording to place checked visuals on the active Studio sequence. The v2 editor's **Re-plan** command updates the timeline as one undoable edit. Export from the editor when you are ready.

## Run from the sidecar

For a fresh project, provide `media/footage.mp4` and `media/narration.m4a`. Include `media/narration_16k.wav` when `words.json` still needs to be transcribed. The sidecar reuses existing `words.json` and `ocr.json`, or generates them from the source media. Run from `sidecar/` on a QA copy with the local Qwen server already running.

```powershell
$env:CLS_AI = 'qwen'
uv run --no-sync --no-env-file python -m cls_sidecar.prototype D:/ChumpsLabStudio/projects/_qa-auto-edit
```

- Use `--edit-only` to update `studio.json` and skip MP4 export, as the v2 editor does.
- Use `--style-plan-only --no-vl` to print the proposed style summary and save `plan.style.json` before timeline editing. It leaves the current timeline and undo history intact. Adjust the project style with `set_style` before running auto-edit if you want different recipes or pacing.
- Use `--no-vl` to use deterministic checks alone. The sidecar command normally reviews up to three rendered program frames. The editor's Re-plan command uses deterministic QA.
- Use `--scale 0.5` for a half-size MP4. The default export is `renders/auto-edit-v2.mp4` at the sequence's full size.
- Use `--legacy-v1` for projects that still use the classic editor and `edd.json`. In this mode `--replan` regenerates the cached beat and visual plans. The v2 mode plans afresh on each run.

The project folder receives `plan.style.json`, `plan.beats.v2.json`, `plan.intents.json` and the prototype reports. Pacing counts newly placed visuals. A section can read well with existing edits and still fall short of its target for new visuals.

## How the plan becomes an edit

1. The sidecar asks the model to segment the narration into beats. Studio groups those beats into sections and offers the model bounded choices for pacing, devices, captions, music and compatible section traits. It prints the resolved summary before requesting individual visuals.
2. The model selects word IDs, visible OCR IDs, named regions and matching Quick Effects recipes. Studio uses the resolved style to compute lead time, zoom timing, graphics, placement and device spacing. It checks timing, OCR visibility, coverage and conflicts with existing clips.
3. QA measures placements per style section, flags rejected steps and can check selected frames. One repair pass may add checked replacements. The report retains the remaining pacing shortfalls.
4. Studio checks the project revision and analysis again, then saves the accepted plan as one undo step. Hand-made, locked and user-edited clips, captions, base media and other sequences survive a replan. Older histories with incomplete undo information can protect extra clips. If the project changes during planning, rerun from the new revision.

The generated plan uses the same [intent catalogue](../reference/intents.md) as the [assistant](intents.md) and [agent CLI](cli.md). The [measurements](results.md#phase-4-native-v2-auto-edit) include the 8-second render and a 144-second replan.

## Restyle an edit

`POST /api/v2/style/restyle` previews a redraw of the active sequence from the saved visual intents. It keeps user clips, locked clips, and AI or template clips with user changes. The response identifies older clips without saved intents and groups whose anchors could no longer be resolved. `replan: true` also removes eligible devices that exceed the new style limits. Applying the redraw and style together takes one undo step. The route uses the saved intents and runs without a model call. [Server API](../dev/server-api.md#v2-the-premiere-style-editor-studiojson)
