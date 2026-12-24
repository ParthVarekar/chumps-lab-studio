// The MCP server as an agent meets it: started as a process, spoken to line by line, in both generations of the protocol.
//   node ../node_modules/tsx/dist/cli.mjs test/mcp.test.mts     (from app/; works in a studio folder of its own)
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', fixture = path.resolve(process.env.CLS_CLI_FIXTURE ?? path.join(studio, 'projects', '_qa-codex-ai')), app = path.resolve(import.meta.dirname, '..');
mkdirSync(path.join(studio, 'cache', 'mcp-test'), { recursive: true });
const root = mkdtempSync(path.join(studio, 'cache', 'mcp-test', '_qa-mcp-')), dir = path.join(root, 'projects', '_qa-mcp');
mkdirSync(dir, { recursive: true });
for (const f of ['studio.json', 'project.json', 'words.json', 'ocr.json', 'media', 'analysis', 'voice']) if (existsSync(path.join(fixture, f))) cpSync(path.join(fixture, f), path.join(dir, f), { recursive: true });

let checks = 0;
const ok = (v: unknown, why: string) => { assert.ok(v, why); checks++; }, eq = (a: unknown, b: unknown, why: string) => { assert.deepEqual(a, b, why); checks++; };
type Reply = { id: unknown; result?: any; error?: { code: number; message: string; data?: any } };
const clients: Client[] = [];
class Client {
	readonly process: ChildProcessWithoutNullStreams; readonly said: any[] = []; readonly notes: any[] = []; stray: string[] = []; errors = ''; private next = 1; private waiting = new Map<unknown, (r: Reply) => void>();
	constructor(env: Record<string, string> = {}, args: string[] = []) {
		// A port nobody listens on: the tools then work on the files themselves.
		this.process = spawn(process.execPath, [path.join(app, 'cli', 'cls.mts'), 'mcp', ...args], { cwd: app, windowsHide: true, env: { ...process.env, CLS_STUDIO_ROOT: root, CLS_WEB_PORT: '4391', CLS_AI: 'off', CLS_OFFLINE: '0', ...env } });
		clients.push(this);
		createInterface({ input: this.process.stdout }).on('line', (line) => { let m; try { m = JSON.parse(line); } catch { this.stray.push(line); return; } this.said.push(m); if ('id' in m && !m.method) { this.waiting.get(m.id)?.(m); this.waiting.delete(m.id); } else this.notes.push(m); });
		this.process.stderr.on('data', (d) => { this.errors += String(d); });
	}
	write(line: string) { this.process.stdin.write(`${line}\n`); }
	ask(method: string, params?: object, id: unknown = this.next++): Promise<Reply> {
		return new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(`no answer to ${method}\n${this.errors.slice(-800)}`)), 90000); this.waiting.set(id, (r) => { clearTimeout(t); resolve(r); }); this.write(JSON.stringify({ jsonrpc: '2.0', id, method, params })); });
	}
	/** A tool's answer; text is read as JSON. */
	async tool(name: string, args: object = {}, meta?: object) { const r = await this.ask('tools/call', { name, arguments: args, ...(meta ? { _meta: meta } : {}) }); assert.ok(r.result, `${name}: ${JSON.stringify(r.error)}`); const text = r.result.content[0].text as string; return { bad: r.result.isError as boolean, text, data: r.result.isError ? null : JSON.parse(text), pictures: r.result.content.slice(1) as { type: string; data: string; mimeType: string }[], full: r.result }; }
	close() { return new Promise<number | null>((resolve) => { this.process.once('close', resolve); this.process.stdin.end(); }); }
}

try {
	// ------------------------------------------------------------------ a client of today's kind: a handshake first
	const c = new Client(), hello = await c.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
	eq(hello.result.protocolVersion, '2025-06-18', 'it answers in the version the client asked for');
	eq([hello.result.serverInfo.name, !!hello.result.capabilities.tools], ['chumps-lab-studio', true], 'it says who it is and what it has');
	ok(/list_projects.*save/s.test(hello.result.instructions), 'it tells how to work');
	eq((await c.ask('initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'x', version: '1' } })).result.protocolVersion, '2025-11-25', 'an unknown version gets the newest of that kind');
	c.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
	eq((await c.ask('ping')).result, {}, 'ping');
	const { tools } = (await c.ask('tools/list')).result as { tools: { name: string; description: string; inputSchema: any; annotations: any }[] };
	ok(tools.length >= 20 && new Set(tools.map((t) => t.name)).size === tools.length, `${tools.length} tools, each name once`);
	ok(tools.every((t) => /^[a-z_]{3,40}$/.test(t.name) && t.description.length > 15 && t.inputSchema.type === 'object'), 'every tool has a plain name, a description and a schema');
	eq(tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name).sort(), ['check', 'history', 'job', 'list_edits', 'list_projects', 'list_styles', 'read_screen', 'read_timeline', 'read_transcript', 'see_frame'], 'only looking is marked as only looking');
	const size = JSON.stringify(tools).length, guide = readFileSync(path.join(app, '..', 'docs', 'ai', 'mcp.md'), 'utf8');
	eq(tools.filter((t) => !guide.includes(`\`${t.name}\``)).map((t) => t.name), [], 'the guide names every tool');
	ok(size < 26000, `the list stays small: ${size} characters`);

	// ------------------------------------------------------------------ an agent at work
	eq((await c.tool('list_projects', { find: 'qa-mcp' })).data.total, 1, 'the project is found');
	const opened = (await c.tool('open_project', { project: '_qa-mcp' })).data;
	ok(opened.sequence.duration > 10, 'it is opened, and says how long it is');
	const words = (await c.tool('read_transcript', { from: 0, to: 8 })).data.words, seen = (await c.tool('read_screen', { at: 12 })).data.elements;
	ok(words.length > 3 && /^w/.test(words[0].id), 'words with ids'); ok(seen.length > 2, 'text on the screen with ids');
	const before = await c.tool('see_frame', { at: 12, width: 480 });
	eq([before.pictures.length, before.pictures[0].type, before.pictures[0].mimeType], [1, 'image', 'image/jpeg'], 'a frame comes back as a picture');
	ok(Buffer.from(before.pictures[0].data, 'base64').subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), 'and it is a real one');
	const about = (await c.tool('list_edits', { name: 'zoom_on' })).data;
	ok(about.schema.properties.target && about.schema.required.includes('target'), 'what one edit needs');
	const code = seen.find((e: any) => /#include|int main|cout/i.test(e.text)) ?? seen[0], steps = [{ intent: 'zoom_on', target: code.id, from: 12, duration: 1.5 }, { intent: 'marker', at: 5, name: 'From the agent' }];
	const inFile = () => { const p = JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8')), s = p.sequences.find((x: any) => x.id === p.activeSequence); return { markers: s.markers.map((m: any) => m.name) as string[], clips: [...s.videoTracks, ...s.audioTracks].flatMap((t: any) => t.clips).length as number }; }, first = inFile();
	const dry = (await c.tool('edit', { steps })).data;
	eq([dry.dryRun, dry.applied, dry.summaries.length], [true, 0, 2], 'without save nothing happens');
	eq((await c.tool('history')).data.entries.length, 0, 'really nothing');
	const saved = (await c.tool('edit', { steps, save: true, rev: dry.rev, note: 'Agent: zoom and marker' })).data;
	ok(saved.applied >= 2 && saved.rev !== dry.rev, 'with save it is done');
	const stale = await c.tool('edit', { steps, save: true, rev: dry.rev });
	ok(stale.bad && /changed/i.test(stale.text), 'an old revision is refused');
	const after = await c.tool('see_frame', { at: 12.8, width: 480 });
	ok(after.pictures[0].data !== before.pictures[0].data, 'the picture is another one now');
	const list = (await c.tool('review_edit')).data.list as { id: string; kind: string }[];
	eq(list.map((i) => i.kind).sort(), ['camera', 'change'], 'the edit in pieces');
	eq((await c.tool('review_edit', { take_back: [list.find((i) => i.kind === 'camera')!.id] })).data.kept, 1, 'one of them taken back');
	eq([inFile().markers.includes('From the agent'), inFile().clips], [true, first.clips], 'the file has the marker, and the zoom is gone');
	eq((await c.tool('edit_raw', { ops: [{ op: 'add_marker', at: 7, name: 'raw' }], save: true })).data.applied, 1, 'raw commands');
	eq((await c.tool('undo')).data.changed, true, 'undo'); eq((await c.tool('undo', { redo: true })).data.changed, true, 'and again');
	eq((await c.tool('set_style', { style: 'tutorial-minimal', traits: ['humor-no-memes'], save: true })).data.applied >= 1, true, 'a style');
	ok((await c.tool('set_style', { say: 'x', change: 'y' })).bad, 'two ways at once are refused');
	const looked = await c.tool('check', { at: [2, 12] });
	eq([looked.pictures.length, looked.data.frames], [2, [2, 12]], 'a check with two pictures');

	// ------------------------------------------------------------------ work that takes longer
	const lines = c.notes.length, out = path.join(root, 'out.mp4'), film = await c.tool('export_video', { preset: 'draft', range: '0-2', out }, { progressToken: 'p1' });
	let job = film.data; for (let n = 0; job.state === 'running' && n < 6; n++) job = (await c.tool('job', { id: job.job })).data;
	eq([job.state, existsSync(out)], ['done', true], 'an export');
	ok(c.notes.slice(lines).every((n) => n.method === 'notifications/progress' && n.params.progressToken === 'p1') && c.notes.length > lines, 'its progress is told to the one who asked');
	ok((await c.tool('job', { id: 'job99' })).bad, 'an unknown job');
	ok((await c.tool('auto_edit', {})).text.includes('Start Chumps Lab Studio first'), 'what needs the editor says so');

	// ------------------------------------------------------------------ mistakes
	const wrong = await c.tool('see_frame', { at: 'soon' });
	ok(wrong.bad && /at: /.test(wrong.text), 'a wrong argument is an answer the model can work with');
	eq((await c.ask('tools/call', { name: 'delete_everything', arguments: {} })).error?.code, -32602, 'an unknown tool');
	eq((await c.ask('resources/list')).error?.code, -32601, 'an unknown method');
	c.write('this is not JSON'); c.write('[1,2]');
	eq((await c.ask('ping')).result, {}, 'nonsense does not stop it');
	ok(c.said.some((m) => m.error?.code === -32700) && c.said.some((m) => m.error?.code === -32600), 'and is answered');
	const quiet = c.said.length; void c.ask('tools/call', { name: 'see_frame', arguments: { at: 3 } }, 'gone').catch(() => undefined); c.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'gone' } }));
	await c.tool('see_frame', { at: 4, width: 320 });
	ok(!c.said.slice(quiet).some((m) => m.id === 'gone'), 'a cancelled request gets no answer');
	eq(c.stray, [], 'nothing but messages on standard output');
	eq(await c.close(), 0, 'it ends when the client goes');

	// ------------------------------------------------------------------ a client of the new kind: no handshake
	const meta = (version = '2026-07-28') => ({ 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '2' }, 'io.modelcontextprotocol/clientCapabilities': {} }), n = new Client();
	const found = await n.ask('server/discover', { _meta: meta() }, 'discover-1');
	eq([found.result.resultType, found.result.supportedVersions[0], !!found.result.capabilities.tools, found.result._meta['io.modelcontextprotocol/serverInfo'].name], ['complete', '2026-07-28', true, 'chumps-lab-studio'], 'discovery');
	const listed = await n.ask('tools/list', { _meta: meta() });
	eq([listed.result.resultType, listed.result.cacheScope, listed.result.ttlMs > 0, listed.result.tools.length], ['complete', 'private', true, tools.length], 'the same tools, with how long they stay valid');
	const old = await n.ask('tools/list', { _meta: meta('1900-01-01') });
	eq([old.error?.code, old.error?.data.requested, old.error?.data.supported.includes('2026-07-28')], [-32022, '1900-01-01', true], 'an unknown version is refused with the ones it knows');
	const read = await n.tool('read_timeline', { project: '_qa-mcp', at: 3 }, meta());
	eq([read.full.resultType, read.bad, read.data.tracks.length > 1], ['complete', false, true], 'a tool without any handshake');
	await n.close();

	// ------------------------------------------------------------------ Strict Offline Mode
	const shut = new Client({ CLS_OFFLINE: '1' }), no = await shut.tool('read_transcript', { project: '_qa-mcp' });
	ok(no.bad && /Strict Offline Mode/.test(no.text), 'in Strict Offline Mode nothing is given to an agent'); await shut.close();
	const own = new Client({ CLS_OFFLINE: '1' }, ['--local-agent']);
	ok(!(await own.tool('read_transcript', { project: '_qa-mcp', to: 3 })).bad, 'unless the agent runs here, too'); await own.close();
	console.log(`mcp.test: ${checks} checks passed (${tools.length} tools, ${size} characters)`);
} finally {
	await Promise.all(clients.filter((c) => c.process.exitCode === null).map((c) => new Promise((resolve) => { c.process.once('close', resolve); c.process.kill(); })));
	rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
}
