# Chumps Lab Studio — Performance Benchmarks (GPU vs CPU-Laptop Mode)

Measured on the reference test machine (Intel Core 7 240H · 16 logical cores · 23.6 GB RAM · NVIDIA GeForce RTX 5050 Laptop GPU 8 GB VRAM, driver 617.42 · `ffmpeg 8.1.1` · output drive `D:\` SSD), comparing normal **GPU mode** against **`CLS_FORCE_CPU=1`** (which simulates a 4-core CPU-only laptop: `CUDA_VISIBLE_DEVICES=-1`, `libx264` only, Chrome software GL `swangle`, concurrency capped to 3 threads @ 1080p / 2 threads @ 4K, `cpu-int8` ASR, local LLM disabled).

All export benchmarks are reproducible via `app/test/bench-10m.mts` on a `_qa-showcase-10m` copy of `showcase` containing real multi-track edits (footage, narration, 60 ducked music clips with volume keyframes, Lumetri Color, Gaussian Blur Repeat Edge, Crop Feather, Ultra Key, Quick Effects, transitions, titles, burned-in captions, and two-pass `-14 LUFS` loudness normalization).

## Timings Summary

| Workload | GPU Mode (RTX 5050 NVENC + ANGLE) | CPU-Laptop Mode (`CLS_FORCE_CPU=1`: x264 + swangle) | Notes |
|---|---|---|---|
| **1-minute 1080p30 export** (`Bench 1m 1080p`, uncached) | **161.3 s** (`2m 41s`, `11.2 fps` eff., `33.6 MB`) | **137.5 s** (`2m 18s`, `13.1 fps` eff., `10.8 MB`) | 5 effect/Quick-Effect chunks via Remotion + 1 plain/captioned chunk via Smart Render (`58.1 fps` NVENC / `129.8 fps` x264). |
| **1-minute 4K30 export** (`Bench 1m 4K`, uncached) | **233.1 s** (`3m 53s`, `7.7 fps` eff., `70.1 MB`) | **255.6 s** (`4m 16s`, `7.0 fps` eff., `42.4 MB`) | 3 effect/transition chunks (`3.7–5.2 fps` GPU, `2.6–5.5 fps` CPU) + 3 Smart-Rendered 4K chunks (`40.7–45.6 fps` GPU, `56.5–58.0 fps` CPU). |
| **10-minute real-edit export** (`Showcase 10m`, 60 chunks, uncached) | **~1,282 s** (`21m 22s`, **4K 3840×2160**, `311.7 MB`) | **1,463 s** (`24m 23s`, **1080p**, `61.1 MB`) | 41 smart-rendered chunks (`34–83 fps` 4K GPU / `91–129 fps` 1080p CPU) + 19 effect/title/transition chunks. Exact `600.0 s` A/V match; 4K Monitor-vs-Export avg **42.88 dB PSNR**. |
| **10-minute 4K re-export (warm chunk cache)** | **49.7 s** (`362 fps` eff., `311.7 MB`) | — | All 60 video chunks hit cache in `< 1 s`; full 66-clip audio mix + 2-pass loudness + mux completes in under 50 s. |
| **5-minute audio transcription** (`asr.py`, 300.0 s 16 kHz mono) | **5.91 s** inference (`31.19 s` wall, RTF `0.020`, `5.18 GB` peak commit, `gpu-fp32`) | **24.89 s** inference (`32.32 s` wall, RTF `0.083`, `1.52 GB` peak commit, `cpu-int8`) | `cpu-int8` model is ~4× smaller (`0.65 GB` vs `2.5 GB`), loads faster, uses 3.4× less RAM, and runs 12× faster than real time on CPU. |
| **Time to first frame** (opening `showcase` in Chrome) | **1,145 ms** (`e2e-pro.mts`) | **882 ms** (`e2e-pro.mts`) | Cold browser page load through first rendered Program Monitor `<video>` frame (`readyState >= 2`). |
| **AI Assistant reply** (cloud free tier) | **2,225 ms** (`nvidia/nemotron-3.5-super-vl:free`, 1 valid op) | **285 ms** offline/error fast-fail (skips local LLM immediately) | Never spawns or stalls on Bonsai/Ollama when `CLS_FORCE_CPU=1` or GPU VRAM < 6.5 GB. |
| **Timeline responsiveness (320 clips)** | **776 ms** batch add + render | **774 ms** batch add + render | Zero dropped frames or browser errors across 320 clips on V1/V2. |

## Bottlenecks Found & Fixed During Benchmarking

1. **4K & Long-Form Render Speed — FFmpeg Smart-Render Fast Path (`QA-024`, `1cbf52f`):**
   - *Before:* Every 10-second 4K chunk pushed all 300 frames through headless Chrome CDP screenshots at `3.6–4.9 fps` (~65–80 s per chunk, projecting **~75 minutes** for a 10-minute 4K edit).
   - *Fix:* Plain V1 video chunks (default Motion/Opacity, no transitions or V2+ overlays) now bypass 300-frame Chrome screenshots and encode directly with `h264_nvenc` / `h264_qsv` / `h264_amf` / `libx264`. When burned captions overlap a smart-rendered chunk, only 1 transparent RGBA PNG per caption segment is rendered via `SequenceVideo` (`captionsOnly: true`) and composited with ffmpeg `overlay`. Added `offthreadVideoThreads: Math.max(2, concurrency)` on full Remotion chunks.
   - *Impact:* Smart-rendered chunks run at **`40–83 fps` in 4K** on GPU (`56–58 fps` in 4K and **`91–129 fps` in 1080p** on CPU), cutting 1-minute 4K export time nearly in half (`~420 s → 233 s`) and 10-minute 4K export from ~75 min down to ~21 min while maintaining **42.88 dB** average Monitor-vs-Export PSNR.
2. **Windows 32 KB CLI Overflow on Long Audio Timelines (`QA-025`, `68f3397`):**
   - *Before:* Exporting the 10-minute sequence with 66 ducked audio clips failed silently at audio mixing (`ENAMETOOLONG` on Windows' 32,767-char `CreateProcessW` limit).
   - *Fix:* Deduplicated identical audio `-i` inputs in `audioGraph()` via `asplit` (reducing 66 decoders to 2) and switched both export loudness/mux and `/api/v2/transcribe` to `-filter_complex_script`.
3. **Mixed-Chunk Color Range Alignment (`QA-026`, `5e54a2e`):**
   - *Before:* Remotion chunks encoded `yuvj420p` (`color_range=pc`) while smart-rendered chunks wrote `yuv420p` (`color_range=tv`), causing filtergraph resets across chunk boundaries during `-c copy` concat.
   - *Fix:* Aligned smart-rendered chunks to `profile=Main`, `out_range=pc`, `-color_range pc`, `-bsf:v h264_metadata=video_full_range_flag=1`, and `-video_track_timescale 90000`.
4. **Slow CPU-Laptop Progress Feedback (`QA-021`, `c9bc42f`):**
   - *Before:* Heavy SVG filter chunks (e.g. Ultra Key or Gaussian Blur at 4K on `swangle`, ~`0.9–1.9 fps`) left the export bar frozen at `0%` for minutes because progress only emitted once per finished chunk.
   - *Fix:* Wired Remotion `onProgress` to emit intra-chunk frame counts every ~1.2 s so progress % and ETA tick continuously even on slow software-GL laptops.

## Remaining Observations for Future Optimization

- **Heavy full-frame SVG filters under SwiftShader (`swangle`)**: Full-frame SVG `feColorMatrix` / `feGaussianBlur` filters (`Ultra Key`, `Gaussian Blur Repeat Edge`) rasterize on CPU in SwiftShader at `0.9–1.9 fps` (vs `6–12 fps` on GPU ANGLE). On real CPU-only laptops with integrated Intel/AMD graphics, Chrome ANGLE typically works and avoids SwiftShader; `swangle` is strictly the crash/no-GL safety net.
- **Preview playback on modest laptops**: The new **Playback Resolution** selector (`Full`, `1/2`, `1/4`) in both monitors cuts preview rasterization pixel count by 4× (`1/2`) or 16× (`1/4`) for smooth 4K/heavy-effect scrubbing without affecting overlay accuracy or export resolution.
