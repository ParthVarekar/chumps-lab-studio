/**
 * OWNED BY ANTIGRAVITY (see docs/premiere/handoff-antigravity.md, task D).
 * Text panel: Transcript / Captions / Graphics tabs.
 */
import { placeWords } from '../../../shared/transcript';
import { captionOpsNow, showWords, syncCaptions } from '../scenes';
import { WordPictures } from './WordPictures';
import '../scenes.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CaptionTrack, Clip, GraphicLayer, Track } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../../shared/seqops';
import type { Word } from '../../api';
import '../panels.css';
import { Icon } from '../icons';
import { fetchPacksSnapshot, PackPrompt } from '../PackPrompt';
import { parseTc, tc, useEd, useSeq } from '../store';
import { Scrub, Swatch } from '../ui';

type TextTab = 'transcript' | 'captions' | 'graphics';

interface CaptionBuildOpts {
	maxChars: number;
	minDur: number;
	gapFrames: number;
	lines: 1 | 2;
}

function wrapLines(words: string[], maxChars: number, lines: 1 | 2): string {
	if (lines === 1) return words.join(' ');
	const total = words.join(' ');
	if (total.length <= maxChars) return total;
	let bestIdx = 1;
	let bestDiff = Infinity;
	for (let i = 1; i < words.length; i++) {
		const a = words.slice(0, i).join(' ');
		const b = words.slice(i).join(' ');
		if (a.length <= maxChars && b.length <= maxChars) {
			const diff = Math.abs(a.length - b.length);
			if (diff < bestDiff) {
				bestDiff = diff;
				bestIdx = i;
			}
		}
	}
	return `${words.slice(0, bestIdx).join(' ')}\n${words.slice(bestIdx).join(' ')}`;
}

/** Group transcript words into timed caption segments obeying char-per-line, min duration, and frame gap rules. */
function buildCaptionSegments(words: Word[], opts: CaptionBuildOpts, fps: number): { start: number; end: number; text: string }[] {
	if (!words.length) return [];
	const maxChars = Math.max(12, Number.isFinite(opts.maxChars) ? opts.maxChars : 42);
	const minDur = Math.max(0.2, Number.isFinite(opts.minDur) ? opts.minDur : 1.2);
	const gapFrames = Math.max(0, Number.isFinite(opts.gapFrames) ? opts.gapFrames : 0);
	const capTotal = maxChars * opts.lines;
	const gapSec = gapFrames / Math.max(1, fps);
	const out: { start: number; end: number; words: string[] }[] = [];
	let cur: { start: number; end: number; words: string[]; len: number } | null = null;

	for (const w of words) {
		const clean = w.text.trim();
		if (!clean) continue;
		const pause = cur ? w.start - cur.end : 0;
		const nextLen = cur ? cur.len + 1 + clean.length : clean.length;
		if (cur && (pause > 0.75 || nextLen > capTotal)) {
			out.push({ start: cur.start, end: cur.end, words: cur.words });
			cur = null;
		}
		if (!cur) cur = { start: w.start, end: w.end, words: [clean], len: clean.length };
		else {
			cur.words.push(clean);
			cur.end = Math.max(cur.end, w.end);
			cur.len = nextLen;
		}
	}
	if (cur) out.push({ start: cur.start, end: cur.end, words: cur.words });

	return out.map((seg, i) => {
		const nextStart = i + 1 < out.length ? out[i + 1].start : Infinity;
		const maxEnd = Number.isFinite(nextStart) ? Math.max(seg.end, nextStart - gapSec) : Infinity;
		const desiredEnd = Math.max(seg.end, seg.start + minDur);
		const end = Math.min(maxEnd, desiredEnd);
		const safeEnd = Math.max(seg.start + 1 / fps, end);
		return { start: seg.start, end: safeEnd, text: wrapLines(seg.words, maxChars, opts.lines) };
	});
}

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

/** Text panel with Transcript (text-based editing), Captions (auto-generate & SRT export), and Graphics text editor. */
export const TextPanel: React.FC = () => {
	const [tab, setTab] = useState<TextTab>('transcript');
	const [openGen, setOpenGen] = useState(false);

	return (
		<div className="txt-panel" tabIndex={0} onPointerDown={() => useEd.setState({ focus: 'text' })}>
			<div className="txt-tabs">
				<button type="button" className={`txt-tab${tab === 'transcript' ? ' on' : ''}`} onClick={() => setTab('transcript')}>Transcript</button>
				<button type="button" className={`txt-tab${tab === 'captions' ? ' on' : ''}`} onClick={() => setTab('captions')}>Captions</button>
				<button type="button" className={`txt-tab${tab === 'graphics' ? ' on' : ''}`} onClick={() => setTab('graphics')}>Graphics</button>
			</div>
			{tab === 'transcript' ? (
				<TranscriptTab onCreateCaptions={() => { setOpenGen(true); setTab('captions'); }} onImportedCaptions={() => setTab('captions')} />
			) : tab === 'captions' ? (
				<CaptionsTab openGen={openGen} setOpenGen={setOpenGen} />
			) : (
				<GraphicsTab />
			)}
		</div>
	);
};

// ------------------------------------------------------------------ 1. Transcript Tab
interface WordEntry { w: Word; idx: number }

/** The transcript as the timeline plays it now: cut a sentence and its words are gone, move a clip and they move. */
const useTimelineWords = (): Word[] => {
	const raw = useEd((s) => s.words), items = useEd((s) => s.project?.items), seq = useSeq();
	return useMemo(() => (seq && items ? placeWords(raw, seq, items) : raw), [raw, seq, items]);
};

const TranscriptTab: React.FC<{ onCreateCaptions: () => void; onImportedCaptions: () => void }> = ({ onCreateCaptions, onImportedCaptions }) => {
	const words = useTimelineWords();
	const time = useEd((s) => s.time);
	const dir = useEd((s) => s.dir);
	const system = useEd((s) => s.system);
	const seq = useSeq();
	const fps = seq?.fps ?? 30;

	const [query, setQuery] = useState('');
	const [selAnchor, setSelAnchor] = useState<number | null>(null);
	const [selFocus, setSelFocus] = useState<number | null>(null);
	const [confirmExtract, setConfirmExtract] = useState(false);
	const [matchCursor, setMatchCursor] = useState(0);
	const [transcribing, setTranscribing] = useState(false);
	const [transcribeErr, setTranscribeErr] = useState('');
	const [speechMissingMsg, setSpeechMissingMsg] = useState<string | null>(null);
	const [speechPackMissing, setSpeechPackMissing] = useState(false);
	const srtInputRef = useRef<HTMLInputElement>(null);
	const dragging = useRef(false);

	useEffect(() => {
		let cancelled = false;
		void fetchPacksSnapshot()
			.then((snap) => {
				if (cancelled) return;
				const sp = snap.packs.find((p) => p.packId === 'speech');
				setSpeechPackMissing(!!sp && !sp.ready);
			})
			.catch(() => undefined);
		return () => { cancelled = true; };
	}, []);

	const handleImportSrtFile = async (file: File | undefined) => {
		if (!file) return;
		const parsed = parseSrt(await file.text());
		if (!parsed.length) {
			setTranscribeErr('No valid .srt or .vtt cue timings found in that file.');
			return;
		}
		const ct = seq?.captionTracks[0];
		const op: SeqOp = ct?.id ? { op: 'set_captions', track: ct.id, segments: parsed } : { op: 'set_captions', segments: parsed };
		await useEd.getState().run([op], `Import ${parsed.length} captions from ${file.name}`);
		setTranscribeErr('');
		setSpeechMissingMsg(null);
		onImportedCaptions();
	};

	const runTranscribe = async () => {
		if (!dir || transcribing) return;
		setTranscribing(true);
		setTranscribeErr('');
		setSpeechMissingMsg(null);
		const modeLabel = system?.asrMode === 'cpu-int8' ? 'CPU (int8)' : 'GPU';
		useEd.setState({ status: `Transcribing sequence on ${modeLabel}…` });
		try {
			const res = await fetch('/api/v2/transcribe', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ dir }),
			}).then((x) => x.json());
			if (res.code === 'PACK_MISSING' && res.packId === 'speech') {
				setSpeechPackMissing(true);
				setSpeechMissingMsg(res.error ?? 'Speech-to-Text AI pack is not installed yet.');
				useEd.setState({ status: 'Transcription needs the Speech-to-Text pack (or import an .srt file).' });
				return;
			}
			if (res.error) throw new Error(res.error);
			useEd.setState({ words: res.words ?? [], status: `Transcribed ${res.count ?? 0} words (${res.device ?? modeLabel})` });
		} catch (e) {
			const rawMsg = e instanceof Error ? e.message : String(e);
			const cleanMsg = /Traceback \(most recent call last\)/i.test(rawMsg)
				? 'Transcription could not complete. See sidecar.log for technical details.'
				: rawMsg;
			setTranscribeErr(cleanMsg);
			useEd.setState({ status: `Transcribe failed: ${cleanMsg}` });
		} finally {
			setTranscribing(false);
		}
	};

	const paragraphs = useMemo<WordEntry[][]>(() => {
		const groups: WordEntry[][] = [];
		let cur: WordEntry[] = [];
		for (let i = 0; i < words.length; i++) {
			const w = words[i];
			if (cur.length && w.start - cur[cur.length - 1].w.end > 1.0) {
				groups.push(cur);
				cur = [];
			}
			cur.push({ w, idx: i });
		}
		if (cur.length) groups.push(cur);
		return groups;
	}, [words]);

	const matches = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return [];
		const out: number[] = [];
		words.forEach((w, i) => { if (w.text.toLowerCase().includes(q)) out.push(i); });
		return out;
	}, [words, query]);

	const matchSet = useMemo(() => new Set(matches), [matches]);
	const selRange = selAnchor !== null && selFocus !== null ? [Math.min(selAnchor, selFocus), Math.max(selAnchor, selFocus)] as const : null;

	const jumpMatch = (dir: 1 | -1) => {
		if (!matches.length) return;
		const next = (matchCursor + dir + matches.length) % matches.length;
		setMatchCursor(next);
		const idx = matches[next];
		useEd.getState().seek(words[idx].start);
		setSelAnchor(idx);
		setSelFocus(idx);
	};

	const doExtract = async () => {
		if (!selRange || !words.length) return;
		const first = words[selRange[0]];
		const last = words[selRange[1]];
		const from = Math.max(0, first.start);
		const to = Math.max(from + 1 / fps, last.end);
		setConfirmExtract(false);
		setSelAnchor(null);
		setSelFocus(null);
		await useEd.getState().run([{ op: 'extract', from, to }], `Text edit extract (${selRange[1] - selRange[0] + 1} words)`);
		useEd.getState().seek(from);
	};

	const onKeyDown = (e: React.KeyboardEvent) => {
		const target = e.target as HTMLElement;
		if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
		if ((e.key === 'Delete' || e.key === 'Backspace') && selRange) {
			e.preventDefault();
			e.stopPropagation();
			setConfirmExtract(true);
		} else if (e.key === 'Escape') {
			setConfirmExtract(false);
			setSelAnchor(null);
			setSelFocus(null);
		}
	};

	return (
		<div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }} onKeyDown={onKeyDown}
			onPointerUp={() => { dragging.current = false; }}>
			<div className="txt-bar">
				<div className="txt-search">
					<Icon name="search" size={13} />
					<input type="text" placeholder="Search transcript…" value={query} onChange={(e) => { setQuery(e.target.value); setMatchCursor(0); }} />
				</div>
				{matches.length > 0 ? (
					<>
						<span className="dim">{matchCursor + 1}/{matches.length}</span>
						<button type="button" className="mbtn" title="Previous Match" onClick={() => jumpMatch(-1)}><Icon name="chevLeft" size={13} /></button>
						<button type="button" className="mbtn" title="Next Match" onClick={() => jumpMatch(1)}><Icon name="chevRight" size={13} /></button>
					</>
				) : null}
				<button type="button" className="btn" disabled={!dir || transcribing} title="Transcribe sequence audio (auto GPU / CPU int8)"
					onClick={() => void runTranscribe()}>{transcribing ? 'Transcribing…' : 'Transcribe'}</button>
				<button type="button" className="btn" disabled={!selRange} title="Ripple extract selected words from unlocked tracks (Delete)"
					onClick={() => setConfirmExtract(true)}>Extract Selection</button>
				<button type="button" className="btn primary" disabled={!words.length} onClick={onCreateCaptions}>Create Captions…</button>
			</div>
			{speechMissingMsg !== null ? (
				<PackPrompt
					packId="speech"
					initialMessage={speechMissingMsg}
					compact
					secondaryLabel="Import SRT Manually"
					onSecondary={() => srtInputRef.current?.click()}
					onInstalled={() => {
						setSpeechPackMissing(false);
						setSpeechMissingMsg(null);
					}}
					onClose={() => setSpeechMissingMsg(null)}
				/>
			) : null}
			{transcribeErr ? <div className="txt-confirm"><span className="txt-confirm-msg" style={{ color: '#f87171' }}>{transcribeErr}</span></div> : null}

			<input
				ref={srtInputRef}
				type="file"
				accept=".srt,.vtt,text/plain"
				style={{ display: 'none' }}
				onChange={(e) => {
					const f = e.target.files?.[0];
					e.target.value = '';
					void handleImportSrtFile(f);
				}}
			/>

			{confirmExtract && selRange ? (
				<div className="txt-confirm">
					<span className="txt-confirm-msg">
						Extract <b>{selRange[1] - selRange[0] + 1}</b> word(s) ({tc(words[selRange[0]].start, fps)} – {tc(words[selRange[1]].end, fps)}) from all unlocked tracks?
					</span>
					<button type="button" className="btn" onClick={() => setConfirmExtract(false)}>Cancel</button>
					<button type="button" className="btn primary" onClick={() => void doExtract()}>Extract</button>
				</div>
			) : null}

			<div className="txt-scroll">
				{words.length === 0 ? (
					<div className="panel-empty">
						<div>No transcript loaded for this project.</div>
						{speechPackMissing ? (
							<div className="dim" style={{ fontSize: 11, marginTop: 4 }}>
								Speech-to-Text AI pack is not installed yet — click Transcribe to install it (~640 MB, CC-BY-4.0) or import an .srt file.
							</div>
						) : null}
						<div style={{ display: 'flex', gap: 6, marginTop: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
							<button type="button" className="btn primary" disabled={!dir || transcribing} onClick={() => void runTranscribe()}>
								{transcribing ? 'Transcribing sequence…' : 'Transcribe Sequence'}
							</button>
							<button type="button" className="btn" onClick={() => srtInputRef.current?.click()}>
								Import SRT Manually
							</button>
						</div>
					</div>
				) : paragraphs.map((para, pi) => (
					<div key={pi} className="txt-para">
						<span className="txt-para-tc" onClick={() => useEd.getState().seek(para[0].w.start)}>{tc(para[0].w.start, fps)}</span>
						{para.map(({ w, idx }) => {
							const isNow = time >= w.start && time < w.end;
							const isSel = !!selRange && idx >= selRange[0] && idx <= selRange[1];
							const isMatch = matchSet.has(idx);
							return (
								<React.Fragment key={idx}>
									<span className={`txt-word${isNow ? ' now' : ''}${isSel ? ' sel' : ''}${isMatch ? ' match' : ''}`}
										onPointerDown={(e) => {
											if (e.shiftKey && selAnchor !== null) {
												setSelFocus(idx);
											} else {
												dragging.current = true;
												setSelAnchor(idx);
												setSelFocus(idx);
												useEd.getState().seek(w.start);
											}
										}}
										onPointerEnter={() => { if (dragging.current) setSelFocus(idx); }}>
										{w.text}
									</span>
									{' '}
								</React.Fragment>
							);
						})}
					</div>
				))}
			</div>
			{/* Below the text: it must not push the words away from under the pointer. */}
			{selRange ? (
				<div className="sc-say" data-testid="say-show">
					<span>Show {selRange[1] === selRange[0] ? 'this word' : `these ${selRange[1] - selRange[0] + 1} words`} as</span>
					{([['sc-statement', 'Big statement'], ['sc-over', 'Words over video'], ['sc-slice', 'Sliced'], ['sc-stat', 'Number'], ['sc-switches', 'List'], ['sc-chapter', 'Chapter']] as const).map(([id, name]) => (
						<button key={id} type="button" className="btn mini" onClick={() => { const said = words.slice(selRange[0], selRange[1] + 1).map((w) => ({ text: w.text, start: w.start, end: w.end })); void showWords(id, said); }}>{name}</button>
					))}
					<WordPictures said={words.slice(selRange[0], selRange[1] + 1).map((w) => ({ text: w.text, start: w.start, end: w.end }))} />
				</div>
			) : null}
		</div>
	);
};

// ------------------------------------------------------------------ 2. Captions Tab
const CaptionsTab: React.FC<{ openGen: boolean; setOpenGen: (v: boolean) => void }> = ({ openGen, setOpenGen }) => {
	const seq = useSeq();
	const words = useTimelineWords();
	const time = useEd((s) => s.time);

	const project = useEd((s) => s.project), astray = useMemo(() => captionOpsNow().length > 0, [project, words]);
	const [maxChars, setMaxChars] = useState(42);
	const [minDur, setMinDur] = useState(1.2);
	const [gapFrames, setGapFrames] = useState(0);
	const [lines, setLines] = useState<1 | 2>(2);
	const [err, setErr] = useState<string | null>(null);
	const [generating, setGenerating] = useState(false);
	const capSrtInputRef = useRef<HTMLInputElement>(null);

	if (!seq) return <div className="panel-empty">Open a sequence to edit captions.</div>;
	const fps = seq.fps;
	const ct: CaptionTrack | undefined = seq.captionTracks[0];
	const segments = ct?.segments ?? [];
	const style = ct?.style;

	const saveSegments = async (next: { start: number; end: number; text: string }[], label: string): Promise<boolean> => {
		setErr(null);
		const clean = next.map((g) => ({ start: Math.max(0, g.start), end: Math.max(g.start + 1 / fps, g.end), text: g.text }));
		const op: SeqOp = ct?.id ? { op: 'set_captions', track: ct.id, segments: clean } : { op: 'set_captions', segments: clean };
		let notes = await useEd.getState().run([op], label);
		if (!notes.length && /locked/i.test(useEd.getState().status)) {
			await new Promise((r) => setTimeout(r, 90));
			notes = await useEd.getState().run([op], label);
		}
		if (!notes.length) {
			setErr(useEd.getState().status || 'Failed to save captions.');
			return false;
		}
		const bad = notes.find((n) => !n.ok);
		if (bad) {
			setErr(bad.message);
			return false;
		}
		return notes.some((n) => n.ok);
	};

	const generateFromTranscript = async () => {
		if (generating) return;
		const srcWords = words;
		if (!srcWords.length) {
			setErr('No transcript words available for this project.');
			return;
		}
		setGenerating(true);
		try {
			const generated = buildCaptionSegments(srcWords, { maxChars, minDur, gapFrames, lines }, fps);
			if (!generated.length) {
				setErr('No transcript words available to generate captions.');
				return;
			}
			const ok = await saveSegments(generated, `Create ${generated.length} captions from transcript`);
			if (ok) setOpenGen(false);
		} finally {
			setGenerating(false);
		}
	};

	const updateSeg = (idx: number, patch: Partial<{ start: number; end: number; text: string }>) => {
		const next = segments.map((s, i) => (i === idx ? { start: patch.start ?? s.start, end: patch.end ?? s.end, text: patch.text ?? s.text } : { start: s.start, end: s.end, text: s.text }));
		void saveSegments(next, 'Edit Caption');
	};

	const addSegmentAtPlayhead = () => {
		const t = Math.max(0, time);
		const next = [...segments.map((s) => ({ start: s.start, end: s.end, text: s.text })), { start: t, end: t + 2, text: 'New caption' }].sort((a, b) => a.start - b.start);
		void saveSegments(next, 'Add Caption Segment');
	};

	const deleteSeg = (idx: number) => {
		const next = segments.filter((_, i) => i !== idx).map((s) => ({ start: s.start, end: s.end, text: s.text }));
		void saveSegments(next, 'Delete Caption Segment');
	};

	const updateStyle = (patch: Record<string, unknown>, done = true) => {
		const op: SeqOp = { op: 'set_captions', track: ct?.id, style: patch as never };
		if (done) {
			useEd.getState().preview(null);
			void useEd.getState().run([op], 'Caption Style');
		} else {
			useEd.getState().preview([op]);
		}
	};

	const exportSrt = () => {
		if (!segments.length) return;
		const body = segments.map((g, i) => `${i + 1}\n${fmtSrt(g.start)} --> ${fmtSrt(g.end)}\n${g.text}\n`).join('\n');
		const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${seq.name.replace(/[^\w.-]+/g, '_') || 'captions'}.srt`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const importSrt = async (file: File | undefined) => {
		if (!file) return;
		const parsed = parseSrt(await file.text());
		if (!parsed.length) {
			setErr('Could not find valid timestamps in that .srt / .vtt file.');
			return;
		}
		await saveSegments(parsed, `Import ${parsed.length} captions from ${file.name}`);
	};

	const fontSize = style?.size ?? Math.round(seq.height * 0.05);
	const textColor = style?.color ?? '#ffffff';
	const bgColor = style?.background?.color ?? '#000000';
	const pos = style?.position ?? 'bottom';
	const align = style?.align ?? 'center';

	return (
		<div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
			<div className="txt-bar">
				<button type="button" className={`btn${openGen ? ' primary' : ''}`} onClick={() => setOpenGen(!openGen)}>Create captions from transcript</button>
				<button type="button" className="mbtn" title="Add Caption Segment at Playhead" onClick={addSegmentAtPlayhead}><Icon name="plus" size={14} /></button>
				<label className="dlg-check" title="Show/Hide Caption Track" style={{ fontSize: 11 }}>
					<input type="checkbox" checked={ct ? ct.enabled : true} onChange={(e) => void useEd.getState().run([{ op: 'set_captions', track: ct?.id, enabled: e.target.checked }], 'Toggle Captions')} />
					Visible
				</label>
				<span className="grow" />
				<input
					ref={capSrtInputRef}
					type="file"
					accept=".srt,.vtt,text/plain"
					style={{ display: 'none' }}
					onChange={(e) => {
						const f = e.target.files?.[0];
						e.target.value = '';
						void importSrt(f);
					}}
				/>
				<button type="button" className="btn" onClick={() => capSrtInputRef.current?.click()}>Import SRT</button>
				<button type="button" className="btn" disabled={!segments.length} onClick={exportSrt}>Export SRT</button>
			</div>
			{astray ? <div className="sc-stale">The captions no longer match the voice. <button type="button" className="btn mini" data-testid="captions-sync" onClick={() => void syncCaptions()}>Sync</button></div> : null}

			{openGen ? (
				<div className="txt-gen">
					<div className="txt-gen-grid">
						<div className="txt-gen-item">
							<span>Max chars / line</span>
							<input type="number" min={12} max={84} value={maxChars} onChange={(e) => setMaxChars(Number(e.target.value))} />
						</div>
						<div className="txt-gen-item">
							<span>Min duration (s)</span>
							<input type="number" min={0.3} max={10} step={0.1} value={minDur} onChange={(e) => setMinDur(Number(e.target.value))} />
						</div>
						<div className="txt-gen-item">
							<span>Gap (frames)</span>
							<input type="number" min={0} max={60} value={gapFrames} onChange={(e) => setGapFrames(Number(e.target.value))} />
						</div>
						<div className="txt-gen-item">
							<span>Lines</span>
							<select value={lines} onChange={(e) => setLines(Number(e.target.value) === 1 ? 1 : 2)}>
								<option value={1}>Single</option>
								<option value={2}>Double</option>
							</select>
						</div>
					</div>
					<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
						<button type="button" className="btn" disabled={generating} onClick={() => setOpenGen(false)}>Cancel</button>
						<button type="button" className="btn primary" disabled={!words.length || generating} onClick={() => void generateFromTranscript()}>{generating ? 'Generating…' : `Generate (${words.length} words)`}</button>
					</div>
				</div>
			) : null}

			{err ? <div className="txt-confirm"><span className="txt-confirm-msg">{err}</span></div> : null}

			<div className="txt-scroll" style={{ padding: 0 }}>
				{segments.length === 0 ? (
					<div className="panel-empty">No captions yet. Click &ldquo;Create captions from transcript&rdquo; or + to add one.</div>
				) : segments.map((seg, i) => (
					<CaptionSegmentRow key={seg.id} idx={i} start={seg.start} end={seg.end} text={seg.text} fps={fps}
						active={time >= seg.start && time < seg.end}
						onSeek={() => useEd.getState().seek(seg.start)}
						onChange={(patch) => updateSeg(i, patch)}
						onDelete={() => deleteSeg(i)} />
				))}
			</div>

			<div className="txt-style">
				<div className="txt-style-row">
					<span className="dim">Size</span>
					<Scrub value={fontSize} min={16} max={240} step={1} digits={0} unit=" px" onChange={(v, done) => updateStyle({ size: v }, done)} />
					<span className="dim">Text</span>
					<Swatch value={textColor} onChange={(c) => updateStyle({ color: c })} />
					<span className="dim">Bg</span>
					<Swatch value={bgColor.startsWith('#') ? bgColor : '#000000'} onChange={(c) => updateStyle({ background: { color: c, padding: style?.background?.padding ?? Math.round(seq.height * 0.008), radius: style?.background?.radius ?? 6 } })} />
					<select value={pos} onChange={(e) => updateStyle({ position: e.target.value })}>
						<option value="bottom">Bottom</option>
						<option value="middle">Middle</option>
						<option value="top">Top</option>
					</select>
					<select value={align} onChange={(e) => updateStyle({ align: e.target.value })}>
						<option value="left">Left</option>
						<option value="center">Center</option>
						<option value="right">Right</option>
					</select>
				</div>
			</div>
		</div>
	);
};

const CaptionSegmentRow: React.FC<{
	idx: number; start: number; end: number; text: string; fps: number; active: boolean;
	onSeek: () => void; onChange: (p: Partial<{ start: number; end: number; text: string }>) => void; onDelete: () => void;
}> = ({ idx, start, end, text, fps, active, onSeek, onChange, onDelete }) => {
	const [inStr, setInStr] = useState(() => tc(start, fps));
	const [outStr, setOutStr] = useState(() => tc(end, fps));
	const [draft, setDraft] = useState(text);

	// Sync when external edits (undo/AI/regenerate) change the segment
	React.useEffect(() => { setInStr(tc(start, fps)); }, [start, fps]);
	React.useEffect(() => { setOutStr(tc(end, fps)); }, [end, fps]);
	React.useEffect(() => { setDraft(text); }, [text]);

	return (
		<div className={`txt-seg${active ? ' now' : ''}`}>
			<div className="txt-seg-top">
				<span className="dim" style={{ cursor: 'pointer', minWidth: 20 }} onClick={onSeek} title="Seek to caption">#{idx + 1}</span>
				<input className="txt-seg-tc" value={inStr} onChange={(e) => setInStr(e.target.value)}
					onBlur={() => { const t = parseTc(inStr, fps); if (t !== null && Math.abs(t - start) > 1e-3) onChange({ start: t }); else setInStr(tc(start, fps)); }} />
				<span className="dim">→</span>
				<input className="txt-seg-tc" value={outStr} onChange={(e) => setOutStr(e.target.value)}
					onBlur={() => { const t = parseTc(outStr, fps); if (t !== null && Math.abs(t - end) > 1e-3) onChange({ end: t }); else setOutStr(tc(end, fps)); }} />
				<span className="grow" />
				<button type="button" className="mbtn" title="Delete Caption" onClick={onDelete}><Icon name="close" size={12} /></button>
			</div>
			<textarea value={draft} onChange={(e) => setDraft(e.target.value)}
				onBlur={() => { if (draft !== text) onChange({ text: draft }); }} />
		</div>
	);
};

// ------------------------------------------------------------------ 3. Graphics Tab
interface GraphicTextItem {
	track: Track;
	clip: Clip;
	layer: Extract<GraphicLayer, { type: 'text' }>;
}

const GraphicsTab: React.FC = () => {
	const seq = useSeq();
	const selection = useEd((s) => s.selection);
	const [findText, setFindText] = useState('');
	const [replaceText, setReplaceText] = useState('');
	const [matchCase, setMatchCase] = useState(false);

	const items = useMemo<GraphicTextItem[]>(() => {
		if (!seq) return [];
		const out: GraphicTextItem[] = [];
		for (const tr of seq.videoTracks) {
			for (const c of tr.clips) {
				if (!c.graphic) continue;
				for (const l of c.graphic.layers) {
					if (l.type === 'text') out.push({ track: tr, clip: c, layer: l });
				}
			}
		}
		return out.sort((a, b) => a.clip.start - b.clip.start);
	}, [seq]);

	if (!seq) return <div className="panel-empty">Open a sequence to inspect graphic text layers.</div>;
	const fps = seq.fps;

	const updateLayerText = (clip: Clip, layerId: string, text: string) => {
		if (!clip.graphic) return;
		const layers = clip.graphic.layers.map((l) => (l.id === layerId && l.type === 'text' ? { ...l, text } : l));
		void useEd.getState().run([{ op: 'set_clip', id: clip.id, graphic: { layers }, alone: true }], 'Edit Graphic Text');
	};

	const replaceAll = () => {
		const q = findText;
		if (!q) return;
		const re = new RegExp(escapeRegExp(q), matchCase ? 'g' : 'gi');
		const touchedClips = new Map<string, GraphicLayer[]>();
		for (const item of items) {
			const base = touchedClips.get(item.clip.id) ?? item.clip.graphic!.layers;
			let changed = false;
			const updated = base.map((l) => {
				if (l.id !== item.layer.id || l.type !== 'text') return l;
				const next = l.text.replace(re, replaceText);
				if (next !== l.text) changed = true;
				return next !== l.text ? { ...l, text: next } : l;
			});
			if (changed) touchedClips.set(item.clip.id, updated);
		}
		if (!touchedClips.size) return;
		const ops: SeqOp[] = [...touchedClips.entries()].map(([id, layers]) => ({ op: 'set_clip', id, graphic: { layers }, alone: true }));
		void useEd.getState().run(ops, `Replace "${findText}" → "${replaceText}"`);
	};

	return (
		<div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
			<div className="txt-bar">
				<input type="text" style={{ flex: 1, minWidth: 80 }} placeholder="Find…" value={findText} onChange={(e) => setFindText(e.target.value)} />
				<input type="text" style={{ flex: 1, minWidth: 80 }} placeholder="Replace…" value={replaceText} onChange={(e) => setReplaceText(e.target.value)} />
				<label className="dlg-check" style={{ fontSize: 11 }} title="Match Case">
					<input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
					Aa
				</label>
				<button type="button" className="btn primary" disabled={!findText} onClick={replaceAll}>Replace All</button>
			</div>
			<div className="txt-scroll" style={{ padding: 0 }}>
				{items.length === 0 ? (
					<div className="panel-empty">No graphic text layers in this sequence. Use the Type tool (T) or Graphics &gt; Text (Ctrl+T).</div>
				) : items.map((it) => (
					<GraphicTextRow key={`${it.clip.id}-${it.layer.id}`} item={it} fps={fps} selected={selection.includes(it.clip.id)}
						onSelect={() => { useEd.getState().select([it.clip.id]); useEd.getState().seek(it.clip.start); }}
						onCommit={(txt) => updateLayerText(it.clip, it.layer.id, txt)} />
				))}
			</div>
		</div>
	);
};

const GraphicTextRow: React.FC<{ item: GraphicTextItem; fps: number; selected: boolean; onSelect: () => void; onCommit: (txt: string) => void }> = ({ item, fps, selected, onSelect, onCommit }) => {
	const [draft, setDraft] = useState(item.layer.text);
	React.useEffect(() => { setDraft(item.layer.text); }, [item.layer.text]);
	return (
		<div className={`txt-gfx-row${selected ? ' sel' : ''}`}>
			<div className="txt-gfx-meta" onClick={onSelect}>
				<span className="info-tbadge">{item.track.name}</span>
				<span className="info-tc" style={{ fontSize: 10.5 }}>{tc(item.clip.start, fps)}</span>
				<span className="grow" style={{ color: '#ececec' }}>{item.clip.name || item.layer.name}</span>
			</div>
			<textarea value={draft} onChange={(e) => setDraft(e.target.value)}
				onBlur={() => { if (draft !== item.layer.text) onCommit(draft); }}
				onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); if (draft !== item.layer.text) onCommit(draft); } }} />
		</div>
	);
};
