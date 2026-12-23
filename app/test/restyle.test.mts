import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, allTracks, type Clip, type Project } from '@cls/engine/src/seq/schema';
import { autoEditSnapshot, compileAutoEdit } from '../server/auto-edit';
import { previewIntentStep } from '../server/intent-compiler';
import { assertStyleSpacing, resolveStylePlan, stylePlanDraft, verifyStylePlan } from '../server/style-plan';
import { restyleProject } from '../server/style-restyle';
import { loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, writeStudio } from '../server/studio';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { DEFAULT_STYLE } from '../shared/style';

const testRoot = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache', 'style-pipeline');
mkdirSync(testRoot, { recursive: true });
const dir = mkdtempSync(path.join(testRoot, '_qa-restyle-'));
writeFileSync(path.join(dir, 'words.json'), JSON.stringify({ words: [
	{ text: 'Loops in code.', start: 3, end: 4 }, { text: 'A second example.', start: 10, end: 11 },
	{ text: 'Look at the result.', start: 17, end: 18 }, { text: 'Done.', start: 24, end: 25 },
] }));

function apply(project: Project, ops: SeqOp[]) {
	const result = applySeqOps(project, ops);
	assert.ok(result.notes.every((note) => note.ok), result.notes.map(({ message }) => message).join('\n'));
	return result.project;
}
const entries = (project: Project) => allTracks(activeSequence(project)).flatMap(({ clips }) => clips);
const byDevice = (project: Project, device: Clip['meta']['device']) => entries(project).filter((clip) => clip.meta.device === device);
const zoomFrames = (entry: Clip) => entry.effects.find(({ type }) => type === 'zoom')?.params.inFrames;

let project = apply(emptyProject('Style QA', 1920, 1080, 30), [
	{ op: 'add_item', item: { id: 'foot', name: 'Footage', path: 'media/footage.mp4', kind: 'video', duration: 30, hasVideo: true } },
	{ op: 'place', itemId: 'foot', at: 0, video: 'V1', audio: null },
	{ op: 'add_item', item: { id: 'manual', name: 'Handmade matte', kind: 'color', color: '#ff0000' } },
	{ op: 'add_track', kind: 'video' },
	{ op: 'add_clip', track: 'V2', itemId: 'manual', name: 'Manual', at: 0, duration: 1 },
]);
const facts = { duration: 30, beats: [0, 8, 15, 22].map((at) => ({ at, topic: 'Code example', pacing: 'standard' as const })) };
const draft = stylePlanDraft(project, facts);
assert.deepEqual(draft.sections.map(({ kind, startSec, endSec }) => [kind, startSec, endSec]), [
	['intro', 0, 8], ['body', 8, 15], ['demo', 15, 22], ['outro', 22, 30],
]);
const plan = resolveStylePlan(project, facts, { sections: { intro: { band: 'regular', devices: ['zoom_hold'] } }, captions: 'none', music: 'none' });
assert.ok(plan.summary.length >= 3 && plan.summary.length <= 5);
verifyStylePlan(project, plan, 30);
assert.throws(() => verifyStylePlan(project, { ...plan, captions: 'pop' }, 30), /exceed/);
const section = plan.sections[0];
assert.throws(() => assertStyleSpacing(DEFAULT_STYLE, section, 'zoom_hold', 6, [{ device: 'zoom_hold', at: 3 }]), /more space/);
assert.throws(() => assertStyleSpacing(DEFAULT_STYLE, section, 'title', 3, []), /excludes/);

const version = writeStudio(dir, project);
const snapshot = autoEditSnapshot(dir);
const body = { version, evidence: snapshot.evidence, stylePlan: plan, steps: [
	{ id: 'zoom', edit: { intent: 'zoom_on', from: 'w0', target: 'region:center', duration: 2 } },
	{ id: 'excluded', edit: { intent: 'title', at: 'w0', text: 'Excluded device' } },
] };
const preview = await compileAutoEdit(dir, body);
assert.deepEqual(preview.accepted.map(({ id, device }) => [id, device]), [['zoom', 'zoom_hold']]);
assert.match(preview.issues[0].message, /outside the section style/);
assert.equal(loadStudio(dir).version, version);
await assert.rejects(compileAutoEdit(dir, body, true), /could not be reproduced/);
await compileAutoEdit(dir, { ...body, steps: body.steps.slice(0, 1) }, true);
const installed = loadStudio(dir);
assert.deepEqual(installed.project.style?.plan, plan);
assert.equal(byDevice(installed.project, 'zoom_hold')[0].start, 2.5);
assert.deepEqual(byDevice(installed.project, 'zoom_hold')[0].meta.intent, body.steps[0].edit);

project = installed.project;
for (const at of [10, 17]) {
	const prepared = await previewIntentStep(project, { intent: 'zoom_on', from: at, target: 'region:center', duration: 2 }, { dir });
	const confirmed = applySeqOps(project, prepared.ops, 'ai');
	assert.deepEqual(confirmed.project, prepared.project);
	project = ownCopy(confirmed.project);
}
byDevice(project, 'zoom_hold').find(({ start }) => start === 10)!.meta.locked = true;
// The next clip has template provenance and then receives a user's own adjustment through the normal ops path.
byDevice(project, 'zoom_hold').find(({ start }) => start === 17)!.meta.origin = 'template';
const generated = saveStudio(dir, project, installed.project, installed.version, 'ai', 'Two saved zooms');
const template = byDevice(project, 'zoom_hold').find(({ start }) => start === 17)!;
const edited = apply(project, [{ op: 'set_param', id: template.id, effect: 'zoom', param: 'inFrames', value: 15 }]);
const manual = saveStudio(dir, edited, project, generated.version, 'user', 'Fine-tune the template camera');
const baseline = loadStudio(dir).project;
const refreshed = await restyleProject(dir, baseline, { style: { inputs: {
	preset: 'chumps-lab', traits: [], knobs: [{ path: 'camera.zoom.inFrames', value: 26 }, { path: 'camera.zoom.motionBlur', value: false }],
} }, replan: false });
assert.equal(refreshed.redrawn.length, 1);
assert.equal(refreshed.skipped.length, 2);
const before = byDevice(baseline, 'zoom_hold')[0];
const after = byDevice(refreshed.project, 'zoom_hold')[0];
assert.equal(zoomFrames(before), 6);
assert.equal(zoomFrames(after), 26);
assert.equal(after.meta.intentGroup, before.meta.intentGroup);
assert.equal(after.effects.find(({ type }) => type === 'zoom')?.params.motionBlur, false);
for (const clip of entries(baseline).filter((clip) => clip.id !== before.id)) {
	assert.deepEqual(entries(refreshed.project).find(({ id }) => id === clip.id), clip);
}
assert.equal(loadStudio(dir).version, manual.version);
saveStudio(dir, refreshed.project, baseline, manual.version, 'ai', 'Restyle');
const loaded = loadStudio(dir).project;
assert.deepEqual(stepStudioHistory(loaded, restoreStudioHistory(dir), 'undo'), baseline);
console.log('Style plan bounds, native compilation, provenance, protected restyle, and one-step undo passed.');
