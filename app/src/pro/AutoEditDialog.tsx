/**
 * Auto Edit: the recording on the timeline becomes an edited video. The work runs on the server in the background; nothing
 * changes before it is finished, and one undo takes all of it back.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { aboutStyle, projectStyleProfile, STYLE_CATALOGUE, stylesByFamily } from '../../shared/style';
import { ENERGIES } from './MusicBox';
import { previewOf } from './previews';
import { savePref, useEd, useSeq } from './store';
import { Modal } from './ui';

interface Report { before: { perMin: number; seconds: number }; after: { perMin: number; seconds: number; flat: number }; shots: { device: string; at: number; end: number; why: string }[]; retakes: string[]; pauses: number; faster: number; saved: number; cuts: number; model: string | null; notes: string[]; kept: number }
interface Job { jobId: string; dir: string; state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; log: string[]; message?: string; report?: Report }
const post = async <T,>(path: string, body: unknown): Promise<T> => {
	const r = await fetch(path, { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json();
	if (!r.ok || d.error) throw new Error(d.error ?? `HTTP ${r.status}`);
	return d as T;
};
const PACES = [['calm', 'Calm', 'Demos and live typing: the screen carries it'], ['normal', 'Normal', 'Explaining something'], ['dense', 'Dense', 'Short, fast videos and openings']] as const;
const CAPTIONS = [['none', 'No captions'], ['line', 'Lines at the bottom'], ['pop', 'A few words at a time'], ['karaoke', 'Words light up as they are said']] as const;
const captionName = (id: string) => (CAPTIONS.find(([k]) => k === id)?.[1] ?? id).toLowerCase();
/** What a device is called for a person. */
const NAMES: Record<string, string> = { statement: 'Big words', word_illustration: 'Picture on a word', go_to: 'Camera in a frame', zoom_hold: 'Camera', list: 'List', number: 'Big number', chapter: 'Chapter', highlight: 'Outline', recap: 'Recap', stamp: 'Stamp', kinetic_caption: 'Big word', typewriter_title: 'Typed line', tilted_label: 'Label', lower_third: 'Name below', step_badge: 'Step', counter_roll: 'Number', strike_replace: 'Crossed out', toast_card: 'Notice', evidence_card: 'Quote', meme: 'Sticker' };
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const pref = (k: string, d: string) => { try { return localStorage.getItem(`cls.auto.${k}`) ?? d; } catch { return d; } };
let running: string | null = null, finished: Job | null = null;

export const AutoEditDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), project = useEd((s) => s.project), seq = useSeq(), close = () => useEd.setState({ dialog: null });
	const recording = !!seq?.videoTracks.some((t) => t.clips.some((c) => project?.items.find((i) => i.id === c.itemId)?.kind === 'video'));
	const own = project ? projectStyleProfile(project) : null, families = useMemo(() => stylesByFamily(), []);
	const [style, setStyle] = useState(() => (project?.style ? 'current' : seq?.look === 'launch' || !seq ? 'launch-film' : pref('style', 'launch-film')));
	const [pace, setPace] = useState(() => pref('pace', 'normal')), [captions, setCaptions] = useState(() => pref('captions', 'style')), [music, setMusic] = useState(() => pref('music', 'style'));
	const chosen = style === 'current' ? own : STYLE_CATALOGUE.presets[style] ?? null, film = chosen ? previewOf(`style-${chosen.basedOn ?? chosen.id}`) ?? previewOf(`style-${chosen.id}`) : null;
	const [tidy, setTidy] = useState(() => ({ pauses: pref('pauses', '1') === '1', retakes: pref('retakes', '1') === '1', faster: pref('faster', '1') === '1' })), [model, setModel] = useState(() => pref('model', 'auto') === 'auto');
	const [job, setJob] = useState<Job | null>(() => (finished?.dir === dir ? finished : null)), [error, setError] = useState<string | null>(null), logRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!running) return;
		let live = true;
		const tick = async () => {
			if (!live || !running) return;
			try {
				const j = await post<Job>('/api/v2/auto-edit/status', { jobId: running });
				if (!live) return;
				setJob(j);
				if (j.state !== 'running') { running = null; finished = j.state === 'done' ? j : null; return; }
			} catch (e) { running = null; setError(e instanceof Error ? e.message : String(e)); return; }
			setTimeout(() => void tick(), 400);
		};
		void tick();
		return () => { live = false; };
	}, [job?.jobId]);
	useEffect(() => { logRef.current?.scrollTo({ top: 1e6 }); }, [job?.log.length]);
	const start = async () => {
		setError(null); finished = null;
		for (const [k, v] of Object.entries({ style: style === 'current' ? pref('style', 'launch-film') : style, pace, captions, music, model: model ? 'auto' : 'off', ...Object.fromEntries(Object.entries(tidy).map(([a, b]) => [a, b ? '1' : '0'])) })) savePref(`auto.${k}`, v);
		try {
			const { jobId } = await post<{ jobId: string }>('/api/v2/auto-edit', { dir, style, pace, captions, music, ...tidy, model: model ? 'auto' : 'off' });
			running = jobId;
			setJob({ jobId, dir: dir!, state: 'running', step: 'Starting', log: [] });
		} catch (e) { setError(e instanceof Error ? e.message : String(e)); }
	};
	const busy = job?.state === 'running', r = job?.state === 'done' ? job.report : undefined, check = (k: keyof typeof tidy, label: string) => <label key={k} className="dlg-row" style={{ gap: 8 }}><input type="checkbox" checked={tidy[k]} onChange={(e) => setTidy({ ...tidy, [k]: e.target.checked })} /> {label}</label>;
	return (
		<Modal title="Auto Edit" onClose={close} width={600} footer={
			<div className="dlg-foot-split">
				{r ? <button className="btn" type="button" data-testid="auto-undo" onClick={() => { void useEd.getState().undo(); finished = null; setJob(null); }}>Undo the edit</button> : null}
				<span className="grow" />
				{busy ? <button className="btn" type="button" data-testid="auto-stop" onClick={() => void post('/api/v2/auto-edit/cancel', { jobId: job!.jobId })}>Stop</button> : null}
				{r || job?.state === 'failed' || job?.state === 'cancelled' ? <button className="btn" type="button" onClick={() => { finished = null; setJob(null); }}>Change the settings</button> : null}
				<button className={`btn${r ? ' primary' : ''}`} type="button" onClick={close}>{busy ? 'Keep working in the background' : r ? 'Look at it' : 'Close'}</button>
				{busy || r ? null : <button className="btn primary" type="button" data-testid="auto-start" disabled={!dir || !recording} onClick={() => void start()}>Edit it</button>}
			</div>}>
			<div className="dlg-form ae">
				{job ? (
					<>
						<div className="dlg-row"><b data-testid="auto-step">{r ? `${r.shots.length} shots in ${clock(r.after.seconds)}` : job.step}</b></div>
						{r ? (
							<>
								<p className="dim">{[`${Math.round(r.after.perMin)} changes a minute (before: ${Math.round(r.before.perMin)})`, r.saved > 0.4 ? `${r.saved.toFixed(0)} s shorter: ${[r.retakes.length ? `${r.retakes.length} retake${r.retakes.length > 1 ? 's' : ''}` : '', r.pauses ? `${r.pauses} pause${r.pauses > 1 ? 's' : ''} out` : '', r.faster ? `${r.faster} silent part${r.faster > 1 ? 's' : ''} faster` : ''].filter(Boolean).join(', ')}` : '', r.kept ? `${r.kept} of your own clips kept` : '', r.after.flat ? `${r.after.flat} flat stretch${r.after.flat > 1 ? 'es' : ''} left: see the Pacing panel` : ''].filter(Boolean).join('. ')}.</p>
								<div className="ae-list" data-testid="auto-shots">{r.shots.map((s, i) => <button key={i} type="button" title="Go there" onClick={() => useEd.getState().seek(s.at + 0.6)}><b>{clock(s.at)}</b><span>{NAMES[s.device] ?? s.device.replaceAll('_', ' ')}</span><i>{s.why}</i></button>)}</div>
								<p className="dim">Every shot is a normal clip: select one and change it in Effect Controls. One undo takes the whole edit back.</p>
							</>
						) : <div ref={logRef} className="ae-log dim">{job.log.map((l, i) => <div key={i}>{l}</div>)}</div>}
					</>
				) : (
					<>
						{recording ? <p className="dim">Turns the recording on this timeline into an edited video: a strong opening line, a camera that goes to what you talk about, pictures on words, and no dead air. Clips you added yourself stay.</p> : <div className="dlg-error">Put a screen recording on the timeline first.</div>}
						<div className="dlg-grid">
							<span className="dlg-lbl">Style</span>
							<select value={style} data-testid="auto-style" onChange={(e) => setStyle(e.target.value)}>
								{project?.style && own ? <option value="current">{own.name} (this project)</option> : null}
								{families.map((f) => <optgroup key={f.family} label={f.name}>{f.styles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
							</select>
							{chosen ? <><span /><div className="ae-style" data-testid="auto-style-about">{film ? <img src={film.moving} alt="" /> : null}<div><b>{chosen.name}</b><p className="dim">{aboutStyle(STYLE_CATALOGUE.presets[chosen.basedOn ?? chosen.id] ?? chosen)}</p></div></div></> : null}
							<span className="dlg-lbl">Pace</span>
							<div className="pc-seg" role="radiogroup" aria-label="Pace" style={{ justifySelf: 'start' }}>{PACES.map(([id, name, hint]) => <button key={id} type="button" role="radio" aria-checked={pace === id} className={pace === id ? 'on' : ''} title={hint} onClick={() => setPace(id)}>{name}</button>)}</div>
							<span className="dlg-lbl">Captions</span>
							<select value={captions} data-testid="auto-captions" onChange={(e) => setCaptions(e.target.value)}><option value="style">As in the style{chosen ? `: ${captionName(chosen.text.captions.mode)}` : ''}</option>{CAPTIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
							<span className="dlg-lbl">Music</span>
							<select value={music} data-testid="auto-music" onChange={(e) => setMusic(e.target.value)}><option value="style">As in the style{chosen ? `: ${chosen.sound.music.presence === 'none' ? 'no music' : chosen.sound.music.mood.replaceAll('-', ' ')}` : ''}</option><option value="none">No music</option>{ENERGIES.map(([id, name, hint]) => <option key={id} value={id}>{name}: {hint.toLowerCase()}</option>)}</select>
						</div>
						<div className="ae-checks">
							{check('pauses', 'Take out pauses while the screen stands still')}
							{check('retakes', 'Take out sentences I said again (“sorry, let me say that again”)')}
							{check('faster', 'Play silent work faster')}
							<label className="dlg-row" style={{ gap: 8 }}><input type="checkbox" checked={model} onChange={(e) => setModel(e.target.checked)} /> Ask the AI model which lines matter, if one is running</label>
						</div>
						<p className="dim">The first time it also listens and reads the screen, which can take as long as the recording itself. After that it takes seconds.</p>
					</>
				)}
				{job?.state === 'failed' ? <div className="dlg-error">{job.message}</div> : null}
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};
