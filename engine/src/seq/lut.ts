/**
 * Colour tables (.cube files) from cameras, colourists and shops.
 *
 * Browsers cannot look a colour up in a three-dimensional table. What they can do on the graphics card, everywhere and without a
 * detour, is mix the channels and bend the result with a curve. A table is therefore taken apart, once, when it is chosen: each channel
 * of its result becomes a sum of a few curves, each over its own mixture of red, green and blue. Tables that make a normal picture out
 * of the flat one of a camera bend the channels first and mix them afterwards, so each channel may have a curve of its own before
 * that (`first`). What is left over is measured (`off`).
 */

/** Curves of `knots` points. `first`: the curves before everything else. `parts`: how much a part counts, its mixture (three rows of r, g, b, plus) and its three curves. */
export interface LutFit { knots: number; first: number[][] | null; parts: { size: number; mix: number[]; curves: number[][] }[]; /** Mean and largest difference, 0 to 1, among the colours that occur in pictures. */ off: { mean: number; most: number } }
export interface Lut { title: string; size: number; at: (r: number, g: number, b: number) => [number, number, number] }

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Reads a .cube file, with a table of three dimensions or of one. Throws a sentence that can be shown. */
export function readCube(text: string): Lut {
	let title = '', n3 = 0, n1 = 0, lo = [0, 0, 0], hi = [1, 1, 1];
	const rows: number[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line[0] === '#') continue;
		const m = /^([A-Z_0-9]+)\s+(.*)$/i.exec(line);
		if (m && /^[A-Z]/i.test(m[1])) {
			const key = m[1].toUpperCase(), v = m[2].trim();
			if (key === 'TITLE') title = v.replace(/^"|"$/g, '');
			else if (key === 'LUT_3D_SIZE') n3 = Number(v); else if (key === 'LUT_1D_SIZE') n1 = Number(v);
			else if (key === 'DOMAIN_MIN') lo = v.split(/\s+/).map(Number); else if (key === 'DOMAIN_MAX') hi = v.split(/\s+/).map(Number);
			continue;
		}
		const v = line.split(/\s+/).map(Number);
		if (v.length >= 3 && v.every(Number.isFinite)) rows.push(v[0], v[1], v[2]);
	}
	const size = n3 || n1, want = (n3 ? n3 ** 3 : n1) * 3;
	if (!Number.isInteger(size) || size < 2 || size > 256 * 256) throw new Error('This is not a colour table in the .cube format.');
	if (rows.length < want) throw new Error('This colour table is not complete: the file ends too early.');
	const place = (x: number, i: number) => clamp((x - lo[i]) / (hi[i] - lo[i] || 1)) * (size - 1);
	if (!n3) return { title, size, at: (r, g, b) => [r, g, b].map((x, i) => { const p = place(x, i), k = Math.min(size - 2, Math.floor(p)), f = p - k; return rows[k * 3 + i] * (1 - f) + rows[(k + 1) * 3 + i] * f; }) as [number, number, number] };
	return {
		title, size,
		at(r, g, b) {
			const p = [place(r, 0), place(g, 1), place(b, 2)], k = p.map((x) => Math.min(size - 2, Math.floor(x))), f = p.map((x, i) => x - k[i]), out: [number, number, number] = [0, 0, 0];
			for (let c = 0; c < 8; c++) { const d = [c & 1, (c >> 1) & 1, c >> 2], w = d.reduce((a, on, i) => a * (on ? f[i] : 1 - f[i]), 1), at = ((k[2] + d[2]) * size * size + (k[1] + d[1]) * size + k[0] + d[0]) * 3; if (w) for (let i = 0; i < 3; i++) out[i] += w * rows[at + i]; }
			return out;
		},
	};
}

/** Solves a small set of equations. */
function solve(a: number[][], b: number[]): number[] {
	const n = b.length, m = a.map((r, i) => [...r, b[i]]);
	for (let i = 0; i < n; i++) {
		let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
		[m[i], m[p]] = [m[p], m[i]];
		const d = m[i][i] || 1e-12;
		for (let j = i + 1; j < n; j++) { const k = m[j][i] / d; if (k) for (let c = i; c <= n; c++) m[j][c] -= k * m[i][c]; }
	}
	const x = new Array<number>(n).fill(0);
	for (let i = n - 1; i >= 0; i--) { let s = m[i][n]; for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j]; x[i] = s / (m[i][i] || 1e-12); }
	return x;
}

/** A direction in r, g, b, moved so that its values over all colours lie between 0 and 1. */
const range = (d: number[]) => { const lo = Math.min(0, d[0]) + Math.min(0, d[1]) + Math.min(0, d[2]), w = Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) || 1; return [d[0] / w, d[1] / w, d[2] / w, -lo / w]; };
const START = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [1, -1, 0], [0, 1, -1], [1, 0, -1], [2, -1, -1], [-1, 2, -1], [-1, -1, 2], [1, 1, 0], [0, 1, 1], [1, 0, 1]];

const FIRST = 33;
/** What the table does to the greys, for each channel, with a little of the way it came, so that no two brightnesses become the same. */
const greys = (lut: Lut) => { const c = [0, 1, 2].map(() => [] as number[]); for (let k = 0; k < FIRST; k++) { const v = k / (FIRST - 1); lut.at(v, v, v).forEach((y, i) => c[i].push(0.9 * clamp(y) + 0.1 * v)); } return c; };
/** The brightness that such a curve makes into v. */
const unbend = (c: number[], v: number) => { const up = c[FIRST - 1] >= c[0]; let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (bend(c, m) < v === up) lo = m; else hi = m; } return (lo + hi) / 2; };
const bend = (c: number[], v: number) => { const p = v * (FIRST - 1), k = Math.min(FIRST - 2, Math.floor(p)), f = p - k; return c[k] * (1 - f) + c[k + 1] * f; };

/** Takes a table apart, in less than a second. As few parts as will do: each is a step in which the browser rounds. */
export function fitLut(lut: Lut, knots = 21): LutFit {
	const g = greys(lut);
	let best: LutFit | null = null;
	for (const parts of [2, 4, 8]) for (const bent of [false, true]) {
		const f = fitWith(lut, g, bent, parts, knots);
		if (!best || f.off.mean < best.off.mean) best = f;
		if (best.off.mean < 0.0018) return best;
	}
	return best!;
}
function fitWith(lut: Lut, grey: number[][], bent: boolean, parts: number, knots: number): LutFit {
	// The colours of real pictures lie around the greys; the corners of the cube (full red and no green at all…) hardly occur, so they count less.
	const n = 15, count = n ** 3, x = new Float64Array(count * 3), goal = [0, 1, 2].map(() => new Float64Array(count)), often = new Float64Array(count);
	// Evenly spread over what comes out, not over what goes in: a camera's flat picture has all it shows in a third of the range.
	const steps = grey.map((c) => Array.from({ length: n }, (_, k) => unbend(c, k / (n - 1))));
	for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i++) {
		const even = [r, g, b].map((k) => k / (n - 1)), c = [steps[0][r], steps[1][g], steps[2][b]], y = lut.at(c[0], c[1], c[2]).map((v) => clamp(v));
		x.set(bent ? c.map((v, k) => bend(grey[k], v)) : c, i * 3); for (let k = 0; k < 3; k++) goal[k][i] = y[k];
		const glare = (v: number[], w: number) => Math.exp(-(((Math.max(...v) - Math.min(...v)) / w) ** 2)); often[i] = 0.02 + glare(even, 0.42) * glare(y, 0.6);
	}
	const all = often.reduce((a, w) => a + w, 0);
	const M = knots, at = (m: number[], i: number) => (m[0] * x[i * 3] + m[1] * x[i * 3 + 1] + m[2] * x[i * 3 + 2] + m[3]) * (M - 1);
	/** The curve over this mixture that comes nearest. */
	const curve = (m: number[], y: Float64Array): number[] => {
		const A = Array.from({ length: M }, () => new Array<number>(M).fill(0)), B = new Array<number>(M).fill(0);
		for (let i = 0; i < count; i++) { const p = at(m, i), k = clamp(Math.floor(p), 0, M - 2), f = p - k, w = often[i]; A[k][k] += w * (1 - f) ** 2; A[k + 1][k + 1] += w * f * f; A[k][k + 1] += w * f * (1 - f); A[k + 1][k] += w * f * (1 - f); B[k] += w * (1 - f) * y[i]; B[k + 1] += w * f * y[i]; }
		const calm = all * 2e-5; // (it bends no more than it has to, and says something sensible where there are few colours)
		for (let k = 1; k < M - 1; k++) for (const [i, a] of [[k - 1, 1], [k, -2], [k + 1, 1]]) for (const [j, c] of [[k - 1, 1], [k, -2], [k + 1, 1]]) A[i][j] += calm * a * c;
		for (let k = 0; k < M; k++) A[k][k] += 1e-9 * all;
		return solve(A, B);
	};
	const value = (m: number[], c: number[], i: number) => { const p = at(m, i), k = clamp(Math.floor(p), 0, M - 2), f = p - k; return c[k] * (1 - f) + c[k + 1] * f; };
	const left = (m: number[], c: number[], y: Float64Array) => { let s = 0; for (let i = 0; i < count; i++) s += often[i] * (y[i] - value(m, c, i)) ** 2; return s; };
	/** Turns the mixture towards where the rest gets smaller. */
	const turn = (m: number[], c: number[], y: Float64Array): number[] => {
		const A = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-6]], B = [0, 0, 0];
		for (let i = 0; i < count; i++) { const p = at(m, i), k = clamp(Math.floor(p), 0, M - 2), s = (c[k + 1] - c[k]) * (M - 1), e = y[i] - (c[k] * (1 - p + k) + c[k + 1] * (p - k)), w = often[i] * s; for (let a = 0; a < 3; a++) { B[a] += w * x[i * 3 + a] * e; for (let b = 0; b < 3; b++) A[a][b] += w * s * x[i * 3 + a] * x[i * 3 + b]; } }
		const d = solve(A, B); return range([m[0] + d[0], m[1] + d[1], m[2] + d[2]]);
	};
	const found = [0, 1, 2].map((ch) => {
		const y = goal[ch], rest = Float64Array.from(y), mine: { m: number[]; c: number[] }[] = [], work = new Float64Array(count);
		/** What is missing. Where the table gives plain black or white, darker and brighter than that are just as right. */
		const missing = (i: number) => (y[i] >= 1 && rest[i] < 0) || (y[i] <= 0 && rest[i] > 0) ? 0 : rest[i];
		const best = (goal: Float64Array, from: number[][], whole: boolean) => {
			const make = (m: number[]) => { const c = curve(m, goal); return whole ? c.map((v) => clamp(v)) : c; }; // (a filter cannot hold more than white)
			let b = { m: from[0], c: [] as number[], e: Infinity };
			for (const d of from) { const m = range(d), c = make(m), e = left(m, c, goal); if (e < b.e) b = { m, c, e }; }
			for (let k = 0, step = b; k < 12; k++) { const m = turn(step.m, step.c, goal), c = make(m), e = left(m, c, goal); step = { m, c, e }; if (e < b.e) b = step; else if (k > 4) break; }
			return b;
		};
		for (let j = 0; j < parts; j++) { for (let i = 0; i < count; i++) work[i] = j ? missing(i) : rest[i]; const b = best(work, j ? START : [START[ch], [0.3, 0.6, 0.1], ...START], !j); mine.push(b); for (let i = 0; i < count; i++) rest[i] -= value(b.m, b.c, i); }
		// Each part again, now that the others are there.
		for (let round = 0; round < 4; round++) mine.forEach((p, j) => {
			const was = work.map((_, i) => value(p.m, p.c, i)), aim = was.map((v, i) => v + missing(i)), b = best(aim, [p.m.slice(0, 3)], !j);
			p.m = b.m; p.c = b.c; for (let i = 0; i < count; i++) rest[i] += was[i] - value(p.m, p.c, i);
		});
		return mine;
	});
	const round = (v: number) => Math.round(v * 1e4) / 1e4, out: LutFit['parts'] = [];
	for (let j = 0; j < parts; j++) {
		const c = found.map((f) => f[j]), size = j ? Math.max(1e-4, ...c.flatMap((p) => p.c.map((v) => Math.abs(v) * 2))) : 1;
		if (j && size < 0.004) continue; // (less than one step of a colour)
		out.push({ size: round(size), mix: c.flatMap((p) => p.m.map(round)), curves: c.map((p) => p.c.map((v) => round(j ? 0.5 + v / size : v))) });
	}
	const fit = { knots: M, first: bent ? grey.map((c) => c.map(round)) : null, parts: out };
	let sum = 0, most = 0;
	for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i++) throughFit(fit, [steps[0][r], steps[1][g], steps[2][b]]).forEach((v, k) => { const e = Math.abs(v - goal[k][i]); sum += often[i] * e; if (often[i] > 0.3) most = Math.max(most, e); });
	return { ...fit, off: { mean: sum / (all * 3), most } };
}

/** What comes out for a colour, as the filters compute it. */
export function throughFit(f: Omit<LutFit, 'off'>, rgb: number[]): number[] {
	const v = f.first ? rgb.map((x, i) => bend(f.first![i], clamp(x))) : rgb;
	return [0, 1, 2].map((c) => clamp(f.parts.reduce((sum, p, j) => { const m = p.mix.slice(c * 4, c * 4 + 4), q = clamp(m[0] * v[0] + m[1] * v[1] + m[2] * v[2] + m[3]) * (f.knots - 1), k = Math.min(f.knots - 2, Math.floor(q)), y = p.curves[c][k] * (1 - q + k) + p.curves[c][k + 1] * (q - k); return sum + (j ? (y - 0.5) * p.size : y); }, 0)));
}

/** As the numbers an effect keeps in the project. */
export const packLut = (f: LutFit): number[] => [f.knots, f.first ? 1 : 0, ...(f.first?.flat() ?? []), ...f.parts.flatMap((p) => [p.size, ...p.mix, ...p.curves.flat()])];
export function unpackLut(v: unknown): Omit<LutFit, 'off'> | null {
	if (!Array.isArray(v) || v.length < 2) return null;
	const n = v as number[], knots = n[0], each = 13 + knots * 3, from = n[1] ? 2 + 3 * FIRST : 2, parts: LutFit['parts'] = [];
	if (!(knots >= 2) || n.length <= from || (n.length - from) % each) return null;
	for (let i = from; i < n.length; i += each) parts.push({ size: n[i], mix: n.slice(i + 1, i + 13), curves: [0, 1, 2].map((c) => n.slice(i + 13 + c * knots, i + 13 + (c + 1) * knots)) });
	return { knots, first: n[1] ? [0, 1, 2].map((c) => n.slice(2 + c * FIRST, 2 + (c + 1) * FIRST)) : null, parts };
}
