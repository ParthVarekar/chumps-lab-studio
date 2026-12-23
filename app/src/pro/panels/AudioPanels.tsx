/**
 * OWNED BY ANTIGRAVITY (see docs/premiere/handoff-antigravity.md, task B).
 * Audio Meters, Audio Track Mixer and Essential Sound.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MusicBox } from '../MusicBox';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import type { Clip, Project, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import '../panels.css';
import { Icon } from '../icons';
import { usePeaks } from './Monitors';
import { findClip, itemById, useEd, useProject, useSeq } from '../store';
import { openMenu, Scrub } from '../ui';

// Peak meter approximation from precomputed media peak envelopes (no Web Audio graph).

type PeakData = { rate: number; peaks: number[] };
const MIN_DB = -60;
const MAX_DB = 0;

function dbFromAmp(amp: number): number {
	if (amp <= 1e-4) return -Infinity;
	return Math.max(MIN_DB, 20 * Math.log10(amp));
}

function dbToPct(db: number): number {
	if (!Number.isFinite(db) || db <= MIN_DB) return 0;
	if (db >= MAX_DB) return 100;
	return ((db - MIN_DB) / (MAX_DB - MIN_DB)) * 100;
}

const PeakSlot: React.FC<{ dir: string | null; path: string; onLoad: (path: string, pk: PeakData) => void }> = ({ dir, path, onLoad }) => {
	const pk = usePeaks(dir, path);
	useEffect(() => { if (pk) onLoad(path, pk); }, [pk, path, onLoad]);
	return null;
};

const PeakCollector: React.FC<{ dir: string | null; seq: Sequence | null; project: Project | null; onMap: (map: Record<string, PeakData>) => void }> = ({ dir, seq, project, onMap }) => {
	const paths = useMemo(() => {
		if (!seq || !project) return [];
		const s = new Set<string>();
		for (const t of seq.audioTracks) {
			for (const c of t.clips) {
				const it = itemById(project, c.itemId);
				if (it?.path) s.add(it.path);
			}
		}
		return [...s];
	}, [seq, project]);
	const mapRef = useRef<Record<string, PeakData>>({});
	const handle = useCallback((p: string, pk: PeakData) => {
		if (mapRef.current[p] === pk) return;
		mapRef.current = { ...mapRef.current, [p]: pk };
		onMap(mapRef.current);
	}, [onMap]);
	return <>{paths.map((p) => <PeakSlot key={p} dir={dir} path={p} onLoad={handle} />)}</>;
};

/** Compute L/R peak dB for a single track at `time` over a 50 ms window. */
function trackLevelsDb(track: Track, time: number, project: Project, peaksByPath: Record<string, PeakData>): { l: number; r: number } {
	let lAmp = 0;
	let rAmp = 0;
	for (const c of track.clips) {
		if (!c.enabled || time < c.start || time >= c.start + c.duration) continue;
		const it = itemById(project, c.itemId);
		const pk = it?.path ? peaksByPath[it.path] : undefined;
		if (!pk || !pk.peaks.length) continue;
		const lt = time - c.start;
		const srcT = Math.max(0, c.srcIn + lt * c.speed);
		const win = Math.max(1, Math.ceil(0.05 * c.speed * pk.rate));
		const startIdx = Math.max(0, Math.floor(srcT * pk.rate));
		let raw = 0;
		for (let i = startIdx; i < Math.min(pk.peaks.length, startIdx + win); i++) {
			if (pk.peaks[i] > raw) raw = pk.peaks[i];
		}
		const vol = c.effects.find((e) => e.type === 'volume');
		const bypass = vol?.params.bypass === true;
		const lvl = !bypass && vol && vol.enabled ? valueAt(vol.params.level, lt, 0 as number) : 0;
		const gain = !bypass && vol ? Number(vol.params.gain ?? 0) : 0;
		const db = lvl + gain + track.volume;
		const amp = raw * Math.pow(10, db / 20);
		const pan = c.effects.find((e) => e.type === 'panner');
		const bal = pan && pan.enabled ? valueAt(pan.params.balance, lt, 0 as number) / 100 : 0;
		lAmp += amp * Math.min(1, 1 - bal);
		rAmp += amp * Math.min(1, 1 + bal);
	}
	return { l: dbFromAmp(lAmp), r: dbFromAmp(rAmp) };
}

function masterLevelsDb(seq: Sequence, time: number, project: Project, peaksByPath: Record<string, PeakData>): { l: number; r: number } {
	const anySolo = seq.audioTracks.some((t) => t.solo);
	let lLin = 0;
	let rLin = 0;
	for (const tr of seq.audioTracks) {
		if (tr.muted || (anySolo && !tr.solo)) continue;
		const lv = trackLevelsDb(tr, time, project, peaksByPath);
		if (Number.isFinite(lv.l)) lLin += Math.pow(10, lv.l / 20);
		if (Number.isFinite(lv.r)) rLin += Math.pow(10, lv.r / 20);
	}
	return { l: dbFromAmp(lLin), r: dbFromAmp(rLin) };
}

const METER_TICKS = [0, -3, -6, -12, -18, -24, -36, -48, -60];

const StereoMeter: React.FC<{ lDb: number; rDb: number; compact?: boolean; resetSignal?: number; showScale?: boolean }> = ({ lDb, rDb, compact, resetSignal = 0, showScale }) => {
	const [holdL, setHoldL] = useState<{ db: number; at: number }>({ db: -Infinity, at: 0 });
	const [holdR, setHoldR] = useState<{ db: number; at: number }>({ db: -Infinity, at: 0 });
	const [clipL, setClipL] = useState(false);
	const [clipR, setClipR] = useState(false);

	useEffect(() => {
		setHoldL({ db: -Infinity, at: 0 });
		setHoldR({ db: -Infinity, at: 0 });
		setClipL(false);
		setClipR(false);
	}, [resetSignal]);

	useEffect(() => {
		const now = performance.now();
		if (lDb >= -0.1) setClipL(true);
		if (rDb >= -0.1) setClipR(true);
		setHoldL((prev) => (lDb >= prev.db || now - prev.at > 1000 ? { db: lDb, at: now } : prev));
		setHoldR((prev) => (rDb >= prev.db || now - prev.at > 1000 ? { db: rDb, at: now } : prev));
	}, [lDb, rDb]);

	useEffect(() => {
		if (!Number.isFinite(holdL.db) && !Number.isFinite(holdR.db)) return;
		const t = setInterval(() => {
			const now = performance.now();
			setHoldL((p) => (now - p.at > 1000 && p.db > lDb ? { db: lDb, at: now } : p));
			setHoldR((p) => (now - p.at > 1000 && p.db > rDb ? { db: rDb, at: now } : p));
		}, 120);
		return () => clearInterval(t);
	}, [holdL.db, holdR.db, lDb, rDb]);

	const channels = [
		{ label: 'L', db: lDb, hold: holdL.db, clip: clipL, clear: () => setClipL(false) },
		{ label: 'R', db: rDb, hold: holdR.db, clip: clipR, clear: () => setClipR(false) },
	];

	return (
		<div className="mtr-body">
			{showScale ? <div className="mtr-scale">{METER_TICKS.map((n) => <span key={n}>{n}</span>)}</div> : null}
			<div className="mtr-bars">
				{channels.map((ch) => {
					const pct = dbToPct(ch.db);
					const holdPct = dbToPct(ch.hold);
					return (
						<div key={ch.label} className="mtr-col">
							<div className={`mtr-clip${ch.clip ? ' on' : ''}`} title="Clip indicator (click to clear)" onClick={ch.clear} />
							<div className={`mtr-track${compact ? ' compact' : ''}`}>
								<div className="mtr-fill" style={{ clipPath: `inset(${(100 - pct).toFixed(1)}% 0 0 0)` }} />
								{holdPct > 1 ? <div className="mtr-hold" style={{ bottom: `${holdPct.toFixed(1)}%` }} /> : null}
							</div>
							{!compact ? <span className="mtr-ch">{ch.label}</span> : null}
						</div>
					);
				})}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ 1. Audio Meters
/** Vertical stereo peak meter (0 to −60 dB) with 1 s peak hold driven by active audio clips under the playhead. */
export const AudioMeters: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const time = useEd((s) => s.time);
	const [peaksByPath, setPeaksByPath] = useState<Record<string, PeakData>>({});
	const [resetTick, setResetTick] = useState(0);

	if (!project || !seq) return <div className="panel-empty">No sequence</div>;
	const { l, r } = masterLevelsDb(seq, time, project, peaksByPath);
	const maxDb = Math.max(l, r);

	return (
		<div className="mtr-panel" onPointerDown={() => useEd.setState({ focus: 'meters' })}>
			<PeakCollector dir={dir} seq={seq} project={project} onMap={setPeaksByPath} />
			<div className="mtr-head">
				<span className="dim">dB</span>
				<button className="mbtn" title="Audio Meters Menu" onClick={(e) => openMenu(e, [{ label: 'Reset Indicators', run: () => setResetTick((x) => x + 1) }])}>
					<Icon name="list" size={13} />
				</button>
			</div>
			<StereoMeter lDb={l} rDb={r} resetSignal={resetTick} showScale />
			<div className="mtr-readout">{Number.isFinite(maxDb) ? maxDb.toFixed(1) : '-∞'}</div>
		</div>
	);
};

// ------------------------------------------------------------------ 2. Audio Track Mixer
const FADER_MIN = -96;
const FADER_MAX = 6;

function dbToFaderFrac(db: number): number {
	const c = Math.min(FADER_MAX, Math.max(FADER_MIN, db));
	if (c >= 0) return 0.75 + (c / FADER_MAX) * 0.25;
	if (c >= -24) return 0.35 + ((c + 24) / 24) * 0.4;
	return Math.max(0, ((c - FADER_MIN) / (24 + Math.abs(FADER_MIN))) * 0.35);
}

function faderFracToDb(f: number): number {
	const c = Math.min(1, Math.max(0, f));
	let db: number;
	if (c >= 0.75) db = ((c - 0.75) / 0.25) * FADER_MAX;
	else if (c >= 0.35) db = -24 + ((c - 0.35) / 0.4) * 24;
	else db = FADER_MIN + (c / 0.35) * (-24 - FADER_MIN);
	return Math.round(db * 10) / 10;
}

const TrackFader: React.FC<{ db: number; onChange: (db: number, done: boolean) => void }> = ({ db, onChange }) => {
	const railRef = useRef<HTMLDivElement>(null);
	const dragging = useRef(false);

	const dbFromClientY = (clientY: number) => {
		const rect = railRef.current!.getBoundingClientRect();
		const frac = 1 - (clientY - rect.top) / Math.max(1, rect.height);
		return faderFracToDb(frac);
	};

	const thumbPct = dbToFaderFrac(db) * 100;
	const zeroPct = dbToFaderFrac(0) * 100;

	return (
		<div className="mix-fader-wrap"
			onDoubleClick={() => onChange(0, true)}
			onPointerDown={(e) => {
				e.stopPropagation();
				(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
				dragging.current = true;
				onChange(dbFromClientY(e.clientY), false);
			}}
			onPointerMove={(e) => {
				if (!dragging.current || !(e.buttons & 1)) return;
				onChange(dbFromClientY(e.clientY), false);
			}}
			onPointerUp={(e) => {
				if (!dragging.current) return;
				dragging.current = false;
				onChange(dbFromClientY(e.clientY), true);
			}}>
			<div className="mix-fader-rail" ref={railRef}>
				<div className="mix-fader-zero" style={{ bottom: `${zeroPct}%` }} title="0 dB" />
				<div className="mix-fader-thumb" style={{ bottom: `${thumbPct}%` }} title="Drag fader, double-click to reset to 0 dB" />
			</div>
		</div>
	);
};

/** Channel-strip mixer per audio track (volume fader, M/S, per-track meter) plus a Mix strip with LUFS target. */
export const AudioTrackMixer: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const time = useEd((s) => s.time);
	const [peaksByPath, setPeaksByPath] = useState<Record<string, PeakData>>({});

	if (!project || !seq) return <div className="panel-empty">Open a project to mix audio tracks.</div>;
	const master = masterLevelsDb(seq, time, project, peaksByPath);

	const updateTrackVol = (tr: Track, vol: number, done: boolean) => {
		const op: SeqOp = { op: 'set_track', id: tr.id, volume: vol };
		if (done) {
			useEd.getState().preview(null);
			void useEd.getState().run([op], `${tr.name} volume ${vol.toFixed(1)} dB`);
		} else {
			useEd.getState().preview([op]);
		}
	};

	const loudnessVal = seq.loudness === null || seq.loudness === undefined ? 'off' : String(seq.loudness);

	return (
		<div className="mix-panel" onPointerDown={() => useEd.setState({ focus: 'mixer' })}>
			<PeakCollector dir={dir} seq={seq} project={project} onMap={setPeaksByPath} />
			{seq.audioTracks.map((tr) => {
				const lv = trackLevelsDb(tr, time, project, peaksByPath);
				return (
					<div key={tr.id} className="mix-strip">
						<div className="mix-name" title={tr.name}>{tr.name}</div>
						<div className="mix-ms">
							<button className={`mix-btn mute${tr.muted ? ' on' : ''}`} title="Mute Track"
								onClick={() => void useEd.getState().run([{ op: 'set_track', id: tr.id, muted: !tr.muted }], `Mute ${tr.name}`)}>M</button>
							<button className={`mix-btn solo${tr.solo ? ' on' : ''}`} title="Solo Track"
								onClick={() => void useEd.getState().run([{ op: 'set_track', id: tr.id, solo: !tr.solo }], `Solo ${tr.name}`)}>S</button>
						</div>
						<div className="mix-fader-area">
							<TrackFader db={tr.volume} onChange={(v, done) => updateTrackVol(tr, v, done)} />
							<StereoMeter lDb={lv.l} rDb={lv.r} compact />
						</div>
						<div className="mix-db">
							<Scrub value={tr.volume} min={FADER_MIN} max={FADER_MAX} step={0.1} digits={1} unit=" dB"
								onChange={(v, done) => updateTrackVol(tr, v, done)} />
						</div>
					</div>
				);
			})}
			<div className="mix-strip master">
				<div className="mix-name">Mix</div>
				<div className="mix-loud-lbl">Loudness</div>
				<select className="mix-loudness" value={loudnessVal} title="Export Loudness Target"
					onChange={(e) => {
						const v = e.target.value === 'off' ? null : Number(e.target.value);
						void useEd.getState().run([{ op: 'set_sequence', seq: seq.id, loudness: v }], `Loudness target ${v === null ? 'Off' : `${v} LUFS`}`);
					}}>
					<option value="-14">-14 LUFS</option>
					<option value="-16">-16 LUFS</option>
					<option value="-23">-23 LUFS</option>
					<option value="off">Off</option>
				</select>
				<div className="mix-fader-area">
					<StereoMeter lDb={master.l} rDb={master.r} showScale />
				</div>
				<div className="mix-db">{Number.isFinite(Math.max(master.l, master.r)) ? `${Math.max(master.l, master.r).toFixed(1)} dB` : '-∞'}</div>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ 3. Essential Sound
type AudioTag = 'dialogue' | 'music' | 'sfx' | 'ambience';

const EQ_PRESETS: Record<string, { label: string; low: number; mid: number; high: number }> = {
	flat: { label: 'Flat', low: 0, mid: 0, high: 0 },
	podcast: { label: 'Podcast Voice', low: -2, mid: 2.5, high: 3 },
	male: { label: 'Balanced Male', low: -1.5, mid: 2, high: 2.5 },
	female: { label: 'Balanced Female', low: 1, mid: 2, high: 1.5 },
	presence: { label: 'Vocal Presence', low: -4, mid: 3, high: 4 },
	warm: { label: 'Warmth', low: 3.5, mid: -1, high: -1.5 },
	phone: { label: 'Telephone', low: -16, mid: 6, high: -14 },
};

const esPeakCache = new Map<string, Promise<PeakData>>();
async function fetchPeaksDirect(dir: string, path: string): Promise<PeakData> {
	const key = `${dir}|${path}`;
	if (!esPeakCache.has(key)) {
		esPeakCache.set(key, fetch(`/api/v2/peaks?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}`, { headers: { 'X-Studio': '1' } }).then((r) => r.json() as Promise<PeakData>));
	}
	return esPeakCache.get(key)!;
}

function fxParamNum(c: Clip, type: string, param: string, fallback: number): number {
	const e = c.effects.find((x) => x.type === type);
	if (!e) return fallback;
	const v = valueAt(e.params[param], c.duration / 2, fallback as never);
	return typeof v === 'number' ? v : Number(v ?? fallback);
}

function fxParamStr(c: Clip, type: string, param: string, fallback: string): string {
	const e = c.effects.find((x) => x.type === type);
	if (!e) return fallback;
	const v = e.params[param];
	return typeof v === 'string' ? v : fallback;
}

function detectEqPreset(c: Clip): string {
	const e = c.effects.find((x) => x.type === 'parametric_eq');
	if (!e) return 'flat';
	const low = fxParamNum(c, 'parametric_eq', 'low', 0);
	const mid = fxParamNum(c, 'parametric_eq', 'mid', 0);
	const high = fxParamNum(c, 'parametric_eq', 'high', 0);
	for (const [k, p] of Object.entries(EQ_PRESETS)) {
		if (Math.abs(p.low - low) < 0.2 && Math.abs(p.mid - mid) < 0.2 && Math.abs(p.high - high) < 0.2) return k;
	}
	return 'custom';
}

interface DuckParams { targetType: 'dialogue' | 'sfx' | 'ambience' | 'all'; sensitivity: number; duckDb: number; fadeMs: number }

function mergeIntervals(spans: [number, number][], minGap: number): [number, number][] {
	if (!spans.length) return [];
	const sorted = [...spans].sort((a, b) => a[0] - b[0]);
	const out: [number, number][] = [[sorted[0][0], sorted[0][1]]];
	for (let i = 1; i < sorted.length; i++) {
		const prev = out[out.length - 1];
		if (sorted[i][0] - prev[1] <= minGap) prev[1] = Math.max(prev[1], sorted[i][1]);
		else out.push([sorted[i][0], sorted[i][1]]);
	}
	return out;
}

function buildDuckKeyframes(clip: Clip, seqSpans: [number, number][], duckDb: number, fadeSec: number): { t: number; v: number; i: 'linear' }[] {
	const localSpans = seqSpans
		.map(([a, b]): [number, number] => [Math.max(0, a - clip.start), Math.min(clip.duration, b - clip.start)])
		.filter(([a, b]) => b - a > 0.02);
	if (!localSpans.length) return [{ t: 0, v: 0, i: 'linear' }];
	const merged = mergeIntervals(localSpans, fadeSec * 2 + 0.04);
	const kfs: { t: number; v: number; i: 'linear' }[] = [];
	const pushPt = (t: number, v: number) => {
		const rt = Math.round(Math.min(clip.duration, Math.max(0, t)) * 1000) / 1000;
		const last = kfs[kfs.length - 1];
		if (last && Math.abs(last.t - rt) < 0.002) last.v = v;
		else kfs.push({ t: rt, v, i: 'linear' });
	};
	if (merged[0][0] > fadeSec + 0.01) pushPt(0, 0);
	for (const [a, b] of merged) {
		const upStart = Math.max(0, a - fadeSec);
		const downEnd = Math.min(clip.duration, b + fadeSec);
		if (upStart > 0.01) pushPt(upStart, 0);
		pushPt(a, duckDb);
		pushPt(b, duckDb);
		if (downEnd < clip.duration - 0.01) pushPt(downEnd, 0);
	}
	if (kfs[kfs.length - 1].t < clip.duration - 0.01) pushPt(clip.duration, 0);
	return kfs;
}

/** Essential Sound panel: Dialogue/Music/SFX/Ambience tagging, Loudness Auto-Match, Repair, Clarity, Creative, and Auto-Ducking. */
export const EssentialSound: React.FC = () => {
	const project = useProject();
	const seq = useSeq();
	const dir = useEd((s) => s.dir);
	const selection = useEd((s) => s.selection);

	const audioClips = useMemo(() => {
		if (!seq) return [];
		return selection.map((id) => findClip(seq, id)).filter((x): x is { track: Track; clip: Clip } => !!x && x.track.kind === 'audio').map((x) => x.clip);
	}, [seq, selection]);

	const [busyMsg, setBusyMsg] = useState<string | null>(null);
	const [errMsg, setErrMsg] = useState<string | null>(null);
	const savedVolRef = useRef<Record<string, number>>({});
	const [duck, setDuck] = useState<DuckParams>({ targetType: 'dialogue', sensitivity: 6, duckDb: -15, fadeMs: 400 });

	if (!project || !seq) return <div className="panel-empty">Open a project to use Essential Sound.</div>;
	if (!audioClips.length) return <div className="es-none"><MusicBox /><div className="panel-empty">Select one or more audio clips in the Timeline to tag them.</div></div>;

	const primary = audioClips[0];
	const tag = primary.meta.audioType as AudioTag | undefined;
	const ids = audioClips.map((c) => c.id);

	const runOps = async (ops: SeqOp[], label: string) => {
		setErrMsg(null);
		useEd.getState().preview(null);
		const notes = await useEd.getState().run(ops, label);
		const bad = notes.find((n) => !n.ok);
		if (bad) setErrMsg(bad.message);
	};

	const setTag = (next: AudioTag | null) => {
		void runOps(audioClips.map((c) => ({ op: 'set_clip', id: c.id, audioType: next, alone: true })), next ? `Audio Type: ${next}` : 'Clear Audio Type');
	};

	const hasFx = (type: string) => primary.effects.some((e) => e.type === type);

	const toggleFx = (type: string, params?: Record<string, number | string | boolean>) => {
		if (hasFx(type)) {
			const ops: SeqOp[] = audioClips.filter((c) => c.effects.some((e) => e.type === type)).map((c) => ({ op: 'remove_effect', id: c.id, effect: type }));
			void runOps(ops, `Disable ${EFFECT_BY_TYPE[type]?.name ?? type}`);
		} else {
			const missingIds = audioClips.filter((c) => !c.effects.some((e) => e.type === type)).map((c) => c.id);
			if (missingIds.length) void runOps([{ op: 'add_effect', ids: missingIds, type, params }], `Enable ${EFFECT_BY_TYPE[type]?.name ?? type}`);
		}
	};

	const setFxParam = (type: string, param: string, value: number | string | boolean, commit: boolean) => {
		const ops: SeqOp[] = [];
		const needAdd = audioClips.filter((c) => !c.effects.some((e) => e.type === type)).map((c) => c.id);
		if (needAdd.length) ops.push({ op: 'add_effect', ids: needAdd, type });
		for (const c of audioClips) ops.push({ op: 'set_param', id: c.id, effect: type, param, value });
		if (commit) void runOps(ops, `${EFFECT_BY_TYPE[type]?.name ?? type}`);
		else useEd.getState().preview(ops);
	};

	const autoMatchLoudness = async () => {
		if (!dir) return;
		setErrMsg(null);
		setBusyMsg('Measuring LUFS…');
		try {
			const ops: SeqOp[] = [];
			let lastMeasured = '';
			for (const c of audioClips) {
				const it = itemById(project, c.itemId);
				if (!it?.path) continue;
				const from = c.srcIn;
				const to = c.srcIn + c.duration * c.speed;
				const r = await fetch(`/api/v2/loudness?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(it.path)}&from=${from.toFixed(3)}&to=${to.toFixed(3)}`, { headers: { 'X-Studio': '1' } });
				const data = (await r.json()) as { lufs: number | null };
				if (data.lufs === null || !Number.isFinite(data.lufs)) continue;
				const gain = Math.round(Math.min(96, Math.max(-96, -23 - data.lufs)) * 10) / 10;
				lastMeasured = `${data.lufs.toFixed(1)} LUFS → ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`;
				ops.push({ op: 'set_param', id: c.id, effect: 'volume', param: 'gain', value: gain });
			}
			if (!ops.length) setErrMsg('Could not measure integrated loudness for selected clip(s).');
			else {
				await runOps(ops, 'Auto-Match Loudness (-23 LUFS)');
				setBusyMsg(lastMeasured);
				return;
			}
		} catch (e) {
			setErrMsg(e instanceof Error ? e.message : String(e));
		}
		setBusyMsg(null);
	};

	const generateDucking = async () => {
		if (!dir) return;
		setErrMsg(null);
		setBusyMsg('Analyzing speech regions…');
		try {
			const anySolo = seq.audioTracks.some((t) => t.solo);
			const targetClips: Clip[] = [];
			for (const tr of seq.audioTracks) {
				if (tr.muted || (anySolo && !tr.solo)) continue;
				for (const c of tr.clips) {
					if (!c.enabled || ids.includes(c.id)) continue;
					if (duck.targetType === 'all' || c.meta.audioType === duck.targetType) targetClips.push(c);
				}
			}
			if (!targetClips.length) {
				setErrMsg(`No clips tagged as "${duck.targetType}" found on audible tracks.`);
				setBusyMsg(null);
				return;
			}
			const threshold = 0.25 - (duck.sensitivity - 1) * 0.023;
			const rawSpans: [number, number][] = [];
			for (const tc2 of targetClips) {
				const it = itemById(project, tc2.itemId);
				if (!it?.path) continue;
				const pk = await fetchPeaksDirect(dir, it.path);
				const step = 1 / pk.rate;
				const i0 = Math.max(0, Math.floor(tc2.srcIn * pk.rate));
				const i1 = Math.min(pk.peaks.length, Math.ceil((tc2.srcIn + tc2.duration * tc2.speed) * pk.rate));
				let activeStart: number | null = null;
				for (let i = i0; i < i1; i++) {
					const seqT = tc2.start + (i * step - tc2.srcIn) / tc2.speed;
					const loud = pk.peaks[i] >= threshold;
					if (loud && activeStart === null) activeStart = seqT;
					else if (!loud && activeStart !== null) {
						rawSpans.push([activeStart, seqT]);
						activeStart = null;
					}
				}
				if (activeStart !== null) rawSpans.push([activeStart, tc2.start + tc2.duration]);
			}
			const speechRegions = mergeIntervals(rawSpans, 0.3);
			if (!speechRegions.length) {
				setErrMsg('No dialogue activity above threshold. Lower sensitivity or check target clips.');
				setBusyMsg(null);
				return;
			}
			const fadeSec = duck.fadeMs / 1000;
			const ops: SeqOp[] = audioClips.map((c) => ({
				op: 'set_keyframes', id: c.id, effect: 'volume', param: 'level',
				keyframes: buildDuckKeyframes(c, speechRegions, duck.duckDb, fadeSec),
			}));
			await runOps(ops, 'Auto-Duck Music');
			setBusyMsg(`Generated ducking around ${speechRegions.length} speech region${speechRegions.length === 1 ? '' : 's'}.`);
		} catch (e) {
			setErrMsg(e instanceof Error ? e.message : String(e));
			setBusyMsg(null);
		}
	};

	const volFx = primary.effects.find((e) => e.type === 'volume');
	const clipLevel = volFx ? valueAt(volFx.params.level, primary.duration / 2, 0 as number) : 0;
	const clipGain = Number(volFx?.params.gain ?? 0);
	const isMuted = clipLevel <= -90;

	const toggleClipMute = () => {
		if (isMuted) {
			const ops = audioClips.map((c) => ({ op: 'set_param' as const, id: c.id, effect: 'volume', param: 'level', value: savedVolRef.current[c.id] ?? 0 }));
			void runOps(ops, 'Unmute Clip');
		} else {
			for (const c of audioClips) savedVolRef.current[c.id] = fxParamNum(c, 'volume', 'level', 0);
			const ops = audioClips.map((c) => ({ op: 'set_param' as const, id: c.id, effect: 'volume', param: 'level', value: -96 }));
			void runOps(ops, 'Mute Clip');
		}
	};

	return (
		<div className="es-panel" onPointerDown={() => useEd.setState({ focus: 'essentialSound' })}>
			<div className="es-head">
				<span className="dim">{audioClips.length > 1 ? `${audioClips.length} audio clips` : (primary.name || primary.id)}</span>
				{tag ? (
					<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
						<span className="es-tag-badge">{tag}</span>
						<button type="button" className="es-clear" onClick={() => setTag(null)}>Clear Audio Type</button>
					</div>
				) : null}
			</div>

			{!tag ? (
				<div className="es-types">
					{(['dialogue', 'music', 'sfx', 'ambience'] as const).map((t) => (
						<button key={t} type="button" className="es-type-btn" onClick={() => setTag(t)}>
							<Icon name="audio" size={18} />
							<span>{t === 'sfx' ? 'SFX' : t[0].toUpperCase() + t.slice(1)}</span>
						</button>
					))}
				</div>
			) : (
				<>
					{/* Loudness (all tags) */}
					<div className="es-sec">
						<div className="es-sec-title">
							<span>Loudness</span>
							<span className="es-num" style={{ width: 'auto' }}>Gain {clipGain >= 0 ? '+' : ''}{clipGain.toFixed(1)} dB</span>
						</div>
						<div className="es-row">
							<button type="button" className="btn primary" onClick={() => void autoMatchLoudness()}>Auto-Match (−23 LUFS)</button>
							<button type="button" className="btn" onClick={() => void runOps(ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'gain', value: 0 })), 'Reset Gain')}>Reset</button>
						</div>
						{busyMsg ? <div className="es-msg">{busyMsg}</div> : null}
					</div>

					{/* Dialogue controls */}
					{tag === 'dialogue' ? (
						<>
							<div className="es-sec">
								<div className="es-sec-title">Repair</div>
								<EsSliderRow label="Reduce Noise" checked={hasFx('denoise')} min={0} max={10} step={0.5}
									value={Math.round((fxParamNum(primary, 'denoise', 'amount', 40) / 10) * 2) / 2}
									onToggle={() => toggleFx('denoise', { amount: 40 })}
									onChange={(v, commit) => setFxParam('denoise', 'amount', Math.round(v * 10), commit)} />
								<EsSliderRow label="Reduce Rumble" checked={hasFx('highpass')} min={0} max={10} step={1}
									value={Math.round((fxParamNum(primary, 'highpass', 'cutoff', 80) - 80) / 7)}
									onToggle={() => toggleFx('highpass', { cutoff: 100 })}
									onChange={(v, commit) => setFxParam('highpass', 'cutoff', Math.round(80 + v * 7), commit)} />
								<div className="es-row">
									<label className="es-chk">
										<input type="checkbox" checked={hasFx('dehum')} onChange={() => toggleFx('dehum', { frequency: '60 Hz' })} />
										<span>DeHum</span>
									</label>
									<select value={fxParamStr(primary, 'dehum', 'frequency', '60 Hz')} disabled={!hasFx('dehum')}
										onChange={(e) => setFxParam('dehum', 'frequency', e.target.value, true)}>
										<option value="50 Hz">50 Hz</option>
										<option value="60 Hz">60 Hz</option>
									</select>
								</div>
								<EsSliderRow label="DeEss" checked={hasFx('deesser')} min={0} max={10} step={0.5}
									value={Math.round((fxParamNum(primary, 'deesser', 'amount', 50) / 10) * 2) / 2}
									onToggle={() => toggleFx('deesser', { amount: 50 })}
									onChange={(v, commit) => setFxParam('deesser', 'amount', Math.round(v * 10), commit)} />
							</div>

							<div className="es-sec">
								<div className="es-sec-title">Clarity</div>
								<EsSliderRow label="Dynamics" checked={hasFx('compressor')} min={0} max={10} step={0.5}
									value={Math.max(0, Math.min(10, Math.round(((-6 - fxParamNum(primary, 'compressor', 'threshold', -20)) / 3) * 2) / 2))}
									onToggle={() => toggleFx('compressor', { threshold: -20, ratio: 3 })}
									onChange={(v, commit) => setFxParam('compressor', 'threshold', Math.round((-6 - v * 3) * 10) / 10, commit)} />
								<div className="es-row">
									<label className="es-chk">
										<input type="checkbox" checked={hasFx('parametric_eq')} onChange={() => toggleFx('parametric_eq', { low: -2, mid: 2.5, high: 3 })} />
										<span>EQ Preset</span>
									</label>
									<select className="grow" value={detectEqPreset(primary)} disabled={!hasFx('parametric_eq')}
										onChange={(e) => {
											const p = EQ_PRESETS[e.target.value];
											if (!p) return;
											const ops: SeqOp[] = audioClips.flatMap((c) => [
												{ op: 'set_param' as const, id: c.id, effect: 'parametric_eq', param: 'low', value: p.low },
												{ op: 'set_param' as const, id: c.id, effect: 'parametric_eq', param: 'mid', value: p.mid },
												{ op: 'set_param' as const, id: c.id, effect: 'parametric_eq', param: 'high', value: p.high },
											]);
											void runOps(ops, `EQ: ${p.label}`);
										}}>
										{Object.entries(EQ_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
										<option value="custom" disabled>Custom</option>
									</select>
								</div>
								<div className="es-row">
									<label className="es-chk">
										<input type="checkbox" checked={hasFx('vocal_enhancer')} onChange={() => toggleFx('vocal_enhancer', { mode: 'Low Tone' })} />
										<span>Vocal Enhancer</span>
									</label>
									<select className="grow" value={fxParamStr(primary, 'vocal_enhancer', 'mode', 'Low Tone')} disabled={!hasFx('vocal_enhancer')}
										onChange={(e) => setFxParam('vocal_enhancer', 'mode', e.target.value, true)}>
										<option value="Low Tone">Male (Low Tone)</option>
										<option value="High Tone">Female (High Tone)</option>
										<option value="Music">Music</option>
									</select>
								</div>
							</div>
						</>
					) : null}

					{/* Music Ducking */}
					{tag === 'music' ? (
						<div className="es-sec">
							<div className="es-sec-title">
								<span>Ducking</span>
								{volFx && isAnimated(volFx.params.level) ? <span className="dim">{volFx.params.level.kf.length} kf</span> : null}
							</div>
							<div className="es-row">
								<span className="dim" style={{ width: 92 }}>Duck Against</span>
								<select className="grow" value={duck.targetType} onChange={(e) => setDuck((d) => ({ ...d, targetType: e.target.value as DuckParams['targetType'] }))}>
									<option value="dialogue">Dialogue</option>
									<option value="sfx">SFX</option>
									<option value="ambience">Ambience</option>
									<option value="all">All Other Audio</option>
								</select>
							</div>
							<div className="es-row">
								<span className="dim" style={{ width: 92 }}>Sensitivity</span>
								<input className="es-range" type="range" min={1} max={10} step={1} value={duck.sensitivity} onChange={(e) => setDuck((d) => ({ ...d, sensitivity: Number(e.target.value) }))} />
								<span className="es-num">{duck.sensitivity}</span>
							</div>
							<div className="es-row">
								<span className="dim" style={{ width: 92 }}>Duck Amount</span>
								<input className="es-range" type="range" min={-30} max={-3} step={1} value={duck.duckDb} onChange={(e) => setDuck((d) => ({ ...d, duckDb: Number(e.target.value) }))} />
								<span className="es-num">{duck.duckDb} dB</span>
							</div>
							<div className="es-row">
								<span className="dim" style={{ width: 92 }}>Fades</span>
								<input className="es-range" type="range" min={100} max={1000} step={50} value={duck.fadeMs} onChange={(e) => setDuck((d) => ({ ...d, fadeMs: Number(e.target.value) }))} />
								<span className="es-num">{duck.fadeMs} ms</span>
							</div>
							<div className="es-row">
								<button type="button" className="btn primary" onClick={() => void generateDucking()}>Generate Keyframes</button>
								<button type="button" className="btn" onClick={() => void runOps(ids.map((id) => ({ op: 'set_keyframes', id, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: 0 }] })), 'Clear Ducking Keyframes')}>Clear</button>
							</div>
						</div>
					) : null}

					{/* Creative Reverb (Dialogue, SFX, Ambience) */}
					{tag !== 'music' ? (
						<div className="es-sec">
							<div className="es-sec-title">Creative</div>
							<EsSliderRow label="Reverb" checked={hasFx('reverb')} min={0} max={10} step={0.5}
								value={Math.round((fxParamNum(primary, 'reverb', 'mix', 25) / 10) * 2) / 2}
								onToggle={() => toggleFx('reverb', { mix: 25, decay: 40 })}
								onChange={(v, commit) => setFxParam('reverb', 'mix', Math.round(v * 10), commit)} />
						</div>
					) : null}

					{/* Clip Volume (all tags) */}
					<div className="es-sec">
						<div className="es-sec-title">
							<span>Clip Volume</span>
							<button type="button" className={`mix-btn mute${isMuted ? ' on' : ''}`} title="Mute Clip" onClick={toggleClipMute}>M</button>
						</div>
						<div className="es-row">
							<span className="dim" style={{ width: 42 }}>Level</span>
							<input className="es-range" type="range" min={-48} max={15} step={0.5} value={Math.max(-48, clipLevel)}
								onChange={(e) => {
									const val = Number(e.target.value);
									useEd.getState().preview(ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'level', value: val })));
								}}
								onPointerUp={(e) => {
									const val = Number((e.target as HTMLInputElement).value);
									void runOps(ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'level', value: val })), `Clip Level ${val} dB`);
								}}
								onKeyUp={(e) => {
									const val = Number((e.target as HTMLInputElement).value);
									void runOps(ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'level', value: val })), `Clip Level ${val} dB`);
								}} />
							<span className="es-num">{clipLevel <= -90 ? '-∞' : `${clipLevel.toFixed(1)} dB`}</span>
						</div>
					</div>
				</>
			)}
			{errMsg ? <div className="es-sec"><div className="es-err">{errMsg}</div></div> : null}
		</div>
	);
};

const EsSliderRow: React.FC<{
	label: string; checked: boolean; value: number; min: number; max: number; step: number;
	onToggle: () => void; onChange: (v: number, commit: boolean) => void;
}> = ({ label, checked, value, min, max, step, onToggle, onChange }) => (
	<div className="es-row">
		<label className="es-chk">
			<input type="checkbox" checked={checked} onChange={onToggle} />
			<span>{label}</span>
		</label>
		<input className="es-range" type="range" min={min} max={max} step={step} value={value} disabled={!checked}
			onChange={(e) => onChange(Number(e.target.value), false)}
			onPointerUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
			onKeyUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)} />
		<span className="es-num">{checked ? value.toFixed(step < 1 ? 1 : 0) : '—'}</span>
	</div>
);
