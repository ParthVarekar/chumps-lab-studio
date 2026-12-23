// The style director on the 84 conversations of docs/style/selection-benchmark.md, with rules alone or with the local model.
//   node ../node_modules/tsx/dist/cli.mjs test/style-bench.mts [model] [-v]     (from app/)
import { readFileSync } from 'node:fs';
import { describeStyle } from '../server/style-director';
import { composeStyle } from '../shared/style';

interface Case { id: string; category: string; messages: string[]; project?: { durationSec?: number; aspect?: string; topicSummary?: string; platform?: string | null }; accept: string[]; reject: string[]; mustAvoid: string[]; shouldAsk: boolean }
const CASES = JSON.parse(readFileSync(new URL('./fixtures/style-conversations.json', import.meta.url), 'utf8')) as Case[];
const verbose = process.argv.includes('-v'), model = process.argv.includes('model') ? 'auto' as const : 'off' as const, ms: number[] = [];
let right = 0, clear = 0, rejected = 0, asked = 0, vague = 0, over = 0, valid = 0, offered = 0;
for (const c of CASES) {
	const s = await describeStyle({ messages: c.messages, project: { durationSec: c.project?.durationSec, aspect: c.project?.aspect, topic: c.project?.topicSummary, platform: c.project?.platform } }, { route: 'local', model, patience: 60_000 }), pick = s.inputs.preset, all = [pick, ...s.alternatives.map((a) => a.inputs.preset)];
	ms.push(s.ms);
	try { for (const x of [s, ...s.alternatives]) composeStyle(x.inputs); valid++; } catch (e) { console.log(c.id, 'INVALID', (e as Error).message); }
	const said = c.messages.join(' // ').slice(0, 110);
	if (c.shouldAsk) { vague++; if (s.ask) asked++; else if (verbose) console.log(c.id, 'did not ask:', said, '→', pick); continue; }
	clear++;
	if (s.ask) { over++; if (verbose) console.log(c.id, 'asked needlessly:', said, '|', s.ask.question); }
	if (c.accept.includes(pick)) right++; else if (verbose) console.log(c.id, 'WRONG', all.join(', '), '| wanted', c.accept.join(', '), '|', said);
	if (c.reject.includes(pick)) { rejected++; if (verbose) console.log('   and that one was ruled out'); }
	if (all.some((x) => c.accept.includes(x))) offered++;
}
const pc = (k: number, n: number) => `${k}/${n} (${Math.round((k / n) * 100)} %)`;
console.log(`${model === 'auto' ? 'model chooses' : 'rules only'}: right ${pc(right, clear)}, among the three offered ${pc(offered, clear)}, ruled-out picks ${rejected}, asked when vague ${pc(asked, vague)}, asked needlessly ${pc(over, clear)}, valid ${valid}/${CASES.length}, median ${ms.sort((a, b) => a - b)[ms.length >> 1]} ms`);
process.exit(0);
