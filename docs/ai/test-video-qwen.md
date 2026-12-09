# End-to-End Local Qwen Test Video & Editor Report (T-0012)

Baseline test run making a real 2-minute C++ tutorial video end-to-end on **local Qwen4-35B-A3B** (`CLS_AI=qwen`, zero cloud requests), followed by strict frame-by-frame/audio/caption/pacing review, fixes, and dual GPU + CPU-laptop exports.

---

## 1. What We Made

- **Topic:** C++ Pointers (`int var`, `&var`, `int *ptr`, `*ptr` dereferencing, and `std::` multi-cursor fixes)
- **Source Clip & Range:** `E:\c++\11.pointers.mp4` (`00:00:15` to `00:02:15`, `120.0 s`, 1920×1080 @ 30 fps)
- **Final Length:** `120.167 s` (`3,605` frames @ 1920×1080, 30 fps, H.264 `yuvj420p` + AAC 48 kHz stereo)
- **Audio Assets:**
  - Timed 20-line narration (`D:\ChumpsLabStudio\projects\_qa-video-pointers\voice\script.json`) synthesized locally via Kokoro-82M (`am_michael`, speed `1.05`).
  - Ambient lo-fi background music (`D:\ChumpsLabStudio\projects\_qa-video-pointers\media\bgm.m4a`, `-18.0 LUFS`) ducked under dialogue via AI Assistant (`47` keyframes on `A3`).
  - `37` SFX clips on `A2` (planner cues + Quick Effects combos).
- **Outputs:**
  - **Final GPU export:** `D:\ChumpsLabStudio\projects\_qa-video-pointers\renders\final-gpu.mp4` (`37.41 MB`, `h264_nvenc`, `angle`, `630.8 s`, `-14.7 LUFS`, `-2.3 dBFS` true peak)
  - **Final CPU export (`CLS_FORCE_CPU=1`):** `D:\ChumpsLabStudio\projects\_qa-video-pointers\renders\final-cpu.mp4` (`50.10 MB`, `h264_mf`, `swangle`, `643.3 s`, `-14.7 LUFS`, `-2.3 dBFS` true peak)
  - **Pre-fix GPU baseline:** `D:\ChumpsLabStudio\projects\_qa-video-pointers\renders\v1-gpu.mp4` (`38.79 MB`)
  - **Raw planner-only render:** `D:\ChumpsLabStudio\projects\_qa-video-pointers\runs\planner-raw\edd-1080p-x264-veryfast-crf18.mp4` (`13.50 MB`)

### GPU vs. CPU Export Parity (`final-gpu.mp4` vs. `final-cpu.mp4`)

| Metric | GPU (`h264_nvenc` + `angle`) | CPU (`h264_mf` + `swangle`, `CLS_FORCE_CPU=1`) |
|---|---|---|
| Dimensions / FPS / Duration | `1920×1080`, `30.00 fps`, `120.167 s` | `1920×1080`, `30.00 fps`, `120.167 s` |
| Audio | AAC `48 kHz` stereo, `120.167 s` | AAC `48 kHz` stereo, `120.167 s` |
| Loudness (`ebur128`) | `-14.7 LUFS`, LRA `3.7 LU`, Peak `-2.3 dBFS` | `-14.7 LUFS`, LRA `3.7 LU`, Peak `-2.3 dBFS` |
| Export Wall-Clock Time | `630.8 s` (`3,300/3,605` rendered, `1` chunk cached; `v1-gpu` uncached ~`721 s`) | `643.3 s` (`3,605/3,605` rendered uncached) |
| 15-Frame Parity (PSNR / SSIM) | **Avg `47.09 dB`** (min `41.67 dB` @ `50.5 s`) | **Avg SSIM `0.99490`** (min `0.98845` @ `50.5 s`) |

### Visual Highlights

![Final video overview contact sheet](../assets/test-video-sheet-overview.jpg)

| Quick Effect Combo (`Zoom + Highlight + SFX`) | AI Element 1 (`Pointer Memory Diagram`) |
|---|---|
| ![Quick Effect Zoom + Highlight + SFX](../assets/test-video-combo.jpg) | ![AI Element 1: Pointer Memory Diagram](../assets/test-video-ai-element-1.jpg) |

| AI Element 2 (`Dereference Badge`) | Stage-Tracked `Arrow` + Fixed Captions |
|---|---|
| ![AI Element 2: Dereference Badge](../assets/test-video-ai-element-2.jpg) | ![Stage-tracked Arrow and fixed captions](../assets/test-video-captions.jpg) |

![Before vs After review fixes](../assets/test-video-before-after.jpg)

---

## 2. Timeline of the Run

| Step | Wall-Clock Time | What Happened & What Went Wrong |
|---|---:|---|
| 1. Claim & baseline checks | ~1 min | Claimed `T-0012`, verified `qwen4-35b-a3b` on `:8081`, baseline `llm-requests.jsonl` = `90` lines. |
| 2. Footage scouting & cut | ~3 min | Sampled `11.pointers.mp4` every `10 s`, cut `00:15–02:15` (`120 s`) to `cut.mp4`, sampled every `2.5 s`. |
| 3. Timed script & Kokoro TTS | ~4 min (TTS: `25.2 s`) | First 20-line draft had 4 lines >`0.5 s` late (`46.7 s` TTS). Tightened lines 1–3 & 19; rerun took `25.18 s`, `119.35 s` total, `0` late >`0.5 s`. |
| 4. Ingest (`cls_sidecar.ingest`) | `104.8 s` | Proxy `8.9 s`, audio `2.8 s`, shots `2.5 s`, Parakeet ASR `14.7 s`, RapidOCR `70.7 s`. Parakeet garbled `C++` → `C.` / `C<unk>`, `std::cout` → `STD, count.`, `g++` → `G`. |
| 5. Local Qwen Planner (`prototype.py`) | `1435.4 s` (`23m 55s`) | Planning `916.0 s`, baseline render `516.6 s` (`3,600` frames @ `7.06 fps`). Pacing top-up round 1 timed out at `240 s` daemon limit while Qwen's retry finished 15 s later (`258 s` total), discarding its output. |
| 6. Studio Pass A + B (UI editing) | ~26 min | Generated ambient BGM (`-18.0 LUFS`), ran Studio on `:4175` (`CLS_AI=qwen`, leaving external `:4173/:4174` untouched). Ran 8 Assistant requests (5 applied, 2 discarded, 1 failed), 2 AI Element Designer calls (`46 s`, `18 s`), 4 Quick Effects (2 combos, 2 solo), and 18 transcript captions (9 segments manually fixed). |
| 7. GPU v1 Export & Blocker Fix | ~12m 10s + fix | All 13 chunks rendered (`11m 53s`), then failed at audio mix with `Error : Invalid argument`: `envExpr()` in `pipeline2.ts` generated ~280 linearly nested `if()` calls for 47 ducking keyframes, exceeding FFmpeg's `av_expr_parse` recursion limit. Fixed `envExpr()` to a balanced binary tree, added `app/test/env-expr.test.mts`, and completed `v1-gpu.mp4` (`7.8 s` cached mux). |
| 8. Strict Review of `v1-gpu.mp4` | ~5 min | Inspected all 8 2 fps contact sheets (`qa/review-v1/`), `ebur128`, `astats`, `silencedetect`, caption diff, and `A2` SFX timing. Found 10 visual issues and 3 remaining caption ASR typos. |
| 9. Fix Pass (Assistant → Manual) | ~18 min | Tried 5 fixes via AI Assistant (`0/5` usable: 4 cut sequence time instead of deleting overlay clips; 1 hung >`135 s`). Applied all 10 visual & caption fixes manually in the Studio UI. |
| 10. Final GPU Export (`final-gpu.mp4`) | `630.8 s` (`10m 31s`) | Re-rendered `3,300/3,605` frames (`1` chunk cached, `h264_nvenc`, `angle`, `1` thread due to low free RAM), `-14.7 LUFS`. Verified all 8 `qa/review-v2/` sheets. |
| 11. Final CPU Export (`final-cpu.mp4`) | `643.3 s` (`10m 43s`) | Started `CLS_FORCE_CPU=1` server on `:4176`, rendered `3,605/3,605` frames uncached via `h264_mf` + `swangle`, `-14.7 LUFS`. |
| 12. Parity & Report Assets | ~4 min | Verified `47.09 dB` avg PSNR / `0.99490` avg SSIM across 15 matched frames; extracted 6 curated JPEGs to `docs/assets/`. |

---

## 3. Every AI Request

Every completed response (20/20) ran on **local Qwen4-35B-A3B** with **0 cloud requests**.  
*(Observability finding: `sidecar` logs every call to `D:\ChumpsLabStudio\logs\llm-requests.jsonl` [lines 91–96 below], whereas `app/server/llm.ts` for the Studio Assistant and Element Designer does **not** write to `llm-requests.jsonl`, so UI latencies/outcomes below come from live observation and UI readouts, and token counts for Node calls are unavailable.)*

| # | Path | Request / Brief | Model | Latency | Tokens (in / out) | 1st Try? | Repaired? | Outcome |
|---:|---|---|---|---:|---:|:---:|:---:|---|
| 1 | Planner (beats) | Beat sheet over 227 words | `qwen4-35b-a3b (local)` | `56.11 s` | `3,981 / 1,353` | Yes | No | `19` beats created |
| 2 | Planner (visuals, try 1) | Visual plan over 19 beats & OCR | `qwen4-35b-a3b (local)` | `197.91 s` | `25,432 / 2,880` | No | Yes | Retried internally |
| 3 | Planner (visuals, try 2) | Visual plan retry | `qwen4-35b-a3b (local)` | `284.36 s` | `25,447 / 5,864` | — | Yes | `33` visuals planned (`21` layers, `8` zooms) |
| 4 | Planner (top-up r1, try 1) | Pacing top-up for `9` short beats | `qwen4-35b-a3b (local)` | `116.32 s` | `14,772 / 1,200` | No | Yes | Retried internally |
| 5 | Planner (top-up r1, try 2) | Top-up r1 retry | `qwen4-35b-a3b (local)` | `142.01 s` | `14,787 / 1,969` | — | — | **Discarded**: finished after `240 s` thread timeout |
| 6 | Planner (top-up r2) | Pacing top-up for `1` remaining beat | `qwen4-35b-a3b (local)` | `31.06 s` | `5,671 / 176` | Yes | No | Planned `b19v2` meme (`None` → dropped) |
| 7 | Assistant (Pass A #1) | `t=1s`, Vision OFF: `"Change the opening title text from 'Pointers in C' to 'Pointers in C++'"` | `Qwen4-35B-A3B (local)` | `18.4 s` | *(not logged)* | Partial | No | **Applied**, but added a *new* Title on `V6` instead of editing existing `V5` Title |
| 8 | Assistant (Pass A #2) | `t=22s`, Vision **ON**: `"Zoom in on the line 'int *ptr = &var;' around 22 seconds for 3 seconds"` | `Qwen4-35B-A3B (local)` | `~45.3 s` | *(not logged)* | No | No | **Discarded**: zoomed on `Zoom` at `10.50 s` for `1.60 s` (wrong time/clip) |
| 9 | Assistant (Pass A #3) | `t=63s`, Vision OFF: `"Cut the brief dead pause between 62 and 64 seconds"` | `Qwen4-35B-A3B (local)` | `~29.5 s` | *(not logged)* | Partial | No | **Applied**: single razor cut at `63.00 s` instead of removing `[62, 64]` range |
| 10 | Assistant (Pass A #4) | `t=10s`, Vision OFF: `"Make the background music track duck under the narration dialogue"` | `Qwen4-35B-A3B (local)` | `~30.3 s` | *(not logged)* | Yes | No | **Applied**: `Ducked A3 during speech on A1` (`47` keyframes) |
| 11 | Assistant (Pass A #5) | `t=65s`, Vision OFF: `"Add a bold section title saying 'COMPILE & RUN' at 65 seconds for 2.5 seconds"` | `Qwen4-35B-A3B (local)` | `8.7 s` | *(not logged)* | Yes | No | **Applied**: placed `Title` on `V5` at `65.00 s` (`2.50 s`) |
| 12 | Assistant (Pass A #6) | `t=39s`, Vision **ON**: `"Make this part around 37 to 44 seconds punchier"` | `Qwen4-35B-A3B (local)` | `14.8 s` | *(not logged)* | Yes | No | **Applied**: `PopImage` 150% speed + Cross Dissolve (`Rendered frame review` missing from `Checked`) |
| 13 | Assistant (Pass A #7) | `t=46s`, Vision OFF: `"Remove or separate the overlapping zoom around 45.6 seconds so zooms don't stack"` | `Qwen4-35B-A3B (local)` | `~24.0 s` | *(not logged)* | No | No | **Discarded**: proposed razor cut at `46.00 s` |
| 14 | Assistant (Pass A #8) | `t=72s`, Vision OFF: `"Add a whip blur transition at 12.4 seconds when it switches to VS Code, and highlight the terminal output around 72 seconds"` | `Qwen4-35B-A3B (local)` | `~31.5 s` | *(not logged)* | No | No | **Failed preview**: `"Clip b2cam1 is off screen at 72.00 s."` |
| 15 | Element Designer (#1) | `t=8s, 4s`: `"An animated memory diagram with two boxes side by side: var holding 10 at address 0x7ff, and ptr storing 0x7ff with an arrow pointing to var"` | `Qwen4-35B-A3B (local)` | `46 s` | *(not logged)* | Yes | Unknown | **Added**: `"Pointer Memory Diagram"` (`Address`, `Value` params) |
| 16 | Element Designer (#2) | `t=104s, 4s`: `"An animated dereference badge showing *ptr following an arrow to reveal the glowing number 10"` | `Qwen4-35B-A3B (local)` | `18 s` | *(not logged)* | Yes | Unknown | **Added**: `"Dereference Badge"` (`Value`, `Glow`, `Speed` params) |
| 17 | Assistant (Fix #1) | `t=1s`: `"Delete the 'Title · Pointers in C' clip on V5 at 0 seconds"` | `Qwen4-35B-A3B (local)` | ~`12 s` | *(not logged)* | No | No | **Discarded**: proposed `Removed 0.33 s starting at 0.00 s` (sequence cut) |
| 18 | Assistant (Fix #2) | `t=22s`: `"Delete the CodeBlock clip on V4 at 21.4 seconds"` | `Qwen4-35B-A3B (local)` | `11.8 s` | *(not logged)* | No | No | **Discarded**: proposed `Removed 0.60 s starting at 21.40 s` (shortened sequence) |
| 19 | Assistant (Fix #3) | `t=72s`: `"Delete the UILabel clip on V2 at 71.9 seconds"` | `Qwen4-35B-A3B (local)` | `11.6 s` | *(not logged)* | No | No | **Discarded**: proposed `Removed 0.10 s starting at 71.90 s` (sequence cut) |
| 20 | Assistant (Fix #4) | `t=46s`: `"Delete the Zoom clip on V3 at 45.6 seconds"` | `Qwen4-35B-A3B (local)` | `11.1 s` | *(not logged)* | No | No | **Discarded**: proposed `Removed 0.10 s starting at 45.60 s` (sequence cut) |
| 21 | Assistant (Fix #5) | `t=115s`: `"Move the KineticWord 'Address vs Value' at 115 seconds higher up to Y 25% so it doesn't overlap the bottom captions"` | *(timed out)* | `>135.3 s` | *(not logged)* | No | No | **Timed out** in `Thinking…` (fixed manually) |

---

## 4. Issues Table

| Severity | What Happened | How to Reproduce | Suspected File | Fixed? |
|---|---|---|---|---|
| **Blocker** | **Export crashes with `Error : Invalid argument` when music track is ducked** (`47` keyframes → ~`280` linearly nested `if(lt(t,...))` expressions exceed FFmpeg's `av_expr_parse` recursion limit). | Duck `A3` under dialogue (`47` keyframes) via Assistant, then export with `-loudness -14`. | `engine/scripts/lib/pipeline2.ts` (`envExpr`) | **Fixed** (`657d76e`, balanced binary tree $O(\log N)$ + `app/test/env-expr.test.mts`) |
| **Major** | **AI Assistant turns overlay-clip deletion requests into sequence time cuts** (`4/4` fix attempts removed `0.10–0.60 s` from the whole timeline instead of deleting the target clip on `V2`–`V5`). | Ask `"Delete the CodeBlock clip on V4 at 21.4 seconds"`. | `app/shared/intents.ts`, `app/server/intent-assistant.ts` | Not fixed (held by Codex `T-0003`; fixed clips manually in video) |
| **Major** | **AI Assistant `"Change title text..."` adds a duplicate overlapping Title** instead of editing the existing `Title` clip, causing double titles (`0–3.5 s`). | Ask `"Change the opening title text from 'Pointers in C' to 'Pointers in C++'"` at `t=1s`. | `app/server/intent-assistant.ts`, `app/server/intent-compiler.ts` | Not fixed (held by Codex `T-0003`; deleted duplicate manually) |
| **Major** | **AI Assistant failed multi-step highlight (`b2cam1 is off screen at 72.00 s`)** and targeted wrong time (`10.50 s` instead of `22 s`) on zoom request even with Vision ON. | Request highlight at `72 s` or zoom at `22 s` on `_qa-video-pointers`. | `app/server/intent-assistant.ts`, `app/server/intent-context.ts` | Not fixed (held by Codex `T-0003`) |
| **Major** | **AI Assistant hung `>135 s` on a clip-reposition request** (`"Move the KineticWord ... higher up to Y 25%"`). | Send reposition prompt at `t=115s` in AI Assistant panel. | `app/server/intent-assistant.ts`, `app/server/llm.ts` | Not fixed (held by Codex `T-0003`; moved manually) |
| **Major** | **Planner emitted an empty/broken `CodeBlock` (`21.42–24.01 s`)** that drew a mostly-blank dark card over VS Code while typing. | Run `prototype.py` on `_qa-video-pointers` (`b4` `CodeBlock` entry in `prototype_report.md` has blank label/code). | `sidecar/src/cls_sidecar/planner.py`, `compiler.py` | Not fixed (held by Codex; deleted in video) |
| **Major** | **Planner `KineticWord` (`Address vs Value` at `115 s`) and `UILabel` (`112 s`) collided with bottom burned captions**, making `"ADDRESS VS VALUE"` nearly unreadable. | Export with burned captions (`Bottom`) on planner's `b19` `KineticWord` placement. | `sidecar/src/cls_sidecar/compiler.py` | Not fixed (held by Codex; moved `KineticWord` to `Y=25%` manually) |
| **Major** | **Pacing top-up round 1 discarded valid Qwen work (`258 s` total vs `240 s` thread timeout)**, leaving `13` pacing gaps `> 4 s` in the timeline. | Run `prototype.py --replan` on local Qwen when `9` beats need top-up. | `sidecar/src/cls_sidecar/prototype.py` | Not fixed (held by Codex) |
| **Major** | **Kokoro + Parakeet ASR mangled C++ tokens**: `"C++"` → `"C."` / `"C<unk>"` (causing opening title `"Pointers in C"`!), `"std::cout"` → `"STD, count."`, `"endl"` → `"Endle"`, `"g++"` → `"G"`. | Synthesize C++ script with `cls_sidecar.tts` (Kokoro) and transcribe with `cls_sidecar.asr`. | `sidecar/src/cls_sidecar/tts.py`, `asr.py` | Not fixed (documented; fixed all 18 captions manually) |
| **Major** | **Node server (`app/server/llm.ts`) does not log to `logs/llm-requests.jsonl`**, so Assistant and Element Designer token counts/latencies are missing from the ledger. | Run any Assistant or Element Designer request in Studio UI and check `D:\ChumpsLabStudio\logs\llm-requests.jsonl`. | `app/server/llm.ts` | Not fixed (held by Codex `T-0003`) |
| **Minor** | **Export UI mislabels `h264_mf` as `"x264 on CPU"` / `"Auto (CPU x264)"`** under `CLS_FORCE_CPU=1` even though `/api/v2/system` reports `h264_mf` and `final-cpu.mp4.report.json` uses `h264_mf`. | Start server with `CLS_FORCE_CPU=1` and open Export screen. | `app/src/pro/ExportMode.tsx` | Not fixed (discovered during CPU export) |
| **Minor** | **Export UI has no "Use cache" toggle**, so re-running an uncached export requires clearing `cache/seq-chunks` or calling the API directly. | Open Export screen and look for cache control. | `app/src/pro/ExportMode.tsx` | Not fixed |
| **Minor** | **`Rendered frame review` omitted from `Checked` line** on Assistant Request 6 (`t=39s`) even when the checkbox was checked. | Check `Review rendered frames` and ask `"Make this part around 37 to 44 seconds punchier"`. | `app/server/assistant2.ts`, `app/server/intent-frame.ts` | Not fixed (held by Codex `T-0003`) |
| **Minor** | **Effects workspace crushes Program Monitor to ~`196 px`** at `1680×960` until manually dragging the panel splitter. | Switch to Effects workspace in a `1680×960` window. | `app/src/pro/Shell.tsx` | Not fixed |
| **Minor** | **Create Captions first `Generate` click was a silent no-op** (`No captions yet` stayed after closing popover; second click created 18 captions). | Open Text → Captions → Create captions from transcript → Generate. | `app/src/pro/panels/Text.tsx` | Not fixed |
| **Minor** | **Single-click `Slide Title + Whoosh` defaulted to `W: 80.0%`**, spanning across code; `Graphics Templates` textarea swallows `Alt+Shift+7` workspace shortcut. | Click `Slide Title + Whoosh` on Program Monitor; press `Alt+Shift+7` while focused in Design textarea. | `app/src/pro/quick.ts`, `app/src/pro/panels/Graphics.tsx` | Not fixed (held by T-0009 / Codex) |
| **Minor** | **Planner placed a `0.80 s` micro-zoom (`45.62 s`) right before `46.42 s` zoom** (whiplash), a `17.2 s` header over VS Code tabs (`13.18 s`), and a breadcrumb `UILabel` (`programs > C pointers.cpp > mai`) for `"terminal output"`. | Run `prototype.py` on `11.pointers.mp4` (`00:15–02:15`). | `sidecar/src/cls_sidecar/planner.py`, `compiler.py` | Not fixed (held by Codex; fixed in video) |

---

## 5. The Experience as an Editor

### What Felt Good
- **Quick Effects Combos (`Zoom + Highlight + SFX`, `Slide Title + Whoosh`) and stage-space tracking:** Dragging `Zoom + Highlight + SFX` around `int var = 10;` dropped the highlight underneath the zoom plus synchronized `whoosh_short` + `knock` on `A2` in one step. Even better, placing an `Arrow` at `88 s` right before the planner's `89.4 s` zoom made the arrow track smoothly onto `0xf2817ffda4` inside the zoom (`test-video-captions.jpg`).
- **Music Ducking via Assistant:** Asking `"Make the background music track duck under the narration dialogue"` worked first try (`47` keyframes on `A3`, `-14 dB` under speech, `0 dB` in gaps). Once the `envExpr` blocker was fixed, the final `-14.7 LUFS` mix sounded clean and intelligible with zero clipping (`-2.3 dBFS`).
- **AI Element Designer:** Both briefs (`Pointer Memory Diagram` in `46 s`, `Dereference Badge` in `18 s`) compiled on the first attempt with usable tweakable params (`Address`, `Value`, `Glow`, `Speed`), though `Pointer Memory Diagram`'s `var`/`ptr` labels sat slightly above the box border.
- **GPU vs. CPU Parity:** Once chunks rendered, `final-gpu.mp4` (`h264_nvenc` + `angle`) and `final-cpu.mp4` (`h264_mf` + `swangle`) matched at `47.09 dB` average PSNR and identical `-14.7 LUFS` audio.

### What Was Frustrating & Missing
- **Assistant edits vs. Assistant fixes:** The Assistant is great at additive requests (`"Add a bold section title..."`, `"Make the background music duck..."`), **terrible at surgical repairs**. When asked to delete specific overlay clips (`V2`–`V5`), all 4 attempts tried to cut `0.10–0.60 s` out of the entire sequence timeline! Every single review fix (`10/10`) ultimately had to be done **by hand** (`0/5` Assistant fixes applied).
- **Local Qwen Planner Latency & Stalls:** Planning took `916 s` (`15.3 min`) for a 2-minute clip, `topup` round 1 wasted `240 s` before timing out right before Qwen finished, and `prototype.py` + `v1-gpu` + `final-gpu` + `final-cpu` took ~45 minutes of rendering combined because low free RAM (with Qwen holding ~7 GB VRAM / system memory tight) forced `concurrency = 1` on Chrome exports.
- **No Way to Edit Text Content Inline on Overlays Without Clicking Into Effect Controls, & Crushed Effects Layout:** At `1680×960`, switching to Effects left the Program Monitor `196 px` wide, making box dragging impossible until manually resizing panes. Also, `Element` clips default to `4.0 s` on `V2` (below `V3` zooms!), so our `104 s` element got zoomed/clipped at `107.16 s` until we trimmed it manually.
- **Planner Blind Spots:** The planner trusts ASR blindly (`"Pointers in C"` title from missing `"++"`), picks VS Code's top breadcrumb bar (`programs > C pointers.cpp > mai`) when asked for terminal output, spawns an empty `CodeBlock` card, and stacks overlays right behind bottom captions.

---

## 6. Final Score & Top 5 Improvements

**Score as a YouTube upload: `6.5 / 10`**

- **Visuals & Clarity (`6/10`):** After manual cleanup, code zooms, stage-tracked arrows, custom vector diagrams, and right-aligned titles are genuinely watchable and clear. Without manual fixes, `v1-gpu` would have scored `4/10` due to duplicate titles, blank `CodeBlock`, breadcrumb labels, and caption-occluded `ADDRESS VS VALUE`.
- **Audio & Sound Design (`8/10`):** Clean `-14.7 LUFS` mix, `-2.3 dBFS` peak, solid music ducking, well-synced SFX (`37` hits). Docked slightly for Kokoro's `"C++"` / `"std::cout"` / `"g++"` pronunciation quirks.
- **Captions (`7/10`):** Accurate and clean *after* manually fixing 12 ASR errors across 18 segments; out-of-the-box transcript captions would have embarrassed a C++ channel (`"STD, count"`, `"Endle"`, `"Pointers in C"`).
- **Pacing (`5.5/10`):** `27+` visual events across 120 s hit key moments, but `13` gaps `> 4 s` remain (especially `18–28 s` and `33–40 s` after removing the broken `CodeBlock`) because the planner's top-up timed out.

### Top 5 Things That Would Raise This Score to `8.5+`
1. **Give the AI Assistant `delete_clip` / `set_clip` / `move_clip` intents** (scoped by track/name/time) so `"Delete the CodeBlock on V4"` deletes the overlay clip instead of cutting sequence time.
2. **Teach the planner & compiler a Caption Safe Zone** (keep `KineticWord`, `UILabel`, and `Title` above `y = 75%` when captions are enabled) and drop/reject empty `CodeBlock` specs at compile time.
3. **Add a pronunciation dictionary / code-token pre-pass before Kokoro & Parakeet** (`C++` → `"C plus plus"`, `std::cout` → `"standard c out"`, `g++` → `"g plus plus"`, plus post-ASR vocabulary restoration from `script.json` / `ocr.json`).
4. **Prevent `Element` designer clips from landing underneath `V3` zooms** (route `space: 'screen'` elements above the zoom track, matching `CreatorTitles`, and size `SlideTitle` single-click defaults cleanly instead of `W: 80%`).
5. **Fix the Effects workspace default split + Export UI polish** (give Program Monitor minimum ~35% width, display actual `h264_mf` vs `libx264` encoder in `ExportMode.tsx`, add a `"Use chunk cache"` checkbox, and log Node `llm.ts` requests to `llm-requests.jsonl`).
