# Family 2: Tutorial & Course (`tutorial`)

Instructional screen recordings optimized for learner comprehension, clear pointer guidance, structured milestones, and zero comedic distractions.

---

## 1. `tutorial-minimal` — Minimal Clean Tutorial

- **One-line description:** Distraction-free software walkthrough using eased cursor glides, soft UI spotlights, clean labels, and quiet tactile clicks with zero memes or shakes.
- **Suits:** SaaS documentation videos, productivity tool guides, clean how-to tutorials (3–15 min, 16:9).
- **Resembles (`fit.references`):** Raycast Docs Videos, Linear Walkthroughs, Kevin Stratvert.
- **Draft JSON:** [`tutorial-minimal.json`](../drafts/presets/tutorial-minimal.json)

### Metrics **[Estimated]** *(Candidate references: Raycast Docs walkthrough; Kevin Stratvert clean UI tutorial)*
- **Visual changes/min:** *Estimated* `6–9/min` body (`9–12/min` intro, `5–7/min` demo).
- **Hard cuts/min:** *Estimated* `4–6/min`.
- **Zooms:** *Estimated* `16f` in / `18f` out (`1.35×–2.0×`, hold `2.5–6.5 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (7 words, sentence case, bottom, no highlight flash).
- **SFX/min:** *Estimated* very low (`0.20`) — quiet `mouse_click` and `blip` only (`-15 dB`), no zoom whooshes.
- **Music & level:** *Estimated* `soft-ambient` in intro/outro sections (`-28 dB` ducked).
- **Palette & look:** *Estimated* `clean-light-ui`.
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-product-demo` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `6–9/min` (mid 7.5) vs `11–15/min` (mid 13)
  2. `sound.sfx.density`: `0.20` vs `0.45`
  3. `sound.music`: `sections: soft-ambient` vs `bed: corporate-minimal`
  4. `look`: `clean-light-ui` vs `corporate-slate`
  5. Dominant devices: `cursor_glide` + `highlight` + `ui_label` vs `toast_card` + `before_after` + `lower_third`

---

## 2. `tutorial-step-course` — Structured Step-by-Step Course

- **One-line description:** Curriculum-grade module format combining numbered chapter cards, persistent step headers, milestone progress bars, and music-free code walkthroughs.
- **Suits:** Bootcamps, full coding courses, enterprise onboarding modules, multi-part workshops (10–60 min, 16:9).
- **Resembles (`fit.references`):** freeCodeCamp, Traversy Media, Academind.
- **Draft JSON:** [`tutorial-step-course.json`](../drafts/presets/tutorial-step-course.json)

### Metrics **[Estimated]** *(Candidate references: freeCodeCamp module; Traversy Media crash course)*
- **Visual changes/min:** *Estimated* `8–12/min` body (`10–14/min` intro, `4–7/min` live typing demo).
- **Hard cuts/min:** *Estimated* `3–5/min`.
- **Zooms:** *Estimated* `12f` in / `14f` out (`1.4×–2.1×`, hold `3.0–7.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (8 words, sentence case, bottom, highlighted).
- **SFX/min:** *Estimated* low-moderate (`0.35`) — `chime` on chapter/progress milestones, `confirm`, `whoosh_out` (`-14 dB`).
- **Music & level:** *Estimated* `none` (disabled so students hear voice and code explanations cleanly).
- **Palette & look:** *Estimated* `course-navy`.
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-product-demo` (4 differing metrics):
  1. `sound.music.presence`: `none` vs `bed` (`corporate-minimal`)
  2. `look`: `course-navy` vs `corporate-slate`
  3. `transitions.betweenSections`: `dip_to_black` vs `cross_dissolve`
  4. Dominant devices: `chapter_card` + `step_badge` + `section_header` + `code_block` vs `cursor_glide` + `toast_card` + `before_after`

---

## 3. `tutorial-quick-tip` — 60-Second Quick Tip

- **One-line description:** Zero-fluff single-trick tutorial with immediate 6-frame snap zooms onto the shortcut or setting, tight silence trimming, pop captions, and toast confirmation.
- **Suits:** Keyboard shortcuts, IDE/framework micro-tips, fast workflow hacks (30–120 s, 16:9 / 1:1 / 9:16).
- **Resembles (`fit.references`):** Matt Pocock TypeScript Tips, Wes Bos Quick Tips.
- **Draft JSON:** [`tutorial-quick-tip.json`](../drafts/presets/tutorial-quick-tip.json)

### Metrics **[Estimated]** *(Candidate references: Matt Pocock TS tip; Wes Bos 60s shortcut tip)*
- **Visual changes/min:** *Estimated* `20–28/min` body (`24–34/min` intro, `16–22/min` demo).
- **Hard cuts/min:** *Estimated* `11–16/min` (trims pauses > `0.2 s`).
- **Zooms:** *Estimated* `6f` in / `8f` out (`1.7×–2.5×`, hold `1.0–2.8 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `pop` mode (4 words, sentence case, bottom, highlighted).
- **SFX/min:** *Estimated* high (`0.70`) — `whoosh_short`, `mouse_click`, `pop` at `-11 dB`.
- **Music & level:** *Estimated* `upbeat-tech` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `footage-first`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `short-micro-tutorial` (4 differing metrics):
  1. `text.captions.position`: `bottom` vs `top`
  2. `look`: `footage-first` vs `clean-light-ui`
  3. `transitions.betweenSections`: `wipe` vs `slide`
  4. `camera.zoom.scale` & dominant devices: `1.7×–2.5×` with `code_block` / `strike_replace` vs `1.8×–2.8×` with `spotlight` + `toast_card` (plus 16:9 vs 9:16 framing)

---

## 4. `tutorial-live-coding` — Chill Live-Coding Session

- **One-line description:** Relaxed build-with-me / pair-programming edit that preserves natural thinking pauses, avoids snap zooms, and lets terminal execution carry over a soft lo-fi bed.
- **Suits:** Long build-in-public logs, debugging streams, chill programming sessions (15–90 min, 16:9).
- **Resembles (`fit.references`):** Tsoding, Low Level Learning (live streams), devaslife.
- **Draft JSON:** [`tutorial-live-coding.json`](../drafts/presets/tutorial-live-coding.json)

### Metrics **[Estimated]** *(Candidate references: Tsoding edited stream; devaslife Neovim coding log)*
- **Visual changes/min:** *Estimated* `4–7/min` body (`6–9/min` intro, `3–5/min` live coding).
- **Hard cuts/min:** *Estimated* `1–3/min` (`deadAir.trim: false`, preserves pauses up to `2.5 s`).
- **Zooms:** *Estimated* `22f` in / `24f` out (`1.2×–1.55×`, hold `5.0–12.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* minimal (`0.15`) — quiet `key` clicks only (`-17 dB`), no whooshes.
- **Music & level:** *Estimated* `lofi-chill` continuous bed (`-27 dB` ducked).
- **Palette & look:** *Estimated* `terminal-noir` with subtle `warm-film` color mood (`vignette: 0.15`).
- **Loudness:** *Estimated* `-16 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `calm-educator` (6 differing metrics):
  1. `text.captions.mode`: `none` vs `line`
  2. `sound.music.mood`: `lofi-chill` vs `piano-warm`
  3. `look`: `terminal-noir` vs `warm-paper`
  4. `transitions`: `cut / cross_dissolve` vs `cross_dissolve / film_dissolve`
  5. `pacing.deadAir`: `trim: false, maxPauseSec: 2.5` vs `trim: true, maxPauseSec: 0.9`
  6. Dominant devices: `terminal` + `code_block` vs `diagram_flow` + `evidence_card`
