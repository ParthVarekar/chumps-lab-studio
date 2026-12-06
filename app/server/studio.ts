/**
 * v2 projects on disk: `<project>/studio.json` (Premiere-style project: items, bins, sequences of tracks).
 * The first time a v1 project is opened its `edd.json` is migrated (and kept untouched as the backup).
 * Every change is saved with a JSON-Patch record in `history2/`, like v1's history.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Edd } from '@cls/engine/src/edd/schema';
import { emptyProject, migrateEdd, type Probe } from '@cls/engine/src/seq/migrate';
import { Project } from '@cls/engine/src/seq/schema';
import { kindOf, probe } from './media';

export const STUDIO_FILE = 'studio.json';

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

/** Load (or create by migration) the v2 project of a folder. */
export function loadStudio(dir: string): { project: Project; migrated: boolean } {
	const file = path.join(dir, STUDIO_FILE);
	if (existsSync(file)) return { project: Project.parse(JSON.parse(readFileSync(file, 'utf8'))), migrated: false };
	const eddFile = path.join(dir, 'edd.json');
	let project: Project;
	if (existsSync(eddFile)) project = migrateEdd(Edd.parse(JSON.parse(readFileSync(eddFile, 'utf8'))), projectName(dir), probeFor(dir));
	else project = emptyProject(projectName(dir), 1920, 1080, 30);
	writeStudio(dir, project);
	return { project, migrated: true };
}

export function writeStudio(dir: string, project: Project) {
	const tmp = path.join(dir, `${STUDIO_FILE}.tmp`);
	writeFileSync(tmp, JSON.stringify(project, null, 1));
	renameSync(tmp, path.join(dir, STUDIO_FILE));
}

export function saveStudio(dir: string, project: Project, patch: unknown[], author: 'user' | 'ai', note: string) {
	const historyDir = path.join(dir, 'history2');
	mkdirSync(historyDir, { recursive: true });
	const n = readdirSync(historyDir).filter((f) => f.endsWith('.patch.json')).length + 1;
	writeFileSync(path.join(historyDir, `${String(n).padStart(6, '0')}.patch.json`), JSON.stringify({ n, ts: new Date().toISOString(), author, note, patch }, null, 1));
	writeStudio(dir, project);
}

/** Re-run the migration from edd.json (after an AI re-plan rewrote it). The previous studio.json is kept as a backup. */
export function remigrate(dir: string): Project {
	const file = path.join(dir, STUDIO_FILE);
	if (existsSync(file)) renameSync(file, path.join(dir, `studio.before-replan-${statSync(file).mtimeMs.toFixed(0)}.json`));
	return loadStudio(dir).project;
}
