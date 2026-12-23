# Style-adaptive editing: design

Status: **decided** (Claude, 9 Dec 2026). The board epic and tasks implement this; see the task list at the end.

## The problem

The editor only edits one way: Chumps Lab's. That style is wired into code:

| Where | What is hard-coded |
|---|---|
| `sidecar/src/cls_sidecar/planner.py` → `STYLE`, `RATE` | "You plan edits for Chumps Lab…": the list of devices, their caps ("meme max 1 per 45 s"), pacing bands (15/7/35 per minute) |
| `sidecar/src/cls_sidecar/compiler.py` | layout slots, `LEAD = 0.5` s before each word, logo/caption/title rules, durations |
| `app/src/pro/quick.ts`, `combos.ts` | snap zooms (6 in / 10 out frames), whoosh on every zoom, slam timings |
| `engine/src/look/looks.ts` | only two looks: palette and type |

Goal: **you name a style ("calm documentary", "fast and punchy like a Shorts channel", "minimal tutorial, no memes") and the editor works out what that means for *this* video, tells you in a few lines, and edits it that way.** Chumps Lab stays as one style among many, and it stays the default.

## Decisions

1. **A style is data, not code.** It's one `StyleProfile` object (zod schema in `app/shared/style.ts`; the sidecar validates the same JSON). Adding a style never needs a code change. Adding a new *kind* of visual (a device) does.
2. **Devices are the contract between a style and an edit.** A device is one editing move: logo pop, zoom-and-hold, kinetic word, lower third, meme, chapter card, cut-away… The catalogue is `app/shared/devices.ts`. Each device says which intents, components or combos draw it, and which parameters a style may set.
   - A style gives each device a **weight** (0 means never used), **caps** (per minute, minimum gap) and a **recipe**: how this style draws it, for example a zoom with 6-frame snap and a whoosh, or a 30-frame push with no sound.
   - The planner may only choose devices that have a weight. The compiler or intent compiler draws each device with the style's recipe.
3. **Style first, then per-video decisions.** Making a video in a style has two steps:
   - **Resolve the style:** turn words or a preset (or later, a reference video) into a `StyleProfile`.
   - **Plan the style for this video:** the AI decides what the profile means for *this* footage and narration. It writes a short `StylePlan`: per section, the pacing band and main devices, plus the music, captions and transitions. The user sees it as a summary of about five lines ("Calm documentary: slow 1 s pushes instead of snap zooms, no memes, lower-third captions, soft piano ducked to -24 dB, dissolves between sections") and can change knobs before anything is edited. This is the "decide the changes yourself" step.
4. **Weak models choose, code computes.** Every AI step is shaped so Qwen4-35B only picks from short lists and bounded numbers:
   - **Choose the style with the style director** (decisions 9-13). Code shortlists at most 6 presets and 12 traits from the conversation. The model picks from that shortlist (an enum grammar), plus at most 10 knob changes as `{path, value}`, each `path` from a whitelist and each value validated and clamped. Reasoning is off. If a call fails, the top-scored shortlist entry is used.
   - **The `StylePlan`:** code splits the video into sections (intro, body, demo, outro) from the transcript. The model picks an enum per section.
   - **The planner prompt is generated from the profile:** it lists only the allowed devices with their caps. Fewer choices means better accuracy on weak models. Pacing caps and gaps are enforced by code, never left to the model.
5. **The style is stored with the project and is undoable.** `studio.json` gets `project.style`: the resolved profile, its `basedOn` preset, and the last `StylePlan`. It changes only through a new `set_style` op, so it's in history, undo and the agent CLI.
6. **Restyle is a first-class edit.** Changing the style of an existing edit:
   - Clips made by the AI or a template (`meta.origin` `ai` or `template`, not `meta.locked`) carry `meta.device` (and their intent, from the intent layer). Restyle redraws the same intents with the new style's recipes. That's deterministic, needs no LLM, and is one undo step.
   - Optionally, a re-plan pass adds or removes devices to reach the new style's density.
   - Clips the user made are never touched.
7. **Generic preset names.** Presets describe a style ("Fast tech explainer", "Calm educator", "Documentary", "High-retention Shorts"), not a person. People can still type "like Fireship": the resolver maps that to traits, and the research catalogue records which creators each preset was measured from.
8. **Footage scope: screen recordings first** (confirmed by the user, 9 Dec 2026). The schema can describe any footage (`footage: screen | talking-head | gameplay | broll | mixed`). The first version implements styles for what the pipeline handles today: screen recordings with a voiceover. Talking-head devices (jump cuts, silence trims, face punch-ins, B-roll cut-aways) are kept in the device catalogue as `planned` and come in a later epic.

### A large catalogue the AI chooses from (added 9 Dec 2026, at the user's request)

The user wants the AI to have real freedom: **many** styles, chosen from the conversation, not one fixed look. Five more decisions make that work without overwhelming a weak model.

9. **About 40 presets in 10 families, plus about 50 traits.**
   - **A family** groups presets that share an audience and purpose (taxonomy below).
   - **A preset** is a complete `StyleProfile`.
   - **A trait** is a small, validated patch over whitelisted fields: "no memes", "karaoke captions", "slow camera", "film grain", "lo-fi bed", "vertical-safe"… Each trait lists the traits it conflicts with.
   - Combined, they give thousands of distinct, valid styles from data the agents can check.
   - **The distinctness rule:** a preset must differ from its nearest neighbour on at least 3 measured metrics. If it differs on fewer, it is a trait, not a preset. This keeps the catalogue meaningful instead of padded.
10. **A style is composed by code.** The final profile is built in this order: base preset, then an optional mix with one other preset, then traits in order, then knob changes.
    - **Mix:** at most 2 presets, the dominant one at 60 % or more, both for the same footage type. Numbers interpolate; categories (look, fonts, caption mode) come from the dominant preset.
    - **Traits:** conflicting traits are refused.
    - **Knob changes:** clamped.
    - The same inputs always give the same profile, and `project.style` stores the *inputs* as well as the result, so the style can be explained and edited later.
11. **Every preset and trait says when it fits.** It carries `fit` metadata:
    - topics, audiences and moods;
    - platforms (YouTube, Shorts/TikTok, LinkedIn, course) and aspect ratios;
    - energy and humour (0-1) and a length range;
    - keywords, the reference creators it resembles, and `avoidWhen`.
    This is what lets code shortlist styles for a conversation.
12. **The style director picks a style from the conversation.** It works the same from the assistant chat, the Style panel and the CLI:
    1. **Brief:** one grammar call reads the conversation and the project facts and extracts a `StyleBrief`: platform, aspect, audience, topic, mood words, energy, humour, must-have, must-avoid, named references, and an explicitly named style if any. Code adds what it can measure: duration, aspect, speech rate, topic keywords from the transcript.
    2. **Shortlist:** code scores every preset and trait against the brief using filters, keyword and reference matches, energy/humour distance and `avoidWhen` penalties. It keeps the top 6 presets (at most 3 from one family, so the options really differ) and the top 12 traits.
    3. **Pick:** one grammar call chooses 1 preset (or a 2-preset mix), up to 4 traits and up to 10 knob changes from the shortlist, with a one-sentence reason for each.
    4. **Ask or propose:**
       - If the brief is thin, or the top two candidates are close, the director asks **one** clarifying question with 2-4 options instead of guessing (for example "Calm and explanatory, or fast and funny?"). Each option maps to brief fields, so the answer is applied by code. At most 2 questions per conversation.
       - Otherwise it proposes the style with 2 alternatives, each with a reason and a sample frame.
    5. **Refine:** later messages ("more energy", "drop the memes", "make it feel like a documentary") become trait or knob changes on the stored inputs, not a fresh pick.
    6. **"You decide":** with no style talk at all, it chooses from the project facts alone, says why in one line, and proceeds.
13. **The style can vary by section, within limits.** The `StylePlan` may give a section extra traits from a "section-safe" subset (for example a punchier intro, a calmer demo, a hype outro). The look, fonts, palette and caption mode never change mid-video, so it still reads as one video.

#### Starting taxonomy (the research task refines it)

| Family | Presets |
|---|---|
| Tech explainer | Chumps Lab (default), fast tech explainer, deep dive, tech news recap |
| Tutorial and course | minimal tutorial, step-by-step course, quick tip, chill live-coding |
| Calm educator | calm educator, whiteboard explainer, study lo-fi, kid-friendly |
| Documentary and story | documentary, investigative mystery, narrative story, history retrospective |
| Comedy and entertainment | meme chaos, deadpan, reaction commentary, roast/takedown |
| Gaming and hype | hype gaming, speedrun/strategy analysis, esports recap |
| Short-form vertical | retention Shorts, quick facts, TikTok-native captions |
| Professional | product demo, SaaS launch, conference recap, LinkedIn explainer |
| Review and comparison | product review, versus/benchmark, tier ranking |
| Aesthetic | retro VHS/glitch, synthwave neon, terminal hacker, editorial minimal, brutalist bold |

Trait groups: energy, humour, captions, camera, transitions, sound and music, colour, text treatment, overlay density, platform safety (vertical/square, accessibility with large high-contrast captions), pacing (dead-air trimming).

**Storage:** presets, traits and looks are data files, one per item:
- presets: `app/shared/styles/presets/<id>.json`;
- traits: `app/shared/styles/traits/<id>.json`;
- looks: `engine/src/look/looks/<id>.json`.
**Ids start with the family prefix** (`tech-`, `tutorial-`, `calm-`, `doc-`, `comedy-`, `gaming-`, `short-`, `pro-`, `review-`, `aesthetic-`; `chumps-lab` is the one exception), so each family's files can be claimed separately. Generated index files load them, and a script rewrites those indexes, so they're never edited by hand. Several agents can then add styles at the same time without editing a shared file.

## The `StyleProfile` (outline; the core task finalises field names)

```ts
StyleProfile {
  id, name, version: 1, family: FamilyId, basedOn?: string, description: string,
  fit: { topics, audiences, moods, platforms, aspects, energy: 0..1, humor: 0..1, lengthSec: [min, max],
         keywords, references, avoidWhen },  // used only for shortlisting (decision 11)
  footage: ('screen' | 'talking-head' | 'gameplay' | 'broll' | 'mixed')[],
  look: string | Look,                       // engine/src/look tokens: palette, type, stroke, radius, shadow
  pacing: {
    visualsPerMin: { intro: [min, max], body: [min, max], demo: [min, max], outro: [min, max] },
    minGapSec, maxHoldSec,
    leadSec,                                 // visual lands this long before its word (Chumps Lab: 0.5)
    deadAir: { trim: boolean, maxPauseSec },
  },
  devices: Record<DeviceId, { weight: 0..1, maxPerMin?: number, minGapSec?: number, recipe?: RecipeParams }>,
  camera: { zoom: { inFrames, outFrames, scale: [min, max], holdSec: [min, max], tiltDeg, motionBlur },
            punchIn: { scale, frames }, shake: { allowed, intensity } },
  text: { captions: { mode: 'none' | 'pop' | 'line' | 'karaoke', case, maxWords, position, highlight },
          titles: { component, case, enter, maxPerMin }, labels: { component, outline } },
  transitions: { withinSection: TransitionId, betweenSections: TransitionId, accentPerMin },
  sound: { sfx: { density: 0..1, onZoom?: Role, onTitle?: Role, onCut?: Role, levelDb },
           music: { mood, energy: 0..1, duckDb, presence: 'none' | 'sections' | 'bed' }, loudnessLufs },
  color: { mood: string | 'none', vignette: 0..1, grain: 0..1 },
  copy: { tone: 'playful' | 'neutral' | 'serious' | 'hype', humor: 0..1, memes: boolean, case: 'title' | 'upper' | 'sentence' },
  rules: string[],                           // at most 8 short lines, given to the planner word for word
}
```

`RecipeParams` per device are the knobs of whatever draws it: zoom frames and scale, slam frames, SFX role, component and props, enter preset. The Chumps Lab preset's recipes are **exactly today's constants**, so today's output is the regression baseline.

```ts
StyleTrait  { id, name, group, description, fit, conflicts: TraitId[], sectionSafe: boolean,
              patch: { [whitelistedPath]: value } }
StyleInputs { preset: PresetId, mix?: { preset: PresetId, weight: 0.1..0.4 }, traits: TraitId[],
              knobs: { path, value }[], sectionTraits?: { [section]: TraitId[] } }
project.style = { inputs: StyleInputs, profile: StyleProfile /* resolved by code */, brief?: StyleBrief,
                  plan?: StylePlan, reasons: string[] }
```

## How a request flows

```mermaid
flowchart LR
  U["Conversation: 'it's for Shorts, make it fun'<br>or pick a preset<br>or give a reference video"] --> B[Style brief<br>Qwen extracts + code measures]
  B --> SL[Shortlist by code<br>6 presets, 12 traits, scored by fit]
  SL --> R{Director pick<br>Qwen chooses from shortlist}
  R -->|unclear| ASK[One question<br>2-4 options]
  ASK --> B
  R --> CMP[Compose by code<br>preset + mix + traits + knobs]
  CMP --> P[StyleProfile<br>project.style, set_style op]
  P --> SP[StylePlan for this video<br>sections → bands, devices, music, captions]
  SP --> S[Summary shown<br>edit knobs or accept]
  S --> PL[Planner<br>prompt generated from profile]
  PL --> C[Compiler / intent compiler<br>device recipes, caps, timing by code]
  C --> E[Edit in the timeline<br>meta.device on every AI clip]
  E -->|change style later| RS[Restyle<br>redraw intents with new recipes]
  P --> Q[Quick Effects + combos<br>use the style's recipes]
  P --> L[Renderer<br>look tokens]
```

Quick Effects follow the style too. In a "calm" style the Zoom tile makes a slow push with no whoosh, and combo recipes take their timing and sound from the style. Combos that only fit one style (for example a slam with a thud) are labelled with the styles they suit, and the panel shows those first.

## How we know it works

The epic is done when all of these hold:

1. **The same footage in 5 styles comes out measurably different, and each stays inside its own bands:**
   - **Metrics:** visual changes per minute, device histogram, zoom scale and ease, captions on/off and mode, SFX per minute, transition mix, palette distance and loudness. At least 90 % of them must be within band.
   - **Distinctness:** every pair of styles is distinct on at least 3 metrics.
2. **Blind check:** from contact sheets alone, a reviewer (vision model or Antigravity) names the style correctly at least 4 times out of 5.
3. **The director chooses well on Qwen:** on the selection benchmark (about 80 conversations, T-0021):
   - at least 85 % pick a preset the benchmark accepts and respect every must-avoid;
   - ambiguous conversations ask a question instead of guessing at least 80 % of the time;
   - clear conversations ask no more than 10 % of the time;
   - every result is a valid profile.
4. **The catalogue is real:** there are at least 36 presets in 10 families and at least 45 traits, all valid; every preset passes the distinctness rule; every trait has a working patch and conflict list.
5. **The Chumps Lab preset reproduces today's edit:** for recorded plans, the compiler output is identical to today's.
6. **Restyle is safe:** it never changes clips you made, and it's one undo step.
7. **It's scriptable:** everything works from the agent CLI (`cls style list | set | describe | restyle`).

The render checks (1 and 2) run on **8 styles from 8 different families**, not 5.

**Result on 23 December 2026:** 1, 3, 4, 5, 6 and 7 hold. **2 does not:** the local vision model matches 10 of 16 sheets to their
names, not 4 of 5. Numbers and likely causes: [results.md](results.md) and [the style director](../ai/results.md#the-style-director).

## Style core implementation (T-0015)

- Import `StyleProfile`, `StyleTrait`, `StyleInputs`, `StyleBrief`, `StylePlan` and `composeStyle` from `app/shared/style.ts`. The schemas live in `engine/src/look/style-schema.ts` so the renderer can parse projects independently of the app. `app/shared/devices.ts` maps the versioned device IDs and recipes to the editor's intents, components and combos. Both the legacy `code` ID and catalogue `code_block` ID draw `CodeBlock`.
- `composeStyle(inputs)` starts from the preset, accepts a second preset at 10–40% when the two share supported footage, applies traits in order, and clamps the named knobs last. A mix keeps the base preset's categorical values. Pass the section kind as the third argument to apply that section's additional traits. Section traits keep text, color, and look consistent across the video.
- `set_style` takes `{ op: "set_style", style: { inputs, brief?, plan?, reasons? } }`. Studio computes the saved profile and records the change as one undo step. Pass `style: null` to return to Chumps Lab defaults. Projects opened before style storage was added keep their existing Quick Effects behavior. The CLI exposes the op through `cls ops schema set_style` and `cls ops apply`.
- After adding data under the preset, trait, or look directories, run `node --import tsx app/scripts/gen-styles.mts`. Run it with `--check` to verify the committed indexes and Python schema. The sidecar's `validate_style` accepts one style document and its kind (`profile`, `trait`, `inputs`, `brief`, `plan`, or `project`).
- The 39 research preset drafts and 52 trait drafts validate and compose. The preset build tasks supply the additional named looks referenced by the drafts. Creator names in `fit.references` are used for matching.

## Style-driven auto-edit and restyle (T-0016)

- Native auto-edit groups transcript beats into sections, resolves enum choices before requesting visual intents, and stores the plan with the applied edit. The check pass uses the relevant section's profile and the selected devices to enforce spacing, caps and target visibility.
- The classic compiler loads the packaged Chumps Lab profile for the original pacing and timing. The native compiler saves the device and grounded intent with new visual clips, then uses those records for deterministic redraw. The restyle route protects user-authored, user-edited and locked material.
- The conversation director and remaining catalogue assets are handled in the tasks below. [Auto-edit workflow](../ai/auto-edit.md) · [Local Qwen measurements](../ai/results.md#t-0016-style-driven-native-auto-edit)

## Work split (board epic T-0013)

| Task | Agent | Depends on |
|---|---|---|
| **T-0014** Style catalogue research: about 40 presets in 10 families plus about 50 traits, `fit` metadata, measured where references exist, distinctness checked; device, look, sound and component gaps | Antigravity | none |
| **T-0021** Style-selection benchmark: about 80 conversations with accepted and rejected presets, must-avoids, and "should ask" cases | Antigravity | T-0014 |
| **T-0015** Style core: `style.ts` (profile, trait, inputs), `devices.ts`, composition by code (preset + mix + traits + knobs), data-file storage and generated indexes, `set_style`, `project.style`, sidecar validation, Chumps Lab preset = today, Quick Effects reading recipes | Codex | T-0003 (intent layer), T-0009 (same files) |
| **T-0022** Style director: brief → shortlist → pick / ask → refine; assistant, panel and CLI entry points; benchmark on Qwen | Codex | T-0015, T-0021 |
| **T-0005** Auto-edit pipeline on v2 intents (now P1) | Codex | T-0003 |
| **T-0016** Style-driven planner and compiler: generated prompt, recipes, `StylePlan` with section-safe traits, restyle | Codex | T-0015, T-0005 |
| **T-0017** Presets, families 1-5: profiles, traits, looks and open-licensed fonts, sound and music palettes, sample frames | Antigravity | T-0014, T-0015 |
| **T-0023** Presets, families 6-10: the same, for the second half (can run in a second chat at the same time as T-0017) | Antigravity | T-0014, T-0015 |
| **T-0018** Style panel: families, search and filters, trait chips, director chat with suggestions, alternatives and question buttons, knob editor, plan summary, restyle | Antigravity | T-0015, T-0022 |
| **T-0019** Style from a reference video: `style_probe.py` | Antigravity | T-0015 |
| **T-0020** Style evaluation: 8 styles from 8 families on the T-0012 footage, plus 5 conversations run end to end through the director | Antigravity | T-0016, T-0017, T-0023, T-0022, T-0012 |
| **T-0004** Agent CLI ships with `cls style …` | Codex | T-0003, T-0015 |
