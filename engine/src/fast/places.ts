/**
 * The places in the picture that show a recording, and how each gets there. Best is under the page: the page leaves a hole and
 * the graphics card lays the decoded picture beneath (capture.ts), without a copy. That is only the same thing if nothing between the
 * recording and the frame changes it (a filter, a mask, a turn in space…), nothing lies below it, and nothing above it mixes
 * with it. This is looked up anew for every frame. Otherwise the picture is drawn into the page, pixel by pixel.
 */
import type { FootageReader } from '../footage';
import type { Under } from './capture';
import { Recording } from './frames';

/** One picture of a recording. It is our own copy (of the handle, not of the pixels) and has to be closed. */
interface Shot { seconds: number; picture: VideoFrame; pixels: Promise<ImageData> | null }
interface Place {
	url: string; recording: Recording;
	wanted: number; step: number; even: boolean; // where in the recording, how far from the last frame's, and whether that was as far as the time before
	now: Shot | null; coming: Shot[]; fetching: Promise<void> | null;
	inPage: boolean; // drawn into the page, not laid under it
	drawn: number; size: { w: number; h: number }; // the picture that is on the canvas, and how large it is fetched
	spare: ArrayBuffer[]; over: boolean;
}
const places = new Map<HTMLCanvasElement, Place>();
const pending = new Set<Promise<void>>();
let wrong: Error | null = null;

/** Recordings whose place has gone, still open: the next clip is often cut from the same file and goes on right behind. */
const idle: Recording[] = [];
/** Recordings that wait at the first picture of a clip that is about to come. Finding a place in a file takes longer than thirty frames. */
const scouts: { seconds: number; recording: Recording }[] = [];
export function scout(url: string, seconds: number) {
	const recording = new Recording(url);
	recording.at(seconds).catch(() => {}); // (if it cannot be read, that is said when it is needed)
	scouts.push({ seconds, recording });
	while (scouts.length > 2) scouts.shift()!.recording.close();
}
const open = (url: string, seconds: number): Place => {
	const s = scouts.findIndex((x) => x.recording.url === url && Math.abs(x.seconds - seconds) < 0.05), i = s >= 0 ? -1 : idle.findIndex((r) => r.url === url);
	const recording = s >= 0 ? scouts.splice(s, 1)[0].recording : i >= 0 ? idle.splice(i, 1)[0] : new Recording(url);
	return { url, recording, wanted: -1, step: 0, even: false, now: null, coming: [], fetching: null, inPage: false, drawn: -1, size: { w: 0, h: 0 }, spare: [], over: false };
};
const drop = (s: Shot | null | undefined) => { s?.pixels?.catch(() => {}); s?.picture.close(); };
const leave = (p: Place) => { p.over = true; drop(p.now); p.now = null; for (const s of p.coming.splice(0)) drop(s); idle.push(p.recording); while (idle.length > 2) idle.shift()!.close(); };
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

async function find(place: Place, seconds: number): Promise<void> {
	if (place.fetching) await place.fetching;
	while (place.coming.length && !same(place.coming[0].seconds, seconds)) drop(place.coming.shift());
	const shot = place.coming.shift() ?? { seconds, picture: (await place.recording.at(seconds)).clone(), pixels: null };
	if (place.over) { drop(shot); return; }
	drop(place.now); place.now = shot;
}

export const reader: FootageReader = {
	show(canvas, src, seconds) {
		let place = places.get(canvas);
		if (!place || place.url !== src) { if (place) leave(place); place = open(src, seconds); places.set(canvas, place); }
		if (place.wanted === seconds) return;
		const step = place.wanted < 0 ? 0 : seconds - place.wanted;
		place.even = step > 0 && step < 0.5 && same(step, place.step); place.step = step; place.wanted = seconds;
		const job = find(place, seconds).catch((e) => { wrong ??= e instanceof Error ? e : new Error(String(e)); });
		pending.add(job); void job.finally(() => pending.delete(job));
	},
	gone(canvas) { const place = places.get(canvas); if (place) { places.delete(canvas); leave(place); } },
};

/** Waits until every wanted picture is decoded. */
export async function decoded() { while (pending.size) await Promise.all(pending); if (wrong) throw wrong; }

const clear = (c: string) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
/** Whether an element before the recording could show below it. (Definitions of filters and empty frames cannot.) */
function shows(e: Element): boolean {
	if (e instanceof SVGSVGElement && e.width.baseVal.value === 0) return false;
	const s = getComputedStyle(e);
	if (s.display === 'none' || s.visibility === 'hidden') return false;
	return e.childElementCount > 0 || !!e.textContent || !clear(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none' || !(e instanceof HTMLDivElement);
}

/** Whether nothing but this recording can be seen inside an element. */
function alone(e: Element, canvas: Element): boolean {
	for (const c of Array.from(e.children)) if (c.contains(canvas) ? c !== canvas && !alone(c, canvas) : shows(c)) return false;
	return true;
}

/** Where the recording of this canvas lies, if it may lie under the page. `root` is the black ground of the whole video. */
function under(canvas: HTMLCanvasElement, place: Place, stage: HTMLElement, root: Element): Under | null {
	const p = place.now!.picture, o = stage.getBoundingClientRect(), r = canvas.getBoundingClientRect(), own = getComputedStyle(canvas);
	if (own.objectPosition !== '50% 50%' || own.objectFit === 'none' || own.objectFit === 'scale-down') return null;
	const turn = place.recording.rotation, side = turn % 180 !== 0, w = side ? p.displayHeight : p.displayWidth, h = side ? p.displayWidth : p.displayHeight;
	const at = { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
	if (own.objectFit !== 'fill') { const k = (own.objectFit === 'cover' ? Math.max : Math.min)(at.w / w, at.h / h); at.x += (at.w - w * k) / 2; at.y += (at.h - h * k) / 2; at.w = w * k; at.h = h * k; }
	const inside = { x0: at.x, y0: at.y, x1: at.x + at.w, y1: at.y + at.h };
	const cut = (b: DOMRect) => { inside.x0 = Math.max(inside.x0, b.left - o.left); inside.y0 = Math.max(inside.y0, b.top - o.top); inside.x1 = Math.min(inside.x1, b.right - o.left); inside.y1 = Math.min(inside.y1, b.bottom - o.top); };
	let blur = 0;
	for (let e: HTMLElement = canvas; e !== stage; e = e.parentElement!) {
		const s = e === canvas ? own : getComputedStyle(e);
		if (s.opacity !== '1' || s.clipPath !== 'none' || s.maskImage !== 'none' || s.perspective !== 'none' || s.rotate !== 'none') return null;
		if (s.transform !== 'none') { const m = /^matrix\(([^,]+), 0, 0, ([^,]+), /.exec(s.transform); if (!m || Number(m[1]) <= 0 || Number(m[2]) <= 0) return null; }
		if (e !== root && (!clear(s.backgroundColor) || s.backgroundImage !== 'none')) return null;
		if (e === canvas || s.overflowX !== 'visible') {
			if (s.borderTopLeftRadius !== '0px' || s.borderBottomRightRadius !== '0px') return null;
			cut(e === canvas ? r : e.getBoundingClientRect());
		}
		if (s.filter !== 'none') {
			// The blur of a moving camera can be done below the page as well, if the recording is all there is inside it, and all of it.
			const m = /^blur\(([\d.]+)px\)$/.exec(s.filter), whole = inside.x0 <= Math.max(at.x, -24) && inside.y0 <= Math.max(at.y, -24) && inside.x1 >= Math.min(at.x + at.w, o.width + 24) && inside.y1 >= Math.min(at.y + at.h, o.height + 24);
			if (!m || blur || Number(m[1]) > 8 || e === canvas || !whole || !alone(e, canvas)) return null;
			blur = (Number(m[1]) * e.getBoundingClientRect().width) / (e.offsetWidth || 1);
			Object.assign(inside, { x0: 0, y0: 0, x1: o.width, y1: o.height }); // (what is cut from here on is cut from the blurred picture)
		}
		for (let before = e.previousElementSibling; before; before = before.previousElementSibling) if (shows(before)) return null;
	}
	return { picture: p, at, inside, turn, blur };
}

/**
 * How large a picture is worth fetching for a place: a recording in 4K that is shown in a small window is made smaller on the
 * graphics card first. That is a tenth of the work, and it is needed anyway: a canvas is shown without averaging, and fine
 * text falls apart when it is much smaller than it is. A little more than what is shown, for places that grow.
 */
function sizeFor(canvas: HTMLCanvasElement, w: number, h: number, side: boolean): { w: number; h: number } {
	const r = canvas.getBoundingClientRect(), rw = side ? r.height : r.width, rh = side ? r.width : r.height, times = rw > 0 && rh > 0 ? Math.min(w / rw, h / rh) : 1;
	if (times < 1.5) return { w, h };
	const k = Math.min(1, (Math.ceil((w / times) * 1.2 / 32) * 32) / w);
	return { w: Math.round(w * k), h: Math.max(1, Math.round(h * k)) };
}

async function draw(canvas: HTMLCanvasElement, place: Place) {
	const shot = place.now!, p = shot.picture, turn = place.recording.rotation, side = turn % 180 !== 0;
	const need = sizeFor(canvas, p.displayWidth, p.displayHeight, side);
	// When it has outgrown what is fetched (the camera flies into it), the next pictures have room to grow into, so that this does not happen for each frame.
	const more = place.size.w && need.w > place.size.w ? Math.min(p.displayWidth / need.w, 1.6) : 1, want = need.w > place.size.w || need.w < place.size.w * 0.45 ? { w: Math.round(need.w * more), h: Math.round(need.h * more) } : place.size;
	if (place.drawn === p.timestamp && place.size.w >= need.w) return;
	place.size = want;
	let data = await (shot.pixels ?? pixels(place, p)); shot.pixels = null;
	if (data.width < need.w * 0.8) data = await pixels(place, p);
	place.drawn = p.timestamp;
	const W = side ? data.height : data.width, H = side ? data.width : data.height;
	if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
	// In main memory from the start: a canvas on the graphics card would be fetched back for every frame (see capture.ts).
	const x = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
	if (!turn) x.putImageData(data, 0, 0);
	else { const flat = await createImageBitmap(data); x.setTransform(1, 0, 0, 1, W / 2, H / 2); x.rotate((turn * Math.PI) / 180); x.drawImage(flat, -data.width / 2, -data.height / 2); x.setTransform(1, 0, 0, 1, 0, 0); flat.close(); }
	if (place.spare.length < 4) place.spare.push(data.data.buffer as ArrayBuffer);
}

// Fetching a picture from the graphics card stops whoever asks for a hundredth of a second. So helpers ask, not the page.
const helperSource = `let c, x; onmessage = async (m) => {
	const { id, picture, buffer, w, h } = m.data; let p = picture;
	try {
		// (Also when the picture is stored in another shape than it is shown in.)
		if (picture.displayWidth !== w || picture.displayHeight !== h || picture.visibleRect.width !== w || picture.visibleRect.height !== h) {
			c ??= new OffscreenCanvas(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
			x ??= c.getContext('2d', { alpha: false }); x.imageSmoothingQuality = 'high'; x.drawImage(picture, 0, 0, w, h); p = new VideoFrame(c, { timestamp: 0 });
		}
		await p.copyTo(new Uint8Array(buffer), { format: 'RGBA', colorSpace: 'srgb' }); postMessage({ id, buffer }, [buffer]);
	} catch (e) { postMessage({ id, error: String(e && e.message || e) }); } finally { if (p !== picture) p.close(); picture.close(); }
}`;
const helpers: Worker[] = [], asked = new Map<number, (m: { buffer?: ArrayBuffer; error?: string }) => void>();
let questions = 0;
function fetchPixels(picture: VideoFrame, buffer: ArrayBuffer, w: number, h: number): Promise<ArrayBuffer> {
	const id = ++questions, i = id % 2;
	if (!helpers[i]) { helpers[i] = new Worker(URL.createObjectURL(new Blob([helperSource], { type: 'text/javascript' }))); helpers[i].onmessage = (m: MessageEvent<{ id: number; buffer?: ArrayBuffer; error?: string }>) => { asked.get(m.data.id)?.(m.data); asked.delete(m.data.id); }; }
	return new Promise((done, fail) => { asked.set(id, (m) => (m.buffer ? done(m.buffer) : fail(new Error(m.error)))); helpers[i].postMessage({ id, picture, buffer, w, h }, [picture as unknown as Transferable, buffer]); });
}
async function pixels(place: Place, p: VideoFrame): Promise<ImageData> {
	const w = Math.min(place.size.w || p.displayWidth, p.displayWidth), h = Math.min(place.size.h || p.displayHeight, p.displayHeight), bytes = w * h * 4, i = place.spare.findIndex((s) => s.byteLength === bytes);
	return new ImageData(new Uint8ClampedArray(await fetchPixels(p.clone(), i >= 0 ? place.spare.splice(i, 1)[0] : new ArrayBuffer(bytes), w, h)), w, h);
}

/** Pictures that are drawn into the page take longer to fetch than a frame takes to make. So the next ones are fetched meanwhile, as long as the recording is read at an even pace. */
const AHEAD = 3;
export function prepare() {
	for (const place of places.values()) {
		if (!place.inPage || !place.even || place.fetching || place.coming.length >= AHEAD) continue;
		const fill = async () => {
			while (place.coming.length < AHEAD && place.inPage && place.even && !place.over) {
				const seconds = (place.coming.at(-1)?.seconds ?? place.wanted) + place.step, picture = (await place.recording.at(seconds)).clone();
				place.coming.push({ seconds, picture, pixels: pixels(place, picture) });
				if (place.over) for (const s of place.coming.splice(0)) drop(s);
			}
		};
		// (What goes wrong here goes wrong again when the picture is really needed, and is reported then.)
		place.fetching = fill().catch(() => {}).finally(() => { place.fetching = null; });
	}
}

/** Puts every recording where it belongs in this frame. Gives back the one that goes under the page, if there is one. */
export async function settle(stage: HTMLElement, root: HTMLElement): Promise<Under | null> {
	let below: Under | null = null;
	const jobs: Promise<void>[] = [], mixes = places.size > 0 && !!stage.querySelector('[style*="mix-blend-mode"],[style*="backdrop-filter"]');
	for (const [canvas, place] of places) {
		if (!place.now) continue;
		const lies: Under | null = mixes || below ? null : under(canvas, place, stage, root);
		place.inPage = !lies;
		if (lies) below = lies; else jobs.push(draw(canvas, place));
		const how = lies ? 'hidden' : '';
		if (canvas.style.visibility !== how) canvas.style.visibility = how;
	}
	const ground = below ? 'transparent' : 'rgb(0, 0, 0)';
	if (root.style.backgroundColor !== ground) root.style.backgroundColor = ground;
	await Promise.all(jobs);
	return below;
}
