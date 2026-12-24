/**
 * Hardware probe shared by the server (GET /api/v2/system), the export pipeline, transcription, and the AI router.
 * Detects NVIDIA GPU & VRAM, CPU cores & RAM, free disk space on the output drive, working ffmpeg H.264 encoders
 * (via real 1-second test encodes), and Chrome GL availability.
 *
 * Setting CLS_FORCE_CPU=1 makes every path behave like a 4-core CPU-only laptop (no CUDA, software encoding/GL,
 * capped concurrency, no local LLM) so the CPU-laptop experience can be tested deterministically on a GPU PC.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getStudioRoot, getTmpDir, resolveAppPaths, resolveRemotionBrowser, type PathResolveOptions } from '../../../app/shared/app-paths';
import { h264Args, h264Encoders, hardwareEncoders, probeFfmpeg, softwareEncoders, type EncoderName, type FfmpegBuild } from './ffmpeg';

export type { EncoderName } from './ffmpeg';
export type EncoderMode = 'auto' | 'gpu' | 'cpu';

export interface GpuInfo {
	name: string;
	vramTotalMb: number;
	vramFreeMb: number;
	driver: string;
}

export interface SystemInfo {
	forceCpu: boolean;
	platform: string;
	cpuModel: string;
	cores: number;
	rawCores: number;
	totalRamGb: number;
	freeRamGb: number;
	gpu: GpuInfo | null;
	outputDrive: string;
	freeDiskGb: number | null;
	totalDiskGb: number | null;
	tempDrive: string;
	tempFreeDiskGb: number | null;
	diskWarnings: string[];
	ffmpegOk: boolean;
	ffmpegVersion: string | null;
	ffmpegBuild: FfmpegBuild;
	encoders: Record<EncoderName, boolean>;
	preferredEncoder: EncoderName | null;
	cpuEncoder: EncoderName | null;
	chromeGl: 'angle' | 'swangle';
	chromeGlDetail: string;
	recommendedConcurrency: { hd: number; uhd4k: number };
	asrMode: 'gpu' | 'cpu-int8';
	localLlmAllowed: boolean;
	summary: string;
	probedAt: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export const LOW_DISK_WARNING_GB = 5;

/**
 * Evaluate free space on the studio/output drive and temp drive against `thresholdGb` (default 5 GB),
 * deduplicating when both paths reside on the same mount.
 */
export function evaluateDiskWarnings(
	studioDisk: { mount: string; freeGb: number | null },
	tempDisk?: { mount: string; freeGb: number | null } | null,
	thresholdGb = LOW_DISK_WARNING_GB,
): string[] {
	const norm = (m: string) => m.trim().replace(/[\\/]+$/, '').toLowerCase();
	const sLow = studioDisk.freeGb !== null && studioDisk.freeGb < thresholdGb;
	const tLow = !!tempDisk && tempDisk.freeGb !== null && tempDisk.freeGb < thresholdGb;
	const sameMount = !!tempDisk && norm(studioDisk.mount) === norm(tempDisk.mount);

	const warnings: string[] = [];
	if (sLow && tLow && sameMount && studioDisk.freeGb !== null) {
		warnings.push(
			`Low disk space on studio/temp drive ${studioDisk.mount} (${studioDisk.freeGb.toFixed(1)} GB free; at least ${thresholdGb} GB recommended for renders and caches).`,
		);
		return warnings;
	}
	if (sLow && studioDisk.freeGb !== null) {
		warnings.push(
			`Low disk space on studio drive ${studioDisk.mount} (${studioDisk.freeGb.toFixed(1)} GB free; at least ${thresholdGb} GB recommended for renders and caches).`,
		);
	}
	if (tLow && tempDisk && tempDisk.freeGb !== null && !sameMount) {
		warnings.push(
			`Low disk space on temp drive ${tempDisk.mount} (${tempDisk.freeGb.toFixed(1)} GB free; at least ${thresholdGb} GB recommended for temporary render files).`,
		);
	}
	return warnings;
}

export function isForceCpu(): boolean {
	const v = (process.env.CLS_FORCE_CPU ?? '').trim().toLowerCase();
	return v === '1' || v === 'true' || v === 'yes';
}

export function freeDiskSpaceGb(targetDir: string): { freeGb: number | null; totalGb: number | null; mount: string } {
	let probePath = path.resolve(targetDir);
	while (!existsSync(probePath)) {
		const parent = path.dirname(probePath);
		if (parent === probePath) break;
		probePath = parent;
	}
	const mount = path.parse(probePath).root || probePath;
	try {
		const st = statfsSync(probePath);
		const freeGb = r1((Number(st.bavail) * Number(st.bsize)) / 1024 ** 3);
		const totalGb = r1((Number(st.blocks) * Number(st.bsize)) / 1024 ** 3);
		return { freeGb, totalGb, mount };
	} catch {
		return { freeGb: null, totalGb: null, mount };
	}
}

function probeNvidiaGpu(): GpuInfo | null {
	const r = spawnSync('nvidia-smi', ['--query-gpu=name,memory.total,memory.free,driver_version', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
	if (r.status !== 0 || !r.stdout?.trim()) return null;
	const line = r.stdout.trim().split(/\r?\n/)[0];
	const parts = line.split(',').map((s) => s.trim());
	if (parts.length < 4) return null;
	const vramTotalMb = Number(parts[1]);
	const vramFreeMb = Number(parts[2]);
	if (!Number.isFinite(vramTotalMb)) return null;
	return { name: parts[0], vramTotalMb, vramFreeMb: Number.isFinite(vramFreeMb) ? vramFreeMb : 0, driver: parts[3] };
}

/** Try a real 1-second 320x180 encode with `enc` to confirm the driver and encoder actually work. */
function testEncoder(binary: string, enc: EncoderName): boolean {
	const r = spawnSync(binary, [
		'-hide_banner', '-loglevel', 'error',
		'-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=1',
		...h264Args(enc, { width: 320, height: 180, fps: 30, crf: 18, preset: 'veryfast' }), '-f', 'null', '-',
	], { encoding: 'utf8', timeout: 10000, windowsHide: true });
	return r.status === 0;
}

/** Size Remotion render tab concurrency from CPU cores and free RAM (leaving >= 2 GB OS headroom). */
export function concurrencyFor(cores: number, freeRamGb: number, forceCpu: boolean, width = 1920, height = 1080): number {
	const is4k = width * height > 1920 * 1080 * 1.25;
	const perTabGb = is4k ? 1.35 : 0.55;
	const ramCap = Math.max(1, Math.floor(Math.max(1, freeRamGb - 2.0) / perTabGb));
	const coreCap = forceCpu
		? (is4k ? 2 : Math.min(3, Math.max(1, cores - 1)))
		: (is4k ? Math.min(4, Math.max(1, Math.floor(cores / 2))) : Math.min(6, Math.max(1, Math.floor(cores * 0.6))));
	return Math.max(1, Math.min(coreCap, ramCap));
}

/** Locate an already-installed or bundled Remotion chrome-headless-shell binary (never triggers downloads). */
export function findRemotionBrowser(opts?: PathResolveOptions): string | null {
	return resolveRemotionBrowser(opts);
}

/**
 * Return the Remotion render browser path or throw a clear error if missing.
 * Prevents Remotion's openBrowser() from ever silently downloading Chrome at runtime.
 */
export function requireRemotionBrowser(opts?: PathResolveOptions): string {
	const resolved = findRemotionBrowser(opts);
	if (resolved) return resolved;
	const env = opts?.env ?? process.env;
	const override = env.CLS_BROWSER_EXECUTABLE?.trim();
	if (override) {
		throw new Error(
			`Render browser executable is missing at CLS_BROWSER_EXECUTABLE ("${override}"). Runtime browser downloads are disabled; check CLS_BROWSER_EXECUTABLE or reinstall Chumps Lab Studio.`,
		);
	}
	const paths = resolveAppPaths(opts);
	const expectedDir = path.join(paths.resourcesDir, 'chrome-headless-shell');
	throw new Error(
		`Bundled render browser (chrome-headless-shell) is missing from "${expectedDir}". Runtime browser downloads are disabled; reinstall Chumps Lab Studio, run "npm run build:dist" to stage the browser, or set CLS_BROWSER_EXECUTABLE.`,
	);
}

async function probeChromeGl(forceCpu: boolean): Promise<{ gl: 'angle' | 'swangle'; detail: string }> {
	if (forceCpu) return { gl: 'swangle', detail: 'Software GL forced (CLS_FORCE_CPU=1)' };
	const browserExecutable = findRemotionBrowser();
	if (!browserExecutable) {
		return {
			gl: 'swangle',
			detail: 'Bundled render browser (chrome-headless-shell) is missing; skipped GL probe (no runtime download)',
		};
	}
	try {
		const { openBrowser } = await import('@remotion/renderer');
		const browser = await openBrowser('chrome', {
			browserExecutable,
			chromiumOptions: { gl: 'angle' },
		});
		try {
			const pages = await browser.pages();
			const page = pages[0];
			if (!page) return { gl: 'angle', detail: 'Chrome ANGLE opened' };
			const info = await page.evaluate(() => {
				const c = document.createElement('canvas');
				const gl = c.getContext('webgl2') || c.getContext('webgl');
				if (!gl) return { ok: false, renderer: 'no WebGL context' };
				const dbg = gl.getExtension('WEBGL_debug_renderer_info');
				const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
				return { ok: true, renderer };
			});
			const sw = /swiftshader|llvmpipe|software|basic render/i.test(info.renderer);
			if (info.ok && !sw) return { gl: 'angle', detail: info.renderer };
			return { gl: 'swangle', detail: info.ok ? `Fallback (${info.renderer})` : info.renderer };
		} finally {
			await browser.close({ silent: true });
		}
	} catch (e) {
		return { gl: 'swangle', detail: `ANGLE check failed: ${e instanceof Error ? e.message.slice(0, 80) : String(e)}` };
	}
}

export function encoderLabel(enc: EncoderName | null, gpu: GpuInfo | null): string {
	if (enc === 'h264_nvenc') return gpu ? `NVENC (${gpu.name.replace(/^NVIDIA GeForce\s+/i, '')})` : 'NVENC (GPU)';
	if (enc === 'h264_qsv') return 'Intel Quick Sync (QSV)';
	if (enc === 'h264_amf') return 'AMD AMF (GPU)';
	if (enc === 'h264_mf') return 'Media Foundation (CPU)';
	if (enc === 'libopenh264') return 'OpenH264 (CPU)';
	return enc === 'libx264' ? 'x264 (CPU)' : 'H.264 encoder unavailable';
}

export const isHardwareEncoder = (encoder: EncoderName) => hardwareEncoders.some((entry) => entry === encoder);

/** The configured override is strict, so a failed test cannot silently pass using another codec. */
export function encoderChoices(hw: Pick<SystemInfo, 'forceCpu' | 'encoders' | 'ffmpegBuild'>, mode: EncoderMode, override = process.env.CLS_H264_ENCODER): EncoderName[] {
	const available = hw.forceCpu || mode === 'cpu' ? softwareEncoders : h264Encoders;
	const working = available.filter((encoder) => hw.encoders[encoder] && (encoder !== 'libx264' || hw.ffmpegBuild.gpl));
	const forced = override?.trim();
	if (forced) {
		const selected = working.find((encoder) => encoder === forced);
		if (!selected) throw new Error(`CLS_H264_ENCODER=${forced} is unavailable in this FFmpeg build or export mode. Working choices: ${working.join(', ') || 'none'}.`);
		return [selected];
	}
	return working;
}

export function resolveEncoder(hw: SystemInfo, mode: EncoderMode = 'auto', override?: string) {
	const encoder = encoderChoices(hw, mode, override)[0];
	if (!encoder) throw new Error('No working H.264 encoder in the configured FFmpeg. Set CLS_FFMPEG to a build with a compatible H.264 encoder.');
	const hardware = isHardwareEncoder(encoder);
	const note = mode === 'gpu' && !hardware ? `No working GPU H.264 encoder selected. Using ${encoderLabel(encoder, hw.gpu)}.` : undefined;
	return { encoder, hardware, note };
}

let cached: SystemInfo | null = null;
let inflight: Promise<SystemInfo> | null = null;
let loggedFfmpeg = false;

/** Probe the machine once and cache the result. Pass `refresh: true` to re-run, or `skipChromeGl: true` for fast CLI sync checks. */
export async function probeHardware(opts: { outputDir?: string; refresh?: boolean; skipChromeGl?: boolean } = {}): Promise<SystemInfo> {
	const forceCpu = isForceCpu();
	// The editor has looked already and tells its exports (server/export-jobs.ts): trying every encoder takes a second.
	if (!cached && !opts.refresh && process.env.CLS_HARDWARE) try { cached = JSON.parse(process.env.CLS_HARDWARE) as SystemInfo; } catch { /* then we look ourselves */ }
	if (cached && !opts.refresh && cached.forceCpu === forceCpu) {
		// Always refresh live free RAM & disk space even on cached probe
		const disk = freeDiskSpaceGb(opts.outputDir ?? cached.outputDrive);
		const tempDisk = freeDiskSpaceGb(getTmpDir());
		const diskWarnings = evaluateDiskWarnings(disk, tempDisk);
		cached = {
			...cached,
			freeRamGb: r1(os.freemem() / 1024 ** 3),
			freeDiskGb: disk.freeGb,
			totalDiskGb: disk.totalGb,
			tempDrive: tempDisk.mount,
			tempFreeDiskGb: tempDisk.freeGb,
			diskWarnings,
		};
		return cached;
	}
	if (inflight && !opts.refresh) return inflight;
	inflight = (async () => {
		const rawCores = os.cpus().length || 4;
		const cores = forceCpu ? Math.min(4, rawCores) : rawCores;
		const cpuModel = (os.cpus()[0]?.model ?? 'Unknown CPU').trim();
		const totalRamGb = r1(os.totalmem() / 1024 ** 3);
		const freeRamGb = r1(os.freemem() / 1024 ** 3);
		const gpu = forceCpu ? null : probeNvidiaGpu();
		const studioRoot = getStudioRoot();
		const outputDir = opts.outputDir ?? (existsSync(studioRoot) ? studioRoot : existsSync(path.dirname(studioRoot)) ? path.dirname(studioRoot) : process.cwd());
		const disk = freeDiskSpaceGb(outputDir);
		const tempDisk = freeDiskSpaceGb(getTmpDir());
		const diskWarnings = evaluateDiskWarnings(disk, tempDisk);
		const ff = probeFfmpeg();
		const { ok: ffmpegOk, executable, ...ffmpegBuild } = ff;
		const encoders = {} as Record<EncoderName, boolean>;
		for (const name of h264Encoders) {
			encoders[name] = ffmpegOk && ffmpegBuild.encoders.includes(name) && !(forceCpu && isHardwareEncoder(name))
				&& (name !== 'libx264' || ffmpegBuild.gpl) && testEncoder(executable, name);
		}
		const cpuEncoder = softwareEncoders.find((name) => encoders[name]) ?? null;
		const preferredEncoder = h264Encoders.find((name) => encoders[name]) ?? null;
		if (!loggedFfmpeg) {
			loggedFfmpeg = true;
			const mode = !ffmpegBuild.configurationKnown ? 'configuration unknown' : ffmpegBuild.nonfree ? 'nonfree' : ffmpegBuild.gpl ? 'GPL' : 'LGPL configuration';
			const listed = h264Encoders.filter((name) => ffmpegBuild.encoders.includes(name));
			console.error(`[ffmpeg] ${executable}: ${ffmpegOk ? `${ffmpegBuild.version ?? 'unknown version'} · ${mode} · H.264 listed: ${listed.join(', ') || 'none'}` : 'unavailable'}`);
		}
		const glRes = opts.skipChromeGl
			? { gl: (forceCpu || !gpu ? 'swangle' : 'angle') as 'angle' | 'swangle', detail: forceCpu ? 'Software GL forced (CLS_FORCE_CPU=1)' : gpu ? 'GPU ANGLE' : 'Software GL (no discrete GPU)' }
			: await probeChromeGl(forceCpu);
		const recommendedConcurrency = {
			hd: concurrencyFor(cores, freeRamGb, forceCpu, 1920, 1080),
			uhd4k: concurrencyFor(cores, freeRamGb, forceCpu, 3840, 2160),
		};
		const asrMode: 'gpu' | 'cpu-int8' = !forceCpu && gpu && gpu.vramTotalMb >= 3000 ? 'gpu' : 'cpu-int8';
		// Bonsai 27B needs ~6 GB VRAM; skip local LLM completely on CPU-only laptops or GPUs < 6.5 GB VRAM.
		const localLlmAllowed = !forceCpu && !!gpu && gpu.vramTotalMb >= 6500;
		const encText = encoderLabel(preferredEncoder, gpu);
		const summary = forceCpu
			? `${encText}, ${recommendedConcurrency.hd} render threads · CPU-laptop mode (CLS_FORCE_CPU=1)`
			: `${encText}, ${recommendedConcurrency.hd} render threads · ${glRes.gl === 'angle' ? 'GPU GL' : 'Software GL'}`;
		const info: SystemInfo = {
			forceCpu, platform: `${os.platform()} ${os.arch()}`, cpuModel, cores, rawCores, totalRamGb, freeRamGb,
			gpu, outputDrive: disk.mount, freeDiskGb: disk.freeGb, totalDiskGb: disk.totalGb,
			tempDrive: tempDisk.mount, tempFreeDiskGb: tempDisk.freeGb, diskWarnings,
			ffmpegOk, ffmpegVersion: ffmpegBuild.version, ffmpegBuild, encoders, preferredEncoder, cpuEncoder,
			chromeGl: glRes.gl, chromeGlDetail: glRes.detail, recommendedConcurrency,
			asrMode, localLlmAllowed, summary, probedAt: Date.now(),
		};
		cached = info;
		return info;
	})().finally(() => { inflight = null; });
	return inflight;
}

/** Synchronous cached snapshot (or fast non-GL fallback) for callers that cannot await startup probe. */
export function cachedHardware(): SystemInfo | null {
	return cached;
}
