// How well does the editor's AI work on the local model (Qwen4-35B-A3B by default)? Runs the REAL assistant (assistant2) and element designer
// (designElement) on a QA copy of showcase and scores each answer. The assistant's ops are only dry-run.
//   node ../node_modules/tsx/dist/cli.mjs test/ai-bench.mts [--only assistant|elements] [--cases marker,zoom] [--ai qwen|auto|cloud]
//     [--assistant-effort off|low|high] [--assistant-strict 0|1] [--frame auto|always|never] [--frame-w 768]
//     [--element-effort off,low,low] [--element-strict 0|1] [--project D:/ChumpsLabStudio/projects/_qa-ai-bench] [--out D:/ChumpsLabStudio/cache/ai-bench]
// With --ai qwen (the default here) it never touches the cloud quota.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const flag = (k: string, d?: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
// The modules read their tuning from the environment when they load: set it first, import after.
process.env.CLS_AI = flag('--ai', 'qwen');
for (const [f, e] of [['--assistant-effort', 'CLS_ASSISTANT_EFFORT'], ['--assistant-strict', 'CLS_ASSISTANT_STRICT'], ['--frame', 'CLS_ASSISTANT_FRAME'], ['--frame-w', 'CLS_ASSISTANT_FRAME_W'], ['--element-effort', 'CLS_ELEMENT_EFFORT'], ['--element-strict', 'CLS_ELEMENT_STRICT']] as const) {
	const v = flag(f);
	if (v !== undefined) process.env[e] = v;
}
const { assistant2 } = await import('../server/assistant2');
const { designElement } = await import('../server/elements');
const { loadStudio } = await import('../server/studio');
const { activeSequence } = await import('@cls/engine/src/seq/schema');
type SeqOp = import('../shared/seqops').SeqOp;

const ROOT = process.env.CLS_STUDIO_ROOT || 'D:/ChumpsLabStudio';
const DIR = path.resolve(flag('--project', path.join(ROOT, 'projects', '_qa-ai-bench'))!);
if (!path.basename(DIR).startsWith('_qa-')) throw new Error('Use --project with a _qa-* project copy of showcase.');
const OUT = flag('--out', path.join(ROOT, 'cache', 'ai-bench'))!;
mkdirSync(OUT, { recursive: true });
const ONLY = flag('--only');
const CASES = flag('--cases')?.split(',') ?? null;
const project = loadStudio(DIR).project;
const seq = activeSequence(project);
const v1 = seq.videoTracks[0].clips.map((c) => c.id);
const near = (a: unknown, b: number, tol = 0.4) => typeof a === 'number' && Math.abs(a - b) <= tol;
type Op = Record<string, any>;

// ------------------------------------------------------------------ assistant cases: message → does the answer contain the right op?
const ASSISTANT: { id: string; time: number; message: string; pass: (ops: Op[]) => boolean }[] = [
	{ id: 'marker', time: 0, message: 'Add a marker at 3 seconds called Intro.', pass: (o) => o.some((x) => x.op === 'add_marker' && near(x.at, 3) && /intro/i.test(x.name ?? '')) },
	{ id: 'cut', time: 10, message: 'Cut the footage at 10 seconds.', pass: (o) => o.some((x) => (x.op === 'razor' && near(x.at, 10)) || x.op === 'add_edit') },
	{ id: 'dissolve', time: 0, message: 'Add a cross dissolve at the start of V1.', pass: (o) => o.some((x) => x.op === 'set_transition' && /cross_dissolve/.test(x.type ?? '') && v1.includes(x.id)) },
	{ id: 'blur', time: 30, message: 'Blur the footage on V1 a little.', pass: (o) => o.some((x) => x.op === 'add_effect' && x.type === 'gaussian_blur' && (x.ids ?? []).some((id: string) => v1.includes(id))) },
	{ id: 'mute', time: 0, message: 'Mute track A2.', pass: (o) => o.some((x) => x.op === 'set_track' && x.id === 'A2' && x.muted === true) },
	{ id: 'title', time: 5, message: 'Add a title that says "Loops" at 5 seconds for 2 seconds.', pass: (o) => o.some((x) => x.op === 'add_clip' && near(x.at, 5) && JSON.stringify(x.graphic ?? x.component ?? {}).toLowerCase().includes('loops')) },
	{ id: 'zoom', time: 12, message: 'Zoom in on the code in the editor at 12 seconds for 2 seconds.', pass: (o) => o.some((x) => x.op === 'add_clip' && near(x.at, 12, 0.6) && (x.effects ?? []).some((e: Op) => e.type === 'zoom')) },
	{ id: 'speed', time: 40, message: 'Make the footage play at 150% speed.', pass: (o) => o.some((x) => x.op === 'set_clip' && near(x.speed, 1.5, 0.01)) },
	{ id: 'captions', time: 2, message: 'Add burned-in captions for the first 6 seconds of narration.', pass: (o) => o.some((x) => x.op === 'set_captions' && (x.segments ?? []).length > 0 && (x.segments as Op[]).every((s) => typeof s.text === 'string' && s.start < s.end)) },
	{ id: 'volume', time: 0, message: 'Turn the narration on A1 down by 6 dB.', pass: (o) => o.some((x) => (x.op === 'set_param' && /volume/.test(x.effect ?? '') && typeof x.value === 'number') || (x.op === 'set_track' && x.id === 'A1' && typeof x.volume === 'number' && x.volume < 0) || x.op === 'set_keyframes') },
];

// ------------------------------------------------------------------ element briefs: does the designer produce a spec that passes every check?
const ELEMENTS = [
	{ id: 'rocket', brief: 'a small rocket with a flickering flame' },
	{ id: 'chart', brief: 'a three-bar chart with a caption' },
	{ id: 'stack3d', brief: 'a 3D stack of three layers labelled App, API and Database' },
	{ id: 'ring', brief: 'a circular progress ring that fills to 72% with the number in the middle' },
	{ id: 'wifi', brief: 'a wifi icon whose bars light up one by one' },
];

interface Row { kind: string; id: string; ok: boolean; ms: number; via: string; detail: string }
const rows: Row[] = [];
const log = (r: Row) => { rows.push(r); console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.kind.padEnd(9)} ${r.id.padEnd(9)} ${String(r.ms).padStart(6)} ms  ${r.via.padEnd(26)} ${r.detail.slice(0, 150)}`); };

if (ONLY !== 'elements') {
	for (const c of ASSISTANT.filter((x) => !CASES || CASES.includes(x.id))) {
		const r = await assistant2({ dir: DIR, project, message: c.message, time: c.time, selection: [] });
		const applied = r.notes.length > 0 && r.notes.every((n) => n.ok);
		const ok = c.pass(r.ops as unknown as Op[]) && applied;
		log({ kind: 'assistant', id: c.id, ok, ms: r.ms, via: r.via ?? '?', detail: `${r.ops.map((o: SeqOp) => o.op).join(',') || '(no ops)'}${applied ? '' : ` | dry run: ${r.notes.filter((n) => !n.ok).map((n) => n.message).join('; ').slice(0, 80) || 'no ops'}`} | "${r.reply.slice(0, 60)}"` });
		writeFileSync(path.join(OUT, `assistant-${c.id}.json`), JSON.stringify(r, null, 1));
	}
}
if (ONLY !== 'assistant') {
	for (const e of ELEMENTS.filter((x) => !CASES || CASES.includes(x.id))) {
		const r = await designElement({ dir: DIR, brief: e.brief, region: { x: 66, y: 22, w: 22, h: 39 }, time: 38, duration: 4 });
		const errs = r.issues.filter((i) => i.level === 'error');
		log({ kind: 'element', id: e.id, ok: r.ok && !errs.length, ms: r.ms, via: r.say.match(/\(([^()]*(?:\([^()]*\))?)\)\.?$/)?.[1] ?? '?', detail: `attempts ${r.attempts} | ${r.ok ? `"${r.spec?.name}" ${r.spec?.nodes.length} nodes, ${r.spec?.params.length} params` : r.say}` });
		writeFileSync(path.join(OUT, `element-${e.id}.json`), JSON.stringify(r, null, 1));
	}
}
const pass = rows.filter((r) => r.ok).length;
const med = (k: string) => { const ms = rows.filter((r) => r.kind === k).map((r) => r.ms).sort((a, b) => a - b); return ms.length ? ms[Math.floor(ms.length / 2)] : 0; };
console.log(`\n${pass}/${rows.length} pass · median assistant ${med('assistant')} ms · median element ${med('element')} ms`);
writeFileSync(path.join(OUT, `summary-${Date.now()}.json`), JSON.stringify({ argv: process.argv.slice(2), rows }, null, 1));
process.exit(0);
