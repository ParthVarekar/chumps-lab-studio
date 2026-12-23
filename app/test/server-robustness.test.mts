// The local server survives malformed requests and answers them in plain words (T-0070, server/http-guard.ts).
// Starts a real server on a free port with a throwaway studio root, then: a bad Origin, a bad %-escape, bad JSON,
// invalid ops, form uploads, unreadable uploads, raw garbage on the socket, and 200 random malformed requests.
// Run from app/:  node ../node_modules/tsx/dist/cli.mjs test/server-robustness.test.mts
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import net, { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { errorBody, issuePath, originHost, safeDecode } from '../server/http-guard';

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
const testRoot = path.join(studio, 'cache', 'robustness-test');
mkdirSync(testRoot, { recursive: true });
const root = mkdtempSync(path.join(testRoot, 'run-'));
mkdirSync(path.join(root, 'projects'));
const app = path.resolve(import.meta.dirname, '..');
let checks = 0;

// ---- pure helpers
assert.equal(issuePath(['ops', 2, 'at']), 'ops[2].at');
assert.equal(issuePath([]), '');
assert.equal(safeDecode('%E0%A4%A'), null);
assert.equal(safeDecode('a%20b'), 'a b');
assert.equal(originHost('garbage'), null);
assert.equal(originHost('http://localhost:4173'), 'localhost:4173');
const zodLike = Object.assign(new Error('raw'), { name: 'ZodError', issues: [{ path: ['ops', 0, 'at'], message: 'Invalid input: expected number, received string' }] });
assert.equal(errorBody(zodLike).error, 'Invalid request: ops[0].at: Invalid input: expected number, received string');
checks++;

// ---- a real server
const probe = createServer();
await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = (probe.address() as { port: number }).port;
await new Promise<void>((resolve) => probe.close(() => resolve()));
const env = { ...process.env, CLS_WEB_PORT: String(port), CLS_STUDIO_ROOT: root, CLS_OFFLINE: '1', CLS_AI: 'qwen', CLS_QWEN_START: path.join(root, 'do-not-start-qwen.ps1') };
const server = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], { cwd: app, env, windowsHide: true });
let log = '';
server.stdout.on('data', (d) => { log += String(d); });
server.stderr.on('data', (d) => { log += String(d); });

type Reply = { status: number; body: string; json?: any };
function send(method: string, pathname: string, opts: { headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<Reply> {
	return new Promise((resolve) => {
		const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: { 'X-Studio': '1', ...opts.headers }, timeout: 20000 }, (res) => {
			const chunks: Buffer[] = [];
			res.on('data', (c) => chunks.push(c));
			res.on('end', () => {
				const body = Buffer.concat(chunks).toString('utf8');
				let json; try { json = JSON.parse(body); } catch { /* not JSON */ }
				resolve({ status: res.statusCode ?? 0, body, json });
			});
			res.on('error', () => resolve({ status: -1, body: '' }));
		});
		req.on('error', () => resolve({ status: -1, body: '' })); // the server may drop a request it can't parse
		req.on('timeout', () => { req.destroy(); resolve({ status: -2, body: '' }); });
		if (opts.body !== undefined) req.write(opts.body);
		req.end();
	});
}
const post = (pathname: string, body: unknown) => send('POST', pathname, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const alive = async () => (await send('GET', '/api/v2/cli')).status === 200 && server.exitCode === null;

try {
	let up = false;
	for (let i = 0; i < 100 && !up; i++) { up = await alive(); if (!up) await delay(200); }
	assert.ok(up, 'server started\n' + log);

	// 1. A malformed Origin header used to throw inside the async handler and end the process.
	for (const origin of ['garbage', 'null', '%%%', 'http://[::1']) {
		assert.equal((await send('GET', '/api/v2/cli', { headers: { Origin: origin } })).status, 403, origin);
	}
	assert.equal((await send('GET', '/api/v2/cli', { headers: { Origin: 'http://localhost:' + port } })).status, 200);
	assert.ok(await alive());
	checks++;

	// 2. A bad %-escape under /library/ used to throw URIError.
	for (const p of ['/library/%E0%A4%A', '/library/%', '/library/..%2F..%2Fsecret']) assert.equal((await send('GET', p)).status, 404, p);
	assert.ok(await alive());
	checks++;

	// 3. Bad JSON and oversized-free garbage bodies are 400 with a sentence, not a stack trace.
	const badJson = await send('POST', '/api/v2/open', { headers: { 'Content-Type': 'application/json' }, body: '{"dir": ' });
	assert.equal(badJson.status, 400);
	assert.equal(badJson.json?.error, 'The request body is not valid JSON.');
	checks++;

	// 4. Invalid ops name the op and field; a missing ops array is a sentence too.
	const created = await post('/api/projects/new', { name: 'Robust' });
	assert.equal(created.status, 200, created.body);
	const dir = created.json.dir as string;
	assert.equal((await post('/api/v2/open', { dir })).status, 200);
	const badOp = await post('/api/v2/ops', { dir, ops: [{ op: 'add_marker', at: 1 }, { op: 'add_marker', at: 'soon' }] });
	assert.equal(badOp.status, 400);
	assert.match(badOp.json.error, /^Invalid request: ops\[1\]/);
	assert.ok(Array.isArray(badOp.json.issues) && badOp.json.issues[0].path.startsWith('ops[1]'), badOp.body);
	assert.doesNotMatch(badOp.json.error, /"code"|\[\s*\{/, 'no raw Zod JSON');
	const noOps = await post('/api/v2/ops', { dir });
	assert.equal(noOps.status, 400);
	assert.match(noOps.json.error, /^Invalid request: ops: /);
	checks++;

	// 5. Uploads: a form upload gets 415 with the right format, a missing name is explained, an unreadable file is
	//    refused and leaves nothing behind in media/, and a real clip still imports.
	const q = (name?: string) => `/api/media/upload?dir=${encodeURIComponent(dir)}${name ? `&name=${name}` : ''}`;
	const form = await send('POST', q('clip.mp4'), { headers: { 'Content-Type': 'multipart/form-data; boundary=x' }, body: '--x\r\nContent-Disposition: form-data; name="file"; filename="clip.mp4"\r\n\r\nabc\r\n--x--\r\n' });
	assert.equal(form.status, 415);
	assert.match(form.json.error, /request body.*name=/);
	const unnamed = await send('POST', q(), { headers: { 'Content-Type': 'application/octet-stream' }, body: 'abc' });
	assert.equal(unnamed.status, 400);
	assert.match(unnamed.json.error, /no file name/);
	const broken = await send('POST', q('broken.mp4'), { headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('this is not a video') });
	assert.equal(broken.status, 400);
	assert.match(broken.json.error, /could not be read as media/);
	assert.deepEqual(readdirSync(path.join(dir, 'media')).filter((f) => /broken|\.upload-/.test(f)), [], 'nothing left in media/');
	const sample = path.join(studio, 'qa-media', 'av-sync.mp4');
	if (existsSync(sample)) {
		const good = await send('POST', q('av-sync.mp4'), { headers: { 'Content-Type': 'application/octet-stream' }, body: readFileSync(sample) });
		assert.equal(good.status, 200, good.body);
		assert.ok(good.json.duration > 9, good.body);
	}
	checks++;

	// 5b. What the editor counts on: it is told about changes by others, but does not get its own answer a second time.
	const events = (client: string) => new Promise<{ seen: any[]; end: () => void }>((ok) => { const seen: any[] = []; const r = http.get({ host: '127.0.0.1', port, path: `/api/events?client=${client}`, headers: { 'X-Studio': '1' } }, (res) => { let rest = ''; res.setEncoding('utf8'); res.on('data', (d: string) => { rest += d; for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2)) if (rest.startsWith('data: ')) seen.push(JSON.parse(rest.slice(6, i))); }); ok({ seen, end: () => r.destroy() }); }); r.on('error', () => undefined); });
	const [mine, other] = await Promise.all([events('me'), events('you')]), edit = (client: string, name: string) => send('POST', '/api/v2/ops', { headers: { 'Content-Type': 'application/json', 'X-Client': client }, body: JSON.stringify({ dir, ops: [{ op: 'add_marker', at: 1, name }] }) });
	const first = await edit('me', 'one'); assert.equal(first.status, 200, first.body); await edit('', 'two'); await send('POST', '/api/v2/undo', { headers: { 'Content-Type': 'application/json', 'X-Client': 'you' }, body: JSON.stringify({ dir }) }); await delay(250);
	const revs = (e: { seen: any[] }) => e.seen.filter((x) => x.type === 'doc2').map((x) => x.rev - first.json.rev); mine.end(); other.end();
	assert.deepEqual([revs(mine), revs(other)], [[1, 2], [0, 1]], 'everybody hears about the edits of the others, and only those');
	checks++;

	// 5c. Opening files in Windows: only what is in a project, and only media is played. Pictures of projects: only for our own page.
	for (const [file, how, why] of [['C:/Windows/System32/calc.exe', 'play', /Only files of a project/], [path.join(root, 'projects', '..', 'x.mp4'), 'play', /Only files of a project/], [path.join(dir, 'studio.json'), 'play', /Only videos, sounds and pictures/], [path.join(dir, 'gone.mp4'), 'folder', /not there any more/]] as const) {
		const r = await post('/api/v2/reveal', { file, how }); assert.equal(r.status, 400, file); assert.match(r.json.error, why);
	}
	const shot = (site: string, d = dir) => send('GET', `/poster?dir=${encodeURIComponent(d)}`, { headers: site ? { 'Sec-Fetch-Site': site } : {} }).then((r) => r.status);
	assert.deepEqual([await shot('cross-site'), await shot('same-site'), await shot(''), await shot('same-origin', 'C:/Windows')], [403, 403, 403, 204], 'nobody else can look, and nothing else is shown');
	const cards = (await send('GET', '/api/v2/projects')).json; assert.equal((cards.projects ?? cards).length, 1); checks++;

	// 5d. The page is asked for again each time, its parts never (their names change with their content); nothing outside of it.
	const page = await send('GET', '/index.html'), asset = /assets\/[^"]+\.js/.exec(page.body)?.[0];
	if (page.status === 200) { const heads = async (p: string) => new Promise<http.IncomingHttpHeaders>((ok) => { http.get({ host: '127.0.0.1', port, path: p }, (r) => { r.resume(); ok(r.headers); }); }); assert.equal((await heads('/index.html'))['cache-control'], 'no-cache'); assert.match((await heads(`/${asset}`))['cache-control']!, /immutable/); }
	for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/package.json', '/assets']) assert.equal((await send('GET', p)).status, 404, p);
	checks++;

	// 6. Raw garbage on the socket: Node's parser answers or drops it; the server stays up.
	for (const raw of ['GET http://[ HTTP/1.1\r\nHost: localhost\r\n\r\n', 'BLAH\r\n\r\n', 'GET /api/v2/cli HTTP/1.1\r\nHost: localhost\r\nX-Studio: 1\r\nContent-Length: -5\r\n\r\n', '\x00\x01\x02\x03\r\n\r\n']) {
		await new Promise<void>((resolve) => {
			const s = net.connect(port, '127.0.0.1', () => s.end(raw));
			s.on('data', () => {}); s.on('error', () => resolve()); s.on('close', () => resolve());
			s.setTimeout(5000, () => { s.destroy(); resolve(); });
		});
	}
	assert.ok(await alive(), 'alive after raw garbage\n' + log);
	checks++;

	// 7. 200 random malformed requests against real routes.
	let seed = 1234567;
	const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
	const pick = <T,>(xs: readonly T[]) => xs[rand(xs.length)];
	const paths = ['/api/v2/ops', '/api/v2/open', '/api/v2/history', '/api/v2/intents', '/api/v2/frame', '/api/v2/export/otio', '/api/v2/undo',
		'/api/projects/new', '/api/open', '/api/ops', '/api/media/delete', '/api/v2/export/00000000-0000-0000-0000-000000000000', '/api/%zz',
		'/api/v2/ops?%', '/library/%c0%af', '/library/sfx/%', '/index.html?%', '/%', '/api/media/upload?dir=%&name=%2e%2e%2fx.mp4', '/api/waveform?dir=%00'];
	const bodies = ['{', '[]', 'null', '"x"', '{"dir":123}', '{"dir":"../../.."}', '{"dir":"C:\\\\Windows"}', '{"ops":"x"}', '{"dir":null,"ops":[{}]}',
		'{"steps":[{"intent":"cut"}]}', '\u0000\u0001', 'x'.repeat(4096), '['.repeat(5000) + ']'.repeat(5000), '{"__proto__":{"x":1}}', '{"dir":"' + '%'.repeat(300) + '"}'];
	const origins = [undefined, undefined, 'null', 'garbage', 'http://evil.example', 'http://localhost:1'];
	for (let i = 0; i < 200; i++) {
		const origin = pick(origins);
		const headers: Record<string, string> = { 'Content-Type': pick(['application/json', 'text/plain', 'multipart/form-data; boundary=z', 'application/octet-stream']) };
		if (origin) headers.Origin = origin;
		if (rand(10) === 0) headers['X-Studio'] = '0';
		const r = await send(pick(['GET', 'POST', 'POST', 'PUT', 'DELETE', 'OPTIONS']), pick(paths), { headers, body: pick(bodies) });
		assert.ok(r.status === -1 || (r.status >= 200 && r.status < 600), `request ${i}: status ${r.status}`);
		if (r.status >= 500) assert.ok(r.json?.error, `request ${i}: a 5xx still says what happened`);
	}
	assert.ok(await alive(), 'alive after 200 malformed requests\n' + log.slice(-2000));
	assert.doesNotMatch(log, /unhandled promise rejection/, 'no stray rejections were needed to keep it alive');
	checks++;
} finally {
	if (server.exitCode === null) {
		const closed = new Promise<void>((resolve) => server.once('close', () => resolve()));
		server.kill();
		await closed;
	}
}
rmSync(root, { recursive: true, force: true });
console.log(`server-robustness: ${checks} checks passed`);
