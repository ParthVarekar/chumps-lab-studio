/**
 * Custom animated Generated element specs designed for the Chumps Lab Studio launch video.
 * Zero LLM calls: every spec is hand-authored, schema-parsed, and statically checked via checkSpec().
 *
 * Run standalone to validate:
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-elements.mts
 */
import { checkSpec, ElementSpec, type ElementSpec as ElementSpecType } from '../../engine/src/element/spec';

export interface ElementBundle {
	id: string;
	label: string;
	spec: ElementSpecType;
	params: Record<string, unknown>;
}

/** 1. Placeholder brand wordmark (flagged as placeholder in docs/launch/launch-video.md for user's real logo). */
export const ChumpsLabWordmark: ElementBundle = {
	id: 'chumps-lab-wordmark',
	label: 'Chumps Lab Studio Wordmark (Placeholder)',
	spec: ElementSpec.parse({
		name: 'Chumps Lab Wordmark',
		description: 'Clean brand wordmark built from footage-first tokens (placeholder for final user logo)',
		viewBox: [720, 260],
		params: [
			{ key: 'title', label: 'Brand Name', type: 'text', default: 'CHUMPS LAB' },
			{ key: 'subtitle', label: 'Sub-label', type: 'text', default: 'STUDIO' },
			{ key: 'accentCol', label: 'Accent Colour', type: 'color', default: 'accent' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 18, y: 18, width: 684, height: 224, rx: 24, ry: 24, fill: '#0b0e14', opacity: 0.94, stroke: '$accentCol', strokeWidth: 4 },
				appear: { at: 0, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'group',
				origin: [106, 130],
				appear: { at: 0.08, kind: 'pop', duration: 0.4 },
				children: [
					{ type: 'rect', attrs: { x: 46, y: 70, width: 120, height: 120, rx: 22, ry: 22, fill: '$accentCol' } },
					{ type: 'rect', attrs: { x: 64, y: 92, width: 84, height: 14, rx: 6, ry: 6, fill: '#0b0e14' } },
					{ type: 'rect', attrs: { x: 64, y: 114, width: 52, height: 12, rx: 5, ry: 5, fill: '#0b0e14' } },
					{ type: 'rect', attrs: { x: 64, y: 134, width: 70, height: 12, rx: 5, ry: 5, fill: '#0b0e14' } },
					{ type: 'polygon', attrs: { points: '124,116 124,166 156,141', fill: '#ff453a', stroke: '#0b0e14', strokeWidth: 3, strokeLinejoin: 'round' } },
				],
			},
			{
				type: 'line',
				attrs: { x1: 72, y1: 86, x2: 72, y2: 174, stroke: '#ff453a', strokeWidth: 4, strokeLinecap: 'round' },
				appear: { at: 0.25, kind: 'fade', duration: 0.25 },
				anim: [{ prop: 'translateX', kind: 'sin', from: 0, to: 68, period: 2.2 }],
			},
			{
				type: 'text',
				text: '{{$title}}',
				attrs: { x: 196, y: 118, fontSize: 66, fontWeight: 900, fontFamily: 'display', fill: '#ffffff', textAnchor: 'start', dominantBaseline: 'central', letterSpacing: 1 },
				appear: { at: 0.14, kind: 'slide-right', duration: 0.42 },
			},
			{
				type: 'rect',
				attrs: { x: 196, y: 158, width: 156, height: 40, rx: 10, ry: 10, fill: '$accentCol' },
				appear: { at: 0.28, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'text',
				text: '{{$subtitle}}',
				attrs: { x: 274, y: 178, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central', letterSpacing: 3 },
				appear: { at: 0.32, kind: 'fade', duration: 0.3 },
			},
			{
				type: 'text',
				text: 'LOCAL AI VIDEO EDITOR',
				attrs: { x: 372, y: 178, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#d6deeb', textAnchor: 'start', dominantBaseline: 'central', letterSpacing: 1.5 },
				appear: { at: 0.38, kind: 'rise', duration: 0.35 },
			},
			{
				type: 'line',
				attrs: { x1: 196, y1: 214, x2: 668, y2: 214, stroke: '$accentCol', strokeWidth: 5, strokeLinecap: 'round' },
				appear: { at: 0.42, kind: 'draw', duration: 0.55 },
			},
		],
	}),
	params: { title: 'CHUMPS LAB', subtitle: 'STUDIO', accentCol: 'accent' },
};

/** 2. Problem beat graphic: fast-spinning editing clock + stacked manual chore bars. */
export const EditingHoursClock: ElementBundle = {
	id: 'editing-hours-clock',
	label: 'Manual Editing Hours Clock',
	spec: ElementSpec.parse({
		name: 'Editing Hours Clock',
		description: 'Spinning clock beside staggered manual editing task bars',
		viewBox: [500, 300],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 10, y: 10, width: 480, height: 280, rx: 20, ry: 20, fill: '#0b0e14', opacity: 0.92, stroke: '#ff453a', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			{
				type: 'circle',
				attrs: { cx: 106, cy: 132, r: 64, fill: '#151a24', stroke: '$accentCol', strokeWidth: 5 },
				appear: { at: 0.08, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'line',
				repeat: { count: 12 },
				attrs: {
					x1: '=106 + 48*cos(i*pi/6)',
					y1: '=132 + 48*sin(i*pi/6)',
					x2: '=106 + 56*cos(i*pi/6)',
					y2: '=132 + 56*sin(i*pi/6)',
					stroke: '#8a95a8',
					strokeWidth: 3,
					strokeLinecap: 'round',
				},
				appear: { at: 0.12, kind: 'fade', duration: 0.3 },
			},
			{
				type: 'line',
				origin: [106, 132],
				attrs: { x1: 106, y1: 132, x2: 106, y2: 82, stroke: '#ffffff', strokeWidth: 4, strokeLinecap: 'round' },
				anim: [{ prop: 'rotate', kind: 'loop', from: 0, to: 360, period: 1.1 }],
			},
			{
				type: 'line',
				origin: [106, 132],
				attrs: { x1: 106, y1: 132, x2: 138, y2: 132, stroke: '#ff453a', strokeWidth: 5, strokeLinecap: 'round' },
				anim: [{ prop: 'rotate', kind: 'loop', from: 0, to: 360, period: 4.4 }],
			},
			{ type: 'circle', attrs: { cx: 106, cy: 132, r: 6, fill: '$accentCol' } },
			{
				type: 'text',
				text: 'MANUAL EDITING',
				attrs: { x: 204, y: 46, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#ff453a', textAnchor: 'start', dominantBaseline: 'central' },
				appear: { at: 0.1, kind: 'rise', duration: 0.3 },
			},
			{ type: 'rect', attrs: { x: 204, y: 80, width: 256, height: 36, rx: 8, ry: 8, fill: '#1e2533', stroke: '$accentCol', strokeWidth: 2 }, appear: { at: 0.18, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'ZOOMS & PANS', attrs: { x: 222, y: 98, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.22, kind: 'fade', duration: 0.25 } },

			{ type: 'rect', attrs: { x: 204, y: 126, width: 256, height: 36, rx: 8, ry: 8, fill: '#1e2533', stroke: '$accentCol', strokeWidth: 2 }, appear: { at: 0.32, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'SYNCING SFX', attrs: { x: 222, y: 144, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.36, kind: 'fade', duration: 0.25 } },

			{ type: 'rect', attrs: { x: 204, y: 172, width: 256, height: 36, rx: 8, ry: 8, fill: '#1e2533', stroke: '$accentCol', strokeWidth: 2 }, appear: { at: 0.46, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'TIMING CAPTIONS', attrs: { x: 222, y: 190, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.50, kind: 'fade', duration: 0.25 } },

			{ type: 'rect', attrs: { x: 204, y: 218, width: 256, height: 36, rx: 8, ry: 8, fill: '#1e2533', stroke: '#ff453a', strokeWidth: 2 }, appear: { at: 0.60, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'CUTTING SILENCE', attrs: { x: 222, y: 236, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ffd60a', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.64, kind: 'fade', duration: 0.25 } },

			{
				type: 'circle',
				attrs: { cx: 36, cy: 244, r: 7, fill: '#ff453a' },
				anim: [{ prop: 'opacity', kind: 'sin', from: 0.35, to: 1, period: 0.9 }],
			},
			{
				type: 'text',
				text: 'HOURS LOST',
				attrs: { x: 52, y: 244, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ff453a', textAnchor: 'start', dominantBaseline: 'central' },
				appear: { at: 0.5, kind: 'fade', duration: 0.35 },
			},
		],
	}),
	params: { accentCol: 'accent' },
};

/** 3. Local-first architecture badge: Editor + Local Qwen + GPU/CPU Export -> MP4 on your machine. */
export const LocalStackDiagram: ElementBundle = {
	id: 'local-stack-diagram',
	label: '100% Local Machine Stack',
	spec: ElementSpec.parse({
		name: 'Local Stack Diagram',
		description: 'Animated diagram showing editor, local Qwen model, and local export running on your machine',
		viewBox: [800, 260],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 26, width: 772, height: 216, rx: 22, ry: 22, fill: '#0b0e14', opacity: 0.94, stroke: '$accentCol', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'rect',
				attrs: { x: 160, y: 8, width: 480, height: 36, rx: 18, ry: 18, fill: '$accentCol' },
				appear: { at: 0.08, kind: 'drop', duration: 0.35 },
			},
			{
				type: 'text',
				text: 'YOUR OWN MACHINE · ZERO UPLOAD',
				attrs: { x: 400, y: 26, fontSize: 19, fontWeight: 900, fontFamily: 'display', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' },
				appear: { at: 0.12, kind: 'fade', duration: 0.25 },
			},
			// Node 1: Local Qwen
			{ type: 'rect', attrs: { x: 36, y: 76, width: 214, height: 124, rx: 14, ry: 14, fill: '#151c28', stroke: '#30d158', strokeWidth: 3 }, appear: { at: 0.18, kind: 'rise', duration: 0.35 } },
			{ type: 'text', text: 'LOCAL AI', attrs: { x: 143, y: 118, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#30d158', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.22, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'Qwen4-35B-A3B', attrs: { x: 143, y: 158, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.26, kind: 'fade', duration: 0.25 } },

			// Flow line 1 + pulse dot
			{ type: 'line', attrs: { x1: 256, y1: 138, x2: 288, y2: 138, stroke: '$accentCol', strokeWidth: 4, strokeLinecap: 'round' }, appear: { at: 0.32, kind: 'draw', duration: 0.3 } },
			{
				type: 'circle',
				attrs: { cx: 258, cy: 138, r: 6, fill: '$accentCol' },
				anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 28, period: 1.0 }],
			},

			// Node 2: Local ASR + Renderer
			{ type: 'rect', attrs: { x: 293, y: 76, width: 214, height: 124, rx: 14, ry: 14, fill: '#151c28', stroke: '$accentCol', strokeWidth: 3 }, appear: { at: 0.36, kind: 'rise', duration: 0.35 } },
			{ type: 'text', text: 'ASR + EDITOR', attrs: { x: 400, y: 118, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '$accentCol', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.40, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'Parakeet + Remotion', attrs: { x: 400, y: 158, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.44, kind: 'fade', duration: 0.25 } },

			// Flow line 2 + pulse dot
			{ type: 'line', attrs: { x1: 513, y1: 138, x2: 545, y2: 138, stroke: '$accentCol', strokeWidth: 4, strokeLinecap: 'round' }, appear: { at: 0.50, kind: 'draw', duration: 0.3 } },
			{
				type: 'circle',
				attrs: { cx: 515, cy: 138, r: 6, fill: '$accentCol' },
				anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 28, period: 1.0, delay: 0.25 }],
			},

			// Node 3: GPU / CPU Export
			{ type: 'rect', attrs: { x: 550, y: 76, width: 214, height: 124, rx: 14, ry: 14, fill: '#151c28', stroke: '#0a84ff', strokeWidth: 3 }, appear: { at: 0.54, kind: 'rise', duration: 0.35 } },
			{ type: 'text', text: 'EXPORT', attrs: { x: 657, y: 118, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#64d2ff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'NVENC or x264 CPU', attrs: { x: 657, y: 158, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.62, kind: 'fade', duration: 0.25 } },
		],
	}),
	params: { accentCol: 'accent' },
};

/** 4. Unified command layer diagram: UI / AI / Scripts -> Typed Ops -> Preview & Export. */
export const OpsCommandPulse: ElementBundle = {
	id: 'ops-command-pulse',
	label: 'Typed Ops Command Layer',
	spec: ElementSpec.parse({
		name: 'Ops Command Pulse',
		description: 'Shows UI, AI, and scripts all driving one typed ops command layer into studio.json',
		viewBox: [780, 260],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 14, width: 752, height: 232, rx: 22, ry: 22, fill: '#0b0e14', opacity: 0.94, stroke: '#334155', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			// Left 3 inputs: UI, AI, SCRIPTS
			{ type: 'rect', attrs: { x: 36, y: 38, width: 154, height: 48, rx: 10, ry: 10, fill: '#1a2232', stroke: '#64d2ff', strokeWidth: 2.5 }, appear: { at: 0.08, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'EDITOR UI', attrs: { x: 113, y: 62, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.12, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 36, y: 106, width: 154, height: 48, rx: 10, ry: 10, fill: '#1a2232', stroke: '$accentCol', strokeWidth: 2.5 }, appear: { at: 0.16, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'AI EDITOR', attrs: { x: 113, y: 130, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '$accentCol', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.20, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 36, y: 174, width: 154, height: 48, rx: 10, ry: 10, fill: '#1a2232', stroke: '#30d158', strokeWidth: 2.5 }, appear: { at: 0.24, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'SCRIPTS', attrs: { x: 113, y: 198, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#30d158', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.28, kind: 'fade', duration: 0.2 } },

			// Converging lines
			{ type: 'path', attrs: { d: 'M 194 62 L 248 130 M 194 130 L 248 130 M 194 198 L 248 130', fill: 'none', stroke: '$accentCol', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.32, kind: 'draw', duration: 0.4 } },

			// Center core: TYPED OPS (widened to 260px so studio.json + undo fits cleanly)
			{
				type: 'rect',
				origin: [384, 130],
				attrs: { x: 254, y: 72, width: 260, height: 116, rx: 16, ry: 16, fill: '$accentCol' },
				appear: { at: 0.35, kind: 'pop', duration: 0.35 },
				anim: [{ prop: 'scale', kind: 'sin', from: 0.98, to: 1.03, period: 1.6 }],
			},
			{ type: 'text', text: '51 TYPED OPS', attrs: { x: 384, y: 112, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.40, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'studio.json + undo', attrs: { x: 384, y: 148, fontSize: 19, fontWeight: 800, fontFamily: 'mono', fill: '#111827', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.44, kind: 'fade', duration: 0.25 } },

			// Diverging lines to Preview & Export
			{ type: 'path', attrs: { d: 'M 520 130 L 574 80 M 520 130 L 574 180', fill: 'none', stroke: '#ffffff', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.50, kind: 'draw', duration: 0.35 } },

			{ type: 'rect', attrs: { x: 578, y: 48, width: 168, height: 64, rx: 12, ry: 12, fill: '#151c28', stroke: '#ffffff', strokeWidth: 2.5 }, appear: { at: 0.56, kind: 'rise', duration: 0.3 } },
			{ type: 'text', text: 'LIVE PREVIEW', attrs: { x: 662, y: 80, fontSize: 20, fontWeight: 900, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.60, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 578, y: 148, width: 168, height: 64, rx: 12, ry: 12, fill: '#151c28', stroke: '#ff453a', strokeWidth: 2.5 }, appear: { at: 0.62, kind: 'rise', duration: 0.3 } },
			{ type: 'text', text: 'MATCHED MP4', attrs: { x: 662, y: 180, fontSize: 20, fontWeight: 900, fontFamily: 'body', fill: '#ffd60a', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.66, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { accentCol: 'accent' },
};

export const LAUNCH_ELEMENTS: ElementBundle[] = [
	ChumpsLabWordmark,
	EditingHoursClock,
	LocalStackDiagram,
	OpsCommandPulse,
];

if (process.argv[1]?.endsWith('launch-elements.mts')) {
	let errors = 0;
	let warnings = 0;
	for (const el of LAUNCH_ELEMENTS) {
		const issues = checkSpec(el.spec);
		const errs = issues.filter((i) => i.level === 'error');
		const warns = issues.filter((i) => i.level === 'warn');
		errors += errs.length;
		warnings += warns.length;
		console.log(`${el.id}: ${errs.length} errors, ${warns.length} warnings`);
		for (const i of issues) console.log(`  [${i.level}] ${i.where}: ${i.message}`);
	}
	if (errors > 0 || warnings > 0) process.exit(1);
	console.log(`All ${LAUNCH_ELEMENTS.length} Generated elements validated cleanly (0 errors, 0 warnings).`);
}
