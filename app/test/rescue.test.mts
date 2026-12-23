// A power cut, a full drive, a virus scanner: what is damaged by them must not cost anybody a project (server/studio.ts, server/safe-file.ts).
//   node ../node_modules/tsx/dist/cli.mjs test/rescue.test.mts   (from app/)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import { loadContext, savedWords } from '../server/context';
import { readWhole, writeWhole } from '../server/safe-file';
import { loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, writeStudio } from '../server/studio';

const base = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache'); mkdirSync(base, { recursive: true });
const root = mkdtempSync(path.join(base, 'rescue-test-')), warn = console.warn, warned: string[] = []; console.warn = (...a: unknown[]) => { warned.push(a.join(' ')); };
let checks = 0; const same = (a: unknown, b: unknown, what: string) => { assert.deepEqual(a, b, what); checks++; }, ok = (x: unknown, what: string) => { assert.ok(x, what); checks++; };
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T, files = (dir: string, re: RegExp) => readdirSync(dir).filter((f) => re.test(f)).sort();
/** A project with some markers set one after the other; every step is saved. */
const work = (name: string, steps: number) => {
	const dir = path.join(root, name); mkdirSync(dir); writeStudio(dir, emptyProject(name, 1920, 1080, 30));
	let { project, version } = loadStudio(dir);
	const edit = (n: number) => { const next = applySeqOps(project, [{ op: 'add_marker', at: n, name: `m${n}` } as SeqOp]).project; version = saveStudio(dir, next, project, version, 'user', `step ${n}`).version; project = next; };
	for (let i = 1; i <= steps; i++) edit(i);
	return { dir, file: path.join(dir, 'studio.json'), project: () => plain(project), edit };
};
const markers = (p: Project) => p.sequences[0].markers.length;

try {
	// ---- the project file, in every way it can be damaged
	for (const [what, damage] of [['zeros', (t: string) => '\0'.repeat(t.length)], ['cut off', (t: string) => t.slice(0, t.length / 2)], ['empty', () => ''], ['something else', () => '{"version":2}']] as const) {
		const w = work(`p-${what.replace(' ', '-')}`, 12), good = w.project(); writeFileSync(w.file, damage(readFileSync(w.file, 'utf8')));
		const r = loadStudio(w.dir); same([r.rescued, plain(r.project)], [true, good], `${what}: everything is there again`);
		same([files(w.dir, /^studio\.damaged-/).length, JSON.parse(readFileSync(w.file, 'utf8')), loadStudio(w.dir).rescued], [1, good, undefined], `${what}: the damaged file is kept, the new one is whole`);
		const undone = stepStudioHistory(r.project, restoreStudioHistory(w.dir), 'undo')!; same(markers(undone), 11, `${what}: and the last step can still be undone`);
	}
	// ---- gone altogether
	const gone = work('gone', 5), was = gone.project(); rmSync(gone.file); same(plain(loadStudio(gone.dir).project), was, 'a missing project file, instead of an empty project');

	// ---- a damaged step: rescued up to it, and a healthy project opens anyway
	const step = work('step', 9); loadStudio(step.dir); step.edit(10); step.edit(11); step.edit(12); writeFileSync(path.join(step.dir, 'history2', '000011.patch.json'), '\0\0\0\0');
	same(markers(loadStudio(step.dir).project), 12, 'one damaged step does not matter while the project is whole'); same(restoreStudioHistory(step.dir).undo.map((e) => e.n), [12], 'only what came after it can be undone');
	for (const f of files(path.join(step.dir, 'history2'), /^base/)) if (f !== 'base.9.json') rmSync(path.join(step.dir, 'history2', f));
	writeFileSync(step.file, 'x'); same(markers(loadStudio(step.dir).project), 10, 'if both are damaged, it goes back to the last step that is whole');

	// ---- opened often, for weeks: two copies are kept, no more
	const long = work('long', 1); for (let i = 2; i < 8; i++) { loadStudio(long.dir); long.edit(i); } loadStudio(long.dir);
	same(files(path.join(long.dir, 'history2'), /^base/), ['base.6.json', 'base.7.json'], 'the last two copies'); same(files(long.dir, /tmp$/), [], 'nothing left over');
	writeFileSync(path.join(long.dir, 'history2', 'base.7.json'), 'x'); writeFileSync(long.file, 'x'); same(markers(loadStudio(long.dir).project), 7, 'the older copy helps when the newer one is damaged, too');

	// ---- nothing left to go by: it says so, and touches nothing
	const lost = work('lost', 2); rmSync(path.join(lost.dir, 'history2'), { recursive: true }); writeFileSync(lost.file, 'x');
	assert.throws(() => loadStudio(lost.dir), /The project file is damaged and can't be read/); same(readFileSync(lost.file, 'utf8'), 'x', 'left as it is');

	// ---- transcript and readings: made again, so they never stand in the way
	const words = work('words', 1); writeFileSync(path.join(words.dir, 'words.json'), '{"words": [{"text": "Hel'); writeFileSync(path.join(words.dir, 'ocr.json'), '\0\0');
	same([loadContext(words.dir).words, savedWords(words.dir)], [[], null], 'a damaged transcript is no transcript'); same(readWhole(path.join(words.dir, 'nothing.json')), null, 'nor is a missing one');

	// ---- somebody else is reading the file at this moment
	const held = path.join(root, 'held.json'); writeFileSync(held, 'old');
	const reader = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${held}', 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('open'); Start-Sleep -Milliseconds 500; $f.Close()`], { windowsHide: true });
	await new Promise<void>((r) => reader.stdout.once('data', () => r())); const t = Date.now(); writeWhole(held, 'new'); ok(Date.now() - t > 100, 'it had to wait'); same(readFileSync(held, 'utf8'), 'new', 'saved as soon as the other one is done');
	same(files(root, /tmp$/), [], 'nothing left over'); assert.throws(() => writeWhole(path.join(root, 'no such folder', 'x.json'), 'x')); checks++; ok(!existsSync(path.join(root, 'no such folder')), 'and what cannot be written says so');
	ok(warned.some((x) => /was damaged/.test(x)), 'it stands in the log');
	console.log(`Damaged files: ${checks} checks passed`);
} finally { console.warn = warn; rmSync(root, { recursive: true, force: true }); }
