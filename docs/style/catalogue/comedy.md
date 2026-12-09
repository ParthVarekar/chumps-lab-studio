# Family 5: Comedy & Entertainment (`comedy`)

Humor-led edits ranging from relentless meme-saturated skits to zero-whoosh deadpan timing and biting satirical critiques.

---

## 1. `comedy-meme-chaos` — High-Octane Meme Edit

- **One-line description:** Relentless comedic pacing stacked with full-frame meme cuts, animated reaction stickers, flash/shake impacts, bass booms, and large middle pop captions.
- **Suits:** Coding memes, internet shitposts, comedic gaming fails, fast skits (45 s–10 min, 16:9 / 9:16).
- **Resembles (`fit.references`):** Twomad-style edits, Max0r (tamed for screen), Beluga.
- **Draft JSON:** [`comedy-meme-chaos.json`](../drafts/presets/comedy-meme-chaos.json)

### Metrics **[Estimated]** *(Candidate references: Fast meme-heavy coding/gaming skit; Beluga-style rapid edit)*
- **Visual changes/min:** *Estimated* `38–55/min` body (`45–65/min` intro, `25–38/min` demo; max hold `2.4 s`).
- **Hard cuts/min:** *Estimated* `20–30/min` (trims silences > `0.15 s`).
- **Zooms:** *Estimated* `4f` in / `6f` out (`1.8×–3.0×`, hold `0.6–1.8 s`, `-14°` tilt, motion blur on, shake `0.85`).
- **Captions:** *Estimated* `pop` mode (3 words, uppercase, middle, highlighted).
- **SFX/min:** *Estimated* maximum density (`0.95`) — `whoosh_short`, `boom` / `vine_boom_or_thud`, `rimshot`, `laugh` (`-8 dB`).
- **Music & level:** *Estimated* `quirky-upbeat` in sections (`-21 dB` ducked, drops abruptly on punchlines).
- **Palette & look:** *Estimated* `footage-first`.
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `comedy-reaction` (7 differing metrics):
  1. `pacing.visualsPerMin.body`: `38–55/min` (mid 46.5) vs `16–24/min` (mid 20)
  2. `camera.zoom.scale`: `1.8×–3.0×` vs `1.5×–2.4×`
  3. `camera.zoom.tiltDeg`: `-14°` vs `-8°`
  4. `text.captions.position` & `maxWords`: `middle` / `3` upper vs `bottom` / `4` sentence
  5. `sound.sfx.density`: `0.95` (`-8 dB`) vs `0.70` (`-10 dB`)

---

## 2. `comedy-deadpan` — Dry Deadpan Commentary

- **One-line description:** Understated comedic timing built on preserved awkward silence holds, abrupt 2-frame zero-whoosh punch-ins, and dry lowercase UI subtext.
- **Suits:** Dry satire, bad-UI roasts, deadpan code/product commentary (4–20 min, 16:9).
- **Resembles (`fit.references`):** Danny Gonzalez (dry bits), Drew Gooden, deadpan internet commentary.
- **Draft JSON:** [`comedy-deadpan.json`](../drafts/presets/comedy-deadpan.json)

### Metrics **[Estimated]** *(Candidate references: Drew Gooden dry screen commentary; Danny Gonzalez UI commentary)*
- **Visual changes/min:** *Estimated* `7–11/min` body (`10–14/min` intro, `5–8/min` demo).
- **Hard cuts/min:** *Estimated* `4–6/min` (`deadAir.trim: false`, preserves pauses up to `2.2 s`).
- **Zooms:** *Estimated* `2f` in / `2f` out (`1.35×–1.9×`, hold `1.8–5.0 s`, `0°` tilt, no motion blur, zero shake).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* near-silent (`0.12`, `-16 dB`, `onZoom: "none"`, `onCut: "none"`).
- **Music & level:** *Estimated* `quirky-minimal` in sections (`-28 dB` ducked).
- **Palette & look:** *Estimated* `clean-dark-minimal`.
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `calm-whiteboard` (7 differing metrics):
  1. `camera.zoom.inFrames`: `2f` abrupt jump vs `18f` gentle zoom
  2. `sound.sfx.density`: `0.12` (zero whoosh) vs `0.35` (`knock`)
  3. `sound.music`: `sections: quirky-minimal` vs `bed: marimba-curious`
  4. `look`: `clean-dark-minimal` vs `paper-sketch`
  5. `pacing.deadAir.trim`: `false` (`2.2 s`) vs `true` (`0.75 s`)

---

## 3. `comedy-reaction` — Reaction & Commentary Highlight

- **One-line description:** Expressive browser/video commentary powered by highlighted post cards, reaction stickers, confusion/shock moods, and bouncy snap zooms.
- **Suits:** Reddit/Twitter thread breakdowns, bad-take reactions, tech drama commentary (5–20 min, 16:9).
- **Resembles (`fit.references`):** Penguinz0 (edited highlight clips), Ludwig (commentary), Pyrocynical.
- **Draft JSON:** [`comedy-reaction.json`](../drafts/presets/comedy-reaction.json)

### Metrics **[Estimated]** *(Candidate references: Ludwig commentary edit; Penguinz0 edited screen segment)*
- **Visual changes/min:** *Estimated* `16–24/min` body (`22–30/min` intro, `14–20/min` demo).
- **Hard cuts/min:** *Estimated* `9–13/min`.
- **Zooms:** *Estimated* `6f` in / `9f` out (`1.5×–2.4×`, hold `1.2–3.8 s`, `-8°` tilt, motion blur on, shake `0.50`).
- **Captions:** *Estimated* `pop` mode (4 words, sentence case, bottom, highlighted).
- **SFX/min:** *Estimated* high (`0.70`) — `whoosh_short`, `pop`, `bloop` (`-10 dB`).
- **Music & level:** *Estimated* `quirky-upbeat` in sections (`-24 dB` ducked).
- **Palette & look:** *Estimated* `footage-first`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `chumps-lab` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `16–24/min` (mid 20) vs `12–18/min` (mid 15)
  2. `text.captions.mode`: `pop` vs `none`
  3. `sound.music.mood`: `quirky-upbeat` vs `lofi-chill`
  4. `devices.meme.weight`: `0.80` (max 3/min) vs `0.55` (max 1/45 s)
  5. Dominant devices: `evidence_card` + `meme` + `mood` vs `word_illustration` + `terminal` + `ui_label`

---

## 4. `comedy-roast` — Sharp Satirical Takedown

- **One-line description:** Biting critique format combining harsh red verdict stamps, strikethrough claim debunking, absurd rolling numbers, whip cuts, and heavy thud impacts.
- **Suits:** Product roasts, terrible-pricing takedowns, scam critiques, satirical reviews (4–18 min, 16:9).
- **Resembles (`fit.references`):** Fireship (roast segments), Coffeezilla (callout punchlines), Linus Tech Tips (rant cuts).
- **Draft JSON:** [`comedy-roast.json`](../drafts/presets/comedy-roast.json)

### Metrics **[Estimated]** *(Candidate references: Fireship roast segment; Coffeezilla satirical product expose)*
- **Visual changes/min:** *Estimated* `22–30/min` body (`26–36/min` intro, `16–22/min` demo).
- **Hard cuts/min:** *Estimated* `11–15/min`.
- **Zooms:** *Estimated* `5f` in / `8f` out (`1.6×–2.4×`, hold `1.0–3.0 s`, `-10°` tilt, motion blur on, shake `0.65`).
- **Captions:** *Estimated* `none` (big uppercase `Stamp` and `StrikeReplace` copy).
- **SFX/min:** *Estimated* high (`0.80`) — `stamp_hit`, `error`, `whoosh_short` (`-9 dB`).
- **Music & level:** *Estimated* `rock-tension` in sections (`-22 dB` ducked).
- **Palette & look:** *Estimated* `terminal-noir` (`mono-contrast`, `vignette: 0.25`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `chumps-lab` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `22–30/min` (mid 26) vs `12–18/min` (mid 15)
  2. `sound.music.mood`: `rock-tension` vs `lofi-chill`
  3. `look`: `terminal-noir` vs `footage-first`
  4. `color`: `mono-contrast` (`vignette: 0.25`) vs `none` (`vignette: 0.0`)
  5. Dominant devices: `stamp` + `strike_replace` + `evidence_card` vs `word_illustration` + `ui_label` + `terminal`
