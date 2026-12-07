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
import { chatJson, lastProvider, unfence, type ChatMessage, type ContentPart } from './llm';
import { frameAt } from './routes2';

const r2 = (n: number) => Math.round(n * 100) / 100;

function describe(p: Project, time: number, selection: string[]): string {
	const s = activeSequence(p);
	const lines: string[] = [];
	const dur = Math.max(0, ...allTracks(s).flatMap((t) => t.clips.map((c) => c.start + c.duration)));
	lines.push(`Sequence "${s.name}" ${s.width}x${s.height} ${s.fps} fps, ${r2(dur)} s long. Playhead ${r2(time)} s.${s.inPoint !== null || s.outPoint !== null ? ` In ${s.inPoint ?? '-'} Out ${s.outPoint ?? '-'}.` : ''}`);
	if (selection.length) lines.push(`Selected clips: ${selection.join(', ')}`);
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
- {"op":"set_transition","id","side":"in"|"out","type","duration"?}  ("in" on the later clip of a cut = transition across that cut)
- {"op":"add_marker","at","name"?,"comment"?,"color"?} | {"op":"set_in_out","in"?,"out"?} | {"op":"set_track","id":"A2","muted"?,"solo"?,"volume"?,"locked"?,"hidden"?}
- {"op":"set_captions","segments":[{"start","end","text"}],"style"?:{"size":54,"color":"#ffffff","position":"bottom"}}  burned-in captions (max ~42 characters per caption)
- {"op":"design_element","brief":"a bar chart of three loops","at","duration"?}  have the element designer draw an animated graphic (charts, icons, diagrams, 3D labels)

A camera push-in on part of the frame: an adjustment layer clip with the "zoom" effect: first {"op":"add_item","item":{"id":"adj1","name":"Adjustment Layer","kind":"adjustment"}} if the project has no adjustment item, then {"op":"add_clip","track":"V3","at","duration","itemId":"adj1","effects":[{"type":"zoom","params":{"to":[x,y,w,h],"inFrames":8,"outFrames":10}}]} with to = region as fractions 0..1 of the frame.
Ducking music under speech: set volume keyframes on the music clip (lower by 12-18 dB where the voice clips play).

Video effects: ${EFFECTS.filter((e) => e.kind === 'video' && !e.fixed).map((e) => `${e.type}(${e.params.map((p) => p.key).join(',')})`).join('; ')}
Audio effects: ${EFFECTS.filter((e) => e.kind === 'audio' && !e.fixed).map((e) => `${e.type}(${e.params.map((p) => p.key).join(',')})`).join('; ')}
Transitions: ${TRANSITIONS.map((t) => `${t.type}${t.kind === 'audio' ? '(audio)' : ''}`).join(', ')}
Never touch locked tracks. Prefer few, precise ops. Don't invent clip or item ids.`;

export async function assistant2(a: { dir: string; project: Project; message: string; time: number; selection: string[]; history?: { who: string; text: string }[] }): Promise<{ reply: string; ops: SeqOp[]; notes: SeqNote[]; via?: string; ms: number }> {
	const t0 = Date.now();
	const ctx = loadContext(a.dir);
	const near = ctx.words.filter((w) => w.end > a.time - 20 && w.start < a.time + 20).map((w) => `[${r2(w.start)}]${w.text}`).join(' ');
	const text = `${describe(a.project, a.time, a.selection)}\n${near ? `Transcript near the playhead: ${near}\n` : ''}${a.history?.length ? `Earlier in this chat:\n${a.history.map((h) => `${h.who}: ${h.text}`).join('\n')}\n` : ''}\nRequest: ${a.message}`;
	const frame = frameAt(a.dir, a.project, a.time);
	const content: ContentPart[] = [{ type: 'text', text }, ...(frame ? [{ type: 'image_url' as const, image_url: { url: frame } }] : [])];
	const messages: ChatMessage[] = [{ role: 'system', content: GUIDE }, { role: 'user', content }];
	let raw: string;
	try {
		raw = await chatJson(messages, { schemaName: 'edit_ops', schema: {}, mode: 'json', maxTokens: 3000, temperature: 0.2, timeoutMs: 90000 });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { reply: msg, ops: [], notes: [], via: 'unavailable', ms: Date.now() - t0 };
	}
	let parsed: { reply?: string; ops?: unknown[] } = {};
	try { parsed = JSON.parse(unfence(raw)); } catch { return { reply: 'The model answered something I could not read. Try rephrasing.', ops: [], notes: [], via: lastProvider(), ms: Date.now() - t0 }; }
	const ops: SeqOp[] = [];
	const dropped: string[] = [];
	for (const o of parsed.ops ?? []) {
		const op = o as { op?: string; brief?: string; at?: number; duration?: number };
		if (op.op === 'design_element') {
			const r = await designElement({ dir: a.dir, brief: String(op.brief ?? ''), time: Number(op.at ?? a.time), duration: Number(op.duration ?? 3), region: null });
			if (r.ok && r.spec) {
				const s = activeSequence(a.project);
				const at = Number(op.at ?? a.time), len = Number(op.duration ?? 3);
				const free = s.videoTracks.slice(1).find((t) => !t.locked && !t.clips.some((c) => c.start < at + len && c.start + c.duration > at));
				if (!free) ops.push({ op: 'add_track', kind: 'video' });
				ops.push({ op: 'add_clip', track: free?.id ?? `V${s.videoTracks.length + 1}`, at, duration: len, name: `Element · ${r.spec.name}`, component: { component: 'Generated', props: { spec: r.spec, params: r.params ?? {} }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } });
			} else dropped.push(`element: ${r.say}`);
			continue;
		}
		const v = SeqOp.safeParse(o);
		if (v.success) ops.push(o as SeqOp); else dropped.push(`${op.op ?? '?'}: ${v.error.issues[0]?.path.join('.')} ${v.error.issues[0]?.message}`);
	}
	const dry = applySeqOps(a.project, ops, 'ai');
	let reply = parsed.reply ?? '';
	if (dropped.length) reply += ` (Skipped ${dropped.length} invalid step${dropped.length > 1 ? 's' : ''}: ${dropped[0]})`;
	return { reply: reply.trim() || 'Done.', ops, notes: dry.notes, via: lastProvider(), ms: Date.now() - t0 };
}
