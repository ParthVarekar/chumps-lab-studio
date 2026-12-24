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
import { placeWords } from '../../shared/transcript';
import { cameraViewAt } from '@cls/engine/src/seq/render';
import { getLook } from '@cls/engine/src/look/index';
import type { ClipSync, Project, Sequence } from '@cls/engine/src/seq/schema';
import { LAYER_DEFAULTS } from '../../shared/ops';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../ui/tiles';
import { compileComboOps, resolveComboSfxBrowser, type Combo, type ResolvedSfx } from './combos';
import { ideaById, ideaProps } from '../../shared/ideas';
import { boxIn, captionBox, sizeIn } from '../../shared/shape';
import { DEFAULT_STYLE, projectStyleProfile } from '../../shared/style';
import { useEd } from './store';
import { ask } from './ui';

export type Region = { x: number; y: number; w: number; h: number };
export type QuickPick = { kind: 'tile'; tile: Tile } | { kind: 'zoom' } | { kind: 'focus'; effect: 'spotlight' | 'hl-box' } | { kind: 'label' } | { kind: 'combo'; combo: Combo } | { kind: 'box'; label: string; done: (region: Region) => void };

export const MOODS = ['shock', 'anger', 'sad', 'happy', 'confusion'] as const;
export const ZOOM_TILES: { id: string; label: string; hint: string; pick: QuickPick }[] = [
	{ id: 'zoom', label: 'Zoom', hint: 'Drag a box around what should be larger', pick: { kind: 'zoom' } },
	{ id: 'focus-spot', label: 'Zoom and spotlight', hint: 'One box: closer, and the rest goes dark', pick: { kind: 'focus', effect: 'spotlight' } },
	{ id: 'focus-hl', label: 'Zoom and highlight', hint: 'One box: closer, with a line around it', pick: { kind: 'focus', effect: 'hl-box' } },
	{ id: 'label', label: 'Label', hint: 'Drag a box around something, then type its name', pick: { kind: 'label' } },
];
export { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES };
export type { Tile };

const r2 = (n: number) => Math.round(n * 100) / 100;
const overlaps = (c: { start: number; duration: number }, a: number, b: number) => c.start < b - 1e-3 && c.start + c.duration > a + 1e-3;

function isZoomTrack(p: Project, seq: Sequence, i: number) {
	return seq.videoTracks[i].clips.some((c) => c.effects.some((e) => e.type === 'zoom' || e.type === 'mood') && p.items.find((it) => it.id === c.itemId)?.kind === 'adjustment');
}

type Clip = Sequence['videoTracks'][number]['clips'][number];
const isAdjClip = (p: Project, c: Clip) => p.items.find((it) => it.id === c.itemId)?.kind === 'adjustment';
/** Titles, captions, stickers, graphics: drawn on the screen, never moved by a zoom (v1's "screen" space). */
const isScreenClip = (c: Clip) => (c.component ? c.component.space !== 'stage' : !!c.graphic);
type Placement = { ops: SeqOp[]; track: string; index: number };

/** The id seqops gives the next new track (`V<n>` or `A<n>`, bumped while taken; `more`: ids already promised in the same step). */
export function nextTrackId(seq: Sequence, kind: 'video' | 'audio' = 'video', more: readonly string[] = []) {
	const taken = new Set([...seq.videoTracks, ...seq.audioTracks].map((t) => t.id).concat(more)), letter = kind === 'video' ? 'V' : 'A';
	let n = (kind === 'video' ? seq.videoTracks : seq.audioTracks).length + more.length + 1;
	while (taken.has(`${letter}${n}`)) n++;
	return `${letter}${n}`;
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
			if (!c.enabled || !overlaps(c, at, at + len)) continue;
			if (isAdjClip(p, c)) {
				// Overlapping zooms share one camera and the top-most one owns it (resolveCamera in render.tsx), so the zoom
				// being placed goes ABOVE any zoom it overlaps: it takes the camera for its span, then hands it back.
				if (c.effects.some((e) => e.type === 'zoom' && e.enabled)) lo = Math.max(lo, i + 1);
				continue;
			}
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

/** Default geometry & entrance presets for Task H creator components (additive so shared/ops.ts stays untouched). */
const NEW_COMPONENT_DEFAULTS: Record<string, { len: number; box: Region & { rotation?: number }; space: 'stage' | 'screen'; enter: { preset: string; direction?: string; durationFrames: number }; exitPreset: string; props: Record<string, unknown> }> = {
	SlideTitle: { len: 2.0, box: { x: 32, y: 74, w: 36, h: 14, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { text: 'Section Title', direction: 'left', color: 'white', blurAmount: 24, inFrames: 9, uppercase: false, align: 'center' } },
	TiltedLabel: { len: 2.0, box: { x: 22, y: 36, w: 56, h: 28, rotation: 0 }, space: 'stage', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { text: 'Operators', angle: -26, color: 'white', outlineColor: 'black', uppercase: false } },
	TypewriterTitle: { len: 2.8, box: { x: 16, y: 40, w: 68, h: 16, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { text: 'Wait for it...', charsPerSecond: 18, color: 'white', cursorColor: 'accent', showCursor: true, mono: false, backdrop: false } },
	KeyCaps: { len: 2.2, box: { x: 30, y: 74, w: 40, h: 14, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'cut', props: { keys: ['Ctrl', 'K'], note: '', dark: true } },
	Stamp: { len: 1.8, box: { x: 28, y: 38, w: 44, h: 22, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { text: 'FAILED', color: '#FF453A', angle: -14, slamFrames: 5, bordered: true } },
	StrikeReplace: { len: 2.6, box: { x: 20, y: 36, w: 60, h: 26, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { oldText: 'SLOW WAY', newText: 'FAST WAY', strikeColor: '#FF453A', newColor: 'accent', color: 'white', delay: 0.45 } },
	CounterRoll: { len: 2.6, box: { x: 33, y: 36, w: 34, h: 24, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { from: 0, to: 100, prefix: '', suffix: '%', decimals: 0, label: 'FASTER', rollDuration: 1.1, color: 'accent', textColor: 'white', card: true } },
	CursorGlide: { len: 2.2, box: { x: 35, y: 32, w: 30, h: 26, rotation: 0 }, space: 'stage', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { startX: 15, startY: 78, endX: 74, endY: 28, clickAt: 0.55, color: 'accent', rings: 2, halo: true } },
	ToastCard: { len: 2.4, box: { x: 54, y: 78, w: 40, h: 13, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { kind: 'success', title: 'Action complete', subtitle: 'Saved to project', color: '#30D158', background: '#12161f' } },
	BracketCallout: { len: 2.8, box: { x: 32, y: 38, w: 36, h: 16, rotation: 0 }, space: 'stage', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { text: 'KEY POINT', side: 'top', color: 'accent2', textColor: 'white', uppercase: true } },
	DiagramFlow: { len: 3.2, box: { x: 17, y: 34, w: 66, h: 28, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { fromLabel: 'CLIENT', arrowLabel: 'PROMPTS', toLabel: 'CLAUDE', fromColor: 'accent2', toColor: '#FF6A13', color: 'white' } },
	DocHighlightCard: { len: 3.4, box: { x: 21, y: 28, w: 58, h: 42, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { headline: 'Documentation', quote: 'Every change is applied cleanly through typed ops.', highlightText: 'through typed ops', badge: 'VERIFIED', highlightColor: 'accent', highlightDelay: 0.45, src: '' } },
	ProgressBar: { len: 2.5, box: { x: 27, y: 42, w: 46, h: 16, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'fade', props: { label: 'INSTALLING', fromPct: 0, toPct: 100, color: 'accent', background: '#141821', showPercent: true } },
	BeforeAfter: { len: 2.4, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'cut', props: { beforeLabel: 'BEFORE', afterLabel: 'AFTER', startPct: 10, endPct: 85, sweepDuration: 1.2, color: 'accent', dimBefore: 0.35 } },
	IdeaPicture: { len: 2.2, box: { x: 34, y: 18, w: 32, h: 56.9, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exitPreset: 'fade', props: { color: 'accent', card: 'light', draw: true } },
	ChapterCard: { len: 2.2, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 }, exitPreset: 'cut', props: { number: '01', title: 'The Setup', subtitle: 'Why standard tools fall short', color: 'accent', background: '#0c0f16' } },
};

/** Props for a new graphic in this sequence: a flat look sets its titles as they are written, not in capitals. */
export const propsIn = (seq: Sequence, component: string, props: Record<string, unknown>): Record<string, unknown> => (getLook(seq.look).flat && (component === 'Title' || component === 'KineticWord') ? { uppercase: false, ...props } : props);

/** A v1 component as v2 clip content, with that component's own entrance and exit. */
export function componentContent(component: string, props: Record<string, unknown>, box: Region & { rotation?: number }, space: 'stage' | 'screen') {
	const d = NEW_COMPONENT_DEFAULTS[component] ?? LAYER_DEFAULTS[component] ?? LAYER_DEFAULTS.Title;
	const exitPreset = String(d.exitPreset ?? 'fade');
	return {
		component, props: { ...d.props, ...props }, box: { x: r2(box.x), y: r2(box.y), w: r2(box.w), h: r2(box.h), rotation: r2(box.rotation ?? 0) }, space,
		enter: { preset: d.enter.preset, direction: d.enter.direction ?? 'center', durationFrames: d.enter.durationFrames },
		exit: { preset: exitPreset, durationFrames: exitPreset === 'cut' ? 0 : 5 },
	} as Record<string, unknown>;
}

export { boxIn, sizeIn };
export const defaultBoxFor = (component: string): Region => NEW_COMPONENT_DEFAULTS[component]?.box ?? LAYER_DEFAULTS[component]?.box ?? { x: 20, y: 35, w: 60, h: 24 };
export const defaultSpaceFor = (component: string): 'stage' | 'screen' => NEW_COMPONENT_DEFAULTS[component]?.space ?? ((LAYER_DEFAULTS[component]?.space as 'stage' | 'screen' | undefined) ?? 'screen');
export const defaultLenFor = (component: string): number => NEW_COMPONENT_DEFAULTS[component]?.len ?? LAYER_DEFAULTS[component]?.len ?? 3;

export interface Geometry { time: number; region?: Region; point?: { x: number; y: number }; vector?: { x0: number; y0: number; x1: number; y1: number } }

/** The ops for one tile at the given geometry (times in sequence seconds; geometry in % of the frame, stage-space already converted). */
export function tileOps(p: Project, seq: Sequence, t: Tile, g: Geometry): SeqOp[] {
	const len = t.len ?? defaultLenFor(t.component ?? '');
	if (t.special === 'zoom-punch') {
		const profile = projectStyleProfile(p);
		const legacy = DEFAULT_STYLE.baseline!.quick;
		const { inFrames, outFrames } = profile.camera.zoom;
		const w = profile.camera.punchIn.scale === DEFAULT_STYLE.camera.punchIn.scale ? legacy.punchCropPct : 100 / profile.camera.punchIn.scale;
		const x = (100 - w) / 2;
		return zoomOps(p, seq, Math.max(0, g.time - legacy.punchOffsetSec), (inFrames + outFrames) / seq.fps + legacy.punchLengthSec, { x, y: x, w, h: w }, 'Zoom punch');
	}
	if (t.special === 'shake') return moodOps(p, seq, 'shake', Math.max(0, g.time - 0.1), 0.5);
	const space = t.space ?? (t.component ? defaultSpaceFor(t.component) : 'screen');
	let at = g.time;
	let box: Region & { rotation?: number };
	if (t.placement === 'moment') { at = t.anchor === 'start' ? Math.max(0, g.time) : Math.max(0, g.time - len / 2); box = t.component ? boxIn(seq, defaultBoxFor(t.component)) : { x: 0, y: 0, w: 100, h: 100 }; }
	else if (t.placement === 'vector') {
		const v = g.vector ?? { x0: (g.point?.x ?? 40) - 8, y0: g.point?.y ?? 50, x1: (g.point?.x ?? 40) + 8, y1: g.point?.y ?? 50 };
		const aspect = seq.width / seq.height, dx = (v.x1 - v.x0) * aspect, dy = v.y1 - v.y0;
		const w = Math.max(6, Math.hypot(dx, dy)) / aspect, h = 9 * Math.min(1, aspect);
		box = { x: (v.x0 + v.x1) / 2 - w / 2, y: (v.y0 + v.y1) / 2 - h / 2, w, h, rotation: (Math.atan2(dy, dx) * 180) / Math.PI };
	} else if (t.placement === 'region' && g.region) box = g.region;
	else {
		const size = sizeIn(seq, t.size ?? { w: 20, h: 12 });
		const pt = g.point ?? { x: 50, y: 50 };
		box = { x: Math.min(100 - size.w, Math.max(0, pt.x - size.w / 2)), y: Math.min(100 - size.h, Math.max(0, pt.y - size.h / 2)), ...size };
	}
	const tr = pickTrack(p, seq, at, len, space);
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: t.label, component: componentContent(t.component!, propsIn(seq, t.component!, t.props ?? {}), box, space), why: `${t.label} (quick effect)` }];
}

export function fitZoomFrames(inFrames: number, outFrames: number, len: number, fps: number) {
	const available = Math.max(1, Math.round(len * fps) - 1);
	if (inFrames + outFrames <= available) return { inFrames, outFrames };
	const enter = Math.max(1, Math.round(available * inFrames / (inFrames + outFrames)));
	return { inFrames: enter, outFrames: available - enter };
}

export function styleZoomTarget(p: Project, target: Region): Region {
	const profile = projectStyleProfile(p);
	const maxScale = profile.camera.zoom.scale[1];
	const size = Math.max(target.w, target.h);
	if ((!profile.baseline || maxScale !== DEFAULT_STYLE.camera.zoom.scale[1]) && size > 0 && size < 100 / maxScale) {
		// Widen the box around its center while keeping the whole user-selected target visible.
		const factor = 100 / maxScale / size;
		const w = target.w * factor;
		const h = target.h * factor;
		const x = Math.min(100 - w, Math.max(0, target.x - (w - target.w) / 2));
		const y = Math.min(100 - h, Math.max(0, target.y - (h - target.h) / 2));
		return { x, y, w, h };
	}
	return target;
}

function cameraRegion(p: Project, target: Region): number[] {
	const { x, y, w, h } = styleZoomTarget(p, target);
	return [x / 100, y / 100, w / 100, h / 100];
}

export function zoomOps(p: Project, seq: Sequence, at: number, len: number, to: Region, name = 'Zoom', inFrames?: number, outFrames?: number, group?: string, minIndex?: number): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = zoomTrack(p, seq, at, len, minIndex);
	const recipe = projectStyleProfile(p).camera.zoom;
	const timing = p.style
		? fitZoomFrames(inFrames ?? recipe.inFrames, outFrames ?? recipe.outFrames, len, seq.fps)
		: { inFrames: inFrames ?? recipe.inFrames, outFrames: outFrames ?? recipe.outFrames };
	const params = { to: cameraRegion(p, to), ...timing, ...(recipe.tiltDeg ? { tilt: recipe.tiltDeg } : {}), ...(!recipe.motionBlur ? { motionBlur: false } : {}) };
	return [...adj.ops, ...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name, itemId: adj.id, group, effects: [{ type: 'zoom', params }], why: `${name} (quick effect)` }];
}

export function moodOps(p: Project, seq: Sequence, kind: string, at: number, len = 1.2): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = pickTrack(p, seq, at, len, 'screen');
	return [...adj.ops, ...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: `Mood · ${kind}`, itemId: adj.id, effects: [{ type: 'mood', params: { kind, intensity: 0.6 } }], why: `${kind} (quick effect)` }];
}

/** Zoom + a stage effect on the same box, grouped (they move, copy and delete together). The effect goes under the zoom so it follows it. */
/** The region a camera should show so that `r` sits in it with some air around. */
export const airy = (r: Region, k: number): Region => { const w = Math.min(100, r.w * k), h = Math.min(100, r.h * k); return { x: Math.min(100 - w, Math.max(0, r.x - (w - r.w) / 2)), y: Math.min(100 - h, Math.max(0, r.y - (h - r.h) / 2)), w, h }; };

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
	return [...first, ...zoomOps(dry, s2, at, len, airy(region, effect === 'hl-box' ? 1.34 : 1.16), `Zoom + ${tile.label.toLowerCase()}`, undefined, undefined, g, ei + 1)];
}

export function labelOps(p: Project, seq: Sequence, at: number, target: Region, text: string): SeqOp[] {
	const least = sizeIn(seq, { w: 14, h: 6 }), w = Math.max(least.w, Math.min(least.w > 14 ? 70 : 40, target.w + 4)), h = least.h;
	const below = target.y + target.h + 2 + h < 98;
	const box = { x: Math.min(100 - w, Math.max(0, target.x + target.w / 2 - w / 2)), y: below ? target.y + target.h + 2 : Math.max(0, target.y - h - 2), w, h };
	const tr = pickTrack(p, seq, at, 2.6, 'stage');
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: 2.6, name: `Label · ${text}`, component: componentContent('UILabel', { text, target: { x: r2(target.x), y: r2(target.y), w: r2(target.w), h: r2(target.h) } }, box, 'stage'), why: 'label (quick effect)' }];
}

export function captionOps(p: Project, seq: Sequence, style: Record<string, unknown>, range: 'all' | 'here' | 'next10'): SeqOp[] | string {
	const { words: transcript, time } = useEd.getState(), words = placeWords(transcript, seq, p.items);
	if (!words.length) return 'This project has no transcript to caption (the Text panel can transcribe later)';
	const total = Math.max(...seq.videoTracks.concat(seq.audioTracks).flatMap((t) => t.clips.map((c) => c.start + c.duration)), words[words.length - 1].end);
	const [a, b] = range === 'all' ? [0, total] : range === 'here' ? [time, total] : [time, Math.min(total, time + 10)];
	const ws = words.filter((w) => w.end > a && w.start < b).map((w) => ({ text: w.text, start: +w.start.toFixed(2), end: +w.end.toFixed(2) }));
	if (!ws.length) return 'No spoken words in that range';
	return captionWordsOps(p, seq, ws, style);
}

export function captionWordsOps(p: Project, seq: Sequence, ws: readonly { text: string; start: number; end: number }[], style: Record<string, unknown>, until = Infinity): SeqOp[] {
	if (!ws.length) return [];
	const at = Math.max(0, ws[0].start - 0.05), len = Math.max(0.5, ws[ws.length - 1].end + 0.3 - at);
	const duration = Math.min(len, until - at);
	if (duration <= 0) return [];
	const tr = pickTrack(p, seq, at, duration, 'screen');
	return [...tr.ops, { op: 'add_clip', track: tr.track, at, duration, name: 'Captions', component: componentContent('Captions', { ...style, words: ws }, captionBox(seq, LAYER_DEFAULTS.Captions.box), 'screen'), why: 'captions (quick effect)' }];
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
	const small = Math.hypot((raw.x1 - raw.x0) * (seq.width / seq.height), raw.y1 - raw.y0) < 1.6;
	if (pick.kind === 'box') {
		if (region.w < 1 || region.h < 1) { useEd.setState({ status: `Drag a box for “${pick.label}”` }); return; }
		useEd.setState({ quickPick: null });
		pick.done(region);
		return;
	}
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
			if (tile.placement !== 'point') { useEd.setState({ status: `Drag a box for “${tile.label}”` }); return; }
			const pt = conv(raw.x0, raw.y0);
			ops = tileOps(p, seq, tile, { time: t, point: { x: pt.x, y: pt.y } });
		} else ops = tileOps(p, seq, tile, { time: t, region: stage ? toStage(p, seq, region, t) : region });
		note = tile.label;
	} else if (pick.kind === 'combo') {
		const combo = pick.combo;
		if (combo.placement === 'region' && (region.w < 1.5 || region.h < 1.5)) { useEd.setState({ status: `Drag a box for “${combo.label}”` }); return; }
		const stageNeeded = combo.steps.some((s) => s.kind === 'zoom' || (s.kind === 'component' && (s.space ?? defaultSpaceFor(s.component)) === 'stage'));
		const pt = combo.placement === 'point' && small
			? (stageNeeded ? toStage(p, seq, { x: raw.x0, y: raw.y0, w: 0, h: 0 }, t) : { x: raw.x0, y: raw.y0 })
			: undefined;
		const rgn = (combo.placement === 'region' || !small)
			? (stageNeeded ? toStage(p, seq, region, t) : region)
			: undefined;
		const sfxMap = st.dir ? await resolveComboSfxBrowser(st.dir, combo, p, seq.fps) : new Map<string, ResolvedSfx>();
		ops = compileComboOps(p, seq, combo, { time: t, region: rgn, point: pt }, (role) => sfxMap.get(role) ?? null).ops;
		note = combo.label;
	} else {
		if (region.w < 1.5 || region.h < 1.5) { useEd.setState({ status: 'Drag a box in the picture' }); return; }
		const r = toStage(p, seq, region, t);
		if (pick.kind === 'zoom') { ops = zoomOps(p, seq, t, 2.5, r); note = 'Zoom'; }
		else if (pick.kind === 'focus') { ops = focusOps(p, seq, pick.effect, t, r); note = pick.effect === 'spotlight' ? 'Zoom + spotlight' : 'Zoom + highlight'; }
		else if (pick.kind === 'label') { const text = await ask('What should the label say?', '', { ok: 'Add it' }); if (!text) { useEd.setState({ quickPick: null }); return; } ops = labelOps(p, seq, t, r, text); note = 'Label'; }
	}
	useEd.setState({ quickPick: null });
	if (ops) {
		const notes = await st.run(ops, note);
		const comp = notes.find((n) => n.ok && n.id && (n.op as { component?: unknown }).component)?.id;
		const vid = notes.find((n) => n.ok && n.id && (n.op as { op: string; track?: string }).op === 'add_clip' && !String((n.op as { track?: string }).track).startsWith('A'))?.id;
		const id = comp ?? vid ?? notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
		if (id) useEd.setState({ selection: [id] });
	}
}

/** One click on a tile: moments and captions happen now; the rest arm a pick on the Program Monitor. */
export async function tileClick(tile: Tile) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	if (tile.placement === 'moment') { await st.run(tileOps(p, seq, tile, { time: st.time }), tile.label); return; }
	useEd.setState({ quickPick: { kind: 'tile', tile }, status: tile.placement === 'vector' ? 'Drag in the picture from the end of the arrow to its tip' : tile.placement === 'point' ? `Click in the picture where “${tile.label}” goes, or drag a box` : `Drag a box in the picture for “${tile.label}”` });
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
	if (tile.placement === 'region' && pt) { const size = sizeIn(seq, tile.size ?? { w: 20, h: 12 }); g.region = { x: Math.max(0, pt.x - size.w / 2), y: Math.max(0, pt.y - size.h / 2), ...size }; }
	const notes = await st.run(tileOps(p, seq, tile, g), tile.label);
	const id = notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
	if (id) useEd.setState({ selection: [id] });
}

/** Drawings, logos, stickers and sounds from the library, at the playhead. */
export async function addLibrary(kind: 'idea' | 'icon' | 'sticker' | 'sfx', id: string, at?: number, point?: { x: number; y: number }) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq || !st.dir) return;
	const time = at ?? st.time;
	const idea = kind === 'idea' ? ideaById(id) : undefined;
	const r = idea ? { component: 'IdeaPicture', props: ideaProps(idea, getLook(seq.look).flat ? {} : { card: 'none' }), name: idea.words[0] } : await fetch('/api/v2/library', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: st.dir, kind, id }) }).then((x) => x.json());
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
	const size = sizeIn(seq, kind === 'icon' ? { w: 16, h: 28.44 } : kind === 'idea' ? { w: 20.25, h: 36 } : { w: 21, h: 37 });
	const pt = point ?? { x: 50, y: 45 };
	const box = { x: Math.min(100 - size.w, Math.max(0, pt.x - size.w / 2)), y: Math.min(100 - size.h, Math.max(0, pt.y - size.h / 2)), ...size };
	const len = 2.2;
	const tr = pickTrack(p, seq, time, len, 'screen');
	const notes = await st.run([...tr.ops, { op: 'add_clip', track: tr.track, at: time, duration: len, name: `${kind === 'icon' ? 'Logo' : kind === 'idea' ? 'Picture' : 'Sticker'} · ${r.name}`, component: componentContent(r.component, r.props, box, 'screen'), why: `${r.name} (quick effect)` }], `Add ${r.name}`);
	const made = notes.find((n) => n.ok && n.id)?.id;
	if (made) useEd.setState({ selection: [made] });
}

// ------------------------------------------------------------------ additive helpers for combos (keep existing exports unchanged)
/** A free unlocked audio track above A1 (`index > 0`), adding a new track when none is free. */
export function pickAudioTrack(seq: Sequence, at: number, len: number): { ops: SeqOp[]; track: string; index: number } {
	const free = seq.audioTracks.findIndex((t, i) => i > 0 && !t.locked && !t.clips.some((c) => overlaps(c, at, at + len)));
	if (free >= 0) return { ops: [], track: seq.audioTracks[free].id, index: free };
	const taken = new Set([...seq.videoTracks, ...seq.audioTracks].map((t) => t.id));
	let n = seq.audioTracks.length + 1;
	while (taken.has(`A${n}`)) n++;
	return { ops: [{ op: 'add_track', kind: 'audio' }], track: `A${n}`, index: seq.audioTracks.length };
}

/** Add an SFX audio clip in one step (tagged `audioType: 'sfx'`, optional groupId and volume dB). */
export function sfxClipOps(
	p: Project, seq: Sequence, sfx: ResolvedSfx, at: number,
	opts: { duration?: number; volumeDb?: number; group?: string; name?: string; why?: string; knownItemIds?: Map<string, string>; comboStep?: string; sync?: ClipSync } = {},
): { ops: SeqOp[]; itemId: string } {
	const start = Math.max(0, at);
	const dur = Math.max(1 / seq.fps, Math.min(sfx.duration || 1, opts.duration ?? (sfx.duration || 1)));
	const existing = p.items.find((i) => i.path === sfx.path);
	const known = opts.knownItemIds?.get(sfx.path);
	const ops: SeqOp[] = [];
	let itemId = existing?.id ?? known;
	if (!itemId) {
		let n = p.items.length + 1 + (opts.knownItemIds?.size ?? 0);
		while (p.items.some((i) => i.id === `i${n}`)) n++;
		itemId = `i${n}`;
		opts.knownItemIds?.set(sfx.path, itemId);
		ops.push({ op: 'add_item', item: { id: itemId, name: sfx.name, kind: 'audio', path: sfx.path, duration: sfx.duration, hasAudio: true, binId: null } });
	}
	const tr = pickAudioTrack(seq, start, dur);
	ops.push(...tr.ops);
	const vol = opts.volumeDb ?? -11;
	ops.push({
		op: 'add_clip', track: tr.track, at: start, duration: dur, itemId,
		name: opts.name ?? `${sfx.role.replace(/_/g, ' ')}`,
		effects: [{ type: 'volume', params: { level: vol } }],
		group: opts.group, audioType: 'sfx', ...(opts.comboStep ? { comboStep: opts.comboStep } : {}), ...(opts.sync ? { sync: opts.sync } : {}), why: opts.why ?? `SFX ${sfx.role} (combo)`,
	});
	return { ops, itemId };
}

/** Camera zoom + optional 3D perspective tilt adjustment clip inside the zoom band. */
export function cameraTiltOps(
	p: Project, seq: Sequence,
	opts: { at: number; len: number; to: Region; name?: string; inFrames?: number; outFrames?: number; tilt?: number; group?: string; minIndex?: number; comboStep?: string; sync?: ClipSync },
): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = zoomTrack(p, seq, opts.at, opts.len, opts.minIndex);
	const recipe = projectStyleProfile(p).camera.zoom;
	const params = {
		to: cameraRegion(p, opts.to), inFrames: opts.inFrames ?? recipe.inFrames, outFrames: opts.outFrames ?? recipe.outFrames,
		tilt: opts.tilt ?? recipe.tiltDeg, ...(!recipe.motionBlur ? { motionBlur: false } : {}),
	};
	return [
		...adj.ops, ...tr.ops,
		{
			op: 'add_clip', track: tr.track, at: opts.at, duration: opts.len, name: opts.name ?? 'Zoom',
			itemId: adj.id, group: opts.group, ...(opts.comboStep ? { comboStep: opts.comboStep } : {}), ...(opts.sync ? { sync: opts.sync } : {}),
			effects: [{ type: 'zoom', params }],
			why: `${opts.name ?? 'Zoom'} (combo)`,
		},
	];
}

/** Mood adjustment clip that supports groupId and custom intensity. */
export function moodGroupOps(p: Project, seq: Sequence, kind: string, at: number, len = 1.2, intensity = 0.6, group?: string, extra?: { comboStep?: string; sync?: ClipSync }): SeqOp[] {
	const adj = adjustmentItem(p, seq);
	const tr = pickTrack(p, seq, at, len, 'screen');
	return [...adj.ops, ...tr.ops, { op: 'add_clip', track: tr.track, at: Math.max(0, at), duration: len, name: `Mood · ${kind}`, itemId: adj.id, group, ...(extra?.comboStep ? { comboStep: extra.comboStep } : {}), ...(extra?.sync ? { sync: extra.sync } : {}), effects: [{ type: 'mood', params: { kind, intensity } }], why: `${kind} (combo)` }];
}

/** Place a combo at the playhead (moment combos run immediately; point/region combos arm the Program Monitor). */
export async function comboClick(combo: Combo) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	if (combo.placement === 'moment') {
		const sfxMap = st.dir ? await resolveComboSfxBrowser(st.dir, combo, p, seq.fps) : new Map<string, ResolvedSfx>();
		const { ops } = compileComboOps(p, seq, combo, { time: st.time }, (role) => sfxMap.get(role) ?? null);
		const notes = await st.run(ops, combo.label);
		const comp = notes.find((n) => n.ok && n.id && (n.op as { component?: unknown }).component)?.id;
		const vid = notes.find((n) => n.ok && n.id && (n.op as { op: string; track?: string }).op === 'add_clip' && !String((n.op as { track?: string }).track).startsWith('A'))?.id;
		const id = comp ?? vid ?? notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
		if (id) useEd.setState({ selection: [id] });
		return;
	}
	useEd.setState({
		quickPick: { kind: 'combo', combo },
		status: combo.placement === 'point'
			? `Click in the picture where “${combo.label}” goes, or drag a box`
			: `Drag a box in the picture for “${combo.label}”`,
	});
}

/** Drop a combo onto the Program Monitor or Timeline at a given sequence time and optional % point. */
export async function dropCombo(combo: Combo, at: number, point?: { x: number; y: number }) {
	const st = useEd.getState();
	const p = st.project;
	const seq = p ? p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0] : null;
	if (!p || !seq) return;
	const stageNeeded = combo.steps.some((s) => s.kind === 'zoom' || (s.kind === 'component' && (s.space ?? defaultSpaceFor(s.component)) === 'stage'));
	const pt = point ? (stageNeeded ? toStage(p, seq, { ...point, w: 0, h: 0 }, at) : point) : undefined;
	const size = combo.defaultSize ?? { w: 28, h: 16 };
	const region = combo.placement === 'region' && pt
		? { x: Math.max(0, Math.min(100 - size.w, pt.x - size.w / 2)), y: Math.max(0, Math.min(100 - size.h, pt.y - size.h / 2)), ...size }
		: undefined;
	const sfxMap = st.dir ? await resolveComboSfxBrowser(st.dir, combo, p, seq.fps) : new Map<string, ResolvedSfx>();
	const { ops } = compileComboOps(p, seq, combo, { time: at, region, point: pt }, (role) => sfxMap.get(role) ?? null);
	const notes = await st.run(ops, combo.label);
	const comp = notes.find((n) => n.ok && n.id && (n.op as { component?: unknown }).component)?.id;
	const vid = notes.find((n) => n.ok && n.id && (n.op as { op: string; track?: string }).op === 'add_clip' && !String((n.op as { track?: string }).track).startsWith('A'))?.id;
	const id = comp ?? vid ?? notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
	if (id) useEd.setState({ selection: [id] });
}
