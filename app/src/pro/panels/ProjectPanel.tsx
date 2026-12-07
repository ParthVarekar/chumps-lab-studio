/**
 * The Project panel: the project's items (media, sequences, synthetic clips) in bins, as a list with columns or as
 * thumbnails with hover scrub. Double-click opens an item in the Source Monitor (a sequence opens in the Timeline);
 * drag items onto the Timeline or the Program Monitor; drop files from the desktop to import.
 */
import React, { useMemo, useRef, useState } from 'react';
import { allTracks, type Item } from '@cls/engine/src/seq/schema';
import * as A from '../actions';
import { Icon } from '../icons';
import { LABELS, savePref, tc, useEd, useProject } from '../store';
import { openMenu, type MenuItem } from '../ui';
import { useStrip } from './Monitors';

const KIND_ICON: Record<string, string> = { video: 'video', audio: 'audio', image: 'image', sequence: 'sequence', color: 'rect', adjustment: 'fx', black: 'rect', transparent: 'rect' };
const KIND_LABEL: Record<string, string> = { video: 'violet', audio: 'forest', image: 'lavender', sequence: 'forest', color: 'tan', adjustment: 'violet', black: 'tan', transparent: 'tan' };
const thumbOf = (it: Item, base: string) => {
	if (!it.path) return null;
	const enc = (p: string) => base + p.split('/').map(encodeURIComponent).join('/');
	if (it.kind === 'image') return enc(it.path);
	if (it.kind === 'video') return enc(`media/_thumbs/${it.path.split('/').pop()}.jpg`);
	return null;
};
const fmtDur = (it: Item, fps: number) => (it.duration ? tc(it.duration, Math.round(it.fps ?? fps) || fps) : it.kind === 'sequence' ? '' : '—');

export const ProjectPanel: React.FC = () => {
	const project = useProject();
	const sel = useEd((s) => s.itemSelection);
	const assetBase = useEd((s) => s.assetBase);
	const uploads = useEd((s) => s.uploads);
	const offlineItems = useEd((s) => s.offlineItems);
	const offlineSet = useMemo(() => new Set(offlineItems), [offlineItems]);
	const set = useEd((s) => s.set);
	const [view, setView] = useState<'list' | 'icon'>(() => (localStorage.getItem('cls.ppview') as 'list' | 'icon') ?? 'list');
	const [size, setSize] = useState(120);
	const [q, setQ] = useState('');
	const [bin, setBin] = useState<string | null>(null); // icon view: the bin being shown
	const [openBins, setOpenBins] = useState<Set<string>>(new Set());
	const [sort, setSort] = useState<{ col: 'name' | 'kind' | 'duration' | 'fps'; dir: 1 | -1 }>({ col: 'name', dir: 1 });
	const [dropHot, setDropHot] = useState(false);
	const fileInput = useRef<HTMLInputElement>(null);
	const relinkInput = useRef<HTMLInputElement>(null);
	const relinkTarget = useRef<string | null>(null);
	const startRelink = (itemId: string) => { relinkTarget.current = itemId; relinkInput.current?.click(); };

	const used = useMemo(() => {
		const u = new Map<string, number>();
		for (const s of project?.sequences ?? []) for (const t of allTracks(s)) for (const c of t.clips) if (c.itemId) u.set(c.itemId, (u.get(c.itemId) ?? 0) + 1);
		return u;
	}, [project]);
	if (!project) return <div className="panel-empty">No project</div>;
	const fps = project.sequences[0]?.fps ?? 30;
	const ql = q.trim().toLowerCase();
	const sorter = (a: Item, b: Item) => {
		const k = sort.col;
		const va = k === 'name' ? a.name.toLowerCase() : k === 'kind' ? a.kind : k === 'duration' ? a.duration ?? 0 : a.fps ?? 0;
		const vb = k === 'name' ? b.name.toLowerCase() : k === 'kind' ? b.kind : k === 'duration' ? b.duration ?? 0 : b.fps ?? 0;
		return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
	};
	const itemsIn = (binId: string | null) => project.items.filter((i) => (ql ? i.name.toLowerCase().includes(ql) : i.binId === binId)).sort(sorter);
	const binsIn = (binId: string | null) => (ql ? [] : project.bins.filter((b) => b.parent === binId).sort((a, b) => a.name.localeCompare(b.name)));

	const selectItem = (id: string, e: React.MouseEvent) => {
		if (e.shiftKey || e.ctrlKey) set({ itemSelection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id] });
		else set({ itemSelection: [id] });
	};
	const open = (it: Item) => {
		if (it.kind === 'sequence' && it.sequenceId) void useEd.getState().run([{ op: 'activate_sequence', id: it.sequenceId }], `Open ${it.name}`);
		else useEd.getState().openSource(it.id);
	};
	const dragItem = (it: Item) => (e: React.DragEvent) => {
		const ids = sel.includes(it.id) ? sel : [it.id];
		e.dataTransfer.setData('application/x-cls-item', JSON.stringify({ itemId: it.id, ids }));
		e.dataTransfer.setData('application/x-cls-bin-move', JSON.stringify(ids));
		e.dataTransfer.effectAllowed = 'copyMove';
	};
	const dropOnBin = (binId: string | null) => (e: React.DragEvent) => {
		const raw = e.dataTransfer.getData('application/x-cls-bin-move');
		if (raw) { e.preventDefault(); e.stopPropagation(); const ids = JSON.parse(raw) as string[]; void useEd.getState().run(ids.map((id) => ({ op: 'set_item' as const, id, binId })), 'Move to bin'); }
	};
	const del = () => {
		const st = useEd.getState();
		if (!sel.length) return;
		const busy = sel.filter((id) => used.has(id));
		if (busy.length) { st.set({ status: `${busy.length} item${busy.length > 1 ? 's are' : ' is'} used in a sequence: remove the clips from the timeline first` }); return; }
		void st.run(sel.map((id) => ({ op: 'remove_item' as const, id })), 'Clear').then(() => set({ itemSelection: [] }));
	};
	const itemMenu = (it: Item): MenuItem[] => {
		const isFileMedia = it.kind === 'video' || it.kind === 'audio' || it.kind === 'image';
		const isOffline = offlineSet.has(it.id);
		return [
			...(isOffline && isFileMedia ? [{ label: 'Link Media… (Offline)', run: () => startRelink(it.id) }, { sep: true as const }] : []),
			{ label: it.kind === 'sequence' ? 'Open in Timeline' : 'Open in Source Monitor', run: () => open(it) },
			...(it.kind === 'video' || it.kind === 'image' ? [{ label: 'New Sequence From Clip', run: () => newSeqFrom(it) }] : []),
			...(isFileMedia && !isOffline ? [{ label: 'Link Media…', run: () => startRelink(it.id) }] : []),
			{ label: 'Rename…', run: () => { const n = prompt('Name', it.name); if (n) void useEd.getState().run([{ op: 'set_item', id: it.id, name: n }], 'Rename'); } },
			{ label: 'Label', sub: Object.keys(LABELS).map((l) => ({ label: l[0].toUpperCase() + l.slice(1), checked: it.label === l, run: () => void useEd.getState().run((sel.includes(it.id) ? sel : [it.id]).map((id) => ({ op: 'set_item' as const, id, label: l as never })), 'Label') })) },
			...(it.kind === 'color' ? [{ label: 'Change Color…', run: () => { const c = prompt('Colour (hex)', it.color ?? '#1E88E5'); if (c && /^#[0-9a-f]{6}$/i.test(c)) void useEd.getState().run([{ op: 'set_item', id: it.id, color: c }], 'Matte colour'); } }] : []),
			{ label: 'Insert into Sequence at Playhead', keys: ',', run: () => void A.editFromSource('insert', { itemId: it.id }) },
			{ label: 'Overwrite into Sequence at Playhead', keys: '.', run: () => void A.editFromSource('overwrite', { itemId: it.id }) },
			{ sep: true },
			{ label: `Used ${used.get(it.id) ?? 0} time${used.get(it.id) === 1 ? '' : 's'}`, disabled: true },
			{ label: 'Clear', keys: 'Backspace', run: del },
		];
	};
	const newSeqFrom = async (it: Item) => {
		const st = useEd.getState();
		const notes = await st.run([{ op: 'new_sequence', name: it.name.replace(/\.[^.]+$/, ''), width: it.width ?? undefined, height: it.height ?? undefined, fps: it.fps ? Math.round(it.fps) : undefined }], 'New Sequence From Clip');
		if (notes[0]?.ok) await st.run([{ op: 'place', itemId: it.id, at: 0, mode: 'overwrite' }], `Add ${it.name}`);
	};
	const newItemMenu: MenuItem[] = [
		{ label: 'Sequence…', run: () => set({ dialog: 'new-sequence' }) },
		{ label: 'Bin', run: () => set({ dialog: 'new-bin' }) },
		{ sep: true },
		{ label: 'Adjustment Layer', run: () => void A.newSyntheticItem('adjustment') },
		{ label: 'Color Matte…', run: () => { const c = prompt('Colour (hex)', '#1E88E5'); if (c) void A.newSyntheticItem('color', c); } },
		{ label: 'Black Video', run: () => void A.newSyntheticItem('black') },
		{ label: 'Transparent Video', run: () => void A.newSyntheticItem('transparent') },
	];

	// ---------------------------------------------------------------- views
	const listRows = (binId: string | null, depth: number): React.ReactNode[] => [
		...binsIn(binId).map((b) => {
			const isOpen = openBins.has(b.id);
			return (
				<React.Fragment key={b.id}>
					<tr className="pp-bin" onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-cls-bin-move')) e.preventDefault(); }} onDrop={dropOnBin(b.id)}
						onContextMenu={(e) => openMenu(e, [{ label: 'Rename…', run: () => { const n = prompt('Bin name', b.name); if (n) void useEd.getState().run([{ op: 'set_bin', id: b.id, name: n }], 'Rename bin'); } }, { label: 'Delete Bin (keeps its items)', run: () => void useEd.getState().run([{ op: 'remove_bin', id: b.id }], 'Delete bin') }])}>
						<td style={{ paddingLeft: 6 + depth * 14 }} onClick={() => { const s = new Set(openBins); if (isOpen) s.delete(b.id); else s.add(b.id); setOpenBins(s); }}>
							<span className="fx-twisty">{isOpen ? '▾' : '▸'}</span><span className="pp-label" style={{ background: LABELS.mango }} /><Icon name="folder" size={14} /> {b.name}
						</td><td colSpan={4} className="dim">{project.items.filter((i) => i.binId === b.id).length} items</td>
					</tr>
					{isOpen ? listRows(b.id, depth + 1) : null}
				</React.Fragment>
			);
		}),
		...itemsIn(binId).map((it) => {
			const off = offlineSet.has(it.id);
			return (
				<tr key={it.id} className={`pp-item${sel.includes(it.id) ? ' sel' : ''}${used.has(it.id) ? '' : ' unused'}${off ? ' offline' : ''}`} draggable onDragStart={dragItem(it)}
					title={off ? `Media file missing (${it.path}) — right-click › Link Media…` : it.path ?? it.name}
					onClick={(e) => selectItem(it.id, e)} onDoubleClick={() => (off ? startRelink(it.id) : open(it))} onContextMenu={(e) => { if (!sel.includes(it.id)) set({ itemSelection: [it.id] }); openMenu(e, itemMenu(it)); }}>
					<td style={{ paddingLeft: 20 + depth * 14 }}><span className="pp-label" style={{ background: off ? 'var(--red)' : LABELS[it.label ?? KIND_LABEL[it.kind]] }} /><Icon name={KIND_ICON[it.kind]} size={14} /> {it.name}{off ? <span className="pp-offline">Offline</span> : null}</td>
					<td>{it.fps ? `${Math.round(it.fps * 100) / 100} fps` : ''}</td>
					<td>{fmtDur(it, fps)}</td>
					<td>{off ? <span className="err">Missing file</span> : it.width && it.height ? `${it.width} × ${it.height}` : it.kind === 'audio' ? 'audio' : ''}</td>
					<td className="dim">{used.get(it.id) ?? ''}</td>
				</tr>
			);
		}),
	];
	const head = (col: typeof sort.col, label: string) => <th onClick={() => setSort({ col, dir: sort.col === col ? (sort.dir === 1 ? -1 : 1) : 1 })}>{label}{sort.col === col ? (sort.dir === 1 ? ' ▴' : ' ▾') : ''}</th>;

	return (
		<div className={`project-panel${dropHot ? ' drop-hot' : ''}`} tabIndex={0} onPointerDown={() => set({ focus: 'project' })}
			onKeyDown={(e) => {
				if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); del(); }
				if (e.key === 'Enter' && sel.length === 1) { const it = project.items.find((i) => i.id === sel[0]); if (it) open(it); }
				if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); e.stopPropagation(); set({ dialog: 'new-bin' }); }
				if (e.shiftKey && e.key === '|') { const v = view === 'list' ? 'icon' : 'list'; setView(v); savePref('ppview', v); }
			}}
			onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropHot(true); } }} onDragLeave={() => setDropHot(false)}
			onDrop={(e) => { setDropHot(false); if (e.dataTransfer.files?.length) { e.preventDefault(); void useEd.getState().importFiles(Array.from(e.dataTransfer.files), bin); } }}>
			<div className="pp-top">
				<span className="pp-name" title={project.name}>{project.name}</span>
				<div className="pp-search"><Icon name="search" size={13} /><input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
			</div>
			{offlineItems.length > 0 ? (
				<div className="pp-offline-bar">
					<span>{offlineItems.length} offline media item{offlineItems.length > 1 ? 's' : ''}</span>
					<button className="btn" onClick={() => startRelink(offlineItems[0])}>Link Media…</button>
				</div>
			) : null}
			{view === 'icon' && bin ? <div className="pp-crumb"><button className="mbtn" onClick={() => setBin(project.bins.find((b) => b.id === bin)?.parent ?? null)}><Icon name="chevLeft" size={13} /></button> {project.bins.find((b) => b.id === bin)?.name}</div> : null}
			<div className="pp-body" onClick={(e) => { if (e.target === e.currentTarget) set({ itemSelection: [] }); }}>
				{project.items.length === 0 && !project.bins.length ? (
					<div className="pp-empty" onClick={() => fileInput.current?.click()}>Import media to start<br /><span className="dim">Drop files here, or double-click / Ctrl+I</span></div>
				) : view === 'list' ? (
					<table className="pp-table">
						<thead><tr>{head('name', 'Name')}{head('fps', 'Frame Rate')}{head('duration', 'Media Duration')}<th>Video Info</th><th>Usage</th></tr></thead>
						<tbody onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-cls-bin-move')) e.preventDefault(); }} onDrop={dropOnBin(null)}>{listRows(null, 0)}</tbody>
					</table>
				) : (
					<div className="pp-grid">
						{binsIn(bin).map((b) => (
							<div key={b.id} className="pp-card bin" style={{ width: size }} onDoubleClick={() => setBin(b.id)} onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-cls-bin-move')) e.preventDefault(); }} onDrop={dropOnBin(b.id)}>
								<div className="pp-thumb folder" style={{ height: size * 0.5625 }}><Icon name="folder" size={36} /></div>
								<div className="pp-card-name">{b.name}</div>
							</div>
						))}
						{itemsIn(bin).map((it) => <ItemCard key={it.id} it={it} size={size} sel={sel.includes(it.id)} offline={offlineSet.has(it.id)} thumb={thumbOf(it, assetBase)} fps={fps} onClick={(e) => selectItem(it.id, e)} onOpen={() => (offlineSet.has(it.id) ? startRelink(it.id) : open(it))} onDrag={dragItem(it)} onMenu={(e) => { if (!sel.includes(it.id)) set({ itemSelection: [it.id] }); openMenu(e, itemMenu(it)); }} />)}
					</div>
				)}
				{uploads.length ? <div className="pp-uploads">{uploads.map((u) => <div key={u.id} className={u.error ? 'err' : ''}>{u.name} {u.error ? `— ${u.error}` : `${u.pct}%`}<div className="bar" style={{ width: `${u.pct}%` }} /></div>)}</div> : null}
			</div>
			<div className="pp-bottom">
				<button className={`mbtn${view === 'list' ? ' on' : ''}`} title="List View (Ctrl+Page Up)" onClick={() => { setView('list'); savePref('ppview', 'list'); }}><Icon name="list" size={14} /></button>
				<button className={`mbtn${view === 'icon' ? ' on' : ''}`} title="Icon View (Ctrl+Page Down)" onClick={() => { setView('icon'); savePref('ppview', 'icon'); }}><Icon name="grid" size={14} /></button>
				{view === 'icon' ? <input type="range" min={70} max={260} value={size} onChange={(e) => setSize(Number(e.target.value))} title="Zoom" className="pp-zoom" /> : <span className="grow" />}
				<span className="grow" />
				<button className="mbtn" title="Import (Ctrl+I)" onClick={() => fileInput.current?.click()}><Icon name="export" size={14} /></button>
				<button className="mbtn" title="New Bin (Ctrl+B)" onClick={() => set({ dialog: 'new-bin' })}><Icon name="folder" size={14} /></button>
				<button className="mbtn" title="New Item" onClick={(e) => openMenu(e, newItemMenu)}><Icon name="newItem" size={14} /></button>
				<button className="mbtn" title="Clear (Backspace)" onClick={del} disabled={!sel.length}><Icon name="trash" size={14} /></button>
				<input ref={fileInput} type="file" multiple accept="video/*,audio/*,image/*" style={{ display: 'none' }} onChange={(e) => { if (e.target.files?.length) void useEd.getState().importFiles(Array.from(e.target.files), bin); e.target.value = ''; }} />
				<input ref={relinkInput} type="file" accept="video/*,audio/*,image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; const id = relinkTarget.current; relinkTarget.current = null; e.target.value = ''; if (f && id) void useEd.getState().relinkItem(id, f); }} />
			</div>
		</div>
	);
};

/** A thumbnail card. Hovering over a video scrubs through it (Premiere's hover scrub). */
const ItemCard: React.FC<{ it: Item; size: number; sel: boolean; offline?: boolean; thumb: string | null; fps: number; onClick: (e: React.MouseEvent) => void; onOpen: () => void; onDrag: (e: React.DragEvent) => void; onMenu: (e: React.MouseEvent) => void }> = ({ it, size, sel, offline, thumb, fps, onClick, onOpen, onDrag, onMenu }) => {
	const dir = useEd((s) => s.dir);
	const assetBase = useEd((s) => s.assetBase);
	const [hover, setHover] = useState<number | null>(null);
	const strip = useStrip(dir, hover !== null && !offline && it.kind === 'video' ? it.path : undefined);
	const h = size * 0.5625;
	let bg: React.CSSProperties = thumb && !offline ? { backgroundImage: `url("${thumb}")` } : {};
	if (hover !== null && strip?.url && !offline) {
		const n = strip.n;
		const k = Math.min(n - 1, Math.floor(hover * n));
		bg = { backgroundImage: `url("${assetBase}${strip.url.split('/').map(encodeURIComponent).join('/')}")`, backgroundSize: `${n * 100}% 100%`, backgroundPosition: `${(k / Math.max(1, n - 1)) * 100}% 0` };
	}
	if (it.kind === 'color') bg = { background: it.color };
	if (offline) bg = { background: '#3a1414' };
	return (
		<div className={`pp-card${sel ? ' sel' : ''}${offline ? ' offline' : ''}`} style={{ width: size }} draggable onDragStart={onDrag} onClick={onClick} onDoubleClick={onOpen} onContextMenu={onMenu}>
			<div className={`pp-thumb ${it.kind}`} style={{ height: h, ...bg }}
				onPointerMove={(e) => { if (it.kind !== 'video' || offline) return; const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setHover(Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))); }}
				onPointerLeave={() => setHover(null)}>
				{offline ? <span className="pp-offline">Media Offline</span> : !thumb && it.kind !== 'color' ? <Icon name={KIND_ICON[it.kind]} size={30} /> : null}
				{it.duration ? <span className="pp-dur">{tc(it.duration, Math.round(it.fps ?? fps) || fps)}</span> : null}
				{hover !== null && it.duration ? <div className="pp-scrub" style={{ left: `${hover * 100}%` }} /> : null}
			</div>
			<div className="pp-card-name"><span className="pp-label" style={{ background: offline ? 'var(--red)' : LABELS[it.label ?? KIND_LABEL[it.kind]] }} />{it.name}</div>
		</div>
	);
};
