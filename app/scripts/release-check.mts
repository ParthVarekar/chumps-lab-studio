// Release check: runs every self-contained check and prints one table, so "is main shippable?" is one command.
//
//   cd app
//   node ../node_modules/tsx/dist/cli.mjs scripts/release-check.mts            # fast tier (~10 min)
//   node ../node_modules/tsx/dist/cli.mjs scripts/release-check.mts --full     # + render, export and encoder checks
//   … --lanes 1                                                               # one after the other (3 side by side otherwise)
//   ... --only seq,otio   ... --report out.json   ... --list
//
// Nothing here needs the dev server, the local model or the network: the tests that look like they do call the
// route handlers directly or start their own private server (cli.test). Checks run one at a time, so render tests
// don't fight over the GPU. Each run gets its own temp folder (TEMP/TMP) under the studio root, deleted at the end,
// so Remotion's per-render folders can't pile up on C: and other agents' renders in the shared tmp are untouched.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(APP, '..');
const TSX = path.join(ROOT, 'node_modules/tsx/dist/cli.mjs');
const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');
const STUDIO = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
const PY = process.env.CLS_SIDECAR_PYTHON
	?? [path.join(STUDIO, 'envs/sidecar/Scripts/python.exe'), path.join(ROOT, 'sidecar/.venv/Scripts/python.exe')]
		.find((p) => fs.existsSync(p));

type Tier = 'fast' | 'full';
interface Check { name: string; tier: Tier; cwd: string; cmd: string; args: string[]; env?: Record<string, string>; minutes: number }
const node = (cwd: string, args: string[]) => ({ cwd, cmd: process.execPath, args });
const tsx = (file: string, ...args: string[]) => node(APP, [TSX, file, ...args]);

const CHECKS: Check[] = [
	{ name: 'typecheck:app', tier: 'fast', minutes: 5, ...node(APP, [TSC, '--noEmit', '-p', '.']) },
	{ name: 'typecheck:engine', tier: 'fast', minutes: 5, ...node(path.join(ROOT, 'engine'), [TSC, '--noEmit', '-p', '.']) },
	{ name: 'board', tier: 'fast', minutes: 3, ...node(ROOT, ['board/board.test.mjs']) },
	...([
		['seq', 'test/seq.test.mts'], ['ops', 'test/ops.test.ts'], ['agent-api', 'test/agent-api.test.mts'],
		['cli', 'test/cli.test.mts'], ['mcp', 'test/mcp.test.mts'], ['whisper', 'test/whisper.test.mts'], ['local-models', 'test/local-models.test.mts'], ['licence', 'test/licence.test.mts'], ['help', 'test/help.test.mts'], ['studio-lock', 'test/studio-lock.test.mts'], ['server-robustness', 'test/server-robustness.test.mts'], ['intent-loop', 'test/intent-loop.test.mts'], ['transcript', 'test/transcript.test.mts'], ['film', 'test/film.test.mts'], ['cuts', 'test/cuts.test.mts'], ['review', 'test/review.test.mts'],
		['element-formulas', 'test/element-formulas.test.mts'], ['env-expr', 'test/env-expr.test.mts'],
		['ideas', 'test/ideas.test.mts'], ['pacing', 'test/pacing.test.mts'], ['style-core', 'test/style-core.test.mts'], ['restyle', 'test/restyle.test.mts'], ['auto', 'test/auto.test.mts'], ['score', 'test/score.test.mts'], ['recap', 'test/recap.test.mts'], ['reframe', 'test/reframe.test.mts'], ['captions', 'test/captions.test.mts'], ['styles', 'test/styles.test.mts'], ['style-director', 'test/style-director.test.mts'], ['style-probe', 'test/style-probe.test.mts'],
		['auto-edit', 'test/auto-edit.test.mts'], ['license-guard', 'test/license-guard.test.mts'],
		['offline', 'test/offline.test.mts'], ['otio', 'test/otio.test.mts'], ['vfr', 'test/vfr.test.mts'],
		['redact', 'test/redact.test.mts'], ['run', 'test/run.test.mts'], ['smartzoom', 'test/smartzoom.test.mts'], ['combo-sync', 'test/combo-sync.mts'],
		['llm-availability', 'test/llm-availability.test.mts'], ['llm-autostart', 'test/llm-autostart.test.mts'], ['minds', 'test/minds.test.mts'],
		['settings', 'test/settings.test.mts'], ['inspector-ui', 'test/inspector-ui.test.mts'],
		['files', 'test/files.test.mts'], ['history', 'test/history.test.mts'], ['rescue', 'test/rescue.test.mts'], ['import', 'test/import.test.mts'], ['record', 'test/record.test.mts'], ['lut', 'test/lut.test.mts'], ['export-kinds', 'test/export-kinds.test.mts'], ['sound-tools', 'test/sound-tools.test.mts'], ['cameras', 'test/cameras.test.mts'], ['steady', 'test/steady.test.mts'],
	] as const).map(([name, file]) => ({ name, tier: 'fast' as Tier, minutes: 15, ...tsx(file) })),
	{ name: 'sidecar', tier: 'fast', minutes: 15, cwd: path.join(ROOT, 'sidecar'), cmd: PY ?? 'python',
		args: ['-c', SIDECAR_RUNNER()], env: { PYTHONPATH: ['src', 'tests'].join(path.delimiter) } },
	{ name: 'overlays', tier: 'full', minutes: 20, ...tsx('test/overlays.test.mts') },
	{ name: 'camera-stack', tier: 'full', minutes: 20, ...tsx('test/camera-stack.mts', path.join(STUDIO, 'cache/camera-stack')) },
	{ name: 'combo-audio', tier: 'full', minutes: 20, ...tsx('test/combo-audio.mts') },
	{ name: 'encoder-ladder', tier: 'full', minutes: 20, ...tsx('test/encoder-ladder.mts') },
	{ name: 'export-verify:gpu', tier: 'full', minutes: 30, ...tsx('test/export-verify.mts') },
	{ name: 'export-verify:cpu', tier: 'full', minutes: 30, ...tsx('test/export-verify.mts'), env: { CLS_FORCE_CPU: '1' } },
	{ name: 'colour-labels', tier: 'full', minutes: 10, ...tsx('test/colour-labels.test.mts') },
	{ name: 'editor', tier: 'full', minutes: 20, ...tsx('test/ui-all.mts') },
	{ name: 'packaged-smoke', tier: 'full', minutes: 15, ...tsx('test/packaged-smoke.test.mts') },
	{ name: 'effects-render', tier: 'full', minutes: 60, ...tsx('test/effects-render.mts', path.join(STUDIO, 'cache/effects-check')) },
];

// Runs each sidecar test module on its own with unittest. A module that can't import pytest (not installed in the
// venv, and installing it needs the user's approval) is reported as skipped, not failed.
function SIDECAR_RUNNER() {
	return String.raw`
import glob, os, sys, unittest, importlib
bad = 0; ran = 0; skipped = []
for f in sorted(glob.glob(os.path.join('tests', 'test_*.py'))):
    mod = os.path.splitext(os.path.basename(f))[0]
    try:
        m = importlib.import_module(mod)
    except ModuleNotFoundError as e:
        if e.name == 'pytest': skipped.append(mod); continue
        raise
    r = unittest.TextTestRunner(stream=sys.stderr, verbosity=0).run(unittest.defaultTestLoader.loadTestsFromModule(m))
    ran += r.testsRun; bad += len(r.failures) + len(r.errors)
print('sidecar: %d tests, %d failed%s' % (ran, bad, ('; skipped (needs pytest): ' + ', '.join(skipped)) if skipped else ''))
sys.exit(1 if bad else 0)
`;
}

const argv = process.argv.slice(2);
const flag = (f: string) => argv.includes(f);
const value = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
const only = value('--only')?.split(',').map((s) => s.trim()).filter(Boolean);
const tiers: Tier[] = flag('--full') ? ['fast', 'full'] : ['fast'];
const selected = only ? CHECKS.filter((c) => only.includes(c.name)) : CHECKS.filter((c) => tiers.includes(c.tier));

if (flag('--list')) {
	for (const c of CHECKS) console.log(`${c.tier.padEnd(5)} ${c.name}`);
	process.exit(0);
}
if (only && selected.length !== only.length) {
	const known = new Set(CHECKS.map((c) => c.name));
	console.error(`unknown check(s): ${only.filter((n) => !known.has(n)).join(', ')} (see --list)`);
	process.exit(2);
}

const tmpBase = fs.existsSync(STUDIO) ? path.join(STUDIO, 'tmp') : os.tmpdir();
const TMP = path.join(tmpBase, `release-check-${process.pid}`);
fs.mkdirSync(TMP, { recursive: true });

interface Result { name: string; status: 'pass' | 'fail' | 'timeout'; seconds: number; summary: string }

function run(c: Check): Promise<Result> {
	return new Promise((resolve) => {
		const t0 = Date.now();
		const env = { ...process.env, TEMP: TMP, TMP, CLS_FREEZE: '1', ...c.env };
		const child = spawn(c.cmd, c.args, { cwd: c.cwd, env, windowsHide: true });
		const lines: string[] = [];
		const keep = (b: Buffer) => {
			for (const l of b.toString('utf8').split(/\r?\n/)) if (l.trim()) lines.push(l.replace(/\x1b\[[0-9;]*m/g, ''));
			if (lines.length > 400) lines.splice(0, lines.length - 400);
		};
		child.stdout.on('data', keep);
		child.stderr.on('data', keep);
		let timedOut = false;
		const timer = setTimeout(() => { timedOut = true; child.kill(); }, c.minutes * 60_000);
		const finish = (code: number | null) => {
			clearTimeout(timer);
			const seconds = Math.round((Date.now() - t0) / 100) / 10;
			const status = timedOut ? 'timeout' : code === 0 ? 'pass' : 'fail';
			// The last meaningful line is usually the test's own summary ("52 checks passed", "189/189 pass").
			const summary = (status === 'pass'
				? [...lines].reverse().find((l) => /pass|ok|checks|tests|fail 0/i.test(l))
				: lines.find((l) => /AssertionError|^s*w*Error:|^FAIL|FAILED/.test(l)) ?? [...lines].reverse().find((l) => /error|fail/i.test(l))) ?? lines.at(-1) ?? (status === 'pass' ? '' : `ended with code ${code} and without a word`);
			resolve({ name: c.name, status, seconds, summary: summary.trim().slice(0, 140) });
		};
		child.on('error', (e) => { lines.push(String(e)); finish(-1); });
		child.on('close', finish);
	});
}

console.log(`release check: ${selected.length} checks (${tiers.join(' + ')}), temp ${TMP}\n`);
const results: Result[] = [];
const started = Date.now();
try {
	const go = async (c: Check) => { const r = await run(c); results.push(r); console.log(`  ${c.name.padEnd(20)} ${r.status.toUpperCase().padEnd(7)} ${String(r.seconds).padStart(6)} s  ${r.summary}`); };
	// The fast ones run side by side (each has its own project and port). Renders, and tests that look at the clock, get the PC for themselves.
	const alone = (c: Check) => c.tier === 'full' || /^llm-|^settings$|^inspector-ui$/.test(c.name), queue = selected.filter((c) => !alone(c)), lanes = Math.max(1, Number(value('--lanes') ?? 3));
	await Promise.all(Array.from({ length: lanes }, async () => { for (let c = queue.shift(); c; c = queue.shift()) await go(c); }));
	for (const c of selected.filter(alone)) await go(c);
} finally {
	// (A program that is still closing may hold a file. What was found out counts more than an empty folder.)
	try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`  (left behind: ${TMP}, ${(e as Error).message.slice(0, 80)})`); }
}

const failed = results.filter((r) => r.status !== 'pass');
const minutes = Math.round((Date.now() - started) / 6000) / 10;
console.log(`\n${results.length - failed.length}/${results.length} passed in ${minutes} min`
	+ (failed.length ? ` · failing: ${failed.map((r) => r.name).join(', ')}` : ''));
const report = value('--report');
if (report) {
	fs.writeFileSync(report, JSON.stringify({ when: new Date().toISOString(), tiers, minutes, results }, null, 2));
	console.log(`report: ${report}`);
}
process.exit(failed.length ? 1 : 0);
