import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { StyleInputs } from '../shared/style';
import type { Project } from '@cls/engine/src/seq/schema';
import type { ExportOptions } from '@cls/engine/scripts/lib/pipeline2';
import { applySeqOps, type SeqNote, type SeqOp } from '../shared/seqops';
import { getCacheDir, getProjectsDir, getStudioRoot } from '../shared/app-paths';
import type { IntentPlan } from '../shared/intents';
import type { AssistantResult } from '../server/intent-assistant';
import type { ExportJobStatus } from '../server/export-jobs';
import { createProject, kindOf, listMedia, sanitizeName, type NewProjectArgs } from '../server/media';
import { listStudioProjects, loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, studioHistoryEntries } from '../server/studio';

export type Snapshot = { project: Project; rev: string; expectedRev?: number };
type Change = { ops?: SeqOp[]; notes: SeqNote[]; summaries?: string[]; checks?: string[]; rev: Snapshot['rev']; dryRun: boolean; applied: number };
type RemoteChange = Omit<Change, 'rev'> & { version: string };
type Authorship = 'ai' | 'user';
type Route = 'local' | 'cloud';
type EditOptions = { dryRun: boolean; note?: string };

const home = getStudioRoot();
const projectsRoot = getProjectsDir();
const currentFile = path.join(getCacheDir(), 'cls', 'current.json');
const headers = { 'X-Studio': '1' };
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const samePath = (a: string, b: string) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

export function projectDirectory(input?: string) {
	const saved = existsSync(currentFile) && !input && !process.env.CLS_PROJECT
		? (JSON.parse(readFileSync(currentFile, 'utf8')) as { dir?: string }).dir : undefined;
	const target = input || process.env.CLS_PROJECT || saved;
	if (!target) throw new Error('Choose a project with cls open or --project.');
	const root = realpathSync(projectsRoot);
	const local = path.resolve(target);
	const dir = realpathSync(existsSync(local) ? local : path.join(root, target));
	const rel = path.relative(root, dir);
	if (!rel || rel.startsWith('..' + path.sep) || rel === '..' || path.isAbsolute(rel)) throw new Error('Choose a project inside the Studio projects directory.');
	if (!existsSync(path.join(dir, 'studio.json')) && !existsSync(path.join(dir, 'edd.json'))) throw new Error('This folder is missing its Studio project file.');
	return dir;
}

export function setCurrentProject(dir: string) {
	mkdirSync(path.dirname(currentFile), { recursive: true });
	const temp = currentFile + '.' + randomUUID() + '.tmp';
	writeFileSync(temp, JSON.stringify({ dir }));
	renameSync(temp, currentFile);
}

async function json<T>(response: Response): Promise<T> {
	const value = await response.json().catch(() => null);
	if (!response.ok || value?.error) throw new Error(value?.error || 'Studio returned HTTP ' + response.status);
	if (value === null) throw new Error('Studio returned an unreadable response.');
	return value;
}

export async function connectStudio() {
	const port = Number(process.env.CLS_WEB_PORT ?? 4173);
	if (!Number.isInteger(port) || port <= 0 || port > 65535 || port === 8080) throw new Error('Choose a Studio port other than 8080.');
	const origin = 'http://127.0.0.1:' + port;
	let response: Response;
	try { response = await fetch(origin + '/api/v2/cli', { headers, signal: AbortSignal.timeout(1800) }); }
	catch (error) {
		if ((error as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED') return new StudioClient();
		throw new Error('Could not check the local Studio server. ' + messageOf(error));
	}
	const match = await json<{ api: number; projects: string }>(response);
	if (match.api !== 1 || !samePath(path.resolve(match.projects), projectsRoot)) throw new Error('The local Studio server uses a different project root or CLI API version.');
	return new StudioClient(origin);
}

export class StudioClient {
	constructor(private readonly origin?: string) {}

	get mode() { return this.origin ? 'server' : 'standalone'; }

	private async post<T>(route: string, body: unknown): Promise<T> {
		return json<T>(await fetch(this.origin + route, {
			method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
		}));
	}

	/** Directs a film in the running editor and waits for it. */
	async film(dir: string, input: Record<string, unknown>) {
		const job = await this.wait<{ seconds?: number; scenes?: number; plan?: string }>('/api/v2/film', dir, input);
		return { state: job.state, seconds: job.seconds, scenes: job.scenes, plan: job.plan, message: job.step };
	}

	/** Edits the recording on the timeline in the running editor and waits for it. */
	async autoEdit(dir: string, input: Record<string, unknown>) {
		const job = await this.wait<{ report?: unknown }>('/api/v2/auto-edit', dir, input);
		return { state: job.state, message: job.step, report: job.report };
	}

	/** A vertical, portrait or square copy of the open sequence, or music for it. */
	async job(route: 'reframe' | 'score', dir: string, input: Record<string, unknown>) {
		const job = await this.wait<{ report?: unknown }>(`/api/v2/${route}`, dir, input);
		return { state: job.state, message: job.step, report: job.report };
	}

	/** Draws the graphics the AI placed again in the style the project has. */
	async restyle(dir: string, inputs: StyleInputs) {
		if (!this.origin) throw new Error('Start Chumps Lab Studio first: the running editor does this work.');
		return this.post<{ style: string; redrawn: number; removed: number; kept: number; version: number }>('/api/v2/style/apply', { dir, inputs });
	}

	/** A job of the running editor, followed to its end; each step goes to stderr. */
	private async wait<T>(route: string, dir: string, input: Record<string, unknown>) {
		if (!this.origin) throw new Error('Start Chumps Lab Studio first: the running editor does this work.');
		const { jobId } = await this.post<{ jobId: string }>(route, { dir, ...input });
		type Status = { state: string; step: string; log: string[]; message?: string } & T;
		for (let shown = 0, missed = 0; ;) {
			// The editor can be too busy to answer for a moment (or close an idle connection): that is not the end of the job.
			const job = await this.post<Status>(`${route}/status`, { jobId }).catch((error: unknown) => { if (++missed > 20 || !/fetch failed|terminated/i.test(messageOf(error))) throw error; return null; });
			if (!job) { await new Promise((resolve) => setTimeout(resolve, 1500)); continue; }
			missed = 0;
			for (; shown < job.log.length; shown++) console.error(job.log[shown]);
			if (job.state !== 'running') { if (job.state !== 'done') throw new Error(job.message ?? job.state); return job; }
			await new Promise((resolve) => setTimeout(resolve, 1000));
		}
	}

	async projects() {
		if (!this.origin) return listStudioProjects(projectsRoot);
		return json<ReturnType<typeof listStudioProjects>>(await fetch(this.origin + '/api/v2/projects', { headers }));
	}

	async open(dir: string): Promise<Snapshot> {
		if (this.origin) {
			const result = await this.post<{ project: Project; rev: number; version: string }>('/api/v2/open', { dir });
			return { project: result.project, rev: result.version, expectedRev: result.rev };
		}
		const loaded = loadStudio(dir);
		return { project: loaded.project, rev: loaded.version };
	}

	async create(args: NewProjectArgs, source?: string) {
		if (source && (!kindOf(source) || !statSync(source).isFile())) throw new Error('Choose a supported media file.');
		const dir = this.origin ? (await this.post<{ dir: string }>('/api/projects/new', args)).dir : createProject(projectsRoot, args);
		if (!source) return { dir, snapshot: await this.open(dir), items: [] };
		if (this.origin) {
			const params = new URLSearchParams({ dir, name: sanitizeName(path.basename(source)) });
			const upload = await fetch(this.origin + '/api/media/upload?' + params, {
				method: 'POST', headers: { ...headers, 'Content-Length': String(statSync(source).size) }, duplex: 'half',
				body: createReadStream(source) as unknown as BodyInit,
			} as RequestInit & { duplex: 'half' });
			const { path: uploaded } = await json<{ path: string }>(upload);
			const { ids } = await this.post<{ ids: string[] }>('/api/v2/import', { dir, paths: [uploaded] });
			return { dir, snapshot: await this.open(dir), items: ids };
		}
		const name = sanitizeName(path.basename(source));
		copyFileSync(source, path.join(dir, 'media', name), constants.COPYFILE_EXCL);
		const item = (await listMedia(dir)).find((file) => file.name === name);
		if (!item) throw new Error('Studio could not import the media.');
		const snapshot = await this.open(dir);
		const id = 'i1';
		await this.ops(dir, snapshot, [{ op: 'add_item', item: {
			id, name: item.name, kind: item.kind, path: item.path, duration: item.duration, width: item.width,
			height: item.height, fps: item.fps, hasAudio: item.hasAudio, hasVideo: item.kind !== 'audio',
		} }], { dryRun: false, note: 'Imported media' });
		return { dir, snapshot: await this.open(dir), items: [id] };
	}

	async ops(dir: string, snapshot: Snapshot, ops: SeqOp[], options: EditOptions, author: Authorship = 'user'): Promise<Change> {
		if (this.origin) {
			const result = await this.post<RemoteChange>('/api/v2/ops', { dir, ops, author, expectedRev: snapshot.expectedRev, ...options });
			return { notes: result.notes, rev: result.version, dryRun: result.dryRun, applied: result.dryRun ? 0 : result.applied };
		}
		const result = applySeqOps(snapshot.project, ops, author);
		const failure = result.notes.find((note) => !note.ok);
		if (failure) throw new Error(failure.message);
		const rev = options.dryRun ? snapshot.rev : saveStudio(dir, result.project, snapshot.project, snapshot.rev, author, options.note ?? result.notes.map((n) => n.message).join(' · ')).version;
		return { notes: result.notes, rev, dryRun: options.dryRun, applied: options.dryRun ? 0 : ops.length };
	}

	async plan(dir: string, snapshot: Snapshot, plan: IntentPlan, options: EditOptions, time?: number): Promise<Change> {
		if (this.origin) {
			const result = await this.post<RemoteChange>('/api/v2/intents', { dir, steps: plan.steps, expectedRev: snapshot.expectedRev, time, ...options });
			return { ops: result.ops, notes: result.notes, summaries: result.summaries, checks: result.checks, rev: result.version, dryRun: result.dryRun, applied: result.applied };
		}
		const { previewIntentPlan } = await import('../server/intent-compiler');
		const { project, ops, notes, summaries, checks } = await previewIntentPlan(snapshot.project, plan, { dir, time });
		const rev = options.dryRun ? snapshot.rev : saveStudio(dir, project, snapshot.project, snapshot.rev, 'ai', options.note ?? summaries.join(' · ')).version;
		return { ops, notes, summaries, checks, rev, dryRun: options.dryRun, applied: options.dryRun ? 0 : ops.length };
	}

	async history(dir: string, limit: number) {
		if (this.origin) return this.post<{ entries: unknown[]; canUndo: number; canRedo: number }>('/api/v2/history', { dir, limit });
		const entries = studioHistoryEntries(dir, limit).map(({ n, ts, author, note, action }) => ({ n, ts, author, note, action: action ?? 'edit' }));
		const history = restoreStudioHistory(dir);
		return { entries, canUndo: history.undo.length, canRedo: history.redo.length };
	}

	/** What the last edit changed, piece by piece; with `reject`, that edit without those pieces, as one undo step. */
	async review(dir: string, snapshot: Snapshot, input?: { reject: string[]; lock: string[]; keepAudio: boolean }) {
		if (this.origin) {
			if (!input) return this.post<{ note: string; whole?: string; list: { id: string; kind: string; at: number; end: number; title: string; detail: string }[] }>('/api/v2/review', { dir });
			const done = await this.post<{ kept: number; total: number; note: string; version: string }>('/api/v2/review/apply', { dir, expectedRev: snapshot.expectedRev, ...input });
			return { kept: done.kept, total: done.total, note: done.note, rev: done.version };
		}
		const [{ decide, ReviewDecision, statesOf }, { review }, { loadContext }] = await Promise.all([import('../server/review'), import('../shared/review'), import('../server/context')]), states = statesOf(snapshot.project, restoreStudioHistory(dir));
		if (!input) { const list = review(states.before, states.after, loadContext(dir).words); return { note: states.note, whole: list.whole, list: list.items.map(({ id, kind, at, end, title, detail }) => ({ id, kind, at, end, title, detail })) }; }
		const done = await decide(dir, states, ReviewDecision.parse({ dir, expectedRev: 0, ...input })), total = done.list.items.length, note = `${states.note || 'Edit'}, ${done.kept} of ${total} edits`;
		let rev = saveStudio(dir, states.before, snapshot.project, snapshot.rev, 'user', 'undo', 'undo').version;
		if (done.kept) rev = saveStudio(dir, done.project, states.before, rev, 'ai', note).version;
		return { kept: done.kept, total, note, rev };
	}

	async step(dir: string, snapshot: Snapshot, action: 'undo' | 'redo') {
		if (this.origin) {
			const result = await this.post<{ ok: boolean; version: string }>('/api/v2/' + action, { dir, expectedRev: snapshot.expectedRev });
			return { ok: result.ok, rev: result.version };
		}
		const next = stepStudioHistory(snapshot.project, restoreStudioHistory(dir), action);
		if (!next) return { ok: false, rev: snapshot.rev };
		return { ok: true, rev: saveStudio(dir, next, snapshot.project, snapshot.rev, 'user', action, action).version };
	}

	async frame(dir: string, snapshot: Snapshot, time: number, width: number) {
		if (this.origin) {
			const result = await this.post<{ dataUri: string; rev: number }>('/api/v2/frame', { dir, time, width });
			if (result.rev !== snapshot.expectedRev) throw new Error('The project changed before the frame was rendered. Inspect it again.');
			return result.dataUri;
		}
		const { intentFrame } = await import('../server/intent-frame');
		return intentFrame(dir, snapshot.project, time, width);
	}

	async assist(dir: string, snapshot: Snapshot, message: string, time: number, route: Route) {
		if (this.origin) {
			const { rev, ...result } = await this.post<AssistantResult & { rev: number }>('/api/v2/assistant', { dir, message, time, route });
			if (rev !== snapshot.expectedRev) throw new Error('The project changed before the assistant started. Inspect it again.');
			return result;
		}
		const { assistant2 } = await import('../server/assistant2');
		return assistant2({ dir, message, time, route, project: snapshot.project, selection: [] });
	}

	async export(options: ExportOptions) {
		if (!this.origin) {
			const { exportSequence } = await import('@cls/engine/scripts/lib/pipeline2'), { exportPermit } = await import('../server/licence');
			const permit = await exportPermit(options.projectDir, options.sequenceId), result = await exportSequence({ ...options, mark: permit.mark, log: console.error });
			await permit.finished();
			if (permit.note) console.error('notice: ' + permit.note);
			return result;
		}
		const name = options.out ? 'cls-' + randomUUID() : undefined;
		let result = await this.post<ExportJobStatus>('/api/v2/export', {
			...options, dir: options.projectDir, seq: options.sequenceId, name, async: true,
		});
		const jobId = result.jobId;
		if (!jobId) throw new Error('Studio did not return an export job ID.');
		console.error('Export job ' + jobId);
		let progress = '';
		let notice: string | null = null;
		for (;;) {
			const next = result.done + '/' + result.total;
			if (result.total && next !== progress) console.error('progress: ' + next);
			if (result.notice && result.notice !== notice) console.error('notice: ' + result.notice);
			progress = next;
			notice = result.notice;
			if (result.state !== 'running') break;
			await delay(650);
			result = await json<ExportJobStatus>(await fetch(this.origin + '/api/v2/export/' + jobId, { headers, signal: AbortSignal.timeout(10000) }));
		}
		if (result.state !== 'done' || !result.output) throw new Error(result.message ?? 'Export failed.');
		const source = result.output;
		const reportPath = source + '.report.json';
		const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown> : {};
		const output = options.out ? path.resolve(options.out) : source;
		if (!samePath(output, source)) {
			mkdirSync(path.dirname(output), { recursive: true });
			copyFileSync(source, output);
			writeFileSync(output + '.report.json', JSON.stringify({ ...report, output }, null, 1));
			unlinkSync(source);
			if (existsSync(reportPath)) unlinkSync(reportPath);
		}
		return { ...report, jobId, output, notice: result.notice ?? report.notice };
	}
}
