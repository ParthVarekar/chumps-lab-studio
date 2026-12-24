/**
 * Auto Edit: the recording on the timeline becomes an edited video. The work runs on the server in the background; nothing
 * changes before it is finished, and one undo takes all of it back.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEVICE_WORDS as NAMES } from '../../shared/review';
import { aboutStyle, projectStyleProfile, STYLE_CATALOGUE, stylesByFamily } from '../../shared/style';
import { ENERGIES } from './MusicBox';
import { previewOf } from './previews';
import { openReview } from './review';
import { savePref, useEd, useSeq } from './store';
import { Modal, Strip } from './ui';
import { seen, useJob } from './useJob';

interface Report { before: { perMin: number; seconds: number }; after: { perMin: number; seconds: number; flat: number }; shots: { device: string; at: number; end: number; why: string }[]; retakes: string[]; pauses: number; faster: number; saved: number; cuts: number; model: string | null; notes: string[]; kept: number }
const ROUTE = '/api/v2/auto-edit';
const PACES = [['calm', 'Calm', 'Demos and live typing: the screen carries it'], ['normal', 'Normal', 'Explaining something'], ['dense', 'Dense', 'Short, fast videos and openings']] as const;
const CAPTIONS = [['none', 'No captions'], ['line', 'Lines at the bottom'], ['pop', 'A few words at a time'], ['karaoke', 'Words light up as they are said']] as const;
const captionName = (id: string) => (CAPTIONS.find(([k]) => k === id)?.[1] ?? id).toLowerCase(), clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const pref = (k: string, d: string) => { try { const v = localStorage.getItem(`cls.auto.${k}`); return v === null ? d : String(JSON.parse(v)); } catch { return localStorage.getItem(`cls.auto.${k}`) ?? d; } };
const close = () => useEd.setState({ dialog: null });

interface Minds { qwen: { state: 'on' | 'starts' | 'other' | 'missing'; name?: string }; key: string | null; plans: { id: string; name: string; ready: boolean; why?: string }[] | null }
const QWEN = { on: 'It runs on this PC, so nothing leaves it.', starts: 'It runs on this PC, so nothing leaves it. It is started for you, which takes about 20 seconds.', other: 'Another model is loaded on this PC right now. Load a Qwen model first.', missing: 'It is not running on this PC. Start it first, or see Settings > AI models.' };

export const AutoEditDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), project = useEd((s) => s.project), seq = useSeq(), { job: any, busy, bad, says, ...work } = useJob<Report>(ROUTE), job = any?.dir === dir ? any : null, elsewhere = busy && !job;
	const recording = !!seq?.videoTracks.some((t) => t.clips.some((c) => project?.items.find((i) => i.id === c.itemId)?.kind === 'video')), own = project ? projectStyleProfile(project) : null, families = useMemo(() => stylesByFamily(), []);
	const [style, setStyle] = useState(() => (project?.style ? 'current' : seq?.look === 'launch' || !seq ? 'launch-film' : pref('style', 'launch-film'))), [pace, setPace] = useState(() => pref('pace', 'normal')), [captions, setCaptions] = useState(() => pref('captions', 'style')), [music, setMusic] = useState(() => pref('music', 'style'));
	const [tidy, setTidy] = useState(() => ({ pauses: pref('pauses', '1') === '1', retakes: pref('retakes', '1') === '1', faster: pref('faster', '1') === '1' })), [mind, setMind] = useState<'off' | 'qwen' | 'mine'>(() => { const m = pref('mind', ''); return m === 'off' || m === 'mine' ? m : 'qwen'; }), [mine, setMine] = useState(() => pref('mine', '')), [minds, setMinds] = useState<Minds | null>(null), log = useRef<HTMLDivElement>(null);
	const chosen = style === 'current' ? own : STYLE_CATALOGUE.presets[style] ?? null, film = chosen ? previewOf(`style-${chosen.basedOn ?? chosen.id}`) ?? previewOf(`style-${chosen.id}`) : null;
	useEffect(() => seen(ROUTE), [job?.state]);
	useEffect(() => { log.current?.scrollTo({ top: 1e6 }); }, [job?.log?.length]);
	useEffect(() => { let here = true; void fetch('/api/v2/auto-edit/minds', { headers: { 'X-Studio': '1' } }).then((r) => r.json() as Promise<Minds>).then((m) => { if (here && m.qwen) { setMinds(m); if (!['on', 'starts'].includes(m.qwen.state) && !pref('mind', '')) setMind('off'); } }).catch(() => undefined); return () => { here = false; }; }, []);
	const plans = [...(minds?.plans ?? []).filter((p) => p.ready).map((p) => ({ id: p.id, name: p.id === 'codex' ? 'ChatGPT (your Codex sign-in)' : 'Claude (your Claude Code sign-in)' })), ...(minds?.key ? [{ id: 'key', name: `${minds.key} (your key)` }] : [])], chosenPlan = plans.find((p) => p.id === mine)?.id ?? plans[0]?.id ?? minds?.plans?.[0]?.id ?? 'key';
	const other = (minds?.plans ?? []).filter((p) => !p.ready).map((p) => `${p.name}: ${p.why}`).join('. ');
	const missing = [...(minds?.plans ?? []).map((p) => `${p.name}: ${p.why ?? 'ready'}`), minds?.plans ? 'Or add a key in Settings > AI models' : 'Add a key of your own in Settings > AI models'].join('. ') + '.';
	const start = () => {
		for (const [k, v] of Object.entries({ style: style === 'current' ? pref('style', 'launch-film') : style, pace, captions, music, mind, mine: chosenPlan, ...Object.fromEntries(Object.entries(tidy).map(([a, b]) => [a, b ? '1' : '0'])) })) savePref(`auto.${k}`, v);
		void work.start({ dir, style, pace, captions, music, ...tidy, model: mind === 'mine' ? chosenPlan : mind });
	};
	const working = !!job && job.state === 'running', r = job?.state === 'done' ? job.report : undefined, check = (k: keyof typeof tidy, label: string) => <label key={k} className="check"><input type="checkbox" checked={tidy[k]} onChange={(e) => setTidy({ ...tidy, [k]: e.target.checked })} />{label}</label>;
	const facts = r ? [r.saved > 0.4 ? `It is ${Math.round(r.saved)} seconds shorter${r.retakes.length || r.pauses || r.faster ? `: ${[r.retakes.length ? `${many(r.retakes.length, 'sentence')} you said twice` : '', r.pauses ? `${many(r.pauses, 'pause')} out` : '', r.faster ? `${many(r.faster, 'silent part')} faster` : ''].filter(Boolean).join(', ')}` : ''}.` : '', `Something changes ${Math.round(r.after.perMin)} times a minute; before it was ${Math.round(r.before.perMin)}.`, r.kept ? `${many(r.kept, 'clip')} of your own stayed as they were.` : '', r.model ? `${r.model.split(':')[0]} chose the lines that matter.` : 'Fixed rules chose the lines that matter, no model.', r.after.flat ? `In ${many(r.after.flat, 'place')} the picture still stands: the Pacing panel shows where.` : ''].filter(Boolean).join(' ') : '';
	return (
		<Modal title="Auto Edit" onClose={close} width={600} footer={
			<div className="dlg-foot-split">
				{r ? <button className="btn" type="button" data-testid="auto-undo" onClick={() => { void useEd.getState().undo(); work.clear(); }}>Undo all of it</button> : null}
				{job && !working ? <button className="btn" type="button" onClick={work.clear}>Other settings</button> : null}
				<span className="grow" />
				{working ? <button className="btn" type="button" data-testid="auto-stop" onClick={work.stop}>Stop</button> : null}
				{r ? <button className="btn" type="button" data-testid="auto-review" title="Keep each cut, camera move, picture and sound, or take it back" onClick={() => void openReview()}>Go through it</button> : null}
				<button className={`btn${r ? ' primary' : ''}`} type="button" onClick={close}>{working ? 'Go on editing meanwhile' : r ? 'Look at it' : 'Close'}</button>
				{job ? null : <button className="btn primary" type="button" data-testid="auto-start" disabled={!dir || !recording || elsewhere} title={elsewhere ? 'Another project is being edited right now' : undefined} onClick={start}>Edit it</button>}
			</div>}>
			<div className="dlg-form ae">
				{job ? r ? (
					<>
						<div className="ae-step"><b data-testid="auto-step">{many(r.shots.length, 'shot')} in {clock(r.after.seconds)}</b><div>{facts}</div></div>
						<div className="ae-list" data-testid="auto-shots">{r.shots.map((s, i) => <button key={i} type="button" title="Go there" onClick={() => useEd.getState().seek(s.at + 0.6)}><b>{clock(s.at)}</b><span>{NAMES[s.device] ?? s.device.replaceAll('_', ' ')}</span><i>{s.why}</i></button>)}</div>
						<p className="dim">Each of them is a normal clip: click it and change it.</p>
					</>
				) : (
					<div className="ae-step"><b data-testid="auto-step">{working ? job.step : job.state === 'cancelled' ? 'Stopped. Nothing was changed.' : 'That did not work'}</b>{working ? <Strip value={job.progress} label="Auto Edit" /> : null}{bad ? <div className="dlg-error" role="alert">{says}</div> : <div ref={log} className="ae-log">{job.log?.map((l, i) => <div key={i}>{l}</div>)}</div>}</div>
				) : (
					<>
						{recording ? null : <div className="dlg-error">Put a recording on the timeline first.</div>}
						{chosen ? <div className="ae-style" data-testid="auto-style-about">{film ? <img src={film.moving} alt="" /> : <span />}<div><b>{chosen.name}</b><p>{aboutStyle(STYLE_CATALOGUE.presets[chosen.basedOn ?? chosen.id] ?? chosen)}</p></div></div> : null}
						<div className="dlg-grid">
							<span className="dlg-lbl">Style</span>
							<select value={style} aria-label="Style" data-testid="auto-style" onChange={(e) => setStyle(e.target.value)}>{project?.style && own ? <option value="current">{own.name} (this project)</option> : null}{families.map((f) => <optgroup key={f.family} label={f.name}>{f.styles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select>
							<span className="dlg-lbl">Pace</span>
							<div className="pc-seg" role="radiogroup" aria-label="Pace" style={{ justifySelf: 'start' }}>{PACES.map(([id, name, hint]) => <button key={id} type="button" role="radio" aria-checked={pace === id} className={pace === id ? 'on' : ''} title={hint} onClick={() => setPace(id)}>{name}</button>)}</div>
							<span className="dlg-lbl">Captions</span>
							<select value={captions} aria-label="Captions" data-testid="auto-captions" onChange={(e) => setCaptions(e.target.value)}><option value="style">As in the style{chosen ? `: ${captionName(chosen.text.captions.mode)}` : ''}</option>{CAPTIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
							<span className="dlg-lbl">Music</span>
							<select value={music} aria-label="Music" data-testid="auto-music" onChange={(e) => setMusic(e.target.value)}><option value="style">As in the style{chosen ? `: ${chosen.sound.music.presence === 'none' ? 'no music' : chosen.sound.music.mood.replaceAll('-', ' ')}` : ''}</option><option value="none">No music</option>{ENERGIES.map(([id, name, hint]) => <option key={id} value={id}>{name}: {hint.toLowerCase()}</option>)}</select>
						</div>
						<div className="ae-checks">
							{check('pauses', 'Take out pauses while the screen stands still')}
							{check('retakes', 'Take out sentences I said again (“sorry, let me say that again”)')}
							{check('faster', 'Play silent work faster')}
						</div>
						<div className="ae-mind" role="radiogroup" aria-label="Who chooses the lines that matter">
							<span className="dlg-lbl">Who chooses the lines that matter</span>
							{([['off', 'No model', 'Fixed rules choose. The quickest way, and it always works.'], ['qwen', 'Qwen', QWEN[minds?.qwen.state ?? 'on']], ['mine', minds?.plans ? 'My AI plan' : 'My online AI', plans.length ? `What is said in the video is sent there.${other ? ` ${other}.` : ''}` : minds ? missing : '…']] as const).map(([id, name, hint]) => (
								<label key={id} className={`ae-mind-row${mind === id ? ' on' : ''}`}><input type="radio" name="ae-mind" checked={mind === id} disabled={id === 'mine' && !!minds && !plans.length && mind !== 'mine'} data-testid={`auto-mind-${id}`} onChange={() => setMind(id)} /><b>{name}</b><span>{hint}</span>
									{id === 'mine' && plans.length ? <select aria-label="Which one" data-testid="auto-plan" value={chosenPlan} onChange={(e) => { setMine(e.target.value); setMind('mine'); }}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : null}</label>
							))}
						</div>
						<p className="dim">Clips you added yourself stay. The first time, it listens to the recording and reads the screen, which can take as long as the recording is. After that it takes seconds.</p>
						{bad && !elsewhere ? <div className="dlg-error" role="alert">{says}</div> : null}
					</>
				)}
			</div>
		</Modal>
	);
};
