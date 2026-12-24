// Who chooses the lines in Auto Edit: nobody (fixed rules), Qwen on this PC, or the owner's own AI plan. Whoever is chosen decides, or nothing changes: nobody else ever takes over.
// Codex, Claude Code and Qwen are played by stand-ins, so this costs nothing and asks nobody. A real server, on a copy of rocket-countdown.
//   node ../node_modules/tsx/dist/cli.mjs test/minds.test.mts     (from app/; makes projects/_qa-minds)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { z } from 'zod';
import { askPicks } from '../server/auto-picks';
import { killTree, run } from '../server/run';
import { plainFailure, simple } from '../server/subscriptions';

const ROOT = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', PROJECTS = `${ROOT}/projects`, DIR = `${PROJECTS}/_qa-minds`, FROM = `${PROJECTS}/rocket-countdown`, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (what: string) => { n++; console.log(`  ok  ${what}`); };

{ // ---- the pieces
	const r = await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { input: 'a "quoted" line\nand ünïcode' }); assert.equal(r.stdout.toString(), 'a "quoted" line\nand ünïcode');
	const early = await run(process.execPath, ['-e', 'process.exit(3)'], { input: 'x'.repeat(4e6) }); assert.equal(early.status, 3, 'a program that ends before it has read everything'); ok('a program gets a question on its input');
	const form = simple(z.toJSONSchema(z.strictObject({ strong: z.array(z.strictObject({ n: z.number().int().min(3).max(9), text: z.string().min(3).max(52) })).min(1).max(4), weak: z.array(z.number().int()).max(3) })));
	assert.deepEqual(form, { type: 'object', properties: { strong: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, text: { type: 'string' } }, required: ['n', 'text'], additionalProperties: false } }, weak: { type: 'array', items: { type: 'integer' } } }, required: ['strong', 'weak'], additionalProperties: false }); ok('the form of the answer uses only what every provider understands');
	const limit = "ERROR: You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Dec 27th, 2026 10:52 PM.";
	assert.equal(plainFailure('codex', limit), 'The limit of your ChatGPT plan is used up until Dec 27th, 2026 10:52 PM. Choose another way, or try again then.');
	assert.equal(plainFailure('claude-code', "You've hit your limit · resets 7pm (Europe/Berlin)"), 'The limit of your Claude plan is used up until 7pm (Europe/Berlin). Choose another way, or try again then.');
	assert.match(plainFailure('claude-code', 'Not logged in · Please run /login'), /Claude is not signed in: run “claude auth login”/); assert.equal(plainFailure('codex', 'ERROR: stream disconnected'), 'ChatGPT did not answer: stream disconnected'); ok('what went wrong is said in plain words');
	const words = Array.from({ length: 30 * 8 }, (_, i) => ({ text: `${['now', 'we', 'open', 'the', 'very', 'next', 'big', 'step'][i % 8]}${i % 8 === 7 ? '.' : ''}`, start: i * 0.6, end: i * 0.6 + 0.5 }));
	const got = await askPicks(words, { ask: async (m) => { const q = String(m[1].content), lines = [...q.matchAll(/^(\d+)\. (.+)$/gm)]; return /something new/.test(q) ? 'not JSON at all' : JSON.stringify({ strong: [{ n: 2, text: 'now we open the very next big step and then some more' }, { n: 777, text: 'does not exist' }], weak: [5, 'six', 888], more: lines.length }); } });
	assert.deepEqual([got.picks.strong, got.picks.weak, got.picks.chapters], [[{ n: 2, text: 'now we open the very next big' }], [5], []]); assert.ok(got.notes.some((x) => /No chapters this time/.test(x))); ok('a little too much is trimmed, and without chapters it goes on');
}

// ---- a real server with stand-ins
const place = mkdtempSync(path.join(ROOT, 'tmp', 'minds-')), says = (what: string) => { writeFileSync(path.join(place, 'says'), what); rmSync(path.join(place, 'seen.json'), { force: true }); }, seen = () => (existsSync(path.join(place, 'seen.json')) ? JSON.parse(readFileSync(path.join(place, 'seen.json'), 'utf8')) : []) as { args: string[]; asked: string; env: string[]; cwd: string; files: string[] }[];
says('yes');
if (!existsSync(DIR)) cpSync(FROM, DIR, { recursive: true }); copyFileSync(`${FROM}/studio.json`, `${DIR}/studio.json`); mkdirSync(path.join(place, 'config')); // (an own folder for the settings: this test must not find a real key, or it would ask a real model)
let model = 'Qwen4-35B-A3B-Q4_K_M.gguf', asked = 0, online: string[] = [];
const qwen = createServer((q, r) => { let t = ''; q.on('data', (d) => { t += d; }); q.on('end', () => {
	r.setHeader('Content-Type', 'application/json');
	if (q.url === '/v1/models') { r.end(JSON.stringify({ data: [{ id: model }] })); return; }
	if (!/chat\/completions/.test(q.url ?? '')) { r.end('{}'); return; }
	const text = String((JSON.parse(t) as { messages: { content: string }[] }).messages.at(-1)!.content); if (q.url!.startsWith('/online')) online.push(String((JSON.parse(t) as { messages: { role: string; content: string }[] }).messages.find((m) => m.role === 'system')?.content)); else asked++; const line = /^(\d+)\. (.+)$/m.exec(text)!; const content = JSON.stringify({ strong: [{ n: Number(line[1]), text: line[2].split(' ').slice(0, 4).join(' ') }], weak: [] });
	r.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: {} }));
}); });
await new Promise<void>((r) => qwen.listen(0, '127.0.0.1', r)); const probe = createServer(); await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r)); const port = (probe.address() as AddressInfo).port; await new Promise((r) => probe.close(r));
writeFileSync(path.join(place, 'config/config.json'), JSON.stringify({ setupCompleted: true, cloudProvider: 'custom', cloudBaseUrl: `http://127.0.0.1:${(qwen.address() as AddressInfo).port}/online/v1`, cloudModel: 'stand-in' }));
const standIn = JSON.stringify([process.execPath, path.resolve(import.meta.dirname, 'fixtures/stand-in-ai.cjs')]), env = { ...process.env, CLS_WEB_PORT: String(port), CLS_CONFIG_DIR: path.join(place, 'config'), CLS_AI: 'auto', CLS_QWEN_URL: `http://127.0.0.1:${(qwen.address() as AddressInfo).port}`, CLS_QWEN_START: path.join(place, 'none.ps1'), CLS_SUBSCRIPTIONS: '1', CLS_CODEX: standIn, CLS_CLAUDE_CODE: standIn, STAND_IN: place, CLAUDE_QA_SECRET: 'x', CODEX_QA_SECRET: 'x' };
const serve = async (more: Record<string, string> = {}) => {
	const child = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...env, ...more }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let said = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { said = (said + String(d)).slice(-2000); });
	for (let i = 0; ; i++) { if (await fetch(`http://127.0.0.1:${port}/api/v2/cli`, { headers: { 'X-Studio': '1' } }).then((r) => r.ok, () => false)) return child; if (i > 120) throw new Error(`the server did not start: ${said}`); await sleep(250); }
};
const api = async <T = any,>(route: string, body?: unknown): Promise<T> => (await fetch(`http://127.0.0.1:${port}${route}`, { method: body ? 'POST' : 'GET', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as T;
interface Job { state: string; message?: string; log: string[]; report?: { model: string | null; notes: string[] } }
const edit = async (chosen?: string): Promise<Job & { ms: number }> => { const t = Date.now(), r = await api('/api/v2/auto-edit', { dir: DIR, style: 'launch-film', music: 'none', dryRun: true, ...(chosen ? { model: chosen } : {}) }); assert.ok(r.jobId, JSON.stringify(r)); for (;;) { const j = await api<Job>('/api/v2/auto-edit/status', { jobId: r.jobId }); if (j.state !== 'running') return { ...j, ms: Date.now() - t }; await sleep(80); } };
let server = await serve();
try {
	const minds = await api('/api/v2/auto-edit/minds'); assert.equal(minds.qwen.state, 'on'); assert.match(minds.qwen.name, /^Qwen4/); assert.deepEqual(minds.plans.map((p: { id: string; ready: boolean }) => [p.id, p.ready]), [['claude-code', true], ['codex', true]]); ok('the window learns who is there');

	for (const [id, name] of [['codex', 'ChatGPT'], ['claude-code', 'Claude']] as const) {
		says('yes'); const j = await edit(id), s = seen(); assert.equal(j.state, 'done', j.message); assert.match(j.report!.model!, new RegExp(`^${name}: 1 question`)); assert.equal(s.length, 1); assert.equal(asked, 0, 'Qwen is not asked');
		assert.match(s[0].asked, /^\d+\. /m); assert.ok(!s[0].args.some((a) => /^\d+\. |rocket|countdown/i.test(a)), 'what is said does not stand on the command line, where every program can read it');
		assert.ok(!s[0].env.some((k) => /^(CLS_|CLAUDE|CODEX|ANTHROPIC|OPENAI)/i.test(k)), s[0].env.join(' ')); assert.ok(!/vid_editor|projects/.test(s[0].cwd) && s[0].files.every((f) => f === 'form.json'), `${s[0].cwd}: ${s[0].files}`); assert.ok(!existsSync(s[0].cwd), 'its folder is gone');
		assert.ok(id === 'codex' ? s[0].args.join(' ').includes('-s read-only') && s[0].args.includes('--ephemeral') : s[0].args[s[0].args.indexOf('--tools') + 1] === '' && s[0].args.includes('--no-session-persistence')); ok(`${name}: one question, no tools, no files, none of our keys`);
	}
	const was = readFileSync(`${DIR}/studio.json`, 'utf8');
	says('limit'); let j = await edit('codex'); assert.equal(j.state, 'failed'); assert.equal(j.message, 'The limit of your ChatGPT plan is used up until Dec 27th, 2026 10:52 PM. Choose another way, or try again then.'); assert.equal(seen().length, 1, 'asked once: a second time would not help');
	says('nonsense'); j = await edit('claude-code'); assert.equal(j.state, 'failed'); assert.match(j.message!, /^Claude could not choose: the answer was not in the form that was asked for\. Nothing was changed\. Try again, or choose another way\.$/); assert.equal(seen().length, 2, 'asked once more');
	says('signed out'); j = await edit('claude-code'); assert.equal(j.state, 'failed'); assert.match(j.message!, /^Claude: not signed in: run “claude auth login” in a terminal once\. Then try again, or choose another way\.$/); assert.equal(seen().length, 0); assert.ok(j.ms < 3500, `${j.ms} ms`);
	j = await edit('key'); assert.match(j.message!, /No online model is set up/); assert.equal(asked + online.length, 0); assert.equal(readFileSync(`${DIR}/studio.json`, 'utf8'), was); ok('whoever is chosen and cannot: it says why, nothing changes, and nobody else is asked');
	const saved = await api('/api/v2/settings/secret', { provider: 'custom', apiKey: 'test-only' }); assert.ok(saved.ok, JSON.stringify(saved)); says('yes'); j = await edit('key'); assert.equal(j.state, 'done', j.message); assert.match(j.report!.model!, /^my own server: 1 question/); assert.equal(online.length, 1); assert.match(online[0], /^You help edit .*exactly this form.*"strong":\{"minItems":1,.*"weak":/s); assert.equal(asked + seen().length, 0); ok('a model with a key of one\'s own is told the form, and it alone is asked');
	says('slow'); const r = await api('/api/v2/auto-edit', { dir: DIR, style: 'launch-film', music: 'none', dryRun: true, model: 'codex' }); for (let i = 0; i < 100 && !seen().length; i++) await sleep(100); assert.equal(seen().length, 1); const t = Date.now(); await api('/api/v2/auto-edit/cancel', { jobId: r.jobId }); for (;;) { const s = await api<Job>('/api/v2/auto-edit/status', { jobId: r.jobId }); if (s.state !== 'running') { assert.equal(s.state, 'cancelled'); break; } await sleep(50); } assert.ok(Date.now() - t < 3000); ok('Stop also stops the question');

	says('yes'); j = await edit('qwen'); assert.equal(j.state, 'done', j.message); assert.match(j.report!.model!, /^Qwen4.*: 1 question/); assert.equal(asked, 1); j = await edit(); assert.match(j.report!.model!, /^Qwen4/); assert.equal(asked, 2); assert.equal(seen().length, 0); ok('Qwen decides alone, and is the default where it is');
	j = await edit('off'); assert.equal(j.state, 'done', j.message); assert.equal(j.report!.model, null); assert.equal(asked + seen().length, 2); ok('no model: the rules decide, and nobody is asked');
	model = 'llama-3.3-8b.gguf'; killTree(server.pid); await sleep(500); server = await serve({ CLS_AI: 'local' });
	assert.equal((await api('/api/v2/auto-edit/minds')).qwen.state, 'other'); j = await edit('qwen'); assert.match(j.message!, /The model that is loaded is llama-3\.3-8b\.gguf\. Load a Qwen model/); assert.equal(asked, 2); j = await edit(); assert.deepEqual([j.state, j.report?.model], ['done', null]); ok('another local model is not taken for Qwen');
	j = await edit('codex'); assert.match(j.message!, /ChatGPT: the settings allow only the model on this PC/); assert.equal(seen().length, 0); ok('what the settings forbid stays forbidden');
	killTree(server.pid); qwen.close(); qwen.closeAllConnections(); await sleep(500); server = await serve({ CLS_SUBSCRIPTIONS: '0' });
	const none = await api('/api/v2/auto-edit/minds'); assert.deepEqual([none.qwen.state, none.plans], ['missing', null]); j = await edit('qwen'); assert.match(j.message!, /^Qwen is not running: nothing answers at/); assert.ok(j.ms < 6000, `${j.ms} ms`); j = await edit('codex'); assert.match(j.message!, /Subscriptions cannot be used here/); j = await edit('off'); assert.equal(j.state, 'done', j.message); ok('without Qwen and without a plan Auto Edit still works, with the rules');
} finally { killTree(server.pid); qwen.close(); await sleep(400); rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
console.log(`minds: ${n} checks passed`);
process.exit(0);
