// Directs and builds a film from the command line, through the running editor.
//   node node_modules/tsx/dist/cli.mjs app/scripts/film.mts direct <library.json> <brief.txt> <plan.json> [--seconds 90] [--name "Chumps Lab Studio"] [--route local]
//   node node_modules/tsx/dist/cli.mjs app/scripts/film.mts build <library.json> <plan.json> <project name> [--fps 30]
// brief.txt: the brief, then a line "FACTS", then one fact per line.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { buildFilm } from '../server/film';
import { directFilm } from '../server/film-director';
import { guessVoice } from '../shared/film-director';

const args = process.argv.slice(2), flag = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined), json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
if (args[0] === 'direct') {
	const [, library, brief, out] = args, [text, facts = ''] = readFileSync(brief, 'utf8').split(/^FACTS\s*$/m);
	const r = await directFilm({ brief: text.trim(), facts: facts.split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean), library: json(library), seconds: Number(flag('--seconds') ?? 90), name: flag('--name') ?? 'Chumps Lab Studio', link: flag('--link'), route: (flag('--route') as 'local' | undefined), log: (l) => console.log(' ', l) });
	writeFileSync(out, JSON.stringify(r.plan, null, 1));
	for (const n of r.notes) console.log('  ·', n);
	for (const i of r.issues) console.log(`${i.level === 'error' ? '✗' : '!'} ${i.beat}: ${i.message}`);
	console.log(`${r.seconds.toFixed(0)} s of film, ${r.calls} questions, ${(r.ms / 1000).toFixed(0)} s to write → ${out}`);
	const lines = guessVoice(r.plan);
	for (const c of r.plan.chapters) { console.log(`\n## ${c.title ?? '—'}`); for (const b of c.beats) console.log(`[${b.scene.type}${'media' in b.scene ? ` ${b.scene.media}` : ''}${b.scene.type === 'statement' ? ` "${b.scene.text.replace(/\n/g, ' / ')}"` : ''}${b.scene.type === 'window' ? ` ${(b.scene.look ?? []).map((l) => `${l.on}→${l.at}`).join(', ')}` : ''}] ${b.say} (${lines[b.id]?.duration ?? 0} s)`); }
} else {
	const [, library, planFile, name] = args, fps = Number(flag('--fps') ?? 30), base = `http://127.0.0.1:${process.env.CLS_WEB_PORT || 4173}`;
	const api = async (path: string, body: unknown) => { const r = await fetch(base + path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json() as any; if (!r.ok || d.error) throw new Error(`${path}: ${d.error ?? r.status}`); return d; };
	const dir = `D:/ChumpsLabStudio/projects/${name}`;
	if (!existsSync(`${dir}/project.json`)) await api('/api/projects/new', { name, width: 1920, height: 1080, fps });
	const r = await buildFilm({ plan: json(planFile), library: json(library), dir, fps, log: (s) => console.log(' ', s), studio: { open: async () => (await api('/api/v2/open', { dir, reload: true })).project, importMedia: async (paths) => { await api('/api/v2/import', { dir, paths }); }, apply: async (ops, note) => (await api('/api/v2/ops', { dir, ops, note, author: 'ai' })).notes } });
	writeFileSync(`${dir}/film/report.json`, JSON.stringify({ ...r, film: { ...r.film, clips: r.film.clips.map(({ props, ...c }) => (void props, c)) } }, null, 1));
	for (const i of r.issues) console.log(`${i.level === 'error' ? '✗' : '!'} ${i.beat}: ${i.message}`);
	console.log(`${r.duration} s, ${r.scenes} scenes, ${r.sounds} sounds → ${dir}`);
}
