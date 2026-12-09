# AI editing report

Chumps Lab Studio runs the assistant, element designer and auto-edit on local Qwen4-35B-A3B. The assistant, `cls` and auto-edit share the checked v2 intent compiler. The model selects IDs and describes the edit. Studio resolves timing and geometry, validates typed operations, and records accepted changes in the sequence's undo history.

## What changed

| Phase | Result |
|---|---|
| Local Qwen | The initial ten-case assistant benchmark reached 10/10 at a 4.5 s median. Designer median fell from 33.5 s to 10.1 s with 5/5 briefs passing. The original planner's required model time fell from 352.1 s to 196.8 s. A 144 s legacy plan and a fresh 8 s cut both exported with Qwen loaded. |
| Checked edits | The expanded assistant suite reached 22/22 at a 5.7 s median. The live editor verified a compound preview, a single undo and rejection of a stale preview. Qwen also reviewed an actual program frame. |
| Agent CLI | Standalone and server tests passed, including persisted undo, revision checks, async export and job status. A fresh agent using `cls guide` cut, titled, captioned, zoomed and exported a QA edit. FFprobe decoded all 60 frames of its two-second export. |
| v2 auto-edit | The fresh 8 s run placed one valid visual initially and saved three after repair. It exported all 240 frames. The existing 144 s run saved 11 new visuals after Qwen's frame review and repair, and preserved 64 protected clips. The required Qwen calls took 106.2 s and total replan time was 220.0 s. |

The final local regression passed all 27 cases. The assistant passed 22/22 at a 6.9 s median and the designer passed 5/5 at a 14.7 s median. Both medians were slower than the preceding run's 5.2 s and 13.5 s. App typecheck, 35 sequence checks and 43 sidecar tests passed.

See the run tables and QA evidence in [AI results](results.md). The editor and script workflows are documented in [local Qwen](local-model.md), [assistant intents](intents.md), [the agent CLI](cli.md) and [auto-edit](auto-edit.md).

## Remaining work

- All eight beats in the long v2 QA run remained below the target for new visuals. Timing and missing or off-screen OCR choices account for many discarded proposals. T-0016 builds style profiles on this planner, with room to broaden the v2 visual catalogue and improve pacing.
- The report's frame QA sampled three initial placements. The repaired timeline passed deterministic checks. A full frame review of the repaired 144-second edit and a full-length native v2 export were outside this run.
- T-0057 tracks recovery from a stale exclusive project lock. T-0056 tracks the remaining CLI and launch-audit follow-ups.
- T-0026 made the FFmpeg path configurable and verified hardware and software H.264 fallbacks. The Gyan build present during testing had Media Foundation and GPL x264. OpenH264 and the LGPL-only installer binary await T-0033. [Shipping FFmpeg](../legal/licensing.md#shipping-ffmpeg)
