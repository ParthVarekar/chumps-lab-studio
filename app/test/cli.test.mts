import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ffprobePath } from '@cls/engine/scripts/lib/ffmpeg';

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio';
const fixture = path.resolve(process.env.CLS_CLI_FIXTURE ?? path.join(studio, 'projects', '_qa-codex-ai'));
assert.ok(path.basename(fixture).startsWith('_qa-'), 'Use a _qa-* fixture.');
// Outside projects/, so a run (even a failed one) never adds folders to the Studio's project list or seq.test.
const testRoot = path.join(studio, 'cache', 'cli-test');
mkdirSync(testRoot, { recursive: true });
const root = mkdtempSync(path.join(testRoot, '_qa-cli-'));
const projects = path.join(root, 'projects');
mkdirSync(projects);
const app = path.resolve(import.meta.dirname, '..');
const entry = path.join(app, 'cli', 'cls.mts');
const sample = path.join(studio, 'qa-media', 'av-sync.mp4');
const portProbe = createServer();
await new Promise<void>((resolve) => portProbe.listen(0, '127.0.0.1', resolve));
const port = (portProbe.address() as { port: number }).port;
await new Promise<void>((resolve) => portProbe.close(() => resolve()));
const origin = 'http://127.0.0.1:' + port;
const apiHeaders = { 'X-Studio': '1' };
const env = {
	...process.env, CLS_WEB_PORT: String(port), CLS_STUDIO_ROOT: root, CLS_AI: 'qwen', CLS_OFFLINE: '1',
	CLS_QWEN_START: path.join(root, 'do-not-start-qwen.ps1'),
};

type Result = Record<string, any>;
function invoke(args: string[], options: { input?: string; failure?: boolean; human?: boolean } = {}): Promise<Result> {
	return new Promise((resolve, reject) => {
		const command = execFile(process.execPath, [entry, ...args], { cwd: app, env, timeout: 180000, maxBuffer: 16e6, windowsHide: true }, (error, stdout, stderr) => {
			try {
				if (options.human) { assert.ifError(error); resolve({ text: stdout }); return; }
				const value = JSON.parse(stdout);
				if (options.failure) {
					assert.ok(error);
					assert.equal(value.ok, false);
					assert.equal(typeof value.hint, 'string');
				} else {
					assert.ok(!error && value.ok, JSON.stringify(value) + '\n' + stderr);
				}
				resolve({ ...value, stderr });
			} catch (validation) { reject(validation); }
		});
		if (options.input !== undefined) command.stdin!.end(options.input);
	});
}

function freshCopy(name: string) {
	const destination = path.join(projects, name);
	mkdirSync(destination);
	for (const file of ['edd.json', 'studio.json', 'project.json', 'words.json', 'ocr.json', 'media', 'analysis', 'voice']) {
		if (existsSync(path.join(fixture, file))) cpSync(path.join(fixture, file), path.join(destination, file), { recursive: true });
	}
	return destination;
}

async function assertMedia(file: string) {
	const probe = spawnSync(ffprobePath(), ['-v', 'error', '-show_entries', 'stream=codec_name,duration', '-of', 'json', file], { encoding: 'utf8' });
	assert.equal(probe.status, 0, probe.stderr);
	const streams = JSON.parse(probe.stdout).streams as { codec_name: string; duration: string }[];
	assert.ok(streams.some((stream) => stream.codec_name === 'h264' && Math.abs(Number(stream.duration) - 2) <= 0.04));
	assert.ok(streams.some((stream) => stream.codec_name === 'aac' && Math.abs(Number(stream.duration) - 2) <= 0.04));
}

async function edit(mode: 'standalone' | 'server', dir: string) {
	const sampleFrame = path.join(dir, 'cli-frame.jpg');
	const output = path.join(dir, 'cli-export.mp4');
	const listed = await invoke(['projects']);
	assert.equal(listed.mode, mode);
	assert.ok(listed.projects.some((project: { dir: string }) => project.dir === dir));
	const created = await invoke(['new', 'CLI ' + mode, '--preset', 'yt720', '--media', sample]);
	assert.equal(created.mode, mode);
	assert.equal(created.sequence.height, 720);
	assert.equal(created.items.length, 1);
	assert.equal((await invoke(['open', dir])).mode, mode);
	const info = await invoke(['describe', '--at', '12', '--window', '2', '--track', 'V1']);
	assert.equal(info.tracks.length, 1);
	assert.ok(info.tracks[0].clips.length);
	const words = await invoke(['transcript', '--from', '0', '--to', '6']);
	assert.match(words.words[0].id, /^w/);
	const screen = await invoke(['screen', '--at', '12']);
	const code = screen.elements.find((item: { text: string; to: number }) => /#include/i.test(item.text) && item.to >= 12.7);
	assert.ok(code, 'Use the showcase QA copy with code OCR at 12 seconds.');
	assert.ok(Object.hasOwn(screen.regions, 'region:center'));
	await invoke(['frame', '--at', '12', '--out', sampleFrame]);
	assert.ok(readFileSync(sampleFrame).length > 300);
	assert.ok((await invoke(['ops', 'list'])).ops.includes('razor'));
	assert.equal((await invoke(['ops', 'schema', 'razor'])).schema.properties.op.const, 'razor');
	assert.ok((await invoke(['intents', 'list'])).intents.zoom_on);

	const marker = JSON.stringify([{ op: 'add_marker', at: 0.7, name: 'CLI smoke' }]);
	const rawPreview = await invoke(['ops', 'apply', '-', '--dry-run', '--note', 'CLI marker'], { input: marker });
	assert.equal(rawPreview.applied, 0);
	assert.equal((await invoke(['ops', 'apply', '-', '--rev', String(rawPreview.rev), '--note', 'CLI marker'], { input: marker })).applied, 1);
	const stale = await invoke(['ops', 'apply', '-', '--rev', String(rawPreview.rev)], { input: marker, failure: true });
	assert.match(stale.error, /changed/i);
	assert.equal((await invoke(['undo'])).changed, true);
	assert.equal((await invoke(['redo'])).changed, true);
	const recent = await invoke(['history', '--limit', '3']);
	assert.equal(recent.order, 'newest-first');
	assert.equal(recent.entries[0].action, 'redo');
	assert.ok(recent.entries.length === 3 && recent.entries[0].n > recent.entries[2].n, 'cls history lists the newest entry first');
	const single = await invoke(['intent', 'title', '--text', 'Three Loops', '--at', '0.5', '--duration', '1.5', '--dry-run']);
	assert.match(single.summaries[0], /Three Loops/);

	const planPath = path.join(dir, 'cli-plan.json');
	writeFileSync(planPath, JSON.stringify({ steps: [
		{ intent: 'cut', track: 'V1', at: 1 },
		{ intent: 'zoom_on', target: code.id, from: 12, duration: 0.8 },
		{ intent: 'title', text: 'Three Loops', at: 0.5, duration: 1.5 },
		{ intent: 'captions', from: 0, until: 6 },
	] }));
	const preview = await invoke(['plan', 'apply', planPath, '--dry-run']);
	assert.equal(preview.summaries.length, 4);
	const applied = await invoke(['plan', 'apply', planPath, '--rev', String(preview.rev)]);
	assert.ok(applied.applied >= 4);
	assert.equal((await invoke(['undo', '--rev', String(applied.rev)])).changed, true, 'A multi-step intent plan can be undone across processes.');
	assert.equal((await invoke(['redo'])).changed, true);
	const check = await invoke(['check', '--at', '1', '--at', '12']);
	assert.equal(check.frames.length, 2);
	assert.ok(check.frames.every((frame: { output: string }) => existsSync(frame.output)));
	assert.ok(check.issues.some((issue: { kind: string }) => issue.kind === 'overlapping zooms'));
	const styles = await invoke(['style', 'list']);
	assert.ok(styles.families.length > 8 && styles.traits.length > 40);
	const styled = await invoke(['style', 'set', 'doc-documentary', '--traits', 'humor-no-memes']);
	assert.deepEqual([styled.style, styled.traits], ['doc-documentary', ['humor-no-memes']]);
	assert.match((await invoke(['style', 'set', 'nope'], { failure: true })).error, /There is no "nope"/);
	if (mode === 'server') {
		const proposed = await invoke(['style', 'describe', 'a clean tutorial, no memes', '--model', 'off']);
		assert.deepEqual([proposed.name, proposed.applied], ['Clean tutorial', 0], 'Without --yes a style is only proposed.');
		assert.equal((await invoke(['style', 'refine', 'calmer', '--model', 'off', '--yes'])).applied, 1);
		assert.equal((await invoke(['style', 'restyle'])).removed, 0);
	} else assert.match((await invoke(['style', 'restyle'], { failure: true })).error, /Start Chumps Lab Studio/);
	const ai = await invoke(['ai', 'Add a marker at 3 seconds called Checkpoint.', '--model', 'local', '--yes']);
	// (The one step that needs the local model. Without it the answer has to say so, and nothing may change.)
	if (ai.via === 'unavailable') { console.log('no local model runs here: what it would do was not checked'); assert.equal(ai.applied ?? 0, 0); } else { assert.match(ai.via, /Qwen.*local/); assert.equal(ai.applied, 1); }
	const exported = await invoke(['export', '--preset', 'draft', '--range', '0-2', '--encoder', 'auto', '--out', output]);
	assert.equal(exported.output, output);
	assert.match(exported.stderr, /progress:/);
	if (mode === 'server') {
		assert.match(exported.jobId, /^[\da-f-]{36}$/);
		const response = await fetch(origin + '/api/v2/export/' + exported.jobId, { headers: apiHeaders });
		assert.ok(response.ok);
		const job = await response.json();
		assert.equal(job.state, 'done');
		assert.equal(job.done, 60);
	}
	await assertMedia(output);
	console.log(mode + ' CLI passed the complete command workflow and two-second export.');
}

assert.match((await invoke(['guide', '--human'], { human: true })).text, /plan apply.*--dry-run/);
assert.match((await invoke(['ops', 'apply', '--help'])).example, /--dry-run/);
assert.match((await invoke(['unknown'], { failure: true })).error, /Unknown command/);
// Every command that the list shows can be reached by the words it shows, two-word ones too.
const { main: cls } = await import('../cli/commands');
const { commands } = (await cls(['--help'])).data as { commands: Record<string, string> };
assert.ok(Object.keys(commands).length > 25);
for (const [command, example] of Object.entries(commands)) {
	const words = command.split(' '), own = (await cls([...words, '--help'])).data as { example?: string };
	assert.equal(own.example, example, command + ' cannot be reached');
	assert.ok(example.startsWith('cls ' + command), command + ': the example shows another command');
}

const standalone = freshCopy('_qa-cli-standalone');
const live = freshCopy('_qa-cli-server');
await edit('standalone', standalone);
const journal = path.join(standalone, 'history2');
const published = path.join(journal, readdirSync(journal).filter((file) => file.endsWith('.patch.json')).sort().at(-1)!);
const entryToRecover = JSON.parse(readFileSync(published, 'utf8'));
const pending = path.join(journal, '.pending');
const after = createHash('sha256').update(readFileSync(path.join(standalone, 'studio.json'))).digest('hex');
writeFileSync(pending, JSON.stringify({ entry: entryToRecover, after }));
rmSync(published);
assert.equal((await invoke(['history', '--project', standalone])).entries[0].n, entryToRecover.n);
assert.ok(existsSync(published) && !existsSync(pending));
const lock = path.join(standalone, '.studio.lock');
writeFileSync(lock, String(process.pid));
try {
	assert.match((await invoke(['describe', '--project', standalone], { failure: true })).error, /locked/i);
} finally { rmSync(lock); }
// A lock left by a process that died mid-save is taken over (and logged) instead of blocking the project forever.
const deadPid = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout.trim();
writeFileSync(lock, deadPid);
const takeover = await invoke(['describe', '--project', standalone]);
assert.match(takeover.stderr, /took over a stale project lock/);
assert.ok(!existsSync(lock), 'the CLI released the lock it took over');

const server = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], { cwd: app, env, windowsHide: true });
let serverOutput = '';
server.stdout.on('data', (data) => { serverOutput += String(data); });
server.stderr.on('data', (data) => { serverOutput += String(data); });
try {
	let listening = false;
	for (let attempt = 0; attempt < 60 && !listening; attempt++) {
		listening = await fetch(origin + '/api/v2/cli', { headers: apiHeaders }).then((r) => r.ok).catch(() => false);
		if (!listening) await delay(200);
	}
	assert.ok(listening, serverOutput);
	await edit('server', live);
	const abort = new AbortController();
	try {
		const stream = await fetch(origin + '/api/events', { headers: apiHeaders, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]) });
		const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
		const result = await invoke(['intent', 'marker', '--at', '9', '--name', 'Live event', '--note', 'CLI SSE test', '--project', live]);
		assert.equal(result.applied, 1);
		let output = '';
		while (!output.includes('CLI SSE test')) {
			const data = await reader.read();
			assert.ok(!data.done, 'Expected a live project event.');
			output += data.value;
		}
		assert.match(output, /"type":"doc2"/);
	} finally { abort.abort(); }
	const undo = await invoke(['undo', '--project', standalone]);
	assert.equal(undo.changed, true, 'Server could undo the last standalone edit');
	const redo = await invoke(['redo', '--project', standalone]);
	assert.equal(redo.changed, true);
} finally {
	if (server.exitCode === null) {
		const closed = new Promise<void>((resolve) => server.once('close', () => resolve()));
		server.kill();
		await closed;
	}
}

rmSync(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
console.log('CLI verification complete (temporary root removed)');
