/**
 * Prebuilt Remotion bundle & bundled chrome-headless-shell verification suite (T-0065):
 *   1. Runs `build-dist.mts` to stage `dist-server/`, `build-resources/remotion-bundle/`, and
 *      `build-resources/chrome-headless-shell/`, then verifies incremental reuse (`reused === true`).
 *   2. Verifies `getBundle()` uses the prebuilt bundle and refuses runtime webpack under
 *      `CLS_NO_RUNTIME_BUNDLE=1` or `CLS_PACKAGED=1` when missing.
 *   3. Verifies `resolveRemotionBrowser()` / `requireRemotionBrowser()` prefers the bundled browser,
 *      never leaks to dev `.remotion` caches when packaged, and refuses runtime downloads with a clear error.
 *   4. Runs negative + positive E2E exports via `dist-server/export-seq.cjs` under `ELECTRON_RUN_AS_NODE=1`
 *      with `CLS_PACKAGED=1`, `CLS_NO_RUNTIME_BUNDLE=1`, `CLS_OFFLINE=1` (2 s MP4 checked with ffprobe).
 *   5. Verifies the dev PC workflow (`D:\ChumpsLabStudio` auto-adoption + dev dynamic bundling/browser) stays intact.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/prebuilt-bundle.test.mts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { findRemotionBrowser, requireRemotionBrowser } from '@cls/engine/scripts/lib/hw';
import { getBundle, isRuntimeBundlerDisabled } from '@cls/engine/scripts/lib/pipeline';
import {
	buildRemotionBundle,
	stageRemotionBrowser,
} from '../scripts/build-dist.mjs';
import {
	resolveAppPaths,
	resolveRemotionBrowser,
	resolveRemotionBundleDir,
} from '../shared/app-paths';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
const SHOWCASE_DIR = path.join(PROJECTS_DIR, 'showcase');
const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const TSX_CLI = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const ELECTRON_EXE = path.join(REPO_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DIST_SERVER_DIR = path.join(APP_DIR, 'dist-server');
const BUILD_RESOURCES = path.join(APP_DIR, 'build-resources');
const TMP_BASE = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_BASE, { recursive: true });

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

async function expectRejects(fn: () => Promise<unknown>, pattern: RegExp, msg: string) {
	let caught: unknown = null;
	try {
		await fn();
	} catch (err) {
		caught = err;
	}
	assert.ok(caught instanceof Error, `${msg}: expected rejection, got fulfillment`);
	assert.match(caught.message, pattern, `${msg}: unexpected error "${caught.message}"`);
	passed++;
}

const sandbox = mkdtempSync(path.join(TMP_BASE, 'qa-prebuilt-env-'));
const qaDir = path.join(PROJECTS_DIR, `_qa-prebuilt-${Date.now().toString(36)}`);
const savedEnv = { ...process.env };

try {
	assert.ok(existsSync(ELECTRON_EXE), `electron.exe missing at ${ELECTRON_EXE}`);
	assert.ok(existsSync(SHOWCASE_DIR), `showcase project missing at ${SHOWCASE_DIR}`);

	// 1. Build standalone dist + prebuilt Remotion bundle + staged chrome-headless-shell
	const buildRun = spawnSync(process.execPath, [TSX_CLI, 'scripts/build-dist.mts'], {
		cwd: APP_DIR,
		env: { ...process.env, TEMP: TMP_BASE, TMP: TMP_BASE },
		encoding: 'utf8',
		windowsHide: true,
		timeout: 180000,
	});
	check(buildRun.status === 0, `build-dist.mts succeeded (${buildRun.stderr || buildRun.stdout})`);

	const bundleDir = path.join(BUILD_RESOURCES, 'remotion-bundle');
	const bundleMetaPath = path.join(bundleDir, '.build-meta.json');
	const browserStageDir = path.join(BUILD_RESOURCES, 'chrome-headless-shell');
	check(existsSync(path.join(DIST_SERVER_DIR, 'export-seq.cjs')), 'dist-server/export-seq.cjs exists');
	check(existsSync(path.join(bundleDir, 'index.html')), 'build-resources/remotion-bundle/index.html exists');
	check(existsSync(bundleMetaPath), 'build-resources/remotion-bundle/.build-meta.json exists');

	const metaJson = JSON.parse(readFileSync(bundleMetaPath, 'utf8')) as { engineHash?: string };
	check(typeof metaJson.engineHash === 'string' && metaJson.engineHash.length === 16, 'prebuilt bundle records 16-char engineHash');

	const stagedBrowser = resolveRemotionBrowser({
		env: { CLS_RESOURCES_DIR: BUILD_RESOURCES, CLS_PACKAGED: '1' },
	});
	check(
		!!stagedBrowser && stagedBrowser.startsWith(browserStageDir) && existsSync(stagedBrowser),
		`staged chrome-headless-shell exists (${stagedBrowser})`,
	);
	check(
		existsSync(path.join(path.dirname(stagedBrowser!), 'LICENSE.headless_shell')),
		'LICENSE.headless_shell preserved alongside staged browser',
	);

	// Incremental reuse on second invocation
	const remAgain = await buildRemotionBundle();
	const brAgain = stageRemotionBrowser();
	check(remAgain.reused === true, 'buildRemotionBundle reuses unchanged prebuilt bundle');
	check(brAgain.reused === true, 'stageRemotionBrowser reuses unchanged staged browser');

	// 2. Resolver & runtime bundler disabled checks
	const emptyRes = path.join(sandbox, 'empty-resources');
	const cfgDir = path.join(sandbox, 'cfg');
	mkdirSync(emptyRes, { recursive: true });
	mkdirSync(cfgDir, { recursive: true });

	check(
		resolveRemotionBundleDir({ env: { CLS_RESOURCES_DIR: BUILD_RESOURCES, CLS_PACKAGED: '1' } }) === bundleDir,
		'resolveRemotionBundleDir resolves CLS_RESOURCES_DIR/remotion-bundle',
	);
	check(
		resolveRemotionBundleDir({ env: { CLS_RESOURCES_DIR: emptyRes, CLS_PACKAGED: '1' } }) === null,
		'resolveRemotionBundleDir returns null for missing packaged bundle',
	);

	process.env.CLS_RESOURCES_DIR = BUILD_RESOURCES;
	process.env.CLS_NO_RUNTIME_BUNDLE = '1';
	process.env.CLS_PACKAGED = '1';
	delete process.env.CLS_REMOTION_BUNDLE;
	check(isRuntimeBundlerDisabled(), 'isRuntimeBundlerDisabled is true when CLS_NO_RUNTIME_BUNDLE=1');

	const prebuiltRes = await getBundle(true);
	check(
		prebuiltRes.serveUrl === bundleDir && prebuiltRes.engineHash === metaJson.engineHash,
		`getBundle returns prebuilt serveUrl + engineHash (${prebuiltRes.engineHash})`,
	);

	process.env.CLS_RESOURCES_DIR = emptyRes;
	process.env.CLS_NO_RUNTIME_BUNDLE = '1';
	delete process.env.CLS_PACKAGED;
	await expectRejects(
		() => getBundle(true),
		/missing.*Runtime webpack bundling is disabled/i,
		'getBundle refuses runtime webpack when CLS_NO_RUNTIME_BUNDLE=1',
	);

	delete process.env.CLS_NO_RUNTIME_BUNDLE;
	process.env.CLS_PACKAGED = '1';
	await expectRejects(
		() => getBundle(true),
		/missing.*Runtime webpack bundling is disabled/i,
		'getBundle refuses runtime webpack when CLS_PACKAGED=1',
	);

	// 3. Bundled browser strict enforcement checks
	check(
		resolveRemotionBrowser({ env: { CLS_RESOURCES_DIR: BUILD_RESOURCES, CLS_PACKAGED: '1' } }) === stagedBrowser,
		'resolveRemotionBrowser picks staged browser when packaged',
	);
	check(
		resolveRemotionBrowser({ env: { CLS_RESOURCES_DIR: emptyRes, CLS_PACKAGED: '1' } }) === null,
		'resolveRemotionBrowser does not leak to dev .remotion cache when packaged',
	);
	assert.throws(
		() => requireRemotionBrowser({ env: { CLS_RESOURCES_DIR: emptyRes, CLS_PACKAGED: '1' } }),
		/missing.*Runtime browser downloads are disabled/i,
	);
	passed++;
	assert.throws(
		() => requireRemotionBrowser({ env: { CLS_BROWSER_EXECUTABLE: path.join(sandbox, 'nonexistent.exe') } }),
		/missing.*CLS_BROWSER_EXECUTABLE/i,
	);
	passed++;

	// Copy showcase for E2E export worker tests
	mkdirSync(qaDir, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
		const s = path.join(SHOWCASE_DIR, f);
		if (existsSync(s)) cpSync(s, path.join(qaDir, f));
	}
	for (const d of ['media', 'analysis']) {
		const s = path.join(SHOWCASE_DIR, d);
		if (existsSync(s)) cpSync(s, path.join(qaDir, d), { recursive: true });
	}

	// 4a. Negative E2E: export-seq.cjs fails fast when prebuilt bundle missing under CLS_NO_RUNTIME_BUNDLE=1
	const exportWorker = path.join(DIST_SERVER_DIR, 'export-seq.cjs');
	const missBundleRun = spawnSync(
		ELECTRON_EXE,
		[exportWorker, qaDir, '--range', '0-2', '--scale', '0.5', '--captions', 'none', '--loudness', 'off', '--no-cache'],
		{
			cwd: emptyRes,
			env: {
				...savedEnv,
				ELECTRON_RUN_AS_NODE: '1',
				CLS_PACKAGED: '1',
				CLS_NO_RUNTIME_BUNDLE: '1',
				CLS_OFFLINE: '1',
				CLS_RESOURCES_DIR: emptyRes,
				CLS_CONFIG_DIR: cfgDir,
				CLS_STUDIO_ROOT: STUDIO_ROOT,
				TEMP: TMP_BASE,
				TMP: TMP_BASE,
			},
			encoding: 'utf8',
			windowsHide: true,
			timeout: 30000,
		},
	);
	check(
		missBundleRun.status !== 0 && /Prebuilt Remotion render bundle is missing/i.test(missBundleRun.stderr),
		`packaged export fails fast without runtime webpack (${missBundleRun.stderr.trim()})`,
	);

	// 4b. Negative E2E: export-seq.cjs fails fast when bundle exists but chrome-headless-shell is missing (no download)
	const bundleOnlyRes = path.join(sandbox, 'bundle-only-resources');
	cpSync(bundleDir, path.join(bundleOnlyRes, 'remotion-bundle'), { recursive: true });
	const missBrowserRun = spawnSync(
		ELECTRON_EXE,
		[exportWorker, qaDir, '--range', '0-2', '--scale', '0.5', '--captions', 'none', '--loudness', 'off', '--no-cache'],
		{
			cwd: bundleOnlyRes,
			env: {
				...savedEnv,
				ELECTRON_RUN_AS_NODE: '1',
				CLS_PACKAGED: '1',
				CLS_NO_RUNTIME_BUNDLE: '1',
				CLS_OFFLINE: '1',
				CLS_RESOURCES_DIR: bundleOnlyRes,
				CLS_CONFIG_DIR: cfgDir,
				CLS_STUDIO_ROOT: STUDIO_ROOT,
				TEMP: TMP_BASE,
				TMP: TMP_BASE,
			},
			encoding: 'utf8',
			windowsHide: true,
			timeout: 30000,
		},
	);
	check(
		missBrowserRun.status !== 0 && /Bundled render browser \(chrome-headless-shell\) is missing/i.test(missBrowserRun.stderr),
		`packaged export fails fast without browser download (${missBrowserRun.stderr.trim()})`,
	);

	// 4c. Positive E2E: real 2 s export using prebuilt bundle + staged browser, runtime bundler disabled
	const outMp4 = path.join(qaDir, 'renders', 'prebuilt-smoke.mp4');
	const okExportRun = spawnSync(
		ELECTRON_EXE,
		[exportWorker, qaDir, '--range', '0-2', '--scale', '0.5', '--captions', 'none', '--loudness', 'off', '--no-cache', '--out', outMp4],
		{
			cwd: BUILD_RESOURCES,
			env: {
				...savedEnv,
				ELECTRON_RUN_AS_NODE: '1',
				CLS_PACKAGED: '1',
				CLS_NO_RUNTIME_BUNDLE: '1',
				CLS_OFFLINE: '1',
				HF_HUB_OFFLINE: '1',
				CLS_RESOURCES_DIR: BUILD_RESOURCES,
				CLS_CONFIG_DIR: cfgDir,
				CLS_STUDIO_ROOT: STUDIO_ROOT,
				TEMP: TMP_BASE,
				TMP: TMP_BASE,
			},
			encoding: 'utf8',
			windowsHide: true,
			timeout: 120000,
		},
	);
	check(
		okExportRun.status === 0 && existsSync(outMp4),
		`real 2 s export succeeded with CLS_NO_RUNTIME_BUNDLE=1 (${okExportRun.stderr || okExportRun.stdout})`,
	);

	const probe = spawnSync(
		ffprobePath(),
		['-v', 'error', '-show_entries', 'stream=codec_name:format=duration', '-of', 'json', outMp4],
		{ encoding: 'utf8', windowsHide: true },
	);
	check(probe.status === 0, 'ffprobe inspected prebuilt-bundle export MP4');
	const info = JSON.parse(probe.stdout) as { streams?: Array<{ codec_name?: string }>; format?: { duration?: string } };
	const dur = Number(info.format?.duration ?? 0);
	check(info.streams?.some((s) => s.codec_name === 'h264') && dur >= 1.5 && dur <= 2.5, `valid H.264 2s MP4 (dur=${dur.toFixed(2)}s)`);

	// 5. Dev PC workflow preservation checks
	if (existsSync('D:\\ChumpsLabStudio\\projects')) {
		const devPaths = resolveAppPaths({
			platform: 'win32',
			repoRoot: REPO_ROOT,
			env: { CLS_CONFIG_DIR: path.join(sandbox, 'clean-dev-cfg'), LOCALAPPDATA: path.join(sandbox, 'clean-local') },
		});
		check(
			devPaths.studioRoot === path.resolve('D:\\ChumpsLabStudio') && devPaths.studioRootSource === 'adopted',
			`dev PC still auto-adopts D:\\ChumpsLabStudio (${devPaths.studioRoot})`,
		);
	}
	check(
		resolveRemotionBundleDir({ repoRoot: REPO_ROOT, env: {} }) === null,
		'dev tsx mode still dynamically bundles when prebuilt flags/resources are unset',
	);
	const devBrowser = findRemotionBrowser({ repoRoot: REPO_ROOT, env: {} });
	check(!!devBrowser && existsSync(devBrowser), `dev findRemotionBrowser() locates on-disk browser (${devBrowser})`);
} finally {
	for (const k of Object.keys(process.env)) {
		if (!(k in savedEnv)) delete process.env[k];
	}
	Object.assign(process.env, savedEnv);
	try { rmSync(qaDir, { recursive: true, force: true }); } catch { /* best effort */ }
	try { rmSync(sandbox, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(`prebuilt-bundle.test.mts: ${passed} checks passed`);
