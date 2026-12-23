/**
 * A picture on the word, the device this channel uses most: pick words in the transcript and their logo, a sticker or one
 * of the project's own pictures is one click away.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ideaById, ideasIn, ideaSvg } from '../../../shared/ideas';
import type { SaidWord } from '../../../shared/scenes';
import { api, type Sticker } from '../../api';
import { pictureOnWord, type Picture } from '../scenes';
import { useEd } from '../store';

const SMALL = new Set('the and for with that this you your are was were has have had not but from they them then than its our out all can will just into over also very more most some what when where which who how why let lets here there now too use used using one two get got'.split(' '));
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** What to look for: the words together ("visual studio code"), then each one that means something. */
export const lookFor = (said: readonly SaidWord[]) => {
	const each = said.map((w) => plain(w.text)).filter(Boolean), all = each.join('');
	return [...new Set([...(each.length > 1 && each.length <= 4 ? [all] : []), ...each.filter((w) => w.length > 2 && !SMALL.has(w))])].slice(0, 6);
};
let stickers: Sticker[] | null = null;

export const WordPictures: React.FC<{ said: SaidWord[] }> = ({ said }) => {
	const items = useEd((s) => s.project?.items), base = useEd((s) => s.assetBase), file = useRef<HTMLInputElement>(null);
	const [found, setFound] = useState<{ pic: Picture; name: string; svg?: string; src?: string }[]>([]), [busy, setBusy] = useState(false);
	const terms = useMemo(() => lookFor(said), [said.map((w) => w.text).join(' ')]);
	useEffect(() => {
		let live = true;
		const t = setTimeout(() => void (async () => {
			stickers ??= await api.library().then((l) => l.memes.memes).catch(() => []);
			const logos = (await Promise.all(terms.map((q) => api.icons(q).then((r) => r.filter((x, i) => i === 0 || x.id.startsWith(q) || q.length > 4).sort((a, b) => Number(b.id === q) - Number(a.id === q)).slice(0, 4)).catch(() => [])))).flat();
			const hit = (s: string) => terms.some((q) => s.split(/[^a-z0-9]+/).some((w) => w === q || (q.length > 3 && w.startsWith(q)) || (w.length > 3 && q.startsWith(w))));
			const mine = (items ?? []).filter((i) => i.kind === 'image' && i.path && !/^media\/(icons|memes)\//.test(i.path) && hit(i.name.toLowerCase())).slice(0, 4).map((i) => ({ pic: { kind: 'item', id: i.id } as Picture, name: i.name, src: base + i.path!.split(/[\\/]/).map(encodeURIComponent).join('/') }));
			const fun = stickers.filter((s) => hit([s.id, ...s.tags].join(' ').toLowerCase())).slice(0, 4).map((s) => ({ pic: { kind: 'sticker', id: s.id } as Picture, name: s.id, src: `/library/memes/${s.file}` }));
			// A logo that is exactly the word comes first ("Python"), then the drawing of what it means, then the near misses.
			const drawn = ideasIn(said, { loose: true }).slice(0, 5).map((h) => ({ pic: { kind: 'idea', id: h.idea.id } as Picture, name: h.idea.words[0], svg: ideaSvg(ideaById(h.idea.id)!) }));
			const [exact, near] = [logos.filter((l) => terms.includes(l.id)), logos.filter((l) => !terms.includes(l.id))].map((list) => list.map((l) => ({ pic: { kind: 'icon', id: l.id } as Picture, name: l.id, svg: l.svg })));
			const seen = new Set<string>();
			if (live) setFound([...mine, ...exact, ...drawn, ...near, ...fun].filter((x) => !seen.has(x.name) && seen.add(x.name)).slice(0, 14));
		})(), 160);
		return () => { live = false; clearTimeout(t); };
	}, [terms.join(' '), items, base]);
	const place = async (pic: Picture) => { setBusy(true); try { await pictureOnWord(pic, said); } finally { setBusy(false); } };
	return (
		<div className="sc-pics" data-testid="word-pictures" aria-busy={busy}>
			<span>Picture on it</span>
			{found.map((f) => <button key={f.name} type="button" title={`${f.name}: on screen half a second before the word`} disabled={busy} onClick={() => void place(f.pic)}>{f.svg ? <i dangerouslySetInnerHTML={{ __html: f.svg }} /> : <img src={f.src} alt={f.name} loading="lazy" />}</button>)}
			<button type="button" className="file" disabled={busy} title="Use a picture from your computer" onClick={() => file.current?.click()}>{found.length ? 'Your own…' : 'No picture for this. Use your own…'}</button>
			<input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void useEd.getState().importFiles(f.slice(0, 1)).then((ids) => { if (ids[0]) void place({ kind: 'item', id: ids[0] }); }); }} />
		</div>
	);
};
