# The editor

The panels, tools and keys work as in Adobe Premiere, so whoever knows Premiere can start at once. This page is the tour. Every
key stands in [Keyboard shortcuts](../reference/shortcuts.md).

![The editor with a finished edit open](../assets/pro-editing.jpg)

## The start screen

- **Drop a recording here** makes a project from it, with everything at its size, and offers to edit it for you
  ([Auto Edit](auto-edit.md)). MKV files from OBS and MOV files from a phone are fine: they are repacked in seconds, without
  losing quality.
- **Record your screen** makes a project and records into it, with microphone and camera ([Record](recording.md)).
- **Or start empty:** give it a name and choose the size yourself.
- Your projects are on the right, each with a picture of its last video and how long it is. Right-click one to open its folder.

## The window

- **At the top:** the menus, the name of the project (click it for its size and speed), then the buttons you
  need most: the style of the video, the safety check, **Record**, **Auto Edit** and **Export**. The small arrow beside Export exports with
  the last settings, without asking.
- **At the bottom, on the left:** what was done last. Copying, listening and exporting show there how far they are.
- **At the bottom, in the middle:** the workspaces, which arrange the panels for a job.

| Workspace | Keys | For |
|---|---|---|
| Edit | `Alt+Shift+6` | Cutting: the timeline, one large picture, the settings of the clip |
| Two Monitors | `Alt+Shift+2` | Choosing parts of a recording on the left and seeing the video on the right |
| Effects | `Alt+Shift+7` | Effects, transitions and their settings |
| Color | `Alt+Shift+5` | Colour, with scopes and all clips side by side |
| Sound | `Alt+Shift+3` | The mixer, meters, and what a clip is (voice, music…) |
| Text | `Alt+Shift+4` | The transcript, captions and titles |
| Assistant | `Alt+Shift+9` | Asking for edits in words |

Move a tab to another place to arrange the panels differently. That is remembered for each workspace. *Window > Workspaces* brings the
original back or saves yours under a name of its own.

`Shift+1` to `Shift+9` go to a panel, and the key left of the 1 makes the panel under the mouse as large as the window. The panel
you work in has a white line at its top; keys that belong to one panel work only there.

## Panels

| Panel | What it is for |
|---|---|
| **Project** | Your files and folders, as a list or as pictures. Move the mouse over a picture to look through the file. The button at the bottom makes adjustment layers, plain colours and new sequences. A file that was moved shows as **Missing**; right-click it to choose it again. |
| **Source** | One file by itself. Mark the part you want (`I`, `O`) and put it on the timeline with `,` (insert) or `.` (overwrite), or drag it there: the picture, the sound, or both. |
| **Program** | The video. Click something in the picture to select it, drag it, or double-click a text to write in it. If it does not play smoothly, choose 1/2 or 1/4 for the sharpness; the exported video stays sharp. |
| **Timeline** | Pictures above, sound below. The colour of a clip says what it is: a recording, a title, a scene, a camera move, sound, music. |
| **Tools** | Selection (`V`), Track Select (`A`, `Shift+A`), Ripple (`B`), Rolling (`N`), Rate Stretch (`R`), Razor (`C`), Slip (`Y`), Slide (`U`), Pen (`P`), Hand (`H`), Zoom (`Z`), Type (`T`), Rectangle and Ellipse. |
| **Effects** | [Quick Effects](quick-effects.md) and [scenes](film-scenes.md) at the top, with small films of what they do. Below are the effects and transitions as Premiere sorts them. Search finds all of them. |
| **Properties** | The most important settings of the selected clip. |
| **Effect Controls** | All settings of the selected clip, with keyframes. |
| **Text** | The transcript, captions and titles. |
| **Graphics** | Animated elements, and a box in which you describe one that does not exist yet. |
| **Style** | How the whole video looks, moves and sounds ([styles](styles.md)). |
| **Pacing** | Where nothing happens for too long, with something that fixes it. |
| **Review** | What an edit changed, piece by piece ([go through an edit](review.md)). |
| **Safety Check** | Finds passwords, keys and addresses on the screen before you publish. |
| **Assistant** | Ask for an edit in words. You see it first, and apply it or not. |
| **Scopes**, **Clips** | Brightness and colour of the picture as curves, and every clip of the video side by side, to match them. |
| **Mixer**, **Sound**, **Meters** | The volume of every track, what a clip is (voice, music, sounds), and how loud it is now. |
| **Markers**, **History**, **Info** | Places you marked, everything that was changed (click a line to go back to it), and facts about the selection. |

A panel that is not open is in the *Window* menu.

## Cutting

- **Getting files in:** drop them on the Project panel or on the timeline, or use *File > Import…* (`Ctrl+I`).
- **Cutting:** `Ctrl+K` cuts at the playhead, the Razor (`C`) where you click. `Q` and `W` cut away everything before or after the
  playhead up to the next cut, and close the gap.
- **Longer or shorter:** drag the edge of a clip. With `Ctrl` everything behind it moves along. `Shift+T` shows both sides of a cut in
  large.
- **Removing:** `Delete` leaves a gap, `Shift+Delete` closes it. `;` and `'` take out what is between In and Out.
- **Moving:** drag, with `Alt` to copy. `Alt+←` and `Alt+→` move by one picture. Clips hold to cuts, markers and the playhead (`S`
  switches that off).
- **Picture and sound of a recording belong together.** The chain at the top of the timeline separates them for all clips,
  *Clip > Link / Unlink* for one.
- **Speed:** *Clip > Speed and Length…* (`Ctrl+R`), or drag an edge with Rate Stretch (`R`). The voice keeps its pitch. Backwards works
  too, and pictures can be made up in between, so that slow motion stays smooth.
- **Markers:** `M` sets one, a double click names it, `Shift+M` goes to the next.
- **Several clips as one:** *Clip > Nest*. A double click on it opens what is inside.
- **Taking back:** `Ctrl+Z`, and `Ctrl+Shift+Z` to bring it back. 300 steps, also after you closed the program.

## Cutting by text

Open **Text**. Everything that is said stands there. Select words and press `Delete`, and they are gone from the video too. A click on
a word goes there. If nothing has been written down yet, press **Transcribe**; it runs on your PC.

**Um and uh:** *⋯ > Find Um and Uh…* lists them, along with words that were said twice and phrases such as "you know". Take the tick from
what should stay, then cut out the rest in one go. A short breath stays where they were.

*Settings > Speech* chooses who listens: Whisper, which comes along and understands English (about 100 languages with
a larger model), or Parakeet, fast and 25 European languages, where it is installed.

## Effects

![Quick Effects on the left, the settings of a highlight on the right](../assets/pro-effects.jpg)

- Drag an effect onto a clip, or select clips and double-click the effect. On an **adjustment layer** it changes everything below.
- Effects work from top to bottom. Drag them to change the order, and switch one off with the button beside its name.
- **Keyframes:** click the stopwatch beside a value, go to another place and change the value there. Right-click a key for how it moves.
- **Masks** keep an effect to a part of the picture and can follow something that moves.
- **Colour:** *Color Grade* has light and colour, looks, curves, colour wheels and a vignette. For a **LUT** from a camera maker or a shop, add
  *Color Table (LUT)* and choose the `.cube` file. The project keeps it; the file is not needed any more.
- **Shaky footage:** select the clip and choose *Clip > Steady the Camera*. It looks at the recording once, on your PC, and says when it is
  done. *Smoothness* and how much closer the picture may go are in Properties. The same command takes it off again.
- **Transitions:** drag one onto a cut. Its edges on the timeline change how long it is. `Ctrl+D` puts the usual one on the cut at the
  playhead, `Shift+D` on all cuts of the selection. If there is too little recording beyond the cut, it is made shorter and says so.

Every effect with its settings: [All effects](../reference/effects.md).

## Several cameras

1. Put the clips of all cameras on the timeline, in any order, and select them.
2. *Clip > Use as Cameras*. They are laid over each other by their sound, each on a track of its own. The first is seen and heard.
3. The **Cameras** panel shows what all of them see. Press `1`, `2`, `3`… or click a picture to cut to that camera, also while it plays.

`Alt` and a number changes the piece under the playhead without a new cut. **Let the sound choose** cuts to whoever speaks: the camera in
which it gets loudest. The pieces that are not seen stay on the timeline, dimmed, so every choice can be changed later.

## Sound

- Each clip has a line for its volume: drag it, or set keys with the Pen (`P`).
- In **Sound**, say what a clip is: voice, music, a sound or background. Music can then go down by itself while somebody speaks.
- **A voice:** *Sound > Listen and set* measures the noise, the hum of the mains, rumble and harsh S sounds, and sets only what the voice
  needs. It says what it found.
- **Screen, camera or a second microphone:** select them and choose *Clip > Match by Sound*. They are laid so that everybody says the same
  thing at the same time, exact to a fraction of a frame.
- **Cutting to music:** select the song and choose *Sequence > Mark the Beats*. Clips snap to the marks, and *Move Cuts to the Beat* does it
  for all cuts, or for those between the selected clips. The orange marks are the first beat of a bar.
- *Sequence > Make Music…* writes music for the video, with accents on the cuts.
- The exported video is brought to the usual loudness for YouTube (-14 LUFS).

## Captions and titles

- **Captions:** *Text > Captions*. They are made from the transcript. Choose how they look, correct a word, or save them as a file
  (`.srt`) when you export.
- **Titles:** press `T` and click into the picture to write there. Font, size and colour are in Properties.
- **Animated elements:** choose one in Graphics, or describe it: "a speedometer at 78 %".

## The assistant

Write what you want: "zoom on the code at 0:12 for two seconds", "music down while I speak". The change is shown on the timeline, and
nothing is saved until you press **Apply**. **Review each** goes through it piece by piece.

It needs an AI model: a program on your PC (LM Studio, Ollama, llama.cpp), or an online one with your key. Choose it under
*File > Settings* ([AI models and settings](ai-and-settings.md)). Everything else in this guide works without one.

## Exporting

**Export** (`Ctrl+M`) shows the video and a few choices:

![The Export screen: the file, sound and words on the left, the video on the right](../assets/export.jpg)

- **Size and quality:** Best, Smaller file, 1080p, 720p, or Draft to look at quickly.
- **What:** a video, the same as a **smaller file** (HEVC: two thirds of the size for screen recordings, half or less for camera footage, made by the
  graphics card), a **GIF**, or only the sound (**MP3** or **WAV**).
- **Part:** all of it, or from In to Out.
- **Captions:** in the picture, as a file, or none.
- **How:** on the graphics card if there is a suitable one, else on the processor.

**A picture for the thumbnail:** `Ctrl+Shift+E`, or the button under the video, saves the picture at the playhead.

**Chapters for YouTube:** give markers a name (`M`, then a double click), or use chapter scenes. The list for the text below your video is
on the export screen, ready to copy. Players that know chapters find them in the file, too.

You can go on working while it exports. If you export again after a small change, only what changed is made again. The finished video is
in the folder `renders` of the project; **Show it in its folder** opens it.

For Premiere Pro and DaVinci Resolve there is a [timeline file](otio.md).
