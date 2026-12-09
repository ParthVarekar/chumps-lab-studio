# Family 8: Professional (`pro`)

Enterprise-ready SaaS demos, kinetic launch trailers, summit recaps, and B2B feed explainers built for brand trust and crisp UI legibility.

---

## 1. `pro-product-demo` — Clean SaaS Product Demo

- **One-line description:** Polished B2B software walkthrough combining eased 14-frame zooms, cursor glides, toast confirmations, before/after splits, and zero comedic distractions.
- **Suits:** Customer onboarding, feature launches, docs embeds, sales enablement demos (90 s–8 min, 16:9).
- **Resembles (`fit.references`):** Linear Product Videos, Stripe Docs Demos, Notion Releases.
- **Draft JSON:** [`pro-product-demo.json`](../drafts/presets/pro-product-demo.json)

### Metrics **[Estimated]** *(Candidate references: Linear feature demo; Stripe product walkthrough)*
- **Visual changes/min:** *Estimated* `11–15/min` body (`14–18/min` intro, `9–13/min` demo).
- **Hard cuts/min:** *Estimated* `4–7/min`.
- **Zooms:** *Estimated* `14f` in / `16f` out (`1.35×–1.9×`, hold `2.2–5.5 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (7 words, sentence case, bottom).
- **SFX/min:** *Estimated* restrained (`0.45`) — `mouse_click`, `blip`, soft `whoosh_out` (`-14 dB`).
- **Music & level:** *Estimated* `corporate-minimal` continuous bed (`-26 dB` ducked).
- **Palette & look:** *Estimated* `corporate-slate`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-linkedin-explainer` (4 differing metrics):
  1. `pacing.visualsPerMin.body`: `11–15/min` (mid 13) vs `14–20/min` (mid 17)
  2. `camera.zoom.inFrames`: `14f` vs `10f`
  3. `transitions.betweenSections`: `cross_dissolve` vs `slide`
  4. Dominant devices: `cursor_glide` + `spotlight` + `toast_card` + `before_after` vs `stat_chart` + `diagram_flow` + `strike_replace` + `counter_roll`

---

## 2. `pro-saas-launch` — Kinetic Product Launch

- **One-line description:** High-craft launch trailer propelled by motion-blur slide titles, rolling metrics, progress bars, slatted/whip transitions, and driving synth energy.
- **Suits:** Product Hunt launches, major release trailers, changelog reels, keynote openers (45–180 s, 16:9 / 1:1).
- **Resembles (`fit.references`):** Vercel / Raycast / Linear Launch Films.
- **Draft JSON:** [`pro-saas-launch.json`](../drafts/presets/pro-saas-launch.json)

### Metrics **[Estimated]** *(Candidate references: Raycast/Vercel launch reel)*
- **Visual changes/min:** *Estimated* `22–30/min` body (`28–38/min` intro, `18–26/min` demo).
- **Hard cuts/min:** *Estimated* `12–18/min` (`slats` within sections, `whip` between sections).
- **Zooms:** *Estimated* `7f` in / `9f` out (`1.45×–2.2×`, hold `1.0–2.6 s`, `-8°` tilt, motion blur on).
- **Captions:** *Estimated* `none` (big kinetic `SlideTitle` headlines).
- **SFX/min:** *Estimated* high (`0.80`) — `whoosh`, `impact`, `chime` (`-10 dB`).
- **Music & level:** *Estimated* `synth-pulse` continuous driving bed (`-20 dB` ducked).
- **Palette & look:** *Estimated* `launch-obsidian` (`mono-contrast`, `vignette: 0.15`).
- **Loudness:** *Estimated* `-13 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `comedy-roast` (5 differing metrics):
  1. `sound.music`: `bed: synth-pulse` vs `sections: rock-tension`
  2. `look`: `launch-obsidian` vs `terminal-noir`
  3. `transitions.withinSection`: `slats` vs `cut`
  4. `devices.meme.weight`: `0.0` vs `0.45` (plus `shake: false` vs `true`)
  5. Dominant devices: `SlideTitle` + `counter_roll` + `before_after` + `progress_bar` vs `stamp` + `strike_replace` + `evidence_card`

---

## 3. `pro-conference-recap` — Event & Keynote Highlight

- **One-line description:** Credible event recap uniting speaker lower thirds, chapter cards, talk quote cards, B-roll PiP inserts, and warm broadcast grading.
- **Suits:** Developer conferences, summit recaps, panel highlights, customer stories (2–10 min, 16:9).
- **Resembles (`fit.references`):** Vercel Ship Recaps, AWS re:Invent Highlights, Figma Config Recaps.
- **Draft JSON:** [`pro-conference-recap.json`](../drafts/presets/pro-conference-recap.json)

### Metrics **[Estimated]** *(Candidate references: Figma Config / Vercel Ship recap video)*
- **Visual changes/min:** *Estimated* `12–16/min` body (`16–22/min` intro, `10–14/min` demo).
- **Hard cuts/min:** *Estimated* `6–9/min` (`film_dissolve` / `slide`).
- **Zooms:** *Estimated* `14f` in / `16f` out (`1.25×–1.65×`, hold `2.2–5.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (7 words, sentence case, bottom).
- **SFX/min:** *Estimated* low-moderate (`0.35`) — `riser` + `bloom` on chapter openers (`-13 dB`).
- **Music & level:** *Estimated* `uplifting-indie` continuous bed (`-23 dB` ducked).
- **Palette & look:** *Estimated* `broadcast-warm` (`warm-film`, `vignette: 0.15`, `grain: 0.05`).
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-product-demo` (5 differing metrics):
  1. `sound.music.mood`: `uplifting-indie` vs `corporate-minimal`
  2. `look`: `broadcast-warm` vs `corporate-slate`
  3. `transitions`: `film_dissolve / slide` vs `cut / cross_dissolve`
  4. `color`: `warm-film, vignette 0.15, grain 0.05` vs `none, vignette 0.05, grain 0.0`
  5. Dominant devices: `lower_third` + `chapter_card` + `evidence_card` + `broll_pip` vs `cursor_glide` + `spotlight` + `toast_card`

---

## 4. `pro-linkedin-explainer` — B2B Social Feed Explainer

- **One-line description:** Muted-autoplay-friendly `1:1` / `4:5` / `16:9` business explainer with compact 5-word bottom captions, bar charts, flow diagrams, and strikethrough myth-busting.
- **Suits:** LinkedIn B2B thought leadership, executive workflows, SaaS ROI clips (45 s–4 min, 1:1 / 4:5 / 16:9).
- **Resembles (`fit.references`):** Slidebean / Gartner / LinkedIn B2B video explainers.
- **Draft JSON:** [`pro-linkedin-explainer.json`](../drafts/presets/pro-linkedin-explainer.json)

### Metrics **[Estimated]** *(Candidate references: Square 1:1 B2B LinkedIn feed explainer)*
- **Visual changes/min:** *Estimated* `14–20/min` body (`18–26/min` intro, `12–16/min` demo).
- **Hard cuts/min:** *Estimated* `7–11/min`.
- **Zooms:** *Estimated* `10f` in / `12f` out (`1.3×–1.8×`, hold `1.5–4.0 s`, `0°` tilt, no motion blur).
- **Captions:** *Estimated* `line` mode (5 words max for square crop, sentence case, bottom, highlighted).
- **SFX/min:** *Estimated* moderate (`0.40`) — `blip`, `knock`, `whoosh_out` (`-13 dB`).
- **Music & level:** *Estimated* `corporate-minimal` continuous bed (`-24 dB` ducked).
- **Palette & look:** *Estimated* `corporate-slate`.
- **Loudness:** *Estimated* `-14 LUFS`.

### Distinctness Check
- **Nearest neighbour:** `pro-product-demo` (4 differing metrics):
  1. `pacing.visualsPerMin.body`: `14–20/min` (mid 17) vs `11–15/min` (mid 13)
  2. `camera.zoom.inFrames`: `10f` vs `14f`
  3. `transitions.betweenSections`: `slide` vs `cross_dissolve`
  4. Dominant devices & captions: `stat_chart` + `diagram_flow` + `strike_replace` (5-word highlighted captions) vs `cursor_glide` + `spotlight` + `toast_card` (7-word unhighlighted captions)
