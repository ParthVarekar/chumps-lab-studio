// How files are sent to the player, the exporter and the page (engine/scripts/lib/files.ts), and that only pages of this PC get them.
//   node ../node_modules/tsx/dist/cli.mjs test/files.test.mts   (from app/)
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fromHere, partOf, sendFile } from '@cls/engine/scripts/lib/files';
import { startMediaServer } from '@cls/engine/scripts/lib/media-server';
import coreMod from '../electron/core.cjs';

const base = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache'); mkdirSync(base, { recursive: true });
const root = mkdtempSync(path.join(base, 'files-test-')), dir = path.join(root, 'a project'), media = path.join(dir, 'media');
let checks = 0;
const same = (got: unknown, want: unknown, what: string) => { assert.deepEqual(got, want, what); checks++; };
type Answer = { status: number; headers: http.IncomingHttpHeaders; body: Buffer; ms: number };
const ask = (url: string, headers: Record<string, string> = {}, method = 'GET', raw?: string) => new Promise<Answer>((ok, no) => {
	const u = new URL(url), t = performance.now(), q = http.request({ host: u.hostname, port: u.port, path: raw ?? u.pathname + u.search, method, headers }, (r) => { const ms = performance.now() - t, all: Buffer[] = []; r.on('data', (d) => all.push(d)); r.on('end', () => ok({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(all), ms })); r.on('error', no); });
	q.on('error', no); q.end();
});

try {
	// ---- which part is asked for
	same([undefined, 'bytes=0-99', 'bytes=950-', 'bytes=-10', 'bytes=0-5000', 'bytes=1000-', 'bytes=5-2', 'bytes=-', 'bytes=0-1,5-6', 'pages=1-2'].map((h) => partOf(h, 1000)),
		[null, { start: 0, end: 99 }, { start: 950, end: 999 }, { start: 990, end: 999 }, { start: 0, end: 999 }, 'outside', null, null, null, null], 'ranges');
	same([partOf('bytes=0-10', 0), partOf('bytes=-5000', 1000)], [null, { start: 0, end: 999 }], 'an empty file, and more than there is');

	// ---- a project on the exporter's server
	mkdirSync(media, { recursive: true });
	const bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251)); writeFileSync(path.join(media, 'Übung 1 #2.mp4'), bytes); writeFileSync(path.join(dir, 'empty.txt'), ''); writeFileSync(path.join(root, 'secret.txt'), 'not yours');
	const s = await startMediaServer(dir), clip = `${s.url}media/${encodeURIComponent('Übung 1 #2.mp4')}`;
	const all = await ask(`${clip}?v=3`); same([all.status, all.headers['content-type'], all.headers['content-length'], all.headers['accept-ranges'], all.body.equals(bytes)], [200, 'video/mp4', '5000', 'bytes', true], 'the whole file, with a name that is hard to spell');
	const part = await ask(clip, { Range: 'bytes=1000-1999' }); same([part.status, part.headers['content-range'], part.body.equals(bytes.subarray(1000, 2000))], [206, 'bytes 1000-1999/5000', true], 'a part');
	same([(await ask(clip, { Range: 'bytes=9000-' })).status, (await ask(clip, { Range: 'bytes=9000-' })).headers['content-range']], [416, 'bytes */5000'], 'behind the end');
	const head = await ask(clip, {}, 'HEAD'); same([head.status, head.headers['content-length'], head.body.length], [200, '5000', 0], 'only asking about it');
	same((await ask(clip, {}, 'POST')).status, 405, 'nothing can be sent to it');
	same([(await ask(`${s.url}empty.txt`)).status, (await ask(`${s.url}empty.txt`, { Range: 'bytes=0-' })).status], [200, 200], 'an empty file');

	// ---- the mark: the same as long as the file is the same, and strong, or the browser would not keep parts of a video
	const mark = all.headers.etag!; assert.match(mark, /^"/); same([(await ask(clip)).headers.etag, all.headers['last-modified']], [mark, undefined], 'the mark stays; no date, because a browser would guess from it how long the file stays the same');
	same([(await ask(clip, { 'If-None-Match': mark })).status, (await ask(clip, { Range: 'bytes=0-9', 'If-Range': '"older"' })).status, (await ask(clip, { Range: 'bytes=0-9', 'If-Range': mark })).status], [304, 200, 206], 'asking again');
	writeFileSync(path.join(media, 'Übung 1 #2.mp4'), Buffer.concat([bytes, bytes])); assert.notEqual((await ask(clip)).headers.etag, mark, 'another file has another mark'); checks++;

	// ---- nothing outside the project
	for (const raw of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', `/${encodeURIComponent(path.join(root, 'secret.txt'))}`, '/media', '/', '/media/%00', '/nothing.mp4']) same((await ask(s.url, {}, 'GET', raw)).status, 404, raw);
	same((await ask(s.url, {}, 'GET', '/%E0%A4%A')).status, 400, 'an address that can not be read');
	try { symlinkSync(path.join(root, 'secret.txt'), path.join(dir, 'link.txt')); same((await ask(`${s.url}link.txt`)).status, 404, 'a link to somewhere else'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e; } // (Windows lets only administrators make links)

	// ---- only pages of this PC
	const from = (headers: Record<string, string>) => ask(clip, headers).then((r) => r.status);
	same(await Promise.all([from({}), from({ Origin: 'http://localhost:4173' }), from({ Referer: 'http://127.0.0.1:3000/index.html' }), from({ 'Sec-Fetch-Site': 'same-site', Referer: 'http://localhost:4173/' })]), [200, 200, 200, 200], 'our own pages and programs');
	same(await Promise.all([from({ Origin: 'https://evil.example' }), from({ Origin: 'null' }), from({ Referer: 'https://evil.example/x' }), from({ 'Sec-Fetch-Site': 'cross-site' }), from({ Host: 'evil.example' }), from({ Origin: 'http://localhost.evil.example' })]), [403, 403, 403, 403, 403, 403], 'everybody else');
	const cors = await ask(clip, { Origin: 'http://localhost:4173' }); same([cors.headers['access-control-allow-origin'], cors.headers.vary], ['http://localhost:4173', 'Origin'], 'a page may read what it asked for');
	assert.equal(fromHere({ headers: {} } as http.IncomingMessage), false); checks++;

	// ---- a recording of 40 gigabytes answers at once (it is empty inside, so it takes no room)
	const big = path.join(media, 'long.mp4');
	try { const f = openSync(big, 'w'); closeSync(f); const { spawnSync } = await import('node:child_process'); if (spawnSync('fsutil', ['sparse', 'setflag', big], { windowsHide: true }).status === 0) { const g = openSync(big, 'r+'); ftruncateSync(g, 40 * 2 ** 30); closeSync(g); const r = await ask(`${s.url}media/long.mp4`, { Range: `bytes=${39 * 2 ** 30}-${39 * 2 ** 30 + 99}` }); same([r.status, r.body.length], [206, 100], '40 GB'); assert.ok(r.ms < 1000, `${Math.round(r.ms)} ms`); checks++; } } finally { rmSync(big, { force: true }); }

	// ---- somebody who leaves in the middle: the server stays, and the file can be deleted
	writeFileSync(path.join(media, 'tail.mp4'), Buffer.alloc(30e6, 7));
	await new Promise<void>((done) => { const q = http.get(`${s.url}media/tail.mp4`, (r) => r.once('data', () => { q.destroy(); done(); })); q.on('error', () => undefined); });
	await new Promise((r) => setTimeout(r, 200)); rmSync(path.join(media, 'tail.mp4')); same((await ask(clip)).status, 200, 'still there');
	const t = Date.now(), open = http.request({ host: '127.0.0.1', port: new URL(s.url).port, path: '/', agent: new http.Agent({ keepAlive: true }) }); open.on('error', () => undefined); open.end(); await new Promise((r) => setTimeout(r, 100));
	await s.close(); assert.ok(Date.now() - t < 2000, 'closing does not wait for a connection that is left open'); checks++;

	// ---- the editor's own: many projects, one after the other
	const core = (coreMod as unknown as typeof import('../electron/core.cjs')).createCore({ onLog: () => undefined, sendFile, fromHere }), urls: string[] = [];
	for (let i = 0; i < 9; i++) { const d = path.join(root, `p${i}`); mkdirSync(d); writeFileSync(path.join(d, 'x.txt'), String(i)); urls.push(await core.serveProject(d)); if (i >= 5) same(await core.serveProject(path.join(root, 'p0')), urls[0], 'the one that is used stays open'); }
	same([(await ask(`${urls[0]}x.txt`)).body.toString(), (await ask(`${urls[8]}x.txt`)).body.toString()], ['0', '8'], 'the first, still used, and the last');
	await assert.rejects(ask(`${urls[1]}x.txt`), 'one that nobody used is closed'); checks++;
	const again = await core.serveProject(path.join(root, 'p1')); same((await ask(`${again}x.txt`)).body.toString(), '1', 'and opens again');
	same(readFileSync(path.join(root, 'secret.txt'), 'utf8'), 'not yours', 'untouched');
	console.log(`Sending files: ${checks} checks passed`);
} finally { rmSync(root, { recursive: true, force: true }); }
process.exit(0);
