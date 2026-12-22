// Shared helpers for the film's capture scripts: the Studio API, a headless Chrome page at 4K pixel density,
// and a recorder that steps the app frame by frame (so recordings are smooth and sharp).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

export const PORT = Number(process.env.CLS_WEB_PORT || 4173);
export const BASE = `http://127.0.0.1:${PORT}`;
export const PROJECTS = 'D:/ChumpsLabStudio/projects';
export const UI = 'D:/ChumpsLabStudio/promo/ui';
export const VIEW = { width: 1600, height: 900, deviceScaleFactor: 2.4 };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
	const r = await fetch(BASE + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
	const d = (await r.json()) as any;
	if (!r.ok || d.error) throw new Error(`${path}: ${d.error ?? r.status}`);
	return d as T;
}
export const ops = (dir: string, list: unknown[], note: string, author = 'ai') => api('/api/v2/ops', { dir, ops: list, note, author });

let browser: Browser | undefined;
export async function open(dir: string, view = VIEW): Promise<Page> {
	browser ??= await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 240000, args: ['--force-color-profile=srgb', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${view.width},${view.height}`] });
	// A clean profile per shot: the editor remembers its layout, and one shot must not change the next.
	const page = await (await browser.createBrowserContext()).newPage();
	await page.setViewport(view);
	await page.goto(`${BASE}/index.html?project=${encodeURIComponent(dir)}`, { waitUntil: 'load' });
	await page.waitForSelector('.pro-app', { timeout: 25000 });
	// Stepping frame by frame makes the monitor think it is waiting for media; normal playback has no such badge.
	await page.addStyleTag({ content: '.mon-buffering{display:none!important}' });
	await sleep(1800);
	return page;
}
export const close = async () => { await browser?.close(); browser = undefined; };

export const workspace = async (page: Page, name: string) => {
	await page.evaluate((n) => { (Array.from(document.querySelectorAll('.hd-wtab')) as HTMLElement[]).find((t) => t.innerText.trim() === n)?.click(); }, name);
	await sleep(700);
};
export const seek = (page: Page, t: number) => page.evaluate((x) => { (window as any).__ed.getState().seek(x); }, t);

export interface Box { x: number; y: number; w: number; h: number }
/** Box of an element as fractions of the window; `text` narrows a selector to the element that contains it. */
export const box = (page: Page, sel: string, text?: string): Promise<Box | null> =>
	page.evaluate((s, tx) => {
		const all = Array.from(document.querySelectorAll(s)) as HTMLElement[];
		const el = tx ? all.filter((e) => e.innerText?.includes(tx)).sort((a, b) => a.innerText.length - b.innerText.length)[0] : all[0];
		if (!el) return null;
		const r = el.getBoundingClientRect();
		return { x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight };
	}, sel, text);
export const px = (b: Box, fx = 0.5, fy = 0.5): [number, number] => [(b.x + b.w * fx) * VIEW.width, (b.y + b.h * fy) * VIEW.height];
export async function click(page: Page, sel: string, text?: string) {
	const b = await box(page, sel, text);
	if (!b) throw new Error(`nothing to click: ${sel} ${text ?? ''}`);
	await page.mouse.click(...px(b));
	return b;
}

const REG = `${UI}/regions.json`;
export const saveRegions = (name: string, regions: Record<string, Box | null>) => {
	const all = existsSync(REG) ? JSON.parse(readFileSync(REG, 'utf8')) : {};
	all[name] = Object.fromEntries(Object.entries(regions).filter(([, v]) => v).map(([k, v]) => [k, Object.fromEntries(Object.entries(v!).map(([a, n]) => [a, Math.round((n as number) * 1e4) / 1e4]))]));
	writeFileSync(REG, JSON.stringify(all, null, 1));
};
export async function still(page: Page, name: string, regions: Record<string, Box | null> = {}) {
	mkdirSync(UI, { recursive: true });
	await page.screenshot({ path: `${UI}/${name}.png` as `${string}.png`, optimizeForSpeed: true });
	saveRegions(name, regions);
	console.log(`still ${name}`);
}

/** Step the app `frames` times and photograph every step: 30 fps, no dropped frames, full pixel density. */
export async function record(page: Page, name: string, frames: number, step: (i: number) => Promise<unknown>, o: { clip?: Box; settle?: number } = {}) {
	const dir = `${UI}/_${name}`;
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const clip = o.clip ? { x: Math.round(o.clip.x * VIEW.width), y: Math.round(o.clip.y * VIEW.height), width: Math.round(o.clip.w * VIEW.width), height: Math.round(o.clip.h * VIEW.height) } : undefined;
	for (let i = 0; i < frames; i++) {
		await step(i);
		if (o.settle) await sleep(o.settle);
		await page.screenshot({ path: `${dir}/${String(i).padStart(5, '0')}.jpg` as `${string}.jpg`, type: 'jpeg', quality: 94, optimizeForSpeed: true, clip });
	}
	const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', `${dir}/%05d.jpg`, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-crf', '13', '-preset', 'veryfast', '-g', '15', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', `${UI}/${name}.mp4`], { encoding: 'utf8' });
	if (r.status !== 0) throw new Error(r.stderr);
	rmSync(dir, { recursive: true, force: true });
	console.log(`recorded ${name}: ${frames} frames`);
}
