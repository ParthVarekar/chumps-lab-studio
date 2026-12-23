# Styles: how a whole video looks, moves and sounds

A style decides the colours and the type, how often something changes, how the camera moves, which graphics are used, whether
there are captions, what the music is like, and which cuts are special. There are 40, in ten families, and each can be adjusted.

The button with the coloured square at the top names the style of the open project and opens the **Style** panel.

## Choose one

**Say it.** Write what the video is for and how it should feel: "A tutorial for beginners, calm, no memes". You get a style with
a reason, and two others to compare. *Use this style* sets it. If too little is known, or two wishes contradict each other, you
get one question with pictures to choose from. Naming a creator ("like Fireship") works too: only the *kind* of style is taken,
never their name, logo or material.

**Match a video…** Show a video that is made the way you like. Its pace, camera, captions, colours and sound are measured on this
computer, the nearest style is proposed, and what still differs is adjusted. The file is deleted afterwards, and nothing of what it
shows or says is used.

**Browse.** All styles in families, each with a moving picture under the pointer. The search understands what comes close, too:
"old computer tapes" finds the retro styles. A click sets the style.

You can also say it to the AI Assistant ("make it more fun, it's for Shorts") or from the command line.

## Change it

Once there is a style, just say what should be different: "calmer", "fewer zooms", "no music", "captions at the top". Or use
**Adjust**:

- **Switches** for energy, camera, captions, titles, transitions, humour, colour, sound and pauses. Up to four at once. One that
  contradicts another takes its place; its tooltip says so.
- **Settings**: exact values, such as how long a zoom takes or how far the music sits under your voice. A changed one gets an
  arrow that puts it back.

What you changed stands at the top of the panel; a click takes it out. Every change is one undo step.

## What changes in my video?

| | When you set the style | With *Edit in this style…* |
|---|---|---|
| Colours and type of scenes, titles, marks and captions | at once | |
| Graphics the AI assistant placed, if you did not touch them | drawn again in the new style | |
| Pace, camera, which graphics, music, captions, cuts | | Auto Edit cuts the recording again |
| Clips you made or changed yourself | never | never |

## Good to know

- Styles for phones (Shorts, Reels, TikTok) expect a vertical sequence. *Sequence > Make a Version for Phones…* makes one.
- A few styles use type that comes with Windows (Georgia, Bahnschrift, Impact and others). On a computer without it, the
  editor's own type takes over: the video still works, but looks a little different.
- Restrictions you name ("no memes", "no flashes", "captions off") are enforced by the program itself. No model can overrule them.

## For developers

### From the command line

```powershell
node app/cli/cls.mts style describe "It is for Shorts, make it fun, no memes" --yes
```

`style list` shows all styles and switches, `style set doc-documentary --traits humor-no-memes` sets one, and
`style refine "calmer, fewer zooms" --yes` changes the one there is. Without `--yes` nothing is saved.

### How it works

| Step | File |
|---|---|
| The styles and switches: plain data | `app/shared/styles/presets/*.json`, `traits/*.json`, looks in `engine/src/look/looks/*.json` |
| Style + switches + settings → one profile | `app/shared/style.ts` (`composeStyle`) |
| Reading what somebody says: wishes, restrictions, contradictions | `app/shared/style-match.ts` |
| Choosing with a model, changing, the assistant's side | `app/server/style-director.ts` |
| The panel | `app/src/pro/panels/StylePanel.tsx` |
| A style from a video | `sidecar/src/cls_sidecar/style_probe.py`, `app/server/style-probe.ts` |
| Following the style when a recording is edited | `app/server/auto-shots.ts`, `auto-build.ts`, `score.ts` |

To add a style, write a preset and a look, run `app/scripts/gen-styles.mts`, then `style-samples.mts` and `style-previews.mts`.
`app/test/styles.test.mts` checks that it is complete, readable and really different from the others, and
`app/scripts/trait-effects.mts` that every switch changes an edit. How often the director is right:
[ai/results.md](../ai/results.md#the-style-director). How well edits keep to
their style: [style/results.md](../style/results.md). The design: [style/design.md](../style/design.md).
