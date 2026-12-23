/**
 * The Project panel: everything the project has (recordings, sounds, pictures, sequences, layers) in folders, as a list
 * or as pictures. Double-click opens something, dragging puts it on the timeline, files from the desktop are dropped in.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { allTracks, type Item } from '@cls/engine/src/seq/schema';
import * as A from '../actions';
import { Icon, Twisty, type IconName } from '../icons';
import { itemColor, LABELS, LABEL_NAMES } from '../kinds';
import { reveal } from '../reveal';
import { arrival, savePref, tc, useEd, useSaved } from '../store';
import { ask, openMenu, openMenuUnder, Strip, type MenuItem } from '../ui';
import { pictureAt, useStrip } from './media';

const KIND_ICON: Record<string, IconName> = { video: 'video', audio: 'audio', image: 'image', sequence: 'sequence', color: 'rect', adjustment: 'adjust', black: 'rect', transparent: 'rect' };
const thumbOf = (it: Item, base: string) => { const enc = (p: string) => base + p.split('/').map(encodeURIComponent).join('/'); return !it.path ? null : it.kind === 'image' ? enc(it.path) : it.kind === 'video' ? enc(`media/_thumbs/${it.path.split('/').pop()}.jpg`) : null; };
/** "4:07" for people; the frame count is in the monitor. */
const long = (s: number) => { const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`; };
const picture = (it: Item) => (it.width && it.height ? `${it.width} × ${it.height}` : '');
const inWords = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
type Sort = { col: 'name' | 'duration' | 'size' | 'fps' | 'used'; dir: 1 | -1 };

export const ProjectPanel: React.FC = () => {
	const project = useSaved(), sel = useEd((s) => s.itemSelection), base = useEd((s) => s.assetBase), dir = useEd((s) => s.dir), uploads = useEd((s) => s.uploads), offline = useEd((s) => s.offlineItems), set = useEd.setState, S = useEd.getState;
	const [view, setViewState] = useState<'list' | 'icon'>(() => (localStorage.getItem('cls.ppview')?.includes('icon') ? 'icon' : 'list')), [size, setSize] = useState(132), [q, setQ] = useState(''), [bin, setBin] = useState<string | null>(null), [open, setOpen] = useState<Set<string>>(new Set()), [sort, setSort] = useState<Sort>({ col: 'name', dir: 1 }), [hot, setHot] = useState(false);
	const files = useRef<HTMLInputElement>(null), found = useRef<HTMLInputElement>(null), body = useRef<HTMLDivElement>(null), lost = useRef<string | null>(null), last = useRef<string | null>(null), gone = useMemo(() => new Set(offline), [offline]);
	const used = useMemo(() => { const u = new Map<string, number>(); for (const s of project?.sequences ?? []) for (const t of allTracks(s)) for (const c of t.clips) if (c.itemId) u.set(c.itemId, (u.get(c.itemId) ?? 0) + 1); return u; }, [project]);
	// Chosen from somewhere else ("Show in the Project Panel"): its folder opens and it scrolls into view.
	useEffect(() => {
		const it = sel.length === 1 ? project?.items.find((i) => i.id === sel[0]) : undefined;
		if (!it || last.current === it.id) return;
		if (it.binId) { const path: string[] = []; for (let b = project!.bins.find((x) => x.id === it.binId); b; b = project!.bins.find((x) => x.id === b!.parent)) path.push(b.id); if (path.some((id) => !open.has(id))) setOpen(new Set([...open, ...path])); if (view === 'icon') setBin(it.binId); }
		requestAnimationFrame(() => body.current?.querySelector(`[data-item="${CSS.escape(it.id)}"]`)?.scrollIntoView({ block: 'nearest' }));
	}, [sel]);
	const sorted = useMemo(() => {
		const by: Record<Sort['col'], (i: Item) => number> = { name: () => 0, duration: (i) => i.duration ?? 0, size: (i) => (i.width ?? 0) * (i.height ?? 0), fps: (i) => i.fps ?? 0, used: (i) => used.get(i.id) ?? 0 };
		return [...(project?.items ?? [])].sort((a, b) => (by[sort.col](a) - by[sort.col](b) || inWords.compare(a.name, b.name)) * sort.dir);
	}, [project?.items, sort, sort.col === 'used' ? used : null]);
	if (!project) return <div className="panel-empty">Open a project to see its files.</div>;

	const setView = (v: 'list' | 'icon') => { setViewState(v); savePref('ppview', v); }, fps = project.sequences[0]?.fps ?? 30, ql = q.trim().toLowerCase();
	const itemsIn = (binId: string | null) => (ql ? sorted.filter((i) => i.name.toLowerCase().includes(ql)) : sorted.filter((i) => (i.binId ?? null) === binId)), binsIn = (binId: string | null) => (ql ? [] : project.bins.filter((b) => (b.parent ?? null) === binId).sort((a, b) => inWords.compare(a.name, b.name)));
	/** What can be seen, from top to bottom: for Shift and the arrow keys. */
	const walk = (binId: string | null): string[] => [...binsIn(binId).flatMap((b) => (open.has(b.id) ? walk(b.id) : [])), ...itemsIn(binId).map((i) => i.id)], order = view === 'list' ? walk(null) : itemsIn(bin).map((i) => i.id);
	const choose = (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
		if (e.shiftKey && last.current && order.includes(last.current)) { const [a, b] = [order.indexOf(last.current), order.indexOf(id)].sort((x, y) => x - y); set({ itemSelection: order.slice(a, b + 1) }); return; }
		last.current = id;
		set({ itemSelection: e.ctrlKey || e.metaKey ? (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]) : [id] });
	};
	const relink = (id: string) => { lost.current = id; found.current?.click(); };
	const openItem = (it: Item) => { if (gone.has(it.id)) relink(it.id); else if (it.kind === 'sequence' && it.sequenceId) void S().run([{ op: 'activate_sequence', id: it.sequenceId }], `Open ${it.name}`); else { S().openSource(it.id); S().show('source'); } };
	const drag = (it: Item) => (e: React.DragEvent) => { const ids = sel.includes(it.id) ? sel : [it.id]; e.dataTransfer.setData('application/x-cls-item', JSON.stringify({ itemId: it.id, ids })); e.dataTransfer.setData('application/x-cls-bin-move', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copyMove'; };
	const intoBin = (binId: string | null) => ({
		onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('application/x-cls-bin-move')) { e.preventDefault(); e.stopPropagation(); } },
		onDrop: (e: React.DragEvent) => { const raw = e.dataTransfer.getData('application/x-cls-bin-move'); if (!raw) return; e.preventDefault(); e.stopPropagation(); const ids = (JSON.parse(raw) as string[]).filter((id) => (project.items.find((i) => i.id === id)?.binId ?? null) !== binId); if (ids.length) void S().run(ids.map((id) => ({ op: 'set_item' as const, id, binId })), 'Move into a folder'); },
	});
	const remove = () => {
		if (!sel.length) return;
		const busy = sel.filter((id) => used.has(id));
		if (busy.length) { set({ status: `${busy.length > 1 ? `${busy.length} of these are` : `“${project.items.find((i) => i.id === busy[0])?.name}” is`} on a timeline. Delete the clips there first.` }); return; }
		void S().run(sel.map((id) => ({ op: 'remove_item' as const, id })), sel.length > 1 ? `Remove ${sel.length} files` : 'Remove a file').then(() => set({ itemSelection: [] }));
	};
	const rename = async (it: Item) => { const name = await ask('Rename', it.name, { ok: 'Rename' }); if (name && name !== it.name) void S().run([{ op: 'set_item', id: it.id, name }], 'Rename'); };
	const renameBin = async (id: string, was: string) => { const name = await ask('Rename the folder', was, { ok: 'Rename' }); if (name && name !== was) void S().run([{ op: 'set_bin', id, name }], 'Rename a folder'); };
	const recolor = async (it: Item) => { const color = await ask('Color of the matte', it.color ?? '#1E88E5', { ok: 'Use it', kind: 'color' }); if (color && /^#[0-9a-f]{6}$/i.test(color)) void S().run([{ op: 'set_item', id: it.id, color }], 'Color of a matte'); };
	const matte = async () => { const color = await ask('Color matte', '#1E88E5', { ok: 'Make it', kind: 'color' }); if (color && /^#[0-9a-f]{6}$/i.test(color)) void A.newSyntheticItem('color', color); };
	const sequenceFrom = async (it: Item) => { const notes = await S().run([{ op: 'new_sequence', name: it.name.replace(/\.[^.]+$/, ''), width: it.width ?? undefined, height: it.height ?? undefined, fps: it.fps ? Math.round(it.fps) : undefined }], 'New sequence'); if (notes[0]?.ok) await S().run([{ op: 'place', itemId: it.id, at: 0, mode: 'overwrite', ...(it.duration ? {} : { duration: 5 }) }], `Add ${it.name}`); };
	const menu = (it: Item): MenuItem[] => {
		const file = !!it.path, off = gone.has(it.id), many = sel.includes(it.id) ? sel : [it.id];
		return [
			...(off ? [{ label: 'Find the Missing File…', run: () => relink(it.id) }, { sep: true }] : []),
			{ label: it.kind === 'sequence' ? 'Open on the Timeline' : 'Open in the Source Monitor', disabled: off, run: () => openItem(it) },
			{ label: 'Insert at the Playhead', keys: ',', run: () => void A.editFromSource('insert', { itemId: it.id }) }, { label: 'Put Over the Playhead', keys: '.', run: () => void A.editFromSource('overwrite', { itemId: it.id }) },
			...(it.kind === 'video' || it.kind === 'image' ? [{ label: 'New Sequence From It', run: () => void sequenceFrom(it) }] : []),
			{ sep: true },
			{ label: 'Rename…', keys: 'F2', run: () => void rename(it) },
			{ label: 'Color', sub: [{ label: 'By What It Is', checked: !it.label, run: () => void S().run(many.map((id) => ({ op: 'set_item' as const, id, label: null as never })), 'Color') }, { sep: true }, ...Object.keys(LABELS).map((l) => ({ label: LABEL_NAMES[l], color: LABELS[l], checked: it.label === l, run: () => void S().run(many.map((id) => ({ op: 'set_item' as const, id, label: l as never })), 'Color') }))] },
			...(it.kind === 'color' ? [{ label: 'Change the Matte…', run: () => void recolor(it) }] : []),
			...(file && !off ? [{ label: 'Replace the File…', run: () => relink(it.id) }, { label: 'Show in Its Folder', run: () => void reveal(`${dir}/${it.path}`) }] : []),
			{ sep: true },
			{ label: 'Remove From the Project', keys: 'Delete', run: remove },
		];
	};
	const newMenu: MenuItem[] = [
		{ label: 'Sequence…', run: () => set({ dialog: 'new-sequence' }) }, { label: 'Folder…', keys: 'Ctrl+B', run: () => set({ dialog: 'new-bin' }) }, { sep: true },
		{ label: 'Adjustment Layer', run: () => void A.newSyntheticItem('adjustment') }, { label: 'Color Matte…', run: () => void matte() }, { label: 'Black', run: () => void A.newSyntheticItem('black') }, { label: 'Transparent', run: () => void A.newSyntheticItem('transparent') },
	];
	const onMenu = (it: Item) => (e: React.MouseEvent) => { if (!sel.includes(it.id)) { last.current = it.id; set({ itemSelection: [it.id] }); } openMenu(e, menu(it)); };

	// ---------------------------------------------------------------- the two views
	const rows = (binId: string | null, depth: number): React.ReactNode[] => [
		...binsIn(binId).map((b) => { const isOpen = open.has(b.id), n = project.items.filter((i) => i.binId === b.id).length; return (
			<React.Fragment key={b.id}>
				<tr className="pp-bin" {...intoBin(b.id)} onClick={() => { const s = new Set(open); if (isOpen) s.delete(b.id); else s.add(b.id); setOpen(s); }} onContextMenu={(e) => openMenu(e, [{ label: 'Rename…', run: () => void renameBin(b.id, b.name) }, { label: 'Remove the Folder, Keep What Is in It', run: () => void S().run([{ op: 'remove_bin', id: b.id }], 'Remove a folder') }])}>
					<td style={{ paddingLeft: 8 + depth * 14 }}><div className="pp-cell"><Twisty open={isOpen} /><Icon name="folder" size={14} /><span>{b.name}</span></div></td><td className="wide" /><td className="wide" /><td /><td>{n || ''}</td>
				</tr>
				{isOpen ? rows(b.id, depth + 1) : null}
			</React.Fragment>
		); }),
		...itemsIn(binId).map((it) => { const off = gone.has(it.id), thumb = off ? null : thumbOf(it, base); return (
			<tr key={it.id} data-item={it.id} className={`pp-item${sel.includes(it.id) ? ' sel' : ''}${used.has(it.id) ? '' : ' unused'}${off ? ' offline' : ''}`} draggable onDragStart={drag(it)} title={off ? `The file is missing: ${it.path}` : it.name} onClick={(e) => choose(it.id, e)} onDoubleClick={() => openItem(it)} onContextMenu={onMenu(it)}>
				<td style={{ paddingLeft: 8 + depth * 14 }}><div className="pp-cell"><span className="pp-mini" style={{ ['--k' as string]: itemColor(it), ...(it.kind === 'color' ? { background: it.color } : thumb ? { backgroundImage: `url("${thumb}")` } : {}) }}>{thumb || it.kind === 'color' ? null : <Icon name={KIND_ICON[it.kind]} size={12} />}</span><span>{it.name}</span></div></td>
				<td className="wide">{picture(it)}</td><td className="wide">{it.fps ? Math.round(it.fps * 100) / 100 : ''}</td><td>{off ? <span className="pp-offline">Missing</span> : it.duration ? long(it.duration) : ''}</td><td>{used.get(it.id) ?? ''}</td>
			</tr>
		); }),
	];
	const head = (col: Sort['col'], label: string, title: string, cls?: string) => <th className={cls} title={title} aria-sort={sort.col === col ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} onClick={() => setSort({ col, dir: sort.col === col ? (sort.dir === 1 ? -1 : 1) : col === 'name' ? 1 : -1 })}>{label}{sort.col === col ? <Icon name={sort.dir === 1 ? 'chevUp' : 'chevDown'} size={10} /> : null}</th>;
	const nothing = !project.items.length && !project.bins.length, here = bin ? project.bins.find((b) => b.id === bin) : null;
	const onKey = (e: React.KeyboardEvent) => {
		if ((e.target as HTMLElement).tagName === 'INPUT') return;
		const it = sel.length === 1 ? project.items.find((i) => i.id === sel[0]) : undefined, at = it ? order.indexOf(it.id) : -1, ctrl = e.ctrlKey || e.metaKey;
		if (e.key === 'Delete' || e.key === 'Backspace') remove();
		else if (e.key === 'Enter' && it) openItem(it);
		else if (e.key === 'F2' && it) void rename(it);
		else if (ctrl && e.key.toLowerCase() === 'b') set({ dialog: 'new-bin' });
		else if (ctrl && e.key.toLowerCase() === 'a') set({ itemSelection: order });
		else if (ctrl && (e.key === 'PageUp' || e.key === 'PageDown')) setView(e.key === 'PageUp' ? 'list' : 'icon');
		else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && order.length) { const next = order[Math.min(order.length - 1, Math.max(0, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))]; last.current = next; set({ itemSelection: [next] }); body.current?.querySelector(`[data-item="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' }); }
		else return;
		e.preventDefault(); e.stopPropagation();
	};
	return (
		<div className={`project-panel${hot ? ' drop-hot' : ''}`} tabIndex={0} onPointerDown={() => set({ focus: 'project' })} onKeyDown={onKey}
			onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); if (!hot) setHot(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHot(false); }}
			onDrop={(e) => { setHot(false); if (e.dataTransfer.files?.length) { e.preventDefault(); void S().importFiles(Array.from(e.dataTransfer.files), view === 'icon' ? bin : null); } }}>
			<div className="pp-top">
				<div className="pp-search"><Icon name="search" size={13} /><input type="search" placeholder="Find a file" aria-label="Find a file" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLElement).blur(); } }} /></div>
				<button type="button" className="btn" title="Bring files into the project (Ctrl+I)" onClick={() => files.current?.click()}><Icon name="import" size={14} />Import</button>
			</div>
			{offline.length ? <div className="pp-offline-bar"><span>{offline.length === 1 ? 'A file is missing' : `${offline.length} files are missing`}</span><button type="button" className="btn" onClick={() => relink(offline[0])}>Find it…</button></div> : null}
			{view === 'icon' && here ? <div className="pp-crumb"><button type="button" className="mbtn" title="Back" onClick={() => setBin(here.parent ?? null)}><Icon name="chevLeft" size={13} /></button>{here.name}</div> : null}
			<div className="pp-body" ref={body} {...intoBin(view === 'icon' ? bin : null)} onClick={(e) => { if (e.target === e.currentTarget) set({ itemSelection: [] }); }} onContextMenu={(e) => { if (e.target === e.currentTarget) openMenu(e, [{ label: 'Import…', keys: 'Ctrl+I', run: () => files.current?.click() }, { sep: true }, ...newMenu]); }}>
				{nothing ? <div className="pp-empty" onClick={() => files.current?.click()}><b>Drop files here</b>Recordings, sounds and pictures.</div>
				: ql && !order.length ? <div className="panel-empty">Nothing here has “{q.trim()}” in its name.</div>
				: view === 'list' ? (
					<table className="pp-table">
						<thead><tr>{head('name', 'Name', 'Sort by name')}{head('size', 'Picture', 'Sort by size of the picture', 'wide')}{head('fps', 'Speed', 'Pictures a second', 'wide')}{head('duration', 'Length', 'Sort by length')}{head('used', 'Used', 'How often it is on a timeline')}</tr></thead>
						<tbody>{rows(null, 0)}</tbody>
					</table>
				) : (
					<div className="pp-grid">
						{binsIn(bin).map((b) => <div key={b.id} className="pp-card bin" style={{ width: size }} onDoubleClick={() => setBin(b.id)} {...intoBin(b.id)} onContextMenu={(e) => openMenu(e, [{ label: 'Open', run: () => setBin(b.id) }, { label: 'Rename…', run: () => void renameBin(b.id, b.name) }])}><div className="pp-thumb" style={{ height: size * 0.5625 }}><Icon name="folder" size={34} /></div><div className="pp-card-name">{b.name}</div></div>)}
						{itemsIn(bin).map((it) => <ItemCard key={it.id} it={it} size={size} sel={sel.includes(it.id)} off={gone.has(it.id)} thumb={thumbOf(it, base)} onClick={(e) => choose(it.id, e)} onOpen={() => openItem(it)} onDrag={drag(it)} onMenu={onMenu(it)} fps={fps} />)}
					</div>
				)}
				{uploads.length ? <div className="pp-uploads" aria-live="polite">{uploads.map((u) => u.error ? <div key={u.id} className="err"><span>{u.name}: {u.error}</span><button type="button" className="mbtn" title="Hide this" onClick={() => set((s) => ({ uploads: s.uploads.filter((x) => x.id !== u.id) }))}><Icon name="close" size={11} /></button></div> : <div key={u.id}><span>{arrival(u).say}</span><Strip value={arrival(u).share} /></div>)}</div> : null}
			</div>
			<div className="pp-bottom">
				<button type="button" className={`mbtn${view === 'list' ? ' on' : ''}`} title="As a list" onClick={() => setView('list')}><Icon name="list" size={14} /></button>
				<button type="button" className={`mbtn${view === 'icon' ? ' on' : ''}`} title="As pictures" onClick={() => setView('icon')}><Icon name="grid" size={14} /></button>
				{view === 'icon' ? <input type="range" min={80} max={280} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Size of the pictures" className="pp-zoom" /> : null}
				<span className="grow" />
				<button type="button" className="mbtn" title="New sequence, folder or layer" onClick={(e) => openMenuUnder(e.currentTarget, newMenu)}><Icon name="newItem" size={14} /></button>
				<button type="button" className="mbtn" title="Remove from the project (Delete)" onClick={remove} disabled={!sel.length}><Icon name="trash" size={14} /></button>
				<input ref={files} type="file" multiple hidden accept="video/*,.mkv,audio/*,image/*" onChange={(e) => { const l = Array.from(e.target.files ?? []); e.target.value = ''; if (l.length) void S().importFiles(l, view === 'icon' ? bin : null); }} />
				<input ref={found} type="file" hidden accept="video/*,.mkv,audio/*,image/*" onChange={(e) => { const f = e.target.files?.[0], id = lost.current; lost.current = null; e.target.value = ''; if (f && id) void S().relinkItem(id, f); }} />
			</div>
		</div>
	);
};

/** One file as a picture. Moving over a recording looks through it. */
const ItemCard: React.FC<{ it: Item; size: number; sel: boolean; off: boolean; thumb: string | null; fps: number; onClick: (e: React.MouseEvent) => void; onOpen: () => void; onDrag: (e: React.DragEvent) => void; onMenu: (e: React.MouseEvent) => void }> = ({ it, size, sel, off, thumb, fps, onClick, onOpen, onDrag, onMenu }) => {
	const dir = useEd((s) => s.dir), base = useEd((s) => s.assetBase), [at, setAt] = useState<number | null>(null), strip = useStrip(dir, at !== null && !off && it.kind === 'video' ? it.path : undefined), look = at !== null && !off ? pictureAt(base, strip, at) : null;
	let bg: React.CSSProperties = it.kind === 'color' ? { background: it.color } : thumb && !off ? { backgroundImage: `url("${thumb}")` } : {};
	if (look) bg = look;
	return (
		<div className={`pp-card${sel ? ' sel' : ''}${off ? ' offline' : ''}`} data-item={it.id} style={{ width: size }} draggable onDragStart={onDrag} onClick={onClick} onDoubleClick={onOpen} onContextMenu={onMenu} title={off ? `The file is missing: ${it.path}` : it.name}>
			<div className={`pp-thumb ${it.kind}`} style={{ height: size * 0.5625, color: itemColor(it), ...bg }} onPointerMove={(e) => { if (it.kind !== 'video' || off) return; const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))); }} onPointerLeave={() => setAt(null)}>
				{off ? <span className="pp-offline">Missing</span> : !thumb && it.kind !== 'color' ? <Icon name={KIND_ICON[it.kind]} size={28} /> : null}
				{it.duration ? <span className="pp-dur">{at !== null && look ? tc(at * it.duration, Math.round(it.fps ?? fps) || fps).slice(3, 8) : long(it.duration)}</span> : null}
				{look && it.duration ? <div className="pp-scrub" style={{ left: `${at! * 100}%` }} /> : null}
			</div>
			<div className="pp-card-name"><span className="pp-label" style={{ background: itemColor(it) }} />{it.name}</div>
		</div>
	);
};
