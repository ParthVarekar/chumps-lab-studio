/**
 * Graphics Templates (our animated elements: presets, saved ones, and the AI designer) and the AI Assistant panel.
 * Both only produce ops: elements become component clips; the assistant proposes ops that are previewed live
 * (a ghost of the edit) until you Apply or Discard them.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import type { SeqNote, SeqOp } from '../../../shared/seqops';
import { api, type ElementEntry } from '../../api';
import { ElementThumb } from '../../ui/ElementThumb';
import { Icon } from '../icons';
import { fetchPacksSnapshot, type PacksSnapshotUi } from '../PackPrompt';
import { pickTrack } from '../quick';
import { openReview } from '../review';
import { seqNow, useEd } from '../store';

export function elementClipOps(project: Project, seq: Sequence, at: number, spec: unknown, params: Record<string, unknown>, name: string, seconds = 3): SeqOp[] {
	const { ops, track } = pickTrack(project, seq, at, seconds, 'screen');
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
		const st = useEd.getState();
		if (!seq || !st.project) return;
		const notes = await st.run(elementClipOps(st.project, seq, st.time, e.spec, e.params, e.name, secs), `Add element ${e.name}`);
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
				<textarea placeholder="Describe an animated element, e.g. “a bar chart of 3 loops with labels”" value={brief} rows={2} onChange={(e) => setBrief(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void design(); if (!(e.altKey && e.shiftKey)) e.stopPropagation(); }} />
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
interface AssistantPayload { dir: string; message: string; time: number; selection: string[]; vision: boolean; history: { who: string; text: string }[] }
interface Msg { id: number; who: 'you' | 'ai'; text: string; ops?: SeqOp[]; notes?: SeqNote[]; state?: 'pending' | 'applied' | 'discarded' | 'stale'; via?: string; summaries?: string[]; checks?: string[]; rev?: number; dir?: string; cloudRetry?: AssistantPayload }
let nextId = 1;

export const AssistantPanel: React.FC = () => {
	const [msgs, setMsgs] = useState<Msg[]>([]);
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [vision, setVision] = useState(false);
	const [aiReadiness, setAiReadiness] = useState<PacksSnapshotUi['ai'] | null>(null);
	const [needsSetupHint, setNeedsSetupHint] = useState(false);
	const dir = useEd((s) => s.dir);
	const rev = useEd((s) => s.rev);
	const end = useRef<HTMLDivElement>(null);
	useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);
	useEffect(() => {
		let cancelled = false;
		void fetchPacksSnapshot()
			.then((snap) => {
				if (cancelled) return;
				setAiReadiness(snap.ai);
				setNeedsSetupHint(!snap.ai.configured || snap.ai.mode === 'off');
			})
			.catch(() => undefined);
		return () => { cancelled = true; };
	}, []);
	const submit = async (request: AssistantPayload, route?: 'cloud') => {
		setBusy(true);
		try {
			const r = await fetch('/api/v2/assistant', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, route }) }).then((x) => x.json());
			if (r.error) throw new Error(r.error);
			const current = useEd.getState();
			const stale = current.dir !== request.dir || current.rev !== r.rev;
			const msg: Msg = { id: nextId++, who: 'ai', text: r.reply, ops: r.ops, notes: r.notes, via: r.via, summaries: r.summaries, checks: r.checks, rev: r.rev, dir: request.dir, state: r.ops?.length ? (stale ? 'stale' : 'pending') : undefined,
				cloudRetry: route === undefined && r.retryRoute === 'cloud' && !stale ? request : undefined };
			setMsgs((m) => [...m.map((x) => (x.state === 'pending' ? { ...x, state: 'discarded' as const } : x)), msg]);
			if (r.ops?.length && !stale) current.preview(r.ops);
			if (typeof r.reply === 'string' && /isn't running|not configured|local model|AI model|settings/i.test(r.reply)) {
				setNeedsSetupHint(true);
			}
		} catch (e) {
			const rawMsg = e instanceof Error ? e.message : String(e);
			const cleanMsg = /Traceback \(most recent call last\)/i.test(rawMsg)
				? 'The assistant hit an internal error. See sidecar.log for details.'
				: rawMsg;
			setMsgs((m) => [...m, { id: nextId++, who: 'ai', text: `Couldn't run assistant: ${cleanMsg}` }]);
			setNeedsSetupHint(true);
		}
		setBusy(false);
	};
	const send = () => {
		const st = useEd.getState();
		const message = text.trim();
		if (!dir || !message || busy) return;
		setText('');
		setMsgs((m) => [...m, { id: nextId++, who: 'you', text: message }]);
		void submit({ dir, message, time: st.time, selection: st.selection, vision, history: msgs.slice(-6).map((m) => ({ who: m.who, text: m.text })) });
	};
	const retryWithCloud = (m: Msg) => {
		const current = useEd.getState();
		if (busy || !m.cloudRetry || current.dir !== m.dir || current.rev !== m.rev) return;
		setMsgs((all) => all.map((entry) => entry.id === m.id ? { ...entry, cloudRetry: undefined } : entry));
		void submit(m.cloudRetry, 'cloud');
	};
	/** Applying is left to the review; the proposal here counts as used when it is saved. */
	const goThrough = async (m: Msg) => {
		const st = useEd.getState();
		if (m.dir !== st.dir || m.rev !== st.rev || !m.ops) { setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, state: 'stale' } : x))); return; }
		if (!(await openReview({ ops: m.ops, note: m.text.slice(0, 60) }))) return;
		const stop = useEd.subscribe((s) => { if (s.review) return; stop(); setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, state: s.rev !== m.rev ? 'applied' : 'discarded' } : x))); });
	};
	const decide = async (m: Msg, apply: boolean) => {
		const st = useEd.getState();
		st.preview(null);
		const stale = m.dir !== st.dir || m.rev !== st.rev;
		const saved = apply && !stale && m.ops ? (await st.run(m.ops, `AI: ${m.text.slice(0, 60)}`, 'ai', m.rev)).length > 0 : false;
		setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, state: apply ? (saved ? 'applied' : 'stale') : 'discarded' } : x)));
	};
	return (
		<div className="assistant-panel" onPointerDown={() => useEd.setState({ focus: 'assistant' })}>
			{needsSetupHint ? (
				<div className="as-setup-card" data-testid="assistant-setup-banner">
					<div>
						<b>AI setup needed</b>{' '}
						<span className="dim">
							{aiReadiness?.mode === 'off'
								? 'AI mode is set to Off. Editing continues normally without AI.'
								: 'Connect your local model server (e.g. :8081 / Ollama) or enter an OS-encrypted API key. Editing continues normally without AI.'}
						</span>
					</div>
					<div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
						<button type="button" className="btn" onClick={() => useEd.setState({ dialog: 'settings' })}>Open Settings…</button>
						<button type="button" className="btn" onClick={() => setNeedsSetupHint(false)}>Dismiss</button>
					</div>
				</div>
			) : null}
			<div className="as-msgs">
				{msgs.length === 0 ? <div className="dim as-hint">Describe an edit, such as “Remove the long pauses and add captions.” You can review the preview before applying it.</div> : null}
				{msgs.map((m) => (
					<div key={m.id} className={`as-msg ${m.who}`}>
						{(m.summaries?.length ?? 0) > 1 ? <ol className="as-text" aria-label="Edit plan">{m.summaries?.map((item, i) => <li key={i}>{item}</li>)}</ol> : <div className="as-text">{m.text}</div>}
						{m.ops?.length ? (
							<div className="as-ops">
								<div className="dim">{m.ops.length} change{m.ops.length > 1 ? 's' : ''}{m.notes?.some((n) => !n.ok) ? ` (${m.notes.filter((n) => !n.ok).length} can't apply: ${m.notes.find((n) => !n.ok)?.message})` : ''}</div>
								{m.checks?.length ? <div className="dim">Checked {m.checks.join(' · ')}</div> : null}
								{m.state === 'pending' ? <div className="as-actions"><button className="btn primary" onClick={() => void decide(m, true)}>Apply</button>{(m.summaries?.length ?? 0) > 1 || m.ops.length > 3 ? <button className="btn" data-testid="assistant-review" title="Keep or take back each change" onClick={() => void goThrough(m)}>Review each</button> : null}<button className="btn" onClick={() => void decide(m, false)}>Discard</button></div> : <div className="dim">{m.state === 'applied' ? 'Applied' : m.state === 'stale' ? 'Preview expired. Ask again.' : 'Discarded'}</div>}
							</div>
						) : null}
						{m.cloudRetry && m.dir === dir && m.rev === rev ? (
							<div className="as-ops"><p className="dim">Cloud retry sends this request and relevant project context to the configured provider.</p>
								<button className="btn" disabled={busy} onClick={() => retryWithCloud(m)}>Retry with cloud</button></div>
						) : null}
						{m.via ? <div className="as-via">AI: {m.via}</div> : null}
					</div>
				))}
				{busy ? <div className="as-msg ai dim">Thinking…</div> : null}
				<div ref={end} />
			</div>
			<div className="as-input">
				<textarea rows={2} placeholder="Ask the assistant (Enter to send)" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } if (!(e.altKey && e.shiftKey)) e.stopPropagation(); }} />
				<button className="btn primary" disabled={busy || !text.trim()} onClick={() => void send()}>Send</button>
			</div>
			<label className="dim"><input type="checkbox" checked={vision} onChange={(event) => setVision(event.target.checked)} /> Review rendered frames</label>
		</div>
	);
};
