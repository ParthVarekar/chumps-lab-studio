/**
 * The pointer over a screen recording that was made without one (app/server/record.ts). Drawn by us it can be larger, move
 * smoothly, show where it clicks, and go away while nothing happens. It belongs to the clip as an effect, so cuts, speed,
 * zooms and moves of the recording take it along.
 */
import React, { createContext, useContext, useLayoutEffect, useState } from 'react';
import { useDelayRender } from 'remotion';
import { CameraScaleContext, useAsset, useCameraScale } from '../context';
import { pointerAt, POINTER_SHAPES, type PointerTrack } from '../seq/pointer';

const known = new Map<string, PointerTrack | null>(), loading = new Map<string, Promise<PointerTrack | null>>();
const load = (url: string) => {
	let job = loading.get(url);
	if (!job) {
		job = fetch(url).then(async (r) => (r.ok ? ((await r.json()) as PointerTrack) : null)).catch(() => null).then((t) => { known.set(url, t?.path ? t : null); return known.get(url)!; });
		loading.set(url, job);
	}
	return job;
};
function useTrack(url: string): PointerTrack | null {
	const [track, set] = useState(() => known.get(url) ?? null), { delayRender, continueRender } = useDelayRender();
	useLayoutEffect(() => {
		if (known.has(url)) { set(known.get(url)!); return; }
		const hold = delayRender('The way of the pointer');
		let here = true;
		void load(url).then((t) => { if (here) set(t); continueRender(hold); });
		return () => { here = false; continueRender(hold); };
	}, [url, delayRender, continueRender]);
	return track;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (p: number) => 1 - (1 - clamp(p)) ** 3;

/** The shapes, 24 units high, with the point that clicks at 0/0. */
const SHAPES: Record<string, { d: string; w?: number }> = {
	arrow: { d: 'M0 0V18.6L4.7 14.4L7.8 21.6L11 20.2L7.9 13.2H14.2Z' },
	hand: { d: 'M-2.6 0.6C-2.6 -1.2 0.9 -1.2 0.9 0.6V8.2C1.5 7.1 4.2 7.3 4.3 8.9C5 8 7.5 8.3 7.6 9.9C8.4 9.2 10.6 9.6 10.6 11.4V16.4C10.6 20.4 8.3 23 4.3 23H2.7C0.3 23 -1.2 22 -2.6 20.1L-6.9 14.1C-8 12.5 -6 10.7 -4.4 12L-2.6 13.6Z' },
	text: { d: 'M-4.4 -11.5C-2.2 -11.5 -0.9 -11 0 -10C0.9 -11 2.2 -11.5 4.4 -11.5V-9.4C2.2 -9.4 1.2 -8.6 1.2 -7V-1.1H2.9V1.1H1.2V7C1.2 8.6 2.2 9.4 4.4 9.4V11.5C2.2 11.5 0.9 11 0 10C-0.9 11 -2.2 11.5 -4.4 11.5V9.4C-2.2 9.4 -1.2 8.6 -1.2 7V1.1H-2.9V-1.1H-1.2V-7C-1.2 -8.6 -2.2 -9.4 -4.4 -9.4Z' },
	size: { d: 'M0 -11.5L4.4 -6.6H1.4V-1.4H6.6V-4.4L11.5 0L6.6 4.4V1.4H1.4V6.6H4.4L0 11.5L-4.4 6.6H-1.4V1.4H-6.6V4.4L-11.5 0L-6.6 -4.4V-1.4H-1.4V-6.6H-4.4Z' },
};

export interface PointerLook { /** 100 is as large as Windows draws it. */ size: number; /** 0 to 100 */ smooth: number; click: string; color: string; hide: boolean }
/** `box` is where the whole recording lies in the frame, `seconds` the moment of the recording that is shown. */
export const PointerLayer: React.FC<{ src: string; seconds: number; box: { x: number; y: number; w: number; h: number }; lines: number; look: PointerLook }> = ({ src, seconds: t, box, lines, look }) => {
	const track = useTrack(useAsset(src)), camera = useCameraScale();
	if (!track) return null;
	const at = pointerAt(track, t, (look.smooth / 100) * 0.32);
	if (!at || POINTER_SHAPES[at.shape] === 'none' || at.x < -0.02 || at.x > 1.02 || at.y < -0.02 || at.y > 1.02) return null;
	const shape = SHAPES[POINTER_SHAPES[at.shape]] ?? SHAPES.arrow;
	// As large as in the recording times the wish; a close-up doesn't enlarge it as much as the rest.
	const unit = (box.h / Math.max(480, lines)) * (look.size / 100) * camera ** -0.45, x = box.x + at.x * box.w, y = box.y + at.y * box.h;
	let press = 0, rings: React.ReactNode[] = [];
	for (const [i, [ct, cx, cy, button, up]] of track.clicks.entries()) {
		if (ct > t + 0.2) break;
		if (t < up + 0.25 && t >= ct - 0.09) press = Math.max(press, t < ct ? ease((t - ct + 0.09) / 0.09) : t <= up ? 1 : 1 - ease((t - up) / 0.22));
		const p = (t - ct) / 0.55;
		if (look.click === 'Ring' && p >= 0 && p < 1) {
			const r = (8 + 26 * ease(p)) * unit * 1.1;
			rings = [...rings, <div key={i} style={{ position: 'absolute', left: box.x + cx * box.w - r, top: box.y + cy * box.h - r, width: 2 * r, height: 2 * r, borderRadius: '50%', boxSizing: 'border-box', border: `${Math.max(1.5, 3.4 * unit * (1 - p))}px ${button === 2 ? 'dashed' : 'solid'} ${look.color}`, background: `color-mix(in srgb, ${look.color} ${Math.round(26 * (1 - p))}%, transparent)`, opacity: 1 - p * p }} />];
		}
	}
	// It goes when it has not moved for a while, and is there again a moment before it moves.
	let seen = 1;
	if (look.hide) {
		const p = track.path; let lo = 0, hi = p.length - 1;
		while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m][0] <= t) lo = m; else hi = m; }
		const before = p[lo][0], after = p[hi][0] > t ? p[hi][0] : Infinity, clicked = track.clicks.reduce((c, k) => (k[0] <= t ? Math.max(c, k[4]) : c), -Infinity), still = t - Math.max(before, clicked);
		seen = after - t < 0.35 ? 1 : 1 - clamp((still - 2.4) / 0.4);
		if (after - t < 0.35 && still > 2.8) seen = 1 - clamp((after - t) / 0.35);
	}
	if (seen <= 0 && !rings.length) return null;
	const s = unit * (1 - 0.2 * press);
	return (
		<div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
			{rings}
			<svg width={1} height={1} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: seen, transformOrigin: '0 0', transform: `translate(${x}px, ${y}px) scale(${s})` }}>
				<g transform="translate(0.7 1.5)" opacity={0.32}><path d={shape.d} fill="#000" stroke="#000" strokeWidth={2.6} strokeLinejoin="round" /></g>
				<path d={shape.d} fill="#121316" stroke="#fff" strokeWidth={2.6} strokeLinejoin="round" style={{ paintOrder: 'stroke' }} />
			</svg>
		</div>
	);
};

/** By the path of a recording: its pointer, and how it looks on the timeline. Filled by SequenceVideo for the scenes that show a recording in a frame of their own. */
export const PointersContext = createContext<ReadonlyMap<string, { src: string; lines: number; look: PointerLook }>>(new Map());
/** The pointer over a recording that a scene shows: `w` and `h` are the size of the whole recording there, `zoom` how close the scene's camera is. */
export const PointerIn: React.FC<{ of: string; seconds: number; w: number; h: number; zoom: number }> = ({ of, seconds, w, h, zoom }) => {
	const p = useContext(PointersContext).get(of);
	return p ? <CameraScaleContext.Provider value={zoom}><PointerLayer src={p.src} seconds={seconds} box={{ x: 0, y: 0, w, h }} lines={p.lines} look={p.look} /></CameraScaleContext.Provider> : null;
};
