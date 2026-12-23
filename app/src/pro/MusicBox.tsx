/** Make music for this video: one choice, one button. The work runs in the background; the result is one undo step. */
import React, { useState } from 'react';
import { savePref, useEd } from './store';
import { Modal, Strip } from './ui';
import { useJob } from './useJob';

export const ENERGIES = [['calm', 'Calm', 'Warm chords and a soft pulse'], ['normal', 'Normal', 'Light, and fuller where much happens'], ['driving', 'Driving', 'Fast and full, for short videos']] as const;

export const MusicBox: React.FC = () => {
	const dir = useEd((s) => s.dir), [energy, setEnergy] = useState(() => { try { return localStorage.getItem('cls.music') ?? 'normal'; } catch { return 'normal'; } }), { job, busy, bad, says, ...run } = useJob('/api/v2/score');
	const start = () => { savePref('music', energy); void run.start({ dir, energy }); };
	return (
		<div className="mb-box" data-testid="music-box">
			<b>Music for this video</b>
			<div className="pc-seg" role="radiogroup" aria-label="Kind of music">{ENERGIES.map(([id, name, hint]) => <button key={id} type="button" role="radio" aria-checked={energy === id} className={energy === id ? 'on' : ''} title={hint} disabled={busy} onClick={() => setEnergy(id)}>{name}</button>)}</div>
			{busy ? <button type="button" className="btn" onClick={run.stop}>Stop</button> : <button type="button" className="btn primary" data-testid="music-make" disabled={!dir} onClick={start}>{job?.state === 'done' ? 'Make it again' : 'Make music'}</button>}
			<p className={bad ? 'bad' : 'dim'} data-testid="music-state">{says ?? 'Written for the length and the chapters of your video, quiet under your voice. Made on this PC, yours to use.'}{busy ? <Strip value={job?.progress} label="Making music" /> : null}</p>
		</div>
	);
};
export const MusicDialog: React.FC = () => <Modal title="Music" onClose={() => useEd.setState({ dialog: null })} width={470}><MusicBox /></Modal>;
