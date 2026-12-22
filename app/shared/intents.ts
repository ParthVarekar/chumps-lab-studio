import { z } from 'zod';
import { TRANSITIONS } from '@cls/engine/src/seq/defs';

export const intentDescriptions = {
	zoom_on: 'Hold a camera zoom on a target.',
	highlight: 'Mark a target with a box, circle, or underline.',
	spotlight: 'Dim the picture around a target.',
	label: 'Place text beside a visible target.',
	blur: 'Blur a region, or add subtle blur to a footage clip.',
	title: 'Place a title on the screen.',
	lower_third: 'Introduce a name with an optional subtitle.',
	cut: 'Split footage and its linked clips without removing anything.',
	remove: 'Remove a time range, closing it when ripple is enabled.',
	delete_clip: 'Delete one existing timeline clip by ID. Lift unless the request explicitly says to ripple.',
	set_text: 'Change the text of an existing title, label or text graphic in place.',
	move_clip: 'Move an existing clip to a sequence time or another track without overwriting clips.',
	reposition: 'Change the on-screen box of an existing graphic. Positions and sizes are frame percentages.',
	remove_silences: 'Ripple out long pauses between transcript words.',
	speed: 'Set the playback speed of a clip, or of a time range inside it (the rest of the sequence moves up).',
	transition: 'Add a transition at a cut or a clip edge.',
	captions: 'Create timed captions from the transcript.',
	duck_music: 'Lower music during speech on a dialogue track.',
	combo: 'Place a named Quick Effect combo recipe.',
	element: 'Design and place an animated element.',
	marker: 'Add a sequence marker.',
	mute: 'Mute or unmute an audio track.',
	volume: 'Adjust the volume of an audio track in dB.',
} satisfies Record<string, string>;
export type IntentName = keyof typeof intentDescriptions;
export const intentNames = Object.keys(intentDescriptions) as IntentName[];
export const intentName = z.enum(intentNames);

export const positionIds = ['playhead', 'start', 'end', 'in', 'out'] as const;
const id = z.string().min(1).max(128);
const seconds = z.number().min(0).max(86400);
const duration = z.number().min(0.1).max(60);
const shortText = z.string().trim().min(1).max(160);
const region = z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), w: z.number().positive().max(100), h: z.number().positive().max(100) });
export type IntentRegion = z.infer<typeof region>;
const transitionTypes = z.enum(TRANSITIONS.map((entry) => entry.type));
const pick = (ids: readonly string[]) => z.enum(ids.length ? [...ids] : ['unavailable']);

export interface IntentChoices {
	words: readonly string[];
	targets: readonly string[];
	clips: readonly string[];
	tracks: readonly string[];
	audio: readonly string[];
	cuts: readonly string[];
	recipes: readonly string[];
	wholeClipBlur?: boolean;
	focusAtPlayhead?: boolean;
	cutAt?: number;
	cutTrack?: string;
	markerAt?: number;
	focusAt?: number;
	clipRipple?: boolean;
}

function options(choices?: IntentChoices) {
	const time = z.union([seconds, choices ? pick([...positionIds, ...choices.words]) : id]);
	const target = choices ? pick(choices.targets) : z.union([id, region]);
	const clip = choices ? pick(choices.clips) : id;
	const track = choices ? pick(choices.tracks) : id;
	const audio = choices ? pick(choices.audio) : id;
	const edge = choices ? pick([...choices.clips, ...choices.cuts]) : id;
	const timed = { at: time.optional(), duration: duration.optional() };
	const range = { from: time.optional(), until: time.optional() };
	const focus = { target, from: (choices?.focusAt !== undefined ? z.literal(choices.focusAt) : choices?.focusAtPlayhead ? z.literal('playhead') : time).optional(), until: range.until, duration: duration.optional() };
	return {
		zoom_on: z.strictObject({ intent: z.literal('zoom_on'), ...focus }),
		highlight: z.strictObject({ intent: z.literal('highlight'), ...focus, style: z.enum(['box', 'circle', 'underline']).optional() }),
		spotlight: z.strictObject({ intent: z.literal('spotlight'), ...focus }),
		label: z.strictObject({ intent: z.literal('label'), ...focus, text: shortText.optional() }),
		blur: z.strictObject({ intent: z.literal('blur'), ...focus }),
		title: z.strictObject({ intent: z.literal('title'), ...timed, text: shortText }),
		lower_third: z.strictObject({ intent: z.literal('lower_third'), ...timed, title: shortText, subtitle: shortText.optional() }),
		cut: z.strictObject({
			intent: z.literal('cut'),
			at: choices?.cutAt === undefined ? time.optional() : z.literal(choices.cutAt),
			track: choices?.cutTrack ? z.literal(choices.cutTrack) : track.optional(),
			clip: clip.optional(),
		}),
		remove: z.strictObject({ intent: z.literal('remove'), from: time, to: time, ripple: z.boolean().optional() }),
		delete_clip: z.strictObject({ intent: z.literal('delete_clip'), clip_id: clip, ripple: (choices?.clipRipple === false ? z.literal(false) : z.boolean()).optional() }),
		set_text: z.strictObject({ intent: z.literal('set_text'), clip_id: clip, text: shortText, field: z.enum(['text', 'title', 'label', 'subtitle']).optional(), layer_id: id.optional() }),
		move_clip: z.strictObject({ intent: z.literal('move_clip'), clip_id: clip, at: time.optional(), track: track.optional() }),
		reposition: z.strictObject({ intent: z.literal('reposition'), clip_id: clip, box: region.partial() }),
		remove_silences: z.strictObject({ intent: z.literal('remove_silences'), ...range, min_gap: z.number().min(0.2).max(60).optional() }),
		speed: z.strictObject({ intent: z.literal('speed'), clip_id: clip, factor: z.number().min(0.05).max(16), ...range }),
		transition: z.strictObject({ intent: z.literal('transition'), target: edge, type: transitionTypes, side: z.enum(['in', 'out']).optional(), duration: duration.optional() }),
		captions: z.strictObject({ intent: z.literal('captions'), ...range, style: z.enum(['default', 'large', 'high_contrast']).optional() }),
		duck_music: z.strictObject({ intent: z.literal('duck_music'), under: audio, music: audio.optional() }),
		combo: z.strictObject({ intent: z.literal('combo'), recipe: choices ? pick(choices.recipes) : id, at: time.optional(), target: target.optional(), text: shortText.optional() }),
		element: z.strictObject({ intent: z.literal('element'), ...timed, brief: z.string().trim().min(1).max(800) }),
		marker: z.strictObject({ intent: z.literal('marker'), at: choices?.markerAt === undefined ? time.optional() : z.literal(choices.markerAt), name: shortText }),
		mute: z.strictObject({ intent: z.literal('mute'), track: audio, muted: z.boolean().optional() }),
		volume: z.strictObject({ intent: z.literal('volume'), track: audio, db: z.number().min(-96).max(24), absolute: z.boolean().optional() }),
	};
}

export const intentSchemas = options();
export const Intent = z.union(Object.values(intentSchemas));
export type Intent = z.infer<typeof Intent>;
export const IntentPlan = z.strictObject({ steps: z.array(Intent).min(1).max(12) });
export type IntentPlan = z.infer<typeof IntentPlan>;

export function modelIntentPlan(choices: IntentChoices, names: readonly IntentName[], maximum: number) {
	const schemas = options(choices);
	const wholeClipBlur = z.strictObject({ intent: z.literal('blur'), target: pick(choices.clips) });
	const steps = names.map((name) => name === 'blur' && choices.wholeClipBlur ? wholeClipBlur : schemas[name]);
	return z.strictObject({ steps: z.array(z.union(steps)).min(1).max(maximum) });
}
