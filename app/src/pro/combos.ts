/**
 * Declarative Quick Effect Combos: plain data recipes linking motion components, camera moves, moods, and sound effects
 * in one click and one undo step (shared groupId, compiled through quick.ts + seqops.ts builders).
 */
import { componentBeats } from '@cls/engine/src/components/registry';
import type { ClipSync, Project, Sequence } from '@cls/engine/src/seq/schema';
import { applySeqOps, snapT, type SeqOp } from '../../shared/seqops';
import { DEFAULT_STYLE, projectStyleProfile } from '../../shared/style';
import {
	airy, cameraTiltOps, boxIn, componentContent, propsIn, defaultBoxFor, defaultLenFor, defaultSpaceFor, sizeIn,
	fitZoomFrames, moodGroupOps, pickTrack, sfxClipOps, type Geometry, type Region,
} from './quick';

export interface ResolvedSfx {
	path: string;
	duration: number;
	name: string;
	role: string;
}
export type SfxResolver = (role: string, key: string) => ResolvedSfx | null;

export interface CatalogSfxItem {
	id: string;
	role: string;
	file: string;
	duration: number;
}

export type TimeRef =
	| number
	| { stepId: string; edge: string; offsetSec?: number; offsetFrames?: number };

export type ComboStep =
	| { id?: string; kind: 'zoom'; at: TimeRef; len: number; to?: 'anchor' | Region; inFrames?: number; outFrames?: number; tilt?: number; name?: string }
	| { id?: string; kind: 'component'; at: TimeRef; len: number; component: string; props: Record<string, unknown>; space?: 'stage' | 'screen'; box?: 'anchor' | Region; size?: { w: number; h: number }; name?: string }
	| { id?: string; kind: 'mood'; at: TimeRef; len: number; mood: string; intensity?: number }
	| { id?: string; kind: 'sfx'; at: TimeRef; role: string; volumeDb?: number; maxDuration?: number; trimToTyping?: string; align?: 'start' | 'end'; key?: string };

export interface Combo {
	id: string;
	label: string;
	hint: string;
	priority: 'P0' | 'P1';
	placement: 'region' | 'point' | 'moment';
	anchor?: 'start' | 'center';
	defaultSize?: { w: number; h: number };
	steps: ComboStep[];
}

export const COMBOS: Combo[] = [
	// ------------------------------------------------------------------ P0 (Chumps Lab style)
	{
		id: 'zoom-whoosh',
		label: 'Zoom + Whoosh',
		hint: 'Snap zoom with whoosh lead-in & pop on land (grouped + SFX)',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 38, h: 24 },
		steps: [
			{ id: 'cam', kind: 'zoom', at: 0, len: 2.5, to: 'anchor', inFrames: 6, outFrames: 10, name: 'Zoom + Whoosh' },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: -2 }, role: 'whoosh_short', volumeDb: -11 },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: 6 }, role: 'pop', volumeDb: -13 },
		],
	},
	{
		id: 'zoom-spot-sfx',
		label: 'Zoom + Spotlight + SFX',
		hint: 'Darken outside target box, zoom in + whoosh & bloom',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 34, h: 20 },
		steps: [
			{ id: 'spot', kind: 'component', at: 0, len: 3.0, component: 'Spotlight', space: 'stage', box: 'anchor', props: { dim: 0.65, shape: 'box', ring: true } },
			{ id: 'cam', kind: 'zoom', at: 0, len: 3.0, to: 'anchor', inFrames: 6, outFrames: 10, name: 'Zoom + Spotlight' },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: -3 }, role: 'whoosh', volumeDb: -11 },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: 6 }, role: 'bloom', volumeDb: -14 },
		],
	},
	{
		id: 'zoom-hl-sfx',
		label: 'Zoom + Highlight + SFX',
		hint: 'Outline box draws under snap zoom + whoosh & knock',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 28, h: 14 },
		steps: [
			{ id: 'hl', kind: 'component', at: 0, len: 3.0, component: 'Highlight', space: 'stage', box: 'anchor', props: { shape: 'box', color: 'accent', thickness: 6 } },
			{ id: 'cam', kind: 'zoom', at: 0, len: 3.0, to: 'anchor', inFrames: 6, outFrames: 10, name: 'Zoom + Highlight' },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: -2 }, role: 'whoosh_short', volumeDb: -11 },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: 6 }, role: 'knock', volumeDb: -13 },
		],
	},
	{
		id: 'zoom-3d-tilt',
		label: '3D Perspective Zoom',
		hint: 'Camera zooms with -10 deg perspective tilt + whoosh in & out',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 50, h: 32 },
		steps: [
			{ id: 'cam', kind: 'zoom', at: 0, len: 2.8, to: 'anchor', inFrames: 8, outFrames: 12, tilt: -10, name: '3D Zoom' },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: -3 }, role: 'whoosh', volumeDb: -10 },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'end', offsetFrames: -12 }, role: 'whoosh_out', volumeDb: -13 },
		],
	},
	{
		id: 'section-slide-sfx',
		label: 'Slide Title + Whoosh',
		hint: 'Bold white section title slides with motion blur + swish',
		priority: 'P0',
		placement: 'point',
		defaultSize: { w: 36, h: 14 },
		steps: [
			{ id: 'title', kind: 'component', at: 0, len: 2.0, component: 'SlideTitle', space: 'screen', box: 'anchor', size: { w: 36, h: 14 }, props: { text: 'User Input', direction: 'left', color: 'white', blurAmount: 24, inFrames: 9 } },
			{ kind: 'sfx', at: { stepId: 'title', edge: 'start', offsetFrames: -2 }, role: 'whoosh_short', volumeDb: -10 },
		],
	},
	{
		id: 'tilted-label-pop',
		label: 'Tilted Label + Pop',
		hint: 'Diagonal -26 deg outlined callout label + pop sound',
		priority: 'P0',
		placement: 'point',
		defaultSize: { w: 52, h: 24 },
		steps: [
			{ id: 'lbl', kind: 'component', at: 0, len: 2.0, component: 'TiltedLabel', space: 'stage', box: 'anchor', size: { w: 52, h: 24 }, props: { text: 'Operators', angle: -26, color: 'white', outlineColor: 'black' } },
			{ kind: 'sfx', at: { stepId: 'lbl', edge: 'start', offsetFrames: -2 }, role: 'whoosh_short', volumeDb: -12 },
			{ kind: 'sfx', at: { stepId: 'lbl', edge: 'start', offsetFrames: 4 }, role: 'pop', volumeDb: -11 },
		],
	},
	{
		id: 'title-slam',
		label: 'Title Slam + Thud',
		hint: 'Bold slam scale-in + 4-frame landing thud & micro camera shake',
		priority: 'P0',
		placement: 'point',
		defaultSize: { w: 68, h: 22 },
		steps: [
			{ id: 'slam', kind: 'component', at: 0, len: 1.8, component: 'Stamp', space: 'screen', box: 'anchor', size: { w: 68, h: 22 }, props: { text: 'BIG POINT', color: 'white', angle: -4, slamFrames: 5, bordered: false } },
			{ kind: 'mood', at: { stepId: 'slam', edge: 'impact', offsetFrames: 0 }, len: 0.35, mood: 'shake', intensity: 0.45 },
			{ kind: 'sfx', at: { stepId: 'slam', edge: 'impact', offsetFrames: 0 }, role: 'stamp_hit', volumeDb: -8 },
		],
	},
	{
		id: 'type-then-push',
		label: 'Typewriter → Push',
		hint: 'Types out over key clicks, then pushes camera onto your box',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 42, h: 24 },
		steps: [
			{ id: 'type', kind: 'component', at: 0, len: 2.8, component: 'TypewriterTitle', space: 'screen', box: { x: 16, y: 12, w: 68, h: 14 }, props: { text: 'WAIT FOR IT...', charsPerSecond: 18, color: 'white', cursorColor: 'accent', showCursor: true } },
			{ kind: 'sfx', at: { stepId: 'type', edge: 'start', offsetFrames: 0 }, role: 'typing', trimToTyping: 'type', volumeDb: -14 },
			{ id: 'cam', kind: 'zoom', at: { stepId: 'type', edge: 'typingEnd', offsetFrames: 3 }, len: 1.9, to: 'anchor', inFrames: 7, outFrames: 10, name: 'Push-in' },
			{ kind: 'sfx', at: { stepId: 'cam', edge: 'start', offsetFrames: -2 }, role: 'whoosh_short', volumeDb: -11 },
		],
	},
	{
		id: 'terminal-type-run',
		label: 'Terminal Type & Chime',
		hint: 'Command types with key clicks, output reveals with a clean chime',
		priority: 'P0',
		placement: 'region',
		defaultSize: { w: 68, h: 24 },
		steps: [
			{ id: 'term', kind: 'component', at: 0, len: 3.2, component: 'Terminal', space: 'screen', box: 'anchor', props: { prompt: '$', command: 'npm run build', output: ['compiled cleanly in 0.4s'], charsPerSecond: 24, title: 'Terminal' } },
			{ kind: 'sfx', at: { stepId: 'term', edge: 'typingStart', offsetFrames: 0 }, role: 'typing', trimToTyping: 'term', volumeDb: -14 },
			{ kind: 'sfx', at: { stepId: 'term', edge: 'outputAt', offsetFrames: 0 }, role: 'chime', volumeDb: -12 },
		],
	},
	{
		id: 'meme-punchline',
		label: 'Meme Impact + Boom',
		hint: 'White flash + camera shake + sub boom right on the punchline',
		priority: 'P0',
		placement: 'moment',
		anchor: 'center',
		steps: [
			{ id: 'fl', kind: 'component', at: 0, len: 0.24, component: 'Flash', space: 'screen', box: { x: 0, y: 0, w: 100, h: 100 }, props: { color: 'white', intensity: 0.85 } },
			{ kind: 'mood', at: 0, len: 0.45, mood: 'shake', intensity: 0.7 },
			{ kind: 'sfx', at: { stepId: 'fl', edge: 'start', offsetFrames: 0 }, role: 'boom', volumeDb: -8 },
		],
	},

	// ------------------------------------------------------------------ P1 (Recommended creators)
	{
		id: 'cursor-click-toast',
		label: 'Cursor → Click → Toast',
		hint: 'Cursor glides into target box, clicks with sound & toast alert',
		priority: 'P1',
		placement: 'region',
		defaultSize: { w: 32, h: 26 },
		steps: [
			{ id: 'cur', kind: 'component', at: 0, len: 2.2, component: 'CursorGlide', space: 'stage', box: 'anchor', props: { startX: 15, startY: 78, endX: 74, endY: 28, clickAt: 0.55, color: 'accent', rings: 2, halo: true } },
			{ kind: 'sfx', at: { stepId: 'cur', edge: 'click', offsetFrames: 0 }, role: 'mouse_click', volumeDb: -11 },
			{ id: 'toast', kind: 'component', at: { stepId: 'cur', edge: 'click', offsetFrames: 4 }, len: 2.2, component: 'ToastCard', space: 'screen', box: { x: 54, y: 78, w: 40, h: 13 }, props: { kind: 'success', title: 'Action complete', subtitle: 'Saved to project', color: '#30D158' } },
			{ kind: 'sfx', at: { stepId: 'toast', edge: 'start', offsetFrames: 0 }, role: 'blip', volumeDb: -13 },
		],
	},
	{
		id: 'stamp-verdict',
		label: 'Verdict Stamp + Slam',
		hint: '"FAILED" stamp slams at -14 deg with stamp hit + camera shake',
		priority: 'P1',
		placement: 'point',
		defaultSize: { w: 44, h: 22 },
		steps: [
			{ id: 'st', kind: 'component', at: 0, len: 2.0, component: 'Stamp', space: 'screen', box: 'anchor', size: { w: 44, h: 22 }, props: { text: 'FAILED', color: '#FF453A', angle: -14, slamFrames: 5, bordered: true } },
			{ kind: 'mood', at: { stepId: 'st', edge: 'impact', offsetFrames: 0 }, len: 0.28, mood: 'shake', intensity: 0.45 },
			{ kind: 'sfx', at: { stepId: 'st', edge: 'impact', offsetFrames: 0 }, role: 'stamp_hit', volumeDb: -8 },
		],
	},
	{
		id: 'strike-replace-sfx',
		label: 'Strike Old → New',
		hint: 'Red slash crosses out old term, new term pops in with swish + pop',
		priority: 'P1',
		placement: 'point',
		defaultSize: { w: 60, h: 26 },
		steps: [
			{ id: 'sr', kind: 'component', at: 0, len: 2.6, component: 'StrikeReplace', space: 'screen', box: 'anchor', size: { w: 60, h: 26 }, props: { oldText: 'SLOW WAY', newText: 'FAST WAY', delay: 0.45 } },
			{ kind: 'sfx', at: { stepId: 'sr', edge: 'strike', offsetFrames: 0 }, role: 'whoosh_short', volumeDb: -12 },
			{ kind: 'sfx', at: { stepId: 'sr', edge: 'replace', offsetFrames: 0 }, role: 'pop', volumeDb: -11 },
		],
	},
	{
		id: 'evidence-callout',
		label: 'Evidence Card + Sweep',
		hint: 'Source quote card snaps in with shutter, highlights line with bloom',
		priority: 'P1',
		placement: 'region',
		defaultSize: { w: 58, h: 42 },
		steps: [
			{ id: 'doc', kind: 'component', at: 0, len: 3.4, component: 'DocHighlightCard', space: 'screen', box: 'anchor', props: { headline: 'Documentation', quote: 'Every change is applied cleanly through typed ops.', highlightText: 'through typed ops', badge: 'VERIFIED', highlightDelay: 0.45 } },
			{ kind: 'sfx', at: { stepId: 'doc', edge: 'start', offsetFrames: 0 }, role: 'camera_shutter', volumeDb: -12 },
			{ kind: 'sfx', at: { stepId: 'doc', edge: 'highlight', offsetFrames: 0 }, role: 'bloom', volumeDb: -14 },
		],
	},
	{
		id: 'bracket-annotate',
		label: 'Bracket + Knock',
		hint: 'Sharp Fireship-style bracket & tag draws on stage with crisp knock',
		priority: 'P1',
		placement: 'region',
		defaultSize: { w: 36, h: 16 },
		steps: [
			{ id: 'br', kind: 'component', at: 0, len: 2.8, component: 'BracketCallout', space: 'stage', box: 'anchor', props: { text: 'KEY POINT', side: 'top', color: 'accent2' } },
			{ kind: 'sfx', at: { stepId: 'br', edge: 'start', offsetFrames: 1 }, role: 'knock', volumeDb: -13 },
		],
	},
	{
		id: 'diagram-build',
		label: 'Diagram Flow + Chime',
		hint: 'Node A pops → arrow draws with swish → Node B pops + chime',
		priority: 'P1',
		placement: 'region',
		defaultSize: { w: 66, h: 28 },
		steps: [
			{ id: 'dg', kind: 'component', at: 0, len: 3.2, component: 'DiagramFlow', space: 'screen', box: 'anchor', props: { fromLabel: 'CLIENT', arrowLabel: 'PROMPTS', toLabel: 'CLAUDE' } },
			{ kind: 'sfx', at: { stepId: 'dg', edge: 'start', offsetFrames: 0 }, role: 'pop', volumeDb: -12, key: 'dg1' },
			{ kind: 'sfx', at: { stepId: 'dg', edge: 'arrow', offsetFrames: 0 }, role: 'whoosh_short', volumeDb: -12, key: 'dg2' },
			{ kind: 'sfx', at: { stepId: 'dg', edge: 'arrive', offsetFrames: 0 }, role: 'chime', volumeDb: -11, key: 'dg3' },
		],
	},
	{
		id: 'counter-roll-chime',
		label: 'Counter Roll + Chime',
		hint: 'Stat rolls up cleanly over discrete tocks and chimes on target',
		priority: 'P1',
		placement: 'point',
		defaultSize: { w: 34, h: 24 },
		steps: [
			{ id: 'ctr', kind: 'component', at: 0, len: 2.6, component: 'CounterRoll', space: 'screen', box: 'anchor', size: { w: 34, h: 24 }, props: { from: 0, to: 100, suffix: '%', label: 'FASTER', rollDuration: 1.1 } },
			{ kind: 'sfx', at: { stepId: 'ctr', edge: 'tick1', offsetFrames: 0 }, role: 'tock', volumeDb: -14, key: 'tk1' },
			{ kind: 'sfx', at: { stepId: 'ctr', edge: 'tick2', offsetFrames: 0 }, role: 'tock', volumeDb: -14, key: 'tk2' },
			{ kind: 'sfx', at: { stepId: 'ctr', edge: 'tick3', offsetFrames: 0 }, role: 'tock', volumeDb: -14, key: 'tk3' },
			{ kind: 'sfx', at: { stepId: 'ctr', edge: 'rollEnd', offsetFrames: 0 }, role: 'chime', volumeDb: -11, key: 'ch' },
		],
	},
	{
		id: 'chapter-riser',
		label: 'Chapter + Riser Hit',
		hint: 'Tension riser builds up to end on full-frame Chapter Card + impact hit',
		priority: 'P1',
		placement: 'moment',
		anchor: 'start',
		steps: [
			{ id: 'ch', kind: 'component', at: 0, len: 2.2, component: 'ChapterCard', space: 'screen', box: { x: 0, y: 0, w: 100, h: 100 }, props: { number: '01', title: 'The Setup', subtitle: 'Why standard tools fall short' } },
			{ kind: 'sfx', at: { stepId: 'ch', edge: 'start', offsetFrames: 0 }, align: 'end', role: 'riser', volumeDb: -12 },
			{ kind: 'sfx', at: { stepId: 'ch', edge: 'start', offsetFrames: 0 }, role: 'impact', volumeDb: -9 },
		],
	},
	{
		id: 'before-after-wipe',
		label: 'Before / After + Swish',
		hint: 'Comparison wipe sweeps across frame with Before/After tags + swish',
		priority: 'P1',
		placement: 'moment',
		anchor: 'start',
		steps: [
			{ id: 'ba', kind: 'component', at: 0, len: 2.4, component: 'BeforeAfter', space: 'screen', box: { x: 0, y: 0, w: 100, h: 100 }, props: { beforeLabel: 'BEFORE', afterLabel: 'AFTER', startPct: 10, endPct: 85 } },
			{ kind: 'sfx', at: { stepId: 'ba', edge: 'start', offsetFrames: 2 }, role: 'whoosh_out', volumeDb: -12 },
		],
	},
	{
		id: 'glitch-cut-sfx',
		label: 'Glitch + Stutter SFX',
		hint: 'RGB digital tear bars synced tightly with granular glitch audio',
		priority: 'P1',
		placement: 'moment',
		anchor: 'center',
		steps: [
			{ id: 'gl', kind: 'component', at: 0, len: 0.45, component: 'Glitch', space: 'screen', box: { x: 0, y: 0, w: 100, h: 100 }, props: { intensity: 0.75 } },
			{ kind: 'sfx', at: { stepId: 'gl', edge: 'start', offsetFrames: 0 }, role: 'glitch_stutter', volumeDb: -10 },
		],
	},
	{
		id: 'progress-milestone',
		label: 'Progress Bar + Chime',
		hint: 'Smooth fill bar starts with UI blip and chimes upon reaching target',
		priority: 'P1',
		placement: 'region',
		defaultSize: { w: 46, h: 16 },
		steps: [
			{ id: 'pb', kind: 'component', at: 0, len: 2.5, component: 'ProgressBar', space: 'screen', box: 'anchor', props: { label: 'INSTALLING', fromPct: 0, toPct: 100, fillDuration: 1.15 } },
			{ kind: 'sfx', at: { stepId: 'pb', edge: 'start', offsetFrames: 0 }, role: 'blip', volumeDb: -14 },
			{ kind: 'sfx', at: { stepId: 'pb', edge: 'complete', offsetFrames: 0 }, role: 'chime', volumeDb: -12 },
		],
	},
];

export const COMBO_BY_ID: Record<string, Combo> = Object.fromEntries(COMBOS.map((c) => [c.id, c]));

function comboStepsFor(combo: Combo, project?: Project, fps = 30): ComboStep[] {
	if (!project?.style) return combo.steps;
	const { camera, sound: { sfx }, devices, baseline } = projectStyleProfile(project);
	const oldCamera = DEFAULT_STYLE.camera;
	const oldSfx = DEFAULT_STYLE.sound.sfx;
	const cameras = new Map<string, { original: Extract<ComboStep, { kind: 'zoom' }>; styled: Extract<ComboStep, { kind: 'zoom' }> }>();
	const titleIds = new Set<string>();
	const steps = combo.steps.map((step): ComboStep => {
		if (step.kind === 'zoom') {
			const { inFrames, outFrames, tiltDeg } = camera.zoom;
			const enter = baseline && inFrames === oldCamera.zoom.inFrames ? step.inFrames ?? inFrames : inFrames;
			const exit = baseline && outFrames === oldCamera.zoom.outFrames ? step.outFrames ?? outFrames : outFrames;
			const tilt = baseline && tiltDeg === oldCamera.zoom.tiltDeg ? step.tilt ?? tiltDeg : tiltDeg;
			const styled = { ...step, ...fitZoomFrames(enter, exit, step.len, fps), tilt };
			if (step.id) cameras.set(step.id, { original: step, styled });
			return styled;
		}
		if (step.kind === 'component') {
			if (step.id && ['Title', 'SlideTitle', 'Stamp'].includes(step.component)) titleIds.add(step.id);
			if (step.component === 'Stamp' && devices.stamp?.recipe) return { ...step, props: { ...step.props, ...devices.stamp.recipe } };
		}
		return step;
	});
	return steps.flatMap((step): ComboStep[] => {
		if (step.kind === 'mood' && step.mood === 'shake') {
			if (!camera.shake.allowed) return [];
			if (!baseline || camera.shake.intensity !== oldCamera.shake.intensity) return [{ ...step, intensity: camera.shake.intensity }];
		}
		if (step.kind !== 'sfx') return [step];
		if (sfx.density === 0) return [];
		const ref = typeof step.at === 'number' ? undefined : step.at;
		const zoom = ref && cameras.get(ref.stepId);
		const title = ref && titleIds.has(ref.stepId);
		const onZoom = sfx.onZoom;
		const onTitle = sfx.onTitle;
		if ((zoom && (!onZoom || onZoom === 'none')) || (title && (!onTitle || onTitle === 'none'))) return [];
		let role = step.role;
		let at = step.at;
		if (ref && zoom) {
			if ((!baseline || onZoom !== oldSfx.onZoom) && role.startsWith('whoosh')) role = onZoom!;
			if (ref.edge === 'start' && ref.offsetFrames === zoom.original.inFrames && ref.offsetFrames !== undefined) {
				at = { ...ref, offsetFrames: zoom.styled.inFrames };
			}
			if (ref.edge === 'end' && ref.offsetFrames === -(zoom.original.outFrames ?? oldCamera.zoom.outFrames)) {
				at = { ...ref, offsetFrames: -zoom.styled.outFrames! };
			}
		}
		if (title && (!baseline || onTitle !== oldSfx.onTitle)) role = onTitle!;
		const volumeDb = baseline && sfx.levelDb === oldSfx.levelDb ? step.volumeDb : sfx.levelDb;
		return [{ ...step, role, at, volumeDb }];
	});
}

/** Deterministic pick matching server/library.ts pickSfx so repeated placements keep the same sound. */
export function pickCatalogSfx(catalog: CatalogSfxItem[], role: string, key: string): CatalogSfxItem | null {
	const pool = catalog.filter((c) => c.role === role);
	if (!pool.length) return null;
	let h = 0;
	for (const ch of `${role}:${key}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return pool[h % pool.length];
}

export interface CompiledCombo {
	ops: SeqOp[];
	groupId: string;
	cues: { role: string; at: number; cueAt: number; offsetFrames: number; maxDuration?: number; align?: 'start' | 'end' }[];
}

/**
 * Compile a declarative Combo into an ordered list of atomic SeqOps that share one groupId, place stage components
 * strictly below zoom layers, screen components strictly above zoom layers, and SFX clips on A2+ tagged audioType: 'sfx'.
 */
export function compileComboOps(p: Project, seq: Sequence, combo: Combo, g: Geometry, resolveSfx: SfxResolver): CompiledCombo {
	const fps = seq.fps || 30;
	const steps = comboStepsFor(combo, p, fps);
	const groupId = `C${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
	const momentAnchor = combo.anchor ?? 'center';
	const baseAt = combo.placement === 'moment' && combo.steps[0]?.kind === 'component'
		? momentAnchor === 'start'
			? Math.max(0, g.time)
			: Math.max(0, g.time - (combo.steps[0].len ?? 1) / 2)
		: Math.max(0, g.time);

	const spans = new Map<string, { start: number; end: number; beats: Record<string, number> }>();
	const resolveRef = (ref: TimeRef): { cueAt: number; offsetFrames: number; targetAt: number } => {
		if (typeof ref === 'number') {
			const t = Math.max(0, snapT(baseAt + ref, fps));
			return { cueAt: baseAt + ref, offsetFrames: 0, targetAt: t };
		}
		const prev = spans.get(ref.stepId) ?? { start: baseAt, end: baseAt, beats: {} };
		const edgeT = ref.edge === 'start'
			? prev.start
			: ref.edge === 'end'
				? prev.end
				: prev.start + (prev.beats[ref.edge] ?? (prev.end - prev.start));
		const cueAt = edgeT + (ref.offsetSec ?? 0);
		const off = ref.offsetFrames ?? 0;
		const targetAt = Math.max(0, snapT(cueAt + off / fps, fps));
		return { cueAt: snapT(cueAt, fps), offsetFrames: off, targetAt };
	};

	const syncOf = (step: ComboStep): ClipSync | undefined => {
		if (typeof step.at === 'number') return undefined;
		const off = (step.at.offsetFrames ?? 0) + (step.at.offsetSec ? Math.round(step.at.offsetSec * fps) : 0);
		return {
			step: step.at.stepId,
			beat: step.at.edge,
			offsetFrames: off,
			...(step.kind === 'sfx' && step.trimToTyping ? { trimTo: 'typingEnd' } : {}),
			...(step.kind === 'sfx' && step.align ? { align: step.align } : {}),
		};
	};

	const anchorBox = (size?: { w: number; h: number }, comp?: string): Region => {
		if (g.region) return g.region;
		const s = sizeIn(seq, size ?? combo.defaultSize ?? (comp ? defaultBoxFor(comp) : { w: 40, h: 20 }));
		const pt = g.point ?? { x: 50, y: 50 };
		return {
			x: Math.min(100 - s.w, Math.max(0, pt.x - s.w / 2)),
			y: Math.min(100 - s.h, Math.max(0, pt.y - s.h / 2)),
			w: s.w,
			h: s.h,
		};
	};

	// First pass: resolve visual spans and component beat maps in recipe order.
	const resolvedTimes = steps.map((step) => {
		const r = resolveRef(step.at);
		const len = step.kind === 'sfx' ? 0 : step.len;
		let content: Record<string, unknown> | undefined;
		let beats: Record<string, number> = {};
		if (step.kind === 'component') {
			const space = step.space ?? defaultSpaceFor(step.component);
			const box = step.box && step.box !== 'anchor' ? boxIn(seq, step.box) : anchorBox(step.size, step.component);
			content = componentContent(step.component, propsIn(seq, step.component, step.props), box, space);
			beats = componentBeats(content as { component?: string; props?: Record<string, unknown>; enter?: { durationFrames?: number } }, fps);
		}
		const span = { start: r.targetAt, end: snapT(r.targetAt + len, fps), beats };
		if (step.id) spans.set(step.id, span);
		return { step, content, ...r, span };
	});

	let curP = p;
	const ops: SeqOp[] = [];
	const pushAndApply = (batch: SeqOp[]) => {
		if (!batch.length) return;
		ops.push(...batch);
		curP = applySeqOps(curP, batch).project;
	};
	const curSeq = () => curP.sequences.find((q) => q.id === seq.id) ?? curP.sequences[0];

	// 1) Stage components first, tracking the highest video track they land on.
	let maxStageIdx = 0;
	for (const item of resolvedTimes) {
		if (item.step.kind !== 'component') continue;
		const space = item.step.space ?? defaultSpaceFor(item.step.component);
		if (space !== 'stage') continue;
		const tr = pickTrack(curP, curSeq(), item.span.start, item.step.len, 'stage');
		maxStageIdx = Math.max(maxStageIdx, tr.index);
		const sync = syncOf(item.step);
		pushAndApply([
			...tr.ops,
			{
				op: 'add_clip', track: tr.track, at: item.span.start, duration: item.step.len,
				name: item.step.name ?? combo.label, group: groupId,
				...(item.step.id ? { comboStep: item.step.id } : {}), ...(sync ? { sync } : {}),
				component: item.content!,
				why: `${combo.label} (combo)`,
			},
		]);
	}

	// 2) Camera zoom / tilt above all stage overlays and below any screen overlays.
	for (const item of resolvedTimes) {
		if (item.step.kind !== 'zoom') continue;
		// A box that is outlined or lit needs air around it, or its line sits on the edge of the frame.
		const marked = steps.some((s) => s.kind === 'component' && s.box === 'anchor' && s.component === 'Highlight') ? 1.34 : steps.some((s) => s.kind === 'component' && s.box === 'anchor' && s.component === 'Spotlight') ? 1.16 : 1;
		const to = item.step.to && item.step.to !== 'anchor' ? item.step.to : airy(anchorBox(), marked);
		pushAndApply(cameraTiltOps(curP, curSeq(), {
			at: item.span.start, len: item.step.len, to, name: item.step.name ?? combo.label,
			inFrames: item.step.inFrames, outFrames: item.step.outFrames, tilt: item.step.tilt,
			group: groupId, minIndex: maxStageIdx + 1,
			comboStep: item.step.id, sync: syncOf(item.step),
		}));
	}

	// 3) Screen components and moods above the zoom band.
	for (const item of resolvedTimes) {
		if (item.step.kind === 'component') {
			const space = item.step.space ?? defaultSpaceFor(item.step.component);
			if (space === 'stage') continue;
			const len = item.step.len ?? defaultLenFor(item.step.component);
			const tr = pickTrack(curP, curSeq(), item.span.start, len, 'screen');
			const sync = syncOf(item.step);
			pushAndApply([
				...tr.ops,
				{
					op: 'add_clip', track: tr.track, at: item.span.start, duration: len,
					name: item.step.name ?? item.step.component, group: groupId,
					...(item.step.id ? { comboStep: item.step.id } : {}), ...(sync ? { sync } : {}),
					component: item.content!,
					why: `${combo.label} (combo)`,
				},
			]);
		} else if (item.step.kind === 'mood') {
			pushAndApply(moodGroupOps(curP, curSeq(), item.step.mood, item.span.start, item.step.len, item.step.intensity ?? 0.6, groupId, {
				comboStep: item.step.id, sync: syncOf(item.step),
			}));
		}
	}

	// 4) Synchronized SFX clips on A2+ tagged audioType: 'sfx'.
	const cues: CompiledCombo['cues'] = [];
	const knownItemIds = new Map<string, string>();
	for (const item of resolvedTimes) {
		if (item.step.kind !== 'sfx') continue;
		const s = item.step;
		const resolved = resolveSfx(s.role, `${combo.id}:${s.key ?? s.role}`);
		let maxDuration = s.maxDuration;
		if (s.trimToTyping) {
			const refSpan = spans.get(s.trimToTyping);
			if (refSpan) {
				const endBeat = refSpan.start + (refSpan.beats.typingEnd ?? (refSpan.end - refSpan.start));
				maxDuration = Math.max(1 / fps, endBeat - item.targetAt);
			}
		}
		const dur = resolved
			? Math.max(1 / fps, Math.min(resolved.duration || 1, maxDuration ?? (resolved.duration || 1)))
			: (maxDuration ?? 1);
		const startAt = s.align === 'end' ? Math.max(0, snapT(item.targetAt - dur, fps)) : item.targetAt;
		cues.push({ role: s.role, at: startAt, cueAt: item.cueAt, offsetFrames: item.offsetFrames, maxDuration, ...(s.align ? { align: s.align } : {}) });
		if (!resolved) continue;
		const sfxOps = sfxClipOps(curP, curSeq(), resolved, startAt, {
			duration: maxDuration, volumeDb: s.volumeDb ?? -11, group: groupId,
			name: `${resolved.role.replace(/_/g, ' ')} (${combo.label})`,
			why: `${combo.label} audio`, knownItemIds,
			comboStep: s.id, sync: syncOf(s),
		});
		pushAndApply(sfxOps.ops);
	}

	return { ops, groupId, cues };
}

/** Browser helper: copies the unique SFX files needed by `combo` into `<dir>/media/sfx` via `/api/v2/library`. */
export async function resolveComboSfxBrowser(dir: string, combo: Combo, project?: Project, fps?: number): Promise<Map<string, ResolvedSfx>> {
	const out = new Map<string, ResolvedSfx>();
	const roles = [...new Set(comboStepsFor(combo, project, fps).filter((s): s is Extract<ComboStep, { kind: 'sfx' }> => s.kind === 'sfx').map((s) => `${s.role}|${s.key ?? s.role}`))];
	if (!roles.length) return out;
	const lib = await fetch('/api/library', { headers: { 'X-Studio': '1' } }).then((x) => x.json()) as { sfx: CatalogSfxItem[] };
	await Promise.all(roles.map(async (token) => {
		const [role, key] = token.split('|');
		const pick = pickCatalogSfx(lib.sfx ?? [], role, `${combo.id}:${key}`);
		if (!pick) return;
		const r = await fetch('/api/v2/library', {
			method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
			body: JSON.stringify({ dir, kind: 'sfx', id: pick.id }),
		}).then((x) => x.json()) as ResolvedSfx & { error?: string };
		if (!r.error && r.path) out.set(role, r);
	}));
	return out;
}
