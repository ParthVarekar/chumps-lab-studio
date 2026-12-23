/**
 * The application window: menu bar, header (Home, Edit | Color, workspaces, Quick Export), the docked panels (dockview)
 * arranged in Premiere's workspaces, and the status bar. Without a project it shows the Home screen.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type IDockviewPanelProps } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import './pro.css';
import './panels.css';
import { api } from '../api';
import { projectStyleProfile } from '../../shared/style';
import { COMMANDS, extraKeys, PANELS, useKeyboard, workspaceKeys, type Command } from './commands';
import { Dialogs } from './Dialogs';
import { openExample } from './example';
import { ExportMode, exportBody, PRESETS } from './ExportMode';
import { Icon } from './icons';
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
import { fetchPacksSnapshot } from './PackPrompt';
import { get2, savePref, useEd, useProject, useSeq, type PanelId, type SystemHardware } from './store';
import { ContextMenuHost, openMenu, useMenu, type MenuItem } from './ui';

// ------------------------------------------------------------------ panels
const MediaBrowser: React.FC = () => <div className="panel-empty">Import files with File &gt; Import (Ctrl+I), the Import button in the Project panel, or by dropping them on the Project panel or the Timeline.</div>;

type ShellPanelId = PanelId | 'inspector';

const PANEL_COMPONENTS: Record<ShellPanelId, React.FC> = {
	project: ProjectPanel, source: SourceMonitor, program: ProgramMonitor, timeline: TimelinePanel, tools: ToolsPanel, effects: EffectsPanel,
	effectControls: EffectControls, properties: PropertiesPanel, history: HistoryPanel, info: InfoPanel, markers: MarkersPanel, inspector: InspectorPanel, meters: AudioMeters,
	mixer: AudioTrackMixer, essentialSound: EssentialSound, text: TextPanel, graphics: GraphicsTemplates, assistant: AssistantPanel, scopes: ScopesPanel, colorGrid: ColorClipGrid, media: MediaBrowser, pacing: PacingPanel, style: StylePanel, review: ReviewPanel,
};
const TITLE: Record<string, string> = Object.fromEntries(PANELS.map((p) => [p.id, p.title]));
TITLE.media = 'Media Browser';
TITLE.inspector = 'Pre-Export Inspector';

let hovered: ShellPanelId | null = null;
const PanelFrame: React.FC<IDockviewPanelProps<{ id: ShellPanelId }>> = ({ params }) => {
	const id = params.id;
	const focus = useEd((s) => s.focus);
	const Comp = PANEL_COMPONENTS[id];
	return (
		<div className={`panel-frame${focus === (id as PanelId) ? ' focused' : ''}`} data-panel={id} onPointerDownCapture={() => { if (useEd.getState().focus !== (id as PanelId)) useEd.setState({ focus: id as PanelId }); }} onMouseEnter={() => { hovered = id; }}>
			{Comp ? <Comp /> : null}
		</div>
	);
};
const components = { panel: PanelFrame as React.FC<IDockviewPanelProps> };

// ------------------------------------------------------------------ workspaces
type Pos = { referencePanel: string; direction: 'left' | 'right' | 'above' | 'below' | 'within' } | { direction: 'left' | 'right' | 'above' | 'below' };
function add(dv: DockviewApi, id: ShellPanelId, position?: Pos, size?: { w?: number; h?: number }, inactive = false) {
	if (dv.getPanel(id)) return dv.getPanel(id)!;
	return dv.addPanel({ id, component: 'panel', title: TITLE[id], params: { id }, position: position as never, initialWidth: size?.w, initialHeight: size?.h, inactive });
}
export const WORKSPACES: { name: string; key?: string; build: (dv: DockviewApi, W: number, H: number) => void }[] = [
	{ name: 'Editing', key: 'Alt+Shift+6', build: (dv, W, H) => {
		add(dv, 'source');
		add(dv, 'effectControls', { referencePanel: 'source', direction: 'within' }, undefined, true);
		add(dv, 'text', { referencePanel: 'source', direction: 'within' }, undefined, true);
		add(dv, 'program', { referencePanel: 'source', direction: 'right' });
		add(dv, 'project', { direction: 'below' }, { h: H * 0.48 });
		for (const p of ['effects', 'style', 'pacing', 'info', 'markers', 'history', 'graphics'] as PanelId[]) add(dv, p, { referencePanel: 'project', direction: 'within' }, undefined, true);
		dv.getPanel('project')?.api.setActive();
		add(dv, 'tools', { referencePanel: 'project', direction: 'right' }, { w: 40 });
		add(dv, 'timeline', { referencePanel: 'tools', direction: 'right' }, { w: W * 0.62 });
		add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }, { w: 56 });
		add(dv, 'assistant', { referencePanel: 'program', direction: 'right' }, { w: W * 0.2 });
		add(dv, 'properties', { referencePanel: 'assistant', direction: 'within' }, undefined, true);
		dv.getPanel('source')?.api.setActive();
	} },
	{ name: 'Assembly', key: 'Alt+Shift+2', build: (dv, W, H) => {
		add(dv, 'project');
		add(dv, 'source', { referencePanel: 'project', direction: 'right' }, { w: W * 0.32 });
		add(dv, 'program', { referencePanel: 'source', direction: 'right' }, { w: W * 0.32 });
		add(dv, 'timeline', { referencePanel: 'source', direction: 'below' }, { h: H * 0.45 });
		add(dv, 'tools', { referencePanel: 'timeline', direction: 'left' }, { w: 40 });
		add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }, { w: 56 });
	} },
	{ name: 'Effects', key: 'Alt+Shift+7', build: (dv, W, H) => {
		const prog = add(dv, 'program');
		add(dv, 'effectControls', { referencePanel: 'program', direction: 'left' }, { w: Math.round(W * 0.26) });
		add(dv, 'effects', { referencePanel: 'program', direction: 'right' }, { w: Math.round(W * 0.24) });
		add(dv, 'properties', { referencePanel: 'effects', direction: 'within' }, undefined, true);
		prog.group.api.setConstraints?.({ minimumWidth: Math.min(Math.round(W * 0.35), Math.max(280, W - 480)) });
		add(dv, 'project', { direction: 'below' }, { h: H * 0.42 });
		add(dv, 'tools', { referencePanel: 'project', direction: 'right' }, { w: 40 });
		add(dv, 'timeline', { referencePanel: 'tools', direction: 'right' }, { w: W * 0.66 });
		add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }, { w: 56 });
		dv.getPanel('effects')?.api.setActive();
	} },
	{ name: 'Audio', key: 'Alt+Shift+3', build: (dv, W, H) => {
		add(dv, 'mixer');
		add(dv, 'program', { referencePanel: 'mixer', direction: 'right' }, { w: W * 0.4 });
		add(dv, 'essentialSound', { referencePanel: 'program', direction: 'right' }, { w: W * 0.24 });
		add(dv, 'effects', { referencePanel: 'essentialSound', direction: 'within' }, undefined, true);
		add(dv, 'project', { direction: 'below' }, { h: H * 0.45 });
		add(dv, 'tools', { referencePanel: 'project', direction: 'right' }, { w: 40 });
		add(dv, 'timeline', { referencePanel: 'tools', direction: 'right' }, { w: W * 0.66 });
		add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }, { w: 56 });
		dv.getPanel('essentialSound')?.api.setActive();
	} },
	{ name: 'Color', key: 'Alt+Shift+5', build: (dv, W, H) => {
		add(dv, 'program');
		add(dv, 'effectControls', { referencePanel: 'program', direction: 'right' }, { w: W * 0.3 });
		add(dv, 'properties', { referencePanel: 'effectControls', direction: 'within' }, undefined, true);
		add(dv, 'scopes', { referencePanel: 'program', direction: 'left' }, { w: W * 0.26 });
		add(dv, 'timeline', { direction: 'below' }, { h: H * 0.36 });
		add(dv, 'colorGrid', { referencePanel: 'timeline', direction: 'within' }, undefined, false);
		add(dv, 'project', { referencePanel: 'timeline', direction: 'left' }, { w: W * 0.22 });
		dv.getPanel('effectControls')?.api.setActive();
	} },
	{ name: 'Captions and Graphics', key: 'Alt+Shift+4', build: (dv, W, H) => {
		add(dv, 'text');
		add(dv, 'program', { referencePanel: 'text', direction: 'right' }, { w: W * 0.48 });
		add(dv, 'properties', { referencePanel: 'program', direction: 'right' }, { w: W * 0.24 });
		add(dv, 'graphics', { referencePanel: 'properties', direction: 'within' }, undefined, true);
		add(dv, 'timeline', { direction: 'below' }, { h: H * 0.38 });
		add(dv, 'tools', { referencePanel: 'timeline', direction: 'left' }, { w: 40 });
		add(dv, 'project', { referencePanel: 'tools', direction: 'left' }, { w: W * 0.22 });
		dv.getPanel('properties')?.api.setActive();
	} },
	{ name: 'Essentials', key: 'Alt+Shift+8', build: (dv, W, H) => {
		add(dv, 'program');
		add(dv, 'properties', { referencePanel: 'program', direction: 'right' }, { w: W * 0.26 });
		add(dv, 'effects', { referencePanel: 'properties', direction: 'within' }, undefined, true);
		add(dv, 'assistant', { referencePanel: 'properties', direction: 'within' }, undefined, true);
		add(dv, 'project', { direction: 'below' }, { h: H * 0.42 });
		add(dv, 'tools', { referencePanel: 'project', direction: 'right' }, { w: 40 });
		add(dv, 'timeline', { referencePanel: 'tools', direction: 'right' }, { w: W * 0.66 });
		add(dv, 'meters', { referencePanel: 'timeline', direction: 'right' }, { w: 56 });
		dv.getPanel('properties')?.api.setActive();
	} },
	{ name: 'AI', key: 'Alt+Shift+9', build: (dv, W, H) => {
		add(dv, 'program');
		add(dv, 'assistant', { referencePanel: 'program', direction: 'right' }, { w: W * 0.3 });
		add(dv, 'graphics', { referencePanel: 'assistant', direction: 'within' }, undefined, true);
		add(dv, 'timeline', { direction: 'below' }, { h: H * 0.4 });
		add(dv, 'project', { referencePanel: 'timeline', direction: 'left' }, { w: W * 0.22 });
		dv.getPanel('assistant')?.api.setActive();
	} },
];
const customNames = (): string[] => { try { return JSON.parse(localStorage.getItem('cls.wsCustom') ?? '[]'); } catch { return []; } };

let dock: DockviewApi | null = null;
function buildWorkspace(name: string, fresh = false) {
	if (!dock) return;
	const el = document.querySelector('.dock-host') as HTMLElement | null;
	const W = el?.clientWidth ?? 1400, H = el?.clientHeight ?? 800;
	const saved = !fresh ? localStorage.getItem(`cls.ws.${name}`) : null;
	dock.clear();
	if (saved) { try { dock.fromJSON(JSON.parse(saved)); return; } catch { /* fall back to the default layout */ } }
	const def = WORKSPACES.find((w) => w.name === name) ?? WORKSPACES[0];
	def.build(dock, W, H);
}
export function switchWorkspace(name: string) {
	const cur = useEd.getState().workspace;
	if (dock && cur) localStorage.setItem(`cls.ws.${cur}`, JSON.stringify(dock.toJSON())); // changes stick to a workspace, like Premiere
	useEd.setState({ workspace: name, mode: name === 'Color' ? 'color' : 'edit' });
	savePref('workspace', name);
	buildWorkspace(name);
}
function resetWorkspace() { const n = useEd.getState().workspace; localStorage.removeItem(`cls.ws.${n}`); buildWorkspace(n, true); }
function saveAsWorkspace() {
	const name = prompt('Workspace name')?.trim();
	if (!name || !dock) return;
	localStorage.setItem(`cls.ws.${name}`, JSON.stringify(dock.toJSON()));
	const list = customNames();
	if (!list.includes(name)) localStorage.setItem('cls.wsCustom', JSON.stringify([...list, name]));
	useEd.setState({ workspace: name });
	savePref('workspace', name);
}
export function showPanel(id: ShellPanelId) {
	if (!dock) return;
	const p = dock.getPanel(id);
	if (p) { p.api.setActive(); useEd.setState({ focus: id as PanelId }); return; }
	const anchor = dock.getPanel('project') ?? dock.getPanel('program') ?? dock.panels[0];
	add(dock, id, anchor ? { referencePanel: anchor.id, direction: 'within' } : undefined);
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
for (const w of WORKSPACES) if (w.key) {
	const fn = () => switchWorkspace(w.name);
	extraKeys.set(w.key, fn);
	workspaceKeys.set(w.key, fn);
}
extraKeys.set('Alt+Shift+1', () => switchWorkspace('Editing'));
workspaceKeys.set('Alt+Shift+1', () => switchWorkspace('Editing'));
extraKeys.set('Alt+Shift+0', resetWorkspace);
workspaceKeys.set('Alt+Shift+0', resetWorkspace);
extraKeys.set('`', () => toggleMax(hovered ?? useEd.getState().focus));
extraKeys.set('Shift+`', () => toggleMax(useEd.getState().focus));
for (const p of PANELS) if (p.key) extraKeys.set(p.key, () => showPanel(p.id));

// ------------------------------------------------------------------ menu bar
const MENUS = ['File', 'Edit', 'Clip', 'Sequence', 'Markers', 'Graphics and Titles', 'View', 'Window', 'Help'];
function menuItems(top: string): MenuItem[] {
	const toItem = (c: Command): MenuItem => ({ label: c.label, keys: c.keys?.[0], run: () => void c.run(), disabled: c.enabled ? !c.enabled() : false, checked: c.checked?.() });
	if (top === 'Window') {
		const ws = useEd.getState().workspace;
		return [
			{ label: 'Workspaces', sub: [
				...WORKSPACES.map((w) => ({ label: w.name, keys: w.key, checked: ws === w.name, run: () => switchWorkspace(w.name) })),
				...customNames().map((n) => ({ label: n, checked: ws === n, run: () => switchWorkspace(n) })),
				{ sep: true },
				{ label: 'Reset to Saved Layout', keys: 'Alt+Shift+0', run: resetWorkspace },
				{ label: 'Save as New Workspace…', run: saveAsWorkspace },
			] },
			{ label: 'Maximize Frame', keys: 'Shift+`', run: () => toggleMax(useEd.getState().focus) },
			{ sep: true },
			...[...PANELS, { id: 'inspector' as ShellPanelId, title: 'Pre-Export Inspector', key: undefined }]
				.sort((a, b) => a.title.localeCompare(b.title))
				.map((p) => ({ label: p.title, keys: p.key, checked: !!dock?.getPanel(p.id), run: () => togglePanel(p.id) })),
		];
	}
	const own = COMMANDS.filter((c) => c.menu && !c.hidden && c.menu.split('/')[0] === top);
	const out: MenuItem[] = [];
	const subs = new Map<string, MenuItem>();
	for (const c of own) {
		const parts = c.menu!.split('/');
		if (c.sep && out.length) out.push({ sep: true });
		if (parts.length === 1) out.push(toItem(c));
		else {
			let sub = subs.get(parts[1]);
			if (!sub) { sub = { label: parts[1], sub: [] }; subs.set(parts[1], sub); out.push(sub); }
			sub.sub!.push(toItem(c));
		}
	}
	return out;
}

const MenuBar: React.FC = () => {
	const [open, setOpen] = useState<string | null>(null), shown = useMenu((s) => s.at);
	// The menu closes by itself when something is chosen or Escape is pressed: the next click has to open it again.
	useEffect(() => { if (!shown) setOpen(null); }, [shown]);
	useEffect(() => { if (!open) return; const close = () => setOpen(null); const t = setTimeout(() => window.addEventListener('pointerdown', close), 0); return () => { clearTimeout(t); window.removeEventListener('pointerdown', close); }; }, [open]);
	return (
		<div className="menubar">
			<span className="mb-logo" title="Chumps Lab Studio">CL</span>
			{MENUS.map((m) => (
				<span key={m} className={`mb-item${open === m ? ' open' : ''}`}
					onPointerDown={(e) => { e.stopPropagation(); if (open === m) { setOpen(null); return; } setOpen(m); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenu({ clientX: r.left, clientY: r.bottom }, menuItems(m)); }}
					onPointerEnter={(e) => { if (open && open !== m) { setOpen(m); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openMenu({ clientX: r.left, clientY: r.bottom }, menuItems(m)); } }}>
					{m}
				</span>
			))}
		</div>
	);
};

// ------------------------------------------------------------------ header
const Header: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const ws = useEd((s) => s.workspace);
	const mode = useEd((s) => s.mode);
	const [quick, setQuick] = useState(false);
	const style = useMemo(() => (project ? projectStyleProfile(project) : null), [project]), styleColour = style ? colourOfStyle(style) : undefined;
	const inspector = useInspectorSummary(dir, seq);
	return (
		<div className="header">
			<button className="hd-home" title="Home" onClick={() => useEd.setState({ dialog: 'open-project' })}><Icon name="home" /></button>
			<div className="hd-modes">
				<span className={`hd-mode${mode === 'edit' ? ' on' : ''}`} onClick={() => switchWorkspace(ws === 'Color' ? 'Editing' : ws)}>Edit</span>
				<span className={`hd-mode${mode === 'color' ? ' on' : ''}`} onClick={() => switchWorkspace('Color')}>Color</span>
			</div>
			<div className="hd-title">{project ? <>{project.name}<span className="dim"> · {seq?.name}</span></> : 'Chumps Lab Studio'}</div>
			<div className="hd-ws">
				{WORKSPACES.filter((w) => w.name !== 'Color').map((w) => <span key={w.name} className={`hd-wtab${ws === w.name ? ' on' : ''}`} onClick={() => switchWorkspace(w.name)} title={w.key}>{w.name}</span>)}
				<span className="hd-wtab more" onClick={(e) => openMenu(e, menuItems('Window')[0].sub!)}>»</span>
			</div>
			<button className="hd-btn hd-style" data-testid="header-style-btn" title="The style of this video: how it looks, moves and sounds" disabled={!project} onClick={() => showPanel('style')}><i style={{ background: styleColour }} />{style?.name ?? 'Style'}</button>
			<button className="hd-btn" data-testid="header-auto-btn" title="Turn the recording on the timeline into an edited video" disabled={!project} onClick={() => useEd.setState({ dialog: 'auto-edit' })}><Icon name="sparkle" /> Auto Edit</button>
			<button className="hd-btn" data-testid="header-inspector-btn" title="Pre-Export Inspector (review secrets & PII)" disabled={!project} onClick={() => showPanel('inspector')}>
				Inspect{inspector.unreviewedLikelySecret > 0 ? <span className="hd-warn-badge">{inspector.unreviewedLikelySecret}</span> : null}
			</button>
			<button className="hd-btn" title="Quick Export" disabled={!project} onClick={() => setQuick(!quick)}><Icon name="export" /> Quick Export</button>
			<button className="hd-btn primary" title="Export Media (Ctrl+M)" disabled={!project} onClick={() => useEd.setState({ exportOpen: true })}>Export</button>
			{quick ? <QuickExport onClose={() => setQuick(false)} /> : null}
		</div>
	);
};

const QuickExport: React.FC<{ onClose: () => void }> = ({ onClose }) => {
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const [name, setName] = useState(seq?.name ?? 'export');
	const [preset, setPreset] = useState('match-high');
	const [confirmUnreviewed, setConfirmUnreviewed] = useState(false);
	const inspector = useInspectorSummary(dir, seq);
	if (!seq || !dir) return null;
	const hasRisk = inspector.unreviewedLikelySecret > 0 || inspector.acceptedUnapplied > 0;
	const startExport = () => {
		useEd.setState({ exporting: { done: 0, total: 1 }, status: 'Exporting…' });
		void fetch('/api/v2/export', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(exportBody(dir, seq.id, { name, presetId: preset, range: 'entire', captions: 'burn', loudness: seq.loudness, height: seq.height })) }).then((r) => r.json()).then((r) => useEd.setState({ status: r.code === 0 ? `Exported ${r.output}` : `Export failed: ${r.message ?? r.error}` }));
		onClose();
	};
	return (
		<div className="quick-export" onPointerDown={(e) => e.stopPropagation()}>
			<div className="qe-title">Quick Export</div>
			<label>File name<input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></label>
			<label>Preset<select value={preset} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
			{hasRisk ? (
				<div className="ex-secret-warn" style={{ margin: '2px 0' }}>
					<div>
						{inspector.unreviewedLikelySecret > 0
							? `${inspector.unreviewedLikelySecret} unreviewed Likely secret item${inspector.unreviewedLikelySecret > 1 ? 's' : ''} remain.`
							: `${inspector.acceptedUnapplied} accepted mask${inspector.acceptedUnapplied > 1 ? 's' : ''} not applied yet.`}
					</div>
					<button type="button" className="btn" onClick={() => { showPanel('inspector'); onClose(); }}>Review</button>
				</div>
			) : null}
			<div className="qe-row">
				<button className="btn" onClick={onClose}>Cancel</button>
				<button className="btn primary" onClick={() => {
					if (hasRisk && !confirmUnreviewed) { setConfirmUnreviewed(true); return; }
					startExport();
				}}>{confirmUnreviewed ? 'Export Anyway' : 'Export'}</button>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ Home screen (no project, or Home button)
const SEQ_PRESETS = [
	{ name: 'HD 1080p 30 fps', w: 1920, h: 1080, fps: 30 }, { name: 'HD 1080p 60 fps', w: 1920, h: 1080, fps: 60 }, { name: '4K UHD 30 fps', w: 3840, h: 2160, fps: 30 },
	{ name: 'Vertical 1080×1920 30 fps (Shorts, Reels)', w: 1080, h: 1920, fps: 30 }, { name: 'Square 1080×1080 30 fps', w: 1080, h: 1080, fps: 30 }, { name: 'HD 720p 30 fps', w: 1280, h: 720, fps: 30 },
];
/** Instead of an empty list: the way to a first video, and what works on this PC. */
const FirstVideo: React.FC = () => {
	const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [pc, setPc] = useState<{ ok: boolean; name: string; say: string }[]>([]);
	useEffect(() => { void Promise.all([fetchPacksSnapshot(), useEd.getState().system ?? get2<SystemHardware>('/api/v2/system').catch(() => null)]).then(async ([p, s]) => {
		// An address in the settings is no model yet: somebody has to answer there.
		const model = p.ai.mode === 'off' ? null : await fetch('/api/v2/settings/test-local', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ url: p.ai.localModelUrl }) }).then((r) => r.json() as Promise<{ ok?: boolean; models?: string[] }>).catch(() => null);
		const by = (id: string) => p.packs.find((x) => x.packId === id), speech = by('speech'), screen = by('ocr'), gpu = (s as { gpu?: { name?: string } | null } | null)?.gpu?.name;
		setPc([
			{ ok: !!speech?.ready, name: 'Listening', say: !speech?.ready ? 'Not installed yet. Auto Edit asks for it the first time.' : /English only/.test(speech.message) ? 'Ready, for English. For other languages choose a larger Whisper model: Settings, Speech Recognition.' : 'Ready.' },
			{ ok: !!screen?.ready, name: 'Reading the screen', say: screen?.ready ? 'Ready. Zooms go to the text you talk about.' : 'Not installed. Zooms follow movement instead.' },
			{ ok: true, name: 'Exporting', say: gpu ? `With ${gpu}` : 'On the processor. It works, only slower than with a graphics card.' },
			{ ok: !!model?.ok || p.ai.cloudConfigured, name: 'AI model', say: model?.ok ? `Connected: ${model.models?.[0] ?? 'the one on this computer'}` : p.ai.cloudConfigured ? 'Connected with your key' : 'None, and none is needed. With one of your own, Auto Edit chooses the lines better and the assistant works.' },
		]);
	}).catch(() => undefined); }, []);
	return (
		<div className="home-first" data-testid="home-first">
			<h2>Your first video</h2>
			<ol>
				<li><b>Record your screen</b> and talk while you do it, with OBS or whatever you like. Mistakes are fine: say “let me say that again” and repeat the sentence.</li>
				<li><b>Make a project</b> on the left, with a name and your recording.</li>
				<li><b>Press Auto Edit.</b> Pauses and repeated sentences go, the camera moves to what you talk about, words and pictures come in with sound.</li>
				<li><b>Go through the edits</b> and take back what you don’t like. Then <b>Export</b>.</li>
			</ol>
			<div className="home-try"><button type="button" className="btn primary" data-testid="home-example" disabled={busy} onClick={() => { setBusy(true); setErr(null); void openExample().catch((e: Error) => setErr(e.message)).finally(() => setBusy(false)); }}>{busy ? 'Opening…' : 'Try it with an example'}</button><span className="dim">36 seconds of somebody writing a small program, with one sentence said twice.</span></div>
			{err ? <div className="err">{err}</div> : null}
			{pc.length ? <><h3>On this PC</h3><ul className="home-pc">{pc.map((x) => <li key={x.name} className={x.ok ? 'ok' : ''}><Icon name={x.ok ? 'check' : 'diamond'} size={13} /><b>{x.name}</b><span>{x.say}</span></li>)}</ul></> : null}
		</div>
	);
};
const Home: React.FC<{ overlay?: boolean }> = ({ overlay }) => {
	const projects = useEd((s) => s.projects), visible = projects.filter((p) => !p.name.startsWith('_'));
	const [name, setName] = useState('');
	const [preset, setPreset] = useState(0);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState<string | null>(null);
	const files = useRef<HTMLInputElement>(null);
	const create = async () => {
		if (!name.trim()) return;
		setBusy(true); setErr(null);
		try {
			const p = SEQ_PRESETS[preset];
			const { dir } = await api.newProject({ name: name.trim(), width: p.w, height: p.h, fps: p.fps });
			useEd.setState({ projects: await api.projects(), dialog: null });
			await useEd.getState().open(dir);
			const f = files.current?.files;
			if (f?.length) {
				const ids = await useEd.getState().importFiles(Array.from(f));
				let at = 0;
				for (const id of ids) { const n = await useEd.getState().run([{ op: 'place', itemId: id, at, mode: 'overwrite' }], 'Add footage'); const it = useEd.getState().project?.items.find((i) => i.id === id); at += it?.duration ?? 5; void n; }
			}
		} catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
		setBusy(false);
	};
	return (
		<div className={`home${overlay ? ' overlay' : ''}`}>
			<div className="home-side">
				<div className="home-brand">Chumps Lab <b>Studio</b></div>
				<div className="home-new">
					<div className="home-h">New project</div>
					<input placeholder="Project name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create(); e.stopPropagation(); }} />
					<select value={preset} onChange={(e) => setPreset(Number(e.target.value))}>{SEQ_PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}</select>
					<label className="home-files">Footage (optional)<input ref={files} type="file" multiple accept="video/*,audio/*,image/*" /></label>
					<button className="btn primary" disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? 'Creating…' : 'Create'}</button>
					{err ? <div className="err">{err}</div> : null}
				</div>
				{overlay ? <button className="btn" onClick={() => useEd.setState({ dialog: null })}>Back to the edit</button> : null}
				<div className="home-links">
					<button type="button" className="btn" data-testid="home-settings-btn" onClick={() => useEd.setState({ dialog: 'settings' })}>Settings…</button>
					<button type="button" className="btn" data-testid="home-notices-btn" onClick={() => useEd.setState({ dialog: 'notices' })}>Notices</button>
				</div>
			</div>
			<div className="home-main">
				{visible.length ? <div className="home-h">Recent projects</div> : <FirstVideo />}
				<div className="home-list">
					{visible.map((p) => (
						<div key={p.dir} className="home-proj" onClick={() => { useEd.setState({ dialog: null }); void useEd.getState().open(p.dir); }}>
							<Icon name="sequence" size={22} />
							<div><div className="hp-name">{p.name}</div><div className="dim">{new Date(p.modified).toLocaleString()}</div></div>
						</div>
					))}
				</div>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ the app
const StatusBar: React.FC = () => {
	const status = useEd((s) => s.status);
	const exporting = useEd((s) => s.exporting);
	const uploads = useEd((s) => s.uploads);
	const tool = useEd((s) => s.tool);
	return (
		<div className="statusbar">
			<span className="sb-status">{status}</span>
			<span className="grow" />
			{uploads.length ? <span>Uploading {uploads.length} file{uploads.length > 1 ? 's' : ''}…</span> : null}
			{exporting && !exporting.output && !exporting.failed && exporting.total > 0 && exporting.done < exporting.total ? <span className="sb-export">Export {Math.round((exporting.done / exporting.total) * 100)}%<i style={{ width: `${(exporting.done / exporting.total) * 100}%` }} /></span> : null}
			<span className="dim">Tool: {tool}</span>
			<span className="dim" title="Keyboard shortcuts">F1 shortcuts</span>
		</div>
	);
};

export const Shell: React.FC = () => {
	const project = useEd((s) => s.project);
	const dialog = useEd((s) => s.dialog);
	const system = useEd((s) => s.system);
	const init = useEd((s) => s.init);
	const [diskWarnDismissed, setDiskWarnDismissed] = useState(false);
	useKeyboard();
	useEffect(() => { void init(); }, [init]);
	// Opening a clip in the Source Monitor brings that panel forward, like Premiere.
	useEffect(() => useEd.subscribe((s, prev) => { if (s.sourceItem && s.sourceItem !== prev.sourceItem) showPanel('source'); if (s.review && !prev.review) showPanel('review'); }), []);
	// On narrow windows/stages, temporarily maximize Program Monitor while a Quick Effect awaits a draw, then restore.
	useEffect(() => {
		let autoMaxed = false;
		return useEd.subscribe((s, prev) => {
			if (s.quickPick && !prev.quickPick && dock) {
				const stage = document.querySelector('[data-panel="program"] .mon-stage') as HTMLElement | null;
				const prog = dock.getPanel('program');
				if (prog) {
					prog.api.setActive();
					if (!dock.hasMaximizedGroup() && (!stage || stage.clientWidth < 360 || stage.clientHeight < 200)) {
						dock.maximizeGroup(prog);
						autoMaxed = true;
					}
				}
			} else if (!s.quickPick && prev.quickPick && autoMaxed && dock) {
				if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
				autoMaxed = false;
			}
		});
	}, []);
	const onReady = (e: DockviewReadyEvent) => {
		dock = e.api;
		buildWorkspace(useEd.getState().workspace);
		e.api.onDidLayoutChange(() => { const ws = useEd.getState().workspace; if (dock && ws) localStorage.setItem(`cls.ws.${ws}`, JSON.stringify(dock.toJSON())); });
		e.api.onDidActivePanelChange((ev) => { const id = (ev as { panel?: { id: string } })?.panel?.id; if (id) useEd.setState({ focus: id as PanelId }); });
	};
	return (
		<div className="pro-app">
			<MenuBar />
			<Header />
			{!diskWarnDismissed && (system?.diskWarnings?.length ?? 0) > 0 ? (
				<div
					data-testid="startup-disk-warning"
					style={{
						background: '#3d2810',
						color: '#f5d284',
						borderBottom: '1px solid #7d521b',
						padding: '5px 12px',
						display: 'flex',
						alignItems: 'center',
						gap: 10,
						fontSize: 12,
					}}
				>
					<span><b>Low disk space:</b> {system!.diskWarnings.join(' ')}</span>
					<span className="grow" />
					<button type="button" className="btn" onClick={() => setDiskWarnDismissed(true)}>Dismiss</button>
				</div>
			) : null}
			<ReviewBar onShow={() => showPanel('review')} />
			<div className="dock-host">
				{project ? <DockviewReact className="cls-dock" theme={{ name: 'premiere', className: 'dockview-theme-dark cls-dock-theme', gap: 3 }} components={components} onReady={onReady} /> : <Home />}
				{project && (dialog === 'open-project' || dialog === 'new-project') ? <Home overlay /> : null}
			</div>
			<StatusBar />
			<ExportMode />
			<Dialogs />
			<ContextMenuHost />
		</div>
	);
};
