# Auto-edit a Studio sequence

Auto-edit uses timed narration and on-screen text from a screen recording to place checked visuals on the active Studio sequence. The v2 editor's **Re-plan** command updates the timeline as one undoable edit. Export from the editor when you are ready.

## Run from the sidecar

For a fresh project, provide `media/footage.mp4` and `media/narration.m4a`. Include `media/narration_16k.wav` when `words.json` still needs to be transcribed. The sidecar reuses existing `words.json` and `ocr.json`, or generates them from the source media. Run from `sidecar/` on a QA copy with the local Qwen server already running.

```powershell
$env:CLS_AI = 'qwen'
uv run --no-sync --no-env-file python -m cls_sidecar.prototype D:/ChumpsLabStudio/projects/_qa-auto-edit
```

- Use `--edit-only` to update `studio.json` and skip MP4 export, as the v2 editor does.
- Use `--no-vl` to use deterministic checks alone. The sidecar command normally reviews up to three rendered program frames. The editor's Re-plan command uses deterministic QA.
- Use `--scale 0.5` for a half-size MP4. The default export is `renders/auto-edit-v2.mp4` at the sequence's full size.
- Use `--legacy-v1` for projects that still use the classic editor and `edd.json`. In this mode `--replan` regenerates the cached beat and visual plans. The v2 mode plans afresh on each run.

The project folder receives `plan.beats.v2.json`, `plan.intents.json` and `prototype_report.json` / `prototype_report.md`. The report records checked placements, rejected proposals, pacing, the repair result and export details. Pacing counts newly placed visuals. A beat can read well with existing edits and still have a shortfall in new visuals.

## How the plan becomes an edit

1. The sidecar asks the model to segment the narration into beats, then offers word IDs, visible OCR IDs, named regions and text-capable Quick Effects recipes. The supported intents are zoom, highlight, spotlight, label, title, lower third and combo.
2. Studio's shared intent compiler maps the word anchors and placements onto the active sequence. It checks timing, visibility, text placement and potential conflicts with existing clips. The model supplies IDs and short display text. Studio chooses clip timing, geometry and tracks.
3. QA measures accepted placements per beat, flags rejected steps and checks selected frames when enabled. One repair pass receives the findings and may add checked replacements. The report retains remaining shortfalls and explanations.
4. Studio checks the project revision and analysis again, then saves the accepted plan as one undo step. Hand-made, locked and user-edited clips, captions, base media and other sequences survive a replan. Older histories with incomplete undo information can protect extra clips. If the project changes during planning, rerun from the new revision.

The generated plan uses the same [intent catalogue](../reference/intents.md) as the [assistant](intents.md) and [agent CLI](cli.md). The [measurements](results.md#phase-4-native-v2-auto-edit) include the 8-second render and a 144-second replan.
