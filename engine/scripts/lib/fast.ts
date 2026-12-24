/**
 * The fast way to make the pictures of a sequence (src/fast/): the render browser draws each frame on the graphics card and
 * hands over the finished pixels, where the way through Remotion takes and compresses a screenshot of every frame. Five to
 * seven times as fast, the same components, the same picture. Where it cannot be used (an old browser, a graphics card that
 * gives up), the caller goes the other way (pipeline2.ts).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { pipeline, type Readable, type Writable } from 'node:stream';
import { getTmpDir } from '../../../app/shared/app-paths';
import type { FilmWish } from '../../src/fast/film';
import { fromHere, sendFile } from './files';

const ENGINE = resolve(import.meta.dirname ?? '.', '..', '..');
export const fastPageIn = (bundle: string) => join(bundle, 'fast', 'page.js');

/** Builds the page of the fast way into a render bundle. The finished program has it built in; there is no builder there. */
export async function buildFastPage(bundle: string, engine = ENGINE) {
	const out = fastPageIn(bundle), part = `${out}.${process.pid}.part`;
	mkdirSync(dirname(out), { recursive: true });
	const { build } = await import('esbuild');
	await build({ entryPoints: [join(engine, 'src', 'fast', 'page.tsx')], outfile: part, bundle: true, minify: true, format: 'iife', platform: 'browser', target: 'chrome150', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error' });
	renameSync(part, out);
}

// ------------------------------------------------------------------ the browser
/** Chrome's own remote control, through a pipe: no port that another program could find. */
class Remote {
	private next = 1;
	private open = new Map<number, { done: (v: Record<string, unknown>) => void; fail: (e: Error) => void }>();
	private rest = '';
	private listeners: ((method: string, params: Record<string, unknown>) => void)[] = [];
	private over: Error | null = null;
	constructor(private write: Writable, read: Readable) {
		read.setEncoding('utf8');
		read.on('data', (d: string) => {
			const parts = (this.rest + d).split('\0'); this.rest = parts.pop()!;
			for (const p of parts) {
				const m = JSON.parse(p) as { id?: number; result?: Record<string, unknown>; error?: { message: string }; method?: string; params?: Record<string, unknown> };
				if (m.id) { const o = this.open.get(m.id); this.open.delete(m.id); if (m.error) o?.fail(new Error(m.error.message)); else o?.done(m.result ?? {}); } else if (m.method) for (const l of this.listeners) l(m.method, m.params ?? {});
			}
		});
		write.on('error', () => this.end(new Error('the render browser closed')));
	}
	on(l: (method: string, params: Record<string, unknown>) => void) { this.listeners.push(l); }
	send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
		if (this.over) return Promise.reject(this.over);
		const id = this.next++;
		return new Promise((done, fail) => { this.open.set(id, { done: done as never, fail }); this.write.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0'); });
	}
	end(e: Error) { if (this.over) return; this.over = e; for (const o of this.open.values()) o.fail(e); this.open.clear(); }
}

export interface FastOptions {
	/** The render bundle (pipeline.ts, getBundle), with the page of the fast way in it. */
	bundle: string;
	browser: string;
	projectDir: string;
	props: Record<string, unknown>;
	width: number; height: number; fps: number; frames: number;
	outWidth: number; outHeight: number;
	software?: boolean;
	/** Which graphics card a laptop with two should use: the strong one, unless that has failed. (CLS_FAST_GPU=weak, for tests.) */
	gpu?: 'strong' | 'weak';
	/** Leave the encoding to ffmpeg. */
	noFilm?: boolean;
	codec?: 'h264' | 'hevc';
	/** The frame it will begin with. */
	start?: number;
}
export interface FastSession {
	/** Bytes of one row. The width of the picture is the same or up to three less. */
	stride: number;
	/** Makes the frames [from, to) and gives them to `take` in order, as NV12. The page waits while `take` is busy. */
	render(from: number, to: number, take: (parts: Buffer[], index: number) => Promise<void> | void): Promise<Record<string, number>>;
	/** Whether the browser can encode on the graphics card, with the right colours. */
	canFilm: boolean;
	/** Makes the frames [from, to) into an MP4 without sound. Twice as fast again, because no picture has to leave the graphics card. */
	film(from: number, to: number, wish: FilmWish, file: string, count: (frames: number) => void): Promise<Record<string, number>>;
	close(): Promise<void>;
}

const PAGE = '<!doctype html><html><head><meta charset="utf-8"><script>window.remotion_staticBase="/public";window.process={env:{NODE_ENV:"production"}}</script></head><body><script src="/page.js"></script></body></html>';

export async function openFast(o: FastOptions): Promise<FastSession> {
	const secret = randomBytes(12).toString('hex'), profile = mkdtempSync(join(getTmpDir(), 'cls-fast-'));
	let child: ChildProcess | null = null, take: ((parts: Buffer[], index: number) => Promise<void> | void) | null = null, want = 0, broken: Error | null = null, filmFile = '', count: (n: number) => void = () => {}, sign = Date.now();
	const early = new Map<number, () => void>();

	const server = http.createServer((req, res) => {
		if (!fromHere(req)) { res.writeHead(403).end(); return; }
		const url = new URL(req.url ?? '/', 'http://x'), at = (prefix: string, root: string) => { req.url = req.url!.slice(prefix.length); void sendFile(req, res, root).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); };
		if (req.method === 'POST' && url.pathname === `/${secret}`) {
			sign = Date.now();
			if (url.searchParams.has('film')) { pipeline(req, createWriteStream(filmFile), (e) => { broken ??= e ?? null; res.writeHead(e ? 500 : 204).end(); }); return; }
			const parts: Buffer[] = [], index = Number(url.searchParams.get('i'));
			req.on('data', (d: Buffer) => parts.push(d));
			req.on('end', () => void (async () => {
				if (index !== want) await new Promise<void>((go) => early.set(index, go)); // (several come at once; the encoder needs them in order)
				try { await take?.(parts, index); } catch (e) { broken ??= e instanceof Error ? e : new Error(String(e)); }
				want = index + 1; early.get(want)?.(); early.delete(want);
				res.writeHead(broken ? 500 : 204).end();
			})());
			return;
		}
		if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE); return; }
		if (url.pathname === '/page.js') return at('', join(o.bundle, 'fast'));
		if (url.pathname.startsWith('/public/')) return at('/public', join(o.bundle, 'public'));
		if (url.pathname.startsWith('/media/')) return at('/media', o.projectDir);
		res.writeHead(404).end();
	});
	let remote: Remote | null = null, gone: Promise<void> | null = null;
	const close = async () => {
		const r = remote, late = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());
		if (r && gone) { r.send('Browser.close').catch(() => {}); await Promise.race([gone, late(1500)]); r.end(new Error('closed')); }
		if (child && child.exitCode === null) { child.kill(); if (gone) await Promise.race([gone, late(1500)]); }
		server.close(); server.closeAllConnections();
		// Its folder can stay locked for a moment. Nobody has to wait for that; what is left is cleared at the next start (housekeeping.ts).
		void (async () => { for (let i = 0; i < 15; i++) try { rmSync(profile, { recursive: true, force: true }); return; } catch { await late(300); } })();
	};
	try {
		await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
		const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		child = spawn(o.browser, [
			'--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
			'--no-proxy-server', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb', '--force-device-scale-factor=1', '--font-render-hinting=none', '--disable-lcd-text', '--ignore-gpu-blocklist', '--enable-gpu-rasterization',
			'--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-ipc-flooding-protection',
			// We give the beat for each frame ourselves: a browser left alone makes 60 pictures a second at most.
			'--enable-begin-frame-control', '--run-all-compositor-stages-before-draw',
			...(o.software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-gl=angle', '--use-angle=d3d11', ...((o.gpu ?? process.env.CLS_FAST_GPU) === 'weak' ? [] : ['--force_high_performance_gpu'])]),
			'about:blank',
		], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
		const r = remote = new Remote(child.stdio[3] as Writable, child.stdio[4] as Readable);
		gone = new Promise<void>((done) => { child!.once('exit', () => done()); child!.once('error', () => done()); });
		child.once('error', (e) => r.end(e)); child.once('exit', (code) => r.end(new Error(`the render browser ended (${code})`)));
		// (As large as the video: shadows and the like are given in shares of the window's height.)
		const { targetId } = await r.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', width: o.width, height: o.height, enableBeginFrameControl: true });
		const { sessionId } = await r.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
		const page = <T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) => r.send<T>(method, params, sessionId);
		// The beat runs only while the page waits for one.
		let beating = false, beats = false;
		const beat = async () => { if (beats) return; beats = true; try { while (beating) await page('HeadlessExperimental.beginFrame'); } catch (e) { if (beating) r.end(e as Error); } finally { beats = false; if (beating) void beat(); } };
		let loaded!: () => void; const load = new Promise<void>((done) => { loaded = done; });
		r.on((method, params) => {
			if (method === 'Runtime.bindingCalled') sign = Date.now();
			if (method === 'Runtime.bindingCalled' && params.name === 'clsBeat') { beating = params.payload === '1'; if (beating) void beat(); }
			else if (method === 'Runtime.bindingCalled' && params.name === 'clsDone') count(Number(params.payload));
			else if (method === 'Page.loadEventFired') loaded();
			else if (method === 'Inspector.targetCrashed') r.end(new Error('the page of the render browser crashed'));
		});
		await Promise.all([page('Page.enable'), page('Runtime.enable'), page('Runtime.addBinding', { name: 'clsBeat' }), page('Runtime.addBinding', { name: 'clsDone' })]);
		await page('Page.navigate', { url: `${base}/` });
		await load;
		/** Asks the page for something. A page that gives no sign of life for a minute never will. */
		const call = async <T>(what: string, arg: unknown): Promise<T> => {
			sign = Date.now();
			const watch = setInterval(() => { if (Date.now() - sign > 60_000) r.end(new Error('the render browser stands still')); }, 2000);
			try { return await ask<T>(what, arg); } finally { clearInterval(watch); }
		};
		const ask = async <T>(what: string, arg: unknown): Promise<T> => {
			const a = await page<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>('Runtime.evaluate', { expression: `clsFast.${what}(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true });
			if (a.exceptionDetails) throw new Error((a.exceptionDetails.exception?.description ?? a.exceptionDetails.text).split('\n')[0].replace(/^Error: /, ''));
			return a.result.value;
		};
		const { stride, film } = await call<{ stride: number; film: boolean }>('open', { props: { ...o.props, assetBase: `${base}/media/`, noAudio: true }, width: o.width, height: o.height, fps: o.fps, frames: o.frames, outWidth: o.outWidth, outHeight: o.outHeight, noFilm: o.noFilm, codec: o.codec, start: o.start });
		return {
			stride, close, canFilm: film,
			async film(from, to, wish, file, tell) {
				filmFile = file; count = tell; broken = null;
				try { return await call<Record<string, number>>('render', { from, to, send: `${base}/${secret}`, film: wish }); } catch (e) { throw broken ?? e; } finally { count = () => {}; }
			},
			async render(from, to, to2) {
				take = to2; want = 0; early.clear(); broken = null;
				try { return await call<Record<string, number>>('render', { from, to, send: `${base}/${secret}` }); } catch (e) { throw broken ?? e; } finally { take = null; }
			},
		};
	} catch (e) { await close(); throw e; }
}
export const hasFastPage = (bundle: string) => existsSync(fastPageIn(bundle));
