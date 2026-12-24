/**
 * The page of the fast export: the same SequenceVideo as in the editor and in the export by screenshots, mounted by hand, with
 * recordings decoded in the page (frames.ts, places.ts) and finished pictures taken from the graphics card (capture.ts). Node opens it in
 * the render browser, calls `clsFast.open` once and `clsFast.render` for each stretch, and gets the pictures by HTTP
 * (engine/scripts/lib/fast.ts).
 */
import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Internals } from 'remotion';
import { assetUrl } from '../context';
import { FootageReaderContext } from '../footage';
import { SequenceVideo, transitionWindows, type SequenceVideoProps } from '../seq/render';
import { openCapture, type Capture, type PaintCanvas, type Under } from './capture';
import { type Codec, filmConfig, openFilm, tryFilm, type FilmWish } from './film';
import { decoded, prepare, reader, scout, settle } from './places';

interface Open { props: SequenceVideoProps; width: number; height: number; fps: number; frames: number; outWidth: number; outHeight: number; noFilm?: boolean; codec?: Codec; /** The frame it will begin with, so that nothing has to be looked up for another one first. */ start?: number }
interface Render { from: number; to: number; send: string; /** Encode here and send a finished piece of film. Otherwise the pictures are sent, for ffmpeg. */ film?: FilmWish }
const scope = window as unknown as { remotion_renderReady: boolean; remotion_delayRenderTimeouts: Record<string, { label: string | null }>; remotion_delayRenderHandles: number[]; remotion_puppeteerTimeout: number; remotion_attempt: number; remotion_cancelledError?: string };

// ------------------------------------------------------------------ the tree
/** (Remotion's own type for this one is stricter than what it needs.) */
const Root = Internals.RemotionRootContexts as unknown as React.FC<Record<string, unknown> & { children: React.ReactNode }>;
let setFrame: (f: number) => void = () => {}, firstFrame = 0;
const Clock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const [frame, set] = useState(firstFrame);
	setFrame = set;
	return <Root {...{ _experimentalKeepAudioContextAlive: false, audioEnabled: false, videoEnabled: true, logLevel: 'error', numberOfAudioTags: 0, audioLatencyHint: 'interactive', previewSampleRate: 48000, frameState: { SequenceVideo: frame } }}>{children}</Root>;
};

let opened: { o: Open; stage: HTMLDivElement; capture: Capture; problem: () => Error | null } | null = null;

/** Asks Node for the browser's next beat, on which it lays out and paints the page. (A beat that runs all the time would keep Node busy with nothing else.) */
const beat = (on: '0' | '1') => (window as unknown as { clsBeat?: (on: string) => void }).clsBeat?.(on);
const wait = () => new Promise<void>((done) => setTimeout(done, 0));
/** Everything on the page is there: recordings drawn, images decoded, fonts loaded, and nothing in the tree asks for more time. */
async function ready(what: string) {
	const since = performance.now();
	for (;;) {
		await decoded();
		const bad = opened?.problem() ?? (scope.remotion_cancelledError ? new Error(scope.remotion_cancelledError.split('\n')[0]) : null);
		if (bad) throw bad;
		if (scope.remotion_renderReady !== false) return;
		if (performance.now() - since > 40_000) throw new Error(`${what}: still waiting for ${Object.values(scope.remotion_delayRenderTimeouts).map((d) => d.label).join(', ') || 'something'}`);
		await wait();
	}
}

/** Does something in the browser's own paint step: earlier the last changes are not on the page yet, later it may show the next ones. */
const painted = <T,>(capture: Capture, take: () => T) => new Promise<{ got: T }>((done, fail) => {
	const canvas = capture.canvas as PaintCanvas;
	canvas.addEventListener('paint', () => { beat('0'); try { done({ got: take() }); } catch (e) { fail(e); } }, { once: true });
	canvas.requestPaint(); beat('1');
});

/**
 * Draws two known colours, one in the page and one below it, and looks at what comes back. A graphics card that gets this
 * wrong must not make videos. The same for its encoder; without that, ffmpeg encodes.
 */
async function trial(o: Open, capture: Capture): Promise<boolean> {
	const w = o.outWidth, h = o.outHeight, stage = document.createElement('div'), left = document.createElement('div');
	stage.setAttribute('drawable', ''); Object.assign(stage.style, { position: 'absolute', left: '0', top: '0', width: `${w}px`, height: `${h}px` });
	Object.assign(left.style, { position: 'absolute', left: '0', top: '0', width: '50%', height: '100%', background: 'rgb(200, 40, 90)' });
	stage.appendChild(left); capture.canvas.appendChild(stage);
	const paint = new Uint8Array(64 * 64 * 4); for (let i = 0; i < paint.length; i += 4) paint.set([60, 170, 220, 255], i);
	const picture = new VideoFrame(paint, { format: 'RGBX', codedWidth: 64, codedHeight: 64, timestamp: 0 }), under: Under = { picture, at: { x: 0, y: 0, w, h }, inside: { x0: 0, y0: 0, x1: w, y1: h }, turn: 0, blur: 0 };
	try {
		const yuv = (r: number, g: number, bl: number) => { const y = (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255; return [16 + 219 * y, 128 + (224 * (bl / 255 - y)) / 1.8556, 128 + (224 * (r / 255 - y)) / 1.5748]; };
		const wanted = [{ x: w >> 2, y: h >> 1, yuv: yuv(200, 40, 90) }, { x: w - (w >> 2), y: h >> 1, yuv: yuv(60, 170, 220) }];
		const b = await (await painted(capture, () => capture.take(stage, under))).got;
		for (const { x, y, yuv: c } of wanted) { const u = h * capture.stride + (y >> 1) * capture.stride + (x >> 1) * 2, is = [b[y * capture.stride + x], b[u], b[u + 1]]; if (is.some((v, i) => Math.abs(v - c[i]) > 3)) throw new Error(`this graphics card draws wrong colours (${is} instead of ${c.map(Math.round)})`); }
		let n = 0;
		return !o.noFilm && await tryFilm(filmConfig(w, h, o.fps, o.codec), capture, async () => (await painted(capture, () => capture.shoot(stage, under, Math.round((n++ * 1e6) / o.fps), Math.round(1e6 / o.fps)))).got, wanted);
	} finally { picture.close(); stage.remove(); }
}

async function open(o: Open) {
	firstFrame = o.start ?? 0;
	Object.assign(scope, { remotion_renderReady: true, remotion_delayRenderTimeouts: {}, remotion_delayRenderHandles: [], remotion_puppeteerTimeout: 30_000, remotion_attempt: 0 });
	const capture = openCapture(o.outWidth, o.outHeight), stage = document.createElement('div');
	stage.setAttribute('drawable', '');
	Object.assign(stage.style, { position: 'absolute', left: '0', top: '0', width: `${o.outWidth}px`, height: `${o.outHeight}px`, overflow: 'hidden' });
	const inner = document.createElement('div');
	Object.assign(inner.style, { position: 'absolute', left: '0', top: '0', width: `${o.width}px`, height: `${o.height}px`, display: 'flex', flexDirection: 'column', transformOrigin: '0 0', transform: o.outWidth === o.width ? '' : `scale(${o.outWidth / o.width}, ${o.outHeight / o.height})` });
	inner.className = 'remotion-canvas';
	document.body.style.margin = '0'; document.body.style.background = '#000'; document.body.appendChild(capture.canvas);
	const film = await trial(o, capture);
	stage.appendChild(inner); capture.canvas.appendChild(stage);
	Internals.CSSUtils.injectCSS(Internals.CSSUtils.makeDefaultPreviewCSS('.remotion-canvas', 'black'));
	// Chrome 158 draws a canvas inside a canvas at the wrong place when its box does not begin at 0/0, unless it has a transform of its own.
	Internals.CSSUtils.injectCSS('.remotion-canvas canvas { transform: translate(0px, 0px); }');
	let problem: Error | null = null;
	const root = createRoot(inner, { onUncaughtError: (e) => { problem ??= e instanceof Error ? e : new Error(String(e)); } });
	const meta = { durationInFrames: o.frames, fps: o.fps, width: o.width, height: o.height };
	const manager = {
		compositions: [{ id: 'SequenceVideo', component: SequenceVideo, order: null, defaultProps: {}, folderName: null, parentFolderName: null, schema: null, calculateMetadata: null, ...meta }],
		canvasContent: { type: 'composition', compositionId: 'SequenceVideo' }, currentAssetMetadata: null, folders: [],
		currentCompositionMetadata: { props: o.props, ...meta, defaultCodec: null, defaultOutName: null, defaultVideoImageFormat: null, defaultPixelFormat: null, defaultProResProfile: null, defaultSampleRate: null },
	};
	opened = { o, stage, capture, problem: () => problem };
	flushSync(() => root.render(
		<Internals.RemotionEnvironmentContext.Provider value={{ isStudio: false, isRendering: true, isPlayer: false, isReadOnlyStudio: false, isClientSideRendering: false }}>
			<Internals.CompositionManager.Provider value={manager as never}>
				<Clock>
					<Internals.CanUseRemotionHooks.Provider value>
						<FootageReaderContext.Provider value={reader}><SequenceVideo {...o.props} /></FootageReaderContext.Provider>
					</Internals.CanUseRemotionHooks.Provider>
				</Clock>
			</Internals.CompositionManager.Provider>
		</Internals.RemotionEnvironmentContext.Provider>,
	));
	await ready('opening');
	return { stride: capture.stride, film };
}

/** Where in which file the clips begin, by frame. Clips that go on where the one before them ended need no scout. */
function beginnings({ props, fps }: Open): { frame: number; url: string; seconds: number }[] {
	const seq = props.project.sequences.find((s) => s.id === props.sequenceId), items = new Map(props.project.items.map((i) => [i.id, i])), out: { frame: number; url: string; seconds: number }[] = [];
	for (const track of seq?.videoTracks ?? []) if (!track.hidden) for (const c of track.clips) {
		const item = c.itemId ? items.get(c.itemId) : undefined, w = transitionWindows(track, c);
		if (!c.enabled || item?.kind !== 'video' || !item.path || c.reverse || c.effects.some((e) => e.type === 'time_remapping' && e.enabled)) continue;
		const at = Math.max(0, c.srcIn - w.pre * c.speed);
		if (w.prev && w.prev.itemId === c.itemId && Math.abs(w.prev.srcIn + w.prev.duration * w.prev.speed - at) < 0.3) continue;
		out.push({ frame: Math.round((c.start - w.pre) * fps), url: assetUrl(props.assetBase, item.path), seconds: Math.round(at * fps) / fps });
	}
	return out.sort((a, b) => a.frame - b.frame);
}

const told = (window as unknown as { clsDone?: (n: string) => void });
async function render(r: Render) {
	const { o, stage, capture } = opened!, root = stage.firstElementChild!.firstElementChild as HTMLElement;
	const spent = { react: 0, ready: 0, paint: 0, take: 0, send: 0, under: 0, frames: 0 };
	const film = r.film ? await openFilm(filmConfig(o.outWidth, o.outHeight, o.fps, o.codec), r.film) : null;
	const coming = beginnings(o).filter((b) => b.frame > r.from && b.frame < r.to + 45), sending = new Set<Promise<void>>();
	let lost: Error | null = null;
	const send = async (what: string, body: Blob) => { const answer = await fetch(`${r.send}?${what}`, { method: 'POST', body }); if (!answer.ok) throw new Error(`what was sent did not arrive (${answer.status})`); };
	try {
		for (let f = r.from; f < r.to; f++) {
			const t0 = performance.now(), i = f - r.from;
			while (coming.length && coming[0].frame <= f + 45) { const c = coming.shift()!; scout(c.url, c.seconds); }
			flushSync(() => setFrame(f));
			const t1 = performance.now();
			await ready(`frame ${f}`);
			const under = await settle(stage, root); if (under) spent.under++;
			const t2 = performance.now();
			if (film) {
				const { got } = await painted(capture, () => capture.shoot(stage, under, Math.round((i * 1e6) / o.fps), Math.round(1e6 / o.fps)));
				prepare();
				const t3 = performance.now(); spent.paint += t3 - t2;
				await film.add(got);
				spent.take += performance.now() - t3;
				if (i % 15 === 14) told.clsDone?.(String(i + 1));
			} else {
				const { got } = await painted(capture, () => ({ bytes: capture.take(stage, under) }));
				prepare();
				const t3 = performance.now(); spent.paint += t3 - t2;
				const job = got.bytes.then(async (body) => { const t4 = performance.now(); spent.take += t4 - t3; await send(`i=${i}`, new Blob([body])); spent.send += performance.now() - t4; }).catch((e) => { lost ??= e as Error; });
				sending.add(job); void job.finally(() => sending.delete(job));
				while (sending.size >= 8) await Promise.race(sending);
				if (lost) throw lost;
			}
			spent.react += t1 - t0; spent.ready += t2 - t1; spent.frames++;
		}
		await Promise.all(sending);
		if (lost) throw lost;
		if (film) { const t = performance.now(); await send('film', new Blob([await film.finish()])); spent.send += performance.now() - t; }
	} catch (e) { film?.stop(); throw e; }
	return spent;
}

(window as unknown as { clsFast: unknown }).clsFast = { open, render };
