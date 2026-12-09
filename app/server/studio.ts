/**
 * v2 projects on disk: `<project>/studio.json` (Premiere-style project: items, bins, sequences of tracks).
 * The first time a v1 project is opened its `edd.json` is migrated (and kept untouched as the backup).
 * Every change is saved with a JSON-Patch record in `history2/`, like v1's history.
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { applyPatch, compare, type Operation } from 'fast-json-patch';
import { Edd } from '@cls/engine/src/edd/schema';
import { emptyProject, migrateEdd, type Probe } from '@cls/engine/src/seq/migrate';
import { Project } from '@cls/engine/src/seq/schema';
import { kindOf, probe } from './media';

export const STUDIO_FILE = 'studio.json';
type Author = 'user' | 'ai';
type HistoryAction = 'edit' | 'undo' | 'redo';
type HistoryEntry = { n: number; ts: string; author: Author; note: string; patch: Operation[]; inverse?: Operation[]; action?: HistoryAction };
export type StudioHistory = { undo: HistoryEntry[]; redo: HistoryEntry[] };
const historyPath = (dir: string) => path.join(dir, 'history2');
const recordName = (n: number) => String(n).padStart(6, '0') + '.patch.json';
const fingerprint = (json: string) => createHash('sha256').update(json).digest('hex');

/** Concurrent Studio processes and direct CLI writers share this exclusive file. */
function withStudioLock<T>(dir: string, action: () => T): T {
	const lock = path.join(dir, '.studio.lock');
	let fd: number;
	try { fd = openSync(lock, 'wx'); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('Studio project is locked by another edit. Retry shortly. Lock: ' + lock);
		throw error;
	}
	try {
		writeFileSync(fd, String(process.pid));
		return action();
	} finally {
		closeSync(fd);
		unlinkSync(lock);
	}
}

export function studioRevision(dir: string): string | undefined {
	const info = statSync(path.join(dir, STUDIO_FILE), { bigint: true, throwIfNoEntry: false });
	return info && `${info.ino}:${info.mtimeNs}:${info.size}`;
}

function recoverPending(dir: string) {
	const pending = path.join(historyPath(dir), '.pending');
	if (!existsSync(pending)) return;
	const { entry, after } = JSON.parse(readFileSync(pending, 'utf8')) as { entry: HistoryEntry; after: string };
	const studio = path.join(dir, STUDIO_FILE);
	if (existsSync(studio) && fingerprint(readFileSync(studio, 'utf8')) === after) finishHistory(dir, pending, entry);
	else unlinkSync(pending);
}

function finishHistory(dir: string, pending: string, entry: HistoryEntry) {
	const file = path.join(historyPath(dir), recordName(entry.n));
	const temp = file + '.tmp';
	writeFileSync(temp, JSON.stringify(entry, null, 1));
	renameSync(temp, file);
	unlinkSync(pending);
}

export function probeFor(dir: string) {
	return (rel: string): Probe | null => {
		const file = path.join(dir, rel);
		const kind = kindOf(rel);
		if (!kind || !path.resolve(file).startsWith(path.resolve(dir) + path.sep) || !existsSync(file)) return null;
		try { const p = probe(file, kind); return { kind, duration: p.duration, width: p.width, height: p.height, fps: p.fps, hasAudio: p.hasAudio }; } catch { return null; }
	};
}

const projectName = (dir: string) => {
	const meta = path.join(dir, 'project.json');
	try { const n = JSON.parse(readFileSync(meta, 'utf8')).name; if (typeof n === 'string' && n.trim()) return n.trim(); } catch { /* no metadata */ }
	return path.basename(dir);
};

export function listStudioProjects(root: string) {
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => {
		const dir = path.join(root, entry.name);
		const file = [STUDIO_FILE, 'edd.json'].map((name) => path.join(dir, name)).find(existsSync);
		return file ? [{ dir, name: projectName(dir), modified: statSync(file).mtimeMs }] : [];
	}).sort((a, b) => b.modified - a.modified);
}

/** Load (or create by migration) the v2 project of a folder. */
export function loadStudio(dir: string): { project: Project; migrated: boolean; version: string } {
	return withStudioLock(dir, () => {
		recoverPending(dir);
		return loadOrMigrateStudio(dir);
	});
}

function loadOrMigrateStudio(dir: string) {
	const file = path.join(dir, STUDIO_FILE);
	const version = studioRevision(dir);
	if (version) return { project: Project.parse(JSON.parse(readFileSync(file, 'utf8'))), migrated: false, version };
	const eddFile = path.join(dir, 'edd.json');
	let project: Project;
	if (existsSync(eddFile)) project = migrateEdd(Edd.parse(JSON.parse(readFileSync(eddFile, 'utf8'))), projectName(dir), probeFor(dir));
	else project = emptyProject(projectName(dir), 1920, 1080, 30);
	return { project, migrated: true, version: writeStudioJson(dir, JSON.stringify(project, null, 1)) };
}

export function writeStudio(dir: string, project: Project) {
	return withStudioLock(dir, () => {
		recoverPending(dir);
		return writeStudioJson(dir, JSON.stringify(project, null, 1));
	});
}

function writeStudioJson(dir: string, json: string) {
	const tmp = path.join(dir, `${STUDIO_FILE}.tmp`);
	writeFileSync(tmp, json);
	renameSync(tmp, path.join(dir, STUDIO_FILE));
	return studioRevision(dir)!;
}

export function saveStudio(dir: string, project: Project, previous: Project, version: string, author: Author, note: string, action: HistoryAction = 'edit') {
	return withStudioLock(dir, () => {
		recoverPending(dir);
		if (studioRevision(dir) !== version) throw new Error('The project changed after this preview. Create a new preview.');
		// Patch only values that exist in the disk representation. Optional fields whose value is undefined
		// are omitted by JSON and would otherwise produce invalid inverse remove operations after reopening.
		const json = JSON.stringify(project, null, 1);
		const after = JSON.parse(json);
		const before = JSON.parse(JSON.stringify(previous));
		const patch = compare(before, after);
		if (!patch.length) return { version, entry: null };
		const historyDir = historyPath(dir);
		mkdirSync(historyDir, { recursive: true });
		const latest = historyNumbers(dir).at(-1) ?? 0;
		const entry: HistoryEntry = { n: latest + 1, ts: new Date().toISOString(), author, note, action, patch, inverse: compare(after, before) };
		const pending = path.join(historyDir, '.pending');
		writeFileSync(pending + '.tmp', JSON.stringify({ entry, after: fingerprint(json) }));
		renameSync(pending + '.tmp', pending);
		const next = writeStudioJson(dir, json);
		finishHistory(dir, pending, entry);
		return { version: next, entry };
	});
}

function historyNumbers(dir: string) {
	const root = historyPath(dir);
	return existsSync(root) ? readdirSync(root).flatMap((file) => {
		const match = /^(\d+)\.patch\.json$/.exec(file);
		return match ? [Number(match[1])] : [];
	}).sort((a, b) => a - b) : [];
}

export function studioHistoryEntries(dir: string, limit?: number): HistoryEntry[] {
	const numbers = historyNumbers(dir);
	return (limit === undefined ? numbers : numbers.slice(-limit)).map((n) => {
		const value = JSON.parse(readFileSync(path.join(historyPath(dir), recordName(n)), 'utf8')) as HistoryEntry | { entry: HistoryEntry };
		return 'entry' in value ? value.entry : value;
	});
}

export function updateStudioHistory(history: StudioHistory, entry: HistoryEntry) {
	if (entry.action === 'undo') {
		const previous = history.undo.pop();
		if (previous) history.redo.push(previous);
	} else if (entry.action === 'redo') {
		const previous = history.redo.pop();
		if (previous) history.undo.push(previous);
	} else {
		history.redo.length = 0;
		if (entry.inverse) history.undo.push(entry);
		else history.undo.length = 0; // A legacy record does not contain enough information to undo it.
		if (history.undo.length > 300) history.undo.shift();
	}
}

export function restoreStudioHistory(dir: string): StudioHistory {
	const history: StudioHistory = { undo: [], redo: [] };
	for (const entry of studioHistoryEntries(dir)) updateStudioHistory(history, entry);
	return history;
}

export function stepStudioHistory(project: Project, history: StudioHistory, action: 'undo' | 'redo') {
	const entry = history[action].at(-1);
	const patch = action === 'undo' ? entry?.inverse : entry?.patch;
	if (!patch) return undefined;
	try { return Project.parse(applyPatch(project, patch, true, false).newDocument); }
	catch { throw new Error('Cannot ' + action + ' history entry ' + entry!.n + '. The saved patch does not match the project.'); }
}

/** Generate the new project after a v1 re-plan. Keep the prior project for the caller's undo/history path. */
export function remigrate(dir: string, snapshot: { project: Project; version: string } = loadStudio(dir)): Project {
	const eddFile = path.join(dir, 'edd.json');
	const project = migrateEdd(Edd.parse(JSON.parse(readFileSync(eddFile, 'utf8'))), projectName(dir), probeFor(dir));
	writeFileSync(path.join(dir, `studio.before-replan-${Date.now()}.json`), JSON.stringify(snapshot.project, null, 1));
	saveStudio(dir, project, snapshot.project, snapshot.version, 'ai', 're-plan');
	return project;
}
