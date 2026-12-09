# Internal Delivery Process — ProtoVinci SaaS Demo Videos (Chumps Lab Studio)

Internal SOP for producing **Launch Demo Sprints** and **Monthly Changelog & Tutorial Retainer** videos inside **Chumps Lab Studio**, including known editor caveats and manual QA steps documented during [`T-0012`](../../ai/test-video-qwen.md), [`T-0024`](../../launch/launch-video.md), and [`T-0051`](../../launch/launch-video-extended.md).

---

## Phase 1: Client Brief & Intake (Day 1)

- [ ] Confirm package (`Launch Demo Sprint` vs `Monthly Retainer`), deliverable aspect ratios (`16:9` 1080p + optional `9:16` cutdown), voiceover owner, and target ship date.
- [ ] Collect brand assets into `D:\ChumpsLabStudio\projects\<client-slug>\` (never keep heavy renders/media on `C:`):
  - Brand logo (`SVG` or high-res transparent `PNG`) — avoid shipping placeholder SVG logos like `T-0024`'s `ChumpsLabWordmark`.
  - Primary + secondary hex colors, font choice, closing URL CTA text.
  - Sandbox/staging login with realistic demo data (**zero customer PII**).
- [ ] Write a 1-page timed beat sheet targeting **60–90 s** (roughly `130–200` words at ~150–165 WPM):
  - `0–5 s` Hook (sharp contrast or pain point)
  - `5–18 s` Context / setup (what the product replaces)
  - `18–70 s` 2–4 concrete UI workflows (live captures, never cluttered whole-screen walls)
  - `70–85 s` Outcome recap + CTA card (`URL` + short tagline)

---

## Phase 2: Client Recording Guide (Send Before Capture)

Share these rules if the client records their own UI footage (or follow them when recording headless/browser captures locally):

- **Resolution & scaling:** Capture a clean **1920×1080** window (16:9) with browser/app zoom bumped to **110–125%** so UI labels stay crisp even before zooms. Hide bookmarks bar, OS notifications, extensions, and unrelated tabs.
- **Frame rate:** Record at **30 or 60 fps Constant Frame Rate (CFR)** if possible (OBS: CBR/CRF with fixed 30/60 fps). *(If client sends a VFR Loom/OBS recording, keep the raw file and verify Studio's CFR proxy before editing — see `T-0040`.)*
- **Cursor discipline:** Move the cursor deliberately to targets, pause `0.5 s` before clicking, and pause `1–1.5 s` after modals/results appear so edits have clean hold handles.
- **No customer secrets:** Scrub emails, API keys, billing IDs, or real user names before recording.
- **Separate clean audio (if client voices):** Quiet room, mic 6–8 inches away, WAV/M4A if possible; pause 1 second between paragraphs for clean noise/cut points.

---

## Phase 3: Ingest & Project Setup in Chumps Lab Studio

- [ ] Create project directory on `D:\ChumpsLabStudio\projects\<client-slug>`. Keep a clean backup copy of source media untouched.
- [ ] Import footage (`Ctrl+I`) and check `media/_proxies/` if Studio transcoded non-browser codecs or VFR sources.
- [ ] **Check technical-term pronunciation & transcript (`T-0012` / `T-0024` caveat):**
  - If using placeholder or synthetic **Kokoro TTS** for client review pacing, expect TTS mispronunciations on brand names, acronyms, and code tokens (`Qwen` read as `"Q-N"` in `T-0024`, `"C++"` / `"std::cout"` / `"g++"` mangled in `T-0012` until phonetic spelling or `vocab.py` pronunciation rules apply).
  - Always proofread **`words.json` / Captions tab** manually for product names, CLI flags, symbols, and proper nouns before generating or burning final captions. *(Example: 12 ASR errors across 18 segments in `T-0012`; `"Quen"`, `"LUFs"`, `"Premier's"` in `T-0024`.)*
- [ ] For real client launches, schedule **human voiceover** cleanly timed to the approved cut (in `T-0024`/`T-0051`, Kokoro TTS was used strictly for draft/internal launch cuts and flagged as holding back polish vs a human narrator).

---

## Phase 4: Rough Cut, Effects & Audio Edit

- [ ] **First cut / AI Planner (if using local Qwen on `:8081`):**
  - **Do not trust planner output unreviewed (`T-0012` findings):** check for blank/empty `CodeBlock` cards, mis-aimed `UILabel`s (e.g. picking top breadcrumbs instead of panel body), whiplash micro-zooms (`<1 s` right before another zoom), and overlays landing on top of captions.
  - **Known AI Assistant limitation (`T-0012`):** Assistant works well for additive tasks (ducking music, adding a title) and **poorly for surgical repairs** (asked to delete an overlay clip 4 times in `T-0012`, it proposed cutting timeline duration instead). Apply surgical fixes directly in the Timeline, Effect Controls, or via typed `seqops` / CLI.
- [ ] **Quick Effects & Combos (`V2`–`V6`, `A2`+):**
  - Keep `stage` components (`Highlight`, `Spotlight`, `Arrow`, `BlurRegion`, `TiltedLabel`, `CursorGlide`) **below** zoom adjustment layers so they stay locked onto UI elements during zooms.
  - Keep `screen` components (`SlideTitle`, `TypewriterTitle`, `ToastCard`, `ChapterCard`, `Generated` overlays, `Captions`) **above** zoom adjustment layers so they don't get zoomed/cropped accidentally (`T-0012` noted `Element` clips placed below `V3` zooms got cropped until moved above).
  - Use **safe margins / Caption Safe Zone (`T-0012`):** keep lower-third titles, `KineticWord`, and `ToastCard` **above `y = 75%`** whenever bottom burned captions are active.
  - Remember `add_clip` defaults to **`overwrite`** (`T-0024` finding): verify adjacent overlays on the same track aren't silently truncated; separate concurrent overlays onto dedicated tracks (`V3`–`V6`).
- [ ] **Audio Mix (`-14 LUFS` target):**
  - Tag tracks (`dialogue`, `music`, `sfx`) in **Essential Sound**, then run **Generate Keyframes** on the music track to auto-duck under dialogue.
  - Keep `-14 LUFS` target loudness (`-1.5` to `-3 dBFS` peak, zero clipping) and inspect A2 SFX waveforms against visual landings (`T-0024`/`T-0051` validated `envExpr()` balanced tree across 91 ducked regions).
- [ ] **9:16 Vertical Cutdown (`1080×1920`):**
  - Reframe 16:9 captures cleanly in the center band (`y ~ 32–66%`), placing titles/diagrams in the top band (`y ~ 8–26%`).
  - **Caption size fix (`T-0024` / `T-0051` note):** Set vertical caption `size` to **`0.048–0.050`** (not `0.036`, which reads too small on mobile).

---

## Phase 5: Strict Frame-by-Frame QA Before Client Review

Never send Cut #1 without inspecting actual exported output:

1. **Export (`Ctrl+M`)** with `-14 LUFS` loudness normalization (`Match Source - High` or `YouTube 1080p`). Note GPU (`h264_nvenc`) vs CPU (`h264_mf` / `libx264`) mode; expect slower single-worker export if local Qwen holds VRAM resident (`T-0024`).
2. **2 fps Contact Sheet Check:** Generate 2 fps contact sheets over the full duration (`ffmpeg -vf fps=2,scale=640:-2,tile=6x5`) and scan every sheet for:
   - Text/callout overlap over the UI region being explained or over bottom captions
   - Dead stretches (`> 3–4 s` without visual change or cursor motion)
   - SVG/card text clipping inside `Generated` custom elements
   - Clean Before/After split wipes (remember `BeforeAfter` draws only the divider/dim box; dual-clip wipes require matching `crop` keyframes on the upper clip)
3. **Audio & Caption Audit:** Run `ebur128` (`-14 ± 0.5 LUFS`, peak `< -1 dBFS`), confirm zero accidental silence gaps or stacked double-SFX hits, and read every caption segment + exported `.srt` against brand spellings.

---

## Phase 6: Client Review, Revisions & Final Delivery

- [ ] Upload **Cut #1** (`[client]-cut1.mp4`) to review link (`[review tool / unlisted link]`).
- [ ] Consolidate Round 1 timestamped feedback, apply changes cleanly in one studio session (`history2/` preserves full undo), re-export **Final** (`16:9` + `9:16`), and re-verify modified timestamps via contact sheet.
- [ ] Deliver final bundle:
  - `<product>-launch-16x9-1080p.mp4`
  - `<product>-launch-9x16-1080p.mp4`
  - `<product>-captions.srt`
  - `2–3` high-res PNG/JPG poster thumbnails (hook, hero UI proof, CTA)
- [ ] Archive project folder on `D:` and request founder feedback / permission to log verified results in [`case-study-template.md`](case-study-template.md).
