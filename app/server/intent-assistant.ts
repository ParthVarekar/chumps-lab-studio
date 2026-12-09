import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { z } from 'zod';
import { intentDescriptions, intentName, modelIntentPlan, type Intent, type IntentName } from '../shared/intents';
import { seqDuration, type SeqNote, type SeqOp } from '../shared/seqops';
import { loadContext, type Ctx } from './context';
import { intentCandidates, makeIntentContext } from './intent-context';
import { previewIntentStep } from './intent-compiler';
import { chatJson, grammarSchema, modelProfile, unfence, type ChatMessage, type ChatOptions } from './llm';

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
const UNDERSTAND_GUIDE = `Classify the edit request for a video editor. Choose single for one supported action, multi for several, question for an informational request, or impossible when the request cannot be expressed. Return the intent names in requested order, one per required action. A cut alone is cut. A request to remove a span is remove. Removing pauses and adding captions takes two actions, remove_silences then captions. An open-ended request to improve the intro may use a title and a focused zoom. For a question, answer briefly using the project summary. Use only these intent names:\n${catalogue}`;
const PLAN_GUIDE = 'Fill the requested intent steps in order. Copy the exact user text, times and durations. Use given candidate IDs. Use playhead for "here". For "first N seconds" set from to start and until to N. Visual steps use from and until. Pick OCR text visible at the anchor. For an explicit frame location, use the named region: lower right of the frame is region:bottom-right. For a whole-clip blur, use its clip ID and omit timing. Track volume down means negative db. A transition at the start of a track goes on its first clip with side in. For a circle, use highlight style circle. Omit unspecified fields. Return only the planned steps.';
const REPAIR_GUIDE = 'Repair only the failed edit step. Preserve the action and explicit requirements. Use the candidate IDs and validation failure. Return one corrected step.';
const VISION_GUIDE = 'Review the rendered program frame against the one stated request. Say whether the requested result is visible, and give one observable issue if it fails. Geometry overlays that leave the request readable are acceptable.';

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

/** Each call has a small schema. Failed edits are repaired individually and no partial plan is returned. */
export async function runIntentAssistant(a: AssistantRequest, backend: Backend = chatJson): Promise<AssistantResult> {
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
		const jsonSchema = grammarSchema(z.toJSONSchema(schema, { unrepresentable: 'any' }));
		const out = await backend(messages, {
			route: a.route, schemaName: name, schema: jsonSchema, strictSchema: process.env.CLS_ASSISTANT_STRICT === '0' ? undefined : jsonSchema,
			maxTokens, temperature: 0, localEffort: effort, onProvider: (provider) => { via = provider; },
		});
		return schema.parse(JSON.parse(unfence(out)));
	};
	try {
		const understood = await ask(Understand, 'understand_edit', stageMessages(UNDERSTAND_GUIDE, a.project, request), 230);
		if (understood.kind === 'question') return empty(understood.answer ?? 'What would you like to know about this sequence?');
		if (understood.kind === 'impossible' || !understood.intents.length) return empty(understood.answer ?? 'I need a more specific edit to make a preview.', true);
		const names = understood.intents;
		const { choices, summary } = candidatesFor(a.project, names);
		const schema = modelIntentPlan(choices, [...new Set(names)], names.length);
		const task = `${request}\nRequired actions in order: ${names.join(', ')}.\nCandidates: ${JSON.stringify(summary)}`;
		let steps: Intent[];
		let planningError = '';
		for (;;) {
			try {
				const plan = await ask(schema, 'plan_edit', stageMessages(PLAN_GUIDE, a.project, task + planningError));
				if (plan.steps.length !== names.length || plan.steps.some((step, index) => step.intent !== names[index])) throw new Error('The plan did not cover the full request in the expected order.');
				steps = plan.steps;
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
					if (reviewFrames && profile.vision && frames < 3 && ['zoom_on', 'label', 'highlight', 'spotlight', 'blur', 'title', 'lower_third', 'element', 'combo'].includes(action)) {
						frames++;
						recheckFrame = true;
						const { intentFrame } = await import('./intent-frame');
						const place = change.ops.find((op) => op.op === 'add_clip');
						const effect = change.ops.find((op) => op.op === 'add_effect');
						const affected = effect?.op === 'add_effect' ? allTracks(activeSequence(change.project)).flatMap((track) => track.clips).find((clip) => clip.id === effect.ids[0]) : undefined;
						const time = place?.op === 'add_clip' ? place.at + place.duration / 2 : affected ? affected.start + affected.duration / 2 : a.time;
						const configuredWidth = Number(process.env.CLS_ASSISTANT_FRAME_W);
						const width = Number.isFinite(configuredWidth) ? Math.max(320, Math.min(960, configuredWidth)) : 640;
						const image = await intentFrame(a.dir, change.project, time, width);
						const rubric = z.strictObject({ visible: z.boolean(), observation: z.string().max(300) });
						const verdict = await ask(rubric, 'check_edit_frame', [{ role: 'system', content: VISION_GUIDE }, { role: 'user', content: [{ type: 'text', text: change.summaries.join(' ') }, { type: 'image_url', image_url: { url: image } }] }], 170);
						if (!verdict.visible) throw new Error(`Frame review: ${verdict.observation}`);
						recheckFrame = false;
						checks.add('Rendered frame review');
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
					const available = candidatesFor(current, [action]);
					const single = modelIntentPlan(available.choices, [action], 1);
					const repair = await ask(single, 'repair_edit_step', stageMessages(REPAIR_GUIDE, a.project, `${request}\nFailed step ${JSON.stringify(steps[index])}\nCheck failed: ${errorText(error)}\nCandidates: ${JSON.stringify(available.summary)}`), 420);
					steps[index] = repair.steps[0];
				}
			}
		}
		return { reply: summaries.join('. ') + '.', ops, notes, plan: steps, checks: [...checks], summaries, via, ms: Date.now() - start, repairs };
	} catch (error) {
		return empty(`The assistant could not build a checked preview. ${errorText(error).slice(0, 230)}`);
	}
}
