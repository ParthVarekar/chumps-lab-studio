/** The windows over the editor, chosen by `useEd().dialog`. The larger ones have files of their own. */
import React, { useEffect, useMemo, useState } from 'react';
import type { Clip, Marker, Track } from '@cls/engine/src/seq/schema';
import { refreshOps } from '../../shared/scenes';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { placeWords } from '../../shared/transcript';
import { editFromSource, newSyntheticItem } from './actions';
import { AutoEditDialog } from './AutoEditDialog';
import { RecordDialog } from './record/RecordDialog';
import { COMMANDS, PANELS, type Command } from './commands';
import { FilmDialog } from './FilmDialog';
import { Icon, Mark } from './icons';
import { MARKER_COLORS, MARKER_NAMES } from './kinds';
import { LicenceDialog } from './Licence';
import { MusicDialog } from './MusicBox';
import { peaksOf, type PeakData } from './panels/media';
import { ReframeDialog } from './ReframeDialog';
import { FirstRunStorageDialog, NoticesDialog, SettingsDialog } from './Settings';
import { findClip, get2, itemById, parseTc, reason, tc, useEd, useProject, useSeq, type SystemHardware } from './store';
import { useThisPc } from './thisPc';
import { Modal, Swatch } from './ui';

const close = () => useEd.setState({ dialog: null, fitClip: null });
const between = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export const Dialogs: React.FC = () => {
	const dialog = useEd((s) => s.dialog);
	switch (dialog) {
		case 'new-sequence': return <SequenceDialog key="new" fresh />;
		case 'sequence-settings': return <SequenceDialog key="now" />;
		case 'speed': return <SpeedDialog />;
		case 'gain': return <GainDialog />;
		case 'marker': return <MarkerDialog />;
		case 'fit-clip': return <FitClipDialog />;
		case 'add-tracks': return <AddTracksDialog />;
		case 'new-bin': return <NewBinDialog />;
		case 'new-item': return <NewItemDialog />;
		case 'shortcuts': return <ShortcutsDialog />;
		case 'about': return <AboutDialog />;
		case 'settings': return <SettingsDialog />;
		case 'first-run': return <FirstRunStorageDialog />;
		case 'notices': return <NoticesDialog />;
		case 'music': return <MusicDialog />;
		case 'reframe': return <ReframeDialog />;
		case 'auto-edit': return <AutoEditDialog />;
		case 'record': return <RecordDialog />;
		case 'film': return <FilmDialog />;
		case 'licence': return <LicenceDialog />;
		default: return null;
	}
};

// ------------------------------------------------------------------ the shape most of them have
/** A form with one thing to do. `onOk` returns what went wrong, or nothing when it is done and the window can close. */
const Form: React.FC<{ title: string; ok: string; width?: number; disabled?: boolean; left?: React.ReactNode; onOk: () => Promise<string | null> | string | null; children: React.ReactNode }> = ({ title, ok, width = 420, disabled, left, onOk, children }) => {
	const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
	const go = async () => { if (busy || disabled) return; setBusy(true); let bad: string | null; try { bad = await onOk(); } catch (e) { bad = reason(e); } setBusy(false); if (bad) setErr(bad); else if (bad === null) close(); };
	return (
		<Modal title={title} onClose={close} onEnter={() => void go()} width={width} footer={<div className="dlg-foot-split">{left}<span className="grow" /><button type="button" className="btn" onClick={close}>Cancel</button><button type="button" className="btn primary" data-testid="dialog-ok" disabled={busy || disabled} onClick={() => void go()}>{ok}</button></div>}>
			<div className="dlg-form">{children}{err ? <div className="dlg-error" role="alert">{err}</div> : null}</div>
		</Modal>
	);
};
const Nothing: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => <Modal title={title} onClose={close} onEnter={close} footer={<button type="button" className="btn primary" autoFocus onClick={close}>Close</button>}>{children}</Modal>;
/** Runs the ops; what did not work is what the window says. */
const change = async (ops: SeqOp[], note: string): Promise<string | null> => { if (!ops.length) return null; const notes = await useEd.getState().run(ops, note); return notes.find((n) => !n.ok)?.message ?? (notes.length ? null : useEd.getState().status); };

/** A number field. Anything can be typed; limits count when it is used. */
const Num: React.FC<{ value: number; label: string; min?: number; max?: number; step?: number; focus?: boolean; unit?: string; onFocus?: () => void; onChange: (v: number) => void }> = ({ value, label, min, max, step, focus, unit, onFocus, onChange }) => {
	const [text, setText] = useState(String(value));
	useEffect(() => { if (Number(text) !== value && Number.isFinite(value)) setText(String(value)); }, [value]);
	return <><input type="number" className="dlg-num" aria-label={label} min={min} max={max} step={step} autoFocus={focus} value={text} onFocus={(e) => { e.target.select(); onFocus?.(); }} onChange={(e) => { setText(e.target.value); if (Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber); }} onBlur={() => setText(String(value))} />{unit ? <span className="dim">{unit}</span> : null}</>;
};
const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => <><span className="dlg-lbl">{label}</span><div className="dlg-row">{children}</div></>;

// ------------------------------------------------------------------ sequences
const SHAPES: { label: string; w: number; h: number; fps: number }[] = [{ label: 'Wide', w: 1920, h: 1080, fps: 30 }, { label: 'Wide, 60 a second', w: 1920, h: 1080, fps: 60 }, { label: 'Wide 4K', w: 3840, h: 2160, fps: 30 }, { label: 'Phone', w: 1080, h: 1920, fps: 30 }, { label: 'Square', w: 1080, h: 1080, fps: 30 }];
const SequenceDialog: React.FC<{ fresh?: boolean }> = ({ fresh }) => {
	const project = useEd((s) => s.project), seq = useSeq(), [name, setName] = useState(() => (fresh ? `Sequence ${(project?.sequences.length ?? 0) + 1}` : seq?.name ?? '')), [w, setW] = useState(seq?.width ?? 1920), [h, setH] = useState(seq?.height ?? 1080), [fps, setFps] = useState(seq?.fps ?? 30), [loud, setLoud] = useState(String(seq?.loudness ?? 'off'));
	if (!seq || !project) return <Nothing title="Sequence">Open a project first.</Nothing>;
	const shape = SHAPES.findIndex((s) => s.w === w && s.h === h && s.fps === fps);
	const ok = () => {
		const size = { width: Math.round(between(w, 16, 7680) / 2) * 2, height: Math.round(between(h, 16, 4320) / 2) * 2, fps: Math.round(between(fps, 1, 120)) }, called = name.trim() || (fresh ? 'Sequence' : seq.name);
		if (fresh) return change([{ op: 'new_sequence', name: called, ...size, activate: true }], `New sequence ${called}`);
		const ops: SeqOp[] = [{ op: 'set_sequence', seq: seq.id, name: called, ...size, loudness: loud === 'off' ? null : Number(loud) }];
		// Film scenes are laid out for the shape of the frame: a new shape lays them out again, in the same step.
		if (size.width !== seq.width || size.height !== seq.height) { const q = applySeqOps(project, ops, 'user').project, s = q.sequences.find((x) => x.id === seq.id)!; ops.push(...refreshOps(q, s, placeWords(useEd.getState().words, s, q.items))); }
		return change(ops, 'Sequence settings');
	};
	return (
		<Form title={fresh ? 'New sequence' : 'Sequence settings'} ok={fresh ? 'Create' : 'Save'} width={450} onOk={ok}>
			<div className="dlg-grid">
				<Row label="Name"><input type="text" className="dlg-wfull" autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} /></Row>
				<Row label="Shape"><select aria-label="Shape" value={shape} onChange={(e) => { const s = SHAPES[Number(e.target.value)]; if (s) { setW(s.w); setH(s.h); setFps(s.fps); } }}>{SHAPES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}{shape < 0 ? <option value={-1}>Your own</option> : null}</select></Row>
				<Row label="Picture"><Num label="Width" value={w} min={16} max={7680} step={2} onChange={setW} /><span className="dim">×</span><Num label="Height" value={h} min={16} max={4320} step={2} onChange={setH} unit="pixels" /></Row>
				<Row label="Speed"><Num label="Pictures a second" value={fps} min={1} max={120} onChange={setFps} unit="pictures a second" /></Row>
				{fresh ? null : <Row label="Loudness"><select aria-label="Loudness of the export" value={loud} onChange={(e) => setLoud(e.target.value)}><option value="-14">−14 LUFS, for YouTube and the web</option><option value="-16">−16 LUFS, for podcasts</option><option value="-23">−23 LUFS, for television</option><option value="off">As it is</option></select></Row>}
			</div>
		</Form>
	);
};

// ------------------------------------------------------------------ speed and length
const SpeedDialog: React.FC = () => {
	const seq = useSeq(), selection = useEd((s) => s.selection), [clips] = useState(() => (seq ? selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x) : [])), one = clips[0]?.clip, fps = seq?.fps ?? 30, source = one ? one.duration * one.speed : 1;
	const [speed, setSpeed] = useState(() => (one ? Math.round(one.speed * 10000) / 100 : 100)), [long, setLong] = useState(() => tc(one?.duration ?? 1, fps)), [together, setTogether] = useState(true), [reverse, setReverse] = useState(!!one?.reverse), [pitch, setPitch] = useState(one?.maintainPitch !== false), [between2, setBetween] = useState(one?.timeInterp ?? 'frame_sampling'), [ripple, setRipple] = useState(false);
	if (!one) return <Nothing title="Speed and length">Select a clip first.</Nothing>;
	const byLength = (text: string) => { const s = parseTc(text, fps); return s !== null && s >= 1 / fps ? Math.round(between((source / s) * 100, 1, 10000) * 100) / 100 : null; };
	const ok = () => {
		const wanted = parseTc(long, fps), v = between(speed, 1, 10000) / 100;
		if (!together && (wanted === null || wanted < 1 / fps)) return 'Type the length as minutes, seconds and frames: 00:12:15.';
		// With picture and sound selected together, what follows moves once and not twice.
		const moved = new Set<string>(), ops: SeqOp[] = [];
		for (const { clip } of clips) {
			const shift = ripple && (!clip.linkId || !moved.has(clip.linkId));
			if (clip.linkId) moved.add(clip.linkId);
			ops.push({ op: 'set_clip', id: clip.id, speed: v, ripple: shift, reverse, maintainPitch: pitch, timeInterp: between2, alone: true });
			const delta = together ? 0 : wanted! - (clip.duration * clip.speed) / v;
			if (Math.abs(delta) > 0.5 / fps) ops.push({ op: 'trim', id: clip.id, edge: 'out', delta, ripple: shift, alone: true });
		}
		return change(ops, `Speed ${Math.round(v * 10000) / 100} %`);
	};
	return (
		<Form title="Speed and length" ok="Change" width={410} onOk={ok}>
			<div className="dim">{clips.length > 1 ? `${clips.length} clips. The length is that of the first.` : one.name}</div>
			<div className="dlg-grid">
				<Row label="Speed"><Num label="Speed" value={speed} min={1} max={10000} focus unit="%" onChange={(v) => { setSpeed(v); if (together && v >= 1) setLong(tc(Math.max(1 / fps, source / (v / 100)), fps)); }} /><button type="button" className={`dlg-chain${together ? ' on' : ''}`} aria-pressed={together} title={together ? 'Speed and length change together' : 'They change on their own: what does not fit is cut off'} onClick={() => setTogether(!together)}><Icon name="link" size={13} /></button></Row>
				<Row label="Length"><input type="text" className="dlg-tc" aria-label="Length" value={long} onChange={(e) => { setLong(e.target.value); const v = together ? byLength(e.target.value) : null; if (v !== null) setSpeed(v); }} /></Row>
			</div>
			<label className="dlg-check"><input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />Backwards</label>
			<label className="dlg-check"><input type="checkbox" checked={pitch} onChange={(e) => setPitch(e.target.checked)} />The voice keeps its pitch</label>
			<label className="dlg-check"><input type="checkbox" checked={ripple} onChange={(e) => setRipple(e.target.checked)} />What follows moves along</label>
			<div className="dlg-grid"><Row label="Slow motion"><select aria-label="Slow motion" value={between2} onChange={(e) => setBetween(e.target.value as typeof between2)}><option value="frame_sampling">Repeats pictures</option><option value="frame_blending">Blends pictures</option><option value="optical_flow">Works out new pictures (slow)</option></select></Row></div>
		</Form>
	);
};

// ------------------------------------------------------------------ gain
const loudest = (pk: PeakData, c: Clip) => { let m = 0; for (let i = Math.max(0, Math.floor(c.srcIn * pk.rate)); i < Math.min(pk.peaks.length, Math.ceil((c.srcIn + c.duration * c.speed) * pk.rate)); i++) if (pk.peaks[i] > m) m = pk.peaks[i]; return m; };
const GainDialog: React.FC = () => {
	const project = useProject(), seq = useSeq(), dir = useEd((s) => s.dir), selection = useEd((s) => s.selection), [clips] = useState(() => (seq ? selection.map((id) => findClip(seq, id)).filter((x) => x?.track.kind === 'audio').map((x) => x!.clip) : [])), gainOf = (c: Clip) => Number(c.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
	const [how, setHow] = useState<'set' | 'by' | 'peak'>('by'), [v, setV] = useState(() => ({ set: clips[0] ? gainOf(clips[0]) : 0, by: 0, peak: 0 })), [peak, setPeak] = useState<number | null>(null);
	useEffect(() => { let here = true; void Promise.all(clips.map(async (c) => { const file = itemById(project, c.itemId)?.path, m = file && dir ? loudest(await peaksOf(dir, file), c) : 0; return m > 0 ? 20 * Math.log10(m) + gainOf(c) : -Infinity; })).then((all) => { if (here) setPeak(Math.max(...all)); }, () => { if (here) setPeak(-Infinity); }); return () => { here = false; }; }, [clips]);
	if (!clips.length) return <Nothing title="Gain">Select a sound first.</Nothing>;
	const ok = () => { if (how === 'peak' && !Number.isFinite(peak ?? NaN)) return 'There is nothing to hear in this clip.'; const to = (c: Clip) => Math.round(between(how === 'set' ? v.set : gainOf(c) + (how === 'by' ? v.by : v.peak - peak!), -96, 96) * 10) / 10; return change(clips.map((c) => ({ op: 'set_param', id: c.id, effect: 'volume', param: 'gain', value: to(c) })), 'Gain'); };
	const option = (id: 'set' | 'by' | 'peak', title: string, min: number, max: number) => <label className={`dlg-radio${how === id ? ' on' : ''}`}><input type="radio" name="gain" checked={how === id} onChange={() => setHow(id)} /><span className="dlg-radio-title grow">{title}</span><Num label={title} value={v[id]} min={min} max={max} step={0.5} unit="dB" focus={id === 'by'} onFocus={() => setHow(id)} onChange={(n) => setV({ ...v, [id]: n })} /></label>;
	return (
		<Form title="Gain" ok="Change" width={410} disabled={how === 'peak' && peak === null} onOk={ok}>
			<div className="dim">{clips.length > 1 ? `${clips.length} sounds. ` : ''}{peak === null ? 'Listening for the loudest moment…' : Number.isFinite(peak) ? `The loudest moment is at ${peak.toFixed(1)} dB.` : 'Nothing can be heard in it.'}</div>
			{option('by', 'Louder by', -96, 96)}{option('set', 'Exactly', -96, 96)}{option('peak', 'Until the loudest moment is at', -48, 0)}
		</Form>
	);
};

// ------------------------------------------------------------------ marker
const MarkerDialog: React.FC = () => {
	const seq = useSeq(), id = useEd((s) => s.selectedMarker), m = seq?.markers.find((x) => x.id === id), fps = seq?.fps ?? 30, [name, setName] = useState(m?.name ?? ''), [note, setNote] = useState(m?.comment ?? ''), [color, setColor] = useState<Marker['color']>(m?.color ?? 'green'), [long, setLong] = useState(() => tc(m?.duration ?? 0, fps));
	if (!m) return <Nothing title="Marker">Select a marker first.</Nothing>;
	const ok = () => { const duration = parseTc(long, fps); return duration === null || duration < 0 ? 'Type the length as minutes, seconds and frames: 00:12:15.' : change([{ op: 'set_marker', id: m.id, name, comment: note, color, duration }], 'Marker'); };
	return (
		<Form title={`Marker at ${tc(m.at, fps)}`} ok="Save" width={430} onOk={ok} left={<button type="button" className="dlg-btn-danger" onClick={() => { close(); useEd.setState({ selectedMarker: null }); void change([{ op: 'remove_marker', id: m.id }], 'Remove a marker'); }}>Remove</button>}>
			<div className="dlg-grid">
				<Row label="Name"><input type="text" className="dlg-wfull" autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} /></Row>
				<Row label="Color"><div className="dlg-colors">{(Object.keys(MARKER_COLORS) as Marker['color'][]).map((c) => <button key={c} type="button" title={MARKER_NAMES[c]} aria-pressed={color === c} className={`dlg-color-chip${color === c ? ' on' : ''}`} style={{ background: MARKER_COLORS[c] }} onClick={() => setColor(c)} />)}</div></Row>
				<Row label="Length"><input type="text" className="dlg-tc" aria-label="Length" value={long} onChange={(e) => setLong(e.target.value)} /></Row>
				<Row label="Note"><textarea rows={3} aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} /></Row>
			</div>
		</Form>
	);
};

// ------------------------------------------------------------------ a source that is longer or shorter than its place
type Fit = NonNullable<NonNullable<Parameters<typeof editFromSource>[1]>['fit']>;
const FITS: [Fit, string, string][] = [['speed', 'Change its speed', 'All of it is shown, faster or slower'], ['tail', 'Cut off its end', 'It starts where you marked In'], ['head', 'Cut off its beginning', 'It ends where you marked Out'], ['ignoreOut', 'Let it run on', 'All of it from the In point of the sequence, past the Out point'], ['ignoreIn', 'Let it start earlier', 'All of it up to the Out point of the sequence']];
const FitClipDialog: React.FC = () => {
	const seq = useSeq(), project = useProject(), [f] = useState(() => useEd.getState().fitClip), [fit, setFit] = useState<Fit>('speed'), fps = seq?.fps ?? 30;
	if (!f) return <Nothing title="Fit">Nothing has to be fitted.</Nothing>;
	const own = f.srcOut - f.srcIn, place = f.seqOut - f.seqIn;
	return (
		<Form title={own > place ? 'The clip is longer than its place' : 'The clip is shorter than its place'} ok="Put it in" width={440} onOk={() => { close(); void editFromSource(f.mode, { itemId: f.itemId, fit }); return null; }}>
			<div className="dim">{itemById(project, f.itemId)?.name}: {tc(own, fps)}. Its place: {tc(place, fps)}.</div>
			{FITS.map(([id, title, sub]) => <label key={id} className={`dlg-radio${fit === id ? ' on' : ''}`}><input type="radio" name="fit" checked={fit === id} onChange={() => setFit(id)} /><div><div className="dlg-radio-title">{title}{id === 'speed' && place > 0 ? ` to ${Math.round((own / place) * 100)} %` : ''}</div><div className="dlg-radio-sub">{sub}</div></div></label>)}
		</Form>
	);
};

// ------------------------------------------------------------------ tracks, folders, layers
const AddTracksDialog: React.FC = () => {
	const [v, setV] = useState(1), [a, setA] = useState(1), n = (x: number) => Math.round(between(x, 0, 20));
	return <Form title="Add tracks" ok="Add" width={330} onOk={() => change([...(n(v) ? [{ op: 'add_track', kind: 'video', count: n(v) } as SeqOp] : []), ...(n(a) ? [{ op: 'add_track', kind: 'audio', count: n(a) } as SeqOp] : [])], 'Add tracks')}><div className="dlg-grid"><Row label="For pictures"><Num label="Video tracks" value={v} min={0} max={20} focus onChange={setV} /></Row><Row label="For sound"><Num label="Audio tracks" value={a} min={0} max={20} onChange={setA} /></Row></div></Form>;
};
const NewBinDialog: React.FC = () => {
	const project = useProject(), [name, setName] = useState('New folder'), [parent, setParent] = useState('');
	return <Form title="New folder" ok="Create" width={370} disabled={!name.trim()} onOk={() => change([{ op: 'add_bin', name: name.trim(), parent: parent || null }], `New folder ${name.trim()}`)}><div className="dlg-grid"><Row label="Name"><input type="text" className="dlg-wfull" autoFocus aria-label="Name" value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></Row>{project?.bins.length ? <Row label="In"><select aria-label="In" value={parent} onChange={(e) => setParent(e.target.value)}><option value="">The project itself</option>{project.bins.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Row> : null}</div></Form>;
};
const NewItemDialog: React.FC = () => {
	const [kind, setKind] = useState<'adjustment' | 'color' | 'black' | 'transparent'>('color'), [color, setColor] = useState('#1E88E5');
	return <Form title="New layer" ok="Create" width={370} onOk={() => { close(); void newSyntheticItem(kind, kind === 'color' ? color : undefined); return null; }}><div className="dlg-grid"><Row label="Kind"><select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="color">Color matte</option><option value="adjustment">Adjustment layer</option><option value="black">Black</option><option value="transparent">Transparent</option></select></Row>{kind === 'color' ? <Row label="Color"><Swatch value={color} onChange={setColor} /><span className="dim num">{color}</span></Row> : null}</div></Form>;
};

// ------------------------------------------------------------------ keyboard shortcuts
const KEYS = [['`', ...'1234567890-=', 'Backspace'], [...'QWERTYUIOP[]\\', 'Delete'], [...'ASDFGHJKL;\'', 'Home', 'End'], [...'ZXCVBNM,./', 'Space', 'Left', 'Up', 'Down', 'Right']], SIGNS: Record<string, string> = { Backspace: 'Back', Delete: 'Del', Left: '←', Up: '↑', Down: '↓', Right: '→' };
const groupOf = (c: Command) => (c.menu ? c.menu.split('/')[0] : c.id.startsWith('tool.') ? 'Tools' : c.id.startsWith('play.') ? 'Playing' : c.id.startsWith('tl.') ? 'Timeline' : c.id.startsWith('seq.') ? 'Sequence' : 'Everywhere');
const ShortcutsDialog: React.FC = () => {
	const [q, setQ] = useState(''), [mods, setMods] = useState({ Ctrl: false, Alt: false, Shift: false }), [picked, setPicked] = useState<string | null>(null);
	const all = useMemo(() => [...COMMANDS.filter((c) => c.when?.() ?? true).map((c) => ({ id: c.id, label: c.label, group: groupOf(c), keys: c.keys ?? [] })), ...PANELS.filter((p) => p.key).map((p) => ({ id: `win.${p.id}`, label: `${p.title} panel`, group: 'Panels', keys: [p.key!] }))], []);
	const on = (k: string) => { const p = k.split('+'), base = k.endsWith('+') ? '+' : p.at(-1)!; return { base, same: (['Ctrl', 'Alt', 'Shift'] as const).every((m) => p.slice(0, -1).includes(m) === mods[m]) }; }, used = new Set(all.flatMap((e) => e.keys.map(on).filter((k) => k.same).map((k) => k.base.toUpperCase()))), t = q.trim().toLowerCase();
	const shown = all.filter((e) => (!picked || e.keys.some((k) => { const x = on(k); return x.same && x.base.toUpperCase() === picked.toUpperCase(); })) && (!t || `${e.label} ${e.group} ${e.keys.join(' ')}`.toLowerCase().includes(t))), groups = [...new Set(shown.map((e) => e.group))];
	return (
		<Modal title="Keyboard shortcuts" onClose={close} width={760} footer={<button type="button" className="btn primary" onClick={close}>Close</button>}>
			<div className="dlg-form">
				<div className="dlg-kb-top"><div className="dlg-kb-search"><Icon name="search" size={13} /><input type="search" autoFocus placeholder="What do you want to do?" aria-label="Find a command" value={q} onChange={(e) => setQ(e.target.value)} /></div><div className="dlg-kb-mods">{(['Ctrl', 'Alt', 'Shift'] as const).map((m) => <button key={m} type="button" className={`dlg-mod${mods[m] ? ' on' : ''}`} aria-pressed={mods[m]} onClick={() => setMods({ ...mods, [m]: !mods[m] })}>{m}</button>)}</div></div>
				<div className="dlg-kbd">{KEYS.map((row, i) => <div key={i} className="dlg-kbd-row">{row.map((k) => <button key={k} type="button" className={`dlg-key${used.has(k.toUpperCase()) ? ' mapped' : ''}${picked === k ? ' active' : ''}`} style={k === 'Space' ? { minWidth: 92 } : undefined} aria-pressed={picked === k} onClick={() => setPicked(picked === k ? null : k)}>{SIGNS[k] ?? k}</button>)}</div>)}</div>
				<div className="dlg-kb-list">{groups.length ? groups.map((g) => <div key={g}><div className="dlg-kb-group">{g}</div>{shown.filter((e) => e.group === g).map((e) => <div key={e.id} className="dlg-kb-row"><span>{e.label}</span><span className="dlg-kb-keys">{e.keys.map((k) => <span key={k}>{k}</span>)}</span></div>)}</div>) : <div className="panel-empty">Nothing is on this key.</div>}</div>
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ about
const AboutDialog: React.FC = () => {
	const system = useEd((s) => s.system) as (SystemHardware & { version?: string }) | null, licence = useEd((s) => s.licence), pc = useThisPc(), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), encoders = system ? Object.entries(system.encoders).filter(([, ok]) => ok).map(([k]) => k) : [], version = system?.version ? `Version ${system.version}` : 'Running from the source code';
	const again = async () => { setBusy(true); try { useEd.setState({ system: await get2<SystemHardware>('/api/v2/system?refresh=1') }); } catch (e) { useEd.setState({ status: reason(e) }); } setBusy(false); };
	const facts: [string, string][] = system ? [
		['Graphics card', system.gpu ? `${system.gpu.name}, ${(system.gpu.vramTotalMb / 1024).toFixed(0)} GB, driver ${system.gpu.driver}` : system.forceCpu ? 'Switched off' : 'None that can help with video'], ['Processor', `${system.cpuModel}, ${system.cores} cores`], ['Memory', `${system.freeRamGb} of ${system.totalRamGb} GB free`],
		['Video encoder', encoders.length ? `${system.preferredEncoder}${encoders.length > 1 ? ` (also ${encoders.filter((e) => e !== system.preferredEncoder).join(', ')})` : ''}` : 'None found'], ['Drive', `${system.outputDrive}${system.freeDiskGb !== null ? `, ${system.freeDiskGb} GB free` : ''}`], ['FFmpeg', system.ffmpegVersion ?? 'Missing'],
	] : [];
	const copy = () => void navigator.clipboard.writeText([`Chumps Lab Studio, ${version}`, navigator.userAgent.match(/Windows NT [\d.]+/)?.[0] ?? navigator.platform, ...facts.map(([k, v]) => `${k}: ${v}`), ...pc.map((x) => `${x.name}: ${x.say}`)].join('\n')).then(() => setCopied(true), () => useEd.setState({ status: 'It could not be copied' }));
	return (
		<Modal title="About" onClose={close} onEnter={close} width={540} footer={<div className="dlg-foot-split"><button type="button" className="btn" disabled={!system} title="What stands here, for a mail to support. No file names, no keys." onClick={copy}>{copied ? 'Copied' : 'Copy for support'}</button><button type="button" className="btn" disabled={busy} onClick={() => void again()}>{busy ? 'Looking…' : 'Look again'}</button><span className="grow" /><button type="button" className="btn primary" onClick={close}>Close</button></div>}>
			<div className="dlg-about" data-testid="about">
				<div className="dlg-about-head"><Mark size={52} /><div><div className="dlg-about-title">Chumps Lab Studio</div><div className="dlg-about-ver">{version}{licence && licence.state !== 'off' ? <>, {licence.state === 'licensed' ? 'licensed' : 'not licensed'}. <button type="button" className="dlg-link" onClick={() => useEd.setState({ dialog: 'licence' })}>Licence…</button></> : null}</div></div></div>
				{pc.length ? <ul className="home-pc">{pc.map((x) => <li key={x.name} className={x.ok ? 'ok' : ''}><Icon name={x.ok ? 'check' : 'minus'} size={13} /><b>{x.name}</b><span>{x.say}</span></li>)}</ul> : null}
				<div className="dlg-sep" />
				{facts.length ? <div className="dlg-grid">{facts.map(([k, v]) => <React.Fragment key={k}><span className="dlg-lbl">{k}</span><span className="dlg-val">{v}</span></React.Fragment>)}</div> : <div className="dim">Looking at this PC…</div>}
				<div className="dlg-note">Everything runs on this PC, and your recordings are not uploaded. <button type="button" className="dlg-link" onClick={() => useEd.setState({ dialog: 'notices' })}>Made with the work of others</button></div>
			</div>
		</Modal>
	);
};
