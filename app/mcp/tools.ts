/**
 * What an agent can do with the editor: each tool is a `cls` command with named arguments, so an agent, the command line and
 * the editor do exactly the same. Pictures come back as pictures. Work that takes longer than a client waits for goes on as
 * a job that is asked about again.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { main } from '../cli/commands';
import { intentDescriptions, intentNames, intentSchemas, type IntentName } from '../shared/intents';

export interface Answer { data: unknown; pictures?: { data: string; mimeType: string }[] }
export interface Tool { name: string; title: string; description: string; input: z.ZodObject; /** it changes nothing */ reads?: boolean; /** it can take back or replace work */ replaces?: boolean; run: (input: any) => Promise<Answer> }

/** Where the progress lines of a command go: to whoever started it. */
export const progress = new AsyncLocalStorage<(line: string) => void>();

type Value = string | number | boolean | undefined | null;
/** Runs a command the way the command line does. Options that are not given are left out. */
async function cls(words: string[], options: Record<string, Value | number[]> = {}, body?: unknown): Promise<Record<string, any>> {
	const input = [...words];
	for (const [k, v] of Object.entries(options)) {
		if (v === undefined || v === null || v === false) continue;
		for (const one of Array.isArray(v) ? v : [v]) input.push(one === true ? `--${k}` : `--${k}=${one}`);
	}
	return (await main(input, body)).data as Record<string, any>;
}
const project = z.string().optional().describe('project folder or name; without it, the one opened last');
const save = z.boolean().default(false).describe('false: only check it and say what would happen. true: apply it as one undo step');
const rev = z.string().optional().describe('the "rev" of the check before; applying is refused if the project changed since');
const at = (what: string) => z.number().min(0).describe(`${what}, in seconds of the sequence`);
const picture = (file: string) => ({ data: readFileSync(file).toString('base64'), mimeType: 'image/jpeg' });

// ------------------------------------------------------------------ work that takes a while
interface Job { id: string; what: string; state: 'running' | 'done' | 'failed'; lines: string[]; result?: unknown; error?: string; since: number; ended: Promise<void> }
const jobs = new Map<string, Job>();
let count = 0;
const PATIENCE = 40;
async function follow(job: Job, seconds: number): Promise<Answer> {
	const tell = progress.getStore();
	for (let shown = Math.max(0, job.lines.length - 1), t = Date.now(); job.state === 'running' && Date.now() - t < seconds * 1000;) {
		await Promise.race([job.ended, new Promise((r) => setTimeout(r, 400))]);
		for (; shown < job.lines.length; shown++) tell?.(job.lines[shown]);
	}
	if (job.state === 'failed') throw new Error(job.error);
	if (job.state === 'done') return { data: { state: 'done', ...(job.result as object) } };
	return { data: { state: 'running', job: job.id, what: job.what, seconds: Math.round((Date.now() - job.since) / 1000), last: job.lines.at(-1) ?? 'Starting', next: `Call "job" with {"id":"${job.id}"} to go on waiting. It keeps running meanwhile.` } };
}
function start(what: string, work: () => Promise<unknown>): Promise<Answer> {
	const job: Job = { id: `job${++count}`, what, state: 'running', lines: [], since: Date.now(), ended: Promise.resolve() };
	jobs.set(job.id, job);
	job.ended = progress.run((line) => { job.lines.push(line); }, work).then((r) => { job.result = r; job.state = 'done'; }, (e: unknown) => { job.error = e instanceof Error ? e.message : String(e); job.state = 'failed'; });
	return follow(job, PATIENCE);
}

const short = (d: Record<string, any>) => { const { mode, dir, ...rest } = d; return rest; };
export const TOOLS: Tool[] = [
	{
		name: 'list_projects', title: 'Projects', description: 'The video projects on this computer, newest first.', reads: true, input: z.object({ find: z.string().optional().describe('only names that contain this') }),
		run: async ({ find }) => { const { projects } = await cls(['projects']) as { projects: { name: string; dir: string }[] }, hits = projects.filter((p) => !find || `${p.name} ${p.dir}`.toLowerCase().includes(String(find).toLowerCase())); return { data: { projects: hits.slice(0, 40), total: hits.length } }; },
	},
	{ name: 'open_project', title: 'Open a project', description: 'Makes a project the one the other tools work on, and says what is in it.', input: z.object({ project: z.string().describe('folder or name') }), run: async (i) => ({ data: await cls(['open', i.project]) }) },
	{
		name: 'new_project', title: 'New project', description: 'Makes an empty project, or one with a recording already imported. Put it on the timeline with edit_raw ("place") or let auto_edit work on it.',
		input: z.object({ name: z.string().min(1).max(80), preset: z.string().optional().describe('yt1080 (the default), yt720, yt2160, shorts, portrait or square'), media: z.string().optional().describe('full path of a video, picture or sound to import') }),
		run: async (i) => ({ data: await cls(['new', i.name], { preset: i.preset, media: i.media }) }),
	},
	{
		name: 'read_timeline', title: 'Read the timeline', description: 'Tracks, clips with their ids, and media around a moment of the sequence.', reads: true,
		input: z.object({ project, at: at('the moment').optional(), window: z.number().min(0.5).max(600).optional().describe('seconds before and after it, 10 by default'), track: z.string().optional().describe('one track only, such as V1') }),
		run: async (i) => ({ data: await cls(['describe'], i) }),
	},
	{ name: 'read_transcript', title: 'Read what is said', description: 'The spoken words with ids and times. Edits can be tied to a word id.', reads: true, input: z.object({ project, from: at('start').optional(), to: at('end').optional() }), run: async (i) => ({ data: short(await cls(['transcript'], i)) }) },
	{ name: 'read_screen', title: 'Read the screen', description: 'The text that can be read in the recording at a moment, with ids and places. Zooms and marks can point at these ids.', reads: true, input: z.object({ project, at: at('the moment') }), run: async (i) => ({ data: short(await cls(['screen'], i)) }) },
	{
		name: 'see_frame', title: 'See a frame', description: 'A picture of the finished video at a moment, with everything on the timeline. Look before you place something and after you changed it.', reads: true,
		input: z.object({ project, at: at('the moment'), width: z.number().int().min(160).max(1920).default(960) }),
		run: async (i) => {
			const dir = mkdtempSync(path.join(tmpdir(), 'cls-mcp-')), out = path.join(dir, 'frame.jpg');
			try { const d = await cls(['frame'], { ...i, out }); return { data: { time: d.time, rev: d.rev }, pictures: [picture(out)] }; } finally { rmSync(dir, { recursive: true, force: true }); }
		},
	},
	{
		name: 'list_edits', title: 'What can be done', description: 'The edits that "edit" understands. With a name: exactly what that edit needs. With raw true: the low-level commands of "edit_raw".', reads: true,
		input: z.object({ name: z.string().optional().describe('one edit, such as zoom_on'), raw: z.boolean().default(false) }),
		run: async ({ name, raw }) => {
			if (raw) return { data: name ? await cls(['ops', 'schema', name]) : await cls(['ops', 'list']) };
			if (!name) return { data: { edits: intentDescriptions, next: 'Call this again with a name to see its settings.' } };
			if (!Object.hasOwn(intentSchemas, name)) throw new Error(`There is no edit called "${name}". There are: ${intentNames.join(', ')}.`);
			return { data: { name, about: intentDescriptions[name as IntentName], schema: z.toJSONSchema(intentSchemas[name as IntentName], { target: 'draft-7', unrepresentable: 'any' }) } };
		},
	},
	{
		name: 'edit', title: 'Edit', description: 'One or more edits in order, checked against the timeline: nothing overlaps, nothing is off the frame, targets exist. Without save it only says what would happen. Times are in seconds, or a word id of the transcript where the edit allows it.',
		input: z.object({ project, steps: z.array(z.looseObject({ intent: z.enum(intentNames as [IntentName, ...IntentName[]]) })).min(1).max(24).describe('each with "intent" and its settings; list_edits describes them'), save, rev, note: z.string().max(280).optional().describe('its name in the history') }),
		run: async (i) => { const d = short(await cls(['plan', 'apply'], { project: i.project, 'dry-run': !i.save, rev: i.rev, note: i.note }, { steps: i.steps })); return { data: i.save ? { ...d, ops: undefined } : d }; },
	},
	{
		name: 'edit_raw', title: 'Edit with raw commands', description: 'The commands the editor itself uses, for what "edit" does not cover. Fewer checks: look at a frame afterwards.', input: z.object({ project, ops: z.array(z.looseObject({ op: z.string() })).min(1).max(400), save, rev, note: z.string().max(280).optional() }),
		run: async (i) => ({ data: short(await cls(['ops', 'apply'], { project: i.project, 'dry-run': !i.save, rev: i.rev, note: i.note }, i.ops)) }),
	},
	{ name: 'undo', title: 'Undo or redo', description: 'Takes the last step back, or brings it again with redo.', replaces: true, input: z.object({ project, redo: z.boolean().default(false) }), run: async (i) => ({ data: short(await cls([i.redo ? 'redo' : 'undo'], { project: i.project })) }) },
	{ name: 'history', title: 'History', description: 'What was done last, newest first, and by whom.', reads: true, input: z.object({ project, limit: z.number().int().min(1).max(100).default(15) }), run: async (i) => ({ data: short(await cls(['history'], i)) }) },
	{
		name: 'review_edit', title: 'Go through the last edit', description: 'Every change of the last edit on its own, with an id: cuts, zooms, pictures, captions, sounds. With take_back, that edit stays without those changes; time that was cut out comes back and everything after it moves along.', replaces: true,
		input: z.object({ project, take_back: z.array(z.string()).max(500).optional().describe('ids to take back'), lock: z.array(z.string()).max(500).optional().describe('ids that no later automatic edit may change'), keep_audio: z.boolean().default(false).describe('leave the audio tracks as they were before the edit') }),
		run: async (i) => ({ data: short(await cls(['review'], { project: i.project, 'take-back': i.take_back?.join(','), lock: i.lock?.join(','), 'keep-audio': i.keep_audio })) }),
	},
	{
		name: 'check', title: 'Check the video', description: 'Problems such as missing files, holes in the picture or graphics off the frame, with pictures of the moments you name.', reads: true, input: z.object({ project, at: z.array(z.number().min(0)).max(6).default([]).describe('moments to look at, in seconds') }),
		run: async (i) => {
			const dir = mkdtempSync(path.join(tmpdir(), 'cls-mcp-'));
			try { const d = short(await cls(['check'], { project: i.project, at: i.at, 'out-dir': dir, width: 720 })), frames = (d.frames ?? []) as { time: number; output: string }[]; return { data: { ...d, frames: frames.map((f) => f.time) }, pictures: frames.map((f) => picture(f.output)) }; } finally { rmSync(dir, { recursive: true, force: true }); }
		},
	},
	{ name: 'list_styles', title: 'Styles', description: 'The editing styles and the traits that change them, and the style this project has.', reads: true, input: z.object({ project }), run: async (i) => ({ data: short(await cls(['style', 'list'], i)) }) },
	{
		name: 'set_style', title: 'Choose or change the style', description: 'Sets the style that Auto Edit and new graphics follow. Give exactly one of: style (an id), say (what the video is for, in the creator\'s words), change (what should be different, such as "calmer, fewer zooms").',
		input: z.object({ project, style: z.string().optional(), traits: z.array(z.string()).max(4).optional().describe('trait ids, with style'), say: z.string().max(1200).optional(), change: z.string().max(1200).optional(), save }),
		run: async (i) => {
			if ([i.style, i.say, i.change].filter(Boolean).length !== 1) throw new Error('Give one of style, say or change.');
			if (i.style) return { data: short(await cls(['style', 'set', i.style], { project: i.project, traits: i.traits?.join(','), 'dry-run': !i.save })) };
			return { data: short(await cls(['style', i.say ? 'describe' : 'refine', i.say ?? i.change], { project: i.project, yes: i.save })) };
		},
	},
	{
		name: 'auto_edit', title: 'Auto Edit', description: 'Turns the raw recording on the timeline into an edited video in the chosen style: retakes, still pauses and silent work go, the camera goes to what is talked about, pictures on words, captions, music. One undo step. Needs Chumps Lab Studio running.',
		input: z.object({ project, style: z.string().optional().describe('style id; without it, the style of the project'), pace: z.enum(['calm', 'normal', 'dense']).optional(), captions: z.enum(['style', 'none', 'line', 'pop', 'karaoke']).optional(), music: z.enum(['style', 'none', 'calm', 'normal', 'driving']).optional(), keep_pauses: z.boolean().default(false), keep_retakes: z.boolean().default(false), model: z.enum(['auto', 'off', 'qwen', 'key']).default('auto').describe('who picks the lines that matter: off: fixed rules; qwen: Qwen on this PC; key: the online model with a key; auto: Qwen if this PC has it, otherwise the rules') }),
		run: (i) => start('Auto Edit', async () => short(await cls(['auto-edit'], { project: i.project, style: i.style, pace: i.pace, captions: i.captions, music: i.music, 'keep-pauses': i.keep_pauses, 'keep-retakes': i.keep_retakes, model: i.model }))),
	},
	{ name: 'make_vertical', title: 'Make another shape', description: 'A vertical, portrait or square copy of the sequence that follows what happens on the screen. The original stays. Needs Chumps Lab Studio running.', input: z.object({ project, shape: z.enum(['tall', 'portrait', 'square']).default('tall') }), run: (i) => start('Another shape', async () => short(await cls(['reframe'], i))) },
	{ name: 'make_music', title: 'Music', description: 'Writes music that fits the length and the changes of the video, quieter under the voice. Needs Chumps Lab Studio running.', input: z.object({ project, energy: z.enum(['calm', 'normal', 'driving']).default('normal') }), run: (i) => start('Music', async () => short(await cls(['music'], i))) },
	{
		name: 'export_video', title: 'Export', description: 'Renders the video to a file. Long videos take minutes; it goes on as a job.',
		input: z.object({ project, preset: z.string().default('yt1080').describe('match-high (as the sequence), match-med, yt1080, yt720 or draft'), range: z.string().optional().describe('"12-34" in seconds, or "in-out"'), out: z.string().optional().describe('full path of the file; without it, the renders folder') }),
		run: (i) => start('Export', async () => short(await cls(['export'], { project: i.project, preset: i.preset, range: i.range, out: i.out, encoder: 'auto' }))),
	},
	{
		name: 'job', title: 'Ask about a job', description: 'Waits for work that is still running and returns its result.', reads: true, input: z.object({ id: z.string(), wait: z.number().min(0).max(50).default(PATIENCE).describe('seconds to wait at most') }),
		run: async (i) => { const job = jobs.get(i.id); if (!job) throw new Error(`There is no job "${i.id}".${jobs.size ? ` There are: ${[...jobs.keys()].join(', ')}.` : ''}`); return follow(job, i.wait); },
	},
];

export const INSTRUCTIONS = [
	'Chumps Lab Studio is a video editor for screen recordings and voice-over. These tools edit its projects on this computer.',
	'Work like this: list_projects and open_project; read_timeline, read_transcript and read_screen for ids and times; see_frame to look. Then edit without "save" to check, read the notes, and the same with "save": true and the "rev" you got. Look at the changed moments with see_frame or check, and undo or correct what is not right.',
	'For a raw recording, start with set_style and auto_edit, go through the result with review_edit, and refine from there.',
	'Every saved call is one undo step. A person may have the project open: they see each change at once, and their edits change "rev".',
].join('\n');
