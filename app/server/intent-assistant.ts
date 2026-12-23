import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { z } from 'zod';
import { intentDescriptions, intentName, modelIntentPlan, type Intent, type IntentName } from '../shared/intents';
import { seqDuration, type SeqNote, type SeqOp } from '../shared/seqops';
import { loadContext, type Ctx } from './context';
import { explicitClipAction, intentCandidates, intentClauses, makeIntentContext, namedSubject, type IntentContext } from './intent-context';
import { previewIntentStep } from './intent-compiler';
import { assistantSignal, chatJson, grammarSchema, modelProfile, unfence, withAssistantBudget, type ChatMessage, type ChatOptions } from './llm';

export interface AssistantRequest {
	dir: string;
	project: Project;
	message: string;
	time: number;
	selection: string[];
	history?: { who: string; text: string }[];
	route?: ChatOptions['route'];
	vision?: boolean;
	context?: Ctx;
}

export interface AssistantResult {
	reply: string;
	ops: SeqOp[];
	notes: SeqNote[];
	via?: string;
	ms: number;
	plan?: Intent[];
	checks?: string[];
	summaries?: string[];
	repairs?: number;
	unsupported?: boolean;
}

const catalogue = Object.entries(intentDescriptions).map(([name, description]) => `${name} ${description}`).join('\n');
const Understand = z.strictObject({
	kind: z.enum(['single', 'multi', 'question', 'impossible']),
	intents: z.array(intentName).max(12),
	answer: z.string().max(500).optional(),
});
const UNDERSTAND_GUIDE = `Classify the edit request for a video editor. Return single, multi, question, or impossible, with one intent per requested action in order. A cut alone is cut. Removing a time span is remove. Deleting an existing named clip is delete_clip. Changing an existing title is set_text. A timeline move is move_clip; moving a graphic within the picture is reposition. Removing pauses and adding captions is remove_silences then captions. An open-ended intro improvement may use a title and focused zoom. For a question, answer using the project summary. Use these names:\n${catalogue}`;
const PLAN_GUIDE = 'Fill the required actions in order. Copy exact user text, times and durations. Use the offered IDs, and prefer clips matching the named component, track and time. For set_text, return the new text. For move_clip, at is the destination and track is the destination track. For reposition, box contains only the requested frame percentages. Use playhead for "here". For "first N seconds" set from to start and until to N. Visual steps use from and until, with OCR visible at the anchor. For an explicit screen location, use its named region. For a whole-clip blur, use its clip ID and omit timing. Track volume down is negative db. A transition at the start of a track goes on its first clip with side in. For a circle, use highlight style circle. Omit unspecified fields. Return only planned steps.';
const REPAIR_GUIDE = 'Repair only the failed edit step. Preserve the action and explicit requirements. Use the candidate IDs and validation failure. Return one corrected step.';
const VISION_GUIDE = 'Review the rendered program frame against the stated edit and report any observable framing or legibility issue. Timing and playback speed are checked separately; a still does not have to demonstrate motion. Readable overlays are acceptable.';

type Backend = typeof chatJson;
const fixedProjectContext = (project: Project) => {
	const s = activeSequence(project);
	return JSON.stringify({ sequence: s.name, seconds: +seqDuration(s).toFixed(2), tracks: allTracks(s).map((track) => [track.id, track.name, track.kind, track.locked]) });
};

function stageMessages(system: string, project: Project, task: string): ChatMessage[] {
	return [
		{ role: 'system', content: system },
		{ role: 'user', content: `Stable project summary\n${fixedProjectContext(project)}` },
		{ role: 'assistant', content: 'I have the sequence and tracks.' },
		{ role: 'user', content: task },
	];
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export const assistantTimedOut = (ms: number): AssistantResult => ({
	reply: `The assistant reached its ${ms / 1000}-second time limit. Try a shorter request or turn off rendered-frame review for another attempt.`,
	ops: [], notes: [], ms, via: 'timeout',
});

/** "from 20 to 23 seconds", "between 20 and 23s", "20-23 seconds": the range an instruction names. */
const namedRange = (clause: string): [number, number] | undefined => {
	const m = /(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)?\s*(?:to|through|until|and|-|–)\s*(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(clause);
	return m && Number(m[2]) > Number(m[1]) ? [Number(m[1]), Number(m[2])] : undefined;
};
const namedFactor = (clause: string): number | undefined => {
	const times = /(\d+(?:\.\d+)?)\s*(?:x|×|times)\b/i.exec(clause)?.[1], percent = /(\d+(?:\.\d+)?)\s*%/.exec(clause)?.[1];
	if (times) return Number(times);
	if (percent) return Number(percent) / 100;
	return /\b(?:twice|double)\b/i.test(clause) ? 2 : /\bhalf\b/i.test(clause) ? 0.5 : undefined;
};

function honorRequest(step: Intent, clause: string, focusAt?: number, context?: IntentContext): Intent {
	if (step.intent === 'speed') {
		const range = namedRange(clause), factor = namedFactor(clause) ?? (/\bslow\b/i.test(clause) && step.factor >= 1 ? 0.5 : /\bspeed\s+up\b|\bfaster\b/i.test(clause) && step.factor <= 1 ? 2 : step.factor);
		return { ...step, factor, ...(range && { from: range[0], until: range[1] }) };
	}
	if (context && focusAt === undefined && (step.intent === 'zoom_on' || step.intent === 'highlight' || step.intent === 'spotlight') && typeof step.target === 'string' && !/\b(?:right now|here|at (?:the )?playhead)\b/i.test(clause) && !/\d\s*(?:seconds?|secs?|s)\b/i.test(clause)) {
		// No time was given: go there when it is talked about, or as soon as it is on screen.
		const { lines, spokenAt } = namedSubject(context, clause), line = lines.find((l) => l.id === step.target);
		if (line) {
			const seen = line.observedFrom ?? line.from, at = spokenAt !== undefined && spokenAt >= seen - 1.2 && spokenAt < line.to - 1 ? Math.max(spokenAt - 0.1, seen) : seen;
			return { ...step, from: +at.toFixed(2), until: undefined, duration: Math.min(3.2, Math.max(1.6, line.to - at)) };
		}
	}
	if (step.intent === 'zoom_on' || step.intent === 'highlight' || step.intent === 'spotlight' || step.intent === 'label' || step.intent === 'blur') {
		const anchor = focusAt ?? (/\b(?:right now|here|at (?:the )?playhead)\b/i.test(clause) ? 'playhead' : undefined);
		if (anchor !== undefined) {
			const hold = /\bfor\s+(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(clause)?.[1];
			const end = /\b(?:until|through)\s+(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(clause)?.[1];
			return { ...step, from: anchor, until: end === undefined ? undefined : Number(end), duration: hold === undefined ? undefined : Number(hold) };
		}
	}
	if (step.intent === 'set_text') {
		const replacement = /\b(?:to|say|read)\s*["“'](.+?)["”']\s*[.!?]?\s*$/i.exec(clause)?.[1];
		return replacement ? { ...step, text: replacement } : step;
	}
	if (step.intent === 'move_clip') {
		const destination = clause.split(/\bto\s+/i).slice(1).join(' to ');
		const at = /(?:^|\bat\s+)(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i.exec(destination)?.[1];
		const track = /\bto\s+(?:track\s+)?([VA]\d+)\b/i.exec(clause)?.[1].toUpperCase();
		return at || track ? { intent: 'move_clip', clip_id: step.clip_id, ...(at && { at: Number(at) }), ...(track && { track }) } : step;
	}
	if (step.intent === 'reposition') {
		const entries = [...clause.matchAll(/\b(x|y|w|h|width|height)\s*(?:=|:|to)?\s*(\d+(?:\.\d+)?)\s*%/gi)];
		return entries.length ? { ...step, box: Object.fromEntries(entries.map((entry) => [entry[1].toLowerCase()[0], Number(entry[2])])) } : step;
	}
	return step;
}

/** Each call has a small schema. Failed edits are repaired individually and no partial plan is returned. */
export function runIntentAssistant(a: AssistantRequest, backend: Backend = chatJson): Promise<AssistantResult> {
	return withAssistantBudget(() => planAssistant(a, backend), assistantTimedOut);
}

async function planAssistant(a: AssistantRequest, backend: Backend): Promise<AssistantResult> {
	const start = Date.now();
	const profile = modelProfile(a.route);
	const source = a.context ?? loadContext(a.dir);
	const effort = process.env.CLS_ASSISTANT_EFFORT === 'low' ? 'low' : 'off';
	const reviewFrames = a.vision ?? (process.env.CLS_ASSISTANT_FRAME === 'always');
	let via: string | undefined;
	let repairs = 0;
	let frames = 0;
	const request = `Playhead ${a.time.toFixed(2)} seconds. Selected ${a.selection.join(', ') || 'none'}.\n${(a.history ?? []).slice(-4).map((entry) => `${entry.who}: ${entry.text.slice(0, 250)}`).join('\n')}\nRequest: ${a.message}`;
	const empty = (reply: string, unsupported = false): AssistantResult => ({ reply, ops: [], notes: [], via: via ?? 'unavailable', ms: Date.now() - start, repairs, unsupported });
	const candidatesFor = (project: Project, actions: readonly IntentName[]) => intentCandidates(makeIntentContext(project, source, a.time), a.message, a.selection, profile.candidateLimit, actions);
	const ask = async <T>(schema: z.ZodType<T>, name: string, messages: ChatMessage[], maxTokens = 850): Promise<T> => {
		assistantSignal()?.throwIfAborted();
		const jsonSchema = grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' }));
		const out = await backend(messages, {
			route: a.route, schemaName: name, schema: jsonSchema, strictSchema: process.env.CLS_ASSISTANT_STRICT === '0' ? undefined : jsonSchema,
			maxTokens, temperature: 0, localEffort: effort, onProvider: (provider) => { via = provider; },
		});
		assistantSignal()?.throwIfAborted();
		return schema.parse(JSON.parse(unfence(out)));
	};
	try {
		const clauses = intentClauses(a.message);
		const explicit = clauses.map(explicitClipAction);
		const understood = explicit.every((action): action is IntentName => action !== undefined)
			? { kind: 'single', intents: explicit, answer: undefined }
			: await ask(Understand, 'understand_edit', stageMessages(UNDERSTAND_GUIDE, a.project, request), 230);
		if (understood.kind === 'question') return empty(understood.answer ?? 'What would you like to know about this sequence?');
		if (understood.kind === 'impossible' || !understood.intents.length) return empty(understood.answer ?? 'I need a more specific edit to make a preview.', !explicit.some(Boolean));
		if (explicit.some(Boolean) && clauses.length !== understood.intents.length) return empty('I could not distinguish the named-clip edit from the other actions. Ask for the clip edit separately.');
		const names = understood.intents.map((name, index) => explicit[index] ?? name);
		const { choices, summary, missingTarget } = candidatesFor(a.project, names);
		if (missingTarget) {
			const { at, next, subject } = missingTarget;
			return empty(`No OCR match for ${subject} at ${at.toFixed(2)} s.${next === undefined ? ' Choose a visible region to use that time.' : ` The next OCR match appears around ${next.toFixed(2)} s.`}`);
		}
		const schema = modelIntentPlan(choices, [...new Set(names)], names.length);
		const task = `${request}\nRequired actions in order: ${names.join(', ')}.\nCandidates: ${JSON.stringify(summary)}`;
		let steps: Intent[];
		let planningError = '';
		for (;;) {
			try {
				const plan = await ask(schema, 'plan_edit', stageMessages(PLAN_GUIDE, a.project, task + planningError));
				if (plan.steps.length !== names.length || plan.steps.some((step, index) => step.intent !== names[index])) throw new Error('The plan did not cover the full request in the expected order.');
				steps = plan.steps.map((step, index) => {
					const clause = clauses.length === names.length ? clauses[index] : a.message;
					const at = choices.focusAt ?? (clause !== a.message ? intentCandidates(makeIntentContext(a.project, source, a.time), clause, a.selection, 1, [step.intent]).choices.focusAt : undefined);
					return honorRequest(step, clause, at, makeIntentContext(a.project, source, a.time));
				});
				break;
			} catch (error) {
				if (repairs >= 2) throw error;
				repairs++;
				planningError = '\nCorrect the previous plan: ' + errorText(error).slice(0, 450);
			}
		}
		const ops: SeqOp[] = [], notes: SeqNote[] = [], summaries: string[] = [];
		const checks = new Set<string>();
		let current = a.project;
		for (let index = 0; index < steps.length; index++) {
			const action: IntentName = steps[index].intent;
			let recheckFrame = false;
			for (;;) {
				if (recheckFrame && frames >= 3) return empty(`Step ${index + 1} exhausted the rendered-frame review budget.`);
				try {
					const change = await previewIntentStep(current, steps[index], { dir: a.dir, time: a.time, context: source, route: a.route });
					if (reviewFrames && modelProfile(a.route).vision && frames < 3 && ['zoom_on', 'label', 'highlight', 'spotlight', 'blur', 'title', 'lower_third', 'element', 'combo', 'set_text', 'reposition', 'move_clip', 'speed', 'transition'].includes(action)) {
						frames++;
						recheckFrame = true;
						const { intentFrame } = await import('./intent-frame');
						const place = change.ops.find((op) => op.op === 'add_clip');
						const edited = change.ops.find((op) => op.op === 'add_effect' || op.op === 'move' || op.op === 'set_clip' || op.op === 'set_transition');
						const editedId = edited && ('ids' in edited ? edited.ids[0] : edited.id);
						const affected = allTracks(activeSequence(change.project)).flatMap((track) => track.clips).find((clip) => clip.id === editedId);
						let time = place?.op === 'add_clip' ? place.at + place.duration / 2 : affected ? affected.start + affected.duration / 2 : a.time;
						if (edited?.op === 'set_transition' && affected) {
							const middle = Math.min(affected.duration, edited.duration ?? 0.5) / 2;
							time = edited.side === 'in' ? affected.start + middle : affected.start + affected.duration - middle;
						}
						const configuredWidth = Number(process.env.CLS_ASSISTANT_FRAME_W);
						const width = Number.isFinite(configuredWidth) ? Math.max(320, Math.min(960, configuredWidth)) : 640;
						const image = await intentFrame(a.dir, change.project, time, width);
						const rubric = z.strictObject({ visible: z.boolean(), observation: z.string().max(300) });
						const verdict = await ask(rubric, 'check_edit_frame', [{ role: 'system', content: VISION_GUIDE }, { role: 'user', content: [{ type: 'text', text: change.summaries.join(' ') }, { type: 'image_url', image_url: { url: image } }] }], 170);
						recheckFrame = false;
						// Asked for the first time, a model may turn out not to see at all. Then its answer is a guess.
						if (modelProfile(a.route).vision) {
							if (!verdict.visible) { recheckFrame = true; throw new Error(`Frame review: ${verdict.observation}`); }
							checks.add('Rendered frame review');
						}
					}
					current = change.project;
					ops.push(...change.ops);
					notes.push(...change.notes);
					summaries.push(...change.summaries);
					change.checks.forEach((check) => checks.add(check));
					break;
				} catch (error) {
					if (repairs >= 2) return empty(`Step ${index + 1} (${action}) could not be previewed. ${errorText(error)}`);
					repairs++;
					const clause = clauses.length === names.length ? clauses[index] : a.message;
					const available = intentCandidates(makeIntentContext(current, source, a.time), clause, a.selection, profile.candidateLimit, [action]);
					const single = modelIntentPlan(available.choices, [action], 1);
					const repair = await ask(single, 'repair_edit_step', stageMessages(REPAIR_GUIDE, a.project, `${request}\nFailed step ${JSON.stringify(steps[index])}\nCheck failed: ${errorText(error)}\nCandidates: ${JSON.stringify(available.summary)}`), 420);
					steps[index] = honorRequest(repair.steps[0], clause, available.choices.focusAt, makeIntentContext(current, source, a.time));
				}
			}
		}
		return { reply: summaries.join('. ') + '.', ops, notes, plan: steps, checks: [...checks], summaries, via, ms: Date.now() - start, repairs };
	} catch (error) {
		return empty(`The assistant could not build a checked preview. ${errorText(error).slice(0, 230)}`);
	}
}
