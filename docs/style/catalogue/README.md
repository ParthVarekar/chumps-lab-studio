# Style Catalogue & Research Index

Research catalogue for **T-0014** ([design.md](../design.md)), defining **39 presets across 10 families** and **52 traits across 11 groups**.

- **Draft preset profiles:** [`docs/style/drafts/presets/*.json`](../drafts/presets/) (39 files)
- **Draft traits:** [`docs/style/drafts/traits/*.json`](../drafts/traits/) (52 files)
- **Measured local references:** `D:\ChumpsLabStudio\cache\effects-research\summary.json` (Chumps Lab C++ `kAWrJT7vjlI`, Chumps Lab Linux `c-5v6ywR7Pw`, Fireship `G_em1hHPnXY`, colsto `UytYrhYLOKI`, bog `JfTrU4aV7AA`) + `docs/blueprint/01-style-study.md` §1.6 (Linux 9:19 baseline). All other presets are explicitly marked **estimated**.

---

## 1. Final Taxonomy (10 Families, 39 Presets)

Refinements from the starting table in [design.md](../design.md):
- Kept all 38 starting concepts with generic, creator-free preset names (creator names appear only in `fit.references` and research notes).
- Renamed *"TikTok-native captions"* → **`short-native-captions`** (*Vertical Native Captions*) to keep preset titles platform/creator-generic while targeting TikTok/Reels/Shorts in `fit.platforms`.
- Added **`short-micro-tutorial`** (*Vertical Micro-Tutorial*) in **Short-form vertical** (4th preset in the family) because 9:16 screen-first UI tutorials (top-safe captions, 1.8×–2.8× tight UI spotlight zooms, `CursorGlide`, zero memes) differ on 4+ metrics from `short-retention` (40–55/min flash/meme hooks), `short-quick-facts` (stat listicles), and `short-native-captions` (caption-carried clips).
- Kept **Gaming & hype** (3) and **Review & comparison** (3) lean: cross-variants (e.g. cozy walkthrough, hardware teardown) are composed cleanly via `StyleInputs.mix` + traits rather than padding redundant presets.

| Family | File | Presets (39) |
|---|---|---|
| 1. Tech explainer (`tech`) | [tech.md](tech.md) | [`chumps-lab`](../drafts/presets/chumps-lab.json) *(default, measured)*, [`tech-fast-explainer`](../drafts/presets/tech-fast-explainer.json) *(measured)*, [`tech-deep-dive`](../drafts/presets/tech-deep-dive.json), [`tech-news-recap`](../drafts/presets/tech-news-recap.json) |
| 2. Tutorial & course (`tutorial`) | [tutorial.md](tutorial.md) | [`tutorial-minimal`](../drafts/presets/tutorial-minimal.json), [`tutorial-step-course`](../drafts/presets/tutorial-step-course.json), [`tutorial-quick-tip`](../drafts/presets/tutorial-quick-tip.json), [`tutorial-live-coding`](../drafts/presets/tutorial-live-coding.json) |
| 3. Calm educator (`calm`) | [calm.md](calm.md) | [`calm-educator`](../drafts/presets/calm-educator.json), [`calm-whiteboard`](../drafts/presets/calm-whiteboard.json), [`calm-study-lofi`](../drafts/presets/calm-study-lofi.json), [`calm-kid-friendly`](../drafts/presets/calm-kid-friendly.json) |
| 4. Documentary & story (`doc`) | [doc.md](doc.md) | [`doc-documentary`](../drafts/presets/doc-documentary.json), [`doc-investigative`](../drafts/presets/doc-investigative.json) *(measured)*, [`doc-narrative`](../drafts/presets/doc-narrative.json), [`doc-history`](../drafts/presets/doc-history.json) |
| 5. Comedy & entertainment (`comedy`) | [comedy.md](comedy.md) | [`comedy-meme-chaos`](../drafts/presets/comedy-meme-chaos.json), [`comedy-deadpan`](../drafts/presets/comedy-deadpan.json), [`comedy-reaction`](../drafts/presets/comedy-reaction.json), [`comedy-roast`](../drafts/presets/comedy-roast.json) |
| 6. Gaming & hype (`gaming`) | [gaming.md](gaming.md) | [`gaming-hype`](../drafts/presets/gaming-hype.json), [`gaming-strategy`](../drafts/presets/gaming-strategy.json) *(measured)*, [`gaming-esports`](../drafts/presets/gaming-esports.json) |
| 7. Short-form vertical (`short`) | [short.md](short.md) | [`short-retention`](../drafts/presets/short-retention.json), [`short-quick-facts`](../drafts/presets/short-quick-facts.json), [`short-native-captions`](../drafts/presets/short-native-captions.json), [`short-micro-tutorial`](../drafts/presets/short-micro-tutorial.json) |
| 8. Professional (`pro`) | [pro.md](pro.md) | [`pro-product-demo`](../drafts/presets/pro-product-demo.json), [`pro-saas-launch`](../drafts/presets/pro-saas-launch.json), [`pro-conference-recap`](../drafts/presets/pro-conference-recap.json), [`pro-linkedin-explainer`](../drafts/presets/pro-linkedin-explainer.json) |
| 9. Review & comparison (`review`) | [review.md](review.md) | [`review-product`](../drafts/presets/review-product.json), [`review-benchmark`](../drafts/presets/review-benchmark.json), [`review-tier-list`](../drafts/presets/review-tier-list.json) |
| 10. Aesthetic (`aesthetic`) | [aesthetic.md](aesthetic.md) | [`aesthetic-retro-vhs`](../drafts/presets/aesthetic-retro-vhs.json), [`aesthetic-synthwave`](../drafts/presets/aesthetic-synthwave.json), [`aesthetic-terminal-hacker`](../drafts/presets/aesthetic-terminal-hacker.json), [`aesthetic-editorial`](../drafts/presets/aesthetic-editorial.json), [`aesthetic-brutalist`](../drafts/presets/aesthetic-brutalist.json) |

**Pairwise distinctness verified:** Every single pair among all 741 preset pairs differs on **≥ 4 measured/specified metrics** (minimum across all 741 pairs = 4; rule requires ≥ 3).

---

## 2. Trait Groups & Complete Index (52 Traits in 11 Groups)

All trait JSONs live under `docs/style/drafts/traits/<id>.json`. Every conflict reference is verified symmetric. `sectionSafe: true` traits can be applied per section in `StylePlan`; `sectionSafe: false` traits lock look, color, typography, caption mode, or aspect rules globally.

| Group | Count | Traits (with opposite pairs & `sectionSafe`) |
|---|---|---|
| `energy` | 4 | [`energy-punchier`](../drafts/traits/energy-punchier.json) *(safe)* ↔ [`energy-calmer`](../drafts/traits/energy-calmer.json) *(safe)*; [`energy-hype-intro`](../drafts/traits/energy-hype-intro.json) *(safe)*; [`energy-demo-breathe`](../drafts/traits/energy-demo-breathe.json) *(safe)* |
| `humor` | 5 | [`humor-no-memes`](../drafts/traits/humor-no-memes.json) *(safe)* ↔ [`humor-more-memes`](../drafts/traits/humor-more-memes.json) *(safe)* / [`humor-meme-heavy`](../drafts/traits/humor-meme-heavy.json) *(safe)*; [`humor-dry-deadpan`](../drafts/traits/humor-dry-deadpan.json) *(safe)*; [`humor-serious-tone`](../drafts/traits/humor-serious-tone.json) *(safe)* |
| `captions` | 6 | [`captions-off`](../drafts/traits/captions-off.json) *(global)* ↔ [`captions-pop`](../drafts/traits/captions-pop.json) *(global)* / [`captions-line`](../drafts/traits/captions-line.json) *(global)* / [`captions-karaoke`](../drafts/traits/captions-karaoke.json) *(global)*; [`captions-center`](../drafts/traits/captions-center.json) *(global)* ↔ [`captions-top`](../drafts/traits/captions-top.json) *(global)* |
| `camera` | 7 | [`camera-snap-zoom`](../drafts/traits/camera-snap-zoom.json) *(safe)* ↔ [`camera-slow-push`](../drafts/traits/camera-slow-push.json) *(safe)* ↔ [`camera-static`](../drafts/traits/camera-static.json) *(safe)*; [`camera-more-zooms`](../drafts/traits/camera-more-zooms.json) *(safe)* ↔ [`camera-fewer-zooms`](../drafts/traits/camera-fewer-zooms.json) *(safe)*; [`camera-3d-tilt`](../drafts/traits/camera-3d-tilt.json) *(safe)*; [`camera-no-shake`](../drafts/traits/camera-no-shake.json) *(safe)* |
| `transitions` | 5 | [`transitions-hard-cuts`](../drafts/traits/transitions-hard-cuts.json) *(safe)* ↔ [`transitions-dissolves`](../drafts/traits/transitions-dissolves.json) *(safe)* ↔ [`transitions-whip-heavy`](../drafts/traits/transitions-whip-heavy.json) *(safe)* / [`transitions-glitch-cuts`](../drafts/traits/transitions-glitch-cuts.json) *(safe)*; [`transitions-chapter-cards`](../drafts/traits/transitions-chapter-cards.json) *(safe)* |
| `sound` | 7 | [`sound-music-off`](../drafts/traits/sound-music-off.json) *(safe)* ↔ [`sound-music-up`](../drafts/traits/sound-music-up.json) *(safe)* / [`sound-music-subtle`](../drafts/traits/sound-music-subtle.json) *(safe)*; [`sound-lofi-bed`](../drafts/traits/sound-lofi-bed.json) *(global)* ↔ [`sound-synth-bed`](../drafts/traits/sound-synth-bed.json) *(global)*; [`sound-sfx-heavy`](../drafts/traits/sound-sfx-heavy.json) *(safe)* ↔ [`sound-sfx-minimal`](../drafts/traits/sound-sfx-minimal.json) *(safe)* |
| `color` | 4 | [`color-clean-neutral`](../drafts/traits/color-clean-neutral.json) *(global)* ↔ [`color-warm-film`](../drafts/traits/color-warm-film.json) *(global)* / [`color-cool-noir`](../drafts/traits/color-cool-noir.json) *(global)* / [`color-vhs-grain`](../drafts/traits/color-vhs-grain.json) *(global)* |
| `text` | 4 | [`text-all-caps`](../drafts/traits/text-all-caps.json) *(global)* ↔ [`text-sentence-case`](../drafts/traits/text-sentence-case.json) *(global)*; [`text-typewriter-titles`](../drafts/traits/text-typewriter-titles.json) *(global)* ↔ [`text-clean-lower-thirds`](../drafts/traits/text-clean-lower-thirds.json) *(global)* |
| `overlay-density` | 3 | [`overlay-dense`](../drafts/traits/overlay-dense.json) *(safe)* ↔ [`overlay-sparse`](../drafts/traits/overlay-sparse.json) *(safe)*; [`overlay-evidence-heavy`](../drafts/traits/overlay-evidence-heavy.json) *(safe)* |
| `platform-safety` | 4 | [`safety-vertical-916`](../drafts/traits/safety-vertical-916.json) *(global)* ↔ [`safety-square-11`](../drafts/traits/safety-square-11.json) *(global)*; [`safety-accessible-captions`](../drafts/traits/safety-accessible-captions.json) *(global)*; [`safety-no-flash`](../drafts/traits/safety-no-flash.json) *(global)* |
| `pacing` | 3 | [`pacing-tight-trim`](../drafts/traits/pacing-tight-trim.json) *(safe)* ↔ [`pacing-natural-pauses`](../drafts/traits/pacing-natural-pauses.json) *(safe)*; [`pacing-hyper-cut`](../drafts/traits/pacing-hyper-cut.json) *(safe)* |

---

## 3. Gaps Table (for T-0015, T-0017, T-0023)

Audited directly against `sidecar/src/cls_sidecar/planner.py`, `app/shared/intents.ts`, `docs/reference/components.md`, `engine/src/look/looks.ts`, `engine/src/look/fonts.ts`, `engine/src/seq/defs.ts`, and `D:\ChumpsLabStudio\library\sfx\catalog.json`.

### A. Devices & Motion Components

| Gap | Category | What exists today | What is needed | Priority | Target task |
|---|---|---|---|---|---|
| Wire 21 existing components as `DeviceId`s | Device contract | `planner.py` only has 14 devices; `docs/reference/components.md` has 45 React components (`SlideTitle`, `TiltedLabel`, `TypewriterTitle`, `Stamp`, `StrikeReplace`, `CounterRoll`, `CursorGlide`, `ToastCard`, `BracketCallout`, `DiagramFlow`, `DocHighlightCard`, `ProgressBar`, `BeforeAfter`, `ChapterCard`, `EvidenceCard`, `StepBadge`, `LowerThird`, `VideoClip`, `Highlight`, `Spotlight`, `Arrow`) | Register all 35 preset-referenced devices in `app/shared/devices.ts` with recipe parameters | **P0** | T-0015 / T-0016 |
| `slats` & `glitch` transition wiring | Transitions | `Reveal` (`slats`) and `Glitch` exist as moment components (`tiles.ts`) but not in `seq/defs.ts` `TRANSITIONS` | Allow `transitions.betweenSections` to compile component transitions (`slats`, `glitch`, `flash`) | **P0** | T-0015 / T-0016 |
| `CalloutCard` / `CitationPill` | Component + Device | `DocHighlightCard` is heavy dark/off-white evidence card | Minimal frosted/paper citation pill for `calm-educator`, `doc-documentary`, `pro-linkedin-explainer` | **P1** | T-0017 / T-0023 |
| `SplitCompare` | Component + Device | `BeforeAfter` is wipe divider only | Side-by-side 2-up A vs B frame & spec table for `review-benchmark`, `review-product` | **P1** | T-0023 |
| `TierBoard` | Component + Device | `Stamp` slams per-item only | S/A/B/C/D/F horizontal tier-list board with item drop-in for `review-tier-list` | **P1** | T-0023 |
| `speed_ramp` intent/device | Device | `speed` intent is constant factor per clip (`intents.ts`); `time_remapping` is bare effect | Speed-ramp preset wrapper (e.g. 4× fast-forward with `whoosh_short` cue) for `tutorial-quick-tip`, `gaming-hype` | **P1** | T-0016 |
| `CRTScanlines` | Component + Device | `Glitch` + `Vignette` + `noise` exist separately | Combined scanline + subtle chromatic RGB + VHS timestamp HUD for `aesthetic-retro-vhs` | **P2** | T-0023 |
| `TimelineScrubber` | Component + Device | `ProgressBar` shows 0–100% only | Horizontal multi-milestone date/era bar for `doc-history`, `pro-conference-recap` | **P2** | T-0017 / T-0023 |
| `ScoreBug` | Component + Device | `CounterRoll` shows one number | Compact team/player HUD scoreboard for `gaming-esports`, `gaming-strategy` | **P2** | T-0023 |
| `talking_head_cut` (`planned`) | Device | Marked `planned` in `design.md` #8 | Face jump-cut, silence trim, face punch-in, and B-roll cutaway for talking-head presets | **P2** | Future epic |

### B. Looks (`engine/src/look/looks/*.json`)

`engine/src/look/looks.ts` currently ships **only 2 looks** (`footage-first`, `terminal-noir`). The catalogue needs **26 new look JSONs**:

| Priority | Look IDs | Used by presets |
|---|---|---|
| **P0** (7 looks) | `clean-light-ui`, `warm-paper`, `corporate-slate`, `cinema-amber`, `vertical-high-contrast`, `review-studio`, `slate-blueprint` | `tutorial-minimal`, `short-micro-tutorial`, `calm-educator`, `pro-product-demo`, `pro-linkedin-explainer`, `doc-documentary`, `short-retention`, `review-product`, `tech-deep-dive` |
| **P1** (12 looks) | `newsroom-dark`, `course-navy`, `paper-sketch`, `noir-investigation`, `dramatic-crimson`, `archival-sepia`, `clean-dark-minimal`, `launch-obsidian`, `broadcast-warm`, `clean-social-white`, `esports-broadcast`, `neon-arcade` | `tech-news-recap`, `tutorial-step-course`, `calm-whiteboard`, `doc-investigative`, `doc-narrative`, `doc-history`, `comedy-deadpan`, `pro-saas-launch`, `pro-conference-recap`, `short-native-captions`, `gaming-esports`, `gaming-hype` |
| **P2** (7 looks) | `pastel-cozy`, `bright-primary`, `retro-crt`, `synthwave-neon`, `phosphor-cli`, `swiss-editorial`, `brutalist-acid` | `calm-study-lofi`, `calm-kid-friendly`, `aesthetic-retro-vhs`, `aesthetic-synthwave`, `aesthetic-terminal-hacker`, `aesthetic-editorial`, `aesthetic-brutalist` |

### C. Open-Licensed Fonts (`engine/src/look/fonts.ts`, `@fontsource`, OFL-1.1)

`engine/src/look/fonts.ts` currently bundles **only 3 families** (`Archivo Black` 400, `Inter` 600/800, `JetBrains Mono` 500).

| Font / Weight needed | Licence | Role | Priority |
|---|---|---|---|
| `Inter` 400 & 500 | OFL-1.1 | Clean UI labels, tutorial subtitles, Swiss editorial body | **P0** |
| `Newsreader` or `Lora` (400, 600, italic) | OFL-1.1 | Documentary lower thirds, archival cards, warm educator, Swiss editorial | **P0** |
| `Bebas Neue` or `Oswald` (700) | OFL-1.1 | Tall condensed Shorts captions, brutalist posters, esports/Fireship brackets | **P0** |
| `Plus Jakarta Sans` or `Nunito` (600, 800) | OFL-1.1 | Kid-friendly, cozy lo-fi, SaaS clean UI cards | **P1** |
| `Space Grotesk` (500, 700) | OFL-1.1 | Synthwave, SaaS launch, futuristic tech | **P1** |
| `VT323` or `Silkscreen` (400) | OFL-1.1 | Retro CRT timestamps, VHS OSD labels | **P2** |

### D. Sound Effects (`D:\ChumpsLabStudio\library\sfx\catalog.json`)

206 CC0 WAVs across 42 roles already exist (including all 11 procedural roles generated in Part 2 of `docs/effects/research.md`), plus 7 meme WAVs in `library\memes\sounds\`. Gaps:

| SFX Role | Purpose | Presets needing it | Priority |
|---|---|---|---|
| `none` sentinel | Compiler skips SFX cleanly when `onZoom: "none"` instead of falling back | `tutorial-minimal`, `calm-educator`, `comedy-deadpan`, `aesthetic-editorial` | **P0** |
| `vine_boom_or_thud` / `record_scratch` | Heavy comedic sub-boom & record-stop freeze sting | `comedy-meme-chaos`, `comedy-reaction` | **P1** |
| `page_turn` / `paper_slide` | Organic soft paper slide alternative to digital whoosh | `calm-whiteboard`, `doc-history`, `aesthetic-editorial` | **P1** |
| `pen_stroke` | Soft dry-erase/pencil draw for diagrams and underlines | `calm-whiteboard`, `doc-investigative` | **P2** |
| `tape_static` / `vhs_click` | Analog cassette click / brief CRT static burst | `aesthetic-retro-vhs` | **P2** |

### E. Music Library & Moods (`D:\ChumpsLabStudio\library\music\`)

**0 bundled royalty-free music tracks exist today.** All 30 `sound.music.mood` tags map cleanly to **12 core CC0 / permissive-license music buckets** to populate in T-0017 / T-0023:

| Priority | Core Bucket | Covers preset mood tags |
|---|---|---|
| **P0** | 1. `lofi-chill` | `lofi-chill`, `chill-beats` |
| **P0** | 2. `synth-pulse` | `synth-pulse`, `upbeat-tech`, `news-electronic`, `curious-electronic` |
| **P0** | 3. `ambient-tech` | `ambient-tech`, `soft-ambient` |
| **P0** | 4. `corporate-minimal` | `corporate-minimal`, `uplifting-indie` |
| **P1** | 5. `piano-warm` | `piano-warm`, `minimal-acoustic` |
| **P1** | 6. `cinematic-ambient` | `cinematic-ambient`, `orchestral-warm` |
| **P1** | 7. `dark-tension` | `dark-tension`, `dramatic-pulse`, `tension-synth`, `dark-minimal-pulse` |
| **P1** | 8. `quirky-upbeat` | `quirky-upbeat`, `quirky-minimal` |
| **P1** | 9. `electronic-hype` | `electronic-hype`, `sports-electronic`, `trap-subtle-pulse` |
| **P2** | 10. `playful-marimba` | `playful-marimba`, `marimba-curious` |
| **P2** | 11. `outrun-synth` | `outrun-synth`, `synthwave-ambient` |
| **P2** | 12. `rock-tension` | `rock-tension`, `industrial-beat` |

---

## 4. Candidate Reference Videos to Supply for Currently *Estimated* Presets

Four presets already have local FFmpeg/audio measurements in `D:\ChumpsLabStudio\cache\effects-research\`: **`chumps-lab`**, **`tech-fast-explainer`**, **`doc-investigative`**, and **`gaming-strategy`**. Supplying 1–2 short MP4s (even 360p via `yt-dlp`) for any family below lets `style_probe.py` (T-0019) replace *estimated* pacing/cut/audio bands with exact measurements:

| Family | Preset ID | Suggested candidate references (creator / type) |
|---|---|---|
| `tech` | `tech-deep-dive` | ByteByteGo system-design video; Core Dumped OS/CPU explainer |
| `tech` | `tech-news-recap` | Matthew Berman AI news roundup; Theo weekly recap |
| `tutorial` | `tutorial-minimal` | Raycast or Linear feature walkthrough; Kevin Stratvert clean UI guide |
| `tutorial` | `tutorial-step-course` | freeCodeCamp 30-min module segment; Traversy Media crash course |
| `tutorial` | `tutorial-quick-tip` | Matt Pocock 60s TypeScript tip; Wes Bos shortcut clip |
| `tutorial` | `tutorial-live-coding` | Tsoding live coding highlight; devaslife Neovim build session |
| `calm` | `calm-educator` | 3Blue1Brown visual math segment; Ali Abdaal calm explainer section |
| `calm` | `calm-whiteboard` | MinutePhysics or PolyMatter diagram explainer |
| `calm` | `calm-study-lofi` | Cozy Notion setup / study-with-me lo-fi walkthrough |
| `calm` | `calm-kid-friendly` | SciShow Kids or CrashCourse Kids screen/animation segment |
| `doc` | `doc-documentary` | Johnny Harris or Nerdwriter1 visual essay |
| `doc` | `doc-narrative` | MagnatesMedia or Moon business case-study opener |
| `doc` | `doc-history` | Ahoy or Asianometry retro/computing history episode |
| `comedy` | `comedy-meme-chaos` | Fast meme-heavy coding/gaming skit (e.g. Beluga / Max0r-style screen edit) |
| `comedy` | `comedy-deadpan` | Drew Gooden or Danny Gonzalez dry screen commentary segment |
| `comedy` | `comedy-reaction` | Edited stream reaction highlight (e.g. Ludwig / Penguinz0 clipped edit) |
| `comedy` | `comedy-roast` | Coffeezilla or Fireship satirical product roast segment |
| `gaming` | `gaming-hype` | Valorant/Minecraft high-retention challenge montage |
| `gaming` | `gaming-esports` | theScore esports or Pro VOD tactical breakdown |
| `short` | `short-retention` | Top 9:16 tech/story Shorts with 0.15s jump cuts + middle pop captions |
| `short` | `short-quick-facts` | Cleo Abram or VisualCapitalist 45s vertical stat Short |
| `short` | `short-native-captions` | Native TikTok/Reels creator screen + karaoke-caption clip |
| `short` | `short-micro-tutorial` | Figma or Webflow 45s 9:16 UI tip |
| `pro` | `pro-product-demo` | Linear or Stripe product walkthrough video |
| `pro` | `pro-saas-launch` | Vercel Ship or Raycast product launch trailer |
| `pro` | `pro-conference-recap` | Vercel Ship or Figma Config 3-minute recap reel |
| `pro` | `pro-linkedin-explainer` | Square 1:1 B2B SaaS LinkedIn feed explainer with burned-in captions |
| `review` | `review-product` | MKBHD or Dave2D software/hardware review segment |
| `review` | `review-benchmark` | Jarrod'sTech or Gamers Nexus chart comparison segment |
| `review` | `review-tier-list` | Tech/tool S-to-F tier-list ranking video |
| `aesthetic` | `aesthetic-retro-vhs` | VHS/CRT retro gaming/computing visual essay |
| `aesthetic` | `aesthetic-synthwave` | Neon outrun creative-tech showcase reel |
| `aesthetic` | `aesthetic-terminal-hacker` | CLI / Neovim ricing screencast showcase |
| `aesthetic` | `aesthetic-editorial` | Vox design essay or Apple clean typographic film |
| `aesthetic` | `aesthetic-brutalist` | High-contrast brutalist typographic manifesto / indie reel |
