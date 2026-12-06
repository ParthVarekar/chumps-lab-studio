/** Keyframe evaluation (Premiere's temporal interpolation: Linear, Hold, Bezier/Auto Bezier, Ease In, Ease Out). */
import type { Interp, Keyframe, ParamValue } from './schema';

export const isAnimated = (v: ParamValue | undefined): v is { kf: Keyframe[] } => !!v && typeof v === 'object' && !Array.isArray(v) && 'kf' in v;

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeIn = (x: number) => x * x * x;
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/** Shape of the change between keyframe a and the next one, from a's outgoing and b's incoming interpolation. */
function shape(out: Interp, inn: Interp, x: number): number {
	const slowOut = out === 'bezier' || out === 'ease-out';
	const slowIn = inn === 'bezier' || inn === 'ease-in';
	if (slowOut && slowIn) return easeInOut(x);
	if (slowOut) return easeIn(x); // leaves gently, arrives at speed
	if (slowIn) return easeOut(x);
	return x;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mix(a: Keyframe['v'], b: Keyframe['v'], t: number): Keyframe['v'] {
	if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, t);
	if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => lerp(x, b[i] ?? x, t));
	if (typeof a === 'string' && typeof b === 'string' && /^#[0-9a-f]{6}$/i.test(a) && /^#[0-9a-f]{6}$/i.test(b)) {
		const pa = [1, 3, 5].map((k) => parseInt(a.slice(k, k + 2), 16));
		const pb = [1, 3, 5].map((k) => parseInt(b.slice(k, k + 2), 16));
		return `#${pa.map((x, i) => Math.round(lerp(x, pb[i], t)).toString(16).padStart(2, '0')).join('')}`;
	}
	return t < 1 ? a : b;
}

/** Value of a parameter at `t` seconds from the clip start. */
export function valueAt<T extends Keyframe['v']>(v: ParamValue | undefined, t: number, fallback: T): T {
	if (v === undefined) return fallback;
	if (!isAnimated(v)) return v as T;
	const kf = v.kf;
	if (t <= kf[0].t) return kf[0].v as T;
	const last = kf[kf.length - 1];
	if (t >= last.t) return last.v as T;
	for (let i = 0; i < kf.length - 1; i++) {
		const a = kf[i], b = kf[i + 1];
		if (t >= a.t && t < b.t) {
			if (a.i === 'hold') return a.v as T;
			const x = (t - a.t) / Math.max(1e-6, b.t - a.t);
			return mix(a.v, b.v, shape(a.i, b.i, x)) as T;
		}
	}
	return last.v as T;
}

/** Insert or replace a keyframe (keeps the list sorted). Keyframes closer than half a frame count as the same one. */
export function setKey(kf: Keyframe[], t: number, value: Keyframe['v'], fps = 30, interp?: Interp): Keyframe[] {
	const tol = 0.5 / fps;
	const out = kf.filter((k) => Math.abs(k.t - t) > tol);
	const prev = kf.find((k) => Math.abs(k.t - t) <= tol);
	out.push({ t: Math.round(t * 1000) / 1000, v: value, i: interp ?? prev?.i ?? 'linear' });
	return out.sort((a, b) => a.t - b.t);
}
