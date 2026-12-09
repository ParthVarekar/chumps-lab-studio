import assert from 'node:assert/strict';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, seqDuration, type SeqOp } from '../shared/seqops';
import { runIntentAssistant } from '../server/intent-assistant';
import { IntentError, previewIntentPlan } from '../server/intent-compiler';
import { intentCandidates, makeIntentContext } from '../server/intent-context';
import type { Ctx } from '../server/context';
import type { chatJson } from '../server/llm';

function setup(project: Project, ops: SeqOp[]) {
	const applied = applySeqOps(project, ops);
	assert.ok(applied.notes.every((note) => note.ok), applied.notes.map((note) => note.message).join('\n'));
	return applied.project;
}

const project = setup(emptyProject('Intent tests', 1920, 1080, 30), [
	{ op: 'add_item', item: { id: 'foot', name: 'Footage', path: 'media/footage.mp4', kind: 'video', duration: 20, hasVideo: true, width: 1920, height: 1080 } },
	{ op: 'add_item', item: { id: 'voice', name: 'Voice', path: 'media/narration.m4a', kind: 'audio', duration: 20, hasAudio: true } },
	{ op: 'place', at: 0, itemId: 'foot', video: 'V1', audio: null },
	{ op: 'place', at: 0, itemId: 'voice', video: null, audio: 'A1' },
	{ op: 'add_clip', at: 0, track: 'V2', duration: 8, component: { component: 'Header', box: { x: 8, y: 8, w: 36, h: 10 }, space: 'screen', props: { text: 'Existing header' }, enter: { preset: 'cut' } } },
]);
const box = { x: 35, y: 42, w: 25, h: 8 };
const context: Ctx = {
	words: [{ text: 'Loops', start: 0.5, end: 1 }, { text: 'repeat', start: 8, end: 9 }, { text: 'work', start: 9.1, end: 10 }],
	ocr: [{ id: 'oEarly', text: 'File menu', from: 0, to: 2, rect: box }, { id: 'oCode', text: 'for (int x = 0; x < 5; x++)', from: 7, to: 11, rect: box }],
	ocrStep: 0.5, motion: [],
};
const settings = { dir: '', context, time: 8 };
const base = activeSequence(project);
const originalHeader = base.videoTracks[1].clips[0];

const cutTitle = await previewIntentPlan(project, { steps: [{ intent: 'cut', at: 'w1' }, { intent: 'title', text: 'Loops', at: 4, duration: 2 }] }, settings);
assert.deepEqual(cutTitle.ops.map((op) => op.op), ['razor', 'add_clip']);
const cutSequence = activeSequence(cutTitle.project);
assert.deepEqual(cutSequence.videoTracks[0].clips.map((clip) => [clip.start, clip.duration]), [[0, 8], [8, 12]]);
assert.deepEqual(cutSequence.videoTracks[1].clips[0], originalHeader);
assert.equal(seqDuration(cutSequence), 20);

const ripple = await previewIntentPlan(project, { steps: [{ intent: 'remove_silences', min_gap: 2 }, { intent: 'captions' }] }, settings);
assert.ok(seqDuration(activeSequence(ripple.project)) < 14);
assert.ok(makeIntentContext(ripple.project, context).words.find((word) => word.id === 'w1')!.start < 1.5);
assert.deepEqual(activeSequence(ripple.project).captionTracks[0].segments.map(({ text }) => text), ['Loops repeat work']);

const locked = setup(project, [{ op: 'set_track', id: 'V1', locked: true }]);
await assert.rejects(previewIntentPlan(locked, { steps: [{ intent: 'cut', track: 'V1', at: 8 }] }, settings), /locked/);
await assert.rejects(previewIntentPlan(locked, { steps: [{ intent: 'remove', from: 2, to: 3 }] }, settings), /coverage would remain/);
await assert.rejects(previewIntentPlan(project, { steps: [{ intent: 'zoom_on', from: 8, target: 'oEarly' }] }, settings), /off screen/);
await assert.rejects(previewIntentPlan(project, { steps: [{ intent: 'title', at: 18, text: 'One two three four five six seven eight nine' }] }, settings), /too short/);
await assert.rejects(previewIntentPlan(project, { steps: [{ intent: 'marker', name: 'Keep', at: 4 }, { intent: 'cut', at: 0 }] }, settings), (error) => error instanceof IntentError && error.step === 1);
assert.equal(base.markers.length, 0);

const splitFootage = setup(project, [{ op: 'razor', at: 8, ids: [base.videoTracks[0].clips[0].id] }]);
await assert.rejects(previewIntentPlan(splitFootage, { steps: [{ intent: 'speed', clip_id: base.videoTracks[0].clips[0].id, factor: 1.5 }] }, settings), /new gap/);
const withMusic = setup(project, [
	{ op: 'add_item', item: { id: 'song', name: 'Music', kind: 'audio', duration: 20, hasAudio: true } },
	{ op: 'place', at: 0, itemId: 'song', video: null, audio: 'A2' },
]);
const ducked = await previewIntentPlan(withMusic, { steps: [{ intent: 'duck_music', under: 'A1', music: 'A2' }] }, settings);
const musicLevel = activeSequence(ducked.project).audioTracks[1].clips[0].effects.find((effect) => effect.type === 'volume')?.params.level;
assert.ok(Math.abs(valueAt<number>(musicLevel, 0.75, 0) + 14) < 0.01);
assert.equal(valueAt<number>(musicLevel, 4, 0), 0);
const withCaptions = setup(project, [{ op: 'set_captions', segments: [{ start: 0, end: 3, text: 'Existing caption' }] }]);
const replaced = await previewIntentPlan(withCaptions, { steps: [{ intent: 'captions', from: 0.5, until: 1 }] }, settings);
assert.deepEqual(activeSequence(replaced.project).captionTracks[0].segments.map(({ id: _id, ...segment }) => segment), [
	{ start: 0, end: 0.5, text: 'Existing caption' },
	{ start: 0.5, end: 1, text: 'Loops' },
	{ start: 1, end: 3, text: 'Existing caption' },
]);

const combo = { steps: [{ intent: 'combo', recipe: 'zoom-whoosh', at: 4, target: 'region:center' }] };
const compiledCombo = await previewIntentPlan(project, combo, settings);
assert.deepEqual(compiledCombo.ops, (await previewIntentPlan(project, combo, settings)).ops);
assert.match(compiledCombo.summaries[0], /import sounds/);

const intentContext = makeIntentContext(project, context, 8);
assert.deepEqual(intentCandidates(intentContext, 'Spotlight the upper left at 8 seconds.', [], 8, ['spotlight']).choices.targets, ['region:top-left']);
const codeChoices = intentCandidates(intentContext, 'Zoom in on the code here.', [], 8, ['zoom_on']).choices;
assert.deepEqual(codeChoices.targets, ['oCode']);
assert.equal(codeChoices.focusAtPlayhead, true);
const sharedCut = intentCandidates(intentContext, 'Split V1 at 4 seconds and add a marker there called Chapter.', [], 8, ['cut', 'marker']).choices;
assert.deepEqual([sharedCut.cutAt, sharedCut.cutTrack, sharedCut.markerAt], [4, 'V1', 4]);
assert.equal(intentCandidates(intentContext, 'Blur the entire clip a little.', [], 8, ['blur']).choices.wholeClipBlur, true);
assert.equal(intentCandidates(intentContext, 'Blur the footage at 8 seconds.', [], 8, ['blur']).choices.wholeClipBlur, false);

function scripted(outputs: unknown[]) {
	const seen: { name: string; content: unknown }[] = [];
	const backend: typeof chatJson = async (messages, options) => {
		seen.push({ name: options.schemaName, content: messages.at(-1)?.content });
		options.onProvider?.('Qwen test');
		assert.ok(options.strictSchema, 'requests should use a schema grammar');
		assert.ok(outputs.length, 'unexpected extra model call');
		return JSON.stringify(outputs.shift());
	};
	return { backend, seen };
}
const a = { ...settings, project, selection: [], message: 'Put a marker at 3 seconds called Intro, then zoom on the text at 8 seconds.', route: 'local' as const };
const repaired = scripted([
	{ kind: 'multi', intents: ['marker', 'zoom_on'] },
	{ steps: [{ intent: 'marker', name: 'Intro', at: 3 }, { intent: 'zoom_on', target: 'oEarly', from: 8 }] },
	{ steps: [{ intent: 'zoom_on', target: 'oCode', from: 8, duration: 1.5 }] },
]);
const result = await runIntentAssistant(a, repaired.backend);
assert.deepEqual(repaired.seen.map((call) => call.name), ['understand_edit', 'plan_edit', 'repair_edit_step']);
assert.match(String(repaired.seen[2].content), /oEarly is off screen/);
assert.deepEqual(result.plan?.map((step) => step.intent), ['marker', 'zoom_on']);
assert.equal(result.repairs, 1);
assert.ok(result.ops.some((op) => op.op === 'add_marker'));
assert.ok(result.ops.some((op) => op.op === 'add_clip' && op.effects?.some((effect) => effect.type === 'zoom')));
assert.equal(result.via, 'Qwen test');

const rejected = scripted([
	{ kind: 'multi', intents: ['marker', 'zoom_on'] },
	{ steps: [{ intent: 'marker', name: 'Intro', at: 3 }, { intent: 'zoom_on', target: 'oEarly', from: 8 }] },
	{ steps: [{ intent: 'zoom_on', target: 'oEarly', from: 8 }] },
	{ steps: [{ intent: 'zoom_on', target: 'oEarly', from: 8 }] },
]);
const failure = await runIntentAssistant(a, rejected.backend);
assert.equal(failure.repairs, 2);
assert.deepEqual(failure.ops, []);
assert.match(failure.reply, /Step 2.*off screen/);
console.log('Intent compilation, safety checks, and repair tests passed');
