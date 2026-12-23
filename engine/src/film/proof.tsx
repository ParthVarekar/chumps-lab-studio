/** Scenes that prove something: a live element with its sliders, a level meter, a number, the timeline of this very video, the end card. */
import React from 'react';
import { Img } from 'remotion';
import { z } from 'zod';
import type { ComponentProps } from '../components/types';
import { useAsset } from '../context';
import type { Layer } from '../edd/schema';
import { Generated } from '../element/Element';
import { ElementSpec } from '../element/spec';
import { Abs, at, Board, BODY, BOLD, CASE, clamp, CLIP_COLORS, EASE, fillText, FONT, ground, INK, isNarrow, lerp, Line, MONO, Odometer, PAPER, rd, safeOf, tk, typeWidth, useBoard, useFilm, WIDE, Words, type ClipColor, type GroundName } from './kit';
import { camAt, fitBox, frameRegion, Slab, World, type CamKey } from './stage';
import { Accent, Ground } from './statement';
import { MediaSpec } from './window';

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const emphFor = (g: ReturnType<typeof ground>) => (g.dark ? { mode: 'color' as const, color: g.accent } : { mode: 'block' as const, color: g.fg, on: g.bg });

// ------------------------------------------------------------------ Element with knobs
export const KnobsProps = z.object({
	ground: Ground.default('rose'),
	accent: Accent.default('rose'),
	spec: ElementSpec.describe('the generated element (drawn live, so it reacts to the sliders)'),
	params: z.record(z.string(), z.unknown()).default({}),
	startAt: z.number().default(0).describe('scene seconds when the element starts to play'),
	size: z.number().default(760),
	knobs: z.array(z.object({ key: z.string(), label: z.string(), t: z.number(), dur: z.number().default(0.9), from: z.union([z.number(), z.string()]), to: z.union([z.number(), z.string()]), min: z.number().optional(), max: z.number().optional(), scale: z.boolean().optional().describe('drive the drawn size instead of a parameter'), rate: z.boolean().optional().describe('drive the playback speed instead of a parameter') })).max(4).default([]),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
	center: z.boolean().default(false),
});
export const Knobs: React.FC<ComponentProps<z.infer<typeof KnobsProps>>> = ({ props: p, elapsed: t, layer, motion, frame, length }) => {
	const g = ground(p.ground as GroundName, p.accent), params: Record<string, unknown> = { ...p.params };
	let scale = 1, clock = Math.max(0, t - p.startAt);
	const vals = p.knobs.map((k) => {
		const q = at(t, k.t, k.dur, 'inOut');
		if (typeof k.from === 'number' && typeof k.to === 'number') { const v = lerp(k.from, k.to, q); if (k.scale) scale = v; else if (k.rate) { const e = Math.max(0, t - k.t); clock += e * (v - 1) * 0.5 + (t > k.t + k.dur ? (t - k.t - k.dur) * (v - 1) * 0.5 : 0); } else params[k.key] = v; return { q, v, frac: clamp((v - (k.min ?? Math.min(k.from, k.to))) / Math.max(1e-6, (k.max ?? Math.max(k.from, k.to)) - (k.min ?? Math.min(k.from, k.to)))), color: null as string | null }; }
		const c = q < 0.5 ? String(k.from) : String(k.to);
		params[k.key] = `${c}`;
		return { q, v: 0, frac: lerp(0.12, 0.82, q), color: `color-mix(in oklab, ${k.to} ${q * 100}%, ${k.from})` };
	});
	p.knobs.forEach((k, i) => { if (vals[i].color) params[k.key] = mixHex(String(k.from), String(k.to), vals[i].q); });
	// On a narrow board the element stands above its sliders, below the headline.
	const b = useBoard(), film = useFilm(), narrow = isNarrow(b), safe = safeOf(b), rowH = narrow ? Math.min(170, (safe.h * 0.42) / Math.max(1, p.knobs.length)) : 190, head = narrow && p.text ? fillText(p.text, { size: 130, maxWidth: safe.w, maxHeight: safe.h * 0.24 }, film) : { size: 92, lines: 1 }, headH = narrow && p.text ? head.lines * head.size * film.leading + 40 : 0;
	const S = narrow ? Math.min(p.size, safe.w, safe.h - headH - rowH * p.knobs.length - 40) : p.size, cx = narrow || p.center || !p.knobs.length ? b.W / 2 : 560, e = at(t, p.startAt, 0.7), cy = narrow ? safe.y + headH + S / 2 + (p.knobs.length ? 0 : (safe.h - headH - S) / 2) : b.H / 2 + (p.text ? 60 : 0);
	return (
		<Board bg={g.bg}>
			<div style={{ position: 'absolute', left: cx - S / 2, top: cy - S / 2, width: S, height: S, transform: `scale(${lerp(0.9, 1, e) * scale})`, opacity: clamp(e * 4) }}><Generated props={{ spec: p.spec, params }} layer={layer as Layer} motion={motion} frame={frame} time={clock} elapsed={clock} length={length} /></div>
			{p.text ? <Abs x={narrow ? safe.x : 128} y={narrow ? safe.y : 90}><Words text={p.text} t={t} cues={p.cues} size={head.size} maxWidth={narrow ? safe.w : 1660} maxLines={head.lines} color={g.fg} emph={emphFor(g)} /></Abs> : null}
			{p.knobs.map((k, i) => {
				const a = at(t, 0.1 + i * 0.08, 0.55), y = narrow ? cy + S / 2 + 50 + i * rowH : b.H / 2 - (p.knobs.length * 190) / 2 + i * 190 + 20, v = vals[i], X = narrow ? safe.x + 20 : 1080, W = narrow ? safe.w - 40 : 700, live = t >= k.t - 0.1 && t <= k.t + k.dur + 0.15;
				return (
					<div key={i} style={{ position: 'absolute', left: X, top: y, width: W, transform: `translateX(${(1 - a) * 90}px)`, opacity: a }}>
						<div style={{ fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 60, letterSpacing: tk(-0.04), color: g.fg, opacity: live || t > k.t ? 1 : 0.6, marginBottom: 22, lineHeight: 1 }}>{k.label}</div>
						<div style={{ position: 'relative', height: 22, borderRadius: rd(11), background: v.color ? `linear-gradient(90deg, ${k.from}, ${k.to})` : g.line, boxShadow: v.color ? `inset 0 0 0 3px ${INK}` : undefined }}>
							{v.color ? null : <div style={{ position: 'absolute', left: 0, top: 0, height: 22, width: `${v.frac * 100}%`, borderRadius: rd(11), background: INK }} />}
							<div style={{ position: 'absolute', left: `calc(${v.frac * 100}% - 32px)`, top: -21, width: 64, height: 64, borderRadius: rd(32), background: v.color ?? PAPER, boxShadow: `inset 0 0 0 8px ${INK}, 0 10px 22px rgba(0,0,0,.25)`, transform: `scale(${live ? 1.14 : 1})` }} />
						</div>
					</div>
				);
			})}
		</Board>
	);
};
const mixHex = (a: string, b: string, q: number) => {
	const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
	if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return q < 0.5 ? a : b;
	const x = h(a), y = h(b);
	return `#${x.map((v, i) => Math.round(lerp(v, y[i], q)).toString(16).padStart(2, '0')).join('')}`;
};

// ------------------------------------------------------------------ Meter: uneven sound, then all of it at the line
export const MeterProps = z.object({
	ground: Ground.default('sky'),
	levels: z.array(z.number()).default([]),
	levelAt: z.number().default(1.2),
	value: z.string().default('−14'),
	unit: z.string().default('LUFS'),
	label: z.string().default('YouTube'),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
});
export const Meter: React.FC<ComponentProps<z.infer<typeof MeterProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName), b = useBoard(), narrow = isNarrow(b), safe = safeOf(b), left = narrow ? safe.x : 128, n = narrow ? Math.floor(safe.w / 26) : 64, q = EASE.inOut(clamp((t - p.levelAt) / 0.8)), base = narrow ? safe.y + safe.h - 20 : 900, line = narrow ? base - Math.min(520, safe.h * 0.42) : 470, H = base - line;
	return (
		<Board bg={g.bg}>
			{Array.from({ length: n }, (_, i) => {
				const raw = p.levels.length ? p.levels[Math.floor((i / n) * p.levels.length)] : 0.3 + 0.9 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11 + 0.4)), wob = 0.05 * Math.sin(t * 7 + i * 1.3), from = raw * (i % 17 < 5 ? 1.7 : i % 17 < 11 ? 0.45 : 1.05), to = 0.9 + 0.1 * Math.sin(i * 2.1), h = Math.max(14, H * (lerp(from, to, clamp(q * 1.35 - (i / n) * 0.35)) + wob)), a = at(t, i * 0.008, 0.5);
				return <div key={i} style={{ position: 'absolute', left: left + i * 26, top: base - h * a, width: 15, height: h * a, borderRadius: rd(7.5), background: h > H * 1.06 ? PAPER : INK }} />;
			})}
			<div style={{ position: 'absolute', left, top: line - 3, width: (narrow ? safe.w : 1664) * at(t, 0.35, 0.8, 'inOut'), height: 6, background: INK }} />
			<div style={{ position: 'absolute', right: left, top: line - 74, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 44, letterSpacing: tk(-0.03), color: INK, opacity: at(t, 0.7, 0.4) }}>{p.label}</div>
			<Abs x={left} y={narrow ? safe.y + 20 : 92} style={{ display: 'flex', alignItems: 'baseline', gap: 24 }}><Odometer value={p.value} t={t} start={p.levelAt - 0.1} dur={1} size={250} color={INK} /><Line t={t} start={p.levelAt + 0.3} size={84} weight={700} color={INK}>{p.unit}</Line></Abs>
			{p.text ? <Abs x={narrow ? left : 900} y={narrow ? safe.y + 300 : 130}><Words text={p.text} t={t} cues={p.cues} size={76} maxWidth={narrow ? safe.w : 890} maxLines={narrow ? 3 : 2} align={narrow ? 'left' : 'right'} color={INK} emph={emphFor(g)} /></Abs> : null}
		</Board>
	);
};

// ------------------------------------------------------------------ Number and a laptop
export const StatProps = z.object({
	ground: Ground.default('iris'),
	accent: Accent.default('iris'),
	value: z.string().optional().describe('digits, e.g. 35'),
	unit: z.string().optional(),
	sub: z.string().optional(),
	subAt: z.number().default(1),
	valueAt: z.number().default(0.1),
	art: z.enum(['laptop', 'none']).default('laptop'),
	cloudAt: z.number().optional().describe('a cloud appears, then its line is cut at this time'),
	text: z.string().optional(),
	cues: z.array(z.number()).default([]),
});
export const Stat: React.FC<ComponentProps<z.infer<typeof StatProps>>> = ({ props: p, elapsed: t }) => {
	const g = ground(p.ground as GroundName, p.accent), b = useBoard(), film = useFilm(), narrow = isNarrow(b), safe = safeOf(b), left = !!(p.value || p.text), e = at(t, 0.02, 0.6), laptop = p.art === 'laptop';
	const cue = p.value ? 0 : p.cues[0] ?? 0, wait = left && cue > 0.9 ? 1 - EASE.inOut(clamp((t - cue + 0.45) / 0.65)) : 0;
	// On a narrow board the number (as wide as the frame allows) stands above the laptop.
	const chars = p.value ? typeWidth(p.value, film, -0.05) + 0.06 : 1, size = Math.min(narrow ? 620 : 400, (narrow ? safe.w * 0.92 : laptop ? 1000 : 1700) / chars), artH = narrow && laptop ? 520 + (p.cloudAt === undefined ? 0 : 200) : 0;
	const numH = p.value ? size + (p.unit ? 104 : 0) + (p.sub ? 80 : 0) : 0, head = narrow && p.text ? fillText(p.text, { size: 170, maxWidth: safe.w, maxHeight: safe.h - artH - numH - 60 }, film) : { size: 136, lines: 4 }, textH = narrow && p.text ? head.lines * head.size * film.leading : 0;
	const y0 = safe.y + (safe.h - numH - textH - (artH ? artH + 70 : 0)) / 2, lx = narrow ? (b.W - (left ? 660 : 760)) / 2 : left ? 1150 : 580, ly = narrow ? y0 + numH + textH + 70 + (artH - 520) : p.cloudAt === undefined ? 300 : 372;
	const art = narrow ? `scale(${1 + 0.18 * wait})` : `translateX(${(b.W / 2 - lx - 330) * wait}px) scale(${1 + 0.18 * wait})`;
	return (
		<Board bg={g.bg}>
			{p.value ? <Abs x={narrow || !laptop ? 0 : 128} y={narrow ? y0 : 300} w={narrow || !laptop ? b.W : undefined} style={narrow || !laptop ? { textAlign: 'center' } : undefined}><Odometer value={p.value} t={t} start={p.valueAt} dur={1.1} size={size} color={g.fg} />{p.unit ? <Line t={t} start={p.valueAt + 0.35} size={78} weight={700} color={g.fg} style={{ marginTop: /[,;]/.test(p.value) ? 30 : 6, letterSpacing: '-0.04em' }}>{p.unit}</Line> : null}{p.sub ? <Line t={t} start={p.subAt} size={48} color={g.soft} style={{ marginTop: 20 }}>{p.sub}</Line> : null}</Abs> : null}
			{p.text ? <Abs x={narrow ? safe.x : 128} y={narrow ? y0 + numH : b.H / 2 - 230}><Words text={p.text} t={t} cues={p.cues} size={head.size} maxWidth={narrow ? safe.w : 940} maxLines={head.lines} color={g.fg} emph={emphFor(g)} /></Abs> : null}
			{laptop ? <div style={{ position: 'absolute', left: lx, top: ly, transformOrigin: '330px 238px', transform: `${art} translateY(${(1 - e) * 160}px)`, opacity: clamp(e * 3) }}><Laptop t={t} w={left ? 660 : 760} screen={g.bg} /></div> : null}
			{p.cloudAt !== undefined ? <div style={{ position: 'absolute', left: lx, top: narrow ? ly : 372, transformOrigin: '330px 238px', transform: art }}><Cloud t={t} cut={p.cloudAt} x={left ? 165 : 215} y={-302} ink={g.fg} /></div> : null}
		</Board>
	);
};
/** A laptop with a timeline playing on it, in the chapter colours. */
const Laptop: React.FC<{ t: number; w: number; screen: string }> = ({ t, w }) => {
	const k = w / 760, rows: [number, number, number, ClipColor][] = [[0, 0, 190, 'mango'], [1, 90, 220, 'iris'], [2, 210, 150, 'rose'], [0, 210, 170, 'ember'], [1, 330, 130, 'mint'], [2, 380, 190, 'sky'], [0, 400, 200, 'lime'], [1, 480, 120, 'mango']];
	return (
		<svg width={w} height={w * 0.72} viewBox="0 0 760 547" style={{ overflow: 'visible' }}>
			<rect x={50} y={0} width={660} height={440} rx={28} fill={INK} /><rect x={70} y={20} width={620} height={400} rx={12} fill="#1D1F24" />
			<rect x={90} y={40} width={330} height={186} rx={8} fill="#2A2D34" /><path d={`M232 100 l54 32 l-54 32 z`} fill={PAPER} opacity={0.9} /><rect x={436} y={40} width={234} height={186} rx={8} fill="#26282E" />
			{[0, 1, 2, 3].map((i) => <rect key={i} x={454} y={62 + i * 38} width={[150, 190, 110, 168][i] * at(t, 0.5 + i * 0.12, 0.6)} height={16} rx={8} fill={i === 1 ? PAPER : '#4A4D56'} />)}
			{rows.map(([r, x, cw, c], i) => <rect key={i} x={90 + x * 0.96} y={248 + r * 52} width={cw * 0.94 * at(t, 0.25 + i * 0.07, 0.5)} height={42} rx={7} fill={CLIP_COLORS[c]} />)}
			<rect x={lerp(100, 640, (t * 0.16) % 1)} y={238} width={4} height={168} fill={PAPER} />
			<path d="M0 452 H760 L736 494 Q730 504 716 504 H44 Q30 504 24 494 Z" fill={INK} /><rect x={300} y={452} width={160} height={14} rx={7} fill="#2A2D34" />
			{k > 0 ? null : null}
		</svg>
	);
};
const Cloud: React.FC<{ t: number; cut: number; x: number; y: number; ink: string }> = ({ t, cut, x, y, ink }) => {
	const a = at(t, 0.35, 0.5), c = at(t, cut, 0.4), fall = EASE.exit(clamp((t - cut - 0.1) / 0.6));
	return (
		<svg width={330} height={260} viewBox="0 0 330 260" style={{ position: 'absolute', left: x, top: y, overflow: 'visible', opacity: a }}>
			<path d="M92 128 a46 46 0 0 1 4 -92 a62 62 0 0 1 118 -10 a50 50 0 0 1 24 102 z" fill="none" stroke={ink} strokeWidth={11} strokeLinejoin="round" opacity={lerp(1, 0.4, c)} />
			<path d="M160 128 V168" stroke={ink} strokeWidth={9} strokeDasharray="14 12" opacity={1 - fall} transform={`translate(0 ${fall * 60})`} /><path d="M160 178 V226" stroke={ink} strokeWidth={9} strokeDasharray="14 12" opacity={1 - fall} transform={`translate(0 ${fall * 120})`} />
			<path d="M64 158 L256 -8" stroke={ink} strokeWidth={13} strokeLinecap="round" strokeDasharray={260} strokeDashoffset={260 * (1 - c)} />
		</svg>
	);
};

// ------------------------------------------------------------------ Live timeline: the edit of the video you are watching
export const LiveTimelineProps = z.object({
	accent: Accent.default('lime'),
	media: MediaSpec.describe('the editor with this video open'),
	still: z.string().optional().describe('the picture on screen just before this scene, for a seamless pull-back'),
	monitor: Rect.describe('where the program picture sits in the screenshot'),
	track: Rect.describe('the time area of the timeline panel, from 0 s to `duration`'),
	duration: z.number().describe('seconds covered by the time area'),
	pullAt: z.number().default(0.1),
	diveAt: z.number().default(2),
	liveAt: z.number().default(4),
	liveLabel: z.string().default('You are here'),
	facts: z.array(z.object({ value: z.string(), label: z.string(), t: z.number() })).max(4).default([]),
	backAt: z.number().optional(),
	begin: z.enum(['picture', 'track']).default('picture').describe('track: the camera is already on the timeline'),
});
export const LiveTimeline: React.FC<ComponentProps<z.infer<typeof LiveTimelineProps>>> = ({ props: p, elapsed: t, time }) => {
	const g = ground('ink', p.accent), slab = fitBox(16 / 9, { x: 110, y: 60, w: 1700, h: 960 }), stillSrc = useAsset(p.still ?? '');
	const wide: Omit<CamKey, 't' | 'dur'> = { x: WIDE.W / 2, y: WIDE.H / 2, z: 1 };
	const start = frameRegion(slab, p.monitor, { t: 0, dur: 0, fill: 1, max: 9 });
	// Room above the tracks: the marker's tag lives there.
	const tr = p.track, zoomed = frameRegion(slab, { x: tr.x - 0.012, y: tr.y - 0.062, w: tr.w + 0.024, h: tr.h + 0.07 }, { t: p.diveAt, dur: 1.15, fill: 0.985, max: 4 });
	const keys: CamKey[] = [...(p.begin === 'track' ? [{ ...zoomed, t: 0, dur: 0 }] : [{ ...start }, { ...wide, t: p.pullAt, dur: 1.35 }, zoomed]), ...(p.backAt !== undefined ? [{ ...wide, t: p.backAt, dur: 1.1 }] : [])];
	const cam = camAt(keys, t, 0.004), frac = clamp(time / p.duration), k = 1 / cam.z, live = p.begin === 'track' ? 1 : at(t, p.liveAt, 0.5);
	const px = slab.x + (tr.x + tr.w * frac) * slab.w, py = slab.y + tr.y * slab.h, ph = tr.h * slab.h;
	const mm = Math.floor(time / 60), ss = String(Math.floor(time) % 60).padStart(2, '0'), flip = frac > 0.8;
	return (
		<Board bg={g.bg} size={WIDE}>
			<World cam={cam}>
				<Slab r={slab} m={p.media} t={t} g={g} radius={16} />
				{p.still ? <Img src={stillSrc} style={{ position: 'absolute', left: slab.x + p.monitor.x * slab.w, top: slab.y + p.monitor.y * slab.h, width: p.monitor.w * slab.w, height: p.monitor.h * slab.h, opacity: 1 - at(t, p.pullAt + 1.1, 0.35, 'linear') }} /> : null}
				{live > 0 ? (
					<>
						<div style={{ position: 'absolute', left: px - 2.5 * k, top: py, width: 5 * k, height: ph * live, background: g.accent }} />
						<div style={{ position: 'absolute', left: px, top: py - 14 * k, transform: `translate(${flip ? '-100%' : '0'}, -100%) translateX(${flip ? 3 * k : -3 * k}px)`, background: g.accent, color: INK, borderRadius: rd(12 * k), padding: `${12 * k}px ${20 * k}px ${14 * k}px`, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 42 * k, letterSpacing: tk(-0.03), whiteSpace: 'nowrap', opacity: live, display: 'flex', gap: 16 * k }}>{p.liveLabel}<span style={{ fontFamily: MONO, fontWeight: 500, letterSpacing: '-0.03em' }}>{mm}:{ss}</span></div>
					</>
				) : null}
			</World>
			{p.facts.map((f, i) => { const a = at(t, f.t, 0.5); return a > 0 ? <div key={i} style={{ position: 'absolute', left: 110 + i * 420, top: 716, background: INK, borderRadius: rd(24), padding: '20px 36px 26px', boxShadow: `inset 0 0 0 3px rgba(246,246,242,.16), ${g.shadow}`, transform: `translateY(${(1 - a) * 60}px)`, opacity: a }}><Odometer value={f.value} t={t} start={f.t} dur={0.9} size={124} color={g.accent} /><div style={{ fontFamily: BODY, fontWeight: 600, fontSize: 38, letterSpacing: '-0.02em', color: PAPER, marginTop: 4 }}>{f.label}</div></div> : null; })}
		</Board>
	);
};

// ------------------------------------------------------------------ End card
export const EndCardProps = z.object({
	name: z.string().default('Chumps Lab Studio'),
	mark: z.string().default('CL'),
	line: z.string().default('Link in the description'),
	lineAt: z.number().default(1.4),
	question: z.string().optional().describe('question for the comments'),
	questionAt: z.number().default(3),
	cues: z.array(z.number()).default([]),
	chapters: z.array(Accent).default(['mango', 'iris', 'rose', 'ember', 'mint', 'sky', 'lime']),
});
export const EndCard: React.FC<ComponentProps<z.infer<typeof EndCardProps>>> = ({ props: p, elapsed: t }) => {
	const b = useBoard(), film = useFilm(), narrow = isNarrow(b), safe = safeOf(b), M = narrow ? safe.x : 128, rowY = narrow ? safe.y + safe.h - 150 : 800, ask = narrow && p.question ? fillText(p.question, { size: 150, maxWidth: safe.w, maxHeight: safe.h * 0.36 }, film) : { size: p.chapters.length ? 76 : 104, lines: 1 };
	const n = p.chapters.length + 1, W = b.W - M * 2, gap = 14, cw = (W - gap * (n - 1)) / n, qa = at(t, p.questionAt, 0.6), blink = 0.55 + 0.45 * Math.sin(Math.max(0, t - p.questionAt) * 4.2);
	// The chapters play again, clip by clip, up to the one that does not exist yet.
	const lap = Math.max(0, t - 0.9) / 5.2, head = M + (lap % 1) * W, playing = Math.min(n - 1, Math.floor((lap % 1) * n));
	return (
		<Board bg={INK}>
			<Abs x={M} y={narrow ? safe.y : 150}>
				<div style={{ display: 'flex', alignItems: 'center', gap: 34 }}>
					<div style={{ width: 132, height: 132, borderRadius: rd(32), background: PAPER, color: INK, display: 'grid', placeItems: 'center', fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 74, letterSpacing: tk(-0.06), transform: `scale(${lerp(0.9, 1, at(t, 0, 0.5))})` }}>{p.mark}</div>
					<Words text={p.name} t={t} cues={p.cues} size={narrow ? 120 : 132} maxWidth={narrow ? safe.w - 176 : 1460} maxLines={narrow ? 2 : 1} color={PAPER} />
				</div>
				<Line t={t} start={p.lineAt} size={54} weight={600} color="#B9BBC2" style={{ marginTop: 34 }}>{p.line}</Line>
			</Abs>
			{p.chapters.length ? <>
			{p.chapters.map((c, i) => { const e = at(t, 0.15 + i * 0.05, 0.55); return <div key={i} style={{ position: 'absolute', left: M + i * (cw + gap), top: rowY, width: cw * e, height: 150, borderRadius: rd(18), background: CLIP_COLORS[c as ClipColor], overflow: 'hidden', transform: `translateY(${t > 1.4 && playing === i ? -10 : 0}px)` }}><span style={{ position: 'absolute', left: 20, top: 12, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 62, letterSpacing: tk(-0.04), color: INK }}>{i + 1}</span></div>; })}
			<div style={{ position: 'absolute', left: M + (n - 1) * (cw + gap), top: rowY, width: cw, height: 150, borderRadius: rd(18), opacity: qa, border: `5px dashed rgba(246,246,242,${blink})`, boxSizing: 'border-box' }}><span style={{ position: 'absolute', left: 16, top: 7, fontFamily: FONT, fontWeight: BOLD, textTransform: CASE, fontSize: 62, letterSpacing: tk(-0.04), color: PAPER }}>{n}?</span></div>
			{t > 0.9 ? <div style={{ position: 'absolute', left: head - 2.5, top: rowY - 24, width: 5, height: 198, borderRadius: rd(3), background: PAPER, opacity: at(t, 0.9, 0.3) }} /> : null}
			</> : null}
			{p.question ? <Abs x={M} y={narrow ? safe.y + safe.h * 0.5 : p.chapters.length ? 672 : 790} style={narrow ? { transform: 'translateY(-50%)' } : undefined}><Words text={p.question} t={t} start={p.questionAt} size={ask.size} maxWidth={W} maxLines={ask.lines} color={PAPER} align={!narrow && p.chapters.length ? 'right' : 'left'} emph={{ mode: 'color', color: CLIP_COLORS.lime }} /></Abs> : null}
		</Board>
	);
};

// ------------------------------------------------------------------ Progress strip
export const ProgressStripProps = z.object({
	sections: z.array(z.object({ start: z.number(), end: z.number(), color: Accent })).min(1),
	hide: z.array(z.object({ from: z.number(), to: z.number() })).default([]).describe('times when the strip steps aside'),
	height: z.number().default(14),
});
/** A thin timeline along the bottom edge: one clip per chapter, filling up as the video plays. */
export const ProgressStrip: React.FC<ComponentProps<z.infer<typeof ProgressStripProps>>> = ({ props: p, time }) => {
	const a = p.sections[0].start, b = p.sections[p.sections.length - 1].end, W = useBoard().W, x = (s: number) => ((s - a) / (b - a)) * W, h = p.height;
	const show = p.hide.reduce((v, r) => Math.min(v, time < r.from ? 1 - at(time, r.from - 0.25, 0.25, 'exit') : time < r.to ? 0 : at(time, r.to, 0.4)), clamp((time - a) / 0.4));
	return (
		<Board>
			<div style={{ position: 'absolute', left: 0, bottom: 0, width: W, height: h, background: INK, transform: `translateY(${(1 - show) * (h + 2)}px)` }}>
				{p.sections.map((s, i) => { const w = x(s.end) - x(s.start) - 4, f = clamp((time - s.start) / (s.end - s.start)), c = CLIP_COLORS[s.color as ClipColor]; return <div key={i} style={{ position: 'absolute', left: x(s.start) + 2, top: 3, width: w, height: h - 6, borderRadius: rd(3), overflow: 'hidden', background: `color-mix(in oklab, ${c} 26%, ${INK})` }}><div style={{ width: `${f * 100}%`, height: '100%', background: c }} /></div>; })}
			</div>
		</Board>
	);
};
