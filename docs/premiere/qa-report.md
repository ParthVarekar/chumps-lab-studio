# Chumps Lab Studio — QA & Polish Final Report (Task G)

**Date:** 7 Dec 2026  
**Scope:** End-to-end Premiere Pro–grade QA, effects/audio/editing polish, and full GPU + CPU-only laptop hardening of Chumps Lab Studio (`http://localhost:4173`), executed against the full brief in [qa-brief-antigravity.md](qa-brief-antigravity.md).  
**Related docs:** [qa-log.md](qa-log.md) · [perf.md](perf.md) · [effects-status.md](effects-status.md) · [premiere-remake.md](../progress/premiere-remake.md)

---

## Executive Summary

- **26 issues logged and fixed (`QA-001`–`QA-026`)**: **6 blockers**, **16 majors**, **4 minors**. **Zero open issues remain** in [qa-log.md](qa-log.md) (0 open blockers, 0 open majors).
- **100% dual-mode automated pass rate** after the final commit (`5e54a2e`): all four test suites (`seq.test.mts`, `effects-render.mts`, `export-verify.mts`, `e2e-pro.mts`) pass in **GPU mode** (RTX 5050 NVENC + Chrome ANGLE) AND in **`CLS_FORCE_CPU=1` CPU-laptop mode** (`libx264` + Chrome `swangle` + `cpu-int8` ASR + 4-core cap + local LLM disabled).
- **10-minute 4K real edit verified start-to-finish** on a `_qa-showcase-10m` copy of `showcase`: cuts, ripple deletes, extract, Quick Effects, keyframed standard effects (Lumetri, Gaussian Blur Repeat Edge, Crop Feather, Ultra Key, Motion, Opacity), transitions, titles, 99 rippled burned-in captions, and 66 audio clips with music ducking and `-14 LUFS` two-pass normalization. Export matches Program Monitor frames at **42.88 dB average PSNR** across 8 sampled timestamps with exact **`600.0 s`** A/V duration alignment.
- **Zero user data touched**: all testing ran exclusively on disposable `D:\ChumpsLabStudio\projects\_qa-*` copies and reusable synthetic media in `D:\ChumpsLabStudio\qa-media\` (15 assets preserved for future regressions).

---

## 1. Dual-Mode Verification Matrix (Post-`5e54a2e`)

| Test Suite | Scope | GPU Mode (RTX 5050 NVENC + ANGLE) | CPU-Laptop Mode (`CLS_FORCE_CPU=1`: x264 + swangle) |
|---|---|---|---|
| `app/test/seq.test.mts` | Core EDD v2 ops, linked edits, sync lock, migration, caption rippling | **28 / 28 passed** | **28 / 28 passed** |
| `app/test/effects-render.mts` | All Quick Effects, standard video effects, Repeat Edge Blur, Crop Feather, Ultra Key, Track Matte Key, Reverse/Speed, transitions (cuts & one-sided), track placement | **140 / 140 renders + 7 / 7 placement passed** | **140 / 140 renders + 7 / 7 placement passed** |
| `app/test/export-verify.mts` | `ffprobe` codec/fps/duration checks, 10-frame Monitor (`renderStill`) vs Export PSNR, GPU vs CPU export PSNR, `av-sync.mp4` flash-to-beep sync pre/post ripple delete | **ALL PASSED** (`h264_nvenc`, Monitor-vs-Export avg **40.76 dB**, GPU-vs-CPU avg **45.41 dB**, **0.0 ms** max A/V sync offset across 7 pulses) | **ALL PASSED** (`libx264` + `swangle`, 3 threads, Monitor-vs-Export avg **40.06 dB**, **0.0 ms** max A/V sync offset across 7 pulses) |
| `app/test/e2e-pro.mts` | 25 real-Chrome editor flows: Home, workspaces, Program/Source monitors, Playback Resolution (`Full`/`1/2`/`1/4`), JKL Source shuttle, Quick Effects, Effect Controls, Lumetri Scopes + Clip Grid, Essential Sound, Audio Web Audio preview (`window.__audioPreview`), Text panel & captions, Offline Media & Link Media, Small-Window (`480×800`) Quick Effect auto-maximize, Export Mode + About & Hardware, 320-clip stress test | **25 / 25 passed** (TTFF **1,145 ms**, `Auto (h264_nvenc)`, 320 clips in `776 ms`, 0 console errors) | **25 / 25 passed** (TTFF **882 ms**, `Auto (CPU x264)`, 320 clips in `774 ms`, 0 console errors) |

---

## 2. Feature Matrix Coverage

| Area | What Was Verified & Hardened | Relevant Fixes |
|---|---|---|
| **Project & Media** | New project presets, bins, search, sort, List/Icon views, hover scrub, labels, 200+ item scale, unusual media ingest (`1080p30`, `4k60`, `23.976 fps`, `9:16`, `alpha.png`, `still.jpg`, `audio.wav`, `audio.mp3`, `greenscreen.mp4`, `long-30min.mp4`), transparent CFR H.264 proxying for ProRes `.mov` / VFR screen recordings (`vfr-screen.mp4`) / 10-bit / non-H.264 `.mkv`/`.avi`, and Missing/Offline Media detection + one-step undoable `Link Media…`. | `QA-016`, `QA-023` |
| **Source & Program Monitors** | In/Out, Insert (`,`), Overwrite (`.`), Drag Video/Audio Only, Match Frame (`F`), Source patching & track targeting, focus-scoped J/K/L shuttle in Source Monitor, Trim Mode two-up, frame-accurate seeking across workspace switches, **Playback Resolution (`Full`, `1/2`, `1/4`)**, and debounced video buffering indicator. | `QA-014`, `QA-020` |
| **Timeline Editing** | All Premiere tools (Selection, Track Select, Ripple, Rolling, Rate Stretch, Razor, Slip, Slide, Pen, Hand, Zoom), snapping, linked selection, sync lock, Lift/Extract, Ripple Delete, Close Gap, Add Edit (`Ctrl+K`), markers, nested sequences, copy/paste & Paste Attributes, Speed/Duration (`Reverse Speed`, `Maintain Audio Pitch`, `Time Interpolation`, `time_remapping`), draggable transition duration/alignment handles + insufficient-handles warning, and 320-clip smooth performance. | `QA-008`, `QA-009`, `QA-019` |
| **Effects, Keying, Color & Quick Effects** | All 34+ video effects, 21 transitions, and Quick Effects grid verified against Premiere defaults/ranges and preview=export parity. Added **Repeat Edge Pixels** on Gaussian/Directional Blur, **Crop Edge Feather**, true chroma **Ultra Key** with spill suppression, **Track Matte Key** (Alpha/Luma/Reverse + matte track auto-hide), Drop Shadow full-frame hint, single-effect Copy/Paste, canvas SAD **Mask Path motion tracker**, real-time **Lumetri Scopes** (Waveform Luma/RGB, RGB Parade, Vectorscope YUV with skin-tone I-line, Histogram, IRE stats) & **Color Mode Clip Grid**. Decided & documented clip-local `Glitch` frame seeding. | `QA-001`–`QA-007`, `QA-017` |
| **Audio & Ducking** | Live Web Audio API preview engine (`app/src/pro/audioPreview.ts`) rendering all 12 audio effects + Panner balance + reverse + pitch in browser playback alongside export ffmpeg parity, clip gain, volume keyframes, crossfades, Essential Sound (Dialogue/Music/SFX/Ambience + auto-ducking), Audio Meters, Audio Track Mixer, and two-pass `-14 LUFS` export normalization scaled cleanly to 66+ clips on Windows. | `QA-010`, `QA-025` |
| **Graphics, Titles & Captions** | Type & shape tools on Program Monitor, Properties styling, Graphics Templates, AI elements, transcript generation (`POST /api/v2/transcribe` + Text panel `Transcribe`), caption style editing, burn-in vs `.srt` export, and automatic caption track rippling on Insert / Ripple Delete / Ripple Trim / Extract. | `QA-013`, `QA-019` |
| **Hardware Probe, Export, ASR & AI (GPU & CPU)** | Startup-cached `GET /api/v2/system` probe (NVIDIA GPU/VRAM, CPU cores/RAM, drive free space, live 1s ffmpeg encoder test, Chrome GL probe), `CLS_FORCE_CPU=1` full CPU-laptop simulation, About & Hardware dialog, Auto/GPU/CPU encoder selector (`h264_nvenc`/`h264_qsv`/`h264_amf`/`libx264`), RAM/core concurrency sizing, `swangle` fallback + automatic safe-CPU retry with notice, ffmpeg/disk preflight, smooth intra-chunk progress & ETA, process-tree Cancel (`taskkill /T /F`), FFmpeg Smart-Render fast path + uniform `Main / yuvj420p / pc / 90000` headers, auto GPU/`cpu-int8` ASR, and CPU-safe fast-failing AI Assistant fallback. | `QA-011`–`QA-013`, `QA-018`, `QA-021`, `QA-022`, `QA-024`–`QA-026` |
| **UX & Responsive Layout** | Auto-maximize Program Monitor when Quick Effects arm on narrow viewports (`<360×200` stage, tested at `480×800`) with automatic restore on finish/`Esc`, responsive header/menubar, Home screen, workspace reset, visual screenshot inspection across 5 key views, and zero console errors. | `QA-015`, `QA-022` |

---

## 3. Issues Fixed Summary (`QA-001`–`QA-026`)

| Severity | Count | Fixed IDs |
|---|---:|---|
| **Blocker** | 6 | `QA-001` (`09812be`), `QA-011` (`ed36e07`), `QA-012` (`8475e33`), `QA-013` (`0bcf71f`), `QA-022` (`45b38ab`), `QA-025` (`68f3397`) |
| **Major** | 16 | `QA-002` (`6fb8760`), `QA-003` (`5d86e23`), `QA-004` (`17b2886`), `QA-005` (`d6948f4`), `QA-007` (`e6fea39`), `QA-008` (`a03f1b3`), `QA-009` (`bd9cde4`), `QA-010` (`09bc63e`), `QA-014` (`83afd64`), `QA-015` (`cee4c3c`), `QA-016` (`fb02897`), `QA-018` (`e374267`), `QA-019` (`2066383`), `QA-023` (`edcc7fc`), `QA-024` (`1cbf52f`), `QA-026` (`5e54a2e`) |
| **Minor** | 4 | `QA-006` (`1279d73`), `QA-017` (`09bc63e`), `QA-020` (`0281981`), `QA-021` (`c9bc42f`) |
| **Total** | **26** | **26 fixed / 0 open** — see [qa-log.md](qa-log.md) for full reproduction steps, expectations, and commits. |

---

## 4. 10-Minute Real Edit & GPU vs CPU Performance Highlights

Full benchmark methodology, per-chunk telemetry, and optimization details are recorded in [perf.md](perf.md) (reproducible via `app/test/bench-10m.mts`).

| Benchmark | GPU Mode (RTX 5050 NVENC) | CPU-Laptop Mode (`CLS_FORCE_CPU=1`) |
|---|---|---|
| **1-minute 1080p30 export** (uncached) | **161.3 s** (`11.2 fps`, `33.6 MB`) | **137.5 s** (`13.1 fps`, `10.8 MB`) |
| **1-minute 4K30 export** (uncached) | **233.1 s** (`7.7 fps`, `70.1 MB`) | **255.6 s** (`7.0 fps`, `42.4 MB`) |
| **10-minute real-edit export** (`Showcase 10m`, uncached) | **~1,282 s** (`21m 22s`, **4K**, `311.7 MB`, **42.88 dB** avg Monitor PSNR) | **1,463 s** (`24m 23s`, **1080p**, `61.1 MB`) |
| **10-minute 4K re-export** (warm chunk cache) | **49.7 s** (`362 fps` eff.) | — |
| **5-minute ASR transcription** (`asr.py`) | **5.91 s** inference (`31.19 s` wall, `5.18 GB` peak RAM, `gpu-fp32`) | **24.89 s** inference (`32.32 s` wall, `1.52 GB` peak RAM, `cpu-int8`) |
| **Time to first frame** (`showcase` in Chrome) | **1,145 ms** | **882 ms** |
| **AI Assistant reply** | **2,225 ms** (cloud free tier, 1 valid op) | **285 ms** offline/error fast-fail (never hangs on local LLM) |

### 10-Minute 4K Monitor-vs-Export Parity (`Showcase 10m 4K`)

- Exact duration & stream checks: `3840×2160`, `30.0 fps`, `h264 (Main)`, `yuvj420p (pc)`, `videoDuration = 600.00 s`, `audioDuration = 600.00 s`, loudness `-22.7 → -14.0 LUFS`.
- 8-timestamp PSNR comparison against Remotion `renderStill` (`t = 3, 19, 62, 131, 241, 303, 450, 591 s`): `31.85`, `40.48`, `45.25`, `43.59`, `44.79`, `44.19`, `46.84`, `46.07 dB` — **42.88 dB average** (frames inspected visually for crisp titles, burned captions, blur/crop/key overlays, and transitions).

---

## 5. Known Remaining Observations (Non-Blocking)

No open blockers, majors, or minors remain. Two architectural trade-offs are documented for future optimization:

1. **Full-frame SVG filters under Chrome SwiftShader (`swangle`):** In forced CPU software-GL mode (`CLS_FORCE_CPU=1`), heavy full-frame SVG filter graphs (`Ultra Key`, `Gaussian Blur Repeat Edge`) rasterize on CPU at `0.9–1.9 fps` (vs `6–12 fps` on GPU ANGLE). Real CPU-only laptops with integrated Intel/AMD graphics normally run Chrome ANGLE rather than SwiftShader; `swangle` is strictly the crash/no-GL fallback, and intra-chunk progress updates keep ETA smooth throughout (`QA-021`).
2. **Audio preview vs export parity nuance:** Live browser audio effects (`app/src/pro/audioPreview.ts`) mirror all 12 ffmpeg audio effects in Web Audio API (EQ, highpass, lowpass, DeHummer, DeEsser, Compressor, Hard Limiter, Vocal Enhancer, convolution Reverb, Delay, DeNoise tilt/gate, Pitch/Reverse, and Panner). Because Web Audio uses native browser biquads/dynamics rather than ffmpeg's `afftdn`/`rubberband`, subtle spectral details (e.g. FFT spectral noise reduction) are approximated in real-time preview while export always runs the exact ffmpeg filtergraph.
