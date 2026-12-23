import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

function fixture(t) {
	const root = path.resolve(tmpdir());
	const dir = mkdtempSync(path.join(root, 'cls-board-'));
	const cleanup = [];
	t.after(async () => {
		for (const stop of cleanup) await stop();
		assert.equal(path.dirname(dir), root);
		assert.match(path.basename(dir), /^cls-board-/);
		rmSync(dir, { recursive: true, force: true });
	});
	for (const file of ['agents.json', 'PROTOCOL.md', 'board.mjs', 'ui.html', 'ui.css', 'ui.mjs']) {
		cpSync(new URL(file, import.meta.url), path.join(dir, file));
	}
	const exec = (...args) => spawnSync(process.execPath, ['board.mjs', ...args], { cwd: dir, encoding: 'utf8', timeout: 10000 });
	function run(...args) {
		const result = exec(...args);
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	}
	return { dir, run, exec, cleanup };
}

test('handoff travels from a legacy brief through resume, reference changes, and review', (t) => {
	const { dir, run, exec } = fixture(t);
	const card = JSON.parse(run('new', '--agent', 'codex', '--assignee', 'codex', '--title', 'Fix the export', '--brief', 'Inspect the manifest.', '--json'));
	assert.equal(card.handoff, undefined);
	assert.doesNotMatch(run('show', card.id, '--handoff'), /Inspect the manifest/);
	assert.match(run('show', card.id), /Inspect the manifest/);
	const handoff = JSON.parse(run('handoff', card.id, '--agent', 'codex', '--completed', 'Added encoder selection.\nSaved the report.',
		'--next', 'Check AAC sync.', '--verification', 'Typecheck passed.', '--ref', 'D:\\QA project\\proof.json', '--label', 'Render proof', '--json')).handoff;
	assert.match(handoff.completed, /\nSaved the report\./);
	assert.deepEqual(handoff.references, [{ label: 'Render proof', target: 'D:\\QA project\\proof.json' }]);
	assert.match(run('next', '--agent', 'codex'), /Start with: Check AAC sync/);
	assert.match(run('next', '--agent', 'codex', '--claim'), /Inspect the manifest/);
	assert.match(run('guide', '--agent', 'codex'), /Continue T-0001: Check AAC sync/);
	run('note', card.id, 'Note history survives.', '--agent', 'codex');
	run('handoff', card.id, '--agent', 'codex', '--ref', 'docs/results.md');
	run('handoff', card.id, '--agent', 'codex', '--remove-ref', 'D:\\QA project\\proof.json');
	assert.equal(exec('handoff', card.id, '--agent', 'codex', '--next').status, 1);
	run('block', card.id, '--agent', 'codex', '--reason', 'Need the test export.');
	assert.match(run('show', card.id, '--handoff'), /Need the test export/);
	run('review', card.id, '--agent', 'codex', '--summary', 'Export verified.', '--verification', 'AAC aligned.', '--next', 'Verify the report.', '--blockers', '', '--commits', '1234abc');
	const reviewed = JSON.parse(run('show', card.id, '--json'));
	assert.equal(reviewed.status, 'review');
	assert.equal(reviewed.handoff.completed, handoff.completed);
	assert.equal(reviewed.handoff.blockers, undefined);
	assert.equal(reviewed.handoff.verification, 'AAC aligned.');
	assert.deepEqual(reviewed.handoff.references, [{ target: 'docs/results.md' }]);
	assert.equal(reviewed.summary, 'Export verified.');
	assert.deepEqual(reviewed.commits, ['1234abc']);
	assert.ok(reviewed.log.some((note) => note.includes('Note history survives.')));
	assert.match(readFileSync(path.join(dir, 'tasks', `${card.id}.md`), 'utf8'), /Inspect the manifest\.[\s\S]*## Log/);
});

test('web editor and CLI merge independent updates and reject a stale handoff', async (t) => {
	const { dir, run, cleanup } = fixture(t);
	const task = JSON.parse(run('new', '--agent', 'codex', '--assignee', 'codex', '--title', 'Build the board', '--next', 'Write the tests.', '--json'));
	const server = spawn(process.execPath, ['board.mjs', 'serve', '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
	const closed = once(server, 'close');
	cleanup.push(async () => { server.kill(); await closed; });
	const [message] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) });
	const base = /http:\/\/127\.0\.0\.1:\d+/.exec(String(message))[0];
	for (const asset of ['/', '/ui.mjs', '/ui.css']) assert.equal((await fetch(base + asset)).status, 200);
	const api = (body) => fetch(`${base}/api/tasks/${task.id}`, {
		method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body),
	});
	run('note', task.id, 'A note while the form is open.', '--agent', 'codex');
	const saved = await api({ expectedHandoff: task.handoff.updated_at, handoff: { completed: 'Read the brief.', references: [{ label: 'UI', target: 'board/ui.html' }] } });
	assert.equal(saved.status, 200);
	const data = await saved.json();
	assert.equal(data.handoff.next, 'Write the tests.');
	assert.equal(data.handoff.updated_by, 'user');
	const stale = await api({ expectedHandoff: task.handoff.updated_at, handoff: { completed: 'Old draft' } });
	assert.equal(stale.status, 409);
	assert.match((await stale.json()).error, /changed while you were editing/);
	const invalid = await api({ handoff: { references: [{ target: '' }] } });
	assert.equal(invalid.status, 409);
	const persisted = JSON.parse(run('show', task.id, '--json'));
	assert.equal(persisted.handoff.completed, 'Read the brief.');
	assert.deepEqual(persisted.handoff.references, [{ label: 'UI', target: 'board/ui.html' }]);
	assert.equal((await fetch(base + '/api/board').then((response) => response.json())).tasks[0].handoff.next, 'Write the tests.');
});

test('quiet watch surfaces a handoff for the watching agent', async (t) => {
	const { dir, run, cleanup } = fixture(t);
	const card = JSON.parse(run('new', '--agent', 'claude', '--assignee', 'codex', '--title', 'Review the flow', '--json'));
	const worker = spawn(process.execPath, ['board.mjs', 'watch', '--agent', 'codex', '--interval', '5', '--quiet'], {
		cwd: dir, stdio: ['ignore', 'pipe', 'inherit'],
	});
	const closed = once(worker, 'close');
	cleanup.push(async () => { worker.kill(); await closed; });
	let output = '';
	worker.stdout.on('data', (chunk) => { output += chunk; });
	await once(worker.stdout, 'data', { signal: AbortSignal.timeout(5000) });
	run('handoff', card.id, '--agent', 'claude', '--next', 'Check the rendering.');
	const [code] = await closed;
	assert.equal(code, 0);
	assert.match(output, /T-0001 \[ready\] Review the flow[\s\S]*handoff updated \(Next steps\)/);
});
