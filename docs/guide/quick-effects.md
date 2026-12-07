# Quick Effects

The one-click effects of the original editor, kept in the Premiere-style editor as the **Quick Effects** folder at
the top of the **Effects** panel. They're built for screen-recording tutorials: point at something on the picture
and it's done.

Each tile shows a thumbnail of what it does to the picture (a tiny screen with the effect drawn in its default colour),
so a circle looks like a circle, a blur like a smudge over a line, a wipe like a bar sweeping across.

## Placing one

| Tile kind | How you place it |
|---|---|
| **Box** (highlight, spotlight, blur, code…) | Click the tile, then drag a box on the Program Monitor. |
| **Arrow** | Click the tile, then drag from the arrow's tail to its tip. |
| **Point** (titles, badges, click ripple) | Click the tile, then click where it goes (or drag a box to size it). |
| **Moment** (flash, dip, iris, glitch, shake, punch-in, moods) | One click: it's centred on the playhead. |

- While a tile waits for your drag, the Program Monitor shows a hint and, on small windows, maximises itself.
  `Esc` cancels.
- You can also drag any tile onto the Program Monitor (it lands under the pointer at its default size) or onto a
  timeline track (it lands at that time).
- Boxes drawn while a zoom is on screen land on what you see: they're converted back to the unzoomed picture.
- While you drag a **Zoom** box, a dashed frame shows exactly what the screen will show and the zoom factor. A wide,
  short box can't fill a 16:9 screen, so the camera fits the whole box in.

## Editing one afterwards

Select its clip in the timeline:

- **Effect Controls** (and **Properties**) show the effect's own settings first, generated from its definition:
  - **colours**: the theme colours (Accent, Accent 2, Text, White, Black, which follow the project's look) or any
    colour from the picker;
  - **numbers** (thickness, dim, intensity…): drag the value to see it live, or type it;
  - **options, switches and text** (shape, direction, mode, the title's words, code, terminal lines…);
  - **position, size and rotation** in % of the frame;
  - **↺** resets them all.
  Every change is one undo step.
- **On the Program Monitor**, drag the box to move it and its handles to resize it. Under a zoom, the box follows the
  zoomed picture.
- **On the timeline**, move or trim the clip like any other. Grouped pairs (Zoom + spotlight, Zoom + highlight) move
  together; `Ctrl+Shift+G` ungroups them.
- Zooms and moods are adjustment-layer clips with the **Zoom (camera)** or **Mood** effect. Edit their region,
  timing and intensity in Effect Controls.

## Layering: what follows the zoom

Like the original editor, quick effects keep two layers apart, using track order:

- **Stage effects** (highlight, circle, underline, spotlight, blur, blackout, arrow, click ripple, label) sit **on
  the footage**: they go on a track below the zoom, so they zoom and pan with the picture.
- **Screen effects** (titles, lower thirds, badges, captions, transitions, stickers, logos) sit **on the screen**:
  they go above the zoom and never move with it.
- A new **zoom** goes between the two: above the footage and any stage effect it overlaps, below any title or
  caption it overlaps. It reuses the existing zoom track when that track is free.
- Quick effects never land on a hidden or locked track.

## The tiles

### Zoom & Focus

| Tile | What it does |
|---|---|
| Zoom | Drag the region to zoom into: 6-frame push in, hold, 10-frame pull out (2.5 s). |
| Zoom + spotlight | One box: zoom in and dim everything else (grouped). |
| Zoom + highlight | One box: zoom in and outline it (grouped). |
| Label | Drag around a UI element, then type the text: a label with an outline around the target. |
| Zoom punch | A quick punch-in on the beat (6-frame in, 0.37 s hold, 10-frame out). |

### Highlights & Callouts

| Tile | Settings |
|---|---|
| Highlight box, Circle it, Underline | Shape, colour, thickness, fill inside, pulse |
| Spotlight | Dim outside, shape (box or ellipse), outline on/off, outline colour |
| Blur, Blackout | Mode (blur, frost, blackout), amount, shape |
| Arrow | Colour, thickness, bounce. Drawn from tail to tip; rotate it in Effect Controls. |
| Click here | Colour, number of rings, show cursor |

### Text & Graphics

| Tile | Settings |
|---|---|
| Title, Big word, Step header | Text, style, alignment, colour, all caps |
| Lower third | Title, subtitle, colour |
| Step badge | Number, colour |
| Colour chip | Colour, label |
| Code | Code, language, lines to highlight, when to highlight, reveal (all, lines, typewriter), title, panel |
| Terminal | Prompt, command, output lines, typing speed, title |

### Transitions & Moments

| Tile | Settings |
|---|---|
| Flash | Colour, intensity |
| Dip to black | Mode (dip, in, out), colour |
| Iris, Clock wipe, Slats, Whip blur | Style, colour |
| Colour wipe | Direction, colour |
| Glitch | Intensity |
| Shake | A shake mood (intensity in Effect Controls) |
| Vignette | Strength |
| Letterbox | Bar size |

### Moods, Captions, Logos, Stickers, Sounds

- **Moods** (shock, anger, sad, happy, confusion): colour and motion accents on an adjustment layer for 1.2 s.
- **Captions** (pop words, subtitle line, karaoke fill): from the transcript, over the whole video or from the
  playhead. Settings: style, position, highlight colour, size, all caps, words per chunk.
- **Logos:** search about 3,000 icons in the Effects panel's search box; click to add at the playhead.
- **Stickers:** animated reaction stickers.
- **Sounds:** audition, then add. They go on a free audio track, tagged SFX.

Every component and every one of its settings is listed in [reference/components.md](../reference/components.md).
