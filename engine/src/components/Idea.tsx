/**
 * A picture for an idea ("internet", "bug", "deadline"): a line drawing that draws itself on a plain tile while its word is
 * said. The shapes are stored in the clip, so a project needs no icon package and no file for them.
 */
import React from 'react';
import { useVideoConfig } from 'remotion';
import { z } from 'zod';
import { useStudio } from '../context';
import { at, INK, layoutText, PAPER, useFilm, Words } from '../film/kit';
import { inkOn } from '../look/flat';
import type { ComponentProps } from './types';

const Shape = z.tuple([z.string(), z.record(z.string(), z.union([z.string(), z.number()]))]);
export const IdeaPictureProps = z.object({
	name: z.string().default('').describe('what it shows'),
	nodes: z.array(Shape).min(1).max(24).describe('the drawing: shapes on a 24 × 24 board'),
	fill: z.array(z.number().int().min(0)).default([]).describe('which shapes are filled with the colour'),
	color: z.string().default('accent'),
	card: z.enum(['none', 'light', 'dark']).default('light').describe('the tile behind it'),
	draw: z.boolean().default(true).describe('the lines draw themselves as it lands'),
	caption: z.string().optional().describe('a word or two below it'),
});

const TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const ATTRS = new Set(['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points', 'transform']);
const safe = (a: Record<string, string | number>) => Object.fromEntries(Object.entries(a).filter(([k]) => ATTRS.has(k)));

export const IdeaPicture: React.FC<ComponentProps<z.infer<typeof IdeaPictureProps>>> = ({ props, layer, elapsed: t }) => {
	const { look } = useStudio(), film = useFilm(), { width: W, height: H } = useVideoConfig();
	const w = (layer.box.w / 100) * W, h = (layer.box.h / 100) * H, words = props.caption?.trim() ?? '';
	const side = Math.min(w, words ? h * 0.8 : h), bare = props.card === 'none', ground = props.card === 'dark' ? INK : PAPER;
	const color = props.color === 'accent' ? look.accent : props.color === 'accent2' ? look.accent2 : props.color === 'text' ? look.text : props.color;
	const ink = bare ? look.text : inkOn(ground), shapes = props.nodes.filter(([tag]) => TAGS.has(tag));
	// Lines follow each other closely, all of them done within half a second.
	const gap = Math.min(0.06, 0.24 / Math.max(1, shapes.length)), line = (i: number) => (props.draw ? at(t, 0.06 + i * gap, 0.4, 'inOut') : 1), tint = props.draw ? at(t, 0.26, 0.36) : 1;
	const size = words ? layoutText(words, { size: h * 0.15, maxWidth: w * 1.3, maxLines: 1, ...film, tracking: film.tracking + 0.01 }).size : 0;
	return (
		<div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: h * 0.045 }}>
			<div style={{ width: side, height: side, flex: 'none', boxSizing: 'border-box', padding: bare ? 0 : side * 0.19, borderRadius: side * 0.17, background: bare ? undefined : ground, boxShadow: bare ? undefined : look.shadow, filter: bare ? 'drop-shadow(0 0.4vh 1.4vh rgba(8,9,11,0.55))' : undefined }}>
				<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke={ink} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" style={{ overflow: 'visible', display: 'block' }}>
					{/* The colour lies under every line, whatever order the shapes come in. */}
					{props.nodes.map(([tag, raw], i) => { const T = tag as 'path'; return TAGS.has(tag) && props.fill.includes(i) ? <T key={`f${i}`} {...safe(raw)} fill={color} stroke="none" opacity={tint} /> : null; })}
					{shapes.map(([tag, raw], i) => { const T = tag as 'path', p = line(i); return p <= 0 ? null : <T key={i} {...safe(raw)} pathLength={1} strokeDasharray={p >= 1 ? undefined : '1 1'} strokeDashoffset={p >= 1 ? undefined : 1 - p} />; })}
				</svg>
			</div>
			{words ? <div style={{ height: size * 1.1, display: 'flex', alignItems: 'center', justifyContent: 'center', filter: 'drop-shadow(0 0.3vh 1vh rgba(8,9,11,0.6))' }}><Words text={words} t={props.draw ? t - 0.18 : 1e3} size={size} maxLines={1} maxWidth={w * 1.3} color={look.text} align="center" weight={700} tracking={-0.035} leading={1.04} /></div> : null}
		</div>
	);
};
