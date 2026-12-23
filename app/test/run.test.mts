// Running other programs without holding up the editor (server/run.ts).   node ../node_modules/tsx/dist/cli.mjs test/run.test.mts   (from app/)
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '../server/run';

const node = process.execPath, dir = mkdtempSync(path.join(tmpdir(), 'cls-run-')), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
	const ok = await run(node, ['-e', 'process.stdout.write("out"); console.error("frame: 1/2"); console.error("frame: 2/2")'], { line: () => undefined });
	assert.deepEqual([ok.status, ok.stdout.toString(), ok.error], [0, 'out', undefined]);
	const lines: string[] = [];
	await run(node, ['-e', 'process.stderr.write("fra"); setTimeout(() => process.stderr.write("me: 1/2\\nlast\\n"), 60)'], { line: (l) => lines.push(l) });
	assert.deepEqual(lines, ['frame: 1/2', 'last'], 'a line that comes in two pieces is one line');
	assert.equal((await run(node, ['-e', 'process.exit(3)'])).status, 3);
	assert.match(String((await run('no-such-program-at-all', [])).error), /ENOENT/);
	assert.equal((await run('no-such-program-at-all', [])).status, null);

	// The event loop goes on while a program works.
	let ticks = 0;
	const beat = setInterval(() => ticks++, 10);
	await run(node, ['-e', 'const t = Date.now(); while (Date.now() - t < 600);']);
	clearInterval(beat); assert.ok(ticks > 25, `${ticks} ticks`);

	// Stopping one stops what it started: the grandchild would write a file two seconds later.
	const file = path.join(dir, 'late.txt').replace(/\\/g, '/'), grandchild = `setTimeout(() => require('fs').writeFileSync('${file}', 'x'), 2000)`;
	const parent = `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: 'ignore' }); setInterval(() => {}, 1000)`;
	const abort = new AbortController(), going = run(node, ['-e', parent], { signal: abort.signal });
	await wait(700); abort.abort();
	const stopped = await going; assert.equal(stopped.status, null); assert.equal(stopped.error?.message, 'cancelled');
	await wait(2300); assert.ok(!existsSync(file), 'the grandchild went on');
	const late = Date.now(), slow = await run(node, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 300 });
	assert.ok(slow.status === null && /longer than/.test(slow.error!.message) && Date.now() - late < 3000);
	assert.match((await run(node, ['-e', 'process.stdout.write("x".repeat(5000000))'], { maxBuffer: 1e6 })).error!.message, /too much/);
	console.log('Running other programs: all checks passed');
} finally { rmSync(dir, { recursive: true, force: true }); }
