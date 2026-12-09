/**
 * Agent-facing API regression suite (T-0056):
 *   1. Async export job endpoints / status lifecycle
 *   2. add_clip / place / add_clips overwrite warnings (dryRun + apply)
 *   3. Component name & Zod prop validation (+ Generated ElementSpec checkSpec)
 *   4. Deterministic `duck` op preserving base volume.level and idempotency
 *   5. POST /api/v2/library { addItem: true } and POST /api/v2/import recursive subfolder scan
 *   6. cls_sidecar.asr 48 kHz & stereo WAV resampling (+ Parakeet smoke if int8 cached)
 *
 * Run:
 *   node ../node_modules/tsx/dist/cli.mjs test/agent-api.test.mts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import type { ElementSpec } from '@cls/engine/src/element/spec';
import { sfxCatalog } from '../server/library';
import { routes2 } from '../server/routes2';
import { writeStudio } from '../server/studio';
import { applySeqOps } from '../shared/seqops';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const SIDECAR_DIR = path.join(REPO_ROOT, 'sidecar');
const TMP_DIR = path.join(STUDIO_ROOT, 'tmp');
mkdirSync(TMP_DIR, { recursive: true });

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

/** Write a PCM16 WAV file in pure Node (no ffmpeg call needed). */
function writeSineWav(filePath: string, sr: number, channels: number, seconds: number, freqHz = 440, amp = 0.5) {
	mkdirSync(path.dirname(filePath), { recursive: true });
	const frames = Math.round(sr * seconds);
	const dataBytes = frames * channels * 2;
	const buf = Buffer.alloc(44 + dataBytes);
	buf.write('RIFF', 0);
	buf.writeUInt32LE(36 + dataBytes, 4);
	buf.write('WAVE', 8);
	buf.write('fmt ', 12);
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20); // PCM
	buf.writeUInt16LE(channels, 22);
	buf.writeUInt32LE(sr, 24);
	buf.writeUInt32LE(sr * channels * 2, 28);
	buf.writeUInt16LE(channels * 2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write('data', 36);
	buf.writeUInt32LE(dataBytes, 40);
	let off = 44;
	for (let i = 0; i < frames; i++) {
		const s = Math.max(-1, Math.min(1, Math.sin((2 * Math.PI * freqHz * i) / sr) * amp));
		const v = Math.round(s * 32767);
		for (let c = 0; c < channels; c++) {
			buf.writeInt16LE(v, off);
			off += 2;
		}
	}
	writeFileSync(filePath, buf);
}

const VALID_SPEC: ElementSpec = {
	name: 'TestPulse',
	viewBox: [200, 200],
	params: [{ key: 'speed', label: 'Speed', type: 'number', min: 0.5, max: 3, step: 0.1, default: 1 }],
	nodes: [
		{ type: 'circle', attrs: { cx: 100, cy: 100, r: 40, fill: 'accent' }, anim: [{ prop: 'scale', kind: 'pulse', from: 0.9, to: 1.1, period: 1 }] },
		{ type: 'rect', attrs: { x: 20, y: 20, width: 20, height: 20, fill: 'text' } },
		{ type: 'rect', attrs: { x: 160, y: 20, width: 20, height: 20, fill: 'text' } },
	],
};

// ------------------------------------------------------------------ 1. Overwrite warnings (Item 2)
{
	let p = emptyProject('OverwriteWarnings', 1920, 1080, 30);
	// Base clip A on V2 [0, 5], Base clip B on V2 [6, 9], Base clip C on V2 [10, 20]
	const base = applySeqOps(p, [
		{ op: 'add_clip', track: 'V2', at: 0, duration: 5, component: { component: 'Title', props: { text: 'Clip A' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
		{ op: 'add_clip', track: 'V2', at: 6, duration: 3, component: { component: 'Title', props: { text: 'Clip B' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
		{ op: 'add_clip', track: 'V2', at: 10, duration: 10, component: { component: 'Title', props: { text: 'Clip C' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
	]);
	check(base.notes.every((n) => n.ok), 'base clips added cleanly');
	check(!base.notes[0].message.includes('warning'), 'non-overlapping add_clip produces no overwrite warning');
	p = base.project;
	const [idA, idB, idC] = base.notes.map((n) => n.id!);

	// Partial overlap trimming Clip A + removing Clip B completely
	const trimAndRemove = applySeqOps(p, [
		{ op: 'add_clip', track: 'V2', at: 3, duration: 6.5, mode: 'overwrite', component: { component: 'Title', props: { text: 'Cover' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
	]);
	check(trimAndRemove.notes[0].ok, 'overwrite clip succeeded');
	const w1 = trimAndRemove.notes[0].message;
	check(w1.includes('warning:') && w1.includes('trimmed 1 overlapping clip') && w1.includes(idA), `partial overlap warning names trimmed clip (${w1})`);
	check(w1.includes('removed 1 overlapping clip') && w1.includes(idB) && w1.includes('on V2'), `full overlap warning names removed clip and track (${w1})`);

	// Punch middle of Clip C -> split warning without spurious "removed" middle count
	const punchMiddle = applySeqOps(p, [
		{ op: 'add_clip', track: 'V2', at: 12, duration: 3, mode: 'overwrite', component: { component: 'Title', props: { text: 'Middle' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
	]);
	const w2 = punchMiddle.notes[0].message;
	check(w2.includes('split 1 overlapping clip') && w2.includes(idC) && !w2.includes('removed'), `mid-clip overwrite warns about split without double-counting removal (${w2})`);
}

// ------------------------------------------------------------------ 2. Component prop validation (Item 3)
{
	let p = emptyProject('PropValidation', 1920, 1080, 30);
	const good = applySeqOps(p, [
		{ op: 'add_clip', track: 'V2', at: 0, duration: 2, component: { component: 'Title', props: { text: 'Valid' }, box: { x: 10, y: 10, w: 80, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
		{ op: 'add_clip', track: 'V2', at: 3, duration: 2, component: { component: 'Generated', props: { spec: VALID_SPEC, params: { speed: 1.5 } }, box: { x: 10, y: 10, w: 40, h: 40, rotation: 0 }, space: 'screen', enter: { preset: 'fade', direction: 'center', durationFrames: 6 } } },
	]);
	check(good.notes.every((n) => n.ok), `valid Title and Generated pass: ${JSON.stringify(good.notes)}`);
	p = good.project;
	const titleId = good.notes[0].id!;

	const badCases = [
		{ name: 'unknown component', op: { op: 'add_clip', track: 'V2', at: 6, duration: 2, component: { component: 'NonExistentComp', props: {}, box: { x: 0, y: 0, w: 10, h: 10, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } } as const, expect: 'unknown component' },
		{ name: 'unknown prop key', op: { op: 'add_clip', track: 'V2', at: 6, duration: 2, component: { component: 'Title', props: { text: 'Hi', bogusKey: 42 }, box: { x: 0, y: 0, w: 10, h: 10, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } } as const, expect: 'bogusKey' },
		{ name: 'missing required text', op: { op: 'add_clip', track: 'V2', at: 6, duration: 2, component: { component: 'Title', props: {}, box: { x: 0, y: 0, w: 10, h: 10, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } } as const, expect: 'text' },
		{ name: 'Generated missing spec', op: { op: 'add_clip', track: 'V2', at: 6, duration: 2, component: { component: 'Generated', props: {}, box: { x: 0, y: 0, w: 10, h: 10, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } } as const, expect: 'spec' },
		{ name: 'Generated static checkSpec error', op: { op: 'add_clip', track: 'V2', at: 6, duration: 2, component: { component: 'Generated', props: { spec: { name: 'StaticBad', viewBox: [200, 200], params: [], nodes: [{ type: 'rect', attrs: { x: 10, y: 10, width: 50, height: 50, fill: 'accent' } }] } }, box: { x: 0, y: 0, w: 10, h: 10, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } } as const, expect: 'nothing moves' },
		{ name: 'set_clip invalid merged prop', op: { op: 'set_clip', id: titleId, props: { badMergedKey: true } } as const, expect: 'badMergedKey' },
	];
	for (const tc of badCases) {
		const res = applySeqOps(p, [tc.op as any]);
		check(!res.notes[0].ok, `${tc.name} fails validation`);
		check(res.notes[0].message.toLowerCase().includes(tc.expect.toLowerCase()), `${tc.name} error "${res.notes[0].message}" mentions "${tc.expect}"`);
		check(JSON.stringify(res.project) === JSON.stringify(p), `${tc.name} leaves project unchanged`);
	}
}

// ------------------------------------------------------------------ 3. Deterministic `duck` op (Item 4)
{
	let p = emptyProject('DuckTest', 1920, 1080, 30);
	const setup = applySeqOps(p, [
		{ op: 'add_clip', track: 'A2', at: 0, duration: 12, name: 'MusicBed', effects: [{ type: 'volume', params: { level: -12 } }], audioType: 'music' },
		{ op: 'add_clip', track: 'A1', at: 2, duration: 3, name: 'Voice1', audioType: 'dialogue' },
		{ op: 'add_clip', track: 'A1', at: 8, duration: 2, name: 'Voice2', audioType: 'dialogue' },
	]);
	check(setup.notes.every((n) => n.ok), 'audio tracks placed cleanly');
	p = setup.project;
	const musicId = setup.notes[0].id!;

	const duck1 = applySeqOps(p, [
		{ op: 'duck', track: 'A2', under: 'A1', depthDb: -15, attackMs: 200, releaseMs: 400 },
	]);
	check(duck1.notes[0].ok, `duck op succeeded: ${duck1.notes[0].message}`);
	const mc1 = duck1.project.sequences[0].audioTracks[1].clips[0];
	const vol1 = mc1.effects.find((e) => e.type === 'volume')!;
	check(isAnimated(vol1.params.level), 'volume.level now has keyframes');
	check(Math.abs((valueAt(vol1.params.level, 0.5, 0) as number) - (-12)) < 0.05, 'unducked volume preserves base level (-12 dB)');
	check(Math.abs((valueAt(vol1.params.level, 3.5, 0) as number) - (-27)) < 0.05, 'first dialogue span ducks to -27 dB (-12 - 15)');
	check(Math.abs((valueAt(vol1.params.level, 6.5, 0) as number) - (-12)) < 0.05, 'gap between dialogue returns to -12 dB');
	check(Math.abs((valueAt(vol1.params.level, 9.0, 0) as number) - (-27)) < 0.05, 'second dialogue span ducks to -27 dB');
	check(Math.abs((valueAt(vol1.params.level, 1.9, 0) as number) - (-19.5)) < 0.2, 'attack ramp reaches halfway at 1.9 s');

	// Re-run duck with depthDb: -10 -> base stays -12 (idempotent, not -37!)
	const duck2 = applySeqOps(duck1.project, [
		{ op: 'duck', ids: [musicId], depthDb: -10, attackMs: 200, releaseMs: 400 },
	]);
	check(duck2.notes[0].ok, `re-duck succeeded: ${duck2.notes[0].message}`);
	const vol2 = duck2.project.sequences[0].audioTracks[1].clips[0].effects.find((e) => e.type === 'volume')!;
	check(Math.abs((valueAt(vol2.params.level, 0.5, 0) as number) - (-12)) < 0.05, 're-duck preserves original -12 dB base');
	check(Math.abs((valueAt(vol2.params.level, 3.5, 0) as number) - (-22)) < 0.05, 're-duck adjusts ducked floor to -22 dB (idempotent)');

	// Explicit spans without under track
	const duckSpans = applySeqOps(p, [{ op: 'duck', ids: [musicId], spans: [[1, 3]], depthDb: -8, attackMs: 100, releaseMs: 200 }]);
	const vol3 = duckSpans.project.sequences[0].audioTracks[1].clips[0].effects.find((e) => e.type === 'volume')!;
	check(Math.abs((valueAt(vol3.params.level, 2.0, 0) as number) - (-20)) < 0.05, 'duck with explicit spans attenuates accurately');

	// Missing dialogue returns clean error
	const noRef = applySeqOps(emptyProject('NoRef', 1920, 1080, 30), [{ op: 'add_clip', track: 'A2', at: 0, duration: 5 }, { op: 'duck', track: 'A2', underType: 'dialogue' }]);
	check(!noRef.notes[1].ok && /no dialogue/i.test(noRef.notes[1].message), 'duck fails cleanly when no dialogue exists');
}

// ------------------------------------------------------------------ 4. Server routes: async export contract + library addItem + subfolder import (Items 1, 2 dryRun, 3 dryRun, 5)
const projDir = path.join(PROJECTS_DIR, `_qa-agent-api-${Date.now().toString(36)}`);
try {
	mkdirSync(path.join(projDir, 'media', 'broll'), { recursive: true });
	mkdirSync(path.join(projDir, 'media', '_thumbs'), { recursive: true });
	mkdirSync(path.join(projDir, 'media', '_proxies'), { recursive: true });
	const initProj = emptyProject('AgentApiRouteTest', 1920, 1080, 30);
	writeStudio(projDir, initProj);

	const safeDir = (d: string) => {
		const r = path.resolve(String(d));
		if (r !== projDir && !r.startsWith(projDir + path.sep)) throw new Error('bad dir');
		return r;
	};
	const api = routes2({ safeDir, serve: async () => 'http://127.0.0.1:0/', emit: () => {}, replan: async () => ({ code: 0 }) });

	// Item 1: missing export job throws cleanly
	assert.throws(() => api['GET /api/v2/export/:id']({}, new URL('http://localhost:4173/api/v2/export/missing-job')), /not found/i);
	passed++;

	// Items 2 + 3 through POST /api/v2/ops dryRun: true
	const dryInvalid = await api['POST /api/v2/ops']({
		dir: projDir, dryRun: true, author: 'ai',
		ops: [{ op: 'add_clip', track: 'V2', at: 0, duration: 2, component: { component: 'Title', props: { text: 'Bad', nope: 1 }, box: { x: 0, y: 0, w: 50, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } }],
	}, new URL('http://localhost:4173/api/v2/ops')) as any;
	check(dryInvalid.applied === 0 && dryInvalid.notes[0].ok === false && dryInvalid.notes[0].message.includes('nope'), 'POST /api/v2/ops dryRun rejects unknown component prop');

	// Seed a clip then check dryRun overwrite warning
	const seedRes = await api['POST /api/v2/ops']({
		dir: projDir, dryRun: false, author: 'ai',
		ops: [{ op: 'add_clip', track: 'V2', at: 0, duration: 5, component: { component: 'Title', props: { text: 'Base' }, box: { x: 0, y: 0, w: 50, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } }],
	}, new URL('http://localhost:4173/api/v2/ops')) as any;
	check(seedRes.applied === 1, 'seeded clip via POST /api/v2/ops');
	const revBeforeDry = seedRes.rev;

	const dryWarn = await api['POST /api/v2/ops']({
		dir: projDir, dryRun: true, author: 'ai',
		ops: [{ op: 'add_clip', track: 'V2', at: 2, duration: 3, component: { component: 'Title', props: { text: 'Overlap' }, box: { x: 0, y: 0, w: 50, h: 20, rotation: 0 }, space: 'screen', enter: { preset: 'none', direction: 'center', durationFrames: 0 } } }],
	}, new URL('http://localhost:4173/api/v2/ops')) as any;
	check(dryWarn.rev === revBeforeDry && dryWarn.notes[0].ok && dryWarn.notes[0].message.includes('trimmed 1 overlapping clip'), `POST /api/v2/ops dryRun returns overwrite warning without committing (${dryWarn.notes[0].message})`);

	// Item 5a: POST /api/v2/library with & without addItem
	const catalog = sfxCatalog();
	if (catalog.length >= 2) {
		const libNoAdd = await api['POST /api/v2/library']({ dir: projDir, kind: 'sfx', id: catalog[0].id }, new URL('http://localhost:4173/api/v2/library')) as any;
		check(libNoAdd.path && !libNoAdd.itemId && existsSync(path.join(projDir, libNoAdd.path)), 'library without addItem copies file without creating Item');

		const libAdd = await api['POST /api/v2/library']({ dir: projDir, kind: 'sfx', id: catalog[1].id, addItem: true }, new URL('http://localhost:4173/api/v2/library')) as any;
		check(typeof libAdd.itemId === 'string' && libAdd.added === true && existsSync(path.join(projDir, libAdd.path)), `library addItem:true created item ${libAdd.itemId}`);

		const libAgain = await api['POST /api/v2/library']({ dir: projDir, kind: 'sfx', id: catalog[1].id, addItem: true }, new URL('http://localhost:4173/api/v2/library')) as any;
		check(libAgain.itemId === libAdd.itemId && libAgain.added === false, 'library addItem:true is idempotent for existing path');
	}

	// Item 5b: POST /api/v2/import scans user subfolders, honors explicit media/sfx paths, ignores _thumbs/_proxies
	writeSineWav(path.join(projDir, 'media', 'broll', 'room-tone.wav'), 48000, 1, 1.0);
	writeSineWav(path.join(projDir, 'media', 'sfx', 'custom-beep.wav'), 48000, 1, 0.5);
	writeSineWav(path.join(projDir, 'media', '_thumbs', 'ignore-me.wav'), 16000, 1, 0.5);
	writeSineWav(path.join(projDir, 'media', '_proxies', 'ignore-me-too.wav'), 16000, 1, 0.5);

	const impDefault = await api['POST /api/v2/import']({ dir: projDir }, new URL('http://localhost:4173/api/v2/import')) as any;
	check(impDefault.added === 1, `default import added user subfolder file only (added=${impDefault.added})`);
	const importedPaths = (impDefault.project.items as Array<{ path?: string }>).map((i) => i.path);
	check(importedPaths.includes('media/broll/room-tone.wav'), 'default import included media/broll/room-tone.wav');
	check(!importedPaths.some((x) => x?.includes('_thumbs') || x?.includes('_proxies')), 'import never imports _thumbs or _proxies');

	const impSfx = await api['POST /api/v2/import']({ dir: projDir, paths: ['media/sfx/custom-beep.wav'] }, new URL('http://localhost:4173/api/v2/import')) as any;
	check(impSfx.added === 1 && impSfx.ids.length === 1, 'explicit paths import works for media/sfx/custom-beep.wav');
	const sfxItem = (impSfx.project.items as Array<{ id: string; path?: string; duration?: number }>).find((i) => i.id === impSfx.ids[0]);
	check(sfxItem?.path === 'media/sfx/custom-beep.wav' && (sfxItem?.duration ?? 0) > 0.4, `imported subfolder item has real duration (${sfxItem?.duration})`);

	// ------------------------------------------------------------------ 5. cls_sidecar.asr 48 kHz & stereo resampling (Item 6)
	const wav48 = path.join(TMP_DIR, 'qa-asr-48k.wav');
	const wav44Stereo = path.join(TMP_DIR, 'qa-asr-44k-stereo.wav');
	const wav15kAlias = path.join(TMP_DIR, 'qa-asr-48k-15khz.wav');
	writeSineWav(wav48, 48000, 1, 1.0, 440, 0.5);
	writeSineWav(wav44Stereo, 44100, 2, 1.0, 440, 0.5);
	writeSineWav(wav15kAlias, 48000, 1, 1.0, 15000, 0.5);

	try {
		const pyScript = [
			'import json, numpy as np; from pathlib import Path; from cls_sidecar.asr import read_wav_mono16k, transcribe',
			`a48 = read_wav_mono16k(Path(${JSON.stringify(wav48)}))`,
			`a44 = read_wav_mono16k(Path(${JSON.stringify(wav44Stereo)}))`,
			`aal = read_wav_mono16k(Path(${JSON.stringify(wav15kAlias)}))`,
			'assert a48.dtype == np.float32 and a48.ndim == 1 and len(a48) == 16000, f"48k shape {a48.shape} {a48.dtype}"',
			'assert a44.dtype == np.float32 and a44.ndim == 1 and abs(len(a44) - 16000) <= 2, f"44k shape {a44.shape}"',
			'rms48 = float(np.sqrt(np.mean(a48 ** 2))); rms44 = float(np.sqrt(np.mean(a44 ** 2))); rms_al = float(np.sqrt(np.mean(aal ** 2)))',
			'assert 0.30 < rms48 < 0.40 and 0.30 < rms44 < 0.40, f"unexpected rms: {rms48}, {rms44}"',
			'assert rms_al < rms48 * 0.05, f"15 kHz tone not attenuated enough: {rms_al} vs {rms48}"',
			`tr = transcribe(Path(${JSON.stringify(wav48)}), use_gpu=False, quantization="int8")`,
			'assert tr["audio_seconds"] == 1.0, tr',
			'print(json.dumps({"len48": len(a48), "len44": len(a44), "rms48": round(rms48, 4), "rms44": round(rms44, 4), "rms_alias": round(rms_al, 6), "asr_secs": tr["audio_seconds"]}))',
		].join('\n');

		const py = spawnSync('uv', ['run', '--no-sync', 'python', '-c', pyScript], {
			cwd: SIDECAR_DIR,
			env: { ...process.env, CLS_OFFLINE: '1', HF_HUB_OFFLINE: '1', TEMP: TMP_DIR, TMP: TMP_DIR },
			encoding: 'utf8',
			timeout: 120000,
			windowsHide: true,
		});
		check(py.status === 0, `cls_sidecar.asr 48kHz check exited ${py.status}: ${py.stderr || py.stdout}`);
		rmSync(wav48, { force: true });
		rmSync(wav44Stereo, { force: true });
		rmSync(wav15kAlias, { force: true });
	} finally {
		rmSync(wav48, { force: true });
		rmSync(wav44Stereo, { force: true });
		rmSync(wav15kAlias, { force: true });
	}
} finally {
	rmSync(projDir, { recursive: true, force: true });
}

console.log(`agent-api: ${passed} checks passed`);
