/** History (go back to any moment), Info (what is selected and what lies at the playhead) and Markers. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Marker, Track } from '@cls/engine/src/seq/schema';
import * as A from '../actions';
import { Icon } from '../icons';
import { clipColor, clipName, itemColor, KINDS, clipKind, MARKER_COLORS, MARKER_NAMES } from '../kinds';
import { findClip, itemById, tc, useEd, useProject, useSavedSeq, useSeq } from '../store';
import { ask, confirmBox, openMenu } from '../ui';

// ------------------------------------------------------------------ history
export const HistoryPanel: React.FC = () => {
	const entries = useEd((s) => s.historyAll), at = useEd((s) => s.historyIndex), busy = useRef(false), wish = useRef<number | null>(null), list = useRef<HTMLDivElement>(null);
	/** Steps there one by one; a click on another line meanwhile changes where it ends. */
	const go = async (to: number) => {
		wish.current = to;
		if (busy.current) return;
		busy.current = true;
		try { for (let last = NaN; ;) { const now = useEd.getState().historyIndex, goal = wish.current ?? now; if (now === goal || now === last) break; last = now; await (goal < now ? useEd.getState().undo() : useEd.getState().redo()); } } finally { busy.current = false; }
	};
	useEffect(() => { list.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' }); }, [at, entries.length]);
	return (
		<div className="hist-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'history' })} onKeyDown={(e) => { const by = /^Arrow(Left|Up)$/.test(e.key) ? -1 : /^Arrow(Right|Down)$/.test(e.key) ? 1 : 0, to = at + by; if (!by) return; e.preventDefault(); e.stopPropagation(); if (to >= -1 && to < entries.length) void go(to); }}>
			<div className="hist-list" ref={list}>
				<div className={`hist-row${at === -1 ? ' current' : ''}`} onClick={() => void go(-1)}><span className="hist-icon"><Icon name="folder" size={12} /></span><span className="hist-note">As you opened it</span></div>
				{entries.map((e, i) => <div key={`${e.rev}-${i}`} className={`hist-row${i === at ? ' current' : ''}${i > at ? ' undone' : ''}`} onClick={() => void go(i)}><span className={`hist-icon${e.by === 'ai' ? ' ai' : ''}`} title={e.by === 'ai' ? 'By the assistant' : undefined}>{e.by === 'ai' ? <Icon name="ask" size={12} /> : null}</span><span className="hist-note">{e.note}</span><span className="hist-rev" title="When">{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>)}
				{entries.length ? null : <div className="panel-empty">Every change you make is listed here. A click takes you back to it.</div>}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ info
const Rows: React.FC<{ rows: [string, React.ReactNode, boolean?][] }> = ({ rows }) => <div className="info-kv">{rows.map(([k, v, time]) => <React.Fragment key={k}><span className="info-k">{k}</span><span className={`info-v${time ? ' info-tc' : ''}`}>{v}</span></React.Fragment>)}</div>;
export const InfoPanel: React.FC = () => {
	const project = useProject(), seq = useSeq(), time = useEd((s) => (s.playing ? Math.floor(s.time * 4) / 4 : s.time)), selection = useEd((s) => s.selection), files = useEd((s) => s.itemSelection), marked = useEd((s) => s.selectedMarker);
	if (!project || !seq) return <div className="panel-empty">Open a project to see the details of what you select.</div>;
	const fps = seq.fps, span = (a: number, b: number) => `${tc(a, fps)} – ${tc(b, fps)}`, chip = (color: string, text: React.ReactNode) => <><span className="info-swatch" style={{ background: color }} />{text}</>, clips = selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x), marker = seq.markers.find((m) => m.id === marked), file = files.length === 1 ? itemById(project, files[0]) : undefined;
	let title = seq.name, rows: [string, React.ReactNode, boolean?][];
	if (marker) { title = marker.name || 'Marker'; rows = [['Color', chip(MARKER_COLORS[marker.color], MARKER_NAMES[marker.color])], ['At', tc(marker.at, fps), true], ...(marker.duration ? [['Until', tc(marker.at + marker.duration, fps), true] as [string, string, boolean]] : []), ...(marker.comment ? [['Note', marker.comment] as [string, string]] : [])]; }
	else if (clips.length === 1) {
		const { track, clip: c } = clips[0], it = itemById(project, c.itemId);
		title = clipName(c, it);
		rows = [['Kind', chip(clipColor(c, project, track.kind), KINDS[clipKind(c, it, track.kind)].name)], ['On', track.name], ['From, to', span(c.start, c.start + c.duration), true], ['Lasts', tc(c.duration, fps), true], ...(it?.path ? [['In the file', span(c.srcIn, c.srcIn + c.duration * c.speed), true], ['Speed', `${Math.round(c.speed * 1000) / 10} %${c.reverse ? ', backwards' : ''}`]] as [string, string, boolean?][] : []), ...(it?.width && it.height ? [['Picture', `${it.width} × ${it.height}${it.fps ? `, ${Math.round(it.fps * 100) / 100} a second` : ''}`]] as [string, string][] : [])];
	} else if (clips.length > 1) { const a = Math.min(...clips.map((c) => c.clip.start)), b = Math.max(...clips.map((c) => c.clip.start + c.clip.duration)); title = `${clips.length} clips`; rows = [['From, to', span(a, b), true], ['Together', tc(b - a, fps), true]]; }
	else if (file) { title = file.name; rows = [['Kind', chip(itemColor(file), { video: 'Recording', audio: 'Sound', image: 'Picture', sequence: 'Sequence', color: 'Color', adjustment: 'Layer', black: 'Black', transparent: 'Transparent' }[file.kind])], ...(file.width && file.height ? [['Picture', `${file.width} × ${file.height}`]] as [string, string][] : []), ...(file.fps ? [['Speed', `${Math.round(file.fps * 100) / 100} pictures a second`]] as [string, string][] : []), ...(file.duration ? [['Lasts', tc(file.duration, fps), true]] as [string, string, boolean][] : []), ...(file.kind === 'video' ? [['Sound', file.hasAudio ? 'Yes' : 'None']] as [string, string][] : [])]; }
	else if (files.length > 1) { title = `${files.length} files`; rows = []; }
	else rows = [['Picture', `${seq.width} × ${seq.height}, ${fps} a second`], ['Sound', `${seq.sampleRate / 1000} kHz`], ['Tracks', `${seq.videoTracks.length} for pictures, ${seq.audioTracks.length} for sound`]];
	return (
		<div className="info-panel" onPointerDown={() => useEd.setState({ focus: 'info' })}>
			<div className="info-sec"><div className="info-sec-title">{title}</div><Rows rows={rows} /></div>
			<div className="info-sec">
				<div className="info-sec-title">At the playhead<span className="info-tc">{tc(time, fps)}</span></div>
				<div className="info-tracks">{[...[...seq.videoTracks].reverse(), null, ...seq.audioTracks].map((t) => { if (!t) return <div key="sep" className="info-tsep" />; const c = t.clips.find((k) => time >= k.start - 1e-4 && time < k.start + k.duration - 1e-4); return <div key={t.id} className={`info-trow${c ? ' hit' : ''}${c && selection.includes(c.id) ? ' sel' : ''}`} onClick={() => c && useEd.getState().select([c.id])}><span className="info-tbadge">{t.name}</span>{c ? <span className="info-swatch" style={{ background: clipColor(c, project, t.kind) }} /> : null}<span className="info-tname">{c ? clipName(c, itemById(project, c.itemId)) : ''}</span></div>; })}</div>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ markers
const COLORS = Object.keys(MARKER_COLORS) as Marker['color'][];
export const MarkersPanel: React.FC = () => {
	const seq = useSavedSeq(), marked = useEd((s) => s.selectedMarker), [q, setQ] = useState(''), [only, setOnly] = useState<Set<string>>(new Set()), { run } = useEd.getState(), markers = seq?.markers ?? [], fps = seq?.fps ?? 30, used = useMemo(() => COLORS.filter((c) => markers.some((m) => m.color === c)), [markers]);
	const shown = useMemo(() => { const t = q.trim().toLowerCase(); return markers.filter((m) => (!only.size || only.has(m.color)) && (!t || `${m.name} ${m.comment}`.toLowerCase().includes(t))).sort((a, b) => a.at - b.at); }, [markers, q, only]);
	const open = (m: Marker) => { useEd.getState().seek(m.at); useEd.setState({ selectedMarker: m.id, selection: [], edits: [] }); }, remove = (id: string) => { useEd.setState({ selectedMarker: null }); void run([{ op: 'remove_marker', id }], 'Remove a marker'); };
	const rename = async (m: Marker) => { const name = await ask('Name of the marker', m.name, { ok: 'Rename', empty: true }); if (name !== null && name !== m.name) void run([{ op: 'set_marker', id: m.id, name }], 'Rename a marker'); };
	const clear = async () => { if (await confirmBox('Remove all markers?', `${markers.length} markers of this sequence go. Undo brings them back.`, 'Remove them')) void run([{ op: 'remove_marker', id: 'all' }], 'Remove all markers'); };
	return (
		<div className="mk-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'markers' })} onKeyDown={(e) => {
			if ((e.target as HTMLElement).tagName === 'INPUT') return;
			const i = shown.findIndex((m) => m.id === marked), m = shown[i];
			if ((e.key === 'Delete' || e.key === 'Backspace') && m) remove(m.id); else if (e.key === 'F2' && m) void rename(m); else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) open(shown[Math.min(shown.length - 1, Math.max(0, i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1)))]); else return;
			e.preventDefault(); e.stopPropagation();
		}}>
			<div className="mk-top">
				<div className="mk-bar"><div className="mk-search"><Icon name="search" size={13} /><input type="search" placeholder="Find a marker" aria-label="Find a marker" value={q} onChange={(e) => setQ(e.target.value)} /></div><button type="button" className="mbtn" title="Add one at the playhead (M)" onClick={() => void A.addMarker()}><Icon name="plus" size={14} /></button><button type="button" className="mbtn" title="Remove the selected one (Delete)" disabled={!marked} onClick={() => marked && remove(marked)}><Icon name="trash" size={14} /></button></div>
				{used.length > 1 ? <div className="mk-chips"><button type="button" className={`mk-chip-all${only.size ? '' : ' on'}`} onClick={() => setOnly(new Set())}>All</button>{used.map((c) => <button key={c} type="button" title={`Only ${MARKER_NAMES[c].toLowerCase()} ones`} aria-pressed={only.has(c)} className={`mk-chip${only.has(c) ? ' on' : ''}`} style={{ background: MARKER_COLORS[c] }} onClick={() => setOnly((s) => { const n = new Set(s); if (!n.delete(c)) n.add(c); return n; })} />)}</div> : null}
			</div>
			<div className="mk-body">
				{shown.length ? (
					<table className="mk-table"><thead><tr><th>At</th><th>Name</th><th>Note</th></tr></thead><tbody>{shown.map((m) => (
						<tr key={m.id} className={`mk-row${marked === m.id ? ' sel' : ''}`} onClick={() => open(m)} onDoubleClick={() => { open(m); useEd.setState({ dialog: 'marker' }); }} onContextMenu={(e) => openMenu(e, [{ label: 'Rename…', keys: 'F2', run: () => void rename(m) }, { label: 'Settings…', run: () => useEd.setState({ selectedMarker: m.id, dialog: 'marker' }) }, { label: 'Color', sub: COLORS.map((c) => ({ label: MARKER_NAMES[c], color: MARKER_COLORS[c], checked: m.color === c, run: () => void run([{ op: 'set_marker', id: m.id, color: c }], 'Color of a marker') })) }, { sep: true }, { label: 'Remove', keys: 'Delete', run: () => remove(m.id) }, { label: 'Remove All…', run: () => void clear() }])}>
							<td className="info-tc"><span className="mk-dot" style={{ background: MARKER_COLORS[m.color], marginRight: 8 }} />{tc(m.at, fps)}</td><td>{m.name || <span className="dim">Marker</span>}</td><td className="dim">{m.comment}</td>
						</tr>
					))}</tbody></table>
				) : <div className="panel-empty">{markers.length ? 'No marker looks like that.' : 'Press M to mark a moment. Music made here changes where your markers are.'}</div>}
			</div>
		</div>
	);
};
