/** Transcript words follow the edit: they are tied to the recording, not to the timeline time they were heard at. */
import assert from 'node:assert/strict';
import type { Item, Sequence } from '@cls/engine/src/seq/schema';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps } from '../shared/seqops';
import { anchorWords, placeWords } from '../shared/transcript';

let project = emptyProject('Words', 1920, 1080, 30);
const seqOf = (): Sequence => project.sequences[0];
const item = (id: string, path: string): Item => ({ id, name: path, kind: 'audio', binId: null, path, duration: 30, width: null, height: null, fps: null, hasAudio: true, hasVideo: false, inPoint: null, outPoint: null, markers: [], created: 0 });
project = { ...project, items: [item('i1', 'media/talk.mp4'), item('i2', 'media/bed.wav')] };
const run = (ops: Parameters<typeof applySeqOps>[1]) => { const r = applySeqOps(project, ops); assert.ok(r.notes.every((n) => n.ok), JSON.stringify(r.notes)); project = r.project; };
const text = () => placeWords(words, seqOf(), project.items).map((w) => `${w.text}@${w.start}`).join(' ');

run([{ op: 'place', itemId: 'i1', at: 0, video: null, audio: 'A1' } as never]);
const heard = ['We', 'print', 'Sorry', 'again', 'and', 'done'].map((t, i) => ({ text: t, start: i * 2, end: i * 2 + 1 }));
const words = anchorWords(heard, seqOf(), project.items);
assert.deepEqual(words[2], { text: 'Sorry', start: 4, end: 5, media: 'media/talk.mp4', src: [4, 5] });
assert.equal(text(), 'We@0 print@2 Sorry@4 again@6 and@8 done@10');

// Cutting a sentence removes its words and pulls the rest forward.
run([{ op: 'extract', from: 4, to: 7 }]);
assert.equal(text(), 'We@0 print@2 and@5 done@7');

// Moving and speeding up a clip moves its words with it.
const last = seqOf().audioTracks[0].clips.at(-1)!;
run([{ op: 'move', ids: [last.id], delta: 3 }]);
assert.equal(text(), 'We@0 print@2 and@8 done@10');
run([{ op: 'set_clip', id: last.id, speed: 2 }]);
assert.equal(text(), 'We@0 print@2 and@7.5 done@8.5');

// The same recording used twice says its words twice.
run([{ op: 'place', itemId: 'i1', at: 40, video: null, audio: 'A2', srcIn: 0, srcOut: 3 } as never]);
assert.equal(text(), 'We@0 print@2 and@7.5 done@8.5 We@40 print@42');

// Transcripts from before this change (no media on the words): narration.* projects still map, others show as they are.
const old = [{ text: 'hi', start: 1, end: 2 }];
assert.deepEqual(placeWords(old, seqOf(), project.items).map((w) => w.start), [1]);
const legacy = { ...project, items: [item('i1', 'media/narration.m4a')] };
assert.equal(placeWords(old, seqOf(), legacy.items)[0].start, 1);
console.log('Transcript placement: 9 checks passed');

// ---- captions follow the voice
{
	const { followCaptions } = await import('../shared/transcript');
	const raw = 'Let us build it. Sorry, once more. We build it now.'.split(' ').map((text, i) => ({ text, start: i, end: i + 0.8, media: 'media/talk.mp4', src: [i, i + 0.8] as [number, number] }));
	const at = (shift: number, from = 0, to = raw.length) => raw.map((w, index) => ({ ...w, index })).slice(from, to).map((w) => ({ ...w, start: w.start + shift, end: w.end + shift }));
	const caps = [{ start: 0, end: 4, text: 'Let us build it.' }, { start: 4, end: 7, text: 'Sorry, once more.' }, { start: 7, end: 11, text: 'We build it now.' }];
	assert.equal(followCaptions(caps, raw, at(0)), null, 'nothing to do');
	assert.equal(followCaptions(caps, raw, at(0.2)), null, 'a fifth of a second is nothing to do');
	const later = followCaptions(caps, raw, at(5))!; assert.deepEqual(later.map((c) => c.start), [5, 9, 12]); assert.equal(later[1].text, caps[1].text);
	const cut = followCaptions(caps, raw, [...at(0, 0, 4), ...at(-3, 7, 11)])!;
	assert.deepEqual(cut.map((c) => [c.text, c.start]), [['Let us build it.', 0], ['We build it now.', 4]], 'speech that was cut takes its caption with it');
	const half = followCaptions(caps, raw, [...at(0, 0, 2), ...at(-2, 4, 11)])!; assert.equal(half[0].text, 'Let us');
	assert.deepEqual(followCaptions([...caps, { start: 30, end: 31, text: 'Typed by hand' }], raw, at(5))!.at(-1), { start: 30, end: 31, text: 'Typed by hand' });
	assert.equal(followCaptions([{ start: 0, end: 4, text: 'Let us buildit.' }], raw, at(5))![0].text, 'Let us build it.', 'a lost space comes back');
	assert.equal(followCaptions(caps, raw, [...at(0), ...at(20, 0, 4)])!.length, 4, 'speech used twice is captioned twice');
	console.log('Captions follow the voice: checks passed');
}

// ---- the server notices a transcript that something else wrote
{
	const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
	const { loadContext } = await import('../server/context');
	const dir = mkdtempSync(join(tmpdir(), 'cls-words-'));
	try {
		assert.equal(loadContext(dir).words.length, 0);
		writeFileSync(join(dir, 'words.json'), JSON.stringify({ words: [{ text: 'Liftoff', start: 0, end: 0.5 }] }));
		assert.equal(loadContext(dir).words.length, 1, 'read again once the file is there');
		assert.equal(loadContext(dir), loadContext(dir), 'and kept while nothing changes');
	} finally { rmSync(dir, { recursive: true, force: true }); }
	console.log('Transcript freshness: checks passed');
}
