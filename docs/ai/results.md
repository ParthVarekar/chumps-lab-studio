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

### Planner baseline

The 144-second `_qa-plan` copy had 196 transcript words and 1,508 OCR entries. Qwen completed the forced beat tool
in 53.6 seconds and the visual tool in 298.5 seconds. The visual plan contained 39 entries across 7 beats. All 20
OCR references were visible at their anchor words using the compiler's OCR sampling tolerance. A pacing top-up took
140.3 seconds. The compiled edit had 35 layers, 12 camera moves, and 19 reported geometry or pacing issues.

The original run stopped after 577.8 seconds when the legacy renderer failed to retrieve footage frame 56. FFmpeg
decoded the requested source timestamp from the QA media. The renderer's cache and concurrency under memory pressure
were the next checks. [Remotion frame cache troubleshooting](https://www.remotion.dev/docs/troubleshooting/no-frame-found-at-position)

With the RAM-based concurrency cap and explicit frame cache, that beat rendered **557/557 frames in 52.2 seconds**
using two render workers while Qwen stayed loaded. A separate filtered effects check matched the v1 and v2 drawn
zoom frames on the QA media. All 27 placement checks passed.

### Tuned planner requests

| On local Qwen | Original | Tuned |
|---|---:|---:|
| Required beat and visual tools combined | 352.1 s | 196.8 s |
| Model time including pacing top-ups | 492.4 s | 502.0 s |
| Beats | 7 | 18 |
| Layers after compilation and merge | 35 | 34 |
| Camera moves | 12 | 9 |
| Geometry and pacing issues | 19 | 9 |
| Pacing events per minute | 19.6 | 16.2 |
| Gaps over 5 seconds | 16.3% | 31.4% |

The tuned visual pass generated 22 entries. Eight of its 12 OCR references were visible at the anchor word. The
compiler checked visibility and layout when placing them, and two top-up rounds added proposals for sparse beats.
The second top-up needed a retry, which used the time saved by the faster required calls. The compiled tuned edit
had fewer overlaps and no label crowding, with longer gaps between visual events.

The tuned combined run encountered the legacy decode failure again under memory pressure. Rendering its saved edit
in a standalone process completed all **4,320 frames in 652.9 seconds** while Qwen remained loaded. FFprobe confirmed
144 seconds of H.264 video at 1920×1080 and 30 fps, plus 144 seconds of AAC audio. The prototype now runs ASR, OCR,
and planning in a worker that exits before Chrome starts, releasing their native memory between stages.

A fresh `--replan --no-vl` run through the isolated worker planned and rendered an eight-second excerpt in 131.6
seconds. Qwen answered the beat sheet, visual plan, and one pacing top-up. The render contains all 240 frames and
deterministic geometry reported no issues on the excerpt. The full 144-second verification used the saved Qwen plan.

### Live Studio assistant

The restarted Studio on port 4173 opened `_qa-codex-ai` in Chrome. The AI panel displayed **Qwen4-35B-A3B (local)**
and offered an Apply preview for a marker at 3 seconds. The reply took 5.1 seconds. Discard cleared the preview.

### Export with the model loaded

The editor exported 1.8–3.8 seconds of `_qa-codex-ai` with camera, header and caption overlays. The uncached export
rendered all 60 frames at 1920×1080, 30 fps. NVENC and ANGLE completed in 13.2 seconds. FFprobe confirmed H.264 video
and AAC audio, each exactly 2 seconds. The GPU had 1,130 MiB free before export, and Qwen answered its model endpoint
both before and afterwards.

## Phase 2 assistant intent loop

The 22-case suite uses Qwen4-35B-A3B on `_qa-codex-ai` with schema grammar, reasoning off, and deterministic checks.
Every counted edit produced the expected outcome and passed the dry run. The suite covers two kinds of code zoom,
explicit screen regions, whole-clip blur, multi-step edits, and a read-only question. The five element briefs continue
to exercise the designer. Phase 1's 10-case suite measured a different set of outcome checks.

| Run | Assistant | Median | Designer | Median |
|---|---:|---:|---:|---:|
| Phase 1 verification | 10/10 | 4.5 s | 5/5 | 10.1 s |
| First intent implementation | 21/22 | 13.6 s | — | — |
| Stricter target scoring | 17/22 | 7.8 s | 5/5 | 13.4 s |
| Scoped IDs and whole-clip blur schema | 21/22 | 6.2 s | 5/5 | 15.2 s |
| Final full run with cut and playhead anchors | 22/22 | 5.7 s | 5/5 | 13.9 s |

In the stricter run, Qwen chose a footage clip for three requests that named a particular region, attempted an
out-of-range duration for a full-clip blur, and selected a code target the zoom could crop. Separate target choices
for explicit frame locations and visible code resolved those errors. The scoped run placed one playhead zoom at
11.37 s instead of 12 s. Playhead-relative visual requests now constrain the start anchor to the playhead.
The other code-zoom request found the requested code at 12 s. Its 1.50 s hold ended when that OCR target was last
visible, so the compiler shortened the requested two seconds.

### Timing and browser checks

After constraining the timing for explicit cuts and playhead-relative requests, all three targeted cases passed.
The playhead zoom started at 12.00 s in 2.7 s, and the cut and marker both landed at 30.00 s with the playhead at
zero. The speed case passed with the new check that rejects gaps between footage clips.

The live Chrome Assistant showed the two ordered steps for the cut and marker after a 2.7 s response from Qwen.
Apply committed both edits as a single undo step. A later edit invalidated a pending marker preview, which the
Assistant refused to apply. With rendered-frame review turned on, Qwen checked the requested title against a real
program frame in 14.5 s end to end. Discarding that preview left the revision unchanged.

The intent API independently verified dry run, one-step undo, stale revision rejection, and rollback of a failed
multi-step request. The intent regression test covers locked footage, caption timing after a ripple, preservation
of captions outside the edited range, music ducking, and bounded repair. Typecheck, the sequence tests on QA
copies, and all Pro browser checks passed.

## Phase 3 CLI verification

The scripted agent workflow passed in both standalone and server modes on separate QA copies. It cut the footage,
found an OCR target, applied a zoom and title, added captions, and exported two seconds. It also exercised Qwen
through the CLI, stale previews, journal recovery, undo and redo across processes, and the live editor event stream.

A fresh agent worked from `cls guide` and the command help. Its output probed at 2.000 seconds with 60 decoded
1920×1080 H.264 video frames at 30 fps and 48 kHz stereo AAC. The agent moved the zoom beyond an existing wipe and
camera effect and verified the code in two rendered stills. Its earlier undo uncovered an inverse patch containing an
undefined optional field. The regression test now exercises persisted undo and redo of a four-step intent plan in
both modes. The CLI also reports overlapping camera clips as a check finding.

| Local Qwen regression | Assistant | Median | Designer | Median |
|---|---:|---:|---:|---:|
| Before the CLI | 22/22 | 5.7 s | 5/5 | 13.9 s |
| With the CLI and shared history | 22/22 | 5.2 s | 5/5 | 13.5 s |

App typecheck, 30 sequence checks, the intent regression, the Vite production build, and an offline npm packaging
dry run also passed.

The live export test used an asynchronous job and polled until the server reported completion at 60/60 frames.

## Phase 4 native v2 auto-edit

The sidecar generated word- and screen-ID intents on two QA copies using Qwen4-35B-A3B. Studio's shared compiler checked every placement. The table counts new visuals only. The long project already had graphics, camera effects and user edits.

| QA project | Initial accepted | Initial rejected | Removed by frame review | Accepted from repair | Saved | Beats below target before → after | Longest gap between new placements before → after |
|---|---:|---:|---:|---:|---:|---:|---:|
| Fresh 8 s, deterministic QA | 1 | 3 | — | 2 | 3 | 1 → 0 | 7.37 → 4.10 s |
| Existing 144 s, rendered-frame QA | 7 | 12 | 3 | 7 | 11 | 8 → 8 | 62.20 → 46.60 s |

The fresh edit placed a title, highlight and label. Repair raised the event rate from 7.5 to 22.5 per minute. A third repair proposal would have overwritten a previously accepted clip and was rejected. The run took 150.8 s, including a 42.4 s NVENC render with Qwen still loaded. FFprobe decoded all 240 frames at 1920×1080 and confirmed an 8.000 s H.264/AAC MP4. The earlier v1 run of the excerpt took 131.6 s for four visuals and 240 frames. The v1 and v2 models chose different pacing targets and used different effect catalogues.

On the existing project, Qwen identified three overlays that obscured code or output on actual program frames. The repair raised the new event rate from 2.92 to 4.58 per minute. Five repair proposals failed checks, including four off-screen OCR targets. The 144-second replan took 220.0 s with frame review and preservation of 64 clips. `edd.json` had the same SHA-256 before and after. The required beat and visual requests took 106.2 s, compared with the 196.8 s tuned v1 requests on the same source. The v1 run measured geometry on its full generated edit and v2 measured new checked placements on an existing timeline. The 144-second v2 run stopped after committing the timeline, while the fresh 8-second run included export.

The preservation regression covers a manually authored title, a locked AI clip, manual edits to an AI clip's text and track, replacement of an untouched AI title, captions, atomic rejection, undo, and stale timeline or analysis. The sidecar regression checks the offered IDs, pacing and frame QA, and the bounded repair before commit.

The live Studio API opened an eight-second v2 copy with no `edd.json`. Re-plan replaced three generated clips with five checked visuals in 121.8 s and emitted a `doc2` change. One undo restored the original project exactly. The editor workflow saved the timeline without starting an export.

The classic `--legacy-v1` path also compiled the saved eight-second plan and rendered all 240 frames to `renders/legacy-auto-edit.mp4`.

| Local Qwen regression | Assistant | Median | Designer | Median |
|---|---:|---:|---:|---:|
| Phase 3 CLI | 22/22 | 5.2 s | 5/5 | 13.5 s |
| Phase 4 native auto-edit | 22/22 | 6.9 s | 5/5 | 14.7 s |

## T-0052 assistant clip repairs

The repair suite used a dedicated QA copy of the T-0012 pointers project, migrated from its pre-fix EDD. The four original deletion requests had proposed sequence cuts. The new pass deleted the exact overlay clip in all four, with no change to the other clips or the sequence duration.

| Local Qwen check | Result |
|---|---:|
| Named overlay deletes | 4/4 |
| In-place title edit and graphic reposition | 2/2 |
| Move to a new time and move to a different track | 2/2 |
| Named zoom and terminal highlight with visible and missing OCR | 4/4 |
| Combined repair suite | 12/12 at a 3.7 s median |

The 22-second source frame showed the beginning of the pointer declaration as it was being typed. The assistant reported the missing OCR match and returned no ops. At 30.50 s, it held on the exact `int *ptr = &var;` OCR entry for 3.00 s and reported rendered-frame review. Terminal output first appeared in OCR at 76.50 s, so the original request at 72.00 s returned no ops. The follow-up highlighted an output row at 79.00 s while the playhead stayed at 45.60 s. The benchmark judge accepts the OCR spelling `Addres$` on the corresponding output row.

The original assistant suite passed 22/22 at a 6.8 s median, with a follow-up named zoom passing after the OCR onset check. Four designer briefs passed in the same run. The ring hit the provider timeout, then passed in 15.3 s after restoring the designer's existing provider timeout and keeping the 60-second deadline scoped to the assistant.

The deterministic suite covers the 60-second request budget using a shortened deadline, rejection of a time cut generated for a named clip, move collision and off-frame checks, and placement of a valid screen-space element above the camera track. Node's shared JSONL log records assistant planning, image review, and designer calls with local model, HTTP status, token counts, and latency.

The encoder ladder passed 12/12 two-second exports with 0.0 ms measured flash-to-beep offset. Its fixtures now live under `cache/encoder-ladder` outside the project list. App typecheck and all 39 QA sequence checks passed.

## T-0016 style-driven native auto-edit

The native `prototype.py --edit-only --no-vl` ran on three 60.00-second QA copies cut from the same C++ footage and timed narration. Every model request used the existing local `qwen4-35b-a3b`. The calm and high-retention profiles were resolved research drafts in those copies. Each measured event is a checked visual placement. Caption overlays are counted separately.

| Style | New visuals/min | Device histogram | Actual zoom-in | Captions | Sections meeting target | Style choice |
|---|---:|---|---|---|---:|---:|
| Chumps Lab | 4 | 3 highlights, 1 zoom | 6 frames, motion blur | Off | 0/4 | 25.3 s |
| Calm educator | 5 | 2 highlights, 3 zooms | 24, 24 and 15 frames, no motion blur | Line | 2/4 | 10.7 s |
| High-retention short | 6 | 3 highlights, 3 zooms | 4 frames each, motion blur | Pop | 0/4 | 14.0 s |

The calm run shortened one ramp to fit the available OCR window. Repair added two checked visuals for Chumps Lab and one for high-retention. The tested footage offered few safe placements for the densest bands. The three outputs differed in pacing, camera timing and captions. Their checked visuals still concentrated on highlights and zooms. Music presence and section transitions were stored as plan choices. These QA copies supplied no music bed and contained one continuous source clip.

The archived `_qa-plan` input compiled into byte-identical EDD JSON for the original 39-visual plan and the two cumulative top-ups of 48 and 64 proposals. The prompt and all three original pacing rates matched the packaged Chumps Lab baseline. The restyle regression preserved the manual clip, the locked AI clip and the user-edited template, then restored the entire prior project in one undo.

## The style director

Which style does it propose for what somebody says? 23 December 2026, local Qwen4-35B-A3B, reasoning off, grammar.

| Set of requests | Who chooses | The very style | Among the three offered | Right family | Asked needlessly |
|---|---|---:|---:|---:|---:|
| 84 benchmark conversations ([list](../style/selection-benchmark.md)), 66 of them clear | rules only | 98 % *(an accepted one)* | 100 % | | 0 % |
| 76 unseen requests of people who are not YouTubers | rules only | 57 % | 79 % | 71 % | 0 % |
| the same | rules narrow it to 6, the model chooses | 80 % | 87 % | 88 % | 0 % |
| the same | the model chooses from all 40, the rules name the other two | 83 % | 91 % | 87 % | 0 % |
| the same | **the model chooses from all 40 and names the other two** (what the editor does) | **80 %** | **92 %** | 84 % | 0 % |
| the 66 clear benchmark conversations | what the editor does | 97 % *(an accepted one)* | 100 % | | 0 % |

- **The first row flatters.** The rules were tuned on those conversations. The unseen requests were written by the model from each
  style's name and description, without the words the rules look for (`app/scripts/style-requests.mts`), and no rule was changed
  after looking at them. "The very style" is strict: a neighbouring style that would also do counts as wrong.
- All 18 vague or contradictory conversations get a question. Every proposal is a valid style.
- Restrictions ("no memes", "captions off", "no flashes") are applied by code. In the benchmark all of them hold.
- The last variants are within two or three requests of each other; that is noise, not progress.
- 2.2 s per request at the median once the list of styles is in the server's cache, a few milliseconds without a model. If the
  model is busy for more than 12 s, the rules decide.
- `app/test/style-bench.mts` and `style-requests.mts` repeat the measurement; add `model` to let the model choose.

### A style from a reference video

`sidecar/src/cls_sidecar/style_probe.py` against the numbers taken by hand in [the effects study](../effects/research.md): changes a
minute by FFmpeg scene score / hard cuts a minute. "With soft changes" also counts slides and dissolves, which that score misses.

| Video | By hand, all of it | Probe, a part of it | With soft changes | Nearest style |
|---|---:|---:|---:|---|
| Fireship, 6:25 | 30.5 / 13.1 | 27.8 / 15.3 | 37.6 | Fast tech explainer |
| colsto, 29:12 | 14.8 / 7.7 | 10.9 / 8.0 | 17.3 | Product review, then Whiteboard and Investigation |
| bog, 20:32 | 3.2 / 2.0 | 5.0 / 3.8 | 8.4 | Quiet live coding, then Documentary and Patient strategy |
| Chumps Lab, C++ | 64.3 / 13.0 | 58.6 / 21.3 | 67.6 | Chumps Lab |

Videos whose style is known, because the editor made them: [style/results.md](../style/results.md#a-style-from-a-video). What cannot
be measured: humour, what is shown, and why. Saying what your own video is about ("my chess video") decides between styles that
are about equally near.

## Speech recognition

Two engines, chosen in *Settings > Speech Recognition*: **Parakeet** TDT 0.6B v3 (the speech pack, CC-BY-4.0) and **Whisper** through a
whisper.cpp that is on the computer (program and models MIT). Measured on 23 December 2026 with `sidecar/tests/measure_word_times.py`: 120
short phrases of three synthetic voices, put at known times 0.12 to 0.8 s apart, over room noise; an Intel Core 7 240H, no graphics card.

| Engine | Word starts off by | 90 % within | Worst | Word ends off by | Words wrong | Time for one minute |
|---|---:|---:|---:|---:|---:|---:|
| Parakeet, small (int8) | 3 ms | 14 ms | 42 ms | 10 ms | 3.6 % | 4 s |
| Whisper base.en (0.15 GB) | 3 ms | 14 ms | 42 ms | 11 ms | 2.6 % | 4 s |
| Whisper large-v3 (3.1 GB) | 3 ms | 14 ms | 341 ms | 11 ms | 1.8 % | 74 s |

- **The times come from the sound, not from the models.** By themselves they are off by 90 to 180 ms after a pause: Parakeet says words too
  early there, Whisper too late. `word_times.py` moves the first word after a pause to where the voice sets in, and the end of the last word
  before it to where the voice stops. Captions, zooms and cuts use these times. Older transcripts keep theirs until you transcribe again.
- Only words next to a pause can be checked and corrected like that. Inside a phrase the two engines agree within 60 ms for half of the
  words and within 180 ms for nine out of ten.
- On three real recordings (300 seconds) the order of the words stays right and a quarter of them moves, by 80 to 145 ms at the median. The
  large model gets names right that Parakeet misses ("C++", "Zorin", "forming math operations").
- When music under the voice leaves no silence, nothing is moved.
