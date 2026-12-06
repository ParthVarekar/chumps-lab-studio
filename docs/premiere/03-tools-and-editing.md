# 3. Tools and editing

## The data model Premiere edits

These concepts matter because the clone has to store them. See [07](07-gap-analysis-and-plan.md#1-foundation-a-track-based-sequence-model).

- **Project** = a tree of bins holding **project items**: master clips (media files), subclips, sequences, synthetic items (color matte, adjustment layer, bars and tone…), graphics and multicam source sequences.
- **Master clip:** a media file plus its interpretation (frame rate, pixel aspect, alpha, audio channel mapping), its own In/Out marks, markers, and optional **source clip effects** that apply wherever it's used.
- **Subclip:** a named In/Out range of a master clip. Its media can be hard-limited to that range, or the limits can be relaxed.
- **Sequence:** settings (frame size, frame rate, pixel aspect, fields, audio sample rate, track layout, preview file format, max bit depth / render quality, color pipeline), **video tracks V1…Vn**, **audio tracks A1…An** (each mono, stereo, 5.1 or adaptive), optional **caption tracks**, sequence **markers**, sequence **In/Out**, **work area**, the playhead, and per-track state (target, source patch, sync lock, lock, output/mute/solo, height, name).
- **Clip (track item):** sits on one track at a sequence time with a duration. It points at a project item with a **source In** (and therefore a source Out = In + duration × speed). It also carries speed (with reverse and time-interpolation mode: frame sampling, frame blending, optical flow), enabled flag, **link** group (video and audio parts that move together), **group** (Clip > Group), label, an **effect stack** (fixed: Motion, Opacity, Time Remapping / Volume, Channel Volume, Panner; then added effects, each with keyframed parameters), masks, and transitions at its head and tail.
- **Nested sequence:** a sequence used as a clip inside another sequence.
- **Gap:** empty track space. Ripple operations close gaps, lift operations leave them.

### Sequence presets and settings

**File > New > Sequence** (Ctrl+N) opens **Sequence Presets** (by camera format: ARRI, AVC-Intra, AVCHD, Canon, Digital SLR, DNxHD, DV, HDV, RED, Social media / Vertical…), **Settings** (Editing Mode, Timebase, Frame Size, Pixel Aspect Ratio, Fields, Display Format, Audio Sample Rate, Video Preview format, Maximum Bit Depth, Maximum Render Quality, Composite in Linear Color), **Tracks** (number of video tracks, audio track count and types, Mix type) and **VR Video**. The quickest way to get matching settings is **New Sequence From Clip**, or dragging a clip onto the empty Timeline / the New Item icon. Settings can be changed later with **Sequence > Sequence Settings**.

---

## Tools

| Tool | Key | What it does in the Timeline | Modifiers / notes |
| --- | --- | --- | --- |
| **Selection** | V | Select, move and trim. Dragging a clip's body moves it (an overwrite move). Dragging a clip's edge does a **regular trim** (red bracket cursor): the clip changes length, the neighbour does not move, and a gap opens or the trim stops at the neighbour. | **Ctrl-drag an edge** = ripple trim (yellow cursor). **Ctrl-drag at a cut** between two clips = roll. **Alt** = act on only one side of a linked clip. **Ctrl-drag body** = insert-move (shifts the clips after the drop point). **Ctrl+Alt-drag body** = swap/rearrange. **Alt-drag** a clip = duplicate. A preference lets the Selection tool ripple or roll without modifiers, depending on where on the edit you grab. |
| **Track Select Forward** | A | Click selects that clip and every clip to its right on that track. **Shift-click** selects to the right on all tracks. Then drag to shift them all. | Shift turns it into the Multi-track version. |
| **Track Select Backward** | Shift+A | Same idea, to the left. | |
| **Ripple Edit** | B | Drag a clip edge: the clip gets longer or shorter **and everything after it shifts** to close or open the gap, on this track and on sync-locked tracks. Yellow bracket cursor. | |
| **Rolling Edit** | N | Drag a cut between two clips: the outgoing Out and incoming In move together, so total length is unchanged and nothing downstream shifts. | Limited by available handles. |
| **Rate Stretch** | R | Drag a clip edge to change its **duration by changing its speed**, keeping the same source frames. | Shows a % speed tooltip. Speed is then visible in the clip name. |
| **Razor** | C | Click a clip to cut it at that frame. **Shift-click** cuts every track at that point. | Respects snapping. Alt cuts only one side of a link. |
| **Slip** | Y | Drag inside a clip to shift its **source In and Out together**: the clip stays put and keeps its length, but shows different frames. The Program Monitor shows four frames: neighbour's last frame, new In, new Out, next neighbour's first frame. | |
| **Slide** | U | Drag a clip to move it left or right while its **neighbours' edits roll** to compensate. Its own content and length don't change, and total length is unchanged. Four-up monitor view. | |
| **Pen** | P | Add or adjust keyframes on the clip rubber bands (opacity, volume or any property shown). Ctrl-click a line adds a keyframe. Drag a segment up or down to change it. Shift-click selects several keyframes, or drag a marquee. In the Program Monitor it draws shapes and masks. | |
| **Rectangle / Ellipse / Polygon** | (none) | In the Program Monitor, draw a shape layer, which creates a graphic clip on the topmost free track. The redesigned 26.x versions also draw masks. | Shift constrains to a square or circle. |
| **Hand** | H | Drag the Timeline view left and right (pan). | Space can act as a temporary hand in some panels. |
| **Zoom** | Z | Click to zoom in at a point, Alt-click to zoom out, drag a box to zoom to it. | |
| **Type** | T | Click in the Program Monitor to type a text layer (point text), or drag a box for paragraph text. That creates or extends a graphic clip. | Vertical Type is grouped with it. |
| **Generative Extend** | (none) | Drag a clip end to generate extra frames or audio with Adobe Firefly. | Cloud AI, out of scope as is. |

**Cursor feedback is part of the UX:** each tool and modifier has its own pointer (red trim bracket, yellow ripple bracket, roll double-bracket, razor, slip/slide arrows, pen with a +). When you hover an edit point, the pointer shows which side (Out, In, or both) you will grab.

---

## Getting clips into a sequence

### Drag

- Drag from the Project panel, Source Monitor or Media Browser onto a track: that's an **overwrite** edit at the drop point. **Ctrl-drag** makes it an **insert** edit (downstream clips on the affected tracks shift, with arrows drawn at the insertion point in every shifting track). **Ctrl+Alt-drag** inserts and shifts only the target tracks.
- Drag from the Source Monitor's **Drag Video Only** or **Drag Audio Only** icon to bring in one half.
- Drop onto the **Program Monitor**: an overlay shows Insert / Overwrite / Overlay / Replace / Append zones.
- Dropping onto empty space above the top video track (or below the bottom audio track) **creates a new track**.
- Dragging onto an empty Timeline with no sequence creates a sequence matching the clip.

### Keyboard: source patching and track targeting

There are two separate controls in each track header:

- **Source patching** (left column) says *where the Source Monitor's clip lands* when you press **Insert (,)** or **Overwrite (.)**: for example source V1 → sequence V2, source A1 → A3. The source indicators only appear while something is loaded in the Source Monitor. A source channel can be switched off (video only, audio only). Audio indicators only go to tracks with a compatible channel layout.
- **Track targeting** (track name button) says *which tracks other commands act on*: Paste (into the lowest targeted track), Up/Down edit navigation, Add Edit (Ctrl+K) when nothing is selected, Match Frame (the topmost targeted track), Lift and Extract, and the Select Clip at Playhead command (D).

**Insert (,):** puts the source range at the sequence playhead (or the sequence In) on the patched tracks. Everything after it, on the patched tracks **and every sync-locked track**, shifts right by the clip length. A sync-locked track with no source patched gets an empty gap inserted. Locked tracks never move. **Alt-click** the Insert button to shift only the target tracks.

**Overwrite (.):** puts the source range at the playhead and replaces whatever was there on the patched tracks. Nothing shifts.

**Replace edit:** **Clip > Replace With Clip > From Source Monitor** (or Alt-drag a clip onto a timeline clip) swaps a clip's content and keeps its position, length and effects. It lines up from the source In, or *Match Frame* lines it up with the playhead.

### Three-point and four-point editing

You mark points on both sides. Source In/Out are set in the Source Monitor, sequence In/Out in the Program Monitor or Timeline.

- **Three points** (any three of the four): the fourth is worked out from the others. The usual combination is source In + source Out + sequence In. Setting source In + Out + sequence **Out** back-times the clip so it ends there. Sequence In + Out + one source point (a **reverse three-point edit**) takes as much source as fits the marked sequence range, measured from that source point.
- **Four points:** if both ranges have the same length the edit just happens. If they differ, the **Fit Clip** dialog asks how to resolve it:
  - **Change Clip Speed (Fit to Fill):** keep both ranges and re-time the clip.
  - **Trim Clip's Head (Left Side)** / **Trim Clip's Tail (Right Side):** move the source In or Out to fit.
  - **Ignore Sequence In Point** / **Ignore Sequence Out Point:** treat it as a three-point edit instead.
  - Optionally "Always use this choice".
- With **no marks at all**, the whole source clip goes in at the playhead.

### Removing material

- **Clear / Delete:** remove the selected clips and leave a gap.
- **Ripple Delete** (Shift+Delete, or Alt+Backspace in the Timeline): remove them and close the gap, shifting later clips on that track and on sync-locked tracks.
- Click a **gap** and press Delete to ripple-close it (the command is Ripple Delete).
- **Lift (;):** remove everything between the sequence In and Out on the **targeted** tracks and leave a gap.
- **Extract ('):** the same, then close the gap, rippling targeted and sync-locked tracks.
- **Close Gap** (Sequence menu): closes every gap in the selection, or in the sequence.

### Other placement commands

- **Add Edit** (Ctrl+K): cut at the playhead on the selected clips, or on the targeted tracks if nothing is selected. **Add Edit to All Tracks** (Ctrl+Shift+K). This creates **through edits**.
- **Ripple Trim Previous Edit to Playhead (Q)** / **Ripple Trim Next Edit to Playhead (W):** cuts away from the playhead back to the previous edit (or forward to the next) and closes the gap, on targeted tracks. **Ctrl+Alt+Q / W** do the same as a regular trim, leaving a gap.
- **Extend Selected Edit to Playhead (E):** with an edit point selected, roll or trim it to the playhead.
- **Paste** (Ctrl+V): overwrite-paste at the playhead into the targeted tracks. **Paste Insert** (Ctrl+Shift+V) inserts. **Paste Attributes** (Ctrl+Alt+V) opens a dialog to copy effects, motion, opacity, time remapping, volume and so on, optionally with keyframe timing scaled, onto other clips. **Remove Attributes** strips them.
- **Duplicate** (Ctrl+Shift+/).
- **Nudge** selected clips: Alt+← / Alt+→ for one frame, add Shift for five. **Slip** the selected clip: Ctrl+Alt+← / → (add Shift for five). **Slide** it: Alt+, / Alt+. (add Shift for five).
- **Swap / rearrange:** Ctrl+Alt-drag a clip onto another position, and the clips swap places by insertion.

---

## Trimming

### Selecting edit points

Clicking an **edge** of a clip with the Selection tool selects that edit point (one side). Ctrl-click (or Ripple / Rolling tool click) chooses the trim type: red = regular trim, yellow = ripple, red+red = roll. Shift-click adds more edit points, on other tracks or other edits, to trim several at once. Alt-click acts on one side of a linked clip. The trim type follows the tool or modifier. The **Toggle Trim Type** command (assignable to a key) cycles it for the selected edit points.

### Trim types

| Type | Moves | Sequence length | Downstream |
| --- | --- | --- | --- |
| Regular (Trim In / Trim Out) | One clip's edge | Unchanged (a gap opens or closes) | Doesn't move. Can't push past a neighbour |
| Ripple | One clip's edge | Changes | Shifts, on the same track and on sync-locked tracks |
| Roll | Both clips' edges at a cut | Unchanged | Doesn't move |
| Slip | One clip's source In and Out together | Unchanged | Doesn't move |
| Slide | One clip's position; neighbours roll | Unchanged | Doesn't move |

The **limit** of every trim is the media handles: you can't extend past the first or last frame of the source. The trim stops there and the edit point turns red.

**While trimming,** the Program Monitor shows **two frames**: the outgoing clip's Out on the left and the incoming clip's In on the right, with timecode and frame-shift counters. Slip and slide show **four frames**.

**Keyboard trimming** with an edit point selected: Ctrl+← / Ctrl+→ trims one frame backward or forward, and Ctrl+Shift+← / → trims by the **Large Trim Offset** (default 5 frames, set in Trim preferences). Typing **+12** or **-5** on the number pad trims by that many frames. Typing a timecode moves the playhead.

### Trim mode

**Sequence > Trim Edit (Shift+T)**, or double-clicking an edit point, opens **Trim mode** in the Program Monitor. The Program Monitor becomes a split view with **outgoing frame | incoming frame**. Below it:

- Out-shift counter (left) and In-shift counter (right).
- **Trim Backward Many** (−5, or the Large Trim Offset), **Trim Backward** (−1), **Apply Default Transitions to Selection**, **Trim Forward** (+1), **Trim Forward Many** (+5).
- A trim type indicator.

Dragging in the left image trims the out side, dragging in the right image trims the in side, and dragging in the middle rolls. Ctrl-drag over a side gives a regular trim. Space plays a **loop around the edit** (preroll/postroll from Playback preferences). **J-K-L dynamic trimming:** while looping, J and L play backwards and forwards and the trim follows the playhead. Pressing K stops playback and commits the trim at that frame. Undo works during playback.

**Asymmetrical trims:** when one Ripple In and one Ripple Out are selected on different tracks, a drag moves them in opposite directions, so downstream clips on every track shift by the same amount and stay in sync.

**Trim preferences:** Large Trim Offset · Allow Selection tool to choose Roll and Ripple trims without modifier key · Shift clips that overlap trim point during ripple trimming · Ripple trim adds edits to keep both sides of trim in sync · Playhead position determines trim monitor loop playback.

### J-cuts and L-cuts

Split edits: Alt-drag (or roll) only the audio, or only the video, side of a linked edit, so the next shot's sound starts before its picture (J) or the previous shot's sound carries over (L).

---

## Speed and time

- **Speed/Duration** (Ctrl+R): speed %, duration (chain-linked or not), **Reverse Speed**, **Maintain Audio Pitch**, **Ripple Edit, Shifting Trailing Clips**, and Time Interpolation (**Frame Sampling**, **Frame Blending**, **Optical Flow**). 27.0 added audio stretching modes with pitch controls.
- **Rate Stretch tool (R):** drag an edge to set speed by duration.
- **Time Remapping:** variable speed with keyframes on the clip's speed rubber band (fx badge > Time Remapping > Speed). Ctrl-click adds a speed keyframe. Drag the band up or down to change speed in that segment. Split a keyframe to make a gradual **speed ramp**. Ctrl+Alt-drag a keyframe for a **freeze frame** segment. Effect Controls can reverse a segment.
- **Frame Hold:** **Add Frame Hold** (freeze from the playhead on) · **Insert Frame Hold Segment** (a two-second freeze at the playhead) · **Frame Hold Options** (hold on In point, Out point, playhead or source timecode; hold filters).
- **Time interpolation** applies to frame-rate mismatches too.
- **Interpret Footage** (Clip > Modify) can make a clip play at another frame rate.

## Nesting, subclips and subsequences

- **Nest…** (Clip menu): turns the selected clips into a new sequence that replaces them as a single clip. Double-click a nest to open it. **Make Subsequence** (Shift+U) copies the selection (or the In–Out range) into a new sequence without replacing it.
- The **"Insert and overwrite sequences as nests or individual clips"** toggle decides whether editing a sequence into another drops it as a nest or as its separate clips.
- **Make Subclip** (Ctrl+U): from the Source Monitor's In/Out, or from a timeline clip, with an option to restrict trims to the subclip boundaries.
- **Reveal Nested Sequence** / **Reveal in Project:** find where something came from.

## Match frame and finding things

- **Match Frame (F):** opens the source of the clip under the playhead (topmost targeted track) in the Source Monitor, parked on the same frame, with the sequence's In/Out copied over.
- **Reverse Match Frame (Shift+R):** from the frame showing in the Source Monitor, find that frame in the active sequence and move the playhead there.
- **Reveal in Project**, **Find** (Ctrl+F), **Find Next**, the **Sequence Index** panel, the **Search** panel.
- **Go to next/previous edit point:** ↓ / ↑ on targeted tracks, Shift+↓ / Shift+↑ on all tracks.
- **Go to next/previous in sequence:** Shift+; / Ctrl+Shift+; jumps to the next or previous clip boundary *in the selected clips*.

## Markers

- **Add Marker (M):** on the sequence ruler if no clip is selected, or as a clip marker if a clip is selected. Pressing M twice opens the marker dialog. M during playback adds markers on the fly.
- Markers can be ranges (Alt-drag a marker to give it a duration) and can be coloured. There are 8 colours, set as defaults in preferences. Types: Comment, Chapter, Segmentation, Web Link, Flash Cue.
- **Go to Next/Previous Marker** (Shift+M / Ctrl+Shift+M), **Clear Selected Marker** (Ctrl+Alt+M), **Clear All Markers** (Ctrl+Alt+Shift+M), Ripple Sequence Markers (markers move with ripple edits), Copy/Paste Sequence Markers, show or hide by colour.
- Markers export to After Effects and as chapter metadata, and Frame.io comments import as markers.

## Linking, grouping and syncing

- **Link / Unlink** (Ctrl+L): the video and audio of a clip, or any clips, move and trim together. Linked Selection in the Timeline turns the behaviour on or off globally. Alt-click overrides it once.
- **Group / Ungroup** (Ctrl+G / Ctrl+Shift+G): select and move together. Unlike links, groups don't trim as one.
- **Synchronize** (Clip menu): line up selected clips by Clip Start, Clip End, Timecode, Clip Marker, or **Audio** (waveform match).
- **Merge Clips:** make one master clip from a video file and separately recorded audio.
- **Out of sync:** a red number on a linked clip shows the offset. Right-click it for **Move into Sync** or **Slip into Sync**.

## Multi-camera editing

**Create Multi-Camera Source Sequence** from several clips, synced by In/Out, timecode, audio or markers, with options for the camera names and the audio source. Edit it into a sequence and turn on the Program Monitor's **Multi-Camera view**: an angle grid on the left and the program on the right. During playback, press **1–9** or click an angle to cut to it. Each switch makes a cut in the sequence. Afterwards, change angles by right-clicking a clip > Multi-Camera > Camera n, or by pressing a number with the clip selected. Settings include Audio Follows Video and Selection Top Down. **Flatten** replaces the multicam clips with their active angles.

## Text-based editing

Transcribe the sequence or a source clip in the **Text panel**. In a source transcript, select text and press **Insert / Overwrite** (or , / .) to edit just those words into the sequence: a three-point edit driven by text. In the **sequence transcript**, deleting, cutting or pasting text **ripple-edits** the timeline to match. Pauses and filler words can be found and deleted in bulk. A speaker's lines can all be removed at once. **Paper Edit** (26.5) builds a new sequence from selected transcript lines in order. **Detect pauses** sets a minimum pause length.

## Scene Edit Detection

Right-click a clip > **Scene Edit Detection**: AI finds the cuts in a flattened edit and adds cuts and/or subclips and markers at each one.

## Auto Reframe

**Sequence > Auto Reframe Sequence** makes a copy of the sequence at a new aspect ratio (9:16, 1:1, 4:5…), with AI-tracked Motion keyframes per clip that keep the subject in frame. It can also be applied as an effect to a single clip. Motion presets: Slower, Default, Faster.

---

## Playback and rendering

- **Space:** play or stop. **J / K / L:** shuttle backward / stop / forward. Press J or L again for 2×, 4× or 8×. **Shift+J / Shift+L** for slow motion. **K+J** or **K+L** steps one frame. Holding K and dragging scrubs.
- **← / →:** step one frame. **Shift+← / →:** five frames. **Home / End:** start or end. **Shift+I / Shift+O:** go to In or Out.
- **Play In to Out** (Ctrl+Shift+Space), **Play Around** (Shift+K, preroll/postroll), **Loop** (button toggle).
- **Playback resolution** (Full, 1/2, 1/4…) and **paused resolution**, **High Quality Playback**, a **dropped-frame** indicator.
- **Render bar** colours under the ruler: red = render needed, yellow = may play in real time, green = rendered preview files exist.
- **Sequence menu:** **Render Effects In to Out** (Enter), **Render In to Out**, **Render Selection**, **Render Audio**, **Delete Render Files**, **Delete Render Files In to Out**. **Render and Replace** (Clip menu) flattens a clip to a new media file, and **Restore Unrendered** undoes that.
- **Proxies:** toggle with the Toggle Proxies button to play lightweight versions.

## Undo and history

Every edit is undoable (Ctrl+Z / Ctrl+Shift+Z). The default is 32 history states, configurable. The **History** panel lists them by name, like "Ripple Delete", "Lift" or "Overwrite", and clicking one returns the project to that point.
