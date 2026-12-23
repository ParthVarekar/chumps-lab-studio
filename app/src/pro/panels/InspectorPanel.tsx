/**
 * Pre-Export Inspector panel (T-0043): review and apply secret/PII mask proposals from T-0027.
 * Presented as an assistive review aid, never a guarantee. Keeps all state out of app/src/pro/store.ts.
 */
import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { allTracks, type Sequence } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { Icon } from '../icons';
import { tc, useEd, useSeq } from '../store';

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

export const REVIEW_DISCLAIMER =
	'Assistive review aid only — not a guarantee. Always visually verify sensitive frames before publishing.';

const STYLE_LABELS: { id: MaskStyle; label: string }[] = [
	{ id: 'blur', label: 'Blur' },
	{ id: 'pixelate', label: 'Pixelate' },
	{ id: 'solid', label: 'Solid blackout' },
	{ id: 'lookalike', label: 'Lookalike' },
];

const GROUPS: { id: RedactGroup; title: string; badge: string }[] = [
	{ id: 'likely_secret', title: 'Likely secret', badge: 'High risk' },
	{ id: 'possible_pii', title: 'Possible PII', badge: 'Review' },
];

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
	const dir = useEd((s) => s.dir);
	const seq = useSeq();
	const [key, state] = useScopeState(dir, seq?.id ?? null);
	const [applying, setApplying] = useState(false);

	const appliedIds = useMemo(() => collectLiveAppliedIds(seq, state.appliedClipIds), [seq, state.appliedClipIds]);
	const summary = useMemo(
		() => summarizeInspector(state.scan, state.decisions, appliedIds),
		[state.scan, state.decisions, appliedIds],
	);

	if (!dir || !seq) {
		return <div className="panel-empty">Open a project to scan sequences for secrets and PII.</div>;
	}

	const fps = seq.fps || 30;
	const proposals = state.scan?.proposals ?? [];
	const acceptedUnappliedList = proposals.filter((p) => !appliedIds.has(p.id) && state.decisions[p.id] === 'accepted');

	const setDecision = (proposalId: string, decision: ReviewDecision) => {
		updateScope(key, (s) => ({
			...s,
			decisions: { ...s.decisions, [proposalId]: decision },
		}));
	};

	const acceptAllInGroup = (group: RedactGroup) => {
		updateScope(key, (s) => {
			const next = { ...s.decisions };
			for (const p of s.scan?.proposals ?? []) {
				if (p.group === group && !appliedIds.has(p.id)) next[p.id] = 'accepted';
			}
			return { ...s, decisions: next };
		});
	};

	const setStyle = (proposalId: string, style: MaskStyle) => {
		updateScope(key, (s) => ({
			...s,
			styles: { ...s.styles, [proposalId]: style },
		}));
	};

	const jumpTo = (t: number) => {
		useEd.getState().seek(t);
		useEd.setState({ time: Math.max(0, t), ...(embeddedInExport ? { exportOpen: false } : {}) });
	};

	const applyAccepted = async () => {
		if (!acceptedUnappliedList.length || applying) return;
		const { ops, proposalClipOpIndices, count } = buildApplyMaskOps(seq, acceptedUnappliedList, state.styles);
		if (!ops.length || !count) return;
		setApplying(true);
		try {
			const label = `Apply ${count} redaction mask${count > 1 ? 's' : ''}`;
			const notes = await useEd.getState().run(ops, label);
			const nextApplied = { ...state.appliedClipIds };
			for (const { proposalId, opIndex } of proposalClipOpIndices) {
				const note = notes[opIndex];
				if (note?.ok && note.id) nextApplied[proposalId] = note.id;
			}
			updateScope(key, (s) => ({
				...s,
				appliedClipIds: nextApplied,
				error: null,
				lastAppliedNote: `Applied ${count} mask${count > 1 ? 's' : ''} in 1 undo step`,
			}));
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			updateScope(key, (s) => ({ ...s, error: message }));
		} finally {
			setApplying(false);
		}
	};

	return (
		<div
			className="insp-panel"
			data-testid="inspector-panel"
			onPointerDown={() => {
				if (!embeddedInExport) useEd.setState({ focus: 'info' });
			}}
		>
			<div className="insp-head">
				<div className="insp-title-row">
					<span className="insp-title">Pre-Export Inspector</span>
					{summary.scanned ? (
						<span className="insp-chip-count">
							{summary.total} hit{summary.total === 1 ? '' : 's'} · {state.scan?.scannedSeconds ?? 0} s
						</span>
					) : null}
				</div>
				<button
					type="button"
					className="btn primary insp-scan-btn"
					data-testid="inspector-scan-btn"
					disabled={state.scanning || applying}
					onClick={() => void runInspectorScan(dir, seq.id).catch(() => undefined)}
				>
					{state.scanning ? 'Scanning…' : summary.scanned ? 'Re-scan' : 'Scan Sequence'}
				</button>
			</div>

			<div className="insp-disclaimer" data-testid="inspector-disclaimer">
				{state.scan?.disclaimer ?? REVIEW_DISCLAIMER}
			</div>

			<div className="insp-opts">
				<input
					type="text"
					className="insp-blocklist"
					data-testid="inspector-blocklist"
					placeholder="Custom blocklist (comma-separated, e.g. InternalCode, john@acme.io)"
					value={state.blocklistText}
					onChange={(e) => updateScope(key, (s) => ({ ...s, blocklistText: e.target.value }))}
					onKeyDown={(e) => e.stopPropagation()}
				/>
				<label className="insp-rescan-chk" title="Ignore cached ocr.json and re-run local OCR on all video clips">
					<input
						type="checkbox"
						checked={state.rescan}
						onChange={(e) => updateScope(key, (s) => ({ ...s, rescan: e.target.checked }))}
					/>
					Fresh OCR
				</label>
			</div>

			{state.error ? <div className="dlg-error" style={{ margin: '0 8px 6px' }}>{state.error}</div> : null}

			<div className="insp-body">
				{state.scanning ? (
					<div className="panel-empty" data-testid="inspector-progress">
						<p>Scanning local video frames for API keys, tokens, emails, and blocklist terms. You can go on editing.</p>
						{state.progress ? <div className="insp-progress"><progress value={state.progress.share} /><span>{state.progress.step}</span><button type="button" className="btn" data-testid="inspector-stop" onClick={state.progress.stop}>Stop</button></div> : null}
					</div>
				) : !summary.scanned ? (
					<div className="panel-empty">
						Run <b>Scan Sequence</b> to inspect visible frames for leaked credentials or PII offline before exporting.
					</div>
				) : proposals.length === 0 ? (
					<div className="panel-empty">
						No potential secrets or PII flagged across {state.scan?.scannedSeconds ?? 0} s ({state.scan?.clipCount ?? 0} clip{state.scan?.clipCount === 1 ? '' : 's'}). Visually spot-check before publishing.
					</div>
				) : (
					GROUPS.map((grp) => {
						const items = proposals.filter((p) => p.group === grp.id);
						if (!items.length) return null;
						const unreviewedInGroup = items.filter((p) => !appliedIds.has(p.id) && (state.decisions[p.id] ?? 'pending') === 'pending').length;
						const allAcceptedOrApplied = items.every((p) => appliedIds.has(p.id) || state.decisions[p.id] === 'accepted');
						return (
							<section key={grp.id} className="insp-group" data-group={grp.id}>
								<div className="insp-group-head">
									<span className={`insp-group-title ${grp.id}`}>
										{grp.title} ({items.length})
									</span>
									{unreviewedInGroup > 0 ? (
										<span className={`insp-unrev-pill ${grp.id}`}>{unreviewedInGroup} unreviewed</span>
									) : (
										<span className="insp-ok-pill">Reviewed</span>
									)}
									<span className="grow" />
									<button
										type="button"
										className="btn insp-group-btn"
										data-testid={`inspector-accept-group-${grp.id}`}
										disabled={allAcceptedOrApplied || applying}
										onClick={() => acceptAllInGroup(grp.id)}
									>
										Accept all in group
									</button>
								</div>
								<div className="insp-list">
									{items.map((p) => {
										const isApplied = appliedIds.has(p.id);
										const decision = state.decisions[p.id] ?? 'pending';
										const status = isApplied ? 'applied' : decision;
										const style = state.styles[p.id] ?? p.defaultStyle;
										const confPct = Math.round(p.confidence * 100);
										return (
											<article
												key={p.id}
												className={`insp-card status-${status}`}
												data-testid="inspector-item"
												data-proposal-id={p.id}
												data-group={p.group}
												data-status={status}
											>
												<button
													type="button"
													className="insp-thumb-btn"
													title={`Jump to ${tc(p.start, fps)}`}
													onClick={() => jumpTo(p.start)}
												>
													{p.thumb ? (
														<img src={p.thumb} alt={`${p.label} preview`} className="insp-thumb" />
													) : (
														<span className="insp-thumb-empty">No thumb</span>
													)}
												</button>
												<div className="insp-meta">
													<div className="insp-item-top">
														<b className="insp-item-label">{p.label}</b>
														<span className="insp-conf">{confPct}%</span>
														<span className={`insp-status-pill ${status}`}>
															{status === 'applied'
																? 'Applied'
																: status === 'accepted'
																	? 'Accepted'
																	: status === 'rejected'
																		? 'Rejected'
																		: 'Unreviewed'}
														</span>
													</div>
													<div className="insp-preview-row">
														<code className="insp-code">{p.preview}</code>
													</div>
													<div className="insp-time-row">
														<span className="info-tc insp-tc">
															{tc(p.start, fps)} – {tc(p.end, fps)}
														</span>
														<span className="dim">({Math.max(0.1, p.end - p.start).toFixed(1)} s)</span>
														<button
															type="button"
															className="mbtn insp-jump-btn"
															data-testid="inspector-jump"
															title="Jump playhead to start of detection"
															onClick={() => jumpTo(p.start)}
														>
															<Icon name="goIn" size={12} /> Jump
														</button>
													</div>
													<div className="insp-actions-row">
														<label className="insp-style-lbl">
															<span>Mask</span>
															<select
																data-testid="inspector-style"
																value={style}
																disabled={isApplied || applying}
																onChange={(e) => setStyle(p.id, e.target.value as MaskStyle)}
															>
																{STYLE_LABELS.map((st) => (
																	<option key={st.id} value={st.id}>
																		{st.label}
																	</option>
																))}
															</select>
														</label>
														{style === 'lookalike' ? (
															<span className="insp-lookalike-hint" title={p.lookalike}>
																→ {p.lookalike}
															</span>
														) : null}
														<span className="grow" />
														<button
															type="button"
															className={`btn insp-dec-btn${decision === 'accepted' ? ' on' : ''}`}
															data-testid="inspector-accept"
															disabled={isApplied || applying}
															onClick={() => setDecision(p.id, 'accepted')}
														>
															Accept
														</button>
														<button
															type="button"
															className={`btn insp-dec-btn reject${decision === 'rejected' ? ' on' : ''}`}
															data-testid="inspector-reject"
															disabled={isApplied || applying}
															onClick={() => setDecision(p.id, 'rejected')}
														>
															Reject
														</button>
													</div>
												</div>
											</article>
										);
									})}
								</div>
							</section>
						);
					})
				)}
			</div>

			<div className="insp-foot">
				<span className="insp-foot-meta">
					{summary.appliedCount > 0 ? `${summary.appliedCount} applied · ` : ''}
					{summary.acceptedUnapplied} accepted · {summary.rejectedCount} rejected
					{state.lastAppliedNote ? ` · ${state.lastAppliedNote}` : ''}
				</span>
				<button
					type="button"
					className="btn primary"
					data-testid="inspector-apply-btn"
					disabled={acceptedUnappliedList.length === 0 || applying}
					onClick={() => void applyAccepted()}
				>
					{applying ? 'Applying…' : `Apply Accepted Masks (${acceptedUnappliedList.length})`}
				</button>
			</div>
		</div>
	);
};
