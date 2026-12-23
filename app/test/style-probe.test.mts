// "Make it look like this video": measurement → style, and the upload that is thrown away.   node ../node_modules/tsx/dist/cli.mjs test/style-probe.test.mts   (from app/)
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { composeStyle, STYLE_CATALOGUE } from '../shared/style';
import { resolveAppPaths } from '../shared/app-paths';
import { distanceTo, matchProbe, ProbeReport, receiveReference } from '../server/style-probe';

type Change = { [K in keyof ProbeReport]?: Partial<ProbeReport[K]> | null };
const report = (c: Change = {}): ProbeReport => {
	const base = {
		video: { seconds: 400, width: 1920, height: 1080, fps: 30, measured: 240 }, changes: { perMin: 37, opening: 46, cutsPerMin: 15, longest: 9, typical: 1.6, confidence: 0.95 },
		zooms: { perMin: 3, seconds: 0.2, scale: 1.3, slowPerMin: 0, confidence: 0.6 }, colour: { colours: [], brightness: 0.25, dark: true, saturation: 0.3, accent: '#f07a30', vivid: 0.05, confidence: 0.8 },
		captions: { mode: 'none', share: 0, confidence: 0.7 }, text: { words: 30, frames: 48 }, sound: { lufs: -14.2, speech: 0.7, music: true, musicDb: -24, onChange: 0.7, confidence: 0.75 },
	};
	return ProbeReport.parse(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, c[k as keyof Change] === null ? null : { ...v, ...c[k as keyof Change] }])));
};
const first = (c: Change = {}, about?: string) => matchProbe(report(c), about ? { messages: [about] } : undefined);

// ---- the five videos the first styles were modelled on (docs/effects/research.md): the numbers of the probe
assert.ok(['tech-fast-explainer', 'comedy-roast'].includes(first().inputs.preset), 'Fireship');
assert.ok(['chumps-lab', 'tech-fast-explainer'].includes(first({ changes: { perMin: 67, opening: 86 }, zooms: { perMin: 6.3, seconds: 0.27 }, colour: { accent: '#c8942d' } }).inputs.preset), 'Chumps Lab');
const chess = { changes: { perMin: 6, opening: 20, cutsPerMin: 3 }, zooms: { perMin: 0.1, seconds: null, scale: null, confidence: 0.3 }, colour: { accent: '#6b8f2b', brightness: 0.4 }, sound: { onChange: 0.3 } };
assert.ok([first(chess), ...first(chess).alternatives].some((o) => o.inputs.preset === 'gaming-strategy'), 'bog');
assert.equal(first(chess, 'my chess video, a challenge run').inputs.preset, 'gaming-strategy', 'what the own video is about decides between equals');

// ---- phones, captions, sound, camera
const phone = first({ video: { width: 1080, height: 1920 }, changes: { perMin: 44 }, captions: { mode: 'pop', share: 0.8, position: 'middle', words: 2, confidence: 0.9 } });
assert.ok(STYLE_CATALOGUE.presets[phone.inputs.preset]!.fit.aspects.includes('9:16'), phone.inputs.preset); assert.equal(phone.brief.aspect, '9:16');
assert.notEqual(STYLE_CATALOGUE.presets[first({ changes: { perMin: 44 } }).inputs.preset]!.family, 'short', 'no phone style for a landscape video');
for (const mode of ['none', 'line', 'pop'] as const) {
	const m = first({ captions: { mode, share: 0.7, position: 'bottom', words: mode === 'pop' ? 2 : 7, confidence: 0.9 } }), s = composeStyle(m.inputs).text.captions;
	assert.equal(s.mode === 'none', mode === 'none', `${mode} → ${m.inputs.preset} ${s.mode}`); if (mode !== 'none') assert.equal(s.mode === 'pop', mode === 'pop');
}
assert.equal(composeStyle(first({ captions: { mode: 'line', share: 0.7, position: 'top', words: 7, confidence: 0.9 } }).inputs).text.captions.position, 'top');
assert.equal(composeStyle(first({ sound: { music: false, musicDb: -58 } }).inputs).sound.music.presence, 'none', 'no music there, no music here');
assert.equal(composeStyle(first({ zooms: { perMin: 5, seconds: 0.9 } }).inputs).camera.zoom.inFrames, 27, 'zooms take as long as there');
assert.equal(first({ sound: null }).measured.find((m) => m.label === 'Music')!.value, 'no sound');
assert.match(first({ captions: undefined }).measured.find((m) => m.label === 'Captions')?.value ?? '', /none|not checked/);
const silent = matchProbe(ProbeReport.parse({ ...report(), captions: undefined, text: undefined })); assert.match(silent.measured.find((m) => m.label === 'Captions')!.value, /not checked/);

// ---- any measurement gives a valid style, and the nearest one comes first
for (const perMin of [0.5, 3, 9, 18, 33, 70]) for (const bright of [0.1, 0.5, 0.9]) for (const mode of ['none', 'line', 'pop'] as const) {
	const r = report({ changes: { perMin }, colour: { brightness: bright, dark: bright < 0.42, accent: bright > 0.6 ? null : '#3377ff' }, captions: { mode, share: 0.6, position: 'middle', words: 4, confidence: 0.8 } }), m = matchProbe(r);
	for (const o of [m, ...m.alternatives]) composeStyle(o.inputs);
	assert.ok(distanceTo(STYLE_CATALOGUE.presets[m.inputs.preset]!, r) <= distanceTo(STYLE_CATALOGUE.presets[m.alternatives[0].inputs.preset]!, r) + 1e-9);
	assert.equal(new Set([m, ...m.alternatives].map((o) => o.inputs.preset)).size, 3); assert.match(m.why, /times a minute/); assert.ok(m.inputs.traits.length <= 4 && m.inputs.knobs.length <= 10);
}

// ---- a file that is handed over goes to the cache, only if it is a video
const folder = path.join(resolveAppPaths().cacheDir, 'reference'), upload = (name: string) => receiveReference(name, Readable.from([Buffer.from('1234')]) as never);
const { reference } = await upload('My Holiday & ../../x.mp4'); assert.match(reference, /^[\w-]+\.mp4$/); assert.ok(existsSync(path.join(folder, reference)));
(await import('node:fs')).rmSync(path.join(folder, reference)); const before = readdirSync(folder).length;
await assert.rejects(upload('notes.txt'), /not a video/); assert.equal(readdirSync(folder).length, before);
console.log('Style from a video: all checks passed');
process.exit(0);
