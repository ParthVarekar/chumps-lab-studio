/**
 * Pacing: where the picture stands still for too long, and one click to fix it. The rules are in shared/pacing.ts; the
 * numbers to aim for come from the style study of the channel's own videos.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Project, Sequence } from '@cls/engine/src/seq/schema';
import type { Brand } from '../../../shared/brands';
import { flatStretches, pacingOf, planFixes, speedOps, TARGETS, targetById, type Activity, type Fix, type Flat, type Pacing, type Target } from '../../../shared/pacing';
import { sceneTile, type SaidWord } from '../../../shared/scenes';
import type { SeqOp } from '../../../shared/seqops';
import { placeWords } from '../../../shared/transcript';
import { pictureOnWord, sceneClick, showWords, syncScenes } from '../scenes';
import { Icon } from '../icons';
import { savePref, tc, useEd, useSaved, useSavedSeq } from '../store';

const seen = new Map<string, Activity | 'reading'>();
const pref = (k: string, d: string) => { try { return localStorage.getItem(`cls.${k}`) ?? d; } catch { return d; } };

/** How much moves in each recording of the project, read once per file in the background. */
function useActivity(dir: string | null, p: Project | null): { get: (path: string) => Activity | undefined; reading: number; version: number } {
	const [version, bump] = useState(0);
	const paths = useMemo(() => [...new Set((p?.items ?? []).filter((i) => i.kind === 'video' && i.path).map((i) => i.path!.replace(/\\/g, '/')))], [p?.items]);
	useEffect(() => {
		if (!dir) return;
		let live = true;
		void (async () => {
			for (const path of paths) {
				const key = `${dir}|${path}`;
				if (seen.has(key)) continue;
				seen.set(key, 'reading');
				const a = await fetch(`/api/v2/activity?dir=${encodeURIComponent(dir)}&path=${encodeURIComponent(path)}`, { headers: { 'X-Studio': '1' } }).then((r) => r.json() as Promise<Activity>).catch(() => null);
				if (a?.moved) seen.set(key, a); else seen.delete(key);
				if (live) bump((n) => n + 1);
			}
		})();
		return () => { live = false; };
	}, [dir, paths]);
	return { version, reading: paths.filter((x) => seen.get(`${dir}|${x}`) === 'reading').length, get: (path) => { const a = seen.get(`${dir}|${path}`); return a && a !== 'reading' ? a : undefined; } };
}
function useBrands(said: SaidWord[]): Brand[] {
	const [brands, set] = useState<Brand[]>([]), text = useMemo(() => said.map((w) => w.text).join(' '), [said]);
	useEffect(() => {
		let live = true;
		if (!said.length) { set([]); return; }
		void fetch('/api/v2/brands', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ words: said.map((w) => w.text) }) }).then((r) => r.json()).then((r: { brands?: Brand[] }) => { if (live) set(r.brands ?? []); }).catch(() => undefined);
		return () => { live = false; };
	}, [text]);
	return brands;
}

async function applyFix(p: Project, seq: Sequence, fix: Fix) {
	const st = useEd.getState();
	if (fix.kind === 'picture') { await pictureOnWord(fix.pic, fix.said); return; }
	if (fix.kind === 'scene') {
		const tile = sceneTile(fix.id);
		if (!tile) return;
		if (fix.draw || !fix.said.length) { st.seek(fix.at); await sceneClick(tile); } else await showWords(fix.id, fix.said);
		return;
	}
	const ops: SeqOp[] = fix.kind === 'pause' ? [{ op: 'extract', from: fix.from, to: fix.to } as SeqOp] : speedOps(p, seq, fix.from, fix.to, fix.factor);
	if (!ops.length) { useEd.setState({ status: 'There is no recording to change here' }); return; }
	await st.run(ops, fix.label);
	useEd.getState().seek(Math.max(0, fix.from - 0.8));
	// What follows moved, so scenes and captions that wait for words are brought back in line.
	if (useEd.getState().words.length) await syncScenes();
}

const H = 74;
const Playhead: React.FC<{ length: number }> = ({ length }) => {
	const ref = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => { const place = () => { if (ref.current) ref.current.style.transform = `translateX(${Math.min(100, (useEd.getState().time / Math.max(0.01, length)) * 100)}%)`; }; place(); return useEd.subscribe((s, p) => { if (s.time !== p.time) place(); }); }, [length]);
	return <div className="pc-head" ref={ref} />;
};
/** Changes a minute over time, the band to aim for, a tick for every change and the flat stretches. */
const Graph: React.FC<{ pace: Pacing; flats: Flat[]; target: Target; fps: number }> = ({ pace, flats, target, fps }) => {
	const L = Math.max(0.01, pace.length), n = 180, half = Math.min(15, Math.max(4, L / 24));
	const rate = useMemo(() => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * L, a = Math.max(0, t - half), b = Math.min(L, t + half); return (pace.changes.filter((c) => c.t >= a && c.t < b).length / Math.max(0.5, b - a)) * 60; }), [pace]);
	const top = Math.max(target.perMin[1] * 1.35, ...rate) || 1, y = (v: number) => H - 6 - (v / top) * (H - 12);
	const line = rate.map((v, i) => `${((i / n) * 1000).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
	const at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(L, ((e.clientX - r.left) / r.width) * L)); };
	const [hover, setHover] = useState<number | null>(null);
	return (
		<div className="pc-graph" data-testid="pacing-graph" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); useEd.getState().seek(at(e)); }} onPointerMove={(e) => { setHover(at(e)); if (e.buttons) useEd.getState().seek(at(e)); }} onPointerLeave={() => setHover(null)}>
			<svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none">
				<rect x={0} y={y(target.perMin[1])} width={1000} height={Math.max(1, y(target.perMin[0]) - y(target.perMin[1]))} className="pc-band" />
				{flats.map((f) => <rect key={f.start} x={(f.start / L) * 1000} y={0} width={Math.max(2, ((f.end - f.start) / L) * 1000)} height={H} className="pc-flat" />)}
				<polygon points={`0,${H} ${line} 1000,${H}`} className="pc-area" />
				<polyline points={line} className="pc-line" vectorEffect="non-scaling-stroke" />
				{pace.changes.map((c) => <line key={c.t} x1={(c.t / L) * 1000} x2={(c.t / L) * 1000} y1={H - 7} y2={H} className="pc-tick" vectorEffect="non-scaling-stroke" />)}
			</svg>
			<Playhead length={L} />
			{hover !== null ? <span className="pc-tip" style={hover > L * 0.7 ? { right: `${100 - (hover / L) * 100}%` } : { left: `${(hover / L) * 100}%` }}>{tc(hover, fps).slice(3, 8)}, {Math.round(rate[Math.round((hover / L) * n)] ?? 0)} a minute</span> : null}
		</div>
	);
};

const short = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const Row: React.FC<{ flat: Flat; fixes: Fix[]; onFix: (f: Fix) => Promise<void>; busy: boolean }> = ({ flat, fixes, onFix, busy }) => {
	const [pick, setPick] = useState(0), fix = fixes[pick % Math.max(1, fixes.length)], here = useEd((s) => s.time >= flat.start && s.time < flat.end);
	return (
		<div className={`pc-row${here ? ' here' : ''}`} data-testid="pacing-row">
			<button type="button" className="pc-where" title="Go there" onClick={() => useEd.getState().seek(flat.start + 0.02)}>
				<b>{short(flat.start)}</b><span>{(flat.end - flat.start).toFixed(1)} s</span>
				<i>{flat.said.length ? `“${flat.said.map((w) => w.text).join(' ')}”` : 'Nobody speaks here'}</i>
			</button>
			{fix ? (
				<div className="pc-fix">
					<button type="button" className="btn mini" data-testid="pacing-fix" disabled={busy} onClick={() => void onFix(fix)}>{fix.label}</button>
					<span title={fix.why}>{fix.why}</span>
					{fixes.length > 1 ? <button type="button" className="mbtn" title="Another idea" aria-label="Another idea" onClick={() => setPick((n) => (n + 1) % fixes.length)}><Icon name="reset" size={13} /></button> : null}
				</div>
			) : null}
		</div>
	);
};

export const PacingPanel: React.FC = () => {
	const p = useSaved(), seq = useSavedSeq(), dir = useEd((s) => s.dir), words = useEd((s) => s.words);
	const [wanted, setWanted] = useState(() => pref('pacing.target', 'normal')), [carries, setCarries] = useState(() => pref('pacing.carries', '0') === '1'), [busy, setBusy] = useState(false);
	const target = targetById(wanted), activity = useActivity(dir, p);
	const said = useMemo(() => (p && seq ? placeWords(words, seq, p.items) : []), [words, seq, p?.items]), brands = useBrands(said);
	const pace = useMemo(() => (p && seq ? pacingOf(p, seq, activity.get) : null), [p, seq, activity.version, dir]);
	const flats = useMemo(() => (pace ? flatStretches(pace, target.limit, said, carries) : []), [pace, target, said, carries]);
	const fixes = useMemo(() => (p && seq && pace ? planFixes(p, seq, flats, said, { brands, busy: pace.busy }) : []), [flats, brands]);
	if (!p || !seq || !pace || !pace.length) return <div className="panel-empty">Put a recording on the timeline to see where the picture stands still for too long.</div>;
	const [lo, hi] = target.perMin, verdict = pace.perMin < lo * 0.85 ? 'calmer' : pace.perMin > hi * 1.15 ? 'busier' : 'right on it';
	const fix = async (f: Fix) => { setBusy(true); try { await applyFix(p, seq, f); } finally { setBusy(false); } };
	return (
		<div className="pc-panel" data-testid="pacing-panel">
			<div className="pc-top">
				<div className="pc-seg" role="radiogroup" aria-label="Pace to aim for">
					{TARGETS.map((t) => <button key={t.id} type="button" role="radio" aria-checked={t.id === target.id} className={t.id === target.id ? 'on' : ''} title={t.hint} onClick={() => { setWanted(t.id); savePref('pacing.target', t.id); }}>{t.label}</button>)}
				</div>
				<label title="Movement in the recording counts: somebody typing is fine, a still desktop is not"><input type="checkbox" checked={carries} onChange={(e) => { setCarries(e.target.checked); savePref('pacing.carries', e.target.checked ? '1' : '0'); }} />The recording itself is lively</label>
				{activity.reading ? <span className="dim">Looking through the recording…</span> : null}
			</div>
			<div className="pc-nums">
				<div><b>{pace.perMin.toFixed(0)}</b><span>changes a minute</span></div>
				<div><b>{pace.median.toFixed(1)} s</b><span>between two</span></div>
				<div className={flats.length ? 'warn' : ''}><b>{flats.length}</b><span>{flats.length === 1 ? 'place' : 'places'} where nothing happens</span></div>
				<p>{target.label} is {lo} to {hi} a minute. This is {verdict}.</p>
			</div>
			<Graph pace={pace} flats={flats} target={target} fps={seq.fps} />
			<div className="pc-list">
				{flats.length ? flats.map((f, i) => <Row key={`${f.start}`} flat={f} fixes={fixes[i] ?? []} onFix={fix} busy={busy} />) : <div className="pc-good">Something {carries ? 'moves' : 'changes'} at least every {target.limit} seconds. Nothing to fix.</div>}
			</div>
		</div>
	);
};
