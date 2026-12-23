# Editor guide

The editor works like Adobe Premiere (version 27): the same panels, tools, keys and editing model. If you know
Premiere, you already know most of it. This guide is the tour; the complete key list is
[reference/shortcuts.md](../reference/shortcuts.md), and how Premiere itself behaves is in [premiere/](../premiere/).

![The Editing workspace](../assets/pro-editing.jpg)

## The window

- **Menu bar:** File, Edit, Clip, Sequence, Markers, Graphics and Titles, View, Window, Help. Every item is a command
  you can also reach by its key.
- **Header:**
  - Home (the start screen with recent projects);
  - **Edit | Color** modes;
  - the project and sequence name;
  - the workspace bar;
  - **Quick Export** and **Export**.
- **Workspaces** arrange the panels for a job: **Editing** (`Alt+Shift+6`), **Assembly** (`Alt+Shift+2`), **Effects**
  (`Alt+Shift+7`), **Audio** (`Alt+Shift+3`), **Color** (`Alt+Shift+5`), **Captions and Graphics** (`Alt+Shift+4`),
  **Essentials** (`Alt+Shift+8`) and **AI** (`Alt+Shift+9`).
  - Changes you make to a workspace are remembered.
  - **Window › Workspaces** has *Reset to Saved Layout* and *Save as New Workspace*.
- **Panels** dock in tab groups. Drag a tab to re-dock or float it; close and reopen panels from **Window**.
  - The focused panel has a blue outline, and keys that belong to one panel only work while it has focus (as in
    Premiere).
  - `Shift+1…9` jumps to a panel; the backquote key maximises the panel under the pointer.
- **Status bar:** the result of the last action, the active tool, and `F1` for shortcuts.

## Panels

| Panel | What it's for |
|---|---|
| **Project** | Your media and bins. List or icon view, search, sort, labels, hover scrub. **New Item** makes adjustment layers, colour mattes, black and transparent video, and sequences. Missing files show **Offline**: use **Link Media…** to relink. Unusual formats (ProRes, non-H.264, or **variable frame rate** detected by the two-tier header + packet-timestamp gate) automatically get a CFR H.264 proxy with audio resync under `media/_proxies/` so playback and exports stay in sync while your original file remains untouched. |
| **Source** | Plays one clip. Mark In/Out, then Insert (`,`) or Overwrite (`.`), or drag *Video only* / *Audio only* to the timeline. J/K/L work here when it has focus. |
| **Program** | Plays the sequence. Time ruler, In/Out, Lift (`;`) / Extract (`'`), safe margins, zoom level and **playback resolution** (Full, 1/2, 1/4: lower it on slow laptops). Select a clip to move and scale it on screen. Quick Effects are drawn here. A buffering indicator shows while video loads. |
| **Timeline** | The sequence. Video tracks go up from the middle, audio down. Each track header has source patching, targeting, sync lock, lock, eye / mute / solo, and you can drag to resize it. Clips show label colours, filmstrips, waveforms, fx badges and opacity/volume rubber bands. Transitions sit on cuts with draggable duration handles. The time ruler stays visible while you scroll. |
| **Tools** | Selection (`V`), Track Select forward/back (`A` / `Shift+A`), Ripple (`B`), Rolling (`N`), Rate Stretch (`R`), Razor (`C`), Slip (`Y`), Slide (`U`), Pen (`P`), Hand (`H`), Zoom (`Z`), Type (`T`), Rectangle and Ellipse. |
| **Effects** | **Quick Effects** on top (see [quick-effects.md](quick-effects.md)), then Premiere's folders of video and audio effects and transitions, with search. Drag onto a clip (or onto a cut, for a transition), or double-click to apply to the selected clips. |
| **Effect Controls** | The selected clip's whole effect stack:<br>• for quick effects and graphics, their own settings first (colour, size, text…);<br>• then Motion and Opacity (or Volume and Panner);<br>• then the added effects, in order.<br>Stopwatches, keyframe navigation and a mini timeline with draggable keyframes, interpolation menu, reordering, copy/paste of one effect, mask tracking, Lumetri curves and colour wheels. Selecting a transition shows its settings here. |
| **Properties** | A simpler card view of the same clip, plus text and shape styling for graphics. |
| **Text** | **Transcript** (select words and delete them to cut the video), **Captions** (create from the transcript, edit, style, export SRT) and **Graphics** (find and replace across titles). |
| **Graphics Templates** | Ready-made animated elements, and the AI designer that makes new ones from a sentence. |
| **Style** | How the whole video looks, moves and sounds: say what it is for, browse 40 styles, or adjust the one there is ([guide](styles.md)). |
| **AI Assistant** | Ask for edits in plain words. The change arrives as a live preview you **Apply** or **Discard**. |
| **Lumetri Scopes** | Waveform (luma/RGB), RGB parade, vectorscope and histogram of the Program frame. |
| **Color Clip Grid** | Color mode's overview of every clip, for matching shots. |
| **Audio Meters, Audio Track Mixer, Essential Sound** | Levels, track volume/pan/mute/solo, and the Dialogue / Music / SFX / Ambience tags with auto-ducking and loudness. |
| **Info, Markers, History, Media Browser** | Details of the selection, the marker list, every change of the session (click one to go back to it), and browsing files on disk. |

## Editing

- **Getting clips in:**
  - drag from the Project panel (hold `Ctrl` to insert instead of overwrite);
  - three- and four-point edits from the Source monitor with In/Out marks and track targeting;
  - drag files from Explorer straight onto the timeline or the Project panel.
- **Cutting:**
  - `Ctrl+K` adds an edit at the playhead on the targeted tracks (`Ctrl+Shift+K` cuts all tracks);
  - the Razor tool cuts where you click;
  - `Q` / `W` trim the clip's start or end to the playhead.
- **Trimming:**
  - drag clip edges with Selection (`Ctrl` ripples, `Alt` trims one side of a linked clip);
  - the Ripple, Rolling, Slip and Slide tools;
  - **Trim mode** (`Shift+T`) shows both sides of the cut in the Program monitor.
- **Removing:**
  - `Delete` leaves a gap; `Shift+Delete` ripple-deletes;
  - Lift and Extract remove the In–Out range.
- **Moving:**
  - drag clips (`Alt`-drag copies);
  - nudge with `Alt+←/→`;
  - snapping (`S`) shows a snap line.
- **Linked clips:** video and audio from one file move together. Toggle linked selection in the timeline header.
- **Speed:** **Clip › Speed/Duration** (`Ctrl+R`) sets speed, Reverse, Maintain Audio Pitch, Ripple, and Time
  Interpolation (Frame Sampling, Frame Blending, Optical Flow). The Rate Stretch tool changes speed by dragging an
  edge. Time remapping is keyframed speed.
- **Markers:** `M` adds one, double-click to edit, `Shift+M` / `Ctrl+Shift+M` to jump.
- **Nesting:** select clips → **Clip › Nest**; double-click a nested sequence to open it.
- **Undo** (`Ctrl+Z`) and **Redo** (`Ctrl+Shift+Z`). Every change is one step, and **History** lists them all.

## Effects and keyframes

![Effects workspace with Quick Effects and a highlight's settings](../assets/pro-effects.jpg)

- **Applying:** drag an effect onto a clip (onto several selected clips at once), or select clips and double-click
  the effect. Effects on an **adjustment layer** apply to every track below it.
- **Order:** added effects render top to bottom, then the fixed Motion and Opacity, as in Premiere.
  - Drag effects in Effect Controls to reorder them.
  - The `fx` button switches one off; right-click to copy, paste or clear it.
- **Keyframes:**
  - click a parameter's stopwatch, then change the value at different times;
  - use the arrows to go to the previous or next key;
  - drag keys in the mini timeline, and right-click for linear, hold, bezier or ease.
- **Masks:** the Mask effect has shape, feather, expansion, opacity, invert, and tracking forward/back.
- **Keying:** Ultra Key (green/blue screen with tolerance and spill suppression) and Track Matte Key (use another
  track's alpha or luma).
- **Colour:** Lumetri Color (Basic Correction, Creative looks, Curves, Colour Wheels, Vignette), with Lumetri Scopes
  to judge it. The **Color** workspace puts it all together.
- **Transitions:**
  - drag one onto a cut; at the start or end of the sequence it plays against black;
  - drag its edges on the timeline to change the duration and its body to change the alignment;
  - `Ctrl+D` applies the default video transition at the playhead's cut, `Ctrl+Shift+D` the default audio one, and
    `Shift+D` puts default transitions on the selected clips;
  - with too few spare frames at the cut, the duration is shortened, and Effect Controls says so.
- Every effect, transition and parameter is listed in [reference/effects.md](../reference/effects.md).

## Audio

- Clip gain and volume keyframes (rubber band on the clip, or Volume in Effect Controls), track volume and pan in
  the mixer, mute/solo.
- Crossfades (constant power, constant gain, exponential) on audio cuts.
- **Essential Sound:** tag clips as Dialogue, Music, SFX or Ambience. Select a music clip and click **Generate Keyframes** to duck it under dialogue (the AI assistant can do this too:
  "duck the music under the narration"). The export normalises loudness to the sequence target (-14 LUFS by default).
- Audio effects (EQ, compressor, limiter, reverb, delay, de-noise, de-esser…) play live in the browser preview
  where possible and always apply in the export.

## Captions and graphics

- **Speech recognition:** *Settings & Preferences › Speech Recognition* chooses between Parakeet (fast, 25 European languages) and
  Whisper (about 100 languages, more accurate with a large model, slower; needs a whisper.cpp on your computer). *Text › Transcript ›
  Transcribe* again uses the new choice.
- **Captions:** Text panel › Captions › *Create captions from transcript*, with options for line length, duration
  and line count. Edit text and timing, style them, then burn them in or export SRT on export.
- **Titles and shapes:** the Type tool (`T`) and the Rectangle and Ellipse tools draw on the Program monitor. Style
  them in Properties.
- **Animated elements:** Graphics Templates, or describe one to the AI designer ("a speedometer at 78%").

## AI assistant

Type a request ("zoom on the code at 0:12 for 2 seconds", "add a cross dissolve between every clip on V1", "make the
music duck under the voice"). The assistant sees the sequence, the playhead, your selection, the transcript nearby
and the current frame, and answers with the same commands the editor uses, previewed live. Nothing changes until you
press **Apply**. It uses your local Qwen model first, with free cloud models only as an optional fallback, and says which one
answered ([local model](../ai/local-model.md)).

## Export

- **Export** (`Ctrl+M`) opens Export mode:
  - **Presets:** Match Source (high or medium bitrate), YouTube 1080p, YouTube 720p, Draft (half size, fast).
  - **Range:** entire sequence or In–Out.
  - **Captions:** burn in, SRT, or none.
  - **Loudness** target.
  - **Encoder:** Auto, GPU or CPU. Auto picks the first working hardware encoder (NVENC, QSV, AMF), else x264 on the
    CPU.
  - It shows hardware info, a preview, warnings about offline clips, progress with an ETA, and Cancel.
- **Quick Export** in the header exports with the last settings in one click.
- Exports are rendered in cached chunks, so re-exporting after a small change only re-renders what changed.
- If rendering fails on the GPU path, the export retries once on the safe CPU path and tells you.
- Files go to the project folder (or where you choose).
