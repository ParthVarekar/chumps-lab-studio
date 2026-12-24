/**
 * Export verification suite (QA-018):
 *   1) Builds a real multi-track project in D:/ChumpsLabStudio/projects/_qa-export-verify using QA media
 *      (1080p30.mp4, greenscreen.mp4, alpha.png, audio.mp3, av-sync.mp4) with effects, keyframes, transitions,
 *      titles, burned captions, audio EQ/ducking, and a razor+ripple cut on the A/V sync clip.
 *   2) Exports through the real pipeline2.ts exporter:
 *      - GPU mode (!CLS_FORCE_CPU): tests both GPU encoder and CPU encoder, comparing GPU vs CPU frames.
 *      - CPU mode (CLS_FORCE_CPU=1): tests auto mode and asserts the CPU ladder and swangle were selected.
 *   3) Verifies every export with:
 *      - ffprobe metadata (h264/yuv420p/exact dimensions/fps, aac/48kHz/stereo, matching A/V duration)
 *      - 10 sampled timestamps compared frame-exact against Remotion renderStill (PSNR > 32 dB each, avg > 36.5 dB:
 *        the bars of the test picture are as saturated as can be, and at their edges half the colour resolution of video shows)
 *      - GPU vs CPU exported frames at the 10 timestamps (PSNR > 38 dB)
 *      - A/V sync pulse test: white flash frame vs 1 kHz beep peak <= 1 frame (33.4 ms) on every pulse after ripple cut
 *
 * Run from app/:
 *   node ../node_modules/tsx/dist/cli.mjs test/export-verify.mts
 *   $env:CLS_FORCE_CPU='1'; node ../node_modules/tsx/dist/cli.mjs test/export-verify.mts
 */
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRemotionBrowser, isForceCpu, probeHardware, resolveEncoder } from '@cls/engine/scripts/lib/hw';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { exportSequence } from '@cls/engine/scripts/lib/pipeline2';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { probeFor } from '../server/studio';
import { applySeqOps, type SeqOp } from '../shared/seqops';

const QA_MEDIA = 'D:/ChumpsLabStudio/qa-media';
const PROJ_DIR = mkdtempSync('D:/ChumpsLabStudio/projects/_qa-export-verify-');
const CHECK_DIR = path.join(PROJ_DIR, 'verify');
const FORCE_CPU = isForceCpu();

let failures = 0;
function check(ok: boolean, label: string, detail = '') {
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
	if (!ok) failures++;
}

function psnr(a: string, b: string): number {
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' });
	const m = /average:([0-9.]+|inf)/.exec(r.stderr ?? '');
	return !m ? 0 : m[1] === 'inf' ? 99 : Number(m[1]);
}

function extractFrame(mp4: string, frameIndex: number, outPng: string) {
	const r = spawnSync(ffmpegPath(), [
		'-hide_banner', '-loglevel', 'error', '-y', '-i', mp4,
		'-vf', `select=eq(n\\,${frameIndex})`, '-vsync', '0', '-frames:v', '1', outPng,
	], { encoding: 'utf8' });
	if (r.status !== 0 || !existsSync(outPng)) {
		throw new Error(`ffmpeg extract frame ${frameIndex} failed: ${r.stderr}`);
	}
}

interface ProbeSummary {
	vCodec: string;
	pixFmt: string;
	width: number;
	height: number;
	fps: number;
	vDur: number;
	aCodec: string;
	sampleRate: number;
	channels: number;
	aDur: number;
}

function probeMp4(mp4: string): ProbeSummary {
	const r = spawnSync(ffprobePath(), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mp4], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`ffprobe failed on ${mp4}: ${r.stderr}`);
	const j = JSON.parse(r.stdout) as { streams: any[]; format: { duration?: string } };
	const v = j.streams.find((s) => s.codec_type === 'video');
	const a = j.streams.find((s) => s.codec_type === 'audio');
	if (!v) throw new Error(`no video stream in ${mp4}`);
	if (!a) throw new Error(`no audio stream in ${mp4}`);
	const [num, den] = String(v.r_frame_rate ?? '30/1').split('/').map(Number);
	const fmtDur = Number(j.format?.duration ?? 0);
	return {
		vCodec: String(v.codec_name ?? ''),
		pixFmt: String(v.pix_fmt ?? ''),
		width: Number(v.width ?? 0),
		height: Number(v.height ?? 0),
		fps: den ? num / den : num,
		vDur: Number(v.duration ?? fmtDur),
		aCodec: String(a.codec_name ?? ''),
		sampleRate: Number(a.sample_rate ?? 0),
		channels: Number(a.channels ?? 0),
		aDur: Number(a.duration ?? fmtDur),
	};
}

function verifyProbe(label: string, mp4: string, expW: number, expH: number, expFps: number, expDur: number) {
	const p = probeMp4(mp4);
	check(p.vCodec === 'h264', `${label}: video codec h264`, p.vCodec);
	check(/^yuvj?420p$/.test(p.pixFmt), `${label}: pixel format 4:2:0 (yuv420p/yuvj420p)`, p.pixFmt);
	check(p.width === expW && p.height === expH, `${label}: dimensions ${expW}x${expH}`, `${p.width}x${p.height}`);
	check(Math.abs(p.fps - expFps) < 0.05, `${label}: fps ${expFps}`, p.fps.toFixed(2));
	check(p.aCodec === 'aac' && p.sampleRate === 48000 && p.channels === 2, `${label}: audio aac 48kHz stereo`, `${p.aCodec} ${p.sampleRate}Hz ${p.channels}ch`);
	check(Math.abs(p.vDur - p.aDur) <= 0.12, `${label}: video/audio duration match`, `v=${p.vDur.toFixed(3)}s a=${p.aDur.toFixed(3)}s`);
	check(Math.abs(p.vDur - expDur) <= 0.12, `${label}: duration ~${expDur}s`, `${p.vDur.toFixed(3)}s`);
	return p;
}

/** Measure exact white-flash frame timestamps and 1 kHz audio beep timestamps on an exported av-sync MP4. */
function measureAvSync(mp4: string, width: number, height: number, fps: number): { flashes: number[]; beeps: number[] } {
	// 1) Video: decode raw gray8 downscaled to 64x36 (tiny & exact) and compute mean luma per frame.
	const sw = 64, sh = 36;
	const vr = spawnSync(ffmpegPath(), [
		'-hide_banner', '-loglevel', 'error', '-i', mp4,
		'-vf', `scale=${sw}:${sh},format=gray`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-',
	], { maxBuffer: 64e6 });
	if (vr.status !== 0) throw new Error(`video luma read failed: ${vr.stderr?.toString()}`);
	const buf = vr.stdout as Buffer;
	const fSize = sw * sh;
	const nFrames = Math.floor(buf.length / fSize);
	const flashes: number[] = [];
	for (let f = 0; f < nFrames; f++) {
		let sum = 0;
		const off = f * fSize;
		for (let i = 0; i < fSize; i++) sum += buf[off + i];
		const mean = sum / fSize;
		if (mean > 180) {
			const t = f / fps;
			if (!flashes.length || t - flashes[flashes.length - 1] > 0.35) flashes.push(t);
		}
	}

	// 2) Audio: decode raw mono 48 kHz float32 PCM and locate peak of each beep pulse in 2 ms windows.
	const sr = 48000;
	const ar = spawnSync(ffmpegPath(), [
		'-hide_banner', '-loglevel', 'error', '-i', mp4,
		'-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-',
	], { maxBuffer: 64e6 });
	if (ar.status !== 0) throw new Error(`audio pcm read failed: ${ar.stderr?.toString()}`);
	const abuf = ar.stdout as Buffer;
	const pcm = new Float32Array(abuf.buffer, abuf.byteOffset, Math.floor(abuf.byteLength / 4));
	const win = Math.round(sr * 0.002); // 2 ms windows
	const beeps: number[] = [];
	let i = 0;
	while (i + win < pcm.length) {
		let sq = 0;
		for (let j = 0; j < win; j++) { const s = pcm[i + j]; sq += s * s; }
		const rms = Math.sqrt(sq / win);
		if (rms > 0.12) {
			// Beep onset is the first window crossing threshold (exact leading edge of the 1-frame burst).
			const onset = i / sr;
			beeps.push(onset);
			i += Math.round(sr * 0.4); // debounce 400 ms
		} else {
			i += win;
		}
	}
	void width; void height;
	return { flashes, beeps };
}

function setupProject(): { project: Project; fxSeqId: string; syncSeqId: string } {
	const mediaDir = path.join(PROJ_DIR, 'media');
	mkdirSync(mediaDir, { recursive: true });
	mkdirSync(CHECK_DIR, { recursive: true });

	const files = ['1080p30.mp4', 'greenscreen.mp4', 'alpha.png', 'audio.mp3', 'av-sync.mp4'];
	for (const f of files) {
		const src = path.join(QA_MEDIA, f);
		if (!existsSync(src)) throw new Error(`Missing QA media file: ${src}`);
		copyFileSync(src, path.join(mediaDir, f));
	}

	const probe = probeFor(PROJ_DIR);
	let p = emptyProject('QA Export Parity', 1920, 1080, 30);
	const fxSeqId = p.activeSequence;

	const addMedia = (id: string, file: string, kind: 'video' | 'audio' | 'image') => {
		const rel = `media/${file}`;
		const pr = probe(rel);
		p.items.push({
			id, name: file, kind, binId: null, path: rel,
			duration: pr?.duration ?? (kind === 'image' ? 5 : 10),
			width: pr?.width ?? 1920, height: pr?.height ?? 1080, fps: pr?.fps ?? 30,
			hasAudio: pr?.hasAudio ?? kind === 'audio', hasVideo: kind !== 'audio',
			inPoint: null, outPoint: null, markers: [], created: 0,
		});
	};
	addMedia('m_vid', '1080p30.mp4', 'video');
	addMedia('m_gs', 'greenscreen.mp4', 'video');
	addMedia('m_png', 'alpha.png', 'image');
	addMedia('m_aud', 'audio.mp3', 'audio');
	addMedia('m_sync', 'av-sync.mp4', 'video');

	const run = (ops: SeqOp[]) => {
		const r = applySeqOps(p, ops, 'user');
		const bad = r.notes.filter((n) => !n.ok);
		if (bad.length) throw new Error(`ops failed: ${bad.map((n) => n.message).join('; ')}`);
		p = r.project;
	};

	// Sequence 1: 12s 1080p30 effects + transitions + graphics + burned captions + audio effects
	run([
		{ op: 'place', itemId: 'm_vid', at: 0, srcIn: 0, srcOut: 6, video: 'V1', audio: null },
		{ op: 'place', itemId: 'm_vid', at: 6, srcIn: 2, srcOut: 8, video: 'V1', audio: null },
		{ op: 'place', itemId: 'm_gs', at: 1, srcIn: 0, srcOut: 4, video: 'V2', audio: null },
		{ op: 'add_clip', track: 'V2', at: 7, duration: 4, itemId: 'm_png', name: 'Alpha Overlay' },
		{
			op: 'add_clip', track: 'V3', at: 2, duration: 8, name: 'Title Card',
			graphic: { layers: [{ id: 't1', type: 'text', text: 'QA EXPORT PARITY', x: 960, y: 140, style: { size: 72, color: '#ffffff', weight: 800, align: 'center', shadow: { color: '#000000', blur: 8, x: 0, y: 2 } } }] },
		},
		{ op: 'place', itemId: 'm_aud', at: 0, srcIn: 0, srcOut: 10, video: null, audio: 'A1' },
		{ op: 'place', itemId: 'm_aud', at: 10, srcIn: 0, srcOut: 2, video: null, audio: 'A1' },
	]);
	const s1 = activeSequence(p);
	const v1a = s1.videoTracks[0].clips[0].id;
	const v1b = s1.videoTracks[0].clips[1].id;
	const v2gs = s1.videoTracks[1].clips[0].id;
	const v2png = s1.videoTracks[1].clips[1].id;
	const a1a = s1.audioTracks[0].clips[0].id;

	run([
		{ op: 'add_effect', ids: [v1a], type: 'lumetri', params: { exposure: 0.35, contrast: 18, saturation: 118 } },
		{ op: 'add_effect', ids: [v1a], type: 'gaussian_blur', params: { blurriness: 14, repeatEdge: true } },
		{ op: 'set_transition', id: v1b, side: 'in', type: 'cross_dissolve', duration: 1.0 },
		{ op: 'add_effect', ids: [v2gs], type: 'color_key', params: { color: '#00ff00', tolerance: 35, softness: 12, spill: 70 } },
		{ op: 'add_effect', ids: [v2png], type: 'crop', params: { left: 10, right: 10, top: 8, bottom: 8, feather: 24 } },
		{ op: 'set_keyframes', id: v2png, effect: 'motion', param: 'scale', keyframes: [{ t: 0, v: 60 }, { t: 4, v: 85 }] },
		{ op: 'add_effect', ids: [a1a], type: 'parametric_eq', params: { low: 2, mid: 0, high: 3 } },
		{ op: 'set_keyframes', id: a1a, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: -3 }, { t: 4, v: -12 }, { t: 8, v: -3 }] },
		{ op: 'set_captions', segments: [{ start: 0.5, end: 4.5, text: 'Testing monitor to export parity.' }, { start: 6.5, end: 10.5, text: 'Checking GPU and CPU consistency.' }] },
	]);

	// Sequence 2: 720p30 A/V sync test WITH a mid-sequence razor + ripple delete (cuts out 2.3s..3.1s = 0.8s)
	run([{ op: 'new_sequence', name: 'AV Sync', width: 1280, height: 720, fps: 30 }]);
	const syncSeqId = p.activeSequence;
	run([
		{ op: 'place', itemId: 'm_sync', at: 0, srcIn: 0, srcOut: 9, video: 'V1', audio: 'A1' },
		{ op: 'razor', at: 2.3 },
		{ op: 'razor', at: 3.1 },
	]);
	const s2 = activeSequence(p);
	const cutIds = [
		...s2.videoTracks[0].clips.filter((c) => Math.abs(c.start - 2.3) < 0.05).map((c) => c.id),
		...s2.audioTracks[0].clips.filter((c) => Math.abs(c.start - 2.3) < 0.05).map((c) => c.id),
	];
	run([{ op: 'delete', ids: cutIds, ripple: true }]);

	// Switch active sequence back to fxSeqId and save studio.json for exportSequence()
	p = { ...p, activeSequence: fxSeqId };
	writeFileSync(path.join(PROJ_DIR, 'studio.json'), JSON.stringify(p, null, 2));
	return { project: p, fxSeqId, syncSeqId };
}

async function main() {
	console.log(`\n=== Export Verification Suite (${FORCE_CPU ? 'CLS_FORCE_CPU=1 / CPU-laptop mode' : 'GPU mode'}) ===\n`);
	const { project, fxSeqId, syncSeqId } = setupProject();
	const hardware = await probeHardware({ skipChromeGl: true });
	const expectedCpuEncoder = resolveEncoder(hardware, 'cpu').encoder;

	// 1) Export Sequence 1 (12s 1080p30)
	const primaryOut = path.join(PROJ_DIR, 'renders', FORCE_CPU ? 'fx-cpu-auto.mp4' : 'fx-gpu.mp4');
	const tPrimary = performance.now();
	const primaryRep = await exportSequence({
		projectDir: PROJ_DIR,
		sequenceId: fxSeqId,
		out: primaryOut,
		encoder: FORCE_CPU ? 'auto' : 'gpu',
		useCache: false,
		captions: 'burn',
		log: (s) => console.log(`  [primary] ${s}`),
	});
	console.log(`Primary export: ${primaryRep.encoder} (hw=${primaryRep.hardware}, gl=${primaryRep.gl}, threads=${primaryRep.concurrency}) in ${((performance.now() - tPrimary) / 1000).toFixed(1)}s`);

	if (FORCE_CPU) {
		check(primaryRep.encoder === expectedCpuEncoder && !primaryRep.hardware, 'CPU mode uses the first available software encoder', primaryRep.encoder);
		check(primaryRep.gl === 'swangle', 'CPU mode uses swangle software GL', primaryRep.gl);
	} else {
		check(primaryRep.hardware, 'GPU mode uses hardware encoder', primaryRep.encoder);
	}
	verifyProbe('Primary fx export', primaryOut, 1920, 1080, 30, 12.0);

	// 2) In GPU mode, also export with the software ladder to compare GPU and CPU visual parity.
	let cpuOut: string | null = null;
	if (!FORCE_CPU) {
		cpuOut = path.join(PROJ_DIR, 'renders', 'fx-cpu.mp4');
		const tCpu = performance.now();
		const cpuRep = await exportSequence({
			projectDir: PROJ_DIR,
			sequenceId: fxSeqId,
			out: cpuOut,
			encoder: 'cpu',
			useCache: false,
			captions: 'burn',
			log: (s) => console.log(`  [cpu]     ${s}`),
		});
		console.log(`CPU export: ${cpuRep.encoder} (hw=${cpuRep.hardware}, gl=${cpuRep.gl}, threads=${cpuRep.concurrency}) in ${((performance.now() - tCpu) / 1000).toFixed(1)}s`);
		check(cpuRep.encoder === expectedCpuEncoder && !cpuRep.hardware, 'Explicit CPU uses the first available software encoder', cpuRep.encoder);
		verifyProbe('CPU fx export', cpuOut, 1920, 1080, 30, 12.0);
	}

	// 3) Monitor vs Export frame parity at 10 timestamps across Sequence 1
	const sampleTimes = [0.5, 1.5, 2.5, 3.5, 4.5, 5.7, 6.0, 7.5, 9.0, 10.8];
	const { serveUrl } = await getBundle(true);
	const media = await startMediaServer(PROJ_DIR);
	const browserExecutable = findRemotionBrowser();
	const browser = await openBrowser('chrome', {
		...(browserExecutable ? { browserExecutable } : {}),
		chromiumOptions: { gl: FORCE_CPU ? 'swangle' : 'angle' },
	});
	try {
		const inputProps = { project, sequenceId: fxSeqId, assetBase: media.url, noAudio: true, hideCaptions: false };
		const comp = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
		const monitorPsnrs: number[] = [];
		const gpuCpuPsnrs: number[] = [];
		for (let i = 0; i < sampleTimes.length; i++) {
			const t = sampleTimes[i];
			const frame = Math.round(t * 30);
			const monPng = path.join(CHECK_DIR, `mon-${i}.png`);
			const priPng = path.join(CHECK_DIR, `pri-${i}.png`);
			await renderStill({
				composition: comp, serveUrl, frame, output: monPng, inputProps, imageFormat: 'png',
				puppeteerInstance: browser, chromiumOptions: { gl: FORCE_CPU ? 'swangle' : 'angle' }, logLevel: 'error',
			});
			extractFrame(primaryOut, frame, priPng);
			const pMon = psnr(monPng, priPng);
			monitorPsnrs.push(pMon);
			check(pMon >= 32.0, `Monitor vs Primary @ t=${t.toFixed(1)}s (f${frame})`, `PSNR=${pMon.toFixed(2)} dB`);

			if (cpuOut) {
				const cpuPng = path.join(CHECK_DIR, `cpu-${i}.png`);
				extractFrame(cpuOut, frame, cpuPng);
				const pGc = psnr(priPng, cpuPng);
				gpuCpuPsnrs.push(pGc);
				check(pGc >= 36.0, `GPU vs CPU @ t=${t.toFixed(1)}s (f${frame})`, `PSNR=${pGc.toFixed(2)} dB`);
			}
		}
		const avgMon = monitorPsnrs.reduce((a, b) => a + b, 0) / monitorPsnrs.length;
		check(avgMon >= 36.5, 'Average Monitor vs Export PSNR >= 36.5 dB', `avg=${avgMon.toFixed(2)} dB`);
		if (gpuCpuPsnrs.length) {
			const avgGc = gpuCpuPsnrs.reduce((a, b) => a + b, 0) / gpuCpuPsnrs.length;
			check(avgGc >= 38.0, 'Average GPU vs CPU PSNR >= 38 dB', `avg=${avgGc.toFixed(2)} dB`);
		}
	} finally {
		await browser.close({ silent: true });
		await media.close();
	}

	// 4) A/V sync test (8.2s 720p30 after 0.8s ripple delete at 2.3..3.1s)
	const syncOut = path.join(PROJ_DIR, 'renders', FORCE_CPU ? 'av-sync-cpu.mp4' : 'av-sync-gpu.mp4');
	await exportSequence({
		projectDir: PROJ_DIR,
		sequenceId: syncSeqId,
		out: syncOut,
		encoder: 'auto',
		loudness: null, // preserve clean pulse amplitude for onset measurement
		useCache: false,
		log: (s) => console.log(`  [av-sync] ${s}`),
	});
	verifyProbe('A/V sync export', syncOut, 1280, 720, 30, 8.2);
	const { flashes, beeps } = measureAvSync(syncOut, 1280, 720, 30);
	console.log(`  Flashes (s): ${flashes.map((x) => x.toFixed(3)).join(', ')}`);
	console.log(`  Beeps   (s): ${beeps.map((x) => x.toFixed(3)).join(', ')}`);
	const interiorFlashes = flashes.filter((t) => t >= 0.5 && t <= 7.8);
	check(interiorFlashes.length >= 6, 'Detected >= 6 interior flash pulses (pre & post ripple cut)', `count=${interiorFlashes.length}`);
	let maxOffsetMs = 0;
	for (const ft of interiorFlashes) {
		const nearest = beeps.reduce((best, bt) => (Math.abs(bt - ft) < Math.abs(best - ft) ? bt : best), Infinity);
		const diffMs = Math.abs(nearest - ft) * 1000;
		maxOffsetMs = Math.max(maxOffsetMs, diffMs);
		check(diffMs <= 34.0, `A/V sync @ t=${ft.toFixed(3)}s <= 1 frame (33.4 ms)`, `beep=${nearest.toFixed(3)}s diff=${diffMs.toFixed(1)} ms`);
	}
	console.log(`  Max A/V sync offset: ${maxOffsetMs.toFixed(1)} ms`);

	console.log(`\n=== Result: ${failures === 0 ? 'ALL PASSED' : `${failures} FAILED`} ===\n`);
	if (!failures) rmSync(PROJ_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // (kept when something failed, to look at)
	process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
