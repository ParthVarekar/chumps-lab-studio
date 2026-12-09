# Family 7: Short-Form Vertical (`short`)

Mobile-first `9:16` edits engineered for Shorts, Reels, and TikTok safe zones, vertical readability, and scroll-stopping retention.

---

## 1. `short-retention` — High-Retention Vertical Hook

- **One-line description:** Aggressive 9:16 retention edit cutting every pause over 0.15 s, flipping visual states every 1–2 s, and landing bold middle pop captions with boom/whoosh hooks.
- **Suits:** Viral tech takes, fast stories, app reveals, high-retention Shorts/Reels/TikToks (15–60 s, 9:16).
- **Resembles (`fit.references`):** Top YouTube Shorts tech/story hooks, high-retention vertical creator edits.
- **Draft JSON:** [`short-retention.json`](../drafts/presets/short-retention.json)

### Metrics **[Estimated]** *(Candidate references: Viral 45s tech/story Short with 0.15s jump cuts)*
- **Visual changes/min:** *Estimated* `38–52/min` body (`48–65/min` opening hook, max hold `2.0 s`).
- **Hard cuts/min:** *Estimated* `22–32/min` (trims silences > `0.15 s`).
- **Zooms:** *Estimated* `4f` in / `6f` out (`1.5×–2.4×`, hold `0.6–1.8 s`, `-8°` tilt, motion blur on, shake `0.65`).
- **Captions:** *Estimated* `pop` mode (3 words, uppercase, middle safe zone, highlighted).
- **SFX/min:** *Estimated* high (`0.90`) — `whoosh_short`, `boom`, `pop` (`-9 dB`).
- **Music & level:** *Estimated* `trap-subtle-pulse` continuous bed (`-21 dB` ducked).
- **Palette & look:** *Estimated* `vertical-high-contrast`.
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `gaming-hype` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `38–52/min` (mid 45) vs `30–44/min` (mid 37)
  2. `text.captions.mode`: `pop` (3 words) vs `karaoke` (4 words)
  3. `sound.music.mood`: `trap-subtle-pulse` vs `electronic-hype`
  4. `look`: `vertical-high-contrast` vs `neon-arcade`
  5. Dominant devices: `word_illustration` + `counter_roll` + `stamp` vs `mood` + `meme` + `tilted_label`

---

## 2. `short-quick-facts` — Vertical Rapid Fact Listicle

- **One-line description:** Credible 9:16 stat and fact explainer led by numbered step badges, rolling counters, source evidence cards, and center karaoke captions without meme clutter.
- **Suits:** AI tool lists, finance/science facts, "3 things you didn't know" vertical explainers (25–60 s, 9:16).
- **Resembles (`fit.references`):** Cleo Abram (Shorts), VisualCapitalist Shorts.
- **Draft JSON:** [`short-quick-facts.json`](../drafts/presets/short-quick-facts.json)

### Metrics **[Estimated]** *(Candidate references: Cleo Abram 45s fact Short; VisualCapitalist vertical clip)*
- **Visual changes/min:** *Estimated* `26–36/min` body (`32–42/min` intro, `20–28/min` demo).
- **Hard cuts/min:** *Estimated* `14–20/min`.
- **Zooms:** *Estimated* `6f` in / `8f` out (`1.35×–1.9×`, hold `0.8–2.2 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `karaoke` mode (4 words, sentence case, middle, highlighted).
- **SFX/min:** *Estimated* high (`0.70`) — `tock` + `chime` on counters, `whoosh_short` (`-11 dB`).
- **Music & level:** *Estimated* `curious-electronic` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `terminal-noir`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `review-benchmark` (5 differing metrics):
  1. `pacing.visualsPerMin.body`: `26–36/min` (mid 31) vs `16–22/min` (mid 19)
  2. `text.captions`: `karaoke / middle` vs `none / bottom`
  3. `sound.music.mood`: `curious-electronic` vs `ambient-tech`
  4. `color.mood`: `none` vs `cool-teal`
  5. Dominant devices: `step_badge` + `evidence_card` + `word_illustration` vs `stat_chart` + `gauge` + `before_after`

---

## 3. `short-native-captions` — Vertical Native Captions

- **One-line description:** Clean social-native vertical edit where centered karaoke captions and gentle sentence punch-ins carry the clip with minimal graphic clutter.
- **Suits:** Founder thoughts, podcast clips, opinions, authentic TikTok/Reels updates (15–90 s, 9:16).
- **Resembles (`fit.references`):** Native TikTok/Reels creator talking-head and screen clips.
- **Draft JSON:** [`short-native-captions.json`](../drafts/presets/short-native-captions.json)

### Metrics **[Estimated]** *(Candidate references: Minimal native TikTok/Reels creator clip with center karaoke captions)*
- **Visual changes/min:** *Estimated* `12–18/min` body (`16–22/min` intro, `10–14/min` demo).
- **Hard cuts/min:** *Estimated* `8–12/min`.
- **Zooms:** *Estimated* `8f` in / `10f` out (`1.2×–1.6×`, hold `1.5–4.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `karaoke` mode (4 words, sentence case, middle, highlighted).
- **SFX/min:** *Estimated* light (`0.25`) — `blip` and soft `pop` (`-14 dB`), no zoom whooshes.
- **Music & level:** *Estimated* `lofi-chill` continuous bed (`-22 dB` ducked).
- **Palette & look:** *Estimated* `clean-social-white`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-linkedin-explainer` (5 differing metrics):
  1. `text.captions`: `karaoke / middle` vs `line / bottom`
  2. `sound.music.mood`: `lofi-chill` vs `corporate-minimal`
  3. `look`: `clean-social-white` vs `corporate-slate`
  4. `transitions.betweenSections`: `cut` vs `slide`
  5. Dominant devices: `zoom_hold` + caption-led minimal overlays vs `stat_chart` + `diagram_flow` + `strike_replace`

---

## 4. `short-micro-tutorial` — Vertical Micro-Tutorial

- **One-line description:** Phone-readable 9:16 software tip using tight 1.8×–2.8× spotlight zooms onto exact UI buttons, cursor glides, toast alerts, and top-safe captions.
- **Suits:** Mobile/desktop app tips, Figma/CSS tricks, AI prompt workflows in vertical feeds (20–60 s, 9:16).
- **Resembles (`fit.references`):** Figma / Webflow 45-second vertical product tips.
- **Draft JSON:** [`short-micro-tutorial.json`](../drafts/presets/short-micro-tutorial.json)

### Metrics **[Estimated]** *(Candidate references: Figma 45s 9:16 feature tip)*
- **Visual changes/min:** *Estimated* `18–26/min` body (`22–30/min` intro, `14–22/min` demo).
- **Hard cuts/min:** *Estimated* `9–14/min`.
- **Zooms:** *Estimated* `7f` in / `9f` out (`1.8×–2.8×`, hold `1.2–3.0 s`, `0°` tilt, motion blur on).
- **Captions:** *Estimated* `pop` mode (4 words, sentence case, **top** safe zone, highlighted).
- **SFX/min:** *Estimated* moderate-high (`0.60`) — `whoosh_short`, `mouse_click`, `blip` (`-12 dB`).
- **Music & level:** *Estimated* `upbeat-tech` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `clean-light-ui`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `tutorial-quick-tip` (4 differing metrics):
  1. `text.captions.position`: `top` vs `bottom`
  2. `look`: `clean-light-ui` vs `footage-first`
  3. `transitions.betweenSections`: `slide` vs `wipe`
  4. Dominant devices & zoom scale: `spotlight` + `toast_card` (`1.8×–2.8×` 9:16 crop) vs `code_block` + `strike_replace` (`1.7×–2.5×` 16:9 crop)
