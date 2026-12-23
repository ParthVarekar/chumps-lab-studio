// The style director: what it reads, asks, changes and never does.   node ../node_modules/tsx/dist/cli.mjs test/style-director.test.mts   (from app/)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { applySeqOps } from '../shared/seqops';
import { composeStyle, STYLE_CATALOGUE, type StyleInputs } from '../shared/style';
import { answerTo, describesVideo, inputsFor, isStyleTalk, readChange, readTalk, withTrait } from '../shared/style-match';
import { describeStyle, factsOf, refineStyle, styleOps, styleRequest, topicOf } from '../server/style-director';
import type { AssistantRequest } from '../server/intent-assistant';
import { assistantSignal } from '../server/llm';

const read = (message: string, project: Record<string, unknown> = {}) => readTalk({ messages: [message], project: { aspect: '16:9', ...project } }), first = (message: string, project?: Record<string, unknown>) => read(message, project).shortlist[0].id;

// ---- the 84 conversations of docs/style/selection-benchmark.md, with rules alone
interface Case { id: string; messages: string[]; project?: { durationSec?: number; aspect?: string; topicSummary?: string; platform?: string | null }; accept: string[]; reject: string[]; mustAvoid: string[]; shouldAsk: boolean }
const cases = JSON.parse(readFileSync(new URL('./fixtures/style-conversations.json', import.meta.url), 'utf8')) as Case[];
/** What a restriction means for the finished style: a style that has no memes anyway needs no trait for it. */
const HOLDS: Record<string, (p: ReturnType<typeof composeStyle>) => boolean> = {
	'humor-no-memes': (p) => !p.copy.memes && !p.devices.meme?.weight, 'sound-music-off': (p) => p.sound.music.presence === 'none', 'captions-off': (p) => p.text.captions.mode === 'none', 'camera-static': (p) => !p.devices.zoom_hold?.weight && !p.camera.shake.allowed,
	'camera-no-shake': (p) => !p.camera.shake.allowed, 'sound-sfx-minimal': (p) => p.sound.sfx.density <= 0.35, 'color-clean-neutral': (p) => p.color.mood === 'none' && p.color.grain === 0 && p.color.vignette === 0, 'transitions-hard-cuts': (p) => p.transitions.betweenSections === 'cut',
	'pacing-natural-pauses': (p) => !p.pacing.deadAir.trim, 'safety-no-flash': (p) => !p.devices.mood?.weight && p.transitions.accentPerMin <= 0.5, 'safety-accessible-captions': (p) => p.text.captions.mode !== 'none',
};
/** In these the creator asks for the restrictions in words; elsewhere `mustAvoid` names what must not be added. */
const ASKED: Record<string, string[]> = { '026': ['humor-no-memes'], '041': ['humor-no-memes', 'sound-music-off'], '042': ['safety-no-flash', 'camera-no-shake', 'safety-accessible-captions'], '043': ['camera-static'], '044': ['captions-off'], '045': ['sound-sfx-minimal'], '046': ['color-clean-neutral'], '047': ['transitions-hard-cuts'], '048': ['pacing-natural-pauses'], '058': ['humor-no-memes'], '059': ['humor-no-memes'] };
let right = 0, clear = 0, vague = 0, asked = 0, over = 0, broken = 0;
for (const c of cases) {
	const r = readTalk({ messages: c.messages, project: { durationSec: c.project?.durationSec, aspect: c.project?.aspect, topic: c.project?.topicSummary, platform: c.project?.platform } }), inputs = inputsFor(r), style = composeStyle(inputs), wanted = ASKED[c.id.slice(5)] ?? [];
	for (const k of wanted) assert.ok(HOLDS[k](style), `${c.id}: ${k} holds in ${inputs.preset} [${inputs.traits.join(', ')}]`);
	if (c.mustAvoid.some((k) => !wanted.includes(k) && inputs.traits.includes(k) && !HOLDS[k])) broken++;
	if (c.shouldAsk) { vague++; if (r.ask) { asked++; assert.ok(r.ask.options.length >= 2 && r.ask.options.length <= 4 && new Set(r.ask.options.map((o) => o.preset)).size === r.ask.options.length, c.id); } continue; }
	clear++; if (r.ask) over++; if (c.accept.includes(inputs.preset)) right++;
	assert.ok(!c.reject.includes(inputs.preset), `${c.id}: ${inputs.preset} was ruled out`);
}
assert.ok(right / clear >= 0.85 && asked / vague >= 0.8 && over / clear <= 0.1 && broken === 0, `right ${right}/${clear}, asked ${asked}/${vague}, asked needlessly ${over}, added what must be avoided ${broken}`);

// ---- requests nobody wrote rules for: the wanted style is usually among the three that are offered
const unseen = JSON.parse(readFileSync(new URL('./fixtures/style-requests.json', import.meta.url), 'utf8')) as { style: string; message: string; topic: string }[];
const offered = unseen.filter((u) => { const fit = STYLE_CATALOGUE.presets[u.style]!.fit; return readTalk({ messages: [u.message], project: { topic: u.topic, aspect: fit.aspects.includes('16:9') ? '16:9' : '9:16' } }).shortlist.slice(0, 3).some((s) => s.id === u.style); }).length;
assert.ok(offered / unseen.length >= 0.75, `offered ${offered} of ${unseen.length}`);

// ---- typing mistakes, names, negations
assert.equal(first('a tutorail for my course'), first('a tutorial for my course'));
assert.ok(['aesthetic-synthwave'].includes(first('synhtwave look please')));
assert.equal(first('edit it like Fireship'), 'tech-fast-explainer');
assert.equal(first('like mr beast'), 'gaming-hype');
assert.equal(first('like mr beast', { aspect: '9:16' }), 'short-retention');
assert.equal(STYLE_CATALOGUE.presets[first("it's for Shorts, make it fun, no memes")]!.family, 'short', 'what is said beats the shape of the timeline');
assert.notEqual(first('a review of the Fireship channel'), 'tech-fast-explainer', 'a name alone may be the subject');
assert.ok(!read('the app store page').shortlist.some((s) => s.why.includes('story')), '"store" is not a typing mistake of "story"');
assert.equal(first('no memes, no music, just a crisp screen tutorial', { topic: 'C++ loops explained' }), 'tutorial-minimal');
assert.ok(/^(tutorial|aesthetic-terminal)/.test(first('no zooms at all on this terminal walkthrough', { topic: 'C++ loops explained' })), 'what comes after "on" is wanted');
assert.notEqual(first('not for kids, for engineers'), 'calm-kid-friendly');
assert.deepEqual(read('a tutorial, no memes and no music').traits, ['humor-no-memes', 'sound-music-off']);
assert.deepEqual(readTalk({ messages: ['a tutorial with karaoke captions', 'nvm, make it a clean subtitle line'] }).traits, ['captions-line'], 'a later wish replaces an earlier one');
assert.ok(read('fewer zooms please, it is a lesson').traits.includes('camera-fewer-zooms') && !read('fewer zooms please, it is a lesson').traits.includes('camera-static'));
assert.ok(readTalk({ messages: ['calm and meditative but ultra high energy hype'] }).ask?.question.includes('Which matters more'));
assert.ok(readTalk({ messages: ['make it pop!!'] }).ask && !readTalk({ messages: ['no zooms please'] }).ask);
assert.equal(readTalk({ messages: ['no music please'], project: { aspect: '16:9' }, current: 'calm-educator' }).shortlist[0].id, 'calm-educator', 'a project keeps its style when nothing speaks against it');

// ---- follow-ups change the style that is there
const now: StyleInputs = { preset: 'launch-film', traits: [], knobs: [] }, change = (m: string, from = now) => readChange(m, from);
for (const [m, trait] of [['more energy please', 'energy-punchier'], ['a bit calmer', 'energy-calmer'], ['no memes', 'humor-no-memes'], ['too many zooms', 'camera-fewer-zooms'], ['it feels boring', 'energy-punchier'], ['the music is too loud', 'sound-music-subtle'], ['warmer colours', 'color-warm-film'], ['turn the captions off', 'captions-off'], ['less busy', 'overlay-sparse']] as const) assert.deepEqual(change(m)?.inputs, { ...now, traits: [trait] }, m);
assert.deepEqual(change('calmer', { ...now, traits: ['energy-punchier', 'humor-no-memes'] })?.inputs.traits, ['humor-no-memes', 'energy-calmer'], 'the opposite wish goes');
assert.equal(change('make it look like a documentary instead')?.inputs.preset, 'doc-documentary');
assert.equal(change('switch to the Synthwave style')?.inputs.preset, 'aesthetic-synthwave');
assert.equal(change('asdf qwer'), null);
assert.equal(withTrait(['a', 'b', 'camera-static', 'humor-no-memes'], 'sound-music-off').length, 4, 'never more than four');
for (const m of ['more energy', 'no memes, no music, calmer, fewer zooms, warmer colours']) composeStyle(change(m)!.inputs);

for (const m of ['A tutorial for beginners, calm, no memes', "it's for Shorts, make it fun, no memes", 'Like a documentary about my project', 'it is a review of three desks', 'edit it like Fireship', 'make it serious']) assert.ok(describesVideo(m), `says what the video is: ${m}`);
for (const m of ['more energy', 'calmer please', 'fewer zooms', 'no music', 'more diagrams', 'less hype', 'the captions should be at the top', 'slow zooms and softer transitions', 'warmer colours, karaoke captions', 'switch to the Synthwave style']) assert.ok(!describesVideo(m), `a change: ${m}`);

// ---- what is about the style, and what is an edit
for (const m of ['make it more fun', 'it should feel like a documentary', "it's for Shorts, make it fun, no memes", 'make it good', 'I want an editorial look, clean serif type', '42s clip teaching one Docker flag, for Shorts', 'edit it like Fireship', 'less hype please', 'change the style to something calm']) assert.ok(isStyleTalk(m), `style: ${m}`);
for (const m of ['zoom in on the terminal at 12s', 'cut out the part where I cough', 'make the title bigger', 'make this clip faster', 'speed up the boring part', 'remove all silences', 'add captions', 'lower the music while I talk', 'blur my email', 'fade out at the end', 'why is the audio so quiet?', 'is the narration too fast?', 'make the zoom slower', 'make it louder', 'make it shorter', 'make a vertical version', 'the music is too loud', 'add a funny meme when I say nightmare', 'add a chapter card before the while loop', 'make the intro punchier', 'put a big number 100 on screen', 'undo that', 'highlight the return statement', 'spotlight the button for 3 seconds', 'replace the title with Hello', 'split at the playhead']) assert.ok(!isStyleTalk(m), `edit: ${m}`);

// ---- answers to a question
const q = { question: '', options: [{ label: 'Calm explainer', hint: '', preset: 'calm-educator' }, { label: 'Documentary', hint: '', preset: 'doc-documentary' }, { label: 'Fast tech explainer', hint: '', preset: 'tech-fast-explainer' }] };
for (const [a, id] of [['2', 'doc-documentary'], ['the second one', 'doc-documentary'], ['documentary', 'doc-documentary'], ['the last', 'tech-fast-explainer'], ['fast tech please', 'tech-fast-explainer']] as const) assert.equal(answerTo(q, a)?.preset, id, a);
assert.equal(answerTo(q, 'none of these'), null);
assert.equal(answerTo(q, 'an explainer'), null, 'two options fit');

// ---- the server side: the model chooses from what suits the frame, and what was ruled out stays out
const talk = { messages: ['a video about my trip to the museum, no music'], project: { aspect: '16:9', topic: 'A day in the museum' } };
let seen = '';
const picks = (answer: unknown) => (async (m: { content: unknown }[], o: { onProvider?: (p: string) => void }) => { seen = JSON.stringify(m); o.onProvider?.('test model'); return JSON.stringify(answer); }) as never;
const list = readTalk(talk).shortlist, third = list[2].id, byModel = await describeStyle(talk, { backend: picks({ style: third, also: ['calm-educator', third], why: 'Because it is a quiet walk.' }) });
assert.equal(byModel.by, 'test model'); assert.equal(byModel.inputs.preset, third); assert.equal(byModel.why, 'Because it is a quiet walk.');
assert.deepEqual(byModel.alternatives.map((a) => a.inputs.preset).length, 2); assert.equal(byModel.alternatives[0].inputs.preset, 'calm-educator', 'the model names the alternatives, and one that repeats is replaced');
assert.ok(byModel.inputs.traits.includes('sound-music-off') && byModel.alternatives.every((a) => a.inputs.traits.includes('sound-music-off') && a.inputs.preset !== byModel.inputs.preset), 'no music, whoever chooses');
assert.ok(Object.values(STYLE_CATALOGUE.presets).every((p) => seen.includes(`${p!.id}: `) === (p!.family !== 'short')), 'every style but those for phones');
const phone = { messages: talk.messages, project: { ...talk.project, aspect: '9:16' } };
await describeStyle(phone, { backend: picks({ style: 'short-native-captions', also: ['short-retention', 'short-quick-facts'], why: 'Because it is for phones.' }) }); assert.ok(seen.includes('short-retention: '), 'for a phone video they are there');
seen = ''; assert.equal((await describeStyle({ messages: ['edit it like Fireship'], project: { aspect: '16:9' } }, { backend: picks({ style: third, also: ['calm-educator', 'doc-history'], why: 'Because of something.' }) })).inputs.preset, 'tech-fast-explainer'); assert.equal(seen, '', 'a creator named by name needs no second opinion');
for (const wrong of [{ style: 'chumps-lab-x', why: 'nonsense nonsense' }, 'no json', { style: third, why: 'Because of something.' }]) assert.equal((await describeStyle(talk, { backend: picks(wrong) })).inputs.preset, list[0].id, 'an unusable answer changes nothing');
assert.equal((await describeStyle({ messages: ['make it pop'] }, { model: 'off' })).ask !== undefined, true);
assert.equal((await describeStyle({ messages: ['make it pop'] }, { model: 'off', asked: 2 })).ask, undefined, 'two questions at most');
// A model that is busy with something else does not keep anybody waiting.
const asleep = (() => new Promise((_, no) => { const s = assistantSignal()!; s.addEventListener('abort', () => no(s.reason)); })) as never, t0 = Date.now(), awake = setInterval(() => undefined, 20);
assert.equal((await describeStyle(talk, { backend: asleep, patience: 60 })).by, 'rules'); assert.equal(await refineStyle(now, 'it should smell of the sea', {}, { backend: asleep, patience: 60 }), null); assert.ok(Date.now() - t0 < 1500); clearInterval(awake);
const odd = await refineStyle(now, 'it should smell of the sea', {}, { backend: picks({ changes: ['color-cool-noir', 'energy-calmer'] }) });
assert.deepEqual(odd?.inputs.traits, ['color-cool-noir', 'energy-calmer']);
assert.equal(await refineStyle(now, 'it should smell of the sea', {}, { backend: picks({ changes: [] }) }), null);
assert.equal(await refineStyle(now, 'it should smell of the sea', {}, { model: 'off' }), null);

// ---- facts, and the ops
assert.ok(topicOf('my-rust-video', Array.from({ length: 40 }, () => ({ text: 'borrow' })).concat([{ text: 'the' }])).includes('borrow'));
const p = emptyProject('Style test', 1080, 1920, 30);
assert.equal(factsOf(p, []).aspect, '9:16');
const set = applySeqOps(p, styleOps(p, { preset: 'doc-documentary', traits: ['humor-no-memes'], knobs: [] }), 'user');
assert.ok(set.notes.every((n) => n.ok)); assert.equal(set.project.style?.inputs.preset, 'doc-documentary');
assert.equal(set.project.sequences[0].look, STYLE_CATALOGUE.presets['doc-documentary']!.look, 'the look comes with the style');
assert.deepEqual(styleOps(set.project, { preset: 'doc-documentary', traits: [], knobs: [] }).map((o) => o.op), ['set_style'], 'nothing to do for the look a second time');

// ---- in the assistant's chat
const ask = (message: string, history: AssistantRequest['history'] = [], project = p) => styleRequest({ dir: '.', project, message, time: 0, selection: [], history, context: { words: [], ocr: [], ocrStep: 1, motion: [] } }, { model: 'off' });
assert.equal(await ask('add a title at 3 seconds'), null);
const vagueReply = await ask('make it good');
assert.ok(vagueReply && !vagueReply.ops.length && /1\. .+ {2}2\. /.test(vagueReply.reply), vagueReply?.reply);
const second = await ask('the second one', [{ who: 'You', text: 'make it good' }, { who: 'AI', text: vagueReply.reply }]);
assert.ok(second?.ops.some((o) => o.op === 'set_style') && second.reply.includes(/2\. (.+?) {2}/.exec(vagueReply.reply)![1]), second?.reply);
const fun = await ask("it's for Shorts, make it fun, no memes");
assert.ok(fun?.ops[0].op === 'set_style' && /no memes/.test(fun.reply), fun?.reply);
const calmer = await ask('a bit calmer', [], set.project);
assert.ok(calmer && /calmer/.test(calmer.reply) && JSON.stringify(calmer.ops).includes('humor-no-memes'), 'earlier traits stay');
console.log(`style director: right ${right}/${clear} (${Math.round((right / clear) * 100)} %), asked when vague ${asked}/${vague}, needlessly ${over}/${clear}; unseen requests offered ${offered}/${unseen.length}; everything else holds`);
process.exit(0);
