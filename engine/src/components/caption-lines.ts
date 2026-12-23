/** Where captions are cut, and how a caption of two lines is divided. Pure functions, so they can be tested without a browser. */
export interface SaidWord { text: string; start: number; end: number }

const bare = (s: string) => s.toLowerCase().replace(/[^a-z']+/g, '');
/** Words that lean on the next one: a caption must not end on them. */
const LEANING = new Set("a an the to of in on at for from with by and or but nor so if as is are was were be been am it's that's there's here's you're we're they're i'm i your my our their his her its this that these those no not very just can will would should could must may might do does did has have had when while where which who than then into onto over under about after before between through without because until every each both".split(' '));
/** Words a new caption likes to begin with. */
const OPENING = new Set('and or but so because if when while where which who that then than to of in on at for from with by into over under about after before between through without until how what why as'.split(' '));

/** Runs of words that belong together: a sentence, or what lies between two pauses. */
const runs = <T extends SaidWord>(words: readonly T[]): T[][] => {
	const out: T[][] = [[]];
	words.forEach((w, i) => {
		out[out.length - 1].push(w);
		const next = words[i + 1];
		if (next && (/[.!?]["”']?$/.test(w.text) || next.start - w.end > 0.6)) out.push([]);
	});
	return out.filter((r) => r.length);
};

/** Captions cut after a number of words, as projects made before `breaks` have them. */
const byCount = (words: readonly SaidWord[], most: number): SaidWord[][] => {
	const out: SaidWord[][] = [];
	let cur: SaidWord[] = [];
	words.forEach((w, i) => {
		cur.push(w);
		const next = words[i + 1];
		if (cur.length >= most || /[.!?]$/.test(w.text) || (next && next.start - w.end > 0.6) || (/[,;:]$/.test(w.text) && cur.length >= 2)) { out.push(cur); cur = []; }
	});
	if (cur.length) out.push(cur);
	return out;
};

/** How well a line may end after `last` when `next` follows: below 0 is a good place, well above 0 a bad one. */
const seam = (last: string, next: string): number => {
	if (/[,;:]["”']?$/.test(last)) return -1.1;
	// "for loop", "Hello World": a name is not torn apart.
	const name = /^[A-Z0-9]/.test(next) && /^[A-Z0-9]/.test(last) ? 0.8 : 0;
	return name + (LEANING.has(bare(last)) ? 2.6 : OPENING.has(bare(next)) ? -0.7 : 0);
};

/** Captions cut where the sentence allows it: after a comma, before "and", never after "the", and no word left alone. `fill`: how full a caption with these words is; above 1 they don't fit. */
const bySense = <T extends SaidWord>(words: readonly T[], fill: (part: readonly T[]) => number): T[][] => runs(words).flatMap((r) => {
	const n = r.length, cost = [0, ...Array<number>(n).fill(Infinity)], from = Array<number>(n + 1).fill(0);
	for (let end = 1; end <= n; end++) for (let start = end - 1; start >= 0; start--) {
		const size = end - start, last = r[end - 1], next = r[end], full = fill(r.slice(start, end));
		// A single word always stands, however long it is.
		if (full > 1 && size > 1) break;
		let c = cost[start] + 1 + Math.max(0, 1 - full) ** 2 * 0.5;
		if (size === 1 && n > 1) c += 1.6;
		// Too short to be read.
		if (last.end - r[start].start < 0.35) c += 1;
		if (next) c += seam(last.text, next.text);
		if (c < cost[end]) { cost[end] = c; from[end] = start; }
	}
	const out: T[][] = [];
	for (let end = n; end > 0; end = from[end]) out.unshift(r.slice(from[end], end));
	return out;
});

export const captionGroups = (words: readonly SaidWord[], most: number, breaks: 'count' | 'sense' = 'count'): SaidWord[][] => (breaks === 'sense' ? bySense(words, (part) => part.length / Math.max(1, most)) : byCount(words, Math.max(1, most)));

/** The narrowest width that keeps the number of lines a row of words needs in `room`: its lines come out even, with no word alone on the last one. */
export function evenWidth(widths: readonly number[], gap: number, room: number): number {
	const lines = (limit: number) => { let n = 1, w = 0; for (const [i, x] of widths.entries()) { if (i && w + gap + x > limit) { n++; w = x; } else w += (i && w ? gap : 0) + x; } return n; };
	const need = lines(room), widest = Math.max(0, ...widths);
	if (need === 1) return room;
	let lo = widest, hi = room;
	for (let k = 0; k < 20; k++) { const mid = (lo + hi) / 2; if (lines(mid) <= need) hi = mid; else lo = mid; }
	return Math.min(room, hi + 1);
}

const charsOf = (part: readonly { text: string }[]) => part.reduce((a, w) => a + w.text.length + 1, -1);
export interface SubtitleRules { /** letters in one line */ maxChars: number; lines: 1 | 2; /** seconds a subtitle stays at least */ minDur: number; /** seconds between two subtitles */ gap: number }
/** Subtitles from words: whole phrases, two even lines at most, long enough to be read, and very short sentences that follow each other share one. */
export function subtitles(words: readonly SaidWord[], o: SubtitleRules): { start: number; end: number; text: string }[] {
	const said = words.map((w) => ({ ...w, text: w.text.trim() })).filter((w) => w.text), most = o.maxChars * o.lines, groups: SaidWord[][] = [];
	for (const g of bySense(said, (part) => charsOf(part) / most)) {
		const before = groups[groups.length - 1], long = (x: readonly SaidWord[]) => x[x.length - 1].end - x[0].start;
		if (before && (long(before) < 1 || long(g) < 0.8) && g[0].start - before[before.length - 1].end <= 0.4 && charsOf([...before, ...g]) <= most * 0.8) before.push(...g); else groups.push(g);
	}
	return groups.map((g, i) => {
		const next = groups[i + 1]?.[0].start ?? Infinity, last = g[g.length - 1].end;
		return { start: g[0].start, end: Math.max(g[0].start + 0.04, Math.min(Math.max(last, next - o.gap), Math.max(last, g[0].start + o.minDur))), text: twoLines(g.map((w) => w.text), o.maxChars, o.lines) };
	});
}
/** One line when it fits; else two of about the same length, divided where the sentence allows it. */
export function twoLines(words: readonly string[], maxChars: number, lines: 1 | 2): string {
	const all = words.join(' ');
	if (lines === 1 || all.length <= maxChars || words.length < 2) return all;
	let best = 1, least = Infinity;
	for (let i = 1; i < words.length; i++) {
		const a = words.slice(0, i).join(' ').length, b = all.length - a - 1, c = Math.abs(a - b) + seam(words[i - 1], words[i]) * 12 + Math.max(0, Math.max(a, b) - maxChars) * 20;
		if (c < least) { least = c; best = i; }
	}
	return `${words.slice(0, best).join(' ')}\n${words.slice(best).join(' ')}`;
}
