/**
 * Every command of the editor, once: its menu place, its Premiere default keys, the panel it belongs to (panel keys
 * only work while that panel has focus, like Premiere) and what it does. The menu bar, the keyboard and the shortcut
 * sheet are all built from this table.
 */
import { openExample } from './example';
import { openReview } from './review';
import { syncScenes } from './scenes';
import { useEffect } from 'react';
import { activeSequence, allTracks } from '@cls/engine/src/seq/schema';
import { seqDuration, type SeqOp } from '../../shared/seqops';
import { camerasHere, switchCamera, useAsCameras } from './cameras';
import { steadyCamera } from './steady';
import { clearBeats, hasBeats, markBeats, matchBySound, moveCutsToBeat } from './soundTools';
import { savePicture } from './exporting';
import * as A from './actions';
import { savePref, seqNow, useEd, type PanelId, type Tool } from './store';
import { ask } from './ui';

export interface Command {
	id: string;
	label: string;
	menu?: string; // "Sequence" or "File/New"
	keys?: string[];
	panels?: PanelId[];
	run: () => void | Promise<void>;
	checked?: () => boolean;
	enabled?: () => boolean;
	sep?: boolean; // separator before it in the menu
	hidden?: boolean; // keyboard only
	when?: () => boolean; // in the menu only then
}

const S = () => useEd.getState();
const hasProject = () => !!S().project;
const hasSel = () => S().selection.length > 0;
const tool = (t: Tool) => () => useEd.setState({ tool: t, status: `Tool: ${TOOL_NAMES[t]}` });
export const TOOL_NAMES: Record<Tool, string> = { select: 'Selection', 'track-fwd': 'Track Select Forward', 'track-back': 'Track Select Backward', ripple: 'Ripple Edit', roll: 'Rolling Edit', rate: 'Rate Stretch', razor: 'Razor', slip: 'Slip', slide: 'Slide', pen: 'Pen', hand: 'Hand', zoom: 'Zoom', type: 'Type', rect: 'Rectangle', ellipse: 'Ellipse' };

/** Panels reachable with Shift+number (Premiere's Window shortcuts) and the Window menu. */
export const PANELS: { id: PanelId; title: string; key?: string }[] = [
	{ id: 'project', title: 'Project', key: 'Shift+1' }, { id: 'source', title: 'Source', key: 'Shift+2' }, { id: 'timeline', title: 'Timeline', key: 'Shift+3' },
	{ id: 'program', title: 'Program', key: 'Shift+4' }, { id: 'effectControls', title: 'Effect Controls', key: 'Shift+5' }, { id: 'mixer', title: 'Mixer', key: 'Shift+6' },
	{ id: 'effects', title: 'Effects', key: 'Shift+7' }, { id: 'text', title: 'Text', key: 'Shift+8' }, { id: 'essentialSound', title: 'Sound', key: 'Shift+9' },
	{ id: 'properties', title: 'Properties' }, { id: 'tools', title: 'Tools' }, { id: 'history', title: 'History' }, { id: 'pacing', title: 'Pacing' }, { id: 'style', title: 'Style' }, { id: 'review', title: 'Review' }, { id: 'info', title: 'Info' }, { id: 'markers', title: 'Markers' },
	{ id: 'meters', title: 'Meters' }, { id: 'graphics', title: 'Graphics' }, { id: 'scopes', title: 'Scopes' }, { id: 'cameras', title: 'Cameras' }, { id: 'colorGrid', title: 'Clips' }, { id: 'assistant', title: 'Assistant' },
];

/** Shuttle (J K L): each press of J or L doubles the speed in that direction, K stops. Drives Source when focused. */
function shuttle(dir: -1 | 0 | 1, slow = false) {
	const st = S();
	if (st.focus === 'source' && st.sourceItem) {
		if (dir === 0) { st.playPauseSource(false); useEd.setState({ sourceRate: 1 }); return; }
		const cur = st.sourcePlaying ? st.sourceRate : 0;
		let rate = slow ? dir * 0.25 : cur * dir > 0 ? Math.min(8, Math.abs(cur) * 2) * dir : dir;
		if (Math.abs(rate) > 4) rate = 4 * dir;
		useEd.setState({ sourceRate: rate });
		st.playPauseSource(true);
		return;
	}
	if (dir === 0) { st.playPause(false); useEd.setState({ rate: 1 }); return; }
	const cur = st.playing ? st.rate : 0;
	let rate = slow ? dir * 0.25 : cur * dir > 0 ? Math.min(8, Math.abs(cur) * 2) * dir : dir;
	if (Math.abs(rate) > 4) rate = 4 * dir; // the player tops out at 4×
	useEd.setState({ rate });
	st.playPause(true);
}

const insertGraphic = (kind: 'text' | 'rect' | 'ellipse') => {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const at = st.time;
	const free = seq.videoTracks.slice(1).find((t) => !t.locked && !t.clips.some((c) => c.start < at + 5 && c.start + c.duration > at));
	const ops: SeqOp[] = [];
	let track = free?.id;
	if (!track) { ops.push({ op: 'add_track', kind: 'video' }); track = `V${seq.videoTracks.length + 1}`; }
	const W = seq.width, H = seq.height;
	const layer = kind === 'text'
		? { id: 'l1', type: 'text' as const, name: 'Text', text: 'New Text', x: W / 2, y: H / 2, style: { font: 'Inter', size: Math.round(H / 11), weight: 800, italic: false, color: '#ffffff', align: 'center' as const, tracking: 0, leading: 1.15, caps: false, underline: false } }
		: { id: 'l1', type: kind, name: kind === 'rect' ? 'Rectangle' : 'Ellipse', x: W * 0.35, y: H * 0.35, w: W * 0.3, h: H * 0.3, fill: '#0A84FF', radius: 0, opacity: 1 };
	ops.push({ op: 'add_clip', track, at, duration: 5, name: kind === 'text' ? 'Graphic' : layer.name, graphic: { layers: [layer as never] } });
	void st.run(ops, `New ${kind === 'text' ? 'Text' : layer.name} layer`).then((n) => { const id = n.find((x) => x.id && x.ok)?.id; if (id) useEd.setState({ selection: [id] }); });
};

const openFilePicker = () => {
	const inp = document.createElement('input');
	inp.type = 'file';
	inp.multiple = true;
	inp.accept = 'video/*,audio/*,image/*';
	inp.onchange = () => { if (inp.files?.length) void S().importFiles(Array.from(inp.files)); };
	inp.click();
};

const newMatte = async () => { const c = await ask('Color matte', '#1E88E5', { ok: 'Make it', kind: 'color', label: 'Color' }); if (c && /^#[0-9a-f]{6}$/i.test(c)) await A.newSyntheticItem('color', c); };
const closeProject = () => { S().playPause(false); S().preview(null); useEd.setState({ project: null, dir: null, review: null, selection: [], itemSelection: [], sourceItem: null, quickPick: null, trimMode: false, exportOpen: false, status: '' }); history.replaceState(null, '', location.pathname); };

export const COMMANDS: Command[] = [
	// ---- File
	{ id: 'file.newProject', label: 'New Project…', menu: 'File/New', keys: ['Ctrl+Alt+N'], run: () => useEd.setState({ dialog: 'new-project' }) },
	{ id: 'file.newSequence', label: 'Sequence…', menu: 'File/New', keys: ['Ctrl+N'], enabled: hasProject, run: () => useEd.setState({ dialog: 'new-sequence' }) },
	{ id: 'file.newBin', label: 'Folder…', menu: 'File/New', keys: ['Ctrl+B'], enabled: hasProject, run: () => useEd.setState({ dialog: 'new-bin' }) },
	{ id: 'file.newAdj', label: 'Adjustment Layer', menu: 'File/New', sep: true, enabled: hasProject, run: () => A.newSyntheticItem('adjustment') },
	{ id: 'file.newMatte', label: 'Color Matte…', menu: 'File/New', enabled: hasProject, run: newMatte },
	{ id: 'file.newBlack', label: 'Black', menu: 'File/New', enabled: hasProject, run: () => A.newSyntheticItem('black') },
	{ id: 'file.newTransparent', label: 'Transparent', menu: 'File/New', enabled: hasProject, run: () => A.newSyntheticItem('transparent') },
	{ id: 'file.open', label: 'Open Project…', menu: 'File', keys: ['Ctrl+O'], run: () => useEd.setState({ dialog: 'open-project' }) },
	{ id: 'file.close', label: 'Close Project', menu: 'File', keys: ['Ctrl+Shift+W'], enabled: hasProject, run: closeProject },
	{ id: 'file.save', label: 'Save', menu: 'File', keys: ['Ctrl+S'], sep: true, enabled: hasProject, run: () => useEd.setState({ status: 'Saved. Every change is saved as you make it.' }) },
	{ id: 'file.import', label: 'Import…', menu: 'File', keys: ['Ctrl+I'], sep: true, enabled: hasProject, run: openFilePicker },
	{ id: 'file.record', label: 'Record…', menu: 'File', keys: ['Ctrl+Alt+Shift+R'], enabled: hasProject, run: () => useEd.setState({ dialog: 'record' }) },
	{ id: 'file.export', label: 'Export…', menu: 'File', keys: ['Ctrl+M'], enabled: hasProject, run: () => useEd.setState({ exportOpen: true }) },
	{ id: 'file.picture', label: 'Save This Picture', menu: 'File', keys: ['Ctrl+Shift+E'], enabled: hasProject, run: savePicture },
	{ id: 'file.auto', label: 'Auto Edit…', menu: 'File', sep: true, enabled: hasProject, run: () => useEd.setState({ dialog: 'auto-edit' }) },
	{ id: 'file.film', label: 'Make a Film…', menu: 'File', enabled: hasProject, run: () => useEd.setState({ dialog: 'film' }) },
	{ id: 'file.settings', label: 'Sequence Settings…', hidden: true, enabled: hasProject, run: () => useEd.setState({ dialog: 'sequence-settings' }) },
	{ id: 'file.preferences', label: 'Settings…', menu: 'File', keys: ['Ctrl+,'], sep: true, run: () => useEd.setState({ dialog: 'settings' }) },

	// ---- Edit
	{ id: 'edit.undo', label: 'Undo', menu: 'Edit', keys: ['Ctrl+Z'], enabled: () => S().canUndo, run: () => S().undo() },
	{ id: 'edit.redo', label: 'Redo', menu: 'Edit', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'], enabled: () => S().canRedo, run: () => S().redo() },
	{ id: 'edit.review', label: 'Review the Last Edit…', menu: 'Edit', enabled: () => S().canUndo && !S().review, run: () => void openReview() },
	{ id: 'edit.cut', label: 'Cut', menu: 'Edit', keys: ['Ctrl+X'], sep: true, enabled: hasSel, run: () => A.copySelection(true) },
	{ id: 'edit.copy', label: 'Copy', menu: 'Edit', keys: ['Ctrl+C'], enabled: hasSel, run: () => A.copySelection() },
	{ id: 'edit.paste', label: 'Paste', menu: 'Edit', keys: ['Ctrl+V'], enabled: () => !!S().clipboard, run: () => A.paste() },
	{ id: 'edit.pasteInsert', label: 'Paste Insert', menu: 'Edit', keys: ['Ctrl+Shift+V'], enabled: () => !!S().clipboard, run: () => A.paste(true) },
	{ id: 'edit.pasteAttr', label: 'Paste Attributes…', menu: 'Edit', keys: ['Ctrl+Alt+V'], enabled: () => !!S().clipboard && hasSel(), run: A.pasteAttributes },
	{ id: 'edit.clear', label: 'Delete', menu: 'Edit', keys: ['Delete', 'Backspace'], sep: true, panels: ['timeline', 'program', 'effectControls', 'markers'], run: () => A.deleteSelection(false) },
	{ id: 'edit.rippleDelete', label: 'Ripple Delete', menu: 'Edit', keys: ['Shift+Delete', 'Alt+Backspace'], panels: ['timeline', 'program'], run: () => A.deleteSelection(true) },
	{ id: 'edit.duplicate', label: 'Duplicate', menu: 'Edit', keys: ['Ctrl+Shift+/'], enabled: hasSel, run: A.duplicate },
	{ id: 'edit.selectAll', label: 'Select All', menu: 'Edit', keys: ['Ctrl+A'], sep: true, panels: ['timeline', 'program'], run: A.selectAll },
	{ id: 'edit.deselect', label: 'Deselect All', menu: 'Edit', keys: ['Ctrl+Shift+A'], run: () => useEd.setState({ selection: [], edits: [], selectedTransition: null }) },
	{ id: 'edit.find', label: 'Find…', menu: 'Edit', keys: ['Ctrl+F'], run: () => { extraKeys.get('Shift+1')?.(); setTimeout(() => (document.querySelector('.pp-search input') as HTMLInputElement | null)?.focus(), 60); } },
	{ id: 'edit.shortcuts', label: 'Keyboard Shortcuts…', menu: 'Edit', keys: ['Ctrl+Alt+K'], sep: true, run: () => useEd.setState({ dialog: 'shortcuts' }) },

	// ---- Clip
	{ id: 'clip.rename', label: 'Rename…', menu: 'Clip', enabled: () => S().selection.length === 1, run: () => A.renameClip(S().selection[0]) },
	{ id: 'clip.gain', label: 'Gain…', menu: 'Clip', keys: ['G'], enabled: hasSel, run: () => useEd.setState({ dialog: 'gain' }) },
	{ id: 'clip.speed', label: 'Speed and Length…', menu: 'Clip', keys: ['Ctrl+R'], enabled: hasSel, run: () => useEd.setState({ dialog: 'speed' }) },
	{ id: 'clip.insert', label: 'Insert', menu: 'Clip', keys: [','], sep: true, run: () => A.editFromSource('insert') },
	{ id: 'clip.overwrite', label: 'Overwrite', menu: 'Clip', keys: ['.'], run: () => A.editFromSource('overwrite') },
	{ id: 'clip.replace', label: 'Replace With the Source Clip', menu: 'Clip', enabled: () => hasSel() && !!S().sourceItem, run: () => { const st = S(); void st.run(st.selection.map((id) => ({ op: 'replace', id, itemId: st.sourceItem! } as SeqOp)), 'Replace With Clip'); } },
	{ id: 'clip.enable', label: 'Enable', menu: 'Clip', keys: ['Shift+E'], sep: true, enabled: hasSel, run: A.toggleEnable, checked: () => { const seq = seqNow(); const id = S().selection[0]; const c = seq && id ? allTracks(seq).flatMap((t) => t.clips).find((k) => k.id === id) : null; return !!c?.enabled; } },
	{ id: 'clip.link', label: 'Link / Unlink', menu: 'Clip', keys: ['Ctrl+L'], panels: ['timeline', 'program', 'project', 'effectControls', 'properties', 'source', 'effects', 'tools', 'info', 'history', 'markers', 'text', 'graphics'], enabled: hasSel, run: A.linkToggle },
	{ id: 'clip.group', label: 'Group', menu: 'Clip', keys: ['Ctrl+G'], enabled: () => S().selection.length > 1, run: () => A.group(true) },
	{ id: 'clip.ungroup', label: 'Ungroup', menu: 'Clip', keys: ['Ctrl+Shift+G'], enabled: hasSel, run: () => A.group(false) },
	{ id: 'clip.match', label: 'Match by Sound', menu: 'Clip', sep: true, enabled: () => S().selection.length > 1, run: () => void matchBySound() },
	{ id: 'clip.cameras', label: 'Use as Cameras', menu: 'Clip', enabled: () => S().selection.length > 1, run: () => void useAsCameras() },
	...Array.from({ length: 9 }, (_, i): Command => ({ id: `cam.${i + 1}`, label: `Camera ${i + 1}`, keys: [String(i + 1)], hidden: true, enabled: camerasHere, run: () => void switchCamera(i + 1) })),
	...Array.from({ length: 9 }, (_, i): Command => ({ id: `cam.whole.${i + 1}`, label: `Camera ${i + 1} for this piece`, keys: [`Alt+${i + 1}`], hidden: true, enabled: camerasHere, run: () => void switchCamera(i + 1, true) })),
	{ id: 'clip.steady', label: 'Steady the Camera', menu: 'Clip', enabled: hasSel, run: () => void steadyCamera() },
	{ id: 'clip.nest', label: 'Nest', menu: 'Clip', sep: true, enabled: hasSel, run: A.nest },
	{ id: 'clip.hold', label: 'Add Frame Hold', menu: 'Clip/Video Options', enabled: () => S().selection.length >= 1, run: () => { const st = S(); void st.run([{ op: 'frame_hold', id: st.selection[0], at: st.time, mode: 'add' }], 'Add Frame Hold'); } },
	{ id: 'clip.holdSeg', label: 'Insert Frame Hold Segment', menu: 'Clip/Video Options', enabled: () => S().selection.length >= 1, run: () => { const st = S(); void st.run([{ op: 'frame_hold', id: st.selection[0], at: st.time, mode: 'segment' }], 'Insert Frame Hold Segment'); } },
	{ id: 'clip.setFrame', label: 'Set to Frame Size', menu: 'Clip/Video Options', enabled: hasSel, run: () => { const st = S(); void st.run(st.selection.map((id) => ({ op: 'set_clip', id, fit: 'fit', alone: true } as SeqOp)), 'Set to Frame Size'); } },
	{ id: 'clip.scaleFill', label: 'Scale to Fill Frame', menu: 'Clip/Video Options', enabled: hasSel, run: () => { const st = S(); void st.run(st.selection.map((id) => ({ op: 'set_clip', id, fit: 'fill', alone: true } as SeqOp)), 'Scale to Fill'); } },

	// ---- Sequence
	{ id: 'seq.settings', label: 'Sequence Settings…', menu: 'Sequence', enabled: hasProject, run: () => useEd.setState({ dialog: 'sequence-settings' }) },
	{ id: 'seq.matchFrame', label: 'Match Frame', menu: 'Sequence', keys: ['F'], sep: true, run: A.matchFrame },
	{ id: 'seq.reverseMatch', label: 'Reverse Match Frame', menu: 'Sequence', keys: ['Shift+R'], run: A.reverseMatchFrame },
	{ id: 'seq.addEdit', label: 'Add Edit', menu: 'Sequence', keys: ['Ctrl+K'], sep: true, run: () => A.addEdit() },
	{ id: 'seq.addEditAll', label: 'Add Edit to All Tracks', menu: 'Sequence', keys: ['Ctrl+Shift+K'], run: () => A.addEdit(true) },
	{ id: 'seq.trimEdit', label: 'Trim Edit', menu: 'Sequence', keys: ['Shift+T'], run: () => useEd.setState((s) => ({ trimMode: !s.trimMode, focus: 'program' })), checked: () => S().trimMode },
	{ id: 'seq.extend', label: 'Extend Selected Edit to Playhead', menu: 'Sequence', keys: ['E'], run: A.extendEdit },
	{ id: 'seq.rtPrev', label: 'Ripple Trim Previous Edit to Playhead', menu: 'Sequence', keys: ['Q'], run: () => A.trimToPlayhead('prev') },
	{ id: 'seq.rtNext', label: 'Ripple Trim Next Edit to Playhead', menu: 'Sequence', keys: ['W'], run: () => A.trimToPlayhead('next') },
	{ id: 'seq.tPrev', label: 'Trim Previous Edit to Playhead', menu: 'Sequence', keys: ['Ctrl+Alt+Q'], run: () => A.trimToPlayhead('prev', false) },
	{ id: 'seq.tNext', label: 'Trim Next Edit to Playhead', menu: 'Sequence', keys: ['Ctrl+Alt+W'], run: () => A.trimToPlayhead('next', false) },
	{ id: 'seq.vTrans', label: 'Apply Video Transition', menu: 'Sequence', keys: ['Ctrl+D'], sep: true, run: () => A.applyDefaultTransition('video') },
	{ id: 'seq.aTrans', label: 'Apply Audio Transition', menu: 'Sequence', keys: ['Ctrl+Shift+D'], run: () => A.applyDefaultTransition('audio') },
	{ id: 'seq.defTrans', label: 'Apply Default Transitions to Selection', menu: 'Sequence', keys: ['Shift+D'], enabled: hasSel, run: () => A.applyDefaultTransition('both') },
	{ id: 'seq.lift', label: 'Lift', menu: 'Sequence', keys: [';'], sep: true, run: () => A.liftExtract('lift') },
	{ id: 'seq.extract', label: 'Extract', menu: 'Sequence', keys: ["'"], run: () => A.liftExtract('extract') },
	{ id: 'seq.zoomIn', label: 'Zoom In', menu: 'Sequence', keys: ['='], sep: true, panels: ['timeline', 'tools', 'program'], run: () => A.zoomTimeline(1.5) },
	{ id: 'seq.zoomOut', label: 'Zoom Out', menu: 'Sequence', keys: ['-'], panels: ['timeline', 'tools', 'program'], run: () => A.zoomTimeline(1 / 1.5) },
	{ id: 'seq.zoomFit', label: 'Zoom to Sequence', menu: 'Sequence', keys: ['\\'], panels: ['timeline', 'tools', 'program'], run: () => A.zoomTimeline('fit', (document.querySelector('.tl-lanes') as HTMLElement | null)?.clientWidth) },
	{ id: 'seq.snap', label: 'Snap in Timeline', menu: 'Sequence', keys: ['S'], sep: true, run: () => { const v = !S().snap; useEd.setState({ snap: v, status: `Snapping ${v ? 'on' : 'off'}` }); savePref('snap', v); }, checked: () => S().snap },
	{ id: 'seq.linked', label: 'Linked Selection', menu: 'Sequence', run: () => { const v = !S().linkedSelection; useEd.setState({ linkedSelection: v }); savePref('linked', v); }, checked: () => S().linkedSelection },
	{ id: 'seq.reframe', label: 'Make a Version for Phones…', menu: 'Sequence', sep: true, enabled: hasProject, run: () => useEd.setState({ dialog: 'reframe' }) },
	{ id: 'seq.music', label: 'Make Music…', menu: 'Sequence', enabled: hasProject, run: () => useEd.setState({ dialog: 'music' }) },
	{ id: 'seq.beats', label: 'Mark the Beats', menu: 'Sequence', enabled: hasProject, run: () => void markBeats() },
	{ id: 'seq.toBeat', label: 'Move Cuts to the Beat', menu: 'Sequence', enabled: hasBeats, run: () => void moveCutsToBeat() },
	{ id: 'seq.noBeats', label: 'Take the Beats Away', menu: 'Sequence', enabled: hasBeats, run: () => void clearBeats() },
	{ id: 'seq.syncScenes', label: 'Bring Scenes and Captions Back to the Voice', menu: 'Sequence', enabled: hasProject, run: () => void syncScenes() },
	{ id: 'seq.addTracks', label: 'Add Tracks…', menu: 'Sequence', sep: true, enabled: hasProject, run: () => useEd.setState({ dialog: 'add-tracks' }) },
	{ id: 'seq.delEmpty', label: 'Delete Empty Tracks', menu: 'Sequence', enabled: hasProject, run: () => { const seq = seqNow(); if (!seq) return; const empty = allTracks(seq).filter((t) => !t.clips.length); const keepV = seq.videoTracks.filter((t) => t.clips.length).length ? 0 : 1, keepA = seq.audioTracks.filter((t) => t.clips.length).length ? 0 : 1; const ops = [...empty.filter((t) => t.kind === 'video').slice(keepV), ...empty.filter((t) => t.kind === 'audio').slice(keepA)].reverse().map((t) => ({ op: 'remove_track', id: t.id } as SeqOp)); if (ops.length) void S().run(ops, 'Delete Empty Tracks'); } },
	{ id: 'seq.selectAt', label: 'Select Clip at Playhead', keys: ['D'], hidden: true, panels: ['timeline', 'program'], run: A.selectAtPlayhead },

	// ---- Markers
	{ id: 'mk.in', label: 'Mark In', menu: 'Markers', keys: ['I'], run: () => A.markIn('in') },
	{ id: 'mk.out', label: 'Mark Out', menu: 'Markers', keys: ['O'], run: () => A.markIn('out') },
	{ id: 'mk.clip', label: 'Mark Clip', menu: 'Markers', keys: ['X'], run: A.markClip },
	{ id: 'mk.goIn', label: 'Go to In', menu: 'Markers', keys: ['Shift+I'], sep: true, run: () => { const st = S(); if (st.focus === 'source' && st.sourceItem) { const it = st.project?.items.find((i) => i.id === st.sourceItem); if (it?.inPoint != null) st.seekSource(it.inPoint); return; } const s = seqNow(); if (s?.inPoint != null) st.seek(s.inPoint); } },
	{ id: 'mk.goOut', label: 'Go to Out', menu: 'Markers', keys: ['Shift+O'], run: () => { const st = S(); if (st.focus === 'source' && st.sourceItem) { const it = st.project?.items.find((i) => i.id === st.sourceItem); if (it?.outPoint != null) st.seekSource(it.outPoint); return; } const s = seqNow(); if (s?.outPoint != null) st.seek(s.outPoint); } },
	{ id: 'mk.clearIn', label: 'Clear In', menu: 'Markers', keys: ['Ctrl+Shift+I'], sep: true, run: () => A.markIn('in', true) },
	{ id: 'mk.clearOut', label: 'Clear Out', menu: 'Markers', keys: ['Ctrl+Shift+O'], run: () => A.markIn('out', true) },
	{ id: 'mk.clearIO', label: 'Clear In and Out', menu: 'Markers', keys: ['Ctrl+Shift+X'], run: A.clearInOut },
	{ id: 'mk.add', label: 'Add Marker', menu: 'Markers', keys: ['M'], sep: true, run: A.addMarker },
	{ id: 'mk.next', label: 'Go to Next Marker', menu: 'Markers', keys: ['Shift+M'], run: () => A.goToMarker(1) },
	{ id: 'mk.prev', label: 'Go to Previous Marker', menu: 'Markers', keys: ['Ctrl+Shift+M'], run: () => A.goToMarker(-1) },
	{ id: 'mk.clear', label: 'Remove the Selected Marker', menu: 'Markers', keys: ['Ctrl+Alt+M'], run: () => A.clearMarker() },
	{ id: 'mk.clearAll', label: 'Remove All Markers', menu: 'Markers', keys: ['Ctrl+Alt+Shift+M'], run: () => A.clearMarker(true) },
	{ id: 'mk.edit', label: 'Edit Marker…', menu: 'Markers', enabled: () => !!S().selectedMarker, run: () => useEd.setState({ dialog: 'marker' }) },

	// ---- Graphics and Titles
	{ id: 'gfx.text', label: 'Text', menu: 'Graphics', keys: ['Ctrl+T'], enabled: hasProject, run: () => insertGraphic('text') },
	{ id: 'gfx.rect', label: 'Rectangle', menu: 'Graphics', keys: ['Ctrl+Alt+R'], enabled: hasProject, run: () => insertGraphic('rect') },
	{ id: 'gfx.ellipse', label: 'Ellipse', menu: 'Graphics', keys: ['Ctrl+Alt+E'], enabled: hasProject, run: () => insertGraphic('ellipse') },

	// ---- View
	{ id: 'view.safe', label: 'Show Safe Margins', menu: 'View', run: () => useEd.setState((s) => ({ safeMargins: !s.safeMargins })), checked: () => S().safeMargins },
	{ id: 'view.resFull', label: 'Full', menu: 'View/Sharpness of the Preview', run: () => { useEd.setState({ playbackRes: 1, status: 'The preview is sharp' }); savePref('playRes', 1); }, checked: () => S().playbackRes === 1 },
	{ id: 'view.resHalf', label: '1/2', menu: 'View/Sharpness of the Preview', run: () => { useEd.setState({ playbackRes: 0.5, status: 'The preview has half the detail; the export is not affected' }); savePref('playRes', 0.5); }, checked: () => S().playbackRes === 0.5 },
	{ id: 'view.resQuarter', label: '1/4', menu: 'View/Sharpness of the Preview', run: () => { useEd.setState({ playbackRes: 0.25, status: 'The preview has a quarter of the detail; the export is not affected' }); savePref('playRes', 0.25); }, checked: () => S().playbackRes === 0.25 },

	// ---- Tools
	{ id: 'tool.v', label: 'Selection Tool', keys: ['V'], hidden: true, run: tool('select') },
	{ id: 'tool.a', label: 'Track Select Forward Tool', keys: ['A'], hidden: true, run: tool('track-fwd') },
	{ id: 'tool.sa', label: 'Track Select Backward Tool', keys: ['Shift+A'], hidden: true, run: tool('track-back') },
	{ id: 'tool.b', label: 'Ripple Edit Tool', keys: ['B'], hidden: true, run: tool('ripple') },
	{ id: 'tool.n', label: 'Rolling Edit Tool', keys: ['N'], hidden: true, run: tool('roll') },
	{ id: 'tool.r', label: 'Rate Stretch Tool', keys: ['R'], hidden: true, run: tool('rate') },
	{ id: 'tool.c', label: 'Razor Tool', keys: ['C'], hidden: true, run: tool('razor') },
	{ id: 'tool.y', label: 'Slip Tool', keys: ['Y'], hidden: true, run: tool('slip') },
	{ id: 'tool.u', label: 'Slide Tool', keys: ['U'], hidden: true, run: tool('slide') },
	{ id: 'tool.p', label: 'Pen Tool', keys: ['P'], hidden: true, run: tool('pen') },
	{ id: 'tool.h', label: 'Hand Tool', keys: ['H'], hidden: true, run: tool('hand') },
	{ id: 'tool.z', label: 'Zoom Tool', keys: ['Z'], hidden: true, run: tool('zoom') },
	{ id: 'tool.t', label: 'Type Tool', keys: ['T'], hidden: true, run: tool('type') },

	// ---- Playback
	{ id: 'play.toggle', label: 'Play/Stop', keys: ['Space'], hidden: true, run: () => { const st = S(); if (st.focus === 'source' && st.sourceItem) st.playPauseSource(); else { useEd.setState({ rate: 1 }); st.playPause(); } } },
	{ id: 'play.j', label: 'Shuttle Left', keys: ['J'], hidden: true, run: () => shuttle(-1) },
	{ id: 'play.k', label: 'Shuttle Stop', keys: ['K'], hidden: true, run: () => shuttle(0) },
	{ id: 'play.l', label: 'Shuttle Right', keys: ['L'], hidden: true, run: () => shuttle(1) },
	{ id: 'play.sj', label: 'Shuttle Slow Left', keys: ['Shift+J'], hidden: true, run: () => shuttle(-1, true) },
	{ id: 'play.sl', label: 'Shuttle Slow Right', keys: ['Shift+L'], hidden: true, run: () => shuttle(1, true) },
	{ id: 'play.back1', label: 'Step Back 1 Frame', keys: ['Left'], hidden: true, panels: ['timeline', 'program', 'source', 'tools', 'effects', 'info', 'markers', 'properties', 'effectControls'], run: () => A.step(-1) },
	{ id: 'play.fwd1', label: 'Step Forward 1 Frame', keys: ['Right'], hidden: true, panels: ['timeline', 'program', 'source', 'tools', 'effects', 'info', 'markers', 'properties', 'effectControls'], run: () => A.step(1) },
	{ id: 'play.back5', label: 'Step Back 5 Frames', keys: ['Shift+Left'], hidden: true, panels: ['timeline', 'program', 'source', 'tools', 'effects', 'info', 'markers', 'properties', 'effectControls'], run: () => A.step(-5) },
	{ id: 'play.fwd5', label: 'Step Forward 5 Frames', keys: ['Shift+Right'], hidden: true, panels: ['timeline', 'program', 'source', 'tools', 'effects', 'info', 'markers', 'properties', 'effectControls'], run: () => A.step(5) },
	{ id: 'play.prevEdit', label: 'Go to Previous Edit Point', keys: ['Up'], hidden: true, panels: ['timeline', 'program', 'tools'], run: () => A.goToEdit(-1) },
	{ id: 'play.nextEdit', label: 'Go to Next Edit Point', keys: ['Down'], hidden: true, panels: ['timeline', 'program', 'tools'], run: () => A.goToEdit(1) },
	{ id: 'play.prevEditAny', label: 'Go to Previous Edit Point on Any Track', keys: ['Shift+Up'], hidden: true, panels: ['timeline', 'program', 'tools'], run: () => A.goToEdit(-1, true) },
	{ id: 'play.nextEditAny', label: 'Go to Next Edit Point on Any Track', keys: ['Shift+Down'], hidden: true, panels: ['timeline', 'program', 'tools'], run: () => A.goToEdit(1, true) },
	{ id: 'play.start', label: 'Go to Start', keys: ['Home'], hidden: true, panels: ['timeline', 'program', 'source', 'tools'], run: () => { const st = S(); if (st.focus === 'source') st.seekSource(0); else st.seek(0); } },
	{ id: 'play.end', label: 'Go to End', keys: ['End'], hidden: true, panels: ['timeline', 'program', 'source', 'tools'], run: () => { const st = S(); const seq = seqNow(); if (st.focus === 'source') { const it = st.project?.items.find((i) => i.id === st.sourceItem); st.seekSource(it?.duration ?? 0); } else if (seq) st.seek(seqDuration(seq)); } },

	// ---- Timeline panel keys
	{ id: 'tl.nudgeL', label: 'Nudge Clip Selection Left One Frame', keys: ['Alt+Left'], hidden: true, panels: ['timeline'], run: () => A.nudge(-1) },
	{ id: 'tl.nudgeR', label: 'Nudge Clip Selection Right One Frame', keys: ['Alt+Right'], hidden: true, panels: ['timeline'], run: () => A.nudge(1) },
	{ id: 'tl.nudgeL5', label: 'Nudge Clip Selection Left Five Frames', keys: ['Alt+Shift+Left'], hidden: true, panels: ['timeline'], run: () => A.nudge(-5) },
	{ id: 'tl.nudgeR5', label: 'Nudge Clip Selection Right Five Frames', keys: ['Alt+Shift+Right'], hidden: true, panels: ['timeline'], run: () => A.nudge(5) },
	{ id: 'tl.slideL', label: 'Slide Clip Selection Left One Frame', keys: ['Alt+,'], hidden: true, panels: ['timeline'], run: () => A.nudge(-1, 'slide') },
	{ id: 'tl.slideR', label: 'Slide Clip Selection Right One Frame', keys: ['Alt+.'], hidden: true, panels: ['timeline'], run: () => A.nudge(1, 'slide') },
	{ id: 'tl.slipL', label: 'Slip Clip Selection Left One Frame', keys: ['Ctrl+Alt+Left'], hidden: true, panels: ['timeline'], run: () => A.nudge(-1, 'slip') },
	{ id: 'tl.slipR', label: 'Slip Clip Selection Right One Frame', keys: ['Ctrl+Alt+Right'], hidden: true, panels: ['timeline'], run: () => A.nudge(1, 'slip') },
	{ id: 'tl.volUp', label: 'Increase Clip Volume', keys: [']'], hidden: true, panels: ['timeline'], run: () => A.clipVolume(1) },
	{ id: 'tl.volDown', label: 'Decrease Clip Volume', keys: ['['], hidden: true, panels: ['timeline'], run: () => A.clipVolume(-1) },
	{ id: 'tl.volUp6', label: 'Increase Clip Volume Many', keys: ['Shift+]'], hidden: true, panels: ['timeline'], run: () => A.clipVolume(6) },
	{ id: 'tl.volDown6', label: 'Decrease Clip Volume Many', keys: ['Shift+['], hidden: true, panels: ['timeline'], run: () => A.clipVolume(-6) },
	{ id: 'tl.vh+', label: 'Increase Video Tracks Height', keys: ['Ctrl+='], hidden: true, panels: ['timeline'], run: () => trackHeights('video', 12) },
	{ id: 'tl.vh-', label: 'Decrease Video Tracks Height', keys: ['Ctrl+-'], hidden: true, panels: ['timeline'], run: () => trackHeights('video', -12) },
	{ id: 'tl.ah+', label: 'Increase Audio Tracks Height', keys: ['Alt+='], hidden: true, panels: ['timeline'], run: () => trackHeights('audio', 12) },
	{ id: 'tl.ah-', label: 'Decrease Audio Tracks Height', keys: ['Alt+-'], hidden: true, panels: ['timeline'], run: () => trackHeights('audio', -12) },
	{ id: 'esc', label: 'Cancel', keys: ['Esc'], hidden: true, run: () => { const st = S(); if (st.quickPick) useEd.setState({ quickPick: null, status: 'Cancelled' }); else if (st.exportOpen) useEd.setState({ exportOpen: false }); else if (st.dialog) useEd.setState({ dialog: null }); else if (st.trimMode) useEd.setState({ trimMode: false }); else if (st.tool !== 'select') useEd.setState({ tool: 'select' }); else useEd.setState({ selection: [], edits: [], selectedTransition: null }); } },

	// ---- Help
	{ id: 'help.guide', label: 'User Guide', menu: 'Help', run: () => { window.open(new URL('/help', location.origin).href, '_blank', 'noreferrer'); } },
	{ id: 'help.keys', label: 'Keyboard Shortcuts', menu: 'Help', keys: ['F1'], run: () => useEd.setState({ dialog: 'shortcuts' }) },
	{ id: 'help.example', label: 'Open the Example', menu: 'Help', run: () => void openExample().catch((e: Error) => useEd.setState({ status: e.message })) },
	{ id: 'help.licence', label: 'Licence…', menu: 'Help', sep: true, when: () => !!S().licence && S().licence!.state !== 'off', run: () => useEd.setState({ dialog: 'licence' }) },
	{ id: 'help.notices', label: 'Licences of Others…', menu: 'Help', sep: true, run: () => useEd.setState({ dialog: 'notices' }) },
	{ id: 'help.about', label: 'About Chumps Lab Studio', menu: 'Help', run: () => useEd.setState({ dialog: 'about' }) },
];

const H_DEFAULT = 46;
function trackHeights(kind: 'video' | 'audio', d: number) {
	const seq = seqNow();
	if (!seq) return;
	const tracks = kind === 'video' ? seq.videoTracks : seq.audioTracks;
	void S().run(tracks.map((t) => ({ op: 'set_track', id: t.id, height: Math.min(200, Math.max(26, (t.height || H_DEFAULT) + d)) } as SeqOp)), `${kind === 'video' ? 'Video' : 'Audio'} track height`);
}

// ------------------------------------------------------------------ keyboard
const CODE_KEYS: Record<string, string> = { Comma: ',', Period: '.', Semicolon: ';', Quote: "'", Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-', Backquote: '`', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc', Tab: 'Tab', NumpadAdd: '=', NumpadSubtract: '-' };
/**
 * The key as it is printed on this keyboard: Ctrl+Z is the key with the Z on it, wherever that is on a German or French
 * one. Digits, and keys of alphabets without A to Z, go by their place.
 */
export function keyName(e: KeyboardEvent): string | null {
	let k: string | null = null, shift = e.shiftKey;
	if (/^[a-z]$/i.test(e.key)) k = e.key.toUpperCase();
	else if (e.key === '+') { k = '='; shift = false; }
	else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
	else if (/^Numpad\d$/.test(e.code) && /^\d$/.test(e.key)) k = e.key;
	else if (/^F\d+$/.test(e.code)) k = e.code;
	else if (/^[,.;'/\\[\]=\-`]$/.test(e.key)) k = e.key;
	else if (e.code in CODE_KEYS) k = CODE_KEYS[e.code];
	else if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
	// A sign that needs Shift on this keyboard and stands somewhere else than on an American one: Shift only makes the sign.
	if (k === e.key && !/^[A-Z]$/.test(k) && shift && CODE_KEYS[e.code] !== k) shift = false;
	if (!k) return null;
	return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${k}`;
}
/** Somebody is writing here. A checkbox, a slider or a colour is an input too, but nobody writes into it. */
export const isWriting = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|color|file|button)$/.test((el as HTMLInputElement).type)));
const norm = (k: string) => { const parts = k.split('+'); const key = parts.pop()!; const mods = new Set(parts); return `${mods.has('Ctrl') ? 'Ctrl+' : ''}${mods.has('Alt') ? 'Alt+' : ''}${mods.has('Shift') ? 'Shift+' : ''}${key}`; };
const BY_KEY = new Map<string, Command[]>();
for (const c of COMMANDS) for (const k of c.keys ?? []) { const n = norm(k); BY_KEY.set(n, [...(BY_KEY.get(n) ?? []), c]); }

/** Extra handlers registered by panels (workspaces, maximise) that need access to the dock. */
export const extraKeys = new Map<string, () => void>();
/** Workspace shortcuts that must fire even when typing in a panel input/textarea. */
export const workspaceKeys = new Map<string, () => void>();
const REPEATABLE = new Set(['Left', 'Right', 'Up', 'Down', 'Shift+Left', 'Shift+Right', 'Alt+Left', 'Alt+Right', 'Alt+Up', 'Alt+Down', 'Ctrl+Left', 'Ctrl+Right', '=', '-', '+', 'Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+Y', 'PageUp', 'PageDown']);

export function useKeyboard() {
	useEffect(() => {
		const onWorkspaceCapture = (e: KeyboardEvent) => {
			if (e.repeat) return;
			const st = useEd.getState();
			if (!st.project || st.exportOpen || st.dialog) return;
			const k = keyName(e);
			if (!k) return;
			const wsFn = workspaceKeys.get(k);
			if (!wsFn) return;
			const el = e.target as HTMLElement | null;
			if (isWriting(el)) el!.blur();
			e.preventDefault();
			e.stopPropagation();
			wsFn();
		};
		const onKey = (e: KeyboardEvent) => {
			const el = e.target as HTMLElement | null;
			if (e.defaultPrevented) return;
			if (isWriting(el) || el?.tagName === 'SELECT') { if (e.key === 'Escape') el!.blur(); return; }
			const k = keyName(e);
			if (!k) return;
			// The export screen covers everything: only what it says itself may happen behind it.
			if (useEd.getState().exportOpen && k !== 'Esc') { if (k !== 'Space' || el?.tagName !== 'BUTTON') return; }
			// Held keys auto-repeat: only stepping, nudging, zooming and undo may repeat. A held Space or K must not
			// toggle playback over and over.
			if (e.repeat && !REPEATABLE.has(k)) { if (BY_KEY.has(k) || extraKeys.has(k)) e.preventDefault(); return; }
			// A button (or a checkbox) keeps focus after a click; the browser would "press" it again on Space/Enter. Somebody who
			// went there with Tab means the button.
			// (Space does nothing in a slider or a color, so there it plays.)
			if (el && (k === 'Space' || k === 'Enter')) { const pressed = el.tagName === 'BUTTON' || el.tagName === 'SUMMARY' || /^(button|tab|radio)$/.test(el.getAttribute?.('role') ?? '') || (el.tagName === 'INPUT' && /^(checkbox|radio)$/.test((el as HTMLInputElement).type)); if (pressed && el.matches(':focus-visible')) return; if (pressed || el.tagName === 'INPUT') el.blur(); }
			const extra = extraKeys.get(k);
			if (extra) { e.preventDefault(); extra(); return; }
			const list = BY_KEY.get(k);
			if (!list?.length) return;
			const focus = useEd.getState().focus;
			const cmd = list.find((c) => c.panels?.includes(focus)) ?? list.find((c) => !c.panels);
			if (!cmd) return;
			if (cmd.enabled && !cmd.enabled()) return;
			e.preventDefault();
			void cmd.run();
		};
		// After choosing from a list or ticking a box with the mouse, the keys belong to the editor again.
		let mouse = false;
		const byMouse = () => { mouse = true; }, byKeys = () => { mouse = false; }, onPicked = (e: Event) => { const el = e.target as HTMLElement; if (mouse && !isWriting(el) && !el.closest('.modal, .export-mode')) el.blur(); };
		window.addEventListener('pointerdown', byMouse, true);
		window.addEventListener('keydown', byKeys, true);
		window.addEventListener('change', onPicked);
		window.addEventListener('keydown', onWorkspaceCapture, true);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('pointerdown', byMouse, true);
			window.removeEventListener('keydown', byKeys, true);
			window.removeEventListener('change', onPicked);
			window.removeEventListener('keydown', onWorkspaceCapture, true);
			window.removeEventListener('keydown', onKey);
		};
	}, []);
}

export const allSequencesOf = () => { const p = useEd.getState().project; return p ? p.sequences : []; };
export { activeSequence };
