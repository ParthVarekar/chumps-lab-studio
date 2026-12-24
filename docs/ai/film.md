# Films: launch videos and explainers from a brief

A film is a short video without a presenter: a voice, big type and your real screens. You say what it is about and what it
may claim. The local model writes and directs it, and the editor records, scores and builds it as a normal sequence.

## Make one

It needs a model on your PC and the Kokoro voices, which are not installed with the program.

1. Import screenshots or screen recordings of the thing you want to show.
2. **File > Make a Film…**. Fill in the brief and the facts, one per line, and pick a length.
3. Wait a few minutes. The film opens in a sequence of its own; whatever was on the timeline stays as it was.

From the command line, with the editor running:

```powershell
node app/cli/cls.mts film "A trailer for my note app, for students" --facts facts.txt --name "Notely" --link "notely.app" --seconds 90
```

`--plan-only` stops after the writing. `--plan plan.json` builds a plan that you or another agent wrote.

**Facts matter most.** The film claims only what is in them. A number that is not in the facts or on a picture is sent back.

## Change one

Every scene is a clip. Select it and change its words, times or colours in Effect Controls, or edit
`<project>/film/plan.json` and build it again with `--plan`.

## How a small model manages this

| Step | Who decides |
|---|---|
| What each picture is, and which text is on it | Screen reading, once per picture, plus one line from the model |
| Title, chapters, the first line, one possible game | The model |
| What is said, which scene shows it, what to point at | The model, one chapter at a time |
| Made-up numbers, advertising words, nothing pointed at, the wrong picture | Checks in code; the chapter goes back with the reason, twice at most |
| A phrase that is never said, a place that is not there | Mended in code: the closest real one, or the whole picture |
| Timing, line breaks, type size, camera, colour, music, sounds, chapter cards, roadmap, end card | Code, the same way every time |

The model answers inside a grammar built for each chapter, so it can only name pictures and places that exist. It gets one
short "idea" field to think in instead of open-ended reasoning, which used up its whole answer.

Measured on an RTX 5050 laptop with Qwen4-35B-A3B: writing takes 60 to 90 seconds for a film of one to two minutes, and
recording and building take two to four minutes more.

## Files

| File | What it does |
|---|---|
| `app/shared/film.ts` | The plan format and the compiler: plan, voice and pictures in; clips, sounds and messages out |
| `app/shared/film-director.ts` | The short scene menu for models, the checks, the repairs, the fixed structure |
| `app/server/film-director.ts` | The questions to the model |
| `app/server/film-library.ts` | Reads the project's pictures |
| `app/server/film.ts`, `film-jobs.ts` | Voice, music, timeline; the background job and its API |
| `engine/src/film/` | The scenes |
| `sidecar/src/cls_sidecar/film_{voice,sound,look}.py` | Speech with a time for every word, music and sounds, screen reading |

Test: `node node_modules/tsx/dist/cli.mjs app/test/film.test.mts`. The largest example is the launch film,
`promo/film.json` (see [the director's cut](../launch/directors-cut.md)).

## Limits

- English voice only.
- Pictures are used as they are. The director does not record your screen.
- The writing is good, not certain. Read the script before you publish: checks catch invented numbers, not every overstated sentence.
