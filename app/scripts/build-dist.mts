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
import {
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
import { hashTree } from '../../engine/scripts/lib/hash';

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
	'serve-handler',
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
			if (meta?.engineHash === engineHash) {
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
}
