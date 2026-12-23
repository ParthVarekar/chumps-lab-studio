// Does an edit keep to its style, are styles different from each other, and do the wishes of a conversation survive to the finished edit?
//   node ../node_modules/tsx/dist/cli.mjs test/style-eval.mts [model] [--write]     (from app/; reads projects/_qa-auto2, writes projects/_qa-eval; --write: the tables of docs/style/results.md)
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { footageActivity } from '../server/activity';
import { activeOf } from '../server/auto-build';
import { AutoOptions, makeEdit } from '../server/auto-jobs';
import { describeStyle, factsOf, styleOps } from '../server/style-director';
import type { Activity } from '../shared/pacing';
import { applySeqOps } from '../shared/seqops';
import { composeStyle, STYLE_CATALOGUE, type StyleInputs, type StyleProfile } from '../shared/style';

const FROM = 'D:/ChumpsLabStudio/projects/_qa-auto2', DIR = 'D:/ChumpsLabStudio/projects/_qa-eval', model = process.argv.includes('model');
if (!existsSync(DIR)) cpSync(FROM, DIR, { recursive: true, filter: (f) => !/history|renders|cache/.test(f) });
mkdirSync('D:/ChumpsLabStudio/cache/style-eval', { recursive: true });
const p = JSON.parse(readFileSync(`${FROM}/studio.raw.json`, 'utf8')) as Project, words = JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')).words, activity = new Map<string, Activity>();
for (const i of p.items) if (i.kind === 'video' && i.path && !/film\//.test(i.path)) activity.set(i.path.replace(/\\/g, '/'), await footageActivity(DIR, i.path.replace(/\\/g, '/')).catch(() => ({ step: 0.25, moved: [] }) as Activity));
const sounds: Record<string, { itemId: string; duration: number }[]> = {};
for (const i of p.items) { const m = /media\/film\/fx-([a-z]+)[-\d]/.exec(i.path ?? ''); if (m) (sounds[m[1]] ??= []).push({ itemId: i.id, duration: i.duration! }); }

interface Measure { perMin: number; /** with what the recording does by itself */ all: number; band: [number, number]; zoomIn: number[]; zoomWanted: number; captions: string; captionsWanted: string; sfx: number; density: number; cuts: string[]; cutsWanted: string[]; memes: number; memesAllowed: boolean; look: string; lookWanted: string; devices: Record<string, number>; seconds: number; music: string }
async function edit(inputs: StyleInputs, tall = false): Promise<{ seq: Sequence; project: Project; style: StyleProfile; m: Measure }> {
	const base = { ...structuredClone(p), style: undefined } as Project;
	if (tall) Object.assign(activeOf(base), { width: 1080, height: 1920 });
	const made = await makeEdit({ dir: DIR, project: applySeqOps(base, styleOps(base, inputs), 'user').project, words, activity, options: AutoOptions.parse({ dir: DIR, style: 'current', model: 'off' }), sounds });
	const seq = activeOf(made.project), style = made.style, minutes = made.report.after.seconds / 60, clips = seq.videoTracks.flatMap((t) => t.clips), fps = seq.fps;
	const zoomIn = clips.flatMap((c) => c.effects.filter((e) => e.type === 'zoom')).map((e) => Number((e.params as { inFrames?: number }).inFrames)).filter(Number.isFinite);
	const devices: Record<string, number> = {};
	for (const s of made.report.shots) devices[s.device] = (devices[s.device] ?? 0) + 1;
	const caption = clips.find((c) => c.component?.component === 'Captions')?.component?.props.style as string | undefined, kinds = clips.flatMap((c: Clip) => [c.tIn?.type, c.tOut?.type]).filter((x): x is string => !!x);
	return { seq, project: made.project, style, m: {
		perMin: +(made.report.shots.length / minutes).toFixed(1), all: +made.report.after.perMin.toFixed(1), band: style.pacing.visualsPerMin.body, zoomIn, zoomWanted: style.camera.zoom.inFrames, captions: caption ?? 'none', captionsWanted: style.text.captions.mode,
		sfx: +(seq.audioTracks.flatMap((t) => t.clips).filter((c) => c.meta.audioType === 'sfx').length / minutes).toFixed(1), density: style.sound.sfx.density, cuts: [...new Set(kinds)], cutsWanted: ((style.devices.cut?.recipe as { kinds?: string[] } | undefined)?.kinds ?? ['colour_block', 'card_over']),
		memes: devices.meme ?? 0, memesAllowed: style.copy.memes, look: seq.look, lookWanted: String(style.look), devices, seconds: Math.round(made.report.after.seconds), music: style.sound.music.presence,
	} };
}
/** Never much more than the style adds, and with what the recording does by itself at least as lively as it wants. */
const inBand = (m: Measure) => m.all >= m.band[0] * 0.8 && m.perMin <= m.band[1] * 1.3;
const keeps = (m: Measure): Record<string, boolean> => ({
	pace: inBand(m), camera: !m.zoomIn.length || m.zoomIn.filter((z) => Math.abs(z - m.zoomWanted) <= Math.max(2, m.zoomWanted * 0.25)).length / m.zoomIn.length > 0.6, captions: m.captions === m.captionsWanted, look: m.look === m.lookWanted,
	cuts: m.cuts.every((c) => m.cutsWanted.includes(c) || c === 'cut'), stickers: m.memesAllowed || m.memes === 0,
});

// ---- eight styles from eight families on the same recording
const EIGHT = ['tech-fast-explainer', 'tutorial-minimal', 'calm-educator', 'doc-documentary', 'comedy-reaction', 'gaming-hype', 'pro-product-demo', 'aesthetic-synthwave'];
assert.equal(new Set(EIGHT.map((id) => STYLE_CATALOGUE.presets[id]!.family)).size, 8);
const rows: { id: string; m: Measure; k: Record<string, boolean> }[] = [];
for (const id of EIGHT) { const { m } = await edit({ preset: id, traits: [], knobs: [] }); rows.push({ id, m, k: keeps(m) }); }
const mode = (l: number[]) => (l.length ? [...l].sort((a, b) => l.filter((x) => x === b).length - l.filter((x) => x === a).length)[0] : null);
const table = ['| Style | Shots a minute (band) | All changes a minute | Zoom in, frames (style) | Captions | Sounds a minute (density) | Cuts used | Most used |', '|---|---:|---:|---:|---|---:|---|---|', ...rows.map(({ id, m }) => `| ${STYLE_CATALOGUE.presets[id]!.name} | ${m.perMin} (${m.band.join('–')}) | ${m.all} | ${mode(m.zoomIn) ?? '-'} (${m.zoomWanted}) | ${m.captions} | ${m.sfx} (${m.density}) | ${m.cuts.map((c) => c.replaceAll('_', ' ')).join(', ') || 'none'} | ${Object.entries(m.devices).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([d, n]) => `${d.replaceAll('_', ' ')} ${n}`).join(', ')} |`)];
console.log(table.join('\n'));
const all = rows.flatMap((r) => Object.entries(r.k)), kept = all.filter(([, v]) => v).length;
for (const r of rows) for (const [what, ok] of Object.entries(r.k)) if (!ok) console.log(`   ${r.id}: ${what} is off`);
console.log(`within the style's own numbers: ${kept}/${all.length} (${Math.round((kept / all.length) * 100)} %)`);
/** Pairs that differ on at least three measurable things. */
const differ = (a: Measure, b: Measure) => [Math.abs(a.perMin - b.perMin) > 0.2 * Math.max(a.perMin, b.perMin), a.captions !== b.captions, Math.abs((mode(a.zoomIn) ?? 0) - (mode(b.zoomIn) ?? 0)) >= 3, Math.abs(a.sfx - b.sfx) > 0.25 * Math.max(a.sfx, b.sfx), a.look !== b.look, a.cuts.join() !== b.cuts.join(), Object.keys(a.devices).filter((d) => !(d in b.devices)).length + Object.keys(b.devices).filter((d) => !(d in a.devices)).length >= 2].filter(Boolean).length;
const pairs = rows.flatMap((a, i) => rows.slice(i + 1).map((b) => ({ pair: `${a.id} / ${b.id}`, n: differ(a.m, b.m) }))), least = pairs.sort((a, b) => a.n - b.n)[0];
console.log(`pairs that differ in at least three measured things: ${pairs.filter((x) => x.n >= 3).length}/${pairs.length}; closest: ${least.pair} (${least.n})`);

// ---- five conversations, from what was said to the finished edit
const TALKS: { say: string[]; tall?: boolean; holds: (r: Awaited<ReturnType<typeof edit>>) => Record<string, boolean> }[] = [
	{ say: ['no memes, no music, just crisp screen tutorial'], holds: ({ m }) => ({ 'no stickers': m.memes === 0, 'no music': m.music === 'none', 'a tutorial': m.perMin < 26 }) },
	{ say: ["it's for Shorts, make it fun, no memes"], tall: true, holds: ({ seq, m }) => ({ 'vertical': seq.height > seq.width, 'no stickers': m.memes === 0, 'fast': m.perMin >= 14, 'captions': m.captions !== 'none' }) },
	{ say: ['make it a calm documentary', 'and turn the captions off'], holds: ({ m }) => ({ 'calm': m.perMin < 20, 'no captions': m.captions === 'none', 'slow camera': (mode(m.zoomIn) ?? 30) >= 14 }) },
	{ say: ['keep the camera completely still, no zooms at all on this terminal walkthrough'], holds: ({ seq, m }) => ({ 'no zoom': !seq.videoTracks.flatMap((t) => t.clips).some((c) => c.effects.some((e) => e.type === 'zoom')), 'no framed camera': !m.devices.go_to }) },
	{ say: ['chaotic unhinged meme energy, fast zooms whenever i mess up'], holds: ({ m }) => ({ 'stickers allowed': m.memesAllowed, 'fast zooms': (mode(m.zoomIn) ?? 99) <= 7, 'very fast': m.all >= 34 }) },
];
const said: string[] = ['| Said | Style | Holds |', '|---|---|---|'];
let good = 0, checks = 0;
const all5: Project = { ...structuredClone(p), sequences: [] } as Project;
for (const [i, t] of TALKS.entries()) {
	const facts = factsOf({ ...p, sequences: p.sequences.map((s) => ({ ...s, ...(t.tall ? { width: 1080, height: 1920 } : {}) })) } as Project, words), s = await describeStyle({ messages: t.say, project: { ...facts, topic: 'C++ loops explained' } }, { route: 'local', model: model ? 'auto' : 'off', patience: 60_000 });
	const r = await edit(s.inputs, t.tall), h = t.holds(r); composeStyle(s.inputs);
	for (const v of Object.values(h)) { checks++; if (v) good++; }
	said.push(`| “${t.say.join('” “')}” | ${s.name}${s.said.length ? `, ${s.said.join(', ')}` : ''} | ${Object.entries(h).map(([k, v]) => `${v ? '' : '**not** '}${k}`).join(', ')} |`);
	const seq = { ...r.seq, id: `talk-${i + 1}`, name: s.name }; all5.items.push(...r.project.items.filter((x) => !all5.items.some((y) => y.id === x.id))); all5.sequences.push(seq, ...r.project.sequences.filter((x) => x.id !== r.seq.id));
}
all5.activeSequence = 'talk-1'; writeFileSync(`${DIR}/studio.json`, JSON.stringify(all5));
console.log(said.join('\n')); console.log(`wishes that hold in the finished edit: ${good}/${checks}`);
writeFileSync('D:/ChumpsLabStudio/cache/style-eval/tables.md', `${table.join('\n')}\n\n${said.join('\n')}\n`);
assert.ok(kept / all.length >= 0.85 && pairs.every((x) => x.n >= 3) && good === checks);
console.log('Style evaluation: passed');
process.exit(0);
