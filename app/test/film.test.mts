// The film compiler and the director's checks and repairs, without a model or a voice.
import assert from 'node:assert/strict';
import { compileFilm, cuesFor, FilmPlan, phraseAt, type FilmLibrary } from '../shared/film';
import { assemble, beatsSchema, checkFilm, guessVoice, lintBeats, mendBeat, nearestPhrase, nearestPlace, toBeats, type DirectorBeat } from '../shared/film-director';

const lib: FilmLibrary = { media: {
	editor: { file: 'editor.png', kind: 'image', aspect: 16 / 9, about: 'The editor with the export button', regions: { timeline: { x: 0.2, y: 0.6, w: 0.7, h: 0.35 }, panel: { x: 0.7, y: 0.1, w: 0.29, h: 0.4 }, tools: { x: 0.01, y: 0.1, w: 0.03, h: 0.8 } }, reads: [{ text: 'Export', box: { x: 0.9, y: 0.02, w: 0.06, h: 0.03 } }] },
	leak: { file: 'leak.png', kind: 'image', aspect: 16 / 9, about: 'A recording with an API key in it', reads: [{ text: 'API_KEY = "live"', box: { x: 0.2, y: 0.3, w: 0.3, h: 0.04 } }] },
} };
const say = (text: string) => text.split(' ').map((w, i) => ({ text: w, start: i * 0.4, end: i * 0.4 + 0.3 }));

// ---- times come from what is said
assert.equal(phraseAt(say('Make it bigger. You just, make it bigger.'), 'bigger#2')!.start.toFixed(1), '2.8');
assert.equal(phraseAt(say('Number four is a game'), 'number 4')!.start, 0);
const cues = cuesFor('It checks\n*its work.*', say('It can read a lot of things today and then it checks its work.'), 0.1);
assert.ok(cues[1] - cues[0] <= 0.31, 'a first word spoken long before the rest waits for it');

// ---- a plan with mistakes compiles to messages, never to a crash
const plan = FilmPlan.parse({ title: 'Test', chapters: [{ ground: 'ink', beats: [
	{ id: 'a', say: 'Hit export and you are done.', scene: { type: 'window', media: 'editor', look: [{ on: 'export', at: 'Export' }, { on: 'done', at: 'timeline+panel' }], mark: [{ on: 'export', at: 'Export', label: 'Here' }] } },
	{ id: 'b', say: 'Nothing else to do.', scene: { type: 'window', media: 'editor', look: [{ on: 'tomorrow', at: 'Save' }] } },
] }] });
const film = compileFilm(plan, guessVoice(plan), lib), text = film.issues.map((i) => i.message).join('\n');
assert.match(text, /"tomorrow".*not in what is said/s);
assert.match(text, /no region called "Save"/);
const shot = film.clips[0].props as { camera: { x: number; y: number; z: number }[]; marks: { side?: string }[]; slabs: { r: { x: number; w: number } }[] };
for (const key of shot.camera.slice(1)) if (shot.slabs[0].r.w * key.z > 1920) assert.ok(key.x - 960 / key.z >= shot.slabs[0].r.x - 0.5 && key.x + 960 / key.z <= shot.slabs[0].r.x + shot.slabs[0].r.w + 0.5, 'a close-up is full of picture');
assert.ok(film.clips.every((c, i, a) => !i || Math.abs(a[i - 1].at + a[i - 1].duration - c.at) < 1e-6), 'scenes follow each other without a gap');

// ---- the director's checks
const window = (words: string, at: string, on = 'export'): DirectorBeat => ({ say: words, scene: { type: 'window', media: 'editor', look: [{ on, at }], mark: [] } });
const wrong = (b: DirectorBeat[], facts = '') => lintBeats(b, facts, lib).map((w) => w.message).join('\n');
assert.match(wrong([window('It is 47 times faster to export.', 'Export')]), /47 is not in the facts/);
assert.equal(wrong([window('It is 47 times faster to export.', 'Export')], 'Exports 47 times faster'), '');
assert.match(wrong([window('A seamless export.', 'Export')]), /advertising word/);
assert.match(wrong([window('Export without keyframes.', 'Export')]), /comes from the example/);
assert.match(wrong([window('Hit export.', 'Export', 'publish')]), /"publish" is not said/);
assert.match(wrong([{ say: 'It finds the API key in your recording.', scene: { type: 'window', media: 'editor', look: [{ on: 'API key', at: 'panel' }], mark: [] } }]), /"leak" fits better/);

// ---- repairs: anything wrong still plays
assert.equal(nearestPhrase('publishing', 'You publish it and go home.', 0.5), 'publish');
assert.equal(nearestPlace('the export button', lib.media.editor), 'Export');
assert.equal(nearestPlace('somewhere else', lib.media.editor), 'all');
const mended = mendBeat({ say: 'You publish it and go home.', scene: { type: 'window', media: 'editor', look: [{ on: 'publishing', at: 'export btn' }, { on: 'nowhere', at: 'moon' }], mark: [{ on: 'home', at: 'moon' }] } }, lib);
assert.deepEqual(lintBeats([mended], '', lib), []);
assert.equal(mendBeat({ say: 'Ripple, roll and slip.', scene: { type: 'rapid', items: ['Ripple', 'Roll', 'Slip'].map((label) => ({ label, on: label, media: 'editor', at: 'tools' })) } }, lib).scene.type, 'switches', 'one unchanging picture becomes a list');
const asked = mendBeat({ say: 'Type it and it is done.', scene: { type: 'ask', prompt: 'Trim the start', answers: [{ label: 'Trimmed', detail: '0:04' }, { label: 'Moved', detail: 'The AI is' }] } }, lib).scene;
assert.deepEqual(asked.type === 'ask' && asked.answers.map((a) => a.detail), ['0:04', undefined], 'only times and amounts in the right-hand column');
const quiz = toBeats('q', { say: 'Something here should stay private.', scene: { type: 'quiz', media: 'leak', question: 'What is *wrong* here?', reveal: 'The API key.', answers: [{ on: 'API key', at: 'API_KEY = "live"', label: 'API key' }] } });
assert.deepEqual(quiz.map((b) => b.id), ['q', 'qa']);

// ---- a whole film from an outline checks clean, and the grammar only knows what exists
const made = assemble({ title: 'Export, done', hook: 'Your export button is lying to you', chapters: [{ title: 'It exports', point: '', media: ['editor'] }, { title: 'It keeps secrets', point: '', media: ['leak'] }], question: 'What do you export most?' },
	[window('Hit export.', 'Export')], [[window('Hit export and go.', 'Export')], [{ say: 'Find it.', scene: { type: 'quiz', media: 'leak', question: 'Find it', reveal: 'The API key.', answers: [{ on: 'API key', at: 'API_KEY = "live"', label: 'Key' }] } }]], { name: 'Demo App', link: 'demo.app' });
const checked = checkFilm(made, lib);
assert.deepEqual(checked.issues.filter((i) => i.level === 'error'), []);
assert.ok(checked.duration > 25 && checked.duration < 60, `${checked.duration} s`);
const grammar = JSON.stringify(beatsSchema(lib, ['leak'], { min: 1, max: 3 }));
assert.ok(grammar.includes('"leak"') && !grammar.includes('"editor"'), 'only this chapter’s pictures can be written');
console.log('Film compiler and director checks passed');

// ---- films made by the AI are edited with the same controls as scenes placed by hand
{
	const { filmOps } = await import('../server/film');
	const { makeScene, sourceOf, SCENE_TILES, placeScene, sentence, listed, refreshOps, sameLook } = await import('../shared/scenes');
	const { applySeqOps } = await import('../shared/seqops');
	const { emptyProject } = await import('@cls/engine/src/seq/migrate');
	const p = FilmPlan.parse({ title: 'Edit me', chapters: [{ ground: 'ink', beats: [{ id: 'h', say: 'Say it once.', scene: { type: 'statement', text: 'Say it\n*once.*', size: 300, lines: 2 } }] }, { title: 'It moves', color: 'iris', intro: 'Number one. It moves.', beats: [
		{ id: 'w', say: 'Look at the timeline, then hit export.', scene: { type: 'window', media: 'editor', look: [{ on: 'timeline', at: 'timeline' }], mark: [{ on: 'export', at: 'Export', label: 'Here' }] } },
		{ id: 'w2', say: 'And back to the panel.', scene: { type: 'window', media: 'editor', look: [{ on: 'panel', at: 'panel' }] } },
		{ id: 'q', say: 'Find the leak.', hold: 3.35, scene: { type: 'quiz', media: 'leak', question: 'Find *it.*', seconds: 3 } }, { id: 'qa', say: 'The key.', scene: { type: 'quiz', media: 'leak', question: 'Find *it.*', seconds: 0, answers: [{ on: 'key', at: 'API_KEY = "live"', label: 'Key' }] } },
		{ id: 's', say: 'No setup. No waiting.', scene: { type: 'switches', items: [{ label: 'Setup', on: 'setup' }, { label: 'Waiting', on: 'waiting' }] } },
	] }, { title: 'It ends', color: 'rose', intro: 'Number two. It ends.', beats: [{ id: 'e', say: 'Bye.', scene: { type: 'end', name: 'Demo', mark: 'D', line: '' } }] }] });
	const film2 = compileFilm(p, guessVoice(p), lib);
	let project = emptyProject('edit-me', 1920, 1080, 30);
	const files = ['editor.png', 'leak.png', 'music.wav', ...film2.voice.map((v) => `vo-${v.id}.wav`), 'fx.wav'];
	project.items = files.map((f, i) => ({ id: `i${i}`, name: f, kind: /png/.test(f) ? 'image' : 'audio', path: f, width: 1920, height: 1080, duration: /png/.test(f) ? null : 400, hasAudio: true, hasVideo: false, binId: null, fps: null })) as never;
	const id = (rel: string) => project.items.find((i) => i.path === rel)!.id;
	const made2 = applySeqOps(project, filmOps(film2, lib, project, { music: 'music.wav', voice: (v) => `vo-${v}.wav`, sound: () => ({ file: 'fx.wav', duration: 0.2 }) }, id), 'ai');
	assert.deepEqual(made2.notes.filter((n) => !n.ok).map((n) => n.message), []);
	project = made2.project;
	const seq = project.sequences[0], voice = guessVoice(p), spoken = film2.voice.flatMap((v) => voice[v.id].words.map((w) => ({ text: w.text, start: v.at + w.start, end: v.at + w.end })));
	const clips = seq.videoTracks.flatMap((t) => t.clips);
	assert.equal(clips.filter((c) => sourceOf(c)).length, clips.length, 'every scene of this film has its controls');
	for (const c of clips) {
		const again = makeScene(project, seq, c, sourceOf(c)!, spoken).props, now = c.component!.props as Record<string, unknown>;
		for (const k of Object.keys(now)) assert.ok(k === 'source' || sameLook(again[k], now[k]), `${c.name}: "${k}" stays as the film made it (${JSON.stringify(now[k])} → ${JSON.stringify(again[k])})`);
	}
	assert.equal(refreshOps(project, seq, spoken, 'all').length, 0, 'an untouched film is in sync, although clips snap to frames and the voice does not');
	assert.ok(refreshOps(project, seq, spoken.map((w) => ({ ...w, start: w.start + 0.3, end: w.end + 0.3 })), 'all').length > 3, 'and speech that moved is noticed');
	assert.ok(sameLook({ a: [1, { t: 2 }], source: 1 }, { a: [1.02, { t: 2.01 }], source: 2 }) && !sameLook([1], [1, 2]) && !sameLook({ on: true }, {}) && !sameLook('a', 'b'));
	// ---- what the tiles read from speech
	assert.equal(sentence(say('0. Each time around, print the number and take one away.'), 6).map((w) => w.text).join(' '), 'Each time around,');
	assert.deepEqual(listed(say('Ripple. Roll. Slip. Then we go on for a while.'), 5).map((l) => l.label), ['Ripple', 'Roll', 'Slip']);
	assert.deepEqual(listed(say('This is just one long sentence without any list in it.'), 5), []);
	const alone = placeScene(project, seq, SCENE_TILES.find((t) => t.id === 'sc-chapter')!, { time: 200, words: [], trackFor: () => ({ ops: [], track: 'V3' }) });
	const third = applySeqOps(project, alone.ops).project.sequences[0].videoTracks.flatMap((t) => t.clips).filter((c) => c.component?.component === 'FilmChapter');
	assert.deepEqual(third.map((c) => (c.component!.props as { chapters: unknown[] }).chapters.length), [3, 3, 3], 'a new chapter is known to the others');
	console.log('AI-made scenes stay editable, tiles read speech: checks passed');
}
