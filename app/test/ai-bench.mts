// How well does the editor's AI work on the local model (Qwen4-35B-A3B by default)? Runs the REAL assistant (assistant2) and element designer
// (designElement) on a QA copy of showcase and scores each answer. The assistant's ops are only dry-run.
//   node ../node_modules/tsx/dist/cli.mjs test/ai-bench.mts [--only assistant|elements] [--cases marker,zoom] [--ai qwen|auto|cloud]
//     [--assistant-effort off|low] [--assistant-strict 0|1] [--frame always|never] [--frame-w 768]
//     [--element-effort off,low,low] [--element-strict 0|1] [--project D:/ChumpsLabStudio/projects/_qa-ai-bench] [--out D:/ChumpsLabStudio/cache/ai-bench]
// With --ai qwen (the default here) it never touches the cloud quota.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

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
const { activeSequence, allTracks } = await import('@cls/engine/src/seq/schema');
const { loadContext } = await import('../server/context');
const { applySeqOps, seqDuration } = await import('../shared/seqops');
type AssistantResult = import('../server/intent-assistant').AssistantResult;
type SeqOp = import('../shared/seqops').SeqOp;

const ROOT = process.env.CLS_STUDIO_ROOT || 'D:/ChumpsLabStudio';
const DIR = path.resolve(flag('--project', path.join(ROOT, 'projects', '_qa-ai-bench'))!);
if (!path.basename(DIR).startsWith('_qa-')) throw new Error('Use --project with a _qa-* project copy of showcase.');
const OUT = flag('--out', path.join(ROOT, 'cache', 'ai-bench'))!;
mkdirSync(OUT, { recursive: true });
const ONLY = flag('--only');
const CASES = flag('--cases')?.split(',') ?? null;
const REPAIRS = process.argv.includes('--repairs');
const project = loadStudio(DIR).project;
const seq = activeSequence(project);
const v1 = seq.videoTracks[0].clips.map((c) => c.id);
const ocr = new Map(loadContext(DIR).ocr.map((entry) => [entry.id, entry.text]));
const near = (a: unknown, b: number, tol = 0.4) => typeof a === 'number' && Math.abs(a - b) <= tol;
type Op = Record<string, any>;
type Sequence = ReturnType<typeof activeSequence>;
const clipIds = (s: Sequence) => new Map(allTracks(s).flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)));
const originalClips = clipIds(seq);
const unchangedClips = (s: Sequence) => {
	const actual = clipIds(s);
	return [...originalClips].every(([id, clip]) => isDeepStrictEqual(actual.get(id), clip));
};
const component = (r: AssistantResult, name: string, at?: number, text?: string) => r.ops.some((op) => op.op === 'add_clip' && op.component?.component === name && (at === undefined || near(op.at, at)) && (!text || JSON.stringify(op.component.props).toLowerCase().includes(text.toLowerCase())));
const includes = (r: AssistantResult, name: string) => r.plan?.some((step) => step.intent === name);
const only = (ops: Op[], ...names: string[]) => ops.every((op) => names.includes(op.op));
const codeTarget = (r: AssistantResult) => r.plan?.some((step) => step.intent === 'zoom_on' && typeof step.target === 'string' && /\.cpp\b|\b(cout|include|int|main|return|while|for)\b.*[();<]/i.test(ocr.get(step.target) ?? ''));
const zoom = (o: Op[], t: number) => o.some((x) => x.op === 'add_clip' && near(x.at, t, 0.4) && x.effects?.some((effect: Op) => effect.type === 'zoom'));
const captions = (o: Op[], end?: number) => o.some((x) => x.op === 'set_captions' && x.segments?.length > 0 && x.segments.every((s: Op) => typeof s.text === 'string' && s.start < s.end && (end === undefined || s.end <= end + 0.04)));
const marker = (o: Op[], name: string, time: number) => o.some((x) => x.op === 'add_marker' && near(x.at, time) && x.name?.toLowerCase() === name.toLowerCase());

// ------------------------------------------------------------------ assistant cases: message → does the answer contain the right op?
type AssistantCase = { id: string; time: number; message: string; question?: boolean; vision?: boolean; pass: (ops: Op[], result: AssistantResult, after: Sequence) => unknown };
const ASSISTANT: AssistantCase[] = [
	{ id: 'marker', time: 0, message: 'Add a marker at 3 seconds called Intro.', pass: (o) => marker(o, 'Intro', 3) && only(o, 'add_marker') },
	{ id: 'cut', time: 10, message: 'Cut the footage at 10 seconds.', pass: (o, _r, after) => o.some((x) => x.op === 'razor' && near(x.at, 10) && x.ids?.some((id: string) => v1.includes(id))) && only(o, 'razor') && near(seqDuration(after), seqDuration(seq), 0.04) },
	{ id: 'dissolve', time: 0, message: 'Add a cross dissolve at the start of V1.', pass: (o) => o.some((x) => x.op === 'set_transition' && x.type === 'cross_dissolve' && x.side === 'in' && x.id === v1[0]) && only(o, 'set_transition') },
	{ id: 'blur', time: 30, message: 'Blur the footage on V1 a little.', pass: (o) => o.some((x) => x.op === 'add_effect' && x.type === 'gaussian_blur' && x.ids?.some((id: string) => v1.includes(id))) && only(o, 'add_effect') },
	{ id: 'mute', time: 0, message: 'Mute track A2.', pass: (o, _r, after) => only(o, 'set_track') && after.audioTracks.find((t) => t.id === 'A2')?.muted },
	{ id: 'title', time: 5, message: 'Add a title that says "Loops" at 5 seconds for 2 seconds.', pass: (o, r, after) => component(r, 'Title', 5, 'Loops') && o.some((x) => x.op === 'add_clip' && near(x.duration, 2, 0.05)) && unchangedClips(after) && only(o, 'add_track', 'add_clip') },
	{ id: 'zoom', time: 12, message: 'Zoom in on the code in the editor at 12 seconds for 2 seconds.', pass: (o, r) => zoom(o, 12) && codeTarget(r) },
	{ id: 'speed', time: 40, message: 'Make the footage play at 150% speed.', pass: (o) => o.some((x) => x.op === 'set_clip' && v1.includes(x.id) && near(x.speed, 1.5, 0.01)) && only(o, 'set_clip') },
	{ id: 'captions', time: 2, message: 'Add burned-in captions for the first 6 seconds of narration.', pass: (o) => captions(o, 6) && only(o, 'set_captions') },
	{ id: 'volume', time: 0, message: 'Turn the narration on A1 down by 6 dB.', pass: (o, _r, after) => only(o, 'set_track') && after.audioTracks.find((t) => t.id === 'A1')?.volume === -6 },
	{ id: 'intro', time: 0, message: 'Make the intro punchier. Give it a short title about loops and then punch in on the center.', pass: (o, r, after) => component(r, 'Title', undefined, 'loop') && o.some((x) => x.op === 'add_clip' && x.effects?.some((effect: Op) => effect.type === 'zoom')) && (r.plan?.length ?? 0) >= 2 && unchangedClips(after) },
	{ id: 'pauses-captions', time: 0, message: 'Remove the silences of at least 1 second and add captions.', pass: (o, r, after) => includes(r, 'remove_silences') && o.some((x) => x.op === 'extract') && captions(o) && seqDuration(after) < seqDuration(seq) },
	{ id: 'code-playhead', time: 12, message: "Zoom on the code he's talking about right now.", pass: (o, r) => zoom(o, 12) && codeTarget(r) },
	{ id: 'circle', time: 8, message: 'Circle the center of the frame at 8 seconds.', pass: (o, r) => component(r, 'Highlight', 8) && o.some((op) => op.op === 'add_clip' && op.component?.props?.shape === 'ellipse') },
	{ id: 'spotlight', time: 6, message: 'Put a spotlight on the top left at 6 seconds.', pass: (_o, r) => component(r, 'Spotlight', 6) && r.plan?.some((step) => step.intent === 'spotlight' && step.target === 'region:top-left') },
	{ id: 'label', time: 14, message: 'Label the lower right of the frame "Output" at 14 seconds.', pass: (_o, r) => component(r, 'UILabel', 14, 'Output') && r.plan?.some((step) => step.intent === 'label' && step.target === 'region:bottom-right') },
	{ id: 'blur-region', time: 16, message: 'Blur only the top right region of the frame at 16 seconds for 2 seconds.', pass: (_o, r) => component(r, 'BlurRegion', 16) && r.plan?.some((step) => step.intent === 'blur' && step.target === 'region:top-right') },
	{ id: 'remove', time: 20, message: 'Ripple remove the range from 20 to 22 seconds.', pass: (o, _r, after) => o.some((x) => x.op === 'extract' && near(x.from, 20) && near(x.to, 22)) && only(o, 'extract') && near(seqDuration(after), seqDuration(seq) - 2, 0.1) },
	{ id: 'lower-third', time: 24, message: 'Add a lower third at 24 seconds for Ada Lovelace, subtitle Programmer.', pass: (_o, r, after) => component(r, 'LowerThird', 24, 'Ada Lovelace') && component(r, 'LowerThird', 24, 'Programmer') && unchangedClips(after) },
	{ id: 'cut-marker', time: 0, message: 'Cut V1 at 30 seconds and add a marker there called Chapter.', pass: (o) => o.some((x) => x.op === 'razor' && near(x.at, 30) && x.ids?.some((id: string) => v1.includes(id))) && marker(o, 'Chapter', 30) && only(o, 'razor', 'add_marker') },
	{ id: 'title-mute', time: 6, message: 'Add a title "Three Loops" at 6 seconds and mute A2.', pass: (o, r, after) => component(r, 'Title', 6, 'Three Loops') && o.some((x) => x.op === 'set_track' && x.id === 'A2' && x.muted) && unchangedClips(after) },
	{ id: 'question', time: 0, message: 'How many seconds long is this sequence?', question: true, pass: (_o, r) => r.reply.includes(String(Math.round(seqDuration(seq)))) },
];

// Use a copy of the T-0012 project migrated from its EDD to get the edit before the manual fixes.
const repairClip = (id: string, after: Sequence) => clipIds(after).get(id);
const unaffected = (id: string, after: Sequence) => [...originalClips].every(([key, clip]) => key === id || isDeepStrictEqual(repairClip(key, after), clip));
const deleteCase = (id: string, time: number, message: string, clip: string): AssistantCase => ({
	id, time, message, pass: (ops, _r, after) => originalClips.has(clip) && !repairClip(clip, after) && unaffected(clip, after)
		&& ops.length === 1 && ops[0].op === 'delete' && ops[0].ripple === false && isDeepStrictEqual(ops[0].ids, [clip]) && near(seqDuration(after), seqDuration(seq), .04),
});
const patchClip = (id: string, after: Sequence) => unaffected(id, after) && clipIds(after).size === originalClips.size;
const REPAIR_CASES: AssistantCase[] = [
	deleteCase('delete-title', 1, "Delete the 'Title · Pointers in C' clip on V5 at 0 seconds.", 'b1v1'),
	deleteCase('delete-codeblock', 22, 'Delete the CodeBlock clip on V4 at 21.4 seconds.', 'b4v1'),
	deleteCase('delete-ui-label', 72, 'Delete the UILabel clip on V2 at 71.9 seconds.', 'b12v1'),
	deleteCase('delete-zoom', 46, 'Delete the Zoom clip on V3 at 45.6 seconds.', 'b8cam1'),
	{ id: 'edit-opening-title', time: 1, message: "Change the opening title text from 'Pointers in C' to 'Pointers in C++'.", pass: (ops, _r, after) => only(ops, 'set_clip') && patchClip('b1v1', after) && repairClip('b1v1', after)?.component?.props.text === 'Pointers in C++' },
	{ id: 'move-codeblock-time', time: 22, message: 'Move the CodeBlock clip on V4 at 21.4 seconds to 24 seconds.', pass: (ops, _r, after) => only(ops, 'move') && patchClip('b4v1', after) && near(repairClip('b4v1', after)?.start, 24, .04) },
	{ id: 'move-word-track', time: 115, message: 'Move the Address vs Value KineticWord clip from V4 to V5.', pass: (ops, _r, after) => only(ops, 'move') && patchClip('b19v1', after) && after.videoTracks.find((track) => track.id === 'V5')?.clips.some((clip) => clip.id === 'b19v1' && near(clip.start, 115.04, .04)) },
	{ id: 'reposition-word', time: 115, message: "Move the KineticWord 'Address vs Value' at 115 seconds higher up to Y 25% so it doesn't overlap the bottom captions.", pass: (ops, _r, after) => only(ops, 'set_clip') && patchClip('b19v1', after) && repairClip('b19v1', after)?.component?.box.y === 25 },
	{ id: 'zoom-unseen-line', time: 10.5, message: "Zoom in on the line 'int *ptr = &var;' around 22 seconds for 3 seconds.", question: true, vision: true, pass: (_ops, r) => /No OCR match.*22\.00 s/.test(r.reply) },
	{ id: 'zoom-named-time', time: 10.5, message: "Zoom in on the line 'int *ptr = &var;' around 30.5 seconds for 3 seconds.", vision: true, pass: (ops, r) => zoom(ops, 30.5) && r.checks?.includes('Rendered frame review') && r.plan?.some((step) => step.intent === 'zoom_on' && typeof step.target === 'string' && /ptr\s*=\s*&?\s*var/i.test(ocr.get(step.target) ?? '')) },
	{ id: 'highlight-unseen-output', time: 45.6, message: 'Highlight the terminal output around 72 seconds.', question: true, pass: (_ops, r) => /No OCR match for the terminal output at 72\.00 s/.test(r.reply) },
	{ id: 'highlight-named-time', time: 45.6, message: 'Highlight the terminal output around 79 seconds.', pass: (_ops, r) => component(r, 'Highlight', 79) && r.plan?.some((step) => step.intent === 'highlight' && typeof step.target === 'string' && /^(?:value|addres[s$]).*?:/i.test(ocr.get(step.target) ?? '')) },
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
	for (const c of (REPAIRS ? REPAIR_CASES : ASSISTANT).filter((x) => !CASES || CASES.includes(x.id))) {
		const r = await assistant2({ dir: DIR, project, message: c.message, time: c.time, selection: [], vision: c.vision });
		const dry = applySeqOps(project, r.ops, 'ai');
		const applied = c.question ? r.ops.length === 0 : r.notes.length > 0 && r.notes.every((n) => n.ok) && dry.notes.every((n) => n.ok) && !!r.checks?.length;
		const ok = !!(c.pass(r.ops as unknown as Op[], r, activeSequence(dry.project)) && applied);
		log({ kind: 'assistant', id: c.id, ok, ms: r.ms, via: r.via ?? '?', detail: `${r.ops.map((o: SeqOp) => o.op).join(',') || '(no ops)'} | ${r.repairs ?? 0} repairs | ${r.reply.slice(0, 110)}` });
		writeFileSync(path.join(OUT, `assistant-${c.id}.json`), JSON.stringify(r, null, 1));
	}
}
if (!REPAIRS && ONLY !== 'assistant') {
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
