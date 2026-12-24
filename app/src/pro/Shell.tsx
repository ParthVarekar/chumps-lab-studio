/**
 * The window: a bar on top (menus, the project, what to do with it), the panels in the middle, and a bar at the bottom with
 * what happened and the workspaces. Without a project it shows the start screen (Home.tsx).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type IDockviewPanelProps } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import './theme.css';
import './shell.css';
import './panels.css';
import './windows.css';
import { projectStyleProfile } from '../../shared/style';
import { COMMANDS, extraKeys, PANELS, useKeyboard, workspaceKeys, type Command } from './commands';
import { Dialogs } from './Dialogs';
import { PRESETS } from '../../shared/export-presets';
import { ExportMode } from './ExportMode';
import { isExporting, startExport } from './exporting';
import { CamerasPanel } from './panels/CamerasPanel';
import { Home } from './Home';
import { RecordBar } from './record/RecordDialog';
import { Icon, Mark } from './icons';
import { LicenceLine } from './Licence';
import { AudioMeters, AudioTrackMixer, EssentialSound } from './panels/AudioPanels';
import { EffectControls, PropertiesPanel } from './panels/EffectControls';
import { AssistantPanel, GraphicsTemplates } from './panels/Graphics';
import { HistoryPanel, InfoPanel, MarkersPanel } from './panels/InfoPanels';
import { InspectorPanel, useInspectorSummary } from './panels/InspectorPanel';
import { EffectsPanel, ToolsPanel } from './panels/Library';
import { ProgramMonitor, SourceMonitor } from './panels/Monitors';
import { PacingPanel } from './panels/PacingPanel';
import { ProjectPanel } from './panels/ProjectPanel';
import { ReviewBar, ReviewPanel } from './panels/ReviewPanel';
import { ColorClipGrid, ScopesPanel } from './panels/Scopes';
import { StylePanel, styleColour as colourOfStyle } from './panels/StylePanel';
import { TextPanel } from './panels/TextPanel';
import { TimelinePanel } from './panels/Timeline';
import { reveal } from './reveal';
import { arrival, savePref, useEd, useProject, useSeq, type PanelId } from './store';
import { ask, ContextMenuHost, openMenu, QuestionHost, Strip, TipHost, useMenu, type MenuItem } from './ui';
import { seen, useWork } from './useJob';

// ------------------------------------------------------------------ panels
type ShellPanelId = PanelId | 'inspector';
const PANEL_COMPONENTS: Partial<Record<ShellPanelId, React.FC>> = {
	project: ProjectPanel, source: SourceMonitor, program: ProgramMonitor, timeline: TimelinePanel, tools: ToolsPanel, effects: EffectsPanel,
	effectControls: EffectControls, properties: PropertiesPanel, history: HistoryPanel, info: InfoPanel, markers: MarkersPanel, inspector: InspectorPanel, meters: AudioMeters,
	mixer: AudioTrackMixer, essentialSound: EssentialSound, text: TextPanel, graphics: GraphicsTemplates, assistant: AssistantPanel, scopes: ScopesPanel, colorGrid: ColorClipGrid, pacing: PacingPanel, style: StylePanel, review: ReviewPanel, cameras: CamerasPanel,
};
const TITLE: Record<string, string> = { ...Object.fromEntries(PANELS.map((p) => [p.id, p.title])), inspector: 'Safety Check' };

let hovered: ShellPanelId | null = null;
/** A panel that fails must not take the others with it: it says so and can be opened again. */
class Fence extends React.Component<{ name: string; children: React.ReactNode }, { failed: string | null }> {
	state = { failed: null as string | null };
	static getDerivedStateFromError(e: unknown) { return { failed: e instanceof Error ? e.message : String(e) }; }
	componentDidCatch(e: unknown) { console.error(`panel ${this.props.name}`, e); }
	render() {
		if (this.state.failed === null) return this.props.children;
		return <div className="panel-empty" data-testid="panel-failed"><p><b>This panel stopped.</b> Your project is saved, the rest goes on working.</p><p className="dim" style={{ margin: '6px 0 14px' }}>{this.state.failed.slice(0, 160)}</p><button type="button" className="btn" onClick={() => this.setState({ failed: null })}>Open it again</button></div>;
	}
}
/** A panel behind another tab sleeps: it keeps what was typed and chosen in it, but follows nothing until it is in front again. */
const PanelFrame: React.FC<IDockviewPanelProps<{ id: ShellPanelId }>> = ({ params, api }) => {
	const id = params.id, Comp = PANEL_COMPONENTS[id], [front, setFront] = useState(api.isVisible);
	useEffect(() => { setFront(api.isVisible); const d = api.onDidVisibilityChange((e) => setFront(e.isVisible)); return () => d.dispose(); }, [api]);
	return (
		<div className="panel-frame" data-panel={id} onPointerDownCapture={() => { if (useEd.getState().focus !== (id as PanelId)) useEd.setState({ focus: id as PanelId }); }} onMouseEnter={() => { hovered = id; }}>
			<Fence name={id}><React.Activity mode={front ? 'visible' : 'hidden'}>{Comp ? <Comp /> : null}</React.Activity></Fence>
		</div>
	);
};
const components = { panel: PanelFrame as React.FC<IDockviewPanelProps> };

// ------------------------------------------------------------------ workspaces
type Pos = { referencePanel: string; direction: 'left' | 'right' | 'above' | 'below' | 'within' } | { direction: 'left' | 'right' | 'above' | 'below' };
function add(dv: DockviewApi, id: ShellPanelId, position?: Pos, size?: { w?: number; h?: number }, inactive = false) {
	return dv.getPanel(id) ?? dv.addPanel({ id, component: 'panel', title: TITLE[id], params: { id }, position: position as never, initialWidth: size?.w, initialHeight: size?.h, inactive });
}
const tabs = (dv: DockviewApi, beside: ShellPanelId, ids: ShellPanelId[]) => { for (const id of ids) add(dv, id, { referencePanel: beside, direction: 'within' }, undefined, true); dv.getPanel(beside)?.api.setActive(); };
/** The bottom of most workspaces: tools, timeline and meters over the whole width. */
const bottom = (dv: DockviewApi, h: number) => { add(dv, 'timeline', { direction: 'below' }, { h }); add(dv, 'tools', { referencePanel: 'timeline', direction: 'left' }); add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }); };
type Sizes = Partial<Record<ShellPanelId, { w?: number; h?: number }>>;
/** `build` puts the panels in their places; the sizes it returns are set afterwards, when all of them are there. */
export const WORKSPACES: { name: string; label: string; key?: string; build: (dv: DockviewApi, W: number, H: number) => Sizes }[] = [
	{ name: 'Editing', label: 'Edit', key: 'Alt+Shift+6', build: (dv, W, H) => {
		add(dv, 'project'); add(dv, 'program', { referencePanel: 'project', direction: 'right' }); add(dv, 'properties', { referencePanel: 'program', direction: 'right' });
		bottom(dv, H * 0.44);
		tabs(dv, 'project', ['effects', 'text', 'source', 'graphics', 'markers', 'history', 'info']); tabs(dv, 'properties', ['effectControls', 'style', 'pacing', 'assistant']);
		return { timeline: { h: H * 0.44 }, project: { w: W * 0.27 }, properties: { w: W * 0.25 } };
	} },
	{ name: 'Assembly', label: 'Two Monitors', key: 'Alt+Shift+2', build: (dv, W, H) => {
		add(dv, 'project'); add(dv, 'source', { referencePanel: 'project', direction: 'right' }); add(dv, 'program', { referencePanel: 'source', direction: 'right' });
		bottom(dv, H * 0.42);
		tabs(dv, 'project', ['effects', 'markers', 'info']); tabs(dv, 'source', ['effectControls', 'text']);
		return { timeline: { h: H * 0.42 }, project: { w: W * 0.2 }, source: { w: W * 0.4 } };
	} },
	{ name: 'Effects', label: 'Effects', key: 'Alt+Shift+7', build: (dv, W, H) => {
		add(dv, 'effectControls'); add(dv, 'program', { referencePanel: 'effectControls', direction: 'right' }); add(dv, 'effects', { referencePanel: 'program', direction: 'right' });
		bottom(dv, H * 0.38);
		tabs(dv, 'effectControls', ['properties']); tabs(dv, 'effects', ['graphics', 'project']);
		return { timeline: { h: H * 0.38 }, effectControls: { w: W * 0.29 }, effects: { w: W * 0.26 } };
	} },
	{ name: 'Color', label: 'Color', key: 'Alt+Shift+5', build: (dv, W, H) => {
		add(dv, 'scopes'); add(dv, 'program', { referencePanel: 'scopes', direction: 'right' }); add(dv, 'effectControls', { referencePanel: 'program', direction: 'right' });
		add(dv, 'timeline', { direction: 'below' }, { h: H * 0.34 });
		tabs(dv, 'effectControls', ['properties']); tabs(dv, 'timeline', ['colorGrid']); dv.getPanel('colorGrid')?.api.setActive();
		return { timeline: { h: H * 0.34 }, scopes: { w: W * 0.27 }, effectControls: { w: W * 0.29 } };
	} },
	{ name: 'Audio', label: 'Sound', key: 'Alt+Shift+3', build: (dv, W, H) => {
		add(dv, 'essentialSound'); add(dv, 'program', { referencePanel: 'essentialSound', direction: 'right' }); add(dv, 'mixer', { referencePanel: 'program', direction: 'right' });
		bottom(dv, H * 0.5);
		tabs(dv, 'essentialSound', ['effects', 'project', 'effectControls']);
		return { timeline: { h: H * 0.5 }, essentialSound: { w: W * 0.25 }, mixer: { w: Math.max(360, W * 0.3) } };
	} },
	{ name: 'Captions and Graphics', label: 'Text', key: 'Alt+Shift+4', build: (dv, W, H) => {
		add(dv, 'text'); add(dv, 'program', { referencePanel: 'text', direction: 'right' }); add(dv, 'properties', { referencePanel: 'program', direction: 'right' });
		bottom(dv, H * 0.36);
		tabs(dv, 'properties', ['graphics', 'effectControls']);
		return { timeline: { h: H * 0.36 }, text: { w: W * 0.36 }, properties: { w: W * 0.22 } };
	} },
	{ name: 'AI', label: 'Assistant', key: 'Alt+Shift+9', build: (dv, W, H) => {
		add(dv, 'program'); add(dv, 'assistant', { referencePanel: 'program', direction: 'right' });
		bottom(dv, H * 0.38);
		tabs(dv, 'assistant', ['style', 'pacing', 'review', 'text']);
		return { timeline: { h: H * 0.38 }, assistant: { w: W * 0.36 } };
	} },
];
/** Layouts of an earlier arrangement of the workspaces are not picked up again; the ones somebody saved under a name are. */
const LAYOUT = 'cls.ws3.';
const customNames = (): string[] => { try { return JSON.parse(localStorage.getItem('cls.wsCustom') ?? '[]') as string[]; } catch { return []; } };
const savedLayout = (name: string) => localStorage.getItem(LAYOUT + name) ?? (WORKSPACES.some((w) => w.name === name) ? null : localStorage.getItem(`cls.ws.${name}`));

let dock: DockviewApi | null = null, building = false;
/** The tools and the meters are strips: no tab, a fixed width, and nothing can be dropped onto them. */
const strips = () => { for (const [id, w] of [['tools', 40], ['meters', 62]] as const) { const g = dock?.getPanel(id)?.group; if (!g || g.panels.length > 1) continue; g.header.hidden = true; g.locked = 'no-drop-target'; g.api.setConstraints({ minimumWidth: w, maximumWidth: w }); g.api.setSize({ width: w }); } };
const keepLayout = (name = useEd.getState().workspace) => { if (dock && name && !building && !dock.hasMaximizedGroup()) try { localStorage.setItem(LAYOUT + name, JSON.stringify(dock.toJSON())); } catch { /* storage is full or off */ } };
function buildWorkspace(name: string, fresh = false) {
	if (!dock) return;
	const el = document.querySelector('.dock-host'), W = el?.clientWidth || 1400, H = el?.clientHeight || 800, saved = fresh ? null : savedLayout(name);
	building = true;
	try {
		dock.clear();
		if (saved) try { dock.fromJSON(JSON.parse(saved)); if (dock.panels.length && dock.panels.every((p) => PANEL_COMPONENTS[p.id as ShellPanelId])) { strips(); return; } } catch { /* a layout that cannot be read: the standard one */ }
		dock.clear();
		const sizes = (WORKSPACES.find((w) => w.name === name) ?? WORKSPACES[0]).build(dock, W, H);
		strips();
		for (const [id, s] of Object.entries(sizes)) dock.getPanel(id)?.group.api.setSize({ ...(s.h ? { height: Math.round(s.h) } : {}), ...(s.w ? { width: Math.round(s.w) } : {}) });
	} finally { building = false; }
}
export function switchWorkspace(name: string) {
	const cur = useEd.getState().workspace;
	if (dock?.hasMaximizedGroup()) dock.exitMaximizedGroup();
	if (cur !== name) keepLayout(cur); // changes stick to a workspace
	useEd.setState({ workspace: name, mode: name === 'Color' ? 'color' : 'edit' });
	savePref('workspace', name);
	buildWorkspace(name);
}
function resetWorkspace() { const n = useEd.getState().workspace; localStorage.removeItem(LAYOUT + n); buildWorkspace(n, true); }
async function saveAsWorkspace() {
	const name = await ask('Save this layout', '', { ok: 'Save', label: 'Name of the workspace' });
	if (!name || !dock) return;
	const list = customNames();
	if (!list.includes(name) && !WORKSPACES.some((w) => w.name === name)) localStorage.setItem('cls.wsCustom', JSON.stringify([...list, name]));
	keepLayout(name);
	useEd.setState({ workspace: name, status: `Saved as “${name}”: Window, Workspaces` });
	savePref('workspace', name);
}
export function showPanel(id: ShellPanelId) {
	if (!dock) return;
	const p = dock.getPanel(id);
	if (p) p.api.setActive();
	else { const anchor = dock.getPanel(id === 'source' ? 'project' : 'properties') ?? dock.getPanel('project') ?? dock.getPanel('effectControls') ?? dock.getPanel('assistant') ?? dock.getPanel('program') ?? dock.panels[0]; add(dock, id, anchor ? { referencePanel: anchor.id, direction: 'within' } : undefined); strips(); }
	useEd.setState({ focus: id as PanelId });
}
function togglePanel(id: ShellPanelId) { const p = dock?.getPanel(id); if (p) dock!.removePanel(p); else showPanel(id); }
function toggleMax(id: ShellPanelId | null) {
	if (!dock) return;
	if (dock.hasMaximizedGroup()) { dock.exitMaximizedGroup(); return; }
	const p = id ? dock.getPanel(id) : null;
	if (p) dock.maximizeGroup(p);
}

// keys that need the dock
for (const w of WORKSPACES) if (w.key) { const fn = () => switchWorkspace(w.name); extraKeys.set(w.key, fn); workspaceKeys.set(w.key, fn); }
for (const [k, fn] of [['Alt+Shift+1', () => switchWorkspace('Editing')], ['Alt+Shift+0', resetWorkspace]] as const) { extraKeys.set(k, fn); workspaceKeys.set(k, fn); }
extraKeys.set('`', () => toggleMax(hovered ?? useEd.getState().focus));
extraKeys.set('Shift+`', () => toggleMax(useEd.getState().focus));
for (const p of PANELS) if (p.key) extraKeys.set(p.key, () => showPanel(p.id));

// ------------------------------------------------------------------ the bar on top
const MENUS = ['File', 'Edit', 'Clip', 'Sequence', 'Markers', 'Graphics', 'View', 'Window', 'Help'];
function menuItems(top: string): MenuItem[] {
	const toItem = (c: Command): MenuItem => ({ label: c.label, keys: c.keys?.[0], run: () => void c.run(), disabled: c.enabled ? !c.enabled() : false, checked: c.checked?.() });
	if (top === 'Window') {
		const ws = useEd.getState().workspace, custom = customNames();
		return [
			{ label: 'Workspaces', sub: [
				...WORKSPACES.map((w) => ({ label: w.label, keys: w.key, checked: ws === w.name, run: () => switchWorkspace(w.name) })),
				...(custom.length ? [{ sep: true }] : []), ...custom.map((n) => ({ label: n, checked: ws === n, run: () => switchWorkspace(n) })),
				{ sep: true },
				{ label: 'Reset This Workspace', keys: 'Alt+Shift+0', run: resetWorkspace },
				{ label: 'Save as New Workspace…', run: () => void saveAsWorkspace() },
			] },
			{ label: 'Make the Panel Large', keys: 'Shift+`', run: () => toggleMax(useEd.getState().focus) },
			{ sep: true },
			...[...PANELS, { id: 'inspector' as ShellPanelId, title: TITLE.inspector, key: undefined }].sort((a, b) => a.title.localeCompare(b.title)).map((p) => ({ label: p.title, keys: p.key, checked: !!dock?.getPanel(p.id), run: () => togglePanel(p.id) })),
		];
	}
	const own = COMMANDS.filter((c) => c.menu && !c.hidden && (c.when?.() ?? true) && c.menu.split('/')[0] === top), out: MenuItem[] = [], subs = new Map<string, MenuItem>();
	for (const c of own) {
		const parts = c.menu!.split('/');
		if (parts.length === 1) { if (c.sep && out.length) out.push({ sep: true }); out.push(toItem(c)); continue; }
		let sub = subs.get(parts[1]);
		if (!sub) { if (c.sep && out.length) out.push({ sep: true }); sub = { label: parts[1], sub: [] }; subs.set(parts[1], sub); out.push(sub); } else if (c.sep) sub.sub!.push({ sep: true });
		sub.sub!.push(toItem(c));
	}
	return out;
}
const MenuBar: React.FC = () => {
	const [open, setOpen] = useState<string | null>(null), shown = useMenu((s) => s.at);
	// The menu closes by itself when something is chosen or Escape is pressed: the next click has to open it again.
	useEffect(() => { if (!shown) setOpen(null); }, [shown]);
	const show = (m: string, el: HTMLElement) => { setOpen(m); const r = el.getBoundingClientRect(); openMenu({ clientX: r.left, clientY: r.bottom + 2 }, menuItems(m)); };
	return (
		<div className="menubar tb-menus" role="menubar">
			{MENUS.map((m) => (
				<span key={m} role="menuitem" className={`mb-item${open === m ? ' open' : ''}`} onPointerDown={(e) => { e.stopPropagation(); if (open === m) useMenu.setState({ at: null, items: [] }); else show(m, e.currentTarget); }} onPointerEnter={(e) => { if (open && open !== m) show(m, e.currentTarget); }}>{m}</span>
			))}
		</div>
	);
};

const Header: React.FC = () => {
	const project = useProject(), seq = useSeq(), dir = useEd((s) => s.dir), [quick, setQuick] = useState(false), inspector = useInspectorSummary(dir, seq);
	const style = useMemo(() => (project ? projectStyleProfile(project) : null), [project?.style, project?.sequences]), colour = style ? colourOfStyle(style) : undefined, risk = inspector.unreviewedLikelySecret;
	return (
		<header className={`header${project ? '' : ' bare'}`}>
			{project ? <><button type="button" className="tb-mark" title="Projects (Ctrl+O)" aria-label="Projects" data-testid="header-home" onClick={() => useEd.setState({ dialog: 'open-project' })}><Mark size={20} /></button>
			<MenuBar /></> : null}
			<div className="hd-title">{project ? <button type="button" title="Sequence settings" onClick={() => useEd.setState({ dialog: 'sequence-settings' })}><b>{project.name}</b>{project.sequences.length > 1 || seq?.name !== 'Sequence 01' ? <span>{seq?.name}</span> : null}</button> : null}</div>
			{project ? (
				<div className="hd-tools">
					<button type="button" className="hd-btn quiet hd-style" data-testid="header-style-btn" title="How this video looks, moves and sounds" onClick={() => showPanel('style')}><i style={{ background: colour }} /><span>{style?.name ?? 'Style'}</span></button>
					<button type="button" className="hd-btn quiet" data-testid="header-inspector-btn" title="Safety check: finds passwords, keys and addresses on the screen before you publish" aria-label="Safety check" onClick={() => showPanel('inspector')}><Icon name="shield" />{risk > 0 ? <span className="hd-warn-badge">{risk}</span> : null}</button>
					<button type="button" className="hd-btn" data-testid="header-record-btn" title="Record your screen, with a microphone and a camera if you like" onClick={() => useEd.setState({ dialog: 'record' })}><Icon name="record" /> Record</button>
					<button type="button" className="hd-btn" data-testid="header-auto-btn" title="Turn the recording on the timeline into an edited video" onClick={() => useEd.setState({ dialog: 'auto-edit' })}><Icon name="auto" /> Auto Edit</button>
					<div className="hd-export">
						<button type="button" className="hd-btn primary" title="Export (Ctrl+M)" onClick={() => { setQuick(false); useEd.setState({ exportOpen: true }); }}>Export</button>
						<button type="button" className="hd-btn primary" title="Quick export" aria-label="Quick export" data-testid="header-quick-btn" aria-expanded={quick} onClick={() => setQuick(!quick)}><Icon name="chevDown" size={12} /></button>
					</div>
					{quick ? <QuickExport onClose={() => setQuick(false)} /> : null}
				</div>
			) : null}
		</header>
	);
};

const QuickExport: React.FC<{ onClose: () => void }> = ({ onClose }) => {
	const seq = useSeq(), dir = useEd((s) => s.dir), exporting = useEd((s) => s.exporting), [name, setName] = useState(seq?.name ?? 'export'), [preset, setPreset] = useState('match-high'), [sure, setSure] = useState(false), inspector = useInspectorSummary(dir, seq);
	const running = isExporting(exporting);
	useEffect(() => { const out = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.quick-export, .hd-export, .ctx-menu, .modal-back')) onClose(); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('pointerdown', out); window.addEventListener('keydown', esc, true); return () => { window.removeEventListener('pointerdown', out); window.removeEventListener('keydown', esc, true); }; }, [onClose]);
	if (!seq || !dir) return null;
	const risk = inspector.unreviewedLikelySecret > 0 || inspector.acceptedUnapplied > 0;
	const start = () => {
		void startExport(dir, seq.id, { name, presetId: preset, range: 'entire', captions: 'burn', loudness: seq.loudness, height: seq.height });
		onClose();
	};
	return (
		<div className="quick-export">
			<div className="qe-title">Quick export</div>
			<label>File name<input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} /></label>
			<label>Quality<select value={preset} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
			{risk ? <div className="ex-warn bad"><div>{inspector.unreviewedLikelySecret > 0 ? `${inspector.unreviewedLikelySecret} thing${inspector.unreviewedLikelySecret > 1 ? 's' : ''} that may be secret can still be read.` : `${inspector.acceptedUnapplied} cover${inspector.acceptedUnapplied > 1 ? 's are' : ' is'} not on the timeline yet.`}</div><button type="button" className="btn mini" onClick={() => { showPanel('inspector'); onClose(); }}>Look</button></div> : null}
			<LicenceLine />
			<div className="qe-row"><button type="button" className="btn primary" disabled={running} onClick={() => { if (risk && !sure) { setSure(true); return; } start(); }}>{running ? 'One is running' : sure ? 'Export anyway' : 'Export'}</button></div>
		</div>
	);
};

// ------------------------------------------------------------------ the bar at the bottom
const WorkLine: React.FC = () => {
	const all = useWork(), exporting = useEd((s) => s.exporting), uploads = useEd((s) => s.uploads), open = (w: (typeof all)[string]) => { seen(w.route); useEd.setState({ dialog: w.dialog }); };
	const works = Object.values(all).filter((w) => w.job?.state === 'running' || w.news), going = uploads.filter((u) => !u.error), one = going.length ? arrival(going[0]) : null;
	return (
		<>
			{one ? <span className="sb-export">{one.say}{going.length > 1 ? `, ${going.length - 1} more` : ''}<Strip value={one.share} /></span> : null}
			{works.map((w) => <button key={w.route} type="button" className="sb-export" data-testid="work" title="Show it" onClick={() => open(w)}>{w.job?.state === 'running' ? <>{w.name}: {w.job.step}<Strip value={w.job.progress} /></> : <b>{w.name} {w.job?.state === 'done' ? 'is ready. Look at it' : 'did not work. See why'}</b>}</button>)}
			{exporting && !exporting.output && !exporting.failed && !exporting.cancelled ? <button type="button" className="sb-export" title="Show it" onClick={() => useEd.setState({ exportOpen: true })}>Exporting {exporting.total > 1 ? `${Math.round((exporting.done / exporting.total) * 100)} %` : ''}<Strip value={exporting.total > 1 ? exporting.done / exporting.total : undefined} /></button>
				: exporting?.output ? <button type="button" className="sb-export" data-testid="export-reveal" onClick={() => void reveal(exporting.output!)}><Icon name="reveal" size={14} /> {`Show the ${/\.png$/i.test(exporting.output) ? 'picture' : /\.(mp3|wav)$/i.test(exporting.output) ? 'sound' : /\.gif$/i.test(exporting.output) ? 'GIF' : 'video'} in its folder`}</button> : null}
		</>
	);
};
const StatusBar: React.FC = () => {
	const status = useEd((s) => s.status), ws = useEd((s) => s.workspace), project = useEd((s) => !!s.project), custom = customNames();
	return (
		<footer className="statusbar">
			<span className="sb-status" role="status" title={status}>{status}</span>
			<div className="hd-ws" role="tablist" aria-label="Workspaces">
				{project ? <>
					{WORKSPACES.map((w) => <button key={w.name} type="button" role="tab" aria-selected={ws === w.name} data-ws={w.name} className={`hd-wtab${ws === w.name ? ' on' : ''}`} title={`${w.label} workspace (${w.key})`} onClick={() => switchWorkspace(w.name)}>{w.label}</button>)}
					{custom.filter((n) => n === ws).map((n) => <button key={n} type="button" role="tab" aria-selected className="hd-wtab on">{n}</button>)}
				</> : null}
			</div>
			<div className="sb-right"><WorkLine /></div>
		</footer>
	);
};

/** What the desktop window offers (electron/preload.cjs); nothing in a browser. */
const desktop = (window as unknown as { studio?: { isElectron?: boolean; frameless?: boolean; titleBar?: (color: string) => void } }).studio;
export const Shell: React.FC = () => {
	const project = useEd((s) => !!s.project), opening = useEd((s) => s.opening), dialog = useEd((s) => s.dialog), system = useEd((s) => s.system), online = useEd((s) => s.online), init = useEd((s) => s.init), [diskSeen, setDiskSeen] = useState(false);
	useKeyboard();
	useEffect(() => { void init(); }, [init]);
	// Windows draws its buttons on our top bar, in the color it has.
	useEffect(() => { desktop?.titleBar?.(project ? '#0b0c0d' : '#121316'); }, [project]);
	// Leaving asks first while something would be lost by it: files that are being copied, and in the desktop window all running work.
	useEffect(() => { const stay = (e: BeforeUnloadEvent) => { const s = useEd.getState(); if (s.uploads.some((u) => !u.error) || (desktop?.isElectron && (isExporting(s.exporting) || Object.values(useWork.getState()).some((w) => w.job?.state === 'running')))) e.preventDefault(); }; window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, []);
	// Opening a clip in the Source Monitor brings that panel forward; so does an edit that is to be gone through.
	useEffect(() => useEd.subscribe((s, prev) => { if (s.sourceItem && s.sourceItem !== prev.sourceItem) showPanel('source'); if (s.review && !prev.review) showPanel('review'); }), []);
	// In a small window the Program Monitor fills it while a box is to be drawn on it.
	useEffect(() => {
		let large = false;
		return useEd.subscribe((s, prev) => {
			if (s.quickPick && !prev.quickPick && dock) {
				const stage = document.querySelector<HTMLElement>('[data-panel="program"] .mon-stage'), prog = dock.getPanel('program');
				if (!prog) return;
				prog.api.setActive();
				if (!dock.hasMaximizedGroup() && (!stage || stage.clientWidth < 360 || stage.clientHeight < 200)) { dock.maximizeGroup(prog); large = true; }
			} else if (!s.quickPick && prev.quickPick && large && dock) { if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup(); large = false; }
		});
	}, []);
	const onReady = (e: DockviewReadyEvent) => {
		dock = e.api;
		useEd.setState({ show: showPanel });
		buildWorkspace(useEd.getState().workspace);
		let later = 0;
		e.api.onDidLayoutChange(() => { clearTimeout(later); later = window.setTimeout(() => keepLayout(), 400); });
		e.api.onDidActivePanelChange((ev) => { const id = (ev as { panel?: { id: string } })?.panel?.id; if (id && !building) useEd.setState({ focus: id as PanelId }); });
	};
	const low = system?.diskWarnings?.length ? system.diskWarnings : null;
	return (
		<div className={`pro-app${desktop?.frameless ? ' frameless' : ''}`}>
			<Header />
			<RecordBar />
			{!online ? <div className="bar-note warn" role="alert" data-testid="offline-bar"><b>The editor’s engine does not answer.</b><span>It is being started again. Everything up to your last change is saved.</span></div> : null}
			{!diskSeen && low ? <div className="bar-note" data-testid="startup-disk-warning"><b>Little space left</b><span>{low.join(' ')}</span><span className="grow" /><button type="button" className="btn mini" onClick={() => setDiskSeen(true)}>OK</button></div> : null}
			<ReviewBar onShow={() => showPanel('review')} />
			<div className="dock-host">
				{project ? <DockviewReact className="cls-dock" theme={{ name: 'studio', className: 'dockview-theme-dark cls-dock-theme', gap: 3 }} components={components} onReady={onReady} /> : opening ? null : <Home />}
				{project && (dialog === 'open-project' || dialog === 'new-project') ? <Home overlay /> : null}
			</div>
			<StatusBar />
			<ExportMode />
			<Dialogs />
			<ContextMenuHost />
			<QuestionHost />
			<TipHost />
		</div>
	);
};
