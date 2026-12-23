// Requests nobody tuned the style director on: the local model writes them from each style's name and description only.
//   node ../node_modules/tsx/dist/cli.mjs scripts/style-requests.mts [per style, default 2] [file name] [plain]     (from app/; the local model must be running; writes test/fixtures/<file name>.json)
// "plain": people who are not YouTubers write them, so the words are different ones.
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { chatJson, grammarSchema, unfence } from '../server/llm';
import { aboutStyle, HOUSE_STYLES, STYLE_CATALOGUE } from '../shared/style';

const VOICES = ['a teacher', 'the owner of a small shop', 'a student', 'somebody who makes videos as a hobby', 'an engineer who hates writing messages', 'a marketing person in a small company', 'a retired person who films a lot'];
const per = Number(process.argv[2] ?? 2), file = process.argv[3] ?? 'style-requests', plainPeople = process.argv[4] === 'plain', out: { style: string; message: string; topic: string }[] = [], t0 = Date.now();
const schema = z.strictObject({ requests: z.array(z.strictObject({ topic: z.string().min(8).max(90), message: z.string().min(20).max(190) })).min(per).max(per) });
for (const p of Object.values(STYLE_CATALOGUE.presets)) {
	if ((HOUSE_STYLES as readonly string[]).includes(p!.id)) continue;
	const text = await chatJson([
		{ role: 'system', content: `You are ${plainPeople ? VOICES[out.length % VOICES.length] : 'a YouTube creator'} who writes to a video editor. You get a description of how a finished video should look and feel. Invent ${per} different videos that would suit it, and for each write the short message you would send: what the video is, who it is for, or how it should feel. Casual, 10 to 28 words, in your own words. Never repeat the description, never give the style a name, never mention fonts or colours unless a normal person would. topic: what the video is about, as a title. JSON only.` },
		{ role: 'user', content: `${p!.name}: ${aboutStyle(p!)} Usually about ${p!.fit.topics.slice(0, 3).join(', ').replace(/-/g, ' ')}. ${p!.fit.aspects.includes('16:9') ? '' : 'It is a vertical video.'}` },
	], { route: 'local', schemaName: 'requests', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), maxTokens: 90 * per + 60, temperature: 0.8, localEffort: 'off' });
	for (const r of schema.parse(JSON.parse(unfence(text))).requests) out.push({ style: p!.id, ...r });
	console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s  ${p!.id}: ${out.at(-1)!.message}`);
}
writeFileSync(`test/fixtures/${file}.json`, JSON.stringify(out, null, '\t') + '\n');
