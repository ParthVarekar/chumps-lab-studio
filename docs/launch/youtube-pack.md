> The current upload sheet, for the title "Can AI Really Replace Faceless Editors?", is [upload/youtube-upload.md](upload/youtube-upload.md).

# YouTube pack: "An AI edited this video"

Everything needed to upload the launch film. Length 5:03, 1440p, 60 fps.

| File | Where |
|---|---|
| Video | `D:\ChumpsLabStudio\promo\out\ai-edited-this-1440p60.mp4` |
| Thumbnails A, B, C | `D:\ChumpsLabStudio\promo\thumbnails\thumb-a.jpg`, `thumb-b.jpg`, `thumb-c.jpg` |
| A trailer made by the local Qwen alone, for comparison | `D:\ChumpsLabStudio\promo\out\qwen-made-this-1080p.mp4` (1:43) |
| Subtitles | `D:\ChumpsLabStudio\projects\ai-edited-this\film\captions.srt` (upload as English, "with timing") |

## Before you publish

1. **Put a real link in the description.** The film says "the link is in the description", and there is no public page
   yet. A page that collects e-mail addresses is enough.
2. **Do not edit the timeline by hand.** The film says "0 human edits". Change the plan and rebuild it instead
   (`docs/launch/directors-cut.md`).
3. **Decide what the assistant does without a local model.** The film says the AI runs on your computer and footage never
   leaves it. That is true with the local model and in Offline mode. The default "Auto" setting may fall back to a cloud
   model when no local one is running. Making local-only the default would make the line true for every new user.

## Title

Use the first one. The others are for YouTube's title test, or if the first underperforms after 48 hours.

1. **An AI Edited This Entire Video**
2. I Built a Video Editor That Edits Itself
3. This Video Editor Zooms In When You Talk

The film delivers the first title in its first two seconds and pays it off at 4:20, when it shows its own timeline.
Openings that keep their promise early hold more of the first minute than openings that tease.

## Thumbnail

Upload all three under *Test & compare*. YouTube shows each to a share of viewers and keeps the one with the most watch
time.

- **A, "I did nothing."** Lead pick. The real timeline of this film, a pointer called AI working, a pointer called You
  asleep. It adds to the title instead of repeating it.
- **B, "382 clips. 0 humans."** Two numbers, both true and counted by the build.
- **C, "Say it. It zooms."** For people who care about the feature more than the story. Pairs best with title 3.

All three stay readable at 120 px wide and keep the bottom right corner free for the time badge.

## Description

```
An AI edited this whole video: every cut, every zoom, every graphic. This is Chumps Lab Studio, a video editor for people who record their screen.

→ Get it / join the list: [ADD YOUR LINK]

It zooms in when you say what you're looking at. It takes orders in plain English. It finds API keys you forgot to hide. And its AI runs on your own computer.

0:00 An AI edited this video
0:36 It zooms when you talk
1:17 An assistant that edits
1:53 Graphics from a sentence
2:15 Spot the leak
2:55 Delete words, cut video
3:23 A real editor underneath
3:53 How this video got made
4:33 It runs on a laptop

How it was made: an AI agent (Claude) wrote the script and the plan, and built the timeline through the editor's own command line. The editor's built-in assistant is Qwen4 35B, running on an RTX 5050 laptop with 8 GB of video memory. The voice is Kokoro, the music was generated in code, and the transcript, Smart Zoom and graphics you see are the real product.

Chumps Lab Studio is not affiliated with or endorsed by Adobe. Premiere is a trademark of Adobe.

#videoediting #ai #screenrecording
```

## Pinned comment

```
Two questions:
1. A, B or C? (3:17)
2. What should number eight be?

And yes, both leaks at 2:17 were on screen the whole time. How many did you find in three seconds?
```

It asks for something easy to answer, and answers bring people back to a moment in the film.

## Tags

`ai video editor, video editing, screen recording, tutorial editing, automatic zoom, local ai, qwen, premiere pro alternative, faceless youtube, coding tutorials, ai editing, text based editing, chumps lab`

## Upload settings

- Category: Science & Technology. Not made for kids. Language: English.
- *Altered or synthetic content*: the question is about realistic people, places and events that did not happen. A
  narrated product film is not that, so "No" is the normal answer. The film and the description say openly that an AI made it.
- **End screen:** the last 11 seconds (4:52 to 5:03) leave the right side and the middle free. Put "Best for viewer"
  at the top right and the subscribe button beside it. Keep the numbered blocks at the bottom visible.
- **Cards:** none in the first minute.

## What the film claims, and why it is true

| Line | Checked by |
|---|---|
| "No human touched the timeline" | Every clip carries the author "ai"; the project has no manual step |
| 382 clips, 242 sound effects | Counted by the build, compared with the clips drawn in the editor |
| Zooms on "the while loop" | Smart Zoom run on the demo recording; the zoom list on screen is its real output |
| Three edits from one sentence | The local model's real answer, filmed after it ran |
| "Thirty five billion parameters. On a laptop." | Qwen4-35B-A3B on an RTX 5050 laptop (8 GB) and 24 GB of memory |
| The rocket | Drawn by the local model from that sentence, with no template behind it |
| Finds the API key and the e-mail | A real scan of the demo recording (both are made up) |
| Eight workspaces, fifteen tools | Counted in the app |
| Exports at −14 LUFS | The exporter's default, measured on this file |
| "Nothing leaves it" | Offline mode blocks outgoing requests (`app/test/offline.test.mts`) |

Left out on purpose: price, release date, opening the timeline in other editors (not tested yet), and speed claims for the
assistant (a request takes about 10 seconds on this laptop, a new graphic 30 to 60).
