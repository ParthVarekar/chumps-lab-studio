/** What a film can show: the pictures and recordings of a project, with the text on them (so scenes can point at it) and a line about each. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Project } from '@cls/engine/src/seq/schema';
import type { FilmLibrary, MediaEntry } from '../shared/film';
import { sidecar } from './sidecar';
import { chatJson, grammarSchema, type ChatOptions } from './llm';

interface Seen { aspect: number; duration: number; at: number; still: string; reads: MediaEntry['reads']; about?: string; error?: string }
const About = z.strictObject({ about: z.string().max(110) });
const words = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_.]+/g, ' ').replace(/\b[0-9a-f]{8,}\b/g, '').replace(/\s+/g, ' ').trim();
const idFor = (name: string, taken: Set<string>) => { const base = words(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'picture'; let id = base, n = 2; while (taken.has(id)) id = `${base}-${n++}`; taken.add(id); return id; };

/** Reads every usable picture once; results are kept by content, so the next film starts at once. */
export async function filmLibrary(dir: string, project: Project, o: { items?: string[]; route?: ChatOptions['route']; describe?: boolean; log?: (s: string) => void } = {}): Promise<FilmLibrary> {
	const log = o.log ?? (() => undefined), work = path.join(dir, 'film', 'look'), taken = new Set<string>();
	mkdirSync(work, { recursive: true });
	const use = project.items.filter((i) => i.path && (i.kind === 'video' || i.kind === 'image') && !i.path.replace(/\\/g, '/').startsWith('media/film/') && (!o.items?.length || o.items.includes(i.id)) && existsSync(path.join(dir, i.path))).slice(0, 24);
	const media = use.map((i) => { const file = path.join(dir, i.path!), s = statSync(file); return { item: i, file, id: idFor(i.name, taken), key: createHash('sha256').update(`2|${i.path}|${s.size}|${Math.round(s.mtimeMs)}`).digest('hex').slice(0, 14) }; });
	const saved = (key: string) => path.join(work, `${key}.json`), read = (key: string) => (existsSync(saved(key)) ? JSON.parse(readFileSync(saved(key), 'utf8')) as Seen : undefined);
	const fresh = media.filter((m) => !read(m.key));
	if (fresh.length) {
		log(`Reading ${fresh.length} picture${fresh.length > 1 ? 's' : ''}`);
		const list = path.join(work, 'files.json'), out = path.join(work, 'seen.json');
		writeFileSync(list, JSON.stringify(fresh.map((m) => ({ id: m.key, path: m.file, video: m.item.kind === 'video' }))));
		await sidecar(['cls_sidecar.film_look', list, out]);
		for (const [key, seen] of Object.entries(JSON.parse(readFileSync(out, 'utf8')) as Record<string, Seen>)) writeFileSync(saved(key), JSON.stringify(seen, null, 1));
	}
	const library: FilmLibrary = { media: {} };
	for (const m of media) {
		const seen = read(m.key)!;
		if (seen.error) { log(`${m.item.name}: ${seen.error}`); continue; }
		if (!seen.about && o.describe !== false) {
			try {
				const text = await chatJson([{ role: 'user', content: [
					{ type: 'text', text: `File name: ${m.item.name}. Text on it: ${(seen.reads ?? []).slice(0, 24).map((r) => r.text).join(' | ').slice(0, 600)}\nIn at most 16 plain words: which app or page is this, and what is on it that a viewer would notice? Answer {"about": "…"}.` },
					{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${readFileSync(path.join(work, seen.still)).toString('base64')}` } },
				] }], { route: o.route, schemaName: 'about', schema: {}, mode: 'json', strictSchema: grammarSchema(z.toJSONSchema(About)), maxTokens: 120, localMaxTokens: 120, timeoutMs: 90000 });
				seen.about = About.parse(JSON.parse(text)).about.trim();
				writeFileSync(saved(m.key), JSON.stringify(seen, null, 1));
				log(`${m.item.name}: ${seen.about}`);
			} catch (e) { log(`${m.item.name}: no description (${e instanceof Error ? e.message.slice(0, 80) : e})`); }
		}
		const top = [...(seen.reads ?? [])].sort((a, b) => b.box.h - a.box.h).slice(0, 3).map((r) => r.text).join(', ');
		library.media[m.id] = { file: m.file, kind: m.item.kind as 'video' | 'image', aspect: seen.aspect, duration: seen.duration || undefined, reads: seen.reads, about: seen.about ?? `${words(m.item.name)}${top ? `, with ${top}` : ''}` };
	}
	return library;
}
