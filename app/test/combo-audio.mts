/**
 * Exported-audio combo timing verification (T-0010):
 *   Renders real MP4 exports through exportSequence() into D:/ChumpsLabStudio/cache/combo-audio/
 *   and measures actual frame/10ms acoustic RMS via FFmpeg astats (non-circular check).
 *
 * Asserts:
 *   1) Zoom + Whoosh: whoosh_short & landing pop peaks land within 1 frame of their visual cues.
 *   2) Typewriter → Push (edited text): typing clicks span right up to the edited typingEnd within 1 frame and stop cleanly; push whoosh lands within 1 frame of cam cue.
 *   3) Chapter + Riser Hit: end-aligned riser swells up to the chapter impact frame and impact hit lands within 1 frame of chapter start.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/combo-audio.mts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { exportSequence } from '@cls/engine/scripts/lib/pipeline2';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps } from '../shared/seqops';
import { COMBO_BY_ID, compileComboOps, pickCatalogSfx, type CatalogSfxItem, type SfxResolver } from '../src/pro/combos';

let checks = 0;
function check(cond: unknown, msg: string) {
	checks++;
	assert(cond, msg);
}

const CACHE = path.resolve('D:/ChumpsLabStudio/cache/combo-audio');
rmSync(CACHE, { recursive: true, force: true });
mkdirSync(CACHE, { recursive: true });

const FPS = 30;
const FRAME = 1 / FPS;
const sfxCatalog = JSON.parse(readFileSync('D:/ChumpsLabStudio/library/sfx/catalog.json', 'utf8')) as CatalogSfxItem[];

interface WinRms { t: number; db: number }

/** Measure 10ms (480 samples @ 48 kHz) acoustic RMS bins with FFmpeg astats. */
function measureRms(file: string): WinRms[] {
	const r = spawnSync(
		ffmpegPath(),
		[
			'-hide_banner', '-loglevel', 'error', '-i', file,
			'-af', 'aresample=48000,asetnsamples=n=480,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
			'-f', 'null', '-',
		],
		{ encoding: 'utf8', maxBuffer: 16e6, windowsHide: true },
	);
	if (r.status !== 0) throw new Error(`astats failed on ${file}: ${r.stderr}`);
	const out: WinRms[] = [];
	let curPts: number | null = null;
	for (const line of r.stdout.split(/\r?\n/)) {
		const mPts = line.match(/pts_time:([0-9.]+)/);
		if (mPts) curPts = Number(mPts[1]);
		const mDb = line.match(/lavfi\.astats\.Overall\.RMS_level=(-?[0-9.]+|-?inf)/i);
		if (mDb && curPts !== null) {
			const db = mDb[1].toLowerCase().includes('inf') ? -100 : Number(mDb[1]);
			out.push({ t: curPts, db });
		}
	}
	return out;
}

function wavTiming(wavFile: string): { onsetSec: number; peakSec: number; peakDb: number } {
	const bins = measureRms(wavFile);
	let peak = bins[0] ?? { t: 0, db: -100 };
	for (const b of bins) if (b.db > peak.db) peak = b;
	const thresh = Math.max(-50, peak.db - 22);
	const onset = bins.find((b) => b.db >= thresh) ?? peak;
	return { onsetSec: onset.t, peakSec: peak.t, peakDb: peak.db };
}

function windowPeak(bins: WinRms[], from: number, to: number): WinRms {
	const slice = bins.filter((b) => b.t >= from && b.t <= to);
	if (!slice.length) return { t: from, db: -100 };
	return slice.reduce((a, b) => (b.db > a.db ? b : a));
}

function windowFirstActive(bins: WinRms[], from: number, to: number, threshDb: number): WinRms | null {
	return bins.find((b) => b.t >= from && b.t <= to && b.db >= threshDb) ?? null;
}

function windowLastActive(bins: WinRms[], from: number, to: number, threshDb: number): WinRms | null {
	const hits = bins.filter((b) => b.t >= from && b.t <= to && b.db >= threshDb);
	return hits.length ? hits[hits.length - 1] : null;
}

function setupComboProject(
	slug: string,
	duration: number,
	build: (p: Project, resolver: SfxResolver, copiedWavs: Map<string, string>) => Project,
): { projDir: string; project: Project; copiedWavs: Map<string, string> } {
	const projDir = path.join(CACHE, slug);
	const sfxDir = path.join(projDir, 'media', 'sfx');
	mkdirSync(sfxDir, { recursive: true });
	const copiedWavs = new Map<string, string>();
	const resolver: SfxResolver = (role, key) => {
		const hit = pickCatalogSfx(sfxCatalog, role, key);
		if (!hit) return null;
		const srcAbs = path.join('D:/ChumpsLabStudio/library/sfx', hit.file);
		const name = path.basename(hit.file);
		const dstAbs = path.join(sfxDir, name);
		copyFileSync(srcAbs, dstAbs);
		copiedWavs.set(name, dstAbs);
		return { path: `media/sfx/${name}`, duration: hit.duration, name, role: hit.role };
	};

	const p0 = emptyProject(slug, 1280, 720, FPS);
	p0.items.push({
		id: 'bg', name: 'Slate', kind: 'color', color: '#111622', binId: null,
		duration, width: 1280, height: 720, fps: FPS, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0,
	});
	const r0 = applySeqOps(p0, [{ op: 'place', itemId: 'bg', at: 0, duration, audio: null }]);
	if (!r0.notes.every((n) => n.ok)) throw new Error(r0.notes.map((n) => n.message).join('; '));

	const pFinal = build(r0.project, resolver, copiedWavs);
	writeFileSync(path.join(projDir, 'studio.json'), JSON.stringify(pFinal, null, 2));
	return { projDir, project: pFinal, copiedWavs };
}

try {
	// ------------------------------------------------------------------ 1) Zoom + Whoosh (whoosh_short @ -2f, pop @ +6f)
	{
		const T = 1.5;
		const { projDir, project, copiedWavs } = setupComboProject('zoom-whoosh', 4.0, (p, resolver) => {
			const c = compileComboOps(p, activeSequence(p), COMBO_BY_ID['zoom-whoosh'], { time: T, region: { x: 25, y: 25, w: 40, h: 25 } }, resolver);
			const res = applySeqOps(p, c.ops);
			if (!res.notes.every((n) => n.ok)) throw new Error(res.notes.map((n) => n.message).join('; '));
			return res.project;
		});
		const mp4 = path.join(CACHE, 'zoom-whoosh.mp4');
		await exportSequence({ projectDir: projDir, out: mp4, range: { from: 0, to: 4 }, scale: 0.25, loudness: null, useCache: false, captions: 'none', encoder: 'cpu' });

		const seq = activeSequence(project);
		const audioClips = seq.audioTracks.flatMap((t) => t.clips);
		const whooshClip = audioClips.find((c) => c.name.includes('whoosh short'))!;
		const popClip = audioClips.find((c) => c.name.includes('pop'))!;
		const whooshWav = wavTiming(copiedWavs.get(path.basename(project.items.find((i) => i.id === whooshClip.itemId)!.path!))!);
		const popWav = wavTiming(copiedWavs.get(path.basename(project.items.find((i) => i.id === popClip.itemId)!.path!))!);

		const bins = measureRms(mp4);
		const wPeak = windowPeak(bins, whooshClip.start - 0.05, whooshClip.start + whooshClip.duration + 0.04);
		const pPeak = windowPeak(bins, popClip.start - 0.05, popClip.start + popClip.duration + 0.04);
		const wErr = Math.abs(wPeak.t - (whooshClip.start + whooshWav.peakSec));
		const pErr = Math.abs(pPeak.t - (popClip.start + popWav.peakSec));
		const silence = windowPeak(bins, 0.1, 1.2);
		check(silence.db < -60, `zoom-whoosh pre-cue silence expected < -60dB, got ${silence.db.toFixed(1)}dB`);
		check(wErr <= FRAME + 0.005, `zoom-whoosh whoosh_short exported peak off by ${(wErr * 1000).toFixed(1)}ms (> 1 frame)`);
		check(pErr <= FRAME + 0.005, `zoom-whoosh pop exported peak off by ${(pErr * 1000).toFixed(1)}ms (> 1 frame)`);
		console.log(`ok   audio      Zoom + Whoosh              whoosh err=${(wErr * 1000).toFixed(1)}ms, pop err=${(pErr * 1000).toFixed(1)}ms`);
	}

	// ------------------------------------------------------------------ 2) Typewriter → Push (edited text keeps typing synced, stops on last letter + push whoosh)
	{
		const T = 0.8;
		const { projDir, project, copiedWavs } = setupComboProject('type-then-push', 4.5, (p, resolver) => {
			const c = compileComboOps(p, activeSequence(p), COMBO_BY_ID['type-then-push'], { time: T, region: { x: 25, y: 25, w: 40, h: 25 } }, resolver);
			let r = applySeqOps(p, c.ops);
			const typeClip = allTracks(activeSequence(r.project)).flatMap((t) => t.clips).find((x) => x.meta?.comboStep === 'type')!;
			// Edit to 27 chars @ 18 cps = 1.500 s typingEnd (0.800 + 1.500 = 2.300 s; push @ 2.400 s, whoosh @ 2.333 s)
			r = applySeqOps(r.project, [{ op: 'set_clip', id: typeClip.id, props: { text: 'TWENTY SEVEN CHARS EXACTLY!' } }]);
			if (!r.notes.every((n) => n.ok)) throw new Error(r.notes.map((n) => n.message).join('; '));
			return r.project;
		});
		const mp4 = path.join(CACHE, 'type-then-push.mp4');
		await exportSequence({ projectDir: projDir, out: mp4, range: { from: 0, to: 4.5 }, scale: 0.25, loudness: null, useCache: false, captions: 'none', encoder: 'cpu' });

		const seq = activeSequence(project);
		const audioClips = seq.audioTracks.flatMap((t) => t.clips);
		const typingClip = audioClips.find((c) => c.meta?.sync?.trimTo === 'typingEnd')!;
		const whooshClip = audioClips.find((c) => c.meta?.sync?.step === 'cam')!;
		const whooshWav = wavTiming(copiedWavs.get(path.basename(project.items.find((i) => i.id === whooshClip.itemId)!.path!))!);

		const typingEnd = typingClip.start + typingClip.duration; // ~2.300s
		const bins = measureRms(mp4);
		const lateTyping = windowLastActive(bins, typingClip.start + 0.8, typingEnd + FRAME, -45);
		const postTypingWhoosh = windowPeak(bins, whooshClip.start - 0.04, whooshClip.start + whooshClip.duration + 0.04);
		const afterTail = windowPeak(bins, whooshClip.start + whooshClip.duration + 0.12, 4.3);
		const wErr = Math.abs(postTypingWhoosh.t - (whooshClip.start + whooshWav.peakSec));

		check(lateTyping !== null && lateTyping.t >= typingEnd - 0.18, `Typewriter typing audio ended too early before edited 27th char (last active=${lateTyping?.t.toFixed(3)}s vs typingEnd=${typingEnd.toFixed(3)}s)`);
		check(wErr <= FRAME + 0.005, `Typewriter push whoosh off by ${(wErr * 1000).toFixed(1)}ms (> 1 frame)`);
		check(afterTail.db < -55, `Expected silence after edited typing + whoosh, got ${afterTail.db.toFixed(1)}dB`);
		console.log(`ok   audio      Typewriter -> Push         typing tail=${lateTyping?.t.toFixed(3)}/${typingEnd.toFixed(3)}s, whoosh err=${(wErr * 1000).toFixed(1)}ms`);
	}

	// ------------------------------------------------------------------ 3) Chapter + Riser Hit (end-aligned riser swells to impact frame + impact hit)
	{
		const T = 2.5;
		const { projDir, project, copiedWavs } = setupComboProject('chapter-riser', 4.5, (p, resolver) => {
			const c = compileComboOps(p, activeSequence(p), COMBO_BY_ID['chapter-riser'], { time: T }, resolver);
			const res = applySeqOps(p, c.ops);
			if (!res.notes.every((n) => n.ok)) throw new Error(res.notes.map((n) => n.message).join('; '));
			return res.project;
		});
		const mp4 = path.join(CACHE, 'chapter-riser.mp4');
		await exportSequence({ projectDir: projDir, out: mp4, range: { from: 0, to: 4.5 }, scale: 0.25, loudness: null, useCache: false, captions: 'none', encoder: 'cpu' });

		const seq = activeSequence(project);
		const chClip = seq.videoTracks.flatMap((t) => t.clips).find((c) => c.component?.component === 'ChapterCard')!;
		const riserClip = seq.audioTracks.flatMap((t) => t.clips).find((c) => c.meta?.sync?.align === 'end')!;
		const impactClip = seq.audioTracks.flatMap((t) => t.clips).find((c) => c.meta?.sync && !c.meta.sync.align)!;
		const impactWav = wavTiming(copiedWavs.get(path.basename(project.items.find((i) => i.id === impactClip.itemId)!.path!))!);

		const bins = measureRms(mp4);
		const preRiserSilence = windowPeak(bins, 0.1, riserClip.start - 0.08);
		const riserEarly = windowPeak(bins, riserClip.start + 0.05, riserClip.start + riserClip.duration * 0.45);
		const riserLate = windowPeak(bins, chClip.start - 0.22, chClip.start - 0.01);
		const impactPeak = windowPeak(bins, chClip.start - 0.04, chClip.start + 0.25);
		const impactErr = Math.abs(impactPeak.t - (impactClip.start + impactWav.peakSec));

		check(preRiserSilence.db < -60, `Expected pre-riser silence, got ${preRiserSilence.db.toFixed(1)}dB`);
		check(riserLate.db > riserEarly.db + 2.0, `Expected riser to swell before impact (early=${riserEarly.db.toFixed(1)}dB -> late=${riserLate.db.toFixed(1)}dB)`);
		check(impactPeak.t >= chClip.start - FRAME && impactErr <= FRAME + 0.005, `Expected impact peak on chapter cue ${chClip.start}s (err ${(impactErr * 1000).toFixed(1)}ms)`);
		console.log(`ok   audio      Chapter + Riser Hit        riser swell ${riserEarly.db.toFixed(1)}->${riserLate.db.toFixed(1)}dB, impact err=${(impactErr * 1000).toFixed(1)}ms`);
	}

	console.log(`combo-audio: ${checks} checks passed`);
} finally {
	rmSync(CACHE, { recursive: true, force: true });
}
