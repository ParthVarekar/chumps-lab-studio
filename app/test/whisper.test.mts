// Whisper as the speech recognition: found where it is, the same way by the editor and the sidecar, and used for a transcription.
//   node ../node_modules/tsx/dist/cli.mjs test/whisper.test.mts     (from app/; CLS_WHISPER_CLI and CLS_WHISPER_MODEL: also listens with the real one)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { preflightPack } from '../server/packs';
import { loadSettings, saveSettings } from '../server/settings';
import { findWhisper, speechArgs } from '../server/whisper';

const studio = process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', app = path.resolve(import.meta.dirname, '..'), sidecar = path.join(app, '..', 'sidecar'), python = path.join(sidecar, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
mkdirSync(path.join(studio, 'cache', 'whisper-test'), { recursive: true });
const root = mkdtempSync(path.join(studio, 'cache', 'whisper-test', '_qa-')), exe = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli', put = (f: string, bytes = 10) => { const file = path.join(root, f); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, 'x'); truncateSync(file, bytes); return file; };
let checks = 0;
const ok = (v: unknown, why: string) => { assert.ok(v, why); checks++; }, eq = (a: unknown, b: unknown, why: string) => { assert.deepEqual(a, b, why); checks++; };
const { CLS_WHISPER_CLI: realCli, CLS_WHISPER_MODEL: realModel, CLS_ASR_ENGINE: _, ...clean } = process.env;
const opts = { env: { ...clean, PATH: '', Path: '', CLS_CONFIG_DIR: path.join(root, 'config'), CLS_STUDIO_ROOT: path.join(root, 'studio') } as NodeJS.ProcessEnv };

try {
	// ------------------------------------------------------------------ found
	eq([findWhisper({}, opts).chosen, findWhisper({}, opts).ready], [false, false], 'nothing is chosen and nothing is there');
	eq(speechArgs(findWhisper({}, opts)), ['--engine', 'parakeet'], 'then Parakeet listens');
	const program = put(`w/Release/${exe}`), big = 30_000_000;
	ok(/no model file/.test(findWhisper({ cli: path.join(root, 'w') }, opts).message), 'a program without a model says so');
	put('w/models/ggml-base.en.bin', big); put('w/models/ggml-large-v3-q5_0.bin', big); put('w/models/ggml-small.bin', big); put('w/models/ggml-tiny.bin', 1000);
	const found = findWhisper({ cli: path.join(root, 'w') }, opts);
	eq([found.ready, path.normalize(found.program!), found.models.map((m) => m.name)], [true, path.normalize(program), ['large-v3-q5_0', 'small', 'base.en']], 'the folder is enough, the best model comes first, test models are left out');
	eq(findWhisper({ cli: program, model: path.join(root, 'nope.bin') }, opts).ready, false, 'a model that is not there');
	if (existsSync(python)) {
		const said = JSON.parse(execFileSync(python, ['-c', 'import json, sys; from cls_sidecar.asr_whisper import find_whisper; print(json.dumps([str(p) for p in find_whisper(sys.argv[1])]))', path.join(root, 'w')], { cwd: sidecar, env: { ...clean, PYTHONPATH: path.join(sidecar, 'src') } as NodeJS.ProcessEnv, encoding: 'utf8' })) as string[];
		eq(said.map((f) => path.normalize(f)), [found.program!, found.model!].map((f) => path.normalize(f)), 'the sidecar finds the same program and the same model');
	}
	// ------------------------------------------------------------------ chosen
	saveSettings({ speechEngine: 'whisper', whisperProgram: `"${path.join(root, 'w')}"`, whisperModel: '' }, opts);
	eq([loadSettings(opts).whisperProgram, loadSettings(opts).whisperModel], [path.join(root, 'w'), undefined], 'the settings keep the folder without quotes');
	const args = speechArgs(findWhisper({}, opts));
	eq([args[1], args[5] && path.basename(args[5])], ['whisper', 'ggml-large-v3-q5_0.bin'], 'and Whisper listens');
	const pack = preflightPack('speech', { env: { ...opts.env, CLS_SIDECAR_PYTHON: python } });
	ok(!existsSync(python) || (pack.ready && /Whisper large-v3/.test(pack.message)), 'the speech pack counts as ready without the Parakeet model');
	saveSettings({ whisperProgram: path.join(root, 'elsewhere') }, opts);
	const gone = preflightPack('speech', { env: { ...opts.env, CLS_SIDECAR_PYTHON: python } });
	ok(!gone.ready && (!existsSync(python) || /Whisper is chosen.*elsewhere/.test(gone.message)), 'if it is gone, that is what is said');
	saveSettings({ speechEngine: 'parakeet' }, opts);
	eq(findWhisper({}, opts).chosen, false, 'and back');

	// ------------------------------------------------------------------ the real one, in an editor of its own
	const from = path.join(studio, 'projects', 'rocket-countdown');
	if (realCli && existsSync(python) && existsSync(from)) {
		const dir = path.join(root, 'live', 'projects', '_qa-whisper'), port = 4392, origin = `http://127.0.0.1:${port}`, head = { 'X-Studio': '1', 'Content-Type': 'application/json' };
		mkdirSync(dir, { recursive: true });
		for (const f of ['studio.json', 'project.json', 'media']) if (existsSync(path.join(from, f))) cpSync(path.join(from, f), path.join(dir, f), { recursive: true });
		const server = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], { cwd: app, windowsHide: true, stdio: 'ignore', env: { ...clean, CLS_STUDIO_ROOT: path.join(root, 'live'), CLS_CONFIG_DIR: path.join(root, 'config2'), CLS_WEB_PORT: String(port), CLS_SIDECAR_PYTHON: python, CLS_ASR_ENGINE: 'whisper', CLS_WHISPER_CLI: realCli, ...(realModel ? { CLS_WHISPER_MODEL: realModel } : {}), CLS_AI: 'off' } as NodeJS.ProcessEnv });
		try {
			for (let i = 0; i < 100 && !(await fetch(`${origin}/api/v2/cli`, { headers: head }).then((r) => r.ok).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 200));
			const heard = (await fetch(`${origin}/api/v2/transcribe`, { method: 'POST', headers: head, body: JSON.stringify({ dir }) }).then((r) => r.json())) as { error?: string; words?: { text: string; start: number; end: number }[]; engine?: string };
			ok(!heard.error, heard.error ?? ''); eq(heard.engine, 'whisper', 'Whisper listened');
			const file = JSON.parse(readFileSync(path.join(dir, 'words.json'), 'utf8')) as { model: string; words: { text: string }[] }, text = heard.words!.map((w) => w.text).join(' ');
			ok(/^whisper\.cpp /.test(file.model) && heard.words!.length > 40 && /rocket count ?down/i.test(text), `${file.model}: “${text.slice(0, 80)}…”`);
			ok(heard.words!.every((w, i, l) => w.end > w.start && (!i || l[i - 1].start < w.start)), 'the words are in order');
			console.log(`listened with ${file.model}: ${heard.words!.length} words`);
		} finally { const closed = new Promise((r) => server.once('close', r)); server.kill(); await closed; }
	} else console.log('(the real program was not tried: set CLS_WHISPER_CLI)');
	console.log(`whisper.test: ${checks} checks passed`);
} finally { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
