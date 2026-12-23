/**
 * P1 creator graphic, annotation & telemetry components inspired by Fireship, colsto, bog, and modern explainers:
 *   CounterRoll       animated numerical counter with prefix/suffix/label
 *   CursorGlide       stage pointer gliding along a vector and clicking with expanding ripple rings
 *   ToastCard         notification / status toast card (info, success, warning, error)
 *   BracketCallout    progressive architectural bracket drawing along an edge with bold uppercase label
 *   DiagramFlow       2-node primitive architecture diagram: source box -> drawing arrow -> target box
 *   DocHighlightCard  off-white evidence quote/source card with corner badge & animated highlighter sweep
 *   ProgressBar       smooth progress bar filling from fromPct to toPct
 *   BeforeAfter       animated comparison divider sweeping cleanly across before/after tags
 *   ChapterCard       numbered chapter opener card
 */
import { fitText } from '@remotion/layout-utils';
import React from 'react';
import { Easing, Img, useVideoConfig } from 'remotion';
import { z } from 'zod';
import { useAsset, useStudio } from '../context';
import { at, EASE, Odometer, Words, wordWidth } from '../film/kit';
import { Cursor } from '../film/stage';
import { inkOn, landing, Plate } from '../look/flat';
import { FlatClick } from './Effects';
import { displayWeight, type Look } from '../look/looks';
import type { ComponentProps } from './types';

const tone = (look: Look, c: string): string =>
	({ text: look.text, accent: look.accent, accent2: look.accent2, ink: look.strokeColor, white: '#ffffff', black: '#000000' } as Record<string, string>)[c] ?? c;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const outCubic = Easing.out(Easing.cubic);
const snap = Easing.bezier(0.2, 0, 0, 1);

// ------------------------------------------------------------------ CounterRoll (P1)
export const CounterRollProps = z.object({
	from: z.number().default(0),
	to: z.number().default(100),
	prefix: z.string().default(''),
	suffix: z.string().default('%'),
	decimals: z.number().int().min(0).max(3).default(0),
	label: z.string().default('PERFORMANCE'),
	rollDuration: z.number().min(0.2).max(4).default(1.1),
	color: z.string().default('accent'),
	textColor: z.string().default('white'),
	card: z.boolean().default(true),
});

export function counterRollBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = CounterRollProps.partial().parse(raw);
	const roll = Math.max(0.15, p.rollDuration ?? 1.1);
	const k = roll / 1.1;
	return { tick1: 0.15 * k, tick2: 0.48 * k, tick3: 0.8 * k, rollEnd: roll };
}

export const CounterRoll: React.FC<ComponentProps<z.infer<typeof CounterRollProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const u = outCubic(clamp01(elapsed / Math.max(0.15, props.rollDuration)));
	const pop = landing(look, 1.25)(clamp01(elapsed / 0.22));
	const val = props.from + (props.to - props.from) * u;
	const formatted = `${props.prefix}${val.toLocaleString('en-US', {
		minimumFractionDigits: props.decimals,
		maximumFractionDigits: props.decimals,
	})}${props.suffix}`;

	const maxStr = `${props.prefix}${props.to.toLocaleString('en-US', {
		minimumFractionDigits: props.decimals,
		maximumFractionDigits: props.decimals,
	})}${props.suffix}`;
	const fitted = fitText({ text: maxStr, withinWidth: boxW * 0.86, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) });
	const numSize = Math.min(fitted.fontSize, boxH * (props.label ? 0.48 : 0.68));
	const col = tone(look, props.color);
	const tCol = tone(look, props.textColor);
	if (look.flat) {
		const size = Math.min(fitText({ text: maxStr, withinWidth: boxW * 0.84, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) }).fontSize, boxH * (props.label ? 0.56 : 0.74)), open = at(elapsed, 0, 0.45);
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: boxH * 0.05, background: props.card ? look.background : undefined, clipPath: props.card ? `inset(${(1 - open) * 50}% 0 round ${look.cardRadius * S}px)` : undefined }}>
				<Odometer value={maxStr} t={elapsed} dur={props.rollDuration} size={size} color={col} />
				{props.label ? <span style={{ fontFamily: look.fontBody, fontWeight: 600, fontSize: Math.min(boxH * 0.14, 0.055 * S), letterSpacing: '-0.02em', color: tCol, opacity: 0.72 * at(elapsed, 0.2, 0.4) }}>{props.label}</span> : null}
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
				gap: 0.008 * S,
				background: props.card ? 'rgba(13, 16, 23, 0.9)' : undefined,
				border: props.card ? `${Math.max(2, 0.003 * S)}px solid rgba(255,255,255,0.14)` : undefined,
				borderRadius: props.card ? 0.016 * S : undefined,
				boxShadow: props.card ? look.shadow : undefined,
				transform: `scale(${0.86 + 0.14 * pop})`,
				opacity: clamp01(elapsed / 0.12),
			}}
		>
			<span
				style={{
					fontFamily: look.fontDisplay, fontWeight: displayWeight(look),
					fontSize: numSize,
					lineHeight: 0.95,
					color: col,
					fontVariantNumeric: 'tabular-nums',
					WebkitTextStroke: props.card ? undefined : `${numSize * 0.1}px ${look.strokeColor}`,
					paintOrder: 'stroke fill',
				}}
			>
				{formatted}
			</span>
			{props.label ? (
				<span
					style={{
						fontFamily: look.fontBody,
						fontWeight: 800,
						fontSize: Math.max(12, Math.min(boxH * 0.16, 0.032 * S)),
						letterSpacing: '0.08em',
						color: tCol,
						opacity: 0.88,
						textTransform: 'uppercase',
					}}
				>
					{props.label}
				</span>
			) : null}
		</div>
	);
};

// ------------------------------------------------------------------ CursorGlide (P1)
export const CursorGlideProps = z.object({
	startX: z.number().min(0).max(100).default(15),
	startY: z.number().min(0).max(100).default(78),
	endX: z.number().min(0).max(100).default(72),
	endY: z.number().min(0).max(100).default(32),
	clickAt: z.number().min(0.1).max(3).default(0.55).describe('seconds after entrance when cursor clicks'),
	color: z.string().default('accent'),
	rings: z.number().int().min(1).max(4).default(2),
	halo: z.boolean().default(true).describe('soft glowing halo around cursor'),
});

export function cursorGlideBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = CursorGlideProps.partial().parse(raw);
	return { click: Math.max(0.1, p.clickAt ?? 0.55) };
}

/** Smooth eased cursor moving from start to end inside its stage box, then clicking with ripple rings. */
export const CursorGlide: React.FC<ComponentProps<z.infer<typeof CursorGlideProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const c = tone(look, props.color);
	if (look.flat) {
		const w = (layer.box.w / 100) * W, h = (layer.box.h / 100) * H, to = { x: props.endX / 100, y: props.endY / 100 };
		return (
			<div style={{ position: 'relative', width: '100%', height: '100%' }}>
				<FlatClick x={to.x * w} y={to.y * h} t={elapsed - props.clickAt} color={c} rings={props.rings} H={S} />
				<Cursor keys={[{ t: 0, x: props.startX / 100, y: props.startY / 100 }, { t: props.clickAt, ...to, click: true }]} slab={{ x: 0, y: 0, w, h }} cam={{ x: 0, y: 0, z: 1, rx: 0, ry: 0, rz: 0 }} t={elapsed} scale={(S / 1080) * 0.92} />
			</div>
		);
	}
	const moveP = Easing.inOut(Easing.cubic)(clamp01(elapsed / Math.max(0.1, props.clickAt)));
	const cx = props.startX + (props.endX - props.startX) * moveP;
	const cy = props.startY + (props.endY - props.startY) * moveP;
	const dtClick = elapsed - props.clickAt;
	// Subtle click press squeeze over 0.12s right on click
	const press = dtClick >= 0 && dtClick < 0.14 ? 1 - 0.18 * Math.sin((dtClick / 0.14) * Math.PI) : 1;

	return (
		<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ overflow: 'visible', opacity: clamp01(elapsed / 0.1) }}>
			{props.halo ? <circle cx={cx} cy={cy} r={8} fill={c} opacity={0.22} /> : null}
			{dtClick >= 0
				? Array.from({ length: props.rings }).map((_, i) => {
						const u = clamp01((dtClick - i * 0.14) / 0.6);
						if (u <= 0 || u >= 1) return null;
						return <circle key={i} cx={props.endX} cy={props.endY} r={3 + 16 * outCubic(u)} fill="none" stroke={c} strokeWidth={1.6} opacity={1 - u} />;
				  })
				: null}
			<g transform={`translate(${cx} ${cy}) scale(${press * 0.42})`}>
				<path d="M 0 0 L 0 34 L 9 26 L 16 40 L 23 36 L 16 22 L 28 22 Z" fill="#ffffff" stroke="#0B0B0C" strokeWidth={2.6} strokeLinejoin="round" />
			</g>
		</svg>
	);
};

// ------------------------------------------------------------------ ToastCard (P1)
export const ToastCardProps = z.object({
	kind: z.enum(['info', 'success', 'warning', 'error']).default('success'),
	title: z.string().min(1).default('Build succeeded'),
	subtitle: z.string().default('All checks passed in 0.4s'),
	color: z.string().default('#30D158'),
	background: z.string().default('#12161f'),
});

const KIND_ICONS: Record<'info' | 'success' | 'warning' | 'error', string> = {
	info: 'i',
	success: '✓',
	warning: '!',
	error: '✕',
};

export const ToastCard: React.FC<ComponentProps<z.infer<typeof ToastCardProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const barH = (layer.box.h / 100) * H;
	const k = snap(clamp01(elapsed / 0.24));
	const accent = tone(look, props.color);
	const bg = tone(look, props.background);
	if (look.flat) {
		// The component's own green and near-black mean "the look's": each kind has its colour, the card is plain ink.
		const c = /^#30d158$/i.test(props.color) ? { info: '#56B4FF', success: '#3BD9A8', warning: look.accent, error: look.accent2 }[props.kind] : accent, p = EASE.out(clamp01(elapsed / 0.5)), size = barH * 0.27;
		const mark = { info: 'M12 11v6M12 7.2v.1', success: 'M6.8 12.6l3.4 3.4 7-7.4', warning: 'M12 6.8v6.4M12 16.8v.1', error: 'M8 8l8 8M16 8l-8 8' }[props.kind];
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', gap: barH * 0.2, padding: `0 ${barH * 0.26}px`, boxSizing: 'border-box', background: /^#12161f$/i.test(props.background) ? look.background : bg, borderRadius: look.cardRadius * S, boxShadow: look.shadow, transform: `translateY(${(1 - p) * 0.07 * S}px)`, opacity: clamp01(elapsed / 0.12) }}>
				<svg viewBox="0 0 24 24" width={barH * 0.48} height={barH * 0.48} style={{ flexShrink: 0 }}><circle cx={12} cy={12} r={12} fill={c} /><path d={mark} fill="none" stroke={inkOn(c)} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - at(elapsed, 0.18, 0.4)} /></svg>
				<div style={{ display: 'flex', flexDirection: 'column', gap: barH * 0.02, overflow: 'hidden', whiteSpace: 'nowrap', fontFamily: look.fontBody, letterSpacing: '-0.02em' }}>
					<span style={{ fontWeight: 700, fontSize: size, color: look.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{props.title}</span>
					{props.subtitle ? <span style={{ fontWeight: 600, fontSize: size * 0.76, color: '#A9ABB2', overflow: 'hidden', textOverflow: 'ellipsis' }}>{props.subtitle}</span> : null}
				</div>
			</div>
		);
	}

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				display: 'flex',
				alignItems: 'center',
				gap: barH * 0.18,
				padding: `0 ${barH * 0.22}px`,
				boxSizing: 'border-box',
				background: bg,
				borderRadius: 0.014 * S,
				borderLeft: `${Math.max(4, barH * 0.08)}px solid ${accent}`,
				borderTop: '1px solid rgba(255,255,255,0.12)',
				borderRight: '1px solid rgba(255,255,255,0.12)',
				borderBottom: '1px solid rgba(255,255,255,0.12)',
				boxShadow: `0 ${0.012 * S}px ${0.03 * S}px rgba(0,0,0,0.6)`,
				transform: `translateX(${(1 - k) * 0.08 * S}px) scale(${0.95 + 0.05 * k})`,
				opacity: k,
			}}
		>
			<div
				style={{
					width: barH * 0.46,
					height: barH * 0.46,
					borderRadius: '50%',
					background: accent,
					color: '#06080c',
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					fontFamily: look.fontBody,
					fontWeight: 900,
					fontSize: barH * 0.26,
					flexShrink: 0,
				}}
			>
				{KIND_ICONS[props.kind]}
			</div>
			<div style={{ display: 'flex', flexDirection: 'column', gap: barH * 0.03, overflow: 'hidden' }}>
				<span style={{ fontFamily: look.fontBody, fontWeight: 800, fontSize: Math.max(12, barH * 0.26), color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
					{props.title}
				</span>
				{props.subtitle ? (
					<span style={{ fontFamily: look.fontBody, fontWeight: 500, fontSize: Math.max(10, barH * 0.19), color: '#aab4c5', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
						{props.subtitle}
					</span>
				) : null}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ BracketCallout (P1, Fireship)
export const BracketCalloutProps = z.object({
	text: z.string().min(1).default('REAL STOLEN DATA'),
	side: z.enum(['top', 'bottom', 'left', 'right']).default('top'),
	color: z.string().default('accent2'),
	textColor: z.string().default('white'),
	uppercase: z.boolean().default(true),
});

export const BracketCallout: React.FC<ComponentProps<z.infer<typeof BracketCalloutProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const w = (layer.box.w / 100) * W;
	const h = (layer.box.h / 100) * H;
	const col = tone(look, props.color);
	const tCol = tone(look, props.textColor);
	const d = outCubic(clamp01(elapsed / 0.32));
	const labelPop = clamp01((elapsed - 0.1) / 0.2);
	const sw = Math.max(3, 0.0045 * S);
	const pad = sw * 1.4;
	const labelText = props.uppercase ? props.text.toUpperCase() : props.text;
	const fitted = fitText({ text: labelText, withinWidth: w * 0.84, fontFamily: look.fontBody, fontWeight: '900' });
	const fz = Math.max(12, Math.min(fitted.fontSize, h * 0.28, 0.036 * S));

	let path = '';
	let labelStyle: React.CSSProperties = { left: '50%', top: 0, transform: 'translate(-50%, -120%)' };
	if (props.side === 'top') {
		const y0 = h * 0.48, y1 = h * 0.25;
		path = `M ${pad} ${y0} L ${pad} ${y1} L ${w - pad} ${y1} L ${w - pad} ${y0}`;
		labelStyle = { left: '50%', top: y1 - pad * 1.6, transform: 'translate(-50%, -100%)' };
	} else if (props.side === 'bottom') {
		const y0 = h * 0.52, y1 = h * 0.75;
		path = `M ${pad} ${y0} L ${pad} ${y1} L ${w - pad} ${y1} L ${w - pad} ${y0}`;
		labelStyle = { left: '50%', top: y1 + pad * 1.6, transform: 'translate(-50%, 0%)' };
	} else if (props.side === 'left') {
		const x0 = w * 0.6, x1 = w * 0.35;
		path = `M ${x0} ${pad} L ${x1} ${pad} L ${x1} ${h - pad} L ${x0} ${h - pad}`;
		labelStyle = { left: x1 - pad * 1.8, top: '50%', transform: 'translate(-100%, -50%)' };
	} else {
		const x0 = w * 0.4, x1 = w * 0.65;
		path = `M ${x0} ${pad} L ${x1} ${pad} L ${x1} ${h - pad} L ${x0} ${h - pad}`;
		labelStyle = { left: x1 + pad * 1.8, top: '50%', transform: 'translate(0%, -50%)' };
	}

	return (
		<div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'visible' }}>
			<svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} style={{ overflow: 'visible' }}>
				{look.flat ? null : <path d={path} fill="none" stroke={look.strokeColor} strokeWidth={sw * 1.8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - d} />}
				<path d={path} fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - d} />
			</svg>
			{look.flat ? <div style={{ position: 'absolute', ...labelStyle, whiteSpace: 'nowrap' }}><Plate text={labelText} t={elapsed} start={0.14} size={fz} bg={col} color={props.textColor === 'white' ? undefined : tCol} tracking={-0.02} radius={0.22} /></div> : <div
				style={{
					position: 'absolute',
					...labelStyle,
					background: col,
					color: tCol,
					fontFamily: look.fontBody,
					fontWeight: 900,
					fontSize: fz,
					lineHeight: 1.1,
					padding: `${fz * 0.22}px ${fz * 0.45}px`,
					borderRadius: 0.006 * S,
					whiteSpace: 'nowrap',
					opacity: labelPop,
					boxShadow: look.shadow,
				}}
			>
				{labelText}
			</div>}
		</div>
	);
};

// ------------------------------------------------------------------ DiagramFlow (P1, Fireship)
export const DiagramFlowProps = z.object({
	fromLabel: z.string().min(1).default('CLIENT'),
	arrowLabel: z.string().default('PROMPTS'),
	toLabel: z.string().min(1).default('CLAUDE'),
	fromColor: z.string().default('accent2'),
	toColor: z.string().default('#FF6A13'),
	color: z.string().default('white'),
});

export function diagramFlowBeats(): Record<string, number> {
	return { arrow: 0.35, arrive: 0.72 };
}

export const DiagramFlow: React.FC<ComponentProps<z.infer<typeof DiagramFlowProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const p1 = landing(look, 1.3)(clamp01(elapsed / 0.25));
	const arrowP = outCubic(clamp01((elapsed - 0.35) / 0.38));
	const p2 = landing(look, 1.3)(clamp01((elapsed - 0.72) / 0.25));
	const c1 = tone(look, props.fromColor);
	const c2 = tone(look, props.toColor);
	const lineCol = tone(look, props.color);
	const fz = Math.max(12, Math.min(boxH * 0.24, boxW * 0.045));
	if (look.flat) {
		// Two solid blocks and a line between them; the arrow draws, then what it points at opens.
		const size = Math.min(boxH * 0.26, boxW * 0.056), to = /^#ff6a13$/i.test(props.toColor) ? look.accent : c2, draw = at(elapsed, 0.35, 0.45, 'inOut'), sw = Math.max(3, 0.0052 * S);
		const node = (label: string, bg: string, start: number) => {
			const p = at(elapsed, start, 0.5), fit = Math.min(size, fitText({ text: label, withinWidth: boxW * 0.24, fontFamily: look.fontDisplay, fontWeight: displayWeight(look) }).fontSize);
			return <div style={{ width: '30%', height: '56%', flexShrink: 0, background: bg, color: inkOn(bg), clipPath: `inset(0 ${(1 - p) * 100}% 0 0 round ${look.cardRadius * S}px)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: fit, letterSpacing: '-0.035em', whiteSpace: 'nowrap' }}>{label}</div>;
		};
		return (
			<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${boxW * 0.035}px`, boxSizing: 'border-box', background: look.background, borderRadius: look.cardRadius * S, boxShadow: elapsed > 0.45 ? look.shadow : undefined, clipPath: elapsed > 0.45 ? undefined : `inset(${(1 - at(elapsed, 0, 0.42)) * 50}% 0 round ${look.cardRadius * S}px)` }}>
				{node(props.fromLabel, c1, 0.1)}
				<div style={{ position: 'relative', flex: 1, height: '100%', margin: `0 ${boxW * 0.018}px`, display: 'flex', alignItems: 'center' }}>
					<svg width="100%" height={size} style={{ overflow: 'visible' }}>
						<rect x={0} y={size / 2 - sw / 2} width={`${draw * 100}%`} height={sw} rx={sw / 2} fill={lineCol} />
						<svg x="100%" y={size / 2} width={1} height={1} style={{ overflow: 'visible' }}><path d={`M ${-size * 0.32} ${-size * 0.32} L 0 0 L ${-size * 0.32} ${size * 0.32}`} fill="none" stroke={lineCol} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" opacity={clamp01((draw - 0.86) / 0.1)} /></svg>
					</svg>
					{props.arrowLabel ? <div style={{ position: 'absolute', left: 0, right: '6%', bottom: `calc(50% + ${size * 0.34}px)`, textAlign: 'center', fontFamily: look.fontBody, fontWeight: 600, fontSize: size * 0.56, letterSpacing: '-0.02em', color: look.text, opacity: at(elapsed, 0.5, 0.4) }}>{props.arrowLabel}</div> : null}
				</div>
				{node(props.toLabel, to, 0.7)}
			</div>
		);
	}

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				display: 'flex',
				alignItems: 'center',
				justifyContent: 'space-between',
				padding: `0 ${boxW * 0.03}px`,
				boxSizing: 'border-box',
				background: 'rgba(10, 12, 16, 0.82)',
				borderRadius: 0.016 * S,
				border: '1px solid rgba(255,255,255,0.12)',
				boxShadow: look.shadow,
			}}
		>
			<div
				style={{
					width: '28%',
					height: '62%',
					background: c1,
					borderRadius: 0.012 * S,
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					transform: `scale(${0.75 + 0.25 * p1})`,
					opacity: clamp01(p1),
					boxShadow: look.shadow,
				}}
			>
				<span style={{ fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: fz, color: '#ffffff', textAlign: 'center', padding: '0 8px' }}>{props.fromLabel}</span>
			</div>

			<div style={{ width: '38%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.008 * S }}>
				{props.arrowLabel ? (
					<span style={{ fontFamily: look.fontBody, fontWeight: 800, fontSize: fz * 0.65, letterSpacing: '0.08em', color: lineCol, opacity: clamp01(arrowP * 2) }}>
						{props.arrowLabel}
					</span>
				) : null}
				<svg width="100%" height={Math.max(24, boxH * 0.16)} viewBox="0 0 200 28">
					<path d="M 8 14 L 182 14" stroke={lineCol} strokeWidth={5} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - arrowP} />
					<path d="M 168 4 L 188 14 L 168 24" fill="none" stroke={lineCol} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - clamp01((arrowP - 0.65) / 0.35)} />
				</svg>
			</div>

			<div
				style={{
					width: '28%',
					height: '62%',
					background: c2,
					borderRadius: 0.012 * S,
					display: 'flex',
					alignItems: 'center',
					justifyContent: 'center',
					transform: `scale(${0.75 + 0.25 * p2})`,
					opacity: clamp01(p2),
					boxShadow: look.shadow,
				}}
			>
				<span style={{ fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: fz, color: '#ffffff', textAlign: 'center', padding: '0 8px' }}>{props.toLabel}</span>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ DocHighlightCard (P1, Fireship)
export const DocHighlightCardProps = z.object({
	headline: z.string().min(1).default('Evidence Document'),
	quote: z.string().min(1).default('These services run what we call a cluster to route requests at scale.'),
	highlightText: z.string().default('what we call a cluster'),
	badge: z.string().default('SOURCE'),
	highlightColor: z.string().default('accent'),
	highlightDelay: z.number().min(0).max(2).default(0.45),
	src: z.string().default('').describe('optional screenshot path replacing quote'),
});

const DocOptionalImg: React.FC<{ src: string }> = ({ src }) => <Img src={useAsset(src)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />;

export function docHighlightCardBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = DocHighlightCardProps.partial().parse(raw);
	return { highlight: Math.max(0, p.highlightDelay ?? 0.45) };
}

export const DocHighlightCard: React.FC<ComponentProps<z.infer<typeof DocHighlightCardProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const cardH = (layer.box.h / 100) * H;
	const cardW = (layer.box.w / 100) * W;
	const pop = snap(clamp01(elapsed / 0.22));
	const sweep = outCubic(clamp01((elapsed - props.highlightDelay) / 0.35));
	const badgePop = landing(look, 1.6)(clamp01((elapsed - 0.16) / 0.2));
	const hlCol = tone(look, props.highlightColor);

	const idx = props.highlightText ? props.quote.indexOf(props.highlightText) : -1;
	const pre = idx >= 0 ? props.quote.slice(0, idx) : props.quote;
	const mid = idx >= 0 ? props.quote.slice(idx, idx + props.highlightText.length) : '';
	const post = idx >= 0 ? props.quote.slice(idx + props.highlightText.length) : '';

	return (
		<div style={{ position: 'relative', width: '100%', height: '100%', transform: `scale(${0.92 + 0.08 * pop})`, opacity: pop }}>
			<div
				style={{
					width: '100%',
					height: '100%',
					background: '#F4F1EA',
					color: '#121316',
					borderRadius: 0.012 * S,
					padding: `${cardH * 0.1}px ${cardW * 0.05}px`,
					boxSizing: 'border-box',
					boxShadow: `0 ${0.016 * S}px ${0.04 * S}px rgba(0,0,0,0.58)`,
					display: 'flex',
					flexDirection: 'column',
					justifyContent: 'center',
					gap: cardH * 0.06,
				}}
			>
				{props.src.trim() ? (
					<DocOptionalImg src={props.src.trim()} />
				) : (
					<>
						<div style={{ fontFamily: look.fontBody, fontWeight: 900, fontSize: Math.max(14, Math.min(cardH * 0.13, (cardW * 0.86) / Math.max(1, ...props.headline.split(/\s+/).map((w) => wordWidth(w, 700, 0))))), lineHeight: 1.15, color: '#0c0d10' }}>
							{props.headline}
						</div>
						<div style={{ fontFamily: look.fontBody, fontWeight: 500, fontSize: Math.max(11, cardH * 0.095), lineHeight: 1.45, color: '#272a30' }}>
							{pre}
							{mid ? (
								<span
									style={{
										fontWeight: 800,
										color: '#0c0d10',
										padding: '0 4px',
										borderRadius: 3,
										boxDecorationBreak: 'clone',
										WebkitBoxDecorationBreak: 'clone',
										backgroundImage: `linear-gradient(90deg, ${hlCol}, ${hlCol})`,
										backgroundRepeat: 'no-repeat',
										backgroundPosition: '0 85%',
										backgroundSize: `${(sweep * 100).toFixed(1)}% 88%`,
									}}
								>
									{mid}
								</span>
							) : null}
							{post}
						</div>
					</>
				)}
			</div>
			{props.badge && look.flat ? <div style={{ position: 'absolute', top: -0.02 * S, right: 0.02 * S }}><Plate text={props.badge} t={elapsed} start={0.2} size={cardH * 0.095} bg={hlCol} tracking={-0.02} radius={0.24} from="right" /></div> : props.badge ? (
				<div
					style={{
						position: 'absolute',
						top: -0.014 * S,
						right: -0.014 * S,
						background: hlCol,
						color: '#0B0B0C',
						fontFamily: look.fontBody,
						fontWeight: 900,
						fontSize: Math.max(11, cardH * 0.095),
						padding: `${0.008 * S}px ${0.018 * S}px`,
						borderRadius: 0.01 * S,
						boxShadow: look.shadow,
						transform: `scale(${badgePop})`,
						opacity: clamp01(badgePop),
					}}
				>
					{props.badge}
				</div>
			) : null}
		</div>
	);
};

// ------------------------------------------------------------------ ProgressBar (P1)
export const ProgressBarProps = z.object({
	label: z.string().default('INSTALLING'),
	fromPct: z.number().min(0).max(100).default(0),
	toPct: z.number().min(0).max(100).default(100),
	fillDuration: z.number().min(0.15).max(4).default(1.15),
	color: z.string().default('accent'),
	background: z.string().default('#141821'),
	showPercent: z.boolean().default(true),
});

export function progressBarBeats(raw: Record<string, unknown>): Record<string, number> {
	const p = ProgressBarProps.partial().parse(raw);
	return { complete: Math.max(0.15, p.fillDuration ?? 1.15) };
}

export const ProgressBar: React.FC<ComponentProps<z.infer<typeof ProgressBarProps>>> = ({ props, layer, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const barH = (layer.box.h / 100) * H;
	const type = Math.min(barH * 0.25, (layer.box.w / 100) * W * 0.07);
	const fillCol = tone(look, props.color);
	const bgCol = tone(look, props.background);
	const u = outCubic(clamp01(elapsed / Math.max(0.15, props.fillDuration ?? 1.15)));
	const pct = props.fromPct + (props.toPct - props.fromPct) * u;
	if (look.flat) return (
		<div style={{ width: '100%', height: '100%', background: /^#141821$/i.test(props.background) ? look.background : bgCol, borderRadius: look.cardRadius * S, boxShadow: look.shadow, padding: `0 ${barH * 0.26}px`, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: barH * 0.13, transform: `translateY(${(1 - at(elapsed, 0, 0.5)) * 0.04 * S}px)`, opacity: clamp01(elapsed / 0.12) }}>
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontFamily: look.fontBody, fontWeight: 700, fontSize: Math.max(12, type), letterSpacing: '-0.025em', whiteSpace: 'nowrap', color: look.text }}>
				<span>{props.label}</span>
				{props.showPercent ? <span style={{ color: fillCol, fontVariantNumeric: 'tabular-nums' }}>{Math.round(pct)}%</span> : null}
			</div>
			<div style={{ width: '100%', height: Math.max(8, barH * 0.2), background: 'rgba(246,246,242,0.16)', borderRadius: barH * 0.05, overflow: 'hidden' }}><div style={{ width: `${clamp01(pct / 100) * 100}%`, height: '100%', background: fillCol }} /></div>
		</div>
	);

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				background: bgCol,
				borderRadius: 0.014 * S,
				border: '1px solid rgba(255,255,255,0.14)',
				padding: `${barH * 0.16}px ${barH * 0.25}px`,
				boxSizing: 'border-box',
				display: 'flex',
				flexDirection: 'column',
				justifyContent: 'center',
				gap: barH * 0.14,
				boxShadow: look.shadow,
				opacity: clamp01(elapsed / 0.12),
			}}
		>
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: look.fontBody, fontWeight: 800, fontSize: Math.max(12, barH * 0.22), color: '#ffffff' }}>
				<span>{props.label}</span>
				{props.showPercent ? <span style={{ color: fillCol, fontVariantNumeric: 'tabular-nums' }}>{Math.round(pct)}%</span> : null}
			</div>
			<div style={{ width: '100%', height: Math.max(8, barH * 0.28), background: 'rgba(255,255,255,0.12)', borderRadius: 99, overflow: 'hidden' }}>
				<div style={{ width: `${clamp01(pct / 100) * 100}%`, height: '100%', background: fillCol, borderRadius: 99 }} />
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ BeforeAfter (P1)
export const BeforeAfterProps = z.object({
	beforeLabel: z.string().default('BEFORE'),
	afterLabel: z.string().default('AFTER'),
	startPct: z.number().min(0).max(100).default(10),
	endPct: z.number().min(0).max(100).default(85),
	sweepDuration: z.number().min(0.2).max(4).default(1.2),
	color: z.string().default('accent'),
	dimBefore: z.number().min(0).max(0.8).default(0.35),
});

export const BeforeAfter: React.FC<ComponentProps<z.infer<typeof BeforeAfterProps>>> = ({ props, elapsed }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const col = tone(look, props.color);
	const u = Easing.inOut(Easing.cubic)(clamp01(elapsed / Math.max(0.15, props.sweepDuration)));
	const split = props.startPct + (props.endPct - props.startPct) * u;
	const lw = Math.max(3, 0.004 * S), tall = H > W * 1.2, tagSize = 0.026 * S * (tall ? 1.55 : 1), tagTop = tall ? '12%' : '8%';

	if (look.flat) {
		const tag = (text: string, bg: string, side: 'left' | 'right') => <div style={{ position: 'absolute', [side]: '3.4%', bottom: tall ? '21%' : '6%' }}><Plate text={text} t={elapsed} start={0.05} size={0.036 * S * (tall ? 1.35 : 1)} bg={bg} tracking={-0.03} radius={0.2} from={side} /></div>;
		return (
			<div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
				{props.dimBefore > 0 ? <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${split}%`, background: `rgba(8,9,10,${props.dimBefore})`, backdropFilter: 'saturate(0.2)', WebkitBackdropFilter: 'saturate(0.2)' }} /> : null}
				<div style={{ position: 'absolute', left: `${split}%`, top: 0, bottom: 0, width: 0.0056 * S, background: col, transform: 'translateX(-50%)' }} />
				<svg viewBox="0 0 24 24" width={0.056 * S} height={0.056 * S} style={{ position: 'absolute', left: `${split}%`, top: '50%', transform: 'translate(-50%, -50%)' }}><circle cx={12} cy={12} r={12} fill={col} /><path d="M9.4 7.6L5 12l4.4 4.4M14.6 7.6L19 12l-4.4 4.4" fill="none" stroke={inkOn(col)} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></svg>
				{props.beforeLabel ? tag(props.beforeLabel, look.text, 'left') : null}
				{props.afterLabel ? tag(props.afterLabel, col, 'right') : null}
			</div>
		);
	}

	return (
		<div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
			{props.dimBefore > 0 ? (
				<div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${split}%`, background: `rgba(0,0,0,${props.dimBefore})`, backdropFilter: 'saturate(0.35)' }} />
			) : null}
			<div style={{ position: 'absolute', left: `${split}%`, top: 0, bottom: 0, width: lw, background: col, transform: 'translateX(-50%)', boxShadow: '0 0 14px rgba(0,0,0,0.7)' }}>
				<div style={{ position: 'absolute', top: '50%', left: '50%', width: 0.036 * S, height: 0.036 * S, borderRadius: '50%', background: col, border: `${lw}px solid #05070a`, transform: 'translate(-50%, -50%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#05070a', fontWeight: 900, fontSize: 0.018 * S }}>
					↔
				</div>
			</div>
			{props.beforeLabel ? (
				<div style={{ position: 'absolute', left: '4%', top: tagTop, background: 'rgba(0,0,0,0.72)', color: '#d0d7e3', fontFamily: look.fontBody, fontWeight: 800, fontSize: tagSize, padding: `${0.007 * S}px ${0.016 * S}px`, borderRadius: 0.008 * S }}>
					{props.beforeLabel}
				</div>
			) : null}
			{props.afterLabel ? (
				<div style={{ position: 'absolute', right: '4%', top: tagTop, background: col, color: '#05070a', fontFamily: look.fontBody, fontWeight: 900, fontSize: tagSize, padding: `${0.007 * S}px ${0.016 * S}px`, borderRadius: 0.008 * S }}>
					{props.afterLabel}
				</div>
			) : null}
		</div>
	);
};

// ------------------------------------------------------------------ ChapterCard (P1)
export const ChapterCardProps = z.object({
	number: z.string().default('01'),
	title: z.string().min(1).default('The Setup'),
	subtitle: z.string().default('Why standard tools fall short'),
	color: z.string().default('accent'),
	background: z.string().default('#0c0f16'),
});

export const ChapterCard: React.FC<ComponentProps<z.infer<typeof ChapterCardProps>>> = ({ props, elapsed, length }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	const col = tone(look, props.color);
	const bg = tone(look, props.background);
	const k = snap(clamp01(elapsed / 0.3));
	const barW = outCubic(clamp01((elapsed - 0.08) / 0.35));
	if (look.flat) {
		// A colour block slides over the picture and off again; near-black means "the look's accent".
		// In a narrow frame the number stands above the title instead of beside it.
		const narrow = W / H < 1.4, tall = H > W * 1.2, big = narrow ? Math.min((W * 0.92) / (0.6 * Math.max(1, props.number.length)), H * 0.52) : S * (props.number.length > 1 ? Math.min(0.92, 1.36 / props.number.length) : 0.92), wide = narrow ? 0.86 : props.number.length > 1 ? 0.5 : 0.62;
		const paper = /^#0c0f16$/i.test(props.background) ? col : bg, ink = inkOn(paper), open = at(elapsed, 0, 0.5, 'inOut'), out = length > 1.2 ? length - 0.42 : undefined, shut = out === undefined ? 0 : at(elapsed, out, 0.42, 'inOut');
		return (
			<div style={{ width: '100%', height: '100%', overflow: 'hidden', background: paper, color: ink, clipPath: `inset(0 ${(1 - open) * 100}% 0 ${shut * 100}%)` }}>
				{props.number ? <div style={{ position: 'absolute', right: '3.4%', top: narrow ? (tall ? '7%' : '1%') : '50%', height: big * 1.04, marginTop: narrow ? 0 : -big * 0.52, overflow: 'hidden' }}><div style={{ fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: big, lineHeight: `${big * 1.04}px`, letterSpacing: '-0.06em', color: `color-mix(in oklab, ${paper} 84%, ${ink})`, transform: `translateY(${(1 - at(elapsed, 0.2, 0.7)) * 104}%)` }}>{props.number}</div></div> : null}
				<div style={{ position: 'absolute', left: '6.6%', bottom: tall ? '21%' : narrow ? '8%' : '11%', width: narrow ? '86%' : '70%' }}>
					<Words text={props.title} t={elapsed} start={0.3} out={out === undefined ? undefined : out - 0.12} size={0.17 * S} maxWidth={wide * W} maxLines={tall ? 4 : 3} color={ink} emph={{ mode: 'color', color: ink }} />
					{props.subtitle ? <div style={{ marginTop: 0.024 * S, fontFamily: look.fontBody, fontWeight: 600, fontSize: 0.036 * S, letterSpacing: '-0.02em', color: ink, opacity: 0.8 * at(elapsed, 0.55, 0.4) }}>{props.subtitle}</div> : null}
				</div>
			</div>
		);
	}

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				background: bg,
				opacity: clamp01(elapsed / 0.14),
				display: 'flex',
				flexDirection: 'column',
				alignItems: 'center',
				justifyContent: 'center',
				gap: 0.018 * S,
				padding: `0 8%`,
				boxSizing: 'border-box',
			}}
		>
			<div style={{ fontFamily: look.fontBody, fontWeight: 900, fontSize: 0.036 * S, letterSpacing: '0.2em', color: col, transform: `translateY(${(1 - k) * 0.02 * S}px)` }}>
				CHAPTER {props.number}
			</div>
			<div style={{ fontFamily: look.fontDisplay, fontWeight: displayWeight(look), fontSize: 0.085 * S, lineHeight: 1.04, color: '#ffffff', textAlign: 'center', transform: `scale(${0.92 + 0.08 * k})` }}>
				{props.title}
			</div>
			<div style={{ width: `${22 * barW}%`, height: Math.max(4, 0.005 * S), background: col, borderRadius: 99 }} />
			{props.subtitle ? (
				<div style={{ fontFamily: look.fontBody, fontWeight: 500, fontSize: 0.03 * S, color: '#b4bfd0', textAlign: 'center', opacity: k }}>
					{props.subtitle}
				</div>
			) : null}
		</div>
	);
};
