import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { autoEditSnapshot, compileAutoEdit, type AutoEditInput } from '../server/auto-edit';
import { loadStudio, restoreStudioHistory, saveStudio, stepStudioHistory, writeStudio } from '../server/studio';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';

// Outside projects/, so runs never add folders to the Studio's project list; removed after a passing run.
const testRoot = path.join(process.env.CLS_STUDIO_ROOT ?? 'D:/ChumpsLabStudio', 'cache', 'auto-edit-test');
mkdirSync(testRoot, { recursive: true });
const dir = mkdtempSync(path.join(testRoot, '_qa-auto-preserve-'));
const apply = (project: Project, ops: SeqOp[], author: 'user' | 'ai' = 'user') => {
	const result = applySeqOps(project, ops, author);
	assert.ok(result.notes.every((note) => note.ok), result.notes.map((note) => note.message).join('\n'));
	return ownCopy(result.project);
};
const overlay = (name: string, at: number): SeqOp => ({
	op: 'add_clip', track: 'V2', at, duration: 2, mode: 'overwrite', name,
	component: { component: 'Title', box: { x: 15, y: 11, w: 72, h: 18 }, space: 'screen', props: { text: name }, enter: { preset: 'cut' } },
});
const tracks = (project: Project) => allTracks(activeSequence(project));
const find = (project: Project, name: string) => tracks(project).flatMap((track) => track.clips).find((clip) => clip.name === name)!;

let project = apply(emptyProject('QA auto edit', 1920, 1080, 30), [
	{ op: 'add_item', item: { id: 'foot', name: 'Footage', path: 'media/footage.mp4', kind: 'video', duration: 20, hasVideo: true, width: 1920, height: 1080 } },
	{ op: 'place', at: 0, itemId: 'foot', video: 'V1', audio: null },
	overlay('Manual', 0),
	{ op: 'set_captions', segments: [{ start: 0, end: 3, text: 'Manual caption' }] },
]);
project = apply(project, [overlay('Locked AI', 3), overlay('AI changed by user', 6), overlay('Replaceable AI', 9), overlay('AI moved by user', 16)], 'ai');
find(project, 'Locked AI').meta.locked = true;
const previous = writeStudio(dir, project);
const edit = (text: string): SeqOp => ({ op: 'set_clip', id: find(project, 'AI changed by user').id, props: { text } });
const handmade = apply(project, [edit('User wording'), { op: 'move', ids: [find(project, 'AI moved by user').id], trackDelta: 1, delta: 0, mode: 'overwrite' }]);
const userEdit = saveStudio(dir, handmade, project, previous, 'user', 'Changed an AI title');
const temporary = apply(handmade, [{ op: 'set_clip', id: find(handmade, 'Replaceable AI').id, props: { text: 'Discarded wording' } }]);
const tempEdit = saveStudio(dir, temporary, handmade, userEdit.version, 'user', 'Temporary title edit');
saveStudio(dir, handmade, temporary, tempEdit.version, 'user', 'Undo temporary edit', 'undo');
const baseline = loadStudio(dir).project;
writeFileSync(path.join(dir, 'words.json'), JSON.stringify({ words: [{ text: 'Loop.', start: 12, end: 13 }] }));
writeFileSync(path.join(dir, 'ocr.json'), JSON.stringify({ step: 0.5, elements: [{ id: 'oEarly', text: 'Menu', from: 0, to: 2, rect: { x: 32, y: 23, w: 20, h: 10 } }] }));

const snapshot = autoEditSnapshot(dir);
const valid: AutoEditInput['steps'][number] = { id: 'title', edit: { intent: 'title', at: 'w0', text: 'Loop' } };
const invalid: AutoEditInput['steps'][number] = { id: 'offscreen', edit: { intent: 'zoom_on', from: 'w0', target: 'oEarly' } };
const preview = await compileAutoEdit(dir, { version: snapshot.version, evidence: snapshot.evidence, steps: [invalid, valid] });
assert.deepEqual(preview.accepted.map(({ id }) => id), ['title']);
assert.match(preview.issues[0].message, /off screen/);
assert.deepEqual(preview.removed, [find(handmade, 'Replaceable AI').id]);
assert.equal(loadStudio(dir).version, snapshot.version);
await assert.rejects(compileAutoEdit(dir, { version: snapshot.version, evidence: snapshot.evidence, steps: [valid, invalid] }, true), /could not be reproduced/);
assert.equal(loadStudio(dir).version, snapshot.version);

const result = await compileAutoEdit(dir, { version: snapshot.version, evidence: snapshot.evidence, steps: [valid] }, true);
assert.equal(result.committed, true);
const saved = loadStudio(dir);
assert.equal(saved.version, result.version);
for (const name of ['Footage', 'Manual', 'Locked AI', 'AI changed by user', 'AI moved by user']) {
	assert.deepEqual(find(saved.project, name), find(baseline, name));
}
assert.equal(find(saved.project, 'AI changed by user').component?.props.text, 'User wording');
assert.ok(activeSequence(saved.project).videoTracks[2].clips.some((clip) => clip.name === 'AI moved by user'));
assert.equal(find(saved.project, 'Replaceable AI'), undefined);
assert.deepEqual(activeSequence(saved.project).captionTracks, activeSequence(baseline).captionTracks);
const undone = stepStudioHistory(saved.project, restoreStudioHistory(dir), 'undo');
assert.deepEqual(undone, baseline);
await assert.rejects(compileAutoEdit(dir, { version: snapshot.version, evidence: snapshot.evidence, steps: [valid] }, true), /analysis changed/);

const newer = autoEditSnapshot(dir);
writeFileSync(path.join(dir, 'words.json'), JSON.stringify({ words: [{ text: 'Updated loop.', start: 12, end: 13 }] }));
await assert.rejects(compileAutoEdit(dir, { version: newer.version, evidence: newer.evidence, steps: [valid] }, true), /analysis changed/);
rmSync(dir, { recursive: true, force: true });
console.log('Auto-edit preview, preservation, atomic replan, undo, and stale-plan checks passed.');
