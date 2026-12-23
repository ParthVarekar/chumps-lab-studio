import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { Intent } from '../shared/intents';
import { applySeqOps, seqDuration } from '../shared/seqops';
import { projectStyleProfile, StyleChange, type DeviceId } from '../shared/style';
import { userEditedClips } from './auto-edit';
import { loadContext } from './context';
import { previewIntentStep } from './intent-compiler';
import { assertStyleSpacing, styleForSection, styleSectionAt } from './style-plan';

export const RestyleOptions = z.strictObject({ style: z.union([StyleChange, z.null()]), replan: z.boolean().default(false) });
type RestyleOptions = z.infer<typeof RestyleOptions>;
const clipEntries = (project: Project) => allTracks(activeSequence(project)).flatMap((track) => track.clips.map((clip) => ({ track, clip })));

function withoutClips(project: Project, ids: ReadonlySet<string>) {
	const draft = structuredClone(project);
	for (const track of allTracks(activeSequence(draft))) track.clips = track.clips.filter(({ id }) => !ids.has(id));
	return draft;
}

export async function restyleProject(dir: string, original: Project, options: RestyleOptions) {
	const result = applySeqOps(original, [{ op: 'set_style', style: options.style }]);
	if (!result.notes[0].ok) throw new Error(result.notes[0].message);
	let project = result.project;
	const edited = userEditedClips(dir, original, true);
	const all = clipEntries(original);
	const frozen = ({ track, clip }: typeof all[number]) => track.locked || clip.meta.locked || clip.meta.origin === 'user' || edited.has(clip.id);
	const protectedGroups = new Set(all.filter(frozen).flatMap(({ clip }) => clip.groupId ? [clip.groupId] : []));
	const groups = new Map<string, (typeof all[number])[]>();
	for (const entry of all) {
		const group = entry.clip.meta.intentGroup;
		if (group) groups.set(group, [...(groups.get(group) ?? []), entry]);
	}
	const changed = new Set<string>();
	const redrawn: string[] = [], removed: string[] = [];
	const skipped: { group: string; reason: string }[] = [];
	const events: { at: number; anchor: number; device?: DeviceId }[] = [];
	const context = loadContext(dir);
	const plan = project.style?.plan ?? original.style?.plan;
	const start = (clips: typeof all) => Math.min(...clips.map(({ clip }) => clip.meta.intentAt ?? clip.start));
	for (const [group, clips] of [...groups].sort((a, b) => start(a[1]) - start(b[1]))) {
		if (clips.some((entry) => frozen(entry) || (entry.clip.groupId && protectedGroups.has(entry.clip.groupId)))) {
			skipped.push({ group, reason: 'The group contains a locked or user-edited clip.' });
			continue;
		}
		const { device, intent, origin } = clips[0].clip.meta;
		const saved = Intent.safeParse(intent);
		if (!device || !saved.success || clips.some(({ clip }) => !isDeepStrictEqual(clip.meta.intent, intent))) {
			skipped.push({ group, reason: 'The group has no complete saved intent.' });
			continue;
		}
		const anchor = start(clips);
		const section = styleSectionAt(plan, anchor);
		const style = styleForSection(project, project.style?.plan ? section : undefined);
		const ids = new Set(clips.map(({ clip }) => clip.id));
		if (saved.data.intent === 'captions') {
			const config = style.text.captions;
			const mode = project.style?.plan?.captions ?? config.mode;
			project = mode === 'none' ? withoutClips(project, ids) : structuredClone(project);
			for (const { clip } of clipEntries(project)) if (ids.has(clip.id) && clip.component) {
				clip.component.look = style.look;
				Object.assign(clip.component.props, { style: mode, breaks: 'sense', position: config.position, uppercase: config.case === 'upper', maxWords: Math.min(10, config.maxWords), color: config.highlight ? 'accent' : 'text' });
			}
			for (const id of ids) changed.add(id);
			(mode === 'none' ? removed : redrawn).push(group);
			continue;
		}
		if (options.replan) {
			try {
				const bounds = section ?? { kind: 'body' as const, startSec: 0, endSec: seqDuration(activeSequence(project)) };
				assertStyleSpacing(style, {
					...bounds, visualsPerMin: style.pacing.visualsPerMin[bounds.kind],
					devices: Object.keys(style.devices) as DeviceId[],
				}, device, anchor, events);
			} catch {
				project = withoutClips(project, ids);
				for (const id of ids) changed.add(id);
				removed.push(group);
				continue;
			}
		}
		try {
			if (saved.data.intent === 'element') {
				// A designed element already contains its spec. Swapping its look requires no model call.
				project = structuredClone(project);
				for (const { clip } of clipEntries(project)) if (ids.has(clip.id) && clip.component) clip.component.look = style.look;
			} else {
				const preview = await previewIntentStep(withoutClips(project, ids), saved.data, { dir, context, time: anchor, style, device, sectionStart: section?.startSec });
				const added = new Set(preview.notes.flatMap((note) => note.op.op === 'add_clip' && note.id ? [note.id] : []));
				if (!added.size) throw new Error('The saved intent did not create a visual.');
				for (const { clip } of clipEntries(preview.project)) if (added.has(clip.id)) {
					Object.assign(clip.meta, { device, intent, origin, intentGroup: group, intentAt: anchor });
				}
				project = preview.project;
			}
			for (const id of ids) changed.add(id);
			events.push({ at: anchor, anchor, device });
			redrawn.push(group);
		} catch (error) {
			skipped.push({ group, reason: error instanceof Error ? error.message : String(error) });
		}
	}
	const unchanged = new Map(clipEntries(project).map(({ track, clip }) => [clip.id, { track: track.id, clip }]));
	for (const { track, clip } of all) {
		if (!changed.has(clip.id) && !isDeepStrictEqual(unchanged.get(clip.id), { track: track.id, clip })) throw new Error(`Restyle would alter protected clip ${clip.id}.`);
	}
	return { project, redrawn, removed, skipped, untagged: all.filter((entry) => !frozen(entry) && !entry.clip.meta.intentGroup).length, style: projectStyleProfile(project).name };
}
