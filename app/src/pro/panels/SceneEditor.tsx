/**
 * Controls of a film scene. They change what the scene was written as (words, lists, places, "when I say …"); the rest is
 * worked out again after every change. One description per scene type (FORMS), one renderer for all of them.
 */
import React, { useMemo, useState } from 'react';
import { CLIP_COLORS, GROUNDS, INK, PAPER, type ClipColor, type GroundName } from '@cls/engine/src/film/kit';
import { TILE_KINDS, TileArt, type TileKind } from '@cls/engine/src/film/tiles';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { typeSize } from '../../../shared/film-director';
import { makeScene, refreshOps, rewriteOps, sourceOf, wordsDuring, type AnyScene, type SaidWord, type SceneSource } from '../../../shared/scenes';
import { applySeqOps } from '../../../shared/seqops';
import { placeWords } from '../../../shared/transcript';
import { drawPlace } from '../scenes';
import { useEd } from '../store';
import { Scrub } from '../ui';
import '../scenes.css';

type Values = Record<string, unknown>;
interface Field { k: string; label: string; kind: 'text' | 'area' | 'num' | 'check' | 'pick' | 'when' | 'place' | 'media' | 'icons'; min?: number; max?: number; step?: number; options?: [string, string][]; hint?: string; auto?: boolean; only?: (v: Values) => boolean }
interface List { k: string; label: string; add: string; max: number; item: Field[]; draw?: boolean; fresh: (at: number, place: string | undefined, media: string | undefined, n: number) => Values; also?: { add: string; fresh: (at: number) => Values }; fixed?: boolean }
interface Form { name: string; fields: Field[]; lists?: List[]; plain?: boolean }

const WHEN: Field = { k: 'on', label: 'When', kind: 'when' };
const MARKS = 'Put *stars* around the words that matter';
const FORMS: Partial<Record<AnyScene['type'], Form>> = {
	statement: { name: 'Statement', fields: [
		{ k: 'text', label: 'Words', kind: 'area', hint: MARKS }, { k: 'size', label: 'Size', kind: 'num', min: 60, max: 420, step: 2 },
		{ k: 'align', label: 'Align', kind: 'pick', options: [['left', 'Left'], ['center', 'Centre']] }, { k: 'place', label: 'Height', kind: 'pick', options: [['middle', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom']] },
		{ k: 'over', label: 'Over the video', kind: 'check' }, { k: 'dim', label: 'Darken video', kind: 'num', min: 0, max: 0.9, step: 0.01, only: (v) => !!v.over },
		{ k: 'effect', label: 'Ending', kind: 'pick', options: [['', 'Plain cut'], ['slice', 'Razor slice'], ['through', 'Fly through an “o”'], ['grow', 'Grows']] }, { k: 'effectOn', label: 'Ending starts', kind: 'when', only: (v) => !!v.effect },
		{ k: 'tiles', label: 'Drawings', kind: 'icons' },
	] },
	window: { name: 'Framed screen', fields: [
		{ k: 'text', label: 'Headline', kind: 'text', hint: MARKS }, { k: 'layout', label: 'Window', kind: 'pick', options: [['wide', 'Whole frame'], ['left', 'On the left'], ['right', 'On the right']] },
		{ k: 'enter', label: 'Arrives', kind: 'pick', options: [['rise', 'Slides up'], ['cut', 'At once']] }, { k: 'pointer', label: 'Pointer name', kind: 'text', hint: 'The name tag on the pointer, e.g. AI' },
	], lists: [
		{ k: 'look', label: 'Camera', add: '+ Go to a place', max: 6, draw: true, fresh: (on, at) => ({ on, at, fill: 0.72 }), also: { add: '+ Pull back', fresh: (on) => ({ on, at: 'all' }) }, item: [WHEN, { k: 'at', label: 'Place', kind: 'place' }, { k: 'fill', label: 'Close', kind: 'num', min: 0.2, max: 1, step: 0.01, only: (v) => v.at !== 'all' }] },
		{ k: 'mark', label: 'Outlines', add: '+ Outline a place', max: 5, draw: true, fresh: (on, at) => ({ on, at, label: 'This' }), item: [WHEN, { k: 'at', label: 'Place', kind: 'place' }, { k: 'label', label: 'Tag', kind: 'text' }, { k: 'dim', label: 'Dim the rest', kind: 'check' }] },
		{ k: 'click', label: 'Pointer clicks', add: '+ Click a place', max: 4, draw: true, fresh: (on, at) => ({ on, at }), item: [WHEN, { k: 'at', label: 'Place', kind: 'place' }] },
	] },
	quiz: { name: 'Find it', fields: [{ k: 'question', label: 'Question', kind: 'text', hint: MARKS }, { k: 'seconds', label: 'Seconds', kind: 'num', min: 0, max: 9, step: 1 }, { k: 'clockOn', label: 'Clock starts', kind: 'when', auto: true }], lists: [
		{ k: 'answers', label: 'Answers', add: '+ Another answer', max: 4, draw: true, fresh: (on, at) => ({ at, label: 'There', on }), item: [WHEN, { k: 'at', label: 'Place', kind: 'place' }, { k: 'label', label: 'Tag', kind: 'text' }] },
	] },
	switches: { name: 'Switch list', fields: [{ k: 'text', label: 'Headline', kind: 'text', hint: MARKS }], lists: [
		{ k: 'items', label: 'Switches', add: '+ Switch', max: 5, fresh: (on, _a, _m, n) => ({ label: `Item ${n + 1}`, on, to: 'on' }), item: [{ k: 'label', label: 'Name', kind: 'text' }, WHEN, { k: 'to', label: 'Goes', kind: 'pick', options: [['on', 'on'], ['off', 'off']] }] },
	] },
	rapid: { name: 'Fast list', fields: [{ k: 'keysOn', label: 'Keys appear', kind: 'when', auto: true }], lists: [
		{ k: 'items', label: 'Items', add: '+ Item', max: 7, fresh: (on, _a, media, n) => ({ label: `Item ${n + 1}`, on, media, from: 0 }), item: [{ k: 'label', label: 'Name', kind: 'text' }, WHEN, { k: 'media', label: 'Picture', kind: 'media' }, { k: 'from', label: 'From (s)', kind: 'num', min: 0, max: 36000, step: 0.1 }, { k: 'key', label: 'Key', kind: 'text' }] },
	] },
	ask: { name: 'Prompt + results', fields: [{ k: 'prompt', label: 'Typed', kind: 'area' }, { k: 'typeOn', label: 'Typing starts', kind: 'when', auto: true }], lists: [
		{ k: 'edits', label: 'Results', add: '+ Result', max: 4, fresh: (_on, _a, _m, n) => ({ label: `Result ${n + 1}` }), item: [{ k: 'label', label: 'Text', kind: 'text' }, { k: 'detail', label: 'Right side', kind: 'text' }, { ...WHEN, auto: true }] },
	] },
	terminal: { name: 'Typed commands', plain: true, fields: [{ k: 'title', label: 'Window title', kind: 'text' }], lists: [
		{ k: 'lines', label: 'Commands', add: '+ Command', max: 7, fresh: (on) => ({ cmd: 'command', on }), item: [{ k: 'cmd', label: 'Command', kind: 'text' }, { k: 'result', label: 'Answer', kind: 'text' }, WHEN] },
	] },
	stat: { name: 'Big number', fields: [{ k: 'value', label: 'Number', kind: 'text' }, { k: 'unit', label: 'What it counts', kind: 'text' }, { k: 'sub', label: 'Small line', kind: 'text' }, { k: 'art', label: 'Beside it', kind: 'pick', options: [['none', 'Nothing'], ['laptop', 'A laptop']] }] },
	meter: { name: 'Levels', fields: [{ k: 'value', label: 'Number', kind: 'text' }, { k: 'unit', label: 'Unit', kind: 'text' }, { k: 'label', label: 'Line name', kind: 'text' }, { k: 'on', label: 'They settle', kind: 'when' }] },
	vote: { name: 'A, B or C?', fields: [{ k: 'ask', label: 'Question', kind: 'text', hint: MARKS }, { k: 'sample', label: 'Sample line', kind: 'text' }], lists: [{ k: 'options', label: 'Options', add: '', max: 3, fixed: true, fresh: () => ({}), item: [{ k: 'letter', label: 'Letter', kind: 'text' }, { k: 'name', label: 'Name', kind: 'text' }, { k: 'style', label: 'Style', kind: 'pick', options: [['pop', 'Pop words'], ['line', 'Subtitle line'], ['karaoke', 'Karaoke']] }, WHEN] }] },
	chapter: { name: 'Chapter', fields: [{ k: 'title', label: 'Title', kind: 'text' }] },
	chapters: { name: 'Roadmap', plain: true, fields: [], lists: [{ k: 'visit', label: 'Goes to', add: '+ Visit a chapter', max: 5, fresh: (on, _a, _m, n) => ({ on, chapter: n + 1 }), item: [WHEN, { k: 'chapter', label: 'Chapter', kind: 'num', min: 1, max: 9, step: 1 }] }] },
	end: { name: 'End card', plain: true, fields: [{ k: 'name', label: 'Name', kind: 'text' }, { k: 'mark', label: 'Logo letters', kind: 'text' }, { k: 'line', label: 'Small line', kind: 'text' }, { k: 'question', label: 'Question', kind: 'text', hint: MARKS }] },
	progress: { name: 'Progress strip', plain: true, fields: [] },
};

const clean = (s: string) => s.replace(/^[^\w]+|[^\w%°]+$/g, '');
/** The name of the i-th word as scenes store it: the word, and "#2" when it is the second time it is said. */
const phraseFor = (words: SaidWord[], i: number) => { const w = clean(words[i].text), n = words.slice(0, i + 1).filter((x) => clean(x.text).toLowerCase() === w.toLowerCase()).length; return n > 1 ? `${w}#${n}` : w; };

const When: React.FC<{ value: unknown; words: SaidWord[]; clip: Clip; auto?: boolean; onChange: (v: string | number | undefined, done: boolean) => void }> = ({ value, words, clip, auto, onChange }) => {
	const names = words.map((_, i) => phraseFor(words, i)), known = typeof value === 'string' && names.includes(value);
	const pick = (v: string) => onChange(v === 'auto' ? undefined : v === 'now' ? +Math.max(0, Math.min(clip.duration - 0.05, useEd.getState().time - clip.start)).toFixed(2) : v.startsWith('w:') ? v.slice(2) : value as number, true);
	return (
		<span className="sc-when">
			<select value={value === undefined ? 'auto' : typeof value === 'number' ? 'num' : known ? `w:${value}` : 'other'} onChange={(e) => pick(e.target.value)} title="When it happens: on a word you say, or at a time">
				{auto || value === undefined ? <option value="auto">by itself</option> : null}
				<option value="now">at the playhead</option>
				{typeof value === 'number' ? <option value="num">at a time</option> : null}
				{typeof value === 'string' && !known ? <option value="other">{`when I say “${value.replace(/#\d$/, '')}”`}</option> : null}
				{words.map((w, i) => <option key={i} value={`w:${names[i]}`}>{`when I say “${clean(w.text)}” (${w.start.toFixed(1)} s)`}</option>)}
			</select>
			{typeof value === 'number' ? <Scrub value={value} min={0} max={clip.duration} step={0.05} digits={2} unit=" s" onChange={(n, done) => onChange(+n.toFixed(2), done)} /> : null}
		</span>
	);
};

const Text: React.FC<{ value: string; area?: boolean; onCommit: (v: string) => void }> = ({ value, area, onCommit }) => {
	const [v, setV] = useState(value);
	React.useEffect(() => setV(value), [value]);
	const commit = () => { if (v !== value) onCommit(v); };
	return area
		? <textarea className="cmp-text sc-area" rows={Math.min(5, Math.max(2, v.split('\n').length))} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commit(); e.stopPropagation(); }} />
		: <input className="cmp-text" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} />;
};

const placeName = (v: unknown) => (v === 'all' ? 'Whole picture' : typeof v === 'string' && v.startsWith('box:') ? 'Your box' : String(v ?? ''));

/** One setting, whatever its kind. */
const Control: React.FC<{ f: Field; v: Values; words: SaidWord[]; clip: Clip; project: Project; onChange: (v: unknown, done: boolean) => void }> = ({ f, v, words, clip, project, onChange }) => {
	const x = v[f.k];
	switch (f.kind) {
		case 'text': case 'area': return <Text area={f.kind === 'area'} value={String(x ?? '')} onCommit={(t) => onChange(t || (f.k === 'text' || f.k === 'sub' || f.k === 'result' || f.k === 'detail' || f.k === 'key' || f.k === 'pointer' || f.k === 'label' ? undefined : t), true)} />;
		case 'num': return <Scrub value={Number(x ?? f.min ?? 0)} min={f.min} max={f.max} step={f.step ?? 1} digits={(f.step ?? 1) < 1 ? 2 : 0} onChange={(n, done) => onChange(n, done)} />;
		case 'check': return <input type="checkbox" checked={!!x} onChange={(e) => onChange(e.target.checked || undefined, true)} />;
		case 'pick': return <select value={String(x ?? f.options![0][0])} onChange={(e) => onChange(e.target.value || undefined, true)}>{f.options!.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>;
		case 'when': return <When value={x} words={words} clip={clip} auto={f.auto} onChange={onChange} />;
		case 'place': return <span className="sc-place"><span className="dim">{placeName(x)}</span><button type="button" className="btn mini" title="Draw the place on the Program Monitor" onClick={() => drawPlace(clip, (p) => onChange(p, true))}>Draw</button></span>;
		case 'media': return <select value={String(x ?? '')} onChange={(e) => onChange(e.target.value, true)}>{project.items.filter((i) => i.path && (i.kind === 'video' || i.kind === 'image')).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>;
		case 'icons': {
			const on = (x as string[] | undefined) ?? [];
			return <span className="sc-icons">{TILE_KINDS.map((k) => <button key={k} type="button" className={on.includes(k) ? 'on' : ''} title={k} onClick={() => { const next = on.includes(k) ? on.filter((y) => y !== k) : [...on, k].slice(-6); onChange(next.length ? next : undefined, true); }}><svg viewBox="0 0 200 200" width={22} height={22}><TileArt kind={k as TileKind} t={2} color="#FFB224" /></svg></button>)}</span>;
		}
	}
};

export const SceneEditor: React.FC<{ clip: Clip }> = ({ clip }) => {
	const project = useEd((s) => s.project)!, transcript = useEd((s) => s.words), [open, setOpen] = useState(true);
	const seq = (project.sequences.find((s) => s.id === project.activeSequence) ?? project.sequences[0]) as Sequence;
	const words = useMemo(() => placeWords(transcript, seq, project.items) as SaidWord[], [transcript, seq, project.items]);
	const source = sourceOf(clip)!, scene = source.scene as unknown as Values & { type: AnyScene['type'] }, form = FORMS[scene.type], said = useMemo(() => wordsDuring(words, clip.start, clip.duration), [words, clip.start, clip.duration]);
	const media = useMemo(() => project.items.find((i) => i.kind === 'video' || i.kind === 'image')?.id, [project.items]);
	const stale = useMemo(() => { try { const made = makeScene(project, seq, clip, source, words).props, now = clip.component!.props as Values; return Object.keys(made).some((k) => k !== 'source' && JSON.stringify(made[k]) !== JSON.stringify(now[k])); } catch { return false; } }, [project, seq, clip, source, words]);

	const apply = (next: SceneSource, done = true) => {
		const st = useEd.getState(), ops = rewriteOps(project, seq, clip, next, words);
		if (!done) { st.preview(ops); return; }
		// Chapters, the roadmap and the strip depend on each other: they follow in the same step.
		const after = applySeqOps(project, ops, 'user').project, links = refreshOps(after, after.sequences.find((s) => s.id === seq.id)!, words);
		st.preview(null);
		void st.run([...ops, ...links], `${form?.name ?? 'Scene'} changed`);
	};
	const set = (patch: Values, done = true) => {
		const next = { ...scene, ...patch } as Values;
		for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
		// Type keeps fitting itself until somebody sets a size by hand.
		if (scene.type === 'statement' && ('text' in patch || 'tiles' in patch) && Number(scene.size ?? 0) === typeSize(String(scene.text), ((scene.tiles as unknown[]) ?? []).length)) { next.size = typeSize(String(next.text), ((next.tiles as unknown[]) ?? []).length); next.lines = Math.min(4, Math.max(1, String(next.text).split('\n').length, next.tiles ? 3 : 1)); }
		apply({ ...source, scene: next as unknown as AnyScene }, done);
	};
	const paint = (ground: GroundName) => apply({ ...source, ground, accent: ground in CLIP_COLORS ? (ground as ClipColor) : source.accent });
	const row = (f: Field, v: Values, onChange: (x: unknown, done: boolean) => void, key: string) => (f.only && !f.only(v) ? null : (
		<div key={key} className={`ec-row ec-param cmp-row${f.kind === 'area' || f.kind === 'icons' ? ' sc-tall' : ''}`} title={f.hint}><span className="ec-label">{f.label}</span><span className="ec-value"><Control f={f} v={v} words={said} clip={clip} project={project} onChange={onChange} /></span></div>
	));
	const now = () => +Math.max(0, Math.min(clip.duration - 0.05, useEd.getState().time - clip.start)).toFixed(2);
	const swatch = (c: string, on: boolean, title: string, click: () => void) => <button key={title} type="button" className={`sc-sw${on ? ' on' : ''}`} style={{ background: c }} title={title} onClick={click} />;
	return (
		<div className="ec-effect cmp-editor sc-editor" data-testid="scene-editor">
			<div className="ec-row ec-head"><span className="ec-fx on">fx</span><span className="fx-twisty" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</span><span className="ec-name" onClick={() => setOpen(!open)}>{form?.name ?? clip.name}</span><span className="grow" /></div>
			{open ? (
				<>
					{stale ? <div className="sc-stale">The words or chapters around this scene changed. <button type="button" className="btn mini" data-testid="scene-sync" onClick={() => apply(source)}>Sync</button></div> : null}
					{form?.plain ? null : <div className="ec-row ec-param cmp-row"><span className="ec-label">{scene.type === 'statement' && scene.over ? 'Accent' : 'Colour'}</span><span className="ec-value sc-sws">{GROUNDS.map((g) => swatch(g === 'ink' ? INK : g === 'paper' ? PAPER : CLIP_COLORS[g], source.ground === g, g, () => paint(g)))}</span></div>}
					{form?.plain || source.ground === 'ink' || source.ground === 'paper' ? <div className="ec-row ec-param cmp-row"><span className="ec-label">Accent</span><span className="ec-value sc-sws">{(Object.keys(CLIP_COLORS) as ClipColor[]).map((c) => swatch(CLIP_COLORS[c], source.accent === c, c, () => apply({ ...source, accent: c })))}</span></div> : null}
					{form ? form.fields.map((f) => row(f, scene, (x, done) => set({ [f.k]: x }, done), f.k)) : <div className="ec-row cmp-hint">This scene has no controls here yet. Its words, times and colours come from the film plan.</div>}
					{form?.lists?.map((l) => {
						const items = (scene[l.k] as Values[] | undefined) ?? [], put = (next: Values[], done = true) => set({ [l.k]: next.length ? next : undefined }, done);
						return (
							<div key={l.k} className="sc-list">
								<div className="sc-list-head">{l.label}</div>
								{items.map((it, i) => (
									<div key={i} className="sc-item">
										<div className="sc-item-fields">{l.item.map((f) => row(f, it, (x, done) => { const next = { ...it, [f.k]: x }; if (x === undefined) delete next[f.k]; put(items.map((y, k) => (k === i ? next : y)), done); }, `${l.k}${i}${f.k}`))}</div>
										{l.fixed ? null : <button type="button" className="mbtn" title="Remove" onClick={() => put(items.filter((_, k) => k !== i))}>×</button>}
									</div>
								))}
								{l.fixed || items.length >= l.max ? null : <div className="sc-adds">
									<button type="button" className="btn mini" onClick={() => { const at = now(); if (l.draw) drawPlace(clip, (p) => put([...items, l.fresh(at, p, media, items.length)])); else put([...items, l.fresh(at, undefined, media, items.length)]); }}>{l.add}</button>
									{l.also ? <button type="button" className="btn mini" onClick={() => put([...items, l.also!.fresh(now())])}>{l.also.add}</button> : null}
								</div>}
							</div>
						);
					})}
				</>
			) : null}
		</div>
	);
};
