// Can somebody tell the styles apart who sees only pictures? The local vision model gets eight contact sheets of the same recording and eight names, and matches them.
//   node ../node_modules/tsx/dist/cli.mjs test/style-blind.mts [folder with <style>.jpg]     (from app/)
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { chatJson, grammarSchema, unfence, type ContentPart } from '../server/llm';
import { aboutStyle, STYLE_CATALOGUE } from '../shared/style';

const DIR = process.argv[2] ?? 'D:/ChumpsLabStudio/cache/style-eval/blind', EIGHT = ['tech-fast-explainer', 'tutorial-minimal', 'calm-educator', 'doc-documentary', 'comedy-reaction', 'gaming-hype', 'pro-product-demo', 'aesthetic-synthwave'];
const rounds = [[5, 2, 7, 0, 3, 6, 1, 4], [1, 6, 4, 3, 0, 5, 2, 7]], letters = 'ABCDEFGH', styles = z.enum(EIGHT as [string, ...string[]]);
let right = 0, all = 0;
for (const order of rounds) {
	const t0 = Date.now(), content: ContentPart[] = order.flatMap((k, i) => [{ type: 'text' as const, text: `Sheet ${letters[i]}:` }, { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${readFileSync(`${DIR}/${EIGHT[k]}.jpg`).toString('base64')}` } }]);
	content.push({ type: 'text', text: 'Which style is each sheet? Look at the colour of the ground, the accent colour, the type, the captions and how much is laid over the recording. Every style is there exactly once.' });
	const schema = z.strictObject(Object.fromEntries([...letters].map((l) => [l, z.strictObject({ seen: z.string().max(90), style: styles })])) as Record<string, z.ZodType<{ seen: string; style: string }>>);
	const out = await chatJson([
		{ role: 'system', content: `The same screen recording was edited in eight styles. You see eight moments of each edit on a sheet, and match the sheets to the styles.\n\n${EIGHT.map((x) => `${x}: ${STYLE_CATALOGUE.presets[x]!.name}. ${aboutStyle(STYLE_CATALOGUE.presets[x]!)}`).join('\n')}\n\nJSON only.` },
		{ role: 'user', content },
	], { route: 'local', schemaName: 'blind', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' })), maxTokens: 900, temperature: 0, localEffort: 'off' });
	const got = schema.parse(JSON.parse(unfence(out)));
	order.forEach((k, i) => { const g = got[letters[i]]; all++; if (g.style === EIGHT[k]) right++; console.log(`${g.style === EIGHT[k] ? 'right' : 'WRONG'}  ${EIGHT[k]} → ${g.style}   ${g.seen}`); });
	console.log(`   ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
console.log(`matched correctly: ${right}/${all}`);
process.exit(0);
