/**
 * Recording: what (the browser or Windows asks for the screen), with which microphone and camera, and what the editor makes of
 * it afterwards. While it runs, a bar with the time stands where the window's own head is.
 */
import React, { useEffect, useRef, useState } from 'react';
import { recordingOps } from '../../../shared/recording';
import type { PointerTrack } from '@cls/engine/src/seq/pointer';
import { api } from '../../api';
import { Icon } from '../icons';
import { resync, savePref, useEd } from '../store';
import { Modal } from '../ui';
import { ownChoice, studio, type Source } from './desktop';
import { canRecord, giveUp, pauseRecording, resumeRecording, startRecording, stopRecording, useRecorder, type Wishes } from './recorder';

const pref = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(`cls.pro.rec.${k}`); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(`cls.pro.rec.${k}`, JSON.stringify(v)); } catch { /* private window */ } };
const clock = (t: number) => { const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
export const recordingName = () => `Recording ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }).replace(':', '-')}`;

/** Takes the finished recording into the project and onto its timeline. */
async function lay(r: NonNullable<Awaited<ReturnType<typeof stopRecording>>>, o: { zooms: boolean; keys: boolean }) {
	const st = useEd.getState(), dir = st.dir!;
	const res = await fetch('/api/v2/import', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, body: JSON.stringify({ dir, paths: r.files.map((f) => f.path) }) }), d = (await res.json()) as { error?: string };
	if (!res.ok) throw new Error(d.error ?? 'the recording could not be imported');
	await resync();
	const project = useEd.getState().project!, of = (kind: string) => { const f = r.files.find((x) => x.kind === kind); return f ? project.items.find((i) => i.path === f.path) : undefined; }, screen = of('screen');
	if (!screen) throw new Error('the recording is not in the project');
	const track = r.pointer ? ((await (await fetch(useEd.getState().assetBase + r.pointer.split('/').map(encodeURIComponent).join('/'))).json().catch(() => null)) as PointerTrack | null) : null;
	if (track) await useEd.getState().run([{ op: 'set_item', id: screen.id, pointer: r.pointer! }], 'Recording');
	const now = useEd.getState().project!, seq = now.sequences.find((s) => s.id === now.activeSequence)!;
	const ops = recordingOps(now, seq.id, { screen: screen.id, camera: of('camera')?.id, sound: of('sound')?.id, track, skip: r.skip, zooms: o.zooms, keys: o.keys, fit: seq.videoTracks.every((t) => !t.clips.length) && seq.audioTracks.every((t) => !t.clips.length), fps: r.fps });
	const notes = await useEd.getState().run(ops, 'Recording', 'ai'), bad = notes.find((n) => !n.ok);
	if (bad) throw new Error(bad.message);
	return { zooms: ops.filter((x) => x.op === 'add_clip' && x.name?.startsWith('Zoom')).length, clicks: r.clicks };
}

/** A recording that was cut off (the power, a crash) lies in the project still. */
interface Left { id: string; started: number; bytes: number }
const ask = async <T,>(method: string, path: string, body?: unknown): Promise<T> => { const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) }), d = (await r.json().catch(() => ({}))) as T & { error?: string }; if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`); return d; };
async function rescue(l: Left) {
	const dir = useEd.getState().dir!;
	await ask('POST', '/api/v2/record/resume', { dir, id: l.id });
	const r = await ask<{ files: { kind: 'screen' | 'camera' | 'sound'; path: string; name: string }[]; pointer: string | null; clicks: number }>('POST', '/api/v2/record/finish', { id: l.id, name: `Recording ${new Date(l.started * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} (saved)`, began: l.started, files: ['screen', 'camera', 'sound'], width: 1920, height: 1080 });
	// Where it began to the hundredth of a second is not known any more, so the pointer could be off: it stays out.
	await lay({ ...r, pointer: null, skip: [0, 0], seconds: 0, fps: 30, width: 0, height: 0 }, { zooms: false, keys: false });
	useEd.setState({ status: 'The recording is saved up to the moment it was cut off' });
}

export async function finish(): Promise<void> {
	const o = { zooms: pref('zooms', true), keys: pref('keys', true) }, r = await stopRecording(recordingName());
	if (!r) return;
	try {
		const made = await lay(r, o);
		useEd.setState({ dialog: null, status: `Recorded ${clock(r.seconds)}.${made.zooms ? ` ${made.zooms} ${made.zooms === 1 ? 'zoom' : 'zooms'} to where you clicked.` : ''}` });
		void api.projects().then((list) => useEd.setState({ projects: list })).catch(() => undefined);
	} catch (e) { useRecorder.setState({ error: `The recording is saved in the project's media folder, but could not be put on the timeline: ${e instanceof Error ? e.message : String(e)}` }); }
}

// The desktop app's small bar: what it shows, and what its buttons do.
if (studio?.recordBar) {
	let shown = '';
	useRecorder.subscribe((s) => { if (s.phase !== 'recording' && s.phase !== 'paused') return; const state = { time: clock(s.seconds), paused: s.phase === 'paused' }, key = JSON.stringify(state); if (key !== shown) { shown = key; studio!.recordBar!(state); } });
	studio.onRecordCommand?.((what) => { if (what === 'stop') void finish(); else if (useRecorder.getState().phase === 'paused') resumeRecording(); else pauseRecording(); });
}

/** Which screen or window, in the desktop app. (A browser has a window of its own for that.) */
const Sources: React.FC<{ list: Source[] | null; pick: (s: Source) => void }> = ({ list, pick }) => (
	<div className="rec-sources" role="group" aria-label="What to record" data-testid="record-sources">
		{!list ? <span className="dim">Looking for screens and windows</span> : [true, false].map((screen) => { const some = list.filter((s) => s.screen === screen); return some.length ? <section key={String(screen)}><h4>{screen ? (some.length > 1 ? 'Screens' : 'Screen') : 'Windows'}</h4><div>{some.map((s) => <button key={s.id} type="button" title={s.name} onClick={() => pick(s)}>{s.picture ? <img src={s.picture} alt="" /> : <span />}<b>{s.name}</b></button>)}</div></section> : null; })}
	</div>
);

/** How loud the chosen microphone is right now. */
const Level: React.FC<{ id: string | null }> = ({ id }) => {
	const bar = useRef<HTMLElement>(null), [bad, setBad] = useState<string | null>(null);
	useEffect(() => {
		setBad(null);
		if (!id) return;
		let on = true, stream: MediaStream | null = null, ctx: AudioContext | null = null, raf = 0;
		void navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((s) => {
			if (!on) { for (const t of s.getTracks()) t.stop(); return; }
			stream = s; ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 1024; ctx.createMediaStreamSource(s).connect(a);
			const data = new Float32Array(1024); let shown = 0;
			const draw = () => { a.getFloatTimeDomainData(data); let top = 0; for (const v of data) top = Math.max(top, Math.abs(v)); shown = Math.max(top, shown * 0.92); if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 + Math.log10(Math.max(1e-3, shown)) / 2.4)).toFixed(3)})`; raf = requestAnimationFrame(draw); };
			draw();
		}).catch((e: Error) => { if (on) setBad(e.name === 'NotAllowedError' ? 'Not allowed. Allow the microphone for this page.' : 'This microphone cannot be used right now.'); });
		return () => { on = false; cancelAnimationFrame(raf); void ctx?.close(); for (const t of stream?.getTracks() ?? []) t.stop(); };
	}, [id]);
	return bad ? <span className="err">{bad}</span> : <span className="rec-level" aria-hidden="true"><i ref={bar} /></span>;
};
const CameraView: React.FC<{ id: string }> = ({ id }) => {
	const v = useRef<HTMLVideoElement>(null), [bad, setBad] = useState(false);
	useEffect(() => {
		let on = true, stream: MediaStream | null = null; setBad(false);
		void navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: 640 } } }).then((s) => { if (!on) { for (const t of s.getTracks()) t.stop(); return; } stream = s; if (v.current) v.current.srcObject = s; }).catch(() => { if (on) setBad(true); });
		return () => { on = false; for (const t of stream?.getTracks() ?? []) t.stop(); };
	}, [id]);
	return bad ? <span className="err">This camera cannot be used right now.</span> : <video ref={v} className="rec-cam" autoPlay muted playsInline />;
};

export const RecordDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), { phase, count, error, what, ownPointer } = useRecorder(), can = canRecord();
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]), [mic, setMic] = useState<string | null>(null), [camera, setCamera] = useState<string | null>(null);
	const [o, setO] = useState(() => ({ pcSound: pref('pcSound', false), fps: pref<30 | 60>('fps', 30), zooms: pref('zooms', true), keys: pref('keys', true), pointer: pref('pointer', true) }));
	const close = () => { if (phase === 'choosing' || phase === 'countdown') return; useEd.setState({ dialog: null }); useRecorder.setState({ error: null }); };
	const look = async () => {
		const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.deviceId && d.deviceId !== 'communications'); setDevices(list);
		const has = (id: string | null) => !!id && list.some((d) => d.deviceId === id);
		setMic((m) => (has(m) ? m : pref('noMic', false) ? null : has(pref('mic', null)) ? pref('mic', null) : list.find((d) => d.kind === 'audioinput')?.deviceId ?? null));
		setCamera((c) => (has(c) ? c : has(pref('camera', null)) ? pref('camera', null) : null));
	};
	useEffect(() => {
		if (!can) return;
		// Before the first yes the browser names no device. Asking once for the microphone brings the names.
		void (async () => { await look(); if (!(await navigator.mediaDevices.enumerateDevices()).some((d) => d.label)) await navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { for (const t of s.getTracks()) t.stop(); }).catch(() => undefined); await look(); })();
		navigator.mediaDevices.addEventListener('devicechange', look); return () => navigator.mediaDevices.removeEventListener('devicechange', look);
	}, []);
	const change = (x: Partial<typeof o>) => { setO((v) => ({ ...v, ...x })); for (const [k, v] of Object.entries(x)) keep(k, v); };
	const [sources, setSources] = useState<Source[] | null | 'none'>('none'), choosing = sources !== 'none';
	const go = async (source?: Source) => {
		if (!dir) return;
		if (ownChoice && !source) { setSources(null); setSources(await studio!.recordSources!().catch(() => [])); return; }
		keep('mic', mic); keep('noMic', mic === null); keep('camera', camera); savePref('recorded', true);
		const w: Wishes = { mic, camera, pcSound: o.pcSound, fps: o.fps, keys: o.keys, pointer: o.pointer };
		if (await startRecording(dir, w, () => void finish(), source)) useEd.setState({ dialog: null, status: 'Recording' });
	};
	const list = (kind: string) => devices.filter((d) => d.kind === kind), busy = phase !== 'off', check = (k: 'pcSound' | 'zooms' | 'keys' | 'pointer', label: string, hint: string, off = false) => <label className="check" title={hint}><input type="checkbox" checked={o[k] && !off} disabled={off || busy} onChange={(e) => change({ [k]: e.target.checked })} />{label}</label>;
	return (
		<Modal title="Record" onClose={close} onEnter={choosing ? undefined : () => void go()} width={choosing ? 760 : 520} footer={<div className="dlg-foot-split"><span className="grow" /><button className="btn" type="button" disabled={busy} onClick={() => (choosing ? setSources('none') : close())}>{choosing ? 'Back' : 'Cancel'}</button>{choosing ? null : <button className="btn primary" type="button" data-testid="record-start" disabled={!can || !dir || busy} onClick={() => void go()}><Icon name="record" size={12} /> {phase === 'choosing' ? 'Choose what to record' : phase === 'countdown' ? `Starts in ${count}` : 'Choose the screen and start'}</button>}</div>}>
			<div className="dlg-form rec">
				{can ? null : <div className="dlg-error">This browser cannot record. Open the editor in Chrome or Edge, or use the desktop app.</div>}
				{error ? <div className="dlg-error" role="alert" data-testid="record-error">{error}</div> : null}
				{phase === 'countdown' ? <div className="rec-count" aria-live="assertive"><b>{count}</b><span>{ownPointer ? `Go to your ${what === 'screen' ? 'program' : 'window'}. Come back here to stop.` : 'Come back here to stop.'}</span></div> : choosing ? <Sources list={sources as Source[] | null} pick={(s) => void go(s)} /> : (
					<>
						<div className="dlg-grid">
							<span className="dlg-lbl">Microphone</span>
							<div className="rec-dev"><select value={mic ?? ''} aria-label="Microphone" data-testid="record-mic" disabled={busy} onChange={(e) => setMic(e.target.value || null)}><option value="">None</option>{list('audioinput').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone'}</option>)}</select>{mic && !busy ? <Level id={mic} /> : null}</div>
							<span className="dlg-lbl">Camera</span>
							<div className="rec-dev"><select value={camera ?? ''} aria-label="Camera" data-testid="record-camera" disabled={busy} onChange={(e) => setCamera(e.target.value || null)}><option value="">None</option>{list('videoinput').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Camera'}</option>)}</select>{camera && !busy ? <CameraView id={camera} /> : null}</div>
							<span className="dlg-lbl">Pictures a second</span>
							<div className="pc-seg" role="radiogroup" aria-label="Pictures a second" style={{ justifySelf: 'start' }}>{([30, 60] as const).map((f) => <button key={f} type="button" role="radio" aria-checked={o.fps === f} className={o.fps === f ? 'on' : ''} disabled={busy} onClick={() => change({ fps: f })}>{f}</button>)}</div>
							<span className="dlg-lbl">Also</span>
							<div className="rec-checks">
								{check('pcSound', 'The sound of the PC', 'What programs play, on a track of its own. In the window that asks for the screen, switch on "Also share system audio".')}
								{check('pointer', 'A smooth pointer', 'The recording is made without the pointer of Windows. The editor draws a larger, calmer one, which you can change afterwards.')}
								{check('zooms', 'Zoom to where I click', 'Every zoom is a clip you can move, change or delete.', !o.pointer)}
								{check('keys', 'Show the shortcuts I press', 'Only keys together with Ctrl, Alt or the Windows key, and F1 to F10. What you type is not noted.', !o.pointer)}
							</div>
						</div>
						<p className="dim">Everything stays on this PC. The moments in which this window was in the picture are left out.</p>
					</>
				)}
			</div>
		</Modal>
	);
};

/** While it records: the time, whether the microphone hears something, pause and stop. */
export const RecordBar: React.FC = () => {
	const dir = useEd((s) => s.dir), [left, setLeft] = useState<Left | null>(null), [busy, setBusy] = useState(false);
	useEffect(() => { setLeft(null); if (dir && useRecorder.getState().phase === 'off') void ask<{ recordings: Left[] }>('GET', `/api/v2/record/left?dir=${encodeURIComponent(dir)}`).then((d) => { if (useEd.getState().dir === dir) setLeft(d.recordings[0] ?? null); }).catch(() => undefined); }, [dir]);
	const { phase, seconds, level, late, error } = useRecorder(), on = phase === 'recording' || phase === 'paused' || phase === 'saving';
	useEffect(() => { if (!on) return; const was = document.title; const t = setInterval(() => { const s = useRecorder.getState(); document.title = `${s.phase === 'paused' ? 'Paused' : '●'} ${clock(s.seconds)}`; }, 500); const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); }; window.addEventListener('beforeunload', stay); return () => { clearInterval(t); document.title = was; window.removeEventListener('beforeunload', stay); }; }, [on]);
	if (error && phase === 'off') return <div className="rec-bar bad" role="alert"><span>{error}</span><button type="button" className="btn" onClick={() => useRecorder.setState({ error: null })}>All right</button></div>;
	if (!on && left) {
		const act = (f: () => Promise<unknown>) => { setBusy(true); void f().then(() => setLeft(null), (e: Error) => { setLeft(null); useRecorder.setState({ error: `The recording could not be saved: ${e.message}` }); }).finally(() => setBusy(false)); };
		return <div className="rec-bar bad" role="alert" data-testid="record-left"><span>A recording of {new Date(left.started * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} was cut off. What there is of it can be saved.</span><span className="grow" /><button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await ask('POST', '/api/v2/record/resume', { dir, id: left.id }); await ask('POST', '/api/v2/record/cancel', { id: left.id }); })}>Throw away</button><button type="button" className="btn" data-testid="record-rescue" disabled={busy} onClick={() => act(() => rescue(left))}>Save it</button></div>;
	}
	if (!on) return null;
	return (
		<div className="rec-bar" role="status" data-testid="record-bar">
			<i className={`rec-dot${phase === 'recording' ? ' on' : ''}`} /><b data-testid="record-time">{phase === 'saving' ? 'Saving the recording' : clock(seconds)}</b>
			{phase === 'saving' ? null : <span className="rec-level" title="Your microphone"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, 1 + Math.log10(Math.max(1e-3, level)) / 2.4))})` }} /></span>}
			{late > 1.5 ? <span className="dim">This PC is {Math.round(late)} s behind. It catches up when you stop.</span> : null}
			<span className="grow" />
			{phase === 'saving' ? null : <>
				<button type="button" className="btn" data-testid="record-discard" onClick={() => void giveUp()}>Throw away</button>
				<button type="button" className="btn" data-testid="record-pause" onClick={phase === 'paused' ? resumeRecording : pauseRecording}>{phase === 'paused' ? 'Go on' : 'Pause'}</button>
				<button type="button" className="btn primary" data-testid="record-stop" onClick={() => void finish()}>Stop</button>
			</>}
		</div>
	);
};
