/** What is said and written: the transcript (cut the video by cutting words), the captions, and the texts in graphics. */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import type { Clip, GraphicLayer, Track } from '@cls/engine/src/seq/schema';
import { subtitles } from '@cls/engine/src/components/caption-lines';
import type { SeqOp } from '../../../shared/seqops';
import { FILLER_NAMES, fillerOps, fillersIn, type Filler, type FillerKind } from '../../../shared/sound-help';
import { placeWords } from '../../../shared/transcript';
import type { Word } from '../../api';
import { Icon } from '../icons';
import { fetchPacksSnapshot, PackPrompt } from '../PackPrompt';
import { captionOpsNow, showWords, syncCaptions } from '../scenes';
import { parseTc, post2, reason, tc, track, useEd, useSavedSeq, useSeq } from '../store';
import { openMenuUnder, Scrub, Strip, Swatch } from '../ui';
import { WordPictures } from './WordPictures';

type TextTab = 'transcript' | 'captions' | 'graphics';
interface Caption { start: number; end: number; text: string }
const short = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600); return `${h ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function fmtSrt(sec: number): string {
	const ms = Math.max(0, Math.round(sec * 1000));
	const h = Math.floor(ms / 3600000);
	const m = Math.floor(ms / 60000) % 60;
	const s = Math.floor(ms / 1000) % 60;
	const r = ms % 1000;
	return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

function parseSrtTime(raw: string): number | null {
	const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?$/.exec(raw.trim());
	if (!m) return null;
	const h = m[1] ? Number(m[1]) : 0;
	const min = Number(m[2]);
	const sec = Number(m[3]);
	const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
	if (![h, min, sec, ms].every(Number.isFinite)) return null;
	return h * 3600 + min * 60 + sec + ms / 1000;
}

/** Parse standard .srt or .vtt caption text into timed caption segments. */
export function parseSrt(text: string): { start: number; end: number; text: string }[] {
	const blocks = text.replace(/^\uFEFF/, '').replace(/^WEBVTT[^\r\n]*\r?\n+/i, '').trim().split(/\r?\n\r?\n+/);
	const out: { start: number; end: number; text: string }[] = [];
	for (const blk of blocks) {
		const lines = blk.split(/\r?\n/).map((l) => l.trimEnd());
		const tcIdx = lines.findIndex((l) => l.includes('-->'));
		if (tcIdx < 0) continue;
		const [rawStart, rawEndRest] = lines[tcIdx].split('-->');
		const start = parseSrtTime(rawStart ?? '');
		const end = parseSrtTime((rawEndRest ?? '').trim().split(/\s+/)[0] ?? '');
		if (start === null || end === null || end <= start) continue;
		const body = lines.slice(tcIdx + 1).join('\n').trim();
		if (body) out.push({ start, end, text: body });
	}
	return out;
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The last one in a list sorted by its start that has begun at `t`; -1 before the first. */
const begun = (list: readonly { start: number }[], t: number) => { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (list[m].start <= t) a = m + 1; else b = m; } return a - 1; };
/** Marks what is spoken now, without drawing the list again: `[data-i]` inside `root`. Returns where it is through `moved`. */
function useNow(root: React.RefObject<HTMLElement | null>, list: readonly { start: number; end: number }[], moved?: (el: HTMLElement) => void) {
	const tell = useRef(moved);
	tell.current = moved;
	useLayoutEffect(() => {
		let last: HTMLElement | null = null, at = -2;
		const mark = (t: number, force = false) => { const i = begun(list, t), on = i >= 0 && t < list[i].end ? i : -1; if (on === at && !force) return; at = on; const el = on < 0 ? null : root.current?.querySelector<HTMLElement>(`[data-i="${on}"]`) ?? null; if (last !== el) last?.classList.remove('now'); el?.classList.add('now'); last = el; if (el && !force) tell.current?.(el); };
		mark(useEd.getState().time, true);
		const off = useEd.subscribe((s, p) => { if (s.time !== p.time) mark(s.time); });
		return () => { off(); last?.classList.remove('now'); };
	});
}

export const TextPanel: React.FC = () => {
	const [tab, setTab] = useState<TextTab>('transcript'), [making, setMaking] = useState(false);
	return (
		<div className="txt-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'text' })}>
			<div className="txt-tabs" role="tablist">{([['transcript', 'Transcript'], ['captions', 'Captions'], ['graphics', 'Graphics']] as const).map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`txt-tab${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{name}</button>)}</div>
			{tab === 'transcript' ? <TranscriptTab onCaptions={() => { setMaking(true); setTab('captions'); }} onImported={() => setTab('captions')} /> : tab === 'captions' ? <CaptionsTab making={making} setMaking={setMaking} /> : <GraphicsTab />}
		</div>
	);
};

// ------------------------------------------------------------------ transcript
/** Listening goes on when somebody looks at another tab meanwhile. */
const useListening = create<{ busy: boolean; error: string; pack: string | null }>(() => ({ busy: false, error: '', pack: null }));
async function transcribe() {
	const { dir } = useEd.getState();
	if (!dir || useListening.getState().busy) return;
	useListening.setState({ busy: true, error: '', pack: null });
	useEd.setState({ status: 'Listening and writing down what is said…' });
	try {
		const r = await track(fetch('/api/v2/transcribe', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) }).then((x) => x.json() as Promise<{ words?: Word[]; count?: number; error?: string; code?: string; packId?: string }>));
		if (r.code === 'STOPPED') { useEd.setState({ status: r.error }); return; }
		if (r.code === 'PACK_MISSING' && r.packId === 'speech') { useListening.setState({ pack: r.error ?? 'What recognises speech is not installed yet.' }); return; }
		if (r.error) throw new Error(r.error);
		if (useEd.getState().dir === dir) useEd.setState({ words: r.words ?? [], status: r.count ? `${r.count} words written down` : 'Nobody speaks in this sequence' });
	} catch (e) { const m = reason(e); useListening.setState({ error: /Traceback/i.test(m) ? 'It stopped with an error. The details are in logs/sidecar.log.' : m }); } finally { useListening.setState({ busy: false }); }
}
/** The transcript as the timeline plays it now: cut a sentence and its words are gone, move a clip and they move. */
const useTimelineWords = (): Word[] => { const raw = useEd((s) => s.words), items = useEd((s) => s.project?.items), seq = useSavedSeq(); return useMemo(() => (seq && items ? placeWords(raw, seq, items) : raw), [raw, seq, items]); };

/** One paragraph. It is drawn again only when something in it is selected or found. */
const Para = React.memo<{ words: Word[]; first: number; from: number; to: number; q: string }>(({ words, first, from, to, q }) => (
	<div className="txt-para">
		<span className="txt-para-tc" data-t={words[0].start}>{short(words[0].start)}</span>
		<div>{words.map((w, n) => { const i = first + n; return <React.Fragment key={i}><span data-i={i} className={`txt-word${i >= from && i <= to ? ' sel' : ''}${q && w.text.toLowerCase().includes(q) ? ' match' : ''}`}>{w.text}</span>{' '}</React.Fragment>; })}</div>
	</div>
));
Para.displayName = 'Para';

/** Um, uh, things said twice, and phrases that say nothing: which of them go. */
const Fillers: React.FC<{ words: Word[]; show: (i: number) => void; close: () => void }> = ({ words, show, close }) => {
	const found = useMemo(() => fillersIn(words), [words]), [off, setOff] = useState<Set<number>>(new Set()), [open, setOpen] = useState<FillerKind | null>(null), kinds = (['um', 'twice', 'phrase'] as const).map((k) => ({ k, list: found.filter((f) => f.kind === k) })).filter((g) => g.list.length);
	// Phrases are often meant, so they start without a tick.
	useEffect(() => setOff(new Set(found.filter((f) => f.kind === 'phrase').map((f) => f.from))), [found]);
	const go = found.filter((f) => !off.has(f.from)), time = go.reduce((a, f) => a + f.end - f.start, 0), turn = (list: Filler[], on: boolean) => setOff((o) => { const n = new Set(o); for (const f of list) if (on) n.delete(f.from); else n.add(f.from); return n; });
	return (
		<div className="txt-gen" data-testid="fillers">
			{kinds.length ? kinds.map(({ k, list }) => { const on = list.filter((f) => !off.has(f.from)).length; return (
				<div key={k}><div className="es-row"><label className="dlg-check"><input type="checkbox" data-testid={`filler-${k}`} checked={on > 0} ref={(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }} onChange={(e) => turn(list, e.target.checked)} />{FILLER_NAMES[k]}</label><span className="grow" /><button type="button" className="btn mini" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{on === list.length ? `${on}` : `${on} of ${list.length}`}</button></div>
					{open === k ? <div className="txt-fillers">{list.map((f) => <label key={f.from} className="dlg-check"><input type="checkbox" checked={!off.has(f.from)} onChange={(e) => turn([f], e.target.checked)} /><button type="button" title="Go there" onClick={(e) => { e.preventDefault(); show(f.from); }}><i>{short(f.start)}</i> {words.slice(Math.max(0, f.from - 3), f.from).map((w) => w.text).join(' ')} <b>{f.text}</b> {words.slice(f.to + 1, f.to + 4).map((w) => w.text).join(' ')}</button></label>)}</div> : null}</div>
			); }) : <span>Nothing of the kind is in the transcript.</span>}
			<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}><button type="button" className="btn" onClick={close}>{kinds.length ? 'Cancel' : 'Close'}</button>{kinds.length ? <button type="button" className="btn primary" data-testid="fillers-cut" disabled={!go.length} onClick={() => { void useEd.getState().run(fillerOps(go), `Cut out ${go.length} filler${go.length === 1 ? '' : 's'}`); close(); }}>{go.length ? `Cut out ${go.length} (${time.toFixed(1)} s)` : 'Cut them out'}</button> : null}</div>
		</div>
	);
};

const TranscriptTab: React.FC<{ onCaptions: () => void; onImported: () => void }> = ({ onCaptions, onImported }) => {
	const words = useTimelineWords(), dir = useEd((s) => s.dir), heard = useEd((s) => s.heard), seq = useSavedSeq(), fps = seq?.fps ?? 30, { busy, error, pack } = useListening(), [hunt, setHunt] = useState(false), [query, setQuery] = useState(''), [sel, setSel] = useState<{ a: number; b: number } | null>(null), [noPack, setNoPack] = useState(false), [at, setAt] = useState(0), file = useRef<HTMLInputElement>(null), scroll = useRef<HTMLDivElement>(null), held = useRef(false), touched = useRef(0), q = query.trim().toLowerCase();
	useEffect(() => { let here = true; void fetchPacksSnapshot().then((s) => { const p = s.packs.find((x) => x.packId === 'speech'); if (here) setNoPack(!!p && !p.ready); }).catch(() => undefined); return () => { here = false; }; }, [pack]);
	useEffect(() => setSel(null), [words]);
	// A pause makes a paragraph; so does the end of a sentence once there is a lot of text.
	const paras = useMemo(() => { const out: { words: Word[]; first: number }[] = []; words.forEach((w, i) => { const cur = out.at(-1), last = cur?.words.at(-1), gap = last ? w.start - last.end : 0; if (!cur || !last || gap > 1 || (cur.words.length >= 40 && (/[.!?]$/.test(last.text) || gap > 0.45))) out.push({ words: [w], first: i }); else cur.words.push(w); }); return out; }, [words]);
	const matches = useMemo(() => (q ? words.flatMap((w, i) => (w.text.toLowerCase().includes(q) ? [i] : [])) : []), [words, q]), from = sel ? Math.min(sel.a, sel.b) : -1, to = sel ? Math.max(sel.a, sel.b) : -2, said = useMemo(() => (sel ? words.slice(from, to + 1).map((w) => ({ text: w.text, start: w.start, end: w.end })) : []), [sel, words]);
	// The text follows the voice, unless somebody has just scrolled it.
	useNow(scroll, words, (el) => { const box = scroll.current; if (!box || !useEd.getState().playing || performance.now() - touched.current < 3000) return; const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); if (r.top < b.top + 12 || r.bottom > b.bottom - 56) box.scrollTo({ top: box.scrollTop + r.top - b.top - b.height * 0.3, behavior: 'smooth' }); });
	const show = (i: number) => scroll.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'center' });
	const jump = (by: 1 | -1) => { if (!matches.length) return; const n = (at + by + matches.length) % matches.length, i = matches[n]; setAt(n); setSel({ a: i, b: i }); useEd.getState().seek(words[i].start); show(i); };
	const cut = async () => { if (!sel) return; const a = Math.max(0, words[from].start), n = to - from + 1; const b = Math.max(a + 1 / fps, words[to].end); setSel(null); await useEd.getState().run([{ op: 'extract', from: a, to: b }], n === 1 ? `Cut out “${words[from].text}”` : `Cut out ${n} words`); useEd.getState().seek(a); };
	const take = async (f: File | undefined) => { if (!f) return; const list = parseSrt(await f.text()); if (!list.length) { useListening.setState({ error: `There are no subtitles in ${f.name}.` }); return; } const id = seq?.captionTracks[0]?.id; await useEd.getState().run([{ op: 'set_captions', ...(id ? { track: id } : {}), segments: list }], `Captions from ${f.name}`); useListening.setState({ error: '', pack: null }); onImported(); };
	const wordAt = (e: React.PointerEvent) => { const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); return el ? Number(el.dataset.i) : null; };
	return (
		<div tabIndex={0} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }} onKeyDown={(e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); e.stopPropagation(); void cut(); } else if (e.key === 'Escape' && sel) { e.stopPropagation(); setSel(null); } }}>
			<div className="txt-bar">
				<div className="txt-search"><Icon name="search" size={13} /><input type="search" placeholder="Find a word" aria-label="Find a word" value={query} onChange={(e) => { setQuery(e.target.value); setAt(-1); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); jump(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { setQuery(''); (e.target as HTMLElement).blur(); } }} /></div>
				{q ? <><span className="dim num">{matches.length ? `${Math.max(1, at + 1)} of ${matches.length}` : 'none'}</span><button type="button" className="mbtn" title="The one before" disabled={!matches.length} onClick={() => jump(-1)}><Icon name="chevLeft" size={13} /></button><button type="button" className="mbtn" title="The next one (Enter)" disabled={!matches.length} onClick={() => jump(1)}><Icon name="chevRight" size={13} /></button></> : null}
				{words.length ? <><button type="button" className="btn" onClick={onCaptions}>Captions…</button><button type="button" className="mbtn" title="More" onClick={(e) => openMenuUnder(e.currentTarget, [{ label: 'Transcribe Again', disabled: busy, run: () => void transcribe() }, { label: 'Find Um and Uh…', run: () => setHunt(true) }, { label: 'Import Subtitles…', run: () => file.current?.click() }])}><Icon name="more" size={14} /></button></> : null}
			</div>
			{pack !== null ? <PackPrompt packId="speech" initialMessage={pack} secondaryLabel="Import Subtitles" onSecondary={() => file.current?.click()} onInstalled={() => useListening.setState({ pack: null })} onClose={() => useListening.setState({ pack: null })} /> : null}
			{hunt ? <Fillers words={words} show={(i) => { useEd.getState().seek(words[i].start); show(i); }} close={() => setHunt(false)} /> : null}
			{error ? <div className="txt-confirm" role="alert"><span className="txt-confirm-msg">{error}</span><button type="button" className="mbtn" title="Hide this" onClick={() => useListening.setState({ error: '' })}><Icon name="close" size={12} /></button></div> : null}
			{busy || heard !== null ? <div className="txt-gen" data-testid="listening"><span>Listening and writing down what is said{heard ? `, ${Math.round(heard * 100)} %` : ''}<button type="button" className="btn mini" onClick={() => void post2('/api/v2/transcribe/stop', { dir }).catch(() => undefined)}>Stop</button></span><Strip value={heard || undefined} label="Transcribing" /></div> : null}
			<input ref={file} type="file" accept=".srt,.vtt,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f); }} />
			<div className="txt-scroll" ref={scroll} onWheel={() => { touched.current = performance.now(); }}
				onPointerDown={(e) => {
					if (e.button) return;
					const t = (e.target as HTMLElement).dataset.t, i = wordAt(e);
					if (t) { useEd.getState().seek(Number(t)); return; }
					if (i === null) { if (e.target === e.currentTarget) setSel(null); return; }
					if (e.shiftKey && sel) { setSel({ a: sel.a, b: i }); return; }
					held.current = true; setSel({ a: i, b: i }); useEd.getState().seek(words[i].start);
				}}
				onPointerMove={(e) => { if (!held.current) return; if (!(e.buttons & 1)) { held.current = false; return; } const i = wordAt(e); if (i !== null && sel && i !== sel.b) setSel({ a: sel.a, b: i }); }} onPointerUp={() => { held.current = false; }}>
				{words.length ? paras.map((p) => { const end = p.first + p.words.length - 1, hit = to >= p.first && from <= end; return <Para key={p.first} words={p.words} first={p.first} from={hit ? from : -1} to={hit ? to : -2} q={q} />; }) : busy ? null : (
					<div className="panel-empty"><b>Edit the video by editing its text.</b><br />Everything that is said is written down here. Select words and delete them, and they are gone from the video too.
						<div style={{ display: 'flex', gap: 6, margin: '14px 0 10px', justifyContent: 'center', flexWrap: 'wrap' }}><button type="button" className="btn primary" disabled={!dir} onClick={() => void transcribe()}>Transcribe</button><button type="button" className="btn" onClick={() => file.current?.click()}>Import subtitles…</button></div>
						{noPack ? 'The first time, this needs a download of about 640 MB. You are asked before it starts.' : 'It happens on this PC. Nothing is uploaded.'}
					</div>
				)}
			</div>
			{/* Below the text: it must not push the words away from under the pointer. */}
			{sel ? (
				<div className="sc-say" data-testid="say-show">
					<button type="button" className="btn mini primary" data-testid="say-cut" title="Out of the video as well (Delete)" onClick={() => void cut()}>Cut {to === from ? 'this word' : `these ${to - from + 1} words`} out</button><span className="dim">or show {to === from ? 'it' : 'them'} as</span>
					{([['sc-statement', 'Big statement'], ['sc-over', 'Words over video'], ['sc-slice', 'Sliced'], ['sc-stat', 'Number'], ['sc-switches', 'List'], ['sc-chapter', 'Chapter']] as const).map(([id, name]) => <button key={id} type="button" className="btn mini" onClick={() => void showWords(id, said)}>{name}</button>)}
					<WordPictures said={said} />
				</div>
			) : null}
		</div>
	);
};

// ------------------------------------------------------------------ captions
const CaptionsTab: React.FC<{ making: boolean; setMaking: (v: boolean) => void }> = ({ making, setMaking }) => {
	const seq = useSeq(), words = useTimelineWords(), project = useEd((s) => s.project), astray = useMemo(() => captionOpsNow().length > 0, [project, words]), [o, setO] = useState({ maxChars: 42, minDur: 1.2, gap: 0, lines: 2 as 1 | 2 }), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), ct = seq?.captionTracks[0], segments = ct?.segments ?? [];
	useNow(list, segments, (el) => { if (useEd.getState().playing && !list.current?.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest' }); });
	if (!seq) return <div className="panel-empty">Open a project to work on its captions.</div>;
	const fps = seq.fps, style = ct?.style, plain = segments.map(({ start, end, text }) => ({ start, end, text })), at = () => useEd.getState().time;
	const save = async (next: Caption[], note: string) => { setErr(null); const notes = await useEd.getState().run([{ op: 'set_captions', ...(ct?.id ? { track: ct.id } : {}), segments: next.map((g) => ({ start: Math.max(0, g.start), end: Math.max(g.start + 1 / fps, g.end), text: g.text })) }], note), bad = notes.find((n) => !n.ok); if (bad || !notes.length) setErr(bad?.message ?? useEd.getState().status); return !bad && notes.length > 0; };
	const make = async () => { if (busy) return; const n = (v: number, least: number, usual: number) => Math.max(least, Number.isFinite(v) ? v : usual), made = subtitles(words, { maxChars: n(o.maxChars, 12, 42), lines: o.lines, minDur: n(o.minDur, 0.2, 1.2), gap: n(o.gap, 0, 0) / Math.max(1, fps) }); if (!made.length) { setErr('There is no transcript yet. Transcribe first.'); return; } setBusy(true); if (await save(made, `${made.length} captions`)) setMaking(false); setBusy(false); };
	const change = (i: number, by: Partial<Caption>) => void save(plain.map((s, n) => (n === i ? { ...s, ...by } : s)), 'Caption');
	const look = (by: Record<string, unknown>, done = true) => { const op: SeqOp = { op: 'set_captions', track: ct?.id, style: by as never }; if (done) void useEd.getState().run([op], 'Look of the captions'); else useEd.getState().preview([op]); };
	const saveFile = () => { const url = URL.createObjectURL(new Blob([segments.map((g, i) => `${i + 1}\n${fmtSrt(g.start)} --> ${fmtSrt(g.end)}\n${g.text}\n`).join('\n')], { type: 'text/plain;charset=utf-8' })), a = document.createElement('a'); a.href = url; a.download = `${seq.name.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'captions'}.srt`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
	const take = async (f: File | undefined) => { if (!f) return; const got = parseSrt(await f.text()); if (got.length) await save(got, `Captions from ${f.name}`); else setErr(`There are no subtitles in ${f.name}.`); };
	const field = (label: string, el: React.ReactNode) => <label key={label} className="txt-gen-item"><span>{label}</span>{el}</label>, num = (key: 'maxChars' | 'minDur' | 'gap', min: number, max: number, step = 1) => <input type="number" min={min} max={max} step={step} value={Number.isFinite(o[key]) ? o[key] : ''} onChange={(e) => setO({ ...o, [key]: e.target.valueAsNumber })} />, bg = style?.background?.color;
	return (
		<div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
			<div className="txt-bar">
				<button type="button" className={`btn${segments.length || making ? '' : ' primary'}`} aria-expanded={making} data-testid="captions-new" onClick={() => setMaking(!making)}>From the transcript…</button>
				<button type="button" className="mbtn" title="Write one at the playhead" onClick={() => void save([...plain, { start: at(), end: at() + 2, text: 'New caption' }].sort((a, b) => a.start - b.start), 'A caption')}><Icon name="plus" size={14} /></button>
				<span className="grow" />
				{ct ? <label className="dlg-check"><input type="checkbox" checked={ct.enabled} onChange={(e) => void useEd.getState().run([{ op: 'set_captions', track: ct.id, enabled: e.target.checked }], e.target.checked ? 'Show the captions' : 'Hide the captions')} />Shown</label> : null}
				<button type="button" className="mbtn" title="More" onClick={(e) => openMenuUnder(e.currentTarget, [{ label: 'Import Subtitles…', run: () => file.current?.click() }, { label: 'Save as a Subtitle File', disabled: !segments.length, run: saveFile }, { sep: true }, { label: 'Remove All', disabled: !segments.length, run: () => void save([], 'Remove all captions') }])}><Icon name="more" size={14} /></button>
				<input ref={file} type="file" accept=".srt,.vtt,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f); }} />
			</div>
			{astray ? <div className="sc-stale">The voice was cut, the captions were not. <button type="button" className="btn mini" data-testid="captions-sync" onClick={() => void syncCaptions()}>Bring them along</button></div> : null}
			{making ? (
				<div className="txt-gen">
					<div className="txt-gen-grid">{field('Letters in a line', num('maxChars', 12, 84))}{field('Lines', <select value={o.lines} onChange={(e) => setO({ ...o, lines: Number(e.target.value) === 1 ? 1 : 2 })}><option value={1}>One</option><option value={2}>Two</option></select>)}{field('At least (s)', num('minDur', 0.3, 10, 0.1))}{field('Gap (frames)', num('gap', 0, 60))}</div>
					<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}><button type="button" className="btn" onClick={() => setMaking(false)}>Cancel</button><button type="button" className="btn primary" data-testid="captions-make" disabled={!words.length || busy} title={words.length ? undefined : 'There is no transcript yet'} onClick={() => void make()}>{segments.length ? 'Replace the captions' : 'Make captions'}</button></div>
				</div>
			) : null}
			{err ? <div className="txt-confirm" role="alert"><span className="txt-confirm-msg">{err}</span></div> : null}
			<div className="txt-scroll" style={{ padding: 0 }} ref={list}>
				{segments.length ? segments.map((g, i) => <CaptionRow key={g.id} i={i} start={g.start} end={g.end} text={g.text} fps={fps} onChange={(by) => change(i, by)} onDelete={() => void save(plain.filter((_, n) => n !== i), 'Remove a caption')} />) : making ? null : <div className="panel-empty">No captions yet. They can be made from the transcript, or come from a subtitle file.</div>}
			</div>
			{segments.length ? (
				<div className="txt-style"><div className="txt-style-row">
					<Scrub value={style?.size ?? Math.round(seq.height * 0.05)} min={16} max={240} digits={0} unit=" px" title="Size of the letters" onChange={(v, done) => look({ size: v }, done)} />
					<Swatch value={style?.color ?? '#ffffff'} title="Color of the letters" onChange={(c, done) => look({ color: c }, done)} />
					<Swatch value={bg?.startsWith('#') ? bg : '#121316'} title="Color behind them" onChange={(c, done) => look({ background: { color: c, padding: style?.background?.padding ?? Math.round(seq.height * 0.008), radius: style?.background?.radius ?? 6 } }, done)} />
					<select aria-label="Where" value={style?.position ?? 'bottom'} onChange={(e) => look({ position: e.target.value })}><option value="bottom">Bottom</option><option value="middle">Middle</option><option value="top">Top</option></select>
					<select aria-label="Lines are" value={style?.align ?? 'center'} onChange={(e) => look({ align: e.target.value })}><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option></select>
				</div></div>
			) : null}
		</div>
	);
};

const CaptionRow: React.FC<{ i: number; start: number; end: number; text: string; fps: number; onChange: (by: Partial<Caption>) => void; onDelete: () => void }> = ({ i, start, end, text, fps, onChange, onDelete }) => {
	const [draft, setDraft] = useState(text);
	useEffect(() => setDraft(text), [text]);
	return (
		<div className="txt-seg" data-i={i}>
			<div className="txt-seg-top"><TimeField t={start} fps={fps} label="Starts" onSet={(t) => onChange({ start: t })} /><TimeField t={end} fps={fps} label="Ends" onSet={(t) => onChange({ end: t })} /><span className="grow" /><button type="button" className="mbtn" title="Go there" onClick={() => useEd.getState().seek(start)}><Icon name="goIn" size={12} /></button><button type="button" className="mbtn" title="Remove" onClick={onDelete}><Icon name="close" size={12} /></button></div>
			<textarea aria-label={`Caption ${i + 1}`} value={draft} rows={Math.min(4, draft.split('\n').length)} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== text) onChange({ text: draft }); }} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(text); requestAnimationFrame(() => (e.target as HTMLElement).blur()); } if (e.key === 'Enter' && e.ctrlKey) (e.target as HTMLElement).blur(); }} />
		</div>
	);
};
const TimeField: React.FC<{ t: number; fps: number; label: string; onSet: (t: number) => void }> = ({ t, fps, label, onSet }) => {
	const [v, setV] = useState<string | null>(null), done = () => { const n = v === null ? null : parseTc(v, fps); setV(null); if (n !== null && Math.abs(n - t) > 1e-3) onSet(n); };
	return <input className="txt-seg-tc" type="text" aria-label={label} title={label} value={v ?? tc(t, fps)} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); if (e.key === 'Escape') { setV(null); } }} />;
};

// ------------------------------------------------------------------ texts in graphics
interface GraphicText { track: Track; clip: Clip; layer: Extract<GraphicLayer, { type: 'text' }> }
const GraphicsTab: React.FC = () => {
	const seq = useSavedSeq(), selection = useEd((s) => s.selection), [find, setFind] = useState(''), [by, setBy] = useState(''), [exact, setExact] = useState(false);
	const items = useMemo<GraphicText[]>(() => (seq?.videoTracks ?? []).flatMap((t) => t.clips.flatMap((clip) => (clip.graphic?.layers ?? []).flatMap((layer) => (layer.type === 'text' ? [{ track: t, clip, layer }] : [])))).sort((a, b) => a.clip.start - b.clip.start), [seq]);
	if (!seq) return <div className="panel-empty">Open a project to see its texts.</div>;
	const write = (clip: Clip, id: string, text: string) => void useEd.getState().run([{ op: 'set_clip', id: clip.id, graphic: { layers: clip.graphic!.layers.map((l) => (l.id === id && l.type === 'text' ? { ...l, text } : l)) }, alone: true }], 'Text');
	const replaceAll = () => {
		const re = new RegExp(escapeRegExp(find), exact ? 'g' : 'gi'), clips = new Map<string, GraphicLayer[]>();
		let n = 0;
		for (const clip of new Set(items.map((i) => i.clip))) { const layers = clip.graphic!.layers.map((l) => { if (l.type !== 'text') return l; const text = l.text.replace(re, () => { n++; return by; }); return text === l.text ? l : { ...l, text }; }); if (layers.some((l, i) => l !== clip.graphic!.layers[i])) clips.set(clip.id, layers); }
		if (!clips.size) { useEd.setState({ status: `“${find}” is in no text here` }); return; }
		void useEd.getState().run([...clips].map(([id, layers]) => ({ op: 'set_clip', id, graphic: { layers }, alone: true })), `“${find}” is “${by}” now, ${n === 1 ? 'once' : `${n} times`}`);
	};
	return (
		<div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
			{items.length ? <div className="txt-bar"><input type="text" className="grow" style={{ minWidth: 80 }} placeholder="Find" aria-label="Find" value={find} onChange={(e) => setFind(e.target.value)} /><input type="text" className="grow" style={{ minWidth: 80 }} placeholder="Replace with" aria-label="Replace with" value={by} onChange={(e) => setBy(e.target.value)} /><label className="dlg-check" title="Capital letters count"><input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} />Aa</label><button type="button" className="btn" disabled={!find} onClick={replaceAll}>Replace all</button></div> : null}
			<div className="txt-scroll" style={{ padding: 0 }}>{items.length ? items.map((it) => <GraphicRow key={`${it.clip.id}-${it.layer.id}`} item={it} on={selection.includes(it.clip.id)} onSelect={() => { useEd.getState().select([it.clip.id]); useEd.getState().seek(it.clip.start); }} onWrite={(t) => write(it.clip, it.layer.id, t)} />) : <div className="panel-empty">Texts you write into the picture (T) are listed here.</div>}</div>
		</div>
	);
};
const GraphicRow: React.FC<{ item: GraphicText; on: boolean; onSelect: () => void; onWrite: (t: string) => void }> = ({ item, on, onSelect, onWrite }) => {
	const own = item.layer.text, [draft, setDraft] = useState(own), save = () => { if (draft !== own) onWrite(draft); };
	useEffect(() => setDraft(own), [own]);
	return <div className={`txt-gfx-row${on ? ' sel' : ''}`}><div className="txt-gfx-meta" onClick={onSelect}><span className="info-tbadge">{item.track.name}</span><span className="info-tc">{short(item.clip.start)}</span><span className="grow">{item.clip.name || item.layer.name}</span></div><textarea aria-label="Text" value={draft} rows={Math.min(5, draft.split('\n').length)} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(); } if (e.key === 'Escape') { setDraft(own); requestAnimationFrame(() => (e.target as HTMLElement).blur()); } }} /></div>;
};
