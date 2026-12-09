# Family 1: Tech Explainer (`tech`)

Screen-recorded and mixed-media technical explainers spanning fast news digests, evidence-backed 100-second breakdowns, Chumps Lab storytelling, and deep systems architecture.

---

## 1. `chumps-lab` — Screen-First Tech Storytelling *(Default)*

- **One-line description:** Screen-recording storytelling cadence where literal word illustrations land 0.5 s before their spoken word, paired with 6-frame snap zooms, tilted labels, and sparing meme punctuation.
- **Suits:** Faceless tech/coding YouTube channels, Linux/tooling adventures, developer narratives (5–20 min, 16:9).
- **Resembles (`fit.references`):** Chumps Lab (*I Tried Linux… It Tried to Steal My Soul* `c-5v6ywR7Pw` 9:19–17:15 baseline & *Is Learning C++ Still Worth It in 2026* `kAWrJT7vjlI`).
- **Draft JSON:** [`chumps-lab.json`](../drafts/presets/chumps-lab.json)

### Metrics **[Measured]**
- **Visual changes/min:** `12–18/min` standard explanation (`12.2/min` measured in Linux 9:19–end baseline; `6–7/min` when terminal/typing carries; `25–45/min` in opening hook, up to `64.3/min` in dense C++ video).
- **Hard cuts/min:** `1.4/min` in baseline (`7.8–8.3/min` full Linux video; `12.3–13.0/min` C++ video).
- **Zooms:** `6f` in / `10f` out (`1.6×–2.6×`, hold `1.5–4.5 s`, `-10°` 3D perspective tilt on showcase zooms, motion blur on).
- **Captions:** `none` (uses sparse `KineticWord` big-word pops max 1/10 s instead).
- **SFX/min:** High density (`0.65`) on motion/hits — `whoosh_short` (`-2f` to `-3f`, `-11 dB` / `-5.2 dB` rel speech), `pop` (`-11` to `-13 dB`), `stamp_hit`/`thud` (`-5.7 dB` rel speech), `typing` (`5.5–9.7 cps`).
- **Music & level:** `lofi-chill` in sections (`-24 dB` ducked).
- **Palette & look:** `footage-first` (`#000000`, `#FFFFFF` with `0.14` `#0B0B0C` stroke, `#FFD60A`, `#FF453A`, `Archivo Black` / `Inter`).
- **Loudness:** `-14 LUFS` (dialogue median `-20.3` to `-22.6 dB` in raw mixes).

### Distinctness Check
- **Nearest neighbour:** `comedy-reaction` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `12–18/min` (mid 15) vs `16–24/min` (mid 20)
  2. `text.captions.mode`: `none` vs `pop`
  3. `sound.music.mood`: `lofi-chill` vs `quirky-upbeat`
  4. `devices.meme.weight`: `0.55` (max 1/45 s) vs `0.80` (max 3/min)
  5. Dominant devices: `word_illustration` + `terminal` + `ui_label` vs `evidence_card` + `meme` + `mood`

---

## 2. `tech-fast-explainer` — Fast Evidence Tech Explainer

- **One-line description:** Dense, dark-noir technical explainer driven by off-white evidence quote cards, corner badges, progressive red bracket callouts, and 2-node architecture diagrams.
- **Suits:** Rapid framework/AI model explainers, developer commentary, concise technical breakdowns (2–8 min, 16:9).
- **Resembles (`fit.references`):** Fireship (`G_em1hHPnXY` *China just dropped a new frontier model…*).
- **Draft JSON:** [`tech-fast-explainer.json`](../drafts/presets/tech-fast-explainer.json)

### Metrics **[Measured visually + Estimated audio]**
- **Visual changes/min:** **[Measured]** `30.5/min` overall (`196` events in `6:25`, median gap `1.61 s`); layers accumulate inside 5–7 s held dark compositions. Profile: `26–36/min` body, `32–46/min` intro.
- **Hard cuts/min:** **[Measured]** `13.1/min` (`84` events, median gap `3.02 s`).
- **Zooms:** *Estimated* `5f` in / `7f` out (`1.4×–2.1×`, hold `0.9–2.4 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `none` (fast uppercase `Title` and `BracketCallout` text instead).
- **SFX/min:** *Estimated* dense (`0.80`) — `whoosh_short`, `impact`, `click`, `camera_shutter`, `knock` at `-10 dB`.
- **Music & level:** *Estimated* `synth-pulse` continuous bed (`-22 dB` ducked).
- **Palette & look:** **[Measured]** `terminal-noir` (`#0A0A0B`, `#F4F1EA` off-white evidence cards, `#FF6A13` accent, `#E5383B` accent2, `Archivo Black` / `Inter`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-saas-launch` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `26–36/min` (mid 31) vs `22–30/min` (mid 26)
  2. `camera.zoom.tiltDeg`: `0°` vs `-8°`
  3. `look`: `terminal-noir` vs `launch-obsidian`
  4. `transitions.withinSection`: `cut` vs `slats`
  5. Dominant devices: `evidence_card` + `bracket_callout` + `code_block` vs `SlideTitle` + `counter_roll` + `before_after`

---

## 3. `tech-deep-dive` — Long-Form Systems Deep Dive

- **One-line description:** Methodical engineering breakdown built around readable syntax-highlighted code blocks, multi-step architecture flows, numbered chapter cards, and calm analytical pacing.
- **Suits:** Systems architecture, compilers, databases, distributed systems, senior-engineer deep dives (15–60 min, 16:9).
- **Resembles (`fit.references`):** ByteByteGo, ArjanCodes, Core Dumped.
- **Draft JSON:** [`tech-deep-dive.json`](../drafts/presets/tech-deep-dive.json)

### Metrics **[Estimated]** *(Candidate references: ByteByteGo system design episode; Core Dumped CPU/OS explainer)*
- **Visual changes/min:** *Estimated* `9–14/min` body (`12–18/min` intro, `5–8/min` live code demo).
- **Hard cuts/min:** *Estimated* `4–7/min`.
- **Zooms:** *Estimated* `14f` in / `16f` out (`1.3×–1.9×`, hold `3.5–8.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (8 words, sentence case, bottom).
- **SFX/min:** *Estimated* low (`0.25`) — `chime` on chapter cards, soft `knock`, `whoosh_out` at `-15 dB`.
- **Music & level:** *Estimated* `ambient-tech` in sections (`-28 dB` ducked).
- **Palette & look:** *Estimated* `slate-blueprint` (cool slate `#0F172A`, crisp cyan/blue accents, zero memes/shakes).
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `tutorial-minimal` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `9–14/min` (mid 11.5) vs `6–9/min` (mid 7.5)
  2. `sound.music.mood`: `ambient-tech` vs `soft-ambient`
  3. `look`: `slate-blueprint` vs `clean-light-ui`
  4. `color.mood`: `cool-teal` vs `none`
  5. Dominant devices: `diagram_flow` + `code_block` + `chapter_card` + `stat_chart` vs `cursor_glide` + `highlight` + `spotlight` + `ui_label`

---

## 4. `tech-news-recap` — Rapid Tech News Digest

- **One-line description:** Multi-story AI & industry news roundup driven by dated quote cards, headline strikethroughs, rolling metric counters, and crisp slide topic dividers.
- **Suits:** Weekly AI/tech news channels, release roundups, builder briefings (4–12 min, 16:9).
- **Resembles (`fit.references`):** Matthew Berman, Wes Roth, Theo news segments.
- **Draft JSON:** [`tech-news-recap.json`](../drafts/presets/tech-news-recap.json)

### Metrics **[Estimated]** *(Candidate references: Matthew Berman weekly AI news; Theo news recap)*
- **Visual changes/min:** *Estimated* `18–26/min` body (`24–34/min` intro, `12–18/min` demo).
- **Hard cuts/min:** *Estimated* `10–14/min`.
- **Zooms:** *Estimated* `7f` in / `9f` out (`1.35×–1.9×`, hold `1.2–3.2 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `none` (uses `ChapterCard` + `LowerThird` story headers).
- **SFX/min:** *Estimated* moderate-high (`0.60`) — `camera_shutter` on evidence cards, `blip`, `whoosh_short` at `-12 dB`.
- **Music & level:** *Estimated* `news-electronic` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `newsroom-dark`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `review-product` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `18–26/min` (mid 22) vs `11–16/min` (mid 13.5)
  2. `sound.music.mood`: `news-electronic` vs `chill-beats`
  3. `look`: `newsroom-dark` vs `review-studio`
  4. `transitions.betweenSections`: `slide` vs `film_dissolve`
  5. Dominant devices: `evidence_card` + `word_illustration` + `counter_roll` vs `before_after` + `stamp` + `lower_third`
