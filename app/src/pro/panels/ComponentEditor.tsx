/**
 * Settings of a component clip (Quick Effects, titles, callouts, stickers, elements): built from the component's own zod
 * props schema, so every component gets its controls without a hand-made form.
 *   colour fields   theme colours (follow the look) + any colour from the picker
 *   numbers         drag or type, live preview while dragging, ranges from the schema
 *   options         select; switches; text (multi-line for code and terminal output)
 * Plus position / size / rotation of the box. Everything goes through `set_clip {props | box}`, so it's one undo step
 * per change and works for the AI too.
 */
import React, { useEffect, useState } from 'react';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { CLIP_COLORS } from '@cls/engine/src/film/kit';
import { getLook } from '@cls/engine/src/look/index';
import type { Clip } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { useEd } from '../store';
import { Icon, Twisty } from '../icons';
import { clipName } from '../kinds';
import { Scrub, Swatch } from '../ui';

// ------------------------------------------------------------------ schema introspection (zod 4)
type Z = { _zod: { def: Record<string, unknown> & { type: string } }; description?: string; options?: string[]; minValue?: number | null; maxValue?: number | null; format?: string | null };
interface Field { key: string; kind: 'color' | 'number' | 'boolean' | 'enum' | 'text' | 'multiline' | 'lines' | 'numbers' | 'other'; def: unknown; min?: number; max?: number; int?: boolean; options?: string[]; hint?: string; optional: boolean }

function describe(key: string, s: Z): Field {
	let cur = s, def: unknown, optional = false;
	const hint = s.description;
	for (let i = 0; i < 6; i++) {
		const d = cur._zod.def;
		if (d.type === 'default' || d.type === 'prefault') { const v = d.defaultValue; def = typeof v === 'function' ? (v as () => unknown)() : v; cur = d.innerType as Z; }
		else if (d.type === 'optional' || d.type === 'nullable') { optional = true; cur = d.innerType as Z; }
		else break;
	}
	const t = cur._zod.def.type;
	const base = { key, def, hint: hint ?? cur.description, optional };
	if (t === 'string') {
		if (/(^|[a-z])(color|colour)$/i.test(key) || key === 'background' || /Color$/.test(key)) return { ...base, kind: 'color' };
		return { ...base, kind: key === 'code' ? 'multiline' : 'text' };
	}
	if (t === 'number') return { ...base, kind: 'number', min: cur.minValue ?? undefined, max: cur.maxValue ?? undefined, int: cur.format === 'safeint' || cur.format === 'int32' };
	if (t === 'boolean') return { ...base, kind: 'boolean' };
	if (t === 'enum') return { ...base, kind: 'enum', options: cur.options ?? Object.values((cur._zod.def.entries ?? {}) as Record<string, string>) };
	const el = (cur._zod.def.element as Z | undefined)?._zod.def.type;
	if (t === 'array' && el === 'string') return { ...base, kind: 'lines' };
	if (t === 'array' && el === 'number') return { ...base, kind: 'numbers' };
	return { ...base, kind: 'other' };
}

const LABELS: Record<string, string> = { n: 'Number', dim: 'Dim outside', src: 'File', fill: 'Fill inside', bob: 'Bounce', ring: 'Outline', rings: 'Rings', cursor: 'Show cursor', uppercase: 'All caps', from: 'Start at (s)' };
const label = (k: string) => LABELS[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
const TOKENS: [string, string][] = [['accent', 'Accent'], ['accent2', 'Accent 2'], ['text', 'Text'], ['white', 'White'], ['black', 'Black']];

// ------------------------------------------------------------------ controls
const run = (ops: SeqOp[], note: string) => void useEd.getState().run(ops, note);
const live = (ops: SeqOp[]) => useEd.getState().preview(ops);

/** Chips count at once; the picker shows its color while it is open and saves it when it closes. */
const ColorField: React.FC<{ value: string; look: string; onChange: (v: string, done: boolean) => void }> = ({ value, look, onChange }) => {
	const L = getLook(look) as unknown as Record<string, string>;
	const resolve = (c: string) => ({ text: L.text, accent: L.accent, accent2: L.accent2, ink: L.strokeColor, white: '#ffffff', black: '#000000' } as Record<string, string>)[c] ?? c;
	const hex = resolve(value), same = (a: string, c: string) => resolve(a).toLowerCase() === resolve(c).toLowerCase();
	// In some looks two of them are the same colour: then the chosen one is offered, else the first.
	const offered = TOKENS.filter(([tok], i) => tok === value || !TOKENS.some(([t], k) => t !== tok && same(t, tok) && (t === value || k < i)));
	return (
		<span className="cmp-color">
			{offered.map(([tok, name]) => <button key={tok} className={`cmp-chip${value === tok ? ' on' : ''}`} style={{ background: resolve(tok) }} title={`${name} (follows the project's look)`} onClick={() => onChange(tok, true)} />)}
			{getLook(look).flat ? Object.entries(CLIP_COLORS).filter(([, c]) => c !== L.accent && c !== L.accent2).map(([name, c]) => <button key={name} className={`cmp-chip${value.toUpperCase() === c ? ' on' : ''}`} style={{ background: c }} title={name[0].toUpperCase() + name.slice(1)} onClick={() => onChange(c, true)} />) : null}
			<Swatch className={`cmp-chip custom${TOKENS.some(([t]) => t === value) || (getLook(look).flat && (Object.values(CLIP_COLORS) as string[]).includes(value.toUpperCase())) ? '' : ' on'}`} style={{ background: /^#[0-9a-f]{3,8}$/i.test(hex) ? hex : '#888' }} title="Any color" value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#ffffff'} onChange={onChange} />
		</span>
	);
};

const TextField: React.FC<{ value: string; multiline?: boolean; onCommit: (v: string) => void }> = ({ value, multiline, onCommit }) => {
	const [v, setV] = useState(value);
	useEffect(() => setV(value), [value]);
	const commit = () => { if (v !== value) onCommit(v); };
	return multiline
		? <textarea className="cmp-text" rows={Math.min(8, Math.max(2, v.split('\n').length))} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commit(); e.stopPropagation(); }} />
		: <input className="cmp-text" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur(); } e.stopPropagation(); }} />;
};

/** The component's own settings + its box, for Effect Controls (and Properties). */
export const ComponentEditor: React.FC<{ clip: Clip; look: string; compact?: boolean }> = ({ clip, look, compact }) => {
	const [open, setOpen] = useState(true);
	const c = clip.component;
	if (!c) return null;
	const def = REGISTRY[c.component];
	const shape = ((def?.props as unknown as { shape?: Record<string, Z> })?.shape) ?? {};
	const fields = Object.entries(shape).map(([k, s]) => describe(k, s)).filter((f) => f.kind !== 'other');
	const name = clipName({ ...clip, name: clip.name?.split(' · ')[0] || c.component });
	const setProp = (key: string, value: unknown, done = true) => {
		const op: SeqOp = { op: 'set_clip', id: clip.id, props: { [key]: value } };
		if (done) run([op], `${name}: ${label(key)}`); else live([op]);
	};
	const setBox = (k: 'x' | 'y' | 'w' | 'h' | 'rotation', v: number, done: boolean) => {
		const op: SeqOp = { op: 'set_clip', id: clip.id, box: { [k]: v } };
		if (done) run([op], `${name}: ${k === 'rotation' ? 'Rotation' : k === 'x' || k === 'y' ? 'Position' : 'Size'}`); else live([op]);
	};
	const reset = () => {
		const props: Record<string, unknown> = {};
		for (const f of fields) if (f.def !== undefined) props[f.key] = f.def;
		run([{ op: 'set_clip', id: clip.id, props }], `${name}: reset`);
	};
	const value = (f: Field) => (c.props as Record<string, unknown>)[f.key] ?? f.def;
	const row = (f: Field) => {
		const v = value(f);
		let ctl: React.ReactNode;
		switch (f.kind) {
			case 'color': ctl = <ColorField value={String(v ?? 'accent')} look={look} onChange={(x, done) => setProp(f.key, x, done)} />; break;
			case 'number': {
				const span = (f.max ?? 100) - (f.min ?? 0);
				const step = f.int ? 1 : span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1;
				ctl = <Scrub value={Number(v ?? 0)} min={f.min} max={f.max} step={step} digits={f.int ? 0 : step < 0.1 ? 2 : 1} onChange={(n, done) => setProp(f.key, f.int ? Math.round(n) : n, done)} />;
				break;
			}
			case 'boolean': ctl = <input type="checkbox" checked={!!v} onChange={(e) => setProp(f.key, e.target.checked)} />; break;
			case 'enum': ctl = <select value={String(v ?? '')} onChange={(e) => setProp(f.key, e.target.value)}>{(f.options ?? []).map((o) => <option key={o} value={o}>{label(o)}</option>)}</select>; break;
			case 'lines': ctl = <TextField multiline value={Array.isArray(v) ? (v as string[]).join('\n') : ''} onCommit={(x) => setProp(f.key, x.split('\n'))} />; break;
			case 'numbers': ctl = <TextField value={Array.isArray(v) ? (v as number[]).join(', ') : ''} onCommit={(x) => setProp(f.key, x.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0).map(Math.round))} />; break;
			default: ctl = <TextField multiline={f.kind === 'multiline'} value={String(v ?? '')} onCommit={(x) => setProp(f.key, x)} />;
		}
		return (
			<div key={f.key} className="ec-row ec-param cmp-row" title={f.hint}>
				<span className="ec-label">{label(f.key)}</span>
				<span className="ec-value">{ctl}</span>
			</div>
		);
	};
	const b = c.box;
	return (
		<div className={`ec-effect cmp-editor${compact ? ' compact' : ''}`}>
			<div className="ec-row ec-head">
				<span onClick={() => setOpen(!open)}><Twisty open={open} /></span>
				<span className="ec-name" onClick={() => setOpen(!open)}>{name}</span>
				<span className="grow" />
				<button type="button" className="mbtn" title="Reset" onClick={reset}><Icon name="reset" size={13} /></button>
			</div>
			{open ? (
				<>
					{fields.map(row)}
					<div className="ec-row ec-param cmp-row">
						<span className="ec-label">Place (%)</span>
						<span className="ec-value">X <Scrub value={b.x} step={0.1} digits={1} onChange={(n, d) => setBox('x', n, d)} /> Y <Scrub value={b.y} step={0.1} digits={1} onChange={(n, d) => setBox('y', n, d)} /></span>
					</div>
					<div className="ec-row ec-param cmp-row">
						<span className="ec-label">Size (%)</span>
						<span className="ec-value">W <Scrub value={b.w} min={0.5} step={0.1} digits={1} onChange={(n, d) => setBox('w', n, d)} /> H <Scrub value={b.h} min={0.5} step={0.1} digits={1} onChange={(n, d) => setBox('h', n, d)} /></span>
					</div>
					<div className="ec-row ec-param cmp-row">
						<span className="ec-label">Turned by</span>
						<span className="ec-value"><Scrub value={b.rotation ?? 0} step={0.5} digits={1} unit="°" onChange={(n, d) => setBox('rotation', n, d)} /></span>
					</div>
					<div className="ec-row ec-param cmp-hint">{getLook(look).flat && ['Title', 'KineticWord', 'Header'].includes(c.component) ? 'Put *stars* around a word to color it. ' : ''}You can also drag it in the picture.</div>
				</>
			) : null}
		</div>
	);
};
