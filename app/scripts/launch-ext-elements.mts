/**
 * Custom animated Generated element specs for the extended Chumps Lab Studio launch tour.
 * Re-exports the 4 specs from `launch-elements.mts` and adds 3 new `footage-first` diagrams.
 * Zero LLM calls: hand-authored, schema-parsed, and validated via `checkSpec()`.
 *
 * Run standalone to validate all 7 specs:
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-ext-elements.mts
 */
import { checkSpec, ElementSpec } from '../../engine/src/element/spec';
import {
	ChumpsLabWordmark,
	EditingHoursClock,
	LAUNCH_ELEMENTS,
	LocalStackDiagram,
	OpsCommandPulse,
	type ElementBundle,
} from './launch-elements.mts';

export { ChumpsLabWordmark, EditingHoursClock, LocalStackDiagram, OpsCommandPulse, type ElementBundle };

/** 5. Product scope counter grid highlighting workspaces, tools, effects, combos, SFX, and typed ops. */
export const FeatureTourCounters: ElementBundle = {
	id: 'feature-tour-counters',
	label: 'Feature Tour Capability Counters',
	spec: ElementSpec.parse({
		name: 'Feature Tour Counters',
		description: 'Four animated capability cards summarizing workspaces, tools, effects, combos, SFX, and typed ops',
		viewBox: [780, 260],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 10, y: 14, width: 760, height: 232, rx: 22, ry: 22, fill: '#0b0e14', opacity: 0.94, stroke: '$accentCol', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			// Card 1: 8 Workspaces / 15 Tools (2 text nodes)
			{ type: 'rect', attrs: { x: 28, y: 34, width: 352, height: 88, rx: 14, ry: 14, fill: '#151c28', stroke: '#64d2ff', strokeWidth: 2.5 }, appear: { at: 0.10, kind: 'slide-right', duration: 0.32 } },
			{ type: 'text', text: '8 WORKSPACES · 15 TOOLS', attrs: { x: 204, y: 64, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '#64d2ff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.14, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'Premiere panels & default shortcuts', attrs: { x: 204, y: 98, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#d6deeb', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.18, kind: 'fade', duration: 0.25 } },

			// Card 2: 34 Video + 14 Audio Effects (2 text nodes)
			{ type: 'rect', attrs: { x: 400, y: 34, width: 352, height: 88, rx: 14, ry: 14, fill: '#151c28', stroke: '$accentCol', strokeWidth: 2.5 }, appear: { at: 0.22, kind: 'slide-left', duration: 0.32 } },
			{ type: 'text', text: '34 VIDEO + 14 AUDIO FX', attrs: { x: 576, y: 64, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '$accentCol', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.26, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'Lumetri, curves, scopes & 21 transitions', attrs: { x: 576, y: 98, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#d6deeb', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.30, kind: 'fade', duration: 0.25 } },

			// Card 3: 21 Combos / 206 CC0 SFX (2 text nodes)
			{ type: 'rect', attrs: { x: 28, y: 138, width: 352, height: 88, rx: 14, ry: 14, fill: '#151c28', stroke: '#ff453a', strokeWidth: 2.5 }, appear: { at: 0.34, kind: 'slide-right', duration: 0.32 } },
			{ type: 'text', text: '21 COMBOS · 206 CC0 SFX', attrs: { x: 204, y: 168, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '#ff453a', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.38, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: '42 sound roles + zoom-following tags', attrs: { x: 204, y: 202, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#d6deeb', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.42, kind: 'fade', duration: 0.25 } },

			// Card 4: 51 Typed Ops / 1 Undo (2 text nodes)
			{ type: 'rect', attrs: { x: 400, y: 138, width: 352, height: 88, rx: 14, ry: 14, fill: '#151c28', stroke: '#30d158', strokeWidth: 2.5 }, appear: { at: 0.46, kind: 'slide-left', duration: 0.32 } },
			{ type: 'text', text: '51 TYPED OPS · 1 UNDO', attrs: { x: 576, y: 168, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '#30d158', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.50, kind: 'fade', duration: 0.25 } },
			{ type: 'text', text: 'JSON patch history & .otio handoff', attrs: { x: 576, y: 202, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#d6deeb', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.54, kind: 'fade', duration: 0.25 } },
		],
	}),
	params: { accentCol: 'accent' },
};

/** 6. Strict Offline Mode diagram: CLS_OFFLINE=1 socket-level block across Node server, Python sidecar, and Electron window. */
export const StrictOfflineShield: ElementBundle = {
	id: 'strict-offline-shield',
	label: 'Strict Offline Mode Guard',
	spec: ElementSpec.parse({
		name: 'Strict Offline Shield',
		description: 'Animated diagram of CLS_OFFLINE=1 blocking non-loopback network calls across server, sidecar, and desktop app',
		viewBox: [840, 280],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 12, y: 26, width: 816, height: 242, rx: 22, ry: 22, fill: '#0b0e14', opacity: 0.95, stroke: '#30d158', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.32 },
			},
			{
				type: 'rect',
				attrs: { x: 150, y: 8, width: 540, height: 36, rx: 18, ry: 18, fill: '#30d158' },
				appear: { at: 0.08, kind: 'drop', duration: 0.3 },
			},
			{
				type: 'text',
				text: 'STRICT OFFLINE MODE · CLS_OFFLINE=1',
				attrs: { x: 420, y: 26, fontSize: 20, fontWeight: 900, fontFamily: 'display', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' },
				appear: { at: 0.12, kind: 'fade', duration: 0.25 },
			},
			// Shield emblem on left
			{
				type: 'path',
				origin: [106, 148],
				attrs: { d: 'M 106 72 L 162 94 L 162 150 C 162 188 136 214 106 228 C 76 214 50 188 50 150 L 50 94 Z', fill: '#13261b', stroke: '#30d158', strokeWidth: 4, strokeLinejoin: 'round' },
				appear: { at: 0.16, kind: 'pop', duration: 0.4 },
				anim: [{ prop: 'scale', kind: 'sin', from: 0.98, to: 1.03, period: 1.8 }],
			},
			{
				type: 'path',
				attrs: { d: 'M 84 150 L 100 166 L 132 128', fill: 'none', stroke: '$accentCol', strokeWidth: 7, strokeLinecap: 'round', strokeLinejoin: 'round' },
				appear: { at: 0.34, kind: 'draw', duration: 0.4 },
			},
			// 3 guarded layers in center
			{ type: 'rect', attrs: { x: 188, y: 66, width: 326, height: 48, rx: 10, ry: 10, fill: '#151c28', stroke: '#30d158', strokeWidth: 2 }, appear: { at: 0.22, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'NODE SERVER · offline.ts', attrs: { x: 351, y: 90, fontSize: 21, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.26, kind: 'fade', duration: 0.25 } },

			{ type: 'rect', attrs: { x: 188, y: 124, width: 326, height: 48, rx: 10, ry: 10, fill: '#151c28', stroke: '#30d158', strokeWidth: 2 }, appear: { at: 0.30, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'SIDECAR · offline.py', attrs: { x: 351, y: 148, fontSize: 21, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.34, kind: 'fade', duration: 0.25 } },

			{ type: 'rect', attrs: { x: 188, y: 182, width: 326, height: 48, rx: 10, ry: 10, fill: '#151c28', stroke: '#30d158', strokeWidth: 2 }, appear: { at: 0.38, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'DESKTOP APP · Electron', attrs: { x: 351, y: 206, fontSize: 21, fontWeight: 800, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.42, kind: 'fade', duration: 0.25 } },

			// Right status panel: wider 272px boxes so text fits with clean horizontal padding
			{ type: 'rect', attrs: { x: 534, y: 66, width: 272, height: 76, rx: 12, ry: 12, fill: '#13261b', stroke: '#30d158', strokeWidth: 2.5 }, appear: { at: 0.46, kind: 'pop', duration: 0.3 } },
			{ type: 'text', text: 'LOCAL ALLOWED', attrs: { x: 670, y: 92, fontSize: 20, fontWeight: 900, fontFamily: 'display', fill: '#30d158', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.50, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '127.0.0.1 / Qwen', attrs: { x: 670, y: 122, fontSize: 20, fontWeight: 700, fontFamily: 'mono', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.52, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 534, y: 154, width: 272, height: 76, rx: 12, ry: 12, fill: '#2a1216', stroke: '#ff453a', strokeWidth: 2.5 }, appear: { at: 0.54, kind: 'pop', duration: 0.3 } },
			{ type: 'text', text: 'OUTBOUND BLOCKED', attrs: { x: 670, y: 180, fontSize: 20, fontWeight: 900, fontFamily: 'display', fill: '#ff453a', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'Zero cloud calls', attrs: { x: 670, y: 210, fontSize: 20, fontWeight: 700, fontFamily: 'body', fill: '#ffd60a', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.60, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { accentCol: 'accent' },
};

/** 7. OpenTimelineIO (.otio) NLE handoff diagram. */
export const OtioHandoffDiagram: ElementBundle = {
	id: 'otio-handoff-diagram',
	label: 'OpenTimelineIO NLE Handoff',
	spec: ElementSpec.parse({
		name: 'OTIO Handoff Diagram',
		description: 'Animated OpenTimelineIO handoff flow showing clips, transitions, speed, markers, and SRT arriving in Premiere Pro and DaVinci Resolve',
		viewBox: [840, 260],
		params: [{ key: 'accentCol', label: 'Accent', type: 'color', default: 'accent' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 12, y: 12, width: 816, height: 236, rx: 22, ry: 22, fill: '#0b0e14', opacity: 0.94, stroke: '#64d2ff', strokeWidth: 3 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			// Source box (248px wide for clean margins)
			{ type: 'rect', attrs: { x: 32, y: 54, width: 248, height: 152, rx: 14, ry: 14, fill: '#151c28', stroke: '$accentCol', strokeWidth: 2.5 }, appear: { at: 0.1, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'CHUMPS LAB', attrs: { x: 156, y: 108, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '$accentCol', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.14, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'Cuts · Speed · Markers', attrs: { x: 156, y: 152, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#ffffff', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.18, kind: 'fade', duration: 0.2 } },

			// Arrow 1
			{ type: 'line', attrs: { x1: 286, y1: 130, x2: 324, y2: 130, stroke: '#64d2ff', strokeWidth: 4, strokeLinecap: 'round' }, appear: { at: 0.26, kind: 'draw', duration: 0.3 } },
			{
				type: 'circle',
				attrs: { cx: 288, cy: 130, r: 6, fill: '$accentCol' },
				anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 34, period: 1.0 }],
			},

			// Center .otio bundle (216px wide for clean margins)
			{ type: 'rect', attrs: { x: 330, y: 46, width: 216, height: 168, rx: 16, ry: 16, fill: '#64d2ff' }, appear: { at: 0.32, kind: 'pop', duration: 0.35 } },
			{ type: 'text', text: '.OTIO', attrs: { x: 438, y: 100, fontSize: 34, fontWeight: 900, fontFamily: 'display', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.36, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '+ .SRT & manifest', attrs: { x: 438, y: 152, fontSize: 19, fontWeight: 800, fontFamily: 'mono', fill: '#0b0e14', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.40, kind: 'fade', duration: 0.2 } },

			// Arrow 2 (fork)
			{ type: 'path', attrs: { d: 'M 552 130 L 588 86 M 552 130 L 588 174', fill: 'none', stroke: '$accentCol', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.48, kind: 'draw', duration: 0.35 } },

			// Destination NLEs (216px wide)
			{ type: 'rect', attrs: { x: 594, y: 44, width: 216, height: 74, rx: 12, ry: 12, fill: '#151c28', stroke: '#9f7aea', strokeWidth: 2.5 }, appear: { at: 0.54, kind: 'rise', duration: 0.3 } },
			{ type: 'text', text: 'PREMIERE PRO', attrs: { x: 702, y: 72, fontSize: 21, fontWeight: 900, fontFamily: 'display', fill: '#d6bcfa', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'v26 / v27', attrs: { x: 702, y: 99, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.60, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 594, y: 142, width: 216, height: 74, rx: 12, ry: 12, fill: '#151c28', stroke: '#ff453a', strokeWidth: 2.5 }, appear: { at: 0.62, kind: 'rise', duration: 0.3 } },
			{ type: 'text', text: 'DAVINCI RESOLVE', attrs: { x: 702, y: 170, fontSize: 20, fontWeight: 900, fontFamily: 'display', fill: '#ff8a80', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.66, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '18.5+ · Avid', attrs: { x: 702, y: 197, fontSize: 19, fontWeight: 700, fontFamily: 'body', fill: '#e6edf7', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.68, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { accentCol: 'accent' },
};

export const LAUNCH_EXT_ELEMENTS: ElementBundle[] = [
	...LAUNCH_ELEMENTS,
	FeatureTourCounters,
	StrictOfflineShield,
	OtioHandoffDiagram,
];

if (process.argv[1]?.endsWith('launch-ext-elements.mts')) {
	let errors = 0;
	let warnings = 0;
	for (const el of LAUNCH_EXT_ELEMENTS) {
		const issues = checkSpec(el.spec);
		const errs = issues.filter((i) => i.level === 'error');
		const warns = issues.filter((i) => i.level === 'warn');
		errors += errs.length;
		warnings += warns.length;
		console.log(`${el.id}: ${errs.length} errors, ${warns.length} warnings`);
		for (const i of issues) console.log(`  [${i.level}] ${i.where}: ${i.message}`);
	}
	if (errors > 0 || warnings > 0) process.exit(1);
	console.log(`All ${LAUNCH_EXT_ELEMENTS.length} Generated elements validated cleanly (0 errors, 0 warnings).`);
}
