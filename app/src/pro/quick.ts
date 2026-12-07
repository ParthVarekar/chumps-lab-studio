/**
 * Quick Effects: the old editor's one-click effects, brought to the track model. Same tiles, same idea, "do it where
 * you point":
 *   region  draw a box on the Program Monitor (or drop the tile: it lands as a default-sized box under the pointer)
 *   vector  drag from tail to tip (arrows)
 *   point   click (or drop) where it goes
 *   moment  one click, centred on the playhead (flash, dip, iris, glitch, shake, moods, punch-in)
 * Zoom, Zoom + Spotlight / Highlight (created together, grouped) and Label work the same way as before.
 *
 * Track placement keeps v1's two layers apart: "stage" effects (highlights, spotlight, blur, arrows, labels) go on a
 * track below the zoom adjustment layer so they follow the camera; "screen" effects (titles, transitions, captions)
 * go above everything.
 */
import { cameraViewAt } from '@cls/engine/src/seq/render';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import { LAYER_DEFAULTS } from '../../shared/ops';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../ui/tiles';
import { useEd } from './store';

export type Region = { x: number; y: number; w: number; h: number };
export type QuickPick = { kind: 'tile'; tile: Tile } | { kind: 'zoom' } | { kind: 'focus'; effect: 'spotlight' | 'hl-box' } | { kind: 'label' };

export const MOODS = ['shock', 'anger', 'sad', 'happy', 'confusion'] as const;
export const ZOOM_TILES: { id: string; label: string; hint: string; pick: QuickPick }[] = [
	{ id: 'zoom', label: 'Zoom', hint: 'Drag the region to zoom into', pick: { kind: 'zoom' } },
	{ id: 'focus-spot', label: 'Zoom + spotlight', hint: 'One box: zoom in, dim the rest (grouped)', pick: { kind: 'focus', effect: 'spotlight' } },
	{ id: 'focus-hl', label: 'Zoom + highlight', hint: 'One box: zoom in and outline it (grouped)', pick: { kind: 'focus', effect: 'hl-box' } },
	{ id: 'label', label: 'Label', hint: 'Drag around a UI element, then type the text', pick: { kind: 'label' } },
];
export { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES };
export type { Tile };

const r2 = (n: number) => Math.round(n * 100) / 100;
const ASPECT = 16 / 9;
const overlaps = (c: { start: number; duration: number }, a: number, b: number) => c.start < b - 1e-3 && c.start + c.duration > a + 1e-3;

function isZoomTrack(p: Project, seq: Sequence, i: number) {
	return seq.videoTracks[i].clips.some((c) => c.effects.some((e) => e.type === 'zoom' || e.type === 'mood') && p.items.find((it) => it.id === c.itemId)?.kind === 'adjustment');
}

type Clip = Sequence['videoTracks'][number]['clips'][number];
const isAdjClip = (p: Project, c: Clip) => p.items.find((it) => it.id === c.itemId)?.kind === 'adjustment';
/** Titles, captions, stickers, graphics: drawn on the screen, never moved by a zoom (v1's "screen" space). */
const isScreenClip = (c: Clip) => (c.component ? c.component.space !== 'stage' : !!c.graphic);
type Placement = { ops: SeqOp[]; track: string; index: number };

/** The id seqops gives the next new video track (`V<n>`, bumped while taken). */
function nextTrackId(seq: Sequence) {
	const taken = new Set([...seq.videoTracks, ...seq.audioTracks].map((t) => t.id));
	let n = seq.videoTracks.length + 1;
	while (taken.has(`V${n}`)) n++;
	return `V${n}`;
}
/** A new video track at `index` (0 = V1), or on top. */
function addTrackAt(seq: Sequence, index: number): Placement {
	const top = index >= seq.videoTracks.length;
	return { ops: [top ? { op: 'add_track', kind: 'video' } : { op: 'add_track', kind: 'video', index }], track: nextTrackId(seq), index: top ? seq.videoTracks.length : index };
}

/** A free, visible, unlocked video track for [at, at+len): `stage` = below the first zoom adjustment track and below the
 *  screen overlays there (follows the camera; a track is inserted there when none is free); otherwise above every clip
 *  overlapping that stretch. */
export function pickTrack(p: Project, seq: Sequence, at: number, len: number, space: 'stage' | 'screen'): Placement {
	const tracks = seq.videoTracks;
	const free = (i: number) => !tracks[i].locked && !tracks[i].hidden && !tracks[i].clips.some((c) => overlaps(c, at, at + len));
	if (space === 'stage') {
		// below the zoom track, and below any screen overlay it overlaps, so a later zoom fits between the two
		const z = tracks.findIndex((_, i) => i > 0 && isZoomTrack(p, seq, i));
		let limit = z > 0 ? z : tracks.length;
		tracks.forEach((t, i) => { if (i > 0 && !t.hidden && t.clips.some((c) => c.enabled && overlaps(c, at, at + len) && isScreenClip(c))) limit = Math.min(limit, i); });
		for (let i = 1; i < limit; i++) if (free(i)) return { ops: [], track: tracks[i].id, index: i };
		return addTrackAt(seq, limit);
	}
	let top = 0;
	tracks.forEach((t, i) => { if (t.clips.some((c) => overlaps(c, at, at + len))) top = i; });
	for (let i = top + 1; i < tracks.length; i++) if (free(i)) return { ops: [], track: tracks[i].id, index: i };
	return addTrackAt(seq, tracks.length);
}

/** Where a camera move goes for [at, at+len): above the footage and every stage overlay it overlaps (they follow the
 *  camera), below every screen overlay it overlaps (v1 never zoomed titles or captions), and at `minIndex` or higher.
 *  A free zoom track in that band first, then any free track there, else a new track inserted at the band's top. */
export function zoomTrack(p: Project, seq: Sequence, at: number, len: number, minIndex = 1): Placement {
	const tracks = seq.videoTracks;
	const free = (i: number) => !tracks[i].locked && !tracks[i].hidden && !tracks[i].clips.some((c) => overlaps(c, at, at + len));
	let lo = Math.max(1, minIndex), hi = tracks.length;
	tracks.forEach((t, i) => {
		if (i === 0 || t.hidden) return;
		for (const c of t.clips) {
			if (!c.enabled || !overlaps(c, at, at + len) || isAdjClip(p, c)) continue;
			if (isScreenClip(c)) hi = Math.min(hi, i);
			else lo = Math.max(lo, i + 1);
		}
	});
	if (lo < hi) {
		for (let i = lo; i < hi; i++) if (free(i) && isZoomTrack(p, seq, i)) return { ops: [], track: tracks[i].id, index: i };
		for (let i = lo; i < hi; i++) if (free(i)) return { ops: [], track: tracks[i].id, index: i };
	}
	return addTrackAt(seq, lo < hi ? hi : lo);
}

/** The project's adjustment-layer item (created in the same batch when missing). */
function adjustmentItem(p: Project, seq: Sequence): { ops: SeqOp[]; id: string } {
	const have = p.items.find((i) => i.kind === 'adjustment');
	if (have) return { ops: [], id: have.id };
	let n = p.items.length + 1;
	while (p.items.some((i) => i.id === `adj${n}`)) n++;
	return { ops: [{ op: 'add_item', item: { id: `adj${n}`, name: 'Adjustment Layer', kind: 'adjustment', width: seq.width, height: seq.height, fps: seq.fps, hasVideo: true, binId: null } }], id: `adj${n}` };
}

/** A v1 component as v2 clip content, with that component's own entrance and exit. */
function componentContent(component: string, props: Record<string, unknown>, box: Region & { rotation?: number }, space: 'stage' | 'screen') {
	const d = LAYER_DEFAULTS[component] ?? LAYER_DEFAULTS.Title;
	const exitPreset = String(d.exitPreset ?? 'fade');
	return {
		component, props: { ...d.props, ...props }, box: { x: r2(box.x), y: r2(box.y), w: r2(box.w), h: r2(box.h), rotation: r2(box.rotation ?? 0) }, space,
		enter: { preset: d.enter.preset, direction: d.enter.direction ?? 'center', durationFrames: d.enter.durationFrames },
		exit: { preset: exitPreset, durationFrames: exitPreset === 'cut' ? 0 : 5 },
	} as Record<string, unknown>;
}

export interface Geometry { time: number; region?: Region; point?: { x: number; y: number }; vector?: { x0: number; y0: number; x1: number; y1: number } }

/** The ops for one tile at the given geometry (times in sequence seconds; geometry in % of the frame, stage-space already converted). */
export function tileOps(p: Project, seq: Sequence, t: Tile, g: Geometry): SeqOp[] {
	const len = t.len ?? LAYER_DEFAULTS[t.component ?? '']?.len ?? 3;
	// v1's punch: 6-frame push in, 0.37 s hold, 10-frame pull out (its add_zoom ran the pull-out past `until`)
	if (t.special === 'zoom-punch') return zoomOps(p, seq, Math.max(0, g.time - 0.12), 6 / seq.fps + 0.37 + 10 / seq.fps, { x: 11, y: 11, w: 78, h: 78 }, 'Zoom punch', 6, 10);
	if (t.special === 'shake') return moodOps(p, seq, 'shake', Math.max(0, g.time - 0.1), 0.5);
	const space = t.space ?? (LAYER_DEFAULTS[t.component!]?.space as 'stage' | 'screen' | undefined) ?? 'screen';
	let at = g.time;
	let box: Region & { rotation?: number };
	if (t.placement === 'moment') { at = Math.max(0, g.time - len / 2); box = LAYER_DEFAULTS[t.component!]?.box ?? { x: 0, y: 0, w: 100, h: 100 }; }
	else if (t.placement === 'vector') {
		const v = g.vector ?? { x0: (g.point?.x ?? 40) - 8, y0: g.point?.y ?? 50, x1: (g.point?.x ?? 40) + 8, y1: g.point?.y ?? 50 };
		const dx = (v.x1 - v.x0) * ASPECT, dy = v.y1 - v.y0;
		const w = Math.max(6, Math.hypot(dx, dy)) / ASPECT, h = 9;
		box = { x: (v.x0 + v.x1) / 2 - w / 2, y: (v.y0 + v.y1) / 2 - h / 2, w, h, rotation: (Math.atan2(dy, dx) * 180) / Math.PI };
	} else if (t.placement === 'region' && g.region) box = g.region;
	else {
		const size = t.size ?? { w: 20, h: 12 };
		const pt = g.point ?? { x: 50, y: 50 };
		box = { x: Math.min(100 - size.w, Math.max(0, pt.x - size.w / 2)), y: Math.min(100 - size.h, Math.max(0, pt.y - size.h / 2)), ...size };
	}
	const tr = pickTrack(p, seq, at, len, space);
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: t.label, component: componentContent(t.component!, t.props ?? {}, box, space), why: `${t.label} (quick effect)` }];
}

export function zoomOps(p: Project, seq: Sequence, at: number, len: number, to: Region, name = 'Zoom', inFrames = 6, outFrames = 10, group?: string, minIndex?: number): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = zoomTrack(p, seq, at, len, minIndex);
	return [...adj.ops, ...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name, itemId: adj.id, group, effects: [{ type: 'zoom', params: { to: [to.x / 100, to.y / 100, to.w / 100, to.h / 100], inFrames, outFrames } }], why: `${name} (quick effect)` }];
}

export function moodOps(p: Project, seq: Sequence, kind: string, at: number, len = 1.2): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = pickTrack(p, seq, at, len, 'screen');
	return [...adj.ops, ...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: `Mood · ${kind}`, itemId: adj.id, effects: [{ type: 'mood', params: { kind, intensity: 0.6 } }], why: `${kind} (quick effect)` }];
}

/** Zoom + a stage effect on the same box, grouped (they move, copy and delete together). The effect goes under the zoom so it follows it. */
export function focusOps(p: Project, seq: Sequence, effect: 'spotlight' | 'hl-box', at: number, region: Region): SeqOp[] {
	const tile = EFFECT_TILES.find((x) => x.id === effect)!;
	const len = 3;
	const g = `F${Date.now().toString(36)}`;
	const eff = pickTrack(p, seq, at, len, 'stage');
	const effOp: SeqOp = { op: 'add_clip', track: eff.track, at, duration: len, name: tile.label, group: g, component: componentContent(tile.component!, tile.props ?? {}, region, 'stage'), why: `focus: ${tile.label.toLowerCase()}` };
	const first = [...eff.ops, effOp];
	const dry = applySeqOps(p, first).project; // the zoom must sit above the effect it frames: plan it on the result
	const s2 = dry.sequences.find((q) => q.id === seq.id) ?? seq;
	const ei = s2.videoTracks.findIndex((t) => t.clips.some((c) => c.groupId === g));
	return [...first, ...zoomOps(dry, s2, at, len, region, `Zoom + ${tile.label.toLowerCase()}`, 6, 10, g, ei + 1)];
}

export function labelOps(p: Project, seq: Sequence, at: number, target: Region, text: string): SeqOp[] {
	const w = Math.max(14, Math.min(40, target.w + 4)), h = 6;
	const below = target.y + target.h + 2 + h < 98;
	const box = { x: Math.min(100 - w, Math.max(0, target.x + target.w / 2 - w / 2)), y: below ? target.y + target.h + 2 : Math.max(0, target.y - h - 2), w, h };
	const tr = pickTrack(p, seq, at, 2.6, 'stage');
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: 2.6, name: `Label · ${text}`, component: componentContent('UILabel', { text, target: { x: r2(target.x), y: r2(target.y), w: r2(target.w), h: r2(target.h) } }, box, 'stage'), why: 'label (quick effect)' }];
}

export function captionOps(p: Project, seq: Sequence, style: Record<string, unknown>, range: 'all' | 'here' | 'next10'): SeqOp[] | string {
	const { words, time } = useEd.getState();
	if (!words.length) return 'This project has no transcript to caption (the Text panel can transcribe later)';
	const total = Math.max(...seq.videoTracks.concat(seq.audioTracks).flatMap((t) => t.clips.map((c) => c.start + c.duration)), words[words.length - 1].end);
	const [a, b] = range === 'all' ? [0, total] : range === 'here' ? [time, total] : [time, Math.min(total, time + 10)];
	const ws = words.filter((w) => w.end > a && w.start < b).map((w) => ({ text: w.text, start: +w.start.toFixed(2), end: +w.end.toFixed(2) }));
	if (!ws.length) return 'No spoken words in that range';
	const at = Math.max(0, ws[0].start - 0.05), len = Math.max(0.5, ws[ws.length - 1].end + 0.3 - at);
	const tr = pickTrack(p, seq, at, len, 'screen');
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: 'Captions', component: componentContent('Captions', { ...style, words: ws }, LAYER_DEFAULTS.Captions.box, 'screen'), why: 'captions (quick effect)' }];
}

/** Stage-space boxes are drawn in the zoomed view: convert them to the unzoomed frame, like v1. */
export function toStage(p: Project, seq: Sequence, r: Region, t: number): Region {
	const v = cameraViewAt(seq, new Map(p.items.map((i) => [i.id, i])), t);
	return { x: r2(v.x + (r.x * v.w) / 100), y: r2(v.y + (r.y * v.h) / 100), w: r2((r.w * v.w) / 100), h: r2((r.h * v.h) / 100) };
}

/** Run a pick's ops at the playhead once the user has drawn (region in % of the visible frame). */
export async function finishPick(pick: QuickPick, raw: { x0: number; y0: number; x1: number; y1: number }) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	const t = st.time;
	const region: Region = { x: Math.min(raw.x0, raw.x1), y: Math.min(raw.y0, raw.y1), w: Math.abs(raw.x1 - raw.x0), h: Math.abs(raw.y1 - raw.y0) };
	const small = Math.hypot((raw.x1 - raw.x0) * ASPECT, raw.y1 - raw.y0) < 1.6;
	let ops: SeqOp[] | null = null;
	let note = 'Quick effect';
	if (pick.kind === 'tile') {
		const tile = pick.tile;
		const stage = (tile.space ?? LAYER_DEFAULTS[tile.component ?? '']?.space) === 'stage';
		const conv = (x: number, y: number) => (stage ? toStage(p, seq, { x, y, w: 0, h: 0 }, t) : { x, y, w: 0, h: 0 });
		if (tile.placement === 'vector') {
			if (small) { useEd.setState({ status: 'Drag from the tail to the tip of the arrow' }); return; }
			const a = conv(raw.x0, raw.y0), b = conv(raw.x1, raw.y1);
			ops = tileOps(p, seq, tile, { time: t, vector: { x0: a.x, y0: a.y, x1: b.x, y1: b.y } });
		} else if (small) {
			if (tile.placement !== 'point') { useEd.setState({ status: `Drag a box for ${tile.label}` }); return; }
			const pt = conv(raw.x0, raw.y0);
			ops = tileOps(p, seq, tile, { time: t, point: { x: pt.x, y: pt.y } });
		} else ops = tileOps(p, seq, tile, { time: t, region: stage ? toStage(p, seq, region, t) : region });
		note = tile.label;
	} else {
		if (region.w < 1.5 || region.h < 1.5) { useEd.setState({ status: 'Drag a box on the Program Monitor' }); return; }
		const r = toStage(p, seq, region, t);
		if (pick.kind === 'zoom') { ops = zoomOps(p, seq, t, 2.5, r); note = 'Zoom'; }
		else if (pick.kind === 'focus') { ops = focusOps(p, seq, pick.effect, t, r); note = pick.effect === 'spotlight' ? 'Zoom + spotlight' : 'Zoom + highlight'; }
		else if (pick.kind === 'label') { const text = prompt('Label text', 'Label'); if (!text) { useEd.setState({ quickPick: null }); return; } ops = labelOps(p, seq, t, r, text); note = 'Label'; }
	}
	useEd.setState({ quickPick: null });
	if (ops) { const notes = await st.run(ops, note); const id = notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop(); if (id) useEd.setState({ selection: [id] }); }
}

/** One click on a tile: moments and captions happen now; the rest arm a pick on the Program Monitor. */
export async function tileClick(tile: Tile) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	if (tile.placement === 'moment') { await st.run(tileOps(p, seq, tile, { time: st.time }), tile.label); return; }
	useEd.setState({ quickPick: { kind: 'tile', tile }, status: tile.placement === 'vector' ? `Drag on the Program Monitor from the tail to the tip (${tile.label})` : tile.placement === 'point' ? `Click on the Program Monitor where ${tile.label} goes (or drag a box)` : `Drag a box on the Program Monitor for ${tile.label}` });
}

/** A tile dropped on the Program Monitor (point in %) or the Timeline (time; default box). */
export async function dropTile(tile: Tile, at: number, point?: { x: number; y: number }) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	const stage = (tile.space ?? LAYER_DEFAULTS[tile.component ?? '']?.space) === 'stage';
	const pt = point ? (stage ? toStage(p, seq, { ...point, w: 0, h: 0 }, at) : { ...point, w: 0, h: 0 }) : undefined;
	const g: Geometry = tile.placement === 'moment' ? { time: at } : { time: at, point: pt ? { x: pt.x, y: pt.y } : undefined };
	if (tile.placement === 'region' && pt) { const size = tile.size ?? { w: 20, h: 12 }; g.region = { x: Math.max(0, pt.x - size.w / 2), y: Math.max(0, pt.y - size.h / 2), ...size }; }
	const notes = await st.run(tileOps(p, seq, tile, g), tile.label);
	const id = notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
	if (id) useEd.setState({ selection: [id] });
}

/** Logos, stickers and sounds from the library, at the playhead. */
export async function addLibrary(kind: 'icon' | 'sticker' | 'sfx', id: string, at?: number, point?: { x: number; y: number }) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq || !st.dir) return;
	const time = at ?? st.time;
	const r = await fetch('/api/v2/library', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: st.dir, kind, id }) }).then((x) => x.json());
	if (r.error) { useEd.setState({ status: `Couldn't add it: ${r.error}` }); return; }
	if (kind === 'sfx') {
		let item = p.items.find((i) => i.path === r.path);
		const ops: SeqOp[] = [];
		if (!item) { let n = p.items.length + 1; while (p.items.some((i) => i.id === `i${n}`)) n++; ops.push({ op: 'add_item', item: { id: `i${n}`, name: r.name, kind: 'audio', path: r.path, duration: r.duration, hasAudio: true, binId: null } }); item = { id: `i${n}` } as never; }
		// a free audio track above the narration
		const len = r.duration ?? 1;
		const free = seq.audioTracks.findIndex((t, i) => i > 0 && !t.locked && !t.clips.some((c) => overlaps(c, time, time + len)));
		const track = free >= 0 ? seq.audioTracks[free].id : `A${seq.audioTracks.length + 1}`;
		if (free < 0) ops.push({ op: 'add_track', kind: 'audio' });
		ops.push({ op: 'place', itemId: item!.id, at: time, mode: 'overwrite', video: null, audio: track });
		const notes = await st.run(ops, `Sound ${r.role ?? ''}`.trim());
		const made = notes.find((n) => n.ok && (n.op as { op: string }).op === 'place')?.id;
		if (made) { await st.run([{ op: 'set_clip', id: made, audioType: 'sfx', alone: true }], 'Tag as SFX'); useEd.setState({ selection: [made] }); }
		return;
	}
	const size = kind === 'icon' ? { w: 16, h: 28.44 } : { w: 21, h: 37 };
	const pt = point ?? { x: 50, y: 45 };
	const box = { x: Math.min(100 - size.w, Math.max(0, pt.x - size.w / 2)), y: Math.min(100 - size.h, Math.max(0, pt.y - size.h / 2)), ...size };
	const len = 2.2;
	const tr = pickTrack(p, seq, time, len, 'screen');
	const notes = await st.run([...tr.ops, { op: 'add_clip', track: tr.track, at: time, duration: len, name: `${kind === 'icon' ? 'Logo' : 'Sticker'} · ${r.name}`, component: componentContent(r.component, r.props, box, 'screen'), why: `${r.name} (quick effect)` }], `Add ${r.name}`);
	const made = notes.find((n) => n.ok && n.id)?.id;
	if (made) useEd.setState({ selection: [made] });
}
