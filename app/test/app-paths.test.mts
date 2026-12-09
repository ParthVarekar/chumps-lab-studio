/**
 * Unified appPaths resolver, resource lookup, Electron CJS parity, port picker, and sidecar paths tests (T-0062).
 *
 * Run:
 *   node ../node_modules/tsx/dist/cli.mjs test/app-paths.test.mts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import {
	resolveAppPaths,
	resolveFfmpegBinary,
	resolveIconsJsonPath,
	resolveLibraryAssetDir,
	resolveRemotionBrowser,
	resolveRemotionBundleDir,
} from '../shared/app-paths';

const require = createRequire(import.meta.url);
const cjsPaths = require('../electron/paths.cjs') as {
	resolveAppPaths: (opts?: Record<string, unknown>) => { studioRoot: string; studioRootSource: string; resourcesDir: string };
	pickFreePort: (preferred?: number, host?: string) => Promise<number>;
};

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const SIDECAR_DIR = path.join(REPO_ROOT, 'sidecar');
const TMP_BASE = path.join(process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio', 'tmp');
mkdirSync(TMP_BASE, { recursive: true });
const sandbox = mkdtempSync(path.join(TMP_BASE, 'qa-app-paths-'));

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

try {
	const homeDir = path.join(sandbox, 'home');
	const appDataDir = path.join(sandbox, 'appdata');
	const localAppDataDir = path.join(sandbox, 'localappdata');
	const settingsRoot = path.join(sandbox, 'custom-settings-root');
	const envRoot = path.join(sandbox, 'env-root');
	const legacyRoot = path.join(sandbox, 'legacy-D');
	const resDir = path.join(sandbox, 'resources');
	const cfgFolder = path.join(appDataDir, 'ChumpsLabStudio');
	mkdirSync(cfgFolder, { recursive: true });
	mkdirSync(path.join(legacyRoot, 'projects'), { recursive: true });

	const baseOpts = { platform: 'win32' as const, homeDir, repoRoot: REPO_ROOT };

	// 1. Resolution precedence: env > settings > adopted legacy > LOCALAPPDATA
	writeFileSync(path.join(cfgFolder, 'config.json'), JSON.stringify({ studioRoot: settingsRoot }));
	const rEnv = resolveAppPaths({
		...baseOpts,
		legacyRoot,
		env: { CLS_STUDIO_ROOT: envRoot, APPDATA: appDataDir, LOCALAPPDATA: localAppDataDir },
	});
	check(rEnv.studioRoot === path.resolve(envRoot) && rEnv.studioRootSource === 'env', '1. env overrides settings/adopted/localappdata');

	const rSettings = resolveAppPaths({
		...baseOpts,
		legacyRoot,
		env: { APPDATA: appDataDir, LOCALAPPDATA: localAppDataDir },
	});
	check(rSettings.studioRoot === path.resolve(settingsRoot) && rSettings.studioRootSource === 'settings', '2. settings overrides adopted/localappdata');

	// Corrupt config.json safely falls back to adopted legacy root
	writeFileSync(path.join(cfgFolder, 'config.json'), '{bad json!!!');
	const rAdopted = resolveAppPaths({
		...baseOpts,
		legacyRoot,
		env: { APPDATA: appDataDir, LOCALAPPDATA: localAppDataDir },
	});
	check(rAdopted.studioRoot === path.resolve(legacyRoot) && rAdopted.studioRootSource === 'adopted', '3. corrupt config falls back to adopted legacy D:');

	// Clean PC without legacy root -> %LOCALAPPDATA%\ChumpsLabStudio
	rmSync(path.join(cfgFolder, 'config.json'), { force: true });
	const rLocal = resolveAppPaths({
		...baseOpts,
		legacyRoot: '',
		env: { APPDATA: appDataDir, LOCALAPPDATA: localAppDataDir },
	});
	check(
		rLocal.studioRoot === path.join(localAppDataDir, 'ChumpsLabStudio') && rLocal.studioRootSource === 'localappdata',
		`4. clean win32 falls back to LOCALAPPDATA (${rLocal.studioRoot})`,
	);

	// Real dev PC auto-adoption check (when D:\ChumpsLabStudio\projects exists and env/settings unset)
	if (existsSync('D:\\ChumpsLabStudio\\projects')) {
		const cleanCfgDir = path.join(sandbox, 'empty-cfg');
		const rDev = resolveAppPaths({
			platform: 'win32',
			homeDir,
			repoRoot: REPO_ROOT,
			env: { CLS_CONFIG_DIR: cleanCfgDir, LOCALAPPDATA: localAppDataDir },
		});
		check(
			rDev.studioRoot === path.resolve('D:\\ChumpsLabStudio') && rDev.studioRootSource === 'adopted',
			`dev PC auto-adopts D:\\ChumpsLabStudio cleanly (${rDev.studioRoot})`,
		);
	}

	// 2. Resource resolution from CLS_RESOURCES_DIR & overrides
	mkdirSync(path.join(resDir, 'bin'), { recursive: true });
	mkdirSync(path.join(resDir, 'remotion-bundle'), { recursive: true });
	mkdirSync(path.join(resDir, 'chrome-headless-shell', 'win64'), { recursive: true });
	mkdirSync(path.join(resDir, 'library', 'sfx'), { recursive: true });

	const bundledFfmpeg = path.join(resDir, 'bin', 'ffmpeg.exe');
	const envFfmpeg = path.join(sandbox, 'override-ffmpeg.exe');
	const bundledBrowser = path.join(resDir, 'chrome-headless-shell', 'win64', 'chrome-headless-shell.exe');
	const iconsJson = path.join(resDir, 'library', 'simple-icons.json');
	writeFileSync(bundledFfmpeg, 'stub');
	writeFileSync(envFfmpeg, 'stub');
	writeFileSync(path.join(resDir, 'remotion-bundle', 'index.html'), '<html></html>');
	writeFileSync(bundledBrowser, 'stub');
	writeFileSync(iconsJson, '{"icons":{}}');
	writeFileSync(path.join(resDir, 'library', 'sfx', 'catalog.json'), '[]');

	const resOpts = { ...baseOpts, legacyRoot: '', env: { CLS_RESOURCES_DIR: resDir, CLS_PACKAGED: '1', LOCALAPPDATA: localAppDataDir } };
	check(resolveFfmpegBinary('ffmpeg', resOpts) === bundledFfmpeg, 'resolveFfmpegBinary picks resources/bin/ffmpeg.exe');
	check(
		resolveFfmpegBinary('ffmpeg', { ...resOpts, env: { ...resOpts.env, CLS_FFMPEG: envFfmpeg } }) === envFfmpeg,
		'CLS_FFMPEG env overrides resources/bin/ffmpeg.exe',
	);
	check(resolveRemotionBundleDir(resOpts) === path.join(resDir, 'remotion-bundle'), 'resolveRemotionBundleDir finds packaged remotion-bundle');
	check(resolveRemotionBundleDir({ ...baseOpts, legacyRoot: '', env: { CLS_RESOURCES_DIR: path.join(sandbox, 'missing'), LOCALAPPDATA: localAppDataDir } }) === null, 'resolveRemotionBundleDir returns null when unbuilt');
	check(resolveRemotionBrowser(resOpts) === bundledBrowser, 'resolveRemotionBrowser finds packaged chrome-headless-shell.exe');
	check(resolveIconsJsonPath(resOpts) === iconsJson, 'resolveIconsJsonPath finds resources/library/simple-icons.json');
	check(resolveLibraryAssetDir('sfx', resOpts) === path.join(resDir, 'library', 'sfx'), 'resolveLibraryAssetDir falls back to bundled library when user dir empty');

	// 3. CJS parity + Electron port picker
	writeFileSync(path.join(cfgFolder, 'config.json'), JSON.stringify({ studioRoot: settingsRoot }));
	const cjsRes = cjsPaths.resolveAppPaths({
		...baseOpts,
		legacyRoot,
		env: { APPDATA: appDataDir, LOCALAPPDATA: localAppDataDir },
	});
	check(cjsRes.studioRoot === rSettings.studioRoot && cjsRes.studioRootSource === 'settings', 'paths.cjs matches TS settings resolution');

	const occupied = net.createServer();
	await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', () => resolve()));
	const busyPort = (occupied.address() as net.AddressInfo).port;
	const pickedFallback = await cjsPaths.pickFreePort(busyPort, '127.0.0.1');
	check(pickedFallback > 0 && pickedFallback !== busyPort && pickedFallback !== 8080, `pickFreePort switches away from occupied port ${busyPort} -> ${pickedFallback}`);
	await new Promise<void>((resolve) => occupied.close(() => resolve()));
	const pickedFree = await cjsPaths.pickFreePort(busyPort, '127.0.0.1');
	check(pickedFree === busyPort, `pickFreePort returns preferred port ${busyPort} once free`);

	// 4. Python sidecar paths.py parity
	const pyCheck = [
		'from pathlib import Path; from cls_sidecar import paths',
		`cfg = Path(${JSON.stringify(cfgFolder)})`,
		`env1 = {"CLS_STUDIO_ROOT": ${JSON.stringify(envRoot)}, "APPDATA": ${JSON.stringify(appDataDir)}, "LOCALAPPDATA": ${JSON.stringify(localAppDataDir)}}`,
		`assert paths.resolve_studio_root(env=env1, config_dir=cfg, legacy_root=${JSON.stringify(legacyRoot)}, platform="win32") == (Path(${JSON.stringify(envRoot)}).resolve(), "env")`,
		`env2 = {"APPDATA": ${JSON.stringify(appDataDir)}, "LOCALAPPDATA": ${JSON.stringify(localAppDataDir)}}`,
		`assert paths.resolve_studio_root(env=env2, config_dir=cfg, legacy_root=${JSON.stringify(legacyRoot)}, platform="win32") == (Path(${JSON.stringify(settingsRoot)}).resolve(), "settings")`,
		`empty_cfg = Path(${JSON.stringify(path.join(sandbox, 'empty-cfg'))})`,
		`assert paths.resolve_studio_root(env=env2, config_dir=empty_cfg, legacy_root=${JSON.stringify(legacyRoot)}, platform="win32") == (Path(${JSON.stringify(legacyRoot)}).resolve(), "adopted")`,
		`assert paths.resolve_studio_root(env=env2, config_dir=empty_cfg, legacy_root="", platform="win32") == (Path(${JSON.stringify(path.join(localAppDataDir, 'ChumpsLabStudio'))}).resolve(), "localappdata")`,
		`assert paths.resolve_resources_dir({"CLS_RESOURCES_DIR": ${JSON.stringify(resDir)}}) == Path(${JSON.stringify(resDir)}).resolve()`,
	].join('\n');
	const pyRes = spawnSync('uv', ['run', '--no-sync', 'python', '-c', pyCheck], {
		cwd: SIDECAR_DIR,
		env: { ...process.env, TEMP: TMP_BASE, TMP: TMP_BASE },
		encoding: 'utf8',
		windowsHide: true,
	});
	check(pyRes.status === 0, `sidecar paths.py parity failed: ${pyRes.stderr || pyRes.stdout}`);
} finally {
	rmSync(sandbox, { recursive: true, force: true });
}

console.log(`app-paths: ${passed} checks passed`);
