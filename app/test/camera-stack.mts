// Overlapping zooms resolve into ONE camera (T-0011). Before the fix, two overlapping zoom adjustment clips multiplied
// (3x * 3x = 9x on showcase), and the Program monitor's drag mapping (cameraViewAt) disagreed with the render.
//   1. a frame inside the overlap renders like the top zoom alone;
//   2. the camera never jumps when a zoom hands over to another (checked frame by frame on the resolver);
//   3. cameraViewAt (monitor mapping) reports the top zoom's view, not a product;
//   4. a single zoom is unchanged by the stacking logic.
//   cd app && node ../node_modules/tsx/dist/cli.mjs test/camera-stack.mts [outDir]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { cameraViewAt } from '@cls/engine/src/seq/render';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { findRemotionBrowser, isForceCpu } from '@cls/engine/scripts/lib/hw';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { probeFor } from '../server/studio';

const OUT = path.resolve(process.argv[2] ?? 'D:/ChumpsLabStudio/cache/camera-stack');
mkdirSync(OUT, { recursive: true });
const DIR = 'D:/ChumpsLabStudio/projects/showcase';
const FPS = 30;
let n = 0;
// CAMERA_RENDER_ONLY=1 renders the frames and prints the numbers without asserting (to capture references from older code)
const RENDER_ONLY = process.env.CAMERA_RENDER_ONLY === '1';
const check = (name: string, fn: () => void) => { if (RENDER_ONLY) { console.log(`skip ${name}`); return; } fn(); n++; console.log(`ok  ${name}`); };

// zoom A (V2) 2-8 s on the left of the frame; zoom B (V3) 4-6 s on the right; both snap in 6 f, out 10 f
const A = [0.05, 0.1, 0.35, 0.35], B = [0.55, 0.5, 0.3, 0.3];
function project(zooms: { box: number[]; at: number; len: number; track: number }[]): Project {
	const p = emptyProject('cam', 1920, 1080, FPS);
	const pr = probeFor(DIR)('media/footage.mp4')!;
	p.items.push(
		{ id: 'foot', name: 'footage.mp4', kind: 'video', binId: null, path: 'media/footage.mp4', duration: pr.duration, width: pr.width, height: pr.height, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 },
		{ id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null, duration: null, width: null, height: null, fps: null, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 },
	);
	const ops: SeqOp[] = [{ op: 'place', itemId: 'foot', at: 0, srcIn: 30, srcOut: 42, audio: null, mode: 'overwrite' }];
	const r = applySeqOps(p, ops);
	assert.deepEqual(r.notes.filter((x) => !x.ok).map((x) => x.message), []);
	const q = ownCopy(r.project), s = activeSequence(q);
	while (s.videoTracks.length < 4) s.videoTracks.push({ ...s.videoTracks[0], id: `V${s.videoTracks.length + 1}`, name: `V${s.videoTracks.length + 1}`, clips: [] });
	zooms.forEach((z, i) => s.videoTracks[z.track].clips.push({
		id: `z${i}`, name: 'Zoom', start: z.at, duration: z.len, srcIn: 0, speed: 1, itemId: 'adj', enabled: true, fit: 'fit', meta: { origin: 'user' },
		effects: [{ id: 'e0', type: 'zoom', enabled: true, params: { from: [0, 0, 1, 1], to: z.box, inFrames: 6, outFrames: 10 } }],
	}));
	return q;
}
const both = project([{ box: A, at: 2, len: 6, track: 1 }, { box: B, at: 4, len: 2, track: 2 }]);
const onlyA = project([{ box: A, at: 2, len: 6, track: 1 }]);
const onlyB = project([{ box: B, at: 4, len: 2, track: 2 }]);
const itemsOf = (p: Project) => new Map(p.items.map((i) => [i.id, i] as const));
const pct = (b: number[]) => ({ x: b[0] * 100, y: b[1] * 100, w: b[2] * 100, h: b[3] * 100 });
const close = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, tol = 0.01) =>
	Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol && Math.abs(a.w - b.w) < tol && Math.abs(a.h - b.h) < tol;

// ------------------------------------------------------------------ the resolver (no rendering)
const seqB = activeSequence(both), items = itemsOf(both);
const view = (t: number) => cameraViewAt(seqB, items, t);

check('monitor mapping: inside the overlap the camera is the top zoom, not a product', () => {
	assert.ok(close(view(5), pct(B)), `at 5 s: ${JSON.stringify(view(5))}`);
	assert.ok(close(view(3), pct(A)), `at 3 s: ${JSON.stringify(view(3))}`);
	assert.ok(close(view(7), pct(A)), `back on A after B ends: ${JSON.stringify(view(7))}`);
});

check('hand-off is continuous: B eases in from A\'s view and back out to it, never via full frame', () => {
	const f0 = 4 * FPS, f1 = 6 * FPS;
	assert.ok(close(view(f0 / FPS), pct(A), 0.05), `B's first frame should still show A: ${JSON.stringify(view(f0 / FPS))}`);
	assert.ok(close(view((f1 - 1) / FPS), pct(A), 3), `B's last frame should be (almost) back on A: ${JSON.stringify(view((f1 - 1) / FPS))}`);
	// never passes through full frame (the old bug's out-ease went to 100%)
	for (let f = f0; f < f1; f++) assert.ok(view(f / FPS).w < 50, `frame ${f}: camera widened to ${view(f / FPS).w}%`);
	// no frame-to-frame jump bigger than a normal snap zoom's own fastest step
	const step = (fa: number, fb: number) => { const a = view(fa / FPS), b = view(fb / FPS); return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)); };
	const single = activeSequence(onlyB), ib = itemsOf(onlyB);
	let normal = 0; for (let f = f0; f < f0 + 7; f++) { const a = cameraViewAt(single, ib, f / FPS), b = cameraViewAt(single, ib, (f + 1) / FPS); normal = Math.max(normal, Math.abs(a.w - b.w), Math.abs(a.x - b.x)); }
	for (let f = 3 * FPS; f < 7 * FPS; f++) assert.ok(step(f, f + 1) <= normal + 1e-6, `jump of ${step(f, f + 1).toFixed(2)}% at frame ${f} (a normal zoom moves ${normal.toFixed(2)}%)`);
});

check('a single zoom is unchanged: full frame -> A -> full frame', () => {
	const s = activeSequence(onlyA), ia = itemsOf(onlyA);
	assert.ok(close(cameraViewAt(s, ia, 1.9), { x: 0, y: 0, w: 100, h: 100 }));
	assert.ok(close(cameraViewAt(s, ia, 5), pct(A)));
	assert.ok(close(cameraViewAt(s, ia, 8.05), { x: 0, y: 0, w: 100, h: 100 }));
});

// ------------------------------------------------------------------ rendered frames
const psnr = (a: string, b: string) => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }); const m = /average:([\d.]+|inf)/.exec(r.stderr ?? ''); return m ? (m[1] === 'inf' ? 99 : Number(m[1])) : 0; };
const { serveUrl } = await getBundle(true);
const media = await startMediaServer(DIR);
const browserExecutable = findRemotionBrowser();
const browser = await openBrowser('chrome', { ...(browserExecutable ? { browserExecutable } : {}), chromiumOptions: { gl: isForceCpu() ? 'swangle' : 'angle' } });
const still = async (p: Project, t: number, name: string) => {
	const props = { project: p, assetBase: media.url, noAudio: true };
	const comp = await selectComposition({ serveUrl, id: 'SequenceVideo', inputProps: props, puppeteerInstance: browser, logLevel: 'error' });
	const out = path.join(OUT, `${name}.png`);
	await renderStill({ composition: comp, serveUrl, frame: Math.round(t * FPS), output: out, inputProps: props, scale: 0.5, puppeteerInstance: browser, logLevel: 'error' });
	return out;
};
const overlap = await still(both, 5, 'overlap-5s'), topOnly = await still(onlyB, 5, 'onlyB-5s');
const singleA = await still(onlyA, 3, 'onlyA-3s'), bothA = await still(both, 3, 'both-3s');
await browser.close({ silent: true });
media.close?.();
const pOverlap = psnr(overlap, topOnly), pSingle = psnr(singleA, bothA);
check(`render: a frame inside the overlap matches the top zoom alone (PSNR ${pOverlap.toFixed(1)} dB)`, () => assert.ok(pOverlap >= 40, `overlap differs from the top zoom: ${pOverlap.toFixed(1)} dB (stacked zooms multiply?)`));
check(`render: before the overlap, the stacked project matches the single zoom (PSNR ${pSingle.toFixed(1)} dB)`, () => assert.ok(pSingle >= 40));
console.log(`camera-stack: ${n} checks passed (frames in ${OUT})`);
