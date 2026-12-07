/**
 * Hardware probe shared by the server (GET /api/v2/system), the export pipeline, transcription, and the AI router.
 * Detects NVIDIA GPU & VRAM, CPU cores & RAM, free disk space on the output drive, working ffmpeg H.264 encoders
 * (via real 1-second test encodes), and Chrome GL availability.
 *
 * Setting CLS_FORCE_CPU=1 makes every path behave like a 4-core CPU-only laptop (no CUDA, x264 only, swangle GL,
 * capped concurrency, no local LLM) so the CPU-laptop experience can be tested deterministically on a GPU PC.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type EncoderName = 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'libx264';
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
	ffmpegOk: boolean;
	ffmpegVersion: string | null;
	encoders: Record<EncoderName, boolean>;
	preferredEncoder: EncoderName;
	chromeGl: 'angle' | 'swangle';
	chromeGlDetail: string;
	recommendedConcurrency: { hd: number; uhd4k: number };
	asrMode: 'gpu' | 'cpu-int8';
	localLlmAllowed: boolean;
	summary: string;
	probedAt: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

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

function probeFfmpeg(): { ok: boolean; version: string | null } {
	const r = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
	if (r.status !== 0 || !r.stdout) return { ok: false, version: null };
	const first = r.stdout.split(/\r?\n/)[0]?.trim() ?? '';
	const m = /ffmpeg version (\S+)/i.exec(first);
	return { ok: true, version: m ? m[1] : first.slice(0, 40) };
}

/** Try a real 1-second 320x180 encode with `enc` to confirm the driver and encoder actually work. */
function testEncoder(enc: EncoderName): boolean {
	const r = spawnSync('ffmpeg', [
		'-hide_banner', '-loglevel', 'error',
		'-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=1',
		'-c:v', enc, '-pix_fmt', 'yuv420p', '-f', 'null', '-',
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

/** Locate an already-installed Remotion chrome-headless-shell binary so startup probes never re-download Chrome to C:. */
export function findRemotionBrowser(): string | null {
	const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
	const roots = [
		path.join(repoRoot, 'engine', 'node_modules', '.remotion', 'chrome-headless-shell'),
		path.join(repoRoot, 'app', 'node_modules', '.remotion', 'chrome-headless-shell'),
		path.join(repoRoot, 'node_modules', '.remotion', 'chrome-headless-shell'),
	];
	const exeName = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
	const walk = (dir: string, depth = 0): string | null => {
		if (depth > 4 || !existsSync(dir)) return null;
		for (const ent of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, ent.name);
			if (ent.isFile() && ent.name === exeName) return full;
			if (ent.isDirectory()) { const hit = walk(full, depth + 1); if (hit) return hit; }
		}
		return null;
	};
	for (const r of roots) { const hit = walk(r); if (hit) return hit; }
	return null;
}

async function probeChromeGl(forceCpu: boolean): Promise<{ gl: 'angle' | 'swangle'; detail: string }> {
	if (forceCpu) return { gl: 'swangle', detail: 'Software GL forced (CLS_FORCE_CPU=1)' };
	try {
		const { openBrowser } = await import('@remotion/renderer');
		const browserExecutable = findRemotionBrowser();
		const browser = await openBrowser('chrome', {
			...(browserExecutable ? { browserExecutable } : {}),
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

export function encoderLabel(enc: EncoderName, gpu: GpuInfo | null): string {
	if (enc === 'h264_nvenc') return gpu ? `NVENC (${gpu.name.replace(/^NVIDIA GeForce\s+/i, '')})` : 'NVENC (GPU)';
	if (enc === 'h264_qsv') return 'Intel Quick Sync (QSV)';
	if (enc === 'h264_amf') return 'AMD AMF (GPU)';
	return 'x264 (CPU)';
}

/** Pick an encoder given the user's mode (auto / gpu / cpu) and probe result. */
export function resolveEncoder(hw: SystemInfo, mode: EncoderMode = 'auto'): { encoder: EncoderName; hardware: boolean; note?: string } {
	if (hw.forceCpu || mode === 'cpu') return { encoder: 'libx264', hardware: false };
	const hwEnc = (['h264_nvenc', 'h264_qsv', 'h264_amf'] as const).find((k) => hw.encoders[k]);
	if (mode === 'gpu') {
		if (hwEnc) return { encoder: hwEnc, hardware: true };
		return { encoder: 'libx264', hardware: false, note: 'No working GPU H.264 encoder detected — fell back to x264 on CPU.' };
	}
	return hwEnc ? { encoder: hwEnc, hardware: true } : { encoder: 'libx264', hardware: false };
}

let cached: SystemInfo | null = null;
let inflight: Promise<SystemInfo> | null = null;

/** Probe the machine once and cache the result. Pass `refresh: true` to re-run, or `skipChromeGl: true` for fast CLI sync checks. */
export async function probeHardware(opts: { outputDir?: string; refresh?: boolean; skipChromeGl?: boolean } = {}): Promise<SystemInfo> {
	const forceCpu = isForceCpu();
	if (cached && !opts.refresh && cached.forceCpu === forceCpu) {
		// Always refresh live free RAM & disk space even on cached probe
		const disk = freeDiskSpaceGb(opts.outputDir ?? cached.outputDrive);
		cached = { ...cached, freeRamGb: r1(os.freemem() / 1024 ** 3), freeDiskGb: disk.freeGb, totalDiskGb: disk.totalGb };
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
		const outputDir = opts.outputDir ?? (existsSync('D:/ChumpsLabStudio') ? 'D:/ChumpsLabStudio' : process.cwd());
		const disk = freeDiskSpaceGb(outputDir);
		const ff = probeFfmpeg();
		const encoders: Record<EncoderName, boolean> = {
			h264_nvenc: !forceCpu && ff.ok ? testEncoder('h264_nvenc') : false,
			h264_qsv: !forceCpu && ff.ok ? testEncoder('h264_qsv') : false,
			h264_amf: !forceCpu && ff.ok ? testEncoder('h264_amf') : false,
			libx264: ff.ok ? testEncoder('libx264') : false,
		};
		const preferredEncoder: EncoderName = (['h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264'] as const).find((k) => encoders[k]) ?? 'libx264';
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
			ffmpegOk: ff.ok, ffmpegVersion: ff.version, encoders, preferredEncoder,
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
