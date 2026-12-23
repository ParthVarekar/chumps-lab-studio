// What can be undone after a project was worked on for weeks (server/studio.ts): read from the end, and the same as reading all of it.
//   node ../node_modules/tsx/dist/cli.mjs test/history.test.mts   (from app/)
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { restoreStudioHistory, UNDO_STEPS, updateStudioHistory, type StudioHistory } from '../server/studio';

const base = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache'); mkdirSync(base, { recursive: true });
const root = mkdtempSync(path.join(base, 'history-test-'));
type Step = Parameters<typeof updateStudioHistory>[1];
let seed = 7, checks = 0; const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const numbers = (h: StudioHistory) => [h.undo.map((e) => e.n), h.redo.map((e) => e.n)];
const all = (steps: Step[]) => { const h: StudioHistory = { undo: [], redo: [] }; for (const s of steps) updateStudioHistory(h, s); return h; };
/** Weeks of work: edits, with runs of undo and redo in between. `old`: how many of the first steps cannot be undone. */
function work(count: number, how: { undo: number; run: number; old?: number }): Step[] {
	const steps: Step[] = [], h: StudioHistory = { undo: [], redo: [] };
	const add = (action: Step['action']) => { const n = steps.length + 1, s = { n, ts: '', author: 'user', note: `${n}`, action, patch: [], ...(n <= (how.old ?? 0) ? {} : { inverse: [] }) } as unknown as Step; steps.push(s); updateStudioHistory(h, s); };
	while (steps.length < count) { if (rand(100) >= how.undo || !h.undo.length) { add('edit'); continue; } for (let i = rand(how.run); i >= 0 && h.undo.length && steps.length < count; i--) add('undo'); for (let i = rand(how.run); i >= 0 && h.redo.length && steps.length < count; i--) add('redo'); }
	return steps;
}

try {
	let project = 0;
	for (const [count, how] of [[3, { undo: 0, run: 1 }], [299, { undo: 5, run: 3 }], [301, { undo: 0, run: 1 }], [900, { undo: 6, run: 4 }], [900, { undo: 30, run: 40 }], [900, { undo: 2, run: 260 }], [700, { undo: 10, run: 5, old: 600 }], [700, { undo: 45, run: 3 }]] as const) {
		const dir = path.join(root, `p${project++}`), steps = work(count, how), files = path.join(dir, 'history2'); mkdirSync(files, { recursive: true });
		for (const s of steps) writeFileSync(path.join(files, `${String(s.n).padStart(6, '0')}.patch.json`), JSON.stringify(s));
		// The same whatever part is read first, and at many points of the work.
		for (let end = steps.length; end > 0 && end > steps.length - 120; end -= 15) {
			const want = numbers(all(steps.slice(0, end)));
			for (const read of [1, 7, 60, 400]) { assert.deepEqual(numbers(restoreStudioHistory(dir, read)), want, `${count} steps, ${JSON.stringify(how)}, up to ${end}, reading ${read}`); checks++; }
			assert.ok(want[0].length <= UNDO_STEPS);
			for (let n = end; n > end - 15 && n > 0; n--) rmSync(path.join(files, `${String(n).padStart(6, '0')}.patch.json`));
		}
	}
	// How long opening takes no longer depends on how long somebody worked on it.
	const dir = path.join(root, 'long'), files = path.join(dir, 'history2'); mkdirSync(files, { recursive: true });
	for (const s of work(4000, { undo: 5, run: 3 })) writeFileSync(path.join(files, `${String(s.n).padStart(6, '0')}.patch.json`), JSON.stringify(s));
	const t = performance.now(), h = restoreStudioHistory(dir), some = performance.now() - t, u = performance.now(); assert.deepEqual(numbers(h), numbers(restoreStudioHistory(dir, 1e9))); const every = performance.now() - u; checks++;
	assert.ok(h.undo.length > 250 && some < every / 2, `${some.toFixed(0)} of ${every.toFixed(0)} ms`); checks++;
	console.log(`What can be undone: ${checks} checks passed (4000 steps: ${some.toFixed(0)} ms, all of them would take ${every.toFixed(0)} ms)`);
} finally { rmSync(root, { recursive: true, force: true }); }
