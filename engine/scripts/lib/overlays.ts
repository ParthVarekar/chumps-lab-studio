/**
 * Pre-render the graphics an NLE can't rebuild from an .otio export (motion components and graphic clips) into
 * transparent ProRes 4444 files, one per stretch of time where any of them is on screen. The .otio export
 * (app/server/otio.ts) then places these files on a top "CL Overlays" track, so they arrive in Premiere Pro or
 * DaVinci Resolve as real picture instead of markers.
 *
 * No camera is applied: the other NLE's footage isn't zoomed, so stage graphics stay where they sit on the unzoomed
 * picture (each zoom is listed, with its keyframes, in the .otio manifest). Captions travel as an .srt instead.
 * Frames are rendered by Remotion and encoded by the configured FFmpeg (ffmpeg.ts): prores_ks is in LGPL builds.
 */
import { openBrowser, renderFrames, selectComposition } from '@remotion/renderer';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Project } from '../../src/seq/schema';
import { activeSequence, sequenceDuration } from '../../src/seq/schema';
import { isOverlayClip } from '../../src/seq/render';
import { runFfmpeg } from './ffmpeg';
import { findRemotionBrowser, isForceCpu } from './hw';
import { startMediaServer } from './media-server';
import { getBundle } from './pipeline';

export interface OverlaySpan { start: number; end: number }
export interface OverlayFile { path: string; start: number; duration: number; name: string }

/**
 * Where overlay graphics are on screen: the union of every enabled component/graphic clip on a visible video track
 * (including its transition handles), with gaps shorter than `mergeGap` seconds joined, in sequence seconds.
 */
export function overlaySpans(project: Project, seqId?: string, mergeGap = 0.5): OverlaySpan[] {
	const seq = (seqId && project.sequences.find((s) => s.id === seqId)) || activeSequence(project);
	const end = sequenceDuration(seq);
	const raw: OverlaySpan[] = [];
	for (const t of seq.videoTracks) {
		if (t.hidden) continue;
		for (const c of t.clips) {
			if (!c.enabled || !isOverlayClip(c)) continue;
			const a = Math.max(0, c.start - (c.tIn?.duration ?? 0));
			const b = Math.min(end, c.start + c.duration + (c.tOut?.duration ?? 0));
			if (b > a) raw.push({ start: a, end: b });
		}
	}
	raw.sort((x, y) => x.start - y.start);
	const out: OverlaySpan[] = [];
	for (const s of raw) {
		const last = out[out.length - 1];
		if (last && s.start - last.end < mergeGap) last.end = Math.max(last.end, s.end);
		else out.push({ ...s });
	}
	return out;
}

/**
 * Render each overlay span to `<outDir>/<name>-NN.mov` (ProRes 4444 with alpha). Returns the files with
 * project-relative paths and their sequence positions, ready for exportOtio({ overlays }).
 */
export async function renderOverlays(opts: {
	project: Project; projectDir: string; seqId?: string; name: string; outDir?: string;
	onLog?: (line: string) => void; concurrency?: number;
}): Promise<OverlayFile[]> {
	const { project, projectDir, seqId } = opts;
	const seq = (seqId && project.sequences.find((s) => s.id === seqId)) || activeSequence(project);
	const fps = seq.fps;
	const spans = overlaySpans(project, seq.id);
	if (!spans.length) return [];
	const outDir = opts.outDir ?? path.join(projectDir, 'renders', 'overlays');
	mkdirSync(outDir, { recursive: true });
	const log = opts.onLog ?? (() => undefined);
	const inputProps = { project, sequenceId: seq.id, assetBase: '', noAudio: true, hideCaptions: true, overlaysOnly: true };
	const { serveUrl } = await getBundle(true);
	const media = await startMediaServer(projectDir);
	inputProps.assetBase = media.url;
	const browserExecutable = findRemotionBrowser();
	const glMode = isForceCpu() ? 'swangle' : 'angle';
	const browser = await openBrowser('chrome', { ...(browserExecutable ? { browserExecutable } : {}), chromiumOptions: { gl: glMode } });
	const files: OverlayFile[] = [];
	try {
		const composition = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps, puppeteerInstance: browser, logLevel: 'error' });
		for (let i = 0; i < spans.length; i++) {
			const s = spans[i];
			const f0 = Math.round(s.start * fps), f1 = Math.max(f0 + 1, Math.round(s.end * fps));
			const file = path.join(outDir, `${opts.name}-${String(i + 1).padStart(2, '0')}.mov`);
			// frames sit next to the output (D: for projects), never in the system temp folder on C:
			const frameDir = mkdtempSync(path.join(outDir, '.frames-'));
			try {
				log(`overlay ${i + 1}/${spans.length}: ${s.start.toFixed(2)}-${s.end.toFixed(2)} s (${f1 - f0} frames)`);
				const { frameCount, assetsInfo } = await renderFrames({
					composition, serveUrl, inputProps, outputDir: frameDir, imageFormat: 'png', frameRange: [f0, f1 - 1],
					concurrency: opts.concurrency ?? 2, chromiumOptions: { gl: glMode }, puppeteerInstance: browser, logLevel: 'error',
					onStart: () => undefined,
					onFrameUpdate: (done) => { if (done === f1 - f0) log(`overlay ${i + 1}: ${done} frames rendered`); },
				});
				runFfmpeg([
					'-framerate', String(fps), '-start_number', String(assetsInfo.firstFrameIndex), '-i', assetsInfo.imageSequenceName,
					'-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0',
					'-frames:v', String(frameCount), file,
				]);
			} finally {
				rmSync(frameDir, { recursive: true, force: true });
			}
			if (!existsSync(file)) throw new Error(`overlay render produced no file: ${file}`);
			files.push({ path: path.relative(projectDir, file).replace(/\\/g, '/'), start: f0 / fps, duration: (f1 - f0) / fps, name: `CL overlay ${i + 1}` });
		}
	} finally {
		await browser.close({ silent: true });
		await media.close();
	}
	return files;
}
