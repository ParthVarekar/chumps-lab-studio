/** Small shared controls: context menus, Premiere's blue scrubbable numbers, colour swatches. */
import React, { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';

// ------------------------------------------------------------------ context menu (one at a time, anywhere)
export interface MenuItem { label?: string; keys?: string; run?: () => void; disabled?: boolean; checked?: boolean; sep?: boolean; sub?: MenuItem[] }
interface MenuState { at: { x: number; y: number } | null; items: MenuItem[] }
export const useMenu = create<MenuState>(() => ({ at: null, items: [] }));
export const openMenu = (e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) => {
	e.preventDefault?.();
	e.stopPropagation?.();
	useMenu.setState({ at: { x: e.clientX, y: e.clientY }, items });
};
export const closeMenu = () => useMenu.setState({ at: null, items: [] });

const MenuList: React.FC<{ items: MenuItem[]; x: number; y: number; onDone: () => void }> = ({ items, x, y, onDone }) => {
	const ref = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState({ x, y });
	const [open, setOpen] = useState<number | null>(null);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const r = el.getBoundingClientRect();
		setPos({ x: Math.min(x, window.innerWidth - r.width - 4), y: Math.min(y, window.innerHeight - r.height - 4) });
	}, [x, y]);
	return (
		<div className="ctx-menu" ref={ref} style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()}>
			{items.map((it, i) => it.sep ? <div key={i} className="ctx-sep" /> : (
				<div key={i} className={`ctx-item${it.disabled ? ' disabled' : ''}`} onPointerEnter={() => setOpen(it.sub ? i : null)}
					onClick={() => { if (it.disabled || it.sub) return; onDone(); it.run?.(); }}>
					<span className="ctx-check">{it.checked ? '✓' : ''}</span>
					<span className="ctx-label">{it.label}</span>
					<span className="ctx-keys">{it.sub ? '›' : it.keys ?? ''}</span>
					{it.sub && open === i ? <SubMenu items={it.sub} onDone={onDone} /> : null}
				</div>
			))}
		</div>
	);
};
const SubMenu: React.FC<{ items: MenuItem[]; onDone: () => void }> = ({ items, onDone }) => {
	const ref = useRef<HTMLSpanElement>(null);
	const [at, setAt] = useState<{ x: number; y: number } | null>(null);
	useEffect(() => { const r = ref.current?.parentElement?.getBoundingClientRect(); if (r) setAt({ x: r.right - 2, y: r.top - 4 }); }, []);
	return <span ref={ref}>{at ? <MenuList items={items} x={at.x} y={at.y} onDone={onDone} /> : null}</span>;
};

export const ContextMenuHost: React.FC = () => {
	const { at, items } = useMenu();
	useEffect(() => {
		if (!at) return;
		const close = () => closeMenu();
		const t = setTimeout(() => { window.addEventListener('pointerdown', close); window.addEventListener('blur', close); }, 0);
		const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
		window.addEventListener('keydown', esc, true);
		return () => { clearTimeout(t); window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); window.removeEventListener('keydown', esc, true); };
	}, [at]);
	if (!at) return null;
	return <MenuList items={items} x={at.x} y={at.y} onDone={closeMenu} />;
};

// ------------------------------------------------------------------ scrubbable number (drag left/right, click to type)
export const Scrub: React.FC<{ value: number; onChange: (v: number, done: boolean) => void; step?: number; min?: number; max?: number; digits?: number; unit?: string; width?: number; title?: string }> = ({ value, onChange, step = 1, min = -Infinity, max = Infinity, digits = 1, unit, width, title }) => {
	const [edit, setEdit] = useState<string | null>(null);
	const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
	const clamp = (v: number) => Math.min(max, Math.max(min, v));
	const fmt = (v: number) => (Number.isInteger(v) && digits <= 1 && step >= 1 ? String(v) : v.toFixed(digits));
	if (edit !== null)
		return <input className="scrub-input" style={{ width: width ?? 56 }} autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={() => { const n = Number(edit); if (Number.isFinite(n)) onChange(clamp(n), true); setEdit(null); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEdit(null); e.stopPropagation(); }} />;
	return (
		<span className="scrub" title={title ?? 'Drag to change, click to type'} style={{ minWidth: width }}
			onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value, moved: false }; }}
			onPointerMove={(e) => { const d = drag.current; if (!d || !(e.buttons & 1)) return; const dx = e.clientX - d.x; if (Math.abs(dx) > 2) d.moved = true; if (d.moved) onChange(clamp(Math.round((d.v + dx * step * (e.shiftKey ? 10 : e.ctrlKey ? 0.1 : 1)) / step) * step), false); }}
			onPointerUp={(e) => { const d = drag.current; drag.current = null; if (!d) return; if (!d.moved) setEdit(fmt(value)); else { const dx = e.clientX - d.x; onChange(clamp(Math.round((d.v + dx * step * (e.shiftKey ? 10 : e.ctrlKey ? 0.1 : 1)) / step) * step), true); } }}>
			{fmt(value)}{unit ? <i>{unit}</i> : null}
		</span>
	);
};

export const Swatch: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => (
	<label className="swatch" style={{ background: value }} title={value}><input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} /></label>
);

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number }> = ({ title, onClose, children, footer, width }) => (
	<div className="modal-back" onPointerDown={onClose}>
		<div className="modal" style={{ width: width ?? 420 }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
			<div className="modal-title">{title}<button className="mbtn" onClick={onClose}>✕</button></div>
			<div className="modal-body">{children}</div>
			{footer ? <div className="modal-foot">{footer}</div> : null}
		</div>
	</div>
);
