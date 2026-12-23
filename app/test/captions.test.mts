// Where captions and subtitles are cut.   node ../node_modules/tsx/dist/cli.mjs test/captions.test.mts   (from app/)
import assert from 'node:assert/strict';
import { captionGroups, evenWidth, subtitles, twoLines } from '@cls/engine/src/components/caption-lines';

/** A sentence spoken at an even pace; "|" is a pause of a second. */
const spoken = (text: string, each = 0.3) => { let t = 0; return text.split(/\s+/).flatMap((w) => { if (w === '|') { t += 1; return []; } const out = { text: w, start: +t.toFixed(3), end: +(t + each * 0.9).toFixed(3) }; t += each; return [out]; }); };
const lines = (text: string, most: number, breaks: 'count' | 'sense' = 'sense') => captionGroups(spoken(text), most, breaks).map((g) => g.map((w) => w.text).join(' '));

const talk = "You write the code once and tell C how many times to run it. C++ gives you three kinds of loops. Let's start with the for loop. The test condition decides whether the loop keeps going, and the update expression changes the variable.";
for (const most of [3, 4, 5, 7]) {
	const got = lines(talk, most);
	assert.equal(got.join(' '), talk, 'no word is lost or moved');
	assert.ok(got.every((l) => l.split(' ').length <= most), `${most} words at most: ${got.join(' | ')}`);
	assert.ok(!got.some((l) => /\b(the|a|an|to|of|and|your)$/i.test(l)), `no caption ends on a small word: ${got.join(' | ')}`);
	assert.ok(got.filter((l) => !l.includes(' ')).length <= 1, `hardly any word stands alone: ${got.join(' | ')}`);
}
assert.deepEqual(lines('You write the code once and tell C how many times to run it.', 7), ['You write the code once', 'and tell C how many times', 'to run it.']);
assert.deepEqual(lines('One two three four five six', 3, 'count'), ['One two three', 'four five six'], 'older projects keep their captions');
assert.deepEqual(lines('Stop. | Now look here.', 4), ['Stop.', 'Now look here.'], 'a pause and a full stop end a caption');
assert.deepEqual(captionGroups([], 4, 'sense'), []);
assert.deepEqual(lines('Internationalization', 3), ['Internationalization']);

// Even lines: the narrowest width that needs no extra line.
assert.equal(evenWidth([100, 100], 10, 400), 400, 'one line stays as it is');
const w = evenWidth([100, 100, 100, 100, 60], 10, 440);
assert.ok(w >= 280 && w < 284, `4 + 1 words become 2 + 3, which is 210 and 280 wide (${w})`);
assert.ok(evenWidth([500], 10, 400) <= 401);

// Subtitles.
const rules = { maxChars: 42, lines: 2 as const, minDur: 1.2, gap: 0.08 }, subs = subtitles(spoken(talk), rules);
assert.equal(subs.map((s) => s.text.replace(/\n/g, ' ')).join(' '), talk);
for (const s of subs) {
	assert.ok(s.text.split('\n').length <= 2 && s.text.split('\n').every((l) => l.length <= 42), s.text);
	assert.ok(!/\b(the|a|an|to|of|and)$/im.test(s.text), `no line ends on a small word: ${s.text}`);
}
assert.ok(subs.some((s) => /run it\.$/.test(s.text)), 'a sentence end is a subtitle end');
for (let i = 0; i + 1 < subs.length; i++) assert.ok(subs[i].end <= subs[i + 1].start, 'subtitles never overlap');
assert.deepEqual(subtitles(spoken('Yes. OK. Go.', 0.25), rules).map((s) => s.text), ['Yes. OK. Go.'], 'very short sentences share one');
assert.equal(subtitles(spoken('Wait. | | Done.'), rules).length, 2, 'not across a pause');
assert.equal(twoLines('and the update expression changes the variable'.split(' '), 30, 2), 'and the update expression\nchanges the variable');
assert.equal(twoLines(['Supercalifragilistic'], 12, 2), 'Supercalifragilistic');
console.log('captions: checks passed');
