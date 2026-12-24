/** A shortcut as the keys one presses: they come up one after the other, go down together and leave. */
import React from 'react';
import { useVideoConfig } from 'remotion';
import { z } from 'zod';
import { useStudio } from '../context';
import { INK, PAPER } from '../film/kit';
import type { ComponentProps } from './types';

export const KeyCapsProps = z.object({
	keys: z.array(z.string().max(14)).min(1).max(5).default(['Ctrl', 'K']).describe('one entry for each key, as it is written on the keyboard'),
	note: z.string().max(60).default('').describe('what it does, small beside the keys'),
	dark: z.boolean().default(true).describe('dark keys; off for light ones'),
});
const clamp = (x: number) => Math.min(1, Math.max(0, x)), out = (p: number) => 1 - (1 - clamp(p)) ** 4;

export const KeyCaps: React.FC<ComponentProps<z.infer<typeof KeyCapsProps>>> = ({ props, elapsed: t, length, layer }) => {
	const { width: W, height: H } = useVideoConfig(), { look } = useStudio();
	const chars = props.keys.reduce((n, k) => n + Math.max(1.5, k.length * 0.62 + 0.9), 0) + (props.note ? props.note.length * 0.3 + 0.8 : 0) + (props.keys.length - 1) * 0.24;
	// As high as its box, unless the keys would not fit beside each other.
	const u = Math.min((layer.box.h / 100) * H * 0.6, ((layer.box.w / 100) * W) / Math.max(1, chars * 1.08)), leave = clamp((t - (length - 0.22)) / 0.22);
	const face = props.dark ? INK : PAPER, side = props.dark ? '#000' : '#b9bab4', ink = props.dark ? PAPER : INK;
	const press = clamp((t - 0.42) / 0.08) - clamp((t - 0.62) / 0.16);
	return (
		<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: u * 0.24, opacity: 1 - leave, transform: `translateY(${leave * u * 0.25}px)` }}>
			{props.keys.map((k, i) => {
				const up = out((t - i * 0.05) / 0.3), down = press * u * 0.1;
				return (
					<div key={i} style={{ height: u, minWidth: u * 1.06, padding: `0 ${u * 0.3}px`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: u * 0.2, background: face, color: ink, fontFamily: look.fontBody, fontWeight: 700, fontSize: u * (k.length > 1 ? 0.4 : 0.52), letterSpacing: '-0.01em', whiteSpace: 'nowrap', transform: `translateY(${(1 - up) * u * 0.7 + down}px)`, opacity: clamp((t - i * 0.05) / 0.12), boxShadow: `0 ${u * 0.12 - down}px 0 ${side}, 0 ${u * 0.2}px ${u * 0.35}px rgba(0,0,0,0.35), inset 0 0 0 ${Math.max(1, u * 0.018)}px ${props.dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)'}` }}>
						{k}
					</div>
				);
			})}
			{props.note ? <span style={{ color: '#fff', fontFamily: look.fontBody, fontWeight: 600, fontSize: u * 0.38, marginLeft: u * 0.2, textShadow: '0 1px 6px rgba(0,0,0,0.65)', whiteSpace: 'nowrap', opacity: clamp((t - 0.35) / 0.2) }}>{props.note}</span> : null}
		</div>
	);
};
