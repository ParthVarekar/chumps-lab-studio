/**
 * P0 creator title & emphasis components measured from Chumps Lab's videos:
 *   SlideTitle       section title sliding in with directional motion blur ("User Input")
 *   TiltedLabel      bold rotated keyword/label with thick dark outline ("Variables", "Operators")
 *   TypewriterTitle  typed-on title with blinking cursor (exact duration = len / cps for combos)
 *   Stamp            verdict stamp ("FAILED" / "WORKS") slamming into angle with double border
 *   StrikeReplace    strikethrough on old text followed by replacement popping in
 */
import { fitText } from '@remotion/layout-utils';
import React from 'react';
import { Easing, interpolate, useVideoConfig } from 'remotion';
import { z } from 'zod';
import { useStudio } from '../context';
import { at } from '../film/kit';
import { landing, lift, overFootage, Plate } from '../look/flat';
import { displayWeight, type Look } from '../look/looks';
import type { ComponentProps } from './types';

const tone = (look: Look, c: string): string =>
	({ text: look.text, accent: look.accent, accent2: look.accent2, ink: look.strokeColor, white: '#ffffff', black: '#000000' } as Record<string, string>)[c] ?? c;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const snap = Easing.bezier(0.2, 0, 0, 1);

// ------------------------------------------------------------------ SlideTitle (P0)
export const SlideTitleProps = z.object({
	text: z.string().min(1).default('Section Title'),
	direction: z.enum(['left', 'right', 'up', 'down']).default('left'),
	color: z.string().default('white'),
	blurAmount: z.number().min(0).max(40).default(24).describe('directional motion blur in px at 1080p'),
	inFrames: z.number().int().min(4).max(24).default(9),
	uppercase: z.boolean().default(false),
	align: z.enum(['left', 'center', 'right']).default('center'),
});

/** Large bold sans-serif section title that slides in with directional motion blur and lands sharp. */
export const SlideTitle: React.FC<ComponentProps<z.infer<typeof SlideTitleProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { fps, width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const text = props.uppercase ? props.text.toUpperCase() : props.text;
	const color = tone(look, props.color);
	const fitted = fitText({ text, withinWidth: boxW * 0.94, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) });
	const fontSize = Math.min(fitted.fontSize, boxH * 0.8);
	const stroke = Math.max(look.textStroke, 0.12) * fontSize;

	const f = elapsed * fps;
	const inF = Math.max(1, props.inFrames);
	const p = snap(clamp01(f / inF));
	const pPrev = snap(clamp01((f - 1) / inF));
	const vel = f <= 0 || f >= inF ? 0 : Math.abs(p - pPrev) * inF * 0.45;
	const distX = (props.direction === 'left' ? -1 : props.direction === 'right' ? 1 : 0) * W * 0.38;
	const distY = (props.direction === 'up' ? -1 : props.direction === 'down' ? 1 : 0) * S * 0.28;
	const blurPx = clamp01(vel) * props.blurAmount * (S / 1080);
	const bx = props.direction === 'left' || props.direction === 'right' ? blurPx : 0;
	const by = props.direction === 'up' || props.direction === 'down' ? blurPx : 0;
	const fid = `st-blur-${layer.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
	const activeBlur = bx > 0.35 || by > 0.35;

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				display: 'flex',
				alignItems: 'center',
				justifyContent: props.align === 'left' ? 'flex-start' : props.align === 'right' ? 'flex-end' : 'center',
				transform: `translate(${distX * (1 - p)}px, ${distY * (1 - p)}px)`,
				opacity: clamp01(f / 2),
				filter: activeBlur ? `url(#${fid})` : undefined,
			}}
		>
			{activeBlur ? (
				<svg width={0} height={0} style={{ position: 'absolute' }}>
					<filter id={fid} x="-35%" y="-35%" width="170%" height="170%">
						<feGaussianBlur stdDeviation={`${bx.toFixed(2)} ${by.toFixed(2)}`} />
					</filter>
				</svg>
			) : null}
			<span
				style={{
					fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
					fontSize,
					lineHeight: 1,
					color,
					whiteSpace: 'pre',
					...(look.flat ? overFootage(look, fontSize, 0) : {
						letterSpacing: '-0.015em',
						WebkitTextStroke: `${stroke}px ${look.strokeColor}`,
						paintOrder: 'stroke fill',
						filter: `drop-shadow(0 ${0.005 * S}px ${0.014 * S}px rgba(0,0,0,0.55))`,
					}),
				}}
			>
				{text}
			</span>
		</div>
	);
};

// ------------------------------------------------------------------ TiltedLabel (P0)
export const TiltedLabelProps = z.object({
	text: z.string().min(1).default('Operators'),
	angle: z.number().min(-45).max(45).default(-26).describe('rotation angle in degrees'),
	color: z.string().default('white'),
	outlineColor: z.string().default('black'),
	uppercase: z.boolean().default(false),
});

/** Giant bold tilted label ("Variables", "Operators") that snaps/pops onto screen with thick dark outline. */
export const TiltedLabel: React.FC<ComponentProps<z.infer<typeof TiltedLabelProps>>> = ({ props, layer, elapsed, length }) => {
	const { look } = useStudio();
	const { fps, width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const text = props.uppercase ? props.text.toUpperCase() : props.text;
	const color = tone(look, props.color);
	const outline = tone(look, props.outlineColor);
	if (look.flat) {
		// The word on a solid plate. White and black are this component's own defaults: they mean "the look's colours".
		const bg = props.outlineColor === 'black' ? look.accent : outline, size = Math.min(fitText({ text, withinWidth: boxW * 0.8, fontFamily: look.fontDisplay, fontWeight: displayWeight(look), letterSpacing: `${look.tracking ?? -0.04}em` }).fontSize, boxH * 0.6);
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
				<div style={{ transform: `rotate(${props.angle}deg)`, filter: lift(size) }}><Plate text={text} t={elapsed} out={length > 1 ? length - 0.3 : undefined} size={size} bg={bg} color={props.color === 'white' ? undefined : color} tracking={look.tracking} radius={0.12} /></div>
			</div>
		);
	}
	const fitted = fitText({ text, withinWidth: boxW * 0.88, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) });
	const fontSize = Math.min(fitted.fontSize, boxH * 0.72);
	const stroke = fontSize * 0.16;

	// Fast 5-frame slam settle matching Chumps Lab's "Operators" entrance
	const f = elapsed * fps;
	const scale = f < 5 ? interpolate(f, [0, 4, 5], [2.2, 0.96, 1.0], { easing: snap, extrapolateRight: 'clamp' }) : 1;
	const opacity = interpolate(f, [0, 1.5], [0, 1], { extrapolateRight: 'clamp' });

	return (
		<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity }}>
			<span
				style={{
					display: 'inline-block',
					fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
					fontSize,
					lineHeight: 1,
					color,
					whiteSpace: 'pre',
					transform: `rotate(${props.angle}deg) scale(${scale})`,
					WebkitTextStroke: `${stroke}px ${outline}`,
					paintOrder: 'stroke fill',
					filter: `drop-shadow(0 ${0.008 * S}px ${0.018 * S}px rgba(0,0,0,0.65))`,
				}}
			>
				{text}
			</span>
		</div>
	);
};

// ------------------------------------------------------------------ TypewriterTitle (P0)
export const TypewriterTitleProps = z.object({
	text: z.string().min(1).default('Wait for it...'),
	charsPerSecond: z.number().min(6).max(60).default(18),
	color: z.string().default('white'),
	cursorColor: z.string().default('accent'),
	showCursor: z.boolean().default(true),
	mono: z.boolean().default(false),
	backdrop: z.boolean().default(false),
});

export function typewriterTitleBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = TypewriterTitleProps.partial().parse(raw);
	const text = p.text ?? 'Wait for it...';
	const cps = Math.max(1, p.charsPerSecond ?? 18);
	return { typingEnd: Math.max(0.1, text.length / cps) };
}

/** Deterministic typed-on title with blinking cursor; ideal for triggering a camera push right as typing completes. */
export const TypewriterTitle: React.FC<ComponentProps<z.infer<typeof TypewriterTitleProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const fontFamily = props.mono ? "'JetBrains Mono', monospace" : look.fontDisplay;
	const fontWeight = props.mono ? '700' : '400';
	const fitted = fitText({ text: props.text + '|', withinWidth: boxW * 0.9, fontFamily, fontWeight, letterSpacing: look.flat && !props.mono ? `${look.tracking ?? 0}em` : undefined });
	const fontSize = Math.min(fitted.fontSize, boxH * 0.68);
	const color = tone(look, props.color);
	const cursorCol = tone(look, props.cursorColor);

	const chars = Math.min(props.text.length, Math.max(0, Math.floor(elapsed * props.charsPerSecond + 0.001)));
	const shown = props.text.slice(0, chars);
	const done = chars >= props.text.length;
	const blinkOn = !done || Math.floor(elapsed * 2) % 2 === 0;

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				display: 'flex',
				alignItems: 'center',
				justifyContent: 'center',
				background: props.backdrop ? (look.flat ? look.background : 'rgba(11, 13, 18, 0.84)') : undefined,
				borderRadius: props.backdrop ? 0.014 * S : undefined,
				border: props.backdrop && !look.flat ? `2px solid rgba(255,255,255,0.12)` : undefined,
				boxSizing: 'border-box',
				padding: `0 ${0.016 * S}px`,
			}}
		>
			<span
				style={{
					fontFamily,
					fontWeight: Number(fontWeight),
					fontSize,
					lineHeight: 1.05,
					color,
					whiteSpace: 'pre',
					...(look.flat ? { letterSpacing: props.mono ? '-0.02em' : `${look.tracking ?? -0.04}em`, filter: props.backdrop ? undefined : lift(fontSize) } : { WebkitTextStroke: props.backdrop ? undefined : `${fontSize * 0.1}px ${look.strokeColor}`, paintOrder: 'stroke fill' }),
				}}
			>
				{shown}
				{props.showCursor && look.flat ? <span style={{ display: 'inline-block', width: '0.07em', height: '0.92em', marginLeft: '0.09em', verticalAlign: '-0.12em', borderRadius: '0.02em', background: cursorCol, opacity: blinkOn ? 1 : 0 }} /> : props.showCursor ? (
					<span style={{ color: cursorCol, opacity: blinkOn ? 1 : 0, marginLeft: '0.06em' }}>▍</span>
				) : null}
			</span>
		</div>
	);
};

// ------------------------------------------------------------------ Stamp (P0 / P1)
export const StampProps = z.object({
	text: z.string().min(1).default('FAILED'),
	color: z.string().default('#FF453A'),
	angle: z.number().min(-35).max(35).default(-14),
	slamFrames: z.number().int().min(3).max(15).default(5),
	bordered: z.boolean().default(true),
});

export function stampBeats(raw: Record<string, unknown>, fps: number): Record<string, number> {
	const p = StampProps.partial().parse(raw);
	const sf = Math.max(3, p.slamFrames ?? 5);
	return { impact: Math.max(0, sf - 1) / Math.max(1, fps || 30) };
}

/** Bold verdict stamp ("FAILED" / "WORKS") slamming down onto the frame with crisp double border. */
export const Stamp: React.FC<ComponentProps<z.infer<typeof StampProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { fps, width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const text = props.text.toUpperCase();
	const col = tone(look, props.color);
	const fitted = fitText({ text, withinWidth: boxW * 0.78, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) });
	const fontSize = Math.min(fitted.fontSize, boxH * 0.56);

	const f = elapsed * fps;
	const sf = Math.max(3, props.slamFrames);
	if (look.flat) {
		// One solid frame on ink. The component's own red means "the look's second accent".
		const c = /^#ff453a$/i.test(props.color) ? look.accent2 : col, size = Math.min(fitText({ text, withinWidth: boxW * 0.8, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) }).fontSize, boxH * 0.62), p = at(elapsed, 0, Math.max(0.24, (sf * 1.8) / fps));
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: clamp01(f / 2) }}>
				<div style={{ transform: `rotate(${props.angle}deg) scale(${1.5 - 0.5 * p})`, padding: `${0.1 * size}px ${0.26 * size}px ${0.13 * size}px`, borderRadius: 0.14 * size, background: props.bordered ? look.background : undefined, border: props.bordered ? `${0.085 * size}px solid ${c}` : undefined, color: c, fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: size, lineHeight: 1, letterSpacing: '-0.02em', whiteSpace: 'pre', filter: lift(size) }}>{text}</div>
			</div>
		);
	}
	const scale = f < sf
		? interpolate(f, [0, sf * 0.8, sf], [2.45, 0.93, 1.0], { easing: Easing.out(Easing.quad), extrapolateRight: 'clamp' })
		: 1.0;
	const opacity = interpolate(f, [0, 1.5], [0, 1], { extrapolateRight: 'clamp' });
	const bw = Math.max(3, Math.round(0.008 * S));

	return (
		<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity }}>
			<div
				style={{
					transform: `rotate(${props.angle}deg) scale(${scale})`,
					padding: `${0.012 * S}px ${0.03 * S}px`,
					border: props.bordered ? `${bw}px solid ${col}` : undefined,
					outline: props.bordered ? `${Math.max(2, Math.round(bw * 0.45))}px solid ${col}` : undefined,
					outlineOffset: props.bordered ? Math.max(3, Math.round(0.005 * S)) : undefined,
					borderRadius: 0.012 * S,
					background: props.bordered ? 'rgba(10,12,16,0.68)' : undefined,
					boxShadow: `0 ${0.01 * S}px ${0.025 * S}px rgba(0,0,0,0.55)`,
				}}
			>
				<span
					style={{
						fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
						fontSize,
						lineHeight: 0.95,
						color: col,
						letterSpacing: '0.06em',
						whiteSpace: 'pre',
						WebkitTextStroke: `${fontSize * 0.06}px #05070a`,
						paintOrder: 'stroke fill',
					}}
				>
					{text}
				</span>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ StrikeReplace (P1)
export const StrikeReplaceProps = z.object({
	oldText: z.string().min(1).default('SLOW WAY'),
	newText: z.string().min(1).default('FAST WAY'),
	strikeColor: z.string().default('#FF453A'),
	newColor: z.string().default('accent'),
	color: z.string().default('white'),
	delay: z.number().min(0.1).max(2.0).default(0.45).describe('seconds before strikethrough sweeps'),
});

export function strikeReplaceBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = StrikeReplaceProps.partial().parse(raw);
	const delay = p.delay ?? 0.45;
	return { strike: delay, replace: delay + 0.18 };
}

/** Shows oldText, strikes a red bar cleanly across it, then pops newText in below. */
export const StrikeReplace: React.FC<ComponentProps<z.infer<typeof StrikeReplaceProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const mainCol = tone(look, props.color);
	const strikeCol = tone(look, props.strikeColor);
	const newCol = tone(look, props.newColor);

	const maxLenText = props.oldText.length >= props.newText.length ? props.oldText : props.newText;
	const fitted = fitText({ text: maxLenText, withinWidth: boxW * 0.9, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) });
	const fontSize = Math.min(fitted.fontSize, boxH * 0.36);
	const stroke = fontSize * 0.1;

	const enterP = snap(clamp01(elapsed / 0.18));
	const strikeP = snap(clamp01((elapsed - props.delay) / 0.22));
	const newP = landing(look, 1.5)(clamp01((elapsed - (props.delay + 0.18)) / 0.24));
	if (look.flat) {
		const size = Math.min(fitText({ text: maxLenText, withinWidth: boxW * 0.94, fontFamily: look.fontDisplay, fontWeight: displayWeight(look), letterSpacing: `${look.tracking ?? -0.04}em` }).fontSize, boxH * 0.44), gone = at(elapsed, props.delay, 0.36), come = at(elapsed, props.delay + 0.18, 0.55), first = at(elapsed, 0, 0.5);
		const line = { overflow: 'hidden', lineHeight: 1.16, whiteSpace: 'pre' } as const;
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: size, letterSpacing: `${look.tracking ?? -0.04}em`, filter: lift(size) }}>
				<div style={{ position: 'relative' }}>
					<div style={{ ...line, color: `color-mix(in oklab, ${mainCol} ${100 - 45 * gone}%, ${look.background})` }}><span style={{ display: 'inline-block', transform: `translateY(${(1 - first) * 115}%)` }}>{props.oldText}</span></div>
					<div style={{ position: 'absolute', left: '-3%', top: '54%', height: size * 0.1, marginTop: -size * 0.05, width: `${106 * gone}%`, background: /^#ff453a$/i.test(props.strikeColor) ? look.accent2 : strikeCol, borderRadius: size * 0.03 }} />
				</div>
				<div style={{ ...line, color: newCol }}><span style={{ display: 'inline-block', transform: `translateY(${(1 - come) * 115}%)` }}>{props.newText}</span></div>
			</div>
		);
	}

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				display: 'flex',
				flexDirection: 'column',
				alignItems: 'center',
				justifyContent: 'center',
				gap: 0.015 * S,
				opacity: enterP,
			}}
		>
			<div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', opacity: 1 - 0.55 * strikeP, transform: `scale(${0.92 + 0.08 * enterP})` }}>
				<span
					style={{
						fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
						fontSize,
						lineHeight: 1.05,
						color: mainCol,
						whiteSpace: 'pre',
						WebkitTextStroke: `${stroke}px ${look.strokeColor}`,
						paintOrder: 'stroke fill',
					}}
				>
					{props.oldText}
				</span>
				{strikeP > 0 ? (
					<div
						style={{
							position: 'absolute',
							left: '-4%',
							top: '50%',
							height: Math.max(4, fontSize * 0.14),
							width: `${108 * strikeP}%`,
							background: strikeCol,
							borderRadius: 99,
							transform: 'translateY(-50%) rotate(-1.5deg)',
							boxShadow: `0 2px 10px rgba(0,0,0,0.45)`,
						}}
					/>
				) : null}
			</div>
			<div
				style={{
					opacity: clamp01(newP),
					transform: `translateY(${(1 - newP) * 0.025 * S}px) scale(${0.8 + 0.2 * newP})`,
				}}
			>
				<span
					style={{
						fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
						fontSize: fontSize * 1.08,
						lineHeight: 1.05,
						color: newCol,
						whiteSpace: 'pre',
						WebkitTextStroke: `${stroke * 1.1}px ${look.strokeColor}`,
						paintOrder: 'stroke fill',
					}}
				>
					{props.newText}
				</span>
			</div>
		</div>
	);
};
