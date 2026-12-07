# Creator Effects & Combo Research (Measured Study)

Measured study of what editors repeatedly reach for — first in **Chumps Lab's own videos**, then in the recommended creators (**Fireship**, **colsto**, **bog**), and then in tech explainers / Shorts / Reels broadly. Built directly on [01-style-study.md](../blueprint/01-style-study.md) with full audio-onset and frame-by-frame motion inspection under `D:\ChumpsLabStudio\cache\effects-research\`.

---

## 1. Methodology & Measured Findings

All metrics below are directly measured from the local reference files via `ffmpeg` (`select='gt(scene,0.08)'`) and a 48 kHz multi-band audio transient analyzer (`D:\ChumpsLabStudio\cache\effects-research\analyze.py`):

| Video | Channel | Duration | Resolution / FPS | Visual changes (≥0.10) | Hard cuts (≥0.30) | Active speech median dB | Typing bursts detected |
|---|---|---|---|---:|---:|---:|---:|
| *Is Learning C++ Still Worth It in 2026* (`kAWrJT7vjlI`) | **Chumps Lab** | 8:08 (487.8 s) | 1920×1080 @ 30 fps | 523 (64.3/min) | 106 (13.0/min) | −22.6 dB | 124 bursts (5.7–9.1 cps) |
| *I Tried Linux… It Tried to Steal My Soul !?* (`c-5v6ywR7Pw`) | **Chumps Lab** | 17:15 (1034.9 s) | 1920×1080 @ 60 fps | 474 (27.5/min) | 143 (8.3/min) | −20.3 dB | 227 bursts (5.5–9.7 cps) |
| *China just dropped a new frontier model…* (`G_em1hHPnXY`) | **Fireship** | 6:25 (385.2 s) | 640×360 @ 23.976 fps | 196 (30.5/min) | 84 (13.1/min) | *(no local audio)* | — |
| *I discovered a sound that leaks your exact location* (`UytYrhYLOKI`) | **colsto** | 29:12 (1751.5 s) | 640×360 @ 30 fps | 433 (14.8/min) | 224 (7.7/min) | *(no local audio)* | — |
| *Noob with infinite queens VS best chess AI* (`JfTrU4aV7AA`) | **bog** | 20:32 (1231.8 s) | 640×360 @ 30 fps | 66 (3.2/min) | 41 (2.0/min) | *(no local audio)* | — |

### Key Measured Mechanics

1. **Chumps Lab Slam / Slide Title Timing (`cpp`, `t = 99.33–99.60 s`, `sheet_userinput.jpg`):**
   - Visual slams/slides enter cleanly in **5–9 frames** (`0.17–0.30 s` @ 30 fps) with directional motion blur (`SlideTitle`) or rapid `2.8× → 1.0×` settle (`TiltedLabel`).
   - Audio transients start **−3 to −2 frames before landing** (`f=19` attack → `f=22–24` peak on landing frame).
2. **Chumps Lab Tilted Section Labels (`cpp`, `92–112 s`, `grab_1_93s.png`):**
   - Huge bold white display sans-serif (~24% frame height), rotated **`−25°` to `−28°`**, crisp black stroke, placed diagonally straight over VS Code / docs without a card behind it.
3. **3D Perspective Camera Moves (`cpp` `104.0–106.5 s` `sheet_tilt3d.jpg`, `linux` `sheet_559_583.jpg`):**
   - Full-frame footage rotates smoothly in 3D perspective (`rotateY ±10°–20°`) during pan/zoom transitions and terminal code walkthroughs, then cuts or eases back flat.
4. **Zoom + Highlight + Push-in (`linux` `sheet_559_583.jpg`, `cpp` `sheet_180_200.jpg`):**
   - Fast **6-frame** snap zoom into the target command/UI element (`1.8×–2.6×`), held across the explanation, with UI highlights (`Highlight`, `Spotlight`) sitting underneath the camera transform so they track together.
5. **Typed Command / Text → Camera Push (`linux` `562–578 s`, `cpp` `305–315 s`):**
   - Text/command types on at **`~16–22 chars/sec`** accompanied by crisp mechanical key ticks (`5.7–9.7 cps` in speech gaps), immediately followed **2–4 frames after typing finishes** by a zoomed push-in + subtle whoosh.
6. **Chumps Lab Audio-Visual Offsets (`kAWrJT7vjlI.audio.m4a`, pure gap-isolated SFX near visual events `|dt| ≤ 0.45 s`):**
   - **Whoosh / air sweeps** (`n = 221`): median onset **0 frames** (IQR **`−5` to `+3` frames**), **−5.2 dB** relative to active speech median (IQR `−8 to −3 dB` when crisp under dialogue).
   - **Impacts / thuds** (`n = 277`): median **−1 to 0 frames** relative to visual hit, **−5.7 dB** below speech (or `+0` to `+4 dB` momentary peak on isolated full-frame comedy punchlines).
   - **Clicks / ticks / UI pops** (`n = 191`): median **0 frames** (IQR **`−6` to `+2` frames**), **−5.3 dB** below speech.
7. **Recommended Creators (`fireship`, `colsto`, `bog`) + Web Benchmarks:**
   - **Fireship** (`fireship/sheet_055_079.jpg`, `sheet_140_164.jpg`): off-white **Evidence Document Card** (`#F4F1EA`) with orange/red highlight sweep + corner brand/tech badge pill; progressive red **Bracket Callouts**; 2-node primitive **Diagram Flows** (`boxes → animated arrow → box`); dark bar/comparison charts and **Before/After** reveals.
   - **colsto** (`colsto/sheet_000_024.jpg`, `sheet_180_204.jpg`): smooth **Cursor Glide → Click Ripple → Floating Toast/Control Card** over zoomed UIs/maps; **Chapter Cards**; clean muted/blurred backgrounds behind foreground cards.
   - **bog** (`bog/sheet_000_024.jpg`): sparse overlays over gameplay — clean red pointer **Arrows** + uppercase labels, minimal 3D perspective card flips, highlight squares, **Verdict Stamps** and quick punchlines on mistakes.
   - **Broader YouTube Explain / Shorts Standards** (CreatorOS / Elevens / industry audio hierarchy [1][2]): dialogue peaks `−12 to −6 dB`; SFX `−10 to −6 dB` below voice (`−14 to −20 dB` integrated); music ducked `−22 to −28 dB`; export loudness `−14 LUFS`; anticipative whoosh lead `2–4 frames` before motion peak; `110% → 100%` micro-pop bounce on kinetic words and cursor halos for UI walkthroughs.

---

## 2. Master Effects & Combos Catalogue

| name | looks like | when it's used | recipe (components + camera + sound + timing in frames) | placement | settings | seen in | priority | status |
|---|---|---|---|---|---|---|---|---|
| **Zoom + Whoosh + Pop** | Snap zoom onto UI region with whoosh lead-in and soft pop on settle (`linux/sheet_559_583.jpg`) | Drawing viewer focus to a UI panel, setting, or line of code | `zoom` (in `6f`, hold `61f`, out `10f`) + `whoosh_short` (`−3f` from start, `−11 dB`) + `pop` (`+6f` at land, `−13 dB`) | region (box) | zoom region, in/out frames, SFX level | Chumps Lab Linux, C++, Fireship, colsto (6–10/min) | **P0** | needs a combo of existing parts + `add_clip` audioType |
| **Zoom + Spotlight + Whoosh** | Zoom + dark surround dims everything outside target box (`cpp/sheet_180_200.jpg`) | Isolating one menu button or paragraph on a busy screen | `Spotlight` (stage, `dim: 0.65`) + `zoom` above it (in `6f`) + `whoosh` (`−3f`, `−11 dB`) | region (box) | dim %, shape, outline colour, ring on/off | Chumps Lab C++, Linux, colsto (3–5/min) | **P0** | needs a combo of existing parts |
| **Zoom + Highlight + Whoosh** | Zoom + animated accent outline draws round target + whoosh (`linux/sheet_559_583.jpg`) | Naming a specific command line, config key, or checkbox | `Highlight` (stage box, draws in `10f`) + `zoom` above it + `whoosh_short` (`−2f`, `−11 dB`) + `knock` (`+6f`, `−14 dB`) | region (box) | shape, colour, thickness, fill, pulse | Chumps Lab Linux, C++ (4–7/min) | **P0** | needs a combo of existing parts |
| **3D Perspective Zoom** | Entire frame tilts up to ±14° in 3D perspective while zooming in (`cpp/sheet_300_320.jpg`, `sheet_tilt3d.jpg`) | Dynamic code walkthroughs, showcase pans, terminal zooms | `zoom` with `tilt: -10` deg (in `8f`, hold, out `12f`) + `whoosh` (`−3f`, `−10 dB`) | region (box) | tilt angle (`-15°..15°`), in/out frames | Chumps Lab C++ (3–5/min), Linux (3/min), bog | **P0** | needs a combo of existing parts |
| **Section Title Slide + Whoosh** | Large bold white sans-serif slides from side with directional motion blur (`cpp/sheet_090_110.jpg`, `"User Input"`) | Entering a new section or coding concept without cutting away | `SlideTitle` (`screen`, `9f` directional blur slide-in) + `whoosh_short` (`−2f`, `−10 dB`) | point / moment | text, direction, colour, blurAmount, inFrames, uppercase | Chumps Lab C++ (~2–4/min) | **P0** | **needs a new component** (`SlideTitle`) + combo |
| **Tilted Label + Pop** | Giant bold tilted label (~−26°) with dark stroke pops across frame (`cpp/grab_1_93s.png`, `"Variables"`, `"Operators"`) | Energetic topic/keyword callout over IDE or webpage | `TiltedLabel` (`stage`, `angle: -26°`, stroke) + `pop` (`+0f`, `−11 dB`) + optional `whoosh_short` (`−2f`) | point / region | text, angle (`-45°..45°`), colour, outlineColor, uppercase | Chumps Lab C++ (5+/video) | **P0** | **needs a new component** (`TiltedLabel`) + combo |
| **Title Slam + Thud + Shake** | Bold title scales down violently (`2.4× → 1.0×`, `5f`) with camera shake + bass thud (`cpp/sheet_userinput.jpg`) | Punchy section headers, failures, big reveals | `Stamp` or `KineticWord` slam (`5f` in) + `mood: 'shake'` (`+4f` at landing, `0.35 s`) + `thud`/`stamp_hit` (`+4f`, `−7 dB`) | point / moment | text, colour, angle, slamFrames, shake intensity | Chumps Lab C++, Fireship, Shorts (15+/video) | **P0** | needs a new component (`Stamp`) + combo |
| **Typewriter → Camera Push** | Title types out with blinking cursor over key ticks, then camera pushes in (`linux/sheet_559_583.jpg`) | Prompting a question/command, then pushing in on the result | `TypewriterTitle` (`18 cps`) + `typing` SFX (clipped to `typeDur`) + `zoom` (`after typing + 3f`) + `whoosh_short` (`at zoom − 2f`) | region / point | text, charsPerSecond, cursorColor, mono, push zoom | Chumps Lab Linux, C++, Fireship | **P0** | **needs a new component** (`TypewriterTitle`) + combo |
| **Terminal Type & Execute** | Dark terminal types command with key clicks, reveals output lines + chime (`linux/sheet_559_583.jpg`) | CLI installs, compile & run demos (`g++`, `sudo snap install`) | `Terminal` (`24 cps`) + `typing` SFX (`0f` to end of cmd) + `chime` (`at output start`, `−12 dB`) | region | prompt, command, output, charsPerSecond, title | Chumps Lab C++, Linux (8+/video) | **P0** | exists (`Terminal`) + needs combo + `chime` SFX |
| **Meme Impact + Flash + Shake** | White flash + screen shake + shock mood + sub boom (`cpp/sheet_000_020.jpg`, `fireship/sheet_140_164.jpg`) | Comedic twist, sudden reveal, hard punchline | `Flash` (`0.22 s`) + `mood: 'shake'` (`0.45 s`) + `boom` (`0f`, `−8 dB`) | moment | flash colour/intensity, shake intensity | Chumps Lab C++, Linux, Fireship, Shorts | **P0** | needs a combo of existing parts |
| **UI Label + Zoom** | Pill badge + target outline tracks zoomed UI button (`linux/sheet_000_024.jpg`) | Naming buttons/tabs inside dense settings UIs | `UILabel` (stage) + `pop` (`+0f`, `−13 dB`) | region | text, colour, target rect | Chumps Lab Linux | **P0** | exists (`label`) + SFX optional |
| **Cursor Glide → Click → Toast** | Pointer glides smoothly to button, clicks with rings + mouse click sound, toast slides in (`colsto/sheet_000_024.jpg`) | Software walkthroughs, clicks triggering status/results | `CursorGlide` (stage, `0.6s` glide → click at `0.6s`) + `mouse_click` (`at 0.6s`, `−11 dB`) + `ToastCard` (`screen`, `after click + 4f`) + `blip` (`at toast`, `−13 dB`) | region / vector | kind, title, subtitle, glide path, rings, halo | colsto, tutorial creators (P1) | **P1** | **needs new components** (`CursorGlide`, `ToastCard`) + combo + `mouse_click`/`blip` |
| **Verdict Stamp ("FAILED" / "WORKS")** | Bold bordered stamp slams onto frame at `-14°` with thud + micro-shake | Build failures, bug verdicts, test outcomes | `Stamp` (`slamFrames: 5`, `angle: -14°`) + `stamp_hit` (`+4f`, `−8 dB`) + `mood: 'shake'` (`+4f`, `0.28 s`) | point / moment | text, colour, angle, slamFrames, bordered | Creators, Fireship, Shorts (P1) | **P1** | **needs a new component** (`Stamp`) + combo + `stamp_hit` |
| **Strikethrough Old → New** | Red line strikes old term, crosses out, new term pops cleanly above/beside | Debunking myths, API deprecations, pricing changes | `StrikeReplace` (`delay: 0.45s`) + `scratch`/`whoosh_short` (`at delay`, `−12 dB`) + `pop` (`at new pop`, `−11 dB`) | point | oldText, newText, strikeColor, newColor, delay | Fireship, tech explainers (P1) | **P1** | **needs a new component** (`StrikeReplace`) + combo |
| **Evidence Doc Card + Corner Badge + Sweep** | Off-white screenshot/quote card with corner badge & orange highlighter sweep (`fireship/sheet_055_079.jpg`) | Citing tweets, papers (`arXiv`), news articles, logs | `DocHighlightCard` (`highlightDelay: 0.45s`) + `camera_shutter` (`0f`, `−12 dB`) + `bloom` (`at highlightDelay`, `−14 dB`) | region / point | headline, quote, highlightText, badge, highlightColor | Fireship (10+/video), colsto (P1) | **P1** | **needs a new component** (`DocHighlightCard`) + combo + `camera_shutter`/`bloom` |
| **Progressive Bracket Callout** | Sharp architectural bracket draws onto edge of diagram/UI with bold uppercase label (`fireship/sheet_055_079.jpg`) | Annotating diagram branches or UI sections sequentially | `BracketCallout` (stage, draws `10f`) + `knock` (`+0f`, `−13 dB`) | region | text, side (`top/bottom/left/right`), color, textColor | Fireship (6+/video) (P1) | **P1** | **needs a new component** (`BracketCallout`) + combo + `knock` |
| **Diagram Flow Build** | Node A → animated labelled arrow → Node B pops cleanly onto screen (`fireship/sheet_055_079.jpg`) | Architecture, client→server, prompt→model explanations | `DiagramFlow` (`pop` nodes `0f`, arrow `0.45s`, node B `0.9s`) + `pop` (`0f`, `−12 dB`) + `whoosh_short` (`+13f`) + `chime` (`+27f`) | region / point | fromLabel, arrowLabel, toLabel, fromColor, toColor | Fireship, colsto, system design (P1) | **P1** | **needs a new component** (`DiagramFlow`) + combo + `chime` |
| **Counter Roll + Tocks + Chime** | Big bold stat number rolls upward cleanly (`0 → 10,000+`), lands with bell chime (`fireship/sheet_140_164.jpg`) | Revenue, benchmarks, LOC, latency, follower counts | `CounterRoll` (`rollDuration: 1.1s`) + `tock` hits (`0.15s, 0.35s, 0.6s, 0.85s`, `−14 dB`) + `chime` (`at 1.1s`, `−11 dB`) | point | from, to, prefix, suffix, label, rollDuration, decimals | Fireship, Finance/Tech explainers (P1) | **P1** | **needs a new component** (`CounterRoll`) + combo + `tock`/`chime` |
| **Chapter Card + Riser + Impact** | Full/lower sleek chapter card builds with rising tension sweep into impact hit (`bog` / `colsto`) | Dividing multi-topic deep dives into crisp numbered chapters | `riser` (`−18f`, `−12 dB`) + `ChapterCard` (`0f`) + `impact` (`0f`, `−9 dB`) | moment | number, title, subtitle, color, background | colsto, tutorial deep dives (P1) | **P1** | **needs a new component** (`ChapterCard`) + combo + `riser` |
| **Before / After Split + Whoosh** | Vertical comparison wipe sweeps across frame with tagged Before / After labels (`colsto/sheet_000_024.jpg`) | Color grades, upscaling, cleanups, speedups, dark vs light UI | `BeforeAfter` (`sweepDuration: 1.2s`) + `whoosh_out` (`0f`, `−12 dB`) | moment | beforeLabel, afterLabel, startPct, endPct, color, dimBefore | Tech / AI / grading demos (P1) | **P1** | **needs a new component** (`BeforeAfter`) + combo + `whoosh_out` |
| **Progress Bar + Milestone Chime** | Clean animated meter fills to target `%` and chimes on arrival (`fireship/sheet_140_164.jpg`) | Benchmarks, training progress, installs, mastery scores | `ProgressBar` (`1.2s` fill) + `blip` (`0f`, `−14 dB`) + `chime` (`1.15s`, `−12 dB`) | region / point | label, fromPct, toPct, color, showPercent | Fireship, tech explainers (P1) | **P1** | **needs a new component** (`ProgressBar`) + combo + `blip`/`chime` |
| **Glitch Accent + Stutter** | Horizontal RGB glitch bars tear momentarily across frame with bitcrushed stutter | Errors, hacks, corrupted output, abrupt time cuts | `Glitch` (`0.45 s`) + `glitch_stutter` (`0f`, `−10 dB`) | moment | intensity | Fireship, Chumps Lab, Shorts (P1) | **P1** | exists (`Glitch`) + needs combo + `glitch_stutter` |
| **Kinetic Word / Single Beat Pop** | Single punchy spoken word centered in bold white (`1.2 s`, `cpp/sheet_000_020.jpg`, `linux/sheet_000_024.jpg`) | Fast emphasis beats over screen or black background | `KineticWord` + optional `pop` (`0f`) | point | text, color, uppercase, variant | Chumps Lab C++, Linux (baseline) | **P0** | exists (`big-word`) |
| **Arrow Pointer + Bounce** | Hand-drawn vector arrow aims directly at piece/UI button (`bog/sheet_000_024.jpg`) | Explaining relationships, chess moves, sidebar icons | `Arrow` (vector, stage) | vector | color, thickness, bob | bog, Chumps Lab, Fireship | **P0** | exists (`arrow`) |
| **Whip Blur Cut** | Fast smeared pan blur across cut (`cpp/sheet_180_200.jpg`, `fireship/sheet_055_079.jpg`) | High-energy topic switches between browser and IDE | `Reveal` (`style: 'whip'`, `0.6 s`) | moment | style, color | Chumps Lab C++, Fireship | **P0** | exists (`whip`) |
| **Live Animated Charts (Bar / Gauge / Net)** | Animated bar leaderboard, speedometer gauge, layer diagram (`fireship/sheet_140_164.jpg`) | LLM benchmarks, throughput comparisons, model architectures | `BarChart` / `Gauge` / `NeuralNet` | region | title, bars/value/layers | Fireship, tech explainers | **P2** | exists in `engine/src/components/tech/` (exposability via tiles optional) |

---

## 3. Sound-Design Rules (Measured Hierarchy & Framing)

Rules derived directly from `kAWrJT7vjlI.audio.m4a` and `c-5v6ywR7Pw.audio.m4a` plus industry dialogue-first loudness standards (`−14 LUFS` export target):

| Visual / Timeline Event | Sound Role | Offset (frames @ 30 fps) | Level (dB below voice) | Measured Source / Basis |
|---|---|---:|---:|---|
| Camera zoom / slide / wipe movement | `whoosh_short` / `whoosh` | **−3 to −2 frames** (starts just before motion peak) | **−10 to −12 dB** (`−5 to −12 dB` relative to voice peaks) | `cpp` pure air events IQR `[−5, +3]f`; `t=99.433s` |
| Motion settle / gentle zoom release | `whoosh_out` | **0 frames** (at release onset) | **−12 to −14 dB** | Soft reverse/release breath without competing with voice |
| Box / popup / label landing | `pop` / `knock` | **0 frames** (`+6f` when triggered after a 6f zoom push) | **−11 to −14 dB** | `cpp` crisp gap hits median `0f` |
| Heavy slam / stamp / thud + shake | `stamp_hit` / `thud` | **+4 frames** (exact slam landing frame) or **0f** on hard cut | **−7 to −9 dB** | `cpp` `"Operators"` slam audio peak `3–5f` after start (`t=99.53s`) |
| Typewriter / terminal command entry | `typing` / `key` | **0 frames** (trimmed precisely to typing end) | **−13 to −16 dB** | `cpp`/`linux` `5.7–9.7 cps` bursts under/between speech |
| Big reveal / chapter opener | `riser` → `impact` | `riser` **−18 frames**, `impact` **0 frames** | `riser` **−12 dB**, `impact` **−9 dB** | Tension build (~0.6 s) resolving cleanly onto title frame |
| Highlighter sweep / soft focus shine | `bloom` | **0 frames** (at sweep start) | **−13 to −15 dB** | Smooth harmonic swell underlying card highlight |
| UI cursor click / toggle | `mouse_click` | **0 frames** (exact click frame) | **−11 dB** | `cpp` micro-click IQR `[−6, +2]f`, sharp transient `<70 ms` |
| Notification / toast / milestone | `blip` → `chime` | **0 frames** on card / fill finish | **−11 to −13 dB** | Clean high-Q UI feedback above voice rumble (`>800 Hz`) |
| Number count-up tick train | `tock` → `chime` | ticks across roll, `chime` **0 frames** on final number | `tock` **−14 dB**, `chime` **−11 dB** | Discrete wood/counter steps avoid continuous buzz under voice |
| Evidence screenshot card appear | `camera_shutter` | **0 frames** | **−12 dB** | Short tactile snap on evidence document entry |
| Glitch bars / digital error tear | `glitch_stutter` | **0 frames** | **−10 dB** | Brief stereo/granular glitch matching `0.3–0.45 s` visual tear |
| Full-frame meme shock / flash | `boom` | **0 frames** | **−8 dB** | Punchy low-end hit synced with flash peak |

*(Note: Combos place audio clips on free SFX tracks `A2+` tagged `audioType: 'sfx'` at explicit negative `volume` dB levels so Essential Sound ducking and `-14 LUFS` export loudness keep dialogue crystal clear.)*

---

## 4. Gaps in the Sound Library

Existing inventory (`D:\ChumpsLabStudio\library\sfx\catalog.json`): **184 CC0-1.0 clips across 31 roles**:
`bloop`, `boing`, `bong`, `boom`, `click`, `coin`, `confirm`, `drop`, `error`, `force`, `glass`, `impact`, `key`, `pop`, `question`, `scratch`, `scroll`, `select`, `sparkle`, `switch`, `thud`, `tick`, `toggle`, `typing`, `typing_fast`, `ui_close`, `ui_open`, `whoosh`, `whoosh_long`, `whoosh_short`, `zap` (plus 7 meme sounds in `library\memes\catalog.json`).

**Missing SFX roles required by our P0 & P1 recipes** (all to be generated procedurally as clean 48 kHz 16-bit CC0 WAVs via `sidecar/src/cls_sidecar/foley.py`):

1. **`riser`** (short `~0.65 s` & chapter `~1.2 s`) — smooth filtered upward sweep with no click tail (`chapter-riser`, `type-then-push` variants).
2. **`bloom`** (`~0.55 s` & `~0.85 s`) — warm resonant shimmer swell for spotlight/evidence highlight sweeps (`evidence-callout`).
3. **`chime`** (`~0.45 s` & `~0.65 s`) — clean harmonic major-9th bell for terminal success, diagram completion, counter landing, and progress milestones.
4. **`knock`** (`~0.12 s` & `~0.18 s`) — crisp damped woody tap for bracket annotations and UI callout accents (`bracket-annotate`).
5. **`tock`** (`~0.06 s` & `~0.08 s`) — ultra-clean counter tick (`counter-roll-chime`) without metallic harshness of game `tick`.
6. **`blip`** (`~0.09 s` & `~0.12 s`) — subtle modern FM notification blip for `ToastCard` & `ProgressBar` start.
7. **`mouse_click`** (`~0.05 s` & `~0.07 s`) — authentic tactile switch press + release dual-transient (`cursor-click-toast`).
8. **`camera_shutter`** (`~0.18 s` & `~0.24 s`) — clean mechanical mirror/curtain snap for evidence cards & snapshots.
9. **`glitch_stutter`** (`~0.28 s` & `~0.42 s`) — deterministic bitcrushed granular stutter synced to `Glitch` bars.
10. **`stamp_hit`** (`~0.26 s` & `~0.38 s`) — low-end sub punch layered with dry rubber/paper transient for `Stamp` verdicts & `Title Slam`.
11. **`whoosh_out`** (`~0.22 s` & `~0.32 s`) — downward-pitch soft release swish for wipe completions and zoom pull-outs.

---

## 5. Build Scope Summary (Part 2)

- **11 procedural CC0 SFX roles** (`22` curated variations @ 48 kHz WAV) generated by `sidecar/src/cls_sidecar/foley.py` into `D:\ChumpsLabStudio\library\sfx\generated\` and registered in `catalog.json` + `LICENSES.md`.
- **14 new motion components** (`CreatorTitles.tsx` P0 + `CreatorGraphics.tsx` P1) covering every identified visual gap: `SlideTitle`, `TiltedLabel`, `TypewriterTitle`, `Stamp`, `StrikeReplace`, `CounterRoll`, `CursorGlide`, `ToastCard`, `BracketCallout`, `DiagramFlow`, `DocHighlightCard`, `ProgressBar`, `BeforeAfter`, `ChapterCard`.
- **21 declarative one-click Combos** in `app/src/pro/combos.ts` (**all 10 P0 Chumps Lab combos + 11 P1 creator combos**), each placing grouped video/camera/sound tracks in one click and one undo step with measured frame offsets, plus solo tiles and 40×26 thumbnails for every single tile and combo.
