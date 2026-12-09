import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { getLook } from '../../engine/src/look/looks.js';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { Project, activeSequence } from '@cls/engine/src/seq/schema';
import { DEVICES } from '../shared/devices';
import { intentDescriptions } from '../shared/intents';
import { applySeqOps } from '../shared/seqops';
import { composeStyle, DEFAULT_STYLE, projectStyleProfile, StyleInputs, StylePlan, StyleProfile, StyleTrait, type StyleCatalogue } from '../shared/style';
import { generateStyles } from '../scripts/gen-styles.mjs';
import { loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, studioRevision } from '../server/studio';
import { COMBO_BY_ID, compileComboOps } from '../src/pro/combos';
import { focusOps, zoomOps } from '../src/pro/quick';

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const draftFiles = (kind: string) => {
	const dir = `docs/style/drafts/${kind}`;
	return readdirSync(path.join(root, dir)).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(read(`${dir}/${file}`)));
};
const presets = draftFiles('presets').map((data) => StyleProfile.parse(data));
const traits = draftFiles('traits').map((data) => StyleTrait.parse(data));
const catalogue: StyleCatalogue = {
	presets: Object.fromEntries([...presets, DEFAULT_STYLE].map((data) => [data.id, data])),
	traits: Object.fromEntries(traits.map((data) => [data.id, data])),
};
const region = { x: 25, y: 25, w: 30, h: 20 };
const cameraClip = (project: Project) => activeSequence(project).videoTracks.flatMap((track) => track.clips)
	.flatMap((clip) => clip.effects).find((effect) => effect.type === 'zoom')!;

test('schemas reject malformed profiles, plans, device parameters, and patch paths', () => {
	assert.throws(() => StyleProfile.parse({ ...DEFAULT_STYLE, version: 2 }), /Invalid input/);
	assert.throws(() => StyleProfile.parse({ ...DEFAULT_STYLE, devices: { zoom_hold: { weight: 1, recipe: { unknown: true } } } }), /Unrecognized key/);
	assert.throws(() => StyleProfile.parse({ ...DEFAULT_STYLE, fit: { ...DEFAULT_STYLE.fit, lengthSec: [3, 2] } }), /ascending/);
	assert.throws(() => StyleTrait.parse({ ...traits[0], patch: { 'look.fontBody': 'Inter' } }), /Unrecognized key/);
	assert.throws(() => StylePlan.parse({ sections: [{ kind: 'intro', startSec: 2, endSec: 1, visualsPerMin: [4, 7], devices: [] }], music: 'none', captions: 'line', transitions: 'cut', summary: [] }), /Section must end/);
	assert.throws(() => StyleInputs.parse({ preset: 'chumps-lab', traits: Array(5).fill('camera-slow-push') }), /Too big/);
	assert.throws(() => StyleInputs.parse({ preset: 'chumps-lab', knobs: Array(11).fill({ path: 'camera.zoom.inFrames', value: 10 }) }), /Too big/);
});

test('generated indexes and Python schema are current; both look lookups retain their tokens', () => {
	generateStyles(true);
	assert.deepEqual(getLook('footage-first'), JSON.parse(read('engine/src/look/looks/footage-first.json')));
	assert.deepEqual(getLook('terminal-noir'), JSON.parse(read('engine/src/look/looks/terminal-noir.json')));
	assert.equal(getLook('unknown'), getLook('footage-first'));
	assert.equal(getLook('constructor'), getLook('footage-first'));
});

test('every device catalogue binding names an available intent, component, or combo', () => {
	for (const device of Object.values(DEVICES)) {
		assert.equal(DEVICES[device.id], device);
		for (const intent of device.intents ?? []) assert.ok(Object.hasOwn(intentDescriptions, intent), intent);
		for (const component of device.components ?? []) assert.ok(Object.hasOwn(REGISTRY, component), component);
		for (const combo of device.combos ?? []) assert.ok(Object.hasOwn(COMBO_BY_ID, combo), combo);
	}
	for (const id of ['jump_cut', 'silence_trim', 'face_punch_in', 'broll_cutaway'] as const) assert.equal(DEVICES[id].status, 'planned');
});

test('every research preset and trait validates and composes without promoting drafts', () => {
	assert.ok(presets.length >= 39);
	assert.ok(traits.length >= 52);
	for (const preset of presets) {
		const ownDraft = { ...catalogue, presets: { ...catalogue.presets, [preset.id]: preset } };
		assert.deepEqual(composeStyle({ preset: preset.id }, ownDraft), { ...preset, basedOn: preset.id });
		for (const trait of traits) assert.equal(composeStyle({ preset: preset.id, traits: [trait.id] }, ownDraft).id, preset.id);
	}
	for (const trait of traits) for (const id of trait.conflicts) assert.ok(catalogue.traits[id], `${trait.id} conflicts with missing ${id}`);
});

test('two-preset mix interpolates numbers and keeps dominant categories for common footage', () => {
	const main = StyleProfile.parse({ ...DEFAULT_STYLE, footage: ['screen', 'broll'] });
	const other = StyleProfile.parse({ ...catalogue.presets['calm-educator'], footage: ['screen', 'talking-head'] });
	const data = { ...catalogue, presets: { [main.id]: main, [other.id]: other } };
	const mixed = composeStyle({ preset: main.id, mix: { preset: other.id, weight: 0.4 } }, data);
	assert.equal(mixed.camera.zoom.inFrames, 13);
	assert.equal(mixed.fit.energy, main.fit.energy + (other.fit.energy - main.fit.energy) * 0.4);
	assert.equal(mixed.look, main.look);
	assert.equal(mixed.text.captions.mode, main.text.captions.mode);
	assert.equal(mixed.basedOn, main.id);
	assert.deepEqual(mixed.footage, ['screen']);
	assert.throws(() => composeStyle({ preset: main.id, mix: { preset: other.id, weight: 0.41 } }, data), /Too big/);
	assert.throws(() => composeStyle({ preset: main.id, mix: { preset: main.id, weight: 0.2 } }, data), /different style presets/);
	const mismatch = { ...data, presets: { ...data.presets, [other.id]: { ...other, footage: ['gameplay' as const] } } };
	assert.throws(() => composeStyle({ preset: main.id, mix: { preset: other.id, weight: 0.4 } }, mismatch), /same footage/);
});

test('trait order, conflicts, knob validation, and section rules are enforced by composition', () => {
	const first = StyleTrait.parse({ ...traits[0], id: 'test-first', sectionSafe: true, conflicts: [], patch: { 'copy.humor': 0.25 } });
	const second = StyleTrait.parse({ ...first, id: 'test-second', patch: { 'copy.humor': 0.75 } });
	const conflict = StyleTrait.parse({ ...first, id: 'test-conflict', conflicts: [first.id] });
	const unsafe = StyleTrait.parse({ ...first, id: 'test-unsafe', patch: { 'text.captions.mode': 'pop' } });
	const data = { ...catalogue, traits: { ...catalogue.traits, ...Object.fromEntries([first, second, conflict, unsafe].map((x) => [x.id, x])) } };
	const inputs = { preset: DEFAULT_STYLE.id, traits: [first.id, second.id] };
	assert.equal(composeStyle(inputs, data).copy.humor, 0.75);
	assert.equal(composeStyle({ ...inputs, traits: [...inputs.traits].reverse() }, data).copy.humor, 0.25);
	const knobs = [{ path: 'copy.humor', value: 450 }, { path: 'camera.zoom.inFrames', value: 21.8 }, { path: 'sound.sfx.levelDb', value: -200 }] as const;
	const result = composeStyle({ ...inputs, knobs: [...knobs] }, data);
	assert.equal(result.copy.humor, 1);
	assert.equal(result.sound.sfx.levelDb, -96);
	assert.equal(result.camera.zoom.inFrames, 22);
	assert.deepEqual(composeStyle({ ...inputs, knobs: [...knobs] }, data), result);
	assert.equal(DEFAULT_STYLE.camera.zoom.inFrames, 6);
	for (const ids of [[first.id, conflict.id], [conflict.id, first.id], [first.id, first.id]]) {
		assert.throws(() => composeStyle({ preset: DEFAULT_STYLE.id, traits: ids }, data), /Conflicting style traits/);
	}
	assert.throws(() => composeStyle({ preset: 'constructor' }, data), /Unknown style preset/);
	assert.throws(() => composeStyle({ ...inputs, traits: ['missing-trait'] }, data), /Unknown style trait/);
	assert.throws(() => composeStyle({ ...inputs, knobs: [{ path: 'copy.humor', value: true }] }, data), /expected number/);
	assert.throws(() => composeStyle({ preset: DEFAULT_STYLE.id, sectionTraits: { intro: [unsafe.id] } }, data), /cannot change within a section/);
	assert.throws(() => composeStyle({ preset: DEFAULT_STYLE.id, traits: [first.id], sectionTraits: { intro: [conflict.id] } }, data), /Conflicting style traits/);
	const sections = { preset: DEFAULT_STYLE.id, traits: [first.id], sectionTraits: { intro: [second.id] } };
	assert.equal(composeStyle(sections, data).copy.humor, 0.25);
	assert.equal(composeStyle(sections, data, 'intro').copy.humor, 0.75);
	assert.equal(composeStyle(sections, data, 'demo').copy.humor, 0.25);
});

test('the default profile records the planner, compiler, and Quick Effects constants', () => {
	const baseline = DEFAULT_STYLE.baseline!;
	const planner = read('sidecar/src/cls_sidecar/planner.py');
	const compiler = read('sidecar/src/cls_sidecar/compiler.py');
	assert.equal(baseline.planner.prompt, /^STYLE = """([\s\S]*?)"""/m.exec(planner)?.[1]);
	assert.deepEqual(baseline.planner.rates, JSON.parse(/^RATE = (\{[^}]+\})/m.exec(planner)![1]));
	assert.equal(DEFAULT_STYLE.pacing.leadSec, Number(/^LEAD = ([\d.]+)/m.exec(compiler)?.[1]));
	assert.equal(baseline.compiler.safePct, Number(/^SAFE_PCT = ([\d.]+)/m.exec(compiler)?.[1]));
	const [, textCover, busy] = /^MAX_TEXT_COVER, MAX_BUSY = ([\d.]+), ([\d.]+)/m.exec(compiler)!;
	assert.equal(baseline.compiler.maxTextCover, +textCover);
	assert.equal(baseline.compiler.maxBusy, +busy);
	assert.equal(baseline.compiler.duplicateGapSec, Number(/abs\(pt - at\) < ([\d.]+)/.exec(compiler)?.[1]));
	assert.equal(baseline.compiler.maxZoomHoldSec, Number(/stop = min\([^\n]+, zat \+ ([\d.]+)\)/.exec(compiler)?.[1]));
	assert.equal(baseline.compiler.maxLabelHoldSec, Number(/hold = round\(min\(([\d.]+), seen1/.exec(compiler)?.[1]));
	assert.equal(baseline.compiler.sfx.dedupSec, Number(/abs\(c\["at"\] - at\) < ([\d.]+)/.exec(compiler)?.[1]));
	for (const [edge, time] of [['zoomIn', 'zs'], ['zoomOut', 'z_out']] as const) {
		const [, role, volume] = new RegExp(`_add_sfx\\("([^"]+)", ${time}, ([\\d.]+),`).exec(compiler)!;
		assert.deepEqual(baseline.compiler.sfx[edge], { role, volume: +volume, delaySec: 0 });
	}
	const layerBlock = /LAYER_SFX = (\{[\s\S]*?\})/.exec(compiler)![1];
	const specs = [...layerBlock.matchAll(/"([^"]+)": \("([^"]+)", ([\d.]+), ([\d.]+)\)/g)];
	assert.deepEqual(baseline.compiler.sfx.layer, Object.fromEntries(specs.map(([, component, role, volume, delay]) => [component, { role, volume: +volume, delaySec: +delay }])));
	assert.deepEqual(baseline.compiler.sfx.moodRoles, JSON.parse(/MOOD_SFX = (\{.*\})/.exec(compiler)![1]));
	assert.deepEqual([DEFAULT_STYLE.camera.zoom.inFrames, DEFAULT_STYLE.camera.zoom.outFrames], [6, 10]);
	for (const [id, expected] of Object.entries(baseline.quick.zoomCues)) {
		const steps = COMBO_BY_ID[id].steps;
		const current = steps.flatMap((step) => step.kind === 'sfx' && typeof step.at !== 'number' && step.at.stepId === 'cam'
			? [{ role: step.role, edge: step.at.edge, offsetFrames: step.at.offsetFrames, volumeDb: step.volumeDb }] : []);
		assert.deepEqual(current, expected, id);
	}
});

test('Quick Effects use a silent calm recipe and preserve Chumps Lab combo cues', () => {
	const old = emptyProject('style-test', 1920, 1080, 30);
	assert.equal(projectStyleProfile(old), DEFAULT_STYLE);
	const seq = activeSequence(old);
	const input = { preset: 'calm-educator', traits: [], knobs: [] };
	const profile = composeStyle(input, catalogue);
	const calm = Project.parse({ ...old, style: { inputs: input, profile, reasons: [] } });
	const { ops, cues } = compileComboOps(calm, seq, COMBO_BY_ID['zoom-whoosh'], { time: 2, region }, () => assert.fail('silent combo requested sound'));
	assert.deepEqual(cues, []);
	const standalone = applySeqOps(calm, zoomOps(calm, seq, 2, 2.5, region));
	const zoom = cameraClip(applySeqOps(calm, ops).project);
	assert.deepEqual({ ...zoom.params }, { ...cameraClip(standalone.project).params, tilt: 0 });
	assert.equal(zoom.params.inFrames, 24);
	assert.equal(zoom.params.motionBlur, false);
	assert.ok((zoom.params.to as number[])[2] > region.w / 100);
	assert.equal(cameraClip(applySeqOps(calm, focusOps(calm, seq, 'spotlight', 2, region)).project).params.inFrames, 24);
	const explicit = applySeqOps(old, [{ op: 'set_style', style: { inputs: { preset: DEFAULT_STYLE.id } } }]).project;
	for (const id of Object.keys(COMBO_BY_ID)) {
		const combo = COMBO_BY_ID[id];
		const g = { time: 2, region };
		assert.deepEqual(compileComboOps(explicit, seq, combo, g, () => null).cues, compileComboOps(old, seq, combo, g, () => null).cues, id);
	}
});

test('set_style composes through the op, persists once, and round-trips undo and redo', () => {
	const parent = process.env.CLS_STYLE_QA_ROOT ?? 'D:/ChumpsLabStudio/projects';
	const dir = mkdtempSync(path.join(parent, '_qa-style-core-'));
	const old = emptyProject('style-undo', 1920, 1080, 30);
	writeFileSync(path.join(dir, 'studio.json'), JSON.stringify(old));
	const rejected = applySeqOps(old, [{ op: 'set_style', style: { inputs: { preset: 'made-up' } } }]);
	assert.equal(rejected.notes[0].ok, false);
	assert.deepEqual(rejected.project, old);
	const result = applySeqOps(old, [{ op: 'set_style', style: { inputs: { preset: DEFAULT_STYLE.id, knobs: [{ path: 'camera.zoom.inFrames', value: 28 }] }, reasons: ['Slow push'] } }]);
	assert.equal(result.notes[0].ok, true);
	assert.equal(result.project.style?.profile.camera.zoom.inFrames, 28);
	assert.deepEqual(result.project.sequences, old.sequences);
	const saved = saveStudio(dir, result.project, old, studioRevision(dir)!, 'user', 'Set style');
	assert.equal(saved.entry?.patch.length, 1);
	const current = loadStudio(dir).project;
	assert.equal(current.style?.inputs.knobs[0].value, 28);
	const undone = stepStudioHistory(current, restoreStudioHistory(dir), 'undo')!;
	assert.deepEqual(undone, old);
	saveStudio(dir, undone, current, saved.version, 'user', 'Undo style', 'undo');
	const redone = stepStudioHistory(undone, restoreStudioHistory(dir), 'redo');
	assert.deepEqual(redone, current);
	assert.deepEqual(applySeqOps(current, [{ op: 'set_style', style: null }]).project, old);
});
