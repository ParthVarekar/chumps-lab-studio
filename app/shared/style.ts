import { z } from 'zod';
import {
	StoredStyle, StyleInputs, StyleProfile, StyleTrait, styleKnobs, type StyleSection,
} from '@cls/engine/src/look/style-schema';
import { PRESET_DATA, TRAIT_DATA } from './styles/index.gen';

export {
	DeviceId, deviceIds, deviceRecipes, knobPaths, LookTokens, StoredStyle, StyleBrief, StyleFit, StyleInputs,
	StylePlan, StyleProfile, StyleSection, StyleTrait, styleFamilies, styleKnobs, styleSections, traitPaths,
} from '@cls/engine/src/look/style-schema';

export interface StyleCatalogue {
	presets: Readonly<Partial<Record<string, StyleProfile>>>;
	traits: Readonly<Partial<Record<string, StyleTrait>>>;
}

export const STYLE_CATALOGUE: StyleCatalogue = {
	presets: Object.fromEntries(Object.entries(PRESET_DATA).map(([id, data]) => [id, StyleProfile.parse(data)])),
	traits: Object.fromEntries(Object.entries(TRAIT_DATA).map(([id, data]) => [id, StyleTrait.parse(data)])),
};
/** The families of the catalogue, as a person reads them. The two styles of the house stand first, whatever their family. */
export const FAMILY_NAMES: Record<StyleProfile['family'], string> = {
	tech: 'Tech', tutorial: 'Tutorials and courses', calm: 'Calm and explaining', doc: 'Documentary and story', comedy: 'Comedy',
	gaming: 'Gaming', short: 'Vertical shorts', pro: 'Work and products', review: 'Reviews and rankings', aesthetic: 'Strong looks',
};
export const HOUSE_STYLES = ['launch-film', 'chumps-lab'] as const;
/** What a style is, in a sentence for people. The Chumps Lab profile describes itself in the terms it was measured in. */
export const aboutStyle = (p: StyleProfile) => ((p.basedOn ?? p.id) === 'chumps-lab' ? 'How this channel has always cut screen recordings: quick zooms into the code, tilted labels, a picture on the word, and a meme now and then.' : p.description);
export const stylesByFamily = (): { name: string; family: StyleProfile['family'] | 'house'; styles: StyleProfile[] }[] => {
	const all = Object.values(STYLE_CATALOGUE.presets).filter((p) => !!p), house = (id: string) => (HOUSE_STYLES as readonly string[]).includes(id);
	return [
		{ name: 'Start here', family: 'house' as const, styles: HOUSE_STYLES.flatMap((id) => STYLE_CATALOGUE.presets[id] ?? []) },
		...Object.entries(FAMILY_NAMES).map(([family, name]) => ({ name, family: family as StyleProfile['family'], styles: all.filter((p) => p.family === family && !house(p.id)) })),
	].filter((f) => f.styles.length);
};

export const DEFAULT_STYLE_ID = 'chumps-lab';
export const DEFAULT_STYLE = StyleProfile.parse(STYLE_CATALOGUE.presets[DEFAULT_STYLE_ID]);
/** The style of a project. One that has not chosen a style yet follows its look: new projects start in the launch film's. */
export const projectStyleProfile = (project: { style?: StoredStyle; activeSequence?: string; sequences?: { id: string; look: string }[] }): StyleProfile => {
	if (project.style) return project.style.profile;
	const look = project.sequences?.find((s) => s.id === project.activeSequence)?.look;
	return (look === 'launch' ? STYLE_CATALOGUE.presets['launch-film'] : undefined) ?? DEFAULT_STYLE;
};
export const StyleChange = StoredStyle.omit({ profile: true }).extend({ reasons: StoredStyle.shape.reasons.optional() });

/** Is this part of a style something the creator asked for, by a trait or a knob, and not just what its preset has? */
export const askedFor = <T>(style: StyleProfile, part: (p: StyleProfile) => T): boolean => { const own = STYLE_CATALOGUE.presets[style.basedOn ?? style.id]; return !!own && JSON.stringify(part(own)) !== JSON.stringify(part(style)); };

function blend(value: unknown, other: unknown, weight: number, path = ''): unknown {
	if (typeof value === 'number' && typeof other === 'number') {
		const mixed = value + (other - value) * weight;
		return /(?:[Ff]rames|maxWords)$/.test(path) ? Math.round(mixed) : mixed;
	}
	if (Array.isArray(value) && Array.isArray(other) && value.length === 2 && other.length === 2 &&
		[...value, ...other].every((entry) => typeof entry === 'number')) {
		return value.map((entry, index) => blend(entry, other[index], weight, path));
	}
	if (value && other && typeof value === 'object' && typeof other === 'object' && !Array.isArray(value) && !Array.isArray(other)) {
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key === 'baseline' ? entry : blend(entry, own(other, key), weight, key)]));
	}
	return value;
}

function own<T extends object, K extends keyof T>(source: T, key: K): T[K] | undefined;
function own(source: object, key: string): unknown;
function own(source: object, key: string): unknown {
	return Object.hasOwn(source, key) ? (source as Record<string, unknown>)[key] : undefined;
}

function applyPath(profile: StyleProfile, path: string, value: unknown) {
	const [first, ...rest] = path.split('.');
	// Every path reaching here comes from a schema whitelist. A new device starts off.
	if (first === 'devices') {
		const devices = profile.devices as Record<string, { weight: number }>;
		devices[rest[0]] ??= { weight: 0 };
	}
	const parts = [first, ...rest];
	const leaf = parts.pop()!;
	const parent = parts.reduce((target, key) => target[key] as Record<string, unknown>, profile as unknown as Record<string, unknown>);
	parent[leaf] = value;
}

function getTraits(ids: readonly string[], catalogue: StyleCatalogue, active: readonly StyleTrait[] = []): StyleTrait[] {
	const selected: StyleTrait[] = [];
	for (const id of ids) {
		const trait = own(catalogue.traits, id);
		if (!trait) throw new Error(`Unknown style trait: ${id}`);
		const conflict = [...active, ...selected].find((prior) => prior.id === id || trait.conflicts.includes(prior.id) || prior.conflicts.includes(id));
		if (conflict) throw new Error(`Conflicting style traits: ${conflict.id} and ${id}`);
		selected.push(trait);
	}
	return selected;
}

function isSectionSafe(trait: StyleTrait): boolean {
	return trait.sectionSafe && !Object.keys(trait.patch).some((key) => key.startsWith('text.') || key.startsWith('color.'));
}

export function composeStyle(input: z.input<typeof StyleInputs>, catalogue = STYLE_CATALOGUE, section?: StyleSection): StyleProfile {
	const inputs = StyleInputs.parse(input);
	const base = own(catalogue.presets, inputs.preset);
	if (!base) throw new Error(`Unknown style preset: ${inputs.preset}`);
	let profile = StyleProfile.parse(base);
	if (inputs.mix) {
		const other = own(catalogue.presets, inputs.mix.preset);
		if (!other) throw new Error(`Unknown style preset: ${inputs.mix.preset}`);
		if (base.id === other.id) throw new Error('Choose two different style presets for a mix');
		const commonFootage = base.footage.filter((type) => other.footage.includes(type));
		if (!commonFootage.length) throw new Error('Both presets in a mix must support the same footage type');
		profile = StyleProfile.parse(blend(profile, other, inputs.mix.weight));
		profile.footage = commonFootage;
	}
	profile.basedOn = base.id;
	const traits = getTraits(inputs.traits, catalogue);
	const bySection = new Map<StyleSection, StyleTrait[]>();
	for (const [name, ids] of Object.entries(inputs.sectionTraits ?? {})) {
		const local = getTraits(ids, catalogue, traits);
		const unsafe = local.find((trait) => !isSectionSafe(trait));
		if (unsafe) throw new Error(`Style trait cannot change within a section: ${unsafe.id}`);
		bySection.set(name as StyleSection, local);
	}
	for (const trait of [...traits, ...(section ? bySection.get(section) ?? [] : [])]) {
		const { patch } = StyleTrait.parse(trait);
		for (const [path, value] of Object.entries(patch)) applyPath(profile, path, value);
	}
	for (const { path, value } of inputs.knobs) {
		const schema = styleKnobs[path];
		let next = value;
		if (schema instanceof z.ZodNumber && typeof next === 'number') {
			next = Math.min(schema.maxValue ?? Infinity, Math.max(schema.minValue ?? -Infinity, next));
			if (schema.isInt) next = Math.round(next);
		}
		applyPath(profile, path, schema.parse(next));
	}
	return StyleProfile.parse(profile);
}
