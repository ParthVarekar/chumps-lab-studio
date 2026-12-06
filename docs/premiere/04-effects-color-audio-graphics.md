# 4. Effects, keyframes, transitions, color, audio, graphics, captions

## Effects

### How effects are organised on a clip

Every clip has a **stack** that renders top to bottom:

1. **Source clip effects** (on the master clip, applied wherever it's used; shown with a purple fx badge).
2. The clip's **added effects**, in the order you drag them.
3. **Fixed (intrinsic) effects**, which every clip has and which can't be removed: **Motion** (Position, Scale, Scale Width / Uniform Scale, Rotation, Anchor Point, Anti-flicker Filter; Crop since the Properties panel), **Opacity** (masks, Opacity %, Blend Mode) and **Time Remapping** (Speed). For audio: **Volume** (Bypass, Level in dB), **Channel Volume** (per channel) and **Panner** (Balance).

Motion and Opacity are applied **after** the added effects by default. To scale before a blur, for example, you add the **Transform** effect, which is positioned in the stack like any other effect.

### Applying, copying and presets

- Drag from the Effects panel onto a clip or a multi-clip selection, or double-click an effect with clips selected. Drop onto an **adjustment layer** (New Item > Adjustment Layer, placed on a higher track) to affect everything below it for its duration.
- **Copy / Paste** a clip, then **Paste Attributes** (Ctrl+Alt+V) onto others, choosing which effects to paste and whether to scale keyframe timing. **Remove Attributes** deletes selected effects from many clips at once.
- **Effect presets:** right-click effects in Effect Controls > **Save Preset**. Choose how keyframes behave: **Scale** (stretch to the clip length), **Anchor to In Point**, or **Anchor to Out Point**. Presets appear under Effects > Presets and are applied like effects.
- Each effect has an **fx** toggle (bypass) and Reset. The clip's **fx badge** turns yellow when it has non-default effects. Right-click the badge to choose which property the rubber band shows.
- The **Global FX Mute** button (Program Monitor button editor) bypasses every effect for playback.

### Effect categories (current Premiere)

From the 26.0 reorganisation (about 90 modern effects and transitions came from Film Impact, and the old ones moved to **Legacy**):

- **Blur & Sharpen:** Gaussian Blur, Directional Blur, Camera Blur, Channel Blur, Radial Blur, Zoom Blur, Unsharp Mask, Sharpen, Reduce Interlace Flicker.
- **Channel:** Invert (now under Image Control), Set Matte, Calculations, Blend, Compound Arithmetic, Solid Composite.
- **Color Correction:** **Lumetri Color**, Brightness & Contrast, Change Color, Change to Color, Color Balance, Tint, Leave Color, ASC CDL, Video Limiter, Three-way Color (legacy).
- **Distort:** Transform, Offset, Corner Pin, Lens Distortion, Magnify, Mirror, Spherize, Twirl, Turbulent Displace, Wave Warp, Warp Stabilizer, Rolling Shutter Repair, Bend.
- **Generate:** Gradient (formerly 4-Color/Ramp), Lens Flare, Lightning, Cell Pattern, Checkerboard, Circle, Grid, Ellipse.
- **Image Control:** Black & White, Color Pass, Color Replace, Gamma Correction, Invert.
- **Immersive Video:** the VR effects.
- **Keying:** **Ultra Key** (chroma key with matte generation and cleanup), Track Matte Key, Luma Key, Alpha Adjust, Remove Matte, Image Matte Key.
- **Noise & Grain:** Noise, Median, Dust & Scratches.
- **Perspective:** Basic 3D, Drop Shadow, Bevel Alpha, Bevel Edges, Bevel & Emboss.
- **Stylize:** Mosaic, Posterize, Find Edges, Emboss, Glow, Roughen Edges, Strobe Light, Replicate, Color Emboss, Brush Strokes, Texture.
- **Time:** Echo, Posterize Time.
- **Transform:** Crop, Horizontal / Vertical Flip, Auto Reframe, Edge Feather, Offset.
- **Transition (as effects):** Block Dissolve, Gradient Wipe, Linear Wipe, Radial Wipe, Venetian Blinds.
- **Utility:** Cineon Converter, Timecode, Clip Name, SDR Conform.
- **Video:** Simple Text, Clip Name, Timecode overlays.

27.0 adds **Bevel Alpha, Bevel & Emboss, Posterize, Radial Blur, Zoom Blur** and others. 26.5 added **Lens Flare**, a rebuilt **Twirl**, **Mosaic** softness, **Magnify**, **Channel Blur**, **Gradient**, **Noise**, and the **Shape Dissolve** and **3D Spinback** / **Slide** transitions. (Exact contents vary by version. Treat this list as the menu to clone, then pick what we can render.)

### Keyframes

- Turn on a property's **stopwatch** (Toggle Animation) in Effect Controls or Properties. That creates a keyframe at the playhead, and any change at another time creates another one. Turning the stopwatch off deletes all of that property's keyframes (after a warning).
- **Add/Remove Keyframe** (diamond button) and **Go to Previous / Next Keyframe** arrows sit beside each property. Keyframes show in the Effect Controls mini timeline, and on clips in the Timeline as dots on the rubber band.
- Select several keyframes with Shift-click or a marquee. Move them by dragging, copy and paste them (they paste at the playhead), delete with Backspace. **Snap** keyframes by Shift-dragging.
- **Interpolation** (right-click a keyframe):
  - **Temporal** (how the value changes over time): **Linear**, **Bezier** (manual handles), **Auto Bezier** (smooth, automatic), **Continuous Bezier** (smooth, manual, with handles kept aligned), **Hold** (jump; a flat graph until the next keyframe), **Ease In**, **Ease Out**.
  - **Spatial** (the path shape, for Position and Anchor Point): Linear, Bezier, Auto Bezier, Continuous Bezier. The motion path is drawn in the Program Monitor with draggable handles.
- **Graphs:** expand a property to see its **Value graph** and **Velocity graph**. Drag Bezier handles to accelerate into or out of keyframes. Ctrl-drag a handle to break the in/out symmetry. Dragging handles wider increases **influence**.
- **Timeline keyframes:** expand a track and show keyframes (the Timeline Display Settings switch). The rubber band shows one property at a time, chosen from the fx badge menu. The Pen tool or Ctrl-click adds a point, and you drag points or segments. Values with x/y (Position) can't be set from the Timeline.

### Masks

- On **Opacity** and on most effects there's **Create ellipse mask**, **Create 4-point polygon mask** and **Free draw bezier** (pen). Each mask has: Mask Path (keyframeable, with **tracking**: track forward/backward one frame or continuously, using Location, Location & Scale, or Location, Scale & Rotation), **Mask Feather**, **Mask Opacity**, **Mask Expansion**, **Inverted**, and a mode (Add, Subtract, Intersect, Difference, None) for combining masks.
- **26.x redesign:** Rectangle, Ellipse and Pen mask tools with rounded corners, constrained lines and numeric editing. **Object Mask** is AI selection of a person or object with one click, then tracking, with Sharp / Smooth edge modes and a smoothness control. **HSL / Luminance masks** (27.0) isolate by colour. Masks live as cards in the Properties panel and can be assigned to Opacity, Blur or any effect.

### Blend modes and compositing

**Opacity > Blend Mode:** Normal, Dissolve; Darken, Multiply, Color Burn, Linear Burn, Darker Color; Lighten, Screen, Color Dodge, Linear Dodge (Add), Lighter Color; Overlay, Soft Light, Hard Light, Vivid Light, Linear Light, Pin Light, Hard Mix; Difference, Exclusion, Subtract, Divide; Hue, Saturation, Color, Luminosity. Video tracks composite **bottom-up**, V1 at the bottom. Track Matte Key uses another track as a matte.

---

## Transitions

- **Video transitions** in current Premiere:
  - **Dissolve:** Additive Dissolve, **Cross Dissolve** (the default, now a modern Film Impact version), **Dip to Black**, **Dip to White**, Film Dissolve, **Morph Cut** (smooths jump cuts in talking heads), Non-Additive Dissolve, plus **Shape Dissolve** (26.5).
  - **Iris:** Box, Cross, Diamond, Round.
  - **Page Peel:** Page Peel, Page Turn.
  - **Slide:** Band Slide, Center Split, **Push**, Slide, Split, **Whip**, 3D Spinback / Slide (26.5).
  - **Wipe:** Band, Barn Doors, Checker, CheckerBoard, Clock, Inset, Paint Splatter, Pinwheel, Radial, Random Blocks, Random Wipe, Spiral Boxes, Venetian Blinds, Wedge, Wipe, Zig-Zag Blocks.
  - **Zoom:** Cross Zoom.
  - **Immersive Video:** the VR set.
- **Audio transitions (Crossfade):** **Constant Power** (the default, sounds even), **Constant Gain** (linear), **Exponential Fade**.
- **Applying:** drag onto a cut (centred on the cut, or starting/ending at it, depending on where you drop), or onto a clip's head or tail for a **single-sided** fade (from or to black or silence). **Ctrl+D** applies the default video transition and **Ctrl+Shift+D** the default audio transition at the cut nearest the playhead on targeted tracks. **Shift+D** applies the defaults to every selected clip's edits.
- **Handles:** a centred transition needs extra media beyond the cut on both clips. If there isn't enough, Premiere repeats frames (diagonal hatch on the transition) or, since 27.0, can **Generative-Extend** the missing frames.
- **Adjusting:** drag the transition's edges to change duration (default 1 s video / 1 s audio, set in Timeline preferences). Drag the centre to slide it. Ctrl-drag one side to make it asymmetric. Since 26.x, **on-clip transition handles** let you adjust directly on the clip. In **Effect Controls** with the transition selected: duration, **Alignment** (Center at Cut, Start at Cut, End at Cut, Custom Start), A/B thumbnails with Show Actual Sources, start/end %, direction, border width/colour, reverse, anti-aliasing, and the transition's own parameters.
- **Replace** by dropping another transition on top. **Copy/paste** transitions onto other cuts. **Set Selected as Default Transition** from the right-click menu.
- **Multi Transitions:** apply one transition across several audio and video edits at once.

---

## Color

### Lumetri Color (the effect)

Since 27.0 it's applied from the Effects panel and edited in **Properties**. A clip can carry several Lumetri instances (each one renameable, like grading layers). Sections:

1. **Basic Correction:** Input LUT, Auto (tone), **White Balance** (eyedropper, **Temperature**, **Tint**), **Tone** (**Exposure**, **Contrast**, **Highlights**, **Shadows**, **Whites**, **Blacks**), Reset, **Saturation**. Since 26.x there's also an HDR white/specular control and color-space-aware controls.
2. **Creative:** **Look** (a preset LUT browser with thumbnails) + **Intensity**, **Faded Film**, **Sharpen**, **Vibrance**, **Saturation**, **Shadow Tint** and **Highlight Tint** wheels, **Tint Balance**.
3. **Curves:** **RGB Curves** (master/luma + R, G, B; click to add a point, Alt-click to delete) and **Hue Saturation Curves**: Hue vs Sat, Hue vs Hue, Hue vs Luma, Luma vs Sat, Sat vs Sat, each with an eyedropper to place points.
4. **Color Wheels & Match:** **Shadows**, **Midtones**, **Highlights** wheels, each with a brightness slider. **Color Match** (needs Comparison View): AI matches the current shot to a reference by setting the wheels, with an option for face detection.
5. **HSL Secondary:** **Key** with H, S and L range sliders and eyedroppers (+ and −), a Color/Gray mask preview toggle, **Refine** (Denoise, Blur), **Correction** (a wheel or a three-way, Temperature, Tint, Contrast, Sharpen, Saturation).
6. **Vignette:** **Amount**, **Midpoint**, **Roundness**, **Feather**.

### Scopes (Lumetri Scopes panel)

- **Waveform:** RGB, Luma (IRE −20 to 120), YC, YC no chroma. **Parade:** RGB, YUV, RGB-White, YUV-White.
- **Vectorscope:** YUV with colour boxes and a skin-tone line, or HLS.
- **Histogram**, with readouts.
- Settings: scale 8-bit / 10-bit / float / HDR (0–10000 nits), Clamp Signal, brightness, and presets that show all scopes at once.

### Color Mode (Premiere 27.0)

Click **Color** in the header (next to Edit). Default layout: **Premiere header** · **Color Management** · **Color Controls** · **Clip Grid** · **Toolbar** · **Color Monitor**.

- **Clip Grid** (instead of the Timeline): every clip in the sequence as a thumbnail, in order. Filter and sort (graded or ungraded, groups…), multi-select, **copy/paste grades**, add to or remove from groups.
- **Operations**, the grade's layers or nodes, rendered left to right: **Clip operations** come first, then **Custom Group** operations (shared across clips you assign), then **Sequence** operations (a show look on every clip except excluded tracks, such as graphics). Operation types:
  - **Adjust** (corrective): Color & Contrast, Color Shift and Texture control groups, **Auto Color** (exposure + white balance), **Zones** (multi-point tonal-range curves over up to six auto-analysed ranges) and the **Contrast Kit** (S-curve).
  - **Style** (creative): mix-and-match **modules** like Midtones, Variable Vibrance, Film Color and Vignette, plus **Style presets**.
  - **LUT**.
- **Controls with HUDs:** click a control (or press its key) to latch it. The pointer then adjusts it without holding the button, arrow keys nudge it, and a click commits. Each control has a **heads-up display** over the monitor, which is a scope with indicators specific to that control.
- **Color Monitor:** Sequence or Clip playback, **Solo** (hide overlays and composited layers), **Comparison View** (split against selected clips), masks for isolated adjustments.
- **Edit mode** keeps global colour, contrast and texture sliders in Properties for quick fixes without entering Color Mode.
- **Color Management:** Rec. 709 or Wide-Gamut pipeline per sequence, automatic camera log/raw handling, tone mapping and inverse tone mapping for graphics.

---

## Audio

- **Audio Gain** (G): a clip-level gain applied *before* the volume effect. Options: Set Gain to, Adjust Gain by, Normalize Max Peak to, Normalize All Peaks to. Useful for matching levels across many clips at once.
- **Volume:** the clip's **Volume > Level** keyframes, which make up the yellow rubber band on audio clips. **Track volume** has its own keyframes (Show Track Keyframes in the track header). Fades are made by keyframing or by crossfade transitions.
- **Clip volume shortcuts:** ] and [ raise or lower the selected clips' volume by 1 dB, Shift+] / Shift+[ by 6 dB.
- **Audio Channels** (Shift+G): map a clip's source channels to the clip's audio tracks (for example split a dual-mono interview into two tracks).
- **Track types:** Mono, Stereo, 5.1, Adaptive (any channel count), plus **Submix** tracks and the **Mix** (master).
- **Audio effects** (Effects > Audio Effects): Amplitude and Compression (Dynamics, Dynamics Processing, Multiband Compressor, Hard Limiter, Single-band Compressor, Tube-modeled Compressor, Channel Mixer…), Delay and Echo, Filter and EQ (Parametric Equalizer, Graphic EQ, Notch, Highpass/Lowpass, FFT Filter), Modulation (Chorus/Flanger, Phaser), Noise Reduction / Restoration (DeNoise, DeHummer, DeEsser, Adaptive Noise Reduction, Automatic Click Remover), Reverb (Convolution, Studio, Surround), Special (Distortion, Loudness Radar, Mastering, Vocal Enhancer), Stereo Imagery, Time and Pitch (Pitch Shifter), plus the **Loudness Meter**.
- **Essential Sound** (types and controls, see [02-panels](02-panels.md#essential-sound)): Loudness **Auto-Match** to a target (-23 LUFS broadcast; web platforms use about -14), Repair, Clarity, **Enhance Speech** (AI dialogue cleanup), Creative reverb, **Remix** (re-cut music to a target duration), **Auto Ducking** (lower music under dialogue with generated keyframes that update automatically as you edit, since 27.0).
- **Mixers:** Audio Track Mixer (per track, with automation modes Off / Read / Latch / Touch / Write, sends, submixes) and Audio Clip Mixer (per clip, with Write Keyframes).
- **Recording:** voice-over record button on a track header, with countdown and preroll from the Audio Hardware and Audio preferences. 27.0 draws the waveform live while recording.
- **AI audio (27.0):** Enhance Audio, Separate Crosstalk, Generate Music / Sound Effects / Soundscape (cloud, out of scope as is).

---

## Graphics and titles

- **Graphic clips** hold **layers**: text, shapes (rectangle, ellipse, polygon, pen path), images, clip layers (video inside a graphic) and groups. Create them with the **Type tool (T)**, the **shape tools**, or **Graphics and Titles > New Layer** (Text Ctrl+T, Rectangle Ctrl+Alt+R, Ellipse Ctrl+Alt+E, From File).
- **Layers** stack inside one graphic clip. **Arrange:** Bring to Front Ctrl+Shift+], Bring Forward Ctrl+], Send Backward Ctrl+[, Send to Back Ctrl+Shift+[. **Select next/previous layer:** Ctrl+Alt+] / [. **Align and distribute** to the video frame or to the selection.
- **Text properties** (in Properties): font family and style, size, tracking, kerning, leading, baseline shift, tsume, alignment and justification, **all caps / small caps / superscript / subscript / underline / faux bold / faux italic**, **Fill** (solid or linear/radial gradient), **Stroke** (several, inner/outer/centre, width), **Background** (with corner radius and padding), **Shadow** (several: colour, opacity, angle, distance, size, blur), **Mask with Text**.
- **Styles:** save a text look as a **Text Style**, then apply it to layers or a **sub-selection** of characters. **Track styles** and **Linked styles** update every caption or title that uses them when you redefine the style.
- **Responsive Design:** **Position** (pin a layer's edges to the frame or to another layer, so a lower-third background grows with its text) and **Time** (protect intro/outro durations so stretching the clip doesn't stretch the animation; optional loop of the middle).
- **Animation:** keyframe Transform and Appearance properties in Effect Controls or Properties. 26.x added **modern animations** (preset in/out animations for text and shapes).
- **Credit rolls:** Roll / Crawl options on a graphic (start/end off-screen, preroll, ease).
- **Motion Graphics templates (.mogrt):** made in After Effects or Premiere. **Export As Motion Graphics Template** saves a Premiere graphic with chosen exposed properties. Installed templates show in the **Graphics Templates** panel. **Data-driven** templates fill from a CSV, and **Media Replacement** slots accept your footage.
- **Source graphics:** graphics can be saved as project items and reused like clips.

## Captions

- **Caption tracks** sit above the video tracks, one per format/language (Subtitle, CEA-608, CEA-708, Teletext, Australian OP-42/47, EBU). Each caption segment is a clip-like block with in/out times that you trim and move like a clip.
- **Workflow:** transcribe (Speech to Text, or automatically on import) > **Create captions from transcript**, with settings: **Caption preset**, **Format**, **Stream**, **Style**, **Maximum length in characters**, **Minimum duration in seconds**, **Gap between captions in frames**, **Lines** (single or double). Captions are generated and aligned to the dialogue. **Single-word captions** (26.5) show one word at a time for social video. **Translate captions** (AI) makes another caption track in a new language.
- **Editing:** the Captions tab of the Text panel lists every segment, and you can edit text, split, merge, and add a caption at the playhead (Ctrl+Alt+C). Add a caption track with Ctrl+Alt+A. Next/previous segment: Ctrl+Alt+↓ / ↑. Find and replace.
- **Styling:** in Properties for the caption track or a selection: font, size, colour, background box, stroke, shadow, position (nine-point grid + offset), alignment, saved as **Track Styles**.
- **Export:** sidecar files (**SRT**, SCC, MCC, W3C/SMPTE/EBU Timed Text XML, EBU N19 STL), **burned in** to the video, or **embedded** (QuickTime, MXF OP1a). **Export Selected Captions** and **Export Transcript** are separate commands.
- **Import:** caption files from third-party services, with settings to map them to a track.
