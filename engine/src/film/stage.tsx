/**
 * The stage for real product UI: a slab (a screenshot or a recording) on the board, a camera that travels over it,
 * and the marks that point at things (ring, dim, tag, cursor). Positions of UI elements are given as fractions of the
 * media (0…1), so the same region works at any slab size or zoom.
 */
import React, { createContext, useContext } from 'react';
import { Freeze, Img, Sequence, useVideoConfig } from 'remotion';
import { PointerIn } from '../components/Pointer';
import { Footage } from '../footage';
import { useAsset } from '../context';
import { at, BOLD, CASE, clamp, EASE, FONT, INK, isNarrow, lerp, rd, tk, useOwnBoard, WIDE, type BoardSize, type EaseName, type GroundTokens } from './kit';

export interface R { x: number; y: number; w: number; h: number }

// ------------------------------------------------------------------ camera
export interface Cam { x: number; y: number; z: number; rx: number; ry: number; rz: number }
export interface CamKey { t: number; dur: number; x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; ease?: EaseName }

/** Slow push while the camera holds, so a hold reads as intended and never as a freeze (share of zoom per second). */
const DRIFT = 0.011;

/**
 * Camera state at `t`. Zooms move by a constant ratio (log space) and the centre follows so the target travels in a
 * straight line on screen; between moves the camera keeps a slow push.
 */
export const camAt = (keys: CamKey[], t: number, drift = DRIFT): Cam => {
	const full = (k: CamKey): Cam => ({ x: k.x, y: k.y, z: k.z, rx: k.rx ?? 0, ry: k.ry ?? 0, rz: k.rz ?? 0 });
	let cur = full(keys[0] ?? { t: 0, dur: 0, x: WIDE.W / 2, y: WIDE.H / 2, z: 1 });
	let since = keys[0] ? keys[0].t : 0;
	const pushed = (c: Cam, from: number, to: number): Cam => ({ ...c, z: c.z * (1 + drift * Math.min(6, Math.max(0, to - from))) });
	for (let i = 1; i < keys.length; i++) {
		const k = keys[i];
		if (t < k.t) return pushed(cur, since, t);
		const a = pushed(cur, since, k.t), b = full(k);
		const p = EASE[k.ease ?? 'inOut'](clamp((t - k.t) / Math.max(1e-3, k.dur)));
		if (p >= 1) { cur = b; since = k.t + k.dur; continue; }
		const z = a.z * Math.pow(b.z / a.z, p);
		const q = Math.abs(b.z - a.z) < 1e-4 ? p : (1 / a.z - 1 / z) / (1 / a.z - 1 / b.z);
		return { x: lerp(a.x, b.x, q), y: lerp(a.y, b.y, q), z, rx: lerp(a.rx, b.rx, p), ry: lerp(a.ry, b.ry, p), rz: lerp(a.rz, b.rz, p) };
	}
	return pushed(cur, since, t);
};

/** How close the camera of a World is. */
const Zoom = createContext(1);
/** Everything inside is placed in board pixels and seen through the camera. */
export const World: React.FC<{ cam: Cam; children: React.ReactNode }> = ({ cam, children }) => {
	const tilt = Math.abs(cam.rx) + Math.abs(cam.ry) + Math.abs(cam.rz) > 0.01, b = useOwnBoard();
	return (
		<div style={{ position: 'absolute', left: b.W / 2, top: b.H / 2, width: 0, height: 0, transform: `${tilt ? `perspective(1500px) rotateX(${cam.rx}deg) rotateY(${cam.ry}deg) rotateZ(${cam.rz}deg) ` : ''}scale(${cam.z}) translate(${-cam.x}px, ${-cam.y}px)` }}><Zoom.Provider value={cam.z}>{children}</Zoom.Provider></div>
	);
};

/** Camera key that frames a region of a slab: `fill` is how much of the frame the region should take. */
export const frameRegion = (slab: R, region: R, o: { t: number; dur?: number; fill?: number; min?: number; max?: number; ease?: EaseName; rx?: number; ry?: number; rz?: number; dx?: number; dy?: number; board?: BoardSize }): CamKey => {
	const w = region.w * slab.w, h = region.h * slab.h, fill = o.fill ?? 0.72, b = o.board ?? WIDE;
	const z = clamp(Math.min((b.W * fill) / w, (b.H * fill) / h), o.min ?? 1, o.max ?? 3.2);
	return { t: o.t, dur: o.dur ?? 0.9, z, x: slab.x + (region.x + region.w / 2) * slab.w - (o.dx ?? 0) / z, y: slab.y + (region.y + region.h / 2) * slab.h - (o.dy ?? 0) / z, ease: o.ease, rx: o.rx, ry: o.ry, rz: o.rz };
};

/** Where a media point lands on the board (flat camera). */
export const project = (cam: Cam, slab: R, px: number, py: number, b: BoardSize = WIDE): [number, number] => [b.W / 2 + (slab.x + px * slab.w - cam.x) * cam.z, b.H / 2 + (slab.y + py * slab.h - cam.y) * cam.z];

// ------------------------------------------------------------------ media
export interface MediaRef { src: string; kind?: 'image' | 'video'; from?: number; speed?: number; /** Scene seconds before the recording starts to play. */ delay?: number; /** Source seconds to stop at (the last frame holds). */ until?: number }

/** A screenshot or a recording filling its parent; a recording holds its first frame before `delay` and its last after `until`. */
export const Media: React.FC<{ m: MediaRef; t: number; style?: React.CSSProperties }> = ({ m, t, style }) => {
	const { fps } = useVideoConfig();
	const src = useAsset(m.src);
	const css: React.CSSProperties = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', display: 'block', ...style };
	if ((m.kind ?? (/\.(mp4|webm|mov|mkv)$/i.test(m.src) ? 'video' : 'image')) === 'image') return <Img src={src} style={css} />;
	const from = m.from ?? 0, speed = m.speed ?? 1, delay = m.delay ?? 0, until = m.until ?? Infinity;
	const s = from + Math.max(0, t - delay) * speed;
	if (t < delay || s >= until) {
		const hold = t < delay ? from : until;
		return <Freeze frame={0}><Footage src={src} muted trimBefore={Math.max(0, Math.round(hold * fps))} style={css} /></Freeze>;
	}
	return <Sequence from={Math.round(delay * fps)} layout="none"><Footage src={src} muted trimBefore={Math.max(0, Math.round(from * fps))} playbackRate={speed} style={css} /></Sequence>;
};

/** The moment of a recording that is seen at scene time `t`. */
const momentOf = (m: MediaRef, t: number) => { const from = m.from ?? 0, delay = m.delay ?? 0; return t < delay ? from : Math.min(m.until ?? Infinity, from + (t - delay) * (m.speed ?? 1)); };

/** The slab: product UI as an object with an edge and a shadow. `crop` shows only part of the media. */
export const Slab: React.FC<{ r: R; m: MediaRef; t: number; crop?: R; radius?: number; g: GroundTokens; shadow?: boolean; children?: React.ReactNode; style?: React.CSSProperties }> = ({ r, m, t, crop, radius = 16, g, shadow = true, children, style }) => {
	const c = crop ?? { x: 0, y: 0, w: 1, h: 1 }, zoom = useContext(Zoom);
	return (
		<div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: rd(radius), boxShadow: shadow ? g.shadow : undefined, ...style }}>
			<div style={{ position: 'absolute', inset: 0, borderRadius: rd(radius), overflow: 'hidden', background: '#161616' }}>
				<div style={{ position: 'absolute', left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%`, width: `${100 / c.w}%`, height: `${100 / c.h}%` }}><Media m={m} t={t} /><PointerIn of={m.src} seconds={momentOf(m, t)} w={r.w / c.w} h={r.h / c.h} zoom={zoom} /></div>
				{children}
			</div>
			<div style={{ position: 'absolute', inset: 0, borderRadius: rd(radius), boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.10)' }} />
		</div>
	);
};

/** Slab rectangle that shows `aspect` as large as possible inside a box. */
export const fitBox = (aspect: number, box: R): R => {
	const w = Math.min(box.w, box.h * aspect), h = w / aspect;
	return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
};

// ------------------------------------------------------------------ marks
export interface Mark { t: number; until?: number; region: R; label?: string; /** Darken everything else. */ dim?: boolean; side?: 'top' | 'bottom' | 'left' | 'right'; pad?: number }

/** An outline that draws itself around a region of the slab, a label on it, and an optional dim of everything else. */
export const Marks: React.FC<{ marks: Mark[]; slab: R; cam: Cam; t: number; color: string; on: string; end: number }> = ({ marks, slab, cam, t, color, on, end }) => {
	// Small labels are read on a phone in vertical video, so they are drawn larger there.
	const k = 1 / cam.z, big = isNarrow(useOwnBoard()) ? 1.4 : 1;
	const drawn = marks.map((m) => {
		const until = m.until ?? end + 1, pad = (m.pad ?? 10) * k, h = m.region.h * slab.h + pad * 2;
		return { m, live: t >= m.t && t <= until + 0.3, p: at(t, m.t, 0.5), show: 1 - at(t, until, 0.25, 'exit'), x: slab.x + m.region.x * slab.w - pad, y: slab.y + m.region.y * slab.h - pad, w: m.region.w * slab.w + pad * 2, h, rad: Math.min(14 * k, h / 3) };
	}).filter((d) => d.live);
	// Everything else goes dark once, with a window for each place that has been pointed at so far.
	const dark = Math.max(0, ...drawn.filter((d) => d.m.dim).map((d) => d.p * d.show)) * 0.62;
	const hole = ({ x, y, w, h, rad }: (typeof drawn)[number]) => `M${x + rad} ${y}h${w - 2 * rad}a${rad} ${rad} 0 0 1 ${rad} ${rad}v${h - 2 * rad}a${rad} ${rad} 0 0 1 ${-rad} ${rad}h${-(w - 2 * rad)}a${rad} ${rad} 0 0 1 ${-rad} ${-rad}v${-(h - 2 * rad)}a${rad} ${rad} 0 0 1 ${rad} ${-rad}z`;
	return (
		<>
			{dark > 0 ? (
				<svg style={{ position: 'absolute', left: slab.x, top: slab.y, width: slab.w, height: slab.h, overflow: 'hidden', borderRadius: rd(16), opacity: dark }} viewBox={`${slab.x} ${slab.y} ${slab.w} ${slab.h}`}>
					<path fillRule="evenodd" fill="#08090A" d={`M${slab.x} ${slab.y}h${slab.w}v${slab.h}h${-slab.w}z ${drawn.map(hole).join(' ')}`} />
				</svg>
			) : null}
			{drawn.map(({ m, p, show, x, y, w, h, rad }, i) => {
				const sw = 5 * k * (big > 1 ? 1.2 : 1), per = 2 * (w + h), side = m.side ?? 'top', fs = 32 * k * big, gap = 14 * k;
				const tag: React.CSSProperties = side === 'top' ? { left: x, top: y - gap, transform: 'translateY(-100%)' } : side === 'bottom' ? { left: x, top: y + h + gap } : side === 'left' ? { left: x - gap, top: y + h / 2, transform: 'translate(-100%, -50%)' } : { left: x + w + gap, top: y + h / 2, transform: 'translateY(-50%)' };
				return (
					<React.Fragment key={i}>
						<svg style={{ position: 'absolute', left: x - sw, top: y - sw, width: w + sw * 2, height: h + sw * 2, overflow: 'visible', opacity: show }} viewBox={`0 0 ${w + sw * 2} ${h + sw * 2}`}>
							<rect x={sw} y={sw} width={w} height={h} rx={rad} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeDasharray={per} strokeDashoffset={per * (1 - p)} />
						</svg>
						{m.label ? (
							<div style={{ position: 'absolute', ...tag }}>
								<div style={{ overflow: 'hidden', borderRadius: rd(8 * k )}}>
									<div style={{ background: color, color: on, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: fs, letterSpacing: tk(-0.02), lineHeight: 1, padding: `${11 * k}px ${16 * k}px ${12 * k}px`, borderRadius: rd(8 * k), whiteSpace: 'nowrap', transform: `translateY(${(1 - at(t, m.t + 0.12, 0.45)) * 105}%)`, opacity: show }}>{m.label}</div>
								</div>
							</div>
						) : null}
					</React.Fragment>
				);
			})}
		</>
	);
};

// ------------------------------------------------------------------ cursor
export interface CursorKey { t: number; x: number; y: number; click?: boolean }

const ARROW = 'M2 1.6 L2 21.4 L7.1 16.9 L10.4 24.2 L14 22.6 L10.8 15.5 L17.6 15.2 Z';

/** Pointer position at `t`: each key is an arrival; travel takes longer for longer distances and bows slightly. */
export const cursorAt = (keys: CursorKey[], t: number): { x: number; y: number; press: number; ripple: number } => {
	let x = keys[0].x, y = keys[0].y, press = 0, ripple = -1;
	for (let i = 0; i < keys.length; i++) {
		const k = keys[i], prev = keys[i - 1];
		if (prev) {
			const d = Math.hypot(k.x - prev.x, k.y - prev.y), dur = Math.min(k.t - prev.t, clamp(0.35 + d * 0.9, 0.35, 1.1));
			const p = at(t, k.t - dur, dur, 'inOut');
			if (p > 0) { const bow = Math.sin(p * Math.PI) * d * 0.06; x = lerp(prev.x, k.x, p) + bow * 0.4; y = lerp(prev.y, k.y, p) - bow; }
		}
		if (k.click) { const c = t - k.t; if (c > -0.08 && c < 0.22) press = 1 - Math.abs(c - 0.04) / 0.18; if (c >= 0 && c < 0.6) ripple = c / 0.6; }
	}
	return { x, y, press: clamp(press), ripple };
};

/** A crisp pointer with an optional name tag (the "AI" editing). Coordinates are media fractions of the slab. */
export const Cursor: React.FC<{ keys: CursorKey[]; slab: R; cam: Cam; t: number; name?: string; color?: string; scale?: number }> = ({ keys, slab, cam, t, name, color = '#FFFFFF', scale = 1 }) => {
	if (!keys.length || t < keys[0].t - 0.2) return null;
	const c = cursorAt(keys, t), k = (2.1 * scale) / Math.pow(cam.z, 0.6);
	const x = slab.x + c.x * slab.w, y = slab.y + c.y * slab.h, inOp = at(t, keys[0].t - 0.2, 0.2, 'linear');
	return (
		<div style={{ position: 'absolute', left: x, top: y, width: 0, height: 0, opacity: inOp }}>
			{c.ripple >= 0 ? <div style={{ position: 'absolute', left: -34 * k, top: -34 * k, width: 68 * k, height: 68 * k, borderRadius: '50%', border: `${2.6 * k}px solid ${name ? color : '#FFFFFF'}`, transform: `scale(${0.25 + 0.75 * EASE.out(c.ripple)})`, opacity: 1 - c.ripple }} /> : null}
			<svg width={20 * k} height={27 * k} viewBox="0 0 20 27" style={{ position: 'absolute', left: -2 * k, top: -1.6 * k, overflow: 'visible', transform: `scale(${1 - 0.16 * c.press})`, transformOrigin: '10% 6%', filter: `drop-shadow(0 ${1.5 * k}px ${2 * k}px rgba(0,0,0,.45))` }}>
				<path d={ARROW} fill={name ? color : '#FFFFFF'} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
			</svg>
			{name ? <div style={{ position: 'absolute', left: 17 * k, top: 20 * k, background: color, color: INK, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 12.5 * k, letterSpacing: tk(-0.02), lineHeight: 1, padding: `${4 * k}px ${7 * k}px ${4.4 * k}px`, borderRadius: rd(5 * k), whiteSpace: 'nowrap' }}>{name}</div> : null}
		</div>
	);
};
