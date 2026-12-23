import { z } from 'zod';
import { TRANSITIONS } from '../seq/defs';

export const styleSections = ['intro', 'body', 'demo', 'outro'] as const;
export const StyleSection = z.enum(styleSections);
export type StyleSection = z.infer<typeof StyleSection>;
export const styleFamilies = ['tech', 'tutorial', 'calm', 'doc', 'comedy', 'gaming', 'short', 'pro', 'review', 'aesthetic'] as const;

const id = z.string().min(1).max(96).regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const line = z.string().min(1).max(240);
const words = z.array(line).max(64);
const unit = z.number().min(0).max(1);
const frequency = z.number().min(0).max(120);
const seconds = z.number().min(0).max(120);
const deviceGap = z.number().min(0).max(86400);
const frames = z.int().min(0).max(90);
const enterFrames = z.int().min(1).max(90);
const scale = z.number().min(1).max(16);
const tiltDeg = z.number().min(-15).max(15);
const db = z.number().min(-96).max(24);
const maxWords = z.int().min(1).max(24);
const ordered = (number: z.ZodNumber) => z.tuple([number, number]).refine(([a, b]) => a <= b, 'Range must be in ascending order');
const band = ordered(frequency);
const scaleRange = ordered(scale);
const textCase = z.enum(['title', 'upper', 'lower', 'sentence']);
const mood = z.enum(['playful', 'neutral', 'serious', 'hype']);
const captionMode = z.enum(['none', 'pop', 'line', 'karaoke']);
const captionPosition = z.enum(['bottom', 'middle', 'top']);
const musicPresence = z.enum(['none', 'sections', 'bed']);
const footage = z.enum(['screen', 'talking-head', 'gameplay', 'broll', 'mixed']);
const transition = z.enum(['cut', 'slats', 'glitch', ...TRANSITIONS.filter((def) => def.kind === 'video').map((def) => def.type)]);

export const StyleFit = z.strictObject({
	topics: words, audiences: words, moods: words, platforms: words, aspects: words,
	energy: unit, humor: unit, lengthSec: ordered(z.number().min(0).max(86400)),
	keywords: words, references: words, avoidWhen: words,
});

export const LookTokens = z.strictObject({
	name: id, background: line, text: line, textStroke: unit, strokeColor: line, accent: line, accent2: line,
	fontDisplay: line, fontBody: line, titleSize: unit, labelSize: unit, cardRadius: unit, shadow: line,
	flat: z.boolean().optional(), displayWeight: z.int().min(300).max(900).optional(), tracking: z.number().min(-0.2).max(0.5).optional(),
	/** How film scenes look (engine/src/film): ink and paper, the colours chapters take in turn, what most scenes stand on, and the type. Left out: the launch film's. */
	film: z.strictObject({
		ink: line, paper: line, colors: z.array(line).min(3).max(7), ground: z.enum(['colour', 'ink', 'paper']).default('colour'),
		font: line.optional(), weight: z.int().min(300).max(900).optional(), tracking: z.number().min(-0.1).max(0.1).optional(), leading: z.number().min(0.9).max(1.6).optional(),
		upper: z.boolean().optional(), radius: z.number().min(0).max(2).optional(),
	}).optional(),
});

// Recipe keys are scoped to devices; adding a supported parameter starts here.
const styleRecipe = <S extends z.ZodRawShape>(shape: S) => z.strictObject(shape).partial();
const angle = z.number().min(-180).max(180);
const typingRate = z.number().positive().max(240);
const draw = z.number().positive().max(60);
const uppercase = z.boolean();
const color = line;
export const deviceRecipes = {
	word_illustration: styleRecipe({ shadow: z.boolean(), slot: id }),
	kinetic_caption: styleRecipe({ uppercase, variant: id }),
	captions: styleRecipe({}),
	// The launch film's scenes and cuts (app/shared/scenes.ts, cuts.ts).
	statement: styleRecipe({ /** how the opening line leaves: the frame is cut in two, or it simply ends */ effect: z.enum(['slice', 'none']) }), number: styleRecipe({}), list: styleRecipe({}), chapter: styleRecipe({}),
	framed_screen: styleRecipe({}), go_to: styleRecipe({}), outline: styleRecipe({}), cut: styleRecipe({ /** the cuts that count, in turn (seq/defs.ts) */ kinds: z.array(transition).max(4) }),
	title: styleRecipe({ blurAmount: z.number().min(0).max(100), component: id, inFrames: frames }),
	section_header: styleRecipe({ color }),
	zoom_hold: styleRecipe({ inFrames: enterFrames, outFrames: frames, tiltDeg, scale: scaleRange }),
	ui_label: styleRecipe({ outline: z.boolean() }),
	color_chip: styleRecipe({}),
	meme: styleRecipe({ maxDurationSec: seconds }),
	mood: styleRecipe({ intensity: unit }),
	terminal: styleRecipe({ charsPerSecond: typingRate, prompt: line }),
	code_block: styleRecipe({ reveal: id }),
	code: styleRecipe({ reveal: id }),
	neural_net: styleRecipe({}), stat_chart: styleRecipe({}), gauge: styleRecipe({}),
	arrow: styleRecipe({ color, thickness: draw }),
	before_after: styleRecipe({}),
	blur_region: styleRecipe({ mode: id }),
	bracket_callout: styleRecipe({ color, uppercase }),
	broll_pip: styleRecipe({}),
	chapter_card: styleRecipe({}),
	counter_roll: styleRecipe({ rollDuration: seconds }),
	cursor_glide: styleRecipe({ clickAt: seconds, halo: z.boolean() }),
	diagram_flow: styleRecipe({}),
	evidence_card: styleRecipe({ badge: line, highlightDelay: seconds }),
	generated_element: styleRecipe({}),
	highlight: styleRecipe({ shape: id, thickness: draw }),
	lower_third: styleRecipe({}),
	progress_bar: styleRecipe({}), step_badge: styleRecipe({}),
	spotlight: styleRecipe({ dim: unit, ring: z.boolean() }),
	stamp: styleRecipe({ angle, color, slamFrames: frames }),
	strike_replace: styleRecipe({ delay: seconds, strikeColor: color }),
	tilted_label: styleRecipe({ angle, outlineColor: color, uppercase }),
	toast_card: styleRecipe({}),
	typewriter_title: styleRecipe({ charsPerSecond: typingRate, mono: z.boolean() }),
	jump_cut: styleRecipe({}), silence_trim: styleRecipe({ maxPauseSec: seconds }),
	face_punch_in: styleRecipe({ scale, frames }), broll_cutaway: styleRecipe({}),
};

export const deviceIds = Object.keys(deviceRecipes) as (keyof typeof deviceRecipes)[];
export const DeviceId = z.enum(deviceIds);
export type DeviceId = z.infer<typeof DeviceId>;
const deviceLimits = { weight: unit, maxPerMin: frequency.optional(), minGapSec: deviceGap.optional() };
const device = <T extends z.core.SomeType>(recipe: T) => z.strictObject({ ...deviceLimits, recipe: z.optional(recipe) });
const devices = z.strictObject(Object.fromEntries(deviceIds.map((key) => [key, device(deviceRecipes[key]).optional()])) as unknown as {
	[K in DeviceId]: z.ZodOptional<ReturnType<typeof device<(typeof deviceRecipes)[K]>>>;
});

const legacyCue = z.strictObject({ role: id, volume: unit, delaySec: seconds });
const baseline = z.strictObject({
	planner: z.strictObject({
		prompt: z.string().min(1).max(8000), rates: z.strictObject({ standard: frequency, 'screen-carries': frequency, dense: frequency }),
	}),
	compiler: z.strictObject({
		safePct: z.number().min(0).max(50), maxTextCover: unit, maxBusy: unit, duplicateGapSec: seconds,
		maxZoomHoldSec: seconds, maxLabelHoldSec: seconds,
		sfx: z.strictObject({
			dedupSec: seconds, zoomCueFps: z.number().positive(), zoomIn: legacyCue, zoomOut: legacyCue,
			layer: z.record(id, legacyCue), moodRoles: z.record(id, id), moodVolume: unit,
			memeClip: legacyCue, memeFallback: legacyCue,
		}),
	}),
	quick: z.strictObject({
		punchLengthSec: seconds, punchOffsetSec: seconds, punchCropPct: z.number().positive().max(100),
		zoomCues: z.record(id, z.array(z.strictObject({ role: id, edge: z.enum(['start', 'end']), offsetFrames: z.int(), volumeDb: db }))),
	}),
});

export const StyleProfile = z.strictObject({
	id, name: line, version: z.literal(1), family: z.enum(styleFamilies), basedOn: id.optional(), description: line,
	fit: StyleFit, footage: z.array(footage).min(1).max(5), look: z.union([id, LookTokens]),
	pacing: z.strictObject({
		visualsPerMin: z.record(StyleSection, band), minGapSec: seconds, maxHoldSec: seconds, leadSec: seconds,
		deadAir: z.strictObject({ trim: z.boolean(), maxPauseSec: seconds }),
	}),
	devices,
	camera: z.strictObject({
		zoom: z.strictObject({ inFrames: enterFrames, outFrames: frames, scale: scaleRange, holdSec: ordered(seconds), tiltDeg, motionBlur: z.boolean() }),
		punchIn: z.strictObject({ scale, frames }), shake: z.strictObject({ allowed: z.boolean(), intensity: unit }),
	}),
	text: z.strictObject({
		captions: z.strictObject({ mode: captionMode, case: textCase, maxWords, position: captionPosition, highlight: z.boolean() }),
		titles: z.strictObject({ component: id, case: textCase, enter: id, maxPerMin: frequency }),
		labels: z.strictObject({ component: id, outline: z.boolean() }),
	}),
	transitions: z.strictObject({ withinSection: transition, betweenSections: transition, accentPerMin: frequency }),
	sound: z.strictObject({
		sfx: z.strictObject({ density: unit, onZoom: id.optional(), onTitle: id.optional(), onCut: id.optional(), levelDb: db }),
		music: z.strictObject({ mood: id, energy: unit, duckDb: db, presence: musicPresence }), loudnessLufs: db,
	}),
	color: z.strictObject({ mood: id, vignette: unit, grain: unit }),
	copy: z.strictObject({ tone: mood, humor: unit, memes: z.boolean(), case: textCase }),
	rules: z.array(line).max(8), baseline: baseline.optional(),
});
export type StyleProfile = z.infer<typeof StyleProfile>;

// Knobs can be produced by a model from this small enum; inputs are clamped by composition.
export const styleKnobs = {
	'pacing.minGapSec': seconds, 'pacing.maxHoldSec': seconds, 'pacing.leadSec': seconds,
	'pacing.deadAir.trim': z.boolean(), 'pacing.deadAir.maxPauseSec': seconds,
	'camera.zoom.inFrames': enterFrames, 'camera.zoom.outFrames': frames, 'camera.zoom.tiltDeg': tiltDeg,
	'camera.zoom.motionBlur': z.boolean(), 'camera.punchIn.scale': scale, 'camera.punchIn.frames': frames,
	'camera.shake.allowed': z.boolean(), 'camera.shake.intensity': unit,
	'text.captions.maxWords': maxWords, 'text.captions.mode': captionMode, 'text.titles.maxPerMin': frequency,
	'transitions.accentPerMin': frequency, 'sound.sfx.density': unit, 'sound.sfx.levelDb': db,
	'sound.music.energy': unit, 'sound.music.duckDb': db, 'sound.music.presence': musicPresence,
	'color.vignette': unit, 'color.grain': unit, 'copy.humor': unit, 'copy.memes': z.boolean(),
};
export const knobPaths = Object.keys(styleKnobs) as (keyof typeof styleKnobs)[];

const devicePatchPaths = Object.fromEntries(deviceIds.flatMap((key) => [
	[`devices.${key}.weight`, unit], [`devices.${key}.maxPerMin`, frequency], [`devices.${key}.minGapSec`, deviceGap],
]));
export const traitPaths = {
	...devicePatchPaths, ...styleKnobs,
	'pacing.visualsPerMin.intro': band, 'pacing.visualsPerMin.body': band, 'pacing.visualsPerMin.demo': band, 'pacing.visualsPerMin.outro': band,
	'camera.zoom.scale': scaleRange, 'camera.zoom.holdSec': ordered(seconds),
	'text.captions.case': textCase, 'text.captions.position': captionPosition, 'text.captions.highlight': z.boolean(),
	'text.titles.component': id, 'text.titles.case': textCase, 'text.titles.enter': id,
	'transitions.withinSection': transition, 'transitions.betweenSections': transition,
	'sound.sfx.onZoom': id, 'sound.sfx.onTitle': id, 'sound.sfx.onCut': id, 'sound.music.mood': id,
	'color.mood': id, 'copy.case': textCase, 'copy.tone': mood,
};

export const StyleTrait = z.strictObject({
	id, name: line, version: z.literal(1).optional(), group: id, description: line, fit: StyleFit.partial(),
	conflicts: z.array(id), sectionSafe: z.boolean(), patch: z.strictObject(traitPaths).partial(),
});
export type StyleTrait = z.infer<typeof StyleTrait>;

export const StyleInputs = z.strictObject({
	preset: id, mix: z.strictObject({ preset: id, weight: z.number().min(0.1).max(0.4) }).optional(),
	traits: z.array(id).max(4).default([]),
	knobs: z.array(z.strictObject({ path: z.enum(knobPaths), value: z.union([z.number(), z.boolean(), id]) })).max(10).default([]),
	sectionTraits: z.partialRecord(StyleSection, z.array(id).max(4)).optional(),
});
export type StyleInputs = z.infer<typeof StyleInputs>;

export const StyleBrief = z.strictObject({
	platform: line.optional(), aspect: line.optional(), audience: line.optional(), topic: line.optional(),
	moods: words.optional(), energy: unit.optional(), humor: unit.optional(), mustHave: words.optional(), mustAvoid: words.optional(),
	references: words.optional(), namedStyle: line.optional(), durationSec: z.number().min(0).max(86400).optional(),
	speechRate: z.number().min(0).max(1000).optional(), topicKeywords: words.optional(), footage: footage.optional(),
});
export type StyleBrief = z.infer<typeof StyleBrief>;

export const StylePlan = z.strictObject({
	sections: z.array(z.strictObject({
		kind: StyleSection, startSec: z.number().nonnegative(), endSec: z.number().positive(),
		visualsPerMin: band, devices: z.array(DeviceId), traits: z.array(id).max(4).optional(), summary: line.optional(),
	}).refine(({ startSec, endSec }) => endSec > startSec, { path: ['endSec'], message: 'Section must end after it starts' })),
	music: line, captions: captionMode, transitions: transition, summary: z.array(line).max(8),
});
export type StylePlan = z.infer<typeof StylePlan>;

export const StoredStyle = z.strictObject({
	inputs: StyleInputs, profile: StyleProfile, brief: StyleBrief.optional(), plan: StylePlan.optional(), reasons: words,
});
export type StoredStyle = z.infer<typeof StoredStyle>;
