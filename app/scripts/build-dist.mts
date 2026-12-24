/**
 * Bundles Chumps Lab Studio server, export worker, and CLI into standalone CommonJS targets
 * under `app/dist-server/`, builds the prebuilt Remotion render bundle under
 * `app/build-resources/remotion-bundle/`, and stages the on-disk `chrome-headless-shell` binary
 * under `app/build-resources/chrome-headless-shell/` so packaged builds run with zero runtime
 * `node`, `tsx`, webpack bundling, or browser downloads (T-0064, T-0065).
 *
 * Usage:
 *   cd app && npm run build:dist
 *   node ../node_modules/tsx/dist/cli.mjs scripts/build-dist.mts [--only=server] [--skip-remotion] [--skip-browser] [--force]
 */
import esbuild, { type Plugin } from 'esbuild';
import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildFastPage, hasFastPage } from '../../engine/scripts/lib/fast';
import { probeFfmpeg, shippableH264Encoders, type FfmpegProbeResult } from '../../engine/scripts/lib/ffmpeg';
import { hashTree } from '../../engine/scripts/lib/hash';
import { LicenceConfig } from '../shared/licence';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const ENGINE_DIR = path.join(REPO_ROOT, 'engine');
const OUT_DIR = path.join(APP_DIR, 'dist-server');
const RESOURCES_DIR = path.join(APP_DIR, 'build-resources');

const EXTERNALS = [
	'@remotion/renderer',
	'@remotion/compositor-*',
	'@remotion/bundler',
	'electron',
	'esbuild', // (only for building; what it would build at run time is built in)
];

const workspacePlugin: Plugin = {
	name: 'cls-workspace-aliases',
	setup(build) {
		build.onResolve({ filter: /^@cls\/engine\// }, (args) => {
			const rel = args.path.slice('@cls/engine/'.length);
			return build.resolve(`./${rel}`, { resolveDir: ENGINE_DIR, kind: args.kind });
		});
	},
};

export interface DistBuildTarget {
	name: string;
	entry: string;
	outfile: string;
	bytes: number;
}

export async function buildDistBundles(outDir = OUT_DIR): Promise<DistBuildTarget[]> {
	mkdirSync(outDir, { recursive: true });
	// Checked here, so that a typing error in it shows up now and not at a customer's.
	const licence = JSON.stringify(LicenceConfig.parse(JSON.parse(readFileSync(process.env.CLS_LICENCE_CONFIG_FILE ?? path.join(APP_DIR, 'licence.config.json'), 'utf8'))));
	const targets = [
		{ name: 'main', entry: path.join(APP_DIR, 'server', 'main.ts'), outfile: path.join(outDir, 'main.cjs') },
		{ name: 'export-seq', entry: path.join(ENGINE_DIR, 'scripts', 'export-seq.ts'), outfile: path.join(outDir, 'export-seq.cjs') },
		{ name: 'cls', entry: path.join(APP_DIR, 'cli', 'entry.ts'), outfile: path.join(outDir, 'cls.cjs') },
	];

	const results: DistBuildTarget[] = [];
	const nodePaths = [
		path.join(REPO_ROOT, 'node_modules'),
		path.join(APP_DIR, 'node_modules'),
		path.join(ENGINE_DIR, 'node_modules'),
	];

	for (const t of targets) {
		await esbuild.build({
			entryPoints: [t.entry],
			outfile: t.outfile,
			bundle: true,
			platform: 'node',
			target: 'node22',
			format: 'cjs',
			jsx: 'automatic',
			sourcemap: false,
			minify: false,
			mainFields: ['module', 'main'],
			nodePaths,
			external: EXTERNALS,
			plugins: [workspacePlugin],
			define: {
				'process.env.CLS_BUNDLED_SERVER': '"1"',
				// Selling is decided here, once: the finished program doesn't look at its environment (shared/licence.ts).
				'process.env.CLS_LICENCE_CONFIG': JSON.stringify(licence),
				'process.env.CLS_VERSION': JSON.stringify((JSON.parse(readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')) as { version: string }).version),
			},
			logOverride: {
				'empty-import-meta': 'silent',
			},
			logLevel: 'warning',
		});

		const st = statSync(t.outfile);
		if (st.size < 10_000) {
			throw new Error(`Bundled target ${t.name} looks unexpectedly small (${st.size} bytes)`);
		}
		results.push({ ...t, bytes: st.size });
	}

	const clsCode = readFileSync(path.join(outDir, 'cls.cjs'), 'utf8');
	if (/tsx[\\/]esm[\\/]api/.test(clsCode)) {
		throw new Error('dist-server/cls.cjs must not bundle tsx runtime hooks');
	}

	return results;
}

export interface RemotionBundleResult {
	outDir: string;
	engineHash: string;
	reused: boolean;
}

export interface BrowserStageResult {
	outDir: string;
	executablePath: string;
	sourceExe: string;
	reused: boolean;
}

/**
 * Build the Remotion webpack render bundle once at build time into `outDir`.
 * Skips rebuilding when `.build-meta.json` matches the current engine source + public hash unless `force: true`.
 */
export async function buildRemotionBundle(
	outDir = path.join(RESOURCES_DIR, 'remotion-bundle'),
	opts: { force?: boolean } = {},
): Promise<RemotionBundleResult> {
	const engineHash = hashTree(path.join(ENGINE_DIR, 'src'), path.join(ENGINE_DIR, 'public')).slice(0, 16);
	const indexHtml = path.join(outDir, 'index.html');
	const metaPath = path.join(outDir, '.build-meta.json');
	if (!opts.force && existsSync(indexHtml) && existsSync(metaPath)) {
		try {
			const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { engineHash?: unknown };
			if (meta?.engineHash === engineHash && hasFastPage(outDir)) {
				return { outDir, engineHash, reused: true };
			}
		} catch {
			// Rebuild if metadata cannot be read.
		}
	}

	mkdirSync(path.dirname(outDir), { recursive: true });
	const tmpOut = `${outDir}.building-${process.pid}`;
	rmSync(tmpOut, { recursive: true, force: true });
	try {
		const { bundle } = await import('@remotion/bundler');
		await bundle({
			entryPoint: path.join(ENGINE_DIR, 'src', 'index.ts'),
			outDir: tmpOut,
			publicDir: path.join(ENGINE_DIR, 'public'),
		});
		if (!existsSync(path.join(tmpOut, 'index.html'))) {
			throw new Error(`Remotion build produced no index.html in "${tmpOut}"`);
		}
		await buildFastPage(tmpOut, ENGINE_DIR);
		writeFileSync(metaPathJoin(tmpOut), JSON.stringify({ engineHash, builtAt: new Date().toISOString() }, null, 2));
		rmSync(outDir, { recursive: true, force: true });
		renameSync(tmpOut, outDir);
	} catch (err) {
		rmSync(tmpOut, { recursive: true, force: true });
		throw err;
	}
	return { outDir, engineHash, reused: false };
}

function metaPathJoin(dir: string): string {
	return path.join(dir, '.build-meta.json');
}

/** Locate an already-downloaded chrome-headless-shell executable on disk (never downloads). */
export function findLocalRemotionBrowserForStaging(excludeDir?: string): string | null {
	const exeName = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
	const excluded = excludeDir ? path.resolve(excludeDir).toLowerCase() : null;
	const isExcluded = (candidate: string) =>
		!!excluded && path.resolve(candidate).toLowerCase().startsWith(excluded + path.sep);

	const envExe = process.env.CLS_BROWSER_EXECUTABLE?.trim();
	if (envExe && existsSync(envExe) && !isExcluded(envExe)) {
		return path.resolve(envExe);
	}

	const walk = (dir: string, depth = 0): string | null => {
		if (depth > 4 || !existsSync(dir)) return null;
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, ent.name);
			if (isExcluded(full)) continue;
			if (ent.isFile() && ent.name === exeName) return full;
			if (ent.isDirectory()) {
				const hit = walk(full, depth + 1);
				if (hit) return hit;
			}
		}
		return null;
	};

	const roots = [
		path.join(ENGINE_DIR, 'node_modules', '.remotion', 'chrome-headless-shell'),
		path.join(APP_DIR, 'node_modules', '.remotion', 'chrome-headless-shell'),
		path.join(REPO_ROOT, 'node_modules', '.remotion', 'chrome-headless-shell'),
	];
	for (const root of roots) {
		const hit = walk(root);
		if (hit) return hit;
	}
	return null;
}

/**
 * Copy the on-disk `chrome-headless-shell` directory into `outDir` for packaging.
 * Never downloads from the network. Reuses unchanged staged files via `.stage-meta.json`.
 */
export function stageRemotionBrowser(
	outDir = path.join(RESOURCES_DIR, 'chrome-headless-shell'),
	opts: { force?: boolean; sourceExe?: string } = {},
): BrowserStageResult {
	const sourceExe = opts.sourceExe ? path.resolve(opts.sourceExe) : findLocalRemotionBrowserForStaging(outDir);
	if (!sourceExe || !existsSync(sourceExe)) {
		throw new Error(
			'No local chrome-headless-shell binary found to stage (checked CLS_BROWSER_EXECUTABLE and node_modules/.remotion/chrome-headless-shell). Automatic downloads are disabled.',
		);
	}

	const sourceDir = path.dirname(sourceExe);
	const exeName = path.basename(sourceExe);
	const subDirName = path.basename(sourceDir);
	const st = statSync(sourceExe);
	const targetDir = path.join(outDir, subDirName);
	const targetExe = path.join(targetDir, exeName);
	const metaPath = path.join(outDir, '.stage-meta.json');

	if (!opts.force && existsSync(targetExe) && existsSync(metaPath)) {
		try {
			const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
				sourceDir?: unknown;
				exeName?: unknown;
				exeSize?: unknown;
				exeMtimeMs?: unknown;
			};
			if (
				meta?.sourceDir === sourceDir &&
				meta?.exeName === exeName &&
				meta?.exeSize === st.size &&
				meta?.exeMtimeMs === Math.trunc(st.mtimeMs)
			) {
				return { outDir, executablePath: targetExe, sourceExe, reused: true };
			}
		} catch {
			// Re-stage if metadata cannot be read.
		}
	}

	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(targetDir, { recursive: true });
	cpSync(sourceDir, targetDir, {
		recursive: true,
		force: true,
		filter: (src) => path.basename(src).toLowerCase() !== 'debug.log',
	});
	if (!existsSync(targetExe)) {
		throw new Error(`Staging chrome-headless-shell failed: expected "${targetExe}"`);
	}
	writeFileSync(
		metaPath,
		JSON.stringify(
			{
				sourceDir,
				exeName,
				exeSize: st.size,
				exeMtimeMs: Math.trunc(st.mtimeMs),
				stagedAt: new Date().toISOString(),
			},
			null,
			2,
		),
	);
	return { outDir, executablePath: targetExe, sourceExe, reused: false };
}

export interface FfmpegStageResult {
	outDir: string;
	ffmpegPath: string;
	ffprobePath: string;
	version: string | null;
	reused: boolean;
}

function resolvePathExecutable(cmd: string): string | null {
	if (path.isAbsolute(cmd) || cmd.includes('/') || cmd.includes('\\')) {
		return existsSync(cmd) ? path.resolve(cmd) : null;
	}
	const locator = process.platform === 'win32' ? 'where.exe' : 'which';
	const r = spawnSync(locator, [cmd], { encoding: 'utf8', timeout: 3000, windowsHide: true });
	if (r.status !== 0 || !r.stdout) return null;
	for (const line of r.stdout.split(/\r?\n/)) {
		const hit = line.trim();
		if (hit && existsSync(hit)) return path.resolve(hit);
	}
	return null;
}

/**
 * Ship-time FFmpeg LGPL licence gate: probe `ffmpegExe` and refuse to package
 * GPL (`--enable-gpl`/`--enable-gplv3`), nonfree (`--enable-nonfree`), unknown configuration,
 * GPL encoders (`libx264`/`libx265`), or builds missing any non-GPL H.264 encoder.
 */
export function validateShippableFfmpeg(ffmpegExe: string): FfmpegProbeResult {
	const probed = probeFfmpeg(ffmpegExe);
	if (!probed.ok) {
		throw new Error(`Cannot package FFmpeg ("${ffmpegExe}"): failed to run "-version".`);
	}
	if (!probed.configurationKnown) {
		throw new Error(
			`Refusing to package FFmpeg ("${ffmpegExe}"): missing "configuration:" flags in "-version" output (cannot verify LGPL compliance).`,
		);
	}
	if (probed.gpl) {
		throw new Error(
			`Refusing to package GPL FFmpeg ("${ffmpegExe}", version ${probed.version ?? 'unknown'}): build includes --enable-gpl. Provide an LGPL-2.1+ build via CLS_FFMPEG or app/bin/ffmpeg.exe (see T-0033 and docs/legal/licensing.md).`,
		);
	}
	if (probed.nonfree) {
		throw new Error(
			`Refusing to package nonfree FFmpeg ("${ffmpegExe}", version ${probed.version ?? 'unknown'}): build includes --enable-nonfree. Provide an LGPL-2.1+ build via CLS_FFMPEG or app/bin/ffmpeg.exe (see T-0033 and docs/legal/licensing.md).`,
		);
	}
	if (probed.encoders.includes('libx264') || probed.encoders.includes('libx265')) {
		throw new Error(
			`Refusing to package FFmpeg ("${ffmpegExe}"): GPL encoder (libx264/libx265) is enabled in "-encoders".`,
		);
	}
	if (!shippableH264Encoders.some((e) => probed.encoders.includes(e))) {
		throw new Error(
			`Refusing to package FFmpeg ("${ffmpegExe}"): no non-GPL H.264 encoder found in "-encoders" (expected one of ${shippableH264Encoders.join(', ')}).`,
		);
	}
	return probed;
}

/**
 * Locate local FFmpeg & FFprobe candidates for staging (`CLS_FFMPEG`/`CLS_FFPROBE` or `app/bin/`).
 * Only checks `PATH` when `allowPathFallback` is enabled (so the ship gate rejects system GPL builds).
 */
export function findLocalFfmpegForStaging(
	opts: {
		ffmpegExe?: string;
		ffprobeExe?: string;
		env?: Record<string, string | undefined>;
		allowPathFallback?: boolean;
	} = {},
): { ffmpegExe: string | null; ffprobeExe: string | null } {
	const env = opts.env ?? process.env;
	const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
	const ffprobeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';

	const explicitFfmpeg = opts.ffmpegExe?.trim() || env.CLS_FFMPEG?.trim();
	const appBinFfmpeg = path.join(APP_DIR, 'bin', ffmpegName);
	let ffmpegExe: string | null = null;
	if (explicitFfmpeg) {
		ffmpegExe = resolvePathExecutable(explicitFfmpeg) ?? explicitFfmpeg;
	} else if (existsSync(appBinFfmpeg)) {
		ffmpegExe = path.resolve(appBinFfmpeg);
	} else if (opts.allowPathFallback) {
		ffmpegExe = resolvePathExecutable(ffmpegName);
	}

	const explicitFfprobe = opts.ffprobeExe?.trim() || env.CLS_FFPROBE?.trim();
	const siblingFfprobe =
		ffmpegExe && existsSync(ffmpegExe) ? path.join(path.dirname(ffmpegExe), ffprobeName) : null;
	const appBinFfprobe = path.join(APP_DIR, 'bin', ffprobeName);
	let ffprobeExe: string | null = null;
	if (explicitFfprobe) {
		ffprobeExe = resolvePathExecutable(explicitFfprobe) ?? explicitFfprobe;
	} else if (siblingFfprobe && existsSync(siblingFfprobe)) {
		ffprobeExe = path.resolve(siblingFfprobe);
	} else if (existsSync(appBinFfprobe)) {
		ffprobeExe = path.resolve(appBinFfprobe);
	} else if (opts.allowPathFallback) {
		ffprobeExe = resolvePathExecutable(ffprobeName);
	}

	return { ffmpegExe, ffprobeExe };
}

/**
 * Validate and stage LGPL `ffmpeg`/`ffprobe` into `outDir` (`app/build-resources/bin`).
 * Refuses any GPL or nonfree build via `validateShippableFfmpeg()`. Returns `null` if no binary
 * is configured yet and `required` is false.
 */
export function stageFfmpegBinaries(
	outDir = path.join(RESOURCES_DIR, 'bin'),
	opts: {
		force?: boolean;
		ffmpegExe?: string;
		ffprobeExe?: string;
		required?: boolean;
		allowPathFallback?: boolean;
		env?: Record<string, string | undefined>;
	} = {},
): FfmpegStageResult | null {
	const { ffmpegExe, ffprobeExe } = findLocalFfmpegForStaging(opts);
	if (!ffmpegExe) {
		if (opts.required) {
			throw new Error(
				'No LGPL FFmpeg binary found to stage (checked CLS_FFMPEG and app/bin). Obtain an LGPL-2.1+ FFmpeg build first (T-0033).',
			);
		}
		return null;
	}

	const probed = validateShippableFfmpeg(ffmpegExe);
	const resolvedFfmpeg = resolvePathExecutable(ffmpegExe);
	if (!resolvedFfmpeg || !existsSync(resolvedFfmpeg)) {
		throw new Error(`Cannot package FFmpeg ("${ffmpegExe}"): executable file not found on disk.`);
	}
	if (!ffprobeExe) {
		throw new Error(
			`Matching ffprobe binary is missing alongside "${resolvedFfmpeg}". Set CLS_FFPROBE or place ffprobe next to ffmpeg.`,
		);
	}
	const resolvedFfprobe = resolvePathExecutable(ffprobeExe);
	if (!resolvedFfprobe || !existsSync(resolvedFfprobe)) {
		throw new Error(`Matching ffprobe binary is missing at "${ffprobeExe}".`);
	}
	const probeRun = spawnSync(resolvedFfprobe, ['-version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
	if (probeRun.status !== 0) {
		throw new Error(`Matching ffprobe binary ("${resolvedFfprobe}") failed "-version".`);
	}

	const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
	const ffprobeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
	const targetFfmpeg = path.join(outDir, ffmpegName);
	const targetFfprobe = path.join(outDir, ffprobeName);
	const metaPath = path.join(outDir, '.stage-meta.json');
	const stF = statSync(resolvedFfmpeg);
	const stP = statSync(resolvedFfprobe);

	if (!opts.force && existsSync(targetFfmpeg) && existsSync(targetFfprobe) && existsSync(metaPath)) {
		try {
			const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
				sourceFfmpeg?: unknown;
				sourceFfprobe?: unknown;
				ffmpegSize?: unknown;
				ffmpegMtimeMs?: unknown;
				ffprobeSize?: unknown;
				ffprobeMtimeMs?: unknown;
				gpl?: unknown;
				nonfree?: unknown;
			};
			if (
				meta?.sourceFfmpeg === resolvedFfmpeg &&
				meta?.sourceFfprobe === resolvedFfprobe &&
				meta?.ffmpegSize === stF.size &&
				meta?.ffmpegMtimeMs === Math.trunc(stF.mtimeMs) &&
				meta?.ffprobeSize === stP.size &&
				meta?.ffprobeMtimeMs === Math.trunc(stP.mtimeMs) &&
				meta?.gpl === false &&
				meta?.nonfree === false
			) {
				return { outDir, ffmpegPath: targetFfmpeg, ffprobePath: targetFfprobe, version: probed.version, reused: true };
			}
		} catch {
			// Re-stage if metadata cannot be read.
		}
	}

	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(outDir, { recursive: true });
	copyFileSync(resolvedFfmpeg, targetFfmpeg);
	copyFileSync(resolvedFfprobe, targetFfprobe);
	writeFileSync(
		metaPath,
		JSON.stringify(
			{
				sourceFfmpeg: resolvedFfmpeg,
				sourceFfprobe: resolvedFfprobe,
				ffmpegSize: stF.size,
				ffmpegMtimeMs: Math.trunc(stF.mtimeMs),
				ffprobeSize: stP.size,
				ffprobeMtimeMs: Math.trunc(stP.mtimeMs),
				version: probed.version,
				gpl: false,
				nonfree: false,
				stagedAt: new Date().toISOString(),
			},
			null,
			2,
		),
	);
	return { outDir, ffmpegPath: targetFfmpeg, ffprobePath: targetFfprobe, version: probed.version, reused: false };
}

function parseResourcesDirFlag(argv: string[]): string {
	const eq = argv.find((a) => a.startsWith('--resources-dir='));
	if (eq) return path.resolve(eq.slice('--resources-dir='.length));
	const idx = argv.indexOf('--resources-dir');
	if (idx >= 0 && argv[idx + 1]) return path.resolve(argv[idx + 1]);
	return RESOURCES_DIR;
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
	const argv = process.argv.slice(2);
	const onlyServer = argv.includes('--only=server');
	const skipRemotion = onlyServer || argv.includes('--skip-remotion');
	const skipBrowser = onlyServer || argv.includes('--skip-browser');
	const requireFfmpeg = argv.includes('--require-ffmpeg');
	const skipFfmpeg = argv.includes('--skip-ffmpeg') || (onlyServer && !requireFfmpeg);
	const force = argv.includes('--force');
	const resourcesDir = parseResourcesDirFlag(argv);

	const built = await buildDistBundles();
	for (const b of built) {
		console.log(`[build-dist] ${b.name.padEnd(10)} -> ${path.relative(REPO_ROOT, b.outfile)} (${(b.bytes / 1024).toFixed(1)} KB)`);
	}

	if (!skipRemotion) {
		const rem = await buildRemotionBundle(path.join(resourcesDir, 'remotion-bundle'), { force });
		console.log(
			`[build-dist] ${'remotion'.padEnd(10)} -> ${path.relative(REPO_ROOT, rem.outDir)} (hash=${rem.engineHash}, ${rem.reused ? 'reused' : 'built'})`,
		);
	}

	if (!skipBrowser) {
		const br = stageRemotionBrowser(path.join(resourcesDir, 'chrome-headless-shell'), { force });
		console.log(
			`[build-dist] ${'browser'.padEnd(10)} -> ${path.relative(REPO_ROOT, br.executablePath)} (${br.reused ? 'reused' : 'staged'})`,
		);
	}

	if (!skipFfmpeg) {
		const ff = stageFfmpegBinaries(path.join(resourcesDir, 'bin'), {
			force,
			required: requireFfmpeg,
			allowPathFallback: requireFfmpeg,
		});
		if (ff) {
			console.log(
				`[build-dist] ${'ffmpeg'.padEnd(10)} -> ${path.relative(REPO_ROOT, ff.outDir)} (version=${ff.version ?? 'unknown'}, LGPL verified, ${ff.reused ? 'reused' : 'staged'})`,
			);
		} else {
			console.log(
				`[build-dist] ${'ffmpeg'.padEnd(10)} -> skipped (no CLS_FFMPEG or app/bin/ffmpeg.exe staged; pass --require-ffmpeg for ship gate after T-0033)`,
			);
		}
	}
}
