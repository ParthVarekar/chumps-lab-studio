import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { AssistantRequest } from '../server/intent-assistant';

const localOnly = process.argv.includes('--local-only');
let models = 0, completions = 0, cloud = 0;
let answering = false;
const body = { choices: [{ message: { content: JSON.stringify({ kind: 'question', intents: [], answer: 'The test model answered.' }) } }] };
const local = createServer((request, response) => {
	if (request.url === '/v1/models') {
		models++;
		if (answering) response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ data: [{ id: 'qa-local' }] }));
		return;
	}
	if (request.url === '/v1/chat/completions') {
		completions++;
		response.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));
		return;
	}
	response.writeHead(404).end();
});
local.listen(0, '127.0.0.1');
await once(local, 'listening');
const address = local.address();
assert.ok(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}`;
process.env.CLS_QWEN_URL = base;
process.env.CLS_AI = localOnly ? 'qwen' : 'auto';
// Use an in-memory credential fixture. The test intercepts the cloud request before any network I/O.
process.env.CLS_OPENROUTER_API_KEY = 'test-only-cloud-credential';
process.env.CLS_FORCE_CPU = '0';

const fetchOriginal = globalThis.fetch;
const now = Date.now;
let clockOffset = 0;
let closed = false;
const stop = async () => {
	if (closed) return;
	closed = true;
	const closing = once(local, 'close');
	local.close();
	local.closeAllConnections();
	await closing;
};
Date.now = () => now() + clockOffset;
globalThis.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.origin === base) return fetchOriginal(input, init);
	assert.equal(url.origin, 'https://openrouter.ai');
	cloud++;
	return Response.json(body);
};

try {
	const { assistant2 } = await import('../server/assistant2');
	const { chatJson } = await import('../server/llm');
	const input: AssistantRequest = {
		dir: '', project: emptyProject('QA fast local probe', 640, 360, 30), time: 0, selection: [],
		message: 'How long is the sequence?', context: { words: [], ocr: [], ocrStep: 1, motion: [] },
	};
	const start = performance.now();
	const cold = await Promise.all([assistant2(input), assistant2(input)]);
	const elapsed = performance.now() - start;
	assert.ok(elapsed < 3000, `Unresponsive models endpoint took ${Math.round(elapsed)} ms`);
	for (const result of cold) {
		assert.match(result.reply, /local model isn't running/i);
		assert.equal(result.retryRoute, localOnly ? undefined : 'cloud');
		assert.deepEqual(result.ops, []);
	}
	assert.equal(models, 1, 'Concurrent availability checks should share a probe');
	await assert.rejects(chatJson([], { route: 'local', schemaName: 'test', schema: {} }), /local model isn't running/i);
	assert.equal(models, 1, 'Repeated failures should use the cached result');
	assert.equal(cloud, 0, 'An unavailable local model does not send a cloud request');
	assert.equal(completions, 0);

	answering = true;
	clockOffset += 31000;
	const live = await assistant2(input);
	assert.equal(live.reply, 'The test model answered.');
	assert.match(live.via ?? '', /local/);
	assert.equal(models, 2, 'Expired availability should be refreshed');
	assert.equal(completions, 1);
	await stop();
	const refused = await assistant2(input);
	assert.match(refused.reply, /local model isn't running/i);
	assert.equal(refused.retryRoute, localOnly ? undefined : 'cloud');
	assert.equal(cloud, 0);

	const retry = await assistant2({ ...input, route: 'cloud' });
	if (localOnly) {
		assert.match(retry.reply, /allows only the local model/);
		assert.equal(cloud, 0);
	} else {
		assert.equal(retry.reply, 'The test model answered.');
		assert.equal(cloud, 1);
	}
	console.log(`${localOnly ? 'Local-only' : 'Auto'} probe, caching and explicit cloud retry checks passed. Cold stall ${Math.round(elapsed)} ms.`);
} finally {
	globalThis.fetch = fetchOriginal;
	Date.now = now;
	await stop();
}
