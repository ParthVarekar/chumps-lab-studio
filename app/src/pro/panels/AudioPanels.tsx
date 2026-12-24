/** What can be heard: the meters, the mixer, and the Sound panel (what a clip is, and what helps it). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EFFECT_BY_TYPE } from '@cls/engine/src/seq/defs';
import { isAnimated, valueAt } from '@cls/engine/src/seq/keyframes';
import type { Clip, Item, Project, Sequence, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import { KINDS } from '../kinds';
import { cleanVoice } from '../soundTools';
import { MusicBox } from '../MusicBox';
import { findClip, get2, itemById, reason, useEd, useProject, useSeq } from '../store';
import { live, Range, Scrub, Strip } from '../ui';
import { peaksOf, type PeakData } from './media';

// ------------------------------------------------------------------ meters
const LOW = -60, share = (db: number) => Math.min(1, Math.max(0, (db - LOW) / -LOW)), dbOf = (amp: number) => (amp <= 1e-3 ? LOW : Math.max(LOW, 20 * Math.log10(amp)));
type Level = (time: number) => [number, number];

/** The loudness curves of every file that can be heard. They arrive one by one; whoever reads them takes what is there. */
function usePeakMap(seq: Sequence | null, project: Project | null): Map<string, PeakData> {
	const dir = useEd((s) => s.dir), map = useRef(new Map<string, PeakData>()), files = useMemo(() => [...new Set((seq?.audioTracks ?? []).flatMap((t) => t.clips.map((c) => itemById(project, c.itemId)?.path)).filter((x): x is string => !!x))].join('\n'), [seq, project]);
	useEffect(() => { map.current = new Map(); }, [dir]);
	useEffect(() => { if (dir) for (const f of files.split('\n')) if (f && !map.current.has(f)) void peaksOf(dir, f).then((p) => map.current.set(f, p), () => undefined); }, [dir, files]);
	return map.current;
}
/** How loud a track is at a time, left and right (1 is full scale), from the peaks of what lies there. */
function trackLevel(track: Track, time: number, items: Map<string, Item>, peaks: Map<string, PeakData>): [number, number] {
	let l = 0, r = 0;
	for (const c of track.clips) {
		if (!c.enabled || time < c.start || time >= c.start + c.duration) continue;
		const pk = peaks.get(items.get(c.itemId ?? '')?.path ?? '');
		if (!pk?.peaks.length) continue;
		const lt = time - c.start, src = c.reverse ? c.srcIn + (c.duration - lt) * c.speed : c.srcIn + lt * c.speed, from = Math.max(0, Math.floor(src * pk.rate)), to = Math.min(pk.peaks.length, from + Math.max(1, Math.ceil(0.05 * c.speed * pk.rate)));
		let raw = 0;
		for (let i = from; i < to; i++) if (pk.peaks[i] > raw) raw = pk.peaks[i];
		const vol = c.effects.find((e) => e.type === 'volume'), off = vol?.params.bypass === true, db = (!off && vol?.enabled ? valueAt(vol.params.level, lt, 0 as number) : 0) + (off ? 0 : Number(vol?.params.gain ?? 0)) + track.volume, amp = raw * 10 ** (db / 20), pan = c.effects.find((e) => e.type === 'panner'), side = pan?.enabled ? valueAt(pan.params.balance, lt, 0 as number) / 100 : 0;
		l += amp * Math.min(1, 1 - side); r += amp * Math.min(1, 1 + side);
	}
	return [l, r];
}
const masterLevel = (seq: Sequence, time: number, items: Map<string, Item>, peaks: Map<string, PeakData>): [number, number] => { const solo = seq.audioTracks.some((t) => t.solo); let l = 0, r = 0; for (const t of seq.audioTracks) { if (t.muted || (solo && !t.solo)) continue; const v = trackLevel(t, time, items, peaks); l += v[0]; r += v[1]; } return [l, r]; };

const TICKS = [0, -3, -6, -12, -18, -24, -36, -48, -60];
/** Two bars that move by themselves while something plays, and sink when it stops. A click clears the red lamp. */
const Meter: React.FC<{ level: Level; scale?: boolean; readout?: boolean }> = ({ level, scale, readout }) => {
	const box = useRef<HTMLDivElement>(null), number = useRef<HTMLDivElement>(null), now = useRef(level);
	now.current = level;
	useEffect(() => {
		const cols = [...box.current!.querySelectorAll<HTMLElement>('.mtr-col')].map((c) => ({ lamp: c.children[0] as HTMLElement, fill: c.querySelector<HTMLElement>('.mtr-fill')!, hold: c.querySelector<HTMLElement>('.mtr-hold')!, db: LOW, top: LOW, since: 0 }));
		let raf = 0, last = 0, said = '';
		const step = (t: number) => {
			const s = useEd.getState(), dt = Math.min(0.1, Math.max(0, (t - last) / 1000)), want = s.playing ? now.current(s.time) : [0, 0];
			let moving = s.playing;
			last = t;
			cols.forEach((c, i) => {
				const db = dbOf(want[i]);
				// Up at once, down slowly, as a real one: the eye has time to read it.
				c.db = Math.max(db, c.db - 34 * dt);
				if (c.db >= c.top) { c.top = c.db; c.since = t; } else if (t - c.since > 1100) c.top = Math.max(c.db, c.top - 40 * dt);
				if (want[i] >= 0.99) c.lamp.classList.add('on');
				c.fill.style.clipPath = `inset(${((1 - share(c.db)) * 100).toFixed(1)}% 0 0 0)`;
				c.hold.style.transform = `translateY(${((1 - share(c.top)) * 100).toFixed(1)}%)`;
				c.hold.style.visibility = c.top <= LOW + 0.5 ? 'hidden' : '';
				if (c.db > LOW || c.top > LOW) moving = true;
			});
			const most = Math.max(...cols.map((c) => c.top)), text = most <= LOW + 0.5 ? '–' : most.toFixed(1);
			if (number.current && text !== said) number.current.textContent = said = text;
			raf = moving ? requestAnimationFrame(step) : 0;
		};
		const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
		go();
		const off = useEd.subscribe((s, p) => { if (s.playing && !p.playing) go(); });
		return () => { off(); cancelAnimationFrame(raf); };
	}, []);
	return (
		<>
			<div className="mtr-body" ref={box} style={{ ['--loud' as string]: `${share(-12) * 100}%`, ['--hot' as string]: `${share(-3) * 100}%` }}>
				{scale ? <div className="mtr-scale">{TICKS.map((n) => <span key={n} style={{ top: `${(1 - share(n)) * 100}%` }}>{n ? -n : 0}</span>)}</div> : null}
				<div className="mtr-bars">{['Left', 'Right'].map((n) => <div key={n} className={`mtr-col${scale ? '' : ' compact'}`}><button type="button" className="mtr-clip" title="Too loud when lit. Click to clear." aria-label={`${n} too loud`} onClick={() => box.current?.querySelectorAll('.mtr-clip').forEach((x) => x.classList.remove('on'))} /><div className={`mtr-track${scale ? '' : ' compact'}`}><div className="mtr-fill" /><div className="mtr-hold" /></div></div>)}</div>
			</div>
			{readout ? <div className="mtr-readout" ref={number} title="The loudest moment just now, in dB">–</div> : null}
		</>
	);
};
const useItems = (project: Project | null) => useMemo(() => new Map((project?.items ?? []).map((i) => [i.id, i])), [project?.items]);

export const AudioMeters: React.FC = () => {
	const project = useProject(), seq = useSeq(), peaks = usePeakMap(seq, project), items = useItems(project);
	if (!project || !seq) return <div className="mtr-panel" />;
	return <div className="mtr-panel" onPointerDown={() => useEd.setState({ focus: 'meters' })}><Meter level={(t) => masterLevel(seq, t, items, peaks)} scale readout /></div>;
};

// ------------------------------------------------------------------ mixer
const FADER = [-96, 6] as const;
/** Most of the way is for what is used most: +6 to −24 dB fill the upper two thirds. */
const toFader = (db: number) => { const c = Math.min(6, Math.max(-96, db)); return c >= 0 ? 0.75 + c / 24 : c >= -24 ? 0.35 + ((c + 24) / 24) * 0.4 : ((c + 96) / 72) * 0.35; };
const fromFader = (f: number) => { const c = Math.min(1, Math.max(0, f)), db = c >= 0.75 ? (c - 0.75) * 24 : c >= 0.35 ? -24 + ((c - 0.35) / 0.4) * 24 : -96 + (c / 0.35) * 72; return Math.abs(db) < 0.35 ? 0 : Math.round(db * 10) / 10; };
const Fader: React.FC<{ db: number; name: string; onChange: (db: number, done: boolean) => void }> = ({ db, name, onChange }) => {
	const rail = useRef<HTMLDivElement>(null), held = useRef<{ y: number; at: number; now: number } | null>(null);
	const end = (keep: boolean) => { const h = held.current; held.current = null; if (!h) return; if (keep && Math.abs(h.now - fromFader(h.at)) > 0.05) onChange(h.now, true); else live.cancel(); };
	return (
		<div className="mix-fader-wrap" role="slider" tabIndex={0} aria-label={`Volume of ${name}`} aria-valuenow={db} aria-valuemin={FADER[0]} aria-valuemax={FADER[1]} aria-orientation="vertical" title="Drag for the volume, double-click for 0 dB"
			onDoubleClick={() => onChange(0, true)}
			onPointerDown={(e) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); held.current = { y: e.clientY, at: toFader(db), now: db }; }}
			onPointerMove={(e) => { const h = held.current; if (!h) return; h.now = fromFader(h.at - ((e.clientY - h.y) / Math.max(1, rail.current!.clientHeight)) * (e.shiftKey ? 0.2 : 1)); onChange(h.now, false); }}
			onPointerUp={() => end(true)} onPointerCancel={() => end(false)}
			onKeyDown={(e) => { const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (e.key === 'Escape' && held.current) end(false); else if (by) onChange(Math.min(6, Math.max(-96, Math.round((db + by * (e.shiftKey ? 3 : 0.5)) * 10) / 10)), true); else return; e.preventDefault(); e.stopPropagation(); }}>
			<div className="mix-fader-rail" ref={rail}><div className="mix-fader-zero" style={{ bottom: '75%' }} /><div className="mix-fader-thumb" style={{ bottom: `${toFader(db) * 100}%` }} /></div>
		</div>
	);
};

export const AudioTrackMixer: React.FC = () => {
	const project = useProject(), seq = useSeq(), peaks = usePeakMap(seq, project), items = useItems(project), { run, preview } = useEd.getState();
	if (!project || !seq) return <div className="panel-empty">Open a project to mix its sound.</div>;
	const volume = (t: Track, v: number, done: boolean) => { const op: SeqOp = { op: 'set_track', id: t.id, volume: v }; if (done) void run([op], `${t.name} at ${v} dB`); else preview([op]); };
	const key = (t: Track, what: 'muted' | 'solo', sign: string, title: string) => <button type="button" className={`mix-btn ${what === 'muted' ? 'mute' : 'solo'}${t[what] ? ' on' : ''}`} aria-pressed={t[what]} title={title} onClick={() => void run([{ op: 'set_track', id: t.id, [what]: !t[what] } as SeqOp], `${title}: ${t.name}`)}>{sign}</button>;
	return (
		<div className="mix-panel" onPointerDown={() => useEd.setState({ focus: 'mixer' })}>
			{seq.audioTracks.map((t) => (
				<div key={t.id} className="mix-strip">
					<div className="mix-name">{t.name}</div>
					<div className="mix-ms">{key(t, 'muted', 'M', 'Mute')}{key(t, 'solo', 'S', 'Only this one')}</div>
					<div className="mix-fader-area"><Fader db={t.volume} name={t.name} onChange={(v, done) => volume(t, v, done)} /><Meter level={(at) => trackLevel(t, at, items, peaks)} /></div>
					<div className="mix-db"><Scrub value={t.volume} min={FADER[0]} max={FADER[1]} step={0.1} unit=" dB" onChange={(v, done) => volume(t, v, done)} /></div>
				</div>
			))}
			<div className="mix-strip master">
				<div className="mix-name">All</div>
				<select className="mix-loudness" aria-label="How loud the export is" title="How loud the export is. −14 is what YouTube plays at." value={seq.loudness ?? 'off'} onChange={(e) => { const v = e.target.value === 'off' ? null : Number(e.target.value); void run([{ op: 'set_sequence', seq: seq.id, loudness: v }], v === null ? 'Leave the loudness alone' : `Export at ${v} LUFS`); }}>
					<option value="-14">−14 LUFS</option><option value="-16">−16 LUFS</option><option value="-23">−23 LUFS</option><option value="off">As it is</option>
				</select>
				<div className="mix-fader-area" style={{ flexDirection: 'column' }}><Meter level={(at) => masterLevel(seq, at, items, peaks)} scale readout /></div>
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ the Sound panel
type AudioTag = 'dialogue' | 'music' | 'sfx' | 'ambience';
const TAGS: Record<AudioTag, { name: string; color: string }> = { dialogue: { name: 'Voice', color: KINDS.voice.color }, music: { name: 'Music', color: KINDS.music.color }, sfx: { name: 'Sound effect', color: KINDS.sounds.color }, ambience: { name: 'Background', color: KINDS.camera.color } };
const EQ_PRESETS: Record<string, { label: string; low: number; mid: number; high: number }> = {
	flat: { label: 'Even', low: 0, mid: 0, high: 0 },
	podcast: { label: 'Podcast', low: -2, mid: 2.5, high: 3 },
	male: { label: 'Low voice', low: -1.5, mid: 2, high: 2.5 },
	female: { label: 'High voice', low: 1, mid: 2, high: 1.5 },
	presence: { label: 'Clearer', low: -4, mid: 3, high: 4 },
	warm: { label: 'Warmer', low: 3.5, mid: -1, high: -1.5 },
	phone: { label: 'Telephone', low: -16, mid: 6, high: -14 },
};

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

/** One thing that helps the sound: on or off, and how much. */
const Help: React.FC<{ label: string; on: boolean; value: number; max?: number; step?: number; onToggle: () => void; onChange: (v: number, done: boolean) => void }> = ({ label, on, value, max = 10, step = 0.5, onToggle, onChange }) => (
	<div className="es-row"><label className="es-chk"><input type="checkbox" checked={on} onChange={onToggle} />{label}</label><Range className="es-range" label={label} min={0} max={max} step={step} value={value} disabled={!on} onChange={onChange} /><span className="es-num">{on ? value.toFixed(step < 1 ? 1 : 0) : ''}</span></div>
);

export const EssentialSound: React.FC = () => {
	const project = useProject(), seq = useSeq(), dir = useEd((s) => s.dir), selection = useEd((s) => s.selection), { preview } = useEd.getState();
	const clips = useMemo(() => (seq ? selection.map((id) => findClip(seq, id)).filter((x) => x?.track.kind === 'audio').map((x) => x!.clip) : []), [seq, selection]);
	const [busy, setBusy] = useState<string | null>(null), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null), [duck, setDuck] = useState<DuckParams>({ targetType: 'dialogue', sensitivity: 6, duckDb: -15, fadeMs: 400 });
	useEffect(() => setSaid(null), [selection]);
	if (!project || !seq) return <div className="panel-empty">Open a project to work on its sound.</div>;
	if (!clips.length) return <div className="es-none" onPointerDown={() => useEd.setState({ focus: 'essentialSound' })}><MusicBox /><div className="panel-empty">Click a sound on the timeline to clean it, match its loudness, or let it make room for the voice.</div></div>;

	const one = clips[0], tag = one.meta.audioType as AudioTag | undefined, ids = clips.map((c) => c.id);
	const run = async (ops: SeqOp[], note: string) => { if (!ops.length) return false; const bad = (await useEd.getState().run(ops, note)).find((n) => !n.ok); setSaid(bad ? { text: bad.message, bad: true } : null); return !bad; };
	const has = (type: string) => one.effects.some((e) => e.type === type), nameOf = (type: string) => EFFECT_BY_TYPE[type]?.name ?? type;
	const toggle = (type: string, params?: Record<string, number | string | boolean>) => void (has(type) ? run(clips.filter((c) => c.effects.some((e) => e.type === type)).map((c) => ({ op: 'remove_effect', id: c.id, effect: type })), `${nameOf(type)} off`) : run([{ op: 'add_effect', ids: clips.filter((c) => !c.effects.some((e) => e.type === type)).map((c) => c.id), type, params }], `${nameOf(type)} on`));
	const put = (type: string, param: string, value: number | string | boolean, done: boolean) => { const without = clips.filter((c) => !c.effects.some((e) => e.type === type)).map((c) => c.id), ops: SeqOp[] = [...(without.length ? [{ op: 'add_effect', ids: without, type } as SeqOp] : []), ...ids.map((id) => ({ op: 'set_param', id, effect: type, param, value }) as SeqOp)]; if (done) void run(ops, nameOf(type)); else preview(ops); };
	const match = async () => {
		if (!dir || busy) return;
		setBusy('Listening'); setSaid(null);
		try {
			const ops: SeqOp[] = [];
			let last = '';
			for (const c of clips) {
				const it = itemById(project, c.itemId);
				if (!it?.path) continue;
				const { lufs } = await get2<{ lufs: number | null }>(`/api/v2/loudness?${new URLSearchParams({ dir, path: it.path, from: c.srcIn.toFixed(3), to: (c.srcIn + c.duration * c.speed).toFixed(3) })}`);
				if (lufs === null || !Number.isFinite(lufs)) continue;
				const gain = Math.round(Math.min(96, Math.max(-96, -23 - lufs)) * 10) / 10;
				last = `It was at ${lufs.toFixed(1)} LUFS and is ${Math.abs(gain).toFixed(1)} dB ${gain >= 0 ? 'louder' : 'quieter'} now.`;
				ops.push({ op: 'set_param', id: c.id, effect: 'volume', param: 'gain', value: gain });
			}
			if (!ops.length) setSaid({ text: 'There is nothing to hear in this clip.', bad: true });
			else if (await run(ops, 'Match the loudness')) setSaid({ text: ops.length > 1 ? `${ops.length} clips are equally loud now.` : last });
		} catch (e) { setSaid({ text: reason(e), bad: true }); }
		setBusy(null);
	};
	const makeRoom = async () => {
		if (!dir || busy) return;
		setBusy('Listening for the voice'); setSaid(null);
		try {
			const solo = seq.audioTracks.some((t) => t.solo), others = seq.audioTracks.filter((t) => !t.muted && (!solo || t.solo)).flatMap((t) => t.clips).filter((c) => c.enabled && !ids.includes(c.id) && (duck.targetType === 'all' || c.meta.audioType === duck.targetType)), floor = 0.25 - (duck.sensitivity - 1) * 0.023, spans: [number, number][] = [];
			if (!others.length) { setSaid({ text: `No clip is marked as ${duck.targetType === 'all' ? 'sound' : TAGS[duck.targetType].name.toLowerCase()} yet. Click the voice on the timeline and say what it is.`, bad: true }); return; }
			for (const c of others) {
				const it = itemById(project, c.itemId);
				if (!it?.path) continue;
				const pk = await peaksOf(dir, it.path), to = Math.min(pk.peaks.length, Math.ceil((c.srcIn + c.duration * c.speed) * pk.rate));
				let from: number | null = null;
				for (let i = Math.max(0, Math.floor(c.srcIn * pk.rate)); i < to; i++) { const t = c.start + (i / pk.rate - c.srcIn) / c.speed, loud = pk.peaks[i] >= floor; if (loud && from === null) from = t; else if (!loud && from !== null) { spans.push([from, t]); from = null; } }
				if (from !== null) spans.push([from, c.start + c.duration]);
			}
			const speech = mergeIntervals(spans, 0.3);
			if (!speech.length) { setSaid({ text: 'Nothing loud enough was found. Raise “Listens for”.', bad: true }); return; }
			if (await run(clips.map((c) => ({ op: 'set_keyframes', id: c.id, effect: 'volume', param: 'level', keyframes: buildDuckKeyframes(c, speech, duck.duckDb, duck.fadeMs / 1000) })), 'Make room for the voice')) setSaid({ text: `It goes down ${speech.length === 1 ? 'once' : `${speech.length} times`} now, whenever somebody speaks.` });
		} catch (e) { setSaid({ text: reason(e), bad: true }); } finally { setBusy(null); }
	};

	const vol = one.effects.find((e) => e.type === 'volume'), level = vol ? valueAt(vol.params.level, one.duration / 2, 0 as number) : 0, gain = Number(vol?.params.gain ?? 0), off = clips.every((c) => !c.enabled), moving = !!vol && isAnimated(vol.params.level);
	const setLevel = (v: number, done: boolean) => { const ops = ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'level', value: v }) as SeqOp); if (done) void run(ops, `Volume ${v} dB`); else preview(ops); };
	const section = (title: string, more: React.ReactNode, children: React.ReactNode) => <div className="es-sec"><div className="es-sec-title"><span>{title}</span>{more}</div>{children}</div>, slide = (label: string, key: 'sensitivity' | 'duckDb' | 'fadeMs', min: number, max: number, step: number, unit: string) => <div className="es-row"><span className="dim">{label}</span><Range className="es-range" label={label} min={min} max={max} step={step} value={duck[key]} onChange={(v) => setDuck((d) => ({ ...d, [key]: v }))} /><span className="es-num">{duck[key]}{unit}</span></div>;
	return (
		<div className="es-panel" onPointerDown={() => useEd.setState({ focus: 'essentialSound' })}>
			<div className="es-head"><span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clips.length > 1 ? `${clips.length} sounds` : one.name || itemById(project, one.itemId)?.name}</span>{tag ? <><span className="es-tag-badge" style={{ ['--k' as string]: TAGS[tag].color }}>{TAGS[tag].name}</span><button type="button" className="es-clear" onClick={() => void run(ids.map((id) => ({ op: 'set_clip', id, audioType: null, alone: true })), 'Say what this sound is')}>Change</button></> : null}</div>
			{section('Volume', <button type="button" className={`mix-btn mute${off ? ' on' : ''}`} title={off ? 'Let it be heard again' : 'Mute it'} aria-pressed={off} onClick={() => void run(ids.map((id) => ({ op: 'set_clip', id, enabled: off, alone: true })), off ? 'Sound on' : 'Mute')}>M</button>, <>
				<div className="es-row"><Range className="es-range" label="Volume" min={-48} max={15} step={0.5} value={Math.max(-48, level)} onChange={setLevel} /><span className="es-num" style={{ width: 62 }}>{level <= -90 ? 'silent' : `${level > 0 ? '+' : ''}${level.toFixed(1)} dB`}</span></div>
				{moving ? <div className="dim">It has keyframes: moving this changes the one at the playhead.</div> : null}
			</>)}
			{tag ? null : <><div className="es-sec" style={{ borderBottom: 0, paddingBottom: 0 }}><div className="es-sec-title">What is it?</div></div><div className="es-types">{(Object.keys(TAGS) as AudioTag[]).map((t) => <button key={t} type="button" className="es-type-btn" data-testid={`sound-${t}`} style={{ ['--k' as string]: TAGS[t].color }} onClick={() => void run(ids.map((id) => ({ op: 'set_clip', id, audioType: t, alone: true })), `This is ${t === 'sfx' ? 'a sound effect' : TAGS[t].name.toLowerCase()}`)}>{TAGS[t].name}</button>)}</div></>}
			{tag ? section('Loudness', gain ? <span className="es-num" style={{ width: 'auto' }}>{gain > 0 ? '+' : ''}{gain.toFixed(1)} dB</span> : null, <div className="es-row"><button type="button" className="btn" disabled={!!busy} onClick={() => void match()}>As loud as the others</button>{gain ? <button type="button" className="btn" onClick={() => void run(ids.map((id) => ({ op: 'set_param', id, effect: 'volume', param: 'gain', value: 0 })), 'Loudness as recorded')}>As recorded</button> : null}</div>) : null}
			{tag === 'dialogue' ? <>
				{section('Cleaner', null, <>
					<div className="es-row"><button type="button" className="btn" data-testid="voice-set" disabled={!!busy} title="Listens to the voice and sets only what it needs" onClick={() => { setBusy('Listening to the voice'); void cleanVoice(ids).then((text) => setSaid({ text }), (e: unknown) => setSaid({ text: reason(e), bad: true })).finally(() => setBusy(null)); }}>Listen and set</button></div>
					<Help label="Less noise" on={has('denoise')} value={Math.round((fxParamNum(one, 'denoise', 'amount', 40) / 10) * 2) / 2} onToggle={() => toggle('denoise', { amount: 40 })} onChange={(v, d) => put('denoise', 'amount', Math.round(v * 10), d)} />
					<Help label="Less rumble" step={1} on={has('highpass')} value={Math.min(10, Math.max(0, Math.round((fxParamNum(one, 'highpass', 'cutoff', 80) - 80) / 7)))} onToggle={() => toggle('highpass', { cutoff: 100 })} onChange={(v, d) => put('highpass', 'cutoff', Math.round(80 + v * 7), d)} />
					<Help label="Softer S" on={has('deesser')} value={Math.round((fxParamNum(one, 'deesser', 'amount', 50) / 10) * 2) / 2} onToggle={() => toggle('deesser', { amount: 50 })} onChange={(v, d) => put('deesser', 'amount', Math.round(v * 10), d)} />
					<div className="es-row"><label className="es-chk"><input type="checkbox" checked={has('dehum')} onChange={() => toggle('dehum', { frequency: '50 Hz' })} />No mains hum</label><select className="grow" aria-label="Mains frequency" value={fxParamStr(one, 'dehum', 'frequency', '50 Hz')} disabled={!has('dehum')} onChange={(e) => put('dehum', 'frequency', e.target.value, true)}><option value="50 Hz">50 Hz (Europe, India)</option><option value="60 Hz">60 Hz (America)</option></select></div>
				</>)}
				{section('Clearer', null, <>
					<Help label="More even" on={has('compressor')} value={Math.max(0, Math.min(10, Math.round(((-6 - fxParamNum(one, 'compressor', 'threshold', -20)) / 3) * 2) / 2))} onToggle={() => toggle('compressor', { threshold: -20, ratio: 3 })} onChange={(v, d) => put('compressor', 'threshold', Math.round((-6 - v * 3) * 10) / 10, d)} />
					<div className="es-row"><label className="es-chk"><input type="checkbox" checked={has('parametric_eq')} onChange={() => toggle('parametric_eq', { low: -2, mid: 2.5, high: 3 })} />Tone</label><select className="grow" aria-label="Tone" value={detectEqPreset(one)} disabled={!has('parametric_eq')} onChange={(e) => { const p = EQ_PRESETS[e.target.value]; if (p) void run(ids.flatMap((id) => (['low', 'mid', 'high'] as const).map((param) => ({ op: 'set_param' as const, id, effect: 'parametric_eq', param, value: p[param] }))), `Tone: ${p.label}`); }}>{Object.entries(EQ_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}<option value="custom" disabled>Your own</option></select></div>
					<div className="es-row"><label className="es-chk"><input type="checkbox" checked={has('vocal_enhancer')} onChange={() => toggle('vocal_enhancer', { mode: 'Low Tone' })} />Fuller voice</label><select className="grow" aria-label="Kind of voice" value={fxParamStr(one, 'vocal_enhancer', 'mode', 'Low Tone')} disabled={!has('vocal_enhancer')} onChange={(e) => put('vocal_enhancer', 'mode', e.target.value, true)}><option value="Low Tone">Low voice</option><option value="High Tone">High voice</option><option value="Music">Music</option></select></div>
				</>)}
			</> : null}
			{tag === 'music' ? section('Room for the voice', null, <>
				<div className="es-row"><span className="dim">Goes down for</span><select className="grow" value={duck.targetType} aria-label="Goes down for" onChange={(e) => setDuck((d) => ({ ...d, targetType: e.target.value as DuckParams['targetType'] }))}><option value="dialogue">Voice</option><option value="sfx">Sound effects</option><option value="ambience">Background</option><option value="all">Everything else</option></select></div>
				{slide('Listens for', 'sensitivity', 1, 10, 1, '')}{slide('Goes down by', 'duckDb', -30, -3, 1, ' dB')}{slide('Fades in', 'fadeMs', 100, 1000, 50, ' ms')}
				<div className="es-row"><button type="button" className="btn" data-testid="duck-make" disabled={!!busy} onClick={() => void makeRoom()}>Make room</button>{moving ? <button type="button" className="btn" onClick={() => void run(ids.map((id) => ({ op: 'set_keyframes', id, effect: 'volume', param: 'level', keyframes: [{ t: 0, v: 0 }] })), 'Even volume again')}>Even again</button> : null}</div>
			</>) : null}
			{tag && tag !== 'music' ? section('Room', null, <Help label="Echo of a room" on={has('reverb')} value={Math.round((fxParamNum(one, 'reverb', 'mix', 25) / 10) * 2) / 2} onToggle={() => toggle('reverb', { mix: 25, decay: 40 })} onChange={(v, d) => put('reverb', 'mix', Math.round(v * 10), d)} />) : null}
			{busy ? <div className="es-sec"><div className="es-msg">{busy}…<Strip label={busy} /></div></div> : said ? <div className="es-sec"><div className={said.bad ? 'es-err' : 'es-msg'} role="status">{said.text}</div></div> : null}
		</div>
	);
};
