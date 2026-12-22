import React from 'react';
import { useVideoConfig } from 'remotion';
import { z } from 'zod';
import { useStudio } from '../context';
import type { ComponentProps } from './types';

export const LookalikeProps = z.object({
	mode: z.enum(['lookalike', 'pixelate', 'solid']).default('lookalike'),
	text: z.string().default('••••••••'),
	bg: z.string().default('#16181d'),
	fg: z.string().default('#d4d8e2'),
	font: z.enum(['mono', 'sans']).default('mono'),
	cellSize: z.number().min(4).max(32).default(10).describe('pixelate block size in px at 1080p'),
	radius: z.number().min(0).max(24).default(4).describe('corner radius in px at 1080p'),
	align: z.enum(['left', 'center']).default('left'),
	size: z.number().min(4).max(400).optional().describe('exact type size in px at 1080p, measured from the text it replaces (omit to fit the box)'),
	weight: z.number().min(100).max(900).default(500),
	x: z.number().default(0).describe('px at 1080p from the left edge of the cover to the text, used with size'),
	y: z.number().default(0).describe('px at 1080p from the top edge of the cover to the line of text, used with size'),
});

/**
 * Opaque redaction cover for detected secrets and PII.
 * Always renders at full opacity from frame 0 so masked characters never flash through.
 */
export const LookalikeMask: React.FC<ComponentProps<z.infer<typeof LookalikeProps>>> = ({ props, layer }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig();
	const scale = H / 1080;
	const boxW = (layer.box.w / 100) * W;
	const boxH = (layer.box.h / 100) * H;
	const rad = Math.max(0, props.radius * scale);

	if (props.mode === 'solid') {
		return <div style={{ width: '100%', height: '100%', background: props.bg, borderRadius: rad }} />;
	}

	if (props.mode === 'pixelate') {
		const cell = Math.max(3, Math.round(props.cellSize * scale));
		return (
			<div
				style={{
					width: '100%',
					height: '100%',
					borderRadius: rad,
					backgroundColor: props.bg,
					backgroundImage: [
						`linear-gradient(45deg, rgba(255,255,255,0.08) 25%, transparent 25%, transparent 75%, rgba(255,255,255,0.08) 75%)`,
						`linear-gradient(45deg, rgba(0,0,0,0.22) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.22) 75%)`,
					].join(','),
					backgroundPosition: `0 0, ${cell}px ${cell}px`,
					backgroundSize: `${cell * 2}px ${cell * 2}px`,
				}}
			/>
		);
	}

	const fontFamily = props.font === 'mono' ? 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : look.fontBody;
	if (props.size) {
		// Measured from the shot: same place, size and colours as the text underneath, so the cover can't be seen.
		return (
			<div style={{ position: 'relative', width: '100%', height: '100%', background: props.bg, overflow: 'hidden' }}>
				<span style={{ position: 'absolute', left: props.x * scale, top: props.y * scale, fontFamily, fontSize: props.size * scale, fontWeight: props.weight, lineHeight: 1, letterSpacing: 0, color: props.fg, whiteSpace: 'pre' }}>{props.text}</span>
			</div>
		);
	}
	const padX = Math.max(4, Math.round(boxH * 0.16));
	const charFactor = props.font === 'mono' ? 0.62 : 0.56;
	const byWidth = (Math.max(20, boxW - padX * 2) * 0.96) / Math.max(4, props.text.length * charFactor);
	const fontSize = Math.max(10, Math.min(boxH * 0.72, byWidth));

	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				background: props.bg,
				borderRadius: rad,
				overflow: 'hidden',
				display: 'flex',
				alignItems: 'center',
				justifyContent: props.align === 'center' ? 'center' : 'flex-start',
				paddingLeft: props.align === 'center' ? 0 : padX,
				paddingRight: props.align === 'center' ? 0 : padX,
				boxSizing: 'border-box',
			}}
		>
			<span
				style={{
					fontFamily,
					fontSize,
					fontWeight: 500,
					lineHeight: 1,
					color: props.fg,
					whiteSpace: 'nowrap',
					overflow: 'hidden',
					textOverflow: 'ellipsis',
				}}
			>
				{props.text}
			</span>
		</div>
	);
};
