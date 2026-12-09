# Chumps Lab Studio Extended Product-Tour Launch Video (`T-0051`)

This **2:50 (`170.50 s`) extended product tour** was planned, scripted, edited, mixed, and audited **inside Chumps Lab Studio itself** (`D:\ChumpsLabStudio\projects\launch-chumps-lab-studio`, sequence **`Launch Extended 16x9`** / `seq3`) with **Antigravity acting as the sole AI editor**. The original `86.80 s` 16:9 launch video (`seq1`) and `42.00 s` 9:16 vertical cut (`seq2`) from [`T-0024`](launch-video.md) remain completely untouched in the same project.

Per task constraints, **zero LLM calls** were made to local Qwen (`:8081`), OpenRouter, `/api/v2/assistant`, `/api/elements/design`, or `/api/replan`. Offline speech models only (Kokoro TTS + Parakeet CPU ASR) produced narration and word timings. Every programmatic edit went through `POST /api/v2/ops` (`X-Studio: 1`, `dryRun: true` first, `author: 'ai'`, descriptive `note`), paired with interactive headless Chrome UI passes (Quick Effects `Flash` + 91-region Essential Sound auto-ducking) and `1920×1080` headless Chrome feature captures on `CLS_WEB_PORT=4174`.

---

## 1. Final Renders & Export Metrics

Both final renders live on `D:` under `D:\ChumpsLabStudio\renders\launch\`:

| Output | Path | Resolution & FPS | Duration (Frames) | Size (`ffprobe` Bitrate) | Encoder (`concurrency`, GL, Cache) | Export Time | Loudness / Peak (`ebur128`) |
|---|---|---|---|---|---|---|---|
| **GPU Extended 16:9** | `D:\ChumpsLabStudio\renders\launch\chumps-lab-studio-launch-extended-1080p-gpu.mp4` | `1920×1080`, `30 fps` | `170.50 s` (`5115 f`) | `63.58 MiB` (`66.67 MB`, `3128.2 kbps`) | `h264_nvenc` (`concurrency: 6`, `angle`, `18` chunks, `3000` rendered) | `242.4 s` (`.report.json`) / `243.5 s` HTTP | `-14.6 LUFS`, `2.7 LU`, `-2.4 dBFS` |
| **CPU Extended 16:9** | `D:\ChumpsLabStudio\renders\launch\chumps-lab-studio-launch-extended-1080p-cpu.mp4` | `1920×1080`, `30 fps` | `170.50 s` (`5115 f`) | `81.86 MiB` (`85.83 MB`, `4027.4 kbps`) | `h264_mf` (`concurrency: 6`, `angle`, uncached `5115` rendered) | `384.9 s` (`.report.json`) / `386.0 s` HTTP | `-14.6 LUFS`, `2.7 LU`, `-2.4 dBFS` |

> **GPU vs CPU Parity & ASR Checks (`ffprobe`, `ffmpeg psnr`, `ebur128`, `cls_sidecar.asr`):**
> - **Full-stream PSNR (`h264_nvenc` vs `h264_mf` across all `5115` frames):** **`48.93 dB` average** (`Y: 48.54`, `U: 49.61`, `V: 50.02`, `min: 42.31`, `max: 87.16`).
> - **Spot PSNR (6 feature timestamps):** `t=37.5s` **`51.24 dB`** · `t=68.9s` **`51.19 dB`** · `t=83.8s` **`49.73 dB`** · `t=102.2s` **`47.74 dB`** · `t=129.0s` **`53.49 dB`** · `t=149.8s` **`53.05 dB`**.
> - **Audio loudness match:** GPU and CPU renders match identically at **`-14.6 LUFS`** integrated loudness, **`2.7 LU`** range, and **`-2.4 dBFS`** true peak.
> - **Parakeet CPU ASR on GPU audio:** `170.52 s` audio transcribed in `19.56 s` (`RTF 0.115`, peak commit `1.75 GB`), confirming intelligible speech pacing and technical pronunciation across all 25 lines.

### Extracted 1080p Feature Stills (`docs/assets/launch-ext-*.jpg`)

| Trim Tools & F1 Shortcuts (`t = 37.5 s`) | Color Workspace · Lumetri & 4 Scopes (`t = 68.9 s`) |
|---|---|
| ![Trim Tools and Timeline Panels](../assets/launch-ext-trim-shortcuts.jpg) | ![Lumetri Color Grading and Four Live Scopes](../assets/launch-ext-color-scopes.jpg) |

| Audio Workspace & Essential Sound Ducking (`t = 83.8 s`) | Karaoke Caption Style Demo (`t = 102.2 s`) |
|---|---|
| ![Audio Track Mixer, Meters and Essential Sound Ducking](../assets/launch-ext-audio-ducking.jpg) | ![Karaoke Highlight Caption Style Over Program Playback](../assets/launch-ext-captions-karaoke.jpg) |

| Strict Offline Mode (`CLS_OFFLINE=1`) (`t = 129.0 s`) | OpenTimelineIO (`.otio`) Handoff (`t = 149.8 s`) |
|---|---|
| ![Strict Offline Mode Shield Diagram](../assets/launch-ext-offline-shield.jpg) | ![OpenTimelineIO Export Confirmation in Export Mode](../assets/launch-ext-otio-export.jpg) |

---

## 2. Voiceover Script, Pronunciation Fixes & Extended Music

- **Voice synthesis:** Offline Kokoro CPU (`python -m cls_sidecar.tts --voice am_michael --rate 1.13`), `25` lines reaching `167.50 s` (`max late_by: 0.44 s`, zero lines > `0.50 s` late).
- **ASR word timestamps:** Downsampled `narration.wav` to `16 kHz` mono PCM and ran offline Parakeet CPU int8 (`python -m cls_sidecar.asr --cpu --int8`, `168.5 s` audio in `13.07 s`, `RTF 0.078`), generating `D:\ChumpsLabStudio\cache\launch-assets\vo-extended\words.json`.
- **Pronunciation & caption normalization:** TTS input used phonetic `"Kwen"`, `"Open Timeline I O"`, `"S R T"`, `"C C zero"`, and `"minus fourteen LUFS"`, while `normalizeExtendedWords()` in [`app/scripts/launch-ext-edit.mts`](../../app/scripts/launch-ext-edit.mts) normalized caption tokens to `"Qwen"`, `"OpenTimelineIO"`, `".srt"`, `"CC0"`, `"-14 LUFS"`, `"Lumetri"`, `"Parakeet"`, `"H.264"`, `"for 21"`, and `"Browse 206 CC0"`.
- **Extended CC0 music (`app/scripts/launch-music.mts`):** Generated `171.50 s` (`32.93 MB`) deterministic CC0 stereo 48 kHz WAV underscore (`D:\ChumpsLabStudio\cache\launch-assets\launch-music-extended.wav`), preserving the hook dip (`0..2.4 s`), snap lift, mellow Rhodes progression (`Dm9 → Fmaj7 → Bbmaj7 → C6`), and closing fade-out.

### Full 25-Line Spoken Script (`167.50 s` narration / `170.50 s` timeline)

| # | Wanted (s) | Kokoro Start (s) | Spoken Line (TTS Input) |
|---|---|---|---|
| 1 | `0.15` | `0.15` | Raw screen recordings are boring. |
| 2 | `2.35` | `2.42` | Until they aren't. |
| 3 | `4.10` | `4.10` | Making faceless tech videos eats hours. |
| 4 | `6.90` | `6.90` | Zooms, sound effects, captions, colour grading, and audio ducking, all before you ever publish. |
| 5 | `13.10` | `13.10` | Meet Chumps Lab Studio. A Premiere-style video editor with AI built in, made for screen-recording tutorials. |
| 6 | `20.70` | `20.70` | Eight workspaces, fifteen tools, thirty-four video effects, twenty-one combos, and one command layer. |
| 7 | `28.40` | `28.40` | Cut on a multi-track timeline using the panels and shortcuts you already know. |
| 8 | `33.60` | `33.60` | Use Ripple, Roll, Slip, Slide, Rate Stretch, Razor, and Trim Mode. Press F one for the full shortcut map. |
| 9 | `42.10` | `42.10` | Open Quick Effects for twenty-one motion-plus-sound combos. |
| 10 | `46.30` | `46.30` | Drag a box for a live zoom preview, placing zoom, spotlight, and synced audio in one undo step. |
| 11 | `54.10` | `54.10` | Browse two hundred and six C C zero sound effects by role, or tweak colour and timing in Effect Controls. |
| 12 | `62.60` | `62.60` | Switch to Color mode for full Lumetri grading: Basic Correction, creative looks, curves, and colour wheels. |
| 13 | `70.20` | `70.20` | Live Waveform, RGB Parade, Vectorscope, and Histogram update as you drag — plus a Clip Grid to copy grades. |
| 14 | `79.60` | `79.60` | Jump to the Audio workspace to balance tracks, target minus fourteen LUFS, and auto-duck music with Essential Sound. |
| 15 | `88.80` | `88.80` | Edit video like a document in the Text panel: highlight transcript words and press Delete to ripple-cut. |
| 16 | `96.80` | `96.80` | Generate captions in one click — pop words, subtitle lines, or karaoke highlighting — or export S R T. |
| 17 | `104.80` | `104.80` | Here is real proof. Plain screen recording on the left. |
| 18 | `108.60` | `108.60` | On the right, an AI-planned edit: animated counter, karaoke captions, zooms, blur, colour wipe, highlight, and arrow. |
| 19 | `118.40` | `118.40` | Everything runs locally on your own machine: local Kwen model, local Parakeet transcription, local rendering. |
| 20 | `125.90` | `125.90` | Turn on Strict Offline Mode, and the server, sidecar, and desktop app block every outbound connection. |
| 21 | `133.50` | `133.50` | Every change from UI, AI, or scripts flows through fifty-one typed ops with single-step undo. |
| 22 | `140.10` | `140.34` | Export monitor-matched H two-sixty-four on GPU or CPU, normalized to minus fourteen LUFS. |
| 23 | `147.20` | `147.64` | Finish in Premiere Pro or DaVinci Resolve with Open Timeline I O export: clips, transitions, markers, and S R T captions. |
| 24 | `156.60` | `156.89` | In fact, this entire product tour was edited inside Chumps Lab Studio itself. |
| 25 | `162.30` | `162.36` | Premiere's timeline. AI's first cut. On your own machine. Try it at the link below. |

---

## 3. Custom `Generated` Elements, Captures & 12-Beat Shot List

### Three New `Generated` Elements (`app/scripts/launch-ext-elements.mts`)

Re-exports the 4 `Generated` specs from [`launch-elements.mts`](../../app/scripts/launch-elements.mts) (`ChumpsLabWordmark`, `EditingHoursClock`, `LocalStackDiagram`, `OpsCommandPulse`) and adds 3 new animated specs. All **7 / 7 specs** pass `ElementSpec.parse()` and `checkSpec()` with **0 errors, 0 warnings**:

1. **`FeatureTourCounters`** (`780×260` viewBox) — Four animated cards (`8 WORKSPACES · 15 TOOLS`, `34 VIDEO + 14 AUDIO FX`, `21 COMBOS · 206 CC0 SFX`, `51 TYPED OPS · 1 UNDO`).
2. **`StrictOfflineShield`** (`840×280` viewBox) — Animated shield showing `CLS_OFFLINE=1` across `NODE SERVER · offline.ts`, `SIDECAR · offline.py`, and `DESKTOP APP · Electron`, allowing `127.0.0.1 / Qwen` while blocking all outbound network calls.
3. **`OtioHandoffDiagram`** (`840×260` viewBox) — Animated flow from `CHUMPS LAB` (`Cuts · Speed · Markers`) → `.OTIO` (`+ .SRT & manifest`) → `PREMIERE PRO` & `DAVINCI RESOLVE`.

### Seven New Headless Chrome `1920×1080` Captures (`app/scripts/launch-ext-record.mts`)

Recorded against a throwaway copy `D:\ChumpsLabStudio\projects\_qa-launch-ext` of `showcase` on port `4174` (never touching real projects or the desktop) and stored in `D:\ChumpsLabStudio\cache\launch-footage-ext\`:

- `09-trim-shortcuts.mp4` (`15.033 s`, `0.94 MB`): Switching trim tools (`B`, `N`, `Y`, `U`, `R`, `C`), two-up Trim Mode drag, and `F1` Keyboard Shortcuts map.
- `10-combos-sfx.mp4` (`13.333 s`, `1.05 MB`): Quick Effects Combos drag preview + spotlight combo placement + Sounds browser (`206` CC0 SFX across `42` roles).
- `11-color-scopes.mp4` (`14.800 s`, `1.20 MB`): Color workspace grading live footage with Lumetri panels (`Basic`, `Creative`, `Curves`, `Wheels`), 4 live Scopes (`Waveform`, `RGB Parade`, `Vectorscope`, `Histogram`), and `Copy Grade` / `Paste Grade` in Color Clip Grid.
- `12-audio-ducking.mp4` (`7.867 s`, `0.51 MB`): Audio workspace Track Mixer (`-14 LUFS`), Meters, and Essential Sound music ducking.
- `13-text-captions.mp4` (`13.933 s`, `0.87 MB`): Text panel word selection + `Extract Selection` ripple cut (`1.60 s`) + `Create Captions` (`Export SRT`).
- `14-otio-export.mp4` (`6.933 s`, `0.19 MB`): Export mode click on `OpenTimelineIO (.otio)` with the status confirmation bar.
- `15-about-hardware.mp4` (`7.200 s`, `0.23 MB`): About & Hardware modal (`RTX 5050` / `Qwen4-35B-A3B` / `Parakeet` / `Kokoro`).

### 12-Beat Extended Shot List (`seq3`, `Launch Extended 16x9`, `0.00–170.50 s`)

| Beat & Marker | Time (s) | Featured Capabilities & Visuals (`V1`–`V6`) | Audio & SFX (`A1`–`A4`) |
|---|---|---|---|
| **1. Hook** | `0.00–4.00` | Genuine raw `showcase` IDE (`RAW SCREEN RECORDING`) → `2.35s` `Flash` + `Glitch` + `SlideTitle` (`UNTIL THEY AREN'T.`) snapping into edited `showcase`. | `riser`, `impact`, `whoosh_short` |
| **2. Problem** | `4.00–13.00` | Dimmed raw footage (`-0.75` exposure) + `TiltedLabel` + `EditingHoursClock` → `whip` into `02-timeline-edit.mp4` + `StrikeReplace` (`HOURS OF MANUAL EDITS` → `ONE STUDIO WORKFLOW`). | `tock` ×3, `whoosh_short`, `pop` |
| **3. Reveal & Scope** | `13.00–28.20` | `ChumpsLabWordmark` → `01-home.mp4` + `LowerThird` → blurred UI + `FeatureTourCounters` (`8` workspaces, `15` tools, `34` video/`14` audio FX, `21` combos, `206` SFX, `51` ops). | `riser`, `bloom`, `chime`, `blip`, `confirm` |
| **4. Trim & Shortcuts** | `28.20–42.00` | `02-timeline-edit.mp4` zoomed onto tracks/tools → `09-trim-shortcuts.mp4` demonstrating Ripple, Roll, Slip, Slide, Rate Stretch, Razor, two-up Trim Mode, and `F1` shortcut map. | `whoosh_short`, `blip`, `pop` |
| **5. Combos, 206 SFX & EC** | `42.00–62.40` | `03-combo-place.mp4` zoomed into dashed live zoom box preview → `10-combos-sfx.mp4` (Combo one-undo placement + `206` CC0 SFX role browser) → `04-effect-controls-color.mp4` live color/timing tweaks. | `whoosh`, `mouse_click`, `knock`, `pop`, `blip` |
| **6. Color & Scopes** | `62.40–79.40` | `11-color-scopes.mp4` in **Color** workspace showing Lumetri controls (`Basic`, `Creative`, `Curves`, `Wheels`), 4 live updating scopes (`Waveform`, `Parade`, `Vectorscope`, `Histogram`), and zoomed **Clip Grid** `Copy Grade`/`Paste Grade`. | `whoosh_short`, `blip`, `confirm` |
| **7. Audio & Ducking** | `79.40–88.60` | `12-audio-ducking.mp4` in **Audio** workspace (Track Mixer, Audio Meters, `-14 LUFS`, Essential Sound auto-ducking). Full-timeline `A2` music bed itself auto-ducked across `91` speech regions. | `bloom` + full 91-region ducking curve |
| **8. Text Cut & 3 Captions** | `88.60–104.60` | `13-text-captions.mp4` (highlight words → Delete ripple cut, Captions panel & `.srt`) → crisp `05-program-playback.mp4` (`srcIn: 2.8s`) showcasing live **Pop**, **Line**, and **Karaoke** `Captions` segments synchronized to narration. | `mouse_click`, `confirm` |
| **9. Real AI Proof** | `104.60–118.20` | `ChapterCard` (`01 · REAL AI OUTPUT`) → animated pixel split-screen wipe (`V2` raw cropped via 14 `inOutCubic` keyframes tracking `V5` `BeforeAfter`) → full edited `showcase` (`y: 12` header clear of top captions). | `riser`, `impact`, `whoosh_out` |
| **10. Local & Strict Offline + Ops** | `118.20–140.00` | `15-about-hardware.mp4` + `LocalStackDiagram` → `StrictOfflineShield` (`CLS_OFFLINE=1` across `offline.ts`, `offline.py`, Electron) → `OpsCommandPulse` (`51` typed ops + single undo). | `blip`, `confirm`, `bloom`, `confirm`, `blip` |
| **11. Export & OTIO** | `140.00–156.40` | `07-export-dialog.mp4` (GPU `NVENC` / CPU `x264`, `-14 LUFS`) → `14-otio-export.mp4` (`OpenTimelineIO (.otio)` click + status confirmation) → `OtioHandoffDiagram` (Premiere Pro & DaVinci Resolve). | `whoosh`, `confirm`, `mouse_click`, `confirm` |
| **12. Meta & CTA** | `156.40–170.50` | `08-launch-timeline.mp4` playing `launch-chumps-lab-studio` inside Studio → UI-clicked `Flash` (`162.10s`) + cross dissolve → Multi-track CTA (`V3` Wordmark, `V4` Tagline, `V5` `[link] · [date]`, `V6` `FadeBlack`). | `chime`, `riser`, `impact` |

---

## 4. Verified Claims Checklist

| Claim in Extended Video | Verified Source in Repo / Studio | Status |
|---|---|---|
| `8` workspaces & `15` tools (`Ripple`, `Roll`, `Slip`, `Slide`, `Rate Stretch`, `Razor`, Trim Mode, `F1` shortcuts) | `app/src/pro/Shell.tsx` (`WORKSPACES` 8 studio workspaces), `app/src/pro/panels/Library.tsx` (`TOOLS`: 15 items), `app/src/pro/Dialogs.tsx` (`ShortcutsDialog`), `app/src/pro/store.ts` (`trimMode`) | True |
| `34` video effects, `14` audio effects, `21` transitions, `21` Combos | `engine/src/seq/defs.ts` (`EFFECTS`: 34 video + 14 audio; `TRANSITIONS`: 21), `app/src/pro/combos.ts` (`COMBOS`: 21 entries with shared `groupId`) | True |
| `206` CC0 SFX across `42` roles + Effect Controls editing | `D:\ChumpsLabStudio\library\sfx\catalog.json` (`206` items, `42` unique roles), `app/src/pro/panels/Library.tsx`, `EffectControls.tsx` | True |
| Color workspace: Lumetri, `4` live scopes, Clip Grid Copy/Paste Grade | `app/src/pro/panels/Scopes.tsx` (`ScopesPanel`: `Waveform`, `RGB Parade`, `Vectorscope`, `Histogram`; `ColorClipGrid`: `Copy Grade`, `Paste Grade`) | True |
| Audio workspace: Track Mixer, Meters, `-14 LUFS`, Essential Sound ducking | `app/src/pro/panels/AudioPanels.tsx` (`AudioMeters`, `AudioTrackMixer`, `EssentialSound` `Generate Keyframes`) | True |
| Text-based word-delete cut + Pop/Line/Karaoke captions + `.srt` export | `app/src/pro/panels/TextPanel.tsx` (`Extract Selection`, `Create Captions`, `Export SRT`), `engine/src/components/Captions.tsx` | True |
| Genuine before/after split-screen (`showcase`) | `D:\ChumpsLabStudio\projects\showcase\media\footage.mp4` vs `renders\edd-1080p-x264-veryfast-crf18.mp4` | True |
| Local stack (`Qwen`, `Parakeet`, `Kokoro`, Remotion/FFmpeg) + Strict Offline Mode (`CLS_OFFLINE=1`) | `app/server/llm.ts`, `app/server/offline.ts` (`CLS_OFFLINE`, `enableOfflineMode`), `sidecar/src/cls_sidecar/offline.py`, `docs/guide/offline-mode.md` | True |
| `51` typed ops + single-step undo + OpenTimelineIO (`.otio`) handoff | `app/shared/seqops.ts` (`SeqOp` union: 51 ops), `app/server/otio.ts` (`toOtio`, `exportOtio`), `app/src/pro/ExportMode.tsx`, `docs/guide/otio.md` | True |
| Planned features (`docs/style/design.md`, `cls` agent CLI `T-0004`) omitted | Excluded from narration, captions, and visuals | Compliant |

---

## 5. Shots to Record Later With the Real Model

Because no Qwen or OpenRouter requests were allowed in `T-0051`, these two live-AI shots were omitted rather than faked and should be captured once live model recording is authorized:
1. **Live Qwen4-35B-A3B AI Assistant plan + preview + Apply/Discard** in the AI workspace.
2. **Live Element Designer (`POST /api/elements/design`)** prompt-to-canvas `Generated` SVG creation and live slider tweak.

---

## 6. Review Audit, Issues Resolved & `history2/` Log

### Balanced `envExpr()` Validation (`657d76e`)
In `T-0024`, running Essential Sound auto-ducking across 48 speech regions caused FFmpeg's filter parser to reject the linear `if(lt(t,...))` volume expression in `engine/scripts/lib/pipeline2.ts`. In `T-0051`, **full 91-region Essential Sound auto-ducking (~180+ keyframes across `170.50 s`)** generated via the UI (`launch-ext-ui-pass.mts`) exported cleanly on **both** `h264_nvenc` (GPU) and `h264_mf` (CPU) without a single manual keyframe simplification — validating Codex's balanced `O(log N)` binary-tree `envExpr()` fix (`engine/scripts/lib/pipeline2.ts:135`, commit `657d76e`).

### Issues Caught on `v1` Contact Sheets & Resolved in `v2` (`launch-ext-fix.mts`)

| Severity | Finding on `v1-extended` (`sheet-01..12`) | Root Cause & Fix (`v2-extended` / `000039.patch.json`) | Status |
|---|---|---|---|
| **High (Capture)** | Beat 6 `11-color-scopes.mp4` initially opened an empty dark Program window because `_qa-launch-ext`'s timeline sat at an empty clip frame (`1.5s`). | Re-captured `11-color-scopes.mp4` anchored directly on `V1` `footage.mp4` (`15.6s`) showing rich Lumetri shifts over visible VS Code footage across all 4 scopes (`14.80s`), synced into project & updated `item.duration`. | **Fixed & verified** |
| **Medium (SVG Geometry)** | `StrictOfflineShield` top green pill and right status boxes (`127.0.0.1 / Qwen`, `Zero cloud calls`) and `OtioHandoffDiagram` box text hugged/clipped box edges in `sheet-09/11`. | Widened `StrictOfflineShield` viewBox to `840×280` (right boxes `272px`) and `OtioHandoffDiagram` viewBox to `840×260` (`248/216/216px` boxes); `checkSpec()` `0 errors, 0 warnings`. | **Fixed & verified** |
| **Medium (Framing)** | Beat 6 `Zoom · Scopes & Color Grid` cropped away the Color Clip Grid cards; Beat 8 `05-program-playback.mp4` (`srcIn: 1.5`) flashed a 1.5s yellow wipe right at `97.6s`. | Updated zoom rect to `[0.0, 0.24, 0.72, 0.72]` and set `Captions · Three Styles Live` `srcIn` to `2.8s`. | **Fixed & verified** |
| **Low (Overlap)** | Beat 9 `Header · Real Showcase` at `y: 4` sat close to top-positioned proof captions (`113–118s`). | Lowered `Header · Real Showcase` to `y: 12` clear of top captions (`sheet-08` / `spot-114.jpg`). | **Fixed & verified** |
| **Info (Audio/ASR)** | GPU render Parakeet check transcribed `"Plain screen recording on the left"` as `"plain screen requirements. recording on the left"`. | Cosmetic ASR phrasing sensitivity on Kokoro inflection; spoken audio is intelligible and on-screen captions render the exact cleaned wording (`"Plain screen recording on the left."`). | **Logged (benign)** |

### `history2/` Audit & Added Automation Scripts
- **`D:\ChumpsLabStudio\projects\launch-chumps-lab-studio\history2\` patches `000026.patch.json`–`000039.patch.json`:** Added `launch-ext-*` assets, built `Launch Extended 16x9` (`seq3`) in dry-run-validated batches (`000027`–`000034`), performed interactive Chrome Quick Effects `Flash` + 91-region Essential Sound ducking (`000035`–`000038`), and applied the `v1 → v2` review polish (`000039`).
- **Repository scripts:** [`launch-ext-elements.mts`](../../app/scripts/launch-ext-elements.mts), [`launch-ext-record.mts`](../../app/scripts/launch-ext-record.mts), [`launch-ext-edit.mts`](../../app/scripts/launch-ext-edit.mts), [`launch-ext-ui-pass.mts`](../../app/scripts/launch-ext-ui-pass.mts), [`launch-ext-fix.mts`](../../app/scripts/launch-ext-fix.mts), [`launch-ext-export.mts`](../../app/scripts/launch-ext-export.mts).
- **Pre-push verification:** `node board/board.mjs conflicts` (`no overlapping file claims`), `app/` `npx tsc --noEmit` (`0` errors), strict `tsc --noEmit` across all 6 `app/scripts/launch-ext-*.mts` files (`0` errors), and `scripts/launch-ext-elements.mts` (`7/7` elements, `0 errors, 0 warnings`) passed; `test/seq.test.mts` passed `43/44` checks, with the single failure caused by the unrelated leftover fixture `D:\ChumpsLabStudio\projects\_qa-legacy-encoder-lsV55o` (`duration 6.77 vs 1`, left untouched per multi-agent ground rules).

---

## 7. Honest Verdict, Upgrades & Pre-Publish Checklist

### Product-Tour Score: **7.8 / 10**

- **What earns 7.8:** Covers every requested shipped feature in a crisp `2:50` narrative without filler, proves GPU (`h264_nvenc`) vs CPU (`h264_mf`) parity at **`48.93 dB`** PSNR and **`-14.6 LUFS`**, validates 91-region UI auto-ducking end-to-end, includes all 7 freshly captured `1080p` workflow demos + animated diagrams (`0 errors, 0 warnings`), and leaves every prior `T-0024` sequence untouched.
- **Held back (-2.2):** Synthetic Kokoro narration + procedural CC0 bed (no human voiceover or studio-mixed stem), no live Qwen4-35B-A3B Assistant / Element Designer screen captures (banned under task rules), and dense full-screen UI panels (`F1` shortcuts, Audio Mixer, Export summary) where `1920×1080` viewer compression makes tiny UI labels less punchy without extra zoom callouts.

### Top 5 Upgrades for Final Release
1. Capture and splice the **2 real local-Qwen4-35B-A3B shots** (AI Assistant Apply/Discard + Element Designer SVG generation).
2. Re-record the 25-line script with a **human narrator** (keeping existing SFX hits and Essential Sound 91-region ducking curve).
3. Replace the procedural CC0 loop with a **scored/licensed track** featuring a clearer dynamic lift at `13 s` and `105 s`.
4. Swap placeholder `ChumpsLabWordmark` for the **final animated brand mark**.
5. Add subtle zoom insets (`Zoom` adjustment clips) over the `F1` shortcuts modal (`39–41.5 s`) and Audio Meters (`83–88 s`) so small labels pop at 720p playback as well as 1080p.

### Pre-Publish Checklist
- [ ] Replace `[link]` and `[date]` placeholders on `CTA · Placeholder Link` (`seq3`, track `V5`, `163.40 s`) and re-export.
- [ ] Replace `ChumpsLabWordmark` placeholder SVG (`app/scripts/launch-elements.mts`) if a final brand logo is ready.
- [ ] Optionally record and insert the 2 live Qwen4-35B-A3B shots before public upload.
