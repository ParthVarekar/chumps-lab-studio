/**
 * How a flat look draws (the launch film's): no outlines, no glow, no springs. Type is large, tightly spaced and rises
 * from behind a mask; marks are single solid lines; labels sit on solid plates; things arrive fast and stay put.
 *
 * The classic components ask here, so `flat` in a look restyles all of them. Without it they draw exactly as before.
 */
import React, { useMemo } from 'react';
import { Easing } from 'remotion';
import { at, BOLD, EASE, FILM_TYPE, INK, layoutText, PAPER, useFilm, Words } from '../film/kit';
import type { Look } from './looks';

/** The end of a move: a look with springs swings past its place by `back`, a flat one lands. */
export const landing = (look: Look, back: number) => (look.flat ? EASE.out : Easing.out(Easing.back(back)));

/** Ink on light colours, paper on dark ones. */
export const inkOn = (color: string): string => {
	const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim())?.[1], full = hex && hex.length < 6 ? [...hex].slice(0, 3).map((c) => c + c).join('') : hex;
	const rgb = full ? [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) : /rgba?\(([^)]+)\)/.exec(color)?.[1].split(/[ ,/]+/).slice(0, 3).map(Number);
	if (!rgb || rgb.some((n) => !Number.isFinite(n))) return INK;
	const [r, g, b] = rgb.map((n) => { const x = n / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
	return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? INK : PAPER;
};

/** A soft dark shadow that keeps type readable on bright footage and disappears on dark footage. */
export const lift = (size: number) => `drop-shadow(0 0 ${0.022 * size}px rgba(8,9,11,0.8)) drop-shadow(0 ${0.012 * size}px ${0.12 * size}px rgba(8,9,11,0.6))`;

/** Css for type that sits straight on the footage. `outline` is what a look with outlines draws, as a share of the size. */
export const overFootage = (look: Look, size: number, outline: number): React.CSSProperties =>
	look.flat ? { letterSpacing: `${look.tracking ?? -0.04}em`, filter: lift(size) } : { WebkitTextStroke: `${outline * size}px ${look.strokeColor}`, paintOrder: 'stroke fill' };

export interface FlatTypeProps {
	text: string;
	t: number;
	/** Seconds the text is on screen: it leaves just before that. */
	length?: number;
	/** The box it fills, in px. */
	w: number;
	h: number;
	color: string;
	/** Colour of words between asterisks. */
	accent: string;
	align?: 'left' | 'center' | 'right';
	maxLines?: number;
	weight?: number;
	tracking?: number;
	/** false: it is simply there. */
	rises?: boolean;
}

/** Big type that rises word by word, as large as its box allows on one or more lines. */
export const FlatType: React.FC<FlatTypeProps> = ({ text, t, length, w, h, color, accent, align = 'center', maxLines = 2, weight: heavy = 700, tracking: tight = -0.045, rises = true }) => {
	const film = useFilm(), weight = film === FILM_TYPE ? heavy : film.weight, tracking = tight + film.tracking - FILM_TYPE.tracking;
	// One line unless a second one makes the type clearly larger.
	const fit = useMemo(() => Array.from({ length: maxLines }, (_, i) => i + 1)
		.map((lines) => ({ lines, size: layoutText(text, { ...film, size: (h * 0.94) / (lines * Math.max(1.04, film.leading)), maxWidth: w * 0.98, maxLines: lines, weight, tracking }).size }))
		.reduce((a, b) => (b.size > a.size * 1.15 ? b : a)), [text, w, h, maxLines, weight, tracking, film]);
	return (
		<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', filter: lift(fit.size) }}>
			<Words text={text} t={rises ? t : 1e3} size={fit.size} maxLines={fit.lines} maxWidth={w * 0.98} color={color} align={align} weight={heavy} tracking={tight} leading={1.04}
				emph={{ mode: 'color', color: accent }} out={rises && length !== undefined && length > 0.9 ? length - 0.36 : undefined} />
		</div>
	);
};

/** A solid plate with a line of type on it: it opens from one side and the type rises inside it. */
export const Plate: React.FC<{ text: string; t: number; start?: number; out?: number; size: number; bg: string; color?: string; weight?: number; tracking?: number; family?: string; radius?: number; from?: 'left' | 'right'; style?: React.CSSProperties }> =
	({ text, t, start = 0, out, size, bg, color, weight = BOLD, tracking = -0.03, family = 'var(--film-font, Inter)', radius = 0.16, from = 'left', style }) => {
		const open = at(t, start, 0.45), rise = at(t, start + 0.09, 0.5), shut = out === undefined ? 0 : at(t, out, 0.26, 'exit'), side = 100 * (1 - open * (1 - shut));
		return (
			<div style={{ display: 'inline-block', background: bg, color: color ?? inkOn(bg), fontFamily: family, fontWeight: weight, fontSize: size, lineHeight: 1.1, letterSpacing: `${tracking}em`, whiteSpace: 'pre', overflow: 'hidden', padding: `${0.2 * size}px ${0.42 * size}px ${0.24 * size}px`, borderRadius: radius * size, clipPath: from === 'left' ? `inset(0 ${side}% 0 0 round ${radius * size}px)` : `inset(0 0 0 ${side}% round ${radius * size}px)`, ...style }}>
				<span style={{ display: 'inline-block', transform: `translateY(${(1 - rise) * 120}%)` }}>{text}</span>
			</div>
		);
	};
