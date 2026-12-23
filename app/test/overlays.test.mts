// .otio overlay pre-render (T-0045): graphics another NLE can't rebuild become transparent ProRes 4444 files.
//   1. spans: overlay clips merge into on-screen stretches (gaps under 0.5 s joined);
//   2. files: one ProRes 4444 with alpha per span, the right length;
//   3. transparency: no overlay = fully transparent; a title frame is only partly opaque;
//   4. alignment: overlay frame laid over the plain footage == the full render at that time (within 1 frame);
//   5. no camera: under a zoom, the overlay matches the UNZOOMED render (the other NLE has no zoom);
//   6. the .otio places the files on a "CL Overlays" track at their times.
//   TEMP/TMP should point at D: so Remotion's scratch files don't fill C:.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/overlays.test.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { findRemotionBrowser, isForceCpu } from '@cls/engine/scripts/lib/hw';
import { ffmpegPath, ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { overlaySpans, renderOverlays } from '@cls/engine/scripts/lib/overlays';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { probeFor } from '../server/studio';
import { toOtio } from '../server/otio';

const DIR = 'D:/ChumpsLabStudio/projects/showcase';
const OUT = 'D:/ChumpsLabStudio/cache/overlays-test';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const FPS = 30;
let n = 0;
const check = (name: string, fn: () => void) => { fn(); n++; console.log(`ok  ${name}`); };

function build(opts: { overlays: boolean; zoom: boolean }): Project {
	const p = emptyProject('ovl', 1920, 1080, FPS);
	const pr = probeFor(DIR)('media/footage.mp4')!;
	p.items.push(
		{ id: 'foot', name: 'footage.mp4', kind: 'video', binId: null, path: 'media/footage.mp4', duration: pr.duration, width: pr.width, height: pr.height, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 },
		{ id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null, duration: null, width: null, height: null, fps: null, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 },
	);
	const ops: SeqOp[] = [{ op: 'place', itemId: 'foot', at: 0, srcIn: 30, srcOut: 42, audio: null, mode: 'overwrite' }];
	if (opts.overlays) ops.push(
		{ op: 'add_clip', track: 'V3', at: 2, duration: 2, mode: 'overwrite', component: { component: 'Title', props: { text: 'OVERLAY TEST' }, box: { x: 10, y: 38, w: 80, h: 22, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 1 } } },
		{ op: 'add_clip', track: 'V2', at: 6, duration: 1.5, mode: 'overwrite', component: { component: 'Highlight', props: { shape: 'box', color: '#FFD60A', thickness: 8 }, box: { x: 20, y: 30, w: 30, h: 20, rotation: 0 }, space: 'stage', enter: { preset: 'cut', direction: 'center', durationFrames: 1 } } },
	);
	const r = applySeqOps(p, ops);
	assert.deepEqual(r.notes.filter((x) => !x.ok).map((x) => x.message), []);
	const q = ownCopy(r.project), s = activeSequence(q);
	while (s.videoTracks.length < 5) s.videoTracks.push({ ...s.videoTracks[0], id: `V${s.videoTracks.length + 1}`, name: `V${s.videoTracks.length + 1}`, clips: [] });
	if (opts.overlays) s.videoTracks[4].clips.push({ id: 'g1', name: 'Graphic', start: 7.4, duration: 0.6, srcIn: 0, speed: 1, enabled: true, fit: 'fit', effects: [], meta: { origin: 'user' }, graphic: { layers: [{ id: 'l1', type: 'rect', name: 'Box', x: 1500, y: 80, w: 300, h: 120, fill: '#FF453A', radius: 0, opacity: 1 }] } });
	if (opts.zoom) s.videoTracks[3].clips.push({ id: 'z1', name: 'Zoom', start: 5, duration: 4, srcIn: 0, speed: 1, itemId: 'adj', enabled: true, fit: 'fit', meta: { origin: 'user' }, effects: [{ id: 'e0', type: 'zoom', enabled: true, params: { from: [0, 0, 1, 1], to: [0.1, 0.1, 0.5, 0.5], inFrames: 6, outFrames: 10 } }] });
	return q;
}
const full = build({ overlays: true, zoom: true });
const fullNoZoom = build({ overlays: true, zoom: false });
const plain = build({ overlays: false, zoom: false });

check('spans: title alone, highlight + graphic merged (gap under 0.5 s)', () => {
	assert.deepEqual(overlaySpans(full).map((s) => [+s.start.toFixed(3), +s.end.toFixed(3)]), [[2, 4], [6, 8]]);
	assert.deepEqual(overlaySpans(plain), []);
});

const files = await renderOverlays({ project: full, projectDir: OUT, name: 'test', outDir: path.join(OUT, 'overlays'), onLog: (l) => console.log(`    ${l}`) });
const abs = (f: { path: string }) => path.join(OUT, f.path);
const probe = (f: string) => JSON.parse(spawnSync(ffprobePath(), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,nb_frames,width,height', '-of', 'json', f], { encoding: 'utf8' }).stdout).streams[0];

check('files: one ProRes 4444 with alpha per span, the right number of frames', () => {
	assert.equal(files.length, 2);
	assert.deepEqual(files.map((f) => [f.start, f.duration]), [[2, 2], [6, 2]]);
	for (const f of files) {
		const s = probe(abs(f));
		assert.equal(s.codec_name, 'prores'); assert.match(s.pix_fmt, /^yuva/); assert.equal(s.width, 1920);
		assert.equal(Number(s.nb_frames), Math.round(f.duration * FPS));
	}
});

// alpha statistics of one frame (0..255 average and max) from a file and a frame index
const alpha = (file: string, frame: number) => {
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', file, '-vf', `select=eq(n\\,${frame}),alphaextract,format=gray,signalstats,metadata=print`, '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' });
	const num = (k: string) => Number(new RegExp(`lavfi\\.signalstats\\.${k}=([\\d.]+)`).exec(r.stderr ?? '')?.[1] ?? NaN);
	return { avg: num('YAVG'), max: num('YMAX') };
};

// stills for alignment
const media = await startMediaServer(DIR);
const { serveUrl } = await getBundle(true);
const exe = findRemotionBrowser();
const browser = await openBrowser('chrome', { ...(exe ? { browserExecutable: exe } : {}), chromiumOptions: { gl: isForceCpu() ? 'swangle' : 'angle' } });
const still = async (p: Project, t: number, name: string, extra: Record<string, unknown> = {}) => {
	const props = { project: p, assetBase: media.url, noAudio: true, hideCaptions: true, ...extra };
	const comp = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps: props, puppeteerInstance: browser, logLevel: 'error' });
	const out = path.join(OUT, `${name}.png`);
	await renderStill({ composition: comp, serveUrl, frame: Math.round(t * FPS), output: out, inputProps: props, imageFormat: 'png', puppeteerInstance: browser, logLevel: 'error' });
	return out;
};
const emptyOverlay = await still(full, 0.5, 'overlay-empty', { overlaysOnly: true });
const plain3 = await still(plain, 3, 'plain-3s'), full3 = await still(full, 3, 'full-3s');
const plain7 = await still(plain, 7, 'plain-7s'), noZoom7 = await still(fullNoZoom, 7, 'nozoom-7s'), zoomed7 = await still(full, 7, 'zoomed-7s');
await browser.close({ silent: true });
await media.close();

check('transparency: no overlay at 0.5 s is fully transparent; the title frame is partly opaque', () => {
	const empty = (() => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', emptyOverlay, '-vf', 'alphaextract,signalstats,metadata=print', '-f', 'null', '-'], { encoding: 'utf8' }); return Number(/YMAX=([\d.]+)/.exec(r.stderr ?? '')?.[1]); })();
	assert.equal(empty, 0, `empty overlay alpha max ${empty}`);
	const t = alpha(abs(files[0]), 30);
	assert.ok(t.max > 200 && t.avg > 2 && t.avg < 128, `title frame alpha avg ${t.avg} max ${t.max}`);
});

// lay a frame of an overlay file over a plain still and compare with a reference still
const composite = (base: string, file: string, frame: number, name: string) => {
	const out = path.join(OUT, `${name}.png`);
	const r = spawnSync(ffmpegPath(), ['-hide_banner', '-y', '-i', base, '-i', file, '-filter_complex', `[1:v]select=eq(n\\,${frame}),setpts=PTS-STARTPTS,format=rgba[o];[0:v][o]overlay=0:0:format=auto,format=rgb24`, '-frames:v', '1', out], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr);
	return out;
};
const psnr = (a: string, b: string) => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }); const m = /average:([\d.]+|inf)/.exec(r.stderr ?? ''); return m ? (m[1] === 'inf' ? 99 : Number(m[1])) : 0; };

// The only residual after compositing is on anti-aliased glyph edges (RGBA -> ProRes 4444 10-bit YUV -> RGB rounding);
// a position or timing error doubles the outlines and drops far lower. 32 dB is the bar for "exactly aligned".
const ALIGNED = 32;
const c3 = composite(plain3, abs(files[0]), 30, 'composite-3s');
const p3 = psnr(c3, full3);
check(`alignment: title overlay over the footage matches the full render (PSNR ${p3.toFixed(1)} dB)`, () => assert.ok(p3 >= ALIGNED && p3 > psnr(plain3, full3) + 15, `${p3.toFixed(1)} dB`));

const c7 = composite(plain7, abs(files[1]), 30, 'composite-7s');
const pNo = psnr(c7, noZoom7), pZoom = psnr(c7, zoomed7);
check(`no camera: under a zoom the overlay matches the unzoomed render (${pNo.toFixed(1)} dB) not the zoomed one (${pZoom.toFixed(1)} dB)`, () => {
	assert.ok(pNo >= ALIGNED, `vs unzoomed ${pNo.toFixed(1)} dB`);
	assert.ok(pNo > pZoom + 5, 'overlay should not carry the camera');
});

check('.otio: files sit on a "CL Overlays" track at their times', () => {
	const { otio, manifest } = toOtio(full, { projectDir: OUT, overlays: files });
	const tracks = (otio.tracks as { children: { name: string; children: { OTIO_SCHEMA: string; source_range: { duration: { value: number } } }[] }[] }).children;
	const ov = tracks.find((t) => t.name === 'CL Overlays');
	assert.ok(ov, 'no CL Overlays track');
	assert.deepEqual(ov.children.map((c) => [c.OTIO_SCHEMA, c.source_range.duration.value]), [['Gap.1', 2 * FPS], ['Clip.1', 2 * FPS], ['Gap.1', 2 * FPS], ['Clip.1', 2 * FPS]]);
	assert.match(manifest.overlays, /2 pre-rendered overlay file/);
});

console.log(`overlays: ${n} checks passed (files in ${OUT})`);
