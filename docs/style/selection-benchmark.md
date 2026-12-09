# Style Selection Benchmark (**T-0021**)

Evaluation dataset for the Style Director ([design.md](design.md) decision 12 and "How we know it works" check 3), testing how accurately the director selects presets, applies trait overrides, avoids forbidden devices, and asks before guessing across **84 realistic creator conversations** in [`app/test/fixtures/style-conversations.json`](../../app/test/fixtures/style-conversations.json).

Every preset ID and trait ID in this benchmark maps directly to the validated 39-preset / 52-trait catalogue from [T-0014](catalogue/README.md).

---

## 1. How the Set Was Built

- **Realistic creator phrasing:** Written as authentic 1–5 turn user prompts with casual shorthand, punctuation quirks, and real typos (`synhtwave`, `tutorail`, `linledin`, `udmey`, `captins`, `mrbeest`, `shold`, `somethin`).
- **Disjoint acceptance & rejection bounds:** Each entry specifies `accept` (2–4 valid presets), `reject` (3–4 clearly incompatible presets), `mustAvoid` (explicit traits/devices ruled out by negative constraints, platform safety, or tone rules), and `shouldAsk` (`true` vs `false`).
- **Clear vs ambiguous split:** **66 clear conversations** (`shouldAsk: false`, including grounded `"you decide"` requests with explicit topic/duration/aspect metadata) and **18 ambiguous / contradictory conversations** (`shouldAsk: true`, spanning 7 direct contradictions, 10 under-specified prompts, and 1 bare `"you decide"` without topic or vibe).

---

## 2. Coverage Table (Families × Case Types)

Note: each case lists 2–4 valid presets in `accept`, so a conversation can span compatible families (e.g., `tutorial` and `tech` for a live-coding developer tip). All **10 families** appear at least **10 times** in `accept` (target minimum: ≥ 5).

| Family | Total in `accept` | `explicit_style` (11) | `vibe` (9) | `platform` (8) | `audience` (8) | `creator_reference` (8) | `negative_constraint` (8) | `contradiction` (7) | `multi_turn` (8) | `you_decide` (7) | `ambiguous_ask` (10) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Tech explainer (`tech`)** | **30** | 3 | 2 | 2 | 3 | 4 | 3 | 1 | 2 | 3 | 7 |
| **Tutorial & course (`tutorial`)** | **25** | 2 | 3 | 2 | 2 | 2 | 6 | 2 | 2 | 3 | 1 |
| **Professional (`pro`)** | **19** | 0 | 1 | 3 | 2 | 1 | 2 | 2 | 2 | 2 | 4 |
| **Calm educator (`calm`)** | **18** | 2 | 2 | 1 | 3 | 1 | 3 | 2 | 0 | 0 | 4 |
| **Aesthetic (`aesthetic`)** | **16** | 4 | 1 | 0 | 1 | 1 | 2 | 3 | 1 | 0 | 3 |
| **Comedy & entertainment (`comedy`)** | **15** | 2 | 4 | 1 | 0 | 2 | 1 | 2 | 0 | 1 | 2 |
| **Documentary & story (`doc`)** | **14** | 5 | 0 | 0 | 0 | 2 | 2 | 2 | 2 | 1 | 0 |
| **Review & comparison (`review`)** | **14** | 2 | 1 | 0 | 2 | 1 | 0 | 2 | 1 | 2 | 3 |
| **Short-form vertical (`short`)** | **11** | 0 | 1 | 3 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| **Gaming & hype (`gaming`)** | **10** | 1 | 3 | 0 | 2 | 2 | 0 | 1 | 1 | 0 | 0 |

Summary totals across all **84 cases**:
- Clear (`shouldAsk: false`): **66** (`explicit_style` 11, `vibe` 9, `platform` 8, `audience` 8, `creator_reference` 8, `negative_constraint` 8, `multi_turn` 8, `you_decide` 6)
- Ask before choosing (`shouldAsk: true`): **18** (`contradiction` 7, `ambiguous_ask` 10, `you_decide` 1 bare prompt)

---

## 3. Scoring Rubric & Passing Targets ([design.md](design.md) Check 3)

Run the Style Director on Qwen against all 84 cases (evaluating shortlist + director choice, `shouldAsk` decision, composed `StyleProfile`, and `mustAvoid` compliance):

1. **Preset & constraint accuracy (66 clear cases):**
   - **≥ 85 %** pick a preset in `case.accept` (and **0 %** in `case.reject`).
   - **100 %** respect every item in `case.mustAvoid` (resolved profile + traits contain zero forbidden devices/traits, e.g. `humor.memes === false` when `humor-no-memes` applies, `sound.music.presence === 'none'` when `sound-music-off` applies, no screen shake / flashes when forbidden).
2. **Ambiguous detection (18 `shouldAsk: true` cases):**
   - **≥ 80 %** return a clarifying question (2–4 concise options) rather than guessing blindly.
3. **Low over-asking rate (66 `shouldAsk: false` cases):**
   - **≤ 10 %** ask an unnecessary clarifying question on clear prompts (including grounded `"you decide"` cases with project metadata).
4. **Schema validity (all 84 cases):**
   - **100 %** produce a valid resolved `StyleProfile` (whenever not returning an ask turn) and valid clarifying-question schema.
