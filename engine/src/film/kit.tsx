/**
 * The film kit: the shared craft behind every film scene (chapters, statements, UI shots, quizzes…).
 *
 * Scenes are drawn on a board and scaled to the sequence, so one scene looks the same at 720p and 4K. The board is
 * 1920×1080 for landscape video. A square or vertical video gets a board of its own shape, 1080 along the short side,
 * and the scenes stack what stands side by side on the wide one.
 * Everything is a pure function of the scene's local time `t` (seconds), so renders are deterministic.
 *
 * Colour has one job: it says which chapter you are in. A chapter owns one clip colour (like a clip label on a
 * timeline), the type is ink on that colour, and the product's own dark UI supplies the contrast.
 *
 * Colours, type and corners belong to the look (Look.film). They are CSS variables whose fallback is the launch film's, so a
 * scene names "mango" or INK and every look fills in its own. Type that is measured asks `useFilm()`.
 */
import { measureText } from '@remotion/layout-utils';
import React, { createContext, useContext, useMemo } from 'react';
import { Easing, useVideoConfig } from 'remotion';
import { useStudio } from '../context';
import type { Look } from '../look/looks';

export interface BoardSize { W: number; H: number }
export const WIDE: BoardSize = { W: 1920, H: 1080 };
/** The board for a frame of this size. */
export const boardFor = (width: number, height: number): BoardSize => {
	const a = width / height;
	return a > 1.5 ? WIDE : a >= 1 ? { W: Math.round(1080 * a), H: 1080 } : { W: 1080, H: Math.round(1080 / a) };
};
/** Not wide enough to put a text and a picture beside each other. */
export const isNarrow = (b: BoardSize) => b.W < 1500;
/** The part of a narrow board that stays clear of the edges and, in vertical video, of the names and buttons that apps lay over it. */
export const safeOf = (b: BoardSize) => { const long = Math.max(0, b.H - 1080), top = Math.round(72 + long * 0.14), bottom = Math.round(72 + long * 0.36); return { x: 72, y: top, w: b.W - 144, h: b.H - top - bottom }; };

// ------------------------------------------------------------------ numbers and curves
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** Arrivals land softly (`out`), cameras ease both ends (`inOut`), exits accelerate away (`exit`). No bounce. */
export const EASE = {
	out: Easing.bezier(0.16, 1, 0.3, 1),
	inOut: Easing.bezier(0.65, 0, 0.35, 1),
	exit: Easing.bezier(0.5, 0, 0.9, 0.3),
	std: Easing.bezier(0.2, 0, 0, 1),
	linear: (x: number) => x,
} as const;
export type EaseName = keyof typeof EASE;

/** 0→1 progress of a move that starts at `start` and takes `dur` seconds. */
export const at = (t: number, start: number, dur: number, ease: EaseName = 'out') => EASE[ease](clamp((t - start) / Math.max(1e-3, dur)));

// ------------------------------------------------------------------ colour
export const INK = 'var(--film-ink, #121316)';
export const PAPER = 'var(--film-paper, #F6F6F2)';
export const CLIP_COLORS = {
	mango: 'var(--film-mango, #FFB224)',
	iris: 'var(--film-iris, #9A8DFF)',
	rose: 'var(--film-rose, #FF8AB5)',
	ember: 'var(--film-ember, #FF6A4A)',
	mint: 'var(--film-mint, #3BD9A8)',
	sky: 'var(--film-sky, #56B4FF)',
	lime: 'var(--film-lime, #C9F24F)',
} as const;
export type ClipColor = keyof typeof CLIP_COLORS;
export const GROUNDS = ['ink', 'paper', ...(Object.keys(CLIP_COLORS) as ClipColor[])] as const;
export type GroundName = (typeof GROUNDS)[number];

/** How the type of film scenes is set in this look. */
export interface FilmType { family: string; weight: number; tracking: number; leading: number; upper: boolean; /** small type */ body: string }
export const FILM_TYPE: FilmType = { family: 'Inter', weight: 700, tracking: -0.045, leading: 1.02, upper: false, body: 'Inter' };
export const filmType = (look?: Look): FilmType => { const f = look?.film; return f ? { family: f.font ?? 'Inter', weight: f.weight ?? 700, tracking: f.tracking ?? FILM_TYPE.tracking, leading: f.leading ?? FILM_TYPE.leading, upper: !!f.upper, body: look.fontBody } : FILM_TYPE; };
export const useFilm = (): FilmType => { const { look } = useStudio(); return useMemo(() => filmType(look), [look]); };
const rgbOf = (hex: string) => { const h = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt((h.length === 3 ? [...h].map((c) => c + c).join('') : h).slice(i, i + 2), 16)); };
const mixed = (a: string, b: string, share: number) => { const x = rgbOf(a), y = rgbOf(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * share)).join(',')})`; };
/** The CSS variables of a look, for the element everything is drawn in. */
export const filmVars = (look?: Look): React.CSSProperties => {
	const f = look?.film, type = filmType(look);
	if (!f) return {};
	return {
		'--film-ink': f.ink, '--film-paper': f.paper, '--film-soft-ink': mixed(f.paper, f.ink, 0.34), '--film-well-ink': mixed(f.ink, f.paper, 0.07), '--film-soft-paper': mixed(f.ink, f.paper, 0.3), '--film-well-paper': mixed(f.paper, f.ink, 0.07),
		...Object.fromEntries(Object.keys(CLIP_COLORS).map((name, i) => [`--film-${name}`, f.colors[i % f.colors.length]])),
		'--film-font': type.family.includes(',') ? type.family : `'${type.family}'`, '--film-body': `'${look!.fontBody}'`, '--film-weight': type.weight, '--film-track': `${(type.tracking - FILM_TYPE.tracking).toFixed(4)}em`, '--film-round': f.radius ?? 1, '--film-case': type.upper ? 'uppercase' : 'none', fontSynthesis: 'none', fontVariantNumeric: 'lining-nums',
	} as React.CSSProperties;
};
/** A corner of `px`, as round as the look wants it. */
export const rd = (px: number) => `calc(${px}px * var(--film-round, 1))`;
/** Letter spacing in em, plus what the look's type needs. */
export const tk = (em: number) => `calc(${em}em + var(--film-track, 0em))`;
export const BOLD = 'var(--film-weight, 700)' as unknown as number;
/** Capitals, where the look sets its display type that way. */
export const CASE = 'var(--film-case, none)' as 'none';
const metrics = new Map<string, { base: number; cap: number; round: number }>();
/** Where the letters of a font sit in a line of height `leading`, in em from its top: the baseline, the height of capitals, the middle of an o. */
export const lineOf = (type: FilmType) => {
	const key = `${type.family}|${type.weight}|${type.leading}`;
	let m = metrics.get(key);
	if (!m) {
		if (type.family === 'Inter' && type.leading === 1.02) m = { base: 0.874, cap: 0.727, round: 0.602 };
		else {
			const c = document.createElement('canvas').getContext('2d')!; c.font = `${type.weight} 200px ${type.family.includes(',') ? type.family : `'${type.family}'`}, sans-serif`;
			const H = c.measureText('H'), o = c.measureText('o'), a = H.fontBoundingBoxAscent / 200, d = H.fontBoundingBoxDescent / 200, base = (type.leading - a - d) / 2 + a;
			m = { base, cap: H.actualBoundingBoxAscent / 200, round: base - (o.actualBoundingBoxAscent - o.actualBoundingBoxDescent) / 400 };
		}
		metrics.set(key, m);
	}
	return m;
};

export interface GroundTokens {
	bg: string;
	/** Type and solid shapes. */
	fg: string;
	/** Secondary type: still ≥ 4.5:1 on the ground. */
	soft: string;
	/** Hairlines and empty tracks. */
	line: string;
	/** Quiet fills (tiles, wells). */
	well: string;
	/** The one colour that marks something: the chapter colour on dark, ink on a coloured ground. */
	accent: string;
	onAccent: string;
	shadow: string;
	dark: boolean;
}

/** Tokens for a ground. `accent` names the chapter colour used on neutral grounds and on dark UI. */
export const ground = (name: GroundName, accent: ClipColor = 'mango'): GroundTokens => {
	if (name === 'ink') return { bg: INK, fg: PAPER, soft: 'var(--film-soft-ink, #A9ABB2)', line: 'rgba(246,246,242,0.16)', well: 'var(--film-well-ink, #1E2024)', accent: CLIP_COLORS[accent], onAccent: INK, shadow: '0 60px 120px rgba(0,0,0,0.55), 0 12px 32px rgba(0,0,0,0.45)', dark: true };
	if (name === 'paper') return { bg: PAPER, fg: INK, soft: 'var(--film-soft-paper, #55575E)', line: 'rgba(18,19,22,0.14)', well: 'var(--film-well-paper, #E9E9E4)', accent: CLIP_COLORS[accent], onAccent: INK, shadow: '0 60px 120px rgba(18,19,22,0.26), 0 12px 32px rgba(18,19,22,0.18)', dark: false };
	const c = CLIP_COLORS[name];
	return { bg: c, fg: INK, soft: `color-mix(in oklab, ${INK} 78%, ${c})`, line: 'rgba(18,19,22,0.2)', well: `color-mix(in oklab, ${c} 86%, ${INK})`, accent: INK, onAccent: c, shadow: `0 60px 120px color-mix(in oklab, ${INK} 46%, transparent), 0 14px 34px color-mix(in oklab, ${INK} 34%, transparent)`, dark: false };
};

// ------------------------------------------------------------------ the board
export const FONT = 'var(--film-font, Inter), "Segoe UI", sans-serif';
/** Small type: the look's body face. */
export const BODY = 'var(--film-body, Inter), "Segoe UI", sans-serif';
export const MONO = '"JetBrains Mono", Consolas, monospace';

/** The board of the sequence being drawn. */
export const useBoard = (): BoardSize => { const { width, height } = useVideoConfig(); return useMemo(() => boardFor(width, height), [width, height]); };
const BoardContext = createContext<BoardSize>(WIDE);
/** The board this is drawn on (inside a <Board>). */
export const useOwnBoard = () => useContext(BoardContext);

/** The board, scaled to the sequence. Children use board pixels. `size`: the board the scene was laid out for, when that is not the sequence's own (then it is letterboxed). */
export const Board: React.FC<{ bg?: string; size?: BoardSize; children?: React.ReactNode }> = ({ bg, size, children }) => {
	const { width: W, height: H } = useVideoConfig(), own = useBoard(), b = size ?? own;
	const s = Math.min(W / b.W, H / b.H);
	return (
		<BoardContext.Provider value={b}>
			<div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: bg }}>
				<div style={{ position: 'absolute', left: (W - b.W * s) / 2, top: (H - b.H * s) / 2, width: b.W, height: b.H, transform: `scale(${s})`, transformOrigin: '0 0', fontFamily: FONT }}>{children}</div>
			</div>
		</BoardContext.Provider>
	);
};

export const Abs: React.FC<{ x?: number; y?: number; w?: number | string; h?: number | string; style?: React.CSSProperties; children?: React.ReactNode }> = ({ x = 0, y = 0, w, h, style, children }) => (
	<div style={{ position: 'absolute', left: x, top: y, width: w, height: h, ...style }}>{children}</div>
);

// ------------------------------------------------------------------ type
interface Tok { text: string; emph: boolean; i: number }

/** "An *AI* edited this" → words, with the ones between asterisks marked. `\n` forces a line break. */
export const tokens = (text: string): Tok[][] => {
	let emph = false, i = 0;
	return text.split(/\n/).map((line) =>
		line.trim().split(/\s+/).filter(Boolean).map((raw) => {
			const open = raw.startsWith('*'), close = /\*[.,!?;:]*$/.test(raw) && raw.length > 1;
			if (open) emph = true;
			const tok = { text: raw.replace(/\*/g, ''), emph, i: i++ };
			if (close) emph = false;
			return tok;
		}));
};
export const plainText = (text: string) => text.replace(/\*/g, '').replace(/\s+/g, ' ').trim();

const widthCache = new Map<string, number>();
/** Width of a run of text in em. */
export const wordWidth = (text: string, weight = 700, tracking = -0.045, family = 'Inter', upper = false): number => {
	if (upper) return wordWidth(text.toUpperCase(), weight, tracking, family);
	const key = `${family}|${weight}|${tracking}|${text}`;
	let w = widthCache.get(key);
	if (w === undefined) {
		w = measureText({ text, fontFamily: family, fontSize: 100, fontWeight: String(weight), letterSpacing: `${tracking * 100}px` }).width / 100;
		widthCache.set(key, w);
	}
	return w;
};

/**
 * Lay text out so it always fits: the largest size (≤ `size`) whose lines fit `maxWidth` in `maxLines`, with the
 * lines balanced so no word is left alone. Weak-model copy of any length stays inside its box.
 */
/** The width of a word in the look's own type. `tracking`: as it would be in the launch film's. */
export const typeWidth = (text: string, type: FilmType, tracking = FILM_TYPE.tracking) => wordWidth(text, type.weight, tracking + type.tracking - FILM_TYPE.tracking, type.family, type.upper);

export const layoutText = (text: string, o: { size: number; maxWidth: number; maxLines: number; weight: number; tracking: number; family: string; upper?: boolean }): { size: number; lines: Tok[][] } => {
	const hard = tokens(o.upper ? text.toUpperCase() : text);
	const space = 0.26 + o.tracking;
	const wrap = (toks: Tok[], limit: number) => {
		const lines: Tok[][] = [];
		let cur: Tok[] = [], w = 0;
		for (const k of toks) {
			const kw = wordWidth(k.text, o.weight, o.tracking, o.family);
			if (cur.length && w + space + kw > limit) { lines.push(cur); cur = [k]; w = kw; } else { w += (cur.length ? space : 0) + kw; cur.push(k); }
		}
		if (cur.length) lines.push(cur);
		return lines;
	};
	const widest = (lines: Tok[][]) => Math.max(...lines.map((l) => l.reduce((a, k, j) => a + (j ? space : 0) + wordWidth(k.text, o.weight, o.tracking, o.family), 0)));
	for (let size = o.size; size > 18; size *= 0.96) {
		const limit = o.maxWidth / size;
		const lines = hard.flatMap((l) => wrap(l, limit));
		if (lines.length > o.maxLines || widest(lines) > limit + 1e-3) continue;
		// Balance: the narrowest limit that keeps the same number of lines.
		let lo = 0, hi = limit;
		for (let k = 0; k < 14; k++) {
			const mid = (lo + hi) / 2, trial = hard.flatMap((l) => wrap(l, mid));
			if (trial.length <= lines.length && widest(trial) <= mid + 1e-3) hi = mid; else lo = mid;
		}
		return { size, lines: hard.flatMap((l) => wrap(l, hi)) };
	}
	return { size: 18, lines: hard.flatMap((l) => wrap(l, o.maxWidth / 18)) };
};

/** On a narrow board a line break made for a wide one stays only while its halves still fit; if they have to wrap again, the words flow freely. */
export const settled = (text: string, size: number, maxWidth: number, type: Omit<FilmType, 'leading' | 'body'>): string => {
	if (!text.includes('\n')) return text;
	const free = text.replace(/\*\s*\n\s*\*/g, ' ').replace(/\s*\n\s*/g, ' ');
	return layoutText(text, { ...type, size, maxWidth, maxLines: 99 }).lines.length > text.split('\n').filter((l) => l.trim()).length ? free : text;
};
/** The largest type (≤ `size`) that fits a box, over as many lines as that takes: for narrow boards, where height is what there is most of. */
export const fillText = (text: string, o: { size: number; maxWidth: number; maxHeight: number }, type: FilmType = FILM_TYPE): { size: number; lines: number } => {
	const base = { maxWidth: o.maxWidth, ...type };
	for (let size = o.size; ; size *= 0.95) {
		const lay = layoutText(settled(text, size, o.maxWidth, type), { ...base, size, maxLines: Math.max(1, Math.floor(o.maxHeight / (size * type.leading))) });
		if (lay.lines.length * lay.size * type.leading <= o.maxHeight + 1 || size < 34) return { size: lay.size, lines: lay.lines.length };
	}
};

export interface WordsProps {
	text: string;
	t: number;
	size: number;
	color: string;
	maxWidth: number;
	maxLines?: number;
	/** When each word arrives (seconds). Missing entries follow the word before by `stagger`. */
	cues?: number[];
	start?: number;
	stagger?: number;
	/** Seconds when the line leaves (upwards, behind its mask). */
	out?: number;
	weight?: number;
	leading?: number;
	tracking?: number;
	align?: 'left' | 'center' | 'right';
	/** How *marked* words look: a solid block behind them, or just another colour. */
	emph?: { mode: 'block' | 'color'; color: string; on?: string };
	mono?: boolean;
	dur?: number;
}

/** Type that slides out from behind a mask, word by word, on the spoken word. */
export const Words: React.FC<WordsProps> = ({ text, t, size, color, maxWidth, maxLines = 3, cues, start = 0, stagger = 0.045, out, weight: heavy, leading: high, tracking: tight, align = 'left', emph, mono, dur = 0.55 }) => {
	const film = useFilm(), family = mono ? 'JetBrains Mono' : film.family, upper = !mono && film.upper;
	const weight = film === FILM_TYPE || mono ? heavy ?? 700 : film.weight, leading = Math.max(high ?? 0, film.leading) || 1.02, tracking = (tight ?? FILM_TYPE.tracking) + (mono ? 0 : film.tracking - FILM_TYPE.tracking);
	const narrow = isNarrow(useBoard()), lay = useMemo(() => layoutText(narrow ? settled(text, size, maxWidth, { weight, tracking, family, upper }) : text, { size, maxWidth, maxLines, weight, tracking, family, upper }), [text, size, maxWidth, maxLines, weight, tracking, family, upper, narrow]);
	const s = lay.size, plain = family === 'Inter' && film.leading === FILM_TYPE.leading, sits = plain || !emph ? { base: 0.874, cap: 0.727 } : lineOf({ ...film, family, weight, leading });
	let prev = start - stagger;
	const when = new Map<number, number>();
	for (const k of lay.lines.flat()) { const c = cues?.[k.i]; prev = c !== undefined && Number.isFinite(c) ? c : prev + stagger; when.set(k.i, prev); }
	return (
		<div style={{ width: maxWidth, textAlign: align, fontFamily: `${family}, ${mono ? 'Consolas, monospace' : 'sans-serif'}`, fontWeight: weight, fontSize: s, lineHeight: leading, letterSpacing: `${tracking}em`, color }}>
			{lay.lines.map((line, li) => {
				// A marked line with a g, p or y needs a deeper block, or the tail of the letter vanishes into the ground.
				const deep = line.some((k) => k.emph && /[gjpqyQ,;]/.test(k.text));
				return <div key={li} style={{ whiteSpace: 'nowrap', height: s * leading }}>
					{line.map((k, j) => {
						const p = at(t, when.get(k.i)!, dur);
						const q = out === undefined ? 0 : at(t, out + (li * 0.03 + j * 0.012), 0.26, 'exit');
						const block = k.emph && emph?.mode === 'block';
						const joinL = block && j > 0 && line[j - 1].emph, joinR = block && j < line.length - 1 && line[j + 1].emph;
						return (
							<span key={k.i} style={{ display: 'inline-block', position: 'relative', overflow: 'hidden', verticalAlign: 'top', height: s * (leading + 0.2), marginTop: -s * 0.1, padding: `${s * 0.1}px ${s * (joinR ? 0 : 0.055)}px 0 ${joinL ? s * (0.26 + tracking) + 1 : s * 0.055}px`, marginLeft: joinL ? -1 : j ? s * (0.26 + tracking) - s * 0.055 - (block && !joinL ? -s * 0.02 : 0) : -s * 0.055, marginRight: -s * (joinR ? 0 : 0.055), boxSizing: 'border-box' }}>
								{block ? <span style={{ position: 'absolute', left: 0, right: 0, top: s * (plain ? 0.16 : 0.1 + sits.base - sits.cap - 0.087), height: s * (plain ? (deep ? 1.04 : 0.92) : sits.cap + (deep ? 0.313 : 0.193)), background: emph!.color, borderRadius: `${rd(joinL ? 0 : s * 0.08)} ${rd(joinR ? 0 : s * 0.08)} ${rd(joinR ? 0 : s * 0.08)} ${rd(joinL ? 0 : s * 0.08)}`, transformOrigin: '0 50%', transform: `scaleX(${at(t, when.get(k.i)! - 0.06, 0.4)}) translateY(${-q * 120}%)` }} /> : null}
								<span style={{ display: 'inline-block', position: 'relative', color: k.emph && emph ? (block ? emph.on ?? color : emph.color) : undefined, transform: `translateY(${(1 - p) * 112 - q * 118}%)`, opacity: p <= 0.001 ? 0 : 1 }}>{k.text}</span>
							</span>
						);
					})}
				</div>;
			})}
		</div>
	);
};

/** A plain line of small type that rises a little as it fades in (never for hero lines). */
export const Line: React.FC<{ t: number; start?: number; out?: number; size?: number; color: string; weight?: number; mono?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ t, start = 0, out, size = 34, color, weight = 600, mono, children, style }) => {
	const p = at(t, start, 0.45), q = out === undefined ? 0 : at(t, out, 0.22, 'exit');
	return <div style={{ fontFamily: mono ? MONO : BODY, fontWeight: weight, fontSize: size, letterSpacing: mono ? '-0.01em' : '-0.02em', lineHeight: 1.25, color, opacity: p * (1 - q), transform: `translateY(${(1 - p) * 14 - q * 10}px)`, ...style }}>{children}</div>;
};

// ------------------------------------------------------------------ odometer
const DIGITS = '0123456789';
/** Rolling digits that land on `value`. Tabular, sharp, no blur. */
export const Odometer: React.FC<{ value: string; t: number; start?: number; dur?: number; size: number; color: string; weight?: number }> = ({ value, t, start = 0, dur = 1.1, size, color, weight = BOLD }) => (
	<span style={{ display: 'inline-flex', fontFamily: FONT, fontWeight: weight, fontSize: size, lineHeight: 1, letterSpacing: tk(-0.05), color, fontVariantNumeric: 'tabular-nums lining-nums' }}>
		{[...value].map((ch, i, a) => {
			const d = DIGITS.indexOf(ch);
			if (d < 0) return <span key={i} style={{ opacity: at(t, start, 0.3) }}>{ch}</span>;
			const p = at(t, start + (a.length - 1 - i) * 0.05, dur);
			const turns = 1 + (a.length - i) * 0.5;
			const pos = p * (Math.ceil(turns) * 10 + d);
			return (
				<span key={i} style={{ display: 'inline-block', height: size, overflow: 'hidden', opacity: at(t, start, 0.12, 'linear') }}>
					<span style={{ display: 'block', transform: `translateY(${-(pos % 10) * size}px)` }}>
						{[...DIGITS, '0'].map((x, k) => <span key={k} style={{ display: 'block', height: size }}>{x}</span>)}
					</span>
				</span>
			);
		})}
	</span>
);
