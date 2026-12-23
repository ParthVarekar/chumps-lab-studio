# Auto Edit: from a raw recording to an edited video

Put a screen recording with your voice on the timeline and press **Auto Edit** (top right, or *File > Auto Edit…*).

You get:

- **an opening line** in big type, if your first sentence is short enough to carry it;
- **a camera that goes to what you talk about.** When you name something that is on the screen, it is framed and outlined. When
  you type, the camera stays close enough that the code can be read on a phone;
- **pictures on words**: logos of the tools you name, drawings of the things you mention;
- **lists, numbers and strong lines** as full-screen moments, spread out, never over code that is being typed;
- **a recap** of the best moments, if a longer video ends over a still screen;
- **no dead air:** pauses over a still screen go, silent work plays 2 to 8 times faster, and a sentence you said again
  ("sorry, let me say that again") is cut out with the apology.

Every shot is a normal clip with the same controls as if you had made it by hand. **One undo takes the whole edit back.**
To keep most of it and drop a few things, press *Go through the edits*: [Go through an edit](review.md).

## Settings

| Setting | What it does |
|---|---|
| Style | One of 40, or the one the project has. It decides what the edit looks like and how it is cut: [styles](styles.md) |
| Pace | Calm for demos, Normal for explaining, Dense for short and fast videos |
| Captions | As in the style, or none, lines at the bottom, a few words at a time, words that light up |
| Music | As in the style, or none, or written for the finished edit: calm, normal or driving |
| Pauses, retakes, silent work | Each can be left alone |
| Ask the AI model | A local or cloud model picks the lines that matter and names chapters (for videos over 100 seconds). Without one, simple rules decide. |

## What it leaves alone

- Clips you made, changed or locked stay, and nothing is laid over them.
- Running it again replaces only its own clips that you did not touch.
- If you change the timeline while it works, or press **Stop**, nothing is saved.

## After it

The report lists every shot; click one to go there. The **Pacing** panel shows stretches that are still flat and offers a fix for
each. Read [the film scenes guide](film-scenes.md) to change a shot.

## What to expect

- The first run listens to the recording and reads its screen. That can take as long as the recording itself. Later runs take
  seconds, or about ten more with a local model.
- Measured on two recordings: 34 seconds of Python went from 0 to 32 visible changes a minute; 2:24 of C++ over web pages became
  1:48 with 35 changes a minute.
- It follows your voice. A recording without speech is not edited.
- It works on screen recordings. Talking-head footage gets big lines, pictures and tidying, but no framing of the face.
- Text on the screen is read by software and can be misread. Look at the outlines before you publish.

## For developers

### From the command line

```powershell
node app/cli/cls.mts auto-edit --project D:\ChumpsLabStudio\projects\my-video --style launch-film --pace normal
```

`--captions line`, `--music calm`, `--model off`, `--keep-pauses`, `--keep-retakes`, `--keep-speed` and `--dry-run` do what they say. The editor has to
be running.

### How it works

| Step | File |
|---|---|
| Words, readable text and movement in timeline time | `app/server/auto-jobs.ts` (`materialOf`), `activity.ts` |
| Everything that could be shown, with a score | `app/server/auto-shots.ts` (`candidates`) |
| The choice: pace, limits per device, never hiding what is explained | `schedule`, `joinUp`, `closeUps` in the same file |
| What the model may say: sentence numbers and very short quotes | `app/server/auto-picks.ts` |
| Tidying, and turning shots into clips through the tiles' own code | `app/server/auto-build.ts` |

The style profile ([design](../style/design.md)) sets the pace, the devices and their limits. The older pipeline, in which a model
proposes every edit itself, still runs from the sidecar: [ai/auto-edit.md](../ai/auto-edit.md).
