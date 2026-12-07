# AI benchmark results

## Local Qwen handover baseline

The handover measured ten assistant requests using Qwen4-35B-A3B. Times are end to end, including model inference and
the assistant's dry run. [Handover measurements](codex-brief.md#4-handover-the-local-qwen-work-state-as-of-commit-22a7afb)

| Assistant prompt | Passed | Median |
|---|---:|---:|
| One user message with a frame every time | 9/10 | 16.2 s |
| Guide and project in the system message | 9/10 | 4.7 s |
| Separate guide, project, and request messages plus guide changes | 10/10 | 4.3 s |

## Phase 1 checks

The current runs use the same local server and the `_qa-codex-ai` copy of `showcase`. Each designer case checks the
spec, expression evaluation, and rendered markup. The target is at least four of five valid results within two
attempts and a median under 40 seconds. Raw benchmark artifacts are under `D:\ChumpsLabStudio\cache\codex-ai`.

| Original designer case | Attempts | Elapsed |
|---|---:|---:|
| Rocket | 1 | 30.8 s |
| Bar chart | 2 | 87.7 s |
| 3D stack | 1 | 31.5 s |
| Progress ring | 2 | 214.7 s |
| Wi-Fi icon | 1 | 33.5 s |

All five original cases passed within two attempts. The strict grammar used `off,low,low` reasoning. Median was
33.5 seconds. The chart and ring accounted for the two repairs and the slowest responses.

### First run with the redesigned designer prompt

With the strict grammar and `off,low,low`, four briefs passed on the first attempt. The median fell to 13.6 seconds.
The chart fell from 87.7 to 13.6 seconds and the 3D stack from 31.5 to 13.6 seconds. The ring's second attempt
exhausted its token budget and returned an empty answer after 148.9 seconds in total.

The accompanying assistant run used the original op guide. It passed 8/10 at a median of 4.5 seconds. The title
contained a redundant edit with a graphic-layer ID, and the volume request produced a clip edit without a dB change.

The strict grammar with `low,low,low` was slower on both completed matched cases. The rocket took 59.4 seconds in
one attempt and the chart took 197.4 seconds across three attempts. The trial stopped after those two cases. The
corresponding `off,low,low` times were 40.5 and 13.6 seconds, both on the first attempt.

JSON mode with `off,low,low` passed its first three briefs. The rocket took 24.1 seconds, the chart 38.2 seconds
across two attempts, and the 3D stack 17.6 seconds. The ring was still running after 120 seconds when the comparison
stopped. These two abbreviated comparisons were used to select settings. The strict grammar with reasoning off on
the first attempt was retained for the full verification run.

### Designer verification

The final prompt and truncation repair passed **5/5 on the first attempt** with a **10.1-second median**. The rocket
took 30.5 seconds, chart 10.1 seconds, 3D stack 11.4 seconds, ring 9.4 seconds, and Wi-Fi icon 7.9 seconds. The same
strict grammar and `off,low,low` settings were used for the original 33.5-second median.

### Assistant verification

The corrected assistant passed **10/10** with a **4.5-second median** using the harness's upper middle observation.
The cold marker case took 26.8 seconds. The zoom case included a 768 px frame and took 12.2 seconds. All ten
answers reported Qwen4-35B-A3B (local).

The title's dry run used overwrite on V7, which already held a header. The Phase 1 score checked the requested
title and command validity. Preserving intersecting clips is an additional outcome check for the intent loop.
