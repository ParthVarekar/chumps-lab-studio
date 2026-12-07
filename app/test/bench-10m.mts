/**
 * 10-minute real edit & GPU/CPU performance benchmark runner.
 * Builds D:/ChumpsLabStudio/projects/_qa-showcase-10m (safe copy of showcase) strictly through applySeqOps + quick.ts.
 *
 * Modes (pass as argv[2]):
 *   setup       - build _qa-showcase-10m with Bench 1m 1080p, Bench 1m 4K, and Showcase 10m 4K sequences
 *   1m-1080p    - export Bench 1m 1080p (uncached) and report timing + ffprobe
 *   1m-4k       - export Bench 1m 4K (uncached) and report timing + ffprobe
 *   10m-4k      - export Showcase 10m 4K (uncached), verify ffprobe + 8-frame PSNR vs renderStill
 *   10m-1080p   - export Showcase 10m scaled to 1080p (uncached) and report timing + ffprobe
 *   assistant   - run ONE single real AI assistant request (or CPU-mode check)
 */
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findRemotionBrowser, isForceCpu } from '@cls/engine/scripts/lib/hw';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { exportSequence } from '@cls/engine/scripts/lib/pipeline2';
import { activeSequence, Project, sequenceDuration } from '@cls/engine/src/seq/schema';
import { loadStudio, probeFor } from '../server/studio';
import { applySeqOps, type SeqOp } from '../shared/seqops';
import * as Q from '../src/pro/quick';
import { EFFECT_TILES, TRANSITION_TILES } from '../src/ui/tiles';

const SHOWCASE = 'D:/ChumpsLabStudio/projects/showcase';
const QA_MEDIA = 'D:/ChumpsLabStudio/qa-media';
const DIR = 'D:/ChumpsLabStudio/projects/_qa-showcase-10m';
const MODE = process.argv[2] ?? 'setup';
const USE_CACHE = process.argv.includes('--cache');
const FORCE_CPU = isForceCpu();

function psnr(a: string, b: string): number {
	const r = spawnSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' });
	const m = /average:([0-9.]+|inf)/.exec(r.stderr ?? '');
	return !m ? 0 : m[1] === 'inf' ? 99 : Number(m[1]);
}

function extractFrame(mp4: string, frameIndex: number, fps: number, outPng: string) {
	const t = frameIndex / fps;
	const pre = Math.max(0, t - 2);
	const fine = Math.max(0, t - pre);
	const r = spawnSync('ffmpeg', [
		'-hide_banner', '-loglevel', 'error', '-y',
		...(pre > 0 ? ['-ss', pre.toFixed(4)] : []),
		'-i', mp4,
		...(fine > 0.0001 ? ['-ss', fine.toFixed(4)] : []),
		'-frames:v', '1', outPng,
	], { encoding: 'utf8' });
	if (r.status !== 0 || !existsSync(outPng)) throw new Error(`extract frame ${frameIndex} failed: ${r.error?.message ?? r.stderr}`);
}

function probeOut(mp4: string) {
	const r = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mp4], { encoding: 'utf8' });
	const j = JSON.parse(r.stdout) as { streams: any[]; format: { duration?: string; size?: string } };
	const v = j.streams.find((s) => s.codec_type === 'video');
	const a = j.streams.find((s) => s.codec_type === 'audio');
	return {
		vCodec: v?.codec_name,
		w: v?.width,
		h: v?.height,
		fps: v?.r_frame_rate,
		vDur: Number(v?.duration ?? j.format?.duration ?? 0),
		aCodec: a?.codec_name,
		aDur: Number(a?.duration ?? j.format?.duration ?? 0),
		sizeMb: Math.round((statSync(mp4).size / 1048576) * 10) / 10,
	};
}

function setupProject(): Project {
	rmSync(DIR, { recursive: true, force: true });
	mkdirSync(DIR, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'words.json', 'ocr.json', 'project.json']) {
		if (existsSync(`${SHOWCASE}/${f}`)) cpSync(`${SHOWCASE}/${f}`, `${DIR}/${f}`);
	}
	for (const d of ['media', 'analysis', 'voice']) {
		if (existsSync(`${SHOWCASE}/${d}`)) cpSync(`${SHOWCASE}/${d}`, `${DIR}/${d}`, { recursive: true });
	}
	for (const f of ['audio.mp3', 'greenscreen.mp4', '4k60.mp4', '1080p30.mp4']) {
		copyFileSync(path.join(QA_MEDIA, f), path.join(DIR, 'media', f));
	}

	let p = loadStudio(DIR).project;
	const probe = probeFor(DIR);
	const addItem = (id: string, file: string, kind: 'video' | 'audio') => {
		if (p.items.some((i) => i.id === id)) return;
		const rel = `media/${file}`;
		const pr = probe(rel);
		p.items.push({
			id, name: file, kind, binId: null, path: rel,
			duration: pr?.duration ?? 10, width: pr?.width ?? null, height: pr?.height ?? null, fps: pr?.fps ?? null,
			hasAudio: pr?.hasAudio ?? kind === 'audio', hasVideo: kind === 'video',
			inPoint: null, outPoint: null, markers: [], created: 0,
		});
	};
	addItem('qa_music', 'audio.mp3', 'audio');
	addItem('qa_gs', 'greenscreen.mp4', 'video');
	addItem('qa_4k', '4k60.mp4', 'video');
	addItem('qa_1080', '1080p30.mp4', 'video');

	const footItem = p.items.find((i) => i.kind === 'video' && i.path === 'media/footage.mp4')!;
	const narrItem = p.items.find((i) => i.kind === 'audio' && i.path?.includes('narration'))!;
	const wordsDoc = existsSync(`${DIR}/words.json`) ? JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')) : { words: [] };
	const rawWords: { text: string; start: number; end: number }[] = wordsDoc.words ?? [];

	const run = (ops: SeqOp[]) => {
		const r = applySeqOps(p, ops, 'user');
		const bad = r.notes.filter((n) => !n.ok);
		if (bad.length) throw new Error(`ops failed: ${bad.map((n) => n.message).join('; ')}`);
		p = r.project;
	};

	// Sequence A: Bench 1m 1080p
	run([{ op: 'new_sequence', name: 'Bench 1m 1080p', width: 1920, height: 1080, fps: 30 }]);
	{
		run([
			{ op: 'place', itemId: footItem.id, at: 0, srcIn: 0, srcOut: 20, video: 'V1', audio: null },
			{ op: 'place', itemId: footItem.id, at: 20, srcIn: 25, srcOut: 47, video: 'V1', audio: null },
			{ op: 'place', itemId: footItem.id, at: 42, srcIn: 50, srcOut: 68, video: 'V1', audio: null },
			{ op: 'place', itemId: narrItem.id, at: 0, srcIn: 0, srcOut: 60, video: null, audio: 'A1' },
			...Array.from({ length: 6 }, (_, i): SeqOp => ({ op: 'place', itemId: 'qa_music', at: i * 10, srcIn: 0, srcOut: 10, video: null, audio: 'A2' })),
		]);
		const s = activeSequence(p);
		const v1 = s.videoTracks[0].clips;
		const a1 = s.audioTracks[0].clips[0];
		const a2 = s.audioTracks[1].clips;
		const flashTile = TRANSITION_TILES.find((t) => t.id === 'flash')!;
		const hlTile = EFFECT_TILES.find((t) => t.id === 'hl-box')!;
		run([
			{ op: 'add_effect', ids: [v1[0].id], type: 'lumetri', params: { exposure: 0.2, contrast: 12, saturation: 112 } },
			{ op: 'set_transition', id: v1[1].id, side: 'in', type: 'cross_dissolve', duration: 1.0 },
			{ op: 'set_transition', id: v1[2].id, side: 'in', type: 'dip_to_black', duration: 0.8 },
			{
				op: 'add_clip', track: 'V3', at: 1, duration: 5, name: 'Intro Title',
				graphic: { layers: [{ id: 't1', type: 'text', text: 'CHUMPS LAB STUDIO', x: 960, y: 150, style: { size: 70, color: '#ffffff', weight: 800, align: 'center', shadow: { color: '#000000', blur: 10, x: 0, y: 2 } } }] },
			},
			...Q.focusOps(p, s, 'spotlight', 12, { x: 25, y: 25, w: 40, h: 30 }),
			...Q.tileOps(p, s, hlTile, { time: 28, region: { x: 20, y: 30, w: 35, h: 20 } }),
			...Q.tileOps(p, s, flashTile, { time: 42 }),
			{ op: 'add_effect', ids: [a1.id], type: 'parametric_eq', params: { low: 1.5, mid: 0, high: 2.5 } },
			{ op: 'add_effect', ids: [a1.id], type: 'compressor', params: { threshold: -18, ratio: 3, makeup: 2 } },
			...a2.map((c): SeqOp => ({ op: 'set_keyframes', id: c.id, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: -6 }, { t: 1, v: -18 }, { t: 8.5, v: -18 }, { t: 9.5, v: -8 }] })),
			{
				op: 'set_captions',
				segments: Array.from({ length: 12 }, (_, i) => ({
					start: i * 5 + 0.3,
					end: (i + 1) * 5 - 0.3,
					text: rawWords.slice(i * 6, i * 6 + 6).map((w) => w.text).join(' ') || `Segment ${i + 1} real edit check.`,
				})),
			},
		]);
		const curDur = sequenceDuration(activeSequence(p));
		if (curDur > 60.05) run([{ op: 'extract', from: 60, to: curDur }]);
	}

	// Sequence B: Bench 1m 4K
	run([{ op: 'new_sequence', name: 'Bench 1m 4K', width: 3840, height: 2160, fps: 30 }]);
	{
		run([
			{ op: 'place', itemId: 'qa_4k', at: 0, srcIn: 0, srcOut: 6, video: 'V1', audio: null },
			{ op: 'place', itemId: footItem.id, at: 6, srcIn: 0, srcOut: 26, video: 'V1', audio: null },
			{ op: 'place', itemId: footItem.id, at: 32, srcIn: 30, srcOut: 58, video: 'V1', audio: null },
			{ op: 'place', itemId: narrItem.id, at: 0, srcIn: 0, srcOut: 60, video: null, audio: 'A1' },
			...Array.from({ length: 6 }, (_, i): SeqOp => ({ op: 'place', itemId: 'qa_music', at: i * 10, srcIn: 0, srcOut: 10, video: null, audio: 'A2' })),
		]);
		const s = activeSequence(p);
		const v1 = s.videoTracks[0].clips;
		const a2 = s.audioTracks[1].clips;
		run([
			{ op: 'add_effect', ids: [v1[0].id], type: 'lumetri', params: { exposure: 0.25, contrast: 15, saturation: 115 } },
			{ op: 'set_transition', id: v1[1].id, side: 'in', type: 'cross_dissolve', duration: 1.0 },
			{ op: 'set_transition', id: v1[2].id, side: 'in', type: 'wipe', duration: 0.8 },
			{
				op: 'add_clip', track: 'V3', at: 1, duration: 5, name: '4K Title',
				graphic: { layers: [{ id: 't4k', type: 'text', text: '4K UHD BENCHMARK', x: 1920, y: 260, style: { size: 140, color: '#ffffff', weight: 800, align: 'center', shadow: { color: '#000000', blur: 16, x: 0, y: 4 } } }] },
			},
			...Q.focusOps(p, s, 'spotlight', 14, { x: 25, y: 25, w: 38, h: 28 }),
			...a2.map((c): SeqOp => ({ op: 'set_keyframes', id: c.id, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: -6 }, { t: 1, v: -18 }, { t: 9, v: -18 }, { t: 10, v: -6 }] })),
			{ op: 'set_captions', segments: Array.from({ length: 12 }, (_, i) => ({ start: i * 5 + 0.3, end: (i + 1) * 5 - 0.3, text: `4K caption segment ${i + 1}` })) },
		]);
	}

	// Sequence C: Showcase 10m 4K (600.0 s real edit)
	run([{ op: 'new_sequence', name: 'Showcase 10m 4K', width: 3840, height: 2160, fps: 30 }]);
	{
		const baseOps: SeqOp[] = [
			{ op: 'place', itemId: 'qa_4k', at: 0, srcIn: 0, srcOut: 6, video: 'V1', audio: null },
		];
		let cursor = 6;
		const footLen = Math.min(130, Math.floor(footItem.duration ?? 130));
		while (cursor < 604) {
			const take = Math.min(footLen, 604 - cursor);
			baseOps.push({ op: 'place', itemId: footItem.id, at: cursor, srcIn: 0, srcOut: take, video: 'V1', audio: null });
			cursor += take;
		}
		let aCursor = 0;
		const narrLen = Math.min(130, Math.floor(narrItem.duration ?? 130));
		while (aCursor < 604) {
			const take = Math.min(narrLen, 604 - aCursor);
			baseOps.push({ op: 'place', itemId: narrItem.id, at: aCursor, srcIn: 0, srcOut: take, video: null, audio: 'A1' });
			aCursor += take;
		}
		for (let t = 0; t < 600; t += 10) {
			baseOps.push({ op: 'place', itemId: 'qa_music', at: t, srcIn: 0, srcOut: 10, video: null, audio: 'A2' });
		}
		run(baseOps);

		const capSegs = Array.from({ length: 100 }, (_, i) => ({
			start: i * 6 + 0.4,
			end: (i + 1) * 6 - 0.4,
			text: rawWords.length ? rawWords.slice((i * 5) % Math.max(1, rawWords.length - 6), ((i * 5) % Math.max(1, rawWords.length - 6)) + 5).map((w) => w.text).join(' ') : `Chapter caption ${i + 1}`,
		}));
		run([{ op: 'set_captions', segments: capSegs }]);

		// Real razor + ripple delete (40..42s) + extract (200..202s) -> exact 600.0s with rippled captions
		run([{ op: 'razor', at: 40 }, { op: 'razor', at: 42 }]);
		const sCut = activeSequence(p);
		const delIds = [
			...sCut.videoTracks[0].clips.filter((c) => Math.abs(c.start - 40) < 0.05).map((c) => c.id),
			...sCut.audioTracks[0].clips.filter((c) => Math.abs(c.start - 40) < 0.05).map((c) => c.id),
		];
		run([
			{ op: 'delete', ids: delIds, ripple: true },
			{ op: 'extract', from: 200, to: 202 },
		]);

		const s = activeSequence(p);
		const v1 = s.videoTracks[0].clips;
		const a1 = s.audioTracks[0].clips;
		const a2 = s.audioTracks[1].clips;
		const flashTile = TRANSITION_TILES.find((t) => t.id === 'flash')!;
		const hlTile = EFFECT_TILES.find((t) => t.id === 'hl-box')!;
		const arrowTile = EFFECT_TILES.find((t) => t.id === 'arrow')!;
		const fxOps: SeqOp[] = [
			{ op: 'add_effect', ids: [v1[0].id], type: 'lumetri', params: { exposure: 0.3, contrast: 14, saturation: 116 } },
			{ op: 'set_keyframes', id: v1[0].id, effect: 'motion', param: 'scale', keyframes: [{ t: 0, v: 100 }, { t: 6, v: 108 }] },
			{ op: 'set_keyframes', id: v1[0].id, effect: 'opacity', param: 'opacity', keyframes: [{ t: 0, v: 0 }, { t: 0.8, v: 100 }] },
			{ op: 'set_transition', id: v1[1].id, side: 'in', type: 'cross_dissolve', duration: 1.0 },
			...(v1[2] ? [{ op: 'set_transition' as const, id: v1[2].id, side: 'in' as const, type: 'dip_to_black', duration: 0.8 }] : []),
			...(v1[3] ? [{ op: 'set_transition' as const, id: v1[3].id, side: 'in' as const, type: 'wipe', duration: 0.8 }] : []),
			{ op: 'place', itemId: 'qa_gs', at: 60, srcIn: 0, srcOut: 6, video: 'V2', audio: null },
			{ op: 'place', itemId: 'qa_1080', at: 300, srcIn: 0, srcOut: 8, video: 'V2', audio: null },
			{
				op: 'add_clip', track: 'V3', at: 1, duration: 6, name: 'Main Title',
				graphic: { layers: [{ id: 'tm1', type: 'text', text: '10-MINUTE 4K MASTER EDIT', x: 1920, y: 280, style: { size: 136, color: '#ffffff', weight: 800, align: 'center', shadow: { color: '#000000', blur: 16, x: 0, y: 4 } } }] },
			},
			{
				op: 'add_clip', track: 'V3', at: 295, duration: 6, name: 'Midpoint Title',
				graphic: { layers: [{ id: 'tm2', type: 'text', text: 'PART 2: DEEP DIVE', x: 1920, y: 280, style: { size: 120, color: '#60a5fa', weight: 800, align: 'center', shadow: { color: '#000000', blur: 14, x: 0, y: 4 } } }] },
			},
			{
				op: 'add_clip', track: 'V3', at: 588, duration: 10, name: 'Outro Title',
				graphic: { layers: [{ id: 'tm3', type: 'text', text: 'THANKS FOR WATCHING', x: 1920, y: 1080, style: { size: 144, color: '#ffffff', weight: 800, align: 'center', shadow: { color: '#000000', blur: 18, x: 0, y: 4 } } }] },
			},
			...a1.map((c): SeqOp => ({ op: 'add_effect', ids: [c.id], type: 'parametric_eq', params: { low: 1.5, mid: 0, high: 2.5 } })),
			...a1.slice(1).map((c): SeqOp => ({ op: 'set_transition', id: c.id, side: 'in', type: 'constant_power', duration: 0.5 })),
			...a2.map((c): SeqOp => ({ op: 'set_keyframes', id: c.id, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: -6 }, { t: 0.8, v: -18 }, { t: 8.8, v: -18 }, { t: 9.8, v: -6 }] })),
		];
		run(fxOps);

		const s2 = activeSequence(p);
		const gsClip = s2.videoTracks[1].clips.find((c) => c.itemId === 'qa_gs');
		const pipClip = s2.videoTracks[1].clips.find((c) => c.itemId === 'qa_1080');
		run([
			...(gsClip ? [{ op: 'add_effect' as const, ids: [gsClip.id], type: 'color_key', params: { color: '#00ff00', tolerance: 35, spill: 70 } }] : []),
			...(pipClip ? [
				{ op: 'add_effect' as const, ids: [pipClip.id], type: 'gaussian_blur', params: { blurriness: 12, repeatEdge: true } },
				{ op: 'add_effect' as const, ids: [pipClip.id], type: 'crop', params: { left: 10, right: 10, top: 8, bottom: 8, feather: 24 } },
				{ op: 'set_keyframes' as const, id: pipClip.id, effect: 'motion', param: 'scale', keyframes: [{ t: 0, v: 42 }, { t: 8, v: 55 }] },
			] : []),
		]);

		run(Q.focusOps(p, activeSequence(p), 'spotlight', 18, { x: 24, y: 24, w: 38, h: 28 }));
		run(Q.tileOps(p, activeSequence(p), hlTile, { time: 130, region: { x: 20, y: 30, w: 35, h: 22 } }));
		run(Q.tileOps(p, activeSequence(p), arrowTile, { time: 240, vector: { x0: 25, y0: 60, x1: 55, y1: 35 } }));
		run(Q.tileOps(p, activeSequence(p), flashTile, { time: 450 }));

		const finalDur = sequenceDuration(activeSequence(p));
		if (finalDur > 600.05) run([{ op: 'extract', from: 600, to: finalDur }]);
	}

	writeFileSync(path.join(DIR, 'studio.json'), JSON.stringify(p, null, 2));
	const summary = p.sequences.map((s) => ({ id: s.id, name: s.name, res: `${s.width}x${s.height}@${s.fps}`, dur: sequenceDuration(s).toFixed(2) }));
	console.log('Setup complete:', JSON.stringify(summary));
	return p;
}

async function runExport(seqName: string, outName: string, scale = 1, verifyFrames = false) {
	if (!existsSync(path.join(DIR, 'studio.json'))) setupProject();
	const p = Project.parse(JSON.parse(readFileSync(path.join(DIR, 'studio.json'), 'utf8')));
	const seq = p.sequences.find((s) => s.name === seqName);
	if (!seq) throw new Error(`Sequence not found: ${seqName}`);
	const out = path.join(DIR, 'renders', `${outName}-${FORCE_CPU ? 'cpu' : 'gpu'}.mp4`);
	console.log(`\n=== Exporting "${seqName}" (${Math.round(seq.width * scale)}x${Math.round(seq.height * scale)}, ${sequenceDuration(seq).toFixed(1)}s, ${FORCE_CPU ? 'CLS_FORCE_CPU=1' : 'GPU'}) ===`);
	const t0 = performance.now();
	const rep = await exportSequence({
		projectDir: DIR,
		sequenceId: seq.id,
		out,
		scale,
		encoder: 'auto',
		useCache: USE_CACHE,
		captions: 'burn',
		log: (s) => {
			if (!s.startsWith('progress:')) console.log(`  ${s}`);
		},
	});
	const wallS = (performance.now() - t0) / 1000;
	const pr = probeOut(out);
	console.log('BENCH_RESULT:', JSON.stringify({
		mode: MODE,
		hw: FORCE_CPU ? 'cpu' : 'gpu',
		seq: seqName,
		encoder: rep.encoder,
		gl: rep.gl,
		concurrency: rep.concurrency,
		wall_s: Math.round(wallS * 10) / 10,
		frames: rep.frames,
		eff_fps: Math.round((rep.frames / wallS) * 100) / 100,
		probe: pr,
	}));

	if (verifyFrames) {
		const checkDir = path.join(DIR, 'verify-10m');
		rmSync(checkDir, { recursive: true, force: true });
		mkdirSync(checkDir, { recursive: true });
		const sampleTimes = [3, 19, 62, 131, 241, 303, 450, 591];
		const { serveUrl } = await getBundle(true);
		const media = await startMediaServer(DIR);
		const browserExecutable = findRemotionBrowser();
		const browser = await openBrowser('chrome', {
			...(browserExecutable ? { browserExecutable } : {}),
			chromiumOptions: { gl: FORCE_CPU ? 'swangle' : 'angle' },
		});
		try {
			const inputProps = { project: p, sequenceId: seq.id, assetBase: media.url, noAudio: true, hideCaptions: false };
			const comp = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
			const psnrs: number[] = [];
			for (let i = 0; i < sampleTimes.length; i++) {
				const t = sampleTimes[i];
				const f = Math.round(t * seq.fps);
				const monPng = path.join(checkDir, `mon-${i}.png`);
				const expPng = path.join(checkDir, `exp-${i}.png`);
				await renderStill({
					composition: comp, serveUrl, frame: f, output: monPng, inputProps, imageFormat: 'png',
					puppeteerInstance: browser, chromiumOptions: { gl: FORCE_CPU ? 'swangle' : 'angle' }, logLevel: 'error',
				});
				extractFrame(out, f, seq.fps, expPng);
				const val = psnr(monPng, expPng);
				psnrs.push(val);
				console.log(`  PSNR @ t=${t}s (f${f}): ${val.toFixed(2)} dB`);
			}
			const avg = psnrs.reduce((a, b) => a + b, 0) / psnrs.length;
			console.log(`10M_4K_PARITY: avg=${avg.toFixed(2)} dB min=${Math.min(...psnrs).toFixed(2)} dB`);
			if (avg < 36) throw new Error(`10m 4K average PSNR too low: ${avg.toFixed(2)} dB`);
		} finally {
			await browser.close({ silent: true });
			await media.close();
		}
	}
}

async function runAssistantBench() {
	if (!existsSync(path.join(DIR, 'studio.json'))) setupProject();
	const p = Project.parse(JSON.parse(readFileSync(path.join(DIR, 'studio.json'), 'utf8')));
	const { assistant2 } = await import('../server/assistant2');
	const res = await assistant2({
		dir: DIR,
		project: p,
		message: 'Add a marker at 5 seconds called Intro',
		time: 5,
		selection: [],
	});
	console.log('ASSISTANT_RESULT:', JSON.stringify({
		hw: FORCE_CPU ? 'cpu' : 'gpu',
		via: res.via,
		ms: res.ms,
		ops: res.ops.length,
		reply: res.reply,
	}));
}

async function main() {
	if (MODE === 'setup') setupProject();
	else if (MODE === '1m-1080p') await runExport('Bench 1m 1080p', 'bench-1m-1080p', 1, false);
	else if (MODE === '1m-4k') await runExport('Bench 1m 4K', 'bench-1m-4k', 1, false);
	else if (MODE === '10m-4k') await runExport('Showcase 10m 4K', 'showcase-10m-4k', 1, true);
	else if (MODE === '10m-1080p') await runExport('Showcase 10m 4K', 'showcase-10m-1080p', 0.5, false);
	else if (MODE === 'assistant') await runAssistantBench();
	else throw new Error(`Unknown mode: ${MODE}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
