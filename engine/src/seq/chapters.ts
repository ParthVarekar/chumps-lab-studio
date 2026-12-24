/** The chapters of a video, for the text below it on YouTube and for players that show them. They come from the markers that have a name, or from the chapter scenes. */
import type { Clip, Sequence } from './schema';

export interface Chapter { at: number; name: string }
/** What YouTube asks for: the first at 0:00, at least three, and none shorter than ten seconds. */
export const CHAPTER_RULE = { least: 3, seconds: 10 };

const titleOf = (c: Clip): string => {
	const k = c.component?.component, p = (c.component?.props ?? {}) as { title?: string; text?: string; to?: number; chapters?: { title?: string }[] };
	const said = k === 'FilmChapter' ? p.chapters?.[p.to ?? 0]?.title ?? p.title : k === 'ChapterCard' || k === 'SlideTitle' ? p.title ?? p.text : undefined;
	return (said ?? '').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
};

/** `from` and `to`: the stretch that is exported. Times are counted from its beginning. */
export function chaptersOf(seq: Sequence, from = 0, to = Infinity): Chapter[] {
	const marks = seq.markers.filter((m) => m.name.trim()).map((m) => ({ at: m.at, name: m.name.replace(/\s+/g, ' ').trim() }));
	const scenes = seq.videoTracks.filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c) => c.enabled).map((c) => ({ at: c.start, name: titleOf(c) })).filter((c) => c.name);
	const found = (marks.length > 1 || scenes.length < 2 ? marks : scenes).filter((c) => c.at >= from - 1e-3 && c.at < to).map((c) => ({ ...c, at: Math.max(0, c.at - from) })).sort((a, b) => a.at - b.at);
	if (!found.length) return [];
	const out: Chapter[] = found[0].at < 5 ? [] : [{ at: 0, name: 'Start' }];
	for (const c of found) if (!out.length) out.push({ ...c, at: 0 }); else if (c.at - out[out.length - 1].at >= CHAPTER_RULE.seconds) out.push(c);
	// (a last one that is too short would make YouTube ignore them all)
	const end = Number.isFinite(to) ? to - from : Infinity;
	while (out.length > 1 && end - out[out.length - 1].at < CHAPTER_RULE.seconds) out.pop();
	return out;
}

const clock = (s: number, hours: boolean) => { const t = Math.floor(s + 1e-3), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, two = (n: number) => String(n).padStart(2, '0'); return hours ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`; };
/** One line each, as YouTube reads them. */
export const chapterText = (list: Chapter[]): string => list.map((c) => `${clock(c.at, list.some((x) => x.at >= 3600))} ${c.name}`).join('\n');

/** For ffmpeg: the chapters in the file itself. */
export const chapterFile = (list: Chapter[], length: number): string => `;FFMETADATA1\n${list.map((c, i) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(c.at * 1000)}\nEND=${Math.round((list[i + 1]?.at ?? length) * 1000)}\ntitle=${c.name.replace(/([=;#\\\n])/g, '\\$1')}\n`).join('')}`;
