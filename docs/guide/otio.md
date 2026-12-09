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

To bring the graphics across as real picture, pre-render them as transparent overlays (planned: board task T-0045). They'll then arrive on a **CL Overlays** track.

## Tests

`app/test/otio.test.mts` builds a timeline that exercises every rule above and checks it against OpenTimelineIO's schemas and timing rules, then exports the showcase edit. Opening the result in real Premiere or Resolve is a hand check (board task T-0038).
