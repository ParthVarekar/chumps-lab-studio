# Sweep: every tile, scene and cut in every shape and look

`T-0086`, 23 December 2026, Claude. Made with `app/test/sweep.mts` (44 tiles, 23 scenes, 22 cuts; vertical, square, landscape;
looks *launch*, *footage-first*, *terminal-noir*; on a dark and on a light recording). Run it again with
`node ../node_modules/tsx/dist/cli.mjs test/sweep.mts [tiles|scenes|cuts] [tall|square|wide] [look]` from `app/`.

## What was wrong, and what changed

| What | Where | Fix |
|---|---|---|
| Default sizes were shares of a landscape frame: the toast cut to “A…”, code and the evidence card ran out of their box, the colour chip became a tall pill, the badge tiny | vertical, square | `shared/shape.ts`: a graphic keeps its size against the short side (a third larger in vertical), gets no wider than the frame, pictures keep their shape |
| Line widths, corners and shadows went by the height of the frame: twice as thick in vertical | vertical | every component goes by the short side |
| Captions tiny and under the buttons of the apps | vertical | larger, two lines, their box ends at 74 % of the height |
| Film scenes were a landscape strip in the middle; “sliced” did not cover the frame | vertical, square | the board has the shape of the frame, and each scene has a layout for it (`engine/src/film/*`) |
| A framed screen showed the whole landscape recording, too small to read | vertical, square | it shows the part of the recording that the frame shows |
| Push, Slide and Whip showed what a scaled-up clip has outside the frame | all shapes | a moving clip is cut off at the frame, as in Premiere |
| White type weak on light recordings | *launch* | a tighter dark edge; invisible on dark recordings |
| A highlight over several words had gaps | all shapes | one block |
| Captions repeated the words of a full-screen line | all shapes | caption clips step aside for film scenes, as caption tracks already did |
| The camera inside a framed screen showed the window's rounded corner | all shapes | it stays six pixels inside |

## What did not change

Landscape frames of all 44 tiles in *footage-first* and *terminal-noir* are identical to the ones before the sweep (compared pixel by
pixel). Fifteen frames of the launch film: identical, except for the closed gap in one two-word highlight. The 22 cuts in landscape
differ by less than anybody can see (63 dB and more).

## Left as it is

- *Terminal Noir* sets big words without an outline or shadow. On a light recording they cannot be read. The look is made for dark
  recordings; changing it would change existing videos.
- The live-timeline scene of the launch film stays landscape: it shows a landscape screenshot of the editor.

## Pictures

![Tiles, vertical, launch](../assets/sweep/tiles-tall-launch-1.jpg)
![Tiles, vertical, footage-first](../assets/sweep/tiles-tall-footage-first-1.jpg)
![Scenes, vertical](../assets/sweep/scenes-tall-launch-1.jpg)
![Scenes, square](../assets/sweep/scenes-square-launch-1.jpg)
