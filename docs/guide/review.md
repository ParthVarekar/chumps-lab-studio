# Go through an edit

An automatic edit is rarely wrong as a whole. Usually it is one zoom too many and one pause that should have stayed. The **Review**
panel lists everything an edit changed, piece by piece, like the changes of a commit.

![The list of everything an edit changed, next to the picture and the timeline](../assets/review.jpg)

**Open it** in one of three ways:

- after **Auto Edit**: *Go through it*;
- when the **AI Assistant** proposes several changes: *Review each*;
- for anything else: *Edit > Review the Last Edit…*

**On the list** stands each cut, faster part, camera move, outline, picture and line of text, the captions, the music, the look, and
every setting that changed. A sound belongs to what it is heard with. The tabs above the list show one kind at a time.

| | Mouse | Key |
|---|---|---|
| Next, previous | click a line: the playhead goes there | <kbd>↓</kbd> <kbd>↑</kbd> |
| Keep it | ✓ | <kbd>A</kbd> |
| Take it back | ✕, again to bring it back | <kbd>R</kbd> |
| Keep it and lock it: the AI will not change it later | the padlock | <kbd>L</kbd> |
| Play it, with a moment before and after | ▶ | <kbd>P</kbd> |

The timeline and the picture always show the edit without what you took back. On the timeline, dashed clips are new and still
open, green ones are kept, orange ones locked.

**Taking back a cut** brings the time back. Everything after it moves along: zooms, pictures and sounds stay on the words they
belong to, the captions show the words that are there again, and music that was written for the video is written again for its new
length when you apply.

**Two rules for a whole edit:**

- *Selected clips only*: select clips on the timeline, then tick it. What was done elsewhere is left out.
- *Keep audio tracks*: no cuts, no sounds, no music. The audio tracks stay exactly as they were.

**Done** keeps the edit as it is; once you have taken something back the button says **Apply**, and saves what is left as one step:
one undo takes it all back. **Close** changes nothing. While a review is open the timeline
cannot be edited, because what it shows is not saved yet.

An edit that changes the shape of the video or makes a new sequence can only be kept or undone as a whole. The last edit is the one
you can go through; after you have changed something yourself, that is the last edit.

## For developers

| Part | File |
|---|---|
| What changed, and the edit without some of it | `app/shared/review.ts` |
| Saving, and the music for the new length | `app/server/review.ts`, `POST /api/v2/review`, `POST /api/v2/review/apply` |
| State and panel | `app/src/pro/review.ts`, `app/src/pro/panels/ReviewPanel.tsx` |
| Tests | `app/test/review.test.mts`, `app/test/review-ui.mts` (needs the server) |
