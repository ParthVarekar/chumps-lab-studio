# Quick Effects

The one-click effects of the original editor, kept in the Premiere-style editor as the **Quick Effects** folder at
the top of the **Effects** panel. They're built for screen-recording tutorials: point at something on the picture
and it's done.

Each tile shows a frame of the real effect. Point at it and it plays. Its description is the tooltip.

**[Film scenes, cuts and looks](film-scenes.md)** covers the first two groups of the panel, Film Scenes and Cuts, and the
three buttons above them that change the look of the whole sequence. This page covers everything below them.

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
- A saved project style controls zoom timing, maximum magnification, tilt, motion blur, and combo sound cues. A calm
  profile can make **Zoom + Whoosh** a slower push with no sound. Chumps Lab uses the original quick snap and paired cues.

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
- **On the timeline**, move or trim the clip like any other. Grouped pairs (Zoom + spotlight, Zoom + highlight) and combos move together; `Ctrl+Shift+G` ungroups them (and releases any automatic combo sync links).
- **Combos stay in sync after edits.** Whenever you change a combo component's text, typing speed, terminal command, click timing, highlight delay, counter roll duration, progress fill duration, or slam frames in Effect Controls, the paired sound effects, camera push-ins, and follow-up cards re-align and re-trim automatically inside the same undo step (`Ctrl+Z` reverts everything at once). Alt-dragging (`alone`) an individual sound or child clip keeps your manual timing offset across later edits.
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
- **Zooms that overlap share one camera.** The top-most zoom is in charge while it lasts. It eases in from what the
  zoom below it shows, and back out to it, never via full frame. Two zooms never multiply into an extreme close-up.
  What you see on the Program Monitor, where your drawn boxes land, and the export all agree
  (`resolveCamera` in `engine/src/seq/render.tsx`, tested by `app/test/camera-stack.mts`).
- Quick effects never land on a hidden or locked track.

## The tiles

### Combos (Motion + Sound)

One-click declarative recipes (`app/src/pro/combos.ts`) combining visual components, camera moves, moods, and synchronized sound effects (placed on a free audio track `A2+` tagged `sfx`, at dialogue-safe dB levels) inside one shared `groupId` and **one undo step**:

- Drag a combo onto a clip/time, or click to arm the Program Monitor (`point`, `region`, or immediate `moment`). Openers (**Chapter + Riser Hit**, **Before / After + Swish**) start at the playhead (`anchor: 'start'`), while cut accents (**Meme Impact + Boom**, **Glitch + Stutter SFX**) stay centred on it (`anchor: 'center'`). Risers end-align (`align: 'end'`) so their peak lands right on the impact frame.
- After placing, the primary component (or zoom layer) is automatically selected so you can immediately tweak text, colours, or speed in **Effect Controls** — every linked SFX, push-in, and toast follows automatically. Press `Ctrl+Shift+G` if you want to ungroup and edit parts independently.

| Combo | Priority | Placement | What it places (timing & sound) |
|---|---|---|---|
| Zoom + Whoosh | P0 | region | Snap zoom + `whoosh_short` (`-2f`) + landing `pop` (`+6f`) |
| Zoom + Spotlight + SFX | P0 | region | Stage `Spotlight` under zoom + `whoosh` (`-3f`) + `bloom` (`+6f`) |
| Zoom + Highlight + SFX | P0 | region | Stage `Highlight` under zoom + `whoosh_short` (`-2f`) + `knock` (`+6f`) |
| 3D Perspective Zoom | P0 | region | Camera zoom with `-10°` perspective tilt + `whoosh` (`-3f`) + `whoosh_out` |
| Slide Title + Whoosh | P0 | point | Directional motion-blur `SlideTitle` (`9f`) + `whoosh_short` (`-2f`) |
| Tilted Label + Pop | P0 | point | Diagonal `-26°` outlined `TiltedLabel` on stage + `whoosh_short` + `pop` |
| Title Slam + Thud | P0 | point | Slamming `Stamp` (`5f`) + `stamp_hit` + micro camera `shake` (`+4f`) |
| Typewriter → Push | P0 | region | `TypewriterTitle` with trimmed `typing` key clicks → camera push + `whoosh_short` |
| Terminal Type & Chime | P0 | region | `Terminal` typing + trimmed `typing` loop + completion `chime` |
| Meme Impact + Boom | P0 | moment | Full-frame `Flash` + camera `shake` mood + sub `boom` |
| Cursor → Click → Toast | P1 | region | Stage `CursorGlide` → ripple + `mouse_click` → `ToastCard` + `blip` (`+4f`) |
| Verdict Stamp + Slam | P1 | point | `"FAILED"` angled double-bordered `Stamp` + `stamp_hit` + `shake` |
| Strike Old → New | P1 | point | `StrikeReplace` slash (`whoosh_short`) followed by new term (`pop`) |
| Evidence Card + Sweep | P1 | region | Off-white `DocHighlightCard` + `camera_shutter` + highlighter `bloom` |
| Bracket + Knock | P1 | region | Stage `BracketCallout` draw-on + woody `knock` |
| Diagram Flow + Chime | P1 | region | Two-node `DiagramFlow` (`pop` → `whoosh_short` arrow → `chime` arrival) |
| Counter Roll + Chime | P1 | point | Rolling `CounterRoll` stat + 3 discrete `tock` ticks + `chime` |
| Chapter + Riser Hit | P1 | moment | Rising `riser` (`align: 'end'`) cresting on full-frame `ChapterCard` + `impact` |
| Before / After + Swish | P1 | moment | Full-frame `BeforeAfter` comparison divider sweep + `whoosh_out` |
| Glitch + Stutter SFX | P1 | moment | `Glitch` RGB bars synced tightly to granular `glitch_stutter` |
| Progress Bar + Chime | P1 | region | `ProgressBar` meter (`blip` start → `chime` completion) |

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
| Cursor glide | Start/end coords (%), click timing (s), colour, ripple rings, cursor halo |
| Bracket tag | Text, edge side (`top`, `bottom`, `left`, `right`), colour, text colour, all caps |

### Text & Graphics

| Tile | Settings |
|---|---|
| Title, Big word, Step header | Text, style, alignment, colour, all caps |
| Lower third | Title, subtitle, colour |
| Step badge | Number, colour |
| Colour chip | Colour, label |
| Code | Code, language, lines to highlight, when to highlight, reveal (all, lines, typewriter), title, panel |
| Terminal | Prompt, command, output lines, typing speed, title |
| Slide title | Text, slide direction, colour, directional motion blur, entrance frames, all caps, align |
| Tilted label | Text, rotation angle (`-45°..45°`), text colour, outline colour, all caps |
| Typewriter | Text, speed (`charsPerSecond`), text/cursor colour, cursor on/off, mono, backdrop |
| Stamp | Verdict text, colour, rotation angle, slam frames, border on/off |
| Strike replace | Old text, new text, strike/new/main colours, delay before slash |
| Counter roll | From/to numbers, prefix, suffix, decimals, label, roll duration, accent/text colour, card on/off |
| Toast alert | Kind (`info`, `success`, `warning`, `error`), title, subtitle, accent/background colour |
| Diagram flow | From/arrow/to labels, from/to box colours, arrow/label colour |
| Evidence card | Headline, quote, phrase to highlight, corner badge, highlight colour/delay, optional image `src` |
| Progress bar | Label, start/end %, accent/background colour, % readout on/off |
| Chapter card | Chapter number, title, subtitle, accent/background colour |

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
| Before / after | Before/After labels, start/end split %, sweep duration, accent colour, dim before side |

### Moods, Captions, Logos, Stickers, Sounds

- **Moods** (shock, anger, sad, happy, confusion): colour and motion accents on an adjustment layer for 1.2 s.
- **Captions** (pop words, subtitle line, karaoke fill): from the transcript, over the whole video or from the
  playhead. Settings: style, position, highlight colour, size, all caps, words per chunk.
- **Logos:** search about 3,000 icons in the Effects panel's search box; click to add at the playhead.
- **Stickers:** animated reaction stickers.
- **Sounds:** audition, then add (206 CC0 SFX across 42 roles, including 11 procedural roles: `riser`, `bloom`,
  `chime`, `knock`, `tock`, `blip`, `mouse_click`, `camera_shutter`, `glitch_stutter`, `stamp_hit`, `whoosh_out`).
  They go on a free audio track, tagged SFX.

Every component and every one of its settings is listed in [reference/components.md](../reference/components.md).
