/**
 * The shared controls: menus, questions, windows, tooltips, numbers to drag, colours, progress.
 * Each of them is one thing used everywhere, so they all feel the same: Escape takes back, one change is one undo step.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Icon } from './icons';

const between = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** What takes a live preview back when a drag is cancelled. The store fills it in (store.ts). */
export const live = { cancel: () => {} };

// ------------------------------------------------------------------ menus (one at a time, anywhere; mouse or keyboard)
export interface MenuItem { label?: string; keys?: string; run?: () => void; disabled?: boolean; checked?: boolean; sep?: boolean; sub?: MenuItem[]; /** a colour chip in front */ color?: string }
interface MenuState { at: { x: number; y: number } | null; items: MenuItem[] }
export const useMenu = create<MenuState>(() => ({ at: null, items: [] }));
export const openMenu = (e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) => {
	e.preventDefault?.();
	e.stopPropagation?.();
	useMenu.setState({ at: { x: e.clientX, y: e.clientY }, items });
};
/** A menu under a button. */
export const openMenuUnder = (el: Element, items: MenuItem[]) => { const r = el.getBoundingClientRect(); useMenu.setState({ at: { x: r.left, y: r.bottom + 3 }, items }); };
export const closeMenu = () => useMenu.setState({ at: null, items: [] });

/** `beside`: the row a submenu belongs to; it opens on its right, or on its left when there is no room. */
const MenuList: React.FC<{ items: MenuItem[]; x: number; y: number; beside?: DOMRect; keys?: boolean; onDone: () => void; onBack?: () => void }> = ({ items, x, y, beside, keys, onDone, onBack }) => {
	const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ x, y }), [at, setAt] = useState(-1), [open, setOpen] = useState<number | null>(null), [subKeys, setSubKeys] = useState(false);
	useLayoutEffect(() => {
		const r = ref.current!.getBoundingClientRect(), W = window.innerWidth - 4, H = window.innerHeight - 4;
		setPos({ x: beside ? (beside.right + r.width - 4 <= W ? beside.right - 2 : Math.max(4, beside.left - r.width + 2)) : between(x, 4, Math.max(4, W - r.width)), y: between(y, 4, Math.max(4, H - r.height)) });
	}, [x, y, beside, items]);
	const rows = () => items.map((it, i) => (it.sep || it.disabled ? -1 : i)).filter((i) => i >= 0);
	const choose = (it: MenuItem, i: number, byKey = false) => { if (it.disabled) return; if (it.sub) { setOpen(i); setSubKeys(byKey); return; } onDone(); it.run?.(); };
	const active = keys !== false && (open === null || !subKeys);
	useEffect(() => { if (keys && at < 0) setAt(rows()[0] ?? -1); }, [keys]);
	useEffect(() => {
		if (!active) return;
		const key = (e: KeyboardEvent) => {
			const list = rows(), here = list.indexOf(at), go = (n: number) => { setAt(list[(n + list.length) % list.length] ?? -1); setOpen(null); };
			if (e.key === 'ArrowDown') go(here + 1); else if (e.key === 'ArrowUp') go(here < 0 ? -1 : here - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(-1);
			else if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') && at >= 0 && (e.key !== 'ArrowRight' || items[at].sub)) choose(items[at], at, true);
			else if (e.key === 'ArrowLeft' && onBack) onBack();
			else return;
			e.preventDefault(); e.stopImmediatePropagation();
		};
		window.addEventListener('keydown', key, true);
		return () => window.removeEventListener('keydown', key, true);
	});
	return (
		<div className="ctx-menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
			{items.map((it, i) => it.sep ? <div key={i} className="ctx-sep" role="separator" /> : (
				<div key={i} role="menuitem" aria-disabled={it.disabled} className={`ctx-item${it.disabled ? ' disabled' : ''}${at === i ? ' at' : ''}`} onPointerEnter={() => { setAt(it.disabled ? -1 : i); setOpen(it.sub && !it.disabled ? i : null); setSubKeys(false); }} onClick={() => choose(it, i)}>
					<span className="ctx-check">{it.color ? <i style={{ background: it.color, outline: it.checked ? '2px solid currentColor' : undefined, outlineOffset: 1 }} /> : it.checked ? <Icon name="check" size={11} /> : null}</span>
					<span className="ctx-label">{it.label}</span>
					<span className="ctx-keys">{it.sub ? <Icon name="chevRight" size={10} /> : it.keys ?? ''}</span>
					{it.sub && open === i ? <SubMenu items={it.sub} keys={subKeys} onDone={onDone} onBack={() => { setOpen(null); setSubKeys(false); }} /> : null}
				</div>
			))}
		</div>
	);
};
const SubMenu: React.FC<{ items: MenuItem[]; keys: boolean; onDone: () => void; onBack: () => void }> = ({ items, keys, onDone, onBack }) => {
	const ref = useRef<HTMLSpanElement>(null), [row, setRow] = useState<DOMRect | null>(null);
	useLayoutEffect(() => { setRow(ref.current?.parentElement?.getBoundingClientRect() ?? null); }, []);
	return <span ref={ref} onClick={(e) => e.stopPropagation()}>{row ? <MenuList items={items} x={row.right} y={row.top - 4} beside={row} keys={keys} onDone={onDone} onBack={onBack} /> : null}</span>;
};

export const ContextMenuHost: React.FC = () => {
	const { at, items } = useMenu();
	useEffect(() => {
		if (!at) return;
		const close = () => closeMenu(), t = setTimeout(() => { window.addEventListener('pointerdown', close); window.addEventListener('blur', close); window.addEventListener('resize', close); }, 0);
		const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
		window.addEventListener('keydown', esc, true);
		return () => { clearTimeout(t); window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); window.removeEventListener('resize', close); window.removeEventListener('keydown', esc, true); };
	}, [at]);
	if (!at) return null;
	return <MenuList key={`${at.x},${at.y},${items.length},${items[0]?.label}`} items={items} x={at.x} y={at.y} onDone={closeMenu} />;
};

// ------------------------------------------------------------------ windows
/** A window over the editor. Escape closes it, Tab stays inside, and a click beside it closes it unless something was typed. */
export const Modal: React.FC<{ title: string; onClose: () => void; /** what Enter does, except in a button, a list or a text of several lines (there it is Ctrl+Enter) */ onEnter?: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number }> = ({ title, onClose, onEnter, children, footer, width }) => {
	const box = useRef<HTMLDivElement>(null), typed = useRef(false), close = useRef(onClose);
	close.current = onClose;
	useEffect(() => {
		const before = document.activeElement as HTMLElement | null, el = box.current!;
		if (!el.contains(before)) el.focus();
		return () => { if (before?.isConnected && !document.querySelector('.modal')) before.focus?.({ preventScroll: true }); };
	}, []);
	const onKey = (e: React.KeyboardEvent) => {
		e.stopPropagation();
		if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current(); return; }
		const at = e.target as HTMLElement;
		if (e.key === 'Enter' && onEnter && !e.defaultPrevented && !at.classList.contains('scrub-input') && !/^(BUTTON|SELECT|A|SUMMARY)$/.test(at.tagName) && (at.tagName !== 'TEXTAREA' || e.ctrlKey || e.metaKey)) { e.preventDefault(); onEnter(); return; }
		if (e.key !== 'Tab') return;
		const all = [...box.current!.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex="0"]')].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null), first = all[0], last = all.at(-1);
		if (!first || !last) return;
		if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
	};
	return (
		<div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget && !typed.current) onClose(); }}>
			<div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box} style={{ width: width ?? 420 }} onKeyDown={onKey} onInput={(e) => { if (/^(text|search|password|)$/.test((e.target as HTMLInputElement).type ?? '') || (e.target as HTMLElement).tagName === 'TEXTAREA') typed.current = true; }}>
				<div className="modal-title">{title}<button type="button" className="mbtn" title="Close" aria-label="Close" onClick={onClose}><Icon name="close" size={13} /></button></div>
				<div className="modal-body">{children}</div>
				{footer ? <div className="modal-foot">{footer}</div> : null}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ one question (the desktop app has no window.prompt)
interface Question { title: string; value: string; label?: string; ok: string; kind: 'text' | 'lines' | 'color' | 'none'; note?: string; danger?: boolean; done: (answer: string | null) => void }
const useQuestion = create<{ q: Question | null }>(() => ({ q: null }));
const put = (q: Omit<Question, 'done'>) => new Promise<string | null>((resolve) => { useQuestion.getState().q?.done(null); useQuestion.setState({ q: { ...q, done: (answer) => { useQuestion.setState({ q: null }); resolve(answer); } } }); });
/** Asks for a word or a line. Null when it was cancelled; an empty answer counts as cancelled unless `empty` is set. */
export const ask = async (title: string, value = '', o: { ok?: string; label?: string; kind?: 'text' | 'lines' | 'color'; note?: string; empty?: boolean } = {}): Promise<string | null> => {
	const answer = await put({ title, value, label: o.label, ok: o.ok ?? 'OK', kind: o.kind ?? 'text', note: o.note });
	return answer === null || (!o.empty && !answer.trim()) ? null : o.kind === 'lines' ? answer : answer.trim();
};
export const confirmBox = async (title: string, note: string, ok: string, danger = false): Promise<boolean> => (await put({ title, note, ok, value: '', kind: 'none', danger })) !== null;
export const QuestionHost: React.FC = () => { const q = useQuestion((s) => s.q); return q ? <QuestionBox key={q.title + q.value} q={q} /> : null; };
const QuestionBox: React.FC<{ q: Question }> = ({ q }) => {
	const [v, setV] = useState(q.value), field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
	useEffect(() => { field.current?.focus(); field.current?.select?.(); }, []);
	const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (q.kind !== 'lines' || e.ctrlKey || e.metaKey)) { e.preventDefault(); q.done(v); } };
	return (
		<Modal title={q.title} width={400} onClose={() => q.done(null)} footer={<><button type="button" className="btn" onClick={() => q.done(null)}>Cancel</button><button type="button" className={`btn ${q.danger ? 'danger' : 'primary'}`} data-testid="question-ok" autoFocus={q.kind === 'none'} onClick={() => q.done(v)}>{q.ok}</button></>}>
			<div className="dlg-form" onKeyDown={enter} data-testid="question">
				{q.note ? <div>{q.note}</div> : null}
				{q.kind === 'lines' ? <textarea ref={field} rows={4} value={v} onChange={(e) => setV(e.target.value)} aria-label={q.label ?? q.title} />
					: q.kind === 'color' ? <div className="dlg-row"><Swatch value={v} onChange={setV} /><input ref={field} type="text" value={v} onChange={(e) => setV(e.target.value)} aria-label={q.label ?? q.title} /></div>
					: q.kind === 'text' ? <input ref={field} type="text" className="dlg-wfull" value={v} onChange={(e) => setV(e.target.value)} aria-label={q.label ?? q.title} /> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ tooltips
/** Shows any `title` as our own tooltip, a shortcut in brackets at its end set apart. The title comes back when the pointer leaves. */
export const TipHost: React.FC = () => {
	const [tip, setTip] = useState<{ text: string; keys?: string; x: number; y: number; below: number } | null>(null), box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ x: number; y: number } | null>(null);
	useEffect(() => {
		let el: HTMLElement | null = null, text = '', timer = 0, shown = false, last = 0;
		const leave = () => { clearTimeout(timer); if (el && text && !el.title) el.title = text; if (shown) last = performance.now(); el = null; text = ''; shown = false; setTip(null); };
		const over = (e: PointerEvent) => {
			const hit = (e.target as Element | null)?.closest?.<HTMLElement>('[title]') ?? null;
			if (el && (hit === el || (!hit && el.contains(e.target as Node)))) return;
			leave();
			if (!hit?.title || e.pointerType === 'touch' || !hit.closest('.pro-app')) return;
			el = hit; text = hit.title; el.removeAttribute('title');
			if (!el.hasAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', text);
			// The first tip waits a moment; going on to the next button shows its tip at once.
			timer = window.setTimeout(() => {
				if (!el?.isConnected) return;
				const r = el.getBoundingClientRect(), m = /^(.*?)\s*\(((?:(?:Ctrl|Alt|Shift)\+)*(?:[A-Z0-9]|F\d+|Space|Left|Right|Up|Down|Delete|Backspace|Home|End|Esc|Enter|Page (?:Up|Down)|[^\s\w)]))\)$/s.exec(text);
				shown = true;
				// Long things (a clip across the whole timeline) carry their tip at the pointer, small ones below themselves.
				setTip({ text: m ? m[1] : text, keys: m?.[2], x: r.width > 260 ? e.clientX : r.left + r.width / 2, y: r.height > 80 ? e.clientY + 18 : r.bottom + 6, below: r.height > 80 ? e.clientY - 8 : r.top - 6 });
			}, performance.now() - last < 250 ? 60 : 550);
		};
		const gone = () => leave();
		window.addEventListener('pointerover', over); window.addEventListener('pointerdown', gone, true); window.addEventListener('wheel', gone, { passive: true, capture: true }); window.addEventListener('keydown', gone, true); window.addEventListener('blur', gone); document.addEventListener('pointerleave', gone);
		return () => { leave(); window.removeEventListener('pointerover', over); window.removeEventListener('pointerdown', gone, true); window.removeEventListener('wheel', gone, { capture: true }); window.removeEventListener('keydown', gone, true); window.removeEventListener('blur', gone); document.removeEventListener('pointerleave', gone); };
	}, []);
	useLayoutEffect(() => { if (!tip) { setPos(null); return; } const r = box.current!.getBoundingClientRect(); setPos({ x: between(tip.x - r.width / 2, 6, window.innerWidth - r.width - 6), y: tip.y + r.height > window.innerHeight - 6 ? tip.below - r.height : tip.y }); }, [tip]);
	return tip ? <div className="tip" role="tooltip" ref={box} style={{ left: pos?.x ?? 0, top: pos?.y ?? 0, visibility: pos ? undefined : 'hidden' }}>{tip.text}{tip.keys ? <kbd>{tip.keys}</kbd> : null}</div> : null;
};

// ------------------------------------------------------------------ a number: drag left and right, or click and type
export const Scrub: React.FC<{ value: number; onChange: (v: number, done: boolean) => void; step?: number; min?: number; max?: number; digits?: number; unit?: string; width?: number; title?: string }> = ({ value, onChange, step = 1, min = -Infinity, max = Infinity, digits = 1, unit, width, title }) => {
	const [edit, setEdit] = useState<string | null>(null), [held, setHeld] = useState(false), drag = useRef<{ x: number; v: number; at: number; moved: boolean } | null>(null);
	const tidy = (v: number) => between(Math.round(Math.round(v / step) * step * 1e6) / 1e6, min, max), fmt = (v: number) => (Number.isInteger(v) && digits <= 1 && step >= 1 ? String(v) : v.toFixed(digits));
	const send = (v: number, done: boolean) => { if (Number.isFinite(v)) onChange(v, done); };
	if (edit !== null) {
		const done = (keep: boolean) => { const n = Number(edit.replace(',', '.').replace(/[^\d.eE+-]/g, '')); setEdit(null); if (keep && edit.trim() && Number.isFinite(n) && Math.abs(n - value) > 1e-9) send(between(n, min, max), true); };
		return <input className="scrub-input" type="text" inputMode="decimal" style={{ width: width ?? 58 }} autoFocus value={edit} onFocus={(e) => e.target.select()} onChange={(e) => setEdit(e.target.value)} onBlur={() => done(true)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.preventDefault(); done(false); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = tidy((Number(edit) || value) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); setEdit(fmt(v)); send(v, false); } if (e.key !== 'Tab') e.stopPropagation(); }} />;
	}
	const stop = (commit: boolean) => { const d = drag.current; drag.current = null; setHeld(false); if (!d) return; if (!d.moved) { if (commit) setEdit(fmt(value)); return; } if (commit) { if (Math.abs(d.at - d.v) > 1e-9) send(d.at, true); else live.cancel(); } else { send(d.v, false); live.cancel(); } };
	const bounded = Number.isFinite(min) && Number.isFinite(max) && max > min;
	return (
		<span className={`scrub${held ? ' held' : ''}`} role="spinbutton" tabIndex={0} aria-valuenow={value} aria-valuemin={Number.isFinite(min) ? min : undefined} aria-valuemax={Number.isFinite(max) ? max : undefined} title={title ?? 'Drag to change, click to type'} style={{ minWidth: width }}
			onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, v: value, at: value, moved: false }; }}
			onPointerMove={(e) => { const d = drag.current; if (!d) return; if (!(e.buttons & 1)) { stop(true); return; } const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) <= 2) return; d.moved = true; if (!held) setHeld(true); const v = tidy(d.v + dx * step * (e.shiftKey ? 10 : e.ctrlKey ? 0.1 : 1)); if (v !== d.at) { d.at = v; send(v, false); } }}
			onPointerUp={() => stop(true)} onPointerCancel={() => stop(false)}
			onKeyDown={(e) => { if (e.key === 'Enter') setEdit(fmt(value)); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') send(tidy(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)), true); else if (e.key === 'Escape' && drag.current) stop(false); else return; e.preventDefault(); e.stopPropagation(); }}>
			{fmt(value)}{unit ? <i>{unit}</i> : null}{bounded ? <em style={{ '--at': between((value - min) / (max - min), 0, 1) } as React.CSSProperties} /> : null}
		</span>
	);
};

/** A colour. `done` is false while the picker is open and once true when it closes, so picking is one undo step. */
export const Swatch: React.FC<{ value: string; onChange: (v: string, done: boolean) => void; title?: string; className?: string; style?: React.CSSProperties }> = ({ value, onChange, title, className = 'swatch', style }) => {
	const input = useRef<HTMLInputElement>(null), send = useRef(onChange), hex = /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : '#ffffff';
	send.current = onChange;
	useEffect(() => { const el = input.current!, live = () => send.current(el.value, false), done = () => send.current(el.value, true); el.addEventListener('input', live); el.addEventListener('change', done); return () => { el.removeEventListener('input', live); el.removeEventListener('change', done); }; }, []);
	useEffect(() => { if (input.current!.value !== hex) input.current!.value = hex; }, [hex]);
	return <label className={className} style={{ background: value, ...style }} title={title ?? value}><input ref={input} type="color" defaultValue={hex} /></label>;
};

/** A slider: what it does shows while it is dragged and is saved once, when it is let go. */
export const Range: React.FC<{ value: number; min: number; max: number; step?: number; label: string; disabled?: boolean; className?: string; onChange: (v: number, done: boolean) => void }> = ({ value, min, max, step = 1, label, disabled, className, onChange }) => {
	const input = useRef<HTMLInputElement>(null), send = useRef(onChange), open = useRef(false);
	send.current = onChange;
	useEffect(() => {
		const el = input.current!;
		const move = () => { open.current = true; send.current(Number(el.value), false); }, done = () => { open.current = false; send.current(Number(el.value), true); };
		// Let go where it began: nothing was changed, so the preview goes.
		const up = () => setTimeout(() => { if (open.current) { open.current = false; live.cancel(); } }, 0);
		el.addEventListener('input', move); el.addEventListener('change', done); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
		return () => { el.removeEventListener('input', move); el.removeEventListener('change', done); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
	}, []);
	useEffect(() => { const el = input.current!; if (!open.current && Number(el.value) !== value) el.value = String(value); }, [value]);
	return <input ref={input} type="range" className={className} min={min} max={max} step={step} defaultValue={value} disabled={disabled} aria-label={label} />;
};

/** How far something is (0 to 1); without a number it only says that something is going on. */
export const Strip: React.FC<{ value?: number; label?: string }> = ({ value, label }) => (
	<span className={`strip${value === undefined ? ' busy' : ''}`} role="progressbar" aria-label={label} aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}><i style={{ '--at': between(value ?? 0, 0, 1) } as React.CSSProperties} /></span>
);
