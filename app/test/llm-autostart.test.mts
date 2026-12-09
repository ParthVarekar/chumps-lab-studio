// T-0076: when the local model is down, Studio starts the user's own launcher in the background (once, no arguments)
// and answers at once; it never launches on a PC without the launcher or for a different model address.
// Each scenario runs in a child process because llm.ts reads its settings when it is imported.
// Run from app/:  node ../node_modules/tsx/dist/cli.mjs test/llm-autostart.test.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const scenario = process.argv[2];
if (scenario) {
	// ---- child: one scenario, configured through the environment by the parent
	const { localModelDownMessage, qwenAvailable } = await import('../server/llm');
	const marker = process.env.MARKER!;
	const launches = () => (existsSync(marker) ? readFileSync(marker, 'utf8').trim().split(/\r?\n/).filter(Boolean) : []);
	const t0 = Date.now();
	const first = localModelDownMessage();
	const answeredIn = Date.now() - t0;
	if (scenario === 'launch') {
		assert.match(first, /starting/, first);
		assert.ok(answeredIn < 1000, `answered at once (${answeredIn} ms)`);
		for (let i = 0; i < 100 && !launches().length; i++) await delay(100);
		assert.deepEqual(launches(), ['args=0'], 'the launcher ran once, with no arguments');
		assert.match(localModelDownMessage(), /starting/);
		assert.equal(await qwenAvailable(), false);
		await delay(500);
		assert.equal(launches().length, 1, 'no second launch while it is starting');
		// The model comes up on the address: it is used within ~2 s, not after the usual 30 s "down" cache.
		const port = Number(new URL(process.env.CLS_QWEN_URL!).port);
		const model = createServer((req, res) => {
			if (req.url === '/v1/models') res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ data: [{ id: 'qa-model' }] }));
			else res.writeHead(404).end();
		}).listen(port, '127.0.0.1');
		const upAt = Date.now();
		let up = false;
		while (!up && Date.now() - upAt < 5000) { up = await qwenAvailable(); if (!up) await delay(200); }
		assert.ok(up && Date.now() - upAt < 3000, `used ${Date.now() - upAt} ms after it came up`);
		model.close();
	} else {
		assert.match(first, /isn't running/, first);
		await delay(1500);
		assert.deepEqual(launches(), [], 'nothing was launched');
	}
	console.log(`ok ${scenario}`);
	process.exit(0);
}

// ---- parent
const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
mkdirSync(path.join(studio, 'cache'), { recursive: true });
const root = mkdtempSync(path.join(studio, 'cache', 'llm-autostart-'));
const marker = path.join(root, 'launched.txt');
const launcher = path.join(root, 'start.ps1');
writeFileSync(launcher, `Add-Content -Path '${marker}' -Value "args=$($args.Count)"\n`);
const freePort = async () => {
	const s = createNetServer().listen(0, '127.0.0.1');
	await new Promise((r) => s.once('listening', r));
	const port = (s.address() as { port: number }).port;
	await new Promise((r) => s.close(r));
	return port;
};
const dead = `http://127.0.0.1:${await freePort()}`;
const run = (name: string, env: Record<string, string>) => {
	rmSync(marker, { force: true });
	const r = spawnSync(process.execPath, ['--import', 'tsx', path.resolve(import.meta.dirname, 'llm-autostart.test.mts'), name], {
		cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8', timeout: 60000, windowsHide: true,
		env: { ...process.env, CLS_CONFIG_DIR: path.join(root, 'config'), CLS_AI: 'qwen', MARKER: marker, ...env },
	});
	assert.equal(r.status, 0, `${name}:\n${r.stdout}\n${r.stderr}`);
	assert.match(r.stdout, new RegExp(`ok ${name}`));
};
try {
	run('launch', { CLS_QWEN_URL: dead, CLS_QWEN_START_URL: dead, CLS_QWEN_START: launcher });
	run('no-launcher', { CLS_QWEN_URL: dead, CLS_QWEN_START_URL: dead, CLS_QWEN_START: path.join(root, 'missing.ps1') });
	run('other-address', { CLS_QWEN_URL: dead, CLS_QWEN_START_URL: 'http://127.0.0.1:8081', CLS_QWEN_START: launcher });
	console.log('llm-autostart: 3 scenarios passed');
} finally {
	rmSync(root, { recursive: true, force: true });
}
