/**
 * Graphics Templates (our animated elements: presets, saved ones, and the AI designer) and the AI Assistant panel.
 * Both only produce ops: elements become component clips; the assistant proposes ops that are previewed live
 * (a ghost of the edit) until you Apply or Discard them.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { Sequence } from '@cls/engine/src/seq/schema';
import type { SeqNote, SeqOp } from '../../../shared/seqops';
import { api, type ElementEntry } from '../../api';
import { ElementThumb } from '../../ui/ElementThumb';
import { Icon } from '../icons';
import { seqNow, useEd } from '../store';

/** A free video track above V1 at [at, at+len) (a new one is added if none is free). */
export function freeTrack(seq: Sequence, at: number, len: number): { ops: SeqOp[]; track: string } {
	const free = seq.videoTracks.slice(1).find((t) => !t.locked && !t.clips.some((c) => c.start < at + len && c.start + c.duration > at));
	if (free) return { ops: [], track: free.id };
	return { ops: [{ op: 'add_track', kind: 'video' }], track: `V${seq.videoTracks.length + 1}` };
}

export function elementClipOps(seq: Sequence, at: number, spec: unknown, params: Record<string, unknown>, name: string, seconds = 3): SeqOp[] {
	const { ops, track } = freeTrack(seq, at, seconds);
	return [...ops, { op: 'add_clip', track, at, duration: seconds, name: `Element · ${name}`, component: { component: 'Generated', props: { spec, params }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } }];
}

// ------------------------------------------------------------------ Graphics Templates
export const GraphicsTemplates: React.FC = () => {
	const [list, setList] = useState<ElementEntry[]>([]);
	const [q, setQ] = useState('');
	const [brief, setBrief] = useState('');
	const [secs, setSecs] = useState(3);
	const [busy, setBusy] = useState<string | null>(null);
	const dir = useEd((s) => s.dir);
	useEffect(() => { void api.elements().then(setList).catch(() => setList([])); }, []);
	const add = async (e: { spec: unknown; params: Record<string, unknown>; name: string }) => {
		const seq = seqNow();
		if (!seq) return;
		const st = useEd.getState();
		const notes = await st.run(elementClipOps(seq, st.time, e.spec, e.params, e.name, secs), `Add element ${e.name}`);
		const id = notes.find((n) => n.ok && n.id)?.id;
		if (id) useEd.setState({ selection: [id] });
	};
	const design = async () => {
		if (!dir || !brief.trim()) return;
		setBusy('Designing…');
		try {
			const r = await api.design({ dir, brief, time: useEd.getState().time, duration: secs });
			if (r.ok && r.spec) { await add({ spec: r.spec, params: r.params ?? {}, name: r.spec.name ?? brief.slice(0, 30) }); useEd.setState({ status: `${r.say} (${(r.ms / 1000).toFixed(0)} s)` }); setBrief(''); }
			else useEd.setState({ status: r.say });
		} catch (e) { useEd.setState({ status: `Couldn't design it: ${e instanceof Error ? e.message : e}` }); }
		setBusy(null);
	};
	const shown = list.filter((e) => !q || `${e.name} ${e.description} ${e.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
	return (
		<div className="graphics-panel">
			<div className="gt-design">
				<textarea placeholder="Describe an animated element, e.g. “a bar chart of 3 loops with labels”" value={brief} rows={2} onChange={(e) => setBrief(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void design(); e.stopPropagation(); }} />
				<div className="gt-row"><label>Length <input type="number" min={1} max={20} value={secs} onChange={(e) => setSecs(Math.max(1, Number(e.target.value)))} /> s</label><span className="grow" /><button className="btn primary" disabled={!!busy || !brief.trim()} onClick={() => void design()}><Icon name="sparkle" size={13} /> {busy ?? 'Design with AI'}</button></div>
			</div>
			<div className="fx-search"><Icon name="search" size={14} /><input placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} /></div>
			<div className="gt-grid">
				{shown.map((e) => (
					<div key={e.id} className="gt-card" title={`${e.description}\nDrag onto a video track, or double-click to add at the playhead`} draggable
						onDragStart={(ev) => { ev.dataTransfer.setData('application/x-cls-element', JSON.stringify({ spec: e.spec, params: e.params, name: e.name })); ev.dataTransfer.effectAllowed = 'copy'; }}
						onDoubleClick={() => void add({ spec: e.spec, params: e.params, name: e.name })}>
						<div className="gt-thumb"><ElementThumb spec={e.spec} params={e.params} /></div>
						<div className="gt-name">{e.saved ? '★ ' : ''}{e.name}</div>
					</div>
				))}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ AI Assistant
interface Msg { id: number; who: 'you' | 'ai'; text: string; ops?: SeqOp[]; notes?: SeqNote[]; state?: 'pending' | 'applied' | 'discarded'; via?: string }
let nextId = 1;

export const AssistantPanel: React.FC = () => {
	const [msgs, setMsgs] = useState<Msg[]>([]);
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const dir = useEd((s) => s.dir);
	const end = useRef<HTMLDivElement>(null);
	useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
	const send = async () => {
		const st = useEd.getState();
		if (!dir || !text.trim() || busy) return;
		const said = text.trim();
		setText('');
		setMsgs((m) => [...m, { id: nextId++, who: 'you', text: said }]);
		setBusy(true);
		try {
			const r = await fetch('/api/v2/assistant', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir, message: said, time: st.time, selection: st.selection, history: msgs.slice(-6).map((m) => ({ who: m.who, text: m.text })) }) }).then((x) => x.json());
			if (r.error) throw new Error(r.error);
			const msg: Msg = { id: nextId++, who: 'ai', text: r.reply, ops: r.ops, notes: r.notes, via: r.via, state: r.ops?.length ? 'pending' : undefined };
			setMsgs((m) => [...m.map((x) => (x.state === 'pending' ? { ...x, state: 'discarded' as const } : x)), msg]);
			if (r.ops?.length) st.preview(r.ops);
		} catch (e) {
			setMsgs((m) => [...m, { id: nextId++, who: 'ai', text: `Something went wrong: ${e instanceof Error ? e.message : e}` }]);
		}
		setBusy(false);
	};
	const decide = async (m: Msg, apply: boolean) => {
		const st = useEd.getState();
		st.preview(null);
		if (apply && m.ops) await st.run(m.ops, `AI: ${m.text.slice(0, 60)}`, 'ai');
		setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, state: apply ? 'applied' : 'discarded' } : x)));
	};
	return (
		<div className="assistant-panel" onPointerDown={() => useEd.setState({ focus: 'assistant' })}>
			<div className="as-msgs">
				{msgs.length === 0 ? <div className="dim as-hint">Ask for edits in plain words: “cut the silence at the start”, “zoom on the code at 0:12 for 2 seconds”, “add a cross dissolve between every clip on V1”, “make the music duck under the voice”. It sees the frame at the playhead and your selection, and shows the change before you apply it.</div> : null}
				{msgs.map((m) => (
					<div key={m.id} className={`as-msg ${m.who}`}>
						<div className="as-text">{m.text}</div>
						{m.ops?.length ? (
							<div className="as-ops">
								<div className="dim">{m.ops.length} change{m.ops.length > 1 ? 's' : ''}{m.notes?.some((n) => !n.ok) ? ` (${m.notes.filter((n) => !n.ok).length} can't apply: ${m.notes.find((n) => !n.ok)?.message})` : ''}</div>
								{m.state === 'pending' ? <div className="as-actions"><button className="btn primary" onClick={() => void decide(m, true)}>Apply</button><button className="btn" onClick={() => void decide(m, false)}>Discard</button></div> : <div className="dim">{m.state === 'applied' ? 'Applied' : 'Discarded'}</div>}
							</div>
						) : null}
						{m.via ? <div className="as-via">AI: {m.via}</div> : null}
					</div>
				))}
				{busy ? <div className="as-msg ai dim">Thinking…</div> : null}
				<div ref={end} />
			</div>
			<div className="as-input">
				<textarea rows={2} placeholder="Ask the assistant (Enter to send)" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } e.stopPropagation(); }} />
				<button className="btn primary" disabled={busy || !text.trim()} onClick={() => void send()}>Send</button>
			</div>
		</div>
	);
};
