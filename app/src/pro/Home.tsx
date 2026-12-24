/**
 * The start screen. One thing to do (drop a recording), the projects there are, and for somebody new a drawing of what
 * happens to a recording here. What is dropped becomes a project of its own size, with the recording on its timeline.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, type ProjectInfo } from '../api';
import { openExample } from './example';
import { Icon, Mark } from './icons';
import { KINDS } from './kinds';
import { LicenceButton } from './Licence';
import { canRecord } from './record/recorder';
import { recordingName } from './record/RecordDialog';
import { reveal } from './reveal';
import { kindOf, NOT_USABLE } from '../../shared/media-kinds';
import { arrival, reason, useEd } from './store';
import { useThisPc } from './thisPc';
import { openMenu, Strip } from './ui';

const SHAPES = [{ name: 'Wide', hint: '1920 × 1080, 30 pictures a second', w: 1920, h: 1080, fps: 30 }, { name: 'Wide 4K', hint: '3840 × 2160, 30 pictures a second', w: 3840, h: 2160, fps: 30 }, { name: 'Phone', hint: '1080 × 1920: Shorts, Reels, TikTok', w: 1080, h: 1920, fps: 30 }, { name: 'Square', hint: '1080 × 1080', w: 1080, h: 1080, fps: 30 }];

/** "2026-12-21 14-03-55.mkv" is a poor name for a project; "Recording 21 Dec" is one. */
const nameFor = (file: File) => { const s = file.name.replace(/\.[^.]+$/, '').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim(); return /^[\d\s:-]*$/.test(s) ? `Recording ${new Date(file.lastModified || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : s.slice(0, 60); };
async function newProject(name: string, shape: { w: number; h: number; fps: number }): Promise<string> {
	for (let n = 1; ; n++) try { return (await api.newProject({ name: n > 1 ? `${name} ${n}` : name, width: shape.w, height: shape.h, fps: shape.fps })).dir; } catch (e) { if (n > 30 || !/already exists/i.test(String(e))) throw e; }
}
/** The files go onto the timeline one after the other; the first picture decides the size and speed of the sequence. */
async function lay(files: File[], match: boolean) {
	const ids = await useEd.getState().importFiles(files), st = useEd.getState(), items = ids.map((id) => st.project?.items.find((i) => i.id === id)).filter((i) => !!i), first = items.find((i) => i!.kind === 'video' && i!.width && i!.height);
	if (match && first) await st.run([{ op: 'set_sequence', width: Math.min(7680, Math.round(first.width! / 2) * 2), height: Math.min(4320, Math.round(first.height! / 2) * 2), fps: Math.min(60, Math.max(10, Math.round(first.fps ?? 30))) }], 'Size of the recording');
	let at = 0;
	for (const i of items) { await useEd.getState().run([{ op: 'place', itemId: i!.id, at, mode: 'overwrite', ...(i!.duration ? {} : { duration: 5 }) }], `Add ${i!.name}`); at += i!.duration ?? 5; }
	return !!first;
}

const when = (t: number) => {
	const d = new Date(t), days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	return days <= 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}` : days < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
/** A project without a picture (a film of type and drawings, or an empty one) gets a cover like a card of the launch film. */
const COVERS = ['#ffb224', '#9a8dff', '#ff8ab5', '#ff6a4a', '#3bd9a8', '#56b4ff', '#c9f24f'], coverOf = (name: string) => COVERS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COVERS.length];
const Card: React.FC<{ p: ProjectInfo & { seconds?: number } }> = ({ p }) => {
	const [bare, setBare] = useState(false), open = () => { useEd.setState({ dialog: null }); void useEd.getState().open(p.dir); };
	return (
		<button type="button" className="home-proj" data-testid="home-project" title={p.name.length > 26 ? p.name : undefined} onClick={open} onContextMenu={(e) => openMenu(e, [{ label: 'Open', run: open }, { label: 'Show in Its Folder', run: () => void reveal(`${p.dir}\\studio.json`) }])}>
			<span className="hp-shot" style={bare ? { background: coverOf(p.name) } : undefined}>{bare ? <b>{p.name.replace(/[-_]+/g, ' ')}</b> : <img src={`/poster?dir=${encodeURIComponent(p.dir)}&v=${Math.round(p.modified)}`} alt="" loading="lazy" draggable={false} onError={() => setBare(true)} />}{p.seconds ? <em>{Math.floor(p.seconds / 60)}:{String(Math.floor(p.seconds % 60)).padStart(2, '0')}</em> : null}</span>
			<span className="hp-name">{p.name}</span><span className="hp-when">{when(p.modified)}</span>
		</button>
	);
};

// ------------------------------------------------------------------ what happens to a recording
/** A recording above, the edit made of it below: what is kept is joined by a band, what goes has nowhere to go. */
const Cut: React.FC = () => {
	const W = 860, X = W / 36.6, C = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.color])) as Record<keyof typeof KINDS, string>, INK = '#121316';
	type Part = { a: number; b: number; as: 'keep' | 'pause' | 'again' | 'fast'; say?: string };
	const parts: Part[] = [{ a: 0, b: 5.4, as: 'keep' }, { a: 5.4, b: 8, as: 'pause', say: 'pause' }, { a: 8, b: 13.4, as: 'keep' }, { a: 13.4, b: 18, as: 'again', say: 'said twice' }, { a: 18, b: 23, as: 'keep' }, { a: 23, b: 28.4, as: 'fast', say: 'silent typing' }, { a: 28.4, b: 34, as: 'keep' }, { a: 34, b: 36.6, as: 'pause', say: 'pause' }];
	let to = 0;
	const kept = parts.flatMap((p) => { if (p.as !== 'keep' && p.as !== 'fast') return []; const from = to; to += (p.b - p.a) / (p.as === 'fast' ? 4 : 1); return [{ ...p, x0: from, x1: to }]; });
	const wave = (a: number, b: number, y: number, h: number, quiet = false) => { let d = ''; for (let x = a * X + 3; x < b * X - 3; x += 3) { const v = quiet ? 0.08 : (0.25 + 0.75 * Math.abs(Math.sin(x / 9.7) * Math.sin(x / 31 + 1.3))) * (0.55 + 0.45 * Math.abs(Math.sin(x * 1.7))); d += `M${x.toFixed(1)} ${(y + h * (1 - v)).toFixed(1)}V${y + h}`; } return d; };
	const clip = (x0: number, x1: number, y: number, h: number, color: string, text?: string) => <g key={`${x0}${y}`}><rect x={x0 * X + 0.75} y={y} width={(x1 - x0) * X - 1.5} height={h} rx={3} fill={color} />{text ? <text x={x0 * X + 7} y={y + 14.5} fill={INK}>{text}</text> : null}</g>;
	return (
		<div className="home-cut" aria-hidden="true">
			<svg viewBox={`0 0 ${W} 238`} role="img">
				<defs><pattern id="gone" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#232428" /><rect width="2" height="7" fill="#42454c" /></pattern></defs>
				{kept.map((k) => <path key={k.a} d={`M${k.a * X + 1} 64L${k.b * X - 1} 64L${k.x1 * X - 1} 122L${k.x0 * X + 1} 122z`} fill="#f6f6f2" opacity={0.055} />)}
				{parts.map((p) => p.as === 'keep' ? <g key={p.a}>{clip(p.a, p.b, 18, 46, C.footage)}<path d={wave(p.a, p.b, 36, 25)} stroke={INK} strokeOpacity={0.55} strokeWidth={1.6} /></g> : <g key={p.a}><rect x={p.a * X + 0.75} y={18} width={(p.b - p.a) * X - 1.5} height={46} rx={3} fill={p.as === 'fast' ? '#5a5493' : 'url(#gone)'} />{p.as === 'again' ? <path d={wave(p.a, p.b, 36, 25)} stroke="#909297" strokeWidth={1.6} /> : null}<text x={((p.a + p.b) / 2) * X} y={11} textAnchor="middle" fill="#909297" style={{ fontWeight: 400 }}>{p.say}</text></g>)}
				<text x={0} y={11} fill="#f6f6f2">Your recording</text>
				{clip(0, 2.7, 98, 22, C.words, 'Big line')}{clip(6.1, 8.9, 98, 22, C.pictures, 'Picture')}{clip(9.4, 12.6, 98, 22, C.marks, 'Highlight')}{clip(14.4, 17.1, 98, 22, C.words, 'Number')}{clip(18.8, 22.8, 98, 22, C.pictures, 'Picture')}
				{kept.map((k) => <g key={k.x0}>{clip(k.x0, k.x1, 122, 46, C.footage)}{k.as === 'keep' ? null : <text x={((k.x0 + k.x1) / 2) * X} y={150} textAnchor="middle" fill={INK}>4×</text>}</g>)}
				{clip(0, to, 172, 34, C.voice)}{kept.map((k) => <path key={k.x0} d={wave(k.x0, k.x1, 178, 25, k.as === 'fast')} stroke={INK} strokeOpacity={0.55} strokeWidth={1.6} />)}
				{[0.05, 2.7, 6.1, 9.4, 14.4, 16.6, 18.8].map((x) => <rect key={x} x={x * X + 0.75} y={210} width={9} height={13} rx={2} fill={C.sounds} />)}
				<g fill="#f6f6f2"><rect x={to * X} y={92} width={1.25} height={134} /><text x={to * X + 12} y={150}>Your video</text><text x={to * X + 12} y={167} fill="#909297" style={{ fontWeight: 400 }}>{(36.6 - to).toFixed(0)} seconds shorter</text></g>
			</svg>
		</div>
	);
};
const FirstVideo: React.FC = () => {
	const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), pc = useThisPc();
	return (
		<div className="home-first" data-testid="home-first">
			<h2>Talk while you work. <em>The rest is cut for you.</em></h2>
			<p>Record your screen and explain what you do. Pauses go, sentences you said twice go, the camera moves to what you talk about, and words, pictures and sounds land where you say them. Every one of them stays a clip you can change.</p>
			<Cut />
			<div className="home-try"><button type="button" className="btn primary big" data-testid="home-example" disabled={busy} onClick={() => { setBusy(true); setErr(null); void openExample().catch((e: Error) => setErr(reason(e))).finally(() => setBusy(false)); }}>{busy ? 'Opening…' : 'Try it with an example'}</button><span className="dim">36 seconds of somebody writing a small program.</span></div>
			{err ? <div className="err">{err}</div> : null}
			<ol><li><b>Record</b>Here, or with OBS. If you slip, say “let me say that again” and repeat the sentence.</li><li><b>Drop it here</b>It becomes a project, as large as your recording.</li><li><b>Auto Edit, then your turn</b>Go through the edits, take back what you don’t like, and export.</li></ol>
			{pc.length ? <ul className="home-pc" aria-label="On this PC">{pc.map((x) => <li key={x.name} className={x.ok ? 'ok' : ''}><Icon name={x.ok ? 'check' : 'minus'} size={13} /><b>{x.name}</b><span>{x.say}</span></li>)}</ul> : null}
		</div>
	);
};

export const Home: React.FC<{ overlay?: boolean }> = ({ overlay }) => {
	const projects = useEd((s) => s.projects), uploads = useEd((s) => s.uploads), visible = useMemo(() => (projects ?? []).filter((p) => !/[\\/]_[^\\/]*$/.test(p.dir)), [projects]);
	const [name, setName] = useState(''), [shape, setShape] = useState(0), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [over, setOver] = useState(false), [find, setFind] = useState(''), files = useRef<HTMLInputElement>(null), field = useRef<HTMLInputElement>(null);
	useEffect(() => { void api.projects().then((list) => useEd.setState({ projects: list })).catch((e) => useEd.setState({ status: reason(e) })); if (useEd.getState().dialog === 'new-project') field.current?.focus(); }, []);
	useEffect(() => { if (!overlay) return; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); useEd.setState({ dialog: null }); } }; window.addEventListener('keydown', esc, true); return () => window.removeEventListener('keydown', esc, true); }, [overlay, busy]);
	const make = async (called: string, own: File[], match: boolean) => {
		if (busy) return;
		setBusy(called); setErr(null);
		try {
			const dir = await newProject(called, SHAPES[shape]);
			await useEd.getState().open(dir);
			// The start screen makes way for the editor now; the rest goes on there.
			useEd.setState({ dialog: null });
			void api.projects().then((list) => useEd.setState({ projects: list })).catch(() => undefined);
			if (own.length && (await lay(own, match)) && !useEd.getState().dialog) useEd.setState({ dialog: 'auto-edit' });
		} catch (e) { setErr(reason(e)); }
		setBusy(null);
	};
	const take = (list: FileList | null) => { const all = Array.from(list ?? []), own = all.filter((f) => kindOf(f.name)); if (all.length && !own.length) { setErr(NOT_USABLE); return; } if (own.length) void make(name.trim() || nameFor(own[0]), all, true); }; // (what can't be used among them is named in the Project panel)
	const q = find.trim().toLowerCase(), shown = q ? visible.filter((p) => p.name.toLowerCase().includes(q)) : visible, copying = uploads.find((u) => !u.error);
	return (
		<div className={`home${overlay ? ' overlay' : ''}`} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
			<div className="home-side">
				<div className="home-brand"><Mark size={34} />Chumps Lab Studio</div>
				<button type="button" className={`home-drop${over ? ' over' : ''}${busy ? ' busy' : ''}`} data-testid="home-drop" disabled={!!busy} onClick={() => files.current?.click()}>
					<b>{busy ? busy : over ? 'Let go.' : 'Drop a recording here.'}</b>
					{busy ? <span>{copying ? arrival(copying).say : 'Making the project'}<Strip value={copying ? arrival(copying).share : undefined} /></span> : <span>Or click to choose it. A project is made from it, with everything at its size.</span>}
				</button>
				<input ref={files} type="file" multiple hidden accept="video/*,.mkv,audio/*,image/*" data-testid="home-files" onChange={(e) => { const l = e.target.files; take(l); e.target.value = ''; }} />
				{canRecord() ? <button type="button" className="home-rec" data-testid="home-record" disabled={!!busy} onClick={() => void make(recordingName(), [], false).then(() => { if (useEd.getState().dir) useEd.setState({ dialog: 'record' }); })}><i /><b>Record your screen</b><span>With your voice and camera. Press a shortcut, and the video zooms in where your pointer is.</span></button> : null}
				<div className="home-new">
					<div className="home-h">Or start empty</div>
					<div className="home-shapes" role="radiogroup" aria-label="Shape of the video">{SHAPES.map((s, i) => { const k = 27 / Math.max(s.w, s.h * 1.05); return <button key={s.name} type="button" role="radio" aria-checked={shape === i} className={shape === i ? 'on' : ''} title={s.hint} onClick={() => setShape(i)}><i style={{ width: Math.round(s.w * k) + (s.w > 3000 ? 7 : 0), height: Math.round(s.h * k) + (s.w > 3000 ? 4 : 0) }} />{s.name}</button>; })}</div>
					<div className="home-row"><input ref={field} type="text" className="grow" placeholder="Name of the project" aria-label="Name of the project" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void make(name.trim(), [], false); if (e.key !== 'Escape') e.stopPropagation(); }} /><button type="button" className="btn" data-testid="home-create" disabled={!!busy || !name.trim()} onClick={() => void make(name.trim(), [], false)}>Create</button></div>
					{err ? <div className="dlg-error" role="alert">{err}</div> : null}
				</div>
				<div className="home-links">
					<button type="button" data-testid="home-settings-btn" onClick={() => useEd.setState({ dialog: 'settings' })}>Settings</button>
					<button type="button" onClick={() => window.open(new URL('/help', location.origin).href, '_blank', 'noreferrer')}>Guide</button>
					<button type="button" data-testid="home-notices-btn" onClick={() => useEd.setState({ dialog: 'notices' })}>Licences</button>
					<LicenceButton />
				</div>
			</div>
			<div className="home-main">
				{visible.length ? (
					<>
						<div className="home-top"><span className="home-h">Projects</span>{visible.length > 8 ? <input type="search" placeholder="Find" aria-label="Find a project" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} /> : <span className="grow" />}{overlay ? <button type="button" className="btn" data-testid="home-back" onClick={() => useEd.setState({ dialog: null })}>Back to the edit</button> : null}</div>
						{shown.length ? <div className="home-list">{shown.map((p) => <Card key={p.dir} p={p} />)}</div> : <p className="home-none">No project has “{find.trim()}” in its name.</p>}
					</>
				) : projects ? <FirstVideo /> : null}
			</div>
		</div>
	);
};
