# 2. Panels

Every panel can be opened from the **Window** menu. Each one is described below by what it shows, the controls it has, and what goes in its panel menu. The **Ours** lines say where our current editor stands. [07-gap-analysis-and-plan.md](07-gap-analysis-and-plan.md) has the full comparison.

---

## Project panel (Shift+1)

The project's contents: imported media, sequences, bins (folders), graphics, adjustment layers and other generated items. Double-clicking a bin can open it in its own tab or panel, and each open bin behaves like a small Project panel.

**Top:** the project name, a **search field** (filters to matching items and reveals matches inside closed bins), and a filter-bin button that saves the search as a **search bin**.

**Views:**

- **List View** (Ctrl+Page Up): rows with columns. Name, Label, Frame Rate, Media Start, Media End, Media Duration, Video In/Out, Video Duration, Audio In/Out, Audio Info, Video Info, Video Usage, Audio Usage, Tape Name, Description, Comment, Log Note, Capture Settings, Status, Scene, Shot, Client, Good, Offline Properties, File Path, Media Type, Proxy, Captions. Columns can be shown or hidden (panel menu > **Metadata Display**), dragged to reorder, resized and clicked to sort. Bins expand with disclosure triangles. An optional **Preview Area** at the top shows a thumbnail and details of the selected item.
- **Icon View** (Ctrl+Page Down): a thumbnail grid. **Hover scrub** (Shift+H toggles it) plays through the clip as the pointer moves across its thumbnail, left edge = start and right edge = end. Clicking a thumbnail shows a mini scrub bar where you can set In and Out directly. The **Sort Icons** menu sorts by name, label, type, duration and so on, or by user order (storyboard order).
- **Freeform View**: thumbnails placed freely, like a corkboard or storyboard. You can resize thumbnails per item, stack them, align to a grid, and save named layouts.
- **Toggle view:** Shift+\ . **Thumbnail size:** Shift+[ and Shift+], or the **zoom slider**.

**Bottom bar,** left to right: Project writable / read-only lock · List · Icon · Freeform · zoom slider · Sort Icons (icon view only) · **Automate to Sequence** · **Find** · **New Bin** · **New Item** · **Clear** (delete).

**New Item** menu: Sequence…, Shared project…, Offline File…, **Adjustment Layer…**, **Bars and Tone…**, **Black Video…**, **Color Matte…**, **HD Bars and Tone…**, **Universal Counting Leader…**, **Transparent Video…**. Each makes a synthetic clip that matches the sequence size.

**Automate to Sequence:** drops the selected items into the active sequence, either in selection order or in sort order. Options: placement (sequentially, or at unnumbered markers), insert vs overwrite, clip overlap (with the default transitions applied, in frames), still clip duration, and whether to ignore audio or video.

**Labels:** colour swatches applied to items (Edit > Label). The colour appears in the Project list and on clips in the Timeline. **Select Label Group** selects every item with that label.

**Right-click on an item:** Cut, Copy, Paste, Clear, Duplicate, Rename, **New Sequence From Clip**, Replace Footage, **Link Media**, Make Offline, Edit Offline, Proxy (Create, Attach, Reconnect Full Resolution), **Speed/Duration**, Audio Gain, Disable Masterclip Effects, Label, **Make Subclip**, Edit Subclip, Open in Source Monitor, Open in Timeline, Set Poster Frame, Clear Poster Frame, Edit Original, Edit in Adobe Audition / Photoshop, Export Media, Align to Grid, Reveal in Explorer / Finder, Properties, **Modify** (Audio Channels, Interpret Footage, Timecode), Merge Clips, Create Multi-Camera Source Sequence.

**Keys while the panel has focus:** arrows move the selection, Shift+arrows extend it, Home, End, Page Up, Page Down, Tab / Shift+Tab next/previous field, Enter / Shift+Enter next/previous row, Ctrl+B new bin, Backspace delete, Ctrl+Delete delete with options, Shift+O open in Source Monitor, = and - zoom.

**Ours:** the Media tab is a flat list with upload, thumbnails and delete. It has no bins, views, columns, labels, New Item, or Automate to Sequence.

---

## Media Browser (Shift+8)

A file browser inside the app. The left column has favourites, local drives and network drives, and on the right is the contents with thumbnails or a list. It understands camera card folder structures and shows spanned clips as single clips. Preview by hover scrub or by opening an item in the Source Monitor (Shift+O). Import by dragging into the Project panel or Timeline, or with right-click > Import. Ingest options (copy, transcode, make proxies) apply here.

**Ours:** none. Upload covers importing. The browser's local file API can't browse drives, but the server could.

---

## Source Monitor (Shift+2)

This is where you view one source clip and prepare it before it goes into a sequence: mark In and Out, choose whether its video, its audio, or both get used, add clip markers, then insert or overwrite into the timeline.

**Image area:** the frame. Its right-click menu holds display options.

**Under the image:**

- **Current time** (bottom-left): click it to type a timecode, or drag over it to scrub. Ctrl-click toggles between timecode and frame count.
- **Zoom level** menu: Fit, 10–400 %. In the Source Monitor the percentage is relative to the media's own size.
- **Playback resolution** menu: Full, 1/2, 1/4, 1/8, 1/16 (what's offered depends on frame size). A separate **Paused Resolution** sits in the Settings menu.
- **Settings** (spanner): display mode (Composite Video, Alpha, All Scopes, Vectorscope, YC Waveform, RGB Parade, Vect/YC Wave/YCbCr Parade…), Playback Resolution, Paused Resolution, High Quality Playback, Time Ruler Numbers, **Safe Margins**, **Transparency Grid**, **Show Audio Waveform**, Show Markers, Show Dropped Frame Indicator, Overlays and Overlay Settings, Guides and Rulers, Loop, Snap in Program/Source, Multi-Camera (Program only), VR Video.
- **In/Out duration** (bottom-right): the length of the marked range.
- **Drag Video Only** and **Drag Audio Only** icons: drag from one to put only the video, or only the audio, into a sequence.
- **Mini time ruler** with In/Out marks and markers, a **zoom scroll bar** above it (drag its ends to zoom, drag its middle to scroll), and the playhead.

**Default button bar:** Add Marker (M) · Mark In (I) · Mark Out (O) · Go to In (Shift+I) · Step Back 1 Frame (←) · Play-Stop (Space) · Step Forward 1 Frame (→) · Go to Out (Shift+O) · **Insert (,)** · **Overwrite (.)** · Export Frame (Ctrl+Shift+E) · **Button Editor (+)**.

**Button Editor:** a palette of every available button that you drag onto the bar. It allows up to two rows plus spacers, and you drag a button off to remove it. Extra buttons include Clear In, Clear Out, Go to Previous/Next Marker, Play In to Out, Loop, Safe Margins, Play Around, Toggle Proxies, Toggle Multi-Camera View, Show Captions, Toggle VR Video, Reset Layout and more. The panel menu has **Show Transport Controls** to hide the whole bar.

**Source menu** (the panel tab is a dropdown): recently opened clips. Switch between them, close one, or close all.

**Source audio:** an audio-only clip shows its waveform in the Source Monitor, and since 26.x a video clip can show its waveform under the picture too.

**Ours:** none. We have a single Preview only. A Source Monitor is a must for the three-point workflow.

---

## Program Monitor (Shift+4)

Plays the **active sequence** (the Timeline's front tab) and shows the frame at the sequence playhead. You set sequence In and Out here too.

The parts are the same as the Source Monitor: time display, zoom, playback resolution, Settings, duration, mini ruler, button editor. The default buttons swap Insert/Overwrite for **Lift (;)** and **Extract (')**, and add **Comparison View**.

Program-only features:

- **Direct manipulation:** select a clip, then **double-click the image** (or select **Motion** in Effect Controls) to show its bounding box with handles. Drag to change Position, drag a handle to change Scale, drag just outside a corner to Rotate. You can also move the Anchor Point. With a graphic selected, its text and shape layers can be edited in place. Arrow keys with Ctrl nudge the selected object 1 px, or 10 px with Shift.
- **Guides and rulers:** Ctrl+R shows rulers. Drag guides out of the rulers. Ctrl+; shows or hides guides, Ctrl+Shift+; turns snapping in the monitor on or off, Ctrl+Alt+Shift+R locks guides. Guide templates can be saved, exported and imported.
- **Safe margins:** action-safe and title-safe boxes, with custom percentages in Overlay Settings.
- **Comparison View:** split or side-by-side display. **Shot comparison** shows a reference frame from elsewhere in the sequence next to the current frame. **Frame comparison** shows the same frame before and after its effects. Layouts are side-by-side, horizontal split and vertical split, with a draggable split line and a Swap Sides button.
- **Trim mode** display: see [03-tools-and-editing.md](03-tools-and-editing.md#trim-mode). Trimming in the Timeline also turns the monitor into a two-up (trim) or four-up (slip/slide) view.
- **Multi-Camera view:** a grid of camera angles on the left, with the live program on the right.
- **Dropped-frame indicator:** a light that turns yellow when playback drops frames.
- **Drag-to-edit overlay:** dragging a clip from the Project panel onto the Program Monitor shows Insert / Overwrite / Overlay / Replace drop zones, and Ctrl toggles insert.

**Ours:** the Preview plays the composition with draggable boxes for overlays and markers. It has no Lift/Extract buttons, zoom, resolution menu, safe margins, guides, comparison view, or trim display.

---

## Timeline panel (Shift+3)

Shows sequences. Each open sequence is a **tab**, and a tab can carry the sequence's label colour. The panel is where nearly all editing happens.

**Top-left cluster:**

- **Playhead position** (large timecode): type to jump, drag to scrub.
- Tool-like toggles: **Insert and overwrite sequences as nests or individual clips** · **Snap in Timeline (S)** · **Linked Selection** (selecting a linked clip selects its partner) · **Add Marker (M)** · **Timeline Display Settings** (spanner) · **Caption track options**.

**Time ruler:** timecode ticks, the playhead head, the shaded In/Out range, sequence markers above the ruler, the **work area bar** (optional), and the **render bar** below the ruler (red, yellow or green). Dragging in the ruler scrubs. Double-clicking an In or Out mark selects that range.

**Track headers** (left of each track). **Video tracks** V1…Vn are stacked upwards from the middle. **Audio tracks** A1…An are stacked downwards. A **Mix** (master) track can be shown at the bottom. Each header contains:

- **Source patching** indicator (leftmost column, like `V1`/`A1` against the far left). It shows where the clip in the Source Monitor will land when you insert or overwrite. Drag it to another track to repatch. Click it to turn that source channel off (video only, audio only, both).
- **Track targeting** (the track name button, `V1`, `A1`): it's highlighted when targeted. Targeted tracks receive pastes, are where Up/Down arrows look for edit points, and are where Add Edit cuts, unless clips are selected.
- **Toggle Sync Lock**: tracks with sync lock on shift with insert, extract and ripple edits so they stay in sync. It's on by default.
- **Toggle Track Lock**: the track can't be edited, and a diagonal hatch is drawn over it.
- Video only: **Toggle Track Output** (the eye). It hides the track from the Program Monitor and export.
- Audio only: **Mute (M)**, **Solo (S)**, **Voice-over record** (microphone), a **track volume** control (in expanded headers), and **Show keyframes** (clip keyframes, track volume or track panner).
- **Track name**: double-click to rename. Expanding a track shows more controls.
- **Track height**: double-click empty header space to expand or collapse, or drag the boundary. Ctrl+= / Ctrl+- grow or shrink video tracks, Alt+= / Alt+- grow or shrink audio tracks. Heights can be saved as presets.
- Headers can be customised: Timeline Display Settings > **Customize Video Header / Customize Audio Header** opens a button editor (track meter, keyframe navigation, track volume, voice-over record and so on).

**Clips:**

- Video clips show their name, an optional **thumbnail** (head only, head and tail, or continuous), an **fx badge** (grey with no effects, yellow when effects are applied, purple for source-clip effects, red underline for unrendered), and the opacity **rubber band** with keyframes when keyframes are shown.
- Audio clips show a **waveform** (rectified by default, logarithmic scaling) and the volume rubber band.
- **Label colour** fills the clip.
- **Through edits** (a cut with continuous frames either side) can be marked with small triangles, and deleting the edit rejoins the clip.
- **Duplicate frame markers**: coloured stripes where the same source frames are used more than once.
- **Linked clips** are underlined, and the name shows `[V]`/`[A]`. Out-of-sync links show a red badge with the offset.
- **Disabled** clips are dimmed. **Offline** clips are red.
- **Transitions** sit across cuts (or at a clip end) as a small labelled bar. Drag its edges to change duration and drag it to realign.

**Timeline Display Settings menu** (spanner): Show Video Thumbnails · Show Video Keyframes · Show Video Names · Show Audio Waveform · Show Audio Keyframes · Show Audio Names · Show Duplicate Frame Markers · Show Through Edits · Show FX Badges · Show Clip Markers · Show Source Clip Effects · Customize Video Header… · Customize Audio Header… · Minimize All Tracks · Expand All Tracks · Save Preset… · Manage Presets…

**Panel menu:** Work Area Bar · Show Audio Time Units · Audio Waveforms Use Label Color · Rectified Audio Waveforms · Logarithmic Waveform Scaling · Time Ruler Numbers · Start Time… · Thumbnails (head / head and tail / continuous) · Multi-Camera Audio Follows Video · Multi-Camera Selection Top Down · Show Track Meters.

**Navigation:** the zoom scroll bar at the bottom (drag its ends), = and - to zoom, \ to fit the whole sequence, Alt+scroll to zoom, scroll to move vertically, Shift+scroll (or the scroll bar) to move horizontally, Page Up / Page Down for the previous or next screen, Home and End.

**Selecting:** click selects a clip (with its linked partner while Linked Selection is on), Alt-click selects only one side of a link, Shift-click adds to the selection, drag a marquee from empty space, Ctrl-click an edit point to select it for trimming, D selects the clip under the playhead on targeted tracks. Select All is Ctrl+A.

**Ours:** a react-timeline-editor view with rows made up from the EDD by kind (Video, In–Out, Markers, Voice, Camera, Overlay n, On UI n, Moods, Sound). It has razor, groups, disable, ripple, lane mute, markers and In/Out. It doesn't have real tracks, patching, targeting, sync/track lock, track heights, thumbnails, keyframe rubber bands, transitions at cuts, linked A/V, or edge trims of the ripple/roll kind.

---

## Tools panel

A thin strip, usually vertical. Some buttons hide related tools behind a small triangle: click and hold to pick one. Premiere 26+ groups them as **Selection (V)** · **Track Select Forward (A) / Track Select Backward (Shift+A)** · **Ripple Edit (B) / Rolling Edit (N) / Rate Stretch (R)** · **Razor (C)** · **Slip (Y) / Slide (U)** · **Pen (P) / Rectangle / Ellipse / Polygon** (the shape tool) · **Hand (H) / Zoom (Z)** · **Type (T) / Vertical Type** · **Generative Extend**. Hover a tool for its name and key. See [03-tools-and-editing.md](03-tools-and-editing.md#tools).

**Ours:** no Tools panel. Keys V, C and A exist.

---

## Effects panel (Shift+7)

A library of everything you can apply. Top-level folders: **Presets**, **Lumetri Presets**, **Audio Effects**, **Audio Transitions**, **Video Effects**, **Video Transitions**, plus **Legacy**. Inside each folder are category bins, which 26.0 reorganised by task: Blur & Sharpen, Channel, Color Correction, Distort, Generate, Image Control, Immersive Video, Keying, Noise & Grain, Perspective, Stylize, Time, Transform, Transition, Utility, Video.

**Top:** a search field ("contains") plus three filter toggles: **Accelerated** (GPU), **32-bit color**, **YUV**. Badges on each row say which of those apply to an effect.

**Custom bins:** New Custom Bin (Ctrl+/) makes a favourites folder. Drag effects into it (that copies them), rename it, delete it with Backspace.

**27.0:** every video effect and transition has a thumbnail and a preview video, search is smarter, and **Preview from source** shows the effect on your own footage before you apply it.

**Apply:** drag onto a clip (or onto several selected clips), or double-click with clips selected. Transitions are dragged onto a cut, or onto a clip end for a single-sided transition. Right-click a transition and choose Set Selected as Default Transition.

**Ours:** the left sidebar has Effects / Transitions / Captions / SFX / Elements tabs, but they're our own components dropped as layers. The Effects panel structure, search filters, presets and custom bins are missing.

---

## Effect Controls (Shift+5)

The full effect stack of **one selected clip**, with a mini timeline for keyframes.

- **Header:** sequence name › clip name. **Show/Hide Timeline View** toggles the keyframe area, and **Pin to Clip** limits the mini timeline to the clip's own span.
- **Video section:** the fixed effects, always present, are **Motion** (Position, Scale, Scale Width, Uniform Scale, Rotation, Anchor Point, Anti-flicker Filter), **Opacity** (mask tools: ellipse, rectangle, pen; Opacity %; **Blend Mode**) and **Time Remapping** (Speed). After them come the effects you've added, in the order they render. Drag an effect to reorder it.
- **Audio section:** fixed effects **Volume** (Bypass, Level), **Channel Volume** (Left, Right), **Panner** (Balance), then any added audio effects.
- **Each effect row:** an **fx** toggle (bypass), a disclosure triangle, the name, a **Reset** button, a menu (Rename, Copy, Paste, Save Preset, Delete).
- **Each property row:** the **stopwatch** (Toggle Animation: turning it on starts keyframing and puts a keyframe at the playhead, turning it off deletes every keyframe), the value (scrubbable number, slider, colour, point or menu), **Previous keyframe / Add-Remove keyframe / Next keyframe**, and a **Reset Parameter** arrow.
- **Mini timeline** (right side): its own ruler and playhead, keyframes drawn as diamonds (or other shapes per interpolation), the clip's In/Out, and transitions shown as bars. Expand a property to see its **Value graph** and **Velocity graph**, with Bezier handles.
- **Bottom:** current time, Filter Properties (show only keyframed or changed properties), **Play only audio for this clip** and **Toggle looping audio playback**.
- **Keys:** Backspace removes the selected effect, Ctrl+L loops audio-only playback.
- Selecting a **transition** in the Timeline shows its settings here (duration, alignment, start/end, reverse, border, A/B preview).

**Ours:** the Inspector has props and a single "motion" span (dx, dy, scale, rotate, opacity, ease). It has no effect stack, per-property keyframes, mini timeline or graphs.

---

## Properties panel

A context-sensitive panel, newer than Effect Controls and simpler. In 27.0 it is the main place to adjust things. What it shows depends on the selection:

- **Video clip:** tabs including **Effects**. Video effects appear as **cards**: Opacity + Blend Mode, Motion (Position, Scale, Uniform Scale, Rotation, Anchor Point, Anti-flicker, Crop Left/Top/Right/Bottom), then any added effects, including **Lumetri Color** and the global color, contrast and texture sliders. Each property has a keyframe toggle. Cards can be switched on and off, reset, and dragged to reorder.
- **Audio clip:** audio type tagging (Dialogue / Music / SFX / Ambience) with the Essential Sound controls, plus cards for Volume (Mute, Level), Channel Volume (Bypass, L, R), Panner (Balance).
- **Masks:** cards per mask, e.g. Object Mask with tracker controls, Sharpness, Feather, Opacity, Expansion, Blend Mode and Inverted. A mask can be assigned to Opacity, Blur, or any effect, and is then nested inside that effect's card.
- **Graphic / text layer:** Align and Transform (position, anchor, scale, rotation, opacity), **Text** (font, style, size, tracking, kerning, leading, alignment, all caps, faux bold/italic), **Appearance** (Fill, Stroke ×n, Background, Shadow ×n, Mask with text), **Styles** (track and linked styles), **Responsive Design** (pin to parent, preserve intro/outro).
- **Nothing selected:** sequence or project settings shortcuts.

**Ours:** the Inspector covers part of this. It should become our Properties panel.

---

## Essential Graphics / Graphics Templates

Formerly one panel with **Browse** and **Edit** tabs. Edit has moved into Properties. **Graphics Templates** (Browse) lists installed Motion Graphics templates (.mogrt) with previews, local and Adobe Stock, sortable and searchable. Drag one into the timeline to make a graphic clip. Its exposed controls then show in Properties.

**Ours:** the Elements designer and its 19 presets are our version of this. It belongs here as a "Graphics Templates"-style browser.

---

## Text panel

Three tabs:

- **Transcript:** a speech-to-text transcript of the sequence (or of a source clip, which opens alongside the Source Monitor). Words are linked to time: click a word to move the playhead there, and the word under the playhead is highlighted. Speakers are labelled and editable. Find and replace. Pause and filler-word ("um", "uh") detection with bulk delete. **Text-based editing:** deleting text ripple-deletes that stretch of the sequence. Select text in a source transcript and press Insert or Overwrite to edit it in. **Paper Edit** (26.5) builds a sequence from selected lines. Generate captions from here.
- **Captions:** every caption segment as an editable list with in/out times. Add, split or merge segments, and set the speaker.
- **Graphics:** every text layer in the sequence's graphics, for find/replace and spell-check.

**Ours:** captions exist as a component. There's no transcript panel or text-based editing, though the sidecar's transcripts could feed it.

---

## Essential Sound

Tag clips by type (**Dialogue**, **Music**, **SFX**, **Ambience**), and each type shows its own task-based controls:

- **Dialogue:** Loudness (Auto-Match), **Repair** (Reduce Noise, Reduce Rumble, DeHum 50/60 Hz, DeEss, Reduce Reverb; each 0–10), **Clarity** (Dynamics from natural to focused, EQ preset + amount, Enhance Speech, Vocal Enhancer high/low tone), **Creative** (Reverb preset + amount), Clip Volume (level, mute).
- **Music:** Loudness, **Duration** (Remix to fit a length), **Ducking** (Duck against: dialogue / music / SFX / ambience / untagged; Sensitivity; Duck Amount; Fade Duration; Fade Position; Auto-update keyframes, or Generate Keyframes), Clip Volume.
- **SFX:** Loudness, Creative reverb, **Pan**, Clip Volume.
- **Ambience:** Loudness, Creative reverb, Stereo Width, Ducking, Clip Volume.
- Presets per type can be saved. In 27.0 most of this also shows inside Properties for audio clips.

**Ours:** we normalise to -14 LUFS at render and have voice/sfx/music fields. There's no per-clip tagging UI, repair or ducking UI.

---

## Audio Track Mixer (Shift+6)

A mixing desk with one **channel strip** per audio track, plus submixes and the **Mix** (master). Each strip, top to bottom:

- **Automation mode** menu: **Off** (ignore keyframes), **Read** (play keyframes back), **Latch**, **Touch** and **Write** (record fader and pan moves as track keyframes; Touch springs back when you let go, Latch holds the last value, Write overwrites from playback start).
- **Effects** slots (five inserts) and **Sends** slots (five, to submixes, pre or post fader).
- **Pan / Balance** knob.
- **Mute (M)**, **Solo (S)**, **Enable Track for Recording** (R).
- **Volume fader** with a dB scale and a **peak meter** beside it.
- **Output** assignment (Mix or a submix), and the track name.
- Transport at the bottom (play, loop, record), plus **Meter Input(s) Only**.

**Panel menu:** Show/Hide Tracks (Ctrl+Alt+T), Show Audio Time Units, Loop (Ctrl+L), Meter Input(s) Only (Ctrl+Shift+I), Switch to Touch after Write, Automatch time.

---

## Audio Clip Mixer (Shift+9)

The same idea per **clip** rather than per track. Each strip shows the clip under the playhead on that track, with a fader (clip volume), pan, mute and solo. The **Write Keyframes** button records clip-volume keyframes while you play and move the fader.

## Audio Meters

A vertical stereo (or multichannel) peak meter for the sequence output, scaled 0 down to -60 dB, with peak hold and solo buttons per channel. The panel menu sets the scale and range, Dynamic or Static Peaks, and Show Valleys.

**Ours:** none of the three mixer/meter panels exist.

---

## Color: Lumetri Scopes, Color Management, Color Mode panels

- **Lumetri Scopes:** Vectorscope YUV (or HLS), Histogram, Parade (RGB / YUV / RGB-White / YUV-White), Waveform (RGB / Luma / YC / YC no chroma). Right-click picks a scope or a preset ("All Scopes RGB" etc.). Bottom-right sets the scale (8-bit, 10-bit, float, HDR) and Clamp Signal. Brightness is adjustable.
- **Lumetri Color panel: retired in 27.0.** The Lumetri Color *effect* remains and is edited in Properties. Its sections are covered in [04](04-effects-color-audio-graphics.md#color).
- **Color Management panel (27.0):** per-sequence choice of the Rec. 709 pipeline or the Wide-Gamut pipeline, plus tone mapping and how log/raw media is transformed.
- **Color Mode panels**, shown only in Color Mode: **Clip Grid** (all clips in the sequence as thumbnails; filter, sort, multi-select, groups, copy/paste grades), **Color Controls** (operations row + controls), **Color Monitor** (sequence or clip playback, Solo mode, Comparison View, scopes in HUDs). See [04](04-effects-color-audio-graphics.md#color-mode-premiere-270).

---

## History

A list of every undoable action in this session, oldest at the top. Click a step to go back to that state. The steps after it grey out, and the next new action discards them. Left and Right step back and forward through the list while the panel has focus, and Backspace deletes a step. The panel menu has Clear History and Settings (the number of states, default 32).

**Ours:** undo/redo exist server-side with no list view.

## Info

Details of the selection: type, name, video (frame rate, frame size, pixel aspect), audio (sample rate, bit depth, channels), In, Out, Duration. It also lists the timecode of the sequence and of the clip under the playhead on every track, stacked in track order.

## Markers panel

Every marker in the active sequence or open clip as a list: colour, name, In/Out, duration, comment. You can filter by colour and search. Click a marker to jump to it. Double-click to open **Marker** settings: name, duration, comments, colour, and type (Comment, Chapter, Segmentation, Web Link with URL/frame target, Flash Cue).

## Metadata

The XMP and clip metadata of the selected item, in sections (Clip, File, Dublin Core, Dynamic Media and so on). Fields are editable, searchable, and can be shown or hidden as sets.

## Events

Warnings, errors and information messages from the app, plugins and media. Each has details and can be cleared.

## Timecode panel

A large, configurable timecode display (sequence time, source time, duration, In/Out) for reading from across a room.

## Reference Monitor

A second program-style monitor that can be **ganged** to the Program Monitor (it follows the playhead). It's usually set to a scope while grading.

## Progress

Background jobs (render, export, analysis) with progress bars.

## Libraries

Creative Cloud Libraries: shared colours, looks, graphics, templates and audio. Out of scope for us beyond our own element library.

## Search panel (media intelligence)

A natural-language search across the project's media ("person on a phone near a window"), using on-device visual and audio analysis. It also searches markers by name, comment or colour. **Find similar visuals** starts from a selected frame.

## Sequence Index (26.5)

The active sequence as a searchable spreadsheet: one row per clip (track, name, in, out, duration, source in/out, label, effects…). Click a row to jump to that clip.

## AI Assistant (27.0)

A chat panel that understands the open project and carries out complex or repetitive tasks. You can add references (clips, bins, sequences) to a prompt and extend it with "skills". **Ours:** our Assistant is the same idea. It keeps its place as a panel.

## Learn, Frame.io, Production, Capture, Workspaces

- **Learn:** in-app interactive tutorials.
- **Frame.io:** review links and comments (comments import as markers).
- **Production:** shared multi-project productions.
- **Capture:** tape capture, now legacy.
- **Workspaces:** the list, also reachable from the header.

These are out of scope for us, apart from possibly an exported review link later.
