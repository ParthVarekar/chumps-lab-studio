import '../server/offline';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import type { ExportOptions } from '@cls/engine/scripts/lib/pipeline2';
import { loadContext } from '../server/context';
import { makeIntentContext, regions } from '../server/intent-context';
import { exportPreset } from '../shared/export-presets';
import { IntentPlan, intentDescriptions, intentSchemas, type IntentName } from '../shared/intents';
import { SeqOp, seqDuration } from '../shared/seqops';
import { aboutStyle, STYLE_CATALOGUE, stylesByFamily } from '../shared/style';
import { describeStyle, factsOf, inputsNow, refineStyle, styleOps } from '../server/style-director';
import { connectStudio, projectDirectory, setCurrentProject, type Snapshot, type StudioClient } from './client';

const examples = {
	projects: 'cls projects',
	new: 'cls new "Demo" --preset yt1080 --media footage.mp4',
	open: 'cls open "D:/ChumpsLabStudio/projects/Demo"',
	describe: 'cls describe --at 15 --window 8 --track V1',
	transcript: 'cls transcript --from 10 --to 16',
	screen: 'cls screen --at 15',
	frame: 'cls frame --at 15 --out frame.jpg',
	'ops list': 'cls ops list',
	'ops schema': 'cls ops schema razor',
	'ops apply': 'cls ops apply edits.json --dry-run --note "Check the cut"',
	'intents list': 'cls intents list',
	intent: 'cls intent zoom_on --target o27 --from w15 --duration 2 --dry-run',
	'plan apply': 'cls plan apply plan.json --dry-run',
	undo: 'cls undo',
	redo: 'cls redo',
	history: 'cls history --limit 10',
	review: 'cls review --take-back t10.00-12.00,+c35 --keep-audio',
	check: 'cls check --at 15 --at 17',
	export: 'cls export --preset yt1080 --range 14-16 --encoder auto --out demo.mp4',
	ai: 'cls ai "Place a title saying Loops at 15 seconds" --model local',
	'auto-edit': 'cls auto-edit --style launch-film --pace normal --captions line',
	'style list': 'cls style list',
	'style set': 'cls style set doc-documentary --traits humor-no-memes,sound-music-subtle',
	'style describe': 'cls style describe "It is for Shorts, make it fun, no memes" --yes',
	'style refine': 'cls style refine "calmer, fewer zooms" --yes',
	'style restyle': 'cls style restyle',
	reframe: 'cls reframe --shape tall',
	music: 'cls music --energy calm',
	film: 'cls film "A trailer for my note app, for students" --facts facts.txt --name "Notely" --seconds 90',
	guide: 'cls guide --human',
} as const;
type Command = keyof typeof examples;
/** Sizes for a new project. */
const SIZES: Record<string, readonly [number, number]> = { yt1080: [1920, 1080], yt720: [1280, 720], yt2160: [3840, 2160], shorts: [1080, 1920], portrait: [1080, 1350], square: [1080, 1080] };
const globalOptions = ['human', 'help', 'project', 'rev'];
const flags: Record<Command, readonly string[]> = {
	projects: [], new: ['preset', 'media'], open: [], describe: ['at', 'window', 'track'],
	transcript: ['from', 'to'], screen: ['at'], frame: ['at', 'width', 'out'],
	'ops list': [], 'ops schema': [], 'ops apply': ['dry-run', 'note'], 'intents list': [],
	intent: ['dry-run', 'note'], 'plan apply': ['dry-run', 'note', 'at'], undo: [], redo: [],
	history: ['limit'], review: ['take-back', 'lock', 'keep-audio'], check: ['at', 'width', 'out-dir'], export: ['preset', 'range', 'encoder', 'out'],
	ai: ['model', 'yes', 'at'], 'auto-edit': ['style', 'pace', 'captions', 'music', 'model', 'keep-pauses', 'keep-retakes', 'keep-speed', 'dry-run'], 'style list': [], 'style set': ['traits', 'dry-run'], 'style describe': ['model', 'yes'], 'style refine': ['model', 'yes'], 'style restyle': [], reframe: ['shape'], music: ['energy'], film: ['facts', 'name', 'link', 'seconds', 'model', 'plan', 'plan-only'], guide: [],
};
const toggles = new Set(['plan-only', 'keep-pauses', 'keep-retakes', 'keep-speed', 'human', 'help', 'yes', 'dry-run', 'keep-audio', 'muted', 'absolute', 'ripple']);

const guide = [
	'1. Run cls projects, then cls open <dir>. Set --project <dir> on each command when editing more than one project.',
	'2. Use cls describe, cls transcript --from <s> --to <s>, and cls screen --at <s> to find IDs. Use cls frame --at <s> --out <file.jpg> when you need to see the program.',
	'3. Use cls intents list for the schemas. Write a JSON object with an ordered steps array. Each step has an intent name and arguments.',
	'4. Run cls plan apply plan.json --dry-run. Check each note. To apply that preview, run cls plan apply plan.json --rev <rev> using the returned revision.',
	'5. Run cls check --at <s> for checked project state and a rendered frame. Inspect the stills at the changed moments. Use cls undo or another checked plan to repair the edit.',
	'6. Run cls export --preset yt1080 --range <start>-<end> --out result.mp4. Progress goes to stderr. Keep stdout for JSON.',
	'Use cls ai "<request>" --model local to ask the built-in assistant for a preview, and --yes to apply it. You can also supply your own intents or ops without calling a model. Use the CLI for project changes and history.',
].join('\n\n');

class Arguments {
	readonly positionals: string[] = [];
	readonly flags = new Map<string, string[]>();
	constructor(input: string[]) {
		for (let i = 0; i < input.length; i++) {
			const token = input[i];
			if (token === '--') { this.positionals.push(...input.slice(i + 1)); break; }
			if (!token.startsWith('--')) { this.positionals.push(token); continue; }
			const equals = token.indexOf('=');
			const key = token.slice(2, equals < 0 ? undefined : equals);
			let value = equals < 0 ? undefined : token.slice(equals + 1);
			if (value === undefined && toggles.has(key)) {
				const next = input[i + 1];
				value = next === 'true' || next === 'false' ? input[++i] : 'true';
			}
			if (value === undefined && input[i + 1] && !input[i + 1].startsWith('--')) value = input[++i];
			if (value === undefined) throw new Error('Missing value for --' + key + '.');
			this.flags.set(key, [...(this.flags.get(key) ?? []), value]);
		}
	}

	get(key: string) {
		const values = this.flags.get(key);
		if (values && values.length > 1) throw new Error('Use --' + key + ' once.');
		return values?.[0];
	}

	yes(key: string) {
		const value = this.get(key);
		if (value === undefined) return false;
		if (value === 'true' || value === 'false') return value === 'true';
		throw new Error('Use true or false for --' + key + '.');
	}
}

const help = (command?: Command) => command ? {
	command, example: examples[command], options: [...flags[command], ...globalOptions],
	text: examples[command] + '\n\nOptions  ' + [...flags[command], ...globalOptions].map((x) => '--' + x).join('  '),
} : { commands: examples, text: Object.values(examples).join('\n') };

function number(value: string | undefined, label: string, fallback?: number, max = Infinity) {
	if (value === undefined && fallback !== undefined) return fallback;
	const parsed = value?.trim() ? Number(value) : NaN;
	if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) throw new Error('Invalid ' + label + '.');
	return parsed;
}

function integer(value: number, label: string, min: number) {
	if (!Number.isInteger(value) || value < min) throw new Error('Invalid ' + label + '.');
	return value;
}

function readJson(file: string | undefined) {
	if (!file) throw new Error('Provide a JSON file or - for stdin.');
	return JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
}

function previewOptions(args: Arguments) {
	return { dryRun: args.yes('dry-run'), note: args.get('note') };
}

const projectSummary = (project: Project) => {
	const seq = activeSequence(project);
	return { project: project.name, sequence: { id: seq.id, name: seq.name, duration: seqDuration(seq), fps: seq.fps, width: seq.width, height: seq.height } };
};

function describe(project: Project, args: Arguments) {
	const seq = activeSequence(project);
	const at = number(args.get('at'), 'playhead', 0, seqDuration(seq));
	const window = number(args.get('window'), 'window', 10);
	const track = args.get('track');
	const tracks = allTracks(seq).filter((entry) => !track || entry.id === track);
	if (!tracks.length) throw new Error('Unknown track: ' + track);
	return {
		...projectSummary(project), at, window, sequences: project.sequences.map(({ id, name }) => ({ id, name })),
		tracks: tracks.map(({ id, name, kind, locked, hidden, clips }) => ({
			id, name, kind, locked, hidden, count: clips.length,
			clips: clips.filter((clip) => clip.start <= at + window && clip.start + clip.duration >= at - window).slice(0, 80)
				.map(({ id, name, itemId, start, duration, srcIn, linkId }) => ({ id, name, itemId, start, duration, srcIn, linkId })),
		})),
		items: project.items.slice(0, 80).map(({ id, name, kind, duration }) => ({ id, name, kind, duration })),
		markers: seq.markers.filter((marker) => Math.abs(marker.at - at) <= window),
	};
}

function namedIntent(name: string, args: Arguments) {
	const fields = Object.keys(intentSchemas[name as IntentName].shape).filter((key) => key !== 'intent');
	const parsed: Record<string, unknown> = { intent: name };
	for (const field of fields) {
		const option = field.replaceAll('_', '-');
		const raw = args.get(option);
		if (raw === undefined) continue;
		if (['ripple', 'muted', 'absolute'].includes(field)) parsed[field] = args.yes(option);
		else if (['at', 'from', 'to', 'until', 'duration', 'factor', 'min_gap', 'db'].includes(field) && raw.trim() && Number.isFinite(Number(raw))) parsed[field] = Number(raw);
		else if (field === 'target' && raw.startsWith('{')) parsed[field] = JSON.parse(raw);
		else parsed[field] = raw;
	}
	return IntentPlan.parse({ steps: [parsed] });
}

async function frameFile(client: StudioClient, dir: string, snapshot: Snapshot, time: number, width: number, output: string) {
	const data = await client.frame(dir, snapshot, time, width);
	if (!data.startsWith('data:image/jpeg;base64,')) throw new Error('Studio did not return a JPEG frame.');
	const absolute = path.resolve(output);
	mkdirSync(path.dirname(absolute), { recursive: true });
	writeFileSync(absolute, Buffer.from(data.split(',')[1], 'base64'));
	return { time, output: absolute };
}

async function check(client: StudioClient, dir: string, snapshot: Snapshot, args: Arguments) {
	const seq = activeSequence(snapshot.project);
	const duration = seqDuration(seq);
	const issues: { kind: string; level?: 'info'; id?: string; relatedId?: string; owner?: string; at?: number; end?: number; message?: string }[] = [];
	for (const item of snapshot.project.items) {
		if (!item.path || !['video', 'audio', 'image'].includes(item.kind)) continue;
		const file = path.resolve(dir, item.path);
		if (path.relative(dir, file).startsWith('..' + path.sep) || !existsSync(file)) issues.push({ kind: 'offline media', id: item.id });
	}
	if (!duration) issues.push({ kind: 'empty sequence' });
	const visible = seq.videoTracks.filter((track) => !track.hidden).flatMap((track) => track.clips.filter((clip) => clip.enabled));
	const actualMedia = new Set(snapshot.project.items.filter((item) => ['video', 'image', 'sequence'].includes(item.kind)).map((item) => item.id));
	let pictureEnd = 0;
	for (const clip of visible.filter((entry) => entry.itemId && actualMedia.has(entry.itemId)).sort((a, b) => a.start - b.start)) {
		if (clip.start > pictureEnd + 0.51 / seq.fps) issues.push({ kind: 'picture gap', at: pictureEnd, end: clip.start });
		pictureEnd = Math.max(pictureEnd, clip.start + clip.duration);
	}
	for (const clip of visible) {
		const box = clip.component?.box;
		if (box && (box.x < 0 || box.y < 0 || box.x + box.w > 100.01 || box.y + box.h > 100.01)) issues.push({ kind: 'graphic extends outside frame', id: clip.id, at: clip.start });
	}
	const adjustments = new Set(snapshot.project.items.filter((item) => item.kind === 'adjustment').map((item) => item.id));
	const trackIndex = new Map(seq.videoTracks.flatMap((track, i) => track.clips.map((clip) => [clip.id, i] as const)));
	const zooms = visible.filter((clip) => clip.itemId && adjustments.has(clip.itemId) && clip.effects.some((effect) => effect.enabled && effect.type === 'zoom'))
		.sort((a, b) => a.start - b.start);
	for (const [index, first] of zooms.entries()) {
		for (let j = index + 1; j < zooms.length && zooms[j].start < first.start + first.duration - 0.01; j++) {
			const second = zooms[j];
			// Not an error since T-0011: overlapping zooms share one camera, and the zoom on the higher track owns it for
			// the overlap (resolveCamera in engine/src/seq/render.tsx), easing in from the lower zoom and back to it.
			const owner = trackIndex.get(second.id)! >= trackIndex.get(first.id)! ? second : first;
			const other = owner === second ? first : second;
			const at = second.start, end = Math.min(first.start + first.duration, second.start + second.duration);
			issues.push({ kind: 'overlapping zooms', level: 'info', id: first.id, relatedId: second.id, owner: owner.id, at, end,
				message: `${owner.id} takes the camera from ${other.id} for ${at.toFixed(2)}-${end.toFixed(2)} s, then hands it back` });
		}
	}
	const times = (args.flags.get('at') ?? []).map((time) => number(time, 'frame time', undefined, duration));
	const width = integer(number(args.get('width'), 'frame width', 640, 1920), 'frame width', 160);
	const root = args.get('out-dir') ?? path.join(dir, 'cache', 'cls-frames');
	const frames = [];
	for (const time of times) frames.push(await frameFile(client, dir, snapshot, time, width, path.join(root, 'check-' + time + '.jpg')));
	return { ...projectSummary(snapshot.project), issues, frames };
}

function exportRange(value: string | undefined): ExportOptions['range'] {
	if (!value) return 'entire';
	if (value === 'entire' || value === 'inout' || value === 'workarea') return value;
	if (value === 'in-out') return 'inout';
	const match = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(value);
	if (!match || Number(match[2]) <= Number(match[1])) throw new Error('Use --range in-out, entire, workarea, or start-end in seconds.');
	return { from: Number(match[1]), to: Number(match[2]) };
}

/** `body`: the JSON that a person names a file for, handed over by a caller in this process (the MCP server). */
export async function main(input: string[], body?: unknown) {
	const args = new Arguments(input), jsonOf = (file: string | undefined) => (body !== undefined ? body : readJson(file));
	const human = args.yes('human');
	const [base, sub, ...rest] = args.positionals;
	const name = ['ops', 'intents', 'plan', 'style'].includes(base) ? base + ' ' + sub : base;
	const command = name as Command;
	if (!base || (args.yes('help') && !Object.hasOwn(examples, name))) return { human, data: help() };
	if (!Object.hasOwn(examples, command)) throw new Error('Unknown command: ' + name);
	const operands = command === base ? args.positionals.slice(1) : rest;
	const intent = operands[0] as IntentName;
	const intentFields = command === 'intent' && Object.hasOwn(intentSchemas, intent)
		? Object.keys(intentSchemas[intent].shape).filter((key) => key !== 'intent').map((key) => key.replaceAll('_', '-')) : [];
	if (args.yes('help')) return { human, data: help(command) };
	for (const option of args.flags.keys()) if (![...flags[command], ...globalOptions, ...intentFields].includes(option)) throw new Error('Unknown option for ' + command + ': --' + option);
	if (command === 'guide') return { human, data: { text: guide } };
	const ops = SeqOp.options.map((schema) => schema.shape.op.value);
	if (command === 'ops list') return { human, data: { ops } };
	if (command === 'ops schema') {
		const op = operands[0];
		const schema = op ? SeqOp.options.find((entry) => entry.shape.op.value === op) : SeqOp;
		if (!schema) throw new Error('Unknown op: ' + op);
		return { human, data: { schema: z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'any' }) } };
	}
	if (command === 'intents list') return { human, data: { intents: intentDescriptions, schema: z.toJSONSchema(IntentPlan, { target: 'draft-7' }) } };
	if (command === 'intent' && !intentFields.length && !Object.hasOwn(intentSchemas, intent)) throw new Error('Unknown intent: ' + intent);

	const client = await connectStudio();
	if (command === 'projects') return { human, data: { mode: client.mode, projects: await client.projects() } };
	if (command === 'new') {
		const name = operands.join(' ').trim();
		if (!name) throw new Error('Give the project a name.');
		const preset = args.get('preset') ?? 'yt1080', size = SIZES[preset];
		if (!size) throw new Error(`There is no size "${preset}". There are: ${Object.keys(SIZES).join(', ')}.`);
		const result = await client.create({ name, width: size[0], height: size[1], fps: 30 }, args.get('media'));
		setCurrentProject(result.dir);
		return { human, data: { mode: client.mode, dir: result.dir, items: result.items, ...projectSummary(result.snapshot.project) } };
	}

	const dir = projectDirectory(command === 'open' ? operands.join(' ') || args.get('project') : args.get('project'));
	const snapshot = await client.open(dir);
	const project = snapshot.project;
	const duration = seqDuration(activeSequence(project));
	const expected = args.get('rev');
	if (expected !== undefined && expected !== String(snapshot.rev)) throw new Error('The project changed after the preview. Run the dry run again.');
	const metadata = { mode: client.mode, dir, rev: snapshot.rev };
	let result: object;
	switch (command) {
		case 'open':
			setCurrentProject(dir);
			result = projectSummary(project);
			break;
		case 'describe': result = describe(project, args); break;
		case 'transcript': {
			const from = number(args.get('from'), 'transcript start', 0, duration);
			const to = number(args.get('to'), 'transcript end', duration, duration);
			if (to < from) throw new Error('Transcript end must follow its start.');
			const words = makeIntentContext(project, loadContext(dir)).words.filter((word) => word.start < to && word.end > from);
			result = { from, to, words };
			break;
		}
		case 'screen': {
			const time = number(args.get('at'), 'screen time', 0, duration);
			const elements = makeIntentContext(project, loadContext(dir), time).screen.filter((element) => element.from <= time && time < element.to);
			result = { time, elements, regions };
			break;
		}
		case 'frame': {
			const time = number(args.get('at'), 'frame time', 0, duration);
			const width = integer(number(args.get('width'), 'frame width', 640, 1920), 'frame width', 160);
			result = await frameFile(client, dir, snapshot, time, width, args.get('out') ?? path.join(dir, 'cache', 'cls-frames', 'frame-' + time + '.jpg'));
			break;
		}
		case 'ops apply': {
			const given = jsonOf(operands[0]);
			const ops = z.array(SeqOp).min(1).parse(Array.isArray(given) ? given : (given as { ops?: unknown } | null)?.ops);
			result = await client.ops(dir, snapshot, ops, previewOptions(args));
			break;
		}
		case 'intent': result = await client.plan(dir, snapshot, namedIntent(intent, args), previewOptions(args)); break;
		case 'plan apply': {
			const plan = IntentPlan.parse(jsonOf(operands[0]));
			result = await client.plan(dir, snapshot, plan, previewOptions(args), number(args.get('at'), 'playhead', 0, duration));
			break;
		}
		case 'undo': case 'redo': {
			const step = await client.step(dir, snapshot, command);
			result = { changed: step.ok, rev: step.rev, action: command };
			break;
		}
		case 'history': {
			// The API returns the latest `limit` entries oldest-first (the editor's History panel reads it that way);
			// people and agents running `cls history` want the latest edit on top.
			const history = await client.history(dir, integer(number(args.get('limit'), 'history limit', 20, 300), 'history limit', 1));
			result = { ...history, entries: [...history.entries].reverse(), order: 'newest-first' };
			break;
		}
		case 'review': {
			const list = (key: string) => (args.get(key) ?? '').split(',').map((x) => x.trim()).filter(Boolean), reject = list('take-back'), lock = list('lock'), keepAudio = args.yes('keep-audio');
			result = await client.review(dir, snapshot, reject.length || lock.length || keepAudio ? { reject, lock, keepAudio } : undefined);
			break;
		}
		case 'check': result = await check(client, dir, snapshot, args); break;
		case 'export': {
			const seq = activeSequence(project);
			const settings = exportPreset(args.get('preset') ?? 'yt1080', seq.height);
			const encoder = z.enum(['auto', 'gpu', 'cpu']).default('auto').parse(args.get('encoder'));
			result = await client.export({ ...settings, projectDir: dir, sequenceId: seq.id, range: exportRange(args.get('range')), out: args.get('out'), encoder });
			break;
		}
		case 'ai': {
			const message = operands.join(' ').trim();
			if (!message) throw new Error('Provide the assistant request in quotes.');
			const route = z.enum(['local', 'cloud']).default('local').parse(args.get('model'));
			const preview = await client.assist(dir, snapshot, message, number(args.get('at'), 'playhead', 0, duration), route);
			const apply = args.yes('yes') && preview.ops.length > 0;
			const commit = apply ? await client.ops(dir, snapshot, preview.ops, { dryRun: false, note: preview.reply.slice(0, 280) }, 'ai') : undefined;
			result = { ...preview, applied: commit?.applied ?? 0, ...(commit ? { rev: commit.rev } : {}) };
			break;
		}
		case 'auto-edit': {
			// (local and cloud are the older names)
			const model = z.enum(['auto', 'off', 'qwen', 'key', 'claude-code', 'codex', 'local', 'cloud']).default('auto').transform((v) => (v === 'local' ? 'qwen' : v === 'cloud' ? 'key' : v)).parse(args.get('model'));
			result = await client.autoEdit(dir, {
				style: args.get('style') ?? 'current', pace: args.get('pace') ?? 'normal', captions: args.get('captions') ?? 'style', music: args.get('music') ?? 'style', pauses: !args.yes('keep-pauses'), retakes: !args.yes('keep-retakes'), faster: !args.yes('keep-speed'),
				model, dryRun: args.yes('dry-run'),
			});
			break;
		}
		case 'style list': {
			const now = inputsNow(project);
			result = { current: now, name: STYLE_CATALOGUE.presets[now.preset]!.name, families: stylesByFamily().map((f) => ({ family: f.name, styles: f.styles.map((s) => ({ id: s.id, name: s.name, about: aboutStyle(s) })) })), traits: Object.values(STYLE_CATALOGUE.traits).map((t) => ({ id: t!.id, about: t!.description })) };
			break;
		}
		case 'style set': {
			const preset = operands[0], traits = (args.get('traits') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
			if (!preset || !STYLE_CATALOGUE.presets[preset]) throw new Error(`Give the id of a style; cls style list shows them.${preset ? ` There is no "${preset}".` : ''}`);
			const ops = styleOps(project, { preset, traits, knobs: [] });
			result = { style: preset, traits, ...(await client.ops(dir, snapshot, ops, { dryRun: args.yes('dry-run'), note: `Style · ${STYLE_CATALOGUE.presets[preset]!.name}` })) };
			break;
		}
		case 'style restyle': { const done = await client.restyle(dir, inputsNow(project)); result = { ...done, rev: done.version }; break; }
		case 'style describe': case 'style refine': {
			const text = operands.join(' ').trim();
			if (!text) throw new Error(command === 'style describe' ? 'Say in quotes what the video is for and how it should feel.' : 'Say in quotes what should change.');
			const route = z.enum(['local', 'cloud', 'off']).default('local').parse(args.get('model')), options = { route: route === 'off' ? undefined : route, model: route === 'off' ? 'off' as const : 'auto' as const }, facts = factsOf(project, loadContext(dir).words);
			const found = command === 'style describe' ? await describeStyle({ messages: [text], project: facts, current: project.style?.inputs.preset }, options) : await refineStyle(inputsNow(project), text, { project: facts }, options);
			if (!found) throw new Error('It is not clear what should change. Try "calmer", "fewer zooms", "no memes", "like a documentary instead", or set traits with cls style set.');
			const apply = args.yes('yes') && !('ask' in found && found.ask), commit = apply ? await client.ops(dir, snapshot, styleOps(project, found.inputs, { reasons: [found.why.slice(0, 240)] }), { dryRun: false, note: `Style · ${found.name}` }) : undefined;
			result = { ...found, applied: commit?.applied ?? 0, ...(commit ? { rev: commit.rev } : {}) };
			break;
		}
		case 'reframe': result = await client.job('reframe', dir, { shape: z.enum(['tall', 'portrait', 'square']).default('tall').parse(args.get('shape')) }); break;
		case 'music': result = await client.job('score', dir, { energy: z.enum(['calm', 'normal', 'driving']).default('normal').parse(args.get('energy')) }); break;
		case 'film': {
			const brief = operands.join(' ').trim(), file = args.get('facts'), plan = args.get('plan');
			if (!brief && !plan) throw new Error('Say in quotes what the film is about, or pass --plan plan.json.');
			result = await client.film(dir, {
				brief: brief || 'A film from a finished plan.', facts: file ? readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean) : [],
				name: args.get('name') ?? project.name.slice(0, 28), link: args.get('link'), seconds: number(args.get('seconds'), 'length', 90, 420), route: z.enum(['local', 'cloud']).default('local').parse(args.get('model')),
				planOnly: args.yes('plan-only'), ...(plan ? { plan: jsonOf(plan) } : {}),
			});
			break;
		}
		default: throw new Error('Unknown command: ' + command);
	}
	return { human, data: { ...metadata, ...result } };
}
