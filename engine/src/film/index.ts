/** The film scenes, registered next to the other motion components. */
import { z } from 'zod';
import type { ComponentDef } from '../components/types';
import { Chapter, ChapterProps } from './chapter';
import { Ask, AskProps, Listen, ListenProps, Shell, ShellProps, Switches, SwitchesProps, Transcript, TranscriptProps } from './explain';
import { Quiz, QuizProps, Rapid, RapidProps, Vote, VoteProps } from './play';
import { EndCard, EndCardProps, Knobs, KnobsProps, LiveTimeline, LiveTimelineProps, Meter, MeterProps, ProgressStrip, ProgressStripProps, Stat, StatProps } from './proof';
import { Statement, StatementProps } from './statement';
import { WindowProps, WindowScene } from './window';

/** What the scene was written as (words, places, lists). The editor changes this and works the other settings out from it; nothing here is drawn. */
const Source = z.record(z.string(), z.unknown()).optional().describe('the scene as written; edited in Effect Controls');
const scene = (description: string, props: ComponentDef['props'], Component: ComponentDef['Component']): ComponentDef => ({ description: `Film scene: ${description}`, props: (props as unknown as z.ZodObject).extend({ source: Source }) as unknown as ComponentDef['props'], Component, space: 'screen' });

/** Scenes that fill the frame with their own words: captions step aside while one is on. */
export const SPEAKS_FOR_ITSELF: ReadonlySet<string> = new Set(['FilmStatement', 'FilmChapter', 'FilmListen', 'FilmAsk', 'FilmSwitches', 'FilmTranscript', 'FilmShell', 'FilmVote', 'FilmRapid', 'FilmKnobs', 'FilmMeter', 'FilmStat', 'FilmLiveTimeline', 'FilmEndCard']);

export const FILM_SCENES: Record<string, ComponentDef> = {
	FilmStatement: scene('one thought in big type, revealed on the spoken words; can cut the frame in two or fly through a letter', StatementProps, Statement),
	FilmChapter: scene('pulls back to the timeline of chapters and dives into the next one (its colour becomes the ground)', ChapterProps, Chapter),
	FilmWindow: scene('real product UI on a slab, with a camera, outlines, labels and a pointer', WindowProps, WindowScene),
	FilmListen: scene('the voice is heard, the screen is read, the two match and the camera zooms in', ListenProps, Listen),
	FilmAsk: scene('a request is typed; a wall of advice or a list of finished edits comes back', AskProps, Ask),
	FilmSwitches: scene('a list of switches that go off or on as they are named', SwitchesProps, Switches),
	FilmTranscript: scene('words are deleted from a transcript and the timeline closes the gap', TranscriptProps, Transcript),
	FilmShell: scene('commands typed in a terminal, with the app beside it', ShellProps, Shell),
	FilmQuiz: scene('a timed spot-it game on a full-frame picture, then the answers', QuizProps, Quiz),
	FilmVote: scene('caption styles side by side with letters, for a vote in the comments', VoteProps, Vote),
	FilmRapid: scene('a list of words on the left; each one shows its live picture on the right', RapidProps, Rapid),
	FilmKnobs: scene('a generated element with sliders that change it live', KnobsProps, Knobs),
	FilmMeter: scene('uneven sound levels, then all of them at the target line', MeterProps, Meter),
	FilmStat: scene('a big number or line beside a laptop, optionally with a cloud being cut off', StatProps, Stat),
	FilmLiveTimeline: scene('pulls back from the picture to the editor, then to its timeline with a playhead at the viewer’s real position', LiveTimelineProps, LiveTimeline),
	FilmEndCard: scene('name, link line and a question for the comments, with room for end-screen elements', EndCardProps, EndCard),
	FilmProgress: scene('a thin timeline along the bottom edge that fills up chapter by chapter', ProgressStripProps, ProgressStrip),
};
