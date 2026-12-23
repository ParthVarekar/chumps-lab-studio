// Does every trait change an edit? The same recording is edited in a few styles with and without it, and the timelines are compared.
//   node ../node_modules/tsx/dist/cli.mjs scripts/trait-effects.mts [trait,trait…]     (from app/; reads projects/_qa-auto2)
import './lib/own-temp.mjs';
import { readFileSync } from 'node:fs';
import type { Project } from '@cls/engine/src/seq/schema';
import { footageActivity } from '../server/activity';
import { activeOf } from '../server/auto-build';
import { AutoOptions, makeEdit, musicOffset } from '../server/auto-jobs';
import { styleOps } from '../server/style-director';
import type { Activity } from '../shared/pacing';
import { applySeqOps } from '../shared/seqops';
import { STYLE_CATALOGUE } from '../shared/style';

const DIR = 'D:/ChumpsLabStudio/projects/_qa-auto2', STYLES = ['launch-film', 'chumps-lab', 'comedy-reaction', 'calm-educator'], only = process.argv[2]?.split(',');
const p = JSON.parse(readFileSync(`${DIR}/studio.raw.json`, 'utf8')) as Project, words = JSON.parse(readFileSync(`${DIR}/words.json`, 'utf8')).words, activity = new Map<string, Activity>();
for (const i of p.items) if (i.kind === 'video' && i.path && !/film\//.test(i.path)) activity.set(i.path.replace(/\\/g, '/'), await footageActivity(DIR, i.path.replace(/\\/g, '/')).catch(() => ({ step: 0.25, moved: [] }) as Activity));
const sounds: Record<string, { itemId: string; duration: number }[]> = {};
for (const i of p.items) { const m = /media\/film\/fx-([a-z]+)[-\d]/.exec(i.path ?? ''); if (m) (sounds[m[1]] ??= []).push({ itemId: i.id, duration: i.duration! }); }
/** What can be seen and heard: every clip with its place, content and settings, and the music the style would get. */
const edit = async (preset: string, traits: string[]) => {
	const start = applySeqOps({ ...structuredClone(p), style: undefined } as Project, styleOps(p, { preset, traits, knobs: [] }), 'user').project;
	const made = await makeEdit({ dir: DIR, project: start, words, activity, options: AutoOptions.parse({ dir: DIR, style: 'current', model: 'off' }), sounds }), seq = activeOf(made.project), m = made.style.sound.music;
	const clips = [...seq.videoTracks, ...seq.audioTracks].flatMap((t) => t.clips.map((c) => JSON.stringify([+c.start.toFixed(2), +c.duration.toFixed(2), c.component?.component, c.component?.props, c.component?.box, c.effects.map((e) => [e.type, e.params]), c.tIn, c.tOut, c.name])));
	return { clips: new Set(clips), music: m.presence === 'none' ? 'none' : `${m.energy < 0.4 ? 'calm' : m.energy < 0.72 ? 'normal' : 'driving'} ${m.mood} ${musicOffset(made.style)}`, n: clips.length };
};
const base = new Map<string, Awaited<ReturnType<typeof edit>>>(), dead: string[] = [];
for (const s of STYLES) base.set(s, await edit(s, []));
for (const t of Object.values(STYLE_CATALOGUE.traits)) {
	if (only && !only.includes(t!.id)) continue;
	const out: string[] = [];
	for (const s of STYLES) {
		const a = base.get(s)!, b = await edit(s, [t!.id]), changed = [...b.clips].filter((c) => !a.clips.has(c)).length + [...a.clips].filter((c) => !b.clips.has(c)).length;
		out.push(changed || a.music !== b.music ? `${changed}${a.music !== b.music ? ` (${a.music} → ${b.music})` : ''}` : '-');
	}
	if (out.every((x) => x === '-')) dead.push(t!.id);
	console.log(`${t!.id.padEnd(28)} ${out.join('  |  ')}`);
}
console.log(dead.length ? `\nno effect at all: ${dead.join(', ')}` : '\nevery trait changes the edit');
process.exit(0);
