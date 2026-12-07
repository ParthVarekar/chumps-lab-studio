/** Tools panel and Effects panel. */
import React, { useMemo, useState } from 'react';
import { EFFECTS, TRANSITIONS, type EffectDef, type TransitionDef } from '@cls/engine/src/seq/defs';
import { TOOL_NAMES } from '../commands';
import { Icon } from '../icons';
import { findClip, seqNow, useEd, type Tool } from '../store';
import { openMenu } from '../ui';

// ------------------------------------------------------------------ Tools
const TOOLS: { tool: Tool; icon: string; key: string }[] = [
	{ tool: 'select', icon: 'select', key: 'V' },
	{ tool: 'track-fwd', icon: 'trackFwd', key: 'A' },
	{ tool: 'track-back', icon: 'trackBack', key: 'Shift+A' },
	{ tool: 'ripple', icon: 'ripple', key: 'B' },
	{ tool: 'roll', icon: 'roll', key: 'N' },
	{ tool: 'rate', icon: 'rate', key: 'R' },
	{ tool: 'razor', icon: 'razor', key: 'C' },
	{ tool: 'slip', icon: 'slip', key: 'Y' },
	{ tool: 'slide', icon: 'slide', key: 'U' },
	{ tool: 'pen', icon: 'pen', key: 'P' },
	{ tool: 'rect', icon: 'rect', key: '' },
	{ tool: 'ellipse', icon: 'ellipse', key: '' },
	{ tool: 'hand', icon: 'hand', key: 'H' },
	{ tool: 'zoom', icon: 'zoom', key: 'Z' },
	{ tool: 'type', icon: 'type', key: 'T' },
];

export const ToolsPanel: React.FC = () => {
	const tool = useEd((s) => s.tool);
	return (
		<div className="tools-panel">
			{TOOLS.map((t) => (
				<button key={t.tool} className={`tool-btn${tool === t.tool ? ' on' : ''}`} title={`${TOOL_NAMES[t.tool]} Tool${t.key ? ` (${t.key})` : ''}`} onClick={() => useEd.setState({ tool: t.tool, focus: 'timeline' })}>
					<Icon name={t.icon} size={17} />
				</button>
			))}
		</div>
	);
};

// ------------------------------------------------------------------ Effects
export const defaultTransition = (kind: 'video' | 'audio') => { try { return localStorage.getItem(`cls.defTrans.${kind}`) ?? (kind === 'video' ? 'cross_dissolve' : 'constant_power'); } catch { return kind === 'video' ? 'cross_dissolve' : 'constant_power'; } };

interface Node { key: string; label: string; children?: Node[]; effect?: EffectDef; transition?: TransitionDef }
function tree(): Node[] {
	const group = <T extends { category: string }>(list: T[], prefix: string, make: (x: T) => Node): Node[] => {
		const cats = [...new Set(list.map((x) => x.category))].sort();
		return cats.map((c) => ({ key: `${prefix}/${c}`, label: c, children: list.filter((x) => x.category === c).map(make).sort((a, b) => a.label.localeCompare(b.label)) }));
	};
	const vfx = EFFECTS.filter((e) => e.kind === 'video' && !e.fixed);
	const afx = EFFECTS.filter((e) => e.kind === 'audio' && !e.fixed);
	return [
		{ key: 'aeffects', label: 'Audio Effects', children: group(afx, 'ae', (e) => ({ key: e.type, label: e.name, effect: e })) },
		{ key: 'atrans', label: 'Audio Transitions', children: group(TRANSITIONS.filter((t) => t.kind === 'audio'), 'at', (t) => ({ key: t.type, label: t.name, transition: t })) },
		{ key: 'veffects', label: 'Video Effects', children: group(vfx, 've', (e) => ({ key: e.type, label: e.name, effect: e })) },
		{ key: 'vtrans', label: 'Video Transitions', children: group(TRANSITIONS.filter((t) => t.kind === 'video'), 'vt', (t) => ({ key: t.type, label: t.name, transition: t })) },
	];
}

export const EffectsPanel: React.FC = () => {
	const [q, setQ] = useState('');
	const [open, setOpen] = useState<Set<string>>(new Set(['veffects', 'vtrans']));
	const [, bump] = useState(0);
	const nodes = useMemo(tree, []);
	const ql = q.trim().toLowerCase();
	const match = (n: Node): boolean => !ql || n.label.toLowerCase().includes(ql) || !!n.children?.some(match);
	const apply = (n: Node) => {
		const st = useEd.getState();
		const seq = seqNow();
		if (!seq) return;
		if (n.effect) {
			if (!st.selection.length) { st.set({ status: 'Select clips in the Timeline, then double-click an effect (or drag it onto a clip)' }); return; }
			void st.run([{ op: 'add_effect', ids: st.selection, type: n.effect.type }], `Apply ${n.effect.name}`);
		} else if (n.transition) {
			const kind = n.transition.kind;
			const ids = st.selection.filter((id) => findClip(seq, id)?.track.kind === kind);
			if (!ids.length) { st.set({ status: `Select ${kind} clips, then double-click a transition (or drag it onto a cut)` }); return; }
			void st.run(ids.map((id) => ({ op: 'set_transition' as const, id, side: 'in' as const, type: n.transition!.type, duration: 1 })), `Apply ${n.transition.name}`);
		}
	};
	const row = (n: Node, depth: number): React.ReactNode => {
		if (!match(n)) return null;
		if (n.children) {
			const isOpen = open.has(n.key) || !!ql;
			return (
				<div key={n.key}>
					<div className="fx-row folder" style={{ paddingLeft: 6 + depth * 14 }} onClick={() => { const s = new Set(open); if (s.has(n.key)) s.delete(n.key); else s.add(n.key); setOpen(s); }}>
						<span className="fx-twisty">{isOpen ? '▾' : '▸'}</span><Icon name="folder" size={14} /> {n.label}
					</div>
					{isOpen ? n.children.map((c) => row(c, depth + 1)) : null}
				</div>
			);
		}
		const isDefault = n.transition && defaultTransition(n.transition.kind) === n.transition.type;
		return (
			<div key={n.key} className="fx-row item" style={{ paddingLeft: 6 + depth * 14 }} draggable title={(n.effect ?? n.transition)?.description}
				onDragStart={(e) => { e.dataTransfer.setData(n.effect ? 'application/x-cls-effect' : 'application/x-cls-transition', n.key); e.dataTransfer.effectAllowed = 'copy'; }}
				onDoubleClick={() => apply(n)}
				onContextMenu={(e) => openMenu(e, [
					{ label: n.effect ? 'Apply to Selected Clips' : 'Apply to Selected Clips', run: () => apply(n) },
					...(n.transition ? [{ label: 'Set Selected as Default Transition', checked: !!isDefault, run: () => { localStorage.setItem(`cls.defTrans.${n.transition!.kind}`, n.transition!.type); bump((x) => x + 1); useEd.setState({ status: `Default ${n.transition!.kind} transition: ${n.transition!.name}` }); } }] : []),
				])}>
				<Icon name={n.effect ? 'fx' : 'sequence'} size={14} /> {n.label}
				{n.effect?.exportOnly ? <span className="fx-tag" title="Heard in the export (the browser preview can't run audio effects)">export</span> : null}
				{n.effect?.adjustment ? <span className="fx-tag" title="Use on an adjustment layer">adj</span> : null}
				{isDefault ? <span className="fx-tag def" title="Default transition">default</span> : null}
			</div>
		);
	};
	return (
		<div className="effects-panel">
			<div className="fx-search"><Icon name="search" size={14} /><input placeholder="Search effects and transitions" value={q} onChange={(e) => setQ(e.target.value)} /></div>
			<div className="fx-tree">{nodes.map((n) => row(n, 0))}</div>
			<div className="fx-foot dim">Drag onto a clip (or a cut, for transitions). Double-click applies to the selection.</div>
		</div>
	);
};

