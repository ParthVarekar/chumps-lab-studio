/**
 * Bundles Chumps Lab Studio server, export worker, and CLI into standalone CommonJS targets
 * under `app/dist-server/` so packaged builds run directly via Electron's `ELECTRON_RUN_AS_NODE=1`
 * with zero runtime dependency on external `node` or `tsx` (T-0064).
 *
 * Usage:
 *   cd app && npm run build:dist
 *   node ../node_modules/tsx/dist/cli.mjs scripts/build-dist.mts
 */
import esbuild, { type Plugin } from 'esbuild';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(APP_DIR, '..');
const ENGINE_DIR = path.join(REPO_ROOT, 'engine');
const OUT_DIR = path.join(APP_DIR, 'dist-server');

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

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
	const built = await buildDistBundles();
	for (const b of built) {
		console.log(`[build-dist] ${b.name.padEnd(10)} -> ${path.relative(REPO_ROOT, b.outfile)} (${(b.bytes / 1024).toFixed(1)} KB)`);
	}
}
