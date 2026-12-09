# Assistant editing intents

The assistant uses the sequence summary and user request to identify supported actions. A second structured response
chooses a short plan from those actions and the available IDs. The candidate lists include transcript words, OCR text,
clips, tracks, timeline edges, screen regions, and Quick Effect recipes.
An explicit frame location narrows the available region IDs. A named time anchors a zoom or highlight to that part
of the sequence and limits its visual targets to what is active there. A code zoom uses visible code-text IDs when
OCR has them, and a request at the playhead stays anchored there.

Use `delete_clip` to lift a named clip, or request a ripple delete explicitly. `set_text` updates an existing title,
label, or text layer by ID. `move_clip` changes a clip's timeline position or track and checks for collisions.
`reposition` changes a component's frame box in percentages. These intents preserve the rest of the edit.

The compiler resolves IDs against the current preview state. It maps source transcripts and OCR to timeline clips,
calculates placement and timing, and calls the same Quick Effect and sequence-op builders used by the editor. Each
step must pass the ops dry run and deterministic checks. The checks cover protected clips, unintended gaps, off-frame
graphics, label and zoom targets, and edit timing. A failed step can be repaired within a two-attempt budget. The
assistant offers an Apply preview after all steps pass. A revision check protects the preview if the project changes.

The source-timing mapping uses the project's narration media and the analysed footage. Transcript words without
matching narration media use their stored sequence times. A mixed-audio transcript may need to be regenerated after
timeline edits.

The Assistant panel can also review up to three program frames from the export composition. The Checked line records
successful rendered-frame review. Classification, planning, repair and frame review share a 60-second deadline that
can be changed with `CLS_ASSISTANT_TIMEOUT_MS`.

Use `CLS_AI=qwen` or the API route hint `local` for local-only editing. Model profiles describe structured output, tool and vision support,
reasoning, and candidate limits. The standard Qwen profile uses enumerated IDs and short typed outputs. A configured
cloud profile can enable the existing raw-ops assistant with `CLS_AI_STRENGTH=strong`. The raw v2 ops endpoint is
available to clients directly.

See the [intent reference](../reference/intents.md), [server API](../dev/server-api.md), and [benchmark results](results.md).
