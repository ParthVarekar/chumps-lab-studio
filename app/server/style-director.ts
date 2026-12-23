/**
 * The style director: what a creator says → a style for the video, or one question. Rules read the conversation
 * (shared/style-match.ts): what must be avoided, whether something has to be asked, and which styles match. If a model is
 * running it chooses the style, and what the creator ruled out is applied by code whatever it says. Without a model the best
 * match is taken. How often each of them is right: docs/ai/results.md.
 */
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { z } from 'zod';
import { applySeqOps, seqDuration, type SeqOp } from '../shared/seqops';
import { aboutStyle, composeStyle, projectStyleProfile, STYLE_CATALOGUE, type StyleBrief, type StyleInputs, type StyleProfile } from '../shared/style';
import { answerTo, describesVideo, inputsFor, isStyleTalk, readChange, readTalk, withTrait, type StyleQuestion, type StyleReading, type StyleTalk } from '../shared/style-match';
import { loadContext } from './context';
import type { AssistantRequest, AssistantResult } from './intent-assistant';
import { chatJson, grammarSchema, inTime, qwenAvailable, unfence, usesQwen, type ChatOptions } from './llm';

export interface StyleOffer { inputs: StyleInputs; name: string; about: string; why: string }
export interface StyleSuggestion extends StyleOffer { alternatives: StyleOffer[]; /** ruled out or asked for by name */ said: string[]; ask?: StyleQuestion; brief: StyleBrief; /** "rules", or the model that chose */ by: string; ms: number }
export interface StyleRefined extends StyleOffer { said: string[]; swapped: boolean; by: string; ms: number }
export interface DirectorOptions { route?: ChatOptions['route']; /** off: rules only */ model?: 'auto' | 'off'; backend?: typeof chatJson; /** questions asked so far in this conversation */ asked?: number; /** how many of the best matches the model chooses from; all styles when left out */ choices?: number; /** milliseconds the model gets */ patience?: number }

const FILLER = new Set('the and that this with you your for are was were have has had but not can will just like what when then there here they them their from about into over some more very really okay yeah going want need know think also because would could should which while where how all one two three get got let make makes made use used using now see look right actually basically stuff thing things gonna something'.split(' '));
/** What the video is about: its name and the words said most, never whole sentences. */
export function topicOf(name: string, words: readonly { text: string }[]): string {
	const n = new Map<string, number>();
	for (const w of words) { const k = w.text.toLowerCase().replace(/[^a-z0-9+#]+/g, ''); if (k.length > 3 && !FILLER.has(k)) n.set(k, (n.get(k) ?? 0) + 1); }
	const least = Math.max(3, words.length / 400);
	return [name.replace(/[-_]+/g, ' '), ...[...n].filter(([, c]) => c >= least).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([w]) => w)].join(' ');
}
const SHAPES: [number, string][] = [[16 / 9, '16:9'], [1, '1:1'], [4 / 5, '4:5'], [9 / 16, '9:16']];
export function factsOf(p: Project, words: readonly { text: string }[]): NonNullable<StyleTalk['project']> {
	const s = activeSequence(p), r = s.width / s.height, seconds = seqDuration(s);
	return { aspect: SHAPES.reduce((a, b) => (Math.abs(Math.log(r / b[0])) < Math.abs(Math.log(r / a[0])) ? b : a))[1], durationSec: seconds > 1 ? Math.round(seconds) : undefined, topic: topicOf(p.name, words) };
}

const offer = (inputs: StyleInputs, why: string): StyleOffer => { const p = STYLE_CATALOGUE.presets[inputs.preset]!; return { inputs, name: p.name, about: aboutStyle(p), why }; };
const because = (why: readonly string[], topic?: string, phone = false) => (why.length ? `You said ${why.map((w) => (w.startsWith('like ') ? w : `“${w}”`)).join(', ')}` : phone ? 'It is made for phones' : topic ? 'It fits what the video is about' : 'A safe start for a screen recording');
const briefOf = (talk: StyleTalk, r: StyleReading): StyleBrief => ({
	aspect: r.aspect, platform: talk.project?.platform ?? undefined, topic: talk.project?.topic?.slice(0, 200) || undefined, durationSec: talk.project?.durationSec,
	mustAvoid: r.said.filter((s) => /^no |still|few/.test(s)), mustHave: r.said.filter((s) => !/^no |still|few/.test(s)), references: r.shortlist[0].why.filter((w) => w.startsWith('like ')).map((w) => w.slice(5)),
});

/** A model that is busy with something else must not keep a person waiting: after this many milliseconds the rules decide. */
const PATIENCE = 12_000;
const PICK = `You choose the editing style of a video. You get what the creator said and a short list of styles. Choose the one the creator would be happiest with.
What the creator said counts most: the kind of video, who it is for, how it should feel. What the video is about only decides between styles that fit equally well.
also: two other styles that would suit it, the better one first.
why: one short sentence to the creator, starting with "Because", without the name of the style. JSON only.`;
async function choose(talk: StyleTalk, r: StyleReading, o: DirectorOptions): Promise<{ id: string; also: string[]; why: string; model: string }> {
	// The whole catalogue in a fixed order: the local server reads it once and answers from its cache after that. Phone styles only for phone videos.
	const f = talk.project ?? {}, upright = r.aspect === '9:16', all = Object.values(STYLE_CATALOGUE.presets).filter((p) => upright || p!.family !== 'short' || r.shortlist[0].id === p!.id).map((p) => p!.id);
	const ids = (o.choices && o.choices < all.length ? r.ranked.slice(0, o.choices) : all) as [string, ...string[]], schema = z.strictObject({ style: z.enum(ids), also: z.array(z.enum(ids)).min(2).max(2), why: z.string().min(8).max(150) });
	const list = ids.map((id) => { const p = STYLE_CATALOGUE.presets[id]!; return `${id}: ${p.name}. ${p.description} For ${p.fit.topics.slice(0, 5).join(', ').replace(/-/g, ' ')}. Not for ${p.fit.avoidWhen.slice(0, 2).join(', ')}.`; }).join('\n');
	let model = 'model';
	const out = await (o.backend ?? chatJson)([
		{ role: 'system', content: `${PICK}\n\nStyles:\n${list}` },
		{ role: 'user', content: `The video: ${f.topic || 'unknown'}${f.durationSec ? `, ${f.durationSec} seconds` : ''}${r.aspect ? `, ${r.aspect}` : ''}${f.platform ? `, for ${f.platform}` : ''}.\nThe creator said:\n${talk.messages.map((m) => `- ${m}`).join('\n')}` },
	], { route: o.route, schemaName: 'style', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), maxTokens: 160, temperature: 0, localEffort: 'off', onProvider: (m) => { model = m; } });
	const got = schema.parse(JSON.parse(unfence(out)));
	return { id: got.style, also: got.also, why: got.why, model };
}
const modelReady = async (o: DirectorOptions) => o.model !== 'off' && (!!o.backend || !usesQwen(o.route) || (await qwenAvailable()));

/** A style for the video from what was said about it, two others that would do, and at most one question. */
export async function describeStyle(talk: StyleTalk, o: DirectorOptions = {}): Promise<StyleSuggestion> {
	const t0 = Date.now(), r = readTalk(talk), ask = (o.asked ?? 0) < 2 ? r.ask : undefined;
	let first = r.shortlist[0].id, also: string[] = [], forPhone = (id: string) => r.aspect === '9:16' && STYLE_CATALOGUE.presets[id]!.family === 'short', why = because(r.shortlist[0].why, talk.project?.topic, forPhone(first)), by = 'rules';
	// A question is asked at once; a creator or a style that was named by name needs no second opinion.
	if (!ask && talk.messages.length && !r.named && (await modelReady(o))) {
		try { const got = await inTime(o.patience ?? PATIENCE, () => choose(talk, r, o)); first = got.id; also = got.also; why = got.why; by = got.model; } catch { /* the rules' own choice stands */ }
	}
	const others = [...new Set([...also, ...r.shortlist.map((s) => s.id)])].filter((id) => id !== first).slice(0, 2);
	return { ...offer(inputsFor(r, first), why), alternatives: others.map((id) => offer(inputsFor(r, id), because(r.shortlist.find((s) => s.id === id)?.why ?? [], talk.project?.topic, forPhone(id)))), said: r.said, ask, brief: briefOf(talk, r), by, ms: Date.now() - t0 };
}

const REFINE = `A creator wants to change the editing style of a video a little. Choose the changes that do what they say, one or two, at most three. If nothing in the list does it, choose none. JSON only.`;
/** A follow-up changes the style there is instead of starting over. Null: it is not clear what should change. */
export async function refineStyle(now: StyleInputs, message: string, talk: Omit<StyleTalk, 'messages'> = {}, o: DirectorOptions = {}): Promise<StyleRefined | null> {
	const t0 = Date.now(), read = readChange(message, now, talk);
	if (read) { composeStyle(read.inputs); return { ...offer(read.inputs, read.said.join(', ')), said: read.said, swapped: read.swapped, by: 'rules', ms: Date.now() - t0 }; }
	if (!(await modelReady(o))) return null;
	const all = Object.values(STYLE_CATALOGUE.traits).filter((t) => !!t && !now.traits.includes(t.id)), schema = z.strictObject({ changes: z.array(z.enum(all.map((t) => t!.id) as [string, ...string[]])).max(3) });
	let by = 'model';
	try {
		const out = await inTime(o.patience ?? PATIENCE, () => (o.backend ?? chatJson)([{ role: 'system', content: REFINE }, { role: 'user', content: `Changes:\n${all.map((t) => `${t!.id}: ${t!.description}`).join('\n')}\n\nThe creator said: ${message}` }], { route: o.route, schemaName: 'refine', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), maxTokens: 120, temperature: 0, localEffort: 'off', onProvider: (m) => { by = m; } }));
		const { changes } = schema.parse(JSON.parse(unfence(out)));
		if (!changes.length) return null;
		const traits = changes.reduce((a, id) => withTrait(a, id), now.traits), inputs = { ...now, traits };
		composeStyle(inputs);
		const said = changes.filter((c) => traits.includes(c)).map((c) => STYLE_CATALOGUE.traits[c]!.name.toLowerCase());
		return { ...offer(inputs, said.join(', ')), said, swapped: false, by, ms: Date.now() - t0 };
	} catch { return null; }
}

/** The inputs of the style a project has, also when it never chose one. */
export const inputsNow = (p: Project): StyleInputs => p.style?.inputs ?? { preset: projectStyleProfile(p).id, traits: [], knobs: [] };
/** Everything that makes a style the project's own: the style itself, and its look on the sequence. One undo step. */
export function styleOps(p: Project, inputs: StyleInputs, extra: { brief?: StyleBrief; reasons?: string[] } = {}): SeqOp[] {
	const profile: StyleProfile = composeStyle(inputs), look = typeof profile.look === 'string' ? profile.look : undefined;
	return [{ op: 'set_style', style: { inputs, ...extra } }, ...(look && activeSequence(p).look !== look ? [{ op: 'set_sequence', look }] : [])] as SeqOp[];
}

// ------------------------------------------------------------------ in the assistant's chat
const listed = (q: StyleQuestion) => `${q.question} ${q.options.map((o, i) => `${i + 1}. ${o.label}`).join('  ')}`;
/** The question the director asked last in this chat, read back from its own words. */
function askedBefore(history: AssistantRequest['history']): StyleQuestion | null {
	const last = history?.at(-1), names = [...(last?.text ?? '').matchAll(/\d\. (.+?)(?= {2}\d\. |$)/g)].map((m) => m[1].trim());
	const options = names.flatMap((n) => { const p = Object.values(STYLE_CATALOGUE.presets).find((x) => x!.name === n); return p ? [{ label: p.name, hint: '', preset: p.id }] : []; });
	return options.length >= 2 && options.length === names.length ? { question: '', options } : null;
}
/** A message to the assistant about the style of the whole video becomes a style, a change of it, or a question. Null: it is about something else. */
export async function styleRequest(a: AssistantRequest, o: DirectorOptions = {}): Promise<AssistantResult | null> {
	const t0 = Date.now(), question = askedBefore(a.history), answer = question && answerTo(question, a.message);
	if (!answer && !isStyleTalk(a.message)) return null;
	const facts = factsOf(a.project, (a.context ?? loadContext(a.dir)).words), now = inputsNow(a.project), edited = activeSequence(a.project).videoTracks.some((t) => t.clips.some((c) => c.meta.reason?.startsWith('Auto edit')));
	const done = (inputs: StyleInputs, reply: string, by: string, extra?: { brief?: StyleBrief; reasons?: string[] }): AssistantResult => { const ops = styleOps(a.project, inputs, extra); return { reply: `${reply} ${edited ? 'Colours and type change at once; run Auto Edit again to have it cut that way too.' : 'Auto Edit cuts the recording in this style.'}`, ops, notes: applySeqOps(a.project, ops, 'ai').notes, via: by, ms: Date.now() - t0 }; };
	if (answer) return done({ ...now, preset: answer.preset, mix: undefined, knobs: [], sectionTraits: undefined }, `${answer.label}: ${aboutStyle(STYLE_CATALOGUE.presets[answer.preset]!)}`, 'rules');
	const change = a.project.style && !describesVideo(a.message) ? await refineStyle(now, a.message, { project: facts }, o) : null;
	if (change) return done(change.inputs, change.swapped ? `${change.name}: ${change.about}` : `Changed in the style: ${change.said.join(', ')}.`, change.by, { reasons: change.said });
	// What the creator said earlier in this chat about the style counts too.
	const talk: StyleTalk = { messages: [...(a.history ?? []).filter((h) => /user|you/i.test(h.who) && isStyleTalk(h.text)).map((h) => h.text).slice(-4), a.message], project: facts, current: a.project.style?.inputs.preset };
	const s = await describeStyle(talk, { ...o, route: a.route });
	if (s.ask) return { reply: listed(s.ask), ops: [], notes: [], via: s.by, ms: Date.now() - t0 };
	return done(s.inputs, `${s.name}${s.said.length ? `, with ${s.said.join(', ')}` : ''}: ${s.about} ${s.why.replace(/[.!]*$/, '.')}`, s.by, { brief: s.brief, reasons: [s.why] });
}
