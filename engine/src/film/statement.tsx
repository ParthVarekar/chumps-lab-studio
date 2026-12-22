/** Statement: one thought in big type. The type can also do what it says: `slice` cuts the frame, `through` flies into a letter. */
import React from 'react';
import { z } from 'zod';
import type { ComponentProps } from '../components/types';
import { Abs, at, Board, BOARD_H, BOARD_W, CLIP_COLORS, clamp, EASE, ground, GROUNDS, layoutText, lerp, Line, wordWidth, Words, type ClipColor, type GroundName } from './kit';
import { Tile, TILE_KINDS } from './tiles';

export const Ground = z.enum(GROUNDS);
export const Accent = z.enum(Object.keys(CLIP_COLORS) as [ClipColor, ...ClipColor[]]);

export const StatementProps = z.object({
	text: z.string().describe('one thought, 2 to 9 words; put *asterisks* around the words that matter; \\n breaks the line'),
	sub: z.string().optional().describe('one short supporting line'),
	ground: Ground.default('ink'),
	accent: Accent.default('mango').describe('chapter colour used on neutral grounds'),
	over: z.boolean().default(false).describe('draw over the video instead of on a colour'),
	dim: z.number().min(0).max(0.9).default(0.35).describe('how much the video darkens behind the type'),
	align: z.enum(['left', 'center']).default('left'),
	place: z.enum(['middle', 'top', 'bottom']).default('middle'),
	size: z.number().min(60).max(420).default(178).describe('largest type size in px on a 1920×1080 board; long lines shrink to fit'),
	lines: z.number().int().min(1).max(4).default(2),
	width: z.number().min(400).max(1920).default(1660),
	cues: z.array(z.number()).default([]).describe('seconds each word arrives (from the voice)'),
	subAt: z.number().optional(),
	tiles: z.array(z.enum(TILE_KINDS)).max(8).default([]).describe('small live drawings beside the text'),
	effect: z.enum(['none', 'slice', 'through', 'grow']).default('none').describe('slice: a razor cuts the frame in two; through: the camera flies through a letter o; grow: the type gets much bigger, past the edge of the frame'),
	effectAt: z.number().default(0.7),
	to: Ground.optional().describe('the ground revealed by the effect; leave out to reveal the video'),
	out: z.number().optional().describe('seconds when the text leaves (omit to hold until the cut)'),
});
type P = z.infer<typeof StatementProps>;

/** Centre of a lowercase o below the top of its line box, in em (Inter: line 1.02, ascent and x-height). */
const THROUGH_Y = 0.602;

const Face: React.FC<{ p: P; t: number; clear?: boolean }> = ({ p, t, clear }) => {
	const g = p.over ? { ...ground('ink', p.accent), bg: 'transparent' } : ground(p.ground as GroundName, p.accent);
	const tiles = p.tiles.length;
	const cols = tiles > 4 ? 3 : 2, size = tiles > 4 ? 262 : 300, gap = 22, gridW = cols * size + (cols - 1) * gap, rows = Math.ceil(tiles / cols), gridH = rows * size + (rows - 1) * gap;
	const width = tiles ? Math.min(p.width, BOARD_W - 108 - gridW - 128 - 56) : p.width;
	const lay = layoutText(p.text, { size: p.size, maxWidth: width, maxLines: p.lines, weight: 700, tracking: -0.045, family: 'Inter' });
	const h = lay.lines.length * lay.size * 1.02 + (p.sub ? 84 : 0);
	const x = p.align === 'center' && !tiles ? (BOARD_W - width) / 2 : 128;
	const y = p.place === 'top' ? 128 : p.place === 'bottom' ? BOARD_H - 128 - h : (BOARD_H - h) / 2 - 6;
	return (
		<div style={{ position: 'absolute', inset: 0, background: clear ? undefined : g.bg }}>
			{p.tiles.map((k, i) => <Tile key={i} kind={k} t={t} start={0.12 + i * 0.09} x={BOARD_W - 108 - gridW + (i % cols) * (size + gap)} y={(BOARD_H - gridH) / 2 + Math.floor(i / cols) * (size + gap)} size={size} color={g.bg} well={g.well} ink={g.dark ? g.accent : undefined} />)}
			<Abs x={x} y={y}>
				<Words text={p.text} t={t} cues={p.cues} start={0.05} size={p.size} maxWidth={width} maxLines={p.lines} color={g.fg} align={tiles ? 'left' : p.align} out={p.out} emph={g.dark ? { mode: 'color', color: g.accent } : p.ground === 'paper' ? { mode: 'block', color: g.accent, on: '#121316' } : { mode: 'block', color: g.fg, on: g.bg }} />
				{p.sub ? <Line t={t} start={p.subAt ?? 0.5} out={p.out} size={42} weight={600} color={g.soft} style={{ marginTop: 34, width, textAlign: tiles ? 'left' : p.align }}>{p.sub}</Line> : null}
			</Abs>
		</div>
	);
};

export const Statement: React.FC<ComponentProps<P>> = ({ props: p, elapsed: t }) => {
	const next = p.to ? ground(p.to as GroundName, p.accent).bg : 'transparent';
	if (p.effect === 'slice' && t >= p.effectAt) {
		// The razor: a line crosses the frame, the halves slip along the cut, then part.
		const e = t - p.effectAt, line = EASE.out(clamp(e / 0.14)), slip = EASE.out(clamp((e - 0.1) / 0.22)), part = EASE.inOut(clamp((e - 0.26) / 0.5));
		const yl = 660, yr = 420, ang = Math.atan2(yr - yl, BOARD_W), sx = Math.cos(ang) * 46 * slip, sy = Math.sin(ang) * 46 * slip, up = part * 860;
		return (
			<Board bg={next}>
				<div style={{ position: 'absolute', inset: 0, clipPath: `polygon(0 0, 100% 0, 100% ${yr}px, 0 ${yl}px)`, transform: `translate(${-sx}px, ${-sy - up}px)` }}><Face p={p} t={t} /></div>
				<div style={{ position: 'absolute', inset: 0, clipPath: `polygon(0 ${yl}px, 100% ${yr}px, 100% 100%, 0 100%)`, transform: `translate(${sx}px, ${sy + up}px)` }}><Face p={p} t={t} /></div>
				{part < 0.02 ? <div style={{ position: 'absolute', left: 0, top: yl, width: Math.hypot(BOARD_W, yl - yr) * line, height: 5, marginTop: -2.5, background: ground(p.ground as GroundName, p.accent).fg, transformOrigin: '0 50%', transform: `rotate(${ang}rad)` }} /> : null}
			</Board>
		);
	}
	if (p.effect === 'through') {
		// Fly into the counter of the last "o": the next ground is already inside it.
		const lay = layoutText(p.text, { size: p.size, maxWidth: p.width, maxLines: p.lines, weight: 700, tracking: -0.045, family: 'Inter' });
		const S = lay.size, space = 0.26 - 0.045;
		let hit: [number, number, number] | null = null;
		lay.lines.forEach((l, a) => l.forEach((k, b) => { const c = k.text.toLowerCase().lastIndexOf('o'); if (c >= 0) hit = [a, b, c]; }));
		if (hit) {
			const [li, wi, ci] = hit as [number, number, number], line = lay.lines[li], word = line[wi].text;
			const lineW = line.reduce((a, k, j) => a + (j ? space : 0) + wordWidth(k.text), 0) * S;
			const before = line.slice(0, wi).reduce((a, k) => a + wordWidth(k.text) + space, 0) + (ci ? wordWidth(word.slice(0, ci)) : 0);
			const ox = (p.align === 'center' ? (BOARD_W - lineW) / 2 : 128) + (before + (wordWidth('o') + 0.045) / 2) * S;
			const h = lay.lines.length * S * 1.02 + (p.sub ? 84 : 0), top = p.place === 'top' ? 128 : p.place === 'bottom' ? BOARD_H - 128 - h : (BOARD_H - h) / 2 - 6;
			const oy = top + (li * 1.02 + THROUGH_Y) * S;
			const q = clamp((t - p.effectAt) / 0.62), z = Math.exp(Math.log(46) * EASE.exit(q)), c = EASE.inOut(clamp(q * 1.25));
			if (q >= 1) return <Board bg={next} />;
			const flight = `translate(${(BOARD_W / 2 - ox) * c}px, ${(BOARD_H / 2 - oy) * c}px) scale(${z})`;
			if (!p.to) {
				// Nothing behind the letter but the video itself: the ground is a sheet with a hole where the letter is open.
				const M = 3000, open = at(t, p.effectAt - 0.12, 0.2), hole = `radial-gradient(ellipse ${S * 0.15 * open + 0.01}px ${S * 0.19 * open + 0.01}px at ${ox + M}px ${oy + M}px, transparent 97%, #000 100%)`, mask = open > 0 ? { WebkitMaskImage: hole, maskImage: hole } : {};
				return (
					<Board>
						<div style={{ position: 'absolute', inset: 0, transformOrigin: `${ox}px ${oy}px`, transform: flight }}>
							<div style={{ position: 'absolute', left: -M, top: -M, width: BOARD_W + 2 * M, height: BOARD_H + 2 * M, background: ground(p.ground as GroundName, p.accent).bg, ...mask }}><div style={{ position: 'absolute', left: M, top: M, width: BOARD_W, height: BOARD_H }}><Face p={p} t={t} clear /></div></div>
						</div>
					</Board>
				);
			}
			return (
				<Board bg={ground(p.ground as GroundName, p.accent).bg}>
					<div style={{ position: 'absolute', inset: 0, transformOrigin: `${ox}px ${oy}px`, transform: flight }}>
						{t > p.effectAt - 0.12 ? <div style={{ position: 'absolute', zIndex: 0, left: ox - S * 0.15, top: oy - S * 0.19, width: S * 0.3, height: S * 0.38, borderRadius: '50%', background: next, transform: `scale(${at(t, p.effectAt - 0.12, 0.2)})` }} /> : null}
						<div style={{ position: 'absolute', inset: 0 }}><Face p={p} t={t} clear /></div>
					</div>
				</Board>
			);
		}
	}
	if (p.effect === 'grow') {
		const g = ground(p.ground as GroundName, p.accent), k = lerp(1, 1.62, at(t, p.effectAt, 0.42)) * (1 + 0.012 * Math.max(0, t - p.effectAt - 0.42));
		return <Board bg={g.bg}><div style={{ position: 'absolute', inset: 0, transformOrigin: `${BOARD_W * 0.62}px ${BOARD_H / 2}px`, transform: `scale(${k})` }}><Face p={p} t={t} /></div></Board>;
	}
	// A held line keeps a slow push, so it never reads as a freeze.
	const out = p.out === undefined ? 1 : 1 - at(t, p.out, 0.3);
	return <Board bg={p.over ? `rgba(8,9,11,${p.dim * at(t, 0, 0.3) * out})` : ground(p.ground as GroundName, p.accent).bg}><div style={{ position: 'absolute', inset: 0, transformOrigin: p.align === 'center' ? '50% 50%' : '12% 50%', transform: `scale(${1 + 0.0065 * Math.min(6, t)})` }}><Face p={p} t={t} clear /></div></Board>;
};

