/**
 * Thumbnails for the Quick Effects tiles: each is a tiny screen (grey lines = the screen recording) showing what the
 * effect does to the picture, in the effect's default colours (accent yellow, red, white, black). An editor should be
 * able to tell "circle around a line" from "box around a line" from "blur over it" at a glance.
 */
import React from 'react';

const Y = '#FFD60A', R = '#FF453A', W = '#FFFFFF', BLUE = '#0A84FF', G = '#56607a', BG = '#141922', EDGE = '#3c4554', K = '#05070a';

/** The screen: frame + optional content lines. Everything is drawn in a 40×26 box. */
const Screen: React.FC<{ fill?: string; lines?: boolean; children?: React.ReactNode }> = ({ fill = BG, lines = true, children }) => (
	<>
		<defs><clipPath id="qi-screen"><rect x={0.75} y={0.75} width={38.5} height={24.5} rx={3} /></clipPath></defs>
		<g clipPath="url(#qi-screen)">
			<rect x={0} y={0} width={40} height={26} fill={fill} />
			{lines ? <Lines /> : null}
			{children}
		</g>
		<rect x={0.75} y={0.75} width={38.5} height={24.5} rx={3} fill="none" stroke={EDGE} strokeWidth={1.5} />
	</>
);
const Lines: React.FC<{ o?: number }> = ({ o = 1 }) => (
	<g fill={G} opacity={o}>
		<rect x={5} y={5} width={16} height={2.2} rx={1.1} />
		<rect x={5} y={10} width={25} height={2.2} rx={1.1} />
		<rect x={5} y={15} width={12} height={2.2} rx={1.1} />
		<rect x={5} y={20} width={21} height={2.2} rx={1.1} />
	</g>
);
const Mag: React.FC<{ x: number; y: number }> = ({ x, y }) => (
	<g stroke={W} strokeWidth={1.6} fill={BG} strokeLinecap="round">
		<circle cx={x} cy={y} r={3.4} />
		<line x1={x + 2.4} y1={y + 2.4} x2={x + 5} y2={y + 5} />
		<line x1={x - 1.5} y1={y} x2={x + 1.5} y2={y} />
		<line x1={x} y1={y - 1.5} x2={x} y2={y + 1.5} />
	</g>
);
const T: React.FC<{ x: number; y: number; size: number; fill?: string; children: React.ReactNode; anchor?: 'start' | 'middle'; stroke?: boolean }> = ({ x, y, size, fill = W, children, anchor = 'middle', stroke = true }) => (
	<text x={x} y={y} fontSize={size} fontWeight={900} fontFamily="Inter, 'Segoe UI', sans-serif" textAnchor={anchor} fill={fill} stroke={stroke ? K : 'none'} strokeWidth={stroke ? 1.2 : 0} paintOrder="stroke" letterSpacing={0.2}>{children}</text>
);
const Face: React.FC<{ mouth: string; brows?: string; eyes?: 'dots' | 'wide' }> = ({ mouth, brows, eyes = 'dots' }) => (
	<g stroke={K} strokeWidth={1.3} strokeLinecap="round" fill="none">
		<circle cx={20} cy={13} r={7.5} fill={Y} stroke="none" />
		{eyes === 'wide' ? <><circle cx={17.3} cy={11.5} r={1.4} fill={K} /><circle cx={22.7} cy={11.5} r={1.4} fill={K} /></> : <><circle cx={17.3} cy={11.6} r={0.9} fill={K} /><circle cx={22.7} cy={11.6} r={0.9} fill={K} /></>}
		{brows ? <path d={brows} /> : null}
	<path d={mouth} />
	</g>
);
/** Tiny speaker + wave pill in the top-right corner of 40×26 combo thumbnails that include synced SFX. */
const SfxBadge: React.FC = () => (
	<g transform="translate(29.5 2)">
		<rect x={-1} y={-0.8} width={9.8} height={6.6} rx={1.8} fill={K} opacity={0.82} />
		<path d="M0.4 1.8 H2 L3.8 0.4 V4.6 L2 3.2 H0.4 Z" fill={Y} />
		<path d="M5.2 1.2 Q6.6 2.5 5.2 3.8 M6.8 0.5 Q8.6 2.5 6.8 4.5" fill="none" stroke={Y} strokeWidth={0.95} strokeLinecap="round" />
	</g>
);

const ICONS: Record<string, () => React.ReactNode> = {
	// ---------------------------------------------------------------- zoom & focus
	zoom: () => (
		<Screen>
			<rect x={15} y={7} width={14} height={9} fill="none" stroke={W} strokeWidth={1.3} strokeDasharray="2 1.5" />
			<g stroke={Y} strokeWidth={1.4} strokeLinecap="round" fill="none"><path d="M14 6 L5 2.8 M5 2.8 L8.4 2.8 M5 2.8 L6.6 5.6" /><path d="M30 17 L35.5 22 M35.5 22 L32.2 22 M35.5 22 L34.4 18.8" /></g>
		</Screen>
	),
	'focus-spot': () => (
		<Screen>
			<path d="M1 1 H39 V25 H1 Z M14 7 V17 H32 V7 Z" fill={K} fillRule="evenodd" opacity={0.72} />
			<rect x={14} y={7} width={18} height={10} rx={1} fill="none" stroke={Y} strokeWidth={1.3} />
			<Mag x={8} y={18} />
		</Screen>
	),
	'focus-hl': () => (
		<Screen>
			<rect x={12.5} y={7.5} width={21} height={7.2} rx={1.5} fill="none" stroke={Y} strokeWidth={1.6} />
			<Mag x={8} y={18.5} />
		</Screen>
	),
	label: () => (
		<Screen lines={false}>
			<Lines o={0.55} />
			<rect x={6} y={5} width={13} height={6} rx={1.5} fill="none" stroke={W} strokeWidth={1.2} />
			<line x1={12.5} y1={11} x2={16} y2={15} stroke={W} strokeWidth={1.1} />
			<rect x={13} y={15} width={21} height={6.5} rx={3.2} fill={W} />
			<rect x={16} y={17.4} width={14} height={1.8} rx={0.9} fill={K} />
		</Screen>
	),
	punch: () => (
		<Screen>
			<rect x={11} y={6.5} width={18} height={13} rx={1.5} fill="none" stroke={W} strokeWidth={1.4} />
			<g stroke={Y} strokeWidth={1.5} strokeLinecap="round"><line x1={9} y1={4.5} x2={5.5} y2={2.5} /><line x1={31} y1={4.5} x2={34.5} y2={2.5} /><line x1={9} y1={21.5} x2={5.5} y2={23.5} /><line x1={31} y1={21.5} x2={34.5} y2={23.5} /></g>
		</Screen>
	),

	// ---------------------------------------------------------------- highlights & callouts
	'hl-box': () => <Screen><rect x={3} y={7.8} width={30} height={6.6} rx={1.5} fill="none" stroke={Y} strokeWidth={1.7} /></Screen>,
	'hl-ellipse': () => <Screen><ellipse cx={17.5} cy={11.1} rx={16} ry={5} fill="none" stroke={Y} strokeWidth={1.7} /></Screen>,
	'hl-underline': () => <Screen><path d="M4.5 14.2 Q8 12.4 11.5 14 T18.5 14 T25.5 14 T31.5 13.6" fill="none" stroke={Y} strokeWidth={1.8} strokeLinecap="round" /></Screen>,
	spotlight: () => (
		<Screen>
			<path d="M1 1 H39 V25 H1 Z M3.5 8 V14.5 H32 V8 Z" fill={K} fillRule="evenodd" opacity={0.72} />
			<rect x={3.5} y={8} width={28.5} height={6.5} rx={1} fill="none" stroke={Y} strokeWidth={1.1} />
		</Screen>
	),
	blur: () => (
		<Screen>
			<defs><filter id="qi-blur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="1.3" /></filter></defs>
			<rect x={4} y={8} width={28} height={7} rx={2} fill="#232a36" />
			<g filter="url(#qi-blur)"><rect x={6} y={10} width={9} height={3} rx={1.5} fill="#8a96ad" /><rect x={17} y={10} width={12} height={3} rx={1.5} fill="#6f7c95" /></g>
		</Screen>
	),
	blackout: () => <Screen><rect x={3.5} y={8.2} width={29} height={6} rx={1} fill={K} stroke="#2a313c" strokeWidth={0.8} /></Screen>,
	arrow: () => (
		<Screen>
			<circle cx={30} cy={7} r={3} fill="none" stroke={W} strokeWidth={1.1} />
			<g stroke={Y} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" fill="none"><path d="M7 21 L26.5 9.5" /><path d="M21.5 9.2 L26.8 9.3 L24.6 14" /></g>
		</Screen>
	),
	ripple: () => (
		<Screen lines={false}>
			<Lines o={0.55} />
			<circle cx={18} cy={12} r={3.2} fill="none" stroke={Y} strokeWidth={1.4} />
			<circle cx={18} cy={12} r={6.5} fill="none" stroke={Y} strokeWidth={1} opacity={0.6} />
			<path d="M19 13 L19 22 L21.4 19.6 L23.3 23.4 L25 22.6 L23.1 18.9 L26.4 18.6 Z" fill={W} stroke={K} strokeWidth={0.7} strokeLinejoin="round" />
		</Screen>
	),

	// ---------------------------------------------------------------- text & graphics
	title: () => <Screen lines={false}><Lines o={0.35} /><T x={20} y={16} size={9}>TITLE</T></Screen>,
	'big-word': () => <Screen lines={false}><Lines o={0.35} /><T x={20} y={17.5} size={13}>WOW</T></Screen>,
	header: () => <Screen lines={false}><Lines o={0.45} /><rect x={3} y={3} width={18} height={5.5} rx={1} fill={K} opacity={0.6} /><T x={4.5} y={7.4} size={5} fill={Y} anchor="start" stroke={false}>STEP 1</T></Screen>,
	'lower-third': () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<rect x={3} y={15} width={2} height={7.5} fill={Y} />
			<rect x={5} y={15} width={20} height={7.5} fill={K} opacity={0.85} />
			<rect x={7} y={16.6} width={13} height={2} rx={1} fill={W} />
			<rect x={7} y={19.6} width={9} height={1.6} rx={0.8} fill={Y} />
		</Screen>
	),
	'step-badge': () => <Screen lines={false}><Lines o={0.35} /><circle cx={20} cy={13} r={7} fill={Y} stroke={K} strokeWidth={1.2} /><T x={20} y={16.6} size={10} fill={K} stroke={false}>1</T></Screen>,
	chip: () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<rect x={14} y={4} width={12} height={12} rx={2} fill={BLUE} stroke={W} strokeWidth={1} />
			<rect x={15.5} y={18.5} width={9} height={2} rx={1} fill={W} />
		</Screen>
	),
	code: () => (
		<Screen fill="#0e1117" lines={false}>
			<g fill="#3b4252"><rect x={3.5} y={4} width={2} height={1.8} /><rect x={3.5} y={9} width={2} height={1.8} /><rect x={3.5} y={14} width={2} height={1.8} /><rect x={3.5} y={19} width={2} height={1.8} /></g>
			<rect x={7.5} y={4} width={7} height={1.8} rx={0.9} fill="#c678dd" /><rect x={15.5} y={4} width={10} height={1.8} rx={0.9} fill="#61afef" />
			<rect x={2} y={8} width={36} height={4} fill={Y} opacity={0.16} />
			<rect x={10} y={9} width={6} height={1.8} rx={0.9} fill="#e5c07b" /><rect x={17} y={9} width={13} height={1.8} rx={0.9} fill="#98c379" />
			<rect x={10} y={14} width={9} height={1.8} rx={0.9} fill="#c678dd" /><rect x={20} y={14} width={5} height={1.8} rx={0.9} fill="#d19a66" />
			<rect x={7.5} y={19} width={3} height={1.8} rx={0.9} fill="#abb2bf" />
		</Screen>
	),
	terminal: () => (
		<Screen fill={K} lines={false}>
			<rect x={1.5} y={1.5} width={37} height={4.5} fill="#1f2530" />
			<circle cx={4.5} cy={3.8} r={1} fill={R} /><circle cx={7.6} cy={3.8} r={1} fill={Y} /><circle cx={10.7} cy={3.8} r={1} fill="#30d158" />
			<T x={4} y={13.5} size={6.5} fill="#30d158" anchor="start" stroke={false}>$</T>
			<rect x={9.5} y={9.8} width={15} height={2.2} rx={1.1} fill={W} />
			<rect x={26} y={9.3} width={2.2} height={4} fill={W} />
			<rect x={4} y={17} width={20} height={1.8} rx={0.9} fill={G} />
		</Screen>
	),

	// ---------------------------------------------------------------- transitions & moments
	flash: () => (
		<Screen>
			<defs><radialGradient id="qi-flash"><stop offset="0" stopColor={W} stopOpacity={1} /><stop offset="0.55" stopColor={W} stopOpacity={0.85} /><stop offset="1" stopColor={W} stopOpacity={0.15} /></radialGradient></defs>
			<rect x={1} y={1} width={38} height={24} rx={2.5} fill="url(#qi-flash)" />
			<path d="M21.5 4 L15 14 H19.5 L17.5 22 L25 11 H20.5 Z" fill={Y} stroke={K} strokeWidth={0.7} strokeLinejoin="round" />
		</Screen>
	),
	dip: () => (
		<Screen>
			<defs><linearGradient id="qi-dip"><stop offset="0.08" stopColor={K} stopOpacity={0} /><stop offset="0.38" stopColor={K} stopOpacity={1} /><stop offset="0.62" stopColor={K} stopOpacity={1} /><stop offset="0.92" stopColor={K} stopOpacity={0} /></linearGradient></defs>
			<rect x={0} y={0} width={40} height={26} fill="url(#qi-dip)" />
			<path d="M3 21.5 Q12 21.5 16 6 L24 6 Q28 21.5 37 21.5" fill="none" stroke={W} strokeWidth={1.1} strokeLinecap="round" opacity={0.85} />
		</Screen>
	),
	iris: () => (
		<Screen lines={false}>
			<rect x={0} y={0} width={40} height={26} fill={K} />
			<circle cx={20} cy={13} r={7.5} fill="#2b3d5c" />
			<g fill="#8fa3c4"><rect x={14.5} y={9.5} width={11} height={1.8} rx={0.9} /><rect x={14} y={12.6} width={12} height={1.8} rx={0.9} /><rect x={15.5} y={15.7} width={8} height={1.8} rx={0.9} /></g>
			<circle cx={20} cy={13} r={7.5} fill="none" stroke={W} strokeWidth={1} />
			<g stroke={Y} strokeWidth={1.3} strokeLinecap="round" fill="none"><path d="M5 4 L10 7.5 M10 7.5 L7.2 7.6 M10 7.5 L9.2 4.9" /><path d="M35 22 L30 18.5 M30 18.5 L32.8 18.4 M30 18.5 L30.8 21.1" /></g>
		</Screen>
	),
	clock: () => (
		<Screen>
			<path d="M20 13 L20 -2 A15 15 0 0 1 34.5 17 Z" fill={Y} />
			<line x1={20} y1={13} x2={34.5} y2={17} stroke={K} strokeWidth={1} />
			<circle cx={20} cy={13} r={1.2} fill={K} />
		</Screen>
	),
	slats: () => (
		<Screen>
			<g fill={Y}><rect x={1} y={2} width={30} height={3.4} /><rect x={1} y={6.2} width={24} height={3.4} /><rect x={1} y={10.4} width={18} height={3.4} /><rect x={1} y={14.6} width={12} height={3.4} /><rect x={1} y={18.8} width={7} height={3.4} /></g>
		</Screen>
	),
	whip: () => (
		<Screen lines={false}>
			<defs><linearGradient id="qi-whip"><stop offset="0" stopColor={W} stopOpacity={0} /><stop offset="0.7" stopColor={W} stopOpacity={0.9} /><stop offset="1" stopColor={W} stopOpacity={0} /></linearGradient></defs>
			<g fill={G} opacity={0.6}><rect x={2} y={5} width={34} height={2.2} rx={1.1} /><rect x={4} y={10} width={34} height={2.2} rx={1.1} /><rect x={1} y={15} width={30} height={2.2} rx={1.1} /><rect x={6} y={20} width={30} height={2.2} rx={1.1} /></g>
			<polygon points="14,1 28,1 22,25 8,25" fill="url(#qi-whip)" />
			<g stroke={W} strokeWidth={1.1} strokeLinecap="round" opacity={0.8}><line x1={29} y1={8} x2={36} y2={8} /><line x1={27} y1={13} x2={37} y2={13} /><line x1={29} y1={18} x2={35} y2={18} /></g>
		</Screen>
	),
	wipe: () => (
		<Screen>
			<rect x={1} y={1} width={21} height={24} fill={Y} />
			<g stroke={K} strokeWidth={1.4} strokeLinecap="round" fill="none"><path d="M9 13 H17 M14 10 L17 13 L14 16" /></g>
		</Screen>
	),
	glitch: () => (
		<Screen>
			<rect x={3} y={6} width={26} height={2.6} fill={R} opacity={0.9} />
			<rect x={9} y={11} width={28} height={2.2} fill="#00e5ff" opacity={0.9} />
			<rect x={2} y={15.5} width={18} height={2.4} fill={W} opacity={0.85} />
			<rect x={14} y={19.5} width={22} height={1.8} fill={R} opacity={0.7} />
		</Screen>
	),
	shake: () => (
		<Screen fill="#10141b" lines={false}>
			<g transform="translate(-2.2 1.4)" opacity={0.4}><Lines /></g>
			<g transform="translate(1.6 -0.9)"><Lines /></g>
			<g stroke={Y} strokeWidth={1.4} strokeLinecap="round" fill="none"><path d="M3.2 8 Q1.6 13 3.2 18" /><path d="M36.8 8 Q38.4 13 36.8 18" /><path d="M5.8 10 Q4.8 13 5.8 16" /><path d="M34.2 10 Q35.2 13 34.2 16" /></g>
		</Screen>
	),
	vignette: () => (
		<Screen fill="#3a4a66">
			<defs><radialGradient id="qi-vig" r="0.62"><stop offset="0.35" stopColor={K} stopOpacity={0} /><stop offset="1" stopColor={K} stopOpacity={1} /></radialGradient></defs>
			<rect x={0} y={0} width={40} height={26} fill="url(#qi-vig)" />
		</Screen>
	),
	letterbox: () => <Screen><rect x={1} y={1} width={38} height={5} fill={K} /><rect x={1} y={20} width={38} height={5} fill={K} /></Screen>,

	// ---------------------------------------------------------------- moods (tint + motion on everything)
	shock: () => <Screen fill="#2a2f3a" lines={false}><rect x={1} y={1} width={38} height={24} rx={2.5} fill={W} opacity={0.25} /><Face eyes="wide" mouth="M20 15.2 m-1.6 0 a1.6 2 0 1 0 3.2 0 a1.6 2 0 1 0 -3.2 0" /></Screen>,
	anger: () => <Screen fill="#3a1414" lines={false}><Face brows="M15.6 9.2 L18.6 10.6 M24.4 9.2 L21.4 10.6" mouth="M17 17.2 Q20 15 23 17.2" /></Screen>,
	sad: () => <Screen fill="#18233a" lines={false}><Face brows="M15.8 10.4 L18.4 9.4 M24.2 10.4 L21.6 9.4" mouth="M17 17.5 Q20 14.8 23 17.5" /></Screen>,
	happy: () => (
		<Screen fill="#2c2614" lines={false}>
			<defs><radialGradient id="qi-happy" cx="0.85" cy="0.1" r="0.8"><stop offset="0" stopColor={Y} stopOpacity={0.5} /><stop offset="1" stopColor={Y} stopOpacity={0} /></radialGradient></defs>
			<rect x={1} y={1} width={38} height={24} rx={2.5} fill="url(#qi-happy)" />
			<Face mouth="M16.6 14.6 Q20 18.4 23.4 14.6" />
		</Screen>
	),
	confusion: () => (
		<g transform="rotate(-6 20 13)">
			<Screen fill="#1d2230" lines={false}>
				<Face mouth="M17.2 16.4 Q18.6 15.2 20 16.4 T22.8 16.4" />
				<T x={31.5} y={10} size={8} fill={W} stroke={false}>?</T>
			</Screen>
		</g>
	),

	// ---------------------------------------------------------------- captions
	pop: () => <Screen lines={false}><Lines o={0.35} /><T x={13} y={21} size={6.5}>SAY</T><T x={27} y={21} size={6.5} fill={Y}>THIS</T></Screen>,
	line: () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<rect x={6} y={17.5} width={28} height={5} rx={1} fill={K} opacity={0.75} />
			<rect x={8.5} y={19.2} width={23} height={1.8} rx={0.9} fill={W} />
		</Screen>
	),
	karaoke: () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<rect x={6} y={17.5} width={28} height={5} rx={1} fill={K} opacity={0.75} />
			<rect x={8.5} y={19.2} width={23} height={1.8} rx={0.9} fill={W} />
			<rect x={8.5} y={19.2} width={13} height={1.8} rx={0.9} fill={Y} />
		</Screen>
	),

	// ---------------------------------------------------------------- creator solo tiles (Task H)
	'slide-title': () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<g stroke={W} strokeWidth={1.1} opacity={0.55} strokeLinecap="round"><line x1={3} y1={13} x2={9} y2={13} /><line x1={4.5} y1={16} x2={11} y2={16} /></g>
			<T x={24} y={17} size={7.2}>SLIDE</T>
		</Screen>
	),
	'tilted-label': () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<g transform="rotate(-24 20 13)"><T x={20} y={15.5} size={7}>OPS</T></g>
		</Screen>
	),
	'typewriter-title': () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<rect x={6} y={9.5} width={28} height={7} rx={1.5} fill={K} opacity={0.78} />
			<T x={9} y={15} size={5.2} anchor="start" stroke={false}>TYPE</T>
			<rect x={25} y={10.8} width={1.8} height={4.5} fill={Y} />
		</Screen>
	),
	'key-caps': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<rect x={7} y={8} width={14} height={10} rx={2} fill={K} stroke="#fff" strokeOpacity={0.35} strokeWidth={0.6} />
			<T x={14} y={14.8} size={4.6} stroke={false}>Ctrl</T>
			<rect x={23.5} y={8} width={10} height={10} rx={2} fill={K} stroke="#fff" strokeOpacity={0.35} strokeWidth={0.6} />
			<T x={28.5} y={15.2} size={6} stroke={false}>K</T>
		</Screen>
	),
	stamp: () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<g transform="rotate(-12 20 13)">
				<rect x={7} y={7.5} width={26} height={11} rx={1.5} fill="#2a0d0e" stroke={R} strokeWidth={1.4} />
				<T x={20} y={15.5} size={6} fill={R} stroke={false}>FAIL</T>
			</g>
		</Screen>
	),
	'strike-replace': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<T x={20} y={10.5} size={5.4} fill="#9aa5b8" stroke={false}>OLD</T>
			<line x1={11} y1={8.7} x2={29} y2={8.7} stroke={R} strokeWidth={1.6} strokeLinecap="round" />
			<T x={20} y={20} size={6.5} fill={Y}>NEW</T>
		</Screen>
	),
	'counter-roll': () => (
		<Screen lines={false}>
			<Lines o={0.25} />
			<rect x={7} y={5} width={26} height={16} rx={2.5} fill="#0d111a" stroke="#303848" strokeWidth={0.9} />
			<T x={20} y={15} size={7.8} fill={Y} stroke={false}>99%</T>
			<rect x={12} y={17.5} width={16} height={1.5} rx={0.7} fill={W} opacity={0.7} />
		</Screen>
	),
	'toast-card': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<rect x={10} y={14} width={27} height={9.5} rx={2} fill="#141923" stroke="#2d3646" strokeWidth={0.8} />
			<rect x={10} y={14} width={2.2} height={9.5} rx={1} fill="#30d158" />
			<circle cx={15.5} cy={18.8} r={2} fill="#30d158" />
			<rect x={19.5} y={16.5} width={14} height={1.8} rx={0.9} fill={W} />
			<rect x={19.5} y={19.6} width={10} height={1.4} rx={0.7} fill={G} />
		</Screen>
	),
	'diagram-flow': () => (
		<Screen lines={false}>
			<rect x={3.5} y={8} width={10} height={10} rx={2} fill={R} />
			<path d="M15 13 H24 M21.5 10.5 L24.5 13 L21.5 15.5" fill="none" stroke={W} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
			<rect x={26.5} y={8} width={10} height={10} rx={2} fill="#FF6A13" />
		</Screen>
	),
	'doc-highlight': () => (
		<Screen lines={false}>
			<rect x={6} y={4} width={26} height={18} rx={2} fill="#F4F1EA" />
			<rect x={9} y={7.5} width={18} height={2} rx={1} fill="#2a2d34" />
			<rect x={9} y={11.5} width={15} height={3} rx={0.8} fill={Y} opacity={0.8} />
			<rect x={9} y={16.5} width={19} height={1.8} rx={0.9} fill="#6b7280" />
			<rect x={24} y={2.5} width={12} height={5} rx={1.5} fill={Y} />
		</Screen>
	),
	'progress-bar': () => (
		<Screen lines={false}>
			<rect x={5} y={7.5} width={30} height={11} rx={2} fill="#141821" stroke="#303848" strokeWidth={0.9} />
			<rect x={8} y={10} width={12} height={1.6} rx={0.8} fill={W} />
			<rect x={8} y={13.5} width={24} height={2.8} rx={1.4} fill="#2a3140" />
			<rect x={8} y={13.5} width={17} height={2.8} rx={1.4} fill={Y} />
		</Screen>
	),
	'chapter-card': () => (
		<Screen fill="#0b0e14" lines={false}>
			<T x={20} y={8.5} size={4.2} fill={Y} stroke={false}>CH 01</T>
			<T x={20} y={16.5} size={6.5} fill={W} stroke={false}>INTRO</T>
			<rect x={14} y={19} width={12} height={1.5} rx={0.7} fill={Y} />
		</Screen>
	),
	'cursor-glide': () => (
		<Screen lines={false}>
			<Lines o={0.4} />
			<path d="M8 21 Q16 14 24 9" fill="none" stroke={Y} strokeWidth={1.2} strokeDasharray="2 1.5" />
			<circle cx={26} cy={8} r={4} fill="none" stroke={Y} strokeWidth={1.2} />
			<path d="M25 8 L25 16 L27.2 14 L29 17.2 L30.4 16.5 L28.7 13.3 L31.6 13 Z" fill={W} stroke={K} strokeWidth={0.7} strokeLinejoin="round" />
		</Screen>
	),
	'bracket-callout': () => (
		<Screen lines={false}>
			<Lines o={0.45} />
			<path d="M6 16 V11 H31 V16" fill="none" stroke={R} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
			<rect x={12} y={4.5} width={13} height={4.8} rx={1.2} fill={R} />
			<rect x={14} y={6.2} width={9} height={1.5} rx={0.7} fill={W} />
		</Screen>
	),
	'before-after': () => (
		<Screen lines={false}>
			<rect x={1} y={1} width={19} height={24} fill="#1b202b" />
			<g fill={G}><rect x={4} y={6} width={13} height={2.2} rx={1} /><rect x={4} y={12} width={11} height={2.2} rx={1} /><rect x={4} y={18} width={12} height={2.2} rx={1} /></g>
			<rect x={20} y={1} width={19} height={24} fill="#26324a" />
			<g fill={W}><rect x={22} y={6} width={13} height={2.2} rx={1} /><rect x={22} y={12} width={11} height={2.2} rx={1} /><rect x={22} y={18} width={12} height={2.2} rx={1} /></g>
			<line x1={20} y1={1} x2={20} y2={25} stroke={Y} strokeWidth={1.6} />
			<circle cx={20} cy={13} r={2.5} fill={Y} />
		</Screen>
	),

	// ---------------------------------------------------------------- combos (Motion + Camera + Sound)
	'zoom-whoosh': () => (
		<Screen>
			<rect x={11} y={7} width={15} height={10} fill="none" stroke={W} strokeWidth={1.3} strokeDasharray="2 1.5" />
			<g stroke={Y} strokeWidth={1.3} strokeLinecap="round" fill="none"><path d="M10 6 L4.5 3 M4.5 3 L7.5 3 M4.5 3 L6 5.5" /><path d="M27 17.5 L32 22" /></g>
			<SfxBadge />
		</Screen>
	),
	'zoom-spot-sfx': () => (
		<Screen>
			<path d="M1 1 H39 V25 H1 Z M11 8 V17 H27 V8 Z" fill={K} fillRule="evenodd" opacity={0.75} />
			<rect x={11} y={8} width={16} height={9} rx={1} fill="none" stroke={Y} strokeWidth={1.3} />
			<SfxBadge />
		</Screen>
	),
	'zoom-hl-sfx': () => (
		<Screen>
			<rect x={10} y={8.5} width={20} height={8} rx={1.5} fill="none" stroke={Y} strokeWidth={1.6} />
			<Mag x={8} y={19} />
			<SfxBadge />
		</Screen>
	),
	'zoom-3d-tilt': () => (
		<Screen lines={false}>
			<g transform="skewY(-11) translate(1 4)">
				<rect x={5} y={4} width={24} height={15} rx={2} fill="#1d2534" stroke={Y} strokeWidth={1.2} />
				<rect x={8} y={7.5} width={15} height={2} rx={1} fill={W} />
				<rect x={8} y={11.5} width={18} height={2} rx={1} fill={G} />
			</g>
			<SfxBadge />
		</Screen>
	),
	'section-slide-sfx': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<g stroke={W} strokeWidth={1} opacity={0.55}><line x1={3} y1={13.5} x2={8} y2={13.5} /><line x1={4} y1={16.5} x2={10} y2={16.5} /></g>
			<T x={21} y={17.5} size={6.5}>SLIDE</T>
			<SfxBadge />
		</Screen>
	),
	'tilted-label-pop': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<g transform="rotate(-24 18 14)"><T x={18} y={16.5} size={6.5}>OPS</T></g>
			<SfxBadge />
		</Screen>
	),
	'title-slam': () => (
		<Screen lines={false}>
			<Lines o={0.25} />
			<g transform="rotate(-4 18 14)"><T x={18} y={17} size={7.2} fill={W}>SLAM</T></g>
			<path d="M4 10 L7 13 L4 16 M35 19 L32 22" stroke={Y} strokeWidth={1.2} strokeLinecap="round" fill="none" />
			<SfxBadge />
		</Screen>
	),
	'type-then-push': () => (
		<Screen lines={false}>
			<Lines o={0.3} />
			<rect x={4} y={4.5} width={23} height={6} rx={1.2} fill={K} opacity={0.82} />
			<T x={6} y={9.2} size={4.4} anchor="start" stroke={false}>WAIT..</T>
			<rect x={21.5} y={5.5} width={1.4} height={4} fill={Y} />
			<rect x={11} y={13} width={17} height={9} rx={1} fill="none" stroke={Y} strokeWidth={1.2} strokeDasharray="2 1.5" />
			<SfxBadge />
		</Screen>
	),
	'terminal-type-run': () => (
		<Screen fill={K} lines={false}>
			<rect x={1.5} y={1.5} width={37} height={4.5} fill="#1f2530" />
			<T x={4} y={13} size={5.8} fill="#30d158" anchor="start" stroke={false}>$</T>
			<rect x={9} y={9.8} width={14} height={2} rx={1} fill={W} />
			<rect x={4} y={16.5} width={19} height={1.8} rx={0.9} fill="#30d158" opacity={0.8} />
			<SfxBadge />
		</Screen>
	),
	'meme-punchline': () => (
		<Screen lines={false}>
			<rect x={1} y={1} width={38} height={24} fill={W} opacity={0.28} />
			<path d="M18.5 5 L12 14 H16.5 L14.5 22 L22.5 12 H18 Z" fill={Y} stroke={K} strokeWidth={0.8} />
			<SfxBadge />
		</Screen>
	),
	'cursor-click-toast': () => (
		<Screen lines={false}>
			<Lines o={0.35} />
			<circle cx={15} cy={10} r={3.5} fill="none" stroke={Y} strokeWidth={1.1} />
			<path d="M14 10 L14 16.5 L15.8 14.8 L17 17.5 L18.2 16.9 L17 14.3 L19.4 14 Z" fill={W} stroke={K} strokeWidth={0.6} />
			<rect x={17} y={17.5} width={20} height={6} rx={1.4} fill="#141923" stroke="#30d158" strokeWidth={0.8} />
			<SfxBadge />
		</Screen>
	),
	'stamp-verdict': () => (
		<Screen lines={false}>
			<Lines o={0.25} />
			<g transform="rotate(-12 18 14)">
				<rect x={5} y={8.5} width={24} height={9.5} rx={1.3} fill="#2a0d0e" stroke={R} strokeWidth={1.3} />
				<T x={17} y={15.2} size={5.2} fill={R} stroke={false}>FAIL</T>
			</g>
			<SfxBadge />
		</Screen>
	),
	'strike-replace-sfx': () => (
		<Screen lines={false}>
			<Lines o={0.25} />
			<T x={17} y={11} size={5} fill="#9aa5b8" stroke={false}>OLD</T>
			<line x1={9} y1={9.2} x2={25} y2={9.2} stroke={R} strokeWidth={1.5} />
			<T x={17} y={20} size={6} fill={Y}>NEW</T>
			<SfxBadge />
		</Screen>
	),
	'evidence-callout': () => (
		<Screen lines={false}>
			<rect x={5} y={5} width={24} height={17} rx={1.8} fill="#F4F1EA" />
			<rect x={8} y={8.5} width={15} height={1.8} rx={0.9} fill="#2a2d34" />
			<rect x={8} y={12} width={14} height={2.8} rx={0.7} fill={Y} opacity={0.85} />
			<rect x={8} y={17} width={16} height={1.6} rx={0.8} fill="#6b7280" />
			<SfxBadge />
		</Screen>
	),
	'bracket-annotate': () => (
		<Screen lines={false}>
			<Lines o={0.4} />
			<path d="M5 17 V12 H28 V17" fill="none" stroke={R} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
			<rect x={10} y={6} width={12} height={4.5} rx={1} fill={R} />
			<SfxBadge />
		</Screen>
	),
	'diagram-build': () => (
		<Screen lines={false}>
			<rect x={3.5} y={10} width={9} height={9} rx={1.8} fill={R} />
			<path d="M14 14.5 H22 M20 12 L22.5 14.5 L20 17" fill="none" stroke={W} strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
			<rect x={24} y={10} width={9} height={9} rx={1.8} fill="#FF6A13" />
			<SfxBadge />
		</Screen>
	),
	'counter-roll-chime': () => (
		<Screen lines={false}>
			<rect x={6} y={6.5} width={23} height={14} rx={2} fill="#0d111a" stroke="#303848" strokeWidth={0.8} />
			<T x={17.5} y={16} size={7} fill={Y} stroke={false}>99%</T>
			<SfxBadge />
		</Screen>
	),
	'chapter-riser': () => (
		<Screen fill="#0b0e14" lines={false}>
			<T x={17} y={9.5} size={4} fill={Y} stroke={false}>CH 01</T>
			<T x={17} y={17} size={6} fill={W} stroke={false}>INTRO</T>
			<rect x={11} y={19.5} width={12} height={1.4} rx={0.7} fill={Y} />
			<SfxBadge />
		</Screen>
	),
	'before-after-wipe': () => (
		<Screen lines={false}>
			<rect x={1} y={1} width={18} height={24} fill="#1b202b" />
			<rect x={19} y={1} width={20} height={24} fill="#26324a" />
			<line x1={19} y1={1} x2={19} y2={25} stroke={Y} strokeWidth={1.5} />
			<circle cx={19} cy={14} r={2.2} fill={Y} />
			<SfxBadge />
		</Screen>
	),
	'glitch-cut-sfx': () => (
		<Screen>
			<rect x={3} y={7} width={23} height={2.5} fill={R} opacity={0.9} />
			<rect x={8} y={12} width={26} height={2.2} fill="#00e5ff" opacity={0.9} />
			<rect x={2} y={17} width={18} height={2.2} fill={W} opacity={0.85} />
			<SfxBadge />
		</Screen>
	),
	'progress-milestone': () => (
		<Screen lines={false}>
			<rect x={4} y={9} width={28} height={10.5} rx={2} fill="#141821" stroke="#303848" strokeWidth={0.8} />
			<rect x={7} y={11.5} width={10} height={1.4} rx={0.7} fill={W} />
			<rect x={7} y={14.5} width={22} height={2.5} rx={1.2} fill="#2a3140" />
			<rect x={7} y={14.5} width={16} height={2.5} rx={1.2} fill={Y} />
			<SfxBadge />
		</Screen>
	),
};

/** The thumbnail for a Quick Effects tile (tile id, zoom tile id, mood name or caption style id). */
export const QuickIcon: React.FC<{ id: string }> = ({ id }) => {
	const draw = ICONS[id];
	return (
		<svg className="qi" width={40} height={26} viewBox="0 0 40 26" aria-hidden="true">
			{draw ? draw() : <Screen />}
		</svg>
	);
};

export const QUICK_ICON_IDS = Object.keys(ICONS);
