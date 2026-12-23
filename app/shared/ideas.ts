/**
 * Pictures for ideas: which drawing fits a spoken word. "Internet" is a wifi sign, "deadline" a calendar. Works offline and
 * at once, for the picture-on-a-word tool, the pacing check and Auto Edit. The table is made by scripts/gen-ideas.mts.
 */
import { IDEA_DATA } from './ideas.gen';

export type IdeaShape = [string, Record<string, string | number>];
export interface Idea { id: string; words: string[]; /** which shapes get the colour */ fill: number[]; nodes: IdeaShape[] }
export const IDEAS: readonly Idea[] = IDEA_DATA;
export const ideaById = (id: string) => IDEAS.find((i) => i.id === id);

const plain = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Everyday words that name an idea in the table but rarely mean it on their own in speech. */
const LOOSE = new Set('like see look view new same light no yes off on right good nice great time day days hot free place where take hard small big simple start why never sun back work hand point points read piece kind drop change words order level levels here hour want card king strong heavy watch hear me type key stop'.split(' '));

interface Entry { idea: Idea; rank: number }
const byWord = new Map<string, Entry>();
for (const idea of IDEAS) idea.words.forEach((w, rank) => { if (!byWord.has(w)) byWord.set(w, { idea, rank }); });
/** A word as it may stand in the table: "servers" → "server", "clicked" → "click", "copying" → "copy". */
function forms(w: string): string[] {
	const out = [w];
	const add = (s: string) => { if (s.length > 2 && !out.includes(s)) out.push(s); };
	if (w.endsWith('ies')) add(`${w.slice(0, -3)}y`);
	if (w.endsWith('es')) add(w.slice(0, -2));
	if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1));
	for (const end of ['ing', 'ed']) if (w.endsWith(end) && w.length > end.length + 2) { const stem = w.slice(0, -end.length); add(stem); add(`${stem}e`); if (/(.)\1$/.test(stem)) add(stem.slice(0, -1)); }
	return out;
}

export interface IdeaHit { idea: Idea; /** index of the first spoken word it stands for */ at: number; /** how many words */ count: number; score: number; word: string }
/**
 * The ideas named in these spoken words, best first. Two- and three-word names win over single words ("dark mode" over
 * "dark"). Loose words ("like", "time") only count when nothing else is found and `loose` asks for them.
 */
export function ideasIn(said: readonly { text: string }[], o: { loose?: boolean } = {}): IdeaHit[] {
	const words = said.map((w) => plain(w.text)), hits: IdeaHit[] = [];
	for (let i = 0; i < words.length; i++) {
		if (!words[i]) continue;
		for (const count of [3, 2]) {
			if (i + count > words.length) continue;
			const phrase = words.slice(i, i + count).join(' '), e = byWord.get(phrase);
			if (e) hits.push({ idea: e.idea, at: i, count, score: 10 - e.rank * 0.05, word: phrase });
		}
		for (const [k, f] of forms(words[i]).entries()) {
			const e = byWord.get(f);
			if (!e) continue;
			if (LOOSE.has(f) && !o.loose) break;
			hits.push({ idea: e.idea, at: i, count: 1, score: (LOOSE.has(f) ? 2 : 6) - e.rank * 0.12 - k * 0.3 + Math.min(1.2, f.length * 0.12), word: f });
			break;
		}
	}
	const best = new Map<string, IdeaHit>();
	for (const h of hits) if ((best.get(h.idea.id)?.score ?? -1) < h.score) best.set(h.idea.id, h);
	const list = [...best.values()].sort((a, b) => b.score - a.score || a.at - b.at);
	// A word inside a longer name that matched ("mode" in "dark mode") says nothing of its own.
	return list.filter((h) => !list.some((x) => x !== h && x.count > h.count && h.at >= x.at && h.at < x.at + x.count));
}
/** Ideas for a search box: the word may be typed only in part. */
export function searchIdeas(query: string, max = 60): Idea[] {
	const q = plain(query);
	if (!q) return IDEAS.slice(0, max);
	const score = (i: Idea) => Math.max(...i.words.map((w, k) => (w === q ? 10 : w.startsWith(q) ? 6 : w.split(' ').some((x) => x.startsWith(q)) ? 4 : q.length > 3 && w.includes(q) ? 2 : 0) - k * 0.02), i.id.includes(q.replace(/ /g, '-')) ? 3 : 0);
	return IDEAS.map((i) => ({ i, s: score(i) })).filter((x) => x.s > 1).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.i);
}
/** The settings of an IdeaPicture clip. */
export const ideaProps = (idea: Idea, props: Record<string, unknown> = {}): Record<string, unknown> => ({ name: idea.words[0] ?? idea.id, nodes: idea.nodes, fill: idea.fill, color: 'accent', card: 'light', draw: true, ...props });

const esc = (v: string | number) => String(v).replace(/[<>&"]/g, '');
/** The drawing as an SVG, for buttons and lists. The colour goes under all the lines. */
export const ideaSvg = (idea: Idea, color = '#FFB224', ink = 'currentColor'): string => {
	const attrs = (a: Record<string, string | number>) => Object.entries(a).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${idea.nodes.filter((_, i) => idea.fill.includes(i)).map(([t, a]) => `<${t} ${attrs(a)} fill="${color}" stroke="none"/>`).join('')}${idea.nodes.map(([t, a]) => `<${t} ${attrs(a)}/>`).join('')}</svg>`;
};
