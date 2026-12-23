/**
 * Reframing: a wide recording in a narrow frame. The picture is scaled until it fills the frame, and the frame then goes
 * where something happens. It stands still for as long as it can: a few calm moves, planned ahead, instead of chasing.
 */
import { allTracks, type Clip, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { boxPlace, parseBox } from './film';
import type { ActivityOf } from './pacing';
import { footageAt, refreshOps, sourceOf, type SaidWord } from './scenes';
import { applySeqOps } from './seqops';
import { boxIn, captionBox, isTall, pictureIn, type Rect } from './shape';

const STEP = 0.5, STANDS = 33, COLS = 16, r3 = (n: number) => Math.round(n * 1000) / 1000, end = (c: Clip) => c.start + c.duration, clamp = (v: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(a, v));
/** A place the frame must show for a while, in fractions of the picture's width. */
export interface Point { at: number; end: number; x0: number; x1: number }
/** A line of text on the picture and when it can be read. */
export type TextLine = Point;

/**
 * Where the middle of a window over the picture stands (0 to 1), and when it goes elsewhere. The whole video is planned at
 * once: every half second in which something moves outside the window costs, and so does every move, so the window only
 * travels when it pays off, and starts before the thing it goes to.
 */
export function follow(o: { seconds: number; /** visible share of the picture's width */ view: number; busy: (from: number, to: number) => number[]; points?: Point[]; /** text the window should not cut through at its start */ lines?: TextLine[]; /** times at which a jump goes unseen (cuts) */ free?: number[] }): { t: number; x: number }[] {
	const n = Math.max(1, Math.ceil(o.seconds / STEP - 1e-6)), lo = o.view / 2, hi = 1 - lo;
	if (hi - lo < 0.02) return [{ t: 0, x: 0.5 }];
	const xs = Array.from({ length: STANDS }, (_, k) => lo + ((hi - lo) * k) / (STANDS - 1)), free = new Set((o.free ?? []).map((t) => Math.round(t / STEP)));
	let best = xs.map((x) => 0.02 * Math.abs(x - 0.5));
	const from: Int16Array[] = [];
	for (let i = 0; i < n; i++) {
		const t = i * STEP, cols = o.busy(t, t + STEP), mean = cols.length ? cols.reduce((a, c) => a + (c + 0.5) / COLS, 0) / cols.length : 0, now = (o.points ?? []).filter((p) => p.at < t + STEP && p.end > t), text = (o.lines ?? []).filter((l) => l.at < t + STEP && l.end > t);
		const back = new Int16Array(STANDS), next = xs.map((x, k) => {
			let cost = Infinity;
			for (let j = 0; j < STANDS; j++) { const c = best[j] + (j === k || !i ? 0 : free.has(i) ? 0.25 : 1.6 + 2 * Math.abs(xs[j] - x)); if (c < cost - 1e-9) { cost = c; back[k] = j; } }
			if (cols.length) cost += cols.reduce((a, c) => a + Math.min(1, Math.max(0, Math.abs((c + 0.5) / COLS - x) - (o.view / 2 - 0.035)) / 0.07), 0) / cols.length + (0.14 * Math.abs(mean - x)) / o.view;
			for (const p of now) { const wide = p.x1 - p.x0 > o.view - 0.03, off = wide ? Math.abs(x - o.view / 2 - (p.x0 - 0.01)) : Math.max(0, x - o.view / 2 + 0.012 - p.x0, p.x1 - (x + o.view / 2 - 0.012)); cost += 5 * Math.min(1, off / 0.06) + (wide ? 0 : 0.2 * Math.abs((p.x0 + p.x1) / 2 - x)); }
			// A window that starts in the middle of the lines cannot be read.
			if (text.length) { const left = x - o.view / 2; cost += (0.55 * text.filter((l) => l.x0 < left - 0.004 && l.x1 > left + 0.03).length) / text.length; }
			return cost + 0.004 * Math.abs(x - 0.5);
		});
		best = next; from.push(back);
	}
	let k = best.indexOf(Math.min(...best));
	const path: number[] = [];
	for (let i = n - 1; i >= 0; i--) { path.push(k); k = from[i][k]; }
	path.reverse();
	return path.flatMap((s, i) => (i && s === path[i - 1] ? [] : [{ t: i * STEP, x: r3(xs[s]) }]));
}

/** The clips whose picture is the video: recordings and stills that cover the frame (or fill it one way), below everything drawn over them. */
const pictures = (p: Project, seq: Sequence): Clip[] => {
	const items = new Map(p.items.map((i) => [i.id, i]));
	return seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => {
		const kind = items.get(c.itemId ?? '')?.kind;
		if (!c.enabled || c.component || c.graphic || !(kind === 'video' || kind === 'image' || kind === 'sequence')) return false;
		const r = pictureIn(p, seq, c, c.start + c.duration / 2);
		return !!r && ((r.x < 2 && r.x + r.w > 98) || (r.y < 2 && r.y + r.h > 98));
	});
};
const fieldsOf = (p: Project, clips: Clip[], know?: ActivityOf) => (from: number, to: number): number[] => {
	const c = clips.find((k) => k.start < to && end(k) > from), path = c && p.items.find((i) => i.id === c.itemId)?.path?.replace(/\\/g, '/'), a = path ? know?.(path) : undefined;
	if (!c || !a?.where) return [];
	const out: number[] = [], s = (t: number) => c.srcIn + (clamp(t, c.start, end(c)) - c.start) * c.speed;
	for (let i = Math.floor(s(from) / a.step); i <= Math.floor((s(to) - 1e-6) / a.step) && i < a.where.length; i++) for (const f of a.where[i] ?? []) out.push(f % COLS);
	return out;
};

/**
 * Scales the pictures of `seq` until they fill its frame and lets the frame follow what happens. Changes `seq` in place.
 * `only`: the clips to do (default: all of them). Returns how often the frame moves.
 */
export function fillFrame(p: Project, seq: Sequence, o: { know?: ActivityOf; points?: Point[]; lines?: TextLine[]; only?: (c: Clip) => boolean } = {}): number {
	const W = seq.width, H = seq.height, clips = pictures(p, seq).filter((c) => !o.only || o.only(c)).sort((a, b) => a.start - b.start), items = new Map(p.items.map((i) => [i.id, i]));
	if (!clips.length) return 0;
	const scaleOf = (c: Clip) => { const it = items.get(c.itemId!)!, iw = it.width || W, ih = it.height || H, fit = Math.min(W / iw, H / ih); return { fill: Math.max(W / (iw * fit), H / (ih * fit)), w: iw * fit }; };
	const main = clips.reduce((a, c) => Math.min(a, W / (scaleOf(c).w * scaleOf(c).fill)), 1), total = Math.max(...clips.map(end));
	const path = follow({ seconds: total, view: main, busy: fieldsOf(p, clips, o.know), points: o.points, lines: o.lines, free: clips.map((c) => c.start) });
	let moves = 0;
	for (const c of clips) {
		const { fill, w } = scaleOf(c), wide = w * fill, half = W / wide / 2, x = (v: number): [number, number] => [Math.round(W / 2 + (0.5 - clamp(v, half, 1 - half)) * wide), Math.round(H / 2)];
		const during = path.filter((s) => s.t > c.start + 0.05 && s.t < end(c) - 0.05), first = path.filter((s) => s.t <= c.start + 0.05).at(-1) ?? path[0];
		const kf: { t: number; v: [number, number]; i: string }[] = [{ t: 0, v: x(first.x), i: 'linear' }];
		for (const s of during) {
			const to = x(s.x), from = kf[kf.length - 1].v;
			if (Math.abs(to[0] - from[0]) < W * 0.03) continue;
			const a = r3(Math.max(kf[kf.length - 1].t + 0.02, s.t - c.start - 0.4)), b = r3(Math.min(c.duration, a + 0.6));
			kf.push({ t: a, v: from, i: 'bezier' }, { t: b, v: to, i: 'bezier' }); moves++;
		}
		let mo = c.effects.find((e) => e.type === 'motion');
		if (!mo) { mo = { id: `${c.id}-motion`, type: 'motion', enabled: true, params: {} } as Clip['effects'][number]; c.effects.unshift(mo); }
		c.fit = 'fit';
		Object.assign(mo.params, { scale: r3(fill * 100), position: kf.length > 1 ? { kf } : kf[0].v, anchor: [W / 2, H / 2] });
	}
	return moves;
}

/** A place on the picture under `t` (in % of the picture) as a place on the stage (before any zoom). */
export function inFrame(p: Project, seq: Sequence, t: number, box: Rect): Rect {
	const f = footageAt(p, seq, t), r = f && pictureIn(p, seq, f.clip, t, false);
	return r ? { x: r.x + (box.x * r.w) / 100, y: r.y + (box.y * r.h) / 100, w: (box.w * r.w) / 100, h: (box.h * r.h) / 100 } : box;
}
/** The view that shows a place in the frame, or null when the frame already is about that close. */
export function closeOn(box: Rect): Rect | null {
	const s = Math.max(box.w, box.h, 46);
	return s > 82 ? null : { x: r3(clamp(box.x + box.w / 2 - s / 2, 0, 100 - s)), y: r3(clamp(box.y + box.h / 2 - s / 2, 0, 100 - s)), w: r3(s), h: r3(s) };
}

/** The part of the recording a window or a game shows in a narrow frame: as narrow as the frame, around what the scene points at (else what the frame shows then). */
export function windowCrop(p: Project, seq: Sequence, scene: { media: string; look?: { at: string }[]; mark?: { at: string }[]; click?: { at: string }[]; answers?: { at: string }[] }, t: number): string | undefined {
	const item = p.items.find((i) => i.id === scene.media), w = Math.min(1, (seq.width / seq.height) / ((item?.width || 16) / (item?.height || 9)));
	if (w > 0.95) return undefined;
	const named = [...(scene.look ?? []), ...(scene.mark ?? []), ...(scene.click ?? []), ...(scene.answers ?? [])].map((x) => parseBox(x.at)).filter((r): r is Rect => !!r), f = footageAt(p, seq, t), r = f && pictureIn(p, seq, f.clip, t, false);
	const mid = named.length ? (Math.min(...named.map((b) => b.x)) + Math.max(...named.map((b) => b.x + b.w))) / 2 : r ? (50 - r.x) / r.w : 0.5;
	return boxPlace({ x: clamp(mid - w / 2, 0, 1 - w), y: 0, w, h: 1 });
}

export interface Reframed { project: Project; id: string; moves: number; zooms: number }
/** A copy of a sequence in another shape: the pictures follow the action, scenes and graphics are laid out for the new frame. The original is not touched. */
export function reshaped(p: Project, fromId: string, size: { width: number; height: number }, name: string, o: { know?: ActivityOf; lines?: TextLine[]; words?: (s: Sequence, items: Project['items']) => SaidWord[] } = {}): Reframed {
	const q = structuredClone(p), old = q.sequences.find((s) => s.id === fromId)!, seq = structuredClone(old);
	let n = q.sequences.length + 1; while (q.sequences.some((s) => s.id === `seq${n}`)) n++;
	const used = new Set(q.sequences.flatMap((s) => allTracks(s).flatMap((t) => t.clips.map((c) => c.id)))); let k = used.size + 1;
	const fresh = () => { while (used.has(`c${k}`)) k++; used.add(`c${k}`); return `c${k}`; };
	Object.assign(seq, { id: `seq${n}`, name, width: size.width, height: size.height });
	for (const c of allTracks(seq).flatMap((t) => t.clips)) { c.id = fresh(); if (c.linkId) c.linkId = `${c.linkId}-${n}`; if (c.groupId) c.groupId = `${c.groupId}-${n}`; }
	q.sequences.push(seq); q.activeSequence = seq.id;
	q.items.push({ id: `si${seq.id}`, name, kind: 'sequence', sequenceId: seq.id, binId: q.items.find((i) => i.sequenceId === fromId)?.binId ?? null, width: size.width, height: size.height, fps: seq.fps, hasVideo: true, hasAudio: false, created: Date.now() } as never);

	// What the old edit pointed at has to stay in view.
	const clips = seq.videoTracks.flatMap((t) => t.clips), was = (t: number, box: Rect): Rect => { const f = footageAt(q, old, t), r = f && pictureIn(q, old, f.clip, t, false); return r ? { x: ((box.x - r.x) / r.w) * 100, y: ((box.y - r.y) / r.h) * 100, w: (box.w / r.w) * 100, h: (box.h / r.h) * 100 } : box; };
	const zoomOf = (c: Clip) => c.effects.find((e) => e.type === 'zoom' && e.enabled), target = (c: Clip): Rect | null => { const to = zoomOf(c)?.params.to; return Array.isArray(to) && to.length === 4 ? { x: Number(to[0]) * 100, y: Number(to[1]) * 100, w: Number(to[2]) * 100, h: Number(to[3]) * 100 } : null; };
	const places = clips.filter((c) => c.enabled).flatMap((c) => {
		const box = c.component && c.component.space === 'stage' && !sourceOf(c) ? c.component.box : target(c);
		return box ? [{ c, box: was(c.start, { x: box.x, y: box.y, w: box.w, h: box.h }) }] : [];
	});
	const moves = fillFrame(q, seq, { know: o.know, lines: o.lines, points: places.map(({ c, box }) => {
		// A zoom was about the middle of what it showed; a mark is about all of what it surrounds.
		const mid = (box.x + box.w / 2) / 100, zoom = !c.component;
		return { at: c.start, end: end(c), x0: clamp(zoom ? mid - 0.06 : box.x / 100, 0, 1), x1: clamp(zoom ? mid + 0.06 : (box.x + box.w) / 100, 0, 1) };
	}) });
	const gone = new Set<string>();
	let zooms = 0;
	for (const { c, box } of places) {
		const at = Math.min(end(c) - 0.05, c.start + Math.min(0.7, c.duration / 2)), z = zoomOf(c), now = inFrame(q, seq, at, box);
		if (z) { const view = closeOn(now); if (view) { z.params.to = [view.x, view.y, view.w, view.h].map((v) => v / 100); zooms++; } else gone.add(c.id); continue; }
		const x0 = clamp(now.x, 0.5, 98), x1 = clamp(now.x + now.w, 2, 99.5), turned = !!c.component!.box.rotation;
		c.component!.box = turned ? { ...c.component!.box, x: r3(now.x), y: r3(now.y), w: r3(now.w), h: r3((c.component!.box.h * old.height * (now.h / box.h)) / seq.height) } : { ...c.component!.box, x: r3(x0), y: r3(now.y), w: r3(Math.max(3, x1 - x0)), h: r3(now.h) };
	}
	for (const t of seq.videoTracks) if (gone.size) t.clips = t.clips.filter((c) => !gone.has(c.id));

	const tall = isTall(seq), short = Math.min(seq.width, seq.height) / Math.min(old.width, old.height);
	for (const c of seq.videoTracks.flatMap((t) => t.clips)) {
		const own = c.component, source = own && sourceOf(c);
		if (source?.scene.type === 'window' || source?.scene.type === 'quiz') {
			source.scene.crop ??= windowCrop(q, seq, source.scene, c.start + 0.1);
		} else if (own?.component === 'Captions') own.box = { ...own.box, ...captionBox(seq, own.box) };
		else if (own && own.space !== 'stage' && !source) own.box = { ...own.box, ...boxIn(seq, own.box) };
		if (c.graphic) for (const l of c.graphic.layers) {
			const X = (v: number) => (v / old.width) * seq.width, Y = (v: number) => (v / old.height) * seq.height;
			if (l.type === 'text') { const longest = Math.max(1, ...l.text.split('\n').map((x) => x.length)) * l.style.size * 0.56 * short; l.style.size = Math.round(l.style.size * short * Math.min(tall ? 1.2 : 1, (seq.width * 0.92) / longest)); l.x = Math.round(X(l.x)); l.y = Math.round(Y(l.y)); if (l.width) l.width = Math.round(Math.min(l.width * short, seq.width * 0.92)); }
			else { const cx = X(l.x + l.w / 2), cy = Y(l.y + l.h / 2), full = l.w >= old.width * 0.98; l.w = full ? seq.width : Math.round(Math.min(l.w * short, seq.width * 0.92)); l.h = l.h >= old.height * 0.98 ? seq.height : Math.round(l.h * short); l.x = Math.round(cx - l.w / 2); l.y = Math.round(cy - l.h / 2); }
		}
	}
	for (const t of seq.captionTracks) { t.style.size = Math.round(t.style.size * short * (tall ? 1.25 : 1)); if (tall && t.style.position === 'bottom') t.style.offset = Math.max(t.style.offset, 22); }
	const r = applySeqOps(q, refreshOps(q, seq, o.words?.(seq, q.items) ?? [], 'all'), 'ai');
	return { project: r.project, id: seq.id, moves, zooms };
}
