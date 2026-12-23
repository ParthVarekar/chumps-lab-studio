# How the editor looks and speaks

The rules behind the interface of December 2026 (T-0090), so that the next button fits in. The look comes from the launch film: ink,
paper and seven flat colours, no gradients. The values are the variables at the top of `app/src/pro/theme.css`.

## Look

1. **The frame has no colour.** Greys `--g0` (behind everything) to `--g5` (hovered). The picture in the middle is judged by its colours,
   so nothing around it may have one.
2. **What is on, chosen or next is a paper block.** White with ink text, never a coloured outline. One primary button per window.
3. **Colour means content.** Clips have the colour of their kind (`kinds.ts`): footage iris, words rose, pictures lavender, marks mango,
   moments ember, camera and looks grey; voice mint, music sky, sounds lime. The same colour stands for the same kind in the timeline, the
   Project panel and the lists. Otherwise there is colour only for warnings (mango) and errors (ember).
4. **Three corners:** 4 px for controls, 8 for windows, 3 for clips and pictures. No pills.
5. **No decoration:** no gradients, glows, sparkles, emoji or coloured shadows, no icon in front of every line, no cards inside cards.
   If something needs separating, one step of grey or empty space does it.
6. **Type:** the system's own face at 12 px for the interface, Bahnschrift for numbers and timecode (they must not jump), Inter 700 set tight for
   the few big lines (start screen, titles of windows).
7. **Progress is one strip**, `<Strip>`: the film's colours are uncovered from left to right. Without a value it moves back and forth.

## Movement

- Things appear in 0.14 s at most and never bounce. With "reduce motion" in Windows, nothing moves.
- Whatever changes sixty times a second (playhead, timecode, meters, rulers, the spoken word, scrolling) is moved by hand through
  `useEd.subscribe`, not drawn again by React.
- An edit is on screen at once (`run` in `store.ts`), before it is saved. Panels nobody sees sleep.

## Words

- Say what happens to the person's video, in words they would use: "Cut these 3 words out", "pictures a second", "It could not be
  downloaded yet". No "asset", "ingest", "payload", "successfully", "seamlessly".
- Menus keep the terms Premiere users look for, in Title Case ("Ripple Delete"). Everything else is written like a sentence.
- One short sentence below a setting if it needs one; none if the label says it. No middle dots or arrows in place of words.
- An error says what is wrong and what to do now. The details go to the log.
- A button says what it does ("Edit it", "Show it in its folder"), not "OK" or "Submit". A question names what would be lost.
- Empty panels say in one sentence what will be here, and how to get it there.

## Building blocks

`ui.tsx` has them all: `Modal`, `Scrub` (a number you can drag), `Range`, `Swatch`, `Strip`, `openMenu`, `ask` and `confirmBox`. Classes:
`.btn` (`.primary`, `.big`, `.mini`), `.mbtn` (icon only, needs a `title`), `.pc-seg` (one of several), `.st-chip` (on or off). Icons are
drawn on 16 px with a 1.25 px line in `icons.tsx`; the compiler knows their names. Styles are in four files: `theme.css` (values and
controls), `shell.css` (window, start screen, monitors, timeline), `panels.css` and `windows.css`.

The mark, the app icon and the Store pictures come from `app/assets/mark.svg`: `scripts/brand.mts` draws them again.

## Looking at it

- `test/ui-tour.mts` photographs every panel, window, menu and workspace.
- `test/ui-speed.mts` measures the work of opening, playing, scrolling, zooming, scrubbing and dragging on a ten-minute project.
- `test/ui-all.mts` tries everything with real mouse and keys. It is part of the release check.
