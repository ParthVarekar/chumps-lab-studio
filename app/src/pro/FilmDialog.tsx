/** A film about something: a brief and the project's pictures in, a finished sequence out. It is made in the background. */
import React, { useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';
import { useEd } from './store';
import { Modal, Strip } from './ui';
import { seen, useJob } from './useJob';

const ROUTE = '/api/v2/film', LENGTHS = [45, 60, 90, 120, 180, 300];
const label = (s: number) => (s < 60 ? `${s} seconds` : s % 60 ? `${Math.floor(s / 60)} minute${s >= 120 ? 's' : ''} ${s % 60}` : `${s / 60} minute${s > 60 ? 's' : ''}`);
/** What was typed is still there when the window is opened again. */
const useBrief = create<{ of: string | null; brief: string; facts: string; name: string; link: string; seconds: number; off: string[] }>(() => ({ of: null, brief: '', facts: '', name: '', link: '', seconds: 90, off: [] }));
const close = () => useEd.setState({ dialog: null });

export const FilmDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), project = useEd((s) => s.project), { of, brief, facts, name, link, seconds, off } = useBrief(), { job, busy, bad, says, ...work } = useJob(ROUTE), log = useRef<HTMLDivElement>(null), put = useBrief.setState;
	const pictures = useMemo(() => (project?.items ?? []).filter((i) => i.path && (i.kind === 'video' || i.kind === 'image') && !i.path.replace(/\\/g, '/').startsWith('media/film/')).slice(0, 24), [project?.items]);
	useEffect(() => { if (of !== dir) put({ of: dir, brief: '', facts: '', link: '', off: [], name: project?.name?.slice(0, 28) ?? '' }); }, [dir]);
	useEffect(() => seen(ROUTE), [job?.state]);
	useEffect(() => { log.current?.scrollTo({ top: 1e6 }); }, [job?.log?.length]);
	const ready = brief.trim().length >= 12 && !!name.trim() && pictures.length > off.length && !!dir, start = () => void work.start({ dir, brief: brief.trim(), facts: facts.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean), seconds, name: name.trim(), link: link.trim() || undefined, items: pictures.filter((p) => !off.includes(p.id)).map((p) => p.id) });
	const field = (id: string, text: string, el: React.ReactNode) => <div className="lic-field" key={id}><label htmlFor={id}>{text}</label>{el}</div>;
	return (
		<Modal title="Make a film" onClose={close} width={580} footer={<div className="dlg-foot-split">{job && !busy ? <button className="btn" type="button" onClick={work.clear}>Change the brief</button> : null}<span className="grow" />{busy ? <button className="btn" type="button" onClick={work.stop}>Stop</button> : null}<button className={`btn${job?.state === 'done' ? ' primary' : ''}`} type="button" onClick={close}>{busy ? 'Go on editing meanwhile' : 'Close'}</button>{job ? null : <button className="btn primary" type="button" data-testid="film-start" disabled={!ready} onClick={start}>Write and build it</button>}</div>}>
			<div className="dlg-form ae">
				{job ? <div className="ae-step"><b data-testid="film-step">{job.state === 'done' ? 'Your film is on the timeline' : job.state === 'failed' ? 'That did not work' : job.step}</b>{busy ? <Strip value={job.progress} label="Film" /> : null}{bad ? <div className="dlg-error" role="alert">{says}</div> : null}<div ref={log} className="ae-log">{job.log?.map((l, i) => <div key={i}>{l}</div>)}</div>{job.state === 'done' ? <p className="dim">Every scene is a normal clip: click it and change its words, times and colors.</p> : null}</div> : <>
					{field('film-brief', 'What is it about, and who is it for?', <textarea id="film-brief" rows={3} autoFocus value={brief} onChange={(e) => put({ brief: e.target.value })} placeholder="A trailer for my note app, for students who lose their notes." />)}
					{field('film-facts', 'What may it claim? One fact in each line. It uses no number that is not here.', <textarea id="film-facts" rows={4} value={facts} onChange={(e) => put({ facts: e.target.value })} placeholder={'Search finds handwriting\nWorks without internet\nFree for students'} />)}
					<div className="dlg-grid">
						<label className="dlg-lbl" htmlFor="film-name">Name at the end</label><input id="film-name" type="text" value={name} maxLength={28} onChange={(e) => put({ name: e.target.value })} />
						<label className="dlg-lbl" htmlFor="film-link">Where to go</label><input id="film-link" type="text" value={link} maxLength={50} placeholder="notely.app (or nothing)" onChange={(e) => put({ link: e.target.value })} />
						<label className="dlg-lbl" htmlFor="film-long">Length</label><select id="film-long" value={seconds} onChange={(e) => put({ seconds: Number(e.target.value) })}>{LENGTHS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
					</div>
					<div className="lic-field">Pictures it may show{pictures.length ? <div style={{ maxHeight: 130, overflow: 'auto', color: 'var(--t2)' }}>{pictures.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={!off.includes(p.id)} onChange={(e) => put({ off: e.target.checked ? off.filter((x) => x !== p.id) : [...off, p.id] })} />{p.name}</label>)}</div> : <div>Bring in screenshots or a screen recording first: the film shows the real thing.</div>}</div>
					<p className="dim">It is written, spoken and scored on this PC and becomes a new sequence. That takes a few minutes.</p>
					{bad ? <div className="dlg-error" role="alert">{says}</div> : null}
				</>}
			</div>
		</Modal>
	);
};
