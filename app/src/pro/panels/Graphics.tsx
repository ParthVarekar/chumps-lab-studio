/**
 * Graphics (moving drawings: ready ones, saved ones, and those drawn from a description) and the Assistant. Both only
 * produce ops. What the assistant proposes is shown on the timeline at once and saved when somebody says so.
 */
import React, { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import type { SeqNote, SeqOp } from '../../../shared/seqops';
import { api, type ElementEntry } from '../../api';
import { ElementThumb } from '../../ui/ElementThumb';
import { Icon } from '../icons';
import { fetchPacksSnapshot, type PacksSnapshotUi } from '../PackPrompt';
import { pickTrack } from '../quick';
import { openReview } from '../review';
import { openSettings } from '../Settings';
import { reason, seqNow, useEd } from '../store';
import { Strip } from '../ui';

export function elementClipOps(project: Project, seq: Sequence, at: number, spec: unknown, params: Record<string, unknown>, name: string, seconds = 3): SeqOp[] {
	const { ops, track } = pickTrack(project, seq, at, seconds, 'screen');
	return [...ops, { op: 'add_clip', track, at, duration: seconds, name: `Element · ${name}`, component: { component: 'Generated', props: { spec, params }, box: { x: 38, y: 26, w: 24, h: 42.7, rotation: 0 }, space: 'screen', enter: { preset: 'pop', direction: 'center', durationFrames: 8 }, exit: { preset: 'scale-out', durationFrames: 5 } } }];
}

// ------------------------------------------------------------------ graphics
export const GraphicsTemplates: React.FC = () => {
	const [list, setList] = useState<ElementEntry[]>([]), [q, setQ] = useState(''), [brief, setBrief] = useState(''), [secs, setSecs] = useState(3), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), dir = useEd((s) => s.dir), long = Math.min(20, Math.max(1, Number.isFinite(secs) ? secs : 3));
	useEffect(() => { void api.elements().then(setList).catch(() => setList([])); }, []);
	const add = async (e: { spec: unknown; params: Record<string, unknown>; name: string }) => { const seq = seqNow(), st = useEd.getState(); if (!seq || !st.project) return; const notes = await st.run(elementClipOps(st.project, seq, st.time, e.spec, e.params, e.name, long), `Add ${e.name}`), id = notes.find((n) => n.ok && n.id)?.id; if (id) useEd.setState({ selection: [id] }); };
	const design = async () => {
		if (!dir || !brief.trim() || busy) return;
		setBusy(true); setErr(null);
		try { const r = await api.design({ dir, brief, time: useEd.getState().time, duration: long }); if (r.ok && r.spec) { await add({ spec: r.spec, params: r.params ?? {}, name: r.spec.name ?? brief.slice(0, 30) }); useEd.setState({ status: r.say }); setBrief(''); } else setErr(r.say); } catch (e) { setErr(reason(e)); }
		setBusy(false);
	};
	const t = q.trim().toLowerCase(), shown = list.filter((e) => !t || `${e.name} ${e.description} ${e.tags.join(' ')}`.toLowerCase().includes(t));
	return (
		<div className="graphics-panel">
			<div className="gt-design">
				<textarea aria-label="What to draw" placeholder="Describe a graphic: a bar chart of 12, 40 and 95 with names under the bars" value={brief} rows={2} onChange={(e) => setBrief(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void design(); } if (!(e.altKey && e.shiftKey)) e.stopPropagation(); }} />
				<div className="gt-row"><label>For<input type="number" min={1} max={20} value={Number.isFinite(secs) ? secs : ''} aria-label="Seconds" onChange={(e) => setSecs(e.target.valueAsNumber)} />seconds</label><span className="grow" /><button type="button" className="btn primary" disabled={busy || !brief.trim() || !dir} onClick={() => void design()}>{busy ? 'Drawing…' : 'Draw it'}</button></div>
				{busy ? <Strip label="Drawing" /> : null}
				{err ? <div className="dlg-error" role="alert">{err}</div> : null}
			</div>
			<div className="fx-search"><Icon name="search" size={13} /><input type="search" placeholder="Find a graphic" aria-label="Find a graphic" value={q} onChange={(e) => setQ(e.target.value)} /></div>
			<div className="gt-grid">
				{shown.map((e) => <div key={e.id} className="gt-card" title={`${e.description}\nDrag it onto a track, or double-click to add it at the playhead.`} draggable onDragStart={(ev) => { ev.dataTransfer.setData('application/x-cls-element', JSON.stringify({ spec: e.spec, params: e.params, name: e.name })); ev.dataTransfer.effectAllowed = 'copy'; }} onDoubleClick={() => void add({ spec: e.spec, params: e.params, name: e.name })}><div className="gt-thumb"><ElementThumb spec={e.spec} params={e.params} /></div><div className="gt-name">{e.name}</div></div>)}
			</div>
			{list.length && !shown.length ? <div className="panel-empty">Nothing here is called that. Describe it above and it is drawn for you.</div> : null}
		</div>
	);
};

// ------------------------------------------------------------------ assistant
interface AssistantPayload { dir: string; message: string; time: number; selection: string[]; vision: boolean; history: { who: string; text: string }[] }
interface Msg { id: number; who: 'you' | 'ai'; text: string; ops?: SeqOp[]; notes?: SeqNote[]; state?: 'pending' | 'applied' | 'discarded' | 'stale'; via?: string; summaries?: string[]; checks?: string[]; rev?: number; dir?: string; cloudRetry?: AssistantPayload; bad?: boolean }
let nextId = 1;
/** The conversation outlives the panel: another tab or workspace in between must not end it. One per project. */
const useTalk = create<{ all: Record<string, Msg[]>; busy: string | null }>(() => ({ all: {}, busy: null }));
const talk = (dir: string, by: (m: Msg[]) => Msg[]) => useTalk.setState((s) => ({ all: { ...s.all, [dir]: by(s.all[dir] ?? []) } }));
const NONE: Msg[] = [], TRIES = ['Take out the long pauses', 'Zoom in when I open the settings', 'Put captions on the first minute', 'Make the music quieter while I speak'];

async function send(request: AssistantPayload, route?: 'cloud'): Promise<void> {
	useTalk.setState({ busy: request.dir });
	try {
		const r = await fetch('/api/v2/assistant', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, route }) }).then((x) => x.json());
		if (r.error) throw new Error(r.error);
		const now = useEd.getState(), stale = now.dir !== request.dir || now.rev !== r.rev;
		talk(request.dir, (m) => [...m.map((x) => (x.state === 'pending' ? { ...x, state: 'discarded' as const } : x)), { id: nextId++, who: 'ai', text: r.reply, ops: r.ops, notes: r.notes, via: r.via, summaries: r.summaries, checks: r.checks, rev: r.rev, dir: request.dir, state: r.ops?.length ? (stale ? 'stale' : 'pending') : undefined, cloudRetry: route === undefined && r.retryRoute === 'cloud' && !stale ? request : undefined }]);
		if (r.ops?.length && !stale) now.preview(r.ops);
	} catch (e) { const m = reason(e); talk(request.dir, (all) => [...all, { id: nextId++, who: 'ai', bad: true, text: /Traceback/i.test(m) ? 'It stopped with an error. The details are in logs/sidecar.log.' : m }]); }
	useTalk.setState({ busy: null });
}

export const AssistantPanel: React.FC = () => {
	const dir = useEd((s) => s.dir), rev = useEd((s) => s.rev), msgs = useTalk((s) => (dir ? s.all[dir] : undefined)) ?? NONE, busy = useTalk((s) => !!s.busy), [text, setText] = useState(''), [vision, setVision] = useState(false), [ai, setAi] = useState<PacksSnapshotUi['ai'] | null>(null), [hidden, setHidden] = useState(false), end = useRef<HTMLDivElement>(null), dialog = useEd((s) => s.dialog);
	useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy]);
	// Asked again when the settings are closed: that is where a model is chosen.
	useEffect(() => { if (dialog) return; let here = true; void fetchPacksSnapshot().then((s) => { if (here) setAi(s.ai); }).catch(() => undefined); return () => { here = false; }; }, [dialog]);
	const off = !!ai && (!ai.configured || ai.mode === 'off'), put = (id: number, by: Partial<Msg>) => dir && talk(dir, (all) => all.map((x) => (x.id === id ? { ...x, ...by } : x)));
	const ask = (said: string) => { const st = useEd.getState(), message = said.trim(); if (!dir || !message || busy) return; setText(''); st.preview(null); talk(dir, (m) => [...m, { id: nextId++, who: 'you', text: message }]); void send({ dir, message, time: st.time, selection: st.selection, vision, history: msgs.slice(-6).map((m) => ({ who: m.who, text: m.text })) }); };
	/** Going through it one by one is the review's work; here the proposal counts as used once something of it is saved. */
	const goThrough = async (m: Msg) => { const st = useEd.getState(); if (m.dir !== st.dir || m.rev !== st.rev || !m.ops) { put(m.id, { state: 'stale' }); return; } if (!(await openReview({ ops: m.ops, note: m.text.slice(0, 60) }))) return; const stop = useEd.subscribe((s) => { if (s.review) return; stop(); put(m.id, { state: s.rev !== m.rev ? 'applied' : 'discarded' }); }); };
	const decide = async (m: Msg, yes: boolean) => { const st = useEd.getState(), stale = m.dir !== st.dir || m.rev !== st.rev; st.preview(null); put(m.id, { state: yes ? (stale || !m.ops ? 'stale' : 'applied') : 'discarded' }); if (yes && !stale && m.ops && !(await st.run(m.ops, `AI: ${m.text.slice(0, 60)}`, 'ai', m.rev)).length) put(m.id, { state: 'stale' }); };
	const said = { applied: 'Done.', discarded: 'Not used.', stale: 'The timeline has changed since. Ask again.' };
	return (
		<div className="assistant-panel" onPointerDown={() => useEd.setState({ focus: 'assistant' })}>
			{off && !hidden ? <div className="as-setup-card" data-testid="assistant-setup-banner">{ai?.mode === 'off' ? 'The assistant is switched off. Everything else works without it.' : 'The assistant needs a language model: one that runs on this PC, or a key for one on the internet. Everything else works without it.'}<div style={{ display: 'flex', gap: 6, marginTop: 8 }}><button type="button" className="btn mini" onClick={() => openSettings('ai')}>Choose one…</button><button type="button" className="btn mini" onClick={() => setHidden(true)}>Later</button></div></div> : null}
			<div className="as-msgs" role="log">
				{msgs.length ? null : <div className="as-hint"><h3>Say what you want changed.</h3>You see it on the timeline before anything is saved.<div className="as-tries">{TRIES.map((t) => <button key={t} type="button" disabled={!dir || busy} onClick={() => ask(t)}>{t}</button>)}</div></div>}
				{msgs.map((m) => { const bad = m.notes?.filter((n) => !n.ok) ?? []; return (
					<div key={m.id} className={`as-msg ${m.who}`}>
						{(m.summaries?.length ?? 0) > 1 ? <ol className="as-text" aria-label="What would change">{m.summaries!.map((x, i) => <li key={i}>{x}</li>)}</ol> : <div className={`as-text${m.bad ? ' err' : ''}`}>{m.text}</div>}
						{m.ops?.length ? <div className="as-ops">
							{bad.length ? <div className="dim">{bad.length === 1 ? 'One change' : `${bad.length} changes`} would not work: {bad[0].message}</div> : null}
							{m.checks?.length ? <div className="dim">Checked: {m.checks.join(', ')}</div> : null}
							{m.state === 'pending' ? <div className="as-actions"><button type="button" className="btn primary" onClick={() => void decide(m, true)}>Apply</button>{(m.summaries?.length ?? 0) > 1 || m.ops.length > 3 ? <button type="button" className="btn" data-testid="assistant-review" title="Keep some of it and leave the rest" onClick={() => void goThrough(m)}>One by one</button> : null}<button type="button" className="btn" onClick={() => void decide(m, false)}>Discard</button></div> : <div className="dim">{said[m.state ?? 'applied']}</div>}
						</div> : null}
						{m.cloudRetry && m.dir === dir && m.rev === rev ? <div className="as-ops"><p className="dim">The model on the internet may do better. It would get this request and what it needs to know about the project.</p><div className="as-actions"><button type="button" className="btn" disabled={busy} onClick={() => { const again = m.cloudRetry!; put(m.id, { cloudRetry: undefined }); void send(again, 'cloud'); }}>Ask it</button></div></div> : null}
						{m.via ? <div className="as-via">{m.via}</div> : null}
					</div>
				); })}
				{busy ? <div className="as-msg ai dim">Working it out<Strip label="Working it out" /></div> : null}
				<div ref={end} />
			</div>
			<div className="as-input"><textarea rows={2} aria-label="What should change" placeholder="What should change?" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text); } if (!(e.altKey && e.shiftKey)) e.stopPropagation(); }} /><button type="button" className="btn primary" disabled={busy || !text.trim() || !dir} onClick={() => ask(text)}>Send</button></div>
			<label className="as-opt dim" title="Slower. It draws pictures of the result and corrects itself."><input type="checkbox" checked={vision} onChange={(e) => setVision(e.target.checked)} />Let it look at the result first</label>
		</div>
	);
};
