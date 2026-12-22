/** Small live drawings in one hand: flat ink + paper on a coloured ground, each doing one thing. Used as tiles, list marks and fillers. */
import React from 'react';
import { at, clamp, EASE, INK, lerp, PAPER } from './kit';

export const TILE_KINDS = ['bars', 'ring', 'toggle', 'wave', 'clips', 'click', 'curve', 'type', 'shield', 'chip'] as const;
export type TileKind = (typeof TILE_KINDS)[number];

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** One drawing in a 200×200 box. `t` counts from the moment it appears. */
export const TileArt: React.FC<{ kind: TileKind; t: number; color: string; ink?: string; paper?: string }> = ({ kind, t, color, ink = INK, paper = PAPER }) => {
	switch (kind) {
		case 'bars': return (
			<g>{[0.42, 0.66, 0.5, 0.86, 1].map((v, i) => {
				const p = at(t, 0.05 + i * 0.07, 0.7), live = v * (0.94 + 0.06 * Math.sin(t * 2.2 + i));
				return <rect key={i} x={30 + i * 30} width={20} rx={5} y={164 - 126 * live * p} height={126 * live * p} fill={i === 4 ? paper : ink} />;
			})}</g>
		);
		case 'ring': {
			const p = at(t, 0.1, 1.1) * 0.78, r = 58, c = 2 * Math.PI * r;
			return (
				<g>
					<circle cx={100} cy={100} r={r} fill="none" stroke={ink} strokeOpacity={0.18} strokeWidth={20} />
					<circle cx={100} cy={100} r={r} fill="none" stroke={ink} strokeWidth={20} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} transform="rotate(-90 100 100)" />
					<circle cx={100 + r * Math.cos((p - 0.25) * 2 * Math.PI)} cy={100 + r * Math.sin((p - 0.25) * 2 * Math.PI)} r={6} fill={paper} />
				</g>
			);
		}
		case 'toggle': {
			const p = at(t, 0.35, 0.4, 'inOut');
			return (
				<g>
					<rect x={32} y={64} width={136} height={72} rx={36} fill={ink} fillOpacity={lerp(0.22, 1, p)} />
					<circle cx={lerp(68, 132, p)} cy={100} r={27} fill={paper} />
				</g>
			);
		}
		case 'wave': return (
			<g>{Array.from({ length: 13 }, (_, i) => {
				const a = 12 + 46 * Math.abs(Math.sin(t * 3.1 + i * 0.8) * 0.6 + Math.sin(t * 5.3 + i * 1.7) * 0.4) * at(t, i * 0.02, 0.4);
				return <rect key={i} x={28 + i * 11.4} y={100 - a} width={6.4} height={a * 2} rx={3.2} fill={i % 6 === 3 ? paper : ink} />;
			})}</g>
		);
		case 'clips': {
			const x = lerp(30, 170, clamp((t % 2.4) / 2.4));
			return (
				<g>
					{[[30, 48, 62], [98, 48, 72], [30, 88, 104], [140, 88, 30], [30, 128, 46], [82, 128, 88]].map(([cx, cy, w], i) => <rect key={i} x={cx} y={cy} width={w * at(t, i * 0.05, 0.45)} height={30} rx={5} fill={i === 2 ? paper : ink} fillOpacity={i === 2 ? 1 : 0.9} />)}
					<rect x={x - 1.6} y={34} width={3.2} height={136} fill={paper} stroke={ink} strokeWidth={1} />
				</g>
			);
		}
		case 'click': {
			const c = t - 0.55, press = c > -0.05 && c < 0.2 ? 0.06 : 0, r = clamp(c / 0.6);
			return (
				<g>
					<g transform={`translate(100 92) scale(${1 - press}) translate(-100 -92)`}><rect x={34} y={62} width={132} height={58} rx={14} fill={c > 0 ? paper : ink} /><path d="M78 91 l14 14 l30 -30" fill="none" stroke={c > 0 ? ink : color} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={70} strokeDashoffset={70 * (1 - at(t, 0.62, 0.35))} /></g>
					{c > 0 && r < 1 ? <circle cx={136} cy={118} r={8 + 34 * EASE.out(r)} fill="none" stroke={ink} strokeWidth={4} strokeOpacity={1 - r} /> : null}
					<path transform={`translate(${lerp(168, 132, at(t, 0.1, 0.4, 'inOut'))} ${lerp(176, 114, at(t, 0.1, 0.4, 'inOut'))}) scale(2.3)`} d="M2 1.6 L2 21.4 L7.1 16.9 L10.4 24.2 L14 22.6 L10.8 15.5 L17.6 15.2 Z" fill={paper} stroke={ink} strokeWidth={1.8} strokeLinejoin="round" />
				</g>
			);
		}
		case 'curve': {
			const p = at(t, 0.1, 0.9, 'inOut'), u = clamp((t % 2) / 2), b = (a: number, c1: number, c2: number, d: number, k: number) => (1 - k) ** 3 * a + 3 * (1 - k) ** 2 * k * c1 + 3 * (1 - k) * k * k * c2 + k ** 3 * d;
			return (
				<g>
					<path d="M36 154 C 96 154, 84 46, 164 46" fill="none" stroke={ink} strokeWidth={9} strokeLinecap="round" strokeDasharray={190} strokeDashoffset={190 * (1 - p)} />
					<rect x={26} y={144} width={20} height={20} fill={ink} transform="rotate(45 36 154)" /><rect x={154} y={36} width={20} height={20} fill={ink} transform="rotate(45 164 46)" opacity={p > 0.95 ? 1 : 0} />
					<circle cx={b(36, 96, 84, 164, EASE.inOut(u))} cy={b(154, 154, 46, 46, EASE.inOut(u))} r={12} fill={paper} stroke={ink} strokeWidth={5} opacity={p > 0.6 ? 1 : 0} />
				</g>
			);
		}
		case 'type': {
			const n = Math.floor(clamp(t / 1.2) * 4.99), blink = t % 1 < 0.55;
			return (
				<g>
					{[96, 68, 118, 44, 80].map((w, i) => <rect key={i} x={i === 1 || i === 3 ? 52 : 34} y={46 + i * 24} height={13} rx={6.5} width={i < n ? w : i === n ? w * ((t / 1.2 * 4.99) % 1) : 0} fill={i === 2 ? paper : ink} />)}
					{blink ? <rect x={34 + (n === 1 || n === 3 ? 18 : 0) + (n < 5 ? [96, 68, 118, 44, 80][n] * ((t / 1.2 * 4.99) % 1 || 1) : 80) + 6} y={42 + n * 24} width={6} height={21} fill={ink} /> : null}
				</g>
			);
		}
		case 'shield': {
			const p = at(t, 0.1, 0.6), c = at(t, 0.5, 0.45);
			return (
				<g>
					<path d="M100 34 L154 54 V100 C154 134 128 156 100 168 C72 156 46 134 46 100 V54 Z" fill={ink} transform={`translate(100 100) scale(${lerp(0.94, 1, p)}) translate(-100 -100)`} opacity={p} />
					<path d="M76 102 l18 18 l34 -38" fill="none" stroke={color} strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={90} strokeDashoffset={90 * (1 - c)} />
				</g>
			);
		}
		case 'chip': return (
			<g>
				{Array.from({ length: 5 }, (_, i) => [[52 + i * 24, 26, 0], [52 + i * 24, 174, 0], [26, 52 + i * 24, 90], [174, 52 + i * 24, 90]].map(([x, y, r], j) => <rect key={`${i}-${j}`} x={x - 4.5} y={y - 9} width={9} height={18} rx={4} fill={ink} transform={`rotate(${r} ${x} ${y})`} opacity={at(t, 0.1 + i * 0.04, 0.3)} />))}
				<rect x={38} y={38} width={124} height={124} rx={18} fill={ink} />
				{Array.from({ length: 9 }, (_, i) => <rect key={i} x={62 + (i % 3) * 28} y={62 + Math.floor(i / 3) * 28} width={20} height={20} rx={5} fill={color} opacity={0.3 + 0.7 * (Math.sin(t * 4 + hash(i) * 6.28) * 0.5 + 0.5)} />)}
			</g>
		);
	}
};

/** A tile: a quiet well with one drawing. */
export const Tile: React.FC<{ kind: TileKind; t: number; start: number; x: number; y: number; size: number; color: string; well: string; ink?: string; paper?: string; radius?: number }> = ({ kind, t, start, x, y, size, color, well, ink, paper, radius = 26 }) => {
	const p = at(t, start, 0.5);
	if (t < start) return null;
	return (
		<div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: radius, background: well, clipPath: `inset(${(1 - p) * 100}% 0 0 0 round ${radius}px)`, overflow: 'hidden' }}>
			<svg viewBox="0 0 200 200" width={size} height={size} style={{ transform: `translateY(${(1 - p) * 34}px)` }}><TileArt kind={kind} t={t - start - 0.08} color={color} ink={ink} paper={paper} /></svg>
		</div>
	);
};
