/** Make music for this video: one choice, one button. The work runs in the background; the result is one undo step. */
import React, { useEffect, useState } from 'react';
import { savePref, useEd } from './store';
import { Modal } from './ui';

interface Job { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; message?: string }
const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json();
	if (!r.ok || d.error) throw new Error(d.error ?? `HTTP ${r.status}`);
	return d as T;
};
export const ENERGIES = [['calm', 'Calm', 'Warm chords and a soft pulse'], ['normal', 'Normal', 'Light, and driving where much happens'], ['driving', 'Driving', 'Fast and full, for short videos']] as const;
let running: string | null = null;

export const MusicBox: React.FC = () => {
	const dir = useEd((s) => s.dir), [energy, setEnergy] = useState(() => { try { return localStorage.getItem('cls.music') ?? 'normal'; } catch { return 'normal'; } }), [job, setJob] = useState<Job | null>(null), [error, setError] = useState<string | null>(null);
	useEffect(() => {
		if (!running) return;
		let live = true;
		const tick = async () => {
			if (!live || !running) return;
			try { const j = await post<Job>('/api/v2/score/status', { jobId: running }); if (!live) return; setJob(j); if (j.state !== 'running') { running = null; return; } } catch (e) { running = null; setError(e instanceof Error ? e.message : String(e)); return; }
			setTimeout(() => void tick(), 500);
		};
		void tick();
		return () => { live = false; };
	}, [job?.jobId]);
	const start = async () => {
		setError(null); savePref('music', energy);
		try { const { jobId } = await post<{ jobId: string }>('/api/v2/score', { dir, energy }); running = jobId; setJob({ jobId, dir: dir!, state: 'running', step: 'Starting' }); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
	};
	const busy = job?.state === 'running';
	return (
		<div className="mb-box" data-testid="music-box">
			<b>Music for this video</b>
			<div className="pc-seg" role="radiogroup" aria-label="Kind of music">{ENERGIES.map(([id, name, hint]) => <button key={id} type="button" role="radio" aria-checked={energy === id} className={energy === id ? 'on' : ''} title={hint} disabled={busy} onClick={() => setEnergy(id)}>{name}</button>)}</div>
			{busy ? <button type="button" className="btn" onClick={() => void post('/api/v2/score/cancel', { jobId: job!.jobId })}>Stop</button> : <button type="button" className="btn primary" data-testid="music-make" disabled={!dir} onClick={() => void start()}>{job?.state === 'done' ? 'Make it again' : 'Make music'}</button>}
			<p className={error || job?.state === 'failed' ? 'bad' : 'dim'} data-testid="music-state">{error ?? (job ? job.message ?? `${job.step}${busy ? '…' : '.'}` : 'Written to the length and the chapters of your video, quiet under your voice. Made on this computer, free to use.')}</p>
		</div>
	);
};
export const MusicDialog: React.FC = () => <Modal title="Make Music" onClose={() => useEd.setState({ dialog: null })} width={470}><MusicBox /></Modal>;
