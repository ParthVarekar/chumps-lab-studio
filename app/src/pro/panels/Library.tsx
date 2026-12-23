/** Tools panel and Effects panel. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EFFECTS, TRANSITIONS, type EffectDef, type TransitionDef } from '@cls/engine/src/seq/defs';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import { applySeqOps, type SeqOp } from '../../../shared/seqops';
import { api, type SfxItem, type Sticker } from '../../api';
import { TOOL_NAMES } from '../commands';
import { Icon } from '../icons';
import { QuickIcon } from '../quickIcons';
import { findClip, seqNow, tc, useEd, type Tool } from '../store';
import { openMenu } from '../ui';
import * as Q from '../quick';
import { ideaSvg, searchIdeas } from '../../../shared/ideas';
import { SCENE_TILES } from '../../../shared/scenes';
import { cutClick, sceneClick, sceneDrop } from '../scenes';
import { CUT_TILES, cutTile } from '../../../shared/cuts';
import { previewOf } from '../previews';
import { getLook } from '@cls/engine/src/look/index';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../quick';
import { COMBOS, COMBO_BY_ID } from '../combos';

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
			<div className="fx-tree"><QuickEffects q={q} />{nodes.map((n) => row(n, 0))}</div>
			<div className="fx-foot dim">Drag onto a clip (or a cut, for transitions). Double-click applies to the selection.</div>
		</div>
	);
};

// ------------------------------------------------------------------ Quick Effects (the old editor's one-click effects)
type QuickDrag = { kind: 'tile'; id: string } | { kind: 'zoom'; id: string } | { kind: 'combo'; id: string } | { kind: 'mood'; id: string } | { kind: 'idea' | 'icon' | 'sticker' | 'sfx'; id: string } | { kind: 'scene'; id: string } | { kind: 'cut'; id: string };
export const ALL_TILES: Tile[] = [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES];
const lib = { sfx: [] as SfxItem[], stickers: [] as Sticker[], loaded: false, loading: false };

interface SmartZoomProposalUi {
	id: string;
	seqStart: number;
	seqEnd: number;
	score: number;
	kind: 'zoom' | 'zoom_highlight';
	cueText: string;
	targetText: string;
	source: string;
	targetBox: { x: number; y: number; w: number; h: number };
	zoomBox: { x: number; y: number; w: number; h: number };
}

function buildSmartZoomSubsetOps(project: Project, seq: Sequence, chosen: SmartZoomProposalUi[]): SeqOp[] {
	let dry = structuredClone(project);
	const out: SeqOp[] = [];
	for (const p of [...chosen].sort((a, b) => a.seqStart - b.seqStart)) {
		const drySeq = dry.sequences.find((s) => s.id === seq.id) ?? dry.sequences[0];
		const dur = Math.max(0.5, Math.round((p.seqEnd - p.seqStart) * 1000) / 1000);
		const label = `Smart zoom · ${p.targetText.slice(0, 28)}`;
		let stepOps: SeqOp[];
		if (p.kind === 'zoom_highlight') {
			const groupId = `SZ_${p.id}_${Math.round(p.seqStart * 100)}`;
			const stagePlace = Q.pickTrack(dry, drySeq, p.seqStart, dur, 'stage');
			const padBox = {
				x: Math.max(0, Math.round((p.targetBox.x - 1) * 100) / 100),
				y: Math.max(0, Math.round((p.targetBox.y - 0.8) * 100) / 100),
				w: Math.min(100, Math.round((p.targetBox.w + 2) * 100) / 100),
				h: Math.min(100, Math.round((p.targetBox.h + 1.6) * 100) / 100),
			};
			const hlOps: SeqOp[] = [
				...stagePlace.ops,
				{
					op: 'add_clip',
					seq: drySeq.id,
					track: stagePlace.track,
					at: p.seqStart,
					duration: dur,
					name: `Highlight · ${p.targetText.slice(0, 24)}`,
					group: groupId,
					component: Q.componentContent('Highlight', { shape: 'box' }, padBox, 'stage'),
					why: 'clickless smart zoom highlight',
				},
			];
			const midProj = applySeqOps(dry, hlOps).project;
			const midSeq = midProj.sequences.find((s) => s.id === seq.id) ?? midProj.sequences[0];
			const hlTrackIdx = midSeq.videoTracks.findIndex((t) => t.clips.some((c) => c.groupId === groupId));
			stepOps = [
				...hlOps,
				...Q.zoomOps(midProj, midSeq, p.seqStart, dur, p.zoomBox, label, 6, 10, groupId, Math.max(1, hlTrackIdx + 1)),
			];
		} else {
			stepOps = Q.zoomOps(dry, drySeq, p.seqStart, dur, p.zoomBox, label, 6, 10);
		}
		out.push(...stepOps);
		dry = applySeqOps(dry, stepOps).project;
	}
	return out;
}

const QuickTile: React.FC<{ label: string; hint: string; armed?: boolean; testId?: string; drag?: QuickDrag; film?: string; onClick: () => void; onMenu?: (e: React.MouseEvent) => void; children?: React.ReactNode }> = ({ label, hint, armed, testId, drag, film, onClick, onMenu, children }) => {
	// A tile with a film shows what it does: a still, playing while the pointer (or the keyboard) is on it. The hint is its tooltip.
	const [on, setOn] = useState(false), shot = film ? previewOf(film) : null;
	return (
		<button className={`qe-tile${armed ? ' armed' : ''}${shot ? ' film' : ''}`} title={hint} data-testid={testId} draggable={!!drag} onClick={onClick} onContextMenu={onMenu}
			onMouseEnter={() => setOn(true)} onMouseLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)}
			onDragStart={(e) => { if (drag) { e.dataTransfer.setData('application/x-cls-quick', JSON.stringify(drag)); e.dataTransfer.effectAllowed = 'copy'; } }}>
			{shot ? <img className="qe-shot" src={on ? shot.moving : shot.still} alt="" loading="lazy" draggable={false} /> : children}
			<b>{label}</b>
			{shot ? null : <small>{hint}</small>}
		</button>
	);
};

/** One click gives every title, label, mark and caption of the sequence another look. */
const LOOKS: [string, string, string][] = [['launch', 'Launch film', 'Flat colour, tight type, soft landings: the look of the launch film'], ['footage-first', 'Classic', 'Bold outlined type that pops, in yellow and red'], ['terminal-noir', 'Terminal', 'Dark and orange, no outlines']];
const LookSwitch: React.FC = () => {
	const look = useEd((s) => (s.project?.sequences.find((q) => q.id === s.project!.activeSequence) ?? s.project?.sequences[0])?.look);
	if (!look) return null;
	return (
		<div className="qe-look" role="radiogroup" aria-label="Look of titles and graphics">
			{LOOKS.map(([id, name, hint]) => {
				const l = getLook(id), on = look === id;
				return (
					<button key={id} role="radio" aria-checked={on} className={on ? 'on' : ''} title={hint} data-testid={`look-${id}`} onClick={() => { if (!on) void useEd.getState().run([{ op: 'set_sequence', look: id }], `${name} look`); }}>
						<i style={{ background: l.background === '#000000' ? '#1b1b1d' : l.background, color: l.accent, fontFamily: `'${l.fontDisplay}'`, WebkitTextStroke: l.textStroke ? `3px ${l.strokeColor}` : undefined, paintOrder: 'stroke fill' }}>Aa</i>{name}
					</button>
				);
			})}
		</div>
	);
};

const QuickGroup: React.FC<{ id: string; title: string; open: Set<string>; toggle: (id: string) => void; forceOpen: boolean; count: number; children: React.ReactNode }> = ({ id, title, open, toggle, forceOpen, count, children }) => {
	if (!count) return null;
	const isOpen = forceOpen || open.has(id);
	return (
		<div className="qe-group">
			<div className="fx-row folder qe-sub" onClick={() => toggle(id)}><span className="fx-twisty">{isOpen ? '▾' : '▸'}</span><Icon name="folder" size={14} /> {title}</div>
			{isOpen ? <div className="qe-grid">{children}</div> : null}
		</div>
	);
};

export const QuickEffects: React.FC<{ q: string }> = ({ q }) => {
	const pick = useEd((s) => s.quickPick);
	const [open, setOpen] = useState<Set<string>>(() => new Set(['qe', 'qe-scenes', 'qe-cuts', 'qe-combos', 'qe-zoom', 'qe-fx', 'qe-text']));
	const [, bump] = useState(0);
	const [range, setRange] = useState<'all' | 'here' | 'next10'>('all');
	const [logos, setLogos] = useState<{ id: string; svg: string }[]>([]);
	const [role, setRole] = useState('whoosh');
	const [playing, setPlaying] = useState<string | null>(null);
	const audio = useRef<HTMLAudioElement | null>(null);
	const [szBusy, setSzBusy] = useState(false);
	const [szError, setSzError] = useState<string | null>(null);
	const [szProposals, setSzProposals] = useState<SmartZoomProposalUi[] | null>(null);
	const [szChecked, setSzChecked] = useState<Set<string>>(() => new Set());
	const ql = q.trim().toLowerCase();
	const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
	useEffect(() => {
		if (lib.loaded || lib.loading) return;
		lib.loading = true;
		void api.library().then((l) => { lib.sfx = l.sfx; lib.stickers = l.memes.memes; lib.loaded = true; bump((n) => n + 1); }).catch(() => { lib.loading = false; });
	}, []);
	useEffect(() => {
		if (!open.has('qe-logos') && !ql) return;
		const t = setTimeout(() => void api.icons(ql).then(setLogos).catch(() => setLogos([])), 180);
		return () => clearTimeout(t);
	}, [ql, open.has('qe-logos')]);
	const hit = (s: string) => !ql || s.toLowerCase().includes(ql);
	const armed = (t: Tile) => pick?.kind === 'tile' && pick.tile.id === t.id;
	const tiles = (list: Tile[]) => list.filter((t) => hit(`${t.label} ${t.hint}`));
	const tileEl = (t: Tile) => (
		<QuickTile key={t.id} film={t.id} label={t.label} hint={t.hint} armed={armed(t)} drag={{ kind: 'tile', id: t.id }} onClick={() => (armed(t) ? useEd.setState({ quickPick: null }) : void Q.tileClick(t))}>
			<QuickIcon id={t.id} />
		</QuickTile>
	);
	const combos = COMBOS.filter((c) => hit(`${c.label} ${c.hint} ${c.priority} combo sound`));
	const zoomTiles = Q.ZOOM_TILES.filter((z) => hit(`${z.label} ${z.hint}`));
	const punch = tiles(TRANSITION_TILES.filter((t) => t.special === 'zoom-punch'));
	const moments = tiles(TRANSITION_TILES.filter((t) => t.special !== 'zoom-punch'));
	const moods = Q.MOODS.filter((m) => hit(`${m} mood`));
	const caps = CAPTION_STYLES.filter((c) => hit(`${c.label} ${c.hint} captions`));
	const stickers = lib.stickers.filter((s) => hit(`${s.id} ${s.tags.join(' ')} sticker`)).slice(0, ql ? 60 : 36);
	const ideas = searchIdeas(ql, ql ? 60 : 48);
	const roles = [...new Set(lib.sfx.map((s) => s.role))];
	const sounds = ql ? lib.sfx.filter((s) => hit(`${s.role} ${s.id}`)).slice(0, 40) : lib.sfx.filter((s) => s.role === role);
	const play = (s: SfxItem) => {
		audio.current?.pause();
		if (playing === s.id) { setPlaying(null); return; }
		const a = new Audio(`/library/sfx/${s.file}`);
		audio.current = a;
		setPlaying(s.id);
		a.onended = () => setPlaying(null);
		void a.play();
	};
	const runNow = async (ops: SeqOp[] | string, note: string) => {
		if (typeof ops === 'string') { useEd.setState({ status: ops }); return; }
		const notes = await useEd.getState().run(ops, note);
		const id = notes.filter((n) => n.ok && n.id).map((n) => n.id!).pop();
		if (id) useEd.setState({ selection: [id] });
	};
	const ctx = () => { const st = useEd.getState(); const p = st.project!; return { p, seq: p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0], t: st.time }; };
	const previewSmartSubset = (list: SmartZoomProposalUi[] | null, checked: Set<string>) => {
		const st = useEd.getState();
		if (!list || !st.project) { st.preview(null); return; }
		const seq = st.project.sequences.find((s) => s.id === st.project!.activeSequence) ?? st.project.sequences[0];
		const chosen = list.filter((p) => checked.has(p.id));
		st.preview(chosen.length ? buildSmartZoomSubsetOps(st.project, seq, chosen) : null);
	};
	const runSmartZoom = async () => {
		const st = useEd.getState();
		const seq = seqNow();
		if (!st.dir || !seq || szBusy) return;
		setSzBusy(true);
		setSzError(null);
		try {
			const res = await fetch('/api/v2/smartzoom/propose', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ dir: st.dir, seq: seq.id }),
			});
			const data = (await res.json().catch(() => null)) as { proposals?: SmartZoomProposalUi[]; error?: string } | null;
			if (!res.ok || !data?.proposals) throw new Error(data?.error ?? `Smart zoom failed (${res.status})`);
			const nextSet = new Set(data.proposals.map((p) => p.id));
			setSzProposals(data.proposals);
			setSzChecked(nextSet);
			previewSmartSubset(data.proposals, nextSet);
		} catch (err) {
			setSzError(err instanceof Error ? err.message : String(err));
			st.preview(null);
		} finally {
			setSzBusy(false);
		}
	};
	const applySmartZoom = async () => {
		const st = useEd.getState();
		if (!st.project || !szProposals) return;
		const seq = st.project.sequences.find((s) => s.id === st.project!.activeSequence) ?? st.project.sequences[0];
		const chosen = szProposals.filter((p) => szChecked.has(p.id));
		if (!chosen.length) return;
		const ops = buildSmartZoomSubsetOps(st.project, seq, chosen);
		st.preview(null);
		await st.run(ops, `Smart zoom (${chosen.length})`);
		setSzProposals(null);
	};
	const cancelSmartZoom = () => {
		useEd.getState().preview(null);
		setSzProposals(null);
		setSzError(null);
	};
	const scenes = SCENE_TILES.filter((t) => hit(`${t.label} ${t.hint} ${t.group} film scene`));
	const cuts = CUT_TILES.filter((t) => hit(`${t.label} ${t.hint} cut transition`));
	const total = scenes.length + cuts.length + combos.length + zoomTiles.length + punch.length + tiles(EFFECT_TILES).length + tiles(ADD_TILES).length + moments.length + moods.length + caps.length + (ql ? ideas.length + logos.length + stickers.length + sounds.length : 3);
	if (!total) return null;
	const isOpen = open.has('qe') || !!ql;
	return (
		<div className="qe-root">
			<div className="fx-row folder qe-top" onClick={() => toggle('qe')}><span className="fx-twisty">{isOpen ? '▾' : '▸'}</span><Icon name="sparkle" size={14} /> Quick Effects</div>
			{isOpen ? (
				<div className="qe-body">
					{ql ? null : <LookSwitch />}
					{pick ? <div className="qe-armed">Draw on the Program Monitor… <button className="mbtn" onClick={() => useEd.setState({ quickPick: null })}>Cancel (Esc)</button></div> : null}
					<QuickGroup id="qe-scenes" title="Film Scenes (the launch video's effects)" open={open} toggle={toggle} forceOpen={!!ql} count={scenes.length}>
						{scenes.map((t) => { const on = pick?.kind === 'box' && pick.label === t.label; return <QuickTile key={t.id} testId={t.id} film={t.id} label={t.label} hint={t.hint} armed={on} drag={{ kind: 'scene', id: t.id }} onClick={() => (on ? useEd.setState({ quickPick: null }) : void sceneClick(t))} />; })}
					</QuickGroup>
					<QuickGroup id="qe-cuts" title="Cuts (on the cut nearest the playhead)" open={open} toggle={toggle} forceOpen={!!ql} count={cuts.length}>
						{cuts.map((t) => <QuickTile key={t.id} testId={t.id} film={t.id} label={t.label} hint={t.hint} drag={{ kind: 'cut', id: t.id }} onClick={() => void cutClick(t)} />)}
					</QuickGroup>
					<QuickGroup id="qe-combos" title="Combos (Motion + Sound)" open={open} toggle={toggle} forceOpen={!!ql} count={combos.length}>
						{combos.map((c) => {
							const on = pick?.kind === 'combo' && pick.combo.id === c.id;
							return (
								<QuickTile key={c.id} film={c.id} label={c.label} hint={c.hint} armed={on} drag={{ kind: 'combo', id: c.id }}
									onClick={() => (on ? useEd.setState({ quickPick: null }) : void Q.comboClick(c))}>
									<QuickIcon id={c.id} />
								</QuickTile>
							);
						})}
					</QuickGroup>
					<QuickGroup id="qe-zoom" title="Zoom & Focus" open={open} toggle={toggle} forceOpen={!!ql} count={zoomTiles.length + punch.length + 1}>
						{zoomTiles.map((z) => {
							const on = !!pick && pick.kind !== 'tile' && (pick.kind === z.pick.kind && (pick.kind !== 'focus' || (z.pick.kind === 'focus' && pick.effect === z.pick.effect)));
							return <QuickTile key={z.id} film={z.id} label={z.label} hint={z.hint} armed={on} onClick={() => useEd.setState(on ? { quickPick: null } : { quickPick: z.pick, status: z.id === 'label' ? 'Drag a box around the thing to label' : 'Drag a box on the Program Monitor' })}><QuickIcon id={z.id} /></QuickTile>;
						})}
						{punch.map(tileEl)}
						{hit('smart zoom auto offline speech ocr') ? (
							<QuickTile
								label={szBusy ? 'Scanning…' : 'Smart Zoom (Auto)'}
								hint="Matches speech to screen (offline)"
								testId="smartzoom-btn"
								armed={!!szProposals}
								onClick={() => void runSmartZoom()}
							>
								<Icon name="zoom" size={18} />
							</QuickTile>
						) : null}
						{szError ? <div className="dlg-error qe-note">{szError}</div> : null}
						{szProposals ? (
							<div className="sz-preview qe-note" data-testid="smartzoom-preview">
								<div className="sz-head">
									<b>Smart Zoom Preview ({szProposals.length})</b>
									<span className="dim">Offline alignment</span>
								</div>
								{szProposals.length === 0 ? (
									<div className="dim" style={{ padding: '4px 0' }}>No high-confidence speech-to-OCR cues matched between scrolls.</div>
								) : (
									<div className="sz-list">
										{szProposals.map((p) => {
											const checked = szChecked.has(p.id);
											const fps = seqNow()?.fps ?? 30;
											return (
												<label key={p.id} className="sz-row">
													<input
														type="checkbox"
														checked={checked}
														onChange={() => {
															const next = new Set(szChecked);
															if (next.has(p.id)) next.delete(p.id); else next.add(p.id);
															setSzChecked(next);
															previewSmartSubset(szProposals, next);
														}}
													/>
													<span className="sz-tc info-tc">{tc(p.seqStart, fps)}</span>
													<span className="sz-txt" title={`${p.cueText} -> ${p.targetText}`}>{p.targetText}</span>
													<span className="dim sz-sc">{Math.round(p.score * 100)}%</span>
													<button
														type="button"
														className="mbtn"
														title="Jump playhead to preview frame"
														onClick={(e) => {
															e.preventDefault();
															useEd.getState().seek(p.seqStart + 0.35);
															useEd.setState({ time: p.seqStart + 0.35 });
														}}
													>
														<Icon name="goIn" size={11} />
													</button>
												</label>
											);
										})}
									</div>
								)}
								<div className="sz-foot">
									<button type="button" className="btn" onClick={cancelSmartZoom}>Cancel</button>
									<button type="button" className="btn primary" data-testid="smartzoom-apply-btn" disabled={szChecked.size === 0} onClick={() => void applySmartZoom()}>
										Apply ({szChecked.size})
									</button>
								</div>
							</div>
						) : null}
					</QuickGroup>
					<QuickGroup id="qe-fx" title="Highlights & Callouts" open={open} toggle={toggle} forceOpen={!!ql} count={tiles(EFFECT_TILES).length}>{tiles(EFFECT_TILES).map(tileEl)}</QuickGroup>
					<QuickGroup id="qe-text" title="Text & Graphics" open={open} toggle={toggle} forceOpen={!!ql} count={tiles(ADD_TILES).length}>{tiles(ADD_TILES).map(tileEl)}</QuickGroup>
					<QuickGroup id="qe-moments" title="Transitions & Moments" open={open} toggle={toggle} forceOpen={!!ql} count={moments.length}>{moments.map(tileEl)}</QuickGroup>
					<QuickGroup id="qe-moods" title="Moods" open={open} toggle={toggle} forceOpen={!!ql} count={moods.length}>
						{moods.map((m) => <QuickTile key={m} film={`mood-${m}`} label={m[0].toUpperCase() + m.slice(1)} hint="1.2 s at the playhead" drag={{ kind: 'mood', id: m }} onClick={() => { const { p, seq, t } = ctx(); void runNow(Q.moodOps(p, seq, m, t), `Mood ${m}`); }}><QuickIcon id={m} /></QuickTile>)}
					</QuickGroup>
					<QuickGroup id="qe-caps" title="Captions" open={open} toggle={toggle} forceOpen={!!ql} count={caps.length}>
						<div className="qe-chips">{([['all', 'Whole video'], ['here', 'From playhead'], ['next10', 'Next 10 s']] as const).map(([k, l]) => <span key={k} className={`qe-chip${range === k ? ' on' : ''}`} onClick={() => setRange(k)}>{l}</span>)}</div>
						{caps.map((c) => <QuickTile key={c.id} film={`cap-${c.id}`} label={c.label} hint={c.hint} onClick={() => { const { p, seq } = ctx(); const ops = Q.captionOps(p, seq, c.props, range); void runNow(typeof ops === 'string' || !c.box ? ops : ops.map((o) => (o.op === 'add_clip' && o.component ? { ...o, component: { ...o.component, box: { ...c.box, rotation: 0 } } } : o)), `Captions: ${c.label}`); }}><QuickIcon id={c.id} /></QuickTile>)}
					</QuickGroup>
					<QuickGroup id="qe-ideas" title="Pictures for ideas" open={open} toggle={toggle} forceOpen={!!ql && ideas.length > 0} count={ideas.length}>
						{!ql ? <div className="qe-note dim">Drawings that draw themselves: wifi, bug, deadline, idea… Search for a word, or select it in the Text panel to put its picture exactly on it.</div> : null}
						{ideas.map((i) => <button key={i.id} className="qe-thumb idea" title={`${i.words.slice(0, 5).join(', ')}: click to add at the playhead`} draggable onDragStart={(e) => e.dataTransfer.setData('application/x-cls-quick', JSON.stringify({ kind: 'idea', id: i.id }))} onClick={() => void Q.addLibrary('idea', i.id)}><span dangerouslySetInnerHTML={{ __html: ideaSvg(i) }} /><small>{i.words[0]}</small></button>)}
					</QuickGroup>
					<QuickGroup id="qe-logos" title="Logos" open={open} toggle={toggle} forceOpen={!!ql && logos.length > 0} count={ql ? logos.length : 1}>
						{!ql ? <div className="qe-note dim">Type in the search box above to find any of 3,000 logos (python, vscode, linux…). Click adds at the playhead; drag onto the Program Monitor to place.</div> : null}
						{logos.map((r) => <button key={r.id} className="qe-thumb" title={`${r.id}: click to add at the playhead`} draggable onDragStart={(e) => e.dataTransfer.setData('application/x-cls-quick', JSON.stringify({ kind: 'icon', id: r.id }))} onClick={() => void Q.addLibrary('icon', r.id)}><span dangerouslySetInnerHTML={{ __html: r.svg }} /><small>{r.id}</small></button>)}
					</QuickGroup>
					<QuickGroup id="qe-stickers" title="Stickers" open={open} toggle={toggle} forceOpen={!!ql && stickers.length > 0} count={stickers.length || (!lib.loaded ? 1 : 0)}>
						{stickers.map((m) => <button key={m.id} className="qe-thumb" title={`${m.id}: click to add at the playhead`} draggable onDragStart={(e) => e.dataTransfer.setData('application/x-cls-quick', JSON.stringify({ kind: 'sticker', id: m.id }))} onClick={() => void Q.addLibrary('sticker', m.id)}><img src={`/library/memes/${m.file}`} alt={m.id} loading="lazy" /><small>{m.id}</small></button>)}
					</QuickGroup>
					<QuickGroup id="qe-sounds" title="Sounds" open={open} toggle={toggle} forceOpen={!!ql && sounds.length > 0} count={sounds.length || (!lib.loaded ? 1 : 0)}>
						{!ql ? <div className="qe-chips">{roles.map((r) => <span key={r} className={`qe-chip${r === role ? ' on' : ''}`} onClick={() => setRole(r)}>{r.replace('_', ' ')}</span>)}</div> : null}
						{sounds.map((s) => (
							<div key={s.id} className="qe-sound" draggable onDragStart={(e) => e.dataTransfer.setData('application/x-cls-quick', JSON.stringify({ kind: 'sfx', id: s.id }))}>
								<button className="mbtn" title="Audition" onClick={() => play(s)}><Icon name={playing === s.id ? 'pause' : 'play'} size={12} /></button>
								<span className="grow">{s.id.split('-').slice(2).join('-') || s.role} <i className="dim">{s.duration.toFixed(2)} s</i></span>
								<button className="mbtn" title="Add at the playhead" onClick={() => void Q.addLibrary('sfx', s.id)}><Icon name="plus" size={12} /></button>
							</div>
						))}
					</QuickGroup>
				</div>
			) : null}
		</div>
	);
};

/** A quick-effect drag payload dropped at a time (and, on the Program Monitor, a point in % of the frame). */
export async function dropQuick(raw: string, at: number, point?: { x: number; y: number }) {
	const d = JSON.parse(raw) as QuickDrag;
	if (d.kind === 'scene') { await sceneDrop(d.id, at); return; }
	if (d.kind === 'cut') { const t = cutTile(d.id); if (t) await cutClick(t, at); return; }
	if (d.kind === 'tile') { const t = ALL_TILES.find((x) => x.id === d.id); if (t) await Q.dropTile(t, at, point); return; }
	if (d.kind === 'combo') { const c = COMBO_BY_ID[d.id]; if (c) await Q.dropCombo(c, at, point); return; }
	if (d.kind === 'mood') { const st = useEd.getState(); const p = st.project!; const seq = p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0]; await st.run(Q.moodOps(p, seq, d.id, at), `Mood ${d.id}`); return; }
	if (d.kind === 'idea' || d.kind === 'icon' || d.kind === 'sticker' || d.kind === 'sfx') await Q.addLibrary(d.kind, d.id, at, point);
}
