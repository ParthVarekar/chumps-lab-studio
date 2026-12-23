# Vertical, portrait and square videos

## Make one from a landscape video

**Sequence > Make a Version for Phones…** Choose the shape and press *Make it*. You get a new sequence next to the old one:

| Shape | Size | For |
|---|---|---|
| Vertical 9:16 | 1080 × 1920 | Shorts, Reels, TikTok |
| Portrait 4:5 | 1080 × 1350 | posts on Instagram and LinkedIn |
| Square 1:1 | 1080 × 1080 | feeds, embedded players |

What happens:

- **The recording fills the frame, and the frame follows what happens.** The editor looks where something moves (typing, a menu,
  the pointer), where your marks and zooms were, and where lines of text begin. It plans the whole video at once, so the frame
  stands still most of the time and makes a few calm moves, starting just before something happens elsewhere.
- **Film scenes are laid out again** for the new shape: large type over several lines, windows as narrow as the frame, lists and
  pictures below each other.
- **Titles, marks and pictures** keep their size on a phone and stay inside the frame; a mark stays on the thing it marked.
- **Captions** move up, above the title and buttons that the apps lay over the bottom fifth.
- Zooms that would not come closer than the new frame already does are left out.

It is one undo step, and the landscape version is not touched. To change where the frame looks: select the recording, and move the
*Position* keyframes in Effect Controls.

## Start in vertical

Create the project or a sequence with the *Vertical* preset, put the landscape recording on it and press **Auto Edit**: the
recording is fitted and followed in the same way. All tiles in the Effects panel know the shape of the sequence.

Changing the size of an existing sequence in *Sequence Settings* lays its film scenes out again too.

On the command line: `cls reframe --shape tall`.
