/** Waveforms and filmstrips of the project's files, fetched once and shared by everything that shows them. */
import type React from 'react';
import { useEffect, useState } from 'react';

export interface PeakData { rate: number; peaks: number[] }
/** A sheet of `n` pictures spread evenly over a recording, `cols` in a row. */
export interface StripData { url: string | null; n: number; cols?: number }
const cache = new Map<string, Promise<unknown>>();
/** Asked for once. A failed answer is forgotten, so that the next one who asks tries again. */
function once<T>(url: string): Promise<T> {
	let p = cache.get(url) as Promise<T> | undefined;
	if (!p) { p = fetch(url, { headers: { 'X-Studio': '1' } }).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json() as Promise<T>; }); p.catch(() => cache.delete(url)); cache.set(url, p); }
	return p;
}
function useOnce<T>(url: string | null): T | null {
	const [got, setGot] = useState<{ url: string; value: T } | null>(null);
	useEffect(() => { if (!url) return; let here = true; once<T>(url).then((value) => { if (here) setGot({ url, value }); }, () => undefined); return () => { here = false; }; }, [url]);
	return got && got.url === url ? got.value : null;
}
const at = (what: string, dir: string, path: string) => `/api/v2/${what}?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}`;
export const peaksOf = (dir: string, path: string) => once<PeakData>(at('peaks', dir, path));
export const usePeaks = (dir: string | null, path: string | undefined) => useOnce<PeakData>(dir && path ? at('peaks', dir, path) : null);
export const useStrip = (dir: string | null, path: string | undefined) => useOnce<StripData>(dir && path ? at('strip', dir, path) : null);
export const stripUrl = (base: string, s: StripData | null) => (s?.url ? base + s.url.split('/').map(encodeURIComponent).join('/') : null);

/** A box that shows the picture `share` (0 to 1) of the way through a recording, as CSS. */
export function pictureAt(base: string, s: StripData | null, share: number): React.CSSProperties | null {
	const url = stripUrl(base, s);
	if (!s || !url) return null;
	const cols = s.cols ?? s.n, rows = Math.ceil(s.n / cols), n = Math.min(s.n - 1, Math.max(0, Math.floor(share * s.n))), part = (i: number, of: number) => (of > 1 ? (i / (of - 1)) * 100 : 0);
	return { backgroundImage: `url("${url}")`, backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${part(n % cols, cols)}% ${part(Math.floor(n / cols), rows)}%` };
}

const images = new Map<string, { img: HTMLImageElement; ready: boolean; tell: Set<() => void> }>();
/** The sheet as a picture to paint from, as soon as it is there. */
export function spriteOf(base: string, s: StripData | null): HTMLImageElement | null {
	const url = stripUrl(base, s), [, again] = useState(0);
	useEffect(() => {
		if (!url) return;
		let e = images.get(url);
		if (!e) { const made = { img: new Image(), ready: false, tell: new Set<() => void>() }; e = made; images.set(url, made); made.img.onload = () => { made.ready = true; for (const f of made.tell) f(); }; made.img.onerror = () => images.delete(url); made.img.src = url; if (images.size > 60) images.delete(images.keys().next().value!); }
		if (e.ready) { again((n) => n + 1); return; }
		const tell = () => again((n) => n + 1);
		e.tell.add(tell);
		return () => { e.tell.delete(tell); };
	}, [url]);
	const e = url ? images.get(url) : undefined;
	return e?.ready ? e.img : null;
}
