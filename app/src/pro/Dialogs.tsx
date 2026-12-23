/**
 * OWNED BY ANTIGRAVITY (see docs/premiere/handoff-antigravity.md, task C).
 * Every modal dialog of the editor, chosen by `useEd().dialog`.
 */
import { AutoEditDialog } from './AutoEditDialog';
import { FilmDialog } from './FilmDialog';
import { MusicDialog } from './MusicBox';
import { ReframeDialog } from './ReframeDialog';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Marker, Project, Sequence, Track } from '@cls/engine/src/seq/schema';
import { refreshOps } from '../../shared/scenes';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { placeWords } from '../../shared/transcript';
import './panels.css';
import { editFromSource, newSyntheticItem } from './actions';
import { COMMANDS, PANELS, type Command } from './commands';
import { Icon } from './icons';
import { LicenceDialog } from './Licence';
import { usePeaks } from './panels/Monitors';
import { fetchPacksSnapshot, fmtPackBytes, PackPrompt, type PackIdUi, type PacksSnapshotUi } from './PackPrompt';
import { findClip, itemById, parseTc, tc, useEd, useProject, useSeq, type FitClip, type SystemHardware } from './store';
import { useThisPc } from './thisPc';
import { Modal, Swatch } from './ui';

const closeDialog = () => useEd.setState({ dialog: null, fitClip: null });

/** Capture-phase Enter/Escape handler because Modal stops keyDown propagation inside `.modal`. */
function useDialogKeys(onConfirm?: () => void, onCancel: () => void = closeDialog) {
	const confirmRef = useRef(onConfirm);
	const cancelRef = useRef(onCancel);
	confirmRef.current = onConfirm;
	cancelRef.current = onCancel;
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				cancelRef.current();
				return;
			}
			if (e.key === 'Enter' && confirmRef.current) {
				const el = document.activeElement as HTMLElement | null;
				if (el && ((el.tagName === 'TEXTAREA' && !e.ctrlKey) || el.tagName === 'BUTTON' || el.classList.contains('scrub-input'))) return;
				e.preventDefault();
				e.stopPropagation();
				confirmRef.current();
			}
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, []);
}

async function submitOps(ops: SeqOp[], note: string, setError: (msg: string | null) => void): Promise<boolean> {
	if (!ops.length) {
		closeDialog();
		return true;
	}
	setError(null);
	const notes = await useEd.getState().run(ops, note);
	const bad = notes.find((n) => !n.ok);
	if (bad) {
		setError(bad.message);
		return false;
	}
	closeDialog();
	return true;
}

const DialogFooter: React.FC<{ onOk: () => void; okLabel?: string; okDisabled?: boolean; left?: React.ReactNode }> = ({ onOk, okLabel = 'OK', okDisabled, left }) => (
	<div className="dlg-foot-split">
		{left ?? null}
		<span className="grow" />
		<button className="btn" type="button" onClick={closeDialog}>Cancel</button>
		<button className="btn primary" type="button" disabled={okDisabled} onClick={onOk}>{okLabel}</button>
	</div>
);

/** Renders every Premiere modal dialog controlled by `useEd().dialog`. */
export const Dialogs: React.FC = () => {
	const dialog = useEd((s) => s.dialog);
	if (!dialog || dialog === 'new-project' || dialog === 'open-project') return null;
	switch (dialog) {
		case 'new-sequence': return <NewSequenceDialog />;
		case 'sequence-settings': return <SequenceSettingsDialog />;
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
		case 'film': return <FilmDialog />;
		case 'licence': return <LicenceDialog />;
	}
};

// ------------------------------------------------------------------ 1. New Sequence & Sequence Settings
const SEQ_PRESETS: { id: string; label: string; width?: number; height?: number; fps?: number }[] = [
	{ id: '1080p30', label: '1080p HD (1920×1080, 30 fps)', width: 1920, height: 1080, fps: 30 },
	{ id: '1080p60', label: '1080p HD (1920×1080, 60 fps)', width: 1920, height: 1080, fps: 60 },
	{ id: '4k30', label: '4K UHD (3840×2160, 30 fps)', width: 3840, height: 2160, fps: 30 },
	{ id: 'vert30', label: 'Vertical 9:16 (1080×1920, 30 fps)', width: 1080, height: 1920, fps: 30 },
	{ id: 'sq30', label: 'Square 1:1 (1080×1080, 30 fps)', width: 1080, height: 1080, fps: 30 },
	{ id: 'custom', label: 'Custom' },
];

const NewSequenceDialog: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const [name, setName] = useState(() => `Sequence ${(project?.sequences.length ?? 0) + 1}`);
	const [preset, setPreset] = useState('1080p30');
	const [width, setWidth] = useState(seq?.width ?? 1920);
	const [height, setHeight] = useState(seq?.height ?? 1080);
	const [fps, setFps] = useState(seq?.fps ?? 30);
	const [error, setError] = useState<string | null>(null);

	const applyPreset = (id: string) => {
		setPreset(id);
		const p = SEQ_PRESETS.find((x) => x.id === id);
		if (p?.width && p.height && p.fps) {
			setWidth(p.width);
			setHeight(p.height);
			setFps(p.fps);
		}
	};

	const submit = () => {
		const clean = name.trim() || 'Sequence';
		const w = Math.min(7680, Math.max(16, Math.round(width)));
		const h = Math.min(4320, Math.max(16, Math.round(height)));
		const f = Math.min(120, Math.max(1, Math.round(fps)));
		void submitOps([{ op: 'new_sequence', name: clean, width: w, height: h, fps: f, activate: true }], `New sequence ${clean}`, setError);
	};

	useDialogKeys(submit);
	return (
		<Modal title="New Sequence" onClose={closeDialog} width={440} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Sequence Name</span>
					<input type="text" className="dlg-wfull" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
					<span className="dlg-lbl">Preset</span>
					<select value={preset} onChange={(e) => applyPreset(e.target.value)}>
						{SEQ_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
					</select>
					<span className="dlg-lbl">Frame Size</span>
					<div className="dlg-row">
						<input type="number" className="dlg-num" min={16} max={7680} step={2} value={width} onChange={(e) => { setWidth(Number(e.target.value)); setPreset('custom'); }} />
						<span className="dim">×</span>
						<input type="number" className="dlg-num" min={16} max={4320} step={2} value={height} onChange={(e) => { setHeight(Number(e.target.value)); setPreset('custom'); }} />
						<span className="dim">px</span>
					</div>
					<span className="dlg-lbl">Timebase</span>
					<div className="dlg-row">
						<input type="number" className="dlg-num" min={1} max={120} value={fps} onChange={(e) => { setFps(Number(e.target.value)); setPreset('custom'); }} />
						<span className="dim">fps</span>
					</div>
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

const SequenceSettingsDialog: React.FC = () => {
	const seq = useSeq();
	const [name, setName] = useState(seq?.name ?? 'Sequence');
	const [width, setWidth] = useState(seq?.width ?? 1920);
	const [height, setHeight] = useState(seq?.height ?? 1080);
	const [fps, setFps] = useState(seq?.fps ?? 30);
	const [loudness, setLoudness] = useState<string>(seq?.loudness === null || seq?.loudness === undefined ? 'off' : String(seq.loudness));
	const [error, setError] = useState<string | null>(null);

	const submit = () => {
		if (!seq) return closeDialog();
		const w = Math.min(7680, Math.max(16, Math.round(width)));
		const h = Math.min(4320, Math.max(16, Math.round(height)));
		const f = Math.min(120, Math.max(1, Math.round(fps)));
		const loudVal = loudness === 'off' ? null : Number(loudness);
		const ops: SeqOp[] = [{ op: 'set_sequence', seq: seq.id, name: name.trim() || seq.name, width: w, height: h, fps: f, loudness: loudVal }], st = useEd.getState(), p = st.project;
		// Film scenes are laid out for the shape of the frame: a new shape lays them out again, in the same step.
		if (p && (w !== seq.width || h !== seq.height)) { const q = applySeqOps(p, ops, 'user').project, s = q.sequences.find((x) => x.id === seq.id)!; ops.push(...refreshOps(q, s, placeWords(st.words, s, q.items))); }
		void submitOps(ops, 'Sequence Settings', setError);
	};

	useDialogKeys(submit);
	if (!seq) {
		return <Modal title="Sequence Settings" onClose={closeDialog} footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}><p className="dim">No active sequence.</p></Modal>;
	}
	return (
		<Modal title="Sequence Settings" onClose={closeDialog} width={440} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Sequence Name</span>
					<input type="text" className="dlg-wfull" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
					<span className="dlg-lbl">Frame Size</span>
					<div className="dlg-row">
						<input type="number" className="dlg-num" min={16} max={7680} step={2} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
						<span className="dim">×</span>
						<input type="number" className="dlg-num" min={16} max={4320} step={2} value={height} onChange={(e) => setHeight(Number(e.target.value))} />
						<span className="dim">({(width / Math.max(1, height)).toFixed(2)}:1)</span>
					</div>
					<span className="dlg-lbl">Timebase</span>
					<div className="dlg-row">
						<input type="number" className="dlg-num" min={1} max={120} value={fps} onChange={(e) => setFps(Number(e.target.value))} />
						<span className="dim">fps · {seq.sampleRate} Hz audio</span>
					</div>
					<span className="dlg-lbl">Loudness Target</span>
					<select value={loudness} onChange={(e) => setLoudness(e.target.value)}>
						<option value="-14">-14 LUFS (Web / YouTube)</option>
						<option value="-16">-16 LUFS (Podcast / Mobile)</option>
						<option value="-23">-23 LUFS (Broadcast EBU R128)</option>
						<option value="off">Off (Leave levels unchanged)</option>
					</select>
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 2. Speed / Duration
const SpeedDialog: React.FC = () => {
	const seq = useSeq();
	const selection = useEd((s) => s.selection);
	const clips = useMemo(() => (seq ? selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x) : []), [seq, selection]);
	const first = clips[0]?.clip;
	const fps = seq?.fps ?? 30;
	const srcLen = first ? first.duration * first.speed : 1;

	const [speedPct, setSpeedPct] = useState<number>(() => (first ? Math.round(first.speed * 10000) / 100 : 100));
	const [durText, setDurText] = useState<string>(() => tc(first?.duration ?? 1, fps));
	const [linked, setLinked] = useState(true);
	const [reverse, setReverse] = useState(Boolean(first?.reverse));
	const [maintainPitch, setMaintainPitch] = useState(first?.maintainPitch !== false);
	const [timeInterp, setTimeInterp] = useState<'frame_sampling' | 'frame_blending' | 'optical_flow'>(first?.timeInterp ?? 'frame_sampling');
	const [ripple, setRipple] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const onSpeedChange = (rawPct: number) => {
		const pct = Number.isFinite(rawPct) ? Math.min(10000, Math.max(1, rawPct)) : 100;
		setSpeedPct(pct);
		if (linked && first) {
			const nextDur = srcLen / (pct / 100);
			setDurText(tc(Math.max(1 / fps, nextDur), fps));
		}
	};

	const onDurCommit = (txt: string) => {
		setDurText(txt);
		const sec = parseTc(txt, fps);
		if (sec !== null && sec >= 1 / fps && linked && first) {
			const pct = Math.min(10000, Math.max(1, (srcLen / sec) * 100));
			setSpeedPct(Math.round(pct * 100) / 100);
		}
	};

	const submit = () => {
		if (!seq || !clips.length) return closeDialog();
		const speed = Math.min(100, Math.max(0.01, speedPct / 100));
		const parsedDur = parseTc(durText, fps);
		if (!linked && (parsedDur === null || parsedDur < 1 / fps)) {
			setError('Enter a valid duration timecode (HH:MM:SS:FF).');
			return;
		}
		// Prevent double-shifting sync-locked tracks when both sides of a linked V+A clip are selected.
		const rippledLinks = new Set<string>();
		const ops: SeqOp[] = [];
		for (const { clip } of clips) {
			const shouldRipple = ripple && (!clip.linkId || !rippledLinks.has(clip.linkId));
			if (clip.linkId) rippledLinks.add(clip.linkId);
			ops.push({ op: 'set_clip', id: clip.id, speed, ripple: shouldRipple, reverse, maintainPitch, timeInterp, alone: true });
			if (!linked && parsedDur !== null) {
				const newDur = (clip.duration * clip.speed) / speed;
				const delta = parsedDur - newDur;
				if (Math.abs(delta) > 0.5 / fps) {
					ops.push({ op: 'trim', id: clip.id, edge: 'out', delta, ripple: shouldRipple, alone: true });
				}
			}
		}
		void submitOps(ops, `Speed ${Math.round(speedPct * 100) / 100}%`, setError);
	};

	useDialogKeys(submit);
	if (!first) {
		return <Modal title="Clip Speed / Duration" onClose={closeDialog} footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}><p className="dim">Select one or more clips first.</p></Modal>;
	}
	return (
		<Modal title="Clip Speed / Duration" onClose={closeDialog} width={410} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-meta">
					<span>Clip: <b>{first.name || first.id}</b></span>
					{clips.length > 1 ? <span>{clips.length} clips selected (showing first)</span> : null}
				</div>
				<div className="dlg-grid">
					<span className="dlg-lbl">Speed</span>
					<div className="dlg-row">
						<input type="number" className="dlg-num" min={1} max={10000} step={1} autoFocus value={speedPct} onChange={(e) => onSpeedChange(Number(e.target.value))} />
						<span className="dim">%</span>
						<button type="button" className={`dlg-chain${linked ? ' on' : ''}`} title="Link Speed and Duration" onClick={() => setLinked((v) => !v)}>
							<Icon name="link" size={13} /> {linked ? 'Linked' : 'Unlinked'}
						</button>
					</div>
					<span className="dlg-lbl">Duration</span>
					<div className="dlg-row">
						<input type="text" className="dlg-tc" value={durText} onChange={(e) => setDurText(e.target.value)} onBlur={() => onDurCommit(durText)} />
						<span className="dim">HH:MM:SS:FF</span>
					</div>
				</div>
				<div className="dlg-sep" />
				<label className="dlg-check">
					<input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />
					Reverse Speed
				</label>
				<label className="dlg-check">
					<input type="checkbox" checked={maintainPitch} onChange={(e) => setMaintainPitch(e.target.checked)} />
					Maintain Audio Pitch
				</label>
				<label className="dlg-check">
					<input type="checkbox" checked={ripple} onChange={(e) => setRipple(e.target.checked)} />
					Ripple Edit, Shifting Trailing Clips
				</label>
				<div className="dlg-grid" style={{ marginTop: 4 }}>
					<span className="dlg-lbl">Time Interpolation</span>
					<select value={timeInterp} onChange={(e) => setTimeInterp(e.target.value as typeof timeInterp)}>
						<option value="frame_sampling">Frame Sampling</option>
						<option value="frame_blending">Frame Blending</option>
						<option value="optical_flow">Optical Flow</option>
					</select>
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 3. Audio Gain
type PeakData = { rate: number; peaks: number[] };
const directPeakCache = new Map<string, Promise<PeakData>>();

async function fetchPeaksDirect(dir: string, path: string): Promise<PeakData> {
	const key = `${dir}|${path}`;
	if (!directPeakCache.has(key)) {
		directPeakCache.set(key, fetch(`/api/v2/peaks?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}`, { headers: { 'X-Studio': '1' } }).then((r) => r.json() as Promise<PeakData>));
	}
	return directPeakCache.get(key)!;
}

function maxPeakInRange(pk: PeakData, c: Clip): number {
	const from = Math.max(0, Math.floor(c.srcIn * pk.rate));
	const to = Math.min(pk.peaks.length, Math.ceil((c.srcIn + c.duration * c.speed) * pk.rate));
	let m = 0;
	for (let i = from; i < to; i++) if (pk.peaks[i] > m) m = pk.peaks[i];
	return m;
}

const PeakWatcher: React.FC<{ dir: string | null; path: string; onLoaded: (path: string, pk: PeakData) => void }> = ({ dir, path, onLoaded }) => {
	const pk = usePeaks(dir, path);
	useEffect(() => { if (pk) onLoaded(path, pk); }, [pk, path, onLoaded]);
	return null;
};

type GainMode = 'set' | 'adjust' | 'norm';
const GainDialog: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const selection = useEd((s) => s.selection);

	const audioClips = useMemo(() => {
		if (!seq) return [];
		return selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x && x.track.kind === 'audio');
	}, [seq, selection]);

	const itemPaths = useMemo(() => {
		const s = new Set<string>();
		for (const { clip } of audioClips) {
			const it = itemById(project, clip.itemId);
			if (it?.path) s.add(it.path);
		}
		return [...s];
	}, [audioClips, project]);

	const [peakMap, setPeakMap] = useState<Record<string, PeakData>>({});
	const onLoaded = useMemo(() => (path: string, pk: PeakData) => setPeakMap((m) => (m[path] === pk ? m : { ...m, [path]: pk })), []);

	const currentGain = Number(audioClips[0]?.clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
	const [mode, setMode] = useState<GainMode>('adjust');
	const [setVal, setSetVal] = useState<number>(currentGain);
	const [adjVal, setAdjVal] = useState<number>(0);
	const [normVal, setNormVal] = useState<number>(0);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const measuredMaxPeakDb = useMemo(() => {
		let bestDb = -Infinity;
		for (const { clip } of audioClips) {
			const path = itemById(project, clip.itemId)?.path;
			const pk = path ? peakMap[path] : undefined;
			if (!pk) continue;
			const p = maxPeakInRange(pk, clip);
			if (p > 0) {
				const g = Number(clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
				bestDb = Math.max(bestDb, 20 * Math.log10(p) + g);
			}
		}
		return bestDb;
	}, [audioClips, peakMap, project]);

	const submit = async () => {
		if (!audioClips.length) return closeDialog();
		setError(null);
		const clampGain = (v: number) => Math.round(Math.min(96, Math.max(-96, v)) * 10) / 10;
		const ops: SeqOp[] = [];
		if (mode === 'set') {
			const val = clampGain(setVal);
			for (const { clip } of audioClips) ops.push({ op: 'set_param', id: clip.id, effect: 'volume', param: 'gain', value: val });
		} else if (mode === 'adjust') {
			for (const { clip } of audioClips) {
				const cur = Number(clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
				ops.push({ op: 'set_param', id: clip.id, effect: 'volume', param: 'gain', value: clampGain(cur + adjVal) });
			}
		} else {
			setBusy(true);
			try {
				const resolved: Record<string, PeakData> = { ...peakMap };
				if (dir) {
					for (const p of itemPaths) {
						if (!resolved[p]) resolved[p] = await fetchPeaksDirect(dir, p);
					}
				}
				let maxPeakDb = -Infinity;
				for (const { clip } of audioClips) {
					const path = itemById(project, clip.itemId)?.path;
					const pk = path ? resolved[path] : undefined;
					if (!pk) continue;
					const peak = maxPeakInRange(pk, clip);
					if (peak > 0) {
						const cur = Number(clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
						maxPeakDb = Math.max(maxPeakDb, 20 * Math.log10(peak) + cur);
					}
				}
				if (!Number.isFinite(maxPeakDb)) {
					setError('No non-silent audio peaks found for the selected clips.');
					setBusy(false);
					return;
				}
				const delta = normVal - maxPeakDb;
				for (const { clip } of audioClips) {
					const cur = Number(clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
					ops.push({ op: 'set_param', id: clip.id, effect: 'volume', param: 'gain', value: clampGain(cur + delta) });
				}
			} catch (e) {
				setError(e instanceof Error ? e.message : String(e));
				setBusy(false);
				return;
			}
			setBusy(false);
		}
		await submitOps(ops, mode === 'norm' ? `Normalize Max Peak to ${normVal} dB` : `Audio Gain`, setError);
	};

	useDialogKeys(() => { void submit(); });
	if (!audioClips.length) {
		return <Modal title="Audio Gain" onClose={closeDialog} footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}><p className="dim">Select one or more audio clips first.</p></Modal>;
	}
	return (
		<Modal title="Audio Gain" onClose={closeDialog} width={410} footer={<DialogFooter onOk={() => void submit()} okDisabled={busy} />}>
			{itemPaths.map((p) => <PeakWatcher key={p} dir={dir} path={p} onLoaded={onLoaded} />)}
			<div className="dlg-form">
				<div className="dlg-meta">
					<span>Clips: <b>{audioClips.length}</b></span>
					<span>Peak Amplitude: <b>{Number.isFinite(measuredMaxPeakDb) ? `${measuredMaxPeakDb.toFixed(1)} dB` : 'Measuring…'}</b></span>
				</div>
				<label className={`dlg-radio${mode === 'set' ? ' on' : ''}`}>
					<input type="radio" name="gainMode" checked={mode === 'set'} onChange={() => setMode('set')} />
					<div className="dlg-row grow" style={{ justifyContent: 'space-between' }}>
						<span className="dlg-radio-title">Set Gain to</span>
						<span className="dlg-row"><input type="number" className="dlg-num" min={-96} max={96} step={0.5} value={setVal} onFocus={() => setMode('set')} onChange={(e) => setSetVal(Number(e.target.value))} /><span className="dim">dB</span></span>
					</div>
				</label>
				<label className={`dlg-radio${mode === 'adjust' ? ' on' : ''}`}>
					<input type="radio" name="gainMode" checked={mode === 'adjust'} onChange={() => setMode('adjust')} />
					<div className="dlg-row grow" style={{ justifyContent: 'space-between' }}>
						<span className="dlg-radio-title">Adjust Gain by</span>
						<span className="dlg-row"><input type="number" className="dlg-num" min={-96} max={96} step={0.5} autoFocus value={adjVal} onFocus={() => setMode('adjust')} onChange={(e) => setAdjVal(Number(e.target.value))} /><span className="dim">dB</span></span>
					</div>
				</label>
				<label className={`dlg-radio${mode === 'norm' ? ' on' : ''}`}>
					<input type="radio" name="gainMode" checked={mode === 'norm'} onChange={() => setMode('norm')} />
					<div className="dlg-row grow" style={{ justifyContent: 'space-between' }}>
						<span className="dlg-radio-title">Normalize Max Peak to</span>
						<span className="dlg-row"><input type="number" className="dlg-num" min={-48} max={0} step={0.5} value={normVal} onFocus={() => setMode('norm')} onChange={(e) => setNormVal(Number(e.target.value))} /><span className="dim">dB</span></span>
					</div>
				</label>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 4. Marker
export const MARKER_COLOR_LIST: { id: Marker['color']; hex: string; label: string }[] = [
	{ id: 'green', hex: '#4caf50', label: 'Green' },
	{ id: 'red', hex: '#e53935', label: 'Red' },
	{ id: 'purple', hex: '#8e24aa', label: 'Purple' },
	{ id: 'orange', hex: '#fb8c00', label: 'Orange' },
	{ id: 'yellow', hex: '#fdd835', label: 'Yellow' },
	{ id: 'white', hex: '#eeeeee', label: 'White' },
	{ id: 'blue', hex: '#1e88e5', label: 'Blue' },
	{ id: 'cyan', hex: '#00acc1', label: 'Cyan' },
];

const MarkerDialog: React.FC = () => {
	const seq = useSeq();
	const selectedMarker = useEd((s) => s.selectedMarker);
	const marker = seq?.markers.find((m) => m.id === selectedMarker);
	const fps = seq?.fps ?? 30;

	const [name, setName] = useState(marker?.name ?? '');
	const [comment, setComment] = useState(marker?.comment ?? '');
	const [color, setColor] = useState<Marker['color']>(marker?.color ?? 'green');
	const [durText, setDurText] = useState(() => tc(marker?.duration ?? 0, fps));
	const [error, setError] = useState<string | null>(null);

	const submit = () => {
		if (!marker) return closeDialog();
		const d = parseTc(durText, fps);
		if (d === null || d < 0) {
			setError('Enter a valid duration timecode (HH:MM:SS:FF).');
			return;
		}
		void submitOps([{ op: 'set_marker', id: marker.id, name, comment, color, duration: d }], 'Edit Marker', setError);
	};

	const del = async () => {
		if (!marker) return closeDialog();
		const ok = await submitOps([{ op: 'remove_marker', id: marker.id }], 'Delete Marker', setError);
		if (ok) useEd.setState({ selectedMarker: null });
	};

	useDialogKeys(submit);
	if (!marker) {
		return <Modal title="Marker" onClose={closeDialog} footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}><p className="dim">No marker selected.</p></Modal>;
	}
	return (
		<Modal title="Marker" onClose={closeDialog} width={430} footer={<DialogFooter onOk={submit} left={<button type="button" className="dlg-btn-danger" onClick={() => void del()}>Delete</button>} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Time (In)</span>
					<span className="dlg-val tc-blue">{tc(marker.at, fps)}</span>
					<span className="dlg-lbl">Name</span>
					<input type="text" className="dlg-wfull" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Marker name" />
					<span className="dlg-lbl">Duration</span>
					<input type="text" className="dlg-tc" value={durText} onChange={(e) => setDurText(e.target.value)} />
					<span className="dlg-lbl">Color</span>
					<div className="dlg-colors">
						{MARKER_COLOR_LIST.map((c) => (
							<button key={c.id} type="button" title={c.label} className={`dlg-color-chip${color === c.id ? ' on' : ''}`} style={{ background: c.hex }} onClick={() => setColor(c.id)} />
						))}
					</div>
					<span className="dlg-lbl" style={{ alignSelf: 'start', paddingTop: 4 }}>Comments</span>
					<textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional marker notes..." />
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 5. Fit Clip
type FitChoice = NonNullable<Parameters<typeof editFromSource>[1]>['fit'];
const FIT_OPTIONS: { id: NonNullable<FitChoice>; title: string; sub: string }[] = [
	{ id: 'speed', title: 'Change Clip Speed (Fit to Fill)', sub: 'Adjusts clip speed so the entire source In–Out fits the sequence In–Out span.' },
	{ id: 'head', title: "Trim Clip's Head", sub: 'Keeps source Out fixed and trims the source In point to match the sequence duration.' },
	{ id: 'tail', title: "Trim Clip's Tail", sub: 'Keeps source In fixed and trims the source Out point to match the sequence duration.' },
	{ id: 'ignoreIn', title: 'Ignore Sequence In', sub: 'Uses the full source span aligned to end at the Sequence Out point.' },
	{ id: 'ignoreOut', title: 'Ignore Sequence Out', sub: 'Uses the full source span starting at the Sequence In point.' },
];

const FitClipDialog: React.FC = () => {
	const seq = useSeq();
	const project = useProject();
	const fitClip = useEd((s) => s.fitClip) as FitClip | null;
	const [choice, setChoice] = useState<NonNullable<FitChoice>>('speed');
	const fps = seq?.fps ?? 30;
	const itemName = itemById(project, fitClip?.itemId)?.name ?? fitClip?.itemId ?? '';
	const srcDur = fitClip ? Math.max(0, fitClip.srcOut - fitClip.srcIn) : 0;
	const seqDur = fitClip ? Math.max(0, fitClip.seqOut - fitClip.seqIn) : 0;
	const speedPct = seqDur > 0 ? ((srcDur / seqDur) * 100).toFixed(1) : '100.0';

	const submit = () => {
		if (!fitClip) return closeDialog();
		const fc = fitClip;
		closeDialog();
		void editFromSource(fc.mode, { itemId: fc.itemId, fit: choice });
	};

	useDialogKeys(submit);
	if (!fitClip) {
		return <Modal title="Fit Clip" onClose={closeDialog} footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}><p className="dim">No four-point edit mismatch active.</p></Modal>;
	}
	return (
		<Modal title="Fit Clip" onClose={closeDialog} width={450} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-meta">
					<span>Source ({itemName}): <b>{tc(srcDur, fps)}</b></span>
					<span>Sequence Span: <b>{tc(seqDur, fps)}</b></span>
					<span>Fit Speed: <b>{speedPct}%</b></span>
				</div>
				{FIT_OPTIONS.map((opt) => (
					<label key={opt.id} className={`dlg-radio${choice === opt.id ? ' on' : ''}`}>
						<input type="radio" name="fitChoice" checked={choice === opt.id} onChange={() => setChoice(opt.id)} />
						<div>
							<div className="dlg-radio-title">{opt.title}</div>
							<div className="dlg-radio-sub">{opt.sub}</div>
						</div>
					</label>
				))}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 6. Add Tracks, New Bin, New Item
const AddTracksDialog: React.FC = () => {
	const [videoCount, setVideoCount] = useState(1);
	const [audioCount, setAudioCount] = useState(1);
	const [error, setError] = useState<string | null>(null);

	const submit = () => {
		const v = Math.min(20, Math.max(0, Math.round(videoCount)));
		const a = Math.min(20, Math.max(0, Math.round(audioCount)));
		const ops: SeqOp[] = [];
		if (v > 0) ops.push({ op: 'add_track', kind: 'video', count: v });
		if (a > 0) ops.push({ op: 'add_track', kind: 'audio', count: a });
		void submitOps(ops, 'Add Tracks', setError);
	};

	useDialogKeys(submit);
	return (
		<Modal title="Add Tracks" onClose={closeDialog} width={360} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Video Tracks</span>
					<div className="dlg-row"><input type="number" className="dlg-num" min={0} max={20} autoFocus value={videoCount} onChange={(e) => setVideoCount(Number(e.target.value))} /><span className="dim">tracks (0–20)</span></div>
					<span className="dlg-lbl">Audio Tracks</span>
					<div className="dlg-row"><input type="number" className="dlg-num" min={0} max={20} value={audioCount} onChange={(e) => setAudioCount(Number(e.target.value))} /><span className="dim">tracks (0–20)</span></div>
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

const NewBinDialog: React.FC = () => {
	const project = useProject();
	const [name, setName] = useState(() => `Bin ${(project?.bins.length ?? 0) + 1}`);
	const [parent, setParent] = useState('');
	const [error, setError] = useState<string | null>(null);

	const submit = () => {
		const clean = name.trim();
		if (!clean) {
			setError('Bin name cannot be empty.');
			return;
		}
		void submitOps([{ op: 'add_bin', name: clean, parent: parent || null }], `New bin ${clean}`, setError);
	};

	useDialogKeys(submit);
	return (
		<Modal title="New Bin" onClose={closeDialog} width={380} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Bin Name</span>
					<input type="text" className="dlg-wfull" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
					<span className="dlg-lbl">Parent Bin</span>
					<select value={parent} onChange={(e) => setParent(e.target.value)}>
						<option value="">Project Root</option>
						{project?.bins.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
					</select>
				</div>
				{error ? <div className="dlg-error">{error}</div> : null}
			</div>
		</Modal>
	);
};

const NewItemDialog: React.FC = () => {
	const seq = useSeq();
	const [kind, setKind] = useState<'adjustment' | 'color' | 'black' | 'transparent'>('color');
	const [color, setColor] = useState('#1E88E5');

	const submit = () => {
		closeDialog();
		void newSyntheticItem(kind, kind === 'color' ? color : undefined);
	};

	useDialogKeys(submit);
	return (
		<Modal title="New Synthetic Item" onClose={closeDialog} width={390} footer={<DialogFooter onOk={submit} />}>
			<div className="dlg-form">
				<div className="dlg-grid">
					<span className="dlg-lbl">Item Type</span>
					<select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
						<option value="color">Color Matte…</option>
						<option value="adjustment">Adjustment Layer</option>
						<option value="black">Black Video</option>
						<option value="transparent">Transparent Video</option>
					</select>
					{kind === 'color' ? (
						<>
							<span className="dlg-lbl">Matte Color</span>
							<div className="dlg-row"><Swatch value={color} onChange={setColor} /><span className="dim">{color}</span></div>
						</>
					) : null}
					<span className="dlg-lbl">Format</span>
					<span className="dlg-val dim">{seq ? `${seq.width}×${seq.height} · ${seq.fps} fps` : 'Sequence defaults'}</span>
				</div>
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 7. Keyboard Shortcuts
const KB_ROWS: { code: string; label: string; w?: number }[][] = [
	[
		{ code: '`', label: '`' }, { code: '1', label: '1' }, { code: '2', label: '2' }, { code: '3', label: '3' }, { code: '4', label: '4' },
		{ code: '5', label: '5' }, { code: '6', label: '6' }, { code: '7', label: '7' }, { code: '8', label: '8' }, { code: '9', label: '9' },
		{ code: '0', label: '0' }, { code: '-', label: '-' }, { code: '=', label: '=' }, { code: 'Backspace', label: 'Bksp', w: 52 },
	],
	[
		{ code: 'Q', label: 'Q' }, { code: 'W', label: 'W' }, { code: 'E', label: 'E' }, { code: 'R', label: 'R' }, { code: 'T', label: 'T' },
		{ code: 'Y', label: 'Y' }, { code: 'U', label: 'U' }, { code: 'I', label: 'I' }, { code: 'O', label: 'O' }, { code: 'P', label: 'P' },
		{ code: '[', label: '[' }, { code: ']', label: ']' }, { code: '\\', label: '\\' }, { code: 'Delete', label: 'Del', w: 46 },
	],
	[
		{ code: 'A', label: 'A' }, { code: 'S', label: 'S' }, { code: 'D', label: 'D' }, { code: 'F', label: 'F' }, { code: 'G', label: 'G' },
		{ code: 'H', label: 'H' }, { code: 'J', label: 'J' }, { code: 'K', label: 'K' }, { code: 'L', label: 'L' }, { code: ';', label: ';' },
		{ code: "'", label: "'" }, { code: 'Home', label: 'Home', w: 44 }, { code: 'End', label: 'End', w: 40 },
	],
	[
		{ code: 'Z', label: 'Z' }, { code: 'X', label: 'X' }, { code: 'C', label: 'C' }, { code: 'V', label: 'V' }, { code: 'B', label: 'B' },
		{ code: 'N', label: 'N' }, { code: 'M', label: 'M' }, { code: ',', label: ',' }, { code: '.', label: '.' }, { code: '/', label: '/' },
		{ code: 'Space', label: 'Space', w: 72 }, { code: 'Left', label: '←' }, { code: 'Up', label: '↑' }, { code: 'Down', label: '↓' }, { code: 'Right', label: '→' },
	],
];

interface ShortcutEntry { id: string; label: string; group: string; keys: string[] }

function commandGroup(c: Command): string {
	if (c.menu) return c.menu.split('/')[0];
	if (c.id.startsWith('tool.')) return 'Tools';
	if (c.id.startsWith('play.')) return 'Playback';
	if (c.id.startsWith('tl.')) return 'Timeline panel';
	if (c.id.startsWith('seq.')) return 'Sequence';
	return 'Application';
}

function parseShortcutMods(k: string) {
	const parts = k.split('+');
	const base = parts[parts.length - 1];
	const mods = new Set(parts.slice(0, -1));
	return { ctrl: mods.has('Ctrl'), alt: mods.has('Alt'), shift: mods.has('Shift'), base };
}

const ShortcutsDialog: React.FC = () => {
	const [query, setQuery] = useState('');
	const [modCtrl, setModCtrl] = useState(false);
	const [modAlt, setModAlt] = useState(false);
	const [modShift, setModShift] = useState(false);
	const [pickedKey, setPickedKey] = useState<string | null>(null);

	const entries = useMemo<ShortcutEntry[]>(() => {
		const cmdRows: ShortcutEntry[] = COMMANDS.filter((c) => c.when?.() ?? true).map((c) => ({ id: c.id, label: c.label, group: commandGroup(c), keys: c.keys ?? [] }));
		const winRows: ShortcutEntry[] = PANELS.filter((p) => p.key).map((p) => ({ id: `win.${p.id}`, label: `Panel: ${p.title}`, group: 'Window', keys: [p.key!] }));
		return [...cmdRows, ...winRows];
	}, []);

	const mappedBaseKeys = useMemo(() => {
		const set = new Set<string>();
		for (const e of entries) {
			for (const k of e.keys) {
				const p = parseShortcutMods(k);
				if (p.ctrl === modCtrl && p.alt === modAlt && p.shift === modShift) set.add(p.base.toUpperCase());
			}
		}
		return set;
	}, [entries, modCtrl, modAlt, modShift]);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return entries.filter((e) => {
			if (pickedKey) {
				const hit = e.keys.some((k) => {
					const p = parseShortcutMods(k);
					return p.base.toUpperCase() === pickedKey.toUpperCase() && p.ctrl === modCtrl && p.alt === modAlt && p.shift === modShift;
				});
				if (!hit) return false;
			}
			if (!q) return true;
			return e.label.toLowerCase().includes(q) || e.group.toLowerCase().includes(q) || e.keys.some((k) => k.toLowerCase().includes(q));
		});
	}, [entries, query, pickedKey, modCtrl, modAlt, modShift]);

	const grouped = useMemo(() => {
		const groups = new Map<string, ShortcutEntry[]>();
		for (const e of filtered) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
		return [...groups.entries()];
	}, [filtered]);

	useDialogKeys(undefined, closeDialog);
	return (
		<Modal title="Keyboard Shortcuts" onClose={closeDialog} width={760} footer={<DialogFooter onOk={closeDialog} okLabel="Done" />}>
			<div className="dlg-form">
				<div className="dlg-kb-top">
					<div className="dlg-kb-search">
						<Icon name="search" size={14} />
						<input type="text" autoFocus placeholder="Search commands or shortcuts…" value={query} onChange={(e) => setQuery(e.target.value)} />
					</div>
					<div className="dlg-kb-mods">
						<button type="button" className={`dlg-mod${modCtrl ? ' on' : ''}`} onClick={() => setModCtrl((v) => !v)}>Ctrl</button>
						<button type="button" className={`dlg-mod${modAlt ? ' on' : ''}`} onClick={() => setModAlt((v) => !v)}>Alt</button>
						<button type="button" className={`dlg-mod${modShift ? ' on' : ''}`} onClick={() => setModShift((v) => !v)}>Shift</button>
						{pickedKey ? <button type="button" className="dlg-mod on" onClick={() => setPickedKey(null)}>Key: {pickedKey} ✕</button> : null}
					</div>
				</div>
				<div className="dlg-kbd">
					{KB_ROWS.map((row, ri) => (
						<div key={ri} className="dlg-kbd-row">
							{row.map((k) => {
								const isMapped = mappedBaseKeys.has(k.code.toUpperCase());
								const isActive = pickedKey?.toUpperCase() === k.code.toUpperCase();
								return (
									<button key={k.code} type="button" style={k.w ? { minWidth: k.w } : undefined}
										className={`dlg-key${isMapped ? ' mapped' : ''}${isActive ? ' active' : ''}`}
										onClick={() => setPickedKey(isActive ? null : k.code)}>
										{k.label}
									</button>
								);
							})}
						</div>
					))}
				</div>
				<div className="dlg-kb-list">
					{grouped.length === 0 ? <div className="panel-empty">No matching commands.</div> : grouped.map(([group, list]) => (
						<div key={group}>
							<div className="dlg-kb-group">{group} ({list.length})</div>
							{list.map((c) => (
								<div key={c.id} className="dlg-kb-row">
									<span>{c.label}</span>
									<span className="dlg-kb-keys">
										{c.keys.length ? c.keys.map((k) => <span key={k} className="dlg-kbd-pill">{k}</span>) : <span className="dim">—</span>}
									</span>
								</div>
							))}
						</div>
					))}
				</div>
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 8. About & Hardware Info
const appIcon = new URL('../../assets/icon.png', import.meta.url).href;
const AboutDialog: React.FC = () => {
	const system = useEd((s) => s.system) as (SystemHardware & { version?: string }) | null, licence = useEd((s) => s.licence), pc = useThisPc();
	const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
	const again = async () => {
		setBusy(true);
		try {
			const r = await fetch('/api/v2/system?refresh=1', { headers: { 'X-Studio': '1' } });
			if (r.ok) useEd.setState({ system: await r.json() });
		} finally { setBusy(false); }
	};
	useDialogKeys(closeDialog, closeDialog);
	const encoders = system ? Object.entries(system.encoders).filter(([, ok]) => ok).map(([k]) => k) : [];
	const facts: [string, string][] = system ? [
		['Graphics card', system.gpu ? `${system.gpu.name}, ${(system.gpu.vramTotalMb / 1024).toFixed(0)} GB, driver ${system.gpu.driver}` : system.forceCpu ? 'Switched off' : 'None that can help with video'],
		['Processor', `${system.cpuModel}, ${system.cores} cores`],
		['Memory', `${system.freeRamGb} of ${system.totalRamGb} GB free`],
		['Video encoder', encoders.length ? `${system.preferredEncoder}${encoders.length > 1 ? ` (also ${encoders.filter((e) => e !== system.preferredEncoder).join(', ')})` : ''}` : 'None found'],
		['Drive', `${system.outputDrive}${system.freeDiskGb !== null ? `, ${system.freeDiskGb} GB free` : ''}`],
		['FFmpeg', system.ffmpegVersion ?? 'Missing'],
	] : [];
	const version = system?.version ? `Version ${system.version}` : 'Running from the source code';
	const copy = async () => {
		await navigator.clipboard.writeText([`Chumps Lab Studio, ${version}`, navigator.userAgent.match(/Windows NT [\d.]+/)?.[0] ?? navigator.platform, ...facts.map(([k, v]) => `${k}: ${v}`), ...pc.map((x) => `${x.name}: ${x.say}`)].join('\n'));
		setCopied(true);
	};
	return (
		<Modal title="About Chumps Lab Studio" onClose={closeDialog} width={520} footer={
			<div className="dlg-foot-split">
				<button className="btn" type="button" disabled={!system} onClick={() => void copy()} title="Copies what stands here, for an e-mail to support. No file names, no keys.">{copied ? 'Copied' : 'Copy for support'}</button>
				<button className="btn" type="button" disabled={busy} onClick={() => void again()}>{busy ? 'Looking…' : 'Look again'}</button>
				<button className="btn" type="button" onClick={() => useEd.setState({ dialog: 'notices' })}>Notices &amp; Licences…</button>
				<span className="grow" />
				<button className="btn primary" type="button" onClick={closeDialog}>Close</button>
			</div>
		}>
			<div className="dlg-about" data-testid="about">
				<div className="dlg-about-head">
					<img src={appIcon} width={52} height={52} alt="" />
					<div>
						<div className="dlg-about-title">Chumps Lab Studio</div>
						<div className="dlg-about-ver">{version}{licence && licence.state !== 'off' ? <> · {licence.state === 'licensed' ? 'Licensed' : 'Not licensed'} <button type="button" className="dlg-link" onClick={() => useEd.setState({ dialog: 'licence' })}>Licence…</button></> : null}</div>
					</div>
				</div>
				<div className="dlg-note">Everything runs on this PC, and your recordings are not uploaded. If you connect an online AI model in Settings, that model gets the words that are spoken, text on the screen, and single pictures of the video.</div>
				{pc.length ? <ul className="home-pc">{pc.map((x) => <li key={x.name} className={x.ok ? 'ok' : ''}><Icon name={x.ok ? 'check' : 'diamond'} size={13} /><b>{x.name}</b><span>{x.say}</span></li>)}</ul> : null}
				<div className="dlg-sep" />
				{facts.length ? <div className="dlg-grid">{facts.map(([k, v]) => <React.Fragment key={k}><span className="dlg-lbl">{k}</span><span className="dlg-val">{v}</span></React.Fragment>)}</div> : <div className="dim">Looking at this PC…</div>}
			</div>
		</Modal>
	);
};

// ------------------------------------------------------------------ 9. Settings, First-Run Storage Picker & Legal Notices (T-0063)
type CloudProv = 'openrouter' | 'openai' | 'anthropic' | 'custom';
type AiModePref = 'auto' | 'local' | 'cloud' | 'off';

interface StudioBridge {
	isElectron?: boolean;
	pickDirectory?: (defaultPath?: string) => Promise<string | null>;
	secretsStatus?: () => Promise<{ available: boolean; backend: string; configured: Record<CloudProv, boolean> }>;
	setSecret?: (provider: CloudProv, apiKey: string) => Promise<{ available: boolean; backend: string; configured: Record<CloudProv, boolean> }>;
	clearSecret?: (provider: CloudProv) => Promise<{ available: boolean; backend: string; configured: Record<CloudProv, boolean> }>;
	restart?: () => Promise<void>;
}

const getBridge = (): StudioBridge | undefined => (window as unknown as { studio?: StudioBridge }).studio;

interface SettingsSnapshotPayload {
	settings: {
		setupCompleted: boolean;
		studioRoot?: string;
		localModelUrl: string;
		localModelName?: string;
		cloudProvider: CloudProv;
		cloudBaseUrl?: string;
		cloudModel?: string;
		aiMode: AiModePref;
		offlineMode: boolean;
		speechEngine: 'auto' | 'parakeet' | 'whisper';
		whisperProgram?: string;
		whisperModel?: string;
	};
	paths: {
		studioRoot: string;
		studioRootSource: 'env' | 'settings' | 'adopted' | 'localappdata';
		configFile: string;
		packaged: boolean;
		projectsDir: string;
	};
	drives: Array<{ drive: string; targetPath: string; freeGb: number; totalGb: number; recommended: boolean }>;
	secrets: {
		backend: string;
		dpapiAvailable: boolean;
		configured: Record<CloudProv, boolean>;
		envConfigured: Record<CloudProv, boolean>;
	};
	runtimeOffline?: boolean;
	restartRequired?: boolean;
}

const SOURCE_LABELS: Record<SettingsSnapshotPayload['paths']['studioRootSource'], string> = {
	env: 'CLS_STUDIO_ROOT env override',
	settings: 'Saved user setting',
	adopted: 'Auto-adopted D:\\ChumpsLabStudio',
	localappdata: 'Default AppData\\Local',
};

const SettingsDialog: React.FC = () => {
	const [snap, setSnap] = useState<SettingsSnapshotPayload | null>(null);
	const [studioRoot, setStudioRoot] = useState('');
	const [aiMode, setAiMode] = useState<AiModePref>('auto');
	const [localModelUrl, setLocalModelUrl] = useState('http://127.0.0.1:8081');
	const [localModelName, setLocalModelName] = useState(''), [localModels, setLocalModels] = useState<string[]>([]);
	const [cloudProvider, setCloudProvider] = useState<CloudProv>('openrouter');
	const [cloudBaseUrl, setCloudBaseUrl] = useState('');
	const [cloudModel, setCloudModel] = useState('');
	const [offlineMode, setOfflineMode] = useState(false);
	const [speech, setSpeech] = useState<{ engine: 'auto' | 'parakeet' | 'whisper'; program: string; model: string }>({ engine: 'auto', program: '', model: '' });
	const [whisper, setWhisper] = useState<{ ready: boolean; message: string; models: { file: string; name: string; bytes: number }[] } | null>(null);
	const [packsSnap, setPacksSnap] = useState<PacksSnapshotUi | null>(null);
	const [expandedPack, setExpandedPack] = useState<PackIdUi | null>(null);
	const [secretInput, setSecretInput] = useState('');
	const [electronSec, setElectronSec] = useState<Record<CloudProv, boolean> | null>(null);
	const [probeMsg, setProbeMsg] = useState<string | null>(null);
	const [secretMsg, setSecretMsg] = useState<string | null>(null);
	const [statusMsg, setStatusMsg] = useState<string | null>(null);
	const [err, setErr] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	useDialogKeys(undefined, closeDialog);

	const load = async () => {
		try {
			const r = await fetch('/api/v2/settings', { headers: { 'X-Studio': '1' } });
			if (!r.ok) throw new Error(`Settings load failed (${r.status})`);
			const d = (await r.json()) as SettingsSnapshotPayload;
			setSnap(d);
			setStudioRoot(d.settings.studioRoot || d.paths.studioRoot);
			setAiMode(d.settings.aiMode);
			setLocalModelUrl(d.settings.localModelUrl || 'http://127.0.0.1:8081');
			setLocalModelName(d.settings.localModelName || '');
			setCloudProvider(d.settings.cloudProvider);
			setCloudBaseUrl(d.settings.cloudBaseUrl || '');
			setCloudModel(d.settings.cloudModel || '');
			setOfflineMode(d.settings.offlineMode);
			setSpeech({ engine: d.settings.speechEngine, program: d.settings.whisperProgram || '', model: d.settings.whisperModel || '' });
			const bridge = getBridge();
			if (bridge?.secretsStatus) {
				const st = await bridge.secretsStatus().catch(() => null);
				if (st?.configured) setElectronSec(st.configured);
			}
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
		}
	};

	useEffect(() => { void load(); }, []);
	useEffect(() => { void fetchPacksSnapshot().then(setPacksSnap).catch(() => undefined); }, []);

	// Says at once whether there is a Whisper in the folder that was typed.
	useEffect(() => {
		if (speech.engine !== 'whisper') return;
		const t = setTimeout(() => void fetch('/api/v2/settings/whisper', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ cli: speech.program, model: speech.model }) }).then((r) => r.json()).then(setWhisper).catch(() => setWhisper(null)), 250);
		return () => clearTimeout(t);
	}, [speech.engine, speech.program, speech.model]);

	const pickDir = async () => {
		const bridge = getBridge();
		if (!bridge?.pickDirectory) return;
		const chosen = await bridge.pickDirectory(studioRoot);
		if (chosen) setStudioRoot(chosen);
	};

	const testLocal = async (url: string) => {
		setProbeMsg('Looking…');
		try {
			const r = await fetch('/api/v2/settings/test-local', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ url }),
			});
			const j = (await r.json()) as { ok?: boolean; models?: string[]; error?: string | null };
			setLocalModels(j.models ?? []);
			setProbeMsg(j.ok ? `Connected. It offers: ${j.models?.join(', ')}` : `Nothing usable answers there: ${j.error ?? 'no answer'}`);
		} catch (e) {
			setProbeMsg(e instanceof Error ? e.message : String(e));
		}
	};

	const saveKey = async () => {
		const val = secretInput.trim();
		if (!val) return;
		setErr(null);
		setSecretMsg('Encrypting key…');
		try {
			const bridge = getBridge();
			if (bridge?.setSecret) {
				const st = await bridge.setSecret(cloudProvider, val);
				setElectronSec(st.configured);
				setSecretMsg(`Saved ${cloudProvider} key in Electron safeStorage (DPAPI).`);
			} else {
				const r = await fetch('/api/v2/settings/secret', {
					method: 'POST',
					headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
					body: JSON.stringify({ provider: cloudProvider, apiKey: val }),
				});
				const j = (await r.json()) as { ok?: boolean; secrets?: SettingsSnapshotPayload['secrets']; error?: string };
				if (!r.ok) throw new Error(j.error || `Failed (${r.status})`);
				if (j.secrets && snap) setSnap({ ...snap, secrets: j.secrets });
				setSecretMsg(`Saved ${cloudProvider} key encrypted (${j.secrets?.backend ?? 'dpapi'}).`);
			}
			setSecretInput('');
		} catch (e) {
			setSecretMsg(null);
			setErr(e instanceof Error ? e.message : String(e));
		}
	};

	const clearKey = async () => {
		setErr(null);
		setSecretMsg('Removing key…');
		try {
			const bridge = getBridge();
			if (bridge?.clearSecret) {
				const st = await bridge.clearSecret(cloudProvider);
				setElectronSec(st.configured);
			} else {
				const r = await fetch('/api/v2/settings/secret', {
					method: 'POST',
					headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
					body: JSON.stringify({ provider: cloudProvider, apiKey: null }),
				});
				const j = (await r.json()) as { secrets?: SettingsSnapshotPayload['secrets']; error?: string };
				if (!r.ok) throw new Error(j.error || `Failed (${r.status})`);
				if (j.secrets && snap) setSnap({ ...snap, secrets: j.secrets });
			}
			setSecretMsg(`Cleared saved ${cloudProvider} key.`);
		} catch (e) {
			setSecretMsg(null);
			setErr(e instanceof Error ? e.message : String(e));
		}
	};

	const saveAll = async () => {
		setBusy(true);
		setErr(null);
		setStatusMsg(null);
		try {
			const r = await fetch('/api/v2/settings', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({
					setupCompleted: true,
					studioRoot,
					aiMode,
					localModelUrl,
					localModelName,
					cloudProvider,
					cloudBaseUrl,
					cloudModel,
					offlineMode,
					speechEngine: speech.engine,
					whisperProgram: speech.program,
					whisperModel: speech.model,
				}),
			});
			const j = (await r.json()) as SettingsSnapshotPayload & { error?: string };
			if (!r.ok) throw new Error(j.error || `Save failed (${r.status})`);
			setSnap(j);
			setStatusMsg(j.restartRequired ? 'Settings saved. Restart the app for storage folder or offline-mode changes to take full effect.' : 'Settings saved.');
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(false);
		}
	};

	const keyConfigured = !!(electronSec?.[cloudProvider] || snap?.secrets.configured[cloudProvider]);
	const envKeyConfigured = !!snap?.secrets.envConfigured[cloudProvider];
	const canBrowse = !!getBridge()?.pickDirectory;

	return (
		<Modal
			title="Settings & Preferences"
			onClose={closeDialog}
			width={600}
			footer={
				<div className="dlg-foot-split">
					<button type="button" className="btn" onClick={() => useEd.setState({ dialog: 'notices' })}>Notices &amp; Licences…</button>
					<span className="grow" />
					<button type="button" className="btn" onClick={closeDialog}>Close</button>
					<button type="button" className="btn primary" data-testid="settings-save-btn" disabled={busy || !snap} onClick={() => void saveAll()}>
						{busy ? 'Saving…' : 'Save Settings'}
					</button>
				</div>
			}
		>
			<div className="dlg-form set-dialog" data-testid="settings-dialog">
				{!snap && !err ? <div className="dim">Loading settings…</div> : null}
				{snap ? (
					<>
						<div className="set-section">
							<div className="set-sec-title">Storage &amp; Projects Folder</div>
							<div className="set-row">
								<input
									type="text"
									className="dlg-wfull"
									data-testid="settings-studio-root"
									value={studioRoot}
									onChange={(e) => setStudioRoot(e.target.value)}
									onKeyDown={(e) => e.stopPropagation()}
								/>
								{canBrowse ? <button type="button" className="btn" onClick={() => void pickDir()}>Browse…</button> : null}
							</div>
							<div className="dlg-note">
								Active: <code>{snap.paths.studioRoot}</code> ({SOURCE_LABELS[snap.paths.studioRootSource]})
							</div>
							{snap.drives.length ? (
								<div className="set-drives">
									{snap.drives.map((d) => (
										<button
											key={d.drive}
											type="button"
											className={`drive-chip${studioRoot === d.targetPath ? ' on' : ''}`}
											onClick={() => setStudioRoot(d.targetPath)}
										>
											<b>{d.drive}</b> {d.freeGb} GB free{d.recommended ? ' · Recommended' : ''}
										</button>
									))}
								</div>
							) : null}
						</div>

						<div className="dlg-sep" />

						<div className="set-section">
							<div className="set-sec-title">AI Routing &amp; Local Model</div>
							<div className="dlg-grid">
								<span className="dlg-lbl">AI Mode</span>
								<select value={aiMode} onChange={(e) => setAiMode(e.target.value as AiModePref)} data-testid="settings-ai-mode">
									<option value="auto">Automatic: the one on this PC first, then the online one</option>
									<option value="local">Only the one on this PC: nothing goes online</option>
									<option value="cloud">The online one first</option>
									<option value="off">Off (editing tools only)</option>
								</select>
								<span className="dlg-lbl">Model on This PC</span>
								<div className="set-row">
									{([['LM Studio', 1234], ['Ollama', 11434], ['llama.cpp', 8081]] as const).map(([name, port]) => <button key={port} type="button" className="btn" data-testid={`settings-local-${port}`} onClick={() => { const url = `http://127.0.0.1:${port}`; setLocalModelUrl(url); setLocalModelName(''); void testLocal(url); }}>{name}</button>)}
								</div>
								<span className="dlg-lbl">Its Address</span>
								<div className="set-row">
									<input
										type="text"
										className="dlg-wfull"
										data-testid="settings-local-url"
										value={localModelUrl}
										onChange={(e) => setLocalModelUrl(e.target.value)}
										onKeyDown={(e) => e.stopPropagation()}
									/>
									<button type="button" className="btn" data-testid="settings-test-local" onClick={() => void testLocal(localModelUrl)}>Test</button>
								</div>
								<span className="dlg-lbl">Which Model</span>
								<input
									type="text"
									className="dlg-wfull"
									list="local-models"
									placeholder="The first one it offers"
									value={localModelName}
									onChange={(e) => setLocalModelName(e.target.value)}
									onKeyDown={(e) => e.stopPropagation()}
								/>
							</div>
							<datalist id="local-models">{localModels.map((m) => <option key={m} value={m} />)}</datalist>
							{probeMsg ? <div className="dlg-note" data-testid="settings-local-status">{probeMsg}</div> : null}
							<div className="dlg-note">Start the program first, load a model in it, and give it a context length of 32768 or more. Models below about 7 billion parameters are usually too weak for this.</div>
						</div>

						<div className="dlg-sep" />

						<div className="set-section">
							<div className="set-sec-title">Online Model with Your Own Key</div>
							<div className="dlg-grid">
								<span className="dlg-lbl">Provider</span>
								<select value={cloudProvider} onChange={(e) => setCloudProvider(e.target.value as CloudProv)} data-testid="settings-cloud-provider">
									<option value="openrouter">OpenRouter</option>
									<option value="openai">OpenAI</option>
									<option value="anthropic">Anthropic</option>
									<option value="custom">Custom OpenAI-compatible</option>
								</select>
								{cloudProvider === 'custom' ? (
									<>
										<span className="dlg-lbl">Base URL</span>
										<input
											type="text"
											className="dlg-wfull"
											placeholder="https://api.example.com/v1"
											value={cloudBaseUrl}
											onChange={(e) => setCloudBaseUrl(e.target.value)}
											onKeyDown={(e) => e.stopPropagation()}
										/>
									</>
								) : null}
								<span className="dlg-lbl">Model Name</span>
								<input
									type="text"
									className="dlg-wfull"
									placeholder={{ anthropic: 'claude-opus-5-6 (claude-sonnet-5-6 costs half)', openai: 'The name of a model your key can use', openrouter: 'A free one, unless you enter another', custom: 'The name of the model' }[cloudProvider]}
									value={cloudModel}
									onChange={(e) => setCloudModel(e.target.value)}
									onKeyDown={(e) => e.stopPropagation()}
								/>
								<span className="dlg-lbl">API Key</span>
								<div className="set-row">
									<input
										type="password"
										className="dlg-wfull"
										data-testid="settings-secret-input"
										placeholder={keyConfigured ? 'Key encrypted & saved (enter new key to replace)' : 'Paste the key. Windows encrypts it for your user.'}
										value={secretInput}
										onChange={(e) => setSecretInput(e.target.value)}
										onKeyDown={(e) => e.stopPropagation()}
									/>
									<button type="button" className="btn" data-testid="settings-secret-save" disabled={!secretInput.trim()} onClick={() => void saveKey()}>Save Key</button>
									<button type="button" className="btn" data-testid="settings-secret-clear" disabled={!keyConfigured} onClick={() => void clearKey()}>Clear</button>
								</div>
							</div>
							<div className="dlg-note" data-testid="settings-secret-status">
								Key status for <b>{cloudProvider}</b>: {keyConfigured ? 'Encrypted & configured' : 'Not set'}
								{envKeyConfigured ? ' (from environment variable)' : ` (backend: ${getBridge()?.setSecret ? 'electron-safestorage' : snap.secrets.backend})`}
								{secretMsg ? ` — ${secretMsg}` : ''}
							</div>
						</div>

						<div className="dlg-sep" />

						<div className="set-section" data-testid="settings-speech">
							<div className="set-sec-title">Speech Recognition</div>
							<div className="dlg-grid">
								<span className="dlg-lbl">Engine</span>
								<select value={speech.engine} data-testid="settings-speech-engine" onChange={(e) => setSpeech({ ...speech, engine: e.target.value as 'auto' | 'parakeet' | 'whisper' })}>
									<option value="auto">Automatic: Parakeet if its pack is installed, otherwise Whisper</option>
									<option value="parakeet">Parakeet: fast, 25 European languages (the Speech-to-Text pack)</option>
									<option value="whisper">Whisper: English with the model that comes along, 100 languages with a larger one</option>
								</select>
								{speech.engine === 'whisper' ? (
									<>
										<span className="dlg-lbl">whisper.cpp Folder</span>
										<div className="set-row">
											<input type="text" className="dlg-wfull" data-testid="settings-whisper-program" placeholder="Leave empty for the one that is there" value={speech.program} onChange={(e) => setSpeech({ ...speech, program: e.target.value, model: '' })} onKeyDown={(e) => e.stopPropagation()} />
											{canBrowse ? <button type="button" className="btn" onClick={() => void getBridge()!.pickDirectory!(speech.program).then((d) => { if (d) setSpeech({ ...speech, program: d, model: '' }); })}>Browse…</button> : null}
										</div>
										<span className="dlg-lbl">Model</span>
										<select value={speech.model} data-testid="settings-whisper-model" onChange={(e) => setSpeech({ ...speech, model: e.target.value })}>
											<option value="">The best one that is there{whisper?.models[0] ? ` (${whisper.models[0].name})` : ''}</option>
											{speech.model && !whisper?.models.some((m) => m.file === speech.model) ? <option value={speech.model}>{speech.model}</option> : null}
											{whisper?.models.map((m) => <option key={m.file} value={m.file}>{m.name} ({(m.bytes / 1e9).toFixed(1)} GB)</option>)}
										</select>
									</>
								) : null}
							</div>
							{speech.engine === 'whisper' ? <div className="dlg-note" data-testid="settings-whisper-status">{whisper ? `${whisper.message.replace(/\.?$/, '.')} ` : ''}{whisper && !whisper.ready ? 'whisper.cpp is free software: github.com/ggml-org/whisper.cpp (Releases). Models: huggingface.co/ggerganov/whisper.cpp.' : 'A large model hears technical words better, but on a processor it needs about as long as the recording.'}</div> : null}
						</div>

						<div className="dlg-sep" />

						<div className="set-section">
							<div className="set-sec-title">Privacy &amp; Network</div>
							<label className="dlg-check">
								<input
									type="checkbox"
									data-testid="settings-offline-chk"
									checked={offlineMode}
									onChange={(e) => setOfflineMode(e.target.checked)}
								/>
								<span>Strict Offline Mode (blocks all non-local network connections; AI uses local server only)</span>
							</label>
						</div>

						<div className="dlg-sep" />

						<div className="set-section" data-testid="settings-packs-section">
							<div className="set-sec-title">Optional AI Packs (Explicit Opt-In Downloads)</div>
							<div className="dlg-note">
								Core timeline, effects, graphics, captions, and export work with zero AI packs. Optional packs require consent, verify SHA-256 checksums, and credit licences.
							</div>
							{packsSnap ? (
								<div className="pack-settings-list">
									{packsSnap.packs.map((p) => {
										const excluded = p.status === 'excluded' || !p.pack.commercialAllowed;
										return (
											<div key={p.packId} className="pack-settings-row" data-testid={`settings-pack-${p.packId}`}>
												<div className="pack-head">
													<span>
														<b>{p.pack.name}</b>{' '}
														<span className="dim">({fmtPackBytes(p.pack.downloadBytes)} · {p.pack.license.spdx} · SHA-256)</span>
													</span>
													<span className={`pack-badge ${p.status}`}>
														{p.ready ? 'Ready' : excluded ? 'Excluded from core' : 'Missing'}
													</span>
												</div>
												{excluded ? (
													<div className="dim" style={{ fontSize: 11 }}>{p.pack.excludedReason ?? p.message}</div>
												) : !p.ready ? (
													<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
														<span className="dim" style={{ fontSize: 11 }}>{p.pack.tagline}</span>
														<button type="button" className="btn" onClick={() => setExpandedPack(expandedPack === p.packId ? null : p.packId)}>
															{expandedPack === p.packId ? 'Hide' : 'Install…'}
														</button>
													</div>
												) : (
													<div className="dim" style={{ fontSize: 11 }}>{p.message}</div>
												)}
												{expandedPack === p.packId && !p.ready && !excluded ? (
													<PackPrompt
														packId={p.packId}
														compact
														onInstalled={() => void fetchPacksSnapshot().then(setPacksSnap)}
														onClose={() => setExpandedPack(null)}
													/>
												) : null}
											</div>
										);
									})}
								</div>
							) : (
								<div className="dim">Checking installed AI packs…</div>
							)}
						</div>
					</>
				) : null}
				{statusMsg ? <div className="set-status-ok" data-testid="settings-status-ok">{statusMsg}{snap?.restartRequired && getBridge()?.restart ? <> <button type="button" className="btn mini" onClick={() => void getBridge()!.restart!()}>Restart now</button></> : null}</div> : null}
				{err ? <div className="dlg-error">{err}</div> : null}
			</div>
		</Modal>
	);
};

const FirstRunStorageDialog: React.FC = () => {
	const [snap, setSnap] = useState<SettingsSnapshotPayload | null>(null);
	const [chosen, setChosen] = useState('');
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState<string | null>(null);

	useDialogKeys(undefined, closeDialog);

	useEffect(() => {
		void fetch('/api/v2/settings', { headers: { 'X-Studio': '1' } })
			.then((r) => r.json())
			.then((d: SettingsSnapshotPayload) => {
				setSnap(d);
				const rec = d.drives.find((x) => x.recommended);
				setChosen(rec?.targetPath || d.paths.studioRoot);
			})
			.catch((e) => setErr(e instanceof Error ? e.message : String(e)));
	}, []);

	const confirm = async () => {
		if (!chosen.trim()) return;
		setBusy(true);
		setErr(null);
		try {
			const r = await fetch('/api/v2/settings', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ studioRoot: chosen, setupCompleted: true }),
			});
			const j = (await r.json()) as { error?: string; restartRequired?: boolean };
			if (!r.ok) throw new Error(j.error || `Setup failed (${r.status})`);
			if (j.restartRequired) {
				// Until then a new project would still go into the old place.
				const bridge = getBridge();
				if (bridge?.restart) { await bridge.restart(); return; }
				throw new Error('Saved. Please start the program again now, so that it uses this folder.');
			}
			closeDialog();
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(false);
		}
	};

	const pickDir = async () => {
		const bridge = getBridge();
		if (!bridge?.pickDirectory) return;
		const res = await bridge.pickDirectory(chosen);
		if (res) setChosen(res);
	};

	const cDrive = snap?.drives.find((d) => d.drive === 'C:');
	const lowC = !!cDrive && cDrive.freeGb < 20;

	return (
		<Modal
			title="Welcome! Where should your projects go?"
			onClose={closeDialog}
			width={560}
			footer={
				<div className="dlg-foot-split">
					<button type="button" className="btn" onClick={() => useEd.setState({ dialog: 'settings' })}>All Settings…</button>
					<span className="grow" />
					<button type="button" className="btn primary" data-testid="first-run-confirm-btn" disabled={busy || !chosen.trim()} onClick={() => void confirm()}>
						{busy ? 'Saving…' : 'Use This Folder'}
					</button>
				</div>
			}
		>
			<div className="dlg-form" data-testid="first-run-dialog">
				<div className="dlg-note">
					Your projects and everything the program makes for them are kept in this folder. Videos are large, so choose a drive with plenty of space. You can change it later in the settings.
				</div>
				{lowC ? (
					<div className="ex-secret-warn">
						Drive C: has only {cDrive.freeGb} GB free. Storing caches and renders on a secondary drive is recommended.
					</div>
				) : null}
				{snap?.drives.length ? (
					<div className="set-drives">
						{snap.drives.map((d) => (
							<button
								key={d.drive}
								type="button"
								className={`drive-chip${chosen === d.targetPath ? ' on' : ''}`}
								onClick={() => setChosen(d.targetPath)}
							>
								<b>{d.drive}</b> {d.freeGb} GB free / {d.totalGb} GB{d.recommended ? ' · Recommended' : ''}
							</button>
						))}
					</div>
				) : null}
				<div className="set-row">
					<input
						type="text"
						className="dlg-wfull"
						data-testid="first-run-root-input"
						value={chosen}
						onChange={(e) => setChosen(e.target.value)}
						onKeyDown={(e) => e.stopPropagation()}
					/>
					{getBridge()?.pickDirectory ? <button type="button" className="btn" onClick={() => void pickDir()}>Browse…</button> : null}
				</div>
				{err ? <div className="dlg-error">{err}</div> : null}
			</div>
		</Modal>
	);
};

interface NoticesData {
	thirdPartyNotices: { available: boolean; path: string | null; markdown: string };
	chromium: { available: boolean; sizeBytes: number; url: string; note: string };
	ccByCredits: { available: boolean; path: string | null; markdown: string; note: string };
	modelAttributions: Array<{ id: string; name: string; license: string; source: string; attribution: string; notes: string }>;
}

const NoticesDialog: React.FC = () => {
	const [tab, setTab] = useState<'thirdparty' | 'models' | 'ccby' | 'chromium'>('thirdparty');
	const [filter, setFilter] = useState('');
	const [data, setData] = useState<NoticesData | null>(null);
	const [err, setErr] = useState<string | null>(null);

	useDialogKeys(closeDialog, closeDialog);

	useEffect(() => {
		void fetch('/api/v2/notices', { headers: { 'X-Studio': '1' } })
			.then((r) => r.json())
			.then((d: NoticesData) => setData(d))
			.catch((e) => setErr(e instanceof Error ? e.message : String(e)));
	}, []);

	const filteredNoticeLines = useMemo(() => {
		if (!data?.thirdPartyNotices.markdown) return '';
		const q = filter.trim().toLowerCase();
		if (!q) return data.thirdPartyNotices.markdown;
		return data.thirdPartyNotices.markdown
			.split(/\r?\n/)
			.filter((l) => l.startsWith('#') || l.startsWith('|---') || l.toLowerCase().includes(q))
			.join('\n');
	}, [data, filter]);

	return (
		<Modal
			title="Third-Party Notices, Model Attributions & Licences"
			onClose={closeDialog}
			width={720}
			footer={<DialogFooter onOk={closeDialog} okLabel="Close" />}
		>
			<div className="dlg-form notice-dialog" data-testid="notices-dialog">
				<div className="notice-tabs">
					<button type="button" className={`notice-tab${tab === 'thirdparty' ? ' on' : ''}`} data-testid="notices-tab-thirdparty" onClick={() => setTab('thirdparty')}>Third-Party Notices</button>
					<button type="button" className={`notice-tab${tab === 'models' ? ' on' : ''}`} data-testid="notices-tab-models" onClick={() => setTab('models')}>Parakeet &amp; AI Models</button>
					<button type="button" className={`notice-tab${tab === 'ccby' ? ' on' : ''}`} data-testid="notices-tab-ccby" onClick={() => setTab('ccby')}>CC-BY Credits</button>
					<button type="button" className={`notice-tab${tab === 'chromium' ? ' on' : ''}`} data-testid="notices-tab-chromium" onClick={() => setTab('chromium')}>Chromium &amp; Electron</button>
				</div>

				{err ? <div className="dlg-error">{err}</div> : null}
				{!data && !err ? <div className="dim">Loading notices…</div> : null}

				{data && tab === 'thirdparty' ? (
					<>
						<input
							type="text"
							placeholder="Filter THIRD_PARTY_NOTICES.md (e.g. remotion, mpl, mit)…"
							value={filter}
							onChange={(e) => setFilter(e.target.value)}
							onKeyDown={(e) => e.stopPropagation()}
						/>
						<pre className="notice-pre" data-testid="notices-thirdparty-body">{filteredNoticeLines}</pre>
					</>
				) : null}

				{data && tab === 'models' ? (
					<div className="notice-cards" data-testid="notices-models-body">
						{data.modelAttributions.map((m) => (
							<div key={m.id} className="notice-card">
								<div className="notice-card-head">
									<b>{m.name}</b>
									<span className="notice-badge">{m.license}</span>
								</div>
								<div className="dlg-note">{m.attribution}</div>
								<div className="dlg-note">Source: <code>{m.source}</code></div>
								<div className="dim" style={{ fontSize: 11 }}>{m.notes}</div>
							</div>
						))}
					</div>
				) : null}

				{data && tab === 'ccby' ? (
					<div className="notice-cards" data-testid="notices-ccby-body">
						<div className="dlg-note">{data.ccByCredits.note}</div>
						<pre className="notice-pre">{data.ccByCredits.markdown}</pre>
					</div>
				) : null}

				{data && tab === 'chromium' ? (
					<div className="notice-cards" data-testid="notices-chromium-body">
						<div className="dlg-note">{data.chromium.note}</div>
						<div className="dlg-note">
							Status: {data.chromium.available ? `Available (${Math.round(data.chromium.sizeBytes / 1024).toLocaleString()} KB)` : 'Unavailable on disk'} ·{' '}
							<a href={data.chromium.url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue2)' }}>Open full Chromium licences in new tab</a>
						</div>
						{data.chromium.available ? (
							<iframe title="Chromium third-party licences" src={data.chromium.url} className="notice-iframe" />
						) : null}
					</div>
				) : null}
			</div>
		</Modal>
	);
};
