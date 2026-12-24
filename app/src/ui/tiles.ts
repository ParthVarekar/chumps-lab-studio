/**
 * The library's tiles and how each one is placed. Every placement shares one idea: do it where you point.
 *   region  draw a box on the preview (or drop the tile: it lands as a default-sized box under the pointer)
 *   vector  drag from where it starts to where it points (arrows)
 *   point   click or drop at a spot
 *   moment  one click; centred on the playhead (transitions)
 *   range   captions: whole video, from the playhead, or a stretch
 */
import type { Op } from '../../shared/ops';
import type { Region } from '../store';

export type Placement = 'region' | 'vector' | 'point' | 'moment';
export interface Tile {
	id: string;
	label: string;
	hint: string;
	placement: Placement;
	/** A layer to add. Omit for tiles that map to other commands (zoom punch, shake). */
	component?: string;
	props?: Record<string, unknown>;
	len?: number; // seconds
	size?: { w: number; h: number }; // default box, % of frame (point / drop)
	space?: 'screen' | 'stage';
	anchor?: 'start' | 'center'; // moment placement relative to playhead (default: 'center')
	special?: 'zoom-punch' | 'shake';
	why?: string;
}

export const ASPECT = 16 / 9;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Geometry {
	time: number;
	region?: Region;
	point?: { x: number; y: number };
	vector?: { x0: number; y0: number; x1: number; y1: number };
}

/** The command for placing a tile with the given geometry. */
export function placeOp(t: Tile, g: Geometry): Op {
	const len = t.len ?? 3;
	if (t.special === 'zoom-punch') return { op: 'add_zoom', at: Math.max(0, g.time - 0.12), until: g.time + 0.45, to: { x: 11, y: 11, w: 78, h: 78 }, why: 'zoom punch (you added it)' };
	if (t.special === 'shake') return { op: 'add_mood', kind: 'shake', at: Math.max(0, g.time - 0.1), duration: 0.5, why: 'shake (you added it)' };
	const base = { op: 'add_layer' as const, component: t.component!, props: t.props ?? {}, space: t.space, why: `${t.label} (you added it)` };

	if (t.placement === 'moment') return { ...base, at: Math.max(0, g.time - len / 2), until: g.time + len / 2 };

	if (t.placement === 'vector') {
		const v = g.vector ?? { x0: (g.point?.x ?? 40) - 8, y0: g.point?.y ?? 50, x1: (g.point?.x ?? 40) + 8, y1: g.point?.y ?? 50 };
		const dx = (v.x1 - v.x0) * ASPECT; // both axes in "% of frame height" units so the angle is true
		const dy = v.y1 - v.y0;
		const lenH = Math.max(6, Math.hypot(dx, dy));
		const w = lenH / ASPECT;
		const cx = (v.x0 + v.x1) / 2;
		const cy = (v.y0 + v.y1) / 2;
		const h = 9;
		return { ...base, at: g.time, until: g.time + len, box: { x: +(cx - w / 2).toFixed(2), y: +(cy - h / 2).toFixed(2), w: +w.toFixed(2), h, rotation: +((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1) } };
	}

	let box: { x: number; y: number; w: number; h: number };
	if (t.placement === 'region' && g.region) box = g.region;
	else {
		const size = t.size ?? { w: 20, h: 12 };
		const p = g.point ?? { x: 50, y: 50 };
		box = { x: clamp(p.x - size.w / 2, 0, 100 - size.w), y: clamp(p.y - size.h / 2, 0, 100 - size.h), ...size };
	}
	return { ...base, at: g.time, until: g.time + len, box: { x: +box.x.toFixed(2), y: +box.y.toFixed(2), w: +box.w.toFixed(2), h: +box.h.toFixed(2) } };
}

// ------------------------------------------------------------------ the tiles
export const ADD_TILES: Tile[] = [
	{ id: 'title', label: 'Title', hint: 'A large title', placement: 'point', component: 'Title', props: { text: 'New title' }, len: 1.8, size: { w: 84, h: 22 } },
	{ id: 'big-word', label: 'Big word', hint: 'One word as big type', placement: 'point', component: 'KineticWord', props: { text: 'WORD' }, len: 1.2, size: { w: 76, h: 24 } },
	{ id: 'header', label: 'Step header', hint: 'A small line at the top', placement: 'point', component: 'Header', props: { text: 'Step' }, len: 6, size: { w: 40, h: 6 } },
	{ id: 'lower-third', label: 'Lower third', hint: 'A name and what the person does', placement: 'point', component: 'LowerThird', props: { title: 'Name', subtitle: 'Role' }, len: 4, size: { w: 42, h: 14 } },
	{ id: 'step-badge', label: 'Step badge', hint: 'A number in a circle', placement: 'point', component: 'StepBadge', props: { n: 1 }, len: 3, size: { w: 7, h: 12.4 } },
	{ id: 'chip', label: 'Colour chip', hint: 'A colour and its name', placement: 'point', component: 'ColorChip', props: { color: '#0A84FF', label: 'blue' }, len: 1.8, size: { w: 9, h: 16 } },
	{ id: 'code', label: 'Code', hint: 'Code, with lines that light up', placement: 'region', component: 'CodeBlock', props: { code: 'int main() {\n  return 0;\n}', reveal: 'lines', language: 'text' }, len: 3.5, size: { w: 60, h: 50 } },
	{ id: 'terminal', label: 'Terminal', hint: 'A command that is typed', placement: 'region', component: 'Terminal', props: { prompt: '$', command: 'echo hello', output: [], title: 'Terminal' }, len: 3, size: { w: 70, h: 24 } },
	{ id: 'slide-title', label: 'Sliding title', hint: 'A title that rushes in from the side', placement: 'point', component: 'SlideTitle', props: { text: 'Section Title', direction: 'left' }, len: 2.0, size: { w: 36, h: 14 } },
	{ id: 'tilted-label', label: 'Slanted label', hint: 'A slanted word with an outline', placement: 'point', component: 'TiltedLabel', space: 'stage', props: { text: 'Operators', angle: -26 }, len: 2.0, size: { w: 56, h: 28 } },
	{ id: 'typewriter-title', label: 'Typewriter', hint: 'Words that are typed, with a cursor', placement: 'point', component: 'TypewriterTitle', props: { text: 'Wait for it...', charsPerSecond: 18 }, len: 2.8, size: { w: 68, h: 16 } },
	{ id: 'key-caps', label: 'Shortcut', hint: 'The keys one presses, as keys', placement: 'point', component: 'KeyCaps', props: { keys: ['Ctrl', 'K'], note: '', dark: true }, len: 2.2, size: { w: 40, h: 14 } },
	{ id: 'stamp', label: 'Stamp', hint: 'FAILED or WORKS, stamped on the picture', placement: 'point', component: 'Stamp', props: { text: 'FAILED', color: '#FF453A', angle: -14 }, len: 1.8, size: { w: 44, h: 22 } },
	{ id: 'strike-replace', label: 'Strike out', hint: 'The old word is crossed out, the new one pops up', placement: 'point', component: 'StrikeReplace', props: { oldText: 'SLOW WAY', newText: 'FAST WAY' }, len: 2.6, size: { w: 60, h: 26 } },
	{ id: 'counter-roll', label: 'Counting up', hint: 'A number that counts up', placement: 'point', component: 'CounterRoll', props: { from: 0, to: 100, suffix: '%', label: 'FASTER' }, len: 2.6, size: { w: 34, h: 24 } },
	{ id: 'toast-card', label: 'Message', hint: 'A message that slides in', placement: 'point', component: 'ToastCard', props: { kind: 'success', title: 'Action complete', subtitle: 'Saved to project' }, len: 2.4, size: { w: 40, h: 13 } },
	{ id: 'diagram-flow', label: 'From here to there', hint: 'Two boxes and the arrow between them', placement: 'region', component: 'DiagramFlow', props: { fromLabel: 'CLIENT', arrowLabel: 'PROMPTS', toLabel: 'CLAUDE' }, len: 3.2, size: { w: 66, h: 28 } },
	{ id: 'doc-highlight', label: 'Quote with a marker', hint: 'A quote with its key words marked', placement: 'region', component: 'DocHighlightCard', props: { headline: 'Documentation', quote: 'Every change is applied cleanly through typed ops.', highlightText: 'through typed ops', badge: 'VERIFIED' }, len: 3.4, size: { w: 58, h: 42 } },
	{ id: 'progress-bar', label: 'Progress bar', hint: 'A bar that fills up', placement: 'region', component: 'ProgressBar', props: { label: 'INSTALLING', fromPct: 0, toPct: 100 }, len: 2.5, size: { w: 46, h: 16 } },
	{ id: 'chapter-card', label: 'Chapter card', hint: 'A number and a title over the whole picture', placement: 'moment', anchor: 'start', component: 'ChapterCard', props: { number: '01', title: 'The Setup', subtitle: 'Why standard tools fall short' }, len: 2.2 },
];

export const EFFECT_TILES: Tile[] = [
	{ id: 'hl-box', label: 'Box', hint: 'A line is drawn around it', placement: 'region', component: 'Highlight', props: { shape: 'box' }, len: 3, space: 'stage', size: { w: 24, h: 12 } },
	{ id: 'hl-ellipse', label: 'Circle it', hint: 'A circle is drawn around it', placement: 'region', component: 'Highlight', props: { shape: 'ellipse', fill: 0.12 }, len: 3, space: 'stage', size: { w: 24, h: 14 } },
	{ id: 'hl-underline', label: 'Underline', hint: 'A line is drawn below it', placement: 'region', component: 'Highlight', props: { shape: 'underline' }, len: 3, space: 'stage', size: { w: 24, h: 6 } },
	{ id: 'spotlight', label: 'Spotlight', hint: 'Everything else goes dark', placement: 'region', component: 'Spotlight', props: {}, len: 3, space: 'stage', size: { w: 30, h: 18 } },
	{ id: 'blur', label: 'Blur', hint: 'Hides text or faces', placement: 'region', component: 'BlurRegion', props: { mode: 'blur' }, len: 3, space: 'stage', size: { w: 24, h: 12 } },
	{ id: 'blackout', label: 'Blackout', hint: 'Covers it completely', placement: 'region', component: 'BlurRegion', props: { mode: 'blackout' }, len: 3, space: 'stage', size: { w: 24, h: 12 } },
	{ id: 'arrow', label: 'Arrow', hint: 'Drag from its end to its tip', placement: 'vector', component: 'Arrow', props: {}, len: 2.5, space: 'stage' },
	{ id: 'ripple', label: 'Click here', hint: 'Rings where somebody clicks', placement: 'point', component: 'ClickRipple', props: {}, len: 1.6, space: 'stage', size: { w: 8, h: 14.2 } },
	{ id: 'cursor-glide', label: 'Cursor', hint: 'A cursor goes there and clicks', placement: 'region', component: 'CursorGlide', props: {}, len: 2.2, space: 'stage', size: { w: 30, h: 26 } },
	{ id: 'bracket-callout', label: 'Bracket', hint: 'A bracket at the side, with a word', placement: 'region', component: 'BracketCallout', props: {}, len: 2.8, space: 'stage', size: { w: 36, h: 16 } },
];

export const TRANSITION_TILES: Tile[] = [
	{ id: 'flash', label: 'Flash', hint: 'White for a moment, on the cut', placement: 'moment', component: 'Flash', props: {}, len: 0.3 },
	{ id: 'dip', label: 'Dip to black', hint: 'Dark for a moment', placement: 'moment', component: 'FadeBlack', props: { mode: 'dip' }, len: 0.9 },
	{ id: 'iris', label: 'Iris', hint: 'A circle closes and opens', placement: 'moment', component: 'Reveal', props: { style: 'iris', color: 'black' }, len: 0.8 },
	{ id: 'clock', label: 'Clock wipe', hint: 'Goes round like the hand of a clock', placement: 'moment', component: 'Reveal', props: { style: 'clock', color: 'accent' }, len: 0.9 },
	{ id: 'slats', label: 'Slats', hint: 'Bars slide through, one after the other', placement: 'moment', component: 'Reveal', props: { style: 'slats', color: 'accent' }, len: 0.8 },
	{ id: 'whip', label: 'Whip blur', hint: 'A fast smear to the side', placement: 'moment', component: 'Reveal', props: { style: 'whip', color: 'white' }, len: 0.6 },
	{ id: 'wipe', label: 'Colour wipe', hint: 'A bar of colour sweeps across', placement: 'moment', component: 'Wipe', props: { direction: 'right' }, len: 0.7 },
	{ id: 'glitch', label: 'Glitch', hint: 'The picture tears for a moment', placement: 'moment', component: 'Glitch', props: {}, len: 0.5 },
	{ id: 'punch', label: 'Punch', hint: 'Closer for a beat', placement: 'moment', special: 'zoom-punch' },
	{ id: 'shake', label: 'Shake', hint: 'The camera shakes', placement: 'moment', special: 'shake' },
	{ id: 'vignette', label: 'Vignette', hint: 'Darker edges', placement: 'moment', component: 'Vignette', props: {}, len: 3 },
	{ id: 'letterbox', label: 'Letterbox', hint: 'Black bars, as in the cinema', placement: 'moment', component: 'Letterbox', props: {}, len: 4 },
	{ id: 'before-after', label: 'Before and after', hint: 'A line sweeps across and shows the difference', placement: 'moment', anchor: 'start', component: 'BeforeAfter', props: {}, len: 2.4 },
];

export const CAPTION_STYLES: { id: 'pop' | 'line' | 'karaoke' | 'word'; label: string; hint: string; props: Record<string, unknown>; /** where it goes, when that is not the usual caption strip */ box?: { x: number; y: number; w: number; h: number } }[] = [
	{ id: 'pop', label: 'Pop words', hint: 'A few big words, the current one lights up', props: { style: 'pop', maxWords: 4, size: 0.075, uppercase: true } },
	{ id: 'line', label: 'Subtitle line', hint: 'A clean line at the bottom', props: { style: 'line', maxWords: 7, size: 0.048, uppercase: false } },
	{ id: 'karaoke', label: 'Karaoke fill', hint: 'The line fills as it is said', props: { style: 'karaoke', maxWords: 6, size: 0.055, uppercase: false } },
	{ id: 'word', label: 'One word at a time', hint: 'Big single words in the middle, on the beat of your voice', props: { style: 'pop', maxWords: 1, size: 0.2, position: 'middle', uppercase: false }, box: { x: 4, y: 22, w: 92, h: 52 } },
];

export const elementTile = (name: string, spec: unknown, params: Record<string, unknown>): Tile => ({
	id: `el-${name}`, label: name, hint: 'Animated element', placement: 'region', component: 'Generated', props: { spec, params }, len: 3.5, space: 'stage', size: { w: 20, h: 35.5 },
});
