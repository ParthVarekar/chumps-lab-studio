/**
 * Studio project v2: Premiere's model. A project holds bins and items (media, synthetic clips, sequences);
 * a sequence holds video tracks V1…Vn (composited bottom-up) and audio tracks A1…An; a track holds clips.
 *
 * A clip sits at `start` for `duration` sequence seconds and shows its item from `srcIn` (source seconds) at `speed`.
 * Every clip carries an effect stack. The fixed effects (motion + opacity for video, volume + panner for audio) are
 * always present; added effects render before them, in order. Any parameter can be keyframed.
 *
 * Saved as `studio.json` in the project folder (the v1 `edd.json` is kept and migrated on first open).
 */
import { z } from 'zod';
import { DeviceId, LookTokens, StoredStyle } from '../look/style-schema';

export const PROJECT_VERSION = 2 as const;

// ------------------------------------------------------------------ keyframes and parameters
export const Interp = z.enum(['linear', 'hold', 'bezier', 'ease-in', 'ease-out']);
export type Interp = z.infer<typeof Interp>;

export const Keyframe = z.object({
	t: z.number().describe('seconds from the clip start'),
	v: z.union([z.number(), z.array(z.number()), z.string(), z.boolean()]),
	i: Interp.default('linear').describe('how the value leaves this keyframe'),
});
export type Keyframe = z.infer<typeof Keyframe>;

export const ParamValue = z.union([z.number(), z.string(), z.boolean(), z.array(z.number()), z.object({ kf: z.array(Keyframe).min(1) })]);
export type ParamValue = z.infer<typeof ParamValue>;

export const Effect = z.object({
	id: z.string(),
	type: z.string().describe('effect name in the effect registry, e.g. motion, opacity, gaussian_blur, lumetri'),
	enabled: z.boolean().default(true),
	params: z.record(z.string(), ParamValue).default({}),
});
export type Effect = z.infer<typeof Effect>;

export const TransitionAlign = z.enum(['center', 'start', 'end']);
export const Transition = z.object({
	type: z.string().describe('transition name, e.g. cross_dissolve, dip_to_black, push'),
	duration: z.number().positive().max(30),
	align: TransitionAlign.default('center').describe('center = centred on the cut, start = begins at the cut, end = ends at the cut'),
	params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
});
export type Transition = z.infer<typeof Transition>;

// ------------------------------------------------------------------ clip contents that are not project items
const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

/** A v1 motion component (Title, UILabel, Generated element…), kept as-is so old edits render exactly as before. */
export const ComponentContent = z.object({
	component: z.string(),
	props: z.record(z.string(), z.unknown()).default({}),
	box: Rect.extend({ rotation: z.number().default(0) }),
	space: z.enum(['stage', 'screen']).default('screen'),
	enter: z.object({ preset: z.string(), direction: z.string().default('center'), durationFrames: z.number().int().default(8) }),
	exit: z.object({ preset: z.string(), durationFrames: z.number().int().default(5) }).optional(),
	motion: z.object({ dx: z.number(), dy: z.number(), scale: z.number(), rotate: z.number(), opacity: z.number(), ease: z.string() }).partial().optional(),
	look: z.union([z.string(), LookTokens]).optional(),
});
export type ComponentContent = z.infer<typeof ComponentContent>;

export const TextStyle = z.object({
	font: z.string().default('Inter'),
	size: z.number().default(96).describe('px at the sequence size'),
	weight: z.number().default(700),
	italic: z.boolean().default(false),
	color: z.string().default('#ffffff'),
	align: z.enum(['left', 'center', 'right']).default('center'),
	tracking: z.number().default(0),
	leading: z.number().default(1.15),
	caps: z.boolean().default(false),
	underline: z.boolean().default(false),
	stroke: z.object({ color: z.string(), width: z.number() }).optional(),
	shadow: z.object({ color: z.string(), blur: z.number(), x: z.number(), y: z.number() }).optional(),
	background: z.object({ color: z.string(), padding: z.number(), radius: z.number() }).optional(),
});
export type TextStyle = z.infer<typeof TextStyle>;

/** A layer of a graphic clip (what the Type and shape tools make). Positions are px in the sequence frame. */
export const GraphicLayer = z.discriminatedUnion('type', [
	z.object({ id: z.string(), type: z.literal('text'), name: z.string().default('Text'), text: z.string(), x: z.number(), y: z.number(), width: z.number().optional(), style: TextStyle.default({} as never), hidden: z.boolean().optional() }),
	z.object({
		id: z.string(), type: z.enum(['rect', 'ellipse']), name: z.string().default('Shape'), x: z.number(), y: z.number(), w: z.number(), h: z.number(),
		fill: z.string().default('#0A84FF'), stroke: z.object({ color: z.string(), width: z.number() }).optional(), radius: z.number().default(0), opacity: z.number().default(1), hidden: z.boolean().optional(),
	}),
]);
export type GraphicLayer = z.infer<typeof GraphicLayer>;

// ------------------------------------------------------------------ clips, tracks, sequences
export const LabelColor = z.enum(['violet', 'iris', 'caribbean', 'lavender', 'cerulean', 'forest', 'rose', 'mango', 'purple', 'blue', 'teal', 'magenta', 'tan', 'green', 'brown', 'yellow']);
export type LabelColor = z.infer<typeof LabelColor>;

export const ClipSync = z.object({
	step: z.string(),
	beat: z.string(),
	offsetFrames: z.number().int().default(0),
	trimTo: z.string().optional(),
	align: z.enum(['start', 'end']).optional(),
});
export type ClipSync = z.infer<typeof ClipSync>;

export const ClipProvenance = z.strictObject({
	device: DeviceId,
	intent: z.record(z.string(), z.unknown()),
	intentGroup: z.string().min(1),
	intentAt: z.number().nonnegative(),
});

export const ClipMeta = z.object({
	origin: z.enum(['ai', 'user', 'template']).default('user'),
	reason: z.string().optional(),
	locked: z.boolean().optional().describe('AI passes must not change it'),
	audioType: z.enum(['dialogue', 'music', 'sfx', 'ambience']).optional().describe('Essential Sound tag of an audio clip'),
	camera: z.string().optional().describe('one of several cameras that filmed the same thing: set/number, such as c1/2'),
	comboStep: z.string().optional().describe('step key of this clip within its combo group'),
	sync: ClipSync.optional().describe('keeps this clip anchored to another step inside the same groupId'),
}).extend(ClipProvenance.partial().shape);

export const TimeInterp = z.enum(['frame_sampling', 'frame_blending', 'optical_flow']);
export type TimeInterp = z.infer<typeof TimeInterp>;

export const Clip = z.object({
	id: z.string(),
	name: z.string().default(''),
	start: z.number().min(0).describe('sequence seconds'),
	duration: z.number().positive(),
	srcIn: z.number().min(0).default(0).describe('source seconds shown at the clip start'),
	speed: z.number().min(0.01).max(100).default(1),
	reverse: z.boolean().optional(),
	maintainPitch: z.boolean().optional(),
	timeInterp: TimeInterp.optional(),
	itemId: z.string().optional().describe('project item (media, color matte, adjustment layer, nested sequence)'),
	component: ComponentContent.optional(),
	graphic: z.object({ layers: z.array(GraphicLayer) }).optional(),
	enabled: z.boolean().default(true),
	linkId: z.string().optional().describe('video and audio parts of one clip share it: they select, move and trim together'),
	groupId: z.string().optional(),
	label: LabelColor.optional(),
	fit: z.enum(['fit', 'fill', 'stretch', 'none']).default('fit').describe('how media is scaled into the frame before Motion'),
	effects: z.array(Effect).default([]),
	tIn: Transition.optional().describe('transition at the head: with the clip before it on the track (two-sided) or from black'),
	tOut: Transition.optional().describe('single-sided transition at the tail (to black)'),
	meta: ClipMeta.default({ origin: 'user' }),
});
export type Clip = z.infer<typeof Clip>;

export const Track = z.object({
	id: z.string(),
	name: z.string(),
	kind: z.enum(['video', 'audio']),
	clips: z.array(Clip).default([]),
	locked: z.boolean().default(false),
	syncLock: z.boolean().default(true),
	hidden: z.boolean().default(false).describe('video: Toggle Track Output (the eye)'),
	muted: z.boolean().default(false),
	solo: z.boolean().default(false),
	volume: z.number().default(0).describe('audio track volume, dB'),
	height: z.number().default(0).describe('display height in px (0 = default)'),
});
export type Track = z.infer<typeof Track>;

export const MarkerColor = z.enum(['green', 'red', 'purple', 'orange', 'yellow', 'white', 'blue', 'cyan']);
export const Marker = z.object({
	id: z.string(),
	at: z.number().min(0),
	duration: z.number().min(0).default(0),
	name: z.string().default(''),
	comment: z.string().default(''),
	color: MarkerColor.default('green'),
});
export type Marker = z.infer<typeof Marker>;

export const CaptionSegment = z.object({ id: z.string(), start: z.number().min(0), end: z.number(), text: z.string() });
export const CaptionTrack = z.object({
	id: z.string(),
	name: z.string().default('Subtitle'),
	enabled: z.boolean().default(true),
	segments: z.array(CaptionSegment).default([]),
	style: TextStyle.extend({ position: z.enum(['bottom', 'middle', 'top']).default('bottom'), offset: z.number().default(8) }).default({} as never),
});
export type CaptionTrack = z.infer<typeof CaptionTrack>;

export const Sequence = z.object({
	id: z.string(),
	name: z.string(),
	width: z.number().int().min(16).max(7680),
	height: z.number().int().min(16).max(4320),
	fps: z.number().int().min(1).max(120),
	sampleRate: z.number().int().default(48000),
	videoTracks: z.array(Track).min(1).describe('index 0 = V1 (bottom)'),
	audioTracks: z.array(Track).min(1).describe('index 0 = A1'),
	captionTracks: z.array(CaptionTrack).default([]),
	markers: z.array(Marker).default([]),
	inPoint: z.number().nullable().default(null),
	outPoint: z.number().nullable().default(null),
	workArea: z.tuple([z.number(), z.number()]).nullable().default(null),
	look: z.string().default('footage-first'),
	loudness: z.number().nullable().default(-14).describe('export loudness target in LUFS (null = leave levels alone)'),
});
export type Sequence = z.infer<typeof Sequence>;

// ------------------------------------------------------------------ project items
export const ItemKind = z.enum(['video', 'audio', 'image', 'color', 'adjustment', 'black', 'transparent', 'sequence']);
export type ItemKind = z.infer<typeof ItemKind>;

export const Item = z.object({
	id: z.string(),
	name: z.string(),
	kind: ItemKind,
	binId: z.string().nullable().default(null),
	label: LabelColor.optional(),
	path: z.string().optional().describe('project-relative media file'),
	pointer: z.string().optional().describe('for a screen recording made without the system pointer: the file with its way, clicks and shortcuts (drawn by the Pointer effect)'),
	duration: z.number().nullable().default(null).describe('seconds; null for stills and synthetic items (any length)'),
	width: z.number().nullable().default(null),
	height: z.number().nullable().default(null),
	fps: z.number().nullable().default(null),
	hasAudio: z.boolean().default(false),
	hasVideo: z.boolean().default(false),
	color: z.string().optional(),
	sequenceId: z.string().optional(),
	inPoint: z.number().nullable().default(null).describe('Source Monitor marks, kept with the clip like Premiere'),
	outPoint: z.number().nullable().default(null),
	markers: z.array(Marker).default([]),
	created: z.number().default(0),
});
export type Item = z.infer<typeof Item>;

export const Bin = z.object({ id: z.string(), name: z.string(), parent: z.string().nullable().default(null) });
export type Bin = z.infer<typeof Bin>;

export const Project = z.object({
	version: z.literal(PROJECT_VERSION),
	name: z.string(),
	componentLibrary: z.string().default('cls-motion@0.3.0'),
	items: z.array(Item).default([]),
	bins: z.array(Bin).default([]),
	sequences: z.array(Sequence).min(1),
	activeSequence: z.string(),
	migratedFrom: z.string().optional(),
	style: StoredStyle.optional().describe('Saved style inputs, resolved profile and plan. Chumps Lab is the default for older projects.'),
});
export type Project = z.infer<typeof Project>;

// ------------------------------------------------------------------ helpers shared by the renderer, ops and UI
export const FIXED_VIDEO = ['motion', 'opacity'] as const;
export const FIXED_AUDIO = ['volume', 'panner'] as const;

export const allTracks = (s: Sequence): Track[] => [...s.videoTracks, ...s.audioTracks];
export const clipEnd = (c: Clip) => c.start + c.duration;
export const sequenceDuration = (s: Sequence): number => {
	let end = 0;
	for (const t of allTracks(s)) for (const c of t.clips) end = Math.max(end, clipEnd(c) + (c.tOut && c.tOut.align !== 'start' ? 0 : 0));
	for (const ct of s.captionTracks) for (const g of ct.segments) end = Math.max(end, g.end);
	return end;
};
export const activeSequence = (p: Project): Sequence => p.sequences.find((s) => s.id === p.activeSequence) ?? p.sequences[0];
export const trackOf = (s: Sequence, clipId: string): Track | undefined => allTracks(s).find((t) => t.clips.some((c) => c.id === clipId));
export const clipById = (s: Sequence, id: string): Clip | undefined => {
	for (const t of allTracks(s)) for (const c of t.clips) if (c.id === id) return c;
	return undefined;
};
/** Source seconds shown at sequence time t (clamped to the clip; honours reverse playback). */
export const sourceTime = (c: Clip, t: number) => {
	const lt = Math.max(0, Math.min(c.duration, t - c.start));
	return c.reverse ? c.srcIn + (c.duration - lt) * c.speed : c.srcIn + lt * c.speed;
};
