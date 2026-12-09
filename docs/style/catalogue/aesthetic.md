# Family 10: Aesthetic (`aesthetic`)

Strongly opinionated visual & tonal identities where color palette, typography, texture, and transition grammar define the style across topics.

---

## 1. `aesthetic-retro-vhs` — Retro CRT & Glitch Archive

- **One-line description:** Analog tape-and-CRT homage built on RGB glitch tears, monospace typewriter cards, heavy film grain (`0.45`), deep edge vignette (`0.50`), and warm tape fade.
- **Suits:** Retro computing, 90s gaming history, analog horror essays, synth nostalgia (2–20 min, 16:9 / 9:16).
- **Resembles (`fit.references`):** Retro CRT / VHS digital essay aesthetics.
- **Draft JSON:** [`aesthetic-retro-vhs.json`](../drafts/presets/aesthetic-retro-vhs.json)

### Metrics **[Estimated]** *(Candidate references: VHS/CRT retro computing visual essay)*
- **Visual changes/min:** *Estimated* `12–18/min` body (`16–22/min` intro, `10–14/min` demo).
- **Hard cuts/min:** *Estimated* `6–9/min` (`glitch` between sections).
- **Zooms:** *Estimated* `12f` in / `14f` out (`1.3×–1.8×`, hold `2.0–5.5 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (5 words, uppercase, bottom).
- **SFX/min:** *Estimated* moderate (`0.55`) — `glitch_stutter`, `whoosh_out` (`-11 dB`).
- **Music & level:** *Estimated* `synthwave-ambient` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `retro-crt` (`warm-film`, `vignette: 0.50`, `grain: 0.45`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-linkedin-explainer` (6 differing metrics):
  1. `sound.music.mood`: `synthwave-ambient` vs `corporate-minimal`
  2. `look`: `retro-crt` vs `corporate-slate`
  3. `transitions.betweenSections`: `glitch` vs `slide`
  4. `pacing.deadAir`: `trim: false, maxPauseSec: 0.9` vs `trim: true, maxPauseSec: 0.3`
  5. `color`: `warm-film, grain 0.45, vignette 0.50` vs `none, grain 0.0, vignette 0.05`

---

## 2. `aesthetic-synthwave` — Neon Synthwave Grid

- **One-line description:** High-gloss magenta/cyan neon aesthetic on deep indigo featuring additive glow dissolves, animated gauges, neural nets, and driving outrun synth.
- **Suits:** Creative coding showcases, AI future reels, 3D/shader breakdowns, synth music videos (1–10 min, 16:9 / 9:16).
- **Resembles (`fit.references`):** Outrun / synthwave creative-tech visualizers.
- **Draft JSON:** [`aesthetic-synthwave.json`](../drafts/presets/aesthetic-synthwave.json)

### Metrics **[Estimated]** *(Candidate references: Neon outrun tech/3D showcase reel)*
- **Visual changes/min:** *Estimated* `16–24/min` body (`22–30/min` intro, `14–20/min` demo).
- **Hard cuts/min:** *Estimated* `8–12/min` (`additive_dissolve` within sections, `whip` between).
- **Zooms:** *Estimated* `7f` in / `10f` out (`1.4×–2.1×`, hold `1.2–3.2 s`, `-10°` tilt, motion blur on).
- **Captions:** *Estimated* `karaoke` mode (4 words, uppercase, bottom, highlighted).
- **SFX/min:** *Estimated* high (`0.70`) — `whoosh`, `riser`, `zap` (`-10 dB`).
- **Music & level:** *Estimated* `outrun-synth` continuous bed (`-20 dB` ducked).
- **Palette & look:** *Estimated* `synthwave-neon` (`night-blue` mood, `vignette: 0.28`, `grain: 0.05`).
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `aesthetic-terminal-hacker` (6 differing metrics):
  1. `text.captions.mode`: `karaoke` vs `none`
  2. `sound.music.mood`: `outrun-synth` vs `dark-minimal-pulse`
  3. `look`: `synthwave-neon` vs `phosphor-cli`
  4. `transitions`: `additive_dissolve / whip` vs `cut / glitch`
  5. `color`: `night-blue` vs `none`
  6. Dominant devices: `SlideTitle` + `gauge` + `neural_net` vs `terminal` + `code_block` + `typewriter_title`

---

## 3. `aesthetic-terminal-hacker` — Monospace Terminal Matrix

- **One-line description:** Pure phosphor-on-black CLI aesthetic using monospace typography everywhere, live terminal command typing, typewriter code blocks, and mechanical key foley.
- **Suits:** CLI tool demos, Neovim/dotfiles showcases, Linux ricing, Rust/security walkthroughs (3–20 min, 16:9).
- **Resembles (`fit.references`):** Terminal/CLI ricing showcases and minimalist hacker UI reels.
- **Draft JSON:** [`aesthetic-terminal-hacker.json`](../drafts/presets/aesthetic-terminal-hacker.json)

### Metrics **[Estimated]** *(Candidate references: Neovim/CLI ricing showcase)*
- **Visual changes/min:** *Estimated* `14–20/min` body (`18–24/min` intro, `8–12/min` demo).
- **Hard cuts/min:** *Estimated* `7–10/min` (`glitch` between sections).
- **Zooms:** *Estimated* `7f` in / `9f` out (`1.5×–2.3×`, hold `1.8–5.0 s`, `-6°` tilt, no motion blur).
- **Captions:** *Estimated* `none`.
- **SFX/min:** *Estimated* moderate-high (`0.65`) — `typing`, `key`, `whoosh_short` (`-12 dB`).
- **Music & level:** *Estimated* `dark-minimal-pulse` continuous bed (`-25 dB` ducked).
- **Palette & look:** *Estimated* `phosphor-cli`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `doc-narrative` (5 differing metrics):
  1. `sound.music.mood`: `dark-minimal-pulse` vs `dramatic-pulse`
  2. `look`: `phosphor-cli` vs `dramatic-crimson`
  3. `transitions.betweenSections`: `glitch` vs `dip_to_black`
  4. `color`: `none` (`vignette: 0.25`) vs `bleach-bypass` (`vignette: 0.35`)
  5. Dominant devices: `terminal` + `code_block` + `typewriter_title` + `bracket_callout` vs `evidence_card` + `stamp` + `counter_roll`

---

## 4. `aesthetic-editorial` — Swiss Editorial Minimal

- **One-line description:** Gallery-grade typographic restraint with generous margins, pure cross-dissolves, underline highlights, quiet 24-frame optical pushes, and zero visual noise.
- **Suits:** Design & architecture essays, typography studies, luxury brand stories (3–20 min, 16:9).
- **Resembles (`fit.references`):** Vox (minimal design essays), Apple Design Reels, Monocle Video.
- **Draft JSON:** [`aesthetic-editorial.json`](../drafts/presets/aesthetic-editorial.json)

### Metrics **[Estimated]** *(Candidate references: Vox design essay; Apple craft reel)*
- **Visual changes/min:** *Estimated* `7–11/min` body (`9–12/min` intro, `5–8/min` demo).
- **Hard cuts/min:** *Estimated* `2–4/min` (`cross_dissolve` / `dip_to_black`).
- **Zooms:** *Estimated* `24f` in / `24f` out (`1.15×–1.45×`, hold `3.5–8.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (7 words, sentence case, bottom).
- **SFX/min:** *Estimated* near-silent (`0.12`, soft `knock` only at `-17 dB`, zero whooshes).
- **Music & level:** *Estimated* `minimal-acoustic` continuous bed (`-27 dB` ducked).
- **Palette & look:** *Estimated* `swiss-editorial` (`grain: 0.06`, zero vignette).
- **Loudness:** *Estimated* `-16 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `calm-educator` (6 differing metrics):
  1. `sound.music.mood`: `minimal-acoustic` vs `piano-warm`
  2. `look`: `swiss-editorial` vs `warm-paper`
  3. `transitions.betweenSections`: `dip_to_black` vs `film_dissolve`
  4. `pacing.deadAir`: `trim: false, maxPauseSec: 1.2` vs `trim: true, maxPauseSec: 0.9`
  5. `color`: `none, vignette 0.0` vs `warm-film, vignette 0.15`

---

## 5. `aesthetic-brutalist` — Brutalist Bold Poster

- **One-line description:** Stark poster-art energy with zero border radii, hard cuts only, giant uppercase kinetic words, tilted thick-outline labels, and heavy impact thuds.
- **Suits:** Creative manifestos, streetwear/indie game promos, bold graphic essays (30 s–6 min, 16:9 / 9:16 / 1:1).
- **Resembles (`fit.references`):** Brutalist graphic-design poster reels & bold typographic manifestos.
- **Draft JSON:** [`aesthetic-brutalist.json`](../drafts/presets/aesthetic-brutalist.json)

### Metrics **[Estimated]** *(Candidate references: Brutalist kinetic typography poster reel)*
- **Visual changes/min:** *Estimated* `24–34/min` body (`30–42/min` intro, `18–26/min` demo).
- **Hard cuts/min:** *Estimated* `15–22/min` (`cut` / `wipe`, zero soft fades).
- **Zooms:** *Estimated* `3f` in / `3f` out (`1.5×–2.4×`, hold `0.8–2.2 s`, `0°` tilt, no blur, shake `0.55`).
- **Captions:** *Estimated* `pop` mode (3 words, uppercase, middle, highlighted).
- **SFX/min:** *Estimated* high (`0.85`) — `stamp_hit`, `boom`, `thud` (`-9 dB`).
- **Music & level:** *Estimated* `industrial-beat` continuous bed (`-20 dB` ducked).
- **Palette & look:** *Estimated* `brutalist-acid` (`mono-contrast`, `grain: 0.15`, `vignette: 0.0`).
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `short-quick-facts` (6 differing metrics):
  1. `camera.zoom.scale`: `1.5×–2.4×` (mid 1.95×) vs `1.35×–1.9×` (mid 1.62×)
  2. `text.captions.mode`: `pop` (3 words uppercase) vs `karaoke` (4 words sentence)
  3. `sound.music.mood`: `industrial-beat` vs `curious-electronic`
  4. `look`: `brutalist-acid` vs `terminal-noir`
  5. `color`: `mono-contrast, grain 0.15, vignette 0.0` vs `none, grain 0.0, vignette 0.10`
