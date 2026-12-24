/**
 * The way of the pointer over a recording: from the helper's notes (sidecar/src/cls_sidecar/pointer.py) to the small file that
 * lies beside the recording, and from there to what the editor makes of it: a smooth pointer, zooms to where was clicked,
 * and the shortcuts that were pressed. Places are shares of the recorded picture, times are seconds of the recording.
 */
import { z } from 'zod';

export const POINTER_SHAPES = ['arrow', 'text', 'hand', 'size', 'other', 'none'] as const;
export const PointerTrack = z.object({
	v: z.literal(1),
	/** t, x, y, shape (its number in POINTER_SHAPES). Between two points it goes straight. */
	path: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])),
	/** t, x, y, button (1 left, 2 right, 3 middle), when it was let go. */
	clicks: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()])),
	/** t, "Ctrl+K" */
	keys: z.array(z.tuple([z.number(), z.string()])),
	/** t, x, y: where the pointer was when the shortcut for zooming was pressed. */
	zooms: z.array(z.tuple([z.number(), z.number(), z.number()])).optional(),
	/** What was asked to make zooms of. (Recordings from before that knew only clicks.) */
	by: z.enum(['keys', 'clicks', 'none']).optional(),
});
export type PointerTrack = z.infer<typeof PointerTrack>;

export interface RecordingTimes { /** Seconds since 1970. */ began: number; pauses: [number, number][]; width: number; height: number; by?: PointerTrack['by'] }

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

export function pointerTrack(notes: string, rec: RecordingTimes): PointerTrack {
	const pauses = [...rec.pauses].sort((a, b) => a[0] - b[0]);
	/** Seconds of the recording; null while it paused or had not begun. */
	const when = (t: number): number | null => {
		let s = t - rec.began;
		for (const [a, b] of pauses) { if (t >= a && t < b) return null; if (t >= b) s -= b - a; }
		return s < 0 ? null : s;
	};
	let at: [number, number, number, number] | null = null, last: [number, number, number, number] | null = null;
	const points: [number, number, number, number][] = [], clicks: PointerTrack['clicks'] = [], keys: PointerTrack['keys'] = [], zooms: [number, number, number][] = [], down = new Map<number, number>();
	for (const line of notes.split('\n')) {
		let n: unknown[]; try { n = JSON.parse(line) as unknown[]; } catch { continue; } // (the last line of a recording that was cut off may be half a one)
		const [what, t] = n as [string, number];
		if (what === 'at') { at = n.slice(2) as never; continue; }
		if (what === 'm') {
			if (!at || at[2] <= 0 || at[3] <= 0) continue;
			const [, , x, y, shape] = n as [string, number, number, number, string], s = Math.max(0, POINTER_SHAPES.indexOf(shape as never));
			// The place on the screen when recording began counts as its first point.
			last = [0, r4((x - at[0]) / at[2]), r4((y - at[1]) / at[3]), s];
			const w = when(t);
			if (w === null) { if (t < rec.began) points.length = 0; if (t < rec.began) points.push([0, last[1], last[2], s]); continue; }
			points.push([r4(w), last[1], last[2], s]);
			continue;
		}
		const w = when(t);
		if (w === null) continue;
		if (what === 'd' && last) { down.set(n[2] as number, clicks.length); clicks.push([r4(w), last[1], last[2], n[2] as number, r4(w + 0.1)]); }
		else if (what === 'u') { const i = down.get(n[2] as number); if (i !== undefined) { clicks[i][4] = r4(w); down.delete(n[2] as number); } }
		else if (what === 'k') keys.push([r4(w), n[2] as string]);
		else if (what === 'z' && last) zooms.push([r4(w), last[1], last[2]]);
	}
	return { v: 1, path: thin(points), clicks, keys, zooms, ...(rec.by ? { by: rec.by } : {}) };
}

/** Leaves out points that lie on the straight line between their neighbours, to half a pixel of full HD. */
function thin(p: [number, number, number, number][]): [number, number, number, number][] {
	if (p.length < 3) return p;
	const out = [p[0]], near = 0.0003;
	let from = 0;
	for (let i = 2; i < p.length; i++) {
		const a = p[from], b = p[i];
		let straight = b[0] - a[0] < 1.5;
		for (let j = from + 1; j < i && straight; j++) { const q = (p[j][0] - a[0]) / Math.max(1e-6, b[0] - a[0]); if (p[j][3] !== a[3] || Math.abs(a[1] + (b[1] - a[1]) * q - p[j][1]) > near || Math.abs(a[2] + (b[2] - a[2]) * q - p[j][2]) > near) straight = false; }
		if (!straight || b[3] !== p[i - 1][3]) { out.push(p[i - 1]); from = i - 1; }
	}
	out.push(p[p.length - 1]);
	return out;
}

/** Where the pointer is at `t`. `smooth` is the time in seconds it lags and rounds its corners by: 0 is the real way. */
export function pointerAt(track: PointerTrack, t: number, smooth = 0): { x: number; y: number; shape: number } | null {
	const p = track.path;
	if (!p.length) return null;
	const raw = (u: number): [number, number, number] => {
		let lo = 0, hi = p.length - 1;
		if (u <= p[0][0]) return [p[0][1], p[0][2], p[0][3]];
		if (u >= p[hi][0]) return [p[hi][1], p[hi][2], p[hi][3]];
		while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m][0] <= u) lo = m; else hi = m; }
		// It stood still until just before the next point, unless the two are one movement.
		const [a, b] = [p[lo], p[hi]], from = Math.max(a[0], b[0] - 1.5), q = Math.max(0, Math.min(1, (u - from) / Math.max(1e-6, b[0] - from)));
		return [a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q, a[3]];
	};
	const now = raw(t);
	if (smooth <= 0) return { x: now[0], y: now[1], shape: now[2] };
	// The mean of the way around this moment, weighted like a bell. It looks a little into the future, so it is on the button when the click comes.
	let x = 0, y = 0, all = 0;
	for (let i = -8; i <= 8; i++) { const w = Math.exp(-0.5 * (i / 3.6) ** 2), [px, py] = raw(t + (i / 8) * smooth); x += px * w; y += py * w; all += w; }
	x /= all; y /= all;
	// A click happens where it happened: near one the pointer is exact.
	for (const c of track.clicks) { const d = Math.abs(t - c[0]); if (d < smooth * 1.2) { const k = 1 - d / (smooth * 1.2), e = k * k * (3 - 2 * k); x += (now[0] - x) * e; y += (now[1] - y) * e; } if (c[0] > t + 2) break; }
	return { x, y, shape: now[2] };
}

export interface ClickZoom { /** Seconds of the recording. */ from: number; to: number; view: [number, number, number, number]; clicks: number }
/**
 * Where to zoom: clicks that are near each other in time and place are one stay of the camera. It is there a moment before the
 * first click and leaves some time after the last one; a stay that follows soon is a direct move, without going out in between.
 */
export function zoomsFromClicks(track: PointerTrack, duration: number, o: { amount?: number; before?: number; after?: number; shortest?: number } = {}): ClickZoom[] {
	const amount = o.amount ?? 1.8, before = o.before ?? 0.5, after = o.after ?? 2.2, shortest = o.shortest ?? 1.4, size = 1 / amount;
	const inside = (x: number, y: number) => x >= 0 && x <= 1 && y >= 0 && y <= 1;
	const groups: { t0: number; t1: number; xs: number[]; ys: number[] }[] = [];
	for (const [t, x, y, button, up] of track.clicks) {
		if (button !== 1 || !inside(x, y) || t > duration - 0.5) continue;
		const g = groups[groups.length - 1], wide = g ? Math.max(...g.xs, x) - Math.min(...g.xs, x) : 0, high = g ? Math.max(...g.ys, y) - Math.min(...g.ys, y) : 0;
		if (g && t - g.t1 < 5 && wide < size * 0.6 && high < size * 0.6) { g.t1 = Math.max(g.t1, up); g.xs.push(x); g.ys.push(y); } else groups.push({ t0: t, t1: up, xs: [x], ys: [y] });
	}
	const out: ClickZoom[] = [];
	for (const g of groups) {
		const cx = (Math.max(...g.xs) + Math.min(...g.xs)) / 2, cy = (Math.max(...g.ys) + Math.min(...g.ys)) / 2, left = Math.min(1 - size, Math.max(0, cx - size / 2)), top = Math.min(1 - size, Math.max(0, cy - size / 2));
		const z: ClickZoom = { from: Math.max(0, g.t0 - before), to: Math.min(duration, Math.max(g.t1 + after, g.t0 - before + shortest)), view: [r4(left), r4(top), r4(size), r4(size)], clicks: g.xs.length }, last = out[out.length - 1];
		if (last && z.from < last.to + 0.8) last.to = z.from; // (from one place straight to the next)
		if (last && last.to - last.from < 0.6) out.pop();
		out.push(z);
	}
	return out;
}
/** The part of the picture a zoom shows: around a place, but never beyond an edge. (The desktop app draws the same frame while it records: electron/record.cjs.) */
export const viewAround = (x: number, y: number, amount: number): [number, number, number, number] => { const s = 1 / amount, at = (v: number) => r4(Math.min(1 - s, Math.max(0, v - s / 2))); return [at(x), at(y), r4(s), r4(s)]; };
/** Zooms to where the pointer was when the shortcut was pressed. `seconds`: how long each lasts; 0: until it is pressed again. A press while one lasts goes straight on to the new place. */
export function zoomsFromKeys(track: PointerTrack, duration: number, o: { seconds: number; amount: number }): ClickZoom[] {
	const seen = ([t, x, y]: [number, number, number]) => t < duration - 0.3 && x >= -0.05 && x <= 1.05 && y >= -0.05 && y <= 1.05, all = (track.zooms ?? []).filter(seen), out: ClickZoom[] = [];
	if (o.seconds <= 0) {
		// In and out by turns. Out goes anywhere, also with the pointer beside the picture.
		let open: [number, number, number] | null = null; const close = (to: number) => { if (open && to - open[0] >= 0.5) out.push({ from: open[0], to: Math.min(duration, to), view: viewAround(open[1], open[2], o.amount), clicks: 1 }); open = null; };
		for (const z of track.zooms ?? []) if (open) close(z[0]); else if (seen(z)) open = z;
		close(duration); return out;
	}
	for (const [t, x, y] of all) { const last = out[out.length - 1]; if (last && t < last.to) { if (t - last.from < 0.5) out.pop(); else last.to = t; } out.push({ from: t, to: Math.min(duration, t + o.seconds), view: viewAround(x, y, o.amount), clicks: 1 }); }
	return out;
}
/** Shortcuts worth showing: not the ones everybody presses all the time without a reason to talk about, and not one twice in a row. */
export function keysToShow(track: PointerTrack): { t: number; keys: string[] }[] {
	const out: { t: number; keys: string[] }[] = [];
	for (const [t, k] of track.keys) {
		if (/^(Alt\+Tab|Alt\+Shift\+Tab|Win\+.*|Ctrl\+Alt\+Delete|F1[12])$/.test(k)) continue;
		const keys = k.replace(/\+\+$/, '+＋').split('+').map((s) => (s === '＋' ? '+' : s)), last = out[out.length - 1];
		if (last && t - last.t < 1.2 && last.keys.join() === keys.join()) continue;
		out.push({ t, keys });
	}
	return out;
}
