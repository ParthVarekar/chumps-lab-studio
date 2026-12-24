/**
 * The effect and transition library: names, Premiere categories and parameters. Pure data, shared by the renderer,
 * the command layer (validation), the editor (Effects panel, Effect Controls) and the AI (tool descriptions).
 * How each one draws is in render.tsx; audio effects are applied by the export's ffmpeg mix.
 */
export type ParamType = 'number' | 'percent' | 'angle' | 'point' | 'color' | 'bool' | 'select' | 'rect' | 'curve' | 'wheel' | 'table' | 'shake';

export interface ParamDef {
	key: string;
	label: string;
	type: ParamType;
	default: number | string | boolean | number[];
	min?: number;
	max?: number;
	step?: number;
	unit?: string;
	options?: string[];
	/** false: no stopwatch (Premiere has a few of these, e.g. blend mode) */
	animatable?: boolean;
	/** UI grouping inside the effect (the sections of Color Grade) */
	group?: string;
	hidden?: boolean;
}

export interface EffectDef {
	type: string;
	name: string;
	kind: 'video' | 'audio';
	category: string;
	description: string;
	params: ParamDef[];
	fixed?: boolean;
	/** only meaningful on adjustment layers (camera zoom, mood) */
	adjustment?: boolean;
	/** audio effects that only apply at export (the browser preview can't run them) */
	exportOnly?: boolean;
	legacy?: boolean;
}

const pct = (key: string, label: string, d: number, min = 0, max = 100, group?: string): ParamDef => ({ key, label, type: 'number', default: d, min, max, step: 1, unit: '%', group });
const num = (key: string, label: string, d: number, min: number, max: number, step = 1, unit?: string, group?: string): ParamDef => ({ key, label, type: 'number', default: d, min, max, step, unit, group });
const sel = (key: string, label: string, options: string[], d?: string): ParamDef => ({ key, label, type: 'select', default: d ?? options[0], options, animatable: false });

export const BLEND_MODES = ['normal', 'darken', 'multiply', 'color-burn', 'lighten', 'screen', 'color-dodge', 'plus-lighter', 'overlay', 'soft-light', 'hard-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
export const BLEND_LABELS: Record<string, string> = { normal: 'Normal', darken: 'Darken', multiply: 'Multiply', 'color-burn': 'Color Burn', lighten: 'Lighten', screen: 'Screen', 'color-dodge': 'Color Dodge', 'plus-lighter': 'Linear Dodge (Add)', overlay: 'Overlay', 'soft-light': 'Soft Light', 'hard-light': 'Hard Light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' };

export const EFFECTS: EffectDef[] = [
	// ---------------------------------------------------------------- fixed (every clip has them)
	{
		type: 'motion', name: 'Motion', kind: 'video', category: 'Fixed', fixed: true, description: 'Position, scale, rotation and anchor point of the clip in the frame.',
		params: [
			{ key: 'position', label: 'Position', type: 'point', default: [0.5, 0.5], step: 1, unit: 'px' },
			num('scale', 'Scale', 100, 0, 10000, 0.1),
			num('scaleWidth', 'Scale Width', 100, 0, 10000, 0.1),
			{ key: 'uniform', label: 'Uniform Scale', type: 'bool', default: true, animatable: false },
			{ key: 'rotation', label: 'Rotation', type: 'angle', default: 0, step: 0.1, unit: '°' },
			{ key: 'anchor', label: 'Anchor Point', type: 'point', default: [0.5, 0.5], step: 1, unit: 'px' },
			num('antiFlicker', 'Anti-flicker Filter', 0, 0, 1, 0.01),
		],
	},
	{
		type: 'opacity', name: 'Opacity', kind: 'video', category: 'Fixed', fixed: true, description: 'Clip transparency and blend mode.',
		params: [pct('opacity', 'Opacity', 100), { ...sel('blend', 'Blend Mode', BLEND_MODES, 'normal') }],
	},
	{
		type: 'volume', name: 'Volume', kind: 'audio', category: 'Fixed', fixed: true, description: 'Clip level in dB.',
		params: [{ key: 'bypass', label: 'Bypass', type: 'bool', default: false, animatable: false }, num('level', 'Level', 0, -96, 15, 0.1, 'dB'), { ...num('gain', 'Audio Gain', 0, -96, 96, 0.1, 'dB'), animatable: false, hidden: true }],
	},
	{ type: 'panner', name: 'Panner', kind: 'audio', category: 'Fixed', fixed: true, description: 'Left/right balance.', params: [num('balance', 'Balance', 0, -100, 100, 1)] },

	// ---------------------------------------------------------------- video effects (Premiere 26 categories)
	{ type: 'gaussian_blur', name: 'Gaussian Blur', kind: 'video', category: 'Blur & Sharpen', description: 'Blurs the image.', params: [num('blurriness', 'Blurriness', 10, 0, 500, 0.1), sel('dimensions', 'Blur Dimensions', ['Horizontal and Vertical', 'Horizontal', 'Vertical']), { key: 'repeatEdge', label: 'Repeat Edge Pixels', type: 'bool', default: true, animatable: false }] },
	{ type: 'directional_blur', name: 'Directional Blur', kind: 'video', category: 'Blur & Sharpen', description: 'Blurs along one direction, like motion.', params: [{ key: 'direction', label: 'Direction', type: 'angle', default: 0, unit: '°' }, num('length', 'Blur Length', 10, 0, 500, 0.1), { key: 'repeatEdge', label: 'Repeat Edge Pixels', type: 'bool', default: true, animatable: false }] },
	{ type: 'sharpen', name: 'Sharpen', kind: 'video', category: 'Blur & Sharpen', description: 'Sharpens edges.', params: [num('amount', 'Sharpen Amount', 25, 0, 100)] },
	{ type: 'brightness_contrast', name: 'Brightness & Contrast', kind: 'video', category: 'Color Correction', description: 'Simple brightness and contrast.', params: [num('brightness', 'Brightness', 0, -100, 100), num('contrast', 'Contrast', 0, -100, 100)] },
	{
		type: 'lumetri', name: 'Color Grade', kind: 'video', category: 'Color Correction', description: 'Color correction and grading: basic correction, creative look, curves, color wheels, vignette.',
		params: [
			num('temperature', 'Temperature', 0, -100, 100, 0.1, undefined, 'Basic Correction'), num('tint', 'Tint', 0, -100, 100, 0.1, undefined, 'Basic Correction'),
			num('exposure', 'Exposure', 0, -4, 4, 0.01, undefined, 'Basic Correction'), num('contrast', 'Contrast', 0, -100, 100, 0.1, undefined, 'Basic Correction'),
			num('highlights', 'Highlights', 0, -100, 100, 0.1, undefined, 'Basic Correction'), num('shadows', 'Shadows', 0, -100, 100, 0.1, undefined, 'Basic Correction'),
			num('whites', 'Whites', 0, -100, 100, 0.1, undefined, 'Basic Correction'), num('blacks', 'Blacks', 0, -100, 100, 0.1, undefined, 'Basic Correction'),
			num('saturation', 'Saturation', 100, 0, 200, 0.1, undefined, 'Basic Correction'),
			{ ...sel('look', 'Look', ['None', 'Warm Film', 'Cool Teal', 'Bleach Bypass', 'Mono Contrast', 'Faded Pastel', 'Teal & Orange', 'Night Blue']), group: 'Creative' },
			num('intensity', 'Intensity', 100, 0, 200, 0.1, undefined, 'Creative'), num('faded', 'Faded Film', 0, 0, 100, 0.1, undefined, 'Creative'),
			num('vibrance', 'Vibrance', 0, -100, 100, 0.1, undefined, 'Creative'), num('creativeSat', 'Saturation', 100, 0, 200, 0.1, undefined, 'Creative'),
			{ key: 'shadowTint', label: 'Shadow Tint', type: 'wheel', default: [0, 0], group: 'Creative' }, { key: 'highlightTint', label: 'Highlight Tint', type: 'wheel', default: [0, 0], group: 'Creative' },
			{ key: 'curveMaster', label: 'RGB Curve: Master', type: 'curve', default: [0, 0, 1, 1], animatable: false, group: 'Curves' },
			{ key: 'curveR', label: 'RGB Curve: Red', type: 'curve', default: [0, 0, 1, 1], animatable: false, group: 'Curves' },
			{ key: 'curveG', label: 'RGB Curve: Green', type: 'curve', default: [0, 0, 1, 1], animatable: false, group: 'Curves' },
			{ key: 'curveB', label: 'RGB Curve: Blue', type: 'curve', default: [0, 0, 1, 1], animatable: false, group: 'Curves' },
			{ key: 'wheelShadows', label: 'Shadows', type: 'wheel', default: [0, 0], group: 'Color Wheels' }, num('lumaShadows', 'Shadows Brightness', 0, -100, 100, 0.1, undefined, 'Color Wheels'),
			{ key: 'wheelMidtones', label: 'Midtones', type: 'wheel', default: [0, 0], group: 'Color Wheels' }, num('lumaMidtones', 'Midtones Brightness', 0, -100, 100, 0.1, undefined, 'Color Wheels'),
			{ key: 'wheelHighlights', label: 'Highlights', type: 'wheel', default: [0, 0], group: 'Color Wheels' }, num('lumaHighlights', 'Highlights Brightness', 0, -100, 100, 0.1, undefined, 'Color Wheels'),
			num('vignette', 'Vignette Amount', 0, -5, 5, 0.01, undefined, 'Vignette'), num('vigMidpoint', 'Midpoint', 50, 0, 100, 0.1, undefined, 'Vignette'),
			num('vigRoundness', 'Roundness', 0, -100, 100, 0.1, undefined, 'Vignette'), num('vigFeather', 'Feather', 50, 0, 100, 0.1, undefined, 'Vignette'),
		],
	},
	{ type: 'hue_saturation', name: 'Hue/Saturation', kind: 'video', category: 'Color Correction', description: 'Rotate hue, change saturation and lightness.', params: [{ key: 'hue', label: 'Hue', type: 'angle', default: 0, unit: '°' }, num('saturation', 'Saturation', 100, 0, 300), num('lightness', 'Lightness', 0, -100, 100)] },
	{ type: 'tint', name: 'Tint', kind: 'video', category: 'Color Correction', description: 'Maps black and white to two colors.', params: [{ key: 'black', label: 'Map Black To', type: 'color', default: '#000000' }, { key: 'white', label: 'Map White To', type: 'color', default: '#ffffff' }, pct('amount', 'Amount to Tint', 100)] },
	{ type: 'black_white', name: 'Black & White', kind: 'video', category: 'Image Control', description: 'Removes color.', params: [pct('amount', 'Amount', 100)] },
	{ type: 'invert', name: 'Invert', kind: 'video', category: 'Image Control', description: 'Inverts colors.', params: [pct('blend', 'Blend With Original', 0)] },
	{ type: 'posterize', name: 'Posterize', kind: 'video', category: 'Stylize', description: 'Reduces the number of tone levels.', params: [num('levels', 'Level', 6, 2, 32)] },
	{ type: 'find_edges', name: 'Find Edges', kind: 'video', category: 'Stylize', description: 'Outlines edges.', params: [{ key: 'invert', label: 'Invert', type: 'bool', default: false, animatable: false }, pct('blend', 'Blend With Original', 0)] },
	{ type: 'emboss', name: 'Emboss', kind: 'video', category: 'Stylize', description: 'Raised relief look.', params: [num('relief', 'Relief', 2, 1, 10, 0.1), pct('blend', 'Blend With Original', 0)] },
	{ type: 'glow', name: 'Glow', kind: 'video', category: 'Stylize', description: 'Soft glow around bright areas.', params: [num('radius', 'Glow Radius', 20, 0, 200), pct('intensity', 'Glow Intensity', 60, 0, 300)] },
	{ type: 'drop_shadow', name: 'Drop Shadow', kind: 'video', category: 'Perspective', description: 'Shadow behind the clip (useful on scaled-down or keyed clips).', params: [{ key: 'color', label: 'Shadow Color', type: 'color', default: '#000000' }, pct('opacity', 'Opacity', 50), { key: 'direction', label: 'Direction', type: 'angle', default: 135, unit: '°' }, num('distance', 'Distance', 20, 0, 500), num('softness', 'Softness', 30, 0, 500)] },
	{ type: 'basic_3d', name: 'Basic 3D', kind: 'video', category: 'Perspective', description: 'Swivel and tilt the clip in 3D.', params: [{ key: 'swivel', label: 'Swivel', type: 'angle', default: 0, unit: '°' }, { key: 'tilt', label: 'Tilt', type: 'angle', default: 0, unit: '°' }, num('distance', 'Distance to Image', 0, -100, 100)] },
	{ type: 'transform', name: 'Transform', kind: 'video', category: 'Distort', description: 'Like Motion, but placed in the effect order (e.g. move before a blur) and with its own opacity.', params: [{ key: 'anchor', label: 'Anchor Point', type: 'point', default: [0.5, 0.5] }, { key: 'position', label: 'Position', type: 'point', default: [0.5, 0.5] }, num('scale', 'Scale', 100, 0, 10000, 0.1), { key: 'skew', label: 'Skew', type: 'number', default: 0, min: -70, max: 70 }, { key: 'rotation', label: 'Rotation', type: 'angle', default: 0 }, pct('opacity', 'Opacity', 100)] },
	{ type: 'crop', name: 'Crop', kind: 'video', category: 'Transform', description: 'Crops the edges.', params: [pct('left', 'Left', 0), pct('top', 'Top', 0), pct('right', 'Right', 0), pct('bottom', 'Bottom', 0), num('feather', 'Edge Feather', 0, 0, 200)] },
	{ type: 'horizontal_flip', name: 'Horizontal Flip', kind: 'video', category: 'Transform', description: 'Mirrors left to right.', params: [] },
	{ type: 'vertical_flip', name: 'Vertical Flip', kind: 'video', category: 'Transform', description: 'Mirrors top to bottom.', params: [] },
	{
		type: 'color_key', name: 'Ultra Key', kind: 'video', category: 'Keying', description: 'Chroma keyer for green or blue screens with matte cleanup and spill suppression.',
		params: [
			{ ...sel('keyColor', 'Key Color', ['Green', 'Blue']), group: 'Matte Generation' },
			num('threshold', 'Tolerance', 50, 0, 100, 1, undefined, 'Matte Generation'),
			num('pedestal', 'Pedestal', 10, 0, 100, 1, undefined, 'Matte Generation'),
			num('softness', 'Softness', 20, 0, 100, 1, undefined, 'Matte Cleanup'),
			num('choke', 'Choke', 0, -20, 20, 0.5, 'px', 'Matte Cleanup'),
			num('spill', 'Spill Suppression', 50, 0, 100, 1, '%', 'Spill Suppression'),
		],
	},
	{
		type: 'track_matte_key', name: 'Track Matte Key', kind: 'video', category: 'Keying', description: 'Masks this clip using another video track (alpha or luminance).',
		params: [
			sel('matte', 'Matte', ['None', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8']),
			sel('composite', 'Composite Using', ['Matte Alpha', 'Matte Luma']),
			{ key: 'reverse', label: 'Reverse', type: 'bool', default: false, animatable: false },
		],
	},
	{ type: 'linear_wipe', name: 'Linear Wipe', kind: 'video', category: 'Transition', description: 'Wipes the clip away along an angle (keyframe Transition Completion).', params: [pct('completion', 'Transition Completion', 0), { key: 'angle', label: 'Wipe Angle', type: 'angle', default: 90 }, num('feather', 'Feather', 0, 0, 500)] },
	{ type: 'vignette', name: 'Vignette', kind: 'video', category: 'Stylize', description: 'Darkens the corners.', params: [num('amount', 'Amount', 50, -100, 100), num('midpoint', 'Midpoint', 50, 0, 100), num('roundness', 'Roundness', 0, -100, 100), num('feather', 'Feather', 50, 0, 100)] },
	{ type: 'noise', name: 'Noise', kind: 'video', category: 'Noise & Grain', description: 'Film grain.', params: [pct('amount', 'Amount of Noise', 20), { key: 'color', label: 'Use Color Noise', type: 'bool', default: false, animatable: false }] },
	{ type: 'gradient', name: 'Gradient', kind: 'video', category: 'Generate', description: 'Draws a two-color gradient over the clip.', params: [{ key: 'startColor', label: 'Start Color', type: 'color', default: '#000000' }, { key: 'endColor', label: 'End Color', type: 'color', default: '#ffffff' }, { key: 'angle', label: 'Angle', type: 'angle', default: 180 }, sel('shape', 'Ramp Shape', ['Linear Ramp', 'Radial Ramp']), pct('blend', 'Blend With Original', 0)] },
	{ type: 'color_matte_fill', name: 'Fill', kind: 'video', category: 'Generate', description: 'Fills the clip with a color.', params: [{ key: 'color', label: 'Color', type: 'color', default: '#ff0000' }, pct('opacity', 'Opacity', 100)] },
	{
		type: 'pointer', name: 'Pointer', kind: 'video', category: 'Video', description: 'The mouse pointer over a recording made in this program: smooth, as large as you like, with a mark where it clicks.',
		params: [num('size', 'Size', 200, 50, 600, 5, '%'), num('smooth', 'Smoothness', 55, 0, 100), sel('click', 'Mark Clicks', ['Ring', 'None']), { key: 'color', label: 'Color of the Mark', type: 'color', default: '#FFB224' }, { key: 'hide', label: 'Hide While It Rests', type: 'bool', default: true, animatable: false }],
	},
	{
		type: 'lut', name: 'Color Table (LUT)', kind: 'video', category: 'Color Correction', description: 'Uses a .cube file from a camera maker, a colourist or a shop.',
		params: [{ key: 'table', label: 'File', type: 'table', default: [], animatable: false }, { key: 'file', label: 'Name', type: 'select', default: '', options: [], animatable: false, hidden: true }, pct('amount', 'Strength', 100)],
	},
	{
		type: 'frame', name: 'Framed', kind: 'video', category: 'Perspective', description: 'The picture in a frame with round corners and a shadow, on a coloured background. Good for screen recordings.',
		params: [num('padding', 'Space Around', 12, 0, 45, 1, '%'), num('radius', 'Round Corners', 22, 0, 200, 1, 'px'), pct('shadow', 'Shadow', 60), sel('background', 'Background', ['Dusk', 'Sea', 'Meadow', 'Night', 'Ink', 'Paper', 'Mango', 'Iris', 'Rose', 'Mint', 'Sky', 'The Picture, Blurred'])],
	},
	{ type: 'outline', name: 'Outline', kind: 'video', category: 'Stylize', description: 'A line around a title, a sticker or a keyed person.', params: [num('width', 'Width', 8, 0, 60, 0.5, 'px'), { key: 'color', label: 'Color', type: 'color', default: '#f6f6f2' }] },
	{ type: 'rgb_split', name: 'RGB Split', kind: 'video', category: 'Stylize', description: 'Pulls red and blue apart, like a cheap lens or a bad signal.', params: [num('amount', 'Distance', 9, 0, 120, 0.5, 'px'), { key: 'angle', label: 'Angle', type: 'angle', default: 0, unit: '°' }] },
	{ type: 'halftone', name: 'Halftone', kind: 'video', category: 'Stylize', description: 'Printed dots in two colours, as in an old newspaper or a comic.', params: [num('size', 'Dot Size', 12, 4, 60, 1, 'px'), { key: 'angle', label: 'Angle', type: 'angle', default: 45, unit: '°' }, { key: 'ink', label: 'Ink', type: 'color', default: '#121316' }, { key: 'paper', label: 'Paper', type: 'color', default: '#f6f6f2' }] },
	{ type: 'mosaic', name: 'Mosaic', kind: 'video', category: 'Stylize', description: 'Large square tiles. With a mask it hides a face, an address or a key.', params: [num('size', 'Tile Size', 40, 2, 200, 1, 'px')] },
	{ type: 'speed_lines', name: 'Speed Lines', kind: 'video', category: 'Generate', description: 'Lines that shoot towards a point, as in a comic.', params: [{ key: 'center', label: 'Point', type: 'point', default: [0.5, 0.5], step: 1, unit: 'px' }, num('amount', 'Number of Lines', 70, 10, 200), pct('hole', 'Free Middle', 62), { key: 'color', label: 'Color', type: 'color', default: '#f6f6f2' }] },
	{ type: 'light_leak', name: 'Light Leak', kind: 'video', category: 'Light', description: 'Warm light that wanders over the picture, as if the camera were not quite closed.', params: [pct('strength', 'Strength', 70), sel('color', 'Color', ['Warm', 'Rose', 'Cold', 'Sun']), num('speed', 'Speed', 100, 0, 400, 5, '%')] },
	{ type: 'light_sweep', name: 'Light Sweep', kind: 'video', category: 'Light', description: 'A gleam that runs across a title, a logo or a picture.', params: [pct('strength', 'Strength', 75), num('width', 'Width', 14, 2, 60, 1, '%'), { key: 'angle', label: 'Angle', type: 'angle', default: 20, unit: '°' }, num('every', 'Every', 3, 0.9, 30, 0.1, 's')] },
	{ type: 'old_film', name: 'Old Film', kind: 'video', category: 'Film & Screen', description: 'Grain, dust, scratches and a picture that never stands quite still.', params: [pct('dirt', 'Dust and Grain', 60), pct('sepia', 'Yellowed', 45), pct('shake', 'Unsteady', 50)] },
	{ type: 'vhs', name: 'VHS Tape', kind: 'video', category: 'Film & Screen', description: 'A worn video tape: colours that bleed, lines that shake, a band of noise.', params: [pct('amount', 'Amount', 70)] },
	{ type: 'old_screen', name: 'Old Screen', kind: 'video', category: 'Film & Screen', description: 'A tube television or an arcade screen, with its lines and its curved glass.', params: [pct('lines', 'Lines', 55), pct('curve', 'Curved Glass', 45), { key: 'flicker', label: 'Flicker', type: 'bool', default: true, animatable: false }] },
	{
		type: 'steady', name: 'Steady Camera', kind: 'video', category: 'Distort', description: 'Takes the shake out of camera footage. It looks at the recording once, on this PC.',
		params: [{ key: 'file', label: 'Shake', type: 'shake', default: '', animatable: false }, { ...num('smooth', 'Smoothness', 50, 0, 100), animatable: false }, { ...num('most', 'Closer by at Most', 15, 0, 50, 1, '%'), animatable: false }],
	},
	{ type: 'handheld', name: 'Handheld Camera', kind: 'video', category: 'Distort', description: 'The gentle sway of a camera held in the hand, for shots that are too still.', params: [num('amount', 'Amount', 40, 0, 200, 1, '%'), num('speed', 'Speed', 100, 10, 400, 5, '%')] },
	{ type: 'lens_distortion', name: 'Lens Distortion', kind: 'video', category: 'Distort', description: 'Bends the picture like a wide lens, or straightens one that is bent.', params: [num('amount', 'Bend', 30, -100, 100)] },
	{ type: 'heat_haze', name: 'Heat Haze', kind: 'video', category: 'Distort', description: 'Air that shimmers, or a picture under water.', params: [num('amount', 'Amount', 12, 0, 120, 0.5, 'px'), num('scale', 'Size of the Waves', 100, 10, 500, 5, '%'), num('speed', 'Speed', 100, 5, 400, 5, '%')] },
	{ type: 'mirror', name: 'Mirror', kind: 'video', category: 'Distort', description: 'One part of the picture, mirrored onto the rest.', params: [sel('mode', 'Mirror', ['Left to Right', 'Right to Left', 'Top to Bottom', 'Four Ways'])] },
	{ type: 'tilt_shift', name: 'Tilt-Shift', kind: 'video', category: 'Blur & Sharpen', description: 'Sharp in one band, soft above and below, so that real places look like models.', params: [num('focus', 'Sharp At', 55, 0, 100, 1, '%'), num('width', 'Height of the Band', 18, 0, 100, 1, '%'), num('blur', 'Blur', 22, 0, 100, 0.5)] },
	{ type: 'timecode', name: 'Timecode', kind: 'video', category: 'Video', description: 'Burns the timecode in.', params: [num('size', 'Size', 6, 1, 30, 0.1, '%'), sel('source', 'Time Display', ['Sequence', 'Clip']), num('x', 'Position X', 50, 0, 100, 0.1, '%'), num('y', 'Position Y', 90, 0, 100, 0.1, '%')] },
	{ type: 'clip_name', name: 'Clip Name', kind: 'video', category: 'Video', description: 'Burns the clip name in.', params: [num('size', 'Size', 5, 1, 30, 0.1, '%'), num('x', 'Position X', 50, 0, 100, 0.1, '%'), num('y', 'Position Y', 10, 0, 100, 0.1, '%')] },
	{ type: 'time_remapping', name: 'Time Remapping', kind: 'video', category: 'Time', description: 'Variable speed ramping across the clip (keyframe Speed %).', params: [num('speed', 'Speed', 100, 1, 1000, 1, '%')] },
	{ type: 'mask', name: 'Mask', kind: 'video', category: 'Masks', description: 'Shows only part of the clip (ellipse or rectangle) with feather; invert to cut a hole.', params: [sel('shape', 'Shape', ['Ellipse', 'Rectangle']), { key: 'rect', label: 'Mask Path', type: 'rect', default: [0.3, 0.3, 0.4, 0.4] }, num('feather', 'Mask Feather', 10, 0, 500), pct('opacity', 'Mask Opacity', 100), num('expansion', 'Mask Expansion', 0, -500, 500), { key: 'inverted', label: 'Inverted', type: 'bool', default: false, animatable: false }] },
	// Camera and mood: adjustment-layer effects (they act on every track below). These carry over the v1 zooms and moods exactly.
	{
		type: 'zoom', name: 'Zoom (camera)', kind: 'video', category: 'Distort', adjustment: true, description: 'Pushes in on a region of the frame and back out, with motion blur, like the v1 camera. Put it on an adjustment layer.',
		params: [{ key: 'to', label: 'Region', type: 'rect', default: [0.3, 0.3, 0.4, 0.4], animatable: false }, { key: 'from', label: 'Start Region', type: 'rect', default: [0, 0, 1, 1], animatable: false }, num('inFrames', 'Zoom In (frames)', 6, 1, 90), num('outFrames', 'Zoom Out (frames)', 10, 0, 90), num('tilt', 'Tilt', 0, -15, 15, 0.1, '°'), { key: 'motionBlur', label: 'Motion Blur', type: 'bool', default: true, animatable: false }],
	},
	{ type: 'mood', name: 'Mood', kind: 'video', category: 'Stylize', adjustment: true, description: 'An emotional beat: shake, colour shift and overlays (anger, sad, happy, shock, confusion, shake).', params: [sel('kind', 'Mood', ['anger', 'sad', 'happy', 'shock', 'confusion', 'shake']), num('intensity', 'Intensity', 0.6, 0, 1, 0.01)] },

	// ---------------------------------------------------------------- audio effects (live Web Audio preview + ffmpeg export mix)
	{ type: 'parametric_eq', name: 'Parametric Equalizer', kind: 'audio', category: 'Filter and EQ', description: 'Boost or cut low, mid and high frequencies.', params: [num('low', 'Low (100 Hz)', 0, -24, 24, 0.1, 'dB'), num('mid', 'Mid (1 kHz)', 0, -24, 24, 0.1, 'dB'), num('high', 'High (8 kHz)', 0, -24, 24, 0.1, 'dB')] },
	{ type: 'highpass', name: 'Highpass', kind: 'audio', category: 'Filter and EQ', description: 'Removes rumble below the cutoff.', params: [num('cutoff', 'Cutoff', 80, 20, 2000, 1, 'Hz')] },
	{ type: 'lowpass', name: 'Lowpass', kind: 'audio', category: 'Filter and EQ', description: 'Removes hiss above the cutoff.', params: [num('cutoff', 'Cutoff', 12000, 500, 20000, 1, 'Hz')] },
	{ type: 'denoise', name: 'DeNoise', kind: 'audio', category: 'Noise Reduction / Restoration', description: 'Reduces steady background noise.', params: [num('amount', 'Amount', 40, 0, 100)] },
	{ type: 'dehum', name: 'DeHummer', kind: 'audio', category: 'Noise Reduction / Restoration', description: 'Removes 50/60 Hz electrical hum.', params: [sel('frequency', 'Frequency', ['50 Hz', '60 Hz'])] },
	{ type: 'deesser', name: 'DeEsser', kind: 'audio', category: 'Noise Reduction / Restoration', description: 'Tames harsh S sounds.', params: [num('amount', 'Amount', 50, 0, 100)] },
	{ type: 'compressor', name: 'Single-band Compressor', kind: 'audio', category: 'Amplitude and Compression', description: 'Evens out loud and quiet parts.', params: [num('threshold', 'Threshold', -20, -60, 0, 0.1, 'dB'), num('ratio', 'Ratio', 3, 1, 20, 0.1), num('attack', 'Attack', 5, 0.1, 200, 0.1, 'ms'), num('release', 'Release', 120, 1, 2000, 1, 'ms'), num('makeup', 'Output Gain', 0, -12, 24, 0.1, 'dB')] },
	{ type: 'hard_limiter', name: 'Hard Limiter', kind: 'audio', category: 'Amplitude and Compression', description: 'Stops peaks going over a ceiling.', params: [num('ceiling', 'Maximum Amplitude', -1, -24, 0, 0.1, 'dB')] },
	{ type: 'reverb', name: 'Studio Reverb', kind: 'audio', category: 'Reverb', description: 'Adds room sound.', params: [num('mix', 'Wet', 25, 0, 100, 1, '%'), num('decay', 'Decay', 40, 1, 100)] },
	{ type: 'delay', name: 'Delay', kind: 'audio', category: 'Delay and Echo', description: 'Echo.', params: [num('time', 'Delay Time', 250, 1, 2000, 1, 'ms'), num('feedback', 'Feedback', 30, 0, 90, 1, '%'), num('mix', 'Mix', 30, 0, 100, 1, '%')] },
	{ type: 'pitch_shift', name: 'Pitch Shifter', kind: 'audio', category: 'Time and Pitch', description: 'Changes pitch without changing speed.', params: [num('semitones', 'Semi-tones', 0, -12, 12, 1)] },
	{ type: 'vocal_enhancer', name: 'Vocal Enhancer', kind: 'audio', category: 'Special', description: 'Brings voices forward.', params: [sel('mode', 'Mode', ['Low Tone', 'High Tone', 'Music'])] },
];

export const EFFECT_BY_TYPE: Record<string, EffectDef> = Object.fromEntries(EFFECTS.map((e) => [e.type, e]));

export interface TransitionDef { type: string; name: string; kind: 'video' | 'audio'; category: string; description: string; params: ParamDef[] }
const dir4 = sel('direction', 'Direction', ['left', 'right', 'up', 'down']);

/** Moves accelerate and land softly; 'linear' keeps the old constant speed. */
const PACE = sel('pace', 'Pace', ['smooth', 'linear']);
export const TRANSITIONS: TransitionDef[] = [
	{ type: 'cross_dissolve', name: 'Cross Dissolve', kind: 'video', category: 'Dissolve', description: 'Fades the outgoing clip into the incoming one (the default).', params: [] },
	{ type: 'additive_dissolve', name: 'Additive Dissolve', kind: 'video', category: 'Dissolve', description: 'A brighter dissolve that adds the two images.', params: [] },
	{ type: 'film_dissolve', name: 'Film Dissolve', kind: 'video', category: 'Dissolve', description: 'A dissolve with a film-like curve.', params: [] },
	{ type: 'dip_to_black', name: 'Dip to Black', kind: 'video', category: 'Dissolve', description: 'Fades down to black and up again.', params: [] },
	{ type: 'dip_to_white', name: 'Dip to White', kind: 'video', category: 'Dissolve', description: 'Fades up to white and down again.', params: [] },
	{ type: 'morph_cut', name: 'Morph Cut', kind: 'video', category: 'Dissolve', description: 'Smooths a jump cut in a talking head (a short, soft dissolve here).', params: [] },
	{ type: 'push', name: 'Push', kind: 'video', category: 'Slide', description: 'The incoming clip pushes the outgoing one off.', params: [dir4, PACE] },
	{ type: 'slide', name: 'Slide', kind: 'video', category: 'Slide', description: 'The incoming clip slides in over the outgoing one.', params: [dir4, PACE] },
	{ type: 'whip', name: 'Whip', kind: 'video', category: 'Slide', description: 'A fast push with motion blur.', params: [dir4, PACE] },
	{ type: 'split', name: 'Split', kind: 'video', category: 'Slide', description: 'The outgoing clip splits open.', params: [sel('orientation', 'Orientation', ['horizontal', 'vertical']), PACE] },
	{ type: 'wipe', name: 'Wipe', kind: 'video', category: 'Wipe', description: 'A straight edge wipes the incoming clip on.', params: [dir4, PACE] },
	{ type: 'barn_doors', name: 'Barn Doors', kind: 'video', category: 'Wipe', description: 'Opens from the centre like doors.', params: [PACE] },
	{ type: 'clock_wipe', name: 'Clock Wipe', kind: 'video', category: 'Wipe', description: 'Sweeps around like a clock hand.', params: [PACE] },
	{ type: 'band_wipe', name: 'Band Wipe', kind: 'video', category: 'Wipe', description: 'Bands wipe in alternately.', params: [num('bands', 'Bands', 6, 2, 30), PACE] },
	{ type: 'iris_round', name: 'Iris Round', kind: 'video', category: 'Iris', description: 'A growing circle.', params: [PACE] },
	{ type: 'iris_box', name: 'Iris Box', kind: 'video', category: 'Iris', description: 'A growing rectangle.', params: [PACE] },
	{ type: 'iris_diamond', name: 'Iris Diamond', kind: 'video', category: 'Iris', description: 'A growing diamond.', params: [PACE] },
	{ type: 'cross_zoom', name: 'Cross Zoom', kind: 'video', category: 'Zoom', description: 'Zooms into the outgoing clip and out of the incoming one.', params: [PACE] },
	{ type: 'razor_slice', name: 'Razor Slice', kind: 'video', category: 'Film', description: 'A razor cuts the old picture in two and the halves part on the new one.', params: [PACE] },
	{ type: 'dive', name: 'Dive', kind: 'video', category: 'Film', description: 'The camera dives into the old picture and arrives in the new one.', params: [PACE] },
	{ type: 'colour_block', name: 'Colour Block', kind: 'video', category: 'Film', description: 'A flat colour sweeps the old picture away and leaves the new one.', params: [dir4, sel('color', 'Colour', ['mango', 'iris', 'rose', 'ember', 'mint', 'sky', 'lime', 'ink', 'paper']), PACE] },
	{ type: 'card_over', name: 'Card Over', kind: 'video', category: 'Film', description: 'The new picture slides over the old one like a card, which steps back.', params: [dir4, PACE] },
	{ type: 'light_leak', name: 'Light Leak', kind: 'video', category: 'Light', description: 'Light floods the picture, and when it goes the next one is there.', params: [sel('color', 'Color', ['Warm', 'Rose', 'Cold', 'Sun'])] },
	{ type: 'defocus', name: 'Defocus', kind: 'video', category: 'Light', description: 'The lens goes out of focus and finds the next picture.', params: [] },
	{ type: 'glitch', name: 'Glitch', kind: 'video', category: 'Film', description: 'The picture tears for a moment, as if the signal broke.', params: [] },
	{ type: 'spin', name: 'Spin', kind: 'video', category: 'Zoom', description: 'The camera turns out of one picture and into the next.', params: [sel('direction', 'Direction', ['left', 'right']), PACE] },
	{ type: 'mosaic', name: 'Mosaic', kind: 'video', category: 'Film', description: 'The picture falls apart into large tiles that become the next one.', params: [] },
	{ type: 'constant_power', name: 'Constant Power', kind: 'audio', category: 'Crossfade', description: 'An even-sounding crossfade (the default).', params: [] },
	{ type: 'constant_gain', name: 'Constant Gain', kind: 'audio', category: 'Crossfade', description: 'A linear crossfade.', params: [] },
	{ type: 'exponential_fade', name: 'Exponential Fade', kind: 'audio', category: 'Crossfade', description: 'A smooth logarithmic fade.', params: [] },
];
export const TRANSITION_BY_TYPE: Record<string, TransitionDef> = Object.fromEntries(TRANSITIONS.map((t) => [t.type, t]));

/** Default params for a new effect instance. Point params are stored in px; the 0..1 defaults here are relative to the frame. */
export function defaultParams(type: string, W: number, H: number): Record<string, number | string | boolean | number[]> {
	const def = EFFECT_BY_TYPE[type];
	if (!def) return {};
	const out: Record<string, number | string | boolean | number[]> = {};
	for (const p of def.params) out[p.key] = p.type === 'point' && Array.isArray(p.default) ? [(p.default[0] as number) * W, (p.default[1] as number) * H] : p.default;
	return out;
}
