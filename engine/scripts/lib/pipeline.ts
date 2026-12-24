/**
 * Render pipeline (blueprint §3.3 "content-hash caching"):
 *   EDD → per-beat renders (video only, cached by content hash) → lossless concat → narration mux.
 * Changing one beat re-renders one beat.
 */
import { openBrowser, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCacheDir, resolveAppPaths, resolveRemotionBundleDir } from '../../../app/shared/app-paths';
import { Edd, type Beat } from '../../src/edd/schema';
import { beatFrameRange } from '../../src/edd/timing';
import { buildFastPage, hasFastPage } from './fast';
import { fileFingerprint, hashTree, sha256, stableStringify } from './hash';
import { ffmpegPath, h264Args, runFfmpeg as ffmpeg } from './ffmpeg';
import { concurrencyFor, isForceCpu, probeHardware, requireRemotionBrowser, resolveEncoder } from './hw';
import { startMediaServer } from './media-server';
import { renderH264 } from './render-h264';

function resolveEngineDir(): string {
	if (typeof import.meta !== 'undefined' && typeof import.meta.url === 'string') {
		return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
	}
	return join(resolveAppPaths().repoRoot, 'engine');
}

const ENGINE_DIR = resolveEngineDir();

export interface RenderOptions {
	eddPath: string;
	out?: string;
	scale?: number;
	concurrency?: number;
	/** Prefer GPU encoding when enabled. */
	hw?: boolean;
	useCache?: boolean;
	jpegQuality?: number;
	x264Preset?: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium';
	crf?: number;
	videoBitrate?: string;
	/** Render only these beat indices (benchmarks); skips the audio mux. */
	beats?: number[];
	cacheDir?: string;
	quiet?: boolean;
}

export interface BeatReport {
	id: string;
	frames: number;
	cached: boolean;
	seconds: number;
	fps: number;
	file: string;
}

export interface RenderReport {
	output: string;
	width: number;
	height: number;
	encoder: string;
	concurrency: number;
	totalFrames: number;
	renderedFrames: number;
	bundleSeconds: number;
	beatsSeconds: number;
	concatSeconds: number;
	totalSeconds: number;
	renderFps: number;
	beats: BeatReport[];
}

/** Return true when runtime webpack bundling is disabled (packaged builds or CLS_NO_RUNTIME_BUNDLE=1). */
export function isRuntimeBundlerDisabled(env: Record<string, string | undefined> = process.env): boolean {
	return /^(1|true|yes)$/i.test((env.CLS_NO_RUNTIME_BUNDLE ?? '').trim()) || resolveAppPaths({ env }).packaged;
}

function readPrebuiltBundleHash(bundleDir: string): string {
	const metaPath = join(bundleDir, '.build-meta.json');
	if (!existsSync(metaPath)) return 'prebuilt';
	try {
		const parsed = JSON.parse(readFileSync(metaPath, 'utf8')) as { engineHash?: unknown };
		if (typeof parsed?.engineHash === 'string' && parsed.engineHash.trim()) {
			return parsed.engineHash.trim();
		}
	} catch {
		// Fall back cleanly if metadata file is absent or malformed.
	}
	return 'prebuilt';
}

/** Bundle the engine once per source version, or return the prebuilt packaged bundle. */
export const getBundle = async (quiet = false) => {
	const envBundle = process.env.CLS_REMOTION_BUNDLE?.trim();
	if (envBundle && !existsSync(join(envBundle, 'index.html'))) {
		throw new Error(`Prebuilt Remotion render bundle is missing at CLS_REMOTION_BUNDLE ("${envBundle}" has no index.html).`);
	}
	const prebuilt = resolveRemotionBundleDir();
	if (prebuilt) {
		return { serveUrl: prebuilt, engineHash: readPrebuiltBundleHash(prebuilt) };
	}
	if (isRuntimeBundlerDisabled()) {
		const expectedDir = join(resolveAppPaths().resourcesDir, 'remotion-bundle');
		throw new Error(
			`Prebuilt Remotion render bundle is missing (expected index.html in "${expectedDir}"). Runtime webpack bundling is disabled; run "npm run build:dist" or set CLS_REMOTION_BUNDLE.`,
		);
	}
	const engineHash = hashTree(join(ENGINE_DIR, 'src'), join(ENGINE_DIR, 'public')).slice(0, 16);
	const outDir = join(getCacheDir(), 'bundles', engineHash);
	if (!existsSync(join(outDir, 'index.html'))) {
		if (!quiet) console.log(`bundling engine ${engineHash}…`);
		const { bundle } = await import('@remotion/bundler');
		await bundle({ entryPoint: join(ENGINE_DIR, 'src', 'index.ts'), outDir, publicDir: join(ENGINE_DIR, 'public') });
	}
	if (!hasFastPage(outDir)) await buildFastPage(outDir);
	return { serveUrl: outDir, engineHash };
};

/** Media files a beat depends on (base footage + any layer prop named src). */
const beatAssets = (beat: Beat): string[] => {
	const out: string[] = [];
	if ('src' in beat.base) out.push(beat.base.src);
	for (const l of beat.layers) if (typeof l.props.src === 'string') out.push(l.props.src);
	return out;
};

export const renderEdd = async (opts: RenderOptions): Promise<RenderReport> => {
	const t0 = performance.now();
	const eddPath = resolve(opts.eddPath);
	const projectDir = dirname(eddPath);
	const edd = Edd.parse(JSON.parse(readFileSync(eddPath, 'utf8')));
	const { fps } = edd.format;
	const scale = opts.scale ?? 1;
	const width = Math.round(edd.format.width * scale / 2) * 2;
	const height = Math.round(edd.format.height * scale / 2) * 2;
	const freeRam = os.freemem();
	const availableConcurrency = concurrencyFor(os.cpus().length, freeRam / 1024 ** 3, isForceCpu(), width, height);
	const concurrency = Math.min(opts.concurrency ?? 6, availableConcurrency);
	const frameCacheBytes = Math.min(512 * 1024 ** 2, Math.floor(freeRam / 8));
	const hw = await probeHardware({ outputDir: projectDir, skipChromeGl: true });
	const { encoder } = resolveEncoder(hw, opts.hw ? 'gpu' : 'cpu');
	const encoderArgs = h264Args(encoder, {
		width, height, fps, crf: opts.crf ?? 18, preset: opts.x264Preset ?? 'veryfast', bitrate: opts.videoBitrate,
	});
	const encoderTag = `${encoder}-${sha256(stableStringify({ encoderArgs, version: hw.ffmpegVersion, path: ffmpegPath() })).slice(0, 12)}`;
	const cacheDir = opts.cacheDir ?? join(projectDir, 'cache', 'beats');
	mkdirSync(cacheDir, { recursive: true });
	const log = (...a: unknown[]) => { if (!opts.quiet) console.log(...a); };

	const tb = performance.now();
	const { serveUrl, engineHash } = await getBundle(opts.quiet);
	const bundleSeconds = (performance.now() - tb) / 1000;

	const browserExecutable = requireRemotionBrowser();
	const media = await startMediaServer(projectDir);
	const chromiumOptions = { gl: hw.chromeGl };
	const browser = await openBrowser('chrome', { browserExecutable, chromiumOptions });
	const indices = opts.beats ?? edd.beats.map((_, i) => i);
	const reports: BeatReport[] = [];
	const tBeats = performance.now();
	try {
		for (const i of indices) {
			const beat = edd.beats[i];
			const { durationInFrames } = beatFrameRange(beat, fps);
			const key = sha256(
				stableStringify({
					engineHash,
					lib: edd.componentLibrary,
					format: edd.format,
					look: edd.look,
					durationInFrames,
					beat: { ...beat, start: undefined, end: undefined, meta: undefined },
					assets: beatAssets(beat).map((a) => [a, fileFingerprint(join(projectDir, a))]),
				}),
			).slice(0, 20);
			const file = join(cacheDir, `${key}-${width}x${height}-${encoderTag}.mp4`);
			if (opts.useCache !== false && existsSync(file)) {
				reports.push({ id: beat.id, frames: durationInFrames, cached: true, seconds: 0, fps: 0, file });
				log(`  ${beat.id.padEnd(10)} ${String(durationInFrames).padStart(5)} frames  cached`);
				continue;
			}
			const inputProps = { edd, assetBase: media.url, beatIndex: i };
			const tr = performance.now();
			const composition = await selectComposition({ serveUrl, id: 'EddBeat', inputProps, puppeteerInstance: browser, logLevel: 'error' });
			const tmp = `${file}.part.mp4`;
			try {
				await renderH264(tmp, encoderArgs, width, height, {
					composition, serveUrl, inputProps, muted: true, scale, concurrency,
					offthreadVideoThreads: Math.min(2, concurrency), offthreadVideoCacheSizeInBytes: frameCacheBytes,
					jpegQuality: opts.jpegQuality ?? 90, chromiumOptions, puppeteerInstance: browser,
					logLevel: 'error', onFrameUpdate: () => {},
				});
				renameSync(tmp, file);
			} finally {
				rmSync(tmp, { force: true });
			}
			const seconds = (performance.now() - tr) / 1000;
			reports.push({ id: beat.id, frames: durationInFrames, cached: false, seconds, fps: durationInFrames / seconds, file });
			log(`  ${beat.id.padEnd(10)} ${String(durationInFrames).padStart(5)} frames  ${seconds.toFixed(1)} s  (${(durationInFrames / seconds).toFixed(1)} fps)`);
		}
	} finally {
		await browser.close({ silent: true });
		await media.close();
	}
	const beatsSeconds = (performance.now() - tBeats) / 1000;

	// Concatenate beats without re-encoding, then lay the narration over the whole timeline.
	const tc = performance.now();
	const output = resolve(opts.out ?? join(projectDir, 'renders', `${basename(eddPath, '.json')}-${height}p-${encoderTag}.mp4`));
	mkdirSync(dirname(output), { recursive: true });
	const list = `${output}.concat.txt`;
	writeFileSync(list, reports.map((r) => `file '${r.file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
	const voice = edd.audio.voice;
	if (voice && !opts.beats) {
		const silent = `${output}.video.mp4`;
		ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
		const delayMs = Math.round(voice.start * 1000);
		// Sound effects are mixed in at volumes relative to the narration, and the mix is normalised to -14 LUFS once. Missing files are skipped with a warning, not fatal.
		const sfx = edd.audio.sfx.filter((c) => !c.meta.disabled).filter((c) => {
			const ok = existsSync(join(projectDir, c.src));
			if (!ok) console.warn(`sfx ${c.id}: ${c.src} not found, skipped`);
			return ok;
		});
		const total = edd.beats[edd.beats.length - 1].end;
		const inputs = ['-i', silent, '-ss', String(voice.from), '-i', join(projectDir, voice.src), ...sfx.flatMap((c) => ['-i', join(projectDir, c.src)])];
		const parts = [`[1:a]${delayMs ? `adelay=${delayMs}:all=1,` : ''}volume=${voice.volume},acompressor=threshold=0.09:ratio=3:attack=5:release=120:makeup=1,aresample=48000,apad=whole_dur=${total}[v]`]; // padded to exactly the video's length: a bare apad is endless and can hang the mux
		sfx.forEach((c, k) => parts.push(`[${k + 2}:a]aresample=48000,adelay=${Math.round(c.at * 1000)}:all=1,volume=${c.volume}[s${k}]`));
		const mixed = sfx.length
			? `[v]${sfx.map((_, k) => `[s${k}]`).join('')}amix=inputs=${sfx.length + 1}:duration=first:normalize=0:dropout_transition=0`
			: '[v]anull';
		// YouTube plays everything at about -14 LUFS. Two passes: measure the whole mix, then apply the exact gain
		// (a single dynamic pass undershot: -16.1 LUFS measured on the first render with sound effects).
		const graph = (ln: string) => [...parts, `${mixed},${ln},aresample=48000[a]`].join(';');
		const measure = spawnSync(ffmpegPath(), ['-hide_banner', '-nostats', ...inputs, '-t', String(total), '-filter_complex',
			graph('loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json'), '-map', '[a]', '-f', 'null', '-'], { encoding: 'utf8' });
		const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(measure.stderr ?? '')?.[0];
		// loudnorm in linear mode refuses to reach -14 LUFS when the true-peak ceiling is in the way (speech peaks high,
		// effects add more): measured -15.4 LUFS. So apply the exact gain, then a soft limiter catches the peaks.
		let ln = 'loudnorm=I=-14:TP=-1.5:LRA=11';
		if (json) {
			const m = JSON.parse(json) as Record<string, string>;
			const gain = -14 - Number(m.input_i);
			if (Number.isFinite(gain)) ln = `volume=${gain.toFixed(2)}dB,alimiter=limit=0.7:attack=5:release=60:level=false`;
		}
		ffmpeg([
			...inputs,
			'-filter_complex', graph(ln),
			'-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(total), '-shortest', '-movflags', '+faststart', output,
		]);
		rmSync(silent);
	} else {
		ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', output]);
	}
	rmSync(list);
	const concatSeconds = (performance.now() - tc) / 1000;

	const totalFrames = reports.reduce((s, r) => s + r.frames, 0);
	const renderedFrames = reports.filter((r) => !r.cached).reduce((s, r) => s + r.frames, 0);
	const totalSeconds = (performance.now() - t0) / 1000;
	const report: RenderReport = {
		output, width, height, encoder: encoderTag, concurrency, totalFrames, renderedFrames,
		bundleSeconds, beatsSeconds, concatSeconds, totalSeconds,
		renderFps: renderedFrames / Math.max(beatsSeconds, 1e-6),
		beats: reports,
	};
	writeFileSync(`${output}.report.json`, JSON.stringify(report, null, 1));
	return report;
};
