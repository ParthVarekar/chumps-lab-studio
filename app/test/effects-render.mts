// Does every effect render as intended? Builds each case through the real command layer, renders it through the real
// renderer and compares frames (PSNR):
//   quick effects   v2 render vs the v1 render of the same tile (should match) and vs a no-effect baseline (must differ)
//   video effects   vs baseline (must differ) | transitions: at the cut vs a hard cut (must differ) | motion/opacity/keyframes
// Writes PNGs + side-by-side sheets to <out>.   node ../node_modules/tsx/dist/cli.mjs test/effects-render.mts <out> [filter] [project-dir]
import '../scripts/lib/own-temp.mjs';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Edd, type Edd as EddT } from '@cls/engine/src/edd/schema';
import { EFFECTS, TRANSITIONS } from '@cls/engine/src/seq/defs';
import { fitLut, packLut } from '@cls/engine/src/seq/lut';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { getBundle } from '@cls/engine/scripts/lib/pipeline';
import { ffmpegPath } from '@cls/engine/scripts/lib/ffmpeg';
import { findRemotionBrowser, isForceCpu } from '@cls/engine/scripts/lib/hw';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import { applyOps, type Op } from '../shared/ops';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { loadContext } from '../server/context';
import { probeFor } from '../server/studio';
import { placeOp, ADD_TILES, EFFECT_TILES, TRANSITION_TILES, CAPTION_STYLES, type Tile } from '../src/ui/tiles';
import * as Q from '../src/pro/quick';
import { COMBOS, compileComboOps, pickCatalogSfx, type CatalogSfxItem, type SfxResolver } from '../src/pro/combos';
import { useEd } from '../src/pro/store';

const OUT = path.resolve(process.argv[2] ?? 'D:/ChumpsLabStudio/cache/effects-check');
const FILTER = process.argv[3] ? new RegExp(process.argv[3], 'i') : null;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// CLS_FAST_SAME=1: also draw each case through the fast export, which has to give the same picture.
const FAST = process.env.CLS_FAST_SAME ? await import('./lib/fast-still.mjs') : null;
const DIR = path.resolve(process.argv[4] ?? 'D:/ChumpsLabStudio/projects/showcase');
const FOOT = 'media/footage.mp4';
const FPS = 30, W = 1920, H = 1080, LEN = 20, SRC = 30;

// ------------------------------------------------------------------ base documents
function baseV2(cut = false): Project {
	const p = emptyProject('fx', W, H, FPS);
	const pr = probeFor(DIR)(FOOT)!;
	p.items.push({ id: 'foot', name: 'footage.mp4', kind: 'video', binId: null, path: FOOT, duration: pr.duration, width: pr.width, height: pr.height, fps: 30, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 });
	const ops: SeqOp[] = cut
		? [{ op: 'place', itemId: 'foot', at: 0, srcIn: SRC, srcOut: SRC + LEN / 2, audio: null }, { op: 'place', itemId: 'foot', at: LEN / 2, srcIn: SRC + 40, srcOut: SRC + 40 + LEN / 2, audio: null }]
		: [{ op: 'place', itemId: 'foot', at: 0, srcIn: SRC, srcOut: SRC + LEN, audio: null }];
	const r = applySeqOps(p, ops);
	if (!r.notes.every((n) => n.ok)) throw new Error(r.notes.map((n) => n.message).join('; '));
	const own = ownCopy(r.project);
	activeSequence(own).videoTracks[0].clips.forEach((c) => (c.fit = 'fill'));
	return own;
}
function baseV1(): EddT {
	return Edd.parse({ version: 1, componentLibrary: 'cls-motion@0.3.0', format: { width: W, height: H, fps: FPS }, look: 'footage-first', audio: { sfx: [] }, markers: [], beats: [{ id: 'b1', start: 0, end: LEN, base: { kind: 'video', src: FOOT, from: SRC, fit: 'cover' }, camera: [], layers: [], moods: [] }] });
}
const v2 = (ops: SeqOp[], base = baseV2()) => { const r = applySeqOps(base, ops); const bad = r.notes.filter((n) => !n.ok); if (bad.length) throw new Error(`v2: ${bad.map((n) => n.message).join('; ')}`); return r.project; };
const v1 = (ops: Op[]) => { const r = applyOps(baseV1(), ops); const bad = r.notes.filter((n) => !n.ok); if (bad.length) throw new Error(`v1: ${bad.map((n) => n.message).join('; ')}`); return r.edd; };

// ------------------------------------------------------------------ cases
interface Case { group: string; name: string; t: number; project: () => Project; edd?: () => EddT; differ?: boolean; v1Loose?: boolean; base?: { key: string; make: () => Project } }
/** Effects that draw seeded noise (glitch bars, shake, anger) seed it with the v1 layer/beat id; give the v2 clip the same id so frames compare 1:1. */
const reseed = (p: Project, id: string) => { for (const t of activeSequence(p).videoTracks) for (const c of t.clips) if (c.itemId !== 'foot') { c.id = id; return p; } return p; };
const SEED: Record<string, string> = { glitch: 'u1', shake: 'b1' };
const cases: Case[] = [];
const T0 = 5;
const REGION = { x: 30, y: 30, w: 30, h: 22 }, POINT = { x: 50, y: 50 }, VEC = { x0: 30, y0: 55, x1: 58, y1: 40 };
const geom = (t: Tile) => (t.placement === 'region' ? { region: REGION } : t.placement === 'point' ? { point: POINT } : t.placement === 'vector' ? { vector: VEC } : {});
// moment tiles: a third of the way in (v1 hid 'cut'-exit layers 5 frames before their end, so compare inside its window)
const V2_ONLY_TILES = new Set(['slide-title', 'tilted-label', 'chapter-card', 'before-after']);
const sampleT = (t: Tile) => (t.placement === 'moment' ? (t.anchor === 'start' ? T0 + (t.len ? t.len / 3 : 0.2) : (t.len ? T0 - t.len / 3 + 1 / FPS : T0)) : T0 + 1.0);
for (const tile of [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES]) {
	cases.push({
		group: 'quick', name: `${tile.label}`, t: sampleT(tile), v1Loose: tile.id === 'glitch', // glitch noise steps on the clip's frame (v1: the beat's)
		project: () => { const b = baseV2(); const p = v2(Q.tileOps(b, activeSequence(b), tile, { time: T0, ...geom(tile) }), b); return SEED[tile.id] ? reseed(p, SEED[tile.id]) : p; },
		...(V2_ONLY_TILES.has(tile.id) ? {} : { edd: () => v1([placeOp(tile, { time: T0, ...geom(tile) })]) }),
	});
}
cases.push({ group: 'quick', name: 'Zoom (drawn)', t: T0 + 1, project: () => { const b = baseV2(); return v2(Q.zoomOps(b, activeSequence(b), T0, 2.5, REGION), b); }, edd: () => v1([{ op: 'add_zoom', at: T0, until: T0 + 2.5, to: REGION }]) });
for (const effect of ['spotlight', 'hl-box'] as const) {
	const tile = EFFECT_TILES.find((x) => x.id === effect)!;
	cases.push({ group: 'quick', name: `Zoom + ${tile.label}`, t: T0 + 1, project: () => { const b = baseV2(); return v2(Q.focusOps(b, activeSequence(b), effect, T0, REGION), b); }, edd: () => v1([{ op: 'add_zoom', at: T0, until: T0 + 3, to: Q.airy(REGION, effect === 'hl-box' ? 1.34 : 1.16), group: 'g1' }, { ...placeOp(tile, { time: T0, region: REGION }), group: 'g1' } as Op]) });
}
cases.push({ group: 'quick', name: 'Label', t: T0 + 1, project: () => { const b = baseV2(); return v2(Q.labelOps(b, activeSequence(b), T0, REGION, 'Run button'), b); } });
for (const m of Q.MOODS) cases.push({ group: 'quick', name: `Mood ${m}`, t: T0 + 0.5, project: () => { const b = baseV2(); return reseed(v2(Q.moodOps(b, activeSequence(b), m, T0, 1.2), b), 'b1'); }, edd: () => v1([{ op: 'add_mood', kind: m, at: T0, duration: 1.2 }]) });
const ctx = loadContext(DIR);
useEd.setState({ words: ctx.words, time: 0 });
for (const c of CAPTION_STYLES) {
	const w0 = ctx.words.find((w) => w.start > 6);
	const tS = w0 ? w0.start + 0.15 : 8;
	cases.push({ group: 'quick', name: `Captions ${c.label}`, t: tS, project: () => { const b = baseV2(); const ops = Q.captionOps(b, activeSequence(b), c.props, 'all'); if (typeof ops === 'string') throw new Error(ops); return v2(ops, b); } });
}

// standard video effects with values that must show
const TABLE = packLut(fitLut({ title: '', size: 2, at: (r, g, b) => [Math.min(1, r * 1.1 + 0.05), g * 0.95, b * 0.7 + 0.12] }));
const VIS: Record<string, Record<string, unknown>> = {
	brightness_contrast: { brightness: 45, contrast: 30 }, hue_saturation: { hue: 120, saturation: 180 }, lumetri: { exposure: 1, saturation: 160, look: 'Teal & Orange', vignette: -3 },
	tint: { black: '#001133', white: '#ffcc66' }, crop: { left: 20, top: 10 }, linear_wipe: { completion: 50 }, transform: { scale: 60, rotation: 15 }, posterize: { levels: 3 },
	basic_3d: { swivel: 35, tilt: 15 }, glow: { radius: 40, intensity: 150 }, drop_shadow: { distance: 60, color: '#ffffff', opacity: 100 }, gaussian_blur: { blurriness: 30 }, directional_blur: { length: 60 },
	rgb_split: { amount: 24 }, light_sweep: { every: 2.6 }, handheld: { amount: 120 }, heat_haze: { amount: 30 }, outline: { width: 30 }, lut: { table: TABLE },
	sharpen: { amount: 100 }, noise: { amount: 70 }, gradient: { blend: 40 }, color_matte_fill: { opacity: 60 }, color_key: { threshold: 90 }, vignette: { amount: 80 },
};
const scaled = () => { const b = baseV2(); return v2([{ op: 'set_param', id: activeSequence(b).videoTracks[0].clips[0].id, effect: 'motion', param: 'scale', value: 60 }], b); };
for (const e of EFFECTS.filter((x) => x.kind === 'video' && !x.fixed && !x.adjustment)) {
	if (e.type === 'drop_shadow' || e.type === 'outline') { cases.push({ group: 'effect', name: e.name, t: 3, differ: true, base: { key: 'scaled', make: scaled }, project: () => { const b = scaled(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: e.type, params: VIS[e.type] as never }], b); } }); continue; }
	if (e.type === 'steady') { // it needs to know how the camera shook
		const way = { v: 1, fps: 30, from: 0, path: Array.from({ length: 1800 }, (_, i) => [0.02 * Math.sin(i * 0.8), 0.015 * Math.sin(i * 0.55 + 1), 0.012 * Math.sin(i * 0.7), 0]) };
		cases.push({ group: 'effect', name: e.name, t: 3, differ: true, project: () => { const b = baseV2(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'steady', params: { file: `data:application/json,${encodeURIComponent(JSON.stringify(way))}` } }], b); } });
		continue;
	}
	if (e.type === 'pointer') { // it draws what was noted while recording
		const way = { v: 1, path: Array.from({ length: 200 }, (_, i) => [i * 0.25, 0.4 + (i % 8) * 0.02, 0.5, 0]), clicks: [[SRC + 2.9, 0.44, 0.5, 1, SRC + 3]], keys: [] };
		cases.push({ group: 'effect', name: e.name, t: 3, differ: true, project: () => { const b = baseV2(); b.items.find((i) => i.id === 'foot')!.pointer = `data:application/json,${encodeURIComponent(JSON.stringify(way))}`; return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'pointer', params: { size: 400 } }], b); } });
		continue;
	}
	if (e.type === 'track_matte_key') {
		cases.push({
			group: 'effect', name: e.name, t: 3, differ: true,
			project: () => {
				const b = baseV2();
				const cId = activeSequence(b).videoTracks[0].clips[0].id;
				return v2([
					{ op: 'add_clip', track: 'V2', at: 0, duration: LEN, name: 'Matte Circle', graphic: { layers: [{ id: 'mc', type: 'ellipse', name: 'Circle', x: 560, y: 140, w: 800, h: 800, fill: '#ffffff', radius: 0, opacity: 1 }] } },
					{ op: 'add_effect', ids: [cId], type: 'track_matte_key', params: { matte: 'V2', composite: 'Matte Alpha', reverse: false } },
				], b);
			},
		});
		continue;
	}
	if (e.type === 'time_remapping') {
		cases.push({ group: 'effect', name: e.name, t: 3, differ: true, project: () => { const b = baseV2(); const id = activeSequence(b).videoTracks[0].clips[0].id; return v2([{ op: 'add_effect', ids: [id], type: 'time_remapping', params: { speed: 250 } }], b); } });
		continue;
	}
	cases.push({ group: 'effect', name: e.name, t: 3, differ: true, project: () => { const b = baseV2(); const id = activeSequence(b).videoTracks[0].clips[0].id; return v2([{ op: 'add_effect', ids: [id], type: e.type, params: (VIS[e.type] ?? {}) as never }], b); } });
}
// Repeat Edge Pixels regression: Repeat Edge on must visibly differ from Repeat Edge off on a bright solid matte
const whiteBase = () => {
	const p = emptyProject('fx-white', W, H, FPS);
	p.items.push({ id: 'wh', name: 'White', kind: 'color', color: '#ffffff', binId: null, duration: LEN, width: W, height: H, fps: FPS, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 });
	return v2([{ op: 'place', itemId: 'wh', at: 0, duration: LEN, audio: null }], p);
};
cases.push({
	group: 'effect', name: 'Gaussian Blur (Repeat Edge vs off)', t: 3, differ: true,
	base: { key: 'blur-norep', make: () => { const b = whiteBase(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'gaussian_blur', params: { blurriness: 80, repeatEdge: false } }], b); } },
	project: () => { const b = whiteBase(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'gaussian_blur', params: { blurriness: 80, repeatEdge: true } }], b); },
});
cases.push({
	group: 'effect', name: 'Directional Blur (Repeat Edge vs off)', t: 3, differ: true,
	base: { key: 'dblur-norep', make: () => { const b = whiteBase(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'directional_blur', params: { length: 100, direction: 90, repeatEdge: false } }], b); } },
	project: () => { const b = whiteBase(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'directional_blur', params: { length: 100, direction: 90, repeatEdge: true } }], b); },
});
cases.push({
	group: 'effect', name: 'Crop (Edge Feather vs hard)', t: 3, differ: true,
	base: { key: 'crop-hard', make: () => { const b = baseV2(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'crop', params: { left: 25, top: 15, feather: 0 } }], b); } },
	project: () => { const b = baseV2(); return v2([{ op: 'add_effect', ids: [activeSequence(b).videoTracks[0].clips[0].id], type: 'crop', params: { left: 25, top: 15, feather: 80 } }], b); },
});
// Real Ultra Key green-screen regression: green background keyed cleanly over blue V1, preserving red/skin/white foreground
const greenScreenBase = () => {
	const p = emptyProject('fx-green', W, H, FPS);
	p.items.push({ id: 'bg', name: 'Blue BG', kind: 'color', color: '#1d4ed8', binId: null, duration: LEN, width: W, height: H, fps: FPS, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0 });
	return v2([
		{ op: 'place', itemId: 'bg', at: 0, duration: LEN, audio: null },
		{ op: 'add_clip', track: 'V2', at: 0, duration: LEN, name: 'GreenScreen', graphic: { layers: [
			{ id: 'gs', type: 'rect', name: 'Green', x: 0, y: 0, w: W, h: H, fill: '#00d020', radius: 0, opacity: 1 },
			{ id: 'fg1', type: 'rect', name: 'Skin', x: 660, y: 240, w: 600, h: 600, fill: '#f2c6a0', radius: 0, opacity: 1 },
			{ id: 'fg2', type: 'rect', name: 'White', x: 810, y: 390, w: 300, h: 300, fill: '#ffffff', radius: 0, opacity: 1 },
		] } },
	], p);
};
cases.push({
	group: 'effect', name: 'Ultra Key (Green Screen + Spill)', t: 3, differ: true,
	base: { key: 'greenscreen-raw', make: greenScreenBase },
	project: () => { const b = greenScreenBase(); const gsClip = activeSequence(b).videoTracks[1].clips[0]; return v2([{ op: 'add_effect', ids: [gsClip.id], type: 'color_key', params: { keyColor: 'Green', threshold: 50, pedestal: 10, softness: 20, spill: 80 } }], b); },
});
cases.push({
	group: 'effect', name: 'Track Matte Key (Luma + Reverse)', t: 3, differ: true,
	project: () => {
		const b = baseV2();
		const cId = activeSequence(b).videoTracks[0].clips[0].id;
		return v2([
			{ op: 'add_clip', track: 'V2', at: 0, duration: LEN, name: 'Luma Bar', graphic: { layers: [{ id: 'lb', type: 'rect', name: 'Bar', x: 400, y: 200, w: 1120, h: 680, fill: '#ffffff', radius: 0, opacity: 1 }] } },
			{ op: 'add_effect', ids: [cId], type: 'track_matte_key', params: { matte: 'V2', composite: 'Matte Luma', reverse: true } },
		], b);
	},
});
cases.push({
	group: 'effect', name: 'Mask (Inverted + Feather + Expansion + Keyframed)', t: 3, differ: true,
	project: () => {
		const b = baseV2();
		const cId = activeSequence(b).videoTracks[0].clips[0].id;
		return v2([
			{ op: 'add_effect', ids: [cId], type: 'mask', params: { shape: 'Rectangle', feather: 40, expansion: 30, opacity: 80, inverted: true } },
			{ op: 'set_keyframes', id: cId, effect: 'mask', param: 'rect', keyframes: [{ t: 0, v: [0.1, 0.1, 0.3, 0.3] }, { t: 6, v: [0.5, 0.4, 0.35, 0.35] }] },
		], b);
	},
});
cases.push({
	group: 'fixed', name: 'Speed: Reverse playback', t: 3, differ: true,
	project: () => { const b = baseV2(); return v2([{ op: 'set_clip', id: activeSequence(b).videoTracks[0].clips[0].id, reverse: true }], b); },
});
cases.push({
	group: 'fixed', name: 'Speed: Frame Blending slow-mo', t: 3.0333, differ: true,
	base: { key: 'slow-sample', make: () => { const b = baseV2(); const c = activeSequence(b).videoTracks[0].clips[0]; c.srcIn = 3.7; return v2([{ op: 'set_clip', id: c.id, speed: 0.5, timeInterp: 'frame_sampling' }], b); } },
	project: () => { const b = baseV2(); const c = activeSequence(b).videoTracks[0].clips[0]; c.srcIn = 3.7; return v2([{ op: 'set_clip', id: c.id, speed: 0.5, timeInterp: 'frame_blending' }], b); },
});
// adjustment-layer effects on an adjustment layer
cases.push({ group: 'effect', name: 'Lumetri on adjustment layer', t: 3, differ: true, project: () => { const b = baseV2(); const s = activeSequence(b); return v2([{ op: 'add_item', item: { id: 'adj', name: 'Adjustment Layer', kind: 'adjustment' } }, { op: 'add_clip', track: s.videoTracks[1].id, at: 0, duration: 6, itemId: 'adj', effects: [{ type: 'lumetri', params: { saturation: 0, contrast: 40 } }] }], b); } });
// fixed effects and keyframes
const fixed: [string, (id: string) => SeqOp[]][] = [
	['Motion: position + scale', (id) => [{ op: 'set_param', id, effect: 'motion', param: 'position', value: [700, 400] }, { op: 'set_param', id, effect: 'motion', param: 'scale', value: 60 }]],
	['Motion: rotation', (id) => [{ op: 'set_param', id, effect: 'motion', param: 'rotation', value: 20 }]],
	['Opacity 40%', (id) => [{ op: 'set_param', id, effect: 'opacity', param: 'opacity', value: 40 }]],
	['Blend: difference (on V2 over V1)', (id) => [{ op: 'set_param', id, effect: 'opacity', param: 'blend', value: 'difference' }]],
	['Keyframes: scale 100→200', (id) => [{ op: 'set_keyframes', id, effect: 'motion', param: 'scale', keyframes: [{ t: 0, v: 100 }, { t: 6, v: 200 }] }]],
];
for (const [name, ops] of fixed) {
	cases.push({ group: 'fixed', name, t: 3, differ: true, project: () => {
		const b = baseV2();
		const s = activeSequence(b);
		if (name.startsWith('Blend')) { const r = v2([{ op: 'place', itemId: 'foot', at: 0, srcIn: SRC + 60, srcOut: SRC + 66, audio: null, video: s.videoTracks[1].id }], b); const c = activeSequence(r).videoTracks[1].clips[0]; c.fit = 'fill'; return v2(ops(c.id), r); }
		return v2(ops(s.videoTracks[0].clips[0].id), b);
	} });
}
// video transitions across a cut at LEN/2, sampled a third of the way in, compared to the same frame of a hard cut
for (const tr of TRANSITIONS.filter((x) => x.kind === 'video')) {
	cases.push({ group: 'transition', name: tr.name, t: LEN / 2 - 0.15, differ: true, base: { key: 'cut', make: () => baseV2(true) }, project: () => { const b = baseV2(true); const s = activeSequence(b); return v2([{ op: 'set_transition', id: s.videoTracks[0].clips[1].id, side: 'in', type: tr.type, duration: 1 }], b); } });
}
// zero-handle cut transition: incoming clip starts at srcIn=0 (insufficient head handle); must dissolve smoothly via repeated frame without error/black
cases.push({
	group: 'transition', name: 'Cross Dissolve (zero head handle)', t: LEN / 2 - 0.2, differ: true,
	base: { key: 'cut-zero', make: () => { const b = baseV2(true); activeSequence(b).videoTracks[0].clips[1].srcIn = 0; return b; } },
	project: () => { const b = baseV2(true); const s = activeSequence(b); s.videoTracks[0].clips[1].srcIn = 0; return v2([{ op: 'set_transition', id: s.videoTracks[0].clips[1].id, side: 'in', type: 'cross_dissolve', duration: 1, align: 'center' }], b); },
});

// the same transitions single-sided: on the first clip's head and the last clip's tail (nothing on the other side)
for (const tr of TRANSITIONS.filter((x) => x.kind === 'video')) {
	cases.push({ group: 'trans-head', name: tr.name, t: 0.4, differ: true, project: () => { const b = baseV2(); return v2([{ op: 'set_transition', id: activeSequence(b).videoTracks[0].clips[0].id, side: 'in', type: tr.type, duration: 1 }], b); } });
	cases.push({ group: 'trans-tail', name: tr.name, t: LEN - 0.4, differ: true, project: () => { const b = baseV2(); return v2([{ op: 'set_transition', id: activeSequence(b).videoTracks[0].clips[0].id, side: 'out', type: tr.type, duration: 1 }], b); } });
}

// ------------------------------------------------------------------ track placement of quick effects (no rendering)
// v1's layering: footage and stage overlays (highlights, spotlight, arrows) move with a zoom; screen overlays (titles,
// captions) never do. In tracks: stage clips below the zoom adjustment clip, screen clips above it.
const placementFails: string[] = [];
{
	type C = Project['sequences'][number]['videoTracks'][number]['clips'][number];
	const tile = (id: string) => [...ADD_TILES, ...EFFECT_TILES].find((x) => x.id === id)!;
	const idx = (p: Project, pred: (c: C) => boolean) => activeSequence(p).videoTracks.findIndex((t) => t.clips.some(pred));
	const all = (p: Project, pred: (c: C) => boolean) => activeSequence(p).videoTracks.map((t, i) => (t.clips.some(pred) ? i : -1)).filter((i) => i >= 0);
	const isZoom = (c: C) => c.effects.some((e) => e.type === 'zoom');
	const comp = (name: string) => (c: C) => c.component?.component === name;
	const check = (name: string, ok: boolean, detail: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} placement  ${name.padEnd(34)} ${detail}`); if (!ok) placementFails.push(`placement ${name}: ${detail}`); };
	const add = (p: Project, ops: (p: Project) => SeqOp[]) => v2(ops(p), p);
	const title = (p: Project) => Q.tileOps(p, activeSequence(p), tile('title'), { time: T0 - 1, point: POINT });
	const spot = (p: Project) => Q.tileOps(p, activeSequence(p), tile('spotlight'), { time: T0, region: REGION });
	const zoom = (p: Project) => Q.zoomOps(p, activeSequence(p), T0, 2.5, REGION);
	{ const p = add(add(baseV2(), title), zoom); const z = idx(p, isZoom), t = idx(p, comp('Title')); check('zoom under an existing title', z > 0 && z < t, `zoom V${z + 1}, title V${t + 1}`); }
	{ const p = add(add(add(baseV2(), title), spot), zoom); const z = idx(p, isZoom), t = idx(p, comp('Title')), s = idx(p, comp('Spotlight')); check('zoom between spotlight and title', s > 0 && s < z && z < t, `spotlight V${s + 1}, zoom V${z + 1}, title V${t + 1}`); }
	{ const p = add(add(baseV2(), title), (q) => Q.focusOps(q, activeSequence(q), 'spotlight', T0, REGION)); const z = idx(p, isZoom), t = idx(p, comp('Title')), s = idx(p, comp('Spotlight')); check('zoom + spotlight with a title', s > 0 && s < z && z < t, `spotlight V${s + 1}, zoom V${z + 1}, title V${t + 1}`); }
	{ const p = add(add(baseV2(), zoom), spot); const z = idx(p, isZoom), s = idx(p, comp('Spotlight')); check('spotlight added after a zoom', s > 0 && s < z, `spotlight V${s + 1}, zoom V${z + 1}`); }
	{ const p = add(add(add(baseV2(), zoom), spot), spot); const z = idx(p, isZoom), ss = all(p, comp('Spotlight')); check('two spotlights under one zoom', ss.length === 2 && ss.every((i) => i > 0 && i < z), `spotlights V${ss.map((i) => i + 1).join(', V')}, zoom V${z + 1}`); }
	{ const b = v2([{ op: 'add_track', kind: 'video' }], baseV2()); activeSequence(b).videoTracks[1].hidden = true; const p = add(b, title); const t = idx(p, comp('Title')); check('never onto a hidden track', t > 1, `title V${t + 1} (V2 hidden)`); }
	{ const p = add(add(baseV2(), zoom), (q) => Q.zoomOps(q, activeSequence(q), T0 + 4, 2, REGION)); const zs = all(p, isZoom); check('later zoom reuses the zoom track', zs.length === 1, `zoom tracks V${zs.map((i) => i + 1).join(', V')}`); }
}
{
	const titleTile = ADD_TILES.find((x) => x.id === 'title')!;
	cases.push({ group: 'quick', name: 'Zoom under a title', t: T0 + 1, project: () => { const b = baseV2(); const t = v2(Q.tileOps(b, activeSequence(b), titleTile, { time: T0 - 1, point: POINT }), b); return v2(Q.zoomOps(t, activeSequence(t), T0, 2.5, REGION), t); }, edd: () => v1([placeOp(titleTile, { time: T0 - 1, point: POINT }), { op: 'add_zoom', at: T0, until: T0 + 2.5, to: REGION }]) });
}

// ------------------------------------------------------------------ Task H: creator solo tiles, combo renders & sound-timing checks
{
	const sfxCatalog = JSON.parse(readFileSync('D:/ChumpsLabStudio/library/sfx/catalog.json', 'utf8')) as CatalogSfxItem[];
	const localSfxResolver: SfxResolver = (role, key) => {
		const hit = pickCatalogSfx(sfxCatalog, role, key);
		return hit ? { path: `media/sfx/${path.basename(hit.file)}`, duration: hit.duration, name: path.basename(hit.file), role: hit.role } : null;
	};

	// 1) All 14 new solo components (sampled mid-animation / settled)
	const soloTimes: Record<string, number> = {
		'slide-title': T0 + 0.15,
		'tilted-label': T0 + 0.5,
		'typewriter-title': T0 + 0.4,
		stamp: T0 + 0.45,
		'strike-replace': T0 + 1.0,
		'counter-roll': T0 + 0.6,
		'toast-card': T0 + 0.7,
		'diagram-flow': T0 + 1.15,
		'doc-highlight': T0 + 0.95,
		'progress-bar': T0 + 0.8,
		'chapter-card': T0 + 0.5,
		'cursor-glide': T0 + 0.65,
		'bracket-callout': T0 + 0.7,
		'before-after': T0 + 0.4,
	};
	for (const id of Object.keys(soloTimes)) {
		const tile = [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES].find((x) => x.id === id)!;
		cases.push({
			group: 'creator', name: tile.label, t: soloTimes[id], differ: true,
			project: () => { const b = baseV2(); return v2(Q.tileOps(b, activeSequence(b), tile, { time: T0, ...geom(tile) }), b); },
		});
	}

	// 2) Combo renders at exact multi-part moments (including mid-typing vs post-push, click vs toast)
	const comboSamples: { id: string; label: string; t: number }[] = [
		{ id: 'zoom-whoosh', label: 'Zoom + Whoosh', t: T0 + 1.0 },
		{ id: 'zoom-spot-sfx', label: 'Zoom + Spotlight + SFX', t: T0 + 1.0 },
		{ id: 'zoom-hl-sfx', label: 'Zoom + Highlight + SFX', t: T0 + 1.0 },
		{ id: 'zoom-3d-tilt', label: '3D Perspective Zoom', t: T0 + 1.0 },
		{ id: 'section-slide-sfx', label: 'Slide Title + Whoosh (mid-slide)', t: T0 + 0.15 },
		{ id: 'tilted-label-pop', label: 'Tilted Label + Pop', t: T0 + 0.5 },
		{ id: 'title-slam', label: 'Title Slam + Thud', t: T0 + 0.4 },
		{ id: 'type-then-push', label: 'Typewriter → Push (mid-typing)', t: T0 + 0.4 },
		{ id: 'type-then-push', label: 'Typewriter → Push (pushed in)', t: T0 + 1.25 },
		{ id: 'terminal-type-run', label: 'Terminal Type & Chime', t: T0 + 1.3 },
		{ id: 'cursor-click-toast', label: 'Cursor → Click → Toast (click)', t: T0 + 0.65 },
		{ id: 'cursor-click-toast', label: 'Cursor → Click → Toast (toast)', t: T0 + 1.0 },
		{ id: 'stamp-verdict', label: 'Verdict Stamp + Slam', t: T0 + 0.45 },
		{ id: 'strike-replace-sfx', label: 'Strike Old → New', t: T0 + 1.0 },
		{ id: 'evidence-callout', label: 'Evidence Card + Sweep', t: T0 + 1.0 },
		{ id: 'bracket-annotate', label: 'Bracket + Knock', t: T0 + 0.7 },
		{ id: 'diagram-build', label: 'Diagram Flow + Chime', t: T0 + 1.15 },
		{ id: 'counter-roll-chime', label: 'Counter Roll + Chime', t: T0 + 0.65 },
		{ id: 'chapter-riser', label: 'Chapter + Riser Hit', t: T0 + 0.5 },
		{ id: 'before-after-wipe', label: 'Before / After + Swish', t: T0 + 0.4 },
		{ id: 'progress-milestone', label: 'Progress Bar + Chime', t: T0 + 0.8 },
	];
	for (const cs of comboSamples) {
		const combo = COMBOS.find((x) => x.id === cs.id)!;
		const g: Q.Geometry = combo.placement === 'region' ? { time: T0, region: REGION } : combo.placement === 'point' ? { time: T0, point: POINT } : { time: T0 };
		cases.push({
			group: 'combo', name: cs.label, t: cs.t, differ: true,
			project: () => { const b = baseV2(); return v2(compileComboOps(b, activeSequence(b), combo, g, localSfxResolver).ops, b); },
		});
	}

	// 3) Placement, grouping & 1-frame sound-timing verification across all 21 combos
	const titleTile = ADD_TILES.find((x) => x.id === 'title')!;
	for (const combo of COMBOS) {
		const b0 = baseV2();
		const b1 = v2(Q.tileOps(b0, activeSequence(b0), titleTile, { time: T0 - 0.5, point: POINT }), b0);
		const seq0 = activeSequence(b1);
		const g: Q.Geometry = combo.placement === 'region' ? { time: T0, region: REGION } : combo.placement === 'point' ? { time: T0, point: POINT } : { time: T0 };
		const compiled = compileComboOps(b1, seq0, combo, g, localSfxResolver);
		const res = applySeqOps(b1, compiled.ops);
		const allOk = res.notes.every((n) => n.ok);
		const seq1 = activeSequence(res.project);
		const groupVid = seq1.videoTracks.flatMap((t, ti) => t.clips.filter((c) => c.groupId === compiled.groupId).map((c) => ({ ti, c })));
		const groupAud = seq1.audioTracks.flatMap((t, ti) => t.clips.filter((c) => c.groupId === compiled.groupId).map((c) => ({ ti, c })));
		const zoomEntries = groupVid.filter((x) => x.c.effects.some((e) => e.type === 'zoom'));
		const titleEntry = seq1.videoTracks.flatMap((t, ti) => t.clips.filter((c) => c.component?.component === 'Title').map((c) => ({ ti, c })))[0];
		const stageBad = zoomEntries.length
			? groupVid.filter((x) => x.c.component?.space === 'stage' && x.ti >= zoomEntries[0].ti)
			: [];
		const screenBad = zoomEntries.length
			? groupVid.filter((x) => (x.c.component && x.c.component.space !== 'stage') && x.ti <= zoomEntries[0].ti)
			: [];
		const existingTitleBad = zoomEntries.length && titleEntry ? titleEntry.ti <= zoomEntries[0].ti : false;
		const sfxTrackBad = groupAud.some((x) => x.ti < 1 || x.c.meta?.audioType !== 'sfx');
		const sfxVolBad = groupAud.some((x) => {
			const v = x.c.effects.find((e) => e.type === 'volume');
			return !v || Number(v.params.level ?? 0) >= 0;
		});
		const maxTimingErr = compiled.cues.reduce((mx, cue, i) => {
			const a = groupAud[i]?.c;
			return a ? Math.max(mx, Math.abs(a.start - cue.at)) : 99;
		}, 0);
		const ok = allOk
			&& groupAud.length === compiled.cues.length
			&& groupVid.length + groupAud.length >= 1
			&& stageBad.length === 0
			&& screenBad.length === 0
			&& !existingTitleBad
			&& !sfxTrackBad
			&& !sfxVolBad
			&& maxTimingErr <= 1 / seq1.fps + 1e-4;
		const detail = `v=${groupVid.length} a=${groupAud.length}/${compiled.cues.length} err=${(maxTimingErr * 1000).toFixed(1)}ms` +
			(existingTitleBad ? ' titleUnderZoom!' : '') + (sfxTrackBad ? ' sfxTrackBad!' : '') + (sfxVolBad ? ' sfxVolBad!' : '');
		console.log(`${ok ? 'ok  ' : 'FAIL'} placement  ${`combo:${combo.id}`.padEnd(34)} ${detail}`);
		if (!ok) placementFails.push(`combo ${combo.id}: ${detail}`);
	}
}

// ------------------------------------------------------------------ render + compare
const psnr = (a: string, b: string) => { const r = spawnSync(ffmpegPath(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }); const m = /average:([\d.]+|inf)/.exec(r.stderr ?? ''); return m ? (m[1] === 'inf' ? 99 : Number(m[1])) : 0; };
const { serveUrl } = await getBundle(true);
const media = await startMediaServer(DIR);
const glMode = isForceCpu() ? 'swangle' : 'angle';
const browserExecutable = findRemotionBrowser();
const browser = await openBrowser('chrome', { ...(browserExecutable ? { browserExecutable } : {}), chromiumOptions: { gl: glMode } });
const SCALE = Number(process.env.CLS_STILL_SCALE ?? 0.5);
const still = async (id: string, props: Record<string, unknown>, frame: number, out: string) => {
	const comp = await selectComposition({ serveUrl, id, inputProps: props, puppeteerInstance: browser, logLevel: 'error' });
	await renderStill({ composition: comp, serveUrl, frame, output: out, inputProps: props, scale: SCALE, puppeteerInstance: browser, logLevel: 'error' });
};
const baseCache = new Map<string, string>();
const rows: { c: Case; vsBase: number; vsV1?: number; problem?: string; file: string }[] = [];
let k = 0;
for (const c of cases) {
	if (FILTER && !FILTER.test(`${c.group} ${c.name}`)) continue;
	k++;
	const slug = `${String(k).padStart(3, '0')}-${c.group}-${c.name.replace(/[^\w]+/g, '_')}`;
	const frame = Math.round(c.t * FPS);
	try {
		const bkey = `${c.base?.key ?? 'one'}-${frame}`;
		if (!baseCache.has(bkey)) { const f = path.join(OUT, `_base-${bkey}.png`); await still('SequenceVideo', { project: (c.base?.make ?? baseV2)(), assetBase: media.url, noAudio: true }, frame, f); baseCache.set(bkey, f); }
		const fv2 = path.join(OUT, `${slug}-v2.png`);
		await still('SequenceVideo', { project: c.project(), assetBase: media.url, noAudio: true }, frame, fv2);
		if (FAST) {
			const p = c.project(), [f] = await FAST.fastStills(DIR, p, p.activeSequence, [frame], SCALE), n = FAST.near(f.nv12, FAST.pngNv12(fv2, f), f);
			if ((n.worst < 22 || n.db < 34)) FAST.savePng(f, path.join(OUT, `${slug}-fast.png`));
			console.log(`${(n.worst < 22 || n.db < 34) ? 'DIFF' : 'same'} ${c.group.padEnd(10)} ${c.name.padEnd(34)} ${n.db.toFixed(1).padStart(5)} dB, worst block ${n.worst.toFixed(1).padStart(5)} at ${n.at.join(',')}${f.under ? ', under' : ''}`);
			continue;
		}
		const vsBase = psnr(fv2, baseCache.get(bkey)!);
		let vsV1: number | undefined;
		if (c.edd) { const fv1 = path.join(OUT, `${slug}-v1.png`); await still('EddBeat', { edd: c.edd(), assetBase: media.url, beatIndex: 0 }, frame, fv1); vsV1 = psnr(fv2, fv1); }
		const problem = vsBase > 42 ? 'NO VISIBLE EFFECT' : vsV1 !== undefined && !c.v1Loose && vsV1 < 26 ? 'DIFFERS FROM OLD EDITOR' : undefined;
		rows.push({ c, vsBase, vsV1, problem, file: fv2 });
		console.log(`${problem ? 'FAIL' : 'ok  '} ${c.group.padEnd(10)} ${c.name.padEnd(34)} vs base ${vsBase.toFixed(1).padStart(5)}${vsV1 !== undefined ? `  vs v1 ${vsV1.toFixed(1).padStart(5)}` : ''}${problem ? `  ${problem}` : ''}`);
	} catch (e) {
		rows.push({ c, vsBase: 0, problem: `ERROR ${(e as Error).message.slice(0, 120)}`, file: '' });
		console.log(`FAIL ${c.group.padEnd(10)} ${c.name.padEnd(34)} ERROR ${(e as Error).message.slice(0, 160)}`);
	}
}
await browser.close({ silent: true });
await media.close();
const bad = rows.filter((r) => r.problem);
console.log(`\n${rows.length - bad.length}/${rows.length} pass`);
for (const r of bad) console.log(`  ${r.c.group} ${r.c.name}: ${r.problem}`);
for (const f of placementFails) console.log(`  ${f}`);
process.exit(bad.length > 0 || placementFails.length > 0 ? 1 : 0);
