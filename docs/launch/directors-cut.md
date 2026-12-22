# Director's cut: how the launch film is made

`promo/film.json` is the whole film: what is said, and which scene shows it. Nothing else is written by hand. The build
records the voice, times every cut, draws the scenes, writes the music, places the sounds and puts 382 clips on a normal
timeline that opens in the editor like any other project (`ai-edited-this`).

## Change something

Edit a line or a scene in `promo/film.json`, keep the editor running, then:

```powershell
bash promo/scripts/make.sh 60
```

Only new lines are recorded again. If a phrase, a region or a picture does not exist, the build stops and says which beat
to fix, in plain words. It also warns when a frame would be empty.

| Step | Command |
|---|---|
| Record the demo footage again | `bash promo/scripts/demo-refresh.sh` |
| Film the product again | `node node_modules/tsx/dist/cli.mjs promo/scripts/capture.mts zoom text inspect assistant element tools color sound combo cli self` |
| Look at any moment | `cd engine; npx tsx scripts/film-sheet.ts <project> --at 12.5,40 --out sheet.jpg` |
| Draw the thumbnails | `node node_modules/tsx/dist/cli.mjs promo/scripts/thumbs.mts` |
| Final render | `cd engine; npx tsx scripts/export-seq.ts <project> --out film.mp4 --scale 1.3333 --crf 15 --concurrency 5` |

## The idea

A claim that sounds unlikely, made true on screen: an AI edited this video. Seven numbered features keep the promise
moving. Number four is a game, so the viewer does something halfway through. Number seven opens the film's own timeline and
shows the viewer where they are in it, live.

## The look

- **Colour means chapter.** Seven flat colours, one per feature, each a clip on a staircase timeline that the camera dives
  into. A thin strip at the bottom fills up in the same colours.
- **Type lands on the spoken word.** No fades, no glow, no bounce. Marked words get a solid block.
- **Real product, close up.** Every screen is the actual editor at 4K, and the camera goes to what is being said.
- **120 beats per minute.** Cuts land on a quarter second, pictures arrive 0.05 seconds before the word.

## What the research said, and what it changed

| Finding | Used for |
|---|---|
| A third of all viewers who leave do so in the first 30 seconds ([vidcc](https://vidcc.com/research/first-30-seconds-decide-retention)) | The claim is spoken in second one, proof starts at second seven |
| Hooks that pay off early hold the first minute better than teasers ([hookdetector](https://hookdetector.com/research/openings)) | The roadmap says what number four and seven are |
| Educational videos under 8 minutes do better, without a fixed intro ([tandfonline](https://www.tandfonline.com/doi/full/10.1080/21548455.2026.2616740)) | 5:03, no logo intro |
| Launch films show the interface about a third of the time and move the camera about 14 times a minute ([launchscene](https://launchscene.app/blog)) | Half interface, half type, a camera move every few seconds |
| A new shot about every 3.4 seconds ([cutsheet](https://cutsheet.studio)) | 69 scenes in 303 seconds, with moves inside the longer ones |
| Thumbnails work best with 4 to 6 words, and should not repeat the title ([eden](https://eden.so/blog/what-makes-a-good-youtube-thumbnail)) | "I did nothing." |
| YouTube tests up to three thumbnails and picks by watch time ([help](https://support.google.com/youtube/answer/16391400)) | Three different ideas instead of three versions of one |
