// Other people's model programs: each stand-in refuses what the real one refuses, in its own words (Ollama 0.40 source, LM Studio 0.4 bug tracker, the
// OpenAI and Anthropic references, December 2026). Nothing leaves this PC. From app/: node ../node_modules/tsx/dist/cli.mjs test/local-models.test.mts
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const STUDIO = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio', CONFIG = path.join(STUDIO, 'tmp', '_qa-local-models');
rmSync(CONFIG, { recursive: true, force: true }); mkdirSync(CONFIG, { recursive: true });
Object.assign(process.env, { CLS_CONFIG_DIR: CONFIG, CLS_QWEN_START: 'none.ps1', CLS_PACKAGED: '1', CLS_FORCE_CPU: '0' });
for (const k of ['CLS_QWEN_URL', 'CLS_AI', 'CLS_OPENROUTER_API_KEY', 'CLS_QWEN_MODEL', 'CLS_OFFLINE']) delete process.env[k];
const { chatJson, modelProfile, modelReady, resetQwenHealth, unfence } = await import('../server/llm'), { saveSettings, setRuntimeSecret } = await import('../server/settings');

let passed = 0; const ok = (c: unknown, what: string) => { assert.ok(c, what); passed++; }, same = (a: unknown, b: unknown, what: string) => { assert.deepEqual(a, b, what); passed++; };
type Body = Record<string, any>; const calls: Body[] = [], GOOD = '{"a":1}';
const answer = (text = GOOD, tokens = 4000) => ({ status: 200, body: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: tokens } } }), no = (message: string, status = 400) => ({ status, body: { error: { message } } });
const programs: Record<string, (b: Body) => { status: number; body: unknown }> = {
	ollama: (b) => (b.reasoning_effort !== undefined && !['none', 'low', 'medium', 'high'].includes(b.reasoning_effort) ? no(`invalid reasoning value: "${b.reasoning_effort}" (must be "minimal", "low", "medium", "high", "xhigh", "ultra", "max", or "none")`) : ['low', 'high'].includes(b.reasoning_effort) ? no('"gemma4" does not support thinking') : answer()),
	lmstudio: (b) => (b.response_format?.type === 'json_object' ? { status: 400, body: { error: "'response_format.type' must be 'json_schema' or 'text'" } } : answer('```json\n{"a":1}\n```')),
	plain: (b) => (b.response_format ? no('Unrecognized request argument supplied: response_format') : b.top_k !== undefined ? no('Unsupported parameter: top_k') : answer()),
	small: () => no('the prompt is longer than the context length currently available to the model'),
	cutter: () => answer(GOOD, 4096),
	llamacpp: () => answer(),
	blindLlama: (b) => (JSON.stringify(b).includes('image_url') ? no('image input is not supported - hint: if this is unexpected, you may need to provide the mmproj', 500) : answer()),
	blindStudio: (b) => (JSON.stringify(b).includes('image_url') ? { status: 400, body: { error: 'Model does not support images. Please use a model that does.' } } : answer()),
	picky: (b) => (JSON.stringify(b).includes('tooHard') ? no('failed to parse grammar') : answer()),
	newOpenAi: (b) => (b.max_tokens !== undefined ? no("Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.") : b.temperature !== undefined ? no("Unsupported value: 'temperature' does not support 0.3 with this model. Only the default (1) value is supported.") : answer()),
};
const servers: http.Server[] = [];
const start = async (name: string) => {
	const s = http.createServer((q, r) => { let t = ''; q.on('data', (d) => { t += d; }); q.on('end', () => { const out = q.url === '/v1/models' ? { status: 200, body: { data: [{ id: `model-of-${name}` }] } } : (calls.push(JSON.parse(t)), programs[name](JSON.parse(t))); r.writeHead(out.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(out.body)); }); });
	await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); servers.push(s); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
const use = (more: object) => { saveSettings({ aiMode: 'auto', ...more } as never); resetQwenHealth(); calls.length = 0; };
const ask = (o: object = {}, content = 'Hello') => chatJson([{ role: 'user', content }], { schemaName: 'x', schema: { type: 'object' }, mode: 'json', ...o } as never).then(JSON.parse, (e: Error) => e.message);
const strictSchema = { type: 'object', properties: { a: { type: 'number' } } };

// Nobody there: the words help somebody who has never had a model.
use({ localModelUrl: 'http://127.0.0.1:9' }); ok(/nothing answers at http:\/\/127.0.0.1:9\. Start the program/.test(String(await ask())), 'an address where nothing runs'); same(await modelReady(), false, 'no model is ready');

for (const [name, needs] of [['ollama', 2], ['lmstudio', 2], ['plain', 4], ['llamacpp', 1]] as const) {
	use({ localModelUrl: await start(name) }); let by = '';
	same([await ask({ onProvider: (p: string) => { by = p; } }), by, calls.length], [{ a: 1 }, `model-of-${name} (local)`, needs], `${name} answers, and stands under the answer by its name`);
	calls.length = 0; same([await ask(), calls.length], [{ a: 1 }, 1], `${name}: from then on the first request is right`);
	calls.length = 0; same(await ask({ strictSchema }), { a: 1 }, `${name} with a schema`); same(await modelReady(), true, 'ready');
	if (name !== 'plain') same(calls.at(-1)!.response_format.type, 'json_schema', `${name} is held to it`);
}
use({ localModelUrl: await start('ollama') }); same(await ask({ localEffort: 'low' }), { a: 1 }, 'a model that cannot think is asked without'); ok(calls.at(-1)!.reasoning_effort === 'none', 'by saying "none"');

use({ localModelUrl: await start('picky') }); same([await ask({ schemaName: 'hard', strictSchema: { type: 'object', properties: { tooHard: {} } } }), await ask({ schemaName: 'easy', strictSchema })], [{ a: 1 }, { a: 1 }], 'a schema that is too complicated goes without');
same(calls.map((c) => c.response_format.type), ['json_schema', 'json_object', 'json_schema'], 'and only that one');

// Most models on a PC cannot see. A question that comes with a picture is asked again in words, and that is remembered.
const seen = [{ role: 'user', content: [{ type: 'text', text: 'Zoom on the button' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }] }], look = () => chatJson(seen as never, { schemaName: 'x', schema: { type: 'object' }, mode: 'json' } as never).then(JSON.parse, (e: Error) => e.message);
for (const name of ['blindLlama', 'blindStudio']) {
	use({ localModelUrl: await start(name) }); same([await look(), calls.length, calls.at(-1)!.messages[0].content], [{ a: 1 }, 2, 'Zoom on the button\n(You get no picture. Go by the words.)'], `${name} answers without the picture`);
	calls.length = 0; same([await look(), calls.length, modelProfile('local').vision], [{ a: 1 }, 1, false], `${name}: from then on it is not even tried`);
}
use({ localModelUrl: await start('llamacpp') }); same([await look(), Array.isArray(calls.at(-1)!.messages[0].content), modelProfile('local').vision], [{ a: 1 }, true, true], 'a model that sees gets the picture');

// Too little room, said or not said.
const long = 'word '.repeat(9000);
use({ localModelUrl: await start('small') }); ok(/context length to 32,768 or more/.test(String(await ask({}, long))), 'a small context is explained');
use({ localModelUrl: await start('cutter') }); ok(/context length to 32,768 or more/.test(String(await ask({}, long))), 'so is a prompt that was cut off silently'); same(await ask(), { a: 1 }, 'short ones are fine');

// Online models with a key.
use({ localModelUrl: 'http://127.0.0.1:9', aiMode: 'cloud', cloudProvider: 'custom', cloudBaseUrl: `${await start('newOpenAi')}/v1`, cloudModel: 'gpt-new' }); setRuntimeSecret('custom', 'test-only');
same([await ask({ route: 'cloud' }), calls.length], [{ a: 1 }, 3], 'a model with the new names for its settings'); same(await modelReady('cloud'), true, 'a key is enough');
const fetch0 = globalThis.fetch; let sent: Body = {}, heads: Record<string, string> = {}, claude: object = { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: GOOD }], stop_reason: 'end_turn' }, status = 200;
globalThis.fetch = (async (u: string, init: RequestInit) => { if (!String(u).startsWith('https://api.anthropic.com/v1/messages')) return fetch0(u, init); sent = JSON.parse(String(init.body)); heads = init.headers as never; return Response.json(claude, { status }); }) as never;
use({ aiMode: 'cloud', cloudProvider: 'anthropic', cloudModel: '' }); setRuntimeSecret('anthropic', 'test-only');
const pic = [{ role: 'system', content: 'Rules' }, { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }] }];
same(JSON.parse(await chatJson(pic as never, { route: 'cloud', schemaName: 'x', schema: strictSchema })), { a: 1 }, 'Claude answers, thinking aside');
same([sent.model, sent.messages[0].content[1], heads['anthropic-version']], ['claude-opus-5-6', { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }, '2023-06-01'], 'a current model, and it sees the picture');
ok(sent.max_tokens >= 16000 && sent.temperature === undefined && sent.thinking === undefined && /^Rules/.test(sent.system) && /JSON schema/.test(sent.system), 'with room to think, and nothing it refuses');
claude = { content: [], stop_reason: 'refusal' }; ok(/Claude declined/.test(String(await ask({ route: 'cloud' }))), 'a refusal is said'); claude = { error: { message: 'invalid x-api-key' } }; status = 401; ok(/does not accept the key/.test(String(await ask())), 'so is a wrong key');
globalThis.fetch = fetch0; setRuntimeSecret('anthropic', null); setRuntimeSecret('custom', null);
ok(/No online AI model is connected|nothing answers/.test(String(await ask())), 'without a key it says where to enter one'); same(unfence('```json\n{}\n```'), '{}', 'fences go');
for (const s of servers) { s.closeAllConnections(); s.close(); } rmSync(CONFIG, { recursive: true, force: true });
console.log(`local-models: ${passed} checks passed`); process.exit(0);
