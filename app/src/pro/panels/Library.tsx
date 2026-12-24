/** The tools, and the Effects panel: tiles that show what they do, then every effect and transition by name. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EFFECTS, TRANSITIONS, type EffectDef, type TransitionDef } from '@cls/engine/src/seq/defs';
import { activeSequence, type Project, type Sequence } from '@cls/engine/src/seq/schema';
import { getLook } from '@cls/engine/src/look/index';
import { applySeqOps, type SeqOp } from '../../../shared/seqops';
import { CUT_TILES, cutTile } from '../../../shared/cuts';
import { ideaSvg, searchIdeas } from '../../../shared/ideas';
import { SCENE_TILES } from '../../../shared/scenes';
import { api, type SfxItem, type Sticker } from '../../api';
import { TOOL_NAMES } from '../commands';
import { COMBOS, COMBO_BY_ID } from '../combos';
import { Icon, Twisty, type IconName } from '../icons';
import { effectTileOps, LIGHT_TILES, tileTargets, type EffectTile } from '../../../shared/effect-tiles';
import { previewOf } from '../previews';
import * as Q from '../quick';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES, type Tile } from '../quick';
import { QuickIcon } from '../quickIcons';
import { cutClick, sceneClick, sceneDrop } from '../scenes';
import { findClip, post2, reason, savePref, seqNow, tc, useEd, type Tool } from '../store';
import { openMenu, Strip } from '../ui';

// ------------------------------------------------------------------ tools
/** A line between those that choose, those that cut, and those that draw or look around. */
const TOOLS: ({ tool: Tool; icon: IconName; key: string } | null)[] = [
	{ tool: 'select', icon: 'select', key: 'V' }, { tool: 'track-fwd', icon: 'trackFwd', key: 'A' }, { tool: 'track-back', icon: 'trackBack', key: 'Shift+A' }, null,
	{ tool: 'razor', icon: 'razor', key: 'C' }, { tool: 'ripple', icon: 'ripple', key: 'B' }, { tool: 'roll', icon: 'roll', key: 'N' }, { tool: 'rate', icon: 'rate', key: 'R' }, { tool: 'slip', icon: 'slip', key: 'Y' }, { tool: 'slide', icon: 'slide', key: 'U' }, { tool: 'pen', icon: 'pen', key: 'P' }, null,
	{ tool: 'type', icon: 'type', key: 'T' }, { tool: 'rect', icon: 'rect', key: '' }, { tool: 'ellipse', icon: 'ellipse', key: '' }, null,
	{ tool: 'hand', icon: 'hand', key: 'H' }, { tool: 'zoom', icon: 'zoom', key: 'Z' },
];
export const ToolsPanel: React.FC = () => {
	const tool = useEd((s) => s.tool);
	return <div className="tools-panel" role="toolbar" aria-label="Tools" aria-orientation="vertical">{TOOLS.map((t, i) => t ? <button key={t.tool} type="button" aria-pressed={tool === t.tool} className={`tool-btn${tool === t.tool ? ' on' : ''}`} title={`${TOOL_NAMES[t.tool]}${t.key ? ` (${t.key})` : ''}`} onClick={() => useEd.setState({ tool: t.tool, focus: 'timeline' })}><Icon name={t.icon} /></button> : <hr key={i} />)}</div>;
};

// ------------------------------------------------------------------ every effect and transition
export const defaultTransition = (kind: 'video' | 'audio') => { const usual = kind === 'video' ? 'cross_dissolve' : 'constant_power'; try { return localStorage.getItem(`cls.defTrans.${kind}`) ?? usual; } catch { return usual; } };

interface Node { key: string; label: string; children?: Node[]; effect?: EffectDef; transition?: TransitionDef }
function tree(): Node[] {
	const group = <T extends { category: string }>(list: T[], prefix: string, make: (x: T) => Node): Node[] => [...new Set(list.map((x) => x.category))].sort().map((c) => ({ key: `${prefix}/${c}`, label: c, children: list.filter((x) => x.category === c).map(make).sort((a, b) => a.label.localeCompare(b.label)) }));
	const fx = (kind: string, prefix: string) => group(EFFECTS.filter((e) => e.kind === kind && !e.fixed), prefix, (e) => ({ key: e.type, label: e.name, effect: e })), tr = (kind: string, prefix: string) => group(TRANSITIONS.filter((t) => t.kind === kind), prefix, (t) => ({ key: t.type, label: t.name, transition: t }));
	return [{ key: 'veffects', label: 'All video effects', children: fx('video', 've') }, { key: 'vtrans', label: 'All video transitions', children: tr('video', 'vt') }, { key: 'aeffects', label: 'All sound effects', children: fx('audio', 'ae') }, { key: 'atrans', label: 'All sound transitions', children: tr('audio', 'at') }];
}
/** What is folded open is remembered: nobody opens the same groups every morning. */
const FIRST_OPEN = ['qe-scenes', 'qe-cuts', 'qe-combos', 'qe-zoom'];
const openAtStart = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem('cls.fxopen') ?? 'null') as string[] ?? FIRST_OPEN); } catch { return new Set(FIRST_OPEN); } };

export const EffectsPanel: React.FC = () => {
	const [q, setQ] = useState(''), [open, setOpen] = useState(openAtStart), [, again] = useState(0), nodes = useMemo(tree, []), ql = q.trim().toLowerCase();
	const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); savePref('fxopen', [...n]); return n; });
	const match = (n: Node): boolean => !ql || n.label.toLowerCase().includes(ql) || !!n.children?.some(match);
	const apply = (n: Node) => {
		const st = useEd.getState(), seq = seqNow();
		if (!seq) return;
		if (n.effect) { if (!st.selection.length) st.set({ status: 'Select a clip first, or drag the effect onto one' }); else void st.run([{ op: 'add_effect', ids: st.selection, type: n.effect.type }], `Apply ${n.effect.name}`); return; }
		const ids = st.selection.filter((id) => findClip(seq, id)?.track.kind === n.transition!.kind);
		if (!ids.length) st.set({ status: `Select a ${n.transition!.kind === 'video' ? 'video clip' : 'sound'} first, or drag the transition onto a cut` });
		else void st.run(ids.map((id) => ({ op: 'set_transition' as const, id, side: 'in' as const, type: n.transition!.type, duration: 1 })), `Apply ${n.transition!.name}`);
	};
	const row = (n: Node, depth: number): React.ReactNode => {
		if (!match(n)) return null;
		if (n.children) { const isOpen = open.has(n.key) || !!ql; return <div key={n.key}><div className={`fx-row folder${depth ? '' : ' top'}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => toggle(n.key)}><Twisty open={isOpen} />{n.label}</div>{isOpen ? n.children.map((c) => row(c, depth + 1)) : null}</div>; }
		const usual = n.transition && defaultTransition(n.transition.kind) === n.transition.type;
		return (
			<div key={n.key} className="fx-row item" style={{ paddingLeft: 8 + depth * 14 + 18 }} draggable title={(n.effect ?? n.transition)?.description} onDoubleClick={() => apply(n)}
				onDragStart={(e) => { e.dataTransfer.setData(n.effect ? 'application/x-cls-effect' : 'application/x-cls-transition', n.key); e.dataTransfer.effectAllowed = 'copy'; }}
				onContextMenu={(e) => openMenu(e, [{ label: 'Apply to the Selected Clips', run: () => apply(n) }, ...(n.transition ? [{ label: 'Use It for Ctrl+D', checked: !!usual, run: () => { localStorage.setItem(`cls.defTrans.${n.transition!.kind}`, n.transition!.type); again((x) => x + 1); useEd.setState({ status: `${n.transition!.name} is what Ctrl+D adds now` }); } }] : [])])}>
				{n.label}
				{n.effect?.exportOnly ? <span className="fx-tag" title="Can be seen in the export, not in the preview">in the export</span> : null}
				{n.effect?.adjustment ? <span className="fx-tag" title="Put it on an adjustment layer to change everything below">for a layer</span> : null}
				{usual ? <span className="fx-tag def" title="This is what Ctrl+D adds">Ctrl+D</span> : null}
			</div>
		);
	};
	const rows = nodes.map((n) => row(n, 0));
	return (
		<div className="effects-panel">
			<div className="fx-search"><Icon name="search" size={13} /><input type="search" placeholder="Zoom, wifi, blur, applause…" aria-label="Find an effect, a picture, a logo or a sound" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLElement).blur(); } }} /></div>
			<div className="fx-tree"><QuickEffects q={q} open={open} toggle={toggle} />{rows}</div>
		</div>
	);
};

// ------------------------------------------------------------------ tiles
type QuickDrag = { kind: 'tile' | 'combo' | 'mood' | 'idea' | 'icon' | 'sticker' | 'sfx' | 'scene' | 'cut' | 'fx'; id: string };
export const ALL_TILES: Tile[] = [...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES];
const lib = { sfx: [] as SfxItem[], stickers: [] as Sticker[], loaded: false, loading: false };
const dragging = (d: QuickDrag) => (e: React.DragEvent) => { e.dataTransfer.setData('application/x-cls-quick', JSON.stringify(d)); e.dataTransfer.effectAllowed = 'copy'; };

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

/** A tile shows what it does: a still, that plays while the pointer (or the keyboard) is on it. */
const QuickTile: React.FC<{ label: string; hint: string; armed?: boolean; testId?: string; drag?: QuickDrag; film?: string; onClick: () => void; children?: React.ReactNode }> = ({ label, hint, armed, testId, drag, film, onClick, children }) => {
	const [on, setOn] = useState(false), shot = film ? previewOf(film) : null;
	return (
		<button type="button" className={`qe-tile${armed ? ' armed' : ''}`} title={hint} data-testid={testId} draggable={!!drag} onClick={onClick} onMouseEnter={() => setOn(true)} onMouseLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onDragStart={drag ? dragging(drag) : undefined}>
			{shot ? <img className="qe-shot" src={on ? shot.moving : shot.still} alt="" loading="lazy" decoding="async" draggable={false} /> : children}
			<b>{label}</b>
		</button>
	);
};

/** One click gives every title, label, mark and caption of the sequence another look. */
const LOOKS: [string, string, string][] = [['launch', 'Launch film', 'Flat color, tight type, soft landings'], ['footage-first', 'Classic', 'Bold outlined type that pops, in yellow and red'], ['terminal-noir', 'Terminal', 'Dark and orange, no outlines']];
const LookSwitch: React.FC = () => {
	const look = useEd((s) => (s.project ? activeSequence(s.project).look : undefined));
	if (!look) return null;
	return (
		<div className="qe-look" role="radiogroup" aria-label="Look of titles and graphics">{LOOKS.map(([id, name, hint]) => { const l = getLook(id), on = look === id; return (
			<button key={id} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} title={hint} data-testid={`look-${id}`} onClick={() => { if (!on) void useEd.getState().run([{ op: 'set_sequence', look: id }], `${name} look`); }}>
				<i style={{ background: l.background === '#000000' ? '#1b1b1d' : l.background, color: l.accent, fontFamily: `'${l.fontDisplay}'`, WebkitTextStroke: l.textStroke ? `3px ${l.strokeColor}` : undefined, paintOrder: 'stroke fill' }}>Aa</i>{name}
			</button>
		); })}</div>
	);
};

const QuickEffects: React.FC<{ q: string; open: Set<string>; toggle: (id: string) => void }> = ({ q, open, toggle }) => {
	const pick = useEd((s) => s.quickPick), [, bump] = useState(0), [range, setRange] = useState<'all' | 'here' | 'next10'>('all'), [logos, setLogos] = useState<{ id: string; svg: string }[]>([]), [role, setRole] = useState('whoosh'), [playing, setPlaying] = useState<string | null>(null), audio = useRef<HTMLAudioElement | null>(null), ql = q.trim().toLowerCase(), wantLogos = open.has('qe-logos') || !!ql;
	useEffect(() => {
		if (lib.loaded || lib.loading) return;
		lib.loading = true;
		void api.library().then((l) => { lib.sfx = l.sfx; lib.stickers = l.memes.memes; lib.loaded = true; bump((n) => n + 1); }).catch(() => undefined).finally(() => { lib.loading = false; });
	}, []);
	useEffect(() => { if (!wantLogos) return; let here = true; const t = setTimeout(() => void api.icons(ql).then((l) => { if (here) setLogos(l); }, () => { if (here) setLogos([]); }), 180); return () => { here = false; clearTimeout(t); }; }, [ql, wantLogos]);
	useEffect(() => () => audio.current?.pause(), []);
	const set = useEd.setState, hit = (s: string) => !ql || s.toLowerCase().includes(ql), off = () => set({ quickPick: null }), armed = (t: Tile) => pick?.kind === 'tile' && pick.tile.id === t.id, tiles = (list: Tile[]) => list.filter((t) => hit(`${t.label} ${t.hint}`));
	const tile = (t: Tile) => <QuickTile key={t.id} film={t.id} label={t.label} hint={t.hint} armed={armed(t)} drag={{ kind: 'tile', id: t.id }} onClick={() => (armed(t) ? off() : void Q.tileClick(t))}><QuickIcon id={t.id} /></QuickTile>;
	const play = (s: SfxItem) => { audio.current?.pause(); if (playing === s.id) { setPlaying(null); return; } const a = new Audio(`/library/sfx/${s.file}`); audio.current = a; setPlaying(s.id); a.onended = a.onerror = () => setPlaying(null); void a.play().catch(() => setPlaying(null)); };
	const add = async (ops: SeqOp[] | string, note: string) => { if (typeof ops === 'string') { set({ status: ops }); return; } const notes = await useEd.getState().run(ops, note), id = notes.findLast((n) => n.ok && n.id)?.id; if (id) set({ selection: [id] }); };
	const ctx = () => { const st = useEd.getState(), p = st.project; return p ? { p, seq: activeSequence(p), t: st.time } : null; };

	const scenes = SCENE_TILES.filter((t) => hit(`${t.label} ${t.hint} ${t.group} film scene`)), cuts = CUT_TILES.filter((t) => hit(`${t.label} ${t.hint} cut transition`)), light = LIGHT_TILES.filter((t) => hit(`${t.label} ${t.hint} effect light lens film`)), combos = COMBOS.filter((c) => hit(`${c.label} ${c.hint} ${c.priority} combo sound`)), zooms = Q.ZOOM_TILES.filter((z) => hit(`${z.label} ${z.hint}`)), punch = tiles(TRANSITION_TILES.filter((t) => t.special === 'zoom-punch')), moments = tiles(TRANSITION_TILES.filter((t) => t.special !== 'zoom-punch')), marks = tiles(EFFECT_TILES), words = tiles(ADD_TILES), smart = hit('smart zoom auto offline speech ocr');
	const moods = Q.MOODS.filter((m) => hit(`${m} mood`)), caps = CAPTION_STYLES.filter((c) => hit(`${c.label} ${c.hint} captions`)), stickers = lib.stickers.filter((s) => hit(`${s.id} ${s.tags.join(' ')} sticker`)).slice(0, ql ? 60 : 36), ideas = searchIdeas(ql, ql ? 60 : 48), roles = [...new Set(lib.sfx.map((s) => s.role))], sounds = ql ? lib.sfx.filter((s) => hit(`${s.role} ${s.id}`)).slice(0, 40) : lib.sfx.filter((s) => s.role === role);
	const group = (id: string, title: string, n: number, body: () => React.ReactNode, note?: string) => { if (!n) return null; const isOpen = open.has(id) || !!ql; return <section key={id} className="qe-group"><div className="fx-row folder qe-sub" title={note} onClick={() => toggle(id)}><Twisty open={isOpen} />{title}</div>{isOpen ? <div className="qe-grid">{body()}</div> : null}</section>; };
	const small = (kind: 'idea' | 'icon' | 'sticker', id: string, name: string, title: string, look: React.ReactNode) => <button key={id} type="button" className={`qe-thumb${kind === 'idea' ? ' idea' : ''}`} title={`${title}. A click adds it at the playhead.`} draggable onDragStart={dragging({ kind, id })} onClick={() => void Q.addLibrary(kind, id)}>{look}<small>{name}</small></button>;
	const range3 = [['all', 'Whole video'], ['here', 'From the playhead'], ['next10', 'Next 10 seconds']] as const;
	return (
		<>
			{ql ? null : <LookSwitch />}
			{pick ? <div className="qe-armed">Now show where in the picture<button type="button" className="btn mini" onClick={off}>Cancel</button></div> : null}
			{group('qe-scenes', 'Film scenes', scenes.length, () => scenes.map((t) => { const on = pick?.kind === 'box' && pick.label === t.label; return <QuickTile key={t.id} testId={t.id} film={t.id} label={t.label} hint={t.hint} armed={on} drag={{ kind: 'scene', id: t.id }} onClick={() => (on ? off() : void sceneClick(t))} />; }), 'The scenes of the launch film, with your words and pictures in them')}
			{group('qe-cuts', 'Cuts', cuts.length, () => cuts.map((t) => <QuickTile key={t.id} testId={t.id} film={t.id} label={t.label} hint={t.hint} drag={{ kind: 'cut', id: t.id }} onClick={() => void cutClick(t)} />), 'They go onto the cut nearest to the playhead')}
			{group('qe-light', 'Light, lens and film', light.length, () => light.map((t) => <QuickTile key={t.id} testId={t.id} film={t.id} label={t.label} hint={t.hint} drag={{ kind: 'fx', id: t.id }} onClick={() => void effectClick(t)} />), 'They go onto the selected clip, or onto the picture at the playhead. A second click takes them off.')}
			{group('qe-combos', 'Moves with sound', combos.length, () => combos.map((c) => { const on = pick?.kind === 'combo' && pick.combo.id === c.id; return <QuickTile key={c.id} film={c.id} label={c.label} hint={c.hint} armed={on} drag={{ kind: 'combo', id: c.id }} onClick={() => (on ? off() : void Q.comboClick(c))}><QuickIcon id={c.id} /></QuickTile>; }))}
			{group('qe-zoom', 'Zoom', zooms.length + punch.length + (smart ? 1 : 0), () => <>
				{zooms.map((z) => { const on = !!pick && pick.kind !== 'tile' && pick.kind === z.pick.kind && (pick.kind !== 'focus' || (z.pick.kind === 'focus' && pick.effect === z.pick.effect)); return <QuickTile key={z.id} film={z.id} label={z.label} hint={z.hint} armed={on} onClick={() => set(on ? { quickPick: null } : { quickPick: z.pick, status: z.id === 'label' ? 'Drag a box around the thing to label' : 'Drag a box in the picture' })}><QuickIcon id={z.id} /></QuickTile>; })}
				{punch.map(tile)}
				{smart ? <SmartZoom /> : null}
			</>)}
			{group('qe-fx', 'Marks', marks.length, () => marks.map(tile))}
			{group('qe-text', 'Words and graphics', words.length, () => words.map(tile))}
			{group('qe-moments', 'Moments', moments.length, () => moments.map(tile))}
			{group('qe-moods', 'Moods', moods.length, () => moods.map((m) => <QuickTile key={m} film={`mood-${m}`} label={m[0].toUpperCase() + m.slice(1)} hint="1.2 seconds at the playhead" drag={{ kind: 'mood', id: m }} onClick={() => { const c = ctx(); if (c) void add(Q.moodOps(c.p, c.seq, m, c.t), `Mood ${m}`); }}><QuickIcon id={m} /></QuickTile>))}
			{group('qe-caps', 'Captions', caps.length, () => <>
				<div className="qe-chips">{range3.map(([k, l]) => <button key={k} type="button" className={`qe-chip${range === k ? ' on' : ''}`} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}</div>
				{caps.map((c) => <QuickTile key={c.id} film={`cap-${c.id}`} label={c.label} hint={c.hint} onClick={() => { const x = ctx(); if (!x) return; const ops = Q.captionOps(x.p, x.seq, c.props, range); void add(typeof ops === 'string' || !c.box ? ops : ops.map((o) => (o.op === 'add_clip' && o.component ? { ...o, component: { ...o.component, box: { ...c.box, rotation: 0 } } } : o)), `Captions: ${c.label}`); }}><QuickIcon id={c.id} /></QuickTile>)}
			</>)}
			{group('qe-ideas', 'Drawings', ideas.length, () => <>{ql ? null : <div className="qe-note dim">They draw themselves: wifi, bug, deadline, idea. Select a word in the Text panel to put its picture exactly on it.</div>}{ideas.map((i) => small('idea', i.id, i.words[0], i.words.slice(0, 5).join(', '), <span dangerouslySetInnerHTML={{ __html: ideaSvg(i) }} />))}</>)}
			{group('qe-logos', 'Logos', ql ? logos.length : 1, () => <>{ql ? null : <div className="qe-note dim">Type a name above: python, linux, any of 3,000.</div>}{logos.map((r) => small('icon', r.id, r.id, r.id, <span dangerouslySetInnerHTML={{ __html: r.svg }} />))}</>)}
			{group('qe-stickers', 'Stickers', stickers.length, () => stickers.map((m) => small('sticker', m.id, m.id, m.id, <img src={`/library/memes/${m.file}`} alt="" loading="lazy" draggable={false} />)))}
			{group('qe-sounds', 'Sounds', sounds.length, () => <>
				{ql ? null : <div className="qe-chips">{roles.map((r) => <button key={r} type="button" className={`qe-chip${r === role ? ' on' : ''}`} aria-pressed={r === role} onClick={() => setRole(r)}>{r.replace('_', ' ')}</button>)}</div>}
				{sounds.map((s) => <div key={s.id} className="qe-sound" draggable onDragStart={dragging({ kind: 'sfx', id: s.id })}><button type="button" className="mbtn" title={playing === s.id ? 'Stop' : 'Listen'} onClick={() => play(s)}><Icon name={playing === s.id ? 'pause' : 'play'} size={12} /></button><span className="grow">{s.id.split('-').slice(2).join(' ') || s.role} <i className="dim">{s.duration.toFixed(1)} s</i></span><button type="button" className="mbtn" title="Add at the playhead" onClick={() => void Q.addLibrary('sfx', s.id)}><Icon name="plus" size={12} /></button></div>)}
			</>)}
		</>
	);
};

/** Reads the screen and the voice, and proposes a zoom wherever something that is said can be seen. */
const SmartZoom: React.FC = () => {
	const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [found, setFound] = useState<SmartZoomProposalUi[] | null>(null), [on, setOn] = useState<Set<string>>(new Set()), S = useEd.getState, fps = seqNow()?.fps ?? 30;
	const ops = (list: SmartZoomProposalUi[], keep: Set<string>) => { const p = S().project, own = list.filter((x) => keep.has(x.id)); return p && own.length ? buildSmartZoomSubsetOps(p, activeSequence(p), own) : null; };
	const show = (list: SmartZoomProposalUi[], keep: Set<string>) => { setOn(keep); S().preview(ops(list, keep)); };
	const close = () => { S().preview(null); setFound(null); setErr(null); };
	useEffect(() => () => { if (found) S().preview(null); }, [found]);
	const look = async () => {
		const { dir } = S(), seq = seqNow();
		if (!dir || !seq || busy) return;
		if (found) { close(); return; }
		setBusy(true); setErr(null);
		try { const r = await post2<{ proposals: SmartZoomProposalUi[] }>('/api/v2/smartzoom/propose', { dir, seq: seq.id }); setFound(r.proposals); show(r.proposals, new Set(r.proposals.map((p) => p.id))); } catch (e) { setErr(reason(e)); S().preview(null); }
		setBusy(false);
	};
	const apply = async () => { const o = found && ops(found, on); if (!o) return; setFound(null); await S().run(o, on.size === 1 ? 'A zoom' : `${on.size} zooms`); };
	return (
		<>
			<QuickTile label={busy ? 'Reading the screen…' : 'Find zooms'} hint="Finds what you talk about on the screen and proposes a zoom there. Nothing leaves this PC." testId="smartzoom-btn" armed={!!found} onClick={() => void look()}><span className="qe-plain"><Icon name="zoom" size={22} /></span></QuickTile>
			{busy ? <div className="qe-note"><Strip label="Reading the screen" /></div> : null}
			{err ? <div className="dlg-error qe-note">{err}</div> : null}
			{found ? (
				<div className="sz-preview qe-note" data-testid="smartzoom-preview">
					{found.length ? <><div className="sz-head"><b>{found.length === 1 ? 'One place' : `${found.length} places`} to zoom to</b></div><div className="sz-list">{found.map((p) => (
						<label key={p.id} className="sz-row"><input type="checkbox" checked={on.has(p.id)} onChange={() => { const n = new Set(on); if (!n.delete(p.id)) n.add(p.id); show(found, n); }} /><span className="sz-tc">{tc(p.seqStart, fps).slice(3, 8)}</span><span className="sz-txt" title={`You say “${p.cueText}”`}>{p.targetText}</span><button type="button" className="mbtn" title="Look at it" onClick={(e) => { e.preventDefault(); S().seek(p.seqStart + 0.35); }}><Icon name="goIn" size={12} /></button></label>
					))}</div></> : <div className="dim">Nothing you say could be found on the screen.</div>}
					<div className="sz-foot"><button type="button" className="btn mini" onClick={close}>{found.length ? 'Cancel' : 'Close'}</button>{found.length ? <button type="button" className="btn primary mini" data-testid="smartzoom-apply-btn" disabled={!on.size} onClick={() => void apply()}>Add {on.size === 1 ? 'one zoom' : `${on.size} zooms`}</button> : null}</div>
				</div>
			) : null}
		</>
	);
};

/** An effect tile: onto the selection, onto the clip it is dropped on, or onto the picture at the playhead. A second click takes it off. */
async function effectClick(tile: EffectTile, at?: number, onto?: string) {
	const st = useEd.getState(), p = st.project, seq = p && activeSequence(p);
	if (!p || !seq) return;
	const on = tileTargets(p, seq, tile, at ?? st.time, onto ? [onto] : at === undefined ? st.selection : []), ops = effectTileOps(tile, on);
	if (!ops.length) { st.set({ status: `${tile.label} goes onto a picture. Select a clip, or put the playhead on one.` }); return; }
	const off = ops.every((o) => o.op === 'remove_effect');
	await st.run(ops, `${off ? 'Remove' : 'Add'} ${tile.label}`);
	if (!off && !st.selection.length) st.set({ selection: on.map((c) => c.id) }); // (its values can be changed right away)
}

/** A quick-effect drag payload dropped at a time (and, on the Program Monitor, a point in % of the frame). */
export async function dropQuick(raw: string, at: number, point?: { x: number; y: number }, onto?: string) {
	const d = JSON.parse(raw) as QuickDrag;
	if (d.kind === 'scene') { await sceneDrop(d.id, at); return; }
	if (d.kind === 'cut') { const t = cutTile(d.id); if (t) await cutClick(t, at); return; }
	if (d.kind === 'fx') { const t = LIGHT_TILES.find((x) => x.id === d.id); if (t) await effectClick(t, at, onto); return; }
	if (d.kind === 'tile') { const t = ALL_TILES.find((x) => x.id === d.id); if (t) await Q.dropTile(t, at, point); return; }
	if (d.kind === 'combo') { const c = COMBO_BY_ID[d.id]; if (c) await Q.dropCombo(c, at, point); return; }
	if (d.kind === 'mood') { const st = useEd.getState(), p = st.project; if (p) await st.run(Q.moodOps(p, activeSequence(p), d.id, at), `Mood ${d.id}`); return; }
	if (d.kind === 'idea' || d.kind === 'icon' || d.kind === 'sticker' || d.kind === 'sfx') await Q.addLibrary(d.kind, d.id, at, point);
}
