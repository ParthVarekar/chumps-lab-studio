# Getting started

Chumps Lab Studio runs on your PC. It brings everything it needs along: no account, no other programs, no internet.

## The first start

1. Start **Chumps Lab Studio**. The very first time takes a few seconds longer, because Windows checks the new program.
2. Choose the folder for your projects, on a drive with room. The program starts again by itself and uses it.
3. Press **Try it with an example**. A 36 second recording is listened to, read and edited in front of you.

## Your first video

![The start screen: drop a recording, record the screen, or start empty](../assets/home.jpg)

1. **Record your screen** and talk while you do it, here in the program ([Record](recording.md)) or with OBS. Mistakes are fine: say "let me say that again" and repeat the
   sentence.
2. **Drop the recording on the start screen.** A project is made from it.
3. Press **Edit it**. Pauses and repeated sentences go, the camera moves to what you talk about, words and pictures come in with sound
   ([Auto Edit](auto-edit.md)).
4. **Go through it** and take back what you don't like ([how](review.md)).
5. **Export** (`Ctrl+M`). The video is in the folder `renders` of your project.

Everything can also be done by hand: the [editor guide](editor-guide.md) walks through every part, and [Quick Effects](quick-effects.md) are the
effects for one click.

## Where your files are

In the folder you chose, `projects` has one folder per video: `studio.json` is the edit, `media` holds copies of your recordings, `renders` the finished
videos. To move a project to another PC, copy its folder. Every change is saved at once, so there is no Save, and `Ctrl+Z` goes back.

If something doesn't work: [Troubleshooting](../buyer/troubleshooting.md).

## For developers

[Set up from source](../dev/setup.md): requirements, installing, the speech model, and running it.
