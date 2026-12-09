# Family 6: Gaming & Hype (`gaming`)

Gameplay-centric edits spanning high-retention highlight montages, patient board/strategy storytelling, and broadcast-style esports VOD analysis.

---

## 1. `gaming-hype` — High-Energy Gameplay Highlight

- **One-line description:** Adrenaline highlight reel featuring 4-frame zoom punches, flash/shake impacts, center karaoke captions, meme reactions, and driving electronic music.
- **Suits:** FPS/BR highlights, streamer challenge montages, high-energy gaming clips (1–12 min, 16:9 / 9:16).
- **Resembles (`fit.references`):** TommyInnit (high-energy segments), MrBeast Gaming, Valorant highlight editors.
- **Draft JSON:** [`gaming-hype.json`](../drafts/presets/gaming-hype.json)

### Metrics **[Estimated]** *(Candidate references: Valorant/Minecraft challenge montage)*
- **Visual changes/min:** *Estimated* `30–44/min` body (`38–55/min` intro, `24–34/min` demo).
- **Hard cuts/min:** *Estimated* `16–24/min` (trims pauses > `0.18 s`).
- **Zooms:** *Estimated* `4f` in / `6f` out (`1.6×–2.6×`, hold `0.6–2.0 s`, `-12°` tilt, motion blur on, shake `0.80`).
- **Captions:** *Estimated* `karaoke` mode (4 words, uppercase, middle, highlighted).
- **SFX/min:** *Estimated* maximum (`0.90`) — `whoosh_short`, `impact`, `zap`, `boom` (`-8 dB`).
- **Music & level:** *Estimated* `electronic-hype` continuous bed (`-19 dB` ducked).
- **Palette & look:** *Estimated* `neon-arcade`.
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `short-retention` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `30–44/min` (mid 37) vs `38–52/min` (mid 45)
  2. `text.captions.mode`: `karaoke` (4 words) vs `pop` (3 words)
  3. `sound.music.mood`: `electronic-hype` vs `trap-subtle-pulse`
  4. `look`: `neon-arcade` vs `vertical-high-contrast`
  5. `footage` & dominant devices: gameplay-first (`kinetic_caption` + `mood` + `meme`) vs screen/talking-head 9:16 (`word_illustration` + `counter_roll` + `stamp`)

---

## 2. `gaming-strategy` — Patient Strategy & Challenge Story

- **One-line description:** Gameplay-first strategy and challenge narrative keeping overlays sparse (3–6/min) so the live board carries tension, punctuated by red pointer arrows and blunder stamps.
- **Suits:** Chess, strategy games, challenge runs, speedrun/puzzle storytelling (10–40 min, 16:9).
- **Resembles (`fit.references`):** bog (`JfTrU4aV7AA` *Noob with infinite queens VS best chess AI*), GothamChess (analysis), Summoning Salt (pacing).
- **Draft JSON:** [`gaming-strategy.json`](../drafts/presets/gaming-strategy.json)

### Metrics **[Measured visually + Estimated audio]**
- **Visual changes/min:** **[Measured]** `3.2/min` overall (`66` events in `20:32`, median gap `4.33 s`, `47.5%` gaps > `5 s`). Profile: `3–6/min` body, `8–12/min` intro, `2–5/min` live board play.
- **Hard cuts/min:** **[Measured]** `2.0/min` (`41` events, median gap `6.72 s`).
- **Zooms:** *Estimated* `10f` in / `14f` out (`1.3×–1.85×`, hold `2.5–6.5 s`, `+8°` subtle tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* sparse (`0.30`) — `whoosh_short`, `riser`, `stamp_hit` on blunders/reveals (`-13 dB`).
- **Music & level:** *Estimated* `tension-synth` continuous bed (`-25 dB` ducked).
- **Palette & look:** *Estimated* `footage-first` (`vignette: 0.15`).
- **Loudness:** *Estimated* `-15 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `review-product` (6 differing metrics):
  1. `pacing.visualsPerMin.body`: `3–6/min` (mid 4.5) vs `11–16/min` (mid 13.5)
  2. `camera.zoom.tiltDeg`: `+8°` vs `0°`
  3. `sound.music.mood`: `tension-synth` vs `chill-beats`
  4. `look`: `footage-first` vs `review-studio`
  5. `transitions.betweenSections`: `dip_to_black` vs `film_dissolve`
  6. Dominant devices: `arrow` + `highlight` + `stamp` vs `lower_third` + `before_after` + `counter_roll`

---

## 3. `gaming-esports` — Tactical Esports Breakdown

- **One-line description:** Broadcast-grade match and VOD analysis featuring spotlighted minimaps/HUDs, play-flow diagrams, rolling stat counters, and lower-third player tags.
- **Suits:** Esports match recaps, pro VOD reviews, meta/patch breakdowns (6–25 min, 16:9).
- **Resembles (`fit.references`):** theScore esports, Pro Valorant / League VOD Analysts.
- **Draft JSON:** [`gaming-esports.json`](../drafts/presets/gaming-esports.json)

### Metrics **[Estimated]** *(Candidate references: theScore esports story; Pro VOD tactical breakdown)*
- **Visual changes/min:** *Estimated* `15–21/min` body (`20–26/min` intro, `12–16/min` demo).
- **Hard cuts/min:** *Estimated* `8–12/min`.
- **Zooms:** *Estimated* `7f` in / `10f` out (`1.45×–2.2×`, hold `1.8–4.5 s`, `-6°` tilt, motion blur on).
- **Captions:** *Estimated* `none` (`ChapterCard` + `LowerThird` broadcast graphics).
- **SFX/min:** *Estimated* moderate-high (`0.65`) — `whoosh_short`, `riser`, `impact` (`-11 dB`).
- **Music & level:** *Estimated* `sports-electronic` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `esports-broadcast` (`cool-teal` mood).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `review-benchmark` (4 differing metrics):
  1. `camera.zoom.tiltDeg`: `-6°` vs `0°`
  2. `sound.music.mood`: `sports-electronic` vs `ambient-tech`
  3. `look`: `esports-broadcast` vs `terminal-noir`
  4. Dominant devices: `spotlight` + `arrow` + `lower_third` + `chapter_card` vs `stat_chart` + `gauge` + `progress_bar` + `before_after`
