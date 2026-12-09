# Hand an edit to Premiere Pro or DaVinci Resolve (.otio)

Chumps Lab Studio can export the timeline as an **OpenTimelineIO** file. Premiere Pro 26/27, DaVinci Resolve (18.5 and later) and Avid can open it. Use it to cut fast here, then finish, grade or deliver in the editor your team or client uses.

**How:** in **Export** (Ctrl+M), choose **Hand off to another editor → OpenTimelineIO (.otio)**. These files appear in the project's `renders\` folder:

| File | What it is |
|---|---|
| `<name>.otio` | The timeline |
| `<name>.otio.manifest.json` | What was exported, what wasn't, and why |
| `<name>.srt` | The captions, when the sequence has any. Import them into the other editor as a subtitle track |

In Premiere: **File → Import** and pick the `.otio`. In Resolve: **File → Import → Timeline**. The media files must be where the export says, since the `.otio` points at them by full path.

## What carries over

- every video and audio clip: its source in-point, length, track and position;
- gaps;
- dissolves between clips, and fades to or from black next to a gap (other transitions travel under their own name);
- speed changes and reversed clips;
- solid colour mattes;
- disabled clips and hidden or muted tracks, still switched off;
- sequence markers, with their colour and comment.

## What becomes a marker instead

Other editors can't rebuild our motion components, graphics, zooms, moods or effect stacks. Each of these becomes a **coloured timeline marker** spanning exactly where it sat:

- **purple** for titles, labels, callouts and graphics;
- **cyan** for zooms and adjustment layers.

The marker's name says what it is ("CL component: Title", "CL adjustment: zoom to x20 y30 w40 h30%"), and its metadata holds the full original clip. The manifest lists every one, plus anything approximated, such as clip volume levels and effects that didn't travel.

## Graphics as real picture: transparent overlays

Tick **Include graphics as transparent video** before exporting, and the graphics travel as picture instead of markers.

- **What gets rendered:** every stretch of time where a title, label, callout, highlight or other graphic is on screen.
- **The format:** each stretch becomes a **ProRes 4444 file with transparency** in `renders\overlays\`.
- **Where it lands:** the `.otio` puts the files on a top **CL Overlays** track at the right times, so they sit over your footage in Premiere or Resolve.

Notes:

- **No camera.** The other editor's footage isn't zoomed, so graphics are drawn where they sit on the unzoomed picture. Re-create the zooms in the NLE; each one is listed with its keyframes in the manifest.
- **No captions in the overlays.** Captions go in the `.srt`, so you can style them in the NLE.
- **Speed.** This renders frames, so it takes about as long as exporting that much video. Showcase has about 43 s of overlays.
- **Tests.** `app/test/overlays.test.mts` checks it end to end:
  - frames with no graphics are fully transparent;
  - each overlay, laid over the plain footage, lines up exactly with the full render;
  - graphics under a zoom match the unzoomed picture.

## Tests

`app/test/otio.test.mts` builds a timeline that exercises every rule above and checks it against OpenTimelineIO's schemas and timing rules, then exports the showcase edit. Opening the result in real Premiere or Resolve is a hand check (board task T-0038).
