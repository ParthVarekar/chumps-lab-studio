import { z } from 'zod';
import type { Project } from '@cls/engine/src/seq/schema';
import { DEVICES } from '../shared/devices';
import type { Intent, IntentName } from '../shared/intents';
import { composeStyle, DeviceId, projectStyleProfile, STYLE_CATALOGUE, StylePlan, StyleSection, type StyleProfile, type StoredStyle } from '../shared/style';
import { COMBOS } from '../src/pro/combos';

export const primaryDevices: Partial<Record<IntentName, DeviceId>> = {
	zoom_on: 'zoom_hold', highlight: 'highlight', spotlight: 'spotlight', label: 'ui_label', blur: 'blur_region',
	title: 'title', lower_third: 'lower_third', element: 'generated_element',
};
export const autoRecipes = COMBOS.filter((recipe) => recipe.steps.some((part) => part.kind === 'component' && 'text' in part.props));
const autoIntents = new Set<IntentName>(['zoom_on', 'highlight', 'spotlight', 'label', 'title', 'lower_third']);
const autoRecipeIds = new Set(autoRecipes.map(({ id }) => id));
const candidates = Object.values(DEVICES).filter(({ status, intents, combos }) => status === 'ready' &&
	(intents?.some((name) => autoIntents.has(name)) || combos?.some((id) => autoRecipeIds.has(id))));
const enabled = (profile: StyleProfile, id: DeviceId) => !!profile.devices[id]?.weight && profile.devices[id]?.maxPerMin !== 0 &&
	(id !== 'meme' || profile.copy.memes);
export const styleBindings = Object.fromEntries(candidates.map(({ id, intents, combos }) => [id, {
	intents: (intents ?? []).filter((name) => autoIntents.has(name)), recipes: (combos ?? []).filter((recipe) => autoRecipeIds.has(recipe)),
}]));

export function deviceForIntent(edit: Intent, allowed?: readonly DeviceId[], profile?: StyleProfile): DeviceId | undefined {
	if (edit.intent !== 'combo') return primaryDevices[edit.intent];
	return Object.values(DEVICES)
		.filter(({ id, combos }) => (!allowed || allowed.includes(id)) && combos?.includes(edit.recipe))
		.sort((a, b) => (profile?.devices[b.id]?.weight ?? 0) - (profile?.devices[a.id]?.weight ?? 0))[0]?.id;
}

export function styleSectionAt(plan: StylePlan | undefined, at: number) {
	return plan?.sections.find(({ startSec, endSec }) => at >= startSec && at < endSec);
}

export function styleForSection(project: Project, section?: StylePlan['sections'][number]): StyleProfile {
	if (!section || !project.style) return projectStyleProfile(project);
	const original = project.style.inputs.sectionTraits?.[section.kind] ?? [];
	const selected = [...new Set([...original, ...(section.traits ?? [])])];
	if (!selected.length) return project.style.profile;
	return composeStyle({ ...project.style.inputs, sectionTraits: { [section.kind]: selected } }, STYLE_CATALOGUE, section.kind);
}

export function planProject(project: Project, plan: StylePlan): Project {
	const style: StoredStyle = project.style ?? {
		inputs: { preset: 'chumps-lab', traits: [], knobs: [] }, profile: projectStyleProfile(project), reasons: [],
	};
	return { ...project, style: { ...style, plan } };
}

const BeatFact = z.strictObject({ at: z.number().nonnegative(), topic: z.string().max(240), pacing: z.enum(['dense', 'standard', 'screen-carries']) });
export const StyleDraftRequest = z.strictObject({ beats: z.array(BeatFact).min(1).max(240), duration: z.number().positive() });
type StyleDraftRequest = z.infer<typeof StyleDraftRequest>;

function sectionsOf({ beats, duration }: StyleDraftRequest) {
	const points = [...new Set(beats.map(({ at }) => at).filter((at) => at > 0 && at < duration))].sort((a, b) => a - b);
	const kinds: StyleSection[] = points.length >= 3 ? ['intro', 'body', 'demo', 'outro'] : points.length === 2
		? ['intro', 'body', 'outro'] : points.length === 1 ? ['intro', 'body'] : ['body'];
	const cuts = [0];
	for (const [index, fraction] of [0.16, 0.55, 0.82].slice(0, kinds.length - 1).entries()) {
		const available = points.filter((point) => point > cuts.at(-1)!);
		const remaining = kinds.length - 2 - index;
		const eligible = available.slice(0, available.length - remaining);
		cuts.push(eligible.reduce((best, point) => Math.abs(point - duration * fraction) < Math.abs(best - duration * fraction) ? point : best));
	}
	return kinds.map((kind, index) => ({
		kind, startSec: cuts[index], endSec: cuts[index + 1] ?? duration,
		topics: beats.filter(({ at }) => at >= cuts[index] && at < (cuts[index + 1] ?? duration)).slice(0, 6).map(({ topic, pacing }) => `${topic} (${pacing})`),
	}));
}

const BANDS = ['sparse', 'regular', 'busy'] as const;
const SectionPick = z.strictObject({ band: z.enum(BANDS), devices: z.array(DeviceId).max(4), trait: z.string().optional() });
export const StylePicks = z.strictObject({
	sections: z.partialRecord(StyleSection, SectionPick),
	music: z.enum(['none', 'sections', 'bed']), captions: z.enum(['none', 'pop', 'line', 'karaoke']),
});
type StylePicks = z.infer<typeof StylePicks>;

export function stylePlanDraft(project: Project, input: StyleDraftRequest) {
	const base = projectStyleProfile(project);
	return {
		name: base.name, tone: base.copy.tone, rules: base.rules, bands: BANDS,
		music: [...new Set([base.sound.music.presence, 'none'] as const)],
		captions: [...new Set([base.text.captions.mode, 'none'] as const)],
		sections: sectionsOf(input).map((section) => {
			const placeholder = { ...section, visualsPerMin: base.pacing.visualsPerMin[section.kind], devices: [] };
			const profile = styleForSection(project, placeholder);
			const eligible = candidates.filter(({ id }) => enabled(profile, id));
			const devices = eligible.sort((a, b) => profile.devices[b.id]!.weight - profile.devices[a.id]!.weight).slice(0, 10)
				.map(({ id, description }) => ({ id, description, ...profile.devices[id] }));
			const traits: { id: string; description: string }[] = [];
			if (project.style) {
				for (const trait of Object.values(STYLE_CATALOGUE.traits)) {
					if (!trait?.sectionSafe || traits.length === 6) continue;
					try {
						styleForSection(project, { ...placeholder, traits: [trait.id] });
						traits.push({ id: trait.id, description: trait.description });
					} catch { /* Existing global or section choices can rule out a trait. */ }
				}
			}
			return { ...section, range: profile.pacing.visualsPerMin[section.kind], devices, traits };
		}),
	};
}

export function resolveStylePlan(project: Project, input: StyleDraftRequest, picks?: StylePicks): StylePlan {
	const base = projectStyleProfile(project);
	const draft = stylePlanDraft(project, input);
	const sections = draft.sections.map(({ kind, startSec, endSec, devices, traits }) => {
		const pick = picks?.sections[kind];
		const trait = traits.find(({ id }) => id === pick?.trait);
		const info = { kind, startSec, endSec, ...(trait ? { traits: [trait.id] } : {}) };
		const profile = styleForSection(project, { ...info, devices: [], visualsPerMin: base.pacing.visualsPerMin[kind] });
		const [low, high] = profile.pacing.visualsPerMin[kind];
		const mid = (low + high) / 2;
		const visualsPerMin = pick?.band === 'sparse' ? [low, mid] : pick?.band === 'busy' ? [mid, high] : [low, high];
		const possible = devices.filter(({ id }) => enabled(profile, id));
		const ids = pick?.devices.filter((id) => possible.some((device) => device.id === id)) ?? [];
		return { ...info, visualsPerMin, devices: [...new Set(ids.length ? ids : possible.slice(0, 4).map(({ id }) => id))] };
	});
	const captionMode = picks && draft.captions.includes(picks.captions) ? picks.captions : base.text.captions.mode;
	const presence = picks && draft.music.includes(picks.music) ? picks.music : base.sound.music.presence;
	const pacing = sections.map(({ kind, visualsPerMin: [lo, hi] }) => `${kind} ${lo}–${hi}/min`).join(', ');
	return StylePlan.parse({
		sections, music: presence, captions: captionMode, transitions: base.transitions.betweenSections,
		summary: [
			`${base.name} · ${base.copy.tone} tone`, `Pacing: ${pacing}`,
			`Camera: ${base.camera.zoom.inFrames} frame push; ${base.sound.sfx.onZoom && base.sound.sfx.onZoom !== 'none' ? base.sound.sfx.onZoom.replaceAll('_', ' ') : 'no zoom sound'}`,
			`Captions ${captionMode}; music ${presence}; section transitions ${base.transitions.betweenSections.replaceAll('_', ' ')}`,
		],
	});
}

export function verifyStylePlan(project: Project, plan: StylePlan, duration: number) {
	const base = projectStyleProfile(project);
	if (!plan.sections.length || plan.sections.length > 4 || new Set(plan.sections.map(({ kind }) => kind)).size !== plan.sections.length ||
		Math.abs(plan.sections.at(-1)!.endSec - duration) > 0.001) throw new Error('The style plan must cover the active sequence.');
	if ((plan.captions !== 'none' && plan.captions !== base.text.captions.mode) ||
		(plan.music !== 'none' && plan.music !== base.sound.music.presence) || plan.transitions !== base.transitions.betweenSections) {
		throw new Error('The style plan choices exceed the project profile.');
	}
	let last = 0;
	for (const section of plan.sections) {
		const profile = styleForSection(project, section);
		const [low, high] = profile.pacing.visualsPerMin[section.kind];
		if (Math.abs(section.startSec - last) > 0.001 || section.visualsPerMin[0] < low || section.visualsPerMin[1] > high ||
			section.devices.some((id) => !candidates.some((item) => item.id === id) || !enabled(profile, id))) {
			throw new Error(`Invalid pacing or devices in the ${section.kind} style section.`);
		}
		last = section.endSec;
	}
}

export function assertStyleSpacing(profile: StyleProfile, section: StylePlan['sections'][number], device: DeviceId, at: number,
	placed: readonly { device?: DeviceId; at: number; anchor?: number }[]) {
	const policy = profile.devices[device];
	if (!policy || !enabled(profile, device) || !section.devices.includes(device)) throw new Error(`The ${section.kind} style excludes ${device}.`);
	const budget = Math.ceil(section.visualsPerMin[1] * (section.endSec - section.startSec) / 60);
	const before = placed.filter((event) => (event.anchor ?? event.at) >= section.startSec && (event.anchor ?? event.at) < section.endSec);
	if (before.length >= budget) throw new Error(`The ${section.kind} style has reached its pacing cap.`);
	if (placed.some((event) => Math.abs(event.at - at) < profile.pacing.minGapSec)) throw new Error('This visual is too close to another style placement.');
	const same = placed.filter((event) => event.device === device);
	if (same.some((event) => Math.abs(event.at - at) < (policy.minGapSec ?? 0))) throw new Error(`The ${device} recipe needs more space between placements.`);
	if (policy.maxPerMin !== undefined && same.filter((event) => Math.abs(event.at - at) < 60).length >= Math.ceil(policy.maxPerMin)) {
		throw new Error(`The ${device} recipe has reached its per-minute cap.`);
	}
}
