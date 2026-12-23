/**
 * Review: every change of an edit in a list, like the changes of a commit. Look at one, keep it or take it back, lock it
 * against the AI; what is left is saved as one undo step. The list comes from shared/review.ts, the state from ../review.ts.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { REVIEW_KINDS, type ReviewItem, type ReviewKind } from '../../../shared/review';
import { Icon } from '../icons';
import { applyReview, chosenClips, closeReview, decide, goTo, inOrder, openReview, playEdit, setAside, type Decision } from '../review';
import { useEd } from '../store';

const ICONS: Record<ReviewKind, string> = { cut: 'razor', speed: 'rate', camera: 'zoom', callout: 'rect', text: 'type', picture: 'image', captions: 'list', redaction: 'eyeOff', transition: 'roll', sound: 'audio', music: 'audio', colour: 'fx', change: 'wrench', removed: 'trash' };
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const pref = (k: string) => { try { return localStorage.getItem(`cls.review.${k}`); } catch { return null; } };

const Row: React.FC<{ item: ReviewItem; at: number; state?: Decision; on: boolean }> = ({ item, at, state, on }) => {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest' }); }, [on]);
	const act = (what: Decision, icon: string, title: string, off = false) => <button type="button" className={`rv-act ${what}${state === what ? ' on' : ''}`} title={title} aria-label={title} aria-pressed={state === what} disabled={off} data-testid={`review-${what}`} onClick={() => decide([item.id], what)}><Icon name={icon} size={13} /></button>;
	return (
		<div ref={ref} className={`rv-row${on ? ' on' : ''}${state ? ` ${state}` : ''}`} data-testid="review-row" data-kind={item.kind} data-id={item.id} data-state={state ?? 'open'}>
			<button type="button" className="rv-go" title="Show it" onClick={() => goTo(item.id)} onDoubleClick={() => playEdit(item.id)}>
				<i>{clock(at)}</i><Icon name={ICONS[item.kind]} size={13} /><b>{item.title}</b><span title={item.detail}>{item.detail}</span>
			</button>
			<button type="button" className="rv-act" title="Play it" aria-label="Play it" onClick={() => { goTo(item.id); playEdit(item.id); }}><Icon name="play" size={12} /></button>
			{act('keep', 'check', 'Keep it (A)')}
			{act('reject', 'close', 'Take it back (R)')}
			{act('lock', 'lock', item.clips.length ? 'Keep it and lock it: the AI will not change it later (L)' : 'There is no clip to lock', !item.clips.length)}
		</div>
	);
};

export const ReviewPanel: React.FC = () => {
	const r = useEd((s) => s.review), can = useEd((s) => s.canUndo), last = useEd((s) => s.history[s.history.length - 1]), selected = useEd((s) => s.selection.length), [kind, setKind] = useState<ReviewKind | 'all' | 'open'>('all'), root = useRef<HTMLDivElement>(null);
	const list = useMemo(() => (r ? inOrder(r) : []), [r]), counts = useMemo(() => { const n = new Map<ReviewKind, number>(); for (const i of list) n.set(i.kind, (n.get(i.kind) ?? 0) + 1); return n; }, [list]);
	const id = r ? `${r.dir}:${r.rev}:${r.list.items.length}` : null;
	useEffect(() => { setKind('all'); if (id) { root.current?.focus(); const first = useEd.getState().review; if (first && !first.focus && inOrder(first)[0]) goTo(inOrder(first)[0].id); } }, [id]);
	if (!r) return (
		<div className="panel-empty rv-empty" data-testid="review-empty">
			<p>Go through an edit piece by piece: keep each cut, zoom, picture and sound, or take it back.</p>
			<button type="button" className="btn" data-testid="review-open" disabled={!can} onClick={() => void openReview()}>Review the last edit{last ? `: ${last.note.slice(0, 40)}` : ''}</button>
		</div>
	);
	const shown = list.filter((i) => (kind === 'all' ? true : kind === 'open' ? !r.decided[i.id] : i.kind === kind)), n = { keep: 0, reject: 0, lock: 0 };
	for (const i of list) { const d = r.decided[i.id]; if (d) n[d]++; }
	const open = list.length - n.keep - n.reject - n.lock, staying = list.length - n.reject, ids = shown.map((i) => i.id), focus = r.focus;
	const step = (by: 1 | -1) => { const at = shown.findIndex((i) => i.id === focus), next = shown[at < 0 ? 0 : Math.min(shown.length - 1, Math.max(0, at + by))]; if (next) goTo(next.id); };
	const answer = (what: Decision) => { if (!focus || r.aside.has(focus)) return; const was = r.decided[focus], at = shown.findIndex((i) => i.id === focus), next = shown[at + 1]; decide([focus], what); if (was !== what && next) goTo(next.id); };
	const onKey = (e: React.KeyboardEvent) => {
		if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
		const key = e.key.toLowerCase(), does: Record<string, () => void> = { arrowdown: () => step(1), arrowup: () => step(-1), a: () => answer('keep'), enter: () => answer('keep'), r: () => answer('reject'), delete: () => answer('reject'), backspace: () => answer('reject'), l: () => answer('lock'), p: () => { if (focus) playEdit(focus); } };
		if (!does[key]) return;
		e.preventDefault(); e.stopPropagation();
		does[key]();
	};
	const only = !!r.only;
	return (
		<div className="rv-panel" data-testid="review-panel" ref={root} tabIndex={0} onKeyDown={onKey}>
			<div className="rv-top">
				<b>{r.note || (r.saved ? 'The last edit' : 'A proposal')}</b>
				<span className="dim" data-testid="review-count">{list.length} edit{list.length === 1 ? '' : 's'}{n.keep + n.lock ? ` · ${n.keep + n.lock} kept` : ''}{n.reject ? ` · ${n.reject} taken back` : ''}{open && open < list.length ? ` · ${open} to look at` : ''}</span>
			</div>
			<div className="rv-kinds" role="tablist" aria-label="Kinds of edits">
				{([['all', 'All', list.length], ...(open && open < list.length ? [['open', 'To look at', open]] : []), ...(Object.keys(REVIEW_KINDS) as ReviewKind[]).filter((k) => counts.get(k)).map((k) => [k, REVIEW_KINDS[k], counts.get(k)!])] as [typeof kind, string, number][]).map(([k, name, c]) => (
					<button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} data-testid={`review-kind-${k}`} onClick={() => setKind(k)}>{name}<i>{c}</i></button>
				))}
			</div>
			<div className="rv-bulk">
				<button type="button" className="btn mini" data-testid="review-all-keep" disabled={!ids.length} onClick={() => decide(ids.filter((x) => r.decided[x] !== 'lock'), 'keep')}>Keep {kind === 'all' ? 'all' : 'these'}</button>
				<button type="button" className="btn mini" data-testid="review-all-reject" disabled={!ids.length} onClick={() => decide(ids, 'reject')}>Take {kind === 'all' ? 'all' : 'these'} back</button>
				<span className="grow" />
				<label title={selected || only ? 'Edits on or over the clips selected on the timeline; everything else is taken back' : 'Select clips on the timeline first'}><input type="checkbox" data-testid="review-only" checked={only} disabled={!only && !selected} onChange={(e) => { const c = e.target.checked ? chosenClips() : null; if (c && !c.length) useEd.setState({ status: 'Select clips that were there before the edit.' }); else setAside({ only: c }); }} /> Selected clips only</label>
				<label title="No cuts, sounds or music: the audio tracks stay as they were"><input type="checkbox" data-testid="review-audio" checked={r.keepAudio} onChange={(e) => setAside({ keepAudio: e.target.checked })} /> Keep audio tracks</label>
			</div>
			<div className="rv-list" data-testid="review-list">
				{shown.map((i) => <Row key={i.id} item={i} at={r.shown.places[i.id].at} state={r.decided[i.id]} on={i.id === focus} />)}
				{shown.length ? null : <div className="panel-empty">{list.length ? 'Nothing of this kind is left.' : 'No edit touches these clips.'}</div>}
				{r.aside.size ? <div className="rv-aside dim">{r.aside.size} other edit{r.aside.size === 1 ? ' is' : 's are'} left out.</div> : null}
			</div>
			<div className="rv-foot">
				{pref('keys') === '0' ? <span className="grow" /> : <span className="dim grow">↑ ↓ next, A keep, R take back, L lock, P play</span>}
				<button type="button" className="btn" data-testid="review-close" disabled={r.busy} onClick={() => closeReview()}>Close</button>
				<button type="button" className="btn primary" data-testid="review-apply" disabled={r.busy} onClick={() => void applyReview()}>{r.busy ? 'Saving…' : staying === list.length && !r.aside.size && r.saved ? 'Done' : staying ? `Apply ${staying} edit${staying === 1 ? '' : 's'}` : 'Take everything back'}</button>
			</div>
		</div>
	);
};

/** Under the header as long as a review is open, whichever panel is in front. */
export const ReviewBar: React.FC<{ onShow: () => void }> = ({ onShow }) => {
	const r = useEd((s) => s.review);
	if (!r) return null;
	const back = [...r.rejected].length, stay = r.list.items.length - back;
	return (
		<div className="rv-bar" data-testid="review-bar">
			<Icon name="sparkle" size={13} /><b>Reviewing {r.note ? `“${r.note.slice(0, 60)}”` : 'an edit'}</b><span>{r.saved ? 'The edit is saved. What you take back is removed when you apply.' : 'Nothing is saved until you apply.'}</span><span className="grow" />
			<button type="button" className="btn mini" onClick={onShow}>Show the list</button>
			<button type="button" className="btn mini" disabled={r.busy} onClick={() => closeReview()}>Close</button>
			<button type="button" className="btn mini primary" disabled={r.busy} onClick={() => void applyReview()}>{r.saved && !back ? 'Done' : stay ? `Apply ${stay}` : 'Take back'}</button>
		</div>
	);
};
