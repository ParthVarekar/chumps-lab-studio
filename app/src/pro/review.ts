/**
 * Going through an edit piece by piece. While a review is open, the editor shows the edit without what was turned down
 * (`useProject`) and nothing else can be changed: what is on screen is not saved before "Apply".
 */
import { activeSequence, type Project } from '@cls/engine/src/seq/schema';
import { keep, outside, review, type Kept, type Review, type ReviewItem } from '../../shared/review';
import type { SeqOp } from '../../shared/seqops';
import { replaceLast, track, useEd } from './store';

export type Decision = 'keep' | 'reject' | 'lock';
interface Choices { list: Review; dir: string; rev: number; saved: boolean; note: string; ops?: SeqOp[]; decided: Record<string, Decision>; /** clips of before the edit, when only theirs count */ only: string[] | null; keepAudio: boolean; focus: string | null }
export interface ReviewState extends Choices { /** set aside by "only these clips" or "keep the audio tracks" */ aside: ReadonlySet<string>; rejected: ReadonlySet<string>; shown: Kept; /** how the clips of the edit look on the timeline */ marks: Record<string, 'open' | 'keep' | 'lock'>; busy?: boolean }

const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
	if (!r.ok || !d || d.error) throw new Error(d?.error ?? `HTTP ${r.status}`);
	return d;
};
const say = (e: unknown) => useEd.setState({ status: e instanceof Error ? e.message : String(e) });

function settle(c: Choices): ReviewState {
	const aside = outside(c.list, { only: c.only ?? undefined, keepAudio: c.keepAudio }), rejected = new Set([...aside, ...Object.keys(c.decided).filter((id) => c.decided[id] === 'reject')]);
	const shown = keep(c.list, rejected, { words: useEd.getState().words as never, keepAudio: c.keepAudio }), marks: ReviewState['marks'] = {};
	for (const i of c.list.items) if (!rejected.has(i.id)) for (const id of i.clips) marks[id] = c.decided[i.id] === 'lock' ? 'lock' : c.decided[i.id] === 'keep' ? 'keep' : 'open';
	return { ...c, aside, rejected, shown, marks };
}
const change = (by: Partial<Choices>) => {
	const r = useEd.getState().review;
	if (!r) return;
	const next = settle({ ...r, ...by });
	// The playhead stays on the same moment of the edit when time comes back in front of it.
	const { time } = useEd.getState(), whole = r.list.items.length ? nearest(r.shown, next.shown, time) : time;
	useEd.setState({ review: next });
	if (Math.abs(whole - time) > 0.01) useEd.getState().seek(whole);
};
/** Where a moment of one version is in another. Time only ever comes back in blocks, so the closest second of the whole edit is searched. */
function nearest(a: Kept, b: Kept, t: number): number {
	let lo = 0, hi = t + 1;
	for (let n = 0; n < 40; n++) { const mid = (lo + hi) / 2; if (a.moved(mid) < t) lo = mid; else hi = mid; }
	return a.moved(hi) - t < 0.05 ? b.moved(hi) : t;
}

/** Opens the last saved edit, or a proposal that is not saved yet. Returns whether there is something to go through. */
export async function openReview(o: { ops?: SeqOp[]; note?: string } = {}): Promise<boolean> {
	const st = useEd.getState(), dir = st.dir;
	if (!dir) return false;
	st.playPause(false);
	try {
		const got = await post<{ saved: boolean; before: Project; after: Project; note: string; rev: number }>('/api/v2/review', { dir, ops: o.ops }), list = review(got.before, got.after, useEd.getState().words as never);
		if (list.whole) throw new Error(list.whole);
		if (!list.items.length) throw new Error('The last edit changed nothing on this timeline.');
		if (useEd.getState().dir !== dir) return false;
		useEd.setState({ ghost: null, selection: [], review: settle({ list, dir, rev: got.rev, saved: got.saved, note: o.note ?? got.note, ops: o.ops, decided: {}, only: null, keepAudio: false, focus: null }), dialog: null, status: `${list.items.length} edit${list.items.length > 1 ? 's' : ''} to go through` });
		return true;
	} catch (e) { say(e); return false; }
}
export const closeReview = (status = 'The review was closed. Nothing was changed.') => useEd.setState({ review: null, ghost: null, status });

/** Shows an edit: the playhead goes where it can be seen, and its clips are selected. */
export function goTo(id: string) {
	const st = useEd.getState(), r = st.review, i = r?.list.items.find((x) => x.id === id);
	if (!r || !i) return;
	const p = r.shown.places[id], long = p.end - p.at;
	st.playPause(false);
	useEd.setState({ review: { ...r, focus: id }, selection: i.clips.filter((c) => r.marks[c]), edits: [], selectedTransition: null });
	useEd.getState().seek(Math.max(0, long < 0.1 ? p.at : p.at + Math.min(1, long * 0.45)));
}
export const inOrder = (r: ReviewState, shown: (i: ReviewItem) => boolean = () => true) => r.list.items.filter((i) => !r.aside.has(i.id) && shown(i));
/** A decision about one or more edits; the same decision again takes it back. */
export function decide(ids: readonly string[], what: Decision) {
	const r = useEd.getState().review;
	if (!r || r.busy) return;
	const decided = { ...r.decided }, again = ids.every((id) => decided[id] === what);
	for (const id of ids) if (again) delete decided[id]; else if (what !== 'lock' || r.list.items.find((i) => i.id === id)?.clips.length) decided[id] = what;
	change({ decided });
}
export const setAside = (by: { only?: string[] | null; keepAudio?: boolean }) => change(by);
/** The clips that are selected now, as they were called before the edit. */
export function chosenClips(): string[] {
	const { review: r, selection } = useEd.getState();
	return r ? [...new Set(selection.flatMap((id) => r.list.from.get(id) ?? []))] : [];
}

let stopAt: (() => void) | null = null;
/** Plays an edit with a moment before and after it. */
export function playEdit(id: string) {
	const st = useEd.getState(), p = st.review?.shown.places[id];
	stopAt?.();
	if (!p) return;
	const last = Math.min(p.end, p.at + 12) + 0.8;
	st.seek(Math.max(0, p.at - 1.2));
	st.playPause(true);
	stopAt = useEd.subscribe((s) => { if (!s.review || !s.playing || s.time >= last) { stopAt?.(); stopAt = null; if (s.playing) s.playPause(false); } });
}

/** Saves the edit without what was turned down, as one undo step. */
export async function applyReview(): Promise<void> {
	const r = useEd.getState().review;
	if (!r || r.busy) return;
	useEd.getState().playPause(false);
	useEd.setState({ review: { ...r, busy: true }, status: 'Saving…' });
	try {
		const reject = Object.keys(r.decided).filter((id) => r.decided[id] === 'reject'), lock = Object.keys(r.decided).filter((id) => r.decided[id] === 'lock' && !r.aside.has(id));
		const done = await track(post<{ kept: number; total: number; project: Project; rev: number; note: string; canUndo: number; canRedo: number; offlineItems?: string[] }>('/api/v2/review/apply', { dir: r.dir, expectedRev: r.rev, ops: r.ops, reject, lock, only: r.only ?? undefined, keepAudio: r.keepAudio }));
		if (useEd.getState().dir !== r.dir) return;
		useEd.setState((s) => ({
			review: null, ghost: null, project: done.project, rev: done.rev, canUndo: done.canUndo > 0, canRedo: done.canRedo > 0, ...(done.offlineItems ? { offlineItems: done.offlineItems } : {}),
			...replaceLast(s, r.saved, done.kept ? { rev: done.rev, note: done.note, by: 'ai', at: Date.now() } : null),
			selection: s.selection.filter((id) => activeSequence(done.project).videoTracks.concat(activeSequence(done.project).audioTracks).some((t) => t.clips.some((c) => c.id === id))),
			status: done.kept === done.total ? `All ${done.total} edits kept` : done.kept ? `${done.kept} of ${done.total} edits kept, in one undo step` : 'Everything taken back',
		}));
	} catch (e) { useEd.setState((s) => ({ review: s.review ? { ...s.review, busy: false } : null })); say(e); }
}
