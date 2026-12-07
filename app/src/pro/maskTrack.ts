/**
 * Browser-side Mask Path motion tracker (Premiere's Track Selected Mask Forward / Backward).
 * Seeks an offscreen <video> through the clip's source range, downscales frames to a compact luma buffer,
 * and tracks the mask rectangle via coarse-to-fine Sum of Absolute Differences (SAD) template matching.
 */
import type { Clip, Item, Keyframe } from '@cls/engine/src/seq/schema';

export interface MaskTrackOptions {
	videoUrl: string;
	clip: Clip;
	item: Item;
	fps: number;
	startLt: number;
	startRect: [number, number, number, number];
	direction: 1 | -1;
	maxFrames?: number;
	existingKeyframes?: Keyframe[];
	signal?: AbortSignal;
	onProgress?: (pct: number, lt: number) => void;
}

const TW = 240;
const TH = 135;

/** Seek an HTMLVideoElement to `sec` and wait until the decoded frame is ready. */
function seekVideo(v: HTMLVideoElement, sec: number): Promise<void> {
	return new Promise((resolve, reject) => {
		const target = Math.max(0, Math.min(Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.01) : sec, sec));
		if (Math.abs(v.currentTime - target) < 0.002 && v.readyState >= 2) {
			resolve();
			return;
		}
		let done = false;
		const finish = (err?: Error) => {
			if (done) return;
			done = true;
			v.removeEventListener('seeked', onSeeked);
			v.removeEventListener('error', onErr);
			clearTimeout(timer);
			if (err) reject(err); else resolve();
		};
		const onSeeked = () => finish();
		const onErr = () => finish(new Error('video seek failed'));
		const timer = setTimeout(() => finish(), 1500);
		v.addEventListener('seeked', onSeeked, { once: true });
		v.addEventListener('error', onErr, { once: true });
		v.currentTime = target;
	});
}

function lumaOf(ctx: CanvasRenderingContext2D, v: HTMLVideoElement): Uint8Array {
	ctx.drawImage(v, 0, 0, TW, TH);
	const data = ctx.getImageData(0, 0, TW, TH).data;
	const out = new Uint8Array(TW * TH);
	for (let i = 0, p = 0; i < out.length; i++, p += 4) {
		out[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
	}
	return out;
}

function samplePatch(luma: Uint8Array, cx: number, cy: number, pw: number, ph: number): Float32Array {
	const patch = new Float32Array(pw * ph);
	const x0 = Math.round(cx - pw / 2);
	const y0 = Math.round(cy - ph / 2);
	for (let y = 0; y < ph; y++) {
		const sy = Math.min(TH - 1, Math.max(0, y0 + y));
		for (let x = 0; x < pw; x++) {
			const sx = Math.min(TW - 1, Math.max(0, x0 + x));
			patch[y * pw + x] = luma[sy * TW + sx];
		}
	}
	return patch;
}

function sadAt(luma: Uint8Array, patch: Float32Array, cx: number, cy: number, pw: number, ph: number): number {
	const x0 = Math.round(cx - pw / 2);
	const y0 = Math.round(cy - ph / 2);
	let sum = 0;
	for (let y = 0; y < ph; y += 2) {
		const sy = Math.min(TH - 1, Math.max(0, y0 + y));
		const row = sy * TW;
		const prow = y * pw;
		for (let x = 0; x < pw; x += 2) {
			const sx = Math.min(TW - 1, Math.max(0, x0 + x));
			sum += Math.abs(luma[row + sx] - patch[prow + x]);
		}
	}
	return sum;
}

/** Track a mask rectangle forward or backward through a video clip, returning merged keyframes. */
export async function trackMaskPath(opts: MaskTrackOptions): Promise<Keyframe[]> {
	const { videoUrl, clip, fps, startLt, startRect, direction, maxFrames, existingKeyframes = [], signal, onProgress } = opts;
	const video = document.createElement('video');
	video.muted = true;
	video.playsInline = true;
	video.crossOrigin = 'anonymous';
	video.preload = 'auto';
	video.src = videoUrl;

	await new Promise<void>((resolve, reject) => {
		const onLoad = () => resolve();
		const onErr = () => reject(new Error('Could not load clip media for tracking'));
		video.addEventListener('loadeddata', onLoad, { once: true });
		video.addEventListener('error', onErr, { once: true });
	});

	const canvas = document.createElement('canvas');
	canvas.width = TW;
	canvas.height = TH;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('2D canvas unavailable');

	const stepSec = 1 / Math.max(1, fps);
	const srcAt = (lt: number) => {
		const effLt = clip.reverse ? Math.max(0, clip.duration - lt) : lt;
		return Math.max(0, clip.srcIn + effLt * clip.speed);
	};

	const clampLt = Math.max(0, Math.min(clip.duration, startLt));
	await seekVideo(video, srcAt(clampLt));
	const baseLuma = lumaOf(ctx, video);

	let [rx, ry, rw, rh] = startRect;
	let cx = (rx + rw / 2) * TW;
	let cy = (ry + rh / 2) * TH;
	const pw = Math.min(48, Math.max(10, Math.round(rw * TW)));
	const ph = Math.min(48, Math.max(10, Math.round(rh * TH)));
	const patch = samplePatch(baseLuma, cx, cy, pw, ph);

	const tracked: Keyframe[] = [{ t: Math.round(clampLt * fps) / fps, v: [round4(rx), round4(ry), round4(rw), round4(rh)], i: 'linear' }];
	const endLt = direction > 0 ? clip.duration : 0;
	const totalSteps = Math.min(maxFrames ?? 240, Math.max(1, Math.floor(Math.abs(endLt - clampLt) * fps)));
	// Stride by 2 frames on longer clips to keep tracking responsive while maintaining smooth linear interpolation.
	const stride = maxFrames === 1 ? 1 : totalSteps > 45 ? 2 : 1;

	try {
		for (let s = stride; s <= totalSteps; s += stride) {
			if (signal?.aborted) break;
			const lt = Math.max(0, Math.min(clip.duration, clampLt + direction * s * stepSec));
			await seekVideo(video, srcAt(lt));
			const luma = lumaOf(ctx, video);

			let bestX = cx;
			let bestY = cy;
			let bestScore = Infinity;
			const radius = 14;
			// Coarse search (step 2 px)
			for (let dy = -radius; dy <= radius; dy += 2) {
				for (let dx = -radius; dx <= radius; dx += 2) {
					const nx = cx + dx;
					const ny = cy + dy;
					if (nx < 2 || nx > TW - 2 || ny < 2 || ny > TH - 2) continue;
					const sc = sadAt(luma, patch, nx, ny, pw, ph);
					if (sc < bestScore) { bestScore = sc; bestX = nx; bestY = ny; }
				}
			}
			// Fine refinement (step 1 px around coarse winner)
			const refX = bestX;
			const refY = bestY;
			for (let dy = -2; dy <= 2; dy++) {
				for (let dx = -2; dx <= 2; dx++) {
					const nx = refX + dx;
					const ny = refY + dy;
					if (nx < 2 || nx > TW - 2 || ny < 2 || ny > TH - 2) continue;
					const sc = sadAt(luma, patch, nx, ny, pw, ph);
					if (sc < bestScore) { bestScore = sc; bestX = nx; bestY = ny; }
				}
			}

			cx = bestX;
			cy = bestY;
			rx = cx / TW - rw / 2;
			ry = cy / TH - rh / 2;
			// Gentle template adaptation so gradual illumination changes do not lose lock.
			const curPatch = samplePatch(luma, cx, cy, pw, ph);
			for (let i = 0; i < patch.length; i++) patch[i] = patch[i] * 0.85 + curPatch[i] * 0.15;

			tracked.push({ t: Math.round(lt * fps) / fps, v: [round4(rx), round4(ry), round4(rw), round4(rh)], i: 'linear' });
			onProgress?.(Math.min(100, Math.round((s / totalSteps) * 100)), lt);
		}
	} finally {
		video.src = '';
	}

	// Merge with existing keyframes outside the newly tracked span.
	const minT = Math.min(...tracked.map((k) => k.t)) - 0.5 / fps;
	const maxT = Math.max(...tracked.map((k) => k.t)) + 0.5 / fps;
	const kept = existingKeyframes.filter((k) => k.t < minT || k.t > maxT);
	return [...kept, ...tracked].sort((a, b) => a.t - b.t);
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
