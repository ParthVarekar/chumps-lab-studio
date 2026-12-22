/** Direct a Film: a brief and the project's pictures in, a finished sequence out. The work runs in the background; closing the dialog does not stop it. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useEd } from './store';
import { Modal } from './ui';

interface Job { jobId: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; log: string[]; message?: string }
const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json();
	if (!r.ok || d.error) throw new Error(d.error ?? `HTTP ${r.status}`);
	return d as T;
};
const LENGTHS = [45, 60, 90, 120, 180, 300];
const label = (s: number) => (s < 60 ? `${s} seconds` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} minute${s > 60 ? 's' : ''}`);
const LEFT: React.CSSProperties = { textAlign: 'left', display: 'block' };
let lastJob: string | null = null;

export const FilmDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), project = useEd((s) => s.project), close = () => useEd.setState({ dialog: null });
	const pictures = useMemo(() => (project?.items ?? []).filter((i) => i.path && (i.kind === 'video' || i.kind === 'image') && !i.path.replace(/\\/g, '/').startsWith('media/film/')).slice(0, 24), [project]);
	const [brief, setBrief] = useState(''), [facts, setFacts] = useState(''), [name, setName] = useState(project?.name?.slice(0, 28) ?? ''), [link, setLink] = useState(''), [seconds, setSeconds] = useState(90), [off, setOff] = useState<string[]>([]);
	const [job, setJob] = useState<Job | null>(null), [error, setError] = useState<string | null>(null), logRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!lastJob) return;
		let live = true;
		const tick = async () => { if (!live || !lastJob) return; try { const j = await post<Job>('/api/v2/film/status', { jobId: lastJob }); if (!live) return; setJob(j); if (j.state !== 'running') { lastJob = null; if (j.state === 'done' && dir) void useEd.getState().open(dir); return; } } catch { lastJob = null; return; } setTimeout(tick, 900); };
		void tick();
		return () => { live = false; };
	}, [job?.jobId]);
	useEffect(() => { logRef.current?.scrollTo({ top: 1e6 }); }, [job?.log.length]);
	const running = job?.state === 'running', ready = brief.trim().length >= 12 && name.trim() && pictures.length > off.length && dir;
	const start = async () => {
		setError(null);
		try {
			const { jobId } = await post<{ jobId: string }>('/api/v2/film', { dir, brief: brief.trim(), facts: facts.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean), seconds, name: name.trim(), link: link.trim() || undefined, items: pictures.filter((p) => !off.includes(p.id)).map((p) => p.id) });
			lastJob = jobId;
			setJob({ jobId, state: 'running', step: 'Starting', log: [] });
		} catch (e) { setError(e instanceof Error ? e.message : String(e)); }
	};
	return (
		<Modal title="Direct a Film" onClose={close} width={560} footer={
			<div className="dlg-foot-split">
				<span className="grow" />
				{running ? <button className="btn" type="button" onClick={() => void post('/api/v2/film/cancel', { jobId: job!.jobId })}>Stop</button> : null}
				<button className="btn" type="button" onClick={close}>{running ? 'Keep working in the background' : 'Close'}</button>
				{running ? null : <button className="btn primary" type="button" data-testid="film-start" disabled={!ready} onClick={() => void start()}>{job ? 'Make another version' : 'Write and build'}</button>}
			</div>}>
			<div className="dlg-form">
				{job ? (
					<>
						<div className="dlg-row"><b data-testid="film-step">{job.step}</b></div>
						<div ref={logRef} style={{ maxHeight: 210, overflow: 'auto', fontSize: 12, lineHeight: 1.55 }} className="dim">{job.log.map((l, i) => <div key={i}>{l}</div>)}</div>
						{job.state === 'done' ? <div className="dim">It is open on the timeline. Every scene is a normal clip: select one and change its text, timing or colours in Effect Controls.</div> : null}
					</>
				) : (
					<>
						<label className="dlg-lbl" style={LEFT} htmlFor="film-brief">What is the film about, and who is it for?</label>
						<textarea id="film-brief" rows={3} autoFocus value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="A launch trailer for my note app, for students who lose their notes." style={{ width: '100%', resize: 'vertical' }} />
						<label className="dlg-lbl" style={LEFT} htmlFor="film-facts">What is it allowed to claim? One fact per line. Numbers that are not here will not be used.</label>
						<textarea id="film-facts" rows={5} value={facts} onChange={(e) => setFacts(e.target.value)} placeholder={'Search finds handwriting\nWorks without internet\nFree for students'} style={{ width: '100%', resize: 'vertical' }} />
						<div className="dlg-grid">
							<span className="dlg-lbl">Name on the end card</span><input value={name} maxLength={28} onChange={(e) => setName(e.target.value)} />
							<span className="dlg-lbl">Where viewers should go</span><input value={link} maxLength={50} placeholder="Optional, e.g. notely.app" onChange={(e) => setLink(e.target.value)} />
							<span className="dlg-lbl">Length</span><select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{LENGTHS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
						</div>
						<span className="dlg-lbl" style={LEFT}>Pictures it may show</span>
						{pictures.length ? <div style={{ maxHeight: 130, overflow: 'auto' }}>{pictures.map((p) => <label key={p.id} className="dlg-row" style={{ gap: 8 }}><input type="checkbox" checked={!off.includes(p.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== p.id) : [...off, p.id])} />{p.name}</label>)}</div> : <div className="dim">Import screenshots or a screen recording first: the film shows your real product.</div>}
						<div className="dim">The film is written, voiced and scored on this computer, and placed in a new sequence. It takes a few minutes.</div>
					</>
				)}
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};
