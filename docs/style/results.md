# How well the styles work

Measured on 23 December 2026 (`T-0020`): one screen recording, 2:24 of C++ over web pages, an editor and a video page, with a
calm voice. What the numbers do not say: how it looks on talking heads or gameplay, and whether people like it.

![The same recording in eight styles, six moments each](../assets/style-sheets.jpg)

## Does an edit keep to its style?

Eight styles from eight families, edited by Auto Edit without a model (`app/test/style-eval.mts`).

| Style | Shots a minute (band) | All changes a minute | Zoom in, frames (style) | Captions | Sounds a minute (density) | Cuts used | Most used |
|---|---:|---:|---:|---|---:|---|---|
| Fast tech explainer | 18.3 (26–36) | 40 | 5 (5) | none | 18.3 (0.8) | whip, razor slice, colour block | zoom hold 12, word illustration 8, statement 4, go to 4 |
| Clean tutorial | 8.2 (6–9) | 25.3 | 16 (16) | line | 6.6 (0.2) | cross dissolve | zoom hold 9, go to 4, statement 2 |
| Warm explainer | 8.6 (6–10) | 26.4 | 24 (24) | line | 7 (0.2) | cross dissolve | zoom hold 7, go to 3, statement 2, word illustration 2 |
| Documentary | 8.2 (6–9) | 23.7 | 30 (30) | none | 5.5 (0.32) | cross dissolve | zoom hold 8, go to 3, statement 2, lower third 1 |
| Reaction | 17.6 (16–24) | 32.9 | 6 (6) | pop | 17 (0.7) | push, whip | zoom hold 16, word illustration 5, statement 3, meme 3 |
| Gaming highlights | 19.5 (30–44) | 40.6 | 4 (4) | karaoke | 20 (0.9) | whip, cross zoom | zoom hold 16, word illustration 6, kinetic caption 5, counter roll 3 |
| Product demo | 13.5 (11–15) | 27.6 | 14 (14) | line | 12.4 (0.45) | card over | zoom hold 13, go to 6, word illustration 3, statement 2 |
| Synthwave | 17.6 (16–24) | 40.9 | 7 (7) | karaoke | 17.6 (0.7) | iris round, dive | zoom hold 15, word illustration 5, counter roll 4, statement 3 |

- **Within the style's own numbers: 48 of 48** (pace, camera speed, captions, look, cuts, stickers).
- **All 28 pairs differ** in at least three measured things. The closest are *Clean tutorial* and *Warm explainer*.
- The two fastest styles add fewer shots than their band asks for: this recording does not offer more places. Together with what
  the recording does by itself they are as lively as they should be.

## Do wishes survive to the finished edit?

Five conversations, from the words to the timeline. All 15 checked wishes hold.

| Said | Style | Holds |
|---|---|---|
| “no memes, no music, just crisp screen tutorial” | Clean tutorial, no memes, no music | no stickers, no music, a tutorial |
| “it's for Shorts, make it fun, no memes” | Fast Short, no memes | vertical, no stickers, fast, captions |
| “make it a calm documentary” “and turn the captions off” | Documentary, no captions | calm, no captions, slow camera |
| “keep the camera completely still, no zooms at all on this terminal walkthrough” | Terminal, a still camera | no zoom, no framed camera |
| “chaotic unhinged meme energy, fast zooms whenever i mess up” | Meme chaos, quick zooms | stickers allowed, fast zooms, very fast |

Which style is proposed for what somebody says is measured separately: [the style director](../ai/results.md#the-style-director).

## Can the styles be told apart without names?

The local vision model got eight sheets like the rows above, but without names, and eight names with their descriptions, and
matched them (`app/test/style-blind.mts`). **10 of 16 were right; the goal was 7 of 8.** The lively and colourful ones are always
right (gaming highlights, synthwave, product demo). It mixes up tutorial, explainer, documentary and fast explainer.

Likely causes: the sheets are small, most of each is the same dark recording, and the descriptions name moods and habits, not
colours. In the picture above the difference is plain to see, but that is a judgement by the one who made them, not a blind test.

## A style from a video

Seventy-five seconds of eight edits were exported and measured like a stranger's video (`style_probe.py`, *Match a video…*).

| Made in | First proposal | Among the three offered | Captions found |
|---|---|---|---|
| Launch film | **the same** | yes | right (none) |
| Fast tech explainer | Benchmark | yes | right (none) |
| Warm explainer | Step-by-step course | no, fourth | right |
| Gaming highlights | **the same** | yes | right |
| Documentary | Dramatic story | yes | right (none) |
| Quick facts | **the same** | yes | right |
| Product demo | Business explainer | yes | right |
| 60-second tip | **the same** | yes | right |

The style itself comes first in 4 of 8 and is offered in 7 of 8. The others are neighbours with the same captions and similar
grounds. The first try found 2 of 6: captions drowned in the text of the page behind them, quiet sound effects were taken for
silence, and the few full-screen cards, which say most about a look, vanished in the average colour. The numbers for videos of
other people are in [ai/results.md](../ai/results.md#a-style-from-a-reference-video).

## Open

- Talking heads and gameplay: no footage of either was here to test with.
- How the music of the styles sounds to a person.
- A blind test with people.
