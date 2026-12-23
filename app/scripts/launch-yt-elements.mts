/**
 * High-craft "Obsidian Studio" Generated element specs (including 2 true isometric `scene3d` visuals)
 * for the 5:30 Chumps Lab Studio YouTube product launch & explainer (`T-0079`).
 *
 * Palette:
 *   Obsidian Canvas #090B10 | Elevated Slate #111622 | Hairline #242E42
 *   Bone White #F5F7FA      | Cool Silver #94A3B8
 *   Studio Amber #F5B82E    | Electric Cyan #38BDF8
 *   Emerald Safe #34D399    | Coral Contrast #FB7185
 *
 * Run standalone to validate all 7 specs (must print 0 errors, 0 warnings):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-yt-elements.mts
 */
import { checkSpec, ElementSpec } from '../../engine/src/element/spec';

export interface YtElementBundle {
	id: string;
	label: string;
	spec: ElementSpec;
	params: Record<string, unknown>;
}

/** 1. ChumpsBrandMark — Architectural obsidian brand reveal with glowing amber/cyan playhead across 3 tracks. */
export const ChumpsBrandMark: YtElementBundle = {
	id: 'chumps-brand-mark',
	label: 'Chumps Lab Obsidian Brand Mark',
	spec: ElementSpec.parse({
		name: 'Chumps Brand Mark',
		description: 'Obsidian Studio architectural reveal with multi-track glyph, sweeping glowing playhead, and crisp hierarchy',
		viewBox: [800, 280],
		params: [
			{ key: 'amber', label: 'Amber Accent', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan Accent', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 16, y: 16, width: 768, height: 248, rx: 24, ry: 24, fill: '#090B10', stroke: '#242E42', strokeWidth: 2.5, opacity: 0.96 },
				appear: { at: 0, kind: 'pop', duration: 0.35 },
			},
			// Subtle vertical micro-grid lines behind mark
			{
				type: 'line',
				repeat: { count: 9 },
				attrs: { x1: '=64 + i*84', y1: 28, x2: '=64 + i*84', y2: 252, stroke: '#1E293B', strokeWidth: 1, opacity: 0.45 },
				appear: { at: 0.05, kind: 'fade', duration: 0.35 },
			},
			// Accent horizon bar
			{
				type: 'line',
				attrs: { x1: 240, y1: 16, x2: 560, y2: 16, stroke: '$amber', strokeWidth: 3.5, strokeLinecap: 'round', glow: 8 },
				appear: { at: 0.1, kind: 'draw', duration: 0.45 },
			},
			// Emblem housing on left
			{
				type: 'rect',
				attrs: { x: 48, y: 66, width: 148, height: 148, rx: 26, ry: 26, fill: '#111622', stroke: '$amber', strokeWidth: 3, glow: 8 },
				appear: { at: 0.08, kind: 'pop', duration: 0.4 },
			},
			// Three multi-track clips inside emblem
			{ type: 'rect', attrs: { x: 70, y: 94, width: 102, height: 22, rx: 6, ry: 6, fill: '$amber' }, appear: { at: 0.18, kind: 'slide-right', duration: 0.3 } },
			{ type: 'rect', attrs: { x: 84, y: 129, width: 88, height: 22, rx: 6, ry: 6, fill: '$cyan' }, appear: { at: 0.24, kind: 'slide-right', duration: 0.3 } },
			{ type: 'rect', attrs: { x: 70, y: 164, width: 66, height: 22, rx: 6, ry: 6, fill: '#34D399' }, appear: { at: 0.30, kind: 'slide-right', duration: 0.3 } },
			// Sweeping white-hot playhead needle across tracks
			{
				type: 'line',
				attrs: { x1: 86, y1: 80, x2: 86, y2: 202, stroke: '#F5F7FA', strokeWidth: 4, strokeLinecap: 'round', glow: 6 },
				appear: { at: 0.22, kind: 'fade', duration: 0.25 },
				anim: [{ prop: 'translateX', kind: 'sin', from: 0, to: 68, period: 3.0 }],
			},
			// Wordmark lockup
			{
				type: 'text',
				text: 'CHUMPS LAB',
				attrs: { x: 228, y: 112, fontSize: 64, fontWeight: 900, fontFamily: 'display', fill: '#F5F7FA', letterSpacing: 2, dominantBaseline: 'central' },
				appear: { at: 0.20, kind: 'rise', duration: 0.42 },
			},
			// Studio pill badge
			{
				type: 'rect',
				attrs: { x: 228, y: 162, width: 156, height: 42, rx: 10, ry: 10, fill: '$amber' },
				appear: { at: 0.32, kind: 'pop', duration: 0.32 },
			},
			{
				type: 'text',
				text: 'STUDIO',
				attrs: { x: 306, y: 183, fontSize: 24, fontWeight: 900, fontFamily: 'display', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central', letterSpacing: 2 },
				appear: { at: 0.36, kind: 'fade', duration: 0.22 },
			},
			{
				type: 'text',
				text: 'PREMIERE TIMELINE · LOCAL AI',
				attrs: { x: 404, y: 183, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '$cyan', dominantBaseline: 'central', letterSpacing: 1.2 },
				appear: { at: 0.40, kind: 'fade', duration: 0.30 },
			},
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

/** 2. TimeSinkComparison — Crisp animated visual contrasting 6 hours manual keyframing vs minutes in Studio. */
export const TimeSinkComparison: YtElementBundle = {
	id: 'time-sink-comparison',
	label: 'Manual Grind vs Studio Speed',
	spec: ElementSpec.parse({
		name: 'Time Sink Comparison',
		description: 'Obsidian telemetry comparison showing 6 hours of repetitive keyframing collapsing into minutes inside Studio',
		viewBox: [840, 300],
		params: [
			{ key: 'amber', label: 'Amber', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 14, width: 812, height: 272, rx: 22, ry: 22, fill: '#090B10', stroke: '#242E42', strokeWidth: 2.5, opacity: 0.96 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			{
				type: 'text',
				text: 'BEFORE vs AFTER · 10-MIN TECH TUTORIAL',
				attrs: { x: 44, y: 50, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#94A3B8', letterSpacing: 1.4, dominantBaseline: 'central' },
				appear: { at: 0.08, kind: 'fade', duration: 0.25 },
			},
			// Row 1: Legacy Grind
			{ type: 'rect', attrs: { x: 40, y: 82, width: 760, height: 82, rx: 14, ry: 14, fill: '#111622', stroke: '#3B1D27', strokeWidth: 2 }, appear: { at: 0.14, kind: 'slide-right', duration: 0.35 } },
			{ type: 'text', text: 'MANUAL KEYFRAMING', attrs: { x: 64, y: 123, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '#F5F7FA', dominantBaseline: 'central' }, appear: { at: 0.2, kind: 'fade', duration: 0.25 } },
			// Coral slow-fill bar (clean margin before ~6 HRS)
			{ type: 'rect', attrs: { x: 360, y: 110, width: '=40 + min(1, max(0, (t-0.3)/1.4))*210', height: 26, rx: 8, ry: 8, fill: '#FB7185' }, appear: { at: 0.24, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '~6 HRS', attrs: { x: 774, y: 123, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '#FB7185', textAnchor: 'end', dominantBaseline: 'central' }, appear: { at: 0.45, kind: 'pop', duration: 0.28 } },

			// Row 2: Chumps Lab Studio
			{ type: 'rect', attrs: { x: 40, y: 180, width: 760, height: 82, rx: 14, ry: 14, fill: '#111622', stroke: '$amber', strokeWidth: 2.5, glow: 6 }, appear: { at: 0.35, kind: 'slide-right', duration: 0.35 } },
			{ type: 'text', text: 'CHUMPS LAB STUDIO', attrs: { x: 64, y: 221, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '$amber', dominantBaseline: 'central' }, appear: { at: 0.42, kind: 'fade', duration: 0.25 } },
			{ type: 'rect', attrs: { x: 360, y: 208, width: '=24 + min(1, max(0, (t-0.55)/0.5))*96', height: 26, rx: 8, ry: 8, fill: '$cyan', glow: 6 }, appear: { at: 0.50, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'MINUTES', attrs: { x: 774, y: 221, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '$cyan', textAnchor: 'end', dominantBaseline: 'central' }, appear: { at: 0.65, kind: 'pop', duration: 0.3 } },
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

/** 3. TimelineStack3D — True flat-shaded isometric 3D multi-track architecture stack (`scene3d`). */
export const TimelineStack3D: YtElementBundle = {
	id: 'timeline-stack-3d',
	label: '3D Multi-Track Stack',
	spec: ElementSpec.parse({
		name: '3D Timeline Stack',
		description: 'Isometric 3D layered stack representing video, smart zoom, graphics, captions, audio, and synced SFX tracks',
		viewBox: [840, 360],
		params: [
			{ key: 'amber', label: 'Amber', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 16, y: 16, width: 808, height: 328, rx: 24, ry: 24, fill: '#090B10', stroke: '#242E42', strokeWidth: 2.5, opacity: 0.94 },
				appear: { at: 0, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'text',
				text: 'TRUE MULTI-TRACK COMPOSITING',
				attrs: { x: 420, y: 46, fontSize: 27, fontWeight: 900, fontFamily: 'display', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central', letterSpacing: 1.5 },
				appear: { at: 0.08, kind: 'fade', duration: 0.28 },
			},
			{
				type: 'scene3d',
				attrs: { x: 26, y: 68, width: 462, height: 262 },
				camera: { yaw: '=-32 + sin(t * 0.7) * 14', pitch: 26, zoom: 1.02 },
				objects: [
					// Base ground slate plane
					{ shape: 'plane', size: [210, 1, 120], at: [0, 0, 0], color: '#111622', opacity: 0.85, appear: { at: 0.05, kind: 'fade', duration: 0.3 } },
					// 4 stacked isometric slabs bottom -> top (y = base Y in Y-UP coords)
					{ shape: 'box', size: [170, 9, 86], at: [0, 6, 0], color: '#34D399', appear: { at: 0.14, kind: 'rise', duration: 0.35 } },
					{ shape: 'box', size: [158, 9, 78], at: [0, 22, 0], color: '#38BDF8', appear: { at: 0.24, kind: 'rise', duration: 0.35 } },
					{ shape: 'box', size: [148, 9, 70], at: [0, 38, 0], color: '#F5B82E', appear: { at: 0.34, kind: 'rise', duration: 0.35 } },
					{ shape: 'box', size: [132, 8, 60], at: [0, 54, 0], color: '#F5F7FA', appear: { at: 0.44, kind: 'rise', duration: 0.35 } },
					// Highlight nodes floating on top track
					{ shape: 'box', size: [34, 8, 34], at: [-36, 70, 0], color: '#FB7185', appear: { at: 0.54, kind: 'pop', duration: 0.3 } },
					{ shape: 'box', size: [42, 8, 34], at: [26, 70, 0], color: '#38BDF8', appear: { at: 0.62, kind: 'pop', duration: 0.3 } },
					// Vertical glowing playhead pillar slicing along X
					{ shape: 'cylinder', size: [4, 92, 4], at: ['=-50 + sin(t * 1.1) * 50', 2, 48], color: '#F5B82E', appear: { at: 0.45, kind: 'grow', duration: 0.35 } },
				],
			},
			// Clean aligned track badges top -> bottom matching the isometric slabs (zero rotation overlap)
			{ type: 'rect', attrs: { x: 504, y: 80, width: 300, height: 50, rx: 12, ry: 12, fill: '#111622', stroke: '#F5F7FA', strokeWidth: 2 }, appear: { at: 0.52, kind: 'slide-left', duration: 0.28 } },
			{ type: 'circle', attrs: { cx: 528, cy: 105, r: 7, fill: '#F5F7FA' }, appear: { at: 0.54, kind: 'pop', duration: 0.2 } },
			{ type: 'text', text: 'CAPTIONS + GFX', attrs: { x: 548, y: 105, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '#F5F7FA', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.56, kind: 'fade', duration: 0.22 } },

			{ type: 'rect', attrs: { x: 504, y: 142, width: 300, height: 50, rx: 12, ry: 12, fill: '#111622', stroke: '$amber', strokeWidth: 2 }, appear: { at: 0.44, kind: 'slide-left', duration: 0.28 } },
			{ type: 'circle', attrs: { cx: 528, cy: 167, r: 7, fill: '$amber' }, appear: { at: 0.46, kind: 'pop', duration: 0.2 } },
			{ type: 'text', text: 'SMART ZOOM FX', attrs: { x: 548, y: 167, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '$amber', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.48, kind: 'fade', duration: 0.22 } },

			{ type: 'rect', attrs: { x: 504, y: 204, width: 300, height: 50, rx: 12, ry: 12, fill: '#111622', stroke: '$cyan', strokeWidth: 2 }, appear: { at: 0.36, kind: 'slide-left', duration: 0.28 } },
			{ type: 'circle', attrs: { cx: 528, cy: 229, r: 7, fill: '$cyan' }, appear: { at: 0.38, kind: 'pop', duration: 0.2 } },
			{ type: 'text', text: 'VIDEO + COLOR', attrs: { x: 548, y: 229, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '$cyan', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.40, kind: 'fade', duration: 0.22 } },

			{ type: 'rect', attrs: { x: 504, y: 266, width: 300, height: 50, rx: 12, ry: 12, fill: '#111622', stroke: '#34D399', strokeWidth: 2 }, appear: { at: 0.28, kind: 'slide-left', duration: 0.28 } },
			{ type: 'circle', attrs: { cx: 528, cy: 291, r: 7, fill: '#34D399' }, appear: { at: 0.30, kind: 'pop', duration: 0.2 } },
			{ type: 'text', text: 'AUDIO + DUCK', attrs: { x: 548, y: 291, fontSize: 26, fontWeight: 900, fontFamily: 'display', fill: '#34D399', textAnchor: 'start', dominantBaseline: 'central' }, appear: { at: 0.32, kind: 'fade', duration: 0.22 } },
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

/** 4. LocalEngine3D — Isometric 3D local hardware architecture (Qwen4-35B + Parakeet + NVENC/CPU, `scene3d`). */
export const LocalEngine3D: YtElementBundle = {
	id: 'local-engine-3d',
	label: '3D Local Engine',
	spec: ElementSpec.parse({
		name: 'Local Engine 3D',
		description: 'Isometric 3D representation of Qwen4-35B, Parakeet ASR, and GPU/CPU renderer running strictly on local silicon',
		viewBox: [840, 360],
		params: [
			{ key: 'amber', label: 'Amber', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 16, y: 16, width: 808, height: 328, rx: 24, ry: 24, fill: '#090B10', stroke: '#38BDF8', strokeWidth: 2.5, opacity: 0.95 },
				appear: { at: 0, kind: 'pop', duration: 0.35 },
			},
			{
				type: 'text',
				text: 'YOUR WORKSTATION · ZERO CLOUD UPLOADS',
				attrs: { x: 420, y: 46, fontSize: 27, fontWeight: 900, fontFamily: 'display', fill: '$cyan', textAnchor: 'middle', dominantBaseline: 'central', letterSpacing: 1.3 },
				appear: { at: 0.08, kind: 'fade', duration: 0.28 },
			},
			{
				type: 'scene3d',
				attrs: { x: 34, y: 66, width: 772, height: 260 },
				camera: { yaw: '=18 + sin(t * 0.5) * 8', pitch: 24, zoom: 0.96 },
				objects: [
					// Flat silicon ground plane (zero face-clipping painter artifact vs monoliths)
					{ shape: 'plane', size: [268, 1, 118], at: [0, 0, 0], color: '#111622', opacity: 0.92, appear: { at: 0.06, kind: 'fade', duration: 0.3 } },
					// 3 Engine monoliths with staggered heights so labels sit cleanly on distinct Y tiers
					{ shape: 'box', size: [48, 42, 48], at: [-94, 6, 0], color: '#38BDF8', appear: { at: 0.16, kind: 'grow', duration: 0.45 } },
					{ shape: 'box', size: [48, 66, 48], at: [0, 6, 0], color: '#F5B82E', appear: { at: 0.28, kind: 'grow', duration: 0.45 } },
					{ shape: 'box', size: [48, 46, 48], at: [94, 6, 0], color: '#34D399', appear: { at: 0.40, kind: 'grow', duration: 0.45 } },
					// Bus conduits & orbiting data sphere
					{ shape: 'line', at: [-64, 30, 0], to: [-28, 30, 0], width: 4, color: '#F5F7FA', arrow: true, appear: { at: 0.50, kind: 'draw', duration: 0.3 } },
					{ shape: 'line', at: [28, 30, 0], to: [64, 30, 0], width: 4, color: '#F5F7FA', arrow: true, appear: { at: 0.58, kind: 'draw', duration: 0.3 } },
					{ shape: 'sphere', size: 11, at: ['=sin(t * 2.1) * 102', 58, '=cos(t * 2.1) * 16'], color: '#F5B82E', appear: { at: 0.48, kind: 'pop', duration: 0.3 } },
					// Staggered 3D Labels (center high tier vs left/right mid tier -> zero collision)
					{ shape: 'label', text: 'QWEN4-35B', at: [-94, 64, 0], color: '#38BDF8', fontSize: 15, appear: { at: 0.30, kind: 'fade', duration: 0.25 } },
					{ shape: 'label', text: 'PARAKEET + KOKORO', at: [0, 92, 0], color: '#F5B82E', fontSize: 15, appear: { at: 0.42, kind: 'fade', duration: 0.25 } },
					{ shape: 'label', text: 'GPU / CPU RENDER', at: [94, 68, 0], color: '#34D399', fontSize: 15, appear: { at: 0.54, kind: 'fade', duration: 0.25 } },
				],
			},
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

/** 5. OfflineVaultShield — Clean Emerald CLS_OFFLINE=1 perimeter shield across server, sidecar, Electron. */
export const OfflineVaultShield: YtElementBundle = {
	id: 'offline-vault-shield',
	label: 'Strict Offline Perimeter Shield',
	spec: ElementSpec.parse({
		name: 'Offline Vault Shield',
		description: 'Emerald socket-level perimeter showing CLS_OFFLINE=1 isolating Node server, Python sidecar, and Electron app',
		viewBox: [880, 300],
		params: [{ key: 'emerald', label: 'Emerald', type: 'color', default: '#34D399' }],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 24, width: 852, height: 262, rx: 22, ry: 22, fill: '#090B10', stroke: '$emerald', strokeWidth: 2.5, opacity: 0.96 },
				appear: { at: 0, kind: 'pop', duration: 0.32 },
			},
			{
				type: 'rect',
				attrs: { x: 210, y: 6, width: 460, height: 38, rx: 19, ry: 19, fill: '$emerald', glow: 6 },
				appear: { at: 0.08, kind: 'drop', duration: 0.28 },
			},
			{
				type: 'text',
				text: 'STRICT OFFLINE · CLS_OFFLINE=1',
				attrs: { x: 440, y: 25, fontSize: 23, fontWeight: 900, fontFamily: 'display', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' },
				appear: { at: 0.12, kind: 'fade', duration: 0.22 },
			},
			// Pulsing shield left
			{
				type: 'path',
				origin: [108, 162],
				attrs: { d: 'M 108 78 L 166 102 L 166 162 C 166 206 138 234 108 248 C 78 234 50 206 50 162 L 50 102 Z', fill: '#0F2920', stroke: '$emerald', strokeWidth: 4, strokeLinejoin: 'round', glow: 8 },
				appear: { at: 0.16, kind: 'pop', duration: 0.38 },
				anim: [{ prop: 'scale', kind: 'sin', from: 0.97, to: 1.03, period: 2.0 }],
			},
			{
				type: 'path',
				attrs: { d: 'M 84 164 L 102 182 L 134 140', fill: 'none', stroke: '#F5B82E', strokeWidth: 7, strokeLinecap: 'round', strokeLinejoin: 'round' },
				appear: { at: 0.32, kind: 'draw', duration: 0.38 },
			},
			// 3 guarded layers
			{ type: 'rect', attrs: { x: 196, y: 74, width: 304, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '$emerald', strokeWidth: 2 }, appear: { at: 0.22, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'NODE · net.Socket', attrs: { x: 348, y: 101, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.26, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 196, y: 140, width: 304, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '$emerald', strokeWidth: 2 }, appear: { at: 0.30, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'PYTHON · offline.py', attrs: { x: 348, y: 167, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.34, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 196, y: 206, width: 304, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '$emerald', strokeWidth: 2 }, appear: { at: 0.38, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'ELECTRON · WebRequest', attrs: { x: 348, y: 233, fontSize: 22, fontWeight: 800, fontFamily: 'body', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.42, kind: 'fade', duration: 0.2 } },

			// Wider right allow / block cards so text has clean internal margin
			{ type: 'rect', attrs: { x: 520, y: 74, width: 320, height: 86, rx: 14, ry: 14, fill: '#0F2920', stroke: '$emerald', strokeWidth: 2.5 }, appear: { at: 0.44, kind: 'pop', duration: 0.3 } },
			{ type: 'text', text: 'LOCAL ALLOWED', attrs: { x: 680, y: 103, fontSize: 23, fontWeight: 900, fontFamily: 'display', fill: '$emerald', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.48, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '127.0.0.1 / Qwen', attrs: { x: 680, y: 136, fontSize: 22, fontWeight: 700, fontFamily: 'mono', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.50, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 520, y: 174, width: 320, height: 86, rx: 14, ry: 14, fill: '#2B141C', stroke: '#FB7185', strokeWidth: 2.5 }, appear: { at: 0.52, kind: 'pop', duration: 0.3 } },
			{ type: 'text', text: 'OUTBOUND BLOCKED', attrs: { x: 680, y: 203, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '#FB7185', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.56, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'Zero telemetry', attrs: { x: 680, y: 236, fontSize: 22, fontWeight: 700, fontFamily: 'body', fill: '#F5B82E', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { emerald: '#34D399' },
};

/** 6. UnifiedOpsHub — 51 Typed Ops single command bus converging UI, AI, and Scripts into Preview & MP4. */
export const UnifiedOpsHub: YtElementBundle = {
	id: 'unified-ops-hub',
	label: '51 Typed Ops Command Hub',
	spec: ElementSpec.parse({
		name: 'Unified Ops Hub',
		description: 'Obsidian command bus converging Editor UI, Local AI, and Scripts through 51 typed undoable ops',
		viewBox: [860, 280],
		params: [
			{ key: 'amber', label: 'Amber', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 14, width: 832, height: 252, rx: 22, ry: 22, fill: '#090B10', stroke: '#242E42', strokeWidth: 2.5, opacity: 0.96 },
				appear: { at: 0, kind: 'pop', duration: 0.3 },
			},
			// 3 Left inputs
			{ type: 'rect', attrs: { x: 40, y: 40, width: 204, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '$cyan', strokeWidth: 2 }, appear: { at: 0.08, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'EDITOR UI', attrs: { x: 142, y: 67, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.12, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 40, y: 113, width: 204, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '$amber', strokeWidth: 2 }, appear: { at: 0.14, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'QWEN4 AI', attrs: { x: 142, y: 140, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '$amber', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.18, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 40, y: 186, width: 204, height: 54, rx: 12, ry: 12, fill: '#111622', stroke: '#34D399', strokeWidth: 2 }, appear: { at: 0.20, kind: 'slide-right', duration: 0.3 } },
			{ type: 'text', text: 'SCRIPTS / CLI', attrs: { x: 142, y: 213, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '#34D399', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.24, kind: 'fade', duration: 0.2 } },

			// Converging rails + animated pulse
			{ type: 'path', attrs: { d: 'M 250 67 L 314 140 M 250 140 L 314 140 M 250 213 L 314 140', fill: 'none', stroke: '$cyan', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.26, kind: 'draw', duration: 0.35 } },
			{ type: 'circle', attrs: { cx: 256, cy: 140, r: 6, fill: '$amber', glow: 6 }, anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 52, period: 1.1 }] },

			// Core node
			{ type: 'rect', attrs: { x: 320, y: 74, width: 230, height: 132, rx: 18, ry: 18, fill: '$amber', glow: 10 }, appear: { at: 0.32, kind: 'pop', duration: 0.38 } },
			{ type: 'text', text: '51 TYPED OPS', attrs: { x: 435, y: 122, fontSize: 28, fontWeight: 900, fontFamily: 'display', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.36, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'Dry-run + 1 undo', attrs: { x: 435, y: 162, fontSize: 21, fontWeight: 800, fontFamily: 'mono', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.40, kind: 'fade', duration: 0.2 } },

			// Diverging output rails
			{ type: 'path', attrs: { d: 'M 556 140 L 616 92 M 556 140 L 616 188', fill: 'none', stroke: '$amber', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.48, kind: 'draw', duration: 0.35 } },
			{ type: 'circle', attrs: { cx: 560, cy: 140, r: 6, fill: '#F5F7FA', glow: 6 }, anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 48, period: 1.1, phase: 0.5 }] },

			// Outputs
			{ type: 'rect', attrs: { x: 622, y: 58, width: 204, height: 68, rx: 14, ry: 14, fill: '#111622', stroke: '$cyan', strokeWidth: 2 }, appear: { at: 0.54, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'LIVE MONITOR', attrs: { x: 724, y: 92, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.2 } },

			{ type: 'rect', attrs: { x: 622, y: 154, width: 204, height: 68, rx: 14, ry: 14, fill: '#111622', stroke: '$amber', strokeWidth: 2 }, appear: { at: 0.60, kind: 'slide-left', duration: 0.3 } },
			{ type: 'text', text: 'GPU / CPU MP4', attrs: { x: 724, y: 188, fontSize: 22, fontWeight: 800, fontFamily: 'display', fill: '$amber', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.64, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

/** 7. OtioBridgeGraphic — Sleek OpenTimelineIO NLE bridge to Premiere Pro & DaVinci Resolve. */
export const OtioBridgeGraphic: YtElementBundle = {
	id: 'otio-bridge-graphic',
	label: 'OpenTimelineIO NLE Bridge',
	spec: ElementSpec.parse({
		name: 'OTIO Bridge Graphic',
		description: 'Handoff diagram streaming OpenTimelineIO + SRT packages cleanly into Premiere Pro and DaVinci Resolve',
		viewBox: [900, 280],
		params: [
			{ key: 'amber', label: 'Amber', type: 'color', default: '#F5B82E' },
			{ key: 'cyan', label: 'Cyan', type: 'color', default: '#38BDF8' },
		],
		nodes: [
			{
				type: 'rect',
				attrs: { x: 14, y: 14, width: 872, height: 252, rx: 22, ry: 22, fill: '#090B10', stroke: '$cyan', strokeWidth: 2.5, opacity: 0.96 },
				appear: { at: 0, kind: 'pop', duration: 0.32 },
			},
			// Source studio block (wider for clean margins)
			{ type: 'rect', attrs: { x: 34, y: 54, width: 264, height: 172, rx: 16, ry: 16, fill: '#111622', stroke: '$amber', strokeWidth: 2.5 }, appear: { at: 0.10, kind: 'slide-right', duration: 0.32 } },
			{ type: 'text', text: 'CHUMPS LAB', attrs: { x: 166, y: 118, fontSize: 28, fontWeight: 900, fontFamily: 'display', fill: '$amber', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.14, kind: 'fade', duration: 0.22 } },
			{ type: 'text', text: 'Cuts · Speed · Markers', attrs: { x: 166, y: 164, fontSize: 20, fontWeight: 700, fontFamily: 'body', fill: '#F5F7FA', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.18, kind: 'fade', duration: 0.22 } },

			// Bridge pulse 1
			{ type: 'line', attrs: { x1: 304, y1: 140, x2: 344, y2: 140, stroke: '$cyan', strokeWidth: 4, strokeLinecap: 'round' }, appear: { at: 0.24, kind: 'draw', duration: 0.28 } },
			{ type: 'circle', attrs: { cx: 306, cy: 140, r: 6, fill: '$amber', glow: 6 }, anim: [{ prop: 'translateX', kind: 'loop', from: 0, to: 34, period: 1.0 }] },

			// Core .OTIO container
			{ type: 'rect', attrs: { x: 350, y: 48, width: 204, height: 184, rx: 18, ry: 18, fill: '$cyan', glow: 8 }, appear: { at: 0.30, kind: 'pop', duration: 0.35 } },
			{ type: 'text', text: '.OTIO', attrs: { x: 452, y: 114, fontSize: 40, fontWeight: 900, fontFamily: 'display', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.34, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: '+ .SRT & clips', attrs: { x: 452, y: 166, fontSize: 20, fontWeight: 800, fontFamily: 'mono', fill: '#090B10', stroke: 'none', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.38, kind: 'fade', duration: 0.2 } },

			// Fork rail
			{ type: 'path', attrs: { d: 'M 562 140 L 604 92 M 562 140 L 604 188', fill: 'none', stroke: '$amber', strokeWidth: 3.5, strokeLinecap: 'round' }, appear: { at: 0.44, kind: 'draw', duration: 0.32 } },

			// Premiere Pro (wider box)
			{ type: 'rect', attrs: { x: 612, y: 44, width: 252, height: 84, rx: 14, ry: 14, fill: '#111622', stroke: '#A78BFA', strokeWidth: 2.5 }, appear: { at: 0.50, kind: 'rise', duration: 0.32 } },
			{ type: 'text', text: 'PREMIERE PRO', attrs: { x: 738, y: 74, fontSize: 22, fontWeight: 900, fontFamily: 'display', fill: '#DDD6FE', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.54, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'No XML hacks', attrs: { x: 738, y: 105, fontSize: 20, fontWeight: 700, fontFamily: 'body', fill: '#94A3B8', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.58, kind: 'fade', duration: 0.2 } },

			// DaVinci Resolve (wider box)
			{ type: 'rect', attrs: { x: 612, y: 152, width: 252, height: 84, rx: 14, ry: 14, fill: '#111622', stroke: '#FB7185', strokeWidth: 2.5 }, appear: { at: 0.56, kind: 'rise', duration: 0.32 } },
			{ type: 'text', text: 'DAVINCI RESOLVE', attrs: { x: 738, y: 182, fontSize: 21, fontWeight: 900, fontFamily: 'display', fill: '#FDA4AF', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.60, kind: 'fade', duration: 0.2 } },
			{ type: 'text', text: 'Zero lock-in', attrs: { x: 738, y: 213, fontSize: 20, fontWeight: 700, fontFamily: 'body', fill: '#94A3B8', textAnchor: 'middle', dominantBaseline: 'central' }, appear: { at: 0.64, kind: 'fade', duration: 0.2 } },
		],
	}),
	params: { amber: '#F5B82E', cyan: '#38BDF8' },
};

export const LAUNCH_YT_ELEMENTS: YtElementBundle[] = [
	ChumpsBrandMark,
	TimeSinkComparison,
	TimelineStack3D,
	LocalEngine3D,
	OfflineVaultShield,
	UnifiedOpsHub,
	OtioBridgeGraphic,
];

if (process.argv[1]?.endsWith('launch-yt-elements.mts')) {
	let errors = 0;
	let warnings = 0;
	for (const el of LAUNCH_YT_ELEMENTS) {
		const issues = checkSpec(el.spec);
		const errs = issues.filter((i) => i.level === 'error');
		const warns = issues.filter((i) => i.level === 'warn');
		errors += errs.length;
		warnings += warns.length;
		console.log(`${el.id}: ${errs.length} errors, ${warns.length} warnings`);
		for (const i of issues) console.log(`  [${i.level}] ${i.where}: ${i.message}`);
	}
	if (errors > 0 || warnings > 0) process.exit(1);
	console.log(`All ${LAUNCH_YT_ELEMENTS.length} Obsidian Studio elements validated cleanly (0 errors, 0 warnings).`);
}
