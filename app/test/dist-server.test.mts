/**
 * Bundled dist-server verification suite (T-0064):
 *   1. Runs `buildDistBundles()` to produce `dist-server/{main,export-seq,cls}.cjs`.
 *   2. Launches `dist-server/cls.cjs` directly via Electron (`ELECTRON_RUN_AS_NODE=1`) — no external node or tsx.
 *   3. Launches `dist-server/main.cjs` via Electron (`ELECTRON_RUN_AS_NODE=1`) on an isolated free port.
 *   4. Opens a `_qa-dist-server-*` copy of `showcase`, applies an op, runs a 2 s export via
 *      `dist-server/export-seq.cjs` (spawned under `ELECTRON_RUN_AS_NODE=1`), and checks the MP4 with ffprobe.
 *   5. Verifies `cls.cjs describe` talks to the running Electron-hosted server cleanly.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/dist-server.test.mts
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
const SHOWCASE_DIR = path.join(PROJECTS_DIR, 'showcase');
const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const ELECTRON_EXE = path.join(REPO_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DIST_SERVER_DIR = path.join(APP_DIR, 'dist-server');
const TMP_DIR = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_DIR, { recursive: true });

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, '127.0.0.1', () => {
			const addr = srv.address();
			const port = typeof addr === 'object' && addr ? addr.port : 0;
			srv.close(() => resolve(port));
		});
		srv.on('error', reject);
	});
}

async function waitForServer(baseUrl: string, timeoutMs = 25000): Promise<void> {
	const t0 = Date.now();
	while (Date.now() - t0 < timeoutMs) {
		try {
			const r = await fetch(`${baseUrl}/api/v2/cli`, { headers: { 'X-Studio': '1' } });
			if (r.ok) {
				const j = (await r.json()) as { api?: number };
				if (j.api === 1) return;
			}
		} catch {
			// Server still starting
		}
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`Timed out waiting for bundled server at ${baseUrl}`);
}

const qaDir = path.join(PROJECTS_DIR, `_qa-dist-server-${Date.now().toString(36)}`);
let serverProc: ChildProcess | null = null;
const serverLogs: string[] = [];

try {
	assert.ok(existsSync(ELECTRON_EXE), `electron.exe not found at ${ELECTRON_EXE}`);
	assert.ok(existsSync(SHOWCASE_DIR), `showcase project missing at ${SHOWCASE_DIR}`);

	// 1. Build standalone CJS bundles with esbuild
	const buildRun = spawnSync(process.execPath, [TSX_CLI, 'scripts/build-dist.mts'], {
		cwd: APP_DIR,
		env: { ...process.env, TEMP: TMP_DIR, TMP: TMP_DIR },
		encoding: 'utf8',
		windowsHide: true,
		timeout: 60000,
	});
	check(buildRun.status === 0, `build-dist.mts succeeded (${buildRun.stderr || buildRun.stdout})`);
	for (const name of ['main.cjs', 'export-seq.cjs', 'cls.cjs']) {
		check(existsSync(path.join(DIST_SERVER_DIR, name)), `dist-server/${name} exists`);
	}

	// 2. Execute bundled CLI directly via Electron Node (ELECTRON_RUN_AS_NODE=1)
	const guideRun = spawnSync(
		ELECTRON_EXE,
		[path.join(DIST_SERVER_DIR, 'cls.cjs'), 'guide', '--human'],
		{
			cwd: APP_DIR,
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TEMP: TMP_DIR, TMP: TMP_DIR },
			encoding: 'utf8',
			windowsHide: true,
			timeout: 20000,
		},
	);
	check(guideRun.status === 0 && guideRun.stdout.includes('cls'), `dist-server/cls.cjs guide exited 0 under ELECTRON_RUN_AS_NODE (${guideRun.stderr})`);

	// 3. Copy showcase to isolated _qa-* directory
	mkdirSync(qaDir, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
		const s = path.join(SHOWCASE_DIR, f);
		if (existsSync(s)) cpSync(s, path.join(qaDir, f));
	}
	for (const d of ['media', 'analysis']) {
		const s = path.join(SHOWCASE_DIR, d);
		if (existsSync(s)) cpSync(s, path.join(qaDir, d), { recursive: true });
	}

	// 4. Start bundled main.cjs via Electron's Node on a free port
	const port = await freePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	serverProc = spawn(
		ELECTRON_EXE,
		[path.join(DIST_SERVER_DIR, 'main.cjs')],
		{
			cwd: APP_DIR,
			env: {
				CLS_LICENCE_CONFIG: JSON.stringify({ on: true, organizationId: 'x', api: 'http://127.0.0.1:9', benefitIds: [], buyUrl: '', accountUrl: '', trialExports: 0, sameVideoHours: 0, checkDays: 7, offlineDays: 30, mark: 'x', publicKey: '', withdrawn: [] }),
				...process.env,
				ELECTRON_RUN_AS_NODE: '1',
				CLS_WEB_PORT: String(port),
				CLS_OFFLINE: '1',
				HF_HUB_OFFLINE: '1',
				TEMP: TMP_DIR,
				TMP: TMP_DIR,
			},
			stdio: ['ignore', 'pipe', 'pipe'],
			windowsHide: true,
		},
	);
	serverProc.stdout?.on('data', (c) => serverLogs.push(String(c)));
	serverProc.stderr?.on('data', (c) => serverLogs.push(String(c)));

	await waitForServer(baseUrl, 25000);
	check(true, `dist-server/main.cjs listening on ${baseUrl} under ELECTRON_RUN_AS_NODE`);
	const licence = (await fetch(`${baseUrl}/api/v2/licence`, { headers: { 'X-Studio': '1' } }).then((r) => r.json())) as { state?: string };
	check(licence.state === 'off', `whether licences are sold is built in; the environment does not change it (${licence.state})`);

	// 5. Open _qa- copy + apply marker op + run 2 s export via dist-server/export-seq.cjs
	const openRes = await fetch(`${baseUrl}/api/v2/open`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({ dir: qaDir, reload: true }),
	});
	const opened = (await openRes.json()) as { rev: number; project: { name: string } };
	check(openRes.ok && typeof opened.rev === 'number', `opened ${opened.project?.name} via bundled server`);

	const opRes = await fetch(`${baseUrl}/api/v2/ops`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			dir: qaDir,
			note: 'DistSmokeMarker',
			ops: [{ op: 'add_marker', at: 1.0, name: 'DistSmoke' }],
		}),
	});
	const opJson = (await opRes.json()) as { rev: number; notes: Array<{ ok: boolean }> };
	check(opRes.ok && opJson.rev === opened.rev + 1 && opJson.notes?.[0]?.ok, 'applied seq op via bundled server');

	const exRes = await fetch(`${baseUrl}/api/v2/export`, {
		method: 'POST',
		headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
		body: JSON.stringify({
			dir: qaDir,
			name: 'dist-smoke',
			range: { from: 0, to: 2 },
			scale: 0.5,
			captions: 'none',
			loudness: null,
			useCache: false,
		}),
	});
	const exJson = (await exRes.json()) as { code: number; output: string | null; message?: string };
	check(exRes.ok && exJson.code === 0 && !!exJson.output && existsSync(exJson.output), `2 s export succeeded via dist-server/export-seq.cjs (code=${exJson.code}, out=${exJson.output}, msg=${exJson.message})`);

	// 6. Verify exported MP4 via ffprobe
	const probe = spawnSync(
		ffprobePath(),
		['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', exJson.output!],
		{ encoding: 'utf8', windowsHide: true },
	);
	check(probe.status === 0, 'ffprobe inspected dist-smoke MP4');
	const info = JSON.parse(probe.stdout) as { streams?: Array<{ codec_name?: string }>; format?: { duration?: string } };
	const dur = Number(info.format?.duration ?? 0);
	check(info.streams?.some((s) => s.codec_name === 'h264') && dur >= 1.5 && dur <= 2.5, `valid H.264 2s MP4 output (dur=${dur.toFixed(2)}s)`);

	// 7. Verify bundled CLI describe talks to our Electron-hosted server
	const descRun = spawnSync(
		ELECTRON_EXE,
		[path.join(DIST_SERVER_DIR, 'cls.cjs'), 'describe', '--at', '1', '--project', qaDir],
		{
			cwd: APP_DIR,
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CLS_PORT: String(port), CLS_WEB_PORT: String(port), TEMP: TMP_DIR, TMP: TMP_DIR },
			encoding: 'utf8',
			windowsHide: true,
			timeout: 20000,
		},
	);
	check(descRun.status === 0 && descRun.stdout.includes('"ok":true'), `dist-server/cls.cjs describe exited 0 (${descRun.stderr || descRun.stdout.slice(0, 160)})`);
} finally {
	if (serverProc && serverProc.exitCode === null) {
		try {
			serverProc.kill();
		} catch {
			// Best effort shutdown
		}
	}
	try {
		rmSync(qaDir, { recursive: true, force: true });
	} catch {
		// Best effort cleanup
	}
}

console.log(`dist-server.test.mts: ${passed} checks passed`);
