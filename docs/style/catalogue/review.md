# Family 9: Review & Comparison (`review`)

Consumer & developer evaluations spanning balanced hands-on reviews, quantitative benchmark showdowns, and opinionated tier-list rankings.

---

## 1. `review-product` — Balanced Product Review

- **One-line description:** Structured hardware or software review pairing chapter dividers, spec lower thirds, before/after demos, rolling price/battery stats, and a final verdict stamp.
- **Suits:** App reviews, SaaS evaluations, gear/laptop reviews, buying verdicts (6–20 min, 16:9).
- **Resembles (`fit.references`):** MKBHD (clean spec & chapter pacing), Dave2D, Fireship (app review segments).
- **Draft JSON:** [`review-product.json`](../drafts/presets/review-product.json)

### Metrics **[Estimated]** *(Candidate references: MKBHD / Dave2D software or hardware review)*
- **Visual changes/min:** *Estimated* `11–16/min` body (`16–22/min` intro, `8–12/min` demo).
- **Hard cuts/min:** *Estimated* `6–9/min` (`film_dissolve` between chapters).
- **Zooms:** *Estimated* `10f` in / `14f` out (`1.35×–2.0×`, hold `2.0–5.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* moderate (`0.45`) — `chime`, `tick`, `whoosh_out` (`-13 dB`).
- **Music & level:** *Estimated* `chill-beats` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `review-studio` (`vignette: 0.12`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `calm-kid-friendly` (5 differing metrics):
  1. `text.captions.mode`: `none` vs `pop`
  2. `sound.music.mood`: `chill-beats` vs `playful-marimba`
  3. `look`: `review-studio` vs `bright-primary`
  4. `transitions.betweenSections`: `film_dissolve` vs `iris_round`
  5. Dominant devices: `chapter_card` + `lower_third` + `before_after` + `stamp` vs `step_badge` + `word_illustration` + `arrow`

---

## 2. `review-benchmark` — Data & Benchmark Versus

- **One-line description:** Quantitative A-vs-B showdown led by animated bar charts, speedometer gauges, percentage progress bars, and before/after sweeps.
- **Suits:** CPU/GPU benchmarks, LLM evals, framework speed shootouts, latency comparisons (5–20 min, 16:9).
- **Resembles (`fit.references`):** Gamers Nexus (chart segments), Jarrod'sTech, Artificial Analysis.
- **Draft JSON:** [`review-benchmark.json`](../drafts/presets/review-benchmark.json)

### Metrics **[Estimated]** *(Candidate references: Jarrod'sTech benchmark video; Gamers Nexus chart breakdown)*
- **Visual changes/min:** *Estimated* `16–22/min` body (`18–24/min` intro, `14–20/min` demo).
- **Hard cuts/min:** *Estimated* `7–11/min`.
- **Zooms:** *Estimated* `8f` in / `10f` out (`1.35×–1.9×`, hold `2.0–4.8 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* moderate (`0.55`) — `tock` + `chime` on counters/charts, `whoosh_short` (`-12 dB`).
- **Music & level:** *Estimated* `ambient-tech` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `terminal-noir` (`cool-teal` mood).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `gaming-esports` (4 differing metrics):
  1. `camera.zoom.tiltDeg`: `0°` vs `-6°`
  2. `sound.music.mood`: `ambient-tech` vs `sports-electronic`
  3. `look`: `terminal-noir` vs `esports-broadcast`
  4. Dominant devices: `stat_chart` + `gauge` + `progress_bar` + `before_after` vs `spotlight` + `arrow` + `lower_third` + `chapter_card`

---

## 3. `review-tier-list` — Ranked Tier Breakdown

- **One-line description:** Opinionated ranking edit combining rapid brand/item pop-ins, slanted tilted labels, heavy colored tier stamps (`S`/`A`/`B`/`C`/`F`), and push transitions.
- **Suits:** Tool/framework tier lists, top-10 rankings, best-to-worst retrospectives (6–25 min, 16:9).
- **Resembles (`fit.references`):** Fireship (tier/list rankings), tech & gaming tier-list creators.
- **Draft JSON:** [`review-tier-list.json`](../drafts/presets/review-tier-list.json)

### Metrics **[Estimated]** *(Candidate references: Tech/dev tool tier-list video)*
- **Visual changes/min:** *Estimated* `18–26/min` body (`24–32/min` intro, `14–20/min` demo).
- **Hard cuts/min:** *Estimated* `9–14/min` (`push` between tiers).
- **Zooms:** *Estimated* `6f` in / `9f` out (`1.45×–2.1×`, hold `1.0–3.0 s`, `-8°` tilt, motion blur on).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* high (`0.72`) — `stamp_hit`, `pop`, `whoosh_short` (`-10 dB`).
- **Music & level:** *Estimated* `quirky-upbeat` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `footage-first`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `chumps-lab` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `18–26/min` (mid 22) vs `12–18/min` (mid 15)
  2. `camera.zoom.scale`: `1.45×–2.1×` (mid 1.77×) vs `1.6×–2.6×` (mid 2.10×)
  3. `sound.music`: `bed: quirky-upbeat` vs `sections: lofi-chill`
  4. `transitions.betweenSections`: `push` vs `whip`
  5. Dominant devices: `stamp` + `word_illustration` + `tilted_label` vs `zoom_hold` + `ui_label` + `terminal`
