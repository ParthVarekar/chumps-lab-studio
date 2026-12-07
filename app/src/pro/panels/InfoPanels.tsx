/**
 * OWNED BY ANTIGRAVITY (see docs/premiere/handoff-antigravity.md, task A).
 * History, Info and Markers panels.
 */
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Clip, Marker, Sequence, Track } from '@cls/engine/src/seq/schema';
import '../panels.css';
import { Icon } from '../icons';
import { findClip, itemById, LABELS, tc, useEd, useProject, useSeq, type HistoryEntry } from '../store';
import { openMenu } from '../ui';

const MARKER_COLORS: Record<Marker['color'], string> = {
	green: '#4caf50', red: '#e53935', purple: '#8e24aa', orange: '#fb8c00',
	yellow: '#fdd835', white: '#eeeeee', blue: '#1e88e5', cyan: '#00acc1',
};
const MARKER_ORDER: Marker['color'][] = ['green', 'red', 'purple', 'orange', 'yellow', 'white', 'blue', 'cyan'];

// ------------------------------------------------------------------ History tracker (keeps undone items visible & greyed)
interface HistorySnapshot { dir: string | null; entries: HistoryEntry[]; cursor: number }

let histSnap: HistorySnapshot = {
	dir: useEd.getState().dir,
	entries: [...useEd.getState().history],
	cursor: useEd.getState().history.length - 1,
};
const histListeners = new Set<() => void>();
const notifyHist = () => { for (const fn of histListeners) fn(); };

let trackerWired = false;
function ensureHistoryTracker() {
	if (trackerWired) return;
	trackerWired = true;
	useEd.subscribe((s, prev) => {
		if (s.dir !== prev.dir) {
			histSnap = { dir: s.dir, entries: [...s.history], cursor: s.history.length - 1 };
			notifyHist();
			return;
		}
		if (s.history !== prev.history) {
			if (s.history.length === 0 && !s.canUndo && !s.canRedo) {
				histSnap = { dir: s.dir, entries: [], cursor: -1 };
				notifyHist();
				return;
			}
			if (s.history.length > prev.history.length) {
				const added = s.history.slice(prev.history.length).filter((e) => e.note !== 'undo' && e.note !== 'redo');
				if (added.length) {
					const base = histSnap.entries.slice(0, histSnap.cursor + 1);
					for (const item of added) {
						if (!base.some((x) => x.rev === item.rev)) base.push(item);
					}
					histSnap = { dir: s.dir, entries: base.slice(-200), cursor: Math.min(base.length, 200) - 1 };
					notifyHist();
				}
				return;
			}
			if (s.history.length < prev.history.length) {
				const delta = prev.history.length - s.history.length;
				histSnap = { ...histSnap, cursor: Math.max(-1, histSnap.cursor - delta) };
				notifyHist();
				return;
			}
		}
		if (s.rev !== prev.rev && s.status === 'Redo' && histSnap.cursor < histSnap.entries.length - 1) {
			histSnap = { ...histSnap, cursor: histSnap.cursor + 1 };
			notifyHist();
		}
	});
}

function subscribeHist(cb: () => void) {
	ensureHistoryTracker();
	histListeners.add(cb);
	return () => { histListeners.delete(cb); };
}

function getHistSnap() {
	ensureHistoryTracker();
	return histSnap;
}

// ------------------------------------------------------------------ 1. History Panel
/** Lists every undoable action in this session, oldest at top; click or Left/Right steps undo/redo. */
export const HistoryPanel: React.FC = () => {
	const snap = useSyncExternalStore(subscribeHist, getHistSnap);
	const canUndo = useEd((s) => s.canUndo);
	const canRedo = useEd((s) => s.canRedo);
	const busyRef = useRef(false);
	const listRef = useRef<HTMLDivElement>(null);

	const stepTo = async (target: number) => {
		if (busyRef.current) return;
		const cur = histSnap.cursor;
		if (target === cur) return;
		busyRef.current = true;
		try {
			if (target < cur) {
				for (let i = 0; i < cur - target; i++) await useEd.getState().undo();
			} else {
				const steps = target - cur;
				for (let i = 0; i < steps; i++) {
					await useEd.getState().redo();
					// Ensure cursor advances even if redo happened outside store.ts status check
					if (histSnap.cursor < cur + i + 1 && histSnap.cursor < histSnap.entries.length - 1) {
						histSnap = { ...histSnap, cursor: histSnap.cursor + 1 };
						notifyHist();
					}
				}
			}
		} finally {
			busyRef.current = false;
		}
	};

	const clearHistory = () => {
		histSnap = { dir: useEd.getState().dir, entries: [], cursor: -1 };
		useEd.setState({ history: [] });
		notifyHist();
	};

	const onKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
			e.preventDefault();
			e.stopPropagation();
			if (snap.cursor >= 0) void stepTo(snap.cursor - 1);
		} else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
			e.preventDefault();
			e.stopPropagation();
			if (snap.cursor < snap.entries.length - 1) void stepTo(snap.cursor + 1);
		}
	};

	useEffect(() => {
		const el = listRef.current?.querySelector('.hist-row.current');
		el?.scrollIntoView({ block: 'nearest' });
	}, [snap.cursor, snap.entries.length]);

	return (
		<div className="hist-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'history' })} onKeyDown={onKeyDown}>
			<div className="hist-head">
				<span className="hist-title">History</span>
				<button className="mbtn" title="History Panel Menu" onClick={(e) => openMenu(e, [{ label: 'Clear History', disabled: snap.entries.length === 0, run: clearHistory }])}>
					<Icon name="list" size={14} />
				</button>
			</div>
			<div className="hist-list" ref={listRef}>
				<div className={`hist-row${snap.cursor === -1 ? ' current' : ''}`} onClick={() => void stepTo(-1)}>
					<span className="hist-icon"><Icon name="home" size={12} /></span>
					<span className="hist-note">Open</span>
				</div>
				{snap.entries.map((entry, idx) => {
					const isCurrent = idx === snap.cursor;
					const isUndone = idx > snap.cursor;
					return (
						<div key={`${entry.rev}-${idx}`} className={`hist-row${isCurrent ? ' current' : ''}${isUndone ? ' undone' : ''}`}
							title={`${entry.note} (${entry.by === 'ai' ? 'AI Assistant' : 'User'})`}
							onClick={() => void stepTo(idx)}>
							<span className={`hist-icon${entry.by === 'ai' ? ' ai' : ''}`}>
								{entry.by === 'ai' ? <Icon name="sparkle" size={12} /> : <UserGlyph />}
							</span>
							<span className="hist-note">{entry.note}</span>
							<span className="hist-rev">#{entry.rev}</span>
						</div>
					);
				})}
				{snap.entries.length === 0 ? <div className="panel-empty">No edits recorded in this session yet.</div> : null}
			</div>
			<div className="hist-foot">
				<span>{canUndo ? '← Undo ready' : 'At start'}</span>
				<span>{canRedo || snap.cursor < snap.entries.length - 1 ? 'Redo ready →' : `${snap.entries.length} states`}</span>
			</div>
		</div>
	);
};

const UserGlyph: React.FC = () => (
	<svg width={12} height={12} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} aria-hidden>
		<circle cx="8" cy="5.5" r="2.7" />
		<path d="M3 13.5c.8-2.5 2.7-3.5 5-3.5s4.2 1 5 3.5" />
	</svg>
);

// ------------------------------------------------------------------ 2. Info Panel
/** Displays metadata for the current selection (clip, multi-clip, marker) and clips under the playhead across all tracks. */
export const InfoPanel: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const time = useEd((s) => s.time);
	const selection = useEd((s) => s.selection);
	const itemSelection = useEd((s) => s.itemSelection);
	const selectedMarker = useEd((s) => s.selectedMarker);

	if (!project || !seq) return <div className="panel-empty">Open a project to inspect selection details.</div>;
	const fps = seq.fps;
	const marker = selectedMarker ? seq.markers.find((m) => m.id === selectedMarker) : undefined;
	const selectedClips = selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x);

	const tracksTopToBottom = [...[...seq.videoTracks].reverse(), null, ...seq.audioTracks] as (Track | null)[];

	return (
		<div className="info-panel" onPointerDown={() => useEd.setState({ focus: 'info' })}>
			<div className="info-sec">
				<div className="info-sec-title">Selection</div>
				{marker ? (
					<MarkerInfo marker={marker} fps={fps} />
				) : selectedClips.length === 1 ? (
					<SingleClipInfo found={selectedClips[0]} seq={seq} fps={fps} />
				) : selectedClips.length > 1 ? (
					<MultiClipInfo clips={selectedClips} fps={fps} />
				) : itemSelection.length >= 1 ? (
					<ItemSelectionInfo ids={itemSelection} fps={fps} />
				) : (
					<div className="info-kv">
						<span className="info-k">Sequence</span><span className="info-v">{seq.name}</span>
						<span className="info-k">Frame Size</span><span className="info-v">{seq.width} × {seq.height}</span>
						<span className="info-k">Frame Rate</span><span className="info-v">{fps} fps</span>
						<span className="info-k">Audio</span><span className="info-v">{seq.sampleRate} Hz · {seq.audioTracks.length} tracks</span>
					</div>
				)}
			</div>

			<div className="info-sec">
				<div className="info-sec-title">
					<span>Playhead</span>
					<span className="info-tc">{tc(time, fps)}</span>
				</div>
				{seq.inPoint !== null || seq.outPoint !== null ? (
					<div className="info-kv" style={{ marginBottom: 4 }}>
						<span className="info-k">In / Out</span>
						<span className="info-v info-tc">
							{seq.inPoint !== null ? tc(seq.inPoint, fps) : '—'} – {seq.outPoint !== null ? tc(seq.outPoint, fps) : '—'}
						</span>
					</div>
				) : null}
				<div className="info-tracks">
					{tracksTopToBottom.map((tr, i) => {
						if (!tr) return <div key={`sep-${i}`} className="info-tsep" />;
						const c = tr.clips.find((k) => time >= k.start - 1e-4 && time < k.start + k.duration - 1e-4);
						const srcT = c ? c.srcIn + (time - c.start) * c.speed : 0;
						const sel = !!c && selection.includes(c.id);
						return (
							<div key={tr.id} className={`info-trow${c ? ' hit' : ''}${sel ? ' sel' : ''}`}
								onClick={() => c && useEd.getState().select([c.id])}>
								<span className={`info-tbadge${tr.kind === 'audio' ? ' a' : ''}`}>{tr.name}</span>
								<span className="info-tname">{c ? (c.name || c.id) : <span className="dim">—</span>}</span>
								{c ? <span className="info-tc" style={{ fontSize: 10.5 }}>{tc(srcT, fps)}</span> : null}
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
};

const MarkerInfo: React.FC<{ marker: Marker; fps: number }> = ({ marker, fps }) => (
	<div className="info-kv">
		<span className="info-k">Type</span><span className="info-v"><span className="info-swatch" style={{ background: MARKER_COLORS[marker.color] }} /> Sequence Marker</span>
		<span className="info-k">Name</span><span className="info-v">{marker.name || '(unnamed)'}</span>
		<span className="info-k">In</span><span className="info-v info-tc">{tc(marker.at, fps)}</span>
		<span className="info-k">Out</span><span className="info-v info-tc">{tc(marker.at + marker.duration, fps)}</span>
		<span className="info-k">Duration</span><span className="info-v info-tc">{tc(marker.duration, fps)}</span>
		<span className="info-k">Comment</span><span className="info-v">{marker.comment || '—'}</span>
	</div>
);

const SingleClipInfo: React.FC<{ found: { track: Track; clip: Clip }; seq: Sequence; fps: number }> = ({ found, seq, fps }) => {
	const project = useProject();
	const { track, clip } = found;
	const item = itemById(project, clip.itemId);
	const labelHex = clip.label ? LABELS[clip.label] : item?.label ? LABELS[item.label] : undefined;
	const hasAudio = track.kind === 'audio' || Boolean(item?.hasAudio) || Boolean(clip.linkId);
	const sizeText = item?.width && item?.height ? `${item.width} × ${item.height}` : `${seq.width} × ${seq.height}`;
	const typeText = clip.graphic ? 'Graphic' : clip.component ? `Component (${clip.component.component})` : item?.kind ?? track.kind;
	const srcOut = clip.srcIn + clip.duration * clip.speed;
	return (
		<div className="info-kv">
			<span className="info-k">Name</span><span className="info-v">{clip.name || item?.name || clip.id}</span>
			<span className="info-k">Track</span><span className="info-v">{track.name} ({track.kind})</span>
			<span className="info-k">Start / End</span><span className="info-v info-tc">{tc(clip.start, fps)} – {tc(clip.start + clip.duration, fps)}</span>
			<span className="info-k">Duration</span><span className="info-v info-tc">{tc(clip.duration, fps)}</span>
			<span className="info-k">Source In/Out</span><span className="info-v info-tc">{tc(clip.srcIn, fps)} – {tc(srcOut, fps)}</span>
			<span className="info-k">Speed</span><span className="info-v">{(clip.speed * 100).toFixed(1)}%{clip.reverse ? ' (Reversed)' : ''}</span>
			<span className="info-k">Item Type</span><span className="info-v">{typeText}</span>
			<span className="info-k">Size</span><span className="info-v">{sizeText}</span>
			<span className="info-k">Frame Rate</span><span className="info-v">{item?.fps ?? fps} fps</span>
			<span className="info-k">Audio</span><span className="info-v">{hasAudio ? 'Yes' : 'No'}</span>
			<span className="info-k">Label</span>
			<span className="info-v">
				{labelHex ? <><span className="info-swatch" style={{ background: labelHex }} /> {clip.label ?? item?.label}</> : 'Default'}
			</span>
		</div>
	);
};

const MultiClipInfo: React.FC<{ clips: { track: Track; clip: Clip }[]; fps: number }> = ({ clips, fps }) => {
	const vCount = clips.filter((c) => c.track.kind === 'video').length;
	const aCount = clips.filter((c) => c.track.kind === 'audio').length;
	const start = Math.min(...clips.map((c) => c.clip.start));
	const end = Math.max(...clips.map((c) => c.clip.start + c.clip.duration));
	return (
		<div className="info-kv">
			<span className="info-k">Count</span><span className="info-v">{clips.length} clips selected ({vCount}V, {aCount}A)</span>
			<span className="info-k">Span Start</span><span className="info-v info-tc">{tc(start, fps)}</span>
			<span className="info-k">Span End</span><span className="info-v info-tc">{tc(end, fps)}</span>
			<span className="info-k">Span Duration</span><span className="info-v info-tc">{tc(end - start, fps)}</span>
		</div>
	);
};

const ItemSelectionInfo: React.FC<{ ids: string[]; fps: number }> = ({ ids, fps }) => {
	const project = useProject();
	if (ids.length > 1) {
		return <div className="info-kv"><span className="info-k">Project Items</span><span className="info-v">{ids.length} items selected</span></div>;
	}
	const it = itemById(project, ids[0]);
	if (!it) return null;
	return (
		<div className="info-kv">
			<span className="info-k">Item</span><span className="info-v">{it.name}</span>
			<span className="info-k">Type</span><span className="info-v">{it.kind}</span>
			<span className="info-k">Size</span><span className="info-v">{it.width && it.height ? `${it.width} × ${it.height}` : '—'}</span>
			<span className="info-k">Frame Rate</span><span className="info-v">{it.fps ? `${it.fps} fps` : '—'}</span>
			<span className="info-k">Duration</span><span className="info-v info-tc">{it.duration ? tc(it.duration, fps) : '—'}</span>
			<span className="info-k">Audio</span><span className="info-v">{it.hasAudio ? 'Yes' : 'No'}</span>
		</div>
	);
};

// ------------------------------------------------------------------ 3. Markers Panel
/** Searchable, colour-filterable table of sequence markers with click-to-seek, inline editing, and Delete support. */
export const MarkersPanel: React.FC = () => {
	const seq = useSeq();
	const selectedMarker = useEd((s) => s.selectedMarker);
	const time = useEd((s) => s.time);
	const [query, setQuery] = useState('');
	const [colorFilter, setColorFilter] = useState<Set<Marker['color']>>(() => new Set());
	const [editing, setEditing] = useState<{ id: string; name: string; comment: string } | null>(null);

	const markers = seq?.markers ?? [];
	const fps = seq?.fps ?? 30;

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return markers.filter((m) => {
			if (colorFilter.size > 0 && !colorFilter.has(m.color)) return false;
			if (!q) return true;
			return m.name.toLowerCase().includes(q) || m.comment.toLowerCase().includes(q) || m.color.toLowerCase().includes(q);
		});
	}, [markers, query, colorFilter]);

	const toggleColor = (c: Marker['color']) => {
		setColorFilter((prev) => {
			const next = new Set(prev);
			if (next.has(c)) next.delete(c); else next.add(c);
			return next;
		});
	};

	const commitEdit = async () => {
		if (!editing) return;
		const { id, name, comment } = editing;
		setEditing(null);
		await useEd.getState().run([{ op: 'set_marker', id, name, comment }], 'Edit Marker');
	};

	const removeSelected = () => {
		if (!selectedMarker) return;
		const id = selectedMarker;
		useEd.setState({ selectedMarker: null });
		void useEd.getState().run([{ op: 'remove_marker', id }], 'Delete Marker');
	};

	const addAtPlayhead = async () => {
		const notes = await useEd.getState().run([{ op: 'add_marker', at: time }], 'Add Marker');
		if (notes[0]?.ok && notes[0].id) useEd.setState({ selectedMarker: notes[0].id });
	};

	const onPanelKey = (e: React.KeyboardEvent) => {
		const target = e.target as HTMLElement;
		if (target.tagName === 'INPUT') return;
		if ((e.key === 'Delete' || e.key === 'Backspace') && selectedMarker) {
			e.preventDefault();
			e.stopPropagation();
			removeSelected();
		}
	};

	return (
		<div className="mk-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'markers' })} onKeyDown={onPanelKey}>
			<div className="mk-top">
				<div className="mk-bar">
					<div className="mk-search">
						<Icon name="search" size={13} />
						<input type="text" placeholder="Filter markers…" value={query} onChange={(e) => setQuery(e.target.value)} />
					</div>
					<button className="mbtn" title="Add Marker at Playhead (M)" onClick={() => void addAtPlayhead()}><Icon name="plus" size={14} /></button>
					<button className="mbtn" title="Delete Selected Marker" disabled={!selectedMarker} onClick={removeSelected}><Icon name="trash" size={14} /></button>
				</div>
				<div className="mk-chips">
					<button className={`mk-chip-all${colorFilter.size === 0 ? ' on' : ''}`} onClick={() => setColorFilter(new Set())}>All</button>
					{MARKER_ORDER.map((c) => (
						<button key={c} title={`Filter ${c}`} className={`mk-chip${colorFilter.has(c) ? ' on' : ''}`}
							style={{ background: MARKER_COLORS[c] }} onClick={() => toggleColor(c)} />
					))}
				</div>
			</div>
			<div className="mk-body">
				{filtered.length === 0 ? (
					<div className="panel-empty">{markers.length === 0 ? 'No markers in this sequence. Press M to add one.' : 'No markers match the filter.'}</div>
				) : (
					<table className="mk-table">
						<thead>
							<tr><th>Color</th><th>Name</th><th>In</th><th>Out</th><th>Duration</th><th>Comment</th></tr>
						</thead>
						<tbody>
							{filtered.map((m) => {
								const isEd = editing?.id === m.id;
								const isSel = selectedMarker === m.id;
								return (
									<tr key={m.id} className={`mk-row${isSel ? ' sel' : ''}`}
										onBlur={(e) => { if (isEd && !e.currentTarget.contains(e.relatedTarget as Node | null)) void commitEdit(); }}
										onClick={() => { useEd.getState().seek(m.at); useEd.setState({ selectedMarker: m.id, selection: [] }); }}
										onDoubleClick={() => setEditing({ id: m.id, name: m.name, comment: m.comment })}
										onContextMenu={(e) => openMenu(e, [
											{ label: 'Go to Marker', run: () => { useEd.getState().seek(m.at); useEd.setState({ selectedMarker: m.id }); } },
											{ label: 'Marker Settings…', run: () => { useEd.setState({ selectedMarker: m.id, dialog: 'marker' }); } },
											{ label: 'Edit Inline', run: () => setEditing({ id: m.id, name: m.name, comment: m.comment }) },
											{ sep: true },
											{ label: 'Delete Marker', keys: 'Delete', run: () => void useEd.getState().run([{ op: 'remove_marker', id: m.id }], 'Delete Marker') },
											{ label: 'Clear All Markers', run: () => void useEd.getState().run([{ op: 'remove_marker', id: 'all' }], 'Clear All Markers') },
										])}>
										<td><span className="mk-dot" style={{ background: MARKER_COLORS[m.color] }} title={m.color} /></td>
										<td>
											{isEd ? (
												<input className="mk-edit" autoFocus value={editing.name}
													onClick={(e) => e.stopPropagation()}
													onChange={(e) => setEditing({ ...editing, name: e.target.value })}
													onKeyDown={(e) => { if (e.key === 'Enter') void commitEdit(); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
											) : (m.name || <span className="dim">Marker</span>)}
										</td>
										<td className="info-tc">{tc(m.at, fps)}</td>
										<td className="info-tc">{tc(m.at + m.duration, fps)}</td>
										<td className="info-tc">{tc(m.duration, fps)}</td>
										<td>
											{isEd ? (
												<input className="mk-edit" value={editing.comment}
													onClick={(e) => e.stopPropagation()}
													onChange={(e) => setEditing({ ...editing, comment: e.target.value })}
													onKeyDown={(e) => { if (e.key === 'Enter') void commitEdit(); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
											) : (m.comment || <span className="dim">—</span>)}
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				)}
			</div>
		</div>
	);
};
