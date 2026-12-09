import assert from 'node:assert/strict';
import { valueAt } from '@cls/engine/src/seq/keyframes';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { presetById } from '@cls/engine/src/element/presets';
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, seqDuration, type SeqOp } from '../shared/seqops';
import { runIntentAssistant } from '../server/intent-assistant';
import { IntentError, previewIntentPlan } from '../server/intent-compiler';
import { explicitClipAction, intentCandidates, makeIntentContext, mergeOcrRuns } from '../server/intent-context';
import type { Ctx } from '../server/context';
import type { chatJson } from '../server/llm';
import { elementClipOps } from '../src/pro/panels/Graphics';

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
const a = { ...settings, project, selection: [], message: 'Put a marker at 3 seconds called Intro, then zoom on the text at the playhead.', route: 'local' as const };
const repaired = scripted([
	{ kind: 'multi', intents: ['marker', 'zoom_on'] },
	{ steps: [{ intent: 'marker', name: 'Intro', at: 3 }, { intent: 'zoom_on', target: 'oEarly', from: 8 }] },
	{ steps: [{ intent: 'zoom_on', target: 'oCode', from: 'playhead', duration: 1.5 }] },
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
	{ steps: [{ intent: 'zoom_on', target: 'oEarly', from: 'playhead' }] },
	{ steps: [{ intent: 'zoom_on', target: 'oEarly', from: 'playhead' }] },
]);
const failure = await runIntentAssistant(a, rejected.backend);
assert.equal(failure.repairs, 2);
assert.deepEqual(failure.ops, []);
assert.match(failure.reply, /Step 2.*off screen/);

const source = originalHeader.id;
const clipEdit = (step: unknown) => previewIntentPlan(project, { steps: [step] }, settings);
const deletion = await clipEdit({ intent: 'delete_clip', clip_id: source });
assert.deepEqual(deletion.ops, [{ op: 'delete', ids: [source], alone: true, ripple: false }]);
assert.deepEqual(activeSequence(deletion.project).videoTracks[0], base.videoTracks[0]);
assert.equal(seqDuration(activeSequence(deletion.project)), 20);
const deleted = scripted([{ steps: [{ intent: 'delete_clip', clip_id: source }] }]);
const deletionReply = await runIntentAssistant({ ...a, message: 'Delete the existing Header clip on V2 at 0 seconds.' }, deleted.backend);
assert.deepEqual(deleted.seen.map((call) => call.name), ['plan_edit']);
assert.deepEqual(deletionReply.ops, deletion.ops);
const dangerous = scripted(Array.from({ length: 3 }, () => ({ steps: [{ intent: 'remove', from: 0, to: 8 }] })));
assert.deepEqual((await runIntentAssistant({ ...a, message: 'Remove the Header clip.' }, dangerous.backend)).ops, []);
assert.equal(explicitClipAction('Remove part of the clip from 6 to 8 seconds.'), undefined);
assert.equal(explicitClipAction('Label the lower right of the frame at 9 seconds.'), undefined);

const changed = await clipEdit({ intent: 'set_text', clip_id: source, text: 'Corrected header' });
assert.equal(activeSequence(changed.project).videoTracks[1].clips[0].component?.props.text, 'Corrected header');
assert.equal(activeSequence(changed.project).videoTracks[1].clips[0].id, source);
const moved = await clipEdit({ intent: 'move_clip', clip_id: source, at: 10, track: 'V3' });
assert.equal(activeSequence(moved.project).videoTracks[2].clips[0].start, 10);
assert.equal(activeSequence(moved.project).videoTracks[2].clips[0].id, source);
await assert.rejects(clipEdit({ intent: 'move_clip', clip_id: source, track: 'V1' }), /overwrite/);
const repositioned = await clipEdit({ intent: 'reposition', clip_id: source, box: { y: 25 } });
assert.deepEqual(activeSequence(repositioned.project).videoTracks[1].clips[0].component?.box, { ...originalHeader.component?.box, y: 25 });
await assert.rejects(clipEdit({ intent: 'reposition', clip_id: source, box: { y: 97 } }), /fit in the frame/);
const namedFocus = intentCandidates(intentContext, 'Highlight the output at 8 seconds.', [], 14, ['highlight']).choices;
assert.equal(namedFocus.focusAt, 8);
assert.ok(namedFocus.targets.includes('oCode') && !namedFocus.targets.includes('oEarly'));
const combinedFocus = intentCandidates(intentContext, 'Add a whip blur transition at 3 seconds and highlight the output at 8 seconds.', [], 14, ['transition', 'highlight']).choices;
assert.equal(combinedFocus.focusAt, 8);
assert.ok(combinedFocus.targets.includes('oCode') && !combinedFocus.targets.includes('oEarly'));
const missingLine = intentCandidates(intentContext, 'Zoom on "File menu" around 8 seconds.', [], 14, ['zoom_on']);
assert.deepEqual(missingLine.choices.targets, []);
assert.equal(missingLine.missingTarget?.at, 8);
const camera = await clipEdit({ intent: 'zoom_on', target: 'region:center', from: 12, duration: 2 });
const camSeq = activeSequence(camera.project);
const cameraIndex = camSeq.videoTracks.findIndex((track) => track.clips.some((clip) => clip.effects.some((effect) => effect.type === 'zoom')));
const spec = presetById('speedometer')!.spec;
const made = setup(camera.project, elementClipOps(camera.project, camSeq, 12, spec, {}, spec.name, 2));
const generatedIndex = activeSequence(made).videoTracks.findIndex((track) => track.clips.some((clip) => clip.component?.component === 'Generated'));
assert.ok(cameraIndex >= 0 && generatedIndex > cameraIndex);

const configuredBudget = process.env.CLS_ASSISTANT_TIMEOUT_MS;
process.env.CLS_ASSISTANT_TIMEOUT_MS = '20';
try {
	const timedOut = await runIntentAssistant(a, () => new Promise(() => {}));
	assert.equal(timedOut.via, 'timeout');
	assert.match(timedOut.reply, /time limit/);
	assert.deepEqual(timedOut.ops, []);
} finally {
	if (configuredBudget === undefined) delete process.env.CLS_ASSISTANT_TIMEOUT_MS;
	else process.env.CLS_ASSISTANT_TIMEOUT_MS = configuredBudget;
}
// One visible line that OCR misread in one sample (T-0052 bench, 79 s) is one element for its whole visibility, with
// its longest-seen spelling; a real change, a different place or a gap stays separate (T-0073).
{
	const rect = { x: 23.65, y: 69.63, w: 16.46, h: 2.13 };
	const merged = mergeOcrRuns([
		{ id: 'a', text: 'Address of var: 0xf2817ffda4', rect, from: 76.5, to: 78 },
		{ id: 'b', text: 'Addres$ of var: 0xf2817ffda4', rect, from: 78, to: 79.5 },
		{ id: 'c', text: 'Address of var: 0xf2817ffda4', rect, from: 79.5, to: 85.5 },
		{ id: 'd', text: 'Value of var: 10', rect: { ...rect, y: 67.13 }, from: 76.5, to: 120 },
	]);
	const line = merged.find((el) => el.id === 'a');
	assert.equal(merged.length, 2);
	assert.deepEqual([line?.from, line?.to, line?.text], [76.5, 85.5, 'Address of var: 0xf2817ffda4']);
	const counter = mergeOcrRuns([{ id: 'x', text: 'Value: 10', rect, from: 0, to: 1.5 }, { id: 'y', text: 'Value: 11', rect, from: 1.5, to: 3 }]);
	assert.equal(counter.length, 2, 'a changed number is a real change');
	const moved = mergeOcrRuns([{ id: 'x', text: 'Address of var', rect, from: 0, to: 1.5 }, { id: 'y', text: 'Address of var', rect: { ...rect, y: 20 }, from: 1.5, to: 3 }]);
	assert.equal(moved.length, 2, 'a different place is a different line');
	const gap = mergeOcrRuns([{ id: 'x', text: 'Address of var', rect, from: 0, to: 1.5 }, { id: 'y', text: 'Address of var', rect, from: 4.5, to: 6 }]);
	assert.equal(gap.length, 2, 'a gap may be a scene change');
}
console.log('Intent compilation, safety checks, and repair tests passed');
