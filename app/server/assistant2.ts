/**
 * The AI assistant for v2 projects: a request in plain words → ops from shared/seqops.ts (the same commands the editor
 * uses). The model sees a compact description of the active sequence, the playhead, the selection, the transcript near
 * the playhead and the frame under it; it answers JSON {reply, ops}. Every op is validated and dry-run before it is
 * returned, so the editor can preview the change and the user decides.
 */
import { EFFECTS, TRANSITIONS } from '@cls/engine/src/seq/defs';
import { activeSequence, allTracks, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, SeqOp, type SeqNote } from '../shared/seqops';
import { loadContext } from './context';
import { designElement } from './elements';
import { z } from 'zod';
import { chatJson, cloudRetryAvailable, grammarSchema, lastProvider, localModelDownMessage, modelProfile, qwenAvailable, startLocalModelInBackground, unfence, usesQwen, warmLocal, withAssistantBudget, type ChatMessage, type ContentPart } from './llm';
import { assistantTimedOut, runIntentAssistant, type AssistantRequest, type AssistantResult } from './intent-assistant';
import { pickTrack } from '../src/pro/quick';
import { styleRequest } from './style-director';

const r2 = (n: number) => Math.round(n * 100) / 100;

// Tuning for the local Qwen4 (app/test/ai-bench.mts): the answer is held to the exact op schema by a grammar, so op names and fields can't
// drift; the frame is attached only when the request is about the picture (Qwen's vision encoder runs on the CPU: ~4-9 s per frame) and at a
// width that still reads screen text; one repair round fixes invalid ops (local requests cost nothing).
// Overrides: CLS_ASSISTANT_EFFORT (off|low|high), CLS_ASSISTANT_STRICT=0, CLS_ASSISTANT_FRAME (auto|always|never), CLS_ASSISTANT_FRAME_W.
const DesignElementOp = z.object({ op: z.literal('design_element'), brief: z.string(), at: z.number().optional(), duration: z.number().optional() });
let opsGrammar: unknown;
const opsSchema = () => (opsGrammar ??= grammarSchema(z.toJSONSchema(z.object({ reply: z.string(), ops: z.array(z.union([...SeqOp.options, DesignElementOp])) }), { unrepresentable: 'any' })));
const EFFORT = (process.env.CLS_ASSISTANT_EFFORT || 'off') as 'off' | 'low' | 'high';
const STRICT = process.env.CLS_ASSISTANT_STRICT !== '0';
const FRAME = process.env.CLS_ASSISTANT_FRAME || 'auto';
const FRAME_W = Number(process.env.CLS_ASSISTANT_FRAME_W || 768);
/** Requests that need to see the picture (where something is, what's on screen). */
const VISUAL = /\b(zoom|highlight|spotlight|circle|arrow|screen|frame|picture|visible|code|button|menu|window|cursor|logo|face|bright|dark|on the left|on the right|upper left|upper right|lower left|lower right)\b/i;

/** The project as text. Only what stays the same between requests (no playhead, no selection): the model server keeps the processed prompt
 *  up to the first character that differs, so this stable part is read once and every later request only pays for what changed. */
function describe(p: Project): string {
	const s = activeSequence(p);
	const lines: string[] = [];
	const dur = Math.max(0, ...allTracks(s).flatMap((t) => t.clips.map((c) => c.start + c.duration)));
	lines.push(`Sequence "${s.name}" ${s.width}x${s.height} ${s.fps} fps, ${r2(dur)} s long.${s.inPoint !== null || s.outPoint !== null ? ` In ${s.inPoint ?? '-'} Out ${s.outPoint ?? '-'}.` : ''}`);
	for (const t of [...s.videoTracks].reverse().concat(s.audioTracks)) {
		const flags = [t.locked ? 'locked' : '', t.hidden ? 'hidden' : '', t.muted ? 'muted' : '', t.solo ? 'solo' : '', t.volume ? `${t.volume}dB` : ''].filter(Boolean).join(',');
		lines.push(`${t.id}${flags ? ` (${flags})` : ''}: ${t.clips.length ? '' : '(empty)'}`);
		for (const c of t.clips) {
			const it = c.itemId ? p.items.find((i) => i.id === c.itemId) : undefined;
			const what = c.component ? `${c.component.component}${c.component.props.text ? ` "${String(c.component.props.text).slice(0, 30)}"` : ''}` : c.graphic ? `graphic[${c.graphic.layers.map((l) => (l.type === 'text' ? `text "${l.text.slice(0, 24)}"` : l.type)).join(', ')}]` : it ? `${it.kind} ${it.name}${it.kind === 'adjustment' ? '' : ` src ${r2(c.srcIn)}`}` : c.name;
			const fx = c.effects.filter((e) => !['motion', 'opacity', 'volume', 'panner'].includes(e.type) || Object.keys(e.params).length).map((e) => e.type + (e.enabled ? '' : '(off)'));
			lines.push(`  ${c.id} ${r2(c.start)}-${r2(c.start + c.duration)} ${what}${c.speed !== 1 ? ` speed ${r2(c.speed * 100)}%` : ''}${c.enabled ? '' : ' DISABLED'}${c.linkId ? ` link ${c.linkId}` : ''}${fx.length ? ` fx[${fx.join(',')}]` : ''}${c.tIn ? ` tIn ${c.tIn.type}` : ''}${c.tOut ? ` tOut ${c.tOut.type}` : ''}${c.meta.audioType ? ` ${c.meta.audioType}` : ''}`);
		}
	}
	if (s.markers.length) lines.push(`Markers: ${s.markers.map((m) => `${m.id}@${r2(m.at)}${m.name ? ` "${m.name}"` : ''}`).join(', ')}`);
	if (s.captionTracks.length) lines.push(`Caption tracks: ${s.captionTracks.map((c) => `${c.id} (${c.segments.length} captions)`).join(', ')}`);
	const items = p.items.filter((i) => i.kind !== 'sequence').slice(0, 40);
	lines.push(`Project items: ${items.map((i) => `${i.id} ${i.kind} "${i.name}"${i.duration ? ` ${r2(i.duration)}s` : ''}`).join('; ')}`);
	return lines.join('\n');
}

const GUIDE = `You are the editing assistant inside a Premiere-style video editor. You change the edit ONLY by returning ops (JSON objects). Times are seconds on the sequence unless said otherwise. Video tracks are V1 (bottom) upward; audio tracks A1 downward. Clip ids are shown in the description.

Answer with JSON: {"reply": "one or two short sentences for the user", "ops": [ ... ]}. If the request is unclear or impossible, reply with a question and "ops": [].

The most useful ops (all fields shown; ? = optional):
- {"op":"place","itemId","at","mode":"overwrite"|"insert","srcIn"?,"srcOut"?,"video"?:"V1","audio"?:"A1"}  put a project item on the timeline (video+audio linked)
- {"op":"add_clip","track":"V2","at","duration","name"?,"itemId"?,"graphic"?:{"layers":[{"id":"t1","type":"text","text":"Hello","x":960,"y":540,"style":{"size":96,"color":"#ffffff","weight":800,"align":"center"}}]},"effects"?:[{"type":"gaussian_blur","params":{"blurriness":20}}]}  titles and shapes are graphic clips (x,y in px of the frame; text x,y = centre)
- {"op":"razor","at","ids"?:[...],"tracks"?:["V1","A1"]}   cut   |  {"op":"delete","ids":[...],"ripple":true|false}
- {"op":"trim","id","edge":"in"|"out","delta","ripple"?} | {"op":"move","ids":[...],"delta","trackDelta"?} | {"op":"lift"|"extract","from","to"}
- {"op":"set_clip","id","enabled"?,"speed"?,"ripple"?,"name"?,"label"?,"audioType"?:"dialogue"|"music"|"sfx"|"ambience"}
- {"op":"add_effect","ids":[...],"type","params"?}  |  {"op":"set_param","id","effect","param","value","at"?}  |  {"op":"remove_effect","id","effect"}
- {"op":"set_keyframes","id","effect","param","keyframes":[{"t":0,"v":100},{"t":1,"v":0}]}   keyframe times are seconds FROM THE CLIP START. Fixed effects every clip has: "motion" (position [x,y] px, scale %, rotation °, anchor [x,y]), "opacity" (opacity %, blend), audio "volume" (level dB, gain dB), "panner" (balance -100..100).
- {"op":"set_transition","id","side":"in"|"out","type","duration"?}  ("in" on the later clip of a cut = transition across that cut; "in" on a clip with nothing before it, e.g. the start of a track = transition in from black; "out" on a clip's tail = transition out to black)
- {"op":"add_marker","at","name"?,"comment"?,"color"?} | {"op":"set_in_out","in"?,"out"?} | {"op":"set_track","id":"A2","muted"?,"solo"?,"volume"?,"locked"?,"hidden"?}
  For the volume of a named audio track, use set_track with the new total dB (the listed track volume is 0 if blank). For one clip, use set_param with effect "volume" and param "level".
- {"op":"set_captions","segments":[{"start","end","text"}],"style"?:{"size":54,"color":"#ffffff","position":"bottom"}}  burned-in captions (max ~42 characters per caption)
- {"op":"design_element","brief":"a bar chart of three loops","at","duration"?}  have the element designer draw an animated graphic (charts, icons, diagrams, 3D labels)

A camera push-in on part of the frame: an adjustment layer clip with the "zoom" effect: first {"op":"add_item","item":{"id":"adj1","name":"Adjustment Layer","kind":"adjustment"}} if the project has no adjustment item, then {"op":"add_clip","track":"V3","at","duration","itemId":"adj1","effects":[{"type":"zoom","params":{"to":[x,y,w,h],"inFrames":8,"outFrames":10}}]} with to = region as fractions 0..1 of the frame.
Ducking music under speech: set volume keyframes on the music clip (lower by 12-18 dB where the voice clips play).

Video effects: ${EFFECTS.filter((e) => e.kind === 'video' && !e.fixed).map((e) => `${e.type}(${e.params.map((p) => p.key).join(',')})`).join('; ')}
Audio effects: ${EFFECTS.filter((e) => e.kind === 'audio' && !e.fixed).map((e) => `${e.type}(${e.params.map((p) => p.key).join(',')})`).join('; ')}
Transitions: ${TRANSITIONS.map((t) => `${t.type}${t.kind === 'audio' ? '(audio)' : ''}`).join(', ')}
Never touch locked tracks. Prefer few, precise ops. Don't invent clip or item ids.
For a new title, choose a visible, unlocked video track clear for the full duration and above all clips at that time. Put its text, name, duration and essential style in one add_clip. Omit unused style fields. A graphic layer id (e.g. t1) belongs only inside its graphic.
When a request is clear, do it, even if it has side effects (a shorter sequence, clips that no longer line up): say so in the reply instead of refusing. Ask a question only when the request is genuinely ambiguous.`;

/**
 * The part of the prompt that doesn't change between requests, as separate messages: the guide (never changes) and the project (changes
 * only when the edit does). The local model server (llama.cpp) saves its state at message boundaries, and Qwen4, a hybrid model, can resume
 * only from such saved points, not from any shared prefix. So the guide is read once per session, the project once per edit, and each request
 * only pays for its own few hundred tokens.
 */
function stableMessages(p: Project): ChatMessage[] {
	return [
		{ role: 'system', content: GUIDE },
		{ role: 'user', content: `THE PROJECT (the current state of the edit; my requests follow)\n${describe(p)}` },
		{ role: 'assistant', content: 'Understood. I have the project. What should I change?' },
	];
}
let used = false;
const warmTimers = new Map<string, ReturnType<typeof setTimeout>>();
/**
 * After an edit, read the new project into the local model's cache in the background (4 s after the last change), so the next request
 * doesn't wait for it. Only once the assistant has been used this session, and only for a local model (the cloud has no such cache).
 */
export function warmAssistant(dir: string, project: Project) {
	if (!used) return;
	clearTimeout(warmTimers.get(dir));
	warmTimers.set(dir, setTimeout(() => { warmTimers.delete(dir); void warmLocal([...stableMessages(project), { role: 'user', content: 'ok' }]); }, 4000));
}

export async function assistant2(a: AssistantRequest): Promise<AssistantResult & { retryRoute?: 'cloud' }> {
	const started = Date.now();
	if (a.route !== 'cloud') await qwenAvailable(); // a model that runs counts, also one nobody entered in the settings
	const local = usesQwen(a.route);
	const unavailable = (): AssistantResult & { retryRoute?: 'cloud' } => {
		const cloud = cloudRetryAvailable();
		const starting = startLocalModelInBackground(); // the user's own launcher, when this PC has one (llm.ts)
		const reply = starting
			? (cloud ? 'The local model is starting (about 10-20 s). Try again in a moment, or retry with the configured cloud model.' : localModelDownMessage())
			: (cloud ? "The local model isn't running. Start it, or try again with the online model." : localModelDownMessage());
		return {
			reply,
			ops: [], notes: [], via: 'unavailable', ms: Date.now() - started,
			...(cloud ? { retryRoute: 'cloud' as const } : {}),
		};
	};
	return withAssistantBudget(async () => {
		// "Make it calmer", "it's for Shorts": that is the style of the video, and works without a model.
		const styled = await styleRequest(a);
		if (styled) return styled;
		if (local && !(await qwenAvailable())) return unavailable();
		// A local request remains local through planning, repair and vision. Cloud retry is a separate user action.
		const request: AssistantRequest = local ? { ...a, route: 'local' } : a;
		const result = await runIntentAssistant(request);
		if (local && result.via === 'unavailable' && !(await qwenAvailable())) return unavailable();
		return result.unsupported && modelProfile(request.route).strength === 'strong' ? rawAssistant2(request) : result;
	}, assistantTimedOut);
}

async function rawAssistant2(a: AssistantRequest): Promise<{ reply: string; ops: SeqOp[]; notes: SeqNote[]; via?: string; ms: number }> {
	const t0 = Date.now();
	const ctx = loadContext(a.dir);
	const near = ctx.words.filter((w) => w.end > a.time - 20 && w.start < a.time + 20).map((w) => `[${r2(w.start)}]${w.text}`).join(' ');
	// What changes per request (playhead, selection, nearby speech, the chat, the request) goes last; see stableMessages().
	const text = `Playhead ${r2(a.time)} s.${a.selection.length ? ` Selected clips: ${a.selection.join(', ')}.` : ''}\n${near ? `Transcript near the playhead: ${near}\n` : ''}${a.history?.length ? `Earlier in this chat:\n${a.history.map((h) => `${h.who}: ${h.text}`).join('\n')}\n` : ''}\nRequest: ${a.message}`;
	const frame = FRAME === 'always' || (FRAME === 'auto' && VISUAL.test(a.message))
		? await import('./intent-frame').then(({ intentFrame }) => intentFrame(a.dir, a.project, a.time, FRAME_W)).catch(() => null)
		: null;
	const content: ContentPart[] = [{ type: 'text', text }, ...(frame ? [{ type: 'image_url' as const, image_url: { url: frame } }] : [])];
	const messages: ChatMessage[] = [...stableMessages(a.project), { role: 'user', content }];
	used = true;
	let raw: string;
	try {
		raw = await chatJson(messages, { route: a.route, schemaName: 'edit_ops', schema: {}, mode: 'json', maxTokens: 3000, temperature: 0.2, timeoutMs: 90000, strictSchema: STRICT ? opsSchema() : undefined, localEffort: EFFORT });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { reply: msg, ops: [], notes: [], via: 'unavailable', ms: Date.now() - t0 };
	}
	let parsed: { reply?: string; ops?: unknown[] } = {};
	try { parsed = JSON.parse(unfence(raw)); } catch { return { reply: 'The model answered something I could not read. Try rephrasing.', ops: [], notes: [], via: lastProvider(), ms: Date.now() - t0 }; }
	// One repair round for a local model (free): ops that fail validation or the dry run go back with the exact errors.
	if (/local/.test(lastProvider())) {
		const problems: string[] = [];
		const good: SeqOp[] = [];
		(parsed.ops ?? []).forEach((o, i) => {
			const op = o as { op?: string };
			if (op.op === 'design_element') return;
			const v = SeqOp.safeParse(o);
			if (!v.success) problems.push(`op ${i + 1} (${op.op ?? '?'}): ${v.error.issues.slice(0, 2).map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
			else good.push(o as SeqOp);
		});
		applySeqOps(a.project, good, 'ai').notes.forEach((n, i) => { if (!n.ok) problems.push(`op "${good[i]?.op}": ${n.message}`); });
		if (problems.length) {
			try {
				const again = await chatJson([...messages, { role: 'assistant', content: raw }, { role: 'user', content: `These ops can't be applied:\n${problems.slice(0, 6).map((p) => `- ${p}`).join('\n')}\nUse only ids and tracks from the description. Answer again with the full corrected JSON {"reply", "ops"}.` }], { route: a.route, schemaName: 'edit_ops', schema: {}, mode: 'json', maxTokens: 3000, temperature: 0.2, timeoutMs: 90000, strictSchema: STRICT ? opsSchema() : undefined, localEffort: EFFORT === 'off' ? 'low' : EFFORT });
				parsed = JSON.parse(unfence(again));
			} catch { /* keep the first answer; its valid ops still go through */ }
		}
	}
	const ops: SeqOp[] = [];
	const dropped: string[] = [];
	for (const o of parsed.ops ?? []) {
		const op = o as { op?: string; brief?: string; at?: number; duration?: number };
		if (op.op === 'design_element') {
			const r = await designElement({ dir: a.dir, brief: String(op.brief ?? ''), time: Number(op.at ?? a.time), duration: Number(op.duration ?? 3), region: null, route: a.route });
			if (r.ok && r.spec) {
				const s = activeSequence(a.project);
				const at = Number(op.at ?? a.time), len = Number(op.duration ?? 3);
				const placement = pickTrack(a.project, s, at, len, 'screen');
				ops.push(...placement.ops, { op: 'add_clip', track: placement.track, at, duration: len, name: `Element · ${r.spec.name}`, component: { component: 'Generated', props: { spec: r.spec, params: r.params ?? {} }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } });
			} else dropped.push(`element: ${r.say}`);
			continue;
		}
		const v = SeqOp.safeParse(o);
		if (v.success) ops.push(o as SeqOp); else dropped.push(`${op.op ?? '?'}: ${v.error.issues[0]?.path.join('.')} ${v.error.issues[0]?.message}`);
	}
	const dry = applySeqOps(a.project, ops, 'ai');
	const notes = dry.notes.filter((n) => {
		if (!n.ok) dropped.push(`${n.op.op}: ${n.message}`);
		return n.ok;
	});
	let reply = parsed.reply ?? '';
	if (dropped.length) reply += ` (Skipped ${dropped.length} invalid step${dropped.length > 1 ? 's' : ''}: ${dropped[0]})`;
	return { reply: reply.trim() || 'Done.', ops: notes.map((n) => n.op), notes, via: lastProvider(), ms: Date.now() - t0 };
}
