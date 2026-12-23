/**
 * Frame shapes. Default sizes and places are written for a landscape frame; here they are fitted to a square or vertical one.
 * Also: where the picture of a clip lies in the frame, so a box drawn on the frame can be found again on the recording.
 */
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { cameraViewAt } from '@cls/engine/src/seq/render';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';

export interface Rect { x: number; y: number; w: number; h: number }
type Frame = { width: number; height: number };
const r2 = (n: number) => Math.round(n * 100) / 100, clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
export const isTall = (f: Frame) => f.height / f.width > 1.2;
/** Landscape frames near 16:9 use the defaults as they are written. */
const written = (f: Frame) => f.width / f.height > 1.6;

/**
 * A default size (in % of a 1920×1080 frame) for this frame, in % of it. A graphic keeps its size against the short side, so
 * type is as large in a vertical video as in a landscape one (a third larger even: those are watched on a phone), and gets
 * no wider or taller than the frame leaves room for.
 */
export function sizeIn<T extends { w: number; h: number }>(f: Frame, size: T): T {
	if (written(f) || (size.w >= 99 && size.h >= 99)) return size;
	const short = (Math.min(f.width, f.height) / 1080) * (isTall(f) && size.h < 45 ? 1.35 : 1), w = (size.w / 100) * 1920 * short, h = (size.h / 100) * 1080 * short;
	// A picture (about as wide as high) keeps its shape when it has to shrink; a line of type or a card only gets narrower.
	const picture = w / h > 0.8 && w / h < 1.25, k = picture ? Math.min(1, (f.width * 0.62) / w, (f.height * 0.5) / h) : 1;
	return { ...size, w: r2(Math.min(92, (w * k * 100) / f.width)), h: r2(Math.min(88, (h * k * 100) / f.height)) };
}
/** A default box for this frame: around the same spot, clear of the edges and, in vertical video, of what apps lay over the bottom. */
export function boxIn<T extends Rect>(f: Frame, box: T): T {
	const s = sizeIn(f, box);
	if (s === box) return box;
	const top = isTall(f) ? 9 : 4, bottom = isTall(f) ? 20 : 4;
	return { ...s, x: r2(clamp(box.x + box.w / 2 - s.w / 2, 4, 96 - s.w)), y: r2(clamp(box.y + box.h / 2 - s.h / 2, top, 100 - bottom - s.h)) };
}
/** Where a picture that is shown for a word goes: large, in the middle (above the captions in vertical video). `shape`: its width over its height. */
export function pictureBox(f: Frame, shape = 1, tallest = 0.58): Rect {
	const tall = isTall(f), w = Math.min(f.width * (shape > 1.2 ? (tall ? 0.86 : 0.46) : 0.62), f.height * (tall ? 0.38 : tallest) * shape), h = w / shape;
	return { x: 50 - (w / f.width) * 50, y: (tall ? 31 : 47) - (h / f.height) * 50, w: (w / f.width) * 100, h: (h / f.height) * 100 };
}
/** Where captions stand: low in a landscape frame; in a vertical one above the title and buttons that Shorts, Reels and TikTok draw. */
export const captionBox = (f: Frame, box: Rect): Rect => (written(f) ? box : isTall(f) ? { x: 5, y: 52, w: 90, h: 22 } : { x: 5, y: 66, w: 90, h: 28 });

/** Where the whole picture of a clip lies at time `t`, in % of the frame: its fit, its own position and scale, then the camera. Without the camera: on the stage, where marks and zooms are placed. */
export function pictureIn(p: Project, seq: Sequence, clip: Clip, t: number, camera = true): Rect | null {
	const item = p.items.find((i) => i.id === clip.itemId), W = seq.width, H = seq.height;
	if (!item) return null;
	const iw = item.width || W, ih = item.height || H, k = clip.fit === 'none' ? 1 : clip.fit === 'fill' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
	const cw = clip.fit === 'stretch' ? W : iw * k, ch = clip.fit === 'stretch' ? H : ih * k, lt = t - clip.start, mo = clip.effects.find((e) => e.type === 'motion' && e.enabled);
	const at = (key: string) => valueAt(mo?.params[key], lt, [W / 2, H / 2]) as number[], [px, py] = at('position'), [ax, ay] = at('anchor'), s = (valueAt(mo?.params.scale, lt, 100) as number) / 100;
	const x = ((W - cw) / 2 - ax) * s + px, y = ((H - ch) / 2 - ay) * s + py, v = !camera ? { x: 0, y: 0, w: 100, h: 100 } : cameraViewAt(seq, new Map(p.items.map((i) => [i.id, i])), t);
	const z = Math.max(1, Math.min(100 / v.w, 100 / v.h)), half = 50 / z, cx = clamp(v.x + v.w / 2, half, 100 - half), cy = clamp(v.y + v.h / 2, half, 100 - half);
	return { x: 50 + ((x / W) * 100 - cx) * z, y: 50 + ((y / H) * 100 - cy) * z, w: ((cw * s) / W) * 100 * z, h: ((ch * s) / H) * 100 * z };
}
/** A box on the frame (in %), as fractions of the clip's picture. */
export function onPicture(p: Project, seq: Sequence, clip: Clip, t: number, box: Rect): Rect {
	const r = pictureIn(p, seq, clip, t);
	return r ? { x: (box.x - r.x) / r.w, y: (box.y - r.y) / r.h, w: box.w / r.w, h: box.h / r.h } : { x: box.x / 100, y: box.y / 100, w: box.w / 100, h: box.h / 100 };
}
/** The part of the picture that can be seen, as fractions of it, when that is clearly less than all of it. */
export function seenOf(p: Project, seq: Sequence, clip: Clip, t: number): Rect | null {
	const v = onPicture(p, seq, clip, t, { x: 0, y: 0, w: 100, h: 100 }), x = clamp(v.x, 0, 1), y = clamp(v.y, 0, 1), w = clamp(v.x + v.w, 0, 1) - x, h = clamp(v.y + v.h, 0, 1) - y;
	return w > 0.05 && h > 0.05 && w * h < 0.9 ? { x: +x.toFixed(4), y: +y.toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) } : null;
}
