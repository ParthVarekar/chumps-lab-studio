// The project lock (.studio.lock): a lock left by a process that died mid-save, or one older than STALE_LOCK_MS, is
// taken over instead of blocking every later save; a live, recent lock is respected; racers end with one winner.
// Run from app/:  node ../node_modules/tsx/dist/cli.mjs test/studio-lock.test.mts
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { STALE_LOCK_MS, staleLockReason, withStudioLock } from '../server/studio';

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
const base = path.join(studio, 'cache', 'studio-lock-test');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(path.join(base, 'run-'));
let checks = 0;
const project = (name: string) => { const dir = path.join(root, name); mkdirSync(dir); return dir; };
const lockOf = (dir: string) => path.join(dir, '.studio.lock');
const age = (file: string, seconds: number) => { const t = new Date(Date.now() - seconds * 1000); utimesSync(file, t, t); };
const deadPid = () => Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
const locked = (dir: string) => assert.throws(() => withStudioLock(dir, () => 0), /locked by another edit/);
const takes = (dir: string) => {
	assert.equal(withStudioLock(dir, () => 'ran'), 'ran');
	assert.ok(!existsSync(lockOf(dir)), 'the lock is released afterwards');
	assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('.studio.lock')), [], 'no stale or guard files are left');
};
// A process that stays alive for the whole test, to stand in for another editor holding the lock.
const sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
const livePid = sleeper.pid!;

const warnings: string[] = [];
const warn = console.warn;
console.warn = (...args: unknown[]) => { warnings.push(args.join(' ')); };
try {
	// 1. A lock whose process is gone is taken over, and the takeover is logged.
	let dir = project('dead-pid');
	writeFileSync(lockOf(dir), String(deadPid()));
	takes(dir);
	assert.ok(warnings.some((w) => /took over a stale project lock \(process \d+ is no longer running\)/.test(w)));
	checks++;

	// 2. A fresh lock held by a live process is respected (the file is left exactly as it was).
	dir = project('live-fresh');
	writeFileSync(lockOf(dir), `${livePid} other-editor`);
	locked(dir);
	assert.equal(readFileSync(lockOf(dir), 'utf8'), `${livePid} other-editor`);
	checks++;

	// 3. ... but not forever: a live PID's lock older than STALE_LOCK_MS (a hung save, or a reused PID) is taken over.
	age(lockOf(dir), STALE_LOCK_MS / 1000 + 5);
	takes(dir);
	checks++;

	// 4. An empty lock is the normal instant between another process's create and its PID write: respected while
	//    fresh, taken over once old.
	dir = project('empty');
	writeFileSync(lockOf(dir), '');
	locked(dir);
	age(lockOf(dir), STALE_LOCK_MS / 1000 + 5);
	takes(dir);
	checks++;

	// 5. The reason helper on its own.
	assert.equal(staleLockReason({ content: `${livePid} x`, mtimeMs: Date.now() }), null);
	assert.match(staleLockReason({ content: `${livePid} x`, mtimeMs: Date.now() - STALE_LOCK_MS - 1000 }) ?? '', /s old/);
	assert.match(staleLockReason({ content: String(deadPid()), mtimeMs: Date.now() }) ?? '', /no longer running/);
	checks++;

	// 6. If our own lock is taken over while we still run (we hung past STALE_LOCK_MS), finishing must not delete the
	//    lock that now belongs to someone else.
	dir = project('taken-from-us');
	const theirs = `${livePid} took-it-over`;
	withStudioLock(dir, () => { writeFileSync(lockOf(dir), theirs); });
	assert.equal(readFileSync(lockOf(dir), 'utf8'), theirs, 'the new owner keeps its lock');
	assert.ok(warnings.some((w) => /taken over while this edit ran/.test(w)));
	checks++;
} finally {
	console.warn = warn;
}

// 7. Six processes race for one stale lock: exactly one takes it, the rest see "locked".
const race = project('race');
writeFileSync(lockOf(race), String(deadPid()));
const at = Date.now() + 4000; // after every child has started (tsx startup)
const racers = Array.from({ length: 6 }, () => new Promise<string>((resolve) => {
	const child = spawn(process.execPath, ['--import', 'tsx', 'test/fixtures/lock-racer.mts', race], {
		cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, RACE_AT: String(at), HOLD_MS: '2500' }, windowsHide: true,
	});
	let out = '';
	child.stdout.on('data', (d) => { out += String(d); });
	child.stderr.on('data', (d) => { out += String(d); });
	child.on('close', () => resolve(out.trim().split(/\r?\n/).filter((l) => /^(WON|LOCKED|ERROR)/.test(l)).at(-1) ?? out));
}));
const outcomes = await Promise.all(racers);
assert.ok(Date.now() > at, 'the race happened');
assert.equal(outcomes.filter((o) => o === 'WON').length, 1, 'exactly one winner: ' + outcomes.join(', '));
assert.equal(outcomes.filter((o) => o === 'LOCKED').length, 5, outcomes.join(', '));
assert.ok(!existsSync(lockOf(race)), 'the winner released the lock');
checks++;

sleeper.kill();
rmSync(root, { recursive: true, force: true });
console.log(`studio-lock: ${checks} checks passed`);
