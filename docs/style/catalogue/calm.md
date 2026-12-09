# Family 3: Calm Educator (`calm`)

Low-stimulation, welcoming educational presets emphasizing gentle camera motion, conceptual diagrams, warm tones, and unhurried comprehension.

---

## 1. `calm-educator` — Warm Analytical Educator

- **One-line description:** Thoughtful long-form explanation pairing warm editorial tones, 24-frame optical push zooms, progressive flow diagrams, and soft piano underscore.
- **Suits:** Math, science, AI concepts, economics, philosophy explainers (8–40 min, 16:9).
- **Resembles (`fit.references`):** 3Blue1Brown, Kurzgesagt (calm pacing), Ali Abdaal (analytical explainer segments).
- **Draft JSON:** [`calm-educator.json`](../drafts/presets/calm-educator.json)

### Metrics **[Estimated]** *(Candidate references: 3Blue1Brown visual math chapter; Ali Abdaal calm explainer)*
- **Visual changes/min:** *Estimated* `6–10/min` body (`8–12/min` intro, `5–8/min` demo).
- **Hard cuts/min:** *Estimated* `2–4/min` (prefers `cross_dissolve` and `film_dissolve`).
- **Zooms:** *Estimated* `24f` in / `26f` out (`1.25×–1.65×`, hold `3.5–8.5 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (8 words, sentence case, bottom).
- **SFX/min:** *Estimated* sparse (`0.20`) — `bloom` and soft `pop` at `-16 dB`, no zoom whooshes.
- **Music & level:** *Estimated* `piano-warm` continuous bed (`-26 dB` ducked).
- **Palette & look:** *Estimated* `warm-paper` (`warm-film` color mood, `vignette: 0.15`, `grain: 0.05`).
- **Loudness:** *Estimated* `-16 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `aesthetic-editorial` (6 differing metrics):
  1. `sound.music.mood`: `piano-warm` vs `minimal-acoustic`
  2. `look`: `warm-paper` vs `swiss-editorial`
  3. `transitions.betweenSections`: `film_dissolve` vs `dip_to_black`
  4. `pacing.deadAir`: `trim: true, maxPauseSec: 0.9` vs `trim: false, maxPauseSec: 1.2`
  5. `color`: `warm-film` + `vignette: 0.15` vs `none` + `vignette: 0.0`
  6. Dominant devices: `diagram_flow` + `bracket_callout` vs `lower_third` + `chapter_card`

---

## 2. `calm-whiteboard` — Conceptual Diagram Explainer

- **One-line description:** Visual-first mental-model builder using progressive arrows, ellipse highlights, bracket callouts, and node diagrams over a light paper canvas.
- **Suits:** Mental models, algorithms, biology/finance basics, schematic explainers (6–25 min, 16:9).
- **Resembles (`fit.references`):** MinutePhysics, PolyMatter (diagram segments), CGP Grey (clean vector builds).
- **Draft JSON:** [`calm-whiteboard.json`](../drafts/presets/calm-whiteboard.json)

### Metrics **[Estimated]** *(Candidate references: MinutePhysics sketch explainer; PolyMatter diagram sequence)*
- **Visual changes/min:** *Estimated* `9–13/min` body (`11–15/min` intro, `7–10/min` demo).
- **Hard cuts/min:** *Estimated* `2–4/min` (layers accumulate on held canvas).
- **Zooms:** *Estimated* `18f` in / `20f` out (`1.25×–1.7×`, hold `3.0–7.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* light (`0.35`) — woody `knock` taps on annotations (`-14 dB`), no harsh whooshes.
- **Music & level:** *Estimated* `marimba-curious` continuous bed (`-25 dB` ducked).
- **Palette & look:** *Estimated* `paper-sketch`.
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `review-product` (5 differing metrics):
  1. `camera.zoom.inFrames`: `18f` vs `10f`
  2. `sound.music.mood`: `marimba-curious` vs `chill-beats`
  3. `look`: `paper-sketch` vs `review-studio`
  4. `transitions.betweenSections`: `wipe` vs `film_dissolve`
  5. Dominant devices: `diagram_flow` + `arrow` + `bracket_callout` + `generated_element` vs `lower_third` + `before_after` + `counter_roll` + `stamp`

---

## 3. `calm-study-lofi` — Cozy Study & Walkthrough

- **One-line description:** Low-stimulation cozy aesthetic featuring warm faded pastel grading, continuous lo-fi beats, 30-frame slow drifts, and zero sharp audio transients.
- **Suits:** Study-with-me vlogs, Notion/desk setups, gentle journaling & reading walkthroughs (10–60 min, 16:9).
- **Resembles (`fit.references`):** Kharma Medic (study vlogs), lavendaire, Joma (cozy desk segments).
- **Draft JSON:** [`calm-study-lofi.json`](../drafts/presets/calm-study-lofi.json)

### Metrics **[Estimated]** *(Candidate references: Kharma Medic study setup; cozy Notion walkthrough)*
- **Visual changes/min:** *Estimated* `4–7/min` body (`5–8/min` intro, `3–6/min` demo).
- **Hard cuts/min:** *Estimated* `1–3/min` (`film_dissolve` / `dip_to_black`, `deadAir.trim: false` up to `1.8 s`).
- **Zooms:** *Estimated* `30f` in / `30f` out (`1.15×–1.4×`, hold `5.0–11.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (7 words, lowercase, bottom).
- **SFX/min:** *Estimated* near-zero (`0.10`, `-18 dB`, no zoom/title/cut transients).
- **Music & level:** *Estimated* `lofi-chill` constant bed (`-22 dB` ducked).
- **Palette & look:** *Estimated* `pastel-cozy` (`faded-pastel`, `vignette: 0.30`, `grain: 0.12`).
- **Loudness:** *Estimated* `-16 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `calm-educator` (6 differing metrics):
  1. `camera.zoom.inFrames`: `30f` vs `24f`
  2. `sound.music.mood`: `lofi-chill` vs `piano-warm`
  3. `look`: `pastel-cozy` vs `warm-paper`
  4. `transitions`: `film_dissolve / dip_to_black` vs `cross_dissolve / film_dissolve`
  5. `pacing.deadAir`: `trim: false, maxPauseSec: 1.8` vs `trim: true, maxPauseSec: 0.9`
  6. `color`: `faded-pastel, vignette 0.30, grain 0.12` vs `warm-film, vignette 0.15, grain 0.05`

---

## 4. `calm-kid-friendly` — Bright Accessible Explainer

- **One-line description:** Cheerful, high-contrast educational edit with saturated primary colors, bouncy step badges, large pop captions, and playful sparkle/boing cues.
- **Suits:** K-12 STEM lessons, Scratch/beginner coding, family educational channels (3–15 min, 16:9).
- **Resembles (`fit.references`):** SciShow Kids, CrashCourse Kids, Code.org Tutorials.
- **Draft JSON:** [`calm-kid-friendly.json`](../drafts/presets/calm-kid-friendly.json)

### Metrics **[Estimated]** *(Candidate references: SciShow Kids episode; Code.org beginner tutorial)*
- **Visual changes/min:** *Estimated* `12–16/min` body (`14–20/min` intro, `8–12/min` demo).
- **Hard cuts/min:** *Estimated* `5–8/min` (`iris_round` between sections).
- **Zooms:** *Estimated* `12f` in / `14f` out (`1.3×–1.8×`, hold `2.0–5.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `pop` mode (4 words, sentence case, bottom, highlighted).
- **SFX/min:** *Estimated* moderate (`0.55`) — `boing`, `sparkle`, `pop` (`-12 dB`, zero harsh alarms/glitches).
- **Music & level:** *Estimated* `playful-marimba` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `bright-primary`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-linkedin-explainer` (5 differing metrics):
  1. `text.captions.mode`: `pop` vs `line`
  2. `sound.music.mood`: `playful-marimba` vs `corporate-minimal`
  3. `look`: `bright-primary` vs `corporate-slate`
  4. `transitions.betweenSections`: `iris_round` vs `slide`
  5. Dominant devices: `step_badge` + `word_illustration` + `arrow` + `highlight` vs `stat_chart` + `diagram_flow` + `strike_replace` + `counter_roll`
