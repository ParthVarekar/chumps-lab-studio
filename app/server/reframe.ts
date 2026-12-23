/** "Make a vertical version" as a background job: looks where something happens, then saves a copy of the sequence in the new shape as one undo step. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Project } from '@cls/engine/src/seq/schema';
import type { Activity } from '../shared/pacing';
import { reshaped, type TextLine } from '../shared/reframe';
import type { SaidWord } from '../shared/scenes';
import { placeWords, type TWord } from '../shared/transcript';
import { footageActivity } from './activity';
import { activeOf } from './auto-build';
import { invalidateContext, loadContext } from './context';
import { makeIntentContext } from './intent-context';
import { Jobs } from './jobs';
import { ensureScreenText } from './smartzoom';

export const SHAPES = { tall: { width: 1080, height: 1920, name: 'Vertical' }, portrait: { width: 1080, height: 1350, name: 'Portrait' }, square: { width: 1080, height: 1080, name: 'Square' } } as const;
export interface ReframeReport { id: string; name: string; shape: keyof typeof SHAPES; moves: number; seconds: number }

/** The lines of text on the recordings, in timeline seconds and fractions of the picture's width. */
export function textLines(dir: string, p: Project): TextLine[] {
	try { return makeIntentContext(p, loadContext(dir), 0, { onPicture: true }).screen.filter((s) => s.text.trim().length > 6).map((s) => ({ at: s.observedFrom ?? s.from, end: s.to, x0: s.rect.x / 100, x1: (s.rect.x + s.rect.w) / 100 })); } catch { return []; }
}
export const recordingsOf = (p: Project): string[] => [...new Set(activeOf(p).videoTracks.flatMap((t) => t.clips.flatMap((c) => { const it = p.items.find((x) => x.id === c.itemId); return it?.kind === 'video' && it.path ? [it.path.replace(/\\/g, '/')] : []; })))];

export function reframeRoutes(deps: { safeDir: (d: string) => string; emit: (e: unknown) => void; open: (dir: string) => { project: Project; rev: number }; commit: (dir: string, next: Project, note: string) => void }): Record<string, (b: any, url: URL) => unknown> {
	const jobs = new Jobs<ReframeReport>('reframe', deps.emit, 'Another version of this project is already being made.');
	return {
		'POST /api/v2/reframe': (b) => {
			const o = z.object({ dir: z.string(), shape: z.enum(['tall', 'portrait', 'square']).default('tall') }).parse(b), dir = deps.safeDir(o.dir);
			return jobs.start(dir, async ({ log, progress, signal }) => {
				const doc = deps.open(dir), from = activeOf(doc.project), size = SHAPES[o.shape], recordings = recordingsOf(doc.project);
				if (from.width / from.height <= size.width / size.height + 0.05) throw new Error(`This sequence is not wider than ${size.name.toLowerCase()} already (${from.width} × ${from.height}). Open the landscape version first.`);
				if (!from.videoTracks.some((t) => t.clips.length)) throw new Error('There is no picture on this timeline yet.');
				log('Reading the screen');
				// Without the reading pack the frame still follows what moves.
				await ensureScreenText(dir, doc.project).catch(() => undefined);
				invalidateContext(dir);
				if (signal.aborted) throw new Error('cancelled');
				log('Looking where something happens');
				const activity = new Map<string, Activity>();
				for (const [i, r] of recordings.entries()) { activity.set(r, await footageActivity(dir, r).catch(() => ({ step: 0.25, moved: [] }))); progress((i + 1) / recordings.length); }
				if (deps.open(dir).rev !== doc.rev) throw new Error('The timeline changed in the meantime. Start it again; it will be quick.');
				log('Laying everything out for the new frame');
				const list = path.join(dir, 'words.json'), words = existsSync(list) ? (JSON.parse(readFileSync(list, 'utf8')) as { words: TWord[] }).words : [];
				let name = `${from.name} · ${size.name}`; for (let n = 2; doc.project.sequences.some((s) => s.name === name); n++) name = `${from.name} · ${size.name} ${n}`;
				const made = reshaped(doc.project, from.id, size, name, { know: (x) => activity.get(x), lines: textLines(dir, doc.project), words: (s, items) => placeWords(words, s, items) as SaidWord[] });
				deps.commit(dir, made.project, `${size.name} version`);
				return { id: made.id, name, shape: o.shape, moves: made.moves, seconds: Math.round(Math.max(0, ...from.videoTracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))) };
			}, (r) => `“${r.name}” is open. ${r.moves ? `The frame moves ${r.moves} time${r.moves > 1 ? 's' : ''} to follow what happens` : 'The frame stands still'}; your landscape version is unchanged`);
		},
		'POST /api/v2/reframe/status': jobs.status,
		'POST /api/v2/reframe/cancel': jobs.cancel,
	};
}
