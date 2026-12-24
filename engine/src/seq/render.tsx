/**
 * Draws a v2 sequence: video tracks bottom-up (V1 first), adjustment layers wrapping everything beneath them,
 * each clip's effect stack (added effects in order, then Motion, then Opacity), transitions at cuts, captions on top,
 * and the audio tracks (volume curves, mute/solo, crossfades) for the preview.
 *
 * The tree has the same shape on every frame (only styles change), so video elements are never remounted mid-playback.
 */
import React, { createContext, useContext, useMemo } from 'react';
import { AbsoluteFill, Audio, Easing, Freeze, getRemotionEnvironment, Img, OffthreadVideo, Sequence as RSequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { Footage } from '../footage';
import { PointerLayer, PointersContext, type PointerLook } from '../components/Pointer';
import { REGISTRY } from '../components/registry';
import { Steady } from '../components/Steady';
import { SPEAKS_FOR_ITSELF } from '../film/index';
import { CLIP_COLORS, filmVars, INK, PAPER } from '../film/kit';
import { getLook } from '../look/looks';
import { CameraScaleContext, StudioProvider, useAsset, useFontsReady, useStudio } from '../context';
import type { Layer, Mood } from '../edd/schema';
import { easeBy } from '../element/motion';
import { layerMotion } from '../motion/enter';
import { moodEffects } from '../motion/moods';
import { EFFECT_BY_TYPE } from './defs';
import { type CutFilter, CutFilterDefs, drawFx, glitchCut, leakLight, mosaicCut, smearCut } from './fx';
import { valueAt } from './keyframes';
import { activeSequence, type CaptionTrack, type Clip, type Effect, type GraphicLayer, type Item, type Project, type Sequence, type Track, type Transition } from './schema';

// ------------------------------------------------------------------ context
interface SeqCtx { project: Project; items: Map<string, Item>; seq: Sequence; depth: number; overlaysOnly?: boolean }

/**
 * A clip another NLE can't rebuild from an .otio (a motion component or a graphic), which the overlays-only render
 * draws on a transparent background. Media, colour mattes, adjustment layers and nested sequences travel in the
 * .otio itself or are described in its manifest (app/server/otio.ts).
 */
export const isOverlayClip = (c: Clip) => !c.itemId && !!(c.component || c.graphic);
const Ctx = createContext<SeqCtx | null>(null);
const useSeq = () => useContext(Ctx)!;

const EPS = 1e-3;
const PALETTE: Record<string, string> = { ...CLIP_COLORS, ink: INK, paper: PAPER };
const fr = (s: number, fps: number) => Math.round(s * fps);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Value of an effect parameter at local time lt (falls back to the registry default; points default to frame-relative). */
function param<T>(e: Effect | undefined, key: string, lt: number, W: number, H: number): T {
	const def = e ? EFFECT_BY_TYPE[e.type]?.params.find((p) => p.key === key) : undefined;
	let fb: unknown = def?.default;
	if (def?.type === 'point' && Array.isArray(fb)) fb = [(fb[0] as number) * W, (fb[1] as number) * H];
	return valueAt(e?.params[key], lt, fb as never) as T;
}
export const fixedEffect = (c: Clip, type: string): Effect | undefined => c.effects.find((e) => e.type === type);

// ------------------------------------------------------------------ transitions
interface Windows { pre: number; post: number; headWin: [number, number] | null; tailWin: [number, number] | null; prev?: Clip; next?: Clip }

/** Where this clip's transitions fall, in local seconds (0 = clip start), and how far it must extend past its edges. */
export function transitionWindows(track: Track, c: Clip): Windows {
	const prev = track.clips.find((o) => o !== c && Math.abs(o.start + o.duration - c.start) < EPS);
	const next = track.clips.find((o) => o !== c && Math.abs(c.start + c.duration - o.start) < EPS);
	let pre = 0, post = 0;
	let headWin: [number, number] | null = null, tailWin: [number, number] | null = null;
	if (c.tIn) {
		const d = c.tIn.duration;
		if (prev) {
			const before = c.tIn.align === 'center' ? d / 2 : c.tIn.align === 'end' ? d : 0;
			pre = before;
			headWin = [-before, d - before];
		} else headWin = [0, d];
	}
	if (next?.tIn) {
		const d = next.tIn.duration;
		const after = next.tIn.align === 'center' ? d / 2 : next.tIn.align === 'start' ? d : 0;
		post = after;
		tailWin = [c.duration - (d - after), c.duration + after];
	} else if (c.tOut) {
		// At the end of a clip with nothing after it: inside the clip, or running on past its end, over what is below.
		const d = c.tOut.duration, after = c.tOut.align === 'start' ? d : c.tOut.align === 'center' ? d / 2 : 0;
		post = after;
		tailWin = [c.duration - (d - after), c.duration + after];
	}
	return { pre, post, headWin, tailWin, prev, next };
}

/** Check whether a clip transition has enough source media handles on both sides of a two-sided cut (Premiere warning). */
export function transitionHandleStatus(track: Track, c: Clip, items: Map<string, Item>, side: 'in' | 'out'): { insufficient: boolean; headShort: number; tailShort: number } {
	if (side !== 'in' || !c.tIn) return { insufficient: false, headShort: 0, tailShort: 0 };
	const prev = track.clips.find((o) => o !== c && Math.abs(o.start + o.duration - c.start) < EPS);
	if (!prev) return { insufficient: false, headShort: 0, tailShort: 0 };
	const d = c.tIn.duration;
	const pre = c.tIn.align === 'center' ? d / 2 : c.tIn.align === 'end' ? d : 0;
	const post = d - pre;
	const inItem = c.itemId ? items.get(c.itemId) : undefined;
	const prevItem = prev.itemId ? items.get(prev.itemId) : undefined;
	const inTimed = inItem && (inItem.kind === 'video' || inItem.kind === 'audio') && !!inItem.duration;
	const prevTimed = prevItem && (prevItem.kind === 'video' || prevItem.kind === 'audio') && !!prevItem.duration;
	const headShort = inTimed ? Math.max(0, pre - c.srcIn / c.speed) : 0;
	const availTail = prevTimed ? Math.max(0, (prevItem.duration! - prev.srcIn) / prev.speed - prev.duration) : Infinity;
	const tailShort = prevTimed ? Math.max(0, post - availTail) : 0;
	return { insufficient: headShort > 0.01 || tailShort > 0.01, headShort, tailShort };
}

interface TStyle {
	style: React.CSSProperties; overlay?: string; overlayOpacity?: number; overlayStyle?: React.CSSProperties;
	/** A second copy of the picture with its own style: the other half of a picture that comes apart. */
	other?: React.CSSProperties;
	/** Drawn over the picture: the blade of the razor. */
	line?: React.CSSProperties;
	/** A filter over the picture while the cut lasts (fx.tsx). */
	filter?: CutFilter;
}

/** Styles for the outgoing (A) or incoming (B) side of a transition at progress p (0..1). `single` = no other clip. */
const INCOMING_ONLY = new Set(['card_over', 'slide', 'wipe', 'barn_doors', 'clock_wipe', 'band_wipe', 'iris_round', 'iris_box', 'iris_diamond']);
const OUTGOING_ONLY = new Set(['split', 'razor_slice']);
/** Cuts that move something: they start gently, travel fast and land gently. At constant speed the same move looks like a slideshow. */
const MOVES = new Set(['push', 'slide', 'whip', 'split', 'wipe', 'barn_doors', 'clock_wipe', 'band_wipe', 'iris_round', 'iris_box', 'iris_diamond', 'cross_zoom', 'razor_slice', 'dive', 'colour_block', 'card_over', 'spin']);
const cutPace = Easing.bezier(0.7, 0, 0.2, 1);
const paced = (t: Transition, p: number) => (MOVES.has(t.type) && t.params.pace !== 'linear' ? cutPace(clamp(p, 0, 1)) : p);
function transitionStyle(t: Transition, side: 'A' | 'B', p: number, W: number, H: number, single: boolean, frame: number): TStyle {
	if (single) {
		// Nothing on the other side (the sequence start or end, or a gap): play the move against black, as Premiere does.
		// Styles that only animate one side of a cut are mirrored, so a transition at a clip's tail still shows.
		if (side === 'A' && INCOMING_ONLY.has(t.type)) return transitionStyle(t, 'B', 1 - p, W, H, false, frame);
		if (side === 'B' && OUTGOING_ONLY.has(t.type)) return transitionStyle(t, 'A', 1 - p, W, H, false, frame);
		if (t.type === 'cross_zoom') {
			const q = side === 'B' ? 1 - p : p; // 0 = settled, 1 = fully zoomed away
			return { style: { transform: `scale(${1 + q * 3})`, filter: `blur(${(q * 30).toFixed(1)}px)`, opacity: Math.min(1, (1 - q) * 2) } };
		}
	}
	const dir = String(t.params.direction ?? 'left');
	const sx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0, sy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
	switch (t.type) {
		case 'dip_to_black':
		case 'dip_to_white': {
			const color = t.type === 'dip_to_black' ? '#000' : '#fff';
			if (single) return side === 'B' ? { style: {}, overlay: color, overlayOpacity: 1 - p } : { style: {}, overlay: color, overlayOpacity: p };
			if (side === 'A') return p < 0.5 ? { style: {}, overlay: color, overlayOpacity: p * 2 } : { style: { opacity: 0 } };
			return p >= 0.5 ? { style: {}, overlay: color, overlayOpacity: (1 - p) * 2 } : { style: { opacity: 0 } };
		}
		case 'push':
		case 'whip': {
			const smear = t.type === 'whip' ? Math.sin(p * Math.PI) * 0.032 : 0, wide = smear ? ` scale(${1 + (sx ? 2.2 * smear : 0)}, ${1 + (sy ? 2.2 * smear : 0)})` : '', blur: Pick<TStyle, 'filter'> = smear > 1e-3 ? { filter: smearCut(Math.abs(sx) * smear * W, Math.abs(sy) * smear * H) } : {};
			if (side === 'B') return { style: { transform: `translate(${-sx * (1 - p) * W}px, ${-sy * (1 - p) * H}px)${wide}` }, ...blur };
			return { style: { transform: `translate(${sx * p * W}px, ${sy * p * H}px)${wide}` }, ...blur };
		}
		case 'slide':
			return side === 'B' ? { style: { transform: `translate(${-sx * (1 - p) * W}px, ${-sy * (1 - p) * H}px)` } } : { style: {} };
		case 'split': {
			if (side === 'B') return { style: {} };
			const q = (p * 50).toFixed(3), up = t.params.orientation === 'vertical', move = up ? 'translateY' : 'translateX';
			return { style: { clipPath: up ? 'inset(0 0 50% 0)' : 'inset(0 50% 0 0)', transform: `${move}(-${q}%)` }, other: { clipPath: up ? 'inset(50% 0 0 0)' : 'inset(0 0 0 50%)', transform: `${move}(${q}%)` } };
		}
		case 'wipe': {
			if (side === 'A') return { style: {} };
			const r = ((1 - p) * 100).toFixed(2);
			const inset = dir === 'left' ? `0 0 0 ${r}%` : dir === 'right' ? `0 ${r}% 0 0` : dir === 'up' ? `${r}% 0 0 0` : `0 0 ${r}% 0`;
			return { style: { clipPath: `inset(${inset})` } };
		}
		case 'barn_doors':
			return side === 'B' ? { style: { clipPath: `inset(0 ${((1 - p) * 50).toFixed(2)}% 0 ${((1 - p) * 50).toFixed(2)}%)` } } : { style: {} };
		case 'clock_wipe':
			return side === 'B' ? { style: { WebkitMaskImage: `conic-gradient(#000 ${(p * 360).toFixed(1)}deg, transparent 0)`, maskImage: `conic-gradient(#000 ${(p * 360).toFixed(1)}deg, transparent 0)` } } : { style: {} };
		case 'band_wipe': {
			if (side === 'A') return { style: {} };
			const n = Number(t.params.bands ?? 6);
			const stops: string[] = [];
			for (let i = 0; i < n; i++) {
				const a = (i / n) * 100, b = ((i + 1) / n) * 100;
				const edge = i % 2 === 0 ? a + (b - a) * p : b - (b - a) * p;
				stops.push(i % 2 === 0 ? `#000 ${a}%, #000 ${edge}%, transparent ${edge}%, transparent ${b}%` : `transparent ${a}%, transparent ${edge}%, #000 ${edge}%, #000 ${b}%`);
			}
			const g = `linear-gradient(180deg, ${stops.join(', ')})`;
			return { style: { WebkitMaskImage: g, maskImage: g } };
		}
		case 'iris_round':
			return side === 'B' ? { style: { clipPath: `circle(${(p * 75).toFixed(2)}% at 50% 50%)` } } : { style: {} };
		case 'iris_box':
			return side === 'B' ? { style: { clipPath: `inset(${((1 - p) * 50).toFixed(2)}%)` } } : { style: {} };
		case 'iris_diamond': {
			if (side === 'A') return { style: {} };
			const q = p * 100;
			return { style: { clipPath: `polygon(50% ${50 - q}%, ${50 + q}% 50%, 50% ${50 + q}%, ${50 - q}% 50%)` } };
		}
		case 'razor_slice': {
			// A blade crosses the frame, the two halves of the outgoing clip slip along the cut, then they part.
			if (side === 'B') return { style: {} };
			const yl = 61, yr = 39, ang = Math.atan2(((yr - yl) / 100) * H, W), slip = clamp((p - 0.04) / 0.2, 0, 1) * 0.026 * W, part = clamp((p - 0.1) / 0.9, 0, 1) * H * 0.82, dx = Math.cos(ang) * slip, dy = Math.sin(ang) * slip;
			const q = clamp(p / 0.03, 0, 1), y = yl + (yr - yl) * q, th = 0.3;
			const line: React.CSSProperties = { background: PAPER, opacity: 1 - clamp((p - 0.05) / 0.08, 0, 1), clipPath: `polygon(0 ${yl - th}%, ${100 * q}% ${y - th}%, ${100 * q}% ${y + th}%, 0 ${yl + th}%)` };
			if (q < 1) return { style: {}, line };
			return {
				line,
				style: { clipPath: `polygon(0 0, 100% 0, 100% ${yr}%, 0 ${yl}%)`, transform: `translate(${-dx}px, ${-dy - part}px)` },
				other: { clipPath: `polygon(0 ${yl}%, 100% ${yr}%, 100% 100%, 0 100%)`, transform: `translate(${dx}px, ${dy + part}px)` },
			};
		}
		case 'dive': {
			// One endless zoom: the next picture is a small window in the middle of this one, and the camera flies into it.
			const deep = 6;
			if (side === 'A') return { style: { transform: `scale(${deep ** p})`, opacity: single ? 1 - p : 1 } };
			return { style: { transform: `scale(${deep ** (p - 1)})`, opacity: clamp((p - 0.02) / 0.1, 0, 1), borderRadius: (1 - p) * 0.09 * H, overflow: 'hidden' } };
		}
		case 'colour_block': {
			// A flat colour sweeps over the old picture and off the new one.
			const color = PALETTE[String(t.params.color ?? 'mango')] ?? '#FFB224', cover = clamp(p * 2, 0, 1), clear = clamp(p * 2 - 1, 0, 1), side2 = (q: number, from: boolean) => { const r = `${((1 - q) * 100).toFixed(2)}%`; return dir === 'left' ? (from ? `inset(0 0 0 ${r})` : `inset(0 ${r} 0 0)`) : dir === 'right' ? (from ? `inset(0 ${r} 0 0)` : `inset(0 0 0 ${r})`) : dir === 'up' ? (from ? `inset(${r} 0 0 0)` : `inset(0 0 ${r} 0)`) : from ? `inset(0 0 ${r} 0)` : `inset(${r} 0 0 0)`; };
			// Alone over what is below: the block hides the picture while it covers everything.
			if (single) return { style: { opacity: (side === 'A') === p < 0.5 ? 1 : 0 }, line: { background: color, clipPath: p < 0.5 ? side2(cover, true) : side2(1 - clear, false) } };
			if (side === 'A') return { style: {}, overlay: color, overlayOpacity: 1, overlayStyle: { clipPath: side2(cover, true) } };
			return p < 0.5 ? { style: { opacity: 0 } } : { style: {}, overlay: color, overlayOpacity: 1, overlayStyle: { clipPath: side2(1 - clear, false) } };
		}
		case 'card_over': {
			// The next picture slides over the last one like a card; the last one steps back.
			if (side === 'A') return { style: { transform: `scale(${1 - 0.09 * p})`, filter: `brightness(${1 - 0.5 * p})`, borderRadius: p > 0 ? 0.02 * H : 0, overflow: 'hidden' } };
			return { style: { transform: `translate(${-sx * (1 - p) * W}px, ${-sy * (1 - p) * H}px)`, borderRadius: (1 - p) * 0.03 * H, overflow: 'hidden', boxShadow: `0 0 ${0.08 * H}px rgba(0,0,0,${0.6 * (1 - p)})` } };
		}
		case 'cross_zoom': {
			if (side === 'A') return p < 0.5 ? { style: { transform: `scale(${1 + p * 6})`, filter: `blur(${(p * 40).toFixed(1)}px)` } } : { style: { opacity: 0 } };
			return p >= 0.5 ? { style: { transform: `scale(${1 + (1 - p) * 6})`, filter: `blur(${((1 - p) * 40).toFixed(1)}px)` } } : { style: { opacity: 0 } };
		}
		case 'light_leak': {
			// The light is brightest where one picture gives way to the other, so the change itself is never seen.
			const light: Pick<TStyle, 'overlay' | 'overlayOpacity' | 'overlayStyle'> = { overlay: leakLight(p, String(t.params.color ?? 'Warm')), overlayOpacity: 1, overlayStyle: { mixBlendMode: 'screen' } };
			if (single) return side === 'B' ? { style: { opacity: clamp(p * 2.4 - 0.7, 0, 1) }, ...light } : { style: { opacity: clamp(1.7 - p * 2.4, 0, 1) }, ...light };
			return side === 'A' ? (p < 0.58 ? { style: {}, ...(p < 0.42 ? light : {}) } : { style: { opacity: 0 } }) : p < 0.42 ? { style: { opacity: 0 } } : { style: { opacity: smooth(0.42, 0.58, p) }, ...light };
		}
		case 'glitch': {
			// Hits hardest at the change and flickers back once.
			const a = single ? (side === 'B' ? 1 - p : p) : 1 - Math.abs(p - 0.5) * 2, mine = single ? a < 0.92 : (side === 'A') === (p < 0.5 !== (Math.abs(p - 0.5) < 0.16 && frame % 4 === 1));
			return { style: mine ? {} : { opacity: 0 }, filter: mine && a > 0.04 ? glitchCut(a ** 1.6, W, H, frame) : undefined };
		}
		case 'defocus': {
			// Out of focus, and into focus on the next picture.
			const q = single ? (side === 'B' ? 1 - p : p) : side === 'A' ? smooth(0, 0.55, p) : 1 - smooth(0.45, 1, p), b = q * 0.034 * Math.min(W, H);
			return { style: { opacity: single ? 1 - q : side === 'B' ? smooth(0.32, 0.68, p) : 1, transform: q > 0 ? `scale(${1 + q * 0.09})` : undefined, filter: b > 0.3 ? `blur(${b.toFixed(1)}px) brightness(${1 + q * 0.16})` : undefined } };
		}
		case 'spin': {
			const way = t.params.direction === 'right' ? 1 : -1, q = side === 'A' ? Math.min(1, p * 2) : Math.max(-1, p * 2 - 2), turn = way * q * 42, rad = (Math.abs(turn) * Math.PI) / 180, b = Math.sin(clamp(p, 0, 1) * Math.PI) * 0.014 * Math.min(W, H);
			// As large as it has to be to fill the frame at this angle.
			const cover = Math.cos(rad) + (Math.max(W, H) / Math.min(W, H)) * Math.sin(rad), seen = single || (side === 'A') === p < 0.5;
			return { style: { opacity: seen ? (single ? 1 - Math.abs(q) : 1) : 0, transform: `rotate(${turn.toFixed(3)}deg) scale(${cover.toFixed(4)})`, filter: b > 0.4 ? `blur(${b.toFixed(1)}px)` : undefined } };
		}
		case 'mosaic': {
			const a = single ? (side === 'B' ? 1 - p : p) : 1 - Math.abs(p - 0.5) * 2;
			return { style: { opacity: single ? 1 - a : side === 'B' ? smooth(0.4, 0.6, p) : 1 }, filter: mosaicCut(a ** 1.5, W, H) };
		}
		case 'additive_dissolve':
			return side === 'B' ? { style: { opacity: p, mixBlendMode: single ? undefined : 'plus-lighter' } } : { style: { opacity: single ? 1 - p : 1 - Math.max(0, p - 0.5) * 2 } };
		case 'film_dissolve':
			return side === 'B' ? { style: { opacity: Math.pow(p, 0.8) } } : single ? { style: { opacity: 1 - p } } : { style: {} };
		case 'cross_dissolve':
		case 'morph_cut':
		default:
			return side === 'B' ? { style: { opacity: p } } : single ? { style: { opacity: 1 - p } } : { style: {} };
	}
}

/** Combined transition styling of a clip at local time lt. */
function transitionAt(c: Clip, w: Windows, lt: number, W: number, H: number, frame: number): TStyle | null {
	if (w.headWin && c.tIn && lt >= w.headWin[0] && lt < w.headWin[1]) {
		const p = (lt - w.headWin[0]) / (w.headWin[1] - w.headWin[0]);
		return transitionStyle(c.tIn, 'B', paced(c.tIn, p), W, H, !w.prev, frame);
	}
	if (w.tailWin && lt >= w.tailWin[0] && lt < w.tailWin[1]) {
		const t = w.next?.tIn ?? c.tOut!;
		const p = (lt - w.tailWin[0]) / (w.tailWin[1] - w.tailWin[0]);
		return transitionStyle(t, 'A', paced(t, p), W, H, !w.next?.tIn, frame);
	}
	return null;
}

// ------------------------------------------------------------------ Lumetri (an SVG filter: tone curve per channel + colour matrix)
const LOOKS: Record<string, Partial<Record<string, number | number[]>>> = {
	'Warm Film': { temperature: 22, faded: 18, contrast: 8, creativeSat: 92 },
	'Cool Teal': { temperature: -22, tint: -6, creativeSat: 95 },
	'Bleach Bypass': { creativeSat: 55, contrast: 35, highlights: -10 },
	'Mono Contrast': { creativeSat: 0, contrast: 30 },
	'Faded Pastel': { faded: 38, creativeSat: 80, contrast: -12 },
	'Teal & Orange': { shadowTint: [-0.6, -0.35], highlightTint: [0.55, 0.3], creativeSat: 112, contrast: 10 },
	'Night Blue': { temperature: -45, exposure: -0.5, creativeSat: 85 },
};
const hueVec = (w: number[]): [number, number, number] => {
	const [x = 0, y = 0] = w;
	const m = Math.min(1, Math.hypot(x, y));
	if (m < 1e-4) return [0, 0, 0];
	const a = Math.atan2(y, x);
	return [Math.cos(a) * m, Math.cos(a - (2 * Math.PI) / 3) * m, Math.cos(a + (2 * Math.PI) / 3) * m];
};
/** Piecewise-linear curve through [x0,y0,x1,y1,…] (points 0..1). */
const curve = (pts: number[], x: number) => {
	if (!pts || pts.length < 4) return x;
	const xs: [number, number][] = [];
	for (let i = 0; i + 1 < pts.length; i += 2) xs.push([pts[i], pts[i + 1]]);
	xs.sort((a, b) => a[0] - b[0]);
	if (x <= xs[0][0]) return xs[0][1];
	for (let i = 0; i < xs.length - 1; i++) if (x <= xs[i + 1][0]) { const [x0, y0] = xs[i], [x1, y1] = xs[i + 1]; return y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-6, x1 - x0); }
	return xs[xs.length - 1][1];
};

export function lumetriTables(v: (k: string) => any) {
	const look = String(v('look') ?? 'None');
	const k = (Number(v('intensity') ?? 100) / 100);
	const L = LOOKS[look] ?? {};
	const g = (key: string, d = 0): number => Number(v(key) ?? d) + (typeof L[key] === 'number' ? ((L[key] as number) - (key === 'creativeSat' ? 100 : 0)) * k : 0);
	const gv = (key: string): number[] => { const base = (v(key) as number[]) ?? [0, 0]; const lk = L[key] as number[] | undefined; return lk ? [base[0] + lk[0] * k, base[1] + lk[1] * k] : base; };
	const exposure = g('exposure'), contrast = g('contrast') / 100, hi = g('highlights') / 100, sh = g('shadows') / 100, wh = g('whites') / 100, bl = g('blacks') / 100, faded = g('faded') / 100;
	const lS = g('lumaShadows') / 100, lM = g('lumaMidtones') / 100, lH = g('lumaHighlights') / 100;
	const wS = hueVec(v('wheelShadows') ?? [0, 0]), wM = hueVec(v('wheelMidtones') ?? [0, 0]), wHh = hueVec(v('wheelHighlights') ?? [0, 0]);
	const tS = hueVec(gv('shadowTint')), tH = hueVec(gv('highlightTint'));
	const cm = (v('curveMaster') as number[]) ?? [0, 0, 1, 1], cr = (v('curveR') as number[]) ?? [0, 0, 1, 1], cg = (v('curveG') as number[]) ?? [0, 0, 1, 1], cb = (v('curveB') as number[]) ?? [0, 0, 1, 1];
	const N = 33;
	const tables: [number[], number[], number[]] = [[], [], []];
	for (let i = 0; i < N; i++) {
		const x = i / (N - 1);
		let y = x * Math.pow(2, exposure);
		y = (y - 0.5) * (1 + contrast) + 0.5;
		y += hi * 0.3 * smooth(0.45, 1, y) + sh * 0.3 * (1 - smooth(0, 0.55, y));
		y += wh * 0.18 * y + bl * 0.18 * (1 - y);
		y += lS * 0.25 * (1 - smooth(0, 0.5, y)) + lM * 0.25 * Math.exp(-((y - 0.5) ** 2) / 0.05) + lH * 0.25 * smooth(0.5, 1, y);
		y = y * (1 - faded * 0.25) + faded * 0.12;
		y = curve(cm, clamp(y, 0, 1));
		const wsh = 1 - smooth(0, 0.5, y), wmid = Math.exp(-((y - 0.5) ** 2) / 0.05), whi = smooth(0.5, 1, y);
		const chan = [cr, cg, cb];
		for (let c = 0; c < 3; c++) {
			const yc = y + 0.12 * (wS[c] * wsh + wM[c] * wmid + wHh[c] * whi) + 0.08 * (tS[c] * wsh + tH[c] * whi);
			tables[c].push(Math.round(clamp(curve(chan[c], clamp(yc, 0, 1)), 0, 1) * 1000) / 1000);
		}
	}
	const temp = g('temperature') / 100, tint = g('tint') / 100;
	const sat = (g('saturation', 100) / 100) * (g('creativeSat', 100) / 100) * (1 + g('vibrance') / 200);
	return { tables, temp, tint, sat, vignette: { amount: g('vignette'), mid: g('vigMidpoint', 50), round: g('vigRoundness'), feather: g('vigFeather', 50) } };
}

const vignetteBg = (amount: number, mid: number, round: number, feather: number, scale = 1) => {
	const a = clamp(Math.abs(amount) * scale, 0, 1);
	if (a < 0.005) return null;
	const inner = clamp(mid - feather * 0.45, 0, 99);
	const outer = clamp(mid + feather * 0.55 + 20, inner + 1, 160);
	const color = amount < 0 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
	return `radial-gradient(${round > 0 ? 'circle' : 'ellipse'} at 50% 50%, transparent ${inner}%, ${color} ${outer}%)`;
};

// ------------------------------------------------------------------ effect stack
interface FxCtx { W: number; H: number; lt: number; frame: number; fps: number; clip: Clip; uid: string; seqTime: number; item?: Item }
const Fill: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode }> = ({ style, children }) => <div style={{ position: 'absolute', inset: 0, ...style }}>{children}</div>;

/** Where the whole of a recording lies in the frame, before Motion. */
function placeOf(it: Item, c: Clip, W: number, H: number) { const kx = W / it.width!, ky = H / it.height!, k = c.fit === 'none' ? 1 : c.fit === 'fill' ? Math.max(kx, ky) : Math.min(kx, ky), w = c.fit === 'stretch' ? W : it.width! * k, h = c.fit === 'stretch' ? H : it.height! * k; return { x: (W - w) / 2, y: (H - h) / 2, w, h }; }

/** All pieces that were cut from one steadied clip are enlarged alike, or the picture would jump a little at every cut. */
const SteadyClip: React.FC<Omit<React.ComponentProps<typeof Steady>, 'from' | 'to'>> = (p) => {
	const { seq } = useSeq(), [from, to] = useMemo(() => { const like = seq.videoTracks.flatMap((t) => t.clips).filter((c) => c.effects.some((e) => e.type === 'steady' && e.params.file === p.src)); return [Math.min(...like.map((c) => c.srcIn)), Math.max(...like.map((c) => c.srcIn + c.duration * c.speed))]; }, [seq, p.src]);
	return <Steady {...p} from={Number.isFinite(from) ? from : p.seconds} to={Number.isFinite(to) ? to : p.seconds} />;
};

/** Wraps `child` in one effect. Unknown or audio effects pass through. */
function applyEffect(e: Effect, child: React.ReactNode, x: FxCtx): React.ReactNode {
	if (!e.enabled) return child;
	const { W, H, lt } = x;
	const P = <T,>(k: string) => param<T>(e, k, lt, W, H);
	const id = `fx-${x.uid}-${e.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
	switch (e.type) {
		case 'gaussian_blur': {
			const b = P<number>('blurriness') / 2;
			if (b < 0.05) return child;
			const dim = P<string>('dimensions');
			const rep = P<boolean>('repeatEdge');
			const std = dim === 'Horizontal' ? `${b} 0` : dim === 'Vertical' ? `0 ${b}` : `${b} ${b}`;
			if (!rep && dim === 'Horizontal and Vertical') return <Fill style={{ filter: `blur(${b.toFixed(2)}px)` }}>{child}</Fill>;
			return (
				<Fill style={{ filter: `url(#${id})` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						{/* Chromium ignores feGaussianBlur edgeMode="duplicate" on HTML filters; un-premultiplying via
						    feComponentTransfer normalizes out-of-bounds zero-alpha weight, then clips back to SourceAlpha. */}
						<filter id={id} x={rep ? '0%' : '-20%'} y={rep ? '0%' : '-20%'} width={rep ? '100%' : '140%'} height={rep ? '100%' : '140%'} colorInterpolationFilters="sRGB">
							<feGaussianBlur in="SourceGraphic" stdDeviation={std} result="b" />
							{rep ? <>
								<feComponentTransfer in="b" result="solid"><feFuncA type="linear" slope="0" intercept="1" /></feComponentTransfer>
								<feComposite in="solid" in2="SourceAlpha" operator="in" />
							</> : null}
						</filter>
					</svg>
					{child}
				</Fill>
			);
		}
		case 'directional_blur': {
			const len = P<number>('length') / 2, deg = P<number>('direction'), a = (deg * Math.PI) / 180;
			if (len < 0.05) return child;
			const rep = P<boolean>('repeatEdge');
			return (
				<Fill style={{ filter: `url(#${id})` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						<filter id={id} x={rep ? '0%' : '-20%'} y={rep ? '0%' : '-20%'} width={rep ? '100%' : '140%'} height={rep ? '100%' : '140%'} colorInterpolationFilters="sRGB">
							<feGaussianBlur in="SourceGraphic" stdDeviation={`${Math.abs(Math.sin(a)) * len} ${Math.abs(Math.cos(a)) * len}`} result="b" />
							{rep ? <>
								<feComponentTransfer in="b" result="solid"><feFuncA type="linear" slope="0" intercept="1" /></feComponentTransfer>
								<feComposite in="solid" in2="SourceAlpha" operator="in" />
							</> : null}
						</filter>
					</svg>
					{child}
				</Fill>
			);
		}
		case 'sharpen': {
			const s = (P<number>('amount') / 100) * 0.6;
			if (s < 0.005) return child;
			return <Fill style={{ filter: `url(#${id})` }}><svg width={0} height={0} style={{ position: 'absolute' }}><filter id={id} colorInterpolationFilters="sRGB"><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={`0 ${-s} 0 ${-s} ${1 + 4 * s} ${-s} 0 ${-s} 0`} /></filter></svg>{child}</Fill>;
		}
		case 'brightness_contrast':
			return <Fill style={{ filter: `brightness(${1 + P<number>('brightness') / 100}) contrast(${1 + P<number>('contrast') / 100})` }}>{child}</Fill>;
		case 'hue_saturation':
			return <Fill style={{ filter: `hue-rotate(${P<number>('hue')}deg) saturate(${P<number>('saturation') / 100}) brightness(${1 + P<number>('lightness') / 100})` }}>{child}</Fill>;
		case 'black_white':
			return <Fill style={{ filter: `grayscale(${P<number>('amount') / 100})` }}>{child}</Fill>;
		case 'invert':
			return <Fill style={{ filter: `invert(${1 - P<number>('blend') / 100})` }}>{child}</Fill>;
		case 'lumetri': {
			const L = lumetriTables((k) => P(k));
			const { tables, temp, tint, sat } = L;
			const rr = 1 + 0.14 * temp, bb = 1 - 0.14 * temp, gg = 1 - 0.1 * tint;
			const vg = vignetteBg(L.vignette.amount, L.vignette.mid, L.vignette.round, L.vignette.feather, 0.2);
			return (
				<Fill style={{ filter: `url(#${id})` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						<filter id={id} colorInterpolationFilters="sRGB">
							<feComponentTransfer>
								<feFuncR type="table" tableValues={tables[0].join(' ')} />
								<feFuncG type="table" tableValues={tables[1].join(' ')} />
								<feFuncB type="table" tableValues={tables[2].join(' ')} />
							</feComponentTransfer>
							<feColorMatrix type="matrix" values={`${rr} 0 0 0 0  0 ${gg} 0 0 0  0 0 ${bb} 0 0  0 0 0 1 0`} />
							<feColorMatrix type="saturate" values={String(clamp(sat, 0, 4))} />
						</filter>
					</svg>
					{child}
					{vg ? <Fill style={{ background: vg, pointerEvents: 'none' }} /> : null}
				</Fill>
			);
		}
		case 'tint': {
			const b = P<string>('black'), w = P<string>('white'), amt = P<number>('amount') / 100;
			const h = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255;
			return (
				<Fill style={{ filter: `url(#${id})` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						<filter id={id} colorInterpolationFilters="sRGB">
							<feColorMatrix in="SourceGraphic" type="matrix" values="0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0 0 0 1 0" result="g" />
							<feComponentTransfer in="g" result="t">
								<feFuncR type="table" tableValues={`${h(b, 0)} ${h(w, 0)}`} /><feFuncG type="table" tableValues={`${h(b, 1)} ${h(w, 1)}`} /><feFuncB type="table" tableValues={`${h(b, 2)} ${h(w, 2)}`} />
							</feComponentTransfer>
							<feComposite in="t" in2="SourceGraphic" operator="arithmetic" k1="0" k2={amt} k3={1 - amt} k4="0" />
						</filter>
					</svg>
					{child}
				</Fill>
			);
		}
		case 'posterize': {
			const n = Math.round(clamp(P<number>('levels'), 2, 32));
			const tv = Array.from({ length: n }, (_, i) => (i / (n - 1)).toFixed(3)).join(' ');
			return <Fill style={{ filter: `url(#${id})` }}><svg width={0} height={0} style={{ position: 'absolute' }}><filter id={id} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncR type="discrete" tableValues={tv} /><feFuncG type="discrete" tableValues={tv} /><feFuncB type="discrete" tableValues={tv} /></feComponentTransfer></filter></svg>{child}</Fill>;
		}
		case 'find_edges':
		case 'emboss': {
			const blend = P<number>('blend') / 100;
			const r = e.type === 'emboss' ? P<number>('relief') : 1;
			const kernel = e.type === 'emboss' ? `${-r} ${-r} 0 ${-r} 1 ${r} 0 ${r} ${r}` : '-1 -1 -1 -1 8 -1 -1 -1 -1';
			const inv = e.type === 'find_edges' && P<boolean>('invert');
			return (
				<Fill style={{ filter: `url(#${id})${e.type === 'find_edges' && !inv ? ' invert(1)' : ''}` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						<filter id={id} colorInterpolationFilters="sRGB"><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={kernel} bias={e.type === 'emboss' ? 0.5 : 0} result="k" /><feComposite in="k" in2="SourceGraphic" operator="arithmetic" k1="0" k2={1 - blend} k3={blend} k4="0" /></filter>
					</svg>
					{child}
				</Fill>
			);
		}
		case 'glow': {
			const rad = P<number>('radius') / 2, it = P<number>('intensity') / 100;
			return <Fill style={{ filter: `url(#${id})` }}><svg width={0} height={0} style={{ position: 'absolute' }}><filter id={id} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={rad} result="b" /><feComponentTransfer in="b" result="bb"><feFuncR type="linear" slope={it} /><feFuncG type="linear" slope={it} /><feFuncB type="linear" slope={it} /></feComponentTransfer><feBlend in="SourceGraphic" in2="bb" mode="screen" /></filter></svg>{child}</Fill>;
		}
		case 'drop_shadow': {
			const a = (P<number>('direction') * Math.PI) / 180, d = P<number>('distance'), op = P<number>('opacity') / 100, c = P<string>('color');
			const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);
			return <Fill style={{ filter: `drop-shadow(${(Math.sin(a) * d).toFixed(1)}px ${(-Math.cos(a) * d).toFixed(1)}px ${(P<number>('softness') / 2).toFixed(1)}px rgba(${rgb.join(',')},${op}))` }}>{child}</Fill>;
		}
		case 'basic_3d':
			return <Fill style={{ transform: `perspective(${W * 1.5}px) translateZ(${-P<number>('distance') * 8}px) rotateY(${P<number>('swivel')}deg) rotateX(${P<number>('tilt')}deg)` }}>{child}</Fill>;
		case 'transform': {
			const [ax, ay] = P<number[]>('anchor'), [px, py] = P<number[]>('position'), s = P<number>('scale') / 100;
			return <Fill style={{ transformOrigin: `${ax}px ${ay}px`, transform: `translate(${px - ax}px, ${py - ay}px) rotate(${P<number>('rotation')}deg) skewX(${P<number>('skew')}deg) scale(${s})`, opacity: P<number>('opacity') / 100 }}>{child}</Fill>;
		}
		case 'crop': {
			const l = P<number>('left'), t = P<number>('top'), r = P<number>('right'), b = P<number>('bottom'), fe = P<number>('feather');
			if (l + t + r + b < 0.01) return child;
			if (fe < 0.05) return <Fill style={{ clipPath: `inset(${t}% ${r}% ${b}% ${l}%)` }}>{child}</Fill>;
			// Extend uncropped edges far outside the canvas so Edge Feather only softens sides that are actually cropped, matching Premiere.
			const pad = fe * 3;
			const x0 = l > 0.01 ? (l / 100) * W : -pad;
			const y0 = t > 0.01 ? (t / 100) * H : -pad;
			const x1 = r > 0.01 ? (1 - r / 100) * W : W + pad;
			const y1 = b > 0.01 ? (1 - b / 100) * H : H + pad;
			if (x1 <= x0 || y1 <= y0) return <Fill style={{ opacity: 0 }}>{child}</Fill>;
			const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'><defs><filter id='f' filterUnits='userSpaceOnUse' x='${-pad * 2}' y='${-pad * 2}' width='${W + pad * 4}' height='${H + pad * 4}'><feGaussianBlur stdDeviation='${(fe / 2).toFixed(2)}'/></filter></defs><rect x='${x0.toFixed(1)}' y='${y0.toFixed(1)}' width='${(x1 - x0).toFixed(1)}' height='${(y1 - y0).toFixed(1)}' fill='white' filter='url(%23f)'/></svg>`;
			const url = `url("data:image/svg+xml;utf8,${svg.replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`;
			return <Fill style={{ WebkitMaskImage: url, maskImage: url, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }}>{child}</Fill>;
		}
		case 'horizontal_flip':
			return <Fill style={{ transform: 'scaleX(-1)' }}>{child}</Fill>;
		case 'vertical_flip':
			return <Fill style={{ transform: 'scaleY(-1)' }}>{child}</Fill>;
		case 'color_key': {
			// True chroma keying via excess key channel E = key - max(other1, other2), computed cleanly in SVG with A=1:
			//   maxOther = lighten(chA, chB), invExcess = clamp(maxOther - chKey + 1, 0, 1) = 1 - E.
			// Spill suppression clamps the key channel toward maxOther using darken(SourceGraphic, clampColor), preserving whites/skin/neutral tones.
			const blue = P<string>('keyColor') === 'Blue';
			const tol = clamp(P<number>('threshold'), 0, 100) / 100;
			const ped = clamp(P<number>('pedestal'), 0, 100) / 100;
			const soft = clamp(P<number>('softness'), 0, 100) / 100;
			const choke = clamp(P<number>('choke'), -20, 20);
			const spill = clamp(P<number>('spill'), 0, 100) / 100;
			const lo = (1 - tol) * 0.42 * (1 - ped * 0.65);
			const hi = lo + 0.02 + soft * 0.3;
			const slope = 1 / Math.max(0.005, hi - lo);
			const intercept = -(1 - hi) * slope;
			const chR = '1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1';
			const chG = '0 1 0 0 0  0 1 0 0 0  0 1 0 0 0  0 0 0 0 1';
			const chB = '0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 0 1';
			const clampMat = blue
				? '0 0 0 0 1  0 0 0 0 1  1 0 0 0 0  0 0 0 0 1'
				: '0 0 0 0 1  1 0 0 0 0  0 0 0 0 1  0 0 0 0 1';
			return (
				<Fill style={{ filter: `url(#${id})` }}>
					<svg width={0} height={0} style={{ position: 'absolute' }}>
						<filter id={id} colorInterpolationFilters="sRGB">
							<feColorMatrix in="SourceGraphic" type="matrix" values={chR} result="r" />
							<feColorMatrix in="SourceGraphic" type="matrix" values={blue ? chG : chB} result="o2" />
							<feColorMatrix in="SourceGraphic" type="matrix" values={blue ? chB : chG} result="key" />
							<feBlend in="r" in2="o2" mode="lighten" result="maxOther" />
							<feComposite in="maxOther" in2="key" operator="arithmetic" k1="0" k2="1" k3="-1" k4="1" result="invE" />
							<feColorMatrix in="invE" type="matrix" values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${slope.toFixed(4)} 0 0 0 ${intercept.toFixed(4)}`} result="matteRaw" />
							{Math.abs(choke) > 0.1
								? <feMorphology in="matteRaw" operator={choke > 0 ? 'erode' : 'dilate'} radius={Math.abs(choke).toFixed(2)} result="matte" />
								: <feOffset in="matteRaw" dx="0" dy="0" result="matte" />}
							<feComposite in="matte" in2="SourceAlpha" operator="in" result="finalAlpha" />
							<feColorMatrix in="maxOther" type="matrix" values={clampMat} result="clampCol" />
							<feBlend in="SourceGraphic" in2="clampCol" mode="darken" result="despillFull" />
							<feComposite in="despillFull" in2="SourceGraphic" operator="arithmetic" k1="0" k2={spill.toFixed(4)} k3={(1 - spill).toFixed(4)} k4="0" result="despilled" />
							<feComposite in="despilled" in2="finalAlpha" operator="in" />
						</filter>
					</svg>
					{child}
				</Fill>
			);
		}
		case 'linear_wipe': {
			const c = P<number>('completion');
			if (c <= 0.01) return child;
			const f = (P<number>('feather') / Math.max(W, H)) * 100;
			const g = `linear-gradient(${P<number>('angle') + 180}deg, transparent ${c}%, #000 ${Math.min(100, c + f)}%)`;
			return <Fill style={{ WebkitMaskImage: g, maskImage: g }}>{child}</Fill>;
		}
		case 'mask': {
			const [rx, ry, rw, rh] = P<number[]>('rect');
			const ex = P<number>('expansion'), fe = P<number>('feather'), op = P<number>('opacity') / 100, inv = P<boolean>('inverted');
			const x0 = rx * W - ex, y0 = ry * H - ex, w0 = Math.max(1, rw * W + 2 * ex), h0 = Math.max(1, rh * H + 2 * ex);
			const shape = P<string>('shape') === 'Rectangle' ? `<rect x='${x0}' y='${y0}' width='${w0}' height='${h0}' fill='${inv ? 'black' : 'white'}' filter='url(%23f)'/>` : `<ellipse cx='${x0 + w0 / 2}' cy='${y0 + h0 / 2}' rx='${w0 / 2}' ry='${h0 / 2}' fill='${inv ? 'black' : 'white'}' filter='url(%23f)'/>`;
			const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'><defs><filter id='f' x='-50%' y='-50%' width='200%' height='200%'><feGaussianBlur stdDeviation='${fe / 2}'/></filter><mask id='m'><rect width='100%' height='100%' fill='${inv ? 'white' : 'black'}'/>${shape}</mask></defs><rect width='100%' height='100%' fill='rgba(255,255,255,${op})' mask='url(%23m)'/></svg>`;
			const url = `url("data:image/svg+xml;utf8,${svg.replace(/"/g, "'").replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`;
			return <Fill style={{ WebkitMaskImage: url, maskImage: url, WebkitMaskSize: '100% 100%', maskSize: '100% 100%', maskMode: 'luminance' as never }}>{child}</Fill>;
		}
		case 'vignette': {
			const bg = vignetteBg(P<number>('amount') * -1, P<number>('midpoint'), P<number>('roundness'), P<number>('feather'), 0.01);
			return <Fill>{child}{bg ? <Fill style={{ background: bg }} /> : null}</Fill>;
		}
		case 'noise': {
			const a = P<number>('amount') / 100;
			if (a < 0.005) return child;
			const color = P<boolean>('color');
			return (
				<Fill>
					{child}
					<svg width={W} height={H} style={{ position: 'absolute', inset: 0, opacity: a * 0.6, mixBlendMode: 'overlay' }}>
						<filter id={id}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={x.frame % 97} />{color ? null : <feColorMatrix type="saturate" values="0" />}</filter>
						<rect width="100%" height="100%" filter={`url(#${id})`} />
					</svg>
				</Fill>
			);
		}
		case 'gradient': {
			const s = P<string>('startColor'), en = P<string>('endColor'), ang = P<number>('angle');
			const bg = P<string>('shape') === 'Radial Ramp' ? `radial-gradient(circle, ${s}, ${en})` : `linear-gradient(${ang}deg, ${s}, ${en})`;
			return <Fill>{child}<Fill style={{ background: bg, opacity: 1 - P<number>('blend') / 100 }} /></Fill>;
		}
		case 'color_matte_fill':
			return <Fill>{child}<Fill style={{ background: P<string>('color'), opacity: P<number>('opacity') / 100 }} /></Fill>;
		case 'steady': {
			const it = x.item, c = x.clip;
			if (!it?.width || !it.height) return child;
			return <SteadyClip src={P<string>('file')} seconds={remappedSourceSec(c, lt, x.fps).srcSec} box={placeOf(it, c, W, H)} frame={{ W, H }} smooth={P<number>('smooth')} most={P<number>('most')}>{child}</SteadyClip>;
		}
		case 'pointer': {
			const it = x.item;
			if (!it?.pointer || !it.width || !it.height) return child;
			const box = placeOf(it, x.clip, W, H);
			return (
				<Fill>
					{child}
					<PointerLayer src={it.pointer} seconds={remappedSourceSec(x.clip, lt, x.fps).srcSec} box={box} lines={it.height} look={{ size: P<number>('size'), smooth: P<number>('smooth'), click: P<string>('click'), color: P<string>('color'), hide: P<boolean>('hide') }} />
				</Fill>
			);
		}
		case 'timecode':
		case 'clip_name': {
			const size = (P<number>('size') / 100) * H;
			const t = e.type === 'timecode' ? (P<string>('source') === 'Clip' ? x.clip.srcIn + lt * x.clip.speed : x.seqTime) : 0;
			const tc = (s: number) => { const f = Math.floor(s * x.fps + 1e-6); const ff = f % x.fps, ss = Math.floor(f / x.fps); return `${String(Math.floor(ss / 3600)).padStart(2, '0')}:${String(Math.floor(ss / 60) % 60).padStart(2, '0')}:${String(ss % 60).padStart(2, '0')}:${String(ff).padStart(2, '0')}`; };
			return (
				<Fill>
					{child}
					<div style={{ position: 'absolute', left: `${P<number>('x')}%`, top: `${P<number>('y')}%`, transform: 'translate(-50%,-50%)', font: `600 ${size}px 'JetBrains Mono', monospace`, color: '#fff', background: 'rgba(0,0,0,0.7)', padding: `${size * 0.1}px ${size * 0.3}px`, whiteSpace: 'nowrap' }}>
						{e.type === 'timecode' ? tc(t) : x.clip.name}
					</div>
				</Fill>
			);
		}
		default:
			return drawFx(e.type, child, { W, H, lt, frame: x.frame, id, P }) ?? child;
	}
}

// ------------------------------------------------------------------ zoom (camera) and mood: adjustment-layer effects carried over from v1
type R4 = { x: number; y: number; w: number; h: number };
const FULL: R4 = { x: 0, y: 0, w: 100, h: 100 };
const lerpR = (a: R4, b: R4, t: number): R4 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t });
const snapEase = (t: number) => { // bezier(0.2, 0, 0, 1), solved numerically
	let lo = 0, hi = 1;
	for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; const x = 3 * (1 - m) * (1 - m) * m * 0.2 + m * m * m; if (x < t) lo = m; else hi = m; }
	const m = (lo + hi) / 2;
	return 3 * (1 - m) * m * m + m * m * m;
};
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const toR4 = (a: number[] | undefined, d: R4): R4 => (a && a.length === 4 ? { x: a[0] * 100, y: a[1] * 100, w: a[2] * 100, h: a[3] * 100 } : d);

type CameraState = { view: R4; tilt: number };
const NO_CAMERA: CameraState = { view: FULL, tilt: 0 };
const isFullFrame = (a: number[] | undefined) => !a || a.length !== 4 || (Math.abs(a[0]) < 1e-6 && Math.abs(a[1]) < 1e-6 && Math.abs(a[2] - 1) < 1e-6 && Math.abs(a[3] - 1) < 1e-6);

/**
 * One zoom's view at frame f. `base` is what the camera shows without this zoom (the zooms below it, else full frame):
 * a zoom that starts "from full frame" (the default) eases in from the base and back out to it, so a zoom placed over
 * another zoom hands the camera over instead of multiplying. With no zoom below, base is full frame: unchanged behaviour.
 */
function zoomView(e: Effect, f: number, durF: number, W: number, H: number, lt: number, base: CameraState = NO_CAMERA) {
	const to = toR4(param<number[]>(e, 'to', lt, W, H), { x: 30, y: 30, w: 40, h: 40 });
	const fromParam = param<number[]>(e, 'from', lt, W, H);
	const from = isFullFrame(fromParam) ? base.view : toR4(fromParam, FULL);
	const inF = Math.max(1, Math.round(param<number>(e, 'inFrames', lt, W, H)));
	const outF = Math.max(0, Math.round(param<number>(e, 'outFrames', lt, W, H)));
	const tilt = param<number>(e, 'tilt', lt, W, H);
	const holdEnd = Math.max(inF, durF - outF);
	if (f < inF) { const p = snapEase(clamp(f / inF, 0, 1)); return { view: lerpR(from, to, p), tilt: base.tilt + (tilt - base.tilt) * p }; }
	if (f < holdEnd || outF === 0) return { view: to, tilt };
	const p = inOutCubic(clamp((f - holdEnd) / Math.max(1, outF), 0, 1));
	return { view: lerpR(to, base.view, p), tilt: tilt + (base.tilt - tilt) * p };
}

/**
 * The sequence's ONE camera at time t: the top-most active zoom owns it, layered over whatever the zooms below it
 * show (recursively), so overlapping zooms hand over smoothly and never multiply. `below` limits the search to tracks
 * under that index. The renderer, the Program monitor's drag mapping (cameraViewAt) and the AI's checks all use this.
 */
export function resolveCamera(seq: Sequence, items: Map<string, Item>, t: number, below = seq.videoTracks.length): CameraState & { owner: string | null } {
	const fps = seq.fps;
	for (let ti = Math.min(below, seq.videoTracks.length) - 1; ti >= 0; ti--) {
		const track = seq.videoTracks[ti];
		if (track.hidden) continue;
		const c = track.clips.find((k) => k.enabled && isAdjustment(k, items) && t >= k.start - EPS && t < k.start + k.duration - EPS);
		const z = c?.effects.find((e) => e.type === 'zoom' && e.enabled);
		if (!c || !z) continue;
		const base = resolveCamera(seq, items, t, ti);
		const own = zoomView(z, Math.round((t - c.start) * fps), Math.round(c.duration * fps), seq.width, seq.height, t - c.start, base);
		return { ...own, owner: c.id };
	}
	return { ...NO_CAMERA, view: { ...FULL }, owner: null };
}

/** CSS for a camera state; `prev` (the previous frame's view) drives the motion blur. */
function cameraTransform(cur: CameraState, prev: R4, W: number, H: number, firstFrame: boolean) {
	// Where the camera looks: scale to fit the view, centre clamped so the frame never shows past the picture's edge.
	const look = (v: { x: number; y: number; w: number; h: number }) => {
		const s = Math.max(1, Math.min(100 / v.w, 100 / v.h));
		const halfW = W / (2 * s), halfH = H / (2 * s);
		return { s, cx: clamp(((v.x + v.w / 2) / 100) * W, halfW, W - halfW), cy: clamp(((v.y + v.h / 2) / 100) * H, halfH, H - halfH) };
	};
	const { s, cx, cy } = look(cur.view);
	// Motion blur only while the camera actually moves: compare with the previous frame through the same clamp
	// (comparing a clamped centre with an unclamped one made a still, edge-hugging zoom blur for its whole hold).
	const p = look(prev);
	const speed = firstFrame ? 0 : Math.hypot(s * cx - p.s * p.cx, s * cy - p.s * p.cy) + Math.abs(s - p.s) * W * 0.5;
	return { transform: `translate(${W / 2 - s * cx}px, ${H / 2 - s * cy}px) scale(${s})`, tilt: cur.tilt !== 0 ? `perspective(${W * 1.4}px) rotateY(${cur.tilt}deg)` : 'none', blur: Math.min(6, speed * 0.02), scale: s };
}

/** The wrapper an adjustment track puts around everything below it. Identity when no adjustment clip is active, so the tree never changes shape. */
const AdjustmentWrap: React.FC<{ track: Track; children: React.ReactNode }> = ({ track, children }) => {
	const frame = useCurrentFrame();
	const { fps, width: W, height: H } = useVideoConfig();
	const { items, seq } = useSeq();
	const t = frame / fps;
	const c = track.hidden ? undefined : track.clips.find((k) => k.enabled && isAdjustment(k, items) && t >= k.start - EPS && t < k.start + k.duration - EPS);
	if (!c) return <Fill>{children}<Fill /></Fill>;
	const lt = t - c.start;
	const f = frame - fr(c.start, fps);
	const zoom = c.effects.find((e) => e.type === 'zoom' && e.enabled);
	const mood = c.effects.find((e) => e.type === 'mood' && e.enabled);
	// One camera: only the top-most active zoom moves the picture (resolveCamera already layers it over the zooms
	// below), so a lower zoom's wrap stays still while a higher one owns the camera. Moods and other effects still nest.
	const now = zoom ? resolveCamera(seq, items, t) : null;
	const cam = now && now.owner === c.id ? cameraTransform(now, resolveCamera(seq, items, (frame - 1) / fps).view, W, H, f <= 0) : null;
	const blur = cam && cam.blur > 0.4 && param<boolean>(zoom, 'motionBlur', lt, W, H) ? `blur(${cam.blur.toFixed(2)}px)` : undefined;
	const m = mood ? moodEffects([{ kind: String(param(mood, 'kind', lt, W, H)) as Mood['kind'], at: 0, duration: c.duration, intensity: param<number>(mood, 'intensity', lt, W, H), meta: { origin: 'ai', locked: false } }], f, fps, W, c.id) : null;
	let inner: React.ReactNode = children;
	const fx: FxCtx = { W, H, lt, frame, fps, clip: c, uid: c.id, seqTime: t };
	for (const e of c.effects) if (!['zoom', 'mood', 'motion', 'opacity'].includes(e.type)) inner = applyEffect(e, inner, fx);
	const op = param<number>(fixedEffect(c, 'opacity'), 'opacity', lt, W, H);
	if (op <= 0.5) inner = children;
	return (
		<Fill style={{ transform: m?.transform, filter: m?.filter || undefined }}>
			{/* the motion blur sits outside the scale, so the zoomed picture is rasterised at full size (a filter on the scaled
			    element itself blurs at 1x and then enlarges that: soft, low-res zooms) */}
			<Fill style={{ transform: cam?.tilt, transformOrigin: '50% 50%', filter: blur }}>
				<Fill style={{ transform: cam?.transform, transformOrigin: '0 0' }}>
					<CameraScaleContext.Provider value={cam?.scale ?? 1}>{inner}</CameraScaleContext.Provider>
				</Fill>
			</Fill>
			<Fill>{m?.overlays}</Fill>
		</Fill>
	);
};

/** The camera view (in % of the frame) at sequence time t, from the active Zoom adjustment clips. FULL when not zoomed. */
export function cameraViewAt(seq: Sequence, items: Map<string, Item>, t: number): { x: number; y: number; w: number; h: number } {
	return { ...resolveCamera(seq, items, t).view };
}

export const isAdjustment = (c: Clip, items: Map<string, Item>) => !!c.itemId && items.get(c.itemId)?.kind === 'adjustment';

// ------------------------------------------------------------------ clip content
/** Compute exact source time (seconds) for a video clip frame, handling Reverse Speed and Time Remapping curves. */
function remappedSourceSec(clip: Clip, lt: number, fps: number): { srcSec: number; instSpeed: number } {
	const tr = clip.effects.find((e) => e.type === 'time_remapping' && e.enabled);
	if (!tr) {
		const effLt = clip.reverse ? clip.duration - lt : lt;
		return { srcSec: clip.srcIn + effLt * clip.speed, instSpeed: clip.speed };
	}
	// Integrate speed(u) / 100 across [0, lt] (trapezoidal at sequence fps) so speed ramps stay frame-accurate.
	const dt = 1 / Math.max(1, fps);
	const speedAt = (u: number) => Math.max(0.01, (Number(valueAt(tr.params.speed, clamp(u, 0, clip.duration), 100)) / 100) * clip.speed);
	const integrate = (endSec: number) => {
		const clamped = clamp(endSec, 0, clip.duration);
		const steps = Math.max(0, Math.floor(clamped * fps));
		let acc = 0;
		for (let i = 0; i < steps; i++) {
			const s0 = speedAt(i * dt);
			const s1 = speedAt((i + 1) * dt);
			acc += 0.5 * (s0 + s1) * dt;
		}
		const rem = clamped - steps * dt;
		if (rem > 1e-6) acc += 0.5 * (speedAt(steps * dt) + speedAt(clamped)) * rem;
		return acc;
	};
	const total = clip.reverse ? integrate(clip.duration) : 0;
	const offset = integrate(lt);
	return { srcSec: clip.srcIn + (clip.reverse ? Math.max(0, total - offset) : offset), instSpeed: speedAt(lt) };
}

const MediaContent: React.FC<{ item: Item; clip: Clip; pre: number; post: number }> = ({ item, clip, pre, post }) => {
	const frame = useCurrentFrame();
	const { fps, width: W, height: H } = useVideoConfig();
	const src = useAsset(item.path ?? '');
	const fit = clip.fit;
	const box: React.CSSProperties = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: fit === 'fill' ? 'cover' : fit === 'stretch' ? 'fill' : 'contain' };
	if (fit === 'none' && item.width && item.height) Object.assign(box, { left: (W - item.width) / 2, top: (H - item.height) / 2, width: item.width, height: item.height, objectFit: 'fill' });
	if (item.kind === 'image') return <Img src={src} style={box} />;
	if (item.kind === 'video') {
		const hasRemap = clip.effects.some((e) => e.type === 'time_remapping' && e.enabled);
		const blend = (clip.timeInterp === 'frame_blending' || clip.timeInterp === 'optical_flow') && (clip.speed < 0.99 || hasRemap);
		const maxSec = item.duration ? Math.max(0, item.duration - 1 / fps) : 1e6;
		const headDeficit = Math.max(0, pre - clip.srcIn / clip.speed);
		const availTail = item.duration ? Math.max(0, (maxSec - clip.srcIn) / clip.speed) : Infinity;
		const tailNeed = clip.duration + post;
		const tailExceeded = item.duration ? tailNeed > availTail + 0.005 : false;
		if (!clip.reverse && !hasRemap && !blend) {
			if (headDeficit <= 0.005 && !tailExceeded) {
				const startSrc = Math.max(0, clip.srcIn - pre * clip.speed);
				return <Footage src={src} muted trimBefore={fr(startSrc, fps)} playbackRate={clip.speed} style={box} pauseWhenBuffering={false} />;
			}
			// Insufficient media handles on a transition: repeat first/last source frame outside media bounds so video never slips out of sync or flashes black.
			const headF = fr(headDeficit, fps);
			const totalF = Math.max(1, fr(pre + clip.duration + post, fps));
			const mainStartSrc = Math.max(0, clip.srcIn - Math.max(0, pre - headDeficit) * clip.speed);
			const mainEndF = tailExceeded ? Math.min(totalF, Math.max(headF + 1, fr(pre + availTail, fps))) : totalF;
			const lastSrcF = Math.max(0, Math.floor(maxSec * fps));
			return (
				<>
					{headF > 0 ? (
						<RSequence from={0} durationInFrames={headF} layout="absolute-fill">
							<Freeze frame={0}><Footage src={src} muted trimBefore={0} playbackRate={1} style={box} pauseWhenBuffering={false} /></Freeze>
						</RSequence>
					) : null}
					{mainEndF > headF ? (
						<RSequence from={headF} durationInFrames={mainEndF - headF} layout="absolute-fill">
							<Footage src={src} muted trimBefore={fr(mainStartSrc, fps)} playbackRate={clip.speed} style={box} pauseWhenBuffering={false} />
						</RSequence>
					) : null}
					{totalF > mainEndF ? (
						<RSequence from={mainEndF} durationInFrames={totalF - mainEndF} layout="absolute-fill">
							<Freeze frame={0}><Footage src={src} muted trimBefore={lastSrcF} playbackRate={1} style={box} pauseWhenBuffering={false} /></Freeze>
						</RSequence>
					) : null}
				</>
			);
		}
		const lt = frame / fps - pre;
		const { srcSec, instSpeed } = remappedSourceSec(clip, lt, fps);
		const clampedSec = clamp(srcSec, 0, maxSec);
		const exactF = clampedSec * fps;
		if (blend && instSpeed < 0.99) {
			const f0 = Math.max(0, Math.floor(exactF));
			const maxF = item.duration ? Math.max(0, Math.floor(maxSec * fps)) : f0 + 1;
			const f1 = Math.min(maxF, f0 + 1);
			const alpha = clamp(exactF - f0, 0, 1);
			return (
				<>
					<Freeze frame={0}><Footage src={src} muted trimBefore={f0} playbackRate={1} style={box} pauseWhenBuffering={false} /></Freeze>
					{alpha > 0.02 && f1 !== f0 ? (
						<Freeze frame={0}><Footage src={src} muted trimBefore={f1} playbackRate={1} style={{ ...box, opacity: alpha }} pauseWhenBuffering={false} /></Freeze>
					) : null}
				</>
			);
		}
		return <Freeze frame={0}><Footage src={src} muted trimBefore={Math.max(0, Math.round(exactF))} playbackRate={1} style={box} pauseWhenBuffering={false} /></Freeze>;
	}
	return null;
};

const ComponentClip: React.FC<{ clip: Clip; lt: number }> = ({ clip, lt }) => {
	const { fps, width: W, height: H } = useVideoConfig();
	const studio = useStudio();
	const c = clip.component!;
	const drawnIn = c.look === undefined ? studio.look : typeof c.look === 'string' ? getLook(c.look) : c.look;
	const def = REGISTRY[c.component];
	if (!def) return <div style={{ position: 'absolute', left: `${c.box.x}%`, top: `${c.box.y}%`, width: `${c.box.w}%`, height: `${c.box.h}%`, border: '4px dashed #ff2d55', color: '#ff2d55', font: '600 20px Inter' }}>{c.component}: unknown component</div>;
	const parsed = def.props.safeParse(c.props);
	if (!parsed.success) return <div style={{ position: 'absolute', left: `${c.box.x}%`, top: `${c.box.y}%`, width: `${c.box.w}%`, height: `${c.box.h}%`, border: '4px dashed #ff2d55', color: '#ff2d55', font: '600 18px Inter', background: 'rgba(0,0,0,.6)' }}>{c.component}: {parsed.error.issues[0]?.message}</div>;
	const exitF = c.exit?.durationFrames ?? 0;
	const layer: Layer = {
		id: clip.id, component: c.component, props: c.props, box: { ...c.box, rotation: c.box.rotation ?? 0 }, space: c.space, z: 10,
		enter: { at: 0, preset: c.enter.preset as Layer['enter']['preset'], direction: c.enter.direction as Layer['enter']['direction'], durationFrames: c.enter.durationFrames },
		exit: c.exit ? { at: Math.max(0.05, clip.duration - exitF / fps), preset: c.exit.preset as NonNullable<Layer['exit']>['preset'], durationFrames: exitF } : undefined,
		meta: { origin: clip.meta.origin, locked: false },
	};
	const frame = Math.round(lt * fps);
	const m = layerMotion(layer, frame, fps, W, H, drawnIn.flat);
	if (!m.visible) return null;
	const mk = c.motion;
	const mp = mk ? easeBy(clamp(lt / clip.duration, 0, 1), (mk.ease ?? 'inout-expo') as never) : 0;
	const mx = mk ? ((mk.dx ?? 0) * mp * W) / 100 : 0, my = mk ? ((mk.dy ?? 0) * mp * H) / 100 : 0;
	const ms = mk ? 1 + ((mk.scale ?? 1) - 1) * mp : 1, mr = mk ? (mk.rotate ?? 0) * mp : 0, mo = mk ? 1 + ((mk.opacity ?? 1) - 1) * mp : 1;
	const blur = m.blurX > 0.5 || m.blurY > 0.5;
	const fid = `mb-${clip.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
	const Comp = def.Component;
	const graphic = <Comp props={parsed.data} layer={layer} motion={m} frame={frame} time={clip.start + lt} elapsed={lt} length={clip.duration} />;
	return (
		<div style={{ position: 'absolute', left: `${c.box.x}%`, top: `${c.box.y}%`, width: `${c.box.w}%`, height: `${c.box.h}%`, opacity: m.opacity * mo, transform: `translate(${m.tx + mx}px, ${m.ty + my}px) rotate(${(c.box.rotation ?? 0) + m.rotate + mr}deg) scale(${m.scale * ms})`, filter: blur ? `url(#${fid})` : undefined }}>
			{blur ? <svg width={0} height={0} style={{ position: 'absolute' }}><filter id={fid} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={`${m.blurX} ${m.blurY}`} /></filter></svg> : null}
			{c.look ? <StudioProvider look={drawnIn} assetBase={studio.assetBase}><div style={{ display: 'contents', ...filmVars(drawnIn) }}>{graphic}</div></StudioProvider> : graphic}
		</div>
	);
};

export const textCss = (s: Partial<GraphicLayer extends infer G ? G extends { style: infer S } ? S : never : never>): React.CSSProperties => ({
	fontFamily: `'${s.font ?? 'Inter'}', Inter, sans-serif`, fontSize: s.size ?? 96, fontWeight: s.weight ?? 700, fontStyle: s.italic ? 'italic' : 'normal', color: s.color ?? '#fff',
	textAlign: s.align ?? 'center', letterSpacing: `${(s.tracking ?? 0) / 1000}em`, lineHeight: s.leading ?? 1.15, textTransform: s.caps ? 'uppercase' : 'none', textDecoration: s.underline ? 'underline' : 'none',
	WebkitTextStroke: s.stroke && s.stroke.width > 0 ? `${s.stroke.width}px ${s.stroke.color}` : undefined, paintOrder: 'stroke fill',
	textShadow: s.shadow ? `${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.color}` : undefined,
	background: s.background?.color, padding: s.background ? s.background.padding : undefined, borderRadius: s.background?.radius, whiteSpace: 'pre-wrap',
});

export const GraphicContent: React.FC<{ layers: GraphicLayer[] }> = ({ layers }) => (
	<>
		{layers.filter((l) => !l.hidden).map((l) => {
			if (l.type === 'text') {
				const tx = l.style.align === 'left' ? '0' : l.style.align === 'right' ? '-100%' : '-50%';
				return <div key={l.id} data-layer={l.id} style={{ position: 'absolute', left: l.x, top: l.y, transform: `translate(${tx}, -50%)`, width: l.width, ...textCss(l.style) }}>{l.text}</div>;
			}
			return <div key={l.id} data-layer={l.id} style={{ position: 'absolute', left: l.x, top: l.y, width: l.w, height: l.h, background: l.fill, opacity: l.opacity, borderRadius: l.type === 'ellipse' ? '50%' : l.radius, border: l.stroke && l.stroke.width > 0 ? `${l.stroke.width}px solid ${l.stroke.color}` : undefined, boxSizing: 'border-box' }} />;
		})}
	</>
);

/** Renders a matte track's clips as native SVG primitives (Blink skips <foreignObject> inside <mask>). */
const MatteTrackSvg: React.FC<{ track: Track; seqTime: number; W: number; H: number }> = ({ track, seqTime, W, H }) => {
	const { items } = useSeq();
	const assetBase = useAsset('');
	const enc = (p: string) => assetBase + p.split('/').map(encodeURIComponent).join('/');
	return (
		<>
			{track.clips.filter((c) => c.enabled && !isAdjustment(c, items) && seqTime >= c.start - EPS && seqTime < c.start + c.duration - EPS).map((c) => {
				const lt = clamp(seqTime - c.start, 0, c.duration);
				const mo = fixedEffect(c, 'motion');
				let tf: string | undefined;
				if (mo && mo.enabled) {
					const [px, py] = param<number[]>(mo, 'position', lt, W, H);
					const [ax, ay] = param<number[]>(mo, 'anchor', lt, W, H);
					const s = param<number>(mo, 'scale', lt, W, H) / 100;
					const sw = param<boolean>(mo, 'uniform', lt, W, H) ? s : param<number>(mo, 'scaleWidth', lt, W, H) / 100;
					const rot = param<number>(mo, 'rotation', lt, W, H);
					if (Math.abs(px - ax) > 0.01 || Math.abs(py - ay) > 0.01 || Math.abs(s - 1) > 1e-4 || Math.abs(sw - 1) > 1e-4 || Math.abs(rot) > 1e-3) {
						tf = `translate(${px} ${py}) rotate(${rot}) scale(${sw} ${s}) translate(${-ax} ${-ay})`;
					}
				}
				const op = fixedEffect(c, 'opacity');
				const opacity = op && op.enabled ? param<number>(op, 'opacity', lt, W, H) / 100 : 1;
				const item = c.itemId ? items.get(c.itemId) : undefined;
				let inner: React.ReactNode = null;
				if (c.graphic) {
					inner = c.graphic.layers.filter((l) => !l.hidden).map((l) => {
						if (l.type !== 'text') {
							return l.type === 'rect'
								? <rect key={l.id} x={l.x} y={l.y} width={l.w} height={l.h} rx={l.radius} ry={l.radius} fill={l.fill} opacity={l.opacity} stroke={l.stroke?.width ? l.stroke.color : undefined} strokeWidth={l.stroke?.width} />
								: <ellipse key={l.id} cx={l.x + l.w / 2} cy={l.y + l.h / 2} rx={l.w / 2} ry={l.h / 2} fill={l.fill} opacity={l.opacity} stroke={l.stroke?.width ? l.stroke.color : undefined} strokeWidth={l.stroke?.width} />;
						}
						const anchor = l.style.align === 'left' ? 'start' : l.style.align === 'right' ? 'end' : 'middle';
						const lines = (l.style.caps ? l.text.toUpperCase() : l.text).split('\n');
						const lh = l.style.size * (l.style.leading ?? 1.15);
						const startY = l.y - ((lines.length - 1) * lh) / 2;
						return (
							<text key={l.id} x={l.x} y={startY} textAnchor={anchor} dominantBaseline="central" fill={l.style.color}
								fontFamily={`'${l.style.font ?? 'Inter'}', Inter, sans-serif`} fontSize={l.style.size} fontWeight={l.style.weight}
								fontStyle={l.style.italic ? 'italic' : 'normal'} letterSpacing={`${(l.style.tracking ?? 0) / 1000}em`}
								stroke={l.style.stroke?.width ? l.style.stroke.color : undefined} strokeWidth={l.style.stroke?.width} paintOrder="stroke fill">
								{lines.map((ln, idx) => <tspan key={idx} x={l.x} dy={idx === 0 ? 0 : lh}>{ln}</tspan>)}
							</text>
						);
					});
				} else if (item?.kind === 'image' && item.path) {
					const par = c.fit === 'fill' ? 'xMidYMid slice' : c.fit === 'stretch' ? 'none' : 'xMidYMid meet';
					const iw = c.fit === 'none' && item.width ? item.width : W;
					const ih = c.fit === 'none' && item.height ? item.height : H;
					inner = <image href={enc(item.path)} x={(W - iw) / 2} y={(H - ih) / 2} width={iw} height={ih} preserveAspectRatio={par} />;
				} else if (item?.kind === 'color') {
					inner = <rect x={0} y={0} width={W} height={H} fill={item.color ?? '#000'} />;
				} else if (item?.kind === 'black') {
					inner = <rect x={0} y={0} width={W} height={H} fill="#000" />;
				}
				return <g key={`tmc-${track.id}-${c.id}`} transform={tf} opacity={opacity}>{inner}</g>;
			})}
		</>
	);
};

/** Is a film scene on that shows its own words? Captions step aside for it, whether they are a caption track or a clip. */
const saysItself = (seq: Sequence, t: number) => seq.videoTracks.some((v) => !v.hidden && v.clips.some((c) => c.enabled && !!c.component && SPEAKS_FOR_ITSELF.has(c.component.component) && t >= c.start && t < c.start + c.duration));

/** One clip inside its Remotion Sequence (local frame 0 = the clip start minus its transition pre-roll). */
const ClipView: React.FC<{ clip: Clip; track: Track; w: Windows; depth: number }> = ({ clip, track, w, depth }) => {
	const frame = useCurrentFrame();
	const { fps, width: W, height: H } = useVideoConfig();
	const { items, project, seq } = useSeq();
	const lt = frame / fps - w.pre; // seconds from the clip start
	const ltc = clamp(lt, 0, clip.duration);
	const item = clip.itemId ? items.get(clip.itemId) : undefined;
	let content: React.ReactNode = null;
	if (clip.component) content = clip.component.component === 'Captions' && saysItself(seq, clip.start + ltc) ? null : <ComponentClip clip={clip} lt={ltc} />;
	else if (clip.graphic) content = <GraphicContent layers={clip.graphic.layers} />;
	else if (item) {
		if (item.kind === 'video' || item.kind === 'image') content = <MediaContent item={item} clip={clip} pre={w.pre} post={w.post} />;
		else if (item.kind === 'color') content = <Fill style={{ background: item.color ?? '#000' }} />;
		else if (item.kind === 'black') content = <Fill style={{ background: '#000' }} />;
		else if (item.kind === 'sequence' && item.sequenceId && depth < 4) {
			const nested = project.sequences.find((s) => s.id === item.sequenceId);
			if (nested) content = <Nested seq={nested} from={-fr(clip.srcIn - w.pre, fps)} fit={clip.fit} depth={depth + 1} />;
		}
	}
	const fx: FxCtx = { W, H, lt: ltc, frame, fps, clip, uid: `${depth}-${clip.id}`, seqTime: clip.start + lt, item };
	let node: React.ReactNode = <Fill>{content}</Fill>;
	for (const e of clip.effects) if (e.type !== 'motion' && e.type !== 'opacity' && e.type !== 'track_matte_key') node = applyEffect(e, node, fx);
	const mo = fixedEffect(clip, 'motion');
	if (mo && mo.enabled) {
		const [px, py] = param<number[]>(mo, 'position', ltc, W, H), [ax, ay] = param<number[]>(mo, 'anchor', ltc, W, H);
		const s = param<number>(mo, 'scale', ltc, W, H) / 100, sw = param<boolean>(mo, 'uniform', ltc, W, H) ? s : param<number>(mo, 'scaleWidth', ltc, W, H) / 100;
		const rot = param<number>(mo, 'rotation', ltc, W, H);
		if (Math.abs(px - ax) > 0.01 || Math.abs(py - ay) > 0.01 || Math.abs(s - 1) > 1e-4 || Math.abs(sw - 1) > 1e-4 || Math.abs(rot) > 1e-3)
			node = <Fill style={{ transformOrigin: `${ax}px ${ay}px`, transform: `translate(${px - ax}px, ${py - ay}px) rotate(${rot}deg) scale(${sw}, ${s})` }}>{node}</Fill>;
	}
	// Track Matte Key composites in sequence coordinates after Motion so moving the fill slides inside a stationary matte (Premiere behavior).
	const tm = clip.effects.find((e) => e.type === 'track_matte_key' && e.enabled);
	if (tm && depth < 4) {
		const matteName = String(param(tm, 'matte', ltc, W, H));
		const matteTrack = matteName !== 'None' && matteName !== track.id ? seq.videoTracks.find((t) => t.id === matteName) : undefined;
		if (matteTrack) {
			const luma = String(param(tm, 'composite', ltc, W, H)) === 'Matte Luma';
			const rev = Boolean(param(tm, 'reverse', ltc, W, H));
			const mid = `tm-${depth}-${clip.id}-${tm.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
			const matteSvg = <MatteTrackSvg track={matteTrack} seqTime={clip.start + lt} W={W} H={H} />;
			node = (
				<svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'hidden' }}>
					<defs>
						{rev ? (
							<filter id={`${mid}-inv`} filterUnits="userSpaceOnUse" x={0} y={0} width={W} height={H} colorInterpolationFilters="sRGB">
								{luma ? (
									<feComponentTransfer>
										<feFuncR type="table" tableValues="1 0" /><feFuncG type="table" tableValues="1 0" /><feFuncB type="table" tableValues="1 0" />
									</feComponentTransfer>
								) : (
									<>
										<feFlood floodColor="white" floodOpacity="1" result="bg" />
										<feComposite in="bg" in2="SourceAlpha" operator="out" />
									</>
								)}
							</filter>
						) : null}
						<mask id={mid} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H} style={{ maskType: luma ? 'luminance' : 'alpha' }}>
							{rev ? (
								<g filter={`url(#${mid}-inv)`}>
									{luma ? <rect width={W} height={H} fill="black" /> : null}
									{matteSvg}
								</g>
							) : (
								<>
									{luma ? <rect width={W} height={H} fill="black" /> : null}
									{matteSvg}
								</>
							)}
						</mask>
					</defs>
					<foreignObject x={0} y={0} width={W} height={H} mask={`url(#${mid})`}>{node}</foreignObject>
				</svg>
			);
		}
	}
	const op = fixedEffect(clip, 'opacity');
	const opacity = op && op.enabled ? param<number>(op, 'opacity', ltc, W, H) / 100 : 1;
	const blend = op && op.enabled ? String(param(op, 'blend', ltc, W, H)) : 'normal';
	const ts = transitionAt(clip, w, lt, W, H, fr(clip.start + lt, fps));
	const { opacity: tOp, mixBlendMode: tBlend, ...tRest } = ts?.style ?? {};
	const over = { opacity: opacity * ((tOp as number | undefined) ?? 1), mixBlendMode: (tBlend ?? (blend !== 'normal' ? blend : undefined)) as React.CSSProperties['mixBlendMode'] };
	// A picture that comes apart is drawn twice. In the preview the second copy is loaded a moment early, so it is ready when the cut begins.
	const opens = (t?: Transition) => !!t && OUTGOING_ONLY.has(t.type), early = getRemotionEnvironment().isRendering ? 0 : 1.5;
	const twice = !!ts?.other || (!!w.tailWin && opens(w.next?.tIn ?? clip.tOut) && lt >= w.tailWin[0] - early && lt < w.tailWin[1]) || (!!w.headWin && !w.prev && opens(clip.tIn) && lt < w.headWin[1]);
	const veil = ts?.filter, fid = `cut-${depth}-${clip.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
	return (
		<>
		{/* A clip that moves as a whole moves as the frame showed it: what its own scale put outside the frame stays hidden. */}
		<Fill style={{ ...tRest, ...over, overflow: tRest.transform ? 'hidden' : undefined, filter: veil ? `url(#${fid})` : tRest.filter }}>
			{node}
			{ts?.overlay ? <Fill style={{ background: ts.overlay, opacity: ts.overlayOpacity, ...ts.overlayStyle }} /> : null}
		</Fill>
		{twice ? <Fill key="other" style={ts?.other ? { ...ts.other, ...over, overflow: 'hidden' } : { visibility: 'hidden' }}>{node}</Fill> : null}
		{ts?.line ? <Fill key="line" style={ts.line} /> : null}
		{veil ? <CutFilterDefs key="filter" id={fid} of={veil} /> : null}
		</>
	);
};

// ------------------------------------------------------------------ the stack
/** A sequence inside another one looks the way it does on its own: in its own look, and in a frame of its own size that is fitted into this one. */
const Nested: React.FC<{ seq: Sequence; from: number; fit: Clip['fit']; depth: number }> = ({ seq, from, fit, depth }) => {
	const { width: W, height: H } = useVideoConfig(), { look, assetBase } = useStudio(), own = getLook(seq.look), stack = <VideoStack seq={seq} depth={depth} />;
	const inside = own === look ? stack : <StudioProvider look={own} assetBase={assetBase}><div style={{ display: 'contents', ...filmVars(own) }}>{stack}</div></StudioProvider>;
	if (seq.width === W && seq.height === H) return <RSequence from={from} layout="absolute-fill">{inside}</RSequence>;
	const kx = W / seq.width, ky = H / seq.height, k = fit === 'none' ? 1 : fit === 'fill' ? Math.max(kx, ky) : Math.min(kx, ky), [sx, sy] = fit === 'stretch' ? [kx, ky] : [k, k];
	return (
		<div style={{ position: 'absolute', left: (W - seq.width * sx) / 2, top: (H - seq.height * sy) / 2, width: seq.width, height: seq.height, transform: `scale(${sx}, ${sy})`, transformOrigin: '0 0', overflow: 'hidden' }}>
			<RSequence from={from} layout="absolute-fill" width={seq.width} height={seq.height}>{inside}</RSequence>
		</div>
	);
};

export const VideoStack: React.FC<{ seq: Sequence; depth?: number }> = ({ seq, depth = 0 }) => {
	const { fps } = useVideoConfig();
	const { items, project, overlaysOnly } = useSeq();
	// Tracks actively referenced by a Track Matte Key act solely as mattes instead of drawing on top of the sequence.
	const matteTrackIds = new Set<string>();
	for (const tr of seq.videoTracks) {
		if (tr.hidden) continue;
		for (const c of tr.clips) {
			if (!c.enabled) continue;
			for (const e of c.effects) {
				if (e.type === 'track_matte_key' && e.enabled) {
					const m = typeof e.params.matte === 'string' ? e.params.matte : 'None';
					if (m !== 'None' && m !== tr.id) matteTrackIds.add(m);
				}
			}
		}
	}
	let stack: React.ReactNode[] = [];
	seq.videoTracks.forEach((track, ti) => {
		const hasAdj = track.clips.some((c) => isAdjustment(c, items));
		// Overlays-only: no camera or mood. The other NLE has no zoom on its footage, so stage graphics stay where they sit
		// on the unzoomed picture (the .otio manifest lists each zoom with its keyframes).
		if (hasAdj && !overlaysOnly) stack = [<AdjustmentWrap key={`adj-${track.id}`} track={track}>{stack}</AdjustmentWrap>];
		if (track.hidden || matteTrackIds.has(track.id)) return;
		// Later clips draw over earlier ones, except where the earlier one is what opens (split, razor slice).
		const order: Clip[] = [];
		for (const c of track.clips) { const before = c.tIn && OUTGOING_ONLY.has(c.tIn.type) ? order.findIndex((o) => Math.abs(o.start + o.duration - c.start) < EPS) : -1; if (before >= 0) order.splice(before, 0, c); else order.push(c); }
		for (const c of order) {
			if (!c.enabled || isAdjustment(c, items)) continue;
			if (overlaysOnly && !isOverlayClip(c)) continue;
			const w = transitionWindows(track, c);
			const from = fr(c.start - w.pre, fps);
			const dur = Math.max(1, fr(c.start + c.duration + w.post, fps) - from);
			stack.push(
				<RSequence key={`${ti}-${c.id}`} from={from} durationInFrames={dur} layout="absolute-fill" name={c.name || c.id}>
					<ClipView clip={c} track={track} w={w} depth={depth} />
				</RSequence>,
			);
		}
	});
	return <Ctx.Provider value={{ project, items, seq, depth, overlaysOnly }}><Fill>{stack}</Fill></Ctx.Provider>;
};

// ------------------------------------------------------------------ audio (preview)
export const dbToGain = (db: number) => Math.pow(10, db / 20);

/** Linear gain of an audio clip at local time lt: level keyframes + clip gain + track volume, times crossfades. */
export function audioGainAt(track: Track, c: Clip, w: Windows, lt: number): number {
	const vol = fixedEffect(c, 'volume');
	if (vol?.params.bypass === true) return dbToGain(track.volume);
	const level = vol && vol.enabled ? valueAt(vol.params.level, clamp(lt, 0, c.duration), 0 as number) : 0;
	const gain = vol ? Number(vol.params.gain ?? 0) : 0;
	let g = dbToGain(level + gain + track.volume);
	const fade = (t: Transition | undefined, p: number, inc: boolean) => {
		const q = inc ? p : 1 - p;
		if (!t) return 1;
		if (t.type === 'constant_gain') return q;
		if (t.type === 'exponential_fade') return q * q;
		return Math.sin((q * Math.PI) / 2);
	};
	if (w.headWin && c.tIn && lt >= w.headWin[0] && lt < w.headWin[1]) g *= fade(c.tIn, (lt - w.headWin[0]) / (w.headWin[1] - w.headWin[0]), true);
	else if (w.tailWin && lt >= w.tailWin[0] && lt < w.tailWin[1]) g *= fade(w.next?.tIn ?? c.tOut, (lt - w.tailWin[0]) / (w.tailWin[1] - w.tailWin[0]), false);
	return g;
}

const AudioClip: React.FC<{ clip: Clip; track: Track; item: Item; w: Windows; audible: boolean }> = ({ clip, track, item, w, audible }) => {
	const { fps } = useVideoConfig();
	const src = useAsset(item.path ?? '');
	// Clamp transition pre-roll to available head handle so audio never shifts early when srcIn is near 0.
	const headDeficit = Math.max(0, w.pre - clip.srcIn / clip.speed);
	const effPre = w.pre - headDeficit;
	const startSrc = Math.max(0, clip.srcIn - effPre * clip.speed);
	const inner = <Audio src={src} trimBefore={fr(startSrc, fps)} playbackRate={clip.speed} pauseWhenBuffering={false} volume={(f) => (audible ? Math.min(1, audioGainAt(track, clip, w, f / fps - effPre)) : 0)} />;
	return headDeficit > 0.005 ? <RSequence from={fr(headDeficit, fps)} layout="none">{inner}</RSequence> : inner;
};

export const AudioTracks: React.FC<{ seq: Sequence; muteAll?: boolean }> = ({ seq, muteAll }) => {
	const { fps } = useVideoConfig();
	const { items } = useSeq();
	const anySolo = seq.audioTracks.some((t) => t.solo);
	return (
		<>
			{seq.audioTracks.flatMap((track) => {
				const audible = !muteAll && !track.muted && (!anySolo || track.solo);
				return track.clips.filter((c) => c.enabled && c.itemId).map((c) => {
					const item = items.get(c.itemId!);
					if (!item || !item.path || !(item.kind === 'audio' || item.kind === 'video')) return null;
					const w = transitionWindows(track, c);
					const from = fr(c.start - w.pre, fps);
					return (
						<RSequence key={`a-${track.id}-${c.id}`} from={from} durationInFrames={Math.max(1, fr(c.start + c.duration + w.post, fps) - from)} layout="none">
							<AudioClip clip={c} track={track} item={item} w={w} audible={audible} />
						</RSequence>
					);
				});
			})}
		</>
	);
};

// ------------------------------------------------------------------ captions
export const CaptionLayer: React.FC<{ track: CaptionTrack; aside?: [number, number][] }> = ({ track, aside }) => {
	const frame = useCurrentFrame();
	const { fps, height: H } = useVideoConfig();
	const { look } = useStudio();
	const t = frame / fps;
	const seg = track.segments.find((g) => t >= g.start && t < g.end);
	if (!seg || !track.enabled || aside?.some(([from, to]) => t >= from && t < to)) return null;
	const s = track.style, flat = look.flat;
	const pos: React.CSSProperties = s.position === 'top' ? { top: `${s.offset}%` } : s.position === 'middle' ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: `${s.offset}%` };
	return (
		<div style={{ position: 'absolute', left: '6%', right: '6%', display: 'flex', justifyContent: s.align === 'left' ? 'flex-start' : s.align === 'right' ? 'flex-end' : 'center', ...pos }}>
			<div style={{ ...textCss({ ...s, size: s.size || H * 0.055, tracking: s.tracking || (flat ? -25 : 0) }), background: s.background?.color ?? (flat ? 'rgba(18,19,22,0.9)' : 'rgba(0,0,0,0.75)'), padding: s.background?.padding ?? (flat ? `${H * 0.009}px ${H * 0.021}px ${H * 0.012}px` : `${H * 0.006}px ${H * 0.014}px`), borderRadius: s.background?.radius ?? (flat ? H * 0.011 : 6), maxWidth: '100%' }}>{seg.text}</div>
		</div>
	);
};

// ------------------------------------------------------------------ the composition
export interface SequenceVideoProps extends Record<string, unknown> {
	project: Project;
	sequenceId?: string;
	assetBase: string;
	/** preview only: skip the audio elements (exports mix audio with ffmpeg) */
	noAudio?: boolean;
	muteAll?: boolean;
	/** export with captions as a sidecar file instead of burned in */
	hideCaptions?: boolean;
	/** render only captions on a transparent background (used by ffmpeg smart-render chunk overlay) */
	captionsOnly?: boolean;
	/** render only the motion components and graphics on a transparent background, with no camera (the .otio overlay pre-render) */
	overlaysOnly?: boolean;
}

/** Scenes show a recording in a frame of their own; its pointer looks there as it does on the timeline, and stays away if it was taken off there. */
function pointersOf(project: Project, seq: Sequence): Map<string, { src: string; lines: number; look: PointerLook }> {
	const out = new Map<string, { src: string; lines: number; look: PointerLook }>();
	for (const it of project.items) if (it.pointer && it.path && it.height) {
		const e = seq.videoTracks.flatMap((t) => t.clips).filter((c) => c.itemId === it.id).flatMap((c) => c.effects).find((x) => x.type === 'pointer' && x.enabled), P = <T,>(k: string) => param<T>(e, k, 0, seq.width, seq.height);
		if (e) out.set(it.path, { src: it.pointer, lines: it.height, look: { size: P<number>('size'), smooth: P<number>('smooth'), click: P<string>('click'), color: P<string>('color'), hide: P<boolean>('hide') } });
	}
	return out;
}
export const SequenceVideo: React.FC<SequenceVideoProps> = ({ project, sequenceId, assetBase, noAudio, muteAll, hideCaptions, captionsOnly, overlaysOnly }) => {
	const ready = useFontsReady();
	const seq = project.sequences.find((s) => s.id === sequenceId) ?? activeSequence(project);
	const items = new Map(project.items.map((i) => [i.id, i])), pointers = useMemo(() => pointersOf(project, seq), [project, seq]);
	const transparent = captionsOnly || overlaysOnly;
	return (
		<Ctx.Provider value={{ project, items, seq, depth: 0, overlaysOnly }}><PointersContext.Provider value={pointers}>
			<StudioProvider look={seq.look} assetBase={assetBase}>
				<AbsoluteFill style={{ ...filmVars(getLook(seq.look)), backgroundColor: transparent ? 'transparent' : '#000', overflow: 'hidden' }}>
					{ready && !captionsOnly ? <VideoStack seq={seq} /> : null}
					{ready && !hideCaptions && !overlaysOnly ? seq.captionTracks.map((ct) => <CaptionLayer key={ct.id} track={ct} aside={seq.videoTracks.filter((v) => !v.hidden).flatMap((v) => v.clips).filter((c) => c.enabled && c.component && SPEAKS_FOR_ITSELF.has(c.component.component)).map((c) => [c.start, c.start + c.duration])} />) : null}
					{noAudio || transparent ? null : <AudioTracks seq={seq} muteAll={muteAll} />}
				</AbsoluteFill>
			</StudioProvider>
		</PointersContext.Provider></Ctx.Provider>
	);
};

/** The Source Monitor: one item on its own, from 0, with its audio. */
export const SourceVideo: React.FC<{ item: Item; assetBase: string; muted?: boolean }> = ({ item, assetBase, muted }) => {
	const src = assetBase + (item.path ?? '').split('/').map(encodeURIComponent).join('/');
	return (
		<AbsoluteFill style={{ background: '#000' }}>
			{item.kind === 'video' ? <OffthreadVideo src={src} muted={muted} style={{ width: '100%', height: '100%', objectFit: 'contain' }} pauseWhenBuffering={false} /> : null}
			{item.kind === 'image' ? <Img src={src} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : null}
			{item.kind === 'audio' ? <><Audio src={src} muted={muted} pauseWhenBuffering={false} /><AbsoluteFill style={{ background: '#101820' }} /></> : null}
			{item.kind === 'color' ? <AbsoluteFill style={{ background: item.color }} /> : null}
		</AbsoluteFill>
	);
};
