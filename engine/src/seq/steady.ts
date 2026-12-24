/** Holds a shaky picture still (the effect "Steady Camera"). The movement of the camera was measured before (sidecar/src/cls_sidecar/steady.py); here it is made smooth, and the picture is moved by the difference. */

/** Per frame, added up since the first: aside and down in widths of the picture, the turn in radians, the logarithm of the size. */
export interface Shake { v: 1; fps: number; /** Second of the recording where it begins. */ from: number; path: [number, number, number, number][] }
export interface Steadier { fps: number; from: number; /** What to add to each frame, in the same units. */ move: Float64Array[] }

const made = new WeakMap<Shake, Map<number, Steadier>>();
/** `smooth`: 0 only takes the tremble away, 100 makes a tripod out of a walk. */
export function steadier(s: Shake, smooth: number): Steadier {
	const known = made.get(s) ?? new Map<number, Steadier>(); made.set(s, known);
	const key = Math.round(smooth), had = known.get(key); if (had) return had;
	const n = s.path.length, sigma = Math.max(1, (0.12 + (key / 100) ** 1.5 * 2.2) * s.fps), reach = Math.min(n - 1, Math.ceil(sigma * 3)), weight = Array.from({ length: reach + 1 }, (_, k) => Math.exp(-0.5 * (k / sigma) ** 2)), all = weight.reduce((a, w, k) => a + (k ? 2 * w : w), 0);
	const move = [0, 1, 2, 3].map((c) => {
		// Beyond its ends the way goes on as it came, mirrored through the last point, so that beginning and end are not pulled to one side.
		const at = (i: number) => (i < 0 ? 2 * s.path[0][c] - s.path[Math.min(n - 1, -i)][c] : i >= n ? 2 * s.path[n - 1][c] - s.path[Math.max(0, 2 * (n - 1) - i)][c] : s.path[i][c]);
		return Float64Array.from({ length: n }, (_, i) => { let v = weight[0] * at(i); for (let k = 1; k <= reach; k++) v += weight[k] * (at(i - k) + at(i + k)); return v / all - at(i); });
	});
	const out = { fps: s.fps, from: s.from, move }; if (known.size > 6) known.clear(); known.set(key, out); return out;
}
const at = (s: Steadier, seconds: number): number[] => { const n = s.move[0].length, p = Math.min(n - 1, Math.max(0, (seconds - s.from) * s.fps)), k = Math.min(n - 1, Math.floor(p)), f = p - k; return s.move.map((m) => m[k] * (1 - f) + m[Math.min(n - 1, k + 1)] * f); };

/** How much larger the picture has to be so that no edge comes into view between two moments, and how much of the movement can be taken away if it may only grow by `most` (0.1 is a tenth). */
export function room(s: Steadier, from: number, to: number, aspect: number, most: number): { zoom: number; share: number } {
	const a = Math.max(0, Math.floor((from - s.from) * s.fps)), b = Math.min(s.move[0].length - 1, Math.ceil((to - s.from) * s.fps)); let need = 0;
	for (let i = a; i <= b; i++) { const turn = Math.abs(s.move[2][i]); need = Math.max(need, Math.max(2 * Math.abs(s.move[0][i]) + turn / aspect, 2 * Math.abs(s.move[1][i]) * aspect + turn * aspect) - Math.min(0, s.move[3][i])); }
	return need <= most || need === 0 ? { zoom: 1 + need, share: 1 } : { zoom: 1 + most, share: most / need };
}
/** The place of the picture at a moment: pixels aside and down for a picture `width` pixels wide, degrees, and its size. */
export function steadyAt(s: Steadier, seconds: number, r: { zoom: number; share: number }, width: number): { x: number; y: number; turn: number; size: number } {
	const [x, y, turn, size] = at(s, seconds).map((v) => v * r.share);
	return { x: x * width, y: y * width, turn: (turn * 180) / Math.PI, size: r.zoom * Math.exp(size) };
}
