# Family 4: Documentary & Story (`doc`)

Long-form storytelling, OSINT investigations, dramatic case studies, and archival retrospectives driven by narrative tension, evidence framing, and atmospheric grading.

---

## 1. `doc-documentary` — Cinematic Video Essay

- **One-line description:** Prestige video-essay treatment featuring subtle letterboxing, 30-frame optical creeps, film dissolves, archival evidence cards, and atmospheric ambient score.
- **Suits:** Cultural essays, tech-impact documentaries, thoughtful long-form storytelling (10–60 min, 16:9).
- **Resembles (`fit.references`):** Johnny Harris, Nerdwriter1, PolyMatter.
- **Draft JSON:** [`doc-documentary.json`](../drafts/presets/doc-documentary.json)

### Metrics **[Estimated]** *(Candidate references: Johnny Harris essay; Nerdwriter1 film analysis)*
- **Visual changes/min:** *Estimated* `6–9/min` body (`9–13/min` intro, `5–7/min` demo).
- **Hard cuts/min:** *Estimated* `3–5/min` (heavy `film_dissolve` and `dip_to_black`).
- **Zooms:** *Estimated* `30f` in / `30f` out (`1.15×–1.45×`, hold `4.0–9.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* restrained (`0.32`) — `riser` + `bloom` on chapter reveals (`-14 dB`).
- **Music & level:** *Estimated* `cinematic-ambient` continuous bed (`-22 dB` ducked).
- **Palette & look:** *Estimated* `cinema-amber` (`teal-orange` mood, `vignette: 0.35`, `grain: 0.10`).
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `doc-history` (5 differing metrics):
  1. `sound.sfx.density`: `0.32` vs `0.14`
  2. `sound.music.mood`: `cinematic-ambient` vs `orchestral-warm`
  3. `look`: `cinema-amber` vs `archival-sepia`
  4. `color`: `teal-orange` / `grain: 0.10` vs `warm-film` / `grain: 0.28`
  5. Dominant devices: `broll_pip` + `spotlight` vs `lower_third` + `counter_roll`
  *(Also differs from `calm-educator` on `captions: none vs line`, `look`, `music`, `vignette: 0.35 vs 0.15`, `deadAir.trim: false vs true`.)*

---

## 2. `doc-investigative` — OSINT & Digital Investigation

- **One-line description:** Forensic screen and map investigation style built on cursor glides, spotlighted UI clues, blurred redactions, dark vignettes, and chapter risers.
- **Suits:** OSINT, cybersecurity investigations, digital forensics, internet mysteries (12–45 min, 16:9).
- **Resembles (`fit.references`):** colsto (`UytYrhYLOKI` *I discovered a sound that leaks your exact location*), Barely Sociable, LEMMiNO.
- **Draft JSON:** [`doc-investigative.json`](../drafts/presets/doc-investigative.json)

### Metrics **[Measured visually + Estimated audio]**
- **Visual changes/min:** **[Measured]** `14.8/min` overall (`433` events in `29:12`, median gap `1.97 s`, `27%` gaps > `5 s`). Profile: `12–17/min` body, `16–22/min` intro, `8–12/min` tool demo.
- **Hard cuts/min:** **[Measured]** `7.7/min` (`224` events, median gap `4.45 s`).
- **Zooms:** *Estimated* `10f` in / `14f` out (`1.5×–2.3×`, hold `2.5–6.0 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* moderate (`0.45`) — `mouse_click`, `riser`, `whoosh_out`, `camera_shutter` (`-13 dB`).
- **Music & level:** *Estimated* `dark-tension` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `noir-investigation` (`night-blue` mood, `vignette: 0.40`, `grain: 0.10`).
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `doc-narrative` (6 differing metrics):
  1. `pacing.visualsPerMin.body`: `12–17/min` (mid 14.5) vs `15–22/min` (mid 18.5)
  2. `camera.zoom.tiltDeg`: `0°` vs `-6°`
  3. `sound.music.mood`: `dark-tension` vs `dramatic-pulse`
  4. `look`: `noir-investigation` vs `dramatic-crimson`
  5. `color.mood`: `night-blue` vs `bleach-bypass`
  6. Dominant devices: `cursor_glide` + `spotlight` + `blur_region` vs `stamp` + `counter_roll` + `before_after`

---

## 3. `doc-narrative` — Dramatic Story & Case Study

- **One-line description:** Tension-driven rise-and-fall chronicle pairing typewriter reveals, angled verdict stamps, counter rolls, and bleach-bypass contrast.
- **Suits:** Startup postmortems, scam breakdowns, dramatic business/internet stories (8–30 min, 16:9).
- **Resembles (`fit.references`):** MagnatesMedia, Moon, Patrick Cc:.
- **Draft JSON:** [`doc-narrative.json`](../drafts/presets/doc-narrative.json)

### Metrics **[Estimated]** *(Candidate references: MagnatesMedia case study; Moon documentary segment)*
- **Visual changes/min:** *Estimated* `15–22/min` body (`22–30/min` intro, `10–15/min` demo).
- **Hard cuts/min:** *Estimated* `8–12/min`.
- **Zooms:** *Estimated* `8f` in / `12f` out (`1.4×–2.1×`, hold `1.8–4.5 s`, `-6°` tilt, motion blur on).
- **Captions:** *Estimated* `none` (uses dramatic `TypewriterTitle` & `Stamp` beats).
- **SFX/min:** *Estimated* moderate-high (`0.60`) — `riser`, `impact`, `whoosh`, `stamp_hit` at `-11 dB`.
- **Music & level:** *Estimated* `dramatic-pulse` continuous bed (`-22 dB` ducked).
- **Palette & look:** *Estimated* `dramatic-crimson` (`bleach-bypass`, `vignette: 0.35`, `grain: 0.15`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `aesthetic-terminal-hacker` (5 differing metrics):
  1. `sound.music.mood`: `dramatic-pulse` vs `dark-minimal-pulse`
  2. `look`: `dramatic-crimson` vs `phosphor-cli`
  3. `transitions.betweenSections`: `dip_to_black` vs `glitch`
  4. `color`: `bleach-bypass` / `vignette: 0.35` vs `none` / `vignette: 0.25`
  5. Dominant devices: `evidence_card` + `stamp` + `counter_roll` vs `terminal` + `code_block` + `bracket_callout`

---

## 4. `doc-history` — Archival & History Retrospective

- **One-line description:** Warm archival chronicle built around period-toned evidence documents, lower-third date/person tags, year counters, and 28-frame optical creeps.
- **Suits:** Computing history, vintage product retrospectives, biographical documentaries (10–60 min, 16:9).
- **Resembles (`fit.references`):** Ahoy, Asianometry, The History Guy.
- **Draft JSON:** [`doc-history.json`](../drafts/presets/doc-history.json)

### Metrics **[Estimated]** *(Candidate references: Ahoy retro weapon/computer episode; Asianometry history deep dive)*
- **Visual changes/min:** *Estimated* `7–10/min` body (`9–13/min` intro, `5–8/min` demo).
- **Hard cuts/min:** *Estimated* `2–4/min` (`film_dissolve` / `dip_to_black`).
- **Zooms:** *Estimated* `28f` in / `28f` out (`1.12×–1.38×`, hold `4.5–9.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* very low (`0.14`) — `camera_shutter`, soft `bloom` (`-15 dB`).
- **Music & level:** *Estimated* `orchestral-warm` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `archival-sepia` (`warm-film`, `vignette: 0.38`, `grain: 0.28`).
- **Loudness:** *Estimated* `-16 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `doc-documentary` (5 differing metrics):
  1. `sound.sfx.density`: `0.14` vs `0.32`
  2. `sound.music.mood`: `orchestral-warm` vs `cinematic-ambient`
  3. `look`: `archival-sepia` vs `cinema-amber`
  4. `color`: `warm-film` / `grain: 0.28` vs `teal-orange` / `grain: 0.10`
  5. Dominant devices: `evidence_card` + `lower_third` + `counter_roll` vs `broll_pip` + `spotlight`
