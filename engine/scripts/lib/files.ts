/**
 * Sends files over HTTP to the player, the exporter and the editor's window: whole, or the part that was asked for, which
 * jumping around in a video needs. The answer comes at once. Whether a file changed is told by its size and time and not by
 * its content: reading a recording of many gigabytes first would keep the player waiting just as long.
 */
import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';

const TYPES: Record<string, string> = {
	mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo',
	wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
	png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
	woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
	html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', wasm: 'application/wasm',
	txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', srt: 'text/plain; charset=utf-8', vtt: 'text/vtt; charset=utf-8',
};

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
/** Whether a request comes from a page (or a program) of this PC. The ports are easy to guess, and another website must not
 *  be able to look for somebody's recordings here. */
export function fromHere(req: IncomingMessage): boolean {
	if (!LOCAL.test(String(req.headers.host ?? '').replace(/:\d+$/, ''))) return false;
	const page = req.headers.origin ?? req.headers.referer;
	if (!page) return req.headers['sec-fetch-site'] !== 'cross-site';
	try { return LOCAL.test(new URL(page).hostname); } catch { return false; }
}

/** The bytes a Range header asks for. Null: send everything. 'outside': there are no such bytes. */
export function partOf(header: string | undefined, size: number): { start: number; end: number } | null | 'outside' {
	const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? ''); // (several parts at once are answered with everything, which is allowed)
	if (!m || (!m[1] && !m[2]) || !size || (m[1] && m[2] && Number(m[2]) < Number(m[1]))) return null;
	const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
	return start >= size ? 'outside' : { start, end: m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1 };
}

/** Answers a request with the file its address names, looked up inside `root`. `cache` gives the Cache-Control of a path. */
export async function sendFile(req: IncomingMessage, res: ServerResponse, root: string, cache?: (rel: string) => string): Promise<void> {
	const no = (status: number, headers: Record<string, string> = {}) => { res.writeHead(status, headers).end(); };
	if (req.method !== 'GET' && req.method !== 'HEAD') return no(405, { Allow: 'GET, HEAD' });
	let rel: string;
	try { rel = decodeURIComponent((req.url ?? '/').split(/[?#]/, 1)[0]).replace(/^\/+/, ''); } catch { return no(400); }
	const base = path.resolve(root), file = path.resolve(base, rel);
	if (!file.startsWith(base + path.sep)) return no(404);
	const s = await lstat(file, { bigint: true }).catch(() => null);
	if (!s?.isFile()) return no(404); // (a folder, a link to somewhere else, or nothing)
	const size = Number(s.size), etag = `"${s.size.toString(36)}-${s.mtimeNs.toString(36)}"`, how = cache?.(rel.replaceAll('\\', '/'));
	const headers: Record<string, string | number> = { 'Content-Type': TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', ETag: etag, 'X-Content-Type-Options': 'nosniff', ...(how ? { 'Cache-Control': how } : {}) };
	const range = req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === etag) ? partOf(req.headers.range, size) : null;
	if (!req.headers.range && req.headers['if-none-match']?.split(',').some((t) => t.trim() === etag)) { res.writeHead(304, headers).end(); return; }
	if (range === 'outside') return no(416, { 'Content-Range': `bytes */${size}` });
	const from = range?.start ?? 0, to = range?.end ?? size - 1;
	res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': size ? to - from + 1 : 0, ...(range ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
	if (req.method === 'HEAD' || !size) { res.end(); return; }
	// (A player gives up a request as soon as it jumps somewhere else; then the file is closed as well.)
	await new Promise<void>((done) => pipeline(createReadStream(file, { start: from, end: to, highWaterMark: 512 * 1024 }), res, () => done()));
}
