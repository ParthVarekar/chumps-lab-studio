# Film scenes, cuts and looks

The effects of the launch film, for any video. Open **Effects > Quick Effects**. Every tile shows what it does: point at
it and it plays.

## Pick a look first

The three buttons at the top of Quick Effects change every title, label, mark and caption of the sequence in one click.

| Look | What it is |
|---|---|
| **Launch film** | Flat colour, large tight type that rises word by word, one clean line for marks, soft landings. New projects start here |
| **Classic** | Bold outlined type that pops, yellow and red. Projects made before this look existed keep it |
| **Terminal** | Dark and orange, no outlines |

In the Launch film look, put `*stars*` around a word in a title to give it the accent colour.

## Film scenes

A scene fills the frame and follows your voice. Put the playhead on a sentence and click a tile: the scene takes the words
being said there, and each word lands as it is spoken. Transcribe the video first (Text panel) to get this. Without a
transcript the words arrive one after the other.

| Group | Tiles |
|---|---|
| **Type** | Big statement, Big words over video, Statement sliced, Fly through a letter, Type that grows, Statement + drawings |
| **Your screen** | Framed screen, Framed screen + headline, Camera to a place, Outline + tag, Only this, Named pointer, Find it (3 second game) |
| **Lists and proof** | Big number, Switch list, Fast list + pictures, Prompt + results, Typed commands, Levels settle, A, B or C? |
| **Structure** | Chapter dive, Roadmap, Progress strip, End card |

- **Tiles that need a place** ask you to drag a box on the Program Monitor. The camera comes close to anything small, so it
  can be read. Inside a framed screen they join that scene: send the camera to one place, outline the next, click a third.
- **From the transcript:** select words in the Text panel and choose how to show them.
- **Chapters** number and colour themselves. The roadmap, the progress strip and the end card follow them.

### A picture on a word

Select a word in the Text panel. **Picture on it** offers its logo, a drawing of what it means (a wifi sign for "internet",
a calendar for "deadline"), matching stickers and your own pictures by name, or a file from your computer. The picture comes up half a second before the word and leaves shortly after it, large and in the
middle, with a soft click. That timing was measured in the channel's own videos.

For single words in the rhythm of your voice, use **Captions > One word at a time**.

### Change a scene

Select its clip. **Effect Controls** shows its words, colour, places and times.

- **When** fields take a word you say or a time in seconds. A word is safer: it moves with your voice.
- **Draw** picks a new place on the picture.
- After moving clips or cutting speech, press **Sync** in the notice. *Sequence > Sync Scenes and Captions to the Voice*
  does it for everything.

Films made with **File > Direct a Film with AI** are built from the same scenes and open with the same controls. Their
script is also the transcript, so you can search it and cut it like any other.

The 257 drawings are also in **Effects > Quick Effects > Pictures for ideas**, with a search. They draw themselves on a light
tile in the colour of your look. In Effect Controls you can change the colour, take the tile away or add a word below.

### Recap

**Recap** (group *Structure*) puts five to eight of the best earlier moments at the playhead: silent, half a second to nine tenths each,
cut on the words you say there, with the pictures that were on screen. It is meant for a conclusion that would otherwise play over a
still desktop. It is one nested clip: double-click it to change a moment, undo once to take it away.

## Music

**Sequence > Make Music…**, or the *Sound* panel with nothing selected. Choose Calm, Normal or Driving. The
music is as long as your video, changes at your chapters (else at markers, else every half minute or so at the end of a sentence),
drives where much happens and closes at the end. It dips under your voice. It is made on your computer, so there is nothing to
license. A minute of music takes about ten seconds; making it again replaces the earlier version, never your own music.

## Pacing: find the flat stretches

The **Pacing** panel (next to Effects, or in the Window menu) shows how often the picture changes and marks every stretch
where it stands still for too long. Click a stretch to go there. The blue button fixes it in one click; **Another** offers a
different idea:

- a list you name, a number, a short strong sentence: the matching scene, with your words;
- a name or a thing: its logo or drawing on the word;
- silence over a still screen: the pause is cut out;
- silence while the screen works: that part plays 2 to 8 times faster, without its sound;
- anything else: the camera goes to a place you draw.

Choose what to aim for. The numbers were measured in the channel's own videos:

| | Changes a minute | A stretch is flat after |
|---|---|---|
| Calm: live typing, demos, gameplay | 5 to 8 | 10 s |
| Normal: explaining | 12 to 18 | 5 s |
| Dense: openings, recaps, jokes | 35 to 60 | 2.5 s |

A change is a cut, a graphic coming or going, a quick camera move, a word landing in big type, or the recording jumping to
another window. Captions and slow drifts don't count. With **The screen carries it** any movement in the recording counts, so
somebody typing is fine and a still desktop is not. The launch film measures 47 a minute; a raw screen recording about 2.

## Cuts

A cut tile goes on the cut nearest the playhead, or on the selected clip's own cut. A cut is any place where the picture
changes, so a scene can also slice or dive open onto the footage after it. The tile brings a fitting length and sound.
Click another tile to swap both.

| Reach for | When |
|---|---|
| **Razor slice** | A hard change of subject |
| **Dive** | Going into detail |
| **Colour block** | Between chapters |
| **Card over** | The next item of a list |
| **Whip** | Same topic, faster |
| **Light leak**, **Out of focus** | A new mood, or a memory |
| **Glitch** | Something goes wrong |
| **Spin**, **Tiles** | Quick changes in a montage |
| **Dissolve**, **Through black** | Time passes |

Cuts that move start gently, travel fast and land softly. For the old constant speed, select the transition and set
**Pace** to linear. Use one kind of cut per video for most changes, and keep the loud ones for the moments that earn them.

## For developers

| File | What it does |
|---|---|
| `app/shared/scenes.ts`, `app/src/pro/scenes.ts` | Scene tiles, and what a click on one does |
| `app/shared/cuts.ts` | Cut tiles: length, sound, which cut is meant |
| `app/src/pro/panels/WordPictures.tsx` | Pictures on words |
| `engine/src/look/flat.tsx` | How a flat look draws. `flat` in a look file switches it on |
| `engine/src/look/looks/` | The looks. After a change, run `app/scripts/gen-styles.mts` |
| `engine/src/seq/render.tsx` | The cuts themselves (`transitionStyle`) |
| `app/scripts/scene-previews.mts`, `tile-previews.mts` | Make the films on the tiles again after a visual change |

Tests: `test/film.test.mts`, `test/cuts.test.mts` (rules), `test/scenes-ui.mts`, `test/cuts-ui.mts` (real mouse in the
running editor), `test/tilesheet.mts` and `test/cutsheet.mts` (contact sheets of every tile and cut, on a `_qa-` project).
