/** Window: real product UI. One or more slabs, a camera that goes to what is being said, marks and a pointer. */
import React from 'react';
import { z } from 'zod';
import type { ComponentProps } from '../components/types';
import { Abs, at, Board, clamp, ground, INK, isNarrow, lerp, Line, WIDE, Words, type GroundName } from './kit';
import { camAt, Cursor, Marks, Slab, World, type CamKey, type R } from './stage';
import { Accent, Ground } from './statement';

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export const MediaSpec = z.object({
	src: z.string().describe('project-relative screenshot or recording'),
	kind: z.enum(['image', 'video']).optional(),
	from: z.number().optional().describe('source seconds to start at'),
	speed: z.number().optional(),
	delay: z.number().optional().describe('scene seconds before the recording starts to play'),
	until: z.number().optional().describe('source seconds to stop at (the last frame holds)'),
});
const SlabSpec = z.object({
	media: MediaSpec,
	r: Rect.describe('place on the board, in its pixels'),
	crop: Rect.optional().describe('part of the media to show, as fractions'),
	radius: z.number().optional(),
	enter: z.enum(['rise', 'left', 'right', 'none']).default('rise'),
	at: z.number().default(0),
	out: z.number().optional(),
	/** A later picture of the same screen: cross-cuts in place (a click changed the UI). */
	swaps: z.array(z.object({ t: z.number(), media: MediaSpec })).default([]),
});
const EaseEnum = z.enum(['out', 'inOut', 'exit', 'std', 'linear']);
export const WindowProps = z.object({
	ground: Ground.default('ink'),
	accent: Accent.default('mango'),
	board: z.object({ W: z.number(), H: z.number() }).optional().describe('the board these places are on, when it is not 1920×1080'),
	slabs: z.array(SlabSpec).min(1).max(4),
	camera: z.array(z.object({ t: z.number(), dur: z.number(), x: z.number(), y: z.number(), z: z.number(), rx: z.number().optional(), ry: z.number().optional(), rz: z.number().optional(), ease: EaseEnum.optional() })).default([]),
	marks: z.array(z.object({ t: z.number(), until: z.number().optional(), region: Rect, label: z.string().optional(), dim: z.boolean().optional(), side: z.enum(['top', 'bottom', 'left', 'right']).optional(), pad: z.number().optional(), slab: z.number().int().default(0) })).default([]),
	cursor: z.array(z.object({ t: z.number(), x: z.number(), y: z.number(), click: z.boolean().optional() })).default([]),
	cursorSlab: z.number().int().default(0),
	cursorName: z.string().optional().describe('name tag on the pointer, e.g. AI'),
	text: z.string().optional().describe('a short line of big type beside or over the UI'),
	textBox: z.object({ x: z.number(), y: z.number(), w: z.number(), size: z.number().default(110), lines: z.number().int().default(3), up: z.boolean().optional().describe('y is where the text ends; it grows upwards') }).default({ x: 128, y: 100, w: 1660, size: 110, lines: 1 }),
	cues: z.array(z.number()).default([]),
	textOut: z.number().optional(),
	sub: z.string().optional(),
	subAt: z.number().optional(),
	focus: z.boolean().default(false).describe('soften the top and bottom of the frame on tilted close-ups (shallow focus)'),
	out: z.number().optional().describe('seconds when the slabs leave (omit to hold until the cut)'),
	enterTilt: z.number().default(10),
});

export const WindowScene: React.FC<ComponentProps<z.infer<typeof WindowProps>>> = ({ props: p, elapsed: t, length }) => {
	const g = ground(p.ground as GroundName, p.accent);
	const mark = ground('ink', p.accent), b = p.board ?? WIDE;
	const cam = camAt((p.camera.length ? p.camera : [{ t: 0, dur: 0, x: b.W / 2, y: b.H / 2, z: 1 }]) as CamKey[], t);
	return (
		<Board bg={g.bg} size={b}>
			<World cam={cam}>
				{p.slabs.map((s, i) => {
					if (t < s.at) return null;
					const e = s.enter === 'none' ? 1 : at(t, s.at, 0.75), q = s.out ?? p.out, x = q === undefined ? 0 : at(t, q + i * 0.04, 0.34, 'exit');
					const from = s.enter === 'left' ? [-260, 0] : s.enter === 'right' ? [260, 0] : [0, 640 + (b.H - 1080) * 0.6]; // solid from the first frame: a window that fades in looks like a slide deck
					const active = [...s.swaps].reverse().find((w) => t >= w.t);
					return (
						<div key={i} style={{ position: 'absolute', left: 0, top: 0, transformOrigin: `${s.r.x + s.r.w / 2}px ${s.r.y + s.r.h}px`, transform: `translate(${from[0] * (1 - e)}px, ${from[1] * (1 - e) + x * (900 + (b.H - 1080))}px)${s.enter === 'rise' && e < 0.999 ? ` perspective(1600px) rotateX(${(1 - e) * p.enterTilt}deg)` : ''} scale(${lerp(0.965, 1, e)})`, opacity: s.enter === 'left' || s.enter === 'right' ? clamp(at(t, s.at, 0.18, 'linear')) : 1 }}>
							<Slab r={s.r as R} m={s.media} t={t - s.at} crop={s.crop as R | undefined} radius={s.radius ?? 16} g={g} />
							{active ? <Slab key={active.t} r={s.r as R} m={active.media} t={t - active.t} crop={s.crop as R | undefined} radius={s.radius ?? 16} g={g} shadow={false} /> : null}
							<Marks marks={p.marks.filter((m) => m.slab === i).map((m) => ({ ...m, region: inCrop(m.region, s.crop as R | undefined) }))} slab={s.r as R} cam={cam} t={t} color={mark.accent} on={INK} end={length} />
							{p.cursor.length && p.cursorSlab === i ? <Cursor keys={p.cursor.map((k) => { const c = inCrop({ x: k.x, y: k.y, w: 0, h: 0 }, s.crop as R | undefined); return { ...k, x: c.x, y: c.y }; })} slab={s.r as R} cam={cam} t={t} name={p.cursorName} color={p.cursorName ? mark.accent : undefined} scale={isNarrow(b) ? 1.4 : 1} /> : null}
						</div>
					);
				})}
			</World>
			{p.focus ? (['top', 'bottom'] as const).map((side) => <div key={side} style={{ position: 'absolute', left: 0, right: 0, [side]: 0, height: '34%', backdropFilter: 'blur(7px)', WebkitMaskImage: `linear-gradient(to ${side === 'top' ? 'bottom' : 'top'}, #000 8%, transparent)`, maskImage: `linear-gradient(to ${side === 'top' ? 'bottom' : 'top'}, #000 8%, transparent)` }} />) : null}
			{p.text ? (
				<Abs x={p.textBox.x} y={p.textBox.y} style={p.textBox.up ? { transform: 'translateY(-100%)' } : undefined}>
					<Words text={p.text} t={t} cues={p.cues} start={0.25} size={p.textBox.size} maxWidth={p.textBox.w} maxLines={p.textBox.lines} color={g.fg} out={p.textOut ?? p.out} emph={g.dark ? { mode: 'color', color: g.accent } : { mode: 'block', color: g.fg, on: g.bg }} />
					{p.sub ? <Line t={t} start={p.subAt ?? 0.7} out={p.textOut ?? p.out} size={36} color={g.soft} style={{ marginTop: 26, width: p.textBox.w }}>{p.sub}</Line> : null}
				</Abs>
			) : null}
		</Board>
	);
};

/** A region given on the whole screenshot, moved into the coordinates of a cropped slab. */
export const inCrop = (r: R, c?: R): R => (c ? { x: (r.x - c.x) / c.w, y: (r.y - c.y) / c.h, w: r.w / c.w, h: r.h / c.h } : r);
