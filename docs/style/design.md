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
   - **Resolve the style in two small calls.** Call 1 picks the nearest preset out of 12 or fewer, described in one line each (an enum grammar). Call 2 returns at most 10 knob changes as `{path, value}`. Each `path` is an enum from a whitelist, and each value is validated and clamped per path. Reasoning is off. If either call fails, use the preset alone.
   - **The `StylePlan`:** code splits the video into sections (intro, body, demo, outro) from the transcript. The model picks an enum per section.
   - **The planner prompt is generated from the profile:** it lists only the allowed devices with their caps. Fewer choices means better accuracy on weak models. Pacing caps and gaps are enforced by code, never left to the model.
5. **The style is stored with the project and is undoable.** `studio.json` gets `project.style`: the resolved profile, its `basedOn` preset, and the last `StylePlan`. It changes only through a new `set_style` op, so it's in history, undo and the agent CLI.
6. **Restyle is a first-class edit.** Changing the style of an existing edit:
   - Clips made by the AI or a template (`meta.origin` `ai` or `template`, not `meta.locked`) carry `meta.device` (and their intent, from the intent layer). Restyle redraws the same intents with the new style's recipes. That's deterministic, needs no LLM, and is one undo step.
   - Optionally, a re-plan pass adds or removes devices to reach the new style's density.
   - Clips the user made are never touched.
7. **Generic preset names.** Presets describe a style ("Fast tech explainer", "Calm educator", "Documentary", "High-retention Shorts"), not a person. People can still type "like Fireship": the resolver maps that to traits, and the research catalogue records which creators each preset was measured from.
8. **Footage scope: screen recordings first** (confirmed by the user, 9 Dec 2026). The schema can describe any footage (`footage: screen | talking-head | gameplay | broll | mixed`). The first version implements styles for what the pipeline handles today: screen recordings with a voiceover. Talking-head devices (jump cuts, silence trims, face punch-ins, B-roll cut-aways) are kept in the device catalogue as `planned` and come in a later epic.

## The `StyleProfile` (outline; the core task finalises field names)

```ts
StyleProfile {
  id, name, version: 1, basedOn?: string, description: string,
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

## How a request flows

```mermaid
flowchart LR
  U["You: 'make it a calm documentary'<br>or pick a preset<br>or give a reference video"] --> R[Resolver<br>nearest preset + knob changes<br>Qwen, grammar, validated]
  R --> P[StyleProfile<br>project.style, set_style op]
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
3. **Typed styles resolve on Qwen:** 10 typed style requests each produce a valid profile within two calls, and their summaries match the request.
4. **The Chumps Lab preset reproduces today's edit:** for recorded plans, the compiler output is identical to today's.
5. **Restyle is safe:** it never changes clips you made, and it's one undo step.
6. **It's scriptable:** everything works from the agent CLI (`cls style list | set | describe | restyle`).

## Work split (board epic T-0013)

| Task | Agent | Depends on |
|---|---|---|
| **T-0014** Style catalogue research: 10-12 styles, measured where references exist, mapped to this schema; device, look, sound and component gaps | Antigravity | none |
| **T-0015** Style core: `style.ts`, `devices.ts`, `set_style`, `project.style`, sidecar validation, Chumps Lab preset = today, resolver (words → profile on Qwen), Quick Effects reading recipes | Codex | T-0003 (intent layer), T-0009 (same files) |
| **T-0005** Auto-edit pipeline on v2 intents (now P1) | Codex | T-0003 |
| **T-0016** Style-driven planner and compiler: generated prompt, recipes, `StylePlan`, restyle | Codex | T-0015, T-0005 |
| **T-0017** Presets: profiles, looks and open-licensed fonts, sound and music palettes per style, top missing components | Antigravity | T-0014, T-0015 |
| **T-0018** Style panel: preset gallery, "describe a style" box, knob editor, plan summary, restyle | Antigravity | T-0015 |
| **T-0019** Style from a reference video: `style_probe.py` | Antigravity | T-0015 |
| **T-0020** Style evaluation and the 5-style test on the T-0012 footage | Antigravity | T-0016, T-0017, T-0012 |
| **T-0004** Agent CLI ships with `cls style …` | Codex | T-0003, T-0015 |
