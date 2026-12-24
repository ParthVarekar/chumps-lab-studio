/**
 * Effects of light, lens, film and print. They are drawn with the browser's own filters, so they look the same in the editor and
 * in the export and work on everything: recordings, titles, whole tracks. Everything that moves or flickers depends only on the
 * time, so a frame looks the same whenever it is drawn. Declared in defs.ts, called from render.tsx.
 *
 * An effect that does nothing at the moment still draws its wrapper: if `child` changed its place in the tree, a video in it would
 * be loaded again in the middle of playback.
 */
import React from 'react';
import { random } from 'remotion';
import { type LutFit, unpackLut } from './lut';

export interface Fx {
	W: number; H: number;
	/** Seconds since the clip began, and the number of the frame. */
	lt: number; frame: number;
	/** Unique in the page, for the ids of filters. */
	id: string;
	P: <T>(key: string) => T;
}
type Css = React.CSSProperties;
const Fill: React.FC<{ style?: Css; children?: React.ReactNode }> = ({ style, children }) => <div style={{ position: 'absolute', inset: 0, ...style }}>{children}</div>;
const Defs: React.FC<{ children: React.ReactNode }> = ({ children }) => <svg width={0} height={0} style={{ position: 'absolute' }}>{children}</svg>;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const rgb = (c: string) => [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) || 0) / 255);
/** Sizes are given for a frame of 1080 lines. */
const unit = (x: Fx) => Math.min(x.W, x.H) / 1080;
const whole = { x: '0%', y: '0%', width: '100%', height: '100%', colorInterpolationFilters: 'sRGB' } as const;

const Curves: React.FC<{ of: number[][]; from?: string; out: string }> = ({ of, from, out }) => <feComponentTransfer in={from} result={out}><feFuncR type="table" tableValues={of[0].join(' ')} /><feFuncG type="table" tableValues={of[1].join(' ')} /><feFuncB type="table" tableValues={of[2].join(' ')} /></feComponentTransfer>;
/** A colour table, taken apart (lut.ts). The small parts are added up among themselves first, so that nothing is cut off on the way. */
const Table: React.FC<{ f: Omit<LutFit, 'off'>; amount: number }> = ({ f, amount }) => {
	const from = f.first ? 'bent' : 'SourceGraphic', small = f.parts.slice(1), all = small.reduce((a, p) => a + p.size, 0), n = (v: number) => v.toFixed(5);
	return (<>
		{f.first ? <Curves of={f.first} from="SourceGraphic" out="bent" /> : null}
		{f.parts.map((p, j) => <React.Fragment key={j}><feColorMatrix in={from} type="matrix" values={`${[0, 1, 2].map((c) => { const m = p.mix.slice(c * 4, c * 4 + 4); return `${m[0]} ${m[1]} ${m[2]} 0 ${m[3]}`; }).join('  ')}  0 0 0 1 0`} result={`m${j}`} /><Curves of={p.curves} from={`m${j}`} out={`p${j}`} /></React.Fragment>)}
		{small.map((p, j) => <feComposite key={j} in={`p${j + 1}`} in2={j ? `s${j}` : 'p1'} operator="arithmetic" k1={0} k2={n(p.size / all)} k3={j ? 1 : 0} k4={0} result={`s${j + 1}`} />)}
		{small.length ? <feComposite in="p0" in2={`s${small.length}`} operator="arithmetic" k1={0} k2={1} k3={n(all)} k4={n(-all / 2)} result="full" /> : <feOffset in="p0" result="full" />}
		<feComposite in="full" in2="SourceGraphic" operator="arithmetic" k1={0} k2={n(amount)} k3={n(1 - amount)} k4={0} result="mixed" /><feComposite in="mixed" in2="SourceAlpha" operator="in" />
	</>);
};

/** One point of each tile, grown until it fills the tile. */
const Mosaic: React.FC<{ b: number; r: number }> = ({ b, r }) => (<>
	<feFlood x={r - 1} y={r - 1} width={2} height={2} floodColor="#000" result="dot" /><feFlood x={0} y={0} width={b} height={b} floodOpacity={0} result="none" /><feMerge x={0} y={0} width={b} height={b} result="cell"><feMergeNode in="none" /><feMergeNode in="dot" /></feMerge>
	<feTile in="cell" result="grid" /><feGaussianBlur in="SourceGraphic" stdDeviation={b * 0.22} result="mean" /><feComposite in="mean" in2="grid" operator="in" result="points" /><feMorphology in="points" operator="dilate" radius={r} />
</>);

export const BACKGROUNDS: Record<string, string> = {
	Ink: '#121316', Paper: '#f6f6f2', Mango: '#ffb224', Iris: '#9a8dff', Rose: '#ff8ab5', Mint: '#3bd9a8', Sky: '#56b4ff',
	Dusk: 'linear-gradient(140deg, #ff8a5c 0%, #ea5f89 38%, #7b5bd6 78%, #3a3f9e 100%)', Sea: 'linear-gradient(140deg, #7be0d6 0%, #3b9fe0 45%, #2456b8 100%)', Meadow: 'linear-gradient(140deg, #f0e58a 0%, #8fd07a 45%, #2f9a7f 100%)',
	Night: 'linear-gradient(140deg, #3a4060 0%, #1c2033 55%, #0d0f18 100%)',
};
const LEAKS: Record<string, [string, string, string]> = { Warm: ['255,122,24', '255,196,84', '255,62,48'], Rose: ['255,86,138', '255,170,120', '196,70,255'], Cold: ['64,170,255', '120,255,232', '92,92,255'], Sun: ['255,238,176', '255,206,96', '255,255,238'] };

/** Pushes pixels outwards from the middle (red) and up and down (green), more towards the corners. Made once. */
let lensMap: string | null = null;
function lens(): string {
	if (lensMap) return lensMap;
	const w = 256, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
	const x = c.getContext('2d')!, d = x.createImageData(w, h);
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const u = (i + 0.5) / w * 2 - 1, v = (j + 0.5) / h * 2 - 1, r = (u * u + v * v) / 2; d.data.set([127.5 + 127.5 * u * r, 127.5 + 127.5 * v * r, 128, 255], (j * w + i) * 4); }
	x.putImageData(d, 0, 0);
	return (lensMap = c.toDataURL('image/png'));
}
const Lens: React.FC<{ x: Fx; by: number; from?: string }> = ({ x, by, from = 'SourceGraphic' }) => (<><feImage href={lens()} x={0} y={0} width={x.W} height={x.H} preserveAspectRatio="none" result="lens" /><feDisplacementMap in={from} in2="lens" scale={by} xChannelSelector="R" yChannelSelector="G" /></>);

/** Noise that changes smoothly: two fields, one fading into the other every `every` seconds. */
const Drift: React.FC<{ lt: number; freq: string; every: number; octaves?: number; out: string }> = ({ lt, freq, every, octaves = 2, out }) => { const k = Math.floor(lt / every), q = lt / every - k, s = q * q * (3 - 2 * q); return (<><feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={octaves} seed={(k % 80) + 3} result={`${out}a`} /><feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={octaves} seed={((k + 1) % 80) + 3} result={`${out}b`} /><feComposite in={`${out}a`} in2={`${out}b`} operator="arithmetic" k1={0} k2={1 - s} k3={s} k4={0} result={out} /></>); };
/** Red to one side, blue to the other. */
const Split: React.FC<{ dx: number; dy: number; from: string; out?: string }> = ({ dx, dy, from, out }) => (<>
	<feColorMatrix in={from} type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="sr" /><feOffset in="sr" dx={dx} dy={dy} result="srm" />
	<feColorMatrix in={from} type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="sg" />
	<feColorMatrix in={from} type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="sb" /><feOffset in="sb" dx={-dx} dy={-dy} result="sbm" />
	<feBlend in="srm" in2="sg" mode="screen" result="srg" /><feBlend in="srg" in2="sbm" mode="screen" result={out} />
</>);

/** Draws `child` with the effect; undefined if it is none of these. */
export function drawFx(type: string, child: React.ReactNode, x: Fx): React.ReactNode | undefined {
	const { W, H, lt, frame, id, P } = x, u = unit(x), num = (k: string) => Number(P<number>(k)), two = Math.floor(frame / 2);
	const filtered = (on: boolean, inside: React.ReactNode, style?: Css, region?: object) => <Fill style={on ? { filter: `url(#${id})`, ...style } : undefined}><Defs>{on ? <filter id={id} {...whole} {...region}>{inside}</filter> : null}</Defs>{child}</Fill>;
	switch (type) {
		case 'frame': {
			const k = 1 - clamp(num('padding'), 0, 45) / 50, w = W * k, h = H * k, back = P<string>('background'), depth = num('shadow') / 100, r = num('radius') * u, look = BACKGROUNDS[back];
			return (
				<Fill style={{ background: look ?? '#121316', overflow: 'hidden' }}>
					{look ? null : <Fill style={{ transform: 'scale(1.18)', filter: `blur(${46 * u}px) brightness(0.72) saturate(1.25)` }}>{child}</Fill>}
					<div style={{ position: 'absolute', left: (W - w) / 2, top: (H - h) / 2, width: w, height: h, borderRadius: r, overflow: 'hidden', boxShadow: depth > 0 ? `0 ${10 * u}px ${24 * u}px rgba(0,0,0,${0.3 * depth}), 0 ${34 * u}px ${90 * u}px rgba(0,0,0,${0.62 * depth})` : undefined }}>
						<div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `scale(${k})` }}>{child}</div>
					</div>
				</Fill>
			);
		}
		case 'lut': {
			const f = unpackLut(P('table')), a = clamp(num('amount') / 100);
			return filtered(!!f && a > 0, f ? <Table f={f} amount={a} /> : null);
		}
		case 'rgb_split': {
			const a = (num('angle') * Math.PI) / 180, d = num('amount') * u;
			// A little larger, so that no edge is left without one of its colours.
			return <Fill style={{ overflow: 'hidden' }}><Fill style={{ transform: `scale(${(1 + 2 * Math.max(Math.abs(Math.cos(a) * d) / W, Math.abs(Math.sin(a) * d) / H)).toFixed(5)})` }}>{filtered(Math.abs(d) >= 0.05, <Split dx={Math.cos(a) * d} dy={Math.sin(a) * d} from="SourceGraphic" />)}</Fill></Fill>;
		}
		case 'light_leak': {
			const s = num('strength') / 100, c = LEAKS[P<string>('color')] ?? LEAKS.Warm, t = lt * (num('speed') / 100), at = (n: number, a: number, b: number, w: number) => a + (b - a) * (0.5 + 0.5 * Math.sin(t * w + n));
			return (
				<Fill style={{ isolation: 'isolate' }}>{child}
					<Fill style={{ mixBlendMode: 'screen', opacity: clamp(s), background: `radial-gradient(ellipse 46% 78% at ${at(0, -8, 26, 0.9)}% ${at(1.1, 8, 60, 0.7)}%, rgba(${c[0]},0.95), rgba(${c[0]},0) 72%), radial-gradient(ellipse 40% 64% at ${at(2.2, 78, 112, 0.8)}% ${at(0.4, 30, 96, 0.55)}%, rgba(${c[2]},0.8), rgba(${c[2]},0) 70%), radial-gradient(ellipse 24% 96% at ${at(4, 4, 100, 0.42)}% 50%, rgba(${c[1]},0.55), rgba(${c[1]},0) 74%)` }} />
				</Fill>
			);
		}
		case 'light_sweep': {
			const every = Math.max(0.9, num('every')), p = (lt % every) / 0.9, wide = num('width');
			const at = -40 + 180 * (p * p * (3 - 2 * p)), light = p > 1 ? 0 : num('strength') / 100;
			return <Fill style={{ isolation: 'isolate' }}>{child}<Fill style={{ mixBlendMode: 'soft-light', opacity: light, background: `linear-gradient(${90 + num('angle')}deg, transparent ${at - wide}%, #fff ${at}%, transparent ${at + wide}%)` }} /><Fill style={{ mixBlendMode: 'screen', opacity: light * 0.4, background: `linear-gradient(${90 + num('angle')}deg, transparent ${at - wide * 0.5}%, #fff ${at}%, transparent ${at + wide * 0.5}%)` }} /></Fill>;
		}
		case 'halftone': {
			const s = Math.max(3, num('size') * u), [ir, ig, ib] = rgb(P<string>('ink')), [pr, pg, pb] = rgb(P<string>('paper')), steep = 9;
			return (
				<Fill style={{ filter: `url(#${id})`, isolation: 'isolate' }}>
					<Defs><filter id={id} {...whole}>
						<feComponentTransfer>{(['feFuncR', 'feFuncG', 'feFuncB'] as const).map((F) => <F key={F} type="linear" slope={steep} intercept={0.5 - steep * 0.5} />)}</feComponentTransfer>
						<feComponentTransfer><feFuncR type="table" tableValues={`${ir} ${pr}`} /><feFuncG type="table" tableValues={`${ig} ${pg}`} /><feFuncB type="table" tableValues={`${ib} ${pb}`} /></feComponentTransfer>
					</filter></Defs>
					<Fill style={{ filter: `grayscale(1) contrast(1.15) blur(${(s * 0.16).toFixed(2)}px)` }}>{child}</Fill>
					<Fill style={{ overflow: 'hidden', opacity: 0.5 }}><div style={{ position: 'absolute', inset: '-60%', transform: `rotate(${num('angle')}deg)`, backgroundImage: 'radial-gradient(circle closest-side, #000 0%, #fff 141%)', backgroundSize: `${s}px ${s}px` }} /></Fill>
				</Fill>
			);
		}
		case 'mosaic': {
			const b = Math.max(1, Math.round(num('size') * u)), r = Math.ceil(b / 2);
			return filtered(b > 1, <Mosaic b={b} r={r} />, undefined, { primitiveUnits: 'userSpaceOnUse' });
		}
		case 'old_screen': {
			const lines = num('lines') / 100, curve = num('curve') / 100, h = Math.max(2, Math.round(3 * u)), beat = P<boolean>('flicker') ? 1 + (random(`f${id}${frame}`) - 0.5) * 0.05 : 1;
			return (
				<Fill style={{ background: '#000', overflow: 'hidden' }}>
					<Fill style={{ filter: `url(#${id}) brightness(${(1.1 * beat).toFixed(3)}) contrast(1.06) saturate(1.12)` }}>
						<Defs><filter id={id} {...whole}><Split dx={1.1 * u} dy={0} from="SourceGraphic" out="split" /><feGaussianBlur in="split" stdDeviation={0.5 * u} result="soft" />{curve > 0.01 ? <Lens x={x} by={curve * 0.16 * Math.min(W, H)} from="soft" /> : null}</filter></Defs>
						{child}
						<Fill style={{ background: `repeating-linear-gradient(0deg, rgba(0,0,0,${(0.55 * lines).toFixed(3)}) 0 ${h * 0.45}px, transparent ${h * 0.45}px ${h}px), repeating-linear-gradient(90deg, rgba(255,0,0,${0.07 * lines}) 0 ${h / 3}px, rgba(0,255,0,${0.05 * lines}) ${h / 3}px ${(2 * h) / 3}px, rgba(0,60,255,${0.07 * lines}) ${(2 * h) / 3}px ${h}px)` }} />
					</Fill>
					<Fill style={{ background: `radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(0,0,0,${0.25 + 0.4 * curve}) 100%), linear-gradient(${(lt * 40) % 360}deg, rgba(255,255,255,0.02), transparent)` }} />
				</Fill>
			);
		}
		case 'vhs': {
			const a = num('amount') / 100, band = ((lt * 0.23) % 1.25) - 0.12, jump = random(`j${id}${Math.floor(frame / 5)}`) > 0.86 ? 1 : 0;
			return (
				<Fill style={{ overflow: 'hidden', isolation: 'isolate' }}>
					<Fill style={{ filter: `url(#${id}) saturate(${1 + 0.35 * a}) contrast(${1 - 0.06 * a})`, transform: jump ? `translateY(${(random(`y${two}`) - 0.5) * 7 * a * u}px)` : undefined }}>
						<Defs><filter id={id} {...whole}>
							<feTurbulence type="fractalNoise" baseFrequency={`0.0001 ${(0.12 / u).toFixed(4)}`} numOctaves={2} seed={two % 90} result="n" /><feColorMatrix in="n" type="matrix" values="1 0 0 0 0  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 1" result="rows" />
							<feDisplacementMap in="SourceGraphic" in2="rows" scale={(7 + 16 * jump) * a * u} xChannelSelector="R" yChannelSelector="G" result="shaken" /><feGaussianBlur in="shaken" stdDeviation={`${1.5 * a * u} 0`} result="bleed" /><Split dx={5.5 * a * u} dy={0} from="bleed" />
						</filter></Defs>
						{child}
					</Fill>
					<svg width={W} height={H} style={{ position: 'absolute', inset: 0, mixBlendMode: 'screen', opacity: 0.55 * a }}>
						<filter id={`${id}-n`} {...whole}><feTurbulence type="fractalNoise" baseFrequency={`${(0.012 / u).toFixed(4)} ${(0.7 / u).toFixed(3)}`} numOctaves={2} seed={frame % 97} /><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  3.4 0 0 0 -1.9" /></filter>
						<rect x={0} y={band * H} width={W} height={0.075 * H} filter={`url(#${id}-n)`} /><rect x={0} y={0.955 * H} width={W} height={0.045 * H} filter={`url(#${id}-n)`} />
					</svg>
					<Fill style={{ background: `repeating-linear-gradient(0deg, rgba(0,0,0,${0.16 * a}) 0 ${1.5 * u}px, transparent ${1.5 * u}px ${3 * u}px)` }} />
				</Fill>
			);
		}
		case 'old_film': {
			const a = num('dirt') / 100, sepia = num('sepia') / 100, shake = num('shake') / 100, r = (k: string) => random(`${id}${k}${two}`), specks = Math.round(9 * a);
			return (
				<Fill style={{ overflow: 'hidden', background: '#000', isolation: 'isolate' }}>
					<Fill style={{ transform: `translate(${(r('x') - 0.5) * 5 * shake * u}px, ${(r('y') - 0.5) * 8 * shake * u}px) scale(${1 + 0.012 * shake})`, filter: `sepia(${sepia}) contrast(1.08) brightness(${(1 + (r('b') - 0.5) * 0.12 * a).toFixed(3)})` }}>{child}</Fill>
					<svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
						<filter id={`${id}-g`} {...whole}><feTurbulence type="fractalNoise" baseFrequency={(0.75 / u).toFixed(3)} numOctaves={2} seed={frame % 97} /><feColorMatrix type="matrix" values="2.4 0 0 0 -0.7  2.4 0 0 0 -0.7  2.4 0 0 0 -0.72  0 0 0 0 1" /></filter>
						<rect width={W} height={H} filter={`url(#${id}-g)`} opacity={0.17 * a} />
						{[0, 1].map((i) => (random(`${id}l${i}${Math.floor(frame / 9)}`) < 0.62 * a ? <line key={i} x1={random(`${id}lx${i}${Math.floor(frame / 40)}`) * W + (r(`lj${i}`) - 0.5) * 3 * u} x2={random(`${id}lx${i}${Math.floor(frame / 40)}`) * W} y1={0} y2={H} stroke={i ? '#000' : '#fff'} strokeWidth={1.3 * u} opacity={0.35} /> : null))}
						{Array.from({ length: specks }, (_, i) => { const s = (1 + r(`s${i}`) * 5) * u, sx = r(`px${i}`) * W, sy = r(`py${i}`) * H; return i % 4 === 3 ? <path key={i} d={`M${sx} ${sy}q${(r(`a${i}`) - 0.5) * 60 * u} ${(r(`b${i}`) - 0.5) * 60 * u} ${(r(`c${i}`) - 0.5) * 70 * u} ${(r(`d${i}`) - 0.5) * 70 * u}`} fill="none" stroke="#0a0806" strokeWidth={1.6 * u} opacity={0.6} /> : <ellipse key={i} cx={sx} cy={sy} rx={s} ry={s * (0.5 + r(`e${i}`))} fill={i % 3 ? '#0a0806' : '#fff'} opacity={0.62} />; })}
					</svg>
					<Fill style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 48%, rgba(0,0,0,0.5) 105%)' }} />
				</Fill>
			);
		}
		case 'lens_distortion': {
			const a = num('amount') / 100;
			// What the lens pulls in from outside the frame is not there, so the picture is made larger until its corners are filled.
			let cover = 1; for (let i = 0; i < 12; i++) cover = 1 + (Math.max(0, a) * 0.42) / cover ** 2;
			return <Fill style={{ overflow: 'hidden' }}><Fill style={{ transform: `scale(${(cover * 1.004).toFixed(4)})` }}>{filtered(Math.abs(a) >= 0.005, <Lens x={x} by={a * 0.42 * Math.min(W, H)} />)}</Fill></Fill>;
		}
		case 'heat_haze': {
			const a = num('amount') * u, f = (0.004 * (100 / Math.max(10, num('scale')))) / u;
			return <Fill style={{ overflow: 'hidden' }}><Fill style={{ transform: `scale(${1 + (a * 1.1) / Math.min(W, H)})` }}>{filtered(a >= 0.05, <><Drift lt={lt} freq={`${f.toFixed(5)} ${(f * 2.2).toFixed(5)}`} every={Math.max(0.12, 60 / Math.max(5, num('speed')))} octaves={1} out="air" /><feDisplacementMap in="SourceGraphic" in2="air" scale={a * 2} xChannelSelector="R" yChannelSelector="G" /></>)}</Fill></Fill>;
		}
		case 'tilt_shift': {
			const c = num('focus'), w = num('width') / 2, b = num('blur') * u / 2, soft = 16, stop = (v: number) => clamp(v, 0, 100).toFixed(1);
			const mask = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='${stop(c - w - soft)}%' stop-opacity='1'/><stop offset='${stop(c - w)}%' stop-opacity='0'/><stop offset='${stop(c + w)}%' stop-opacity='0'/><stop offset='${stop(c + w + soft)}%' stop-opacity='1'/></linearGradient><rect width='100%' height='100%' fill='url(#g)'/></svg>`;
			return filtered(b > 0.05, <><feGaussianBlur in="SourceGraphic" stdDeviation={b} result="b" /><feComponentTransfer in="b" result="solid"><feFuncA type="linear" slope="0" intercept="1" /></feComponentTransfer><feImage href={`data:image/svg+xml,${encodeURIComponent(mask)}`} x={0} y={0} width={W} height={H} preserveAspectRatio="none" result="m" /><feComposite in="solid" in2="m" operator="in" result="far" /><feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="far" /></feMerge></>, { filter: `url(#${id}) saturate(${1 + num('blur') / 90})` });
		}
		case 'mirror': {
			const mode = P<string>('mode'), part = (clip: string, transform?: string) => <Fill key={clip} style={{ clipPath: clip }}><Fill style={{ transform }}>{child}</Fill></Fill>;
			if (mode === 'Right to Left') return <Fill>{part('inset(0 0 0 50%)')}{part('inset(0 50% 0 0)', 'scaleX(-1)')}</Fill>;
			if (mode === 'Top to Bottom') return <Fill>{part('inset(0 0 50% 0)')}{part('inset(50% 0 0 0)', 'scaleY(-1)')}</Fill>;
			if (mode === 'Four Ways') return <Fill>{part('inset(0 50% 50% 0)')}{part('inset(0 0 50% 50%)', 'scaleX(-1)')}{part('inset(50% 50% 0 0)', 'scaleY(-1)')}{part('inset(50% 0 0 50%)', 'scale(-1, -1)')}</Fill>;
			return <Fill>{part('inset(0 50% 0 0)')}{part('inset(0 0 0 50%)', 'scaleX(-1)')}</Fill>;
		}
		case 'speed_lines': {
			const [cx, cy] = P<number[]>('center'), n = Math.round(num('amount') * 1.1), far = Math.hypot(W, H), hole = (num('hole') / 100) * Math.min(W, H) * 0.95;
			return (
				<Fill>{child}<svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
					{Array.from({ length: n }, (_, i) => { const r = (k: string) => random(`${id}${k}${i}${two}`), a = ((i + r('a') * 0.9) / n) * Math.PI * 2, w = (0.003 + r('w') * 0.011) * (90 / Math.max(30, n)), s = hole * (0.8 + r('s') * 0.75), p = (q: number, d: number) => `${(cx + Math.cos(q) * d).toFixed(1)} ${(cy + Math.sin(q) * d).toFixed(1)}`; return <path key={i} d={`M${p(a, s)}L${p(a - w, far)}L${p(a + w, far)}Z`} fill={P<string>('color')} opacity={0.9} />; })}
				</svg></Fill>
			);
		}
		case 'outline': {
			const w = num('width') * u;
			// The filter only grows things in rectangles. Four of them together are as good as round.
			return filtered(w >= 0.3, <>{[12, 34, 56, 78].map((d) => <feMorphology key={d} in="SourceAlpha" operator="dilate" radius={`${(w * Math.cos((d * Math.PI) / 180)).toFixed(2)} ${(w * Math.sin((d * Math.PI) / 180)).toFixed(2)}`} result={`w${d}`} />)}<feMerge result="wide">{[12, 34, 56, 78].map((d) => <feMergeNode key={d} in={`w${d}`} />)}</feMerge><feGaussianBlur in="wide" stdDeviation={Math.min(2.4, w * 0.12)} result="round" /><feComponentTransfer in="round" result="edge"><feFuncA type="linear" slope={3} intercept={-0.8} /></feComponentTransfer><feFlood floodColor={P<string>('color')} /><feComposite in2="edge" operator="in" result="ring" /><feMerge><feMergeNode in="ring" /><feMergeNode in="SourceGraphic" /></feMerge></>, undefined, { x: '-10%', y: '-10%', width: '120%', height: '120%' });
		}
		case 'handheld': {
			// A camera held in the hand: three slow waves that never line up, and a smaller, quicker one on top.
			const a = num('amount') / 100, v = lt * (num('speed') / 100), sway = (n: number) => (Math.sin(v * 1.7 + n) + Math.sin(v * 2.9 + n * 2.3) * 0.6 + Math.sin(v * 5.3 + n * 4.1) * 0.28 + Math.sin(v * 11 + n * 7) * 0.08) / 1.96;
			const turn = sway(4.2) * a * 1.1, far = 0.024 * a * Math.min(W, H), cover = 1 + (2 * far) / Math.min(W, H) + (Math.abs(Math.sin((a * 1.1 * Math.PI) / 180)) * Math.max(W, H)) / Math.min(W, H);
			return <Fill style={{ overflow: 'hidden' }}><Fill style={{ transform: `translate(${(sway(0) * far).toFixed(2)}px, ${(sway(1.9) * far).toFixed(2)}px) rotate(${turn.toFixed(3)}deg) scale(${cover.toFixed(4)})` }}>{child}</Fill></Fill>;
		}
		default: return undefined;
	}
}

// ------------------------------------------------------------------ cuts
/** What a cut does to the picture through a filter: the content of a <filter> that ClipView puts around the clip while the cut lasts. */
export interface CutFilter { region?: object; inside: React.ReactNode }
/** The picture tears into slabs that jump to the side, and its colours part. */
export const glitchCut = (a: number, W: number, H: number, frame: number): CutFilter => { const u = Math.min(W, H) / 1080, two = Math.floor(frame / 2); return { inside: <>
	<feTurbulence type="fractalNoise" baseFrequency={`0.00001 ${(0.011 / u).toFixed(4)}`} numOctaves={1} seed={(two % 90) + 1} result="n" /><feColorMatrix in="n" type="matrix" values="1 0 0 0 0  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 1" result="g" />
	<feComponentTransfer in="g" result="slabs"><feFuncR type="discrete" tableValues="0 0.5 0.5 0.1 0.5 0.9 0.5 0.5 1" /></feComponentTransfer>
	<feDisplacementMap in="SourceGraphic" in2="slabs" scale={0.34 * a * W} xChannelSelector="R" yChannelSelector="G" result="cut" /><Split dx={26 * a * u} dy={0} from="cut" />
</> }; };
export const mosaicCut = (a: number, W: number, H: number): CutFilter | undefined => { const b = Math.round((a * Math.min(W, H)) / 9); return b < 2 ? undefined : { region: { primitiveUnits: 'userSpaceOnUse' }, inside: <Mosaic b={b} r={Math.ceil(b / 2)} /> }; };
export const smearCut = (x: number, y: number): CutFilter => ({ region: { x: '-25%', y: '-25%', width: '150%', height: '150%' }, inside: <feGaussianBlur stdDeviation={`${x.toFixed(2)} ${y.toFixed(2)}`} /> });
/** Light that falls through the camera: it comes in from one side, floods the picture and leaves on the other. */
export const leakLight = (p: number, color: string): string => { const c = LEAKS[color] ?? LEAKS.Warm, a = Math.sin(p * Math.PI), x = -30 + 160 * p; return `radial-gradient(ellipse ${60 + 60 * a}% 130% at ${x}% 40%, rgba(255,250,235,${(1.25 * a).toFixed(3)}), rgba(${c[1]},${a.toFixed(3)}) 34%, rgba(${c[0]},${(0.8 * a).toFixed(3)}) 62%, rgba(${c[2]},0) 100%), radial-gradient(ellipse 70% 90% at ${100 - x * 0.6}% 90%, rgba(${c[2]},${(0.75 * a).toFixed(3)}), rgba(${c[2]},0) 75%)`; };
export const CutFilterDefs: React.FC<{ id: string; of: CutFilter }> = ({ id, of }) => <Defs><filter id={id} {...whole} {...of.region}>{of.inside}</filter></Defs>;
