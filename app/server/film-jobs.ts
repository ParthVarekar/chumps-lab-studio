/** Directing a film as a background job of the editor: read the pictures, write the plan, record, build it in a sequence of its own. */
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Project } from '@cls/engine/src/seq/schema';
import { FilmPlan } from '../shared/film';
import type { SeqNote, SeqOp } from '../shared/seqops';
import { binOps, buildFilm, clock, soundSet, type FilmReport } from './film';
import { directFilm } from './film-director';
import { filmLibrary } from './film-library';

type Handler = (body: any) => unknown;
export interface FilmJob { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; log: string[]; startedAt: number; seconds?: number; scenes?: number; plan?: string; message?: string }

const Start = z.object({
	dir: z.string(), brief: z.string().min(12, 'Say in a sentence or two what the film is about.').max(4000), facts: z.array(z.string().max(300)).max(40).default([]),
	seconds: z.number().min(30).max(420).default(90), name: z.string().min(1).max(28).default('Chumps Lab Studio'), link: z.string().max(50).optional(),
	items: z.array(z.string()).max(24).optional(), route: z.enum(['local', 'cloud']).optional(), plan: z.unknown().optional().describe('a finished plan: skips the writing'), planOnly: z.boolean().default(false),
});
const jobs = new Map<string, { job: FilmJob; cancelled: boolean }>();

/** Adds the film routes to the editor's API. They use the same open, import and ops calls as everything else. */
export function filmRoutes(routes: Record<string, Handler>, deps: { safeDir: (d: string) => string; emit: (e: unknown) => void }): Record<string, Handler> {
	const call = async <T,>(route: string, body: unknown) => (await routes[`POST ${route}`](body)) as T;
	const run = async (id: string, input: z.infer<typeof Start>, dir: string) => {
		const entry = jobs.get(id)!, { job } = entry;
		const log = (line: string) => {
			if (entry.cancelled) throw new Error('cancelled');
			job.step = line; job.log.push(line); if (job.log.length > 300) job.log.shift();
			deps.emit({ type: 'film', jobId: id, state: 'progress', step: line });
		};
		try {
			const open = async () => (await call<{ project: Project }>('/api/v2/open', { dir })).project;
			const library = await filmLibrary(dir, await open(), { items: input.items, route: input.route, log });
			if (!Object.keys(library.media).length) throw new Error('This project has no pictures or recordings to show. Import some screenshots or a screen recording first.');
			const work = path.join(dir, 'film');
			mkdirSync(work, { recursive: true });
			let plan = input.plan ? FilmPlan.parse(input.plan) : undefined;
			if (!plan) {
				log('Writing the film');
				const made = await directFilm({ brief: input.brief, facts: input.facts, library, seconds: input.seconds, name: input.name, link: input.link, route: input.route, log });
				plan = made.plan;
				writeFileSync(path.join(work, 'notes.json'), JSON.stringify({ outline: made.outline, notes: made.notes, issues: made.issues, seconds: made.seconds, ms: made.ms }, null, 1));
			}
			job.plan = path.join(work, 'plan.json');
			writeFileSync(job.plan, JSON.stringify(plan, null, 1));
			writeFileSync(path.join(work, 'library.json'), JSON.stringify(library, null, 1));
			if (!input.planOnly) {
				log('Recording the voice');
				const now = await open(), seq = now.sequences.find((s) => s.id === now.activeSequence)!, apply = async (ops: SeqOp[], note: string) => (await call<{ notes: SeqNote[] }>('/api/v2/ops', { dir, ops, note, author: 'ai' })).notes;
				// The film gets its own sequence: whatever is on the current timeline stays as it is.
				await apply([{ op: 'new_sequence', name: plan.title, width: seq.width, height: seq.height, fps: seq.fps, activate: true } as SeqOp], `New sequence: ${plan.title}`);
				const report: FilmReport = await buildFilm({ plan, library, dir, fps: seq.fps, log, studio: { open, importMedia: async (paths) => { await call('/api/v2/import', { dir, paths }); }, apply } });
				const errors = report.issues.filter((i) => i.level === 'error');
				if (errors.length) throw new Error(`The plan has ${errors.length} problem${errors.length > 1 ? 's' : ''}: ${errors.slice(0, 3).map((e) => `${e.beat}: ${e.message}`).join(' ')}`);
				job.seconds = report.duration; job.scenes = report.scenes;
			}
			job.state = 'done';
			job.step = input.planOnly ? 'The plan is written' : `${clock(job.seconds!)} of film in ${job.scenes} scenes, in its own sequence`;
			deps.emit({ type: 'film', jobId: id, state: 'done', step: job.step });
		} catch (e) {
			job.state = entry.cancelled ? 'cancelled' : 'failed';
			job.message = job.step = entry.cancelled ? 'Stopped' : e instanceof z.ZodError ? e.issues.map((i) => i.message).join(' ') : e instanceof Error ? e.message : String(e);
			deps.emit({ type: 'film', jobId: id, state: job.state, step: job.step });
		}
	};
	return {
		'POST /api/v2/film': (b) => {
			const input = Start.parse(b), dir = deps.safeDir(input.dir), busy = [...jobs.values()].find((j) => j.job.state === 'running');
			if (busy) throw new Error('A film is already being made. Wait for it, or stop it first.');
			const jobId = randomUUID();
			jobs.set(jobId, { cancelled: false, job: { jobId, dir, state: 'running', step: 'Starting', log: [], startedAt: Date.now() } });
			if (jobs.size > 16) jobs.delete(jobs.keys().next().value!);
			void run(jobId, input, dir);
			return { jobId };
		},
		'POST /api/v2/film/status': (b) => { const j = jobs.get(z.object({ jobId: z.string() }).parse(b).jobId); if (!j) throw new Error('That film job is not known any more.'); return j.job; },
		'POST /api/v2/film/cancel': (b) => { const j = jobs.get(z.object({ jobId: z.string() }).parse(b).jobId); if (j?.job.state === 'running') { j.cancelled = true; j.job.step = 'Stopping after this step'; } return { ok: !!j }; },
		// The sounds that scenes placed by hand use: copied into the project once, then known by their item ids.
		'POST /api/v2/film/sounds': async (b) => {
			const dir = deps.safeDir(z.object({ dir: z.string() }).parse(b).dir), folder = path.join(dir, 'film', 'sounds'), set = await soundSet(folder), media = path.join(dir, 'media', 'film');
			mkdirSync(media, { recursive: true });
			const named = Object.fromEntries(Object.entries(set).map(([role, takes]) => [role, takes.map((t) => {
				const from = path.join(folder, t.file), rel = `media/film/fx-${path.basename(t.file, '.wav')}-${createHash('sha256').update(readFileSync(from)).digest('hex').slice(0, 8)}.wav`;
				if (!existsSync(path.join(dir, rel))) copyFileSync(from, path.join(dir, rel));
				return { path: rel, duration: t.duration };
			})]));
			const find = async () => { const { project } = await call<{ project: Project }>('/api/v2/open', { dir }); return new Map(project.items.map((i) => [i.path?.replace(/\\/g, '/') ?? '', i.id])); };
			let ids = await find();
			const missing = Object.values(named).flat().map((t) => t.path).filter((p) => !ids.has(p));
			if (missing.length) { await call('/api/v2/import', { dir, paths: missing }); ids = await find(); }
			const { project } = await call<{ project: Project }>('/api/v2/open', { dir }), tidy = binOps(project, 'Scene sounds', Object.values(named).flat().map((t) => t.path));
			if (tidy.length) await call('/api/v2/ops', { dir, ops: tidy, note: 'Scene sounds into a bin of their own', author: 'user' });
			return { sounds: Object.fromEntries(Object.entries(named).map(([role, takes]) => [role, takes.flatMap((t) => (ids.has(t.path) ? [{ itemId: ids.get(t.path)!, duration: t.duration }] : []))])) };
		},
		'POST /api/v2/film/plan': (b) => { const file = path.join(deps.safeDir(z.object({ dir: z.string() }).parse(b).dir), 'film', 'plan.json'); return { plan: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null }; },
	};
}
