/**
 * Safety check: looks through the picture for passwords, keys, addresses and names that nobody should see, and covers
 * them. It helps to look and says so; it is no guarantee. Its state lives here, one per sequence.
 */
import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { allTracks, type Sequence } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { Icon } from '../icons';
import { tc, useEd, useSeq } from '../store';
import { Strip } from '../ui';

export type RedactGroup = 'likely_secret' | 'possible_pii';
export type MaskStyle = 'blur' | 'pixelate' | 'solid' | 'lookalike';
export type ReviewDecision = 'pending' | 'accepted' | 'rejected';

export interface PctRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface RedactProposal {
	id: string;
	clipId: string;
	itemId: string;
	detector: string;
	label: string;
	group: RedactGroup;
	groupLabel: string;
	confidence: number;
	preview: string;
	lookalike: string;
	start: number;
	end: number;
	srcStart: number;
	srcEnd: number;
	box: PctRect;
	thumb: string | null;
	defaultStyle: MaskStyle;
	opsByStyle: Record<MaskStyle, SeqOp[]>;
}

export interface RedactScanResult {
	seq: string;
	scannedSeconds: number;
	clipCount: number;
	disclaimer: string;
	summary: { total: number; likelySecret: number; possiblePii: number };
	proposals: RedactProposal[];
}

export interface InspectorSummary {
	scanned: boolean;
	total: number;
	likelySecretTotal: number;
	possiblePiiTotal: number;
	unreviewedLikelySecret: number;
	unreviewedPossiblePii: number;
	acceptedUnapplied: number;
	rejectedCount: number;
	appliedCount: number;
}

export const REVIEW_DISCLAIMER = 'It helps you look, but it can miss things. Watch the video once yourself before you publish it.';
const STYLES: [MaskStyle, string][] = [['blur', 'Blurred'], ['pixelate', 'Pixels'], ['solid', 'Black'], ['lookalike', 'Made-up text']];
const GROUPS: [RedactGroup, string][] = [['likely_secret', 'Passwords and keys'], ['possible_pii', 'Names, addresses, numbers']];

interface ScopeState {
	scan: RedactScanResult | null;
	scanning: boolean;
	/** what the scan is doing, and how to stop it */
	progress?: { share: number; step: string; stop: () => void };
	error: string | null;
	blocklistText: string;
	rescan: boolean;
	decisions: Record<string, ReviewDecision>;
	styles: Record<string, MaskStyle>;
	appliedClipIds: Record<string, string>;
	lastAppliedNote: string | null;
}

const DEFAULT_SCOPE: ScopeState = {
	scan: null,
	scanning: false,
	error: null,
	blocklistText: '',
	rescan: false,
	decisions: {},
	styles: {},
	appliedClipIds: {},
	lastAppliedNote: null,
};

const scopes = new Map<string, ScopeState>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;

function scopeId(dir: string | null, seqId: string | null): string {
	return dir && seqId ? `${dir}::${seqId}` : '';
}

function getScope(key: string): ScopeState {
	if (!key) return DEFAULT_SCOPE;
	return scopes.get(key) ?? DEFAULT_SCOPE;
}

function updateScope(key: string, updater: (cur: ScopeState) => ScopeState): void {
	if (!key) return;
	const cur = getScope(key);
	scopes.set(key, updater(cur));
	snapshotVersion++;
	for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
	listeners.add(fn);
	return () => {
		listeners.delete(fn);
	};
}

function getVersion(): number {
	return snapshotVersion;
}

function useScopeState(dir: string | null, seqId: string | null): [string, ScopeState] {
	useSyncExternalStore(subscribe, getVersion, getVersion);
	const key = scopeId(dir, seqId);
	return [key, getScope(key)];
}

/** Collect proposal IDs whose applied overlay clips still exist in the active sequence (reverts automatically on undo). */
export function collectLiveAppliedIds(seq: Sequence | null, appliedClipIds: Record<string, string>): Set<string> {
	const out = new Set<string>();
	if (!seq) return out;
	const clipIds = new Set<string>();
	for (const tr of allTracks(seq)) {
		for (const c of tr.clips) clipIds.add(c.id);
	}
	for (const [propId, clipId] of Object.entries(appliedClipIds)) {
		if (clipId && clipIds.has(clipId)) out.add(propId);
	}
	return out;
}

/** Summarize review state for badges and pre-export warnings. */
export function summarizeInspector(
	scan: RedactScanResult | null,
	decisions: Record<string, ReviewDecision>,
	appliedIds: Set<string>,
): InspectorSummary {
	if (!scan) {
		return {
			scanned: false,
			total: 0,
			likelySecretTotal: 0,
			possiblePiiTotal: 0,
			unreviewedLikelySecret: 0,
			unreviewedPossiblePii: 0,
			acceptedUnapplied: 0,
			rejectedCount: 0,
			appliedCount: 0,
		};
	}
	let likelySecretTotal = 0;
	let possiblePiiTotal = 0;
	let unreviewedLikelySecret = 0;
	let unreviewedPossiblePii = 0;
	let acceptedUnapplied = 0;
	let rejectedCount = 0;
	let appliedCount = 0;

	for (const p of scan.proposals) {
		if (p.group === 'likely_secret') likelySecretTotal++;
		else possiblePiiTotal++;

		if (appliedIds.has(p.id)) {
			appliedCount++;
			continue;
		}
		const d = decisions[p.id] ?? 'pending';
		if (d === 'accepted') acceptedUnapplied++;
		else if (d === 'rejected') rejectedCount++;
		else if (p.group === 'likely_secret') unreviewedLikelySecret++;
		else unreviewedPossiblePii++;
	}

	return {
		scanned: true,
		total: scan.proposals.length,
		likelySecretTotal,
		possiblePiiTotal,
		unreviewedLikelySecret,
		unreviewedPossiblePii,
		acceptedUnapplied,
		rejectedCount,
		appliedCount,
	};
}

/**
 * Pack accepted redaction proposals into non-overlapping unlocked overlay video tracks (>= V2) so
 * applying multiple simultaneous masks in one batch never overwrites an earlier mask clip.
 */
export function buildApplyMaskOps(
	seq: Sequence,
	proposals: RedactProposal[],
	styles: Record<string, MaskStyle>,
): { ops: SeqOp[]; proposalClipOpIndices: Array<{ proposalId: string; opIndex: number }>; count: number } {
	if (!proposals.length) return { ops: [], proposalClipOpIndices: [], count: 0 };

	const existingIds = new Set(allTracks(seq).map((t) => t.id));
	let videoTrackCount = seq.videoTracks.length;
	const pool: Array<{ id: string; intervals: Array<[number, number]> }> = seq.videoTracks
		.slice(1)
		.filter((t) => !t.locked)
		.map((t) => ({
			id: t.id,
			intervals: t.clips.map((c) => [c.start, c.start + c.duration]),
		}));

	const sorted = [...proposals].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
	const ops: SeqOp[] = [];
	const proposalClipOpIndices: Array<{ proposalId: string; opIndex: number }> = [];

	const pickFreeTrack = (start: number, end: number): { id: string; intervals: Array<[number, number]> } => {
		for (const slot of pool) {
			const overlaps = slot.intervals.some(([s, e]) => s < end - 1e-3 && e > start + 1e-3);
			if (!overlaps) return slot;
		}
		let n = videoTrackCount + 1;
		while (existingIds.has(`V${n}`)) n++;
		const newId = `V${n}`;
		existingIds.add(newId);
		videoTrackCount++;
		ops.push({ op: 'add_track', seq: seq.id, kind: 'video', count: 1 });
		const created = { id: newId, intervals: [] as Array<[number, number]> };
		pool.push(created);
		return created;
	};

	for (const p of sorted) {
		const style = styles[p.id] ?? p.defaultStyle ?? 'blur';
		const batch = p.opsByStyle[style] ?? [];
		for (const op of batch) {
			if (op.op === 'add_clip') {
				const slot = pickFreeTrack(op.at, op.at + op.duration);
				slot.intervals.push([op.at, op.at + op.duration]);
				proposalClipOpIndices.push({ proposalId: p.id, opIndex: ops.length });
				ops.push({ ...op, track: slot.id });
			} else {
				ops.push(op);
			}
		}
	}

	return { ops, proposalClipOpIndices, count: proposalClipOpIndices.length };
}

class ScanStopped extends Error { constructor() { super('The scan was stopped.'); } }
/** Run `/api/v2/redact/scan` for the given project directory & sequence without mutating studio.json. */
export async function runInspectorScan(
	dir: string,
	seqId: string,
	opts?: { blocklist?: string[]; rescan?: boolean },
): Promise<RedactScanResult> {
	const key = scopeId(dir, seqId);
	const cur = getScope(key);
	const blocklist = opts?.blocklist ?? cur.blocklistText.split(',').map((s) => s.trim()).filter(Boolean);
	const rescan = opts?.rescan ?? cur.rescan;

	updateScope(key, (s) => ({ ...s, scanning: true, progress: undefined, error: null }));
	const ask = (route: string, body: unknown) => fetch(route, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	try {
		const res = await ask('/api/v2/redact/scan', { dir, seq: seqId, ...(blocklist.length ? { blocklist } : {}), ...(rescan ? { rescan: true } : {}), thumbnails: true, async: true });
		let data = (await res.json().catch(() => null)) as RedactScanResult | { jobId: string } | { error?: string } | null;
		// The scan runs in the background of the editor: follow it to its end.
		if (res.ok && data && 'jobId' in data) {
			const { jobId } = data, stop = () => void ask('/api/v2/redact/scan/cancel', { jobId });
			for (;;) {
				const job = (await (await ask('/api/v2/redact/scan/status', { jobId })).json()) as { state: string; step: string; progress?: number; message?: string; report?: RedactScanResult; error?: string };
				if (job.state === 'cancelled') { updateScope(key, (s) => ({ ...s, scanning: false, progress: undefined })); throw new ScanStopped(); }
				if (job.state !== 'running') { data = job.report ?? { error: job.message ?? job.error ?? 'The scan failed.' }; break; }
				updateScope(key, (s) => ({ ...s, progress: { share: job.progress ?? 0, step: job.step, stop } }));
				await new Promise((r) => setTimeout(r, 400));
			}
		}
		if (!res.ok || !data || !('proposals' in data)) {
			const msg = (data as { error?: string } | null)?.error ?? `Scan failed (${res.status})`;
			throw new Error(msg);
		}
		const nextDecisions: Record<string, ReviewDecision> = {};
		const nextStyles: Record<string, MaskStyle> = {};
		for (const p of data.proposals) {
			nextDecisions[p.id] = 'pending';
			nextStyles[p.id] = p.defaultStyle;
		}
		updateScope(key, (s) => ({
			...s,
			scan: data as RedactScanResult,
			scanning: false,
			progress: undefined,
			error: null,
			decisions: nextDecisions,
			styles: nextStyles,
			appliedClipIds: {},
			lastAppliedNote: null,
		}));
		return data;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		if (!(err instanceof ScanStopped)) updateScope(key, (s) => ({ ...s, scanning: false, progress: undefined, error: message }));
		throw err;
	}
}

/** Reactive summary hook shared between Pre-Export Inspector, Shell Header, and Export Mode. */
export function useInspectorSummary(dir: string | null, seq: Sequence | null): InspectorSummary {
	const [, state] = useScopeState(dir, seq?.id ?? null);
	return useMemo(() => {
		const appliedIds = collectLiveAppliedIds(seq, state.appliedClipIds);
		return summarizeInspector(state.scan, state.decisions, appliedIds);
	}, [seq, state.scan, state.decisions, state.appliedClipIds]);
}

export const InspectorPanel: React.FC<{ embeddedInExport?: boolean }> = ({ embeddedInExport }) => {
	const dir = useEd((s) => s.dir), seq = useSeq(), [key, state] = useScopeState(dir, seq?.id ?? null), [busy, setBusy] = useState(false), appliedIds = useMemo(() => collectLiveAppliedIds(seq, state.appliedClipIds), [seq, state.appliedClipIds]), summary = useMemo(() => summarizeInspector(state.scan, state.decisions, appliedIds), [state.scan, state.decisions, appliedIds]);
	if (!dir || !seq) return <div className="panel-empty">Open a project to check its picture.</div>;
	const fps = seq.fps || 30, found = state.scan?.proposals ?? [], open = (id: string) => !appliedIds.has(id), chosen = found.filter((p) => open(p.id) && state.decisions[p.id] === 'accepted'), put = (by: (s: ScopeState) => Partial<ScopeState>) => updateScope(key, (s) => ({ ...s, ...by(s) }));
	const decide = (ids: string[], d: ReviewDecision) => put((s) => ({ decisions: { ...s.decisions, ...Object.fromEntries(ids.map((id) => [id, d])) } })), go = (t: number) => { useEd.getState().seek(Math.max(0, t)); if (embeddedInExport) useEd.setState({ exportOpen: false }); };
	const cover = async () => {
		if (!chosen.length || busy) return;
		const { ops, proposalClipOpIndices, count } = buildApplyMaskOps(seq, chosen, state.styles);
		if (!count) return;
		setBusy(true);
		const said = count === 1 ? 'Cover one place' : `Cover ${count} places`, notes = await useEd.getState().run(ops, said), next = { ...state.appliedClipIds };
		for (const { proposalId, opIndex } of proposalClipOpIndices) { const n = notes[opIndex]; if (n?.ok && n.id) next[proposalId] = n.id; }
		put(() => ({ appliedClipIds: next, error: notes.length ? null : useEd.getState().status, lastAppliedNote: notes.length ? said : null }));
		setBusy(false);
	};
	const NAMES = { applied: 'Covered', accepted: 'Will be covered', rejected: 'Stays', pending: 'Not looked at' };
	return (
		<div className="insp-panel" data-testid="inspector-panel" onPointerDown={() => { if (!embeddedInExport) useEd.setState({ focus: 'info' }); }}>
			<div className="insp-head">
				<div className="insp-title-row"><span className="insp-title">Safety check</span>{summary.scanned ? <span className="insp-chip-count">{summary.total === 0 ? 'nothing found' : summary.total === 1 ? 'one place found' : `${summary.total} places found`}</span> : null}</div>
				<button type="button" className={`btn${summary.scanned ? '' : ' primary'} insp-scan-btn`} data-testid="inspector-scan-btn" disabled={state.scanning || busy} onClick={() => void runInspectorScan(dir, seq.id).catch(() => undefined)}>{state.scanning ? 'Looking…' : summary.scanned ? 'Look again' : 'Check the video'}</button>
			</div>
			<div className="insp-disclaimer" data-testid="inspector-disclaimer">{REVIEW_DISCLAIMER}</div>
			<div className="insp-opts">
				<input type="text" className="insp-blocklist" data-testid="inspector-blocklist" aria-label="Your own words to look for" placeholder="Also look for: your street, a client’s name" value={state.blocklistText} onChange={(e) => put(() => ({ blocklistText: e.target.value }))} onKeyDown={(e) => e.stopPropagation()} />
				{summary.scanned ? <label className="insp-rescan-chk" title="Otherwise the text that was read last time is searched, which is much faster"><input type="checkbox" checked={state.rescan} onChange={(e) => put(() => ({ rescan: e.target.checked }))} />Read the screen again</label> : null}
			</div>
			{state.error ? <div className="dlg-error" style={{ margin: '8px 12px 0' }} role="alert">{state.error}</div> : null}
			<div className="insp-body">
				{state.scanning ? <div className="panel-empty" data-testid="inspector-progress">Every second of the picture is read for keys, passwords, mail addresses and your own words. You can go on editing.<div className="insp-progress"><Strip value={state.progress?.share} label="Checking" /><span>{state.progress?.step ?? 'Starting'}</span>{state.progress ? <button type="button" className="btn mini" data-testid="inspector-stop" onClick={state.progress.stop}>Stop</button> : null}</div></div>
				: !summary.scanned ? <div className="panel-empty">Before a screen recording goes online: this finds keys, passwords and addresses in the picture and covers them. It happens on this PC.</div>
				: !found.length ? <div className="panel-empty"><b>Nothing found</b> in {Math.round(state.scan?.scannedSeconds ?? 0)} seconds of video.</div>
				: GROUPS.map(([id, title]) => {
					const list = found.filter((p) => p.group === id), left = list.filter((p) => open(p.id) && (state.decisions[p.id] ?? 'pending') === 'pending').length;
					return list.length ? (
						<section key={id} className="insp-group" data-group={id}>
							<div className="insp-group-head"><span className="insp-group-title">{title}</span>{left ? <span className={`insp-unrev-pill ${id}`}>{left} to look at</span> : <span className="insp-ok-pill"><Icon name="check" size={12} /></span>}<span className="grow" /><button type="button" className="btn mini insp-group-btn" data-testid={`inspector-accept-group-${id}`} disabled={busy || list.every((p) => !open(p.id) || state.decisions[p.id] === 'accepted')} onClick={() => decide(list.filter((p) => open(p.id)).map((p) => p.id), 'accepted')}>Cover all of these</button></div>
							{list.map((p) => {
								const done = !open(p.id), status = done ? 'applied' : state.decisions[p.id] ?? 'pending', style = state.styles[p.id] ?? p.defaultStyle, answer = (d: 'accepted' | 'rejected', text: string, tid: string) => <button type="button" className={`btn mini insp-dec-btn${d === 'rejected' ? ' reject' : ''}${status === d ? ' on' : ''}`} data-testid={tid} aria-pressed={status === d} disabled={done || busy} onClick={() => decide([p.id], status === d ? 'pending' : d)}>{text}</button>;
								return (
									<article key={p.id} className={`insp-card status-${status}`} data-testid="inspector-item" data-proposal-id={p.id} data-group={p.group} data-status={status}>
										<button type="button" className="insp-thumb-btn" data-testid="inspector-jump" title="Go there" onClick={() => go(p.start)}>{p.thumb ? <img src={p.thumb} alt="" className="insp-thumb" /> : <Icon name="eye" size={20} />}</button>
										<div className="insp-meta">
											<div className="insp-item-top"><b className="insp-item-label">{p.label}</b><span className="insp-tc dim">{tc(p.start, fps).slice(3, 8)}, {Math.max(0.1, p.end - p.start).toFixed(1)} s</span><span className={`insp-status-pill ${status}`}>{NAMES[status]}</span></div>
											<div className="insp-preview-row"><code className="insp-code" title={`${Math.round(p.confidence * 100)} % sure`}>{p.preview}</code></div>
											<div className="insp-actions-row">
												{answer('accepted', 'Cover it', 'inspector-accept')}{answer('rejected', 'Let it be', 'inspector-reject')}
												<label className="insp-style-lbl"><select data-testid="inspector-style" aria-label="How it is covered" value={style} disabled={done || busy} onChange={(e) => put((s) => ({ styles: { ...s.styles, [p.id]: e.target.value as MaskStyle } }))}>{STYLES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
												{style === 'lookalike' ? <span className="insp-lookalike-hint" title={p.lookalike}>{p.lookalike}</span> : null}
											</div>
										</div>
									</article>
								);
							})}
						</section>
					) : null;
				})}
			</div>
			{found.length && !state.scanning ? <div className="insp-foot"><span className="insp-foot-meta">{[summary.appliedCount ? `${summary.appliedCount} covered` : '', summary.rejectedCount ? `${summary.rejectedCount} stay` : ''].filter(Boolean).join(', ')}</span><button type="button" className="btn primary" data-testid="inspector-apply-btn" disabled={!chosen.length || busy} onClick={() => void cover()}>{chosen.length > 1 ? `Cover ${chosen.length} places` : 'Cover it'}</button></div> : null}
		</div>
	);
};
