// The style director on requests nobody tuned it on (test/fixtures/style-requests.json, written by a model from the styles' descriptions).
//   node ../node_modules/tsx/dist/cli.mjs test/style-requests.mts [model] [-v] [--choices=6] [--file=style-requests-2]     (from app/; "model": the local model chooses)
import { readFileSync } from 'node:fs';
import { describeStyle } from '../server/style-director';
import { STYLE_CATALOGUE } from '../shared/style';

const all = JSON.parse(readFileSync(new URL(`./fixtures/${process.argv.find((a) => a.startsWith('--file='))?.slice(7) ?? 'style-requests'}.json`, import.meta.url), 'utf8')) as { style: string; message: string; topic: string }[], model = process.argv.includes('model'), verbose = process.argv.includes('-v');
const family = (id: string) => STYLE_CATALOGUE.presets[id]!.family, ms: number[] = []; let first = 0, offered = 0, near = 0, asked = 0, chose = 0;
for (const r of all) {
	const p = STYLE_CATALOGUE.presets[r.style]!, vertical = !p.fit.aspects.includes('16:9'), s = await describeStyle({ messages: [r.message], project: { topic: r.topic, aspect: vertical ? '9:16' : '16:9', durationSec: Math.round(Math.sqrt(p.fit.lengthSec[0] * p.fit.lengthSec[1])) } }, { route: 'local', model: model ? 'auto' : 'off', patience: 60_000, choices: Number(process.argv.find((a) => a.startsWith('--choices='))?.slice(10)) || undefined });
	const ids = [s.inputs.preset, ...s.alternatives.map((a) => a.inputs.preset)], shown = s.ask ? s.ask.options.map((o) => o.preset) : ids;
	ms.push(s.ms); if (s.by !== 'rules') chose++; if (s.ask) asked++;
	if (ids[0] === r.style) first++; else if (verbose) console.log(`${r.style.padEnd(26)} → ${ids.join(', ')}${s.ask ? ' (asked)' : ''}\n     ${r.message} | ${r.topic}`);
	if (shown.includes(r.style)) offered++; if (family(ids[0]) === family(r.style)) near++;
}
const n = all.length, pc = (k: number) => `${k}/${n} (${Math.round((k / n) * 100)} %)`;
console.log(`${model ? 'model chooses' : 'rules only'}: the very style first ${pc(first)}, among the three offered ${pc(offered)}, right family ${pc(near)}, asked ${pc(asked)}, chosen by the model ${chose}, median ${ms.sort((a, b) => a - b)[n >> 1]} ms`);
process.exit(0);
