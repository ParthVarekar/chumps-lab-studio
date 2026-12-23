// Running other programs without holding up the editor (server/run.ts).   node ../node_modules/tsx/dist/cli.mjs test/run.test.mts   (from app/)
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Jobs } from '../server/jobs';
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

	// A listener that throws (a job that was stopped does that) ends the program and is told as the reason. It used to end the editor's server.
	const began = Date.now(), thrown = await run(node, ['-e', 'console.error("one"); setInterval(() => console.error("more"), 50)'], { line: () => { throw new Error('stopped by the listener'); } });
	assert.equal(thrown.status, null); assert.match(thrown.error!.message, /stopped by the listener/); assert.ok(Date.now() - began < 3000);
	assert.equal((await run(node, ['-e', 'process.stdout.write("low")'], { calm: true })).stdout.toString(), 'low', 'with low priority');

	// Work in the background: one per project, forgotten only when it has ended, and a start that fails leaves nothing behind.
	const told: { state: string }[] = [], jobs = new Jobs<number>('test', (e) => told.push(e as never)), stops: (() => void)[] = [];
	const first = jobs.start('a', () => new Promise((ok) => stops.push(() => ok(1))));
	assert.throws(() => jobs.start('a', async () => 2), /already running/);
	for (let i = 0; i < 40; i++) await jobs.wait(jobs.start(`p${i}`, async () => i).jobId);
	assert.equal(jobs.status(first).state, 'running', 'the oldest is still known, because it still runs');
	stops[0](); assert.deepEqual([(await jobs.wait(first.jobId)).report, told.at(-1)!.state], [1, 'done']);
	const broken = jobs.start('b', () => { throw new Error('did not even begin'); });
	assert.deepEqual([(await jobs.wait(broken.jobId)).state, jobs.status(broken).message], ['failed', 'did not even begin']);
	assert.equal((await jobs.wait(jobs.start('b', async () => 3).jobId)).report, 3, 'and it can be started again');
	const long = jobs.start('c', async ({ log }) => { for (;;) { log('on it'); await wait(20); } }); await wait(60); jobs.cancel(long);
	assert.deepEqual([(await jobs.wait(long.jobId)).state, jobs.status(long).step], ['cancelled', 'Stopped']);
	assert.throws(() => jobs.status({ jobId: 'x' }), /not known/);
	console.log('Running other programs and work in the background: all checks passed');
} finally { rmSync(dir, { recursive: true, force: true }); }
