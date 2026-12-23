/**
 * Style: how the whole video looks, moves and sounds. Three ways to the same thing: say what it is for (the style director
 * answers with a style or one question), browse the catalogue, or adjust the style there is. Every change is one undo step.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getLook } from '@cls/engine/src/look/index';
import { aboutStyle, composeStyle, projectStyleProfile, STYLE_CATALOGUE, styleKnobs, stylesByFamily, type StyleInputs, type StyleProfile, type StyleTrait } from '../../../shared/style';
import { describesVideo, readTalk, withTrait, type StyleQuestion } from '../../../shared/style-match';
import { previewOf } from '../previews';
import { savePref, useEd, useSaved, useSavedSeq } from '../store';
import { Icon } from '../icons';
import { Scrub, Strip } from '../ui';
import { post } from '../useJob';

// ------------------------------------------------------------------ server
interface Offer { inputs: StyleInputs; name: string; about: string; why: string }
interface Suggestion extends Offer { alternatives: Offer[]; said: string[]; ask?: StyleQuestion; by: string; brief?: unknown; /** from a reference video */ measured?: { label: string; value: string }[] }
interface Refined extends Offer { said: string[]; swapped: boolean }

/** Makes a style the project's own: the look, and the graphics the AI placed that nobody touched since. */
async function apply(inputs: StyleInputs, reasons?: string[], brief?: unknown): Promise<boolean> {
	const { dir } = useEd.getState();
	if (!dir) return false;
	try {
		const r = await post<{ style: string; redrawn: number }>('/api/v2/style/apply', { dir, inputs, reasons: reasons?.map((x) => x.slice(0, 240)).filter(Boolean), brief });
		useEd.setState({ status: `Style: ${r.style}${r.redrawn ? `, ${r.redrawn} graphics drawn again` : ''}. Ctrl+Z takes it back` });
		return true;
	} catch (e) { useEd.setState({ status: `The style could not be set: ${e instanceof Error ? e.message : String(e)}` }); return false; }
}
const inputsOf = (p: ReturnType<typeof useSaved>): StyleInputs | null => (p ? p.style?.inputs ?? { preset: projectStyleProfile(p).id, traits: [], knobs: [] } : null);
const colourOf = (p: StyleProfile) => { const l = typeof p.look === 'string' ? getLook(p.look) : p.look; return l.film?.colors[0] ?? l.accent; };

/** The moving picture of a style. It plays under the pointer, or always when `play` is set. */
const Film: React.FC<{ id: string; play?: boolean }> = ({ id, play }) => {
	const [on, setOn] = useState(false), shot = previewOf(`style-${id}`);
	return shot ? <img className="st-film" src={play || on ? shot.moving : shot.still} alt="" loading="lazy" draggable={false} onMouseEnter={() => setOn(true)} onMouseLeave={() => setOn(false)} /> : <span className="st-film" />;
};

// ------------------------------------------------------------------ say it
type Line = { id: number } & (
	| { who: 'you'; text: string }
	| { who: 'offer'; offer: Suggestion; used?: string }
	| { who: 'ask'; ask: StyleQuestion; traits: string[]; said: string[]; answer?: string }
	| { who: 'done'; text: string });
let count = 1;
const talks = new Map<string, Line[]>();
interface ProbeJob { state: 'running' | 'done' | 'failed' | 'cancelled'; step: string; progress?: number; message?: string; report?: Suggestion }
const EXAMPLES = ['A tutorial for beginners, calm, no memes', 'A fast short for TikTok with big captions', 'Like a documentary about my project'];
const FOLLOW_UPS = ['More energy', 'Calmer', 'Fewer zooms', 'No music'];

const Talk: React.FC<{ dir: string; now: StyleInputs; chosen: boolean }> = ({ dir, now, chosen }) => {
	const [lines, setLines] = useState<Line[]>(() => talks.get(dir) ?? []), [text, setText] = useState(''), [busy, setBusy] = useState(false), end = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), seq = useSavedSeq(), landscape = !!seq && seq.width >= seq.height;
	const put = (fn: (l: Line[]) => Line[]) => setLines((l) => { const next = fn(l); talks.set(dir, next); return next; }), say = (l: Line) => put((all) => [...all, l]);
	useEffect(() => { setLines(talks.get(dir) ?? []); }, [dir]);
	// A new answer is read from its beginning.
	useEffect(() => { const last = list.current?.querySelector('.st-lines > .st-offer:nth-last-child(1 of .st-offer, .st-ask), .st-lines > .st-ask:nth-last-child(1 of .st-offer, .st-ask)'); if (!busy && lines[lines.length - 1]?.who !== 'done' && last) last.scrollIntoView({ block: 'start' }); else end.current?.scrollIntoView({ block: 'nearest' }); }, [lines, busy]);
	const send = async (raw: string) => {
		const message = raw.trim();
		if (!message || busy) return;
		setText(''); setBusy(true);
		say({ id: count++, who: 'you', text: message });
		try {
			// Once there is a style, what is said next changes it, unless it says what the video is.
			if ((chosen || lines.some((l) => l.who === 'offer' && l.used)) && !describesVideo(message)) {
				const { refined } = await post<{ refined: Refined | null }>('/api/v2/style/refine', { dir, message });
				if (refined) {
					if (await apply(refined.inputs, refined.said)) say({ id: count++, who: 'done', text: refined.swapped ? `${refined.name} is the style now.` : `Changed: ${refined.said.join(', ')}.` });
					return;
				}
			}
			const since = lines.findLastIndex((l) => l.who === 'done' || (l.who === 'offer' && !!l.used)), said = lines.slice(since + 1).flatMap((l) => (l.who === 'you' ? [l.text] : []));
			const s = await post<Suggestion>('/api/v2/style/describe', { dir, messages: [...said, message].slice(-8), asked: lines.slice(since + 1).filter((l) => l.who === 'ask').length });
			say(s.ask ? { id: count++, who: 'ask', ask: s.ask, traits: s.inputs.traits, said: s.said } : { id: count++, who: 'offer', offer: s });
		} catch (e) { say({ id: count++, who: 'done', text: `That did not work: ${e instanceof Error ? e.message : String(e)}` }); } finally { setBusy(false); }
	};
	/** A video whose look is wanted: measured on this computer, then thrown away. */
	const [probe, setProbe] = useState<{ step: string; progress: number; stop?: () => void } | null>(null), pick = useRef<HTMLInputElement>(null);
	const match = async (file: File) => {
		if (busy) return;
		setBusy(true); setProbe({ step: 'Taking the video', progress: 0 });
		say({ id: count++, who: 'you', text: `Like this video: ${file.name}` });
		try {
			const up = await fetch(`/api/v2/style/reference?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'X-Studio': '1' }, body: file }), sent = await up.json() as { reference?: string; error?: string };
			if (!sent.reference) throw new Error(sent.error ?? 'The video could not be read.');
			const { jobId } = await post<{ jobId: string }>('/api/v2/style/probe', { dir, reference: sent.reference, messages: lines.flatMap((l) => (l.who === 'you' && !l.text.startsWith('Like this video') ? [l.text] : [])).slice(-4) });
			for (;;) {
				const j = await post<ProbeJob>('/api/v2/style/probe/status', { jobId });
				if (j.state === 'done' && j.report) { say({ id: count++, who: 'offer', offer: j.report }); break; }
				if (j.state === 'cancelled') { say({ id: count++, who: 'done', text: 'Stopped.' }); break; }
				if (j.state !== 'running') throw new Error(j.message ?? 'The video could not be measured.');
				setProbe({ step: j.step, progress: j.progress ?? 0, stop: () => void post('/api/v2/style/probe/cancel', { jobId }) });
				await new Promise((r) => setTimeout(r, 300));
			}
		} catch (e) { say({ id: count++, who: 'done', text: `That did not work: ${e instanceof Error ? e.message : String(e)}` }); } finally { setBusy(false); setProbe(null); }
	};
	const use = async (line: Line & { who: 'offer' }, offer: Offer) => { if (await apply(offer.inputs, [offer.why, ...line.offer.said], line.offer.brief)) put((all) => all.map((l) => (l.id === line.id ? { ...l, used: offer.inputs.preset } as Line : l))); };
	const answer = async (line: Line & { who: 'ask' }, preset: string, label: string) => {
		if (await apply({ preset, traits: line.traits, knobs: [] }, [label, ...line.said])) put((all) => [...all.map((l) => (l.id === line.id ? { ...l, answer: preset } as Line : l)), { id: count++, who: 'done', text: `${label} is the style now. Say what should be different, or start Auto Edit.` }]);
	};
	return (
		<div className="st-talk" ref={list}>
			<div className="st-lines" data-testid="style-lines">
				{lines.length ? null : (
					<div className="st-start">
						<p>Say what the video is for and how it should feel. You get a style, and two others to compare.</p>
						{EXAMPLES.map((x) => <button key={x} type="button" className="st-example" onClick={() => void send(x)}>{x}</button>)}
						<p className="dim">Or show a video that is made the way you like. Its pace, camera, captions, colors and sound are measured on this PC; the file is not kept.</p>
					</div>
				)}
				{lines.map((l) => (l.who === 'you' ? <div key={l.id} className="st-you">{l.text}</div> : l.who === 'done' ? <div key={l.id} className="st-done">{l.text}</div> : l.who === 'ask' ? (
					<div key={l.id} className="st-ask" data-testid="style-ask">
						<p>{l.ask.question}</p>
						<div className="st-options">{l.ask.options.map((o) => <button key={o.preset} type="button" className={`st-mini${l.answer === o.preset ? ' on' : ''}`} title={o.hint} disabled={!!l.answer} onClick={() => void answer(l, o.preset, o.label)}><Film id={o.preset} /><b>{o.label}</b></button>)}</div>
					</div>
				) : (
					<div key={l.id} className="st-offer" data-testid="style-offer">
						<Film id={l.offer.inputs.preset} play />
						<div className="st-offer-text">
							<div className="st-offer-head"><b>{l.offer.name}</b><button type="button" className="btn primary" data-testid="style-use" disabled={l.used === l.offer.inputs.preset} onClick={() => void use(l, l.offer)}>{l.used === l.offer.inputs.preset ? 'In use' : 'Use this style'}</button></div>
							<p>{l.offer.why}{/[.!?]$/.test(l.offer.why) ? '' : '.'} <span className="dim">{l.offer.about}</span></p>
							{l.offer.said.length ? <p className="st-said">With {l.offer.said.join(', ')}</p> : null}
							{l.offer.measured ? <dl className="st-measured" data-testid="style-measured">{l.offer.measured.map((m) => <React.Fragment key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></React.Fragment>)}</dl> : null}
							{landscape && STYLE_CATALOGUE.presets[l.offer.inputs.preset]?.family === 'short' ? <p>Made for phones. <button type="button" className="st-link" onClick={() => useEd.setState({ dialog: 'reframe' })}>Make a vertical version</button> of this video first.</p> : null}
						</div>
						<div className="st-options two">{l.offer.alternatives.map((a) => <button key={a.inputs.preset} type="button" className={`st-mini${l.used === a.inputs.preset ? ' on' : ''}`} title={a.about} onClick={() => void use(l, a)}><Film id={a.inputs.preset} /><b>{a.name}</b></button>)}</div>
					</div>
				)))}
				{probe ? <div className="st-done dim st-probe"><Strip value={probe.progress} label={probe.step} />{probe.step}…{probe.stop ? <button type="button" className="st-link" onClick={probe.stop}>Stop</button> : null}</div> : busy ? <div className="st-done dim">Looking through the styles…</div> : null}
				{chosen && lines.length && !busy ? <div className="st-follow">{FOLLOW_UPS.map((x) => <button key={x} type="button" className="st-example" onClick={() => void send(x)}>{x}</button>)}</div> : null}
				<div ref={end} />
			</div>
			<form className="st-input" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
				<textarea data-testid="style-say" rows={2} placeholder={chosen ? `Say what should change in ${STYLE_CATALOGUE.presets[now.preset]?.name ?? 'the style'}` : 'What is the video for, and how should it feel?'} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text); } }} />
				<div className="st-send">
					<button className="btn primary" type="submit" disabled={busy || !text.trim()}>Send</button>
					<button className="btn" type="button" data-testid="style-match" disabled={busy} title="Make it look like a video you choose" onClick={() => pick.current?.click()}>Match a video…</button>
					<input ref={pick} type="file" accept="video/*,.mkv" hidden data-testid="style-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void match(f); }} />
				</div>
			</form>
		</div>
	);
};

// ------------------------------------------------------------------ browse
const PLACES: [string, string, (p: StyleProfile) => boolean][] = [['any', 'Everywhere', () => true], ['youtube', 'YouTube', (p) => p.fit.platforms.includes('youtube')], ['shorts', 'Shorts, Reels, TikTok', (p) => p.fit.aspects.includes('9:16')], ['linkedin', 'LinkedIn', (p) => p.fit.platforms.includes('linkedin')], ['course', 'Courses', (p) => p.fit.platforms.includes('course')]];
const MOODS: [string, string, (p: StyleProfile) => boolean][] = [['any', 'Any mood', () => true], ['calm', 'Calm', (p) => p.fit.energy < 0.45], ['lively', 'Lively', (p) => p.fit.energy >= 0.45 && p.fit.energy < 0.75], ['wild', 'Full of energy', (p) => p.fit.energy >= 0.75], ['funny', 'Funny', (p) => p.fit.humor >= 0.5], ['serious', 'Serious', (p) => p.fit.humor <= 0.15]];
const Browse: React.FC<{ now: StyleInputs }> = ({ now }) => {
	const [find, setFind] = useState(''), [place, setPlace] = useState('any'), [mood, setMood] = useState('any'), families = useMemo(() => stylesByFamily(), []);
	const fits = (p: StyleProfile) => PLACES.find(([id]) => id === place)![2](p) && MOODS.find(([id]) => id === mood)![2](p), q = find.trim().toLowerCase();
	const literal = (p: StyleProfile) => !q || [p.name, aboutStyle(p), ...p.fit.topics, ...p.fit.keywords, ...p.fit.moods].some((x) => x.toLowerCase().replace(/-/g, ' ').includes(q));
	const shown = families.map((f) => ({ ...f, styles: f.styles.filter((p) => fits(p) && literal(p)) })).filter((f) => f.styles.length);
	// Nothing has that word in it: the matcher the director uses finds what comes closest.
	const near = q.length > 2 && !shown.length ? readTalk({ messages: [q] }).ranked.map((id) => STYLE_CATALOGUE.presets[id]!).filter(fits).slice(0, 6) : [];
	const card = (p: StyleProfile) => (
		<button key={p.id} type="button" className={`st-card${now.preset === p.id ? ' on' : ''}`} data-testid={`style-${p.id}`} title={aboutStyle(p)} aria-pressed={now.preset === p.id} onClick={() => { if (now.preset !== p.id) void apply({ preset: p.id, traits: [], knobs: [] }); }}>
			<Film id={p.id} /><b>{p.name}</b><small>{aboutStyle(p)}</small>
		</button>
	);
	return (
		<div className="st-browse">
			<div className="st-filter">
				<input type="search" placeholder="Find a style" value={find} data-testid="style-find" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
				<select aria-label="Where it is shown" value={place} onChange={(e) => setPlace(e.target.value)}>{PLACES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
				<select aria-label="How it feels" value={mood} onChange={(e) => setMood(e.target.value)}>{MOODS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
			</div>
			<div className="st-shelves">
				{shown.map((f) => <section key={f.family}><h4>{f.name}</h4><div className="st-cards">{f.styles.map(card)}</div></section>)}
				{near.length ? <section><h4>Closest to “{find.trim()}”</h4><div className="st-cards">{near.map(card)}</div></section> : !shown.length ? <p className="dim">No style fits these filters.</p> : null}
			</div>
		</div>
	);
};

// ------------------------------------------------------------------ adjust
const GROUPS: [string, string][] = [['energy', 'Energy'], ['overlay-density', 'On screen'], ['camera', 'Camera'], ['captions', 'Captions'], ['text', 'Titles'], ['transitions', 'Transitions'], ['humor', 'Humor'], ['color', 'Color'], ['sound', 'Sound'], ['pacing', 'Pauses'], ['platform-safety', 'For everybody']];
/** These happen by themselves: the frame's shape decides about layout, and nothing shakes unless a graphic asks for it. */
const BY_ITSELF = new Set(['safety-vertical-916', 'safety-square-11', 'camera-no-shake']);
type Knob = { path: keyof typeof styleKnobs; label: string; hint?: string; unit?: string; min?: number; max?: number; step?: number; percent?: boolean; options?: [string, string][] };
const KNOBS: [string, Knob[]][] = [
	['Pace', [
		{ path: 'pacing.minGapSec', label: 'Time between graphics', hint: 'At least this long between two of them', unit: 's', min: 0.3, max: 8, step: 0.1 },
		{ path: 'pacing.leadSec', label: 'Pictures come early', hint: 'How long before its word a picture appears', unit: 's', min: 0, max: 1.5, step: 0.05 },
		{ path: 'pacing.deadAir.trim', label: 'Cut out pauses' },
		{ path: 'pacing.deadAir.maxPauseSec', label: 'Longest pause that stays', unit: 's', min: 0.1, max: 3, step: 0.05 },
		{ path: 'transitions.accentPerMin', label: 'Strong cuts a minute', min: 0, max: 8, step: 0.2 },
	]],
	['Camera', [
		{ path: 'camera.zoom.inFrames', label: 'Zoom in takes', unit: 'frames', min: 2, max: 45, step: 1 },
		{ path: 'camera.zoom.outFrames', label: 'Zoom out takes', unit: 'frames', min: 0, max: 45, step: 1 },
		{ path: 'camera.zoom.tiltDeg', label: 'Tilt', hint: 'Close-ups lean back like a page', unit: '°', min: -15, max: 15, step: 1 },
		{ path: 'camera.zoom.motionBlur', label: 'Blur while it moves' },
	]],
	['Captions', [
		{ path: 'text.captions.mode', label: 'Captions', options: [['none', 'None'], ['line', 'A line at the bottom'], ['pop', 'A few big words'], ['karaoke', 'Words light up']] },
		{ path: 'text.captions.maxWords', label: 'Words at a time', min: 1, max: 10, step: 1 },
	]],
	['Sound', [
		{ path: 'sound.music.presence', label: 'Music', options: [['none', 'None'], ['sections', 'In parts'], ['bed', 'All the way']] },
		{ path: 'sound.music.energy', label: 'Drive of the music', min: 0, max: 1, step: 0.05, percent: true },
		{ path: 'sound.music.duckDb', label: 'Music under the voice', unit: 'dB', min: -30, max: -16, step: 1 },
		{ path: 'sound.sfx.density', label: 'How many sounds', min: 0, max: 1, step: 0.05, percent: true },
		{ path: 'sound.sfx.levelDb', label: 'How loud they are', unit: 'dB', min: -18, max: -8, step: 1 },
	]],
	['Color', [
		{ path: 'color.vignette', label: 'Dark edges', min: 0, max: 0.6, step: 0.02, percent: true },
		{ path: 'color.grain', label: 'Grain', min: 0, max: 0.5, step: 0.02, percent: true },
	]],
];
const valueAt = (p: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], p);

/** A number to drag or type. It follows the pointer at once; the style changes when it is let go. */
const Amount: React.FC<{ knob: Knob; value: number; onDone: (v: number) => void }> = ({ knob: k, value, onDone }) => {
	const [live, setLive] = useState<number | null>(null), times = k.percent ? 100 : 1, step = (k.step ?? 1) * times;
	useEffect(() => setLive(null), [value]);
	return <Scrub value={live ?? Math.round(value * times * 100) / 100} min={(k.min ?? 0) * times} max={(k.max ?? 100) * times} step={step} digits={step < 0.1 ? 2 : step < 1 ? 1 : 0} unit={k.percent ? '%' : k.unit} title={k.hint ?? 'Drag to change, click to type'} onChange={(v, done) => { setLive(v); if (done && Math.abs(v / times - value) > 1e-6) onDone(Math.round((v / times) * 1000) / 1000); }} />;
};

const Adjust: React.FC<{ now: StyleInputs; profile: StyleProfile }> = ({ now, profile }) => {
	const plain = useMemo(() => composeStyle({ ...now, knobs: [] }), [now]), traits = Object.values(STYLE_CATALOGUE.traits).filter((t): t is StyleTrait => !!t && !BY_ITSELF.has(t.id));
	const base = STYLE_CATALOGUE.presets[now.preset]!, upper = !!(typeof base.look === 'string' ? getLook(base.look) : base.look).film?.upper;
	/** Why a switch cannot be used right now, in words; null when it can. */
	const blocked = (t: StyleTrait): string | null => {
		if (now.traits.includes(t.id)) return null;
		if ((t.id === 'captions-top' || t.id === 'captions-center' || t.id === 'captions-off') && profile.text.captions.mode === 'none') return t.id === 'captions-off' ? 'This style has no captions' : 'Turn on one of the captions first';
		if (upper && (t.id === 'text-all-caps' || t.id === 'text-sentence-case')) return 'The type of this style only has capitals';
		if (now.traits.length >= 4 && !now.traits.some((x) => t.conflicts.includes(x))) return 'Four changes at most: take one out first';
		return null;
	};
	const toggle = (t: StyleTrait) => void apply({ ...now, traits: now.traits.includes(t.id) ? now.traits.filter((x) => x !== t.id) : withTrait(now.traits, t.id) }, [now.traits.includes(t.id) ? `without: ${t.name}` : t.name]);
	const setKnob = (path: Knob['path'], value: number | boolean | string | null) => {
		const rest = now.knobs.filter((k) => k.path !== path), same = value === null || valueAt(plain, path) === value;
		void apply({ ...now, knobs: same ? rest : [...rest, { path, value: value! }].slice(-10) });
	};
	return (
		<div className="st-adjust">
			{GROUPS.map(([id, name]) => {
				const own = traits.filter((t) => t.group === id);
				return own.length ? <div key={id} className="st-group"><h4>{name}</h4><div className="st-chips">{own.map((t) => {
					const on = now.traits.includes(t.id), why = blocked(t), instead = on ? undefined : now.traits.filter((x) => t.conflicts.includes(x)).map((x) => STYLE_CATALOGUE.traits[x]!.name).join(', ');
					return <button key={t.id} type="button" className={`st-chip${on ? ' on' : ''}`} data-testid={`trait-${t.id}`} aria-pressed={on} disabled={!!why} title={why ?? `${t.description}${instead ? ` (takes the place of: ${instead})` : ''}`} onClick={() => toggle(t)}>{t.name}</button>;
				})}</div></div> : null;
			})}
			{KNOBS.map(([name, knobs]) => (
				<div key={name} className="st-group">
					<h4>{name}</h4>
					{knobs.map((k) => {
						const value = valueAt(profile, k.path), own = now.knobs.some((x) => x.path === k.path);
						return (
							<div key={k.path} className={`st-knob${own ? ' own' : ''}`} title={k.hint}>
								<span>{k.label}</span>
								{typeof value === 'boolean' ? <input type="checkbox" aria-label={k.label} checked={value} onChange={(e) => setKnob(k.path, e.target.checked)} />
									: k.options ? <select aria-label={k.label} value={String(value)} onChange={(e) => setKnob(k.path, e.target.value)}>{k.options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
										: <Amount knob={k} value={Number(value)} onDone={(v) => setKnob(k.path, v)} />}
								{own ? <button type="button" className="st-reset" title="Back to what the style has" onClick={() => setKnob(k.path, null)}><Icon name="reset" size={12} /></button> : <i />}
							</div>
						);
					})}
				</div>
			))}
			<p className="dim">These settings count for Auto Edit and for graphics the AI places. Clips you made yourself stay as they are.</p>
		</div>
	);
};

// ------------------------------------------------------------------ the panel
const TABS = [['say', 'Say it'], ['browse', 'Browse'], ['adjust', 'Adjust']] as const;
const pref = (k: string, d: string) => { try { return localStorage.getItem(`cls.${k}`) ?? d; } catch { return d; } };
export const StylePanel: React.FC = () => {
	const dir = useEd((s) => s.dir), project = useSaved(), [tab, setTab] = useState(() => pref('style.tab', 'say'));
	const now = useMemo(() => inputsOf(project), [project]), profile = useMemo(() => (project ? projectStyleProfile(project) : null), [project]);
	if (!dir || !project || !now || !profile) return <div className="panel-empty">Open a project to choose its style.</div>;
	const extra = now.traits.map((t) => STYLE_CATALOGUE.traits[t]!), pick = (id: string) => { setTab(id); savePref('style.tab', id); };
	return (
		<div className="st-panel" data-testid="style-panel">
			<header className="st-now">
				<Film id={now.preset} />
				<div>
					<b data-testid="style-name">{STYLE_CATALOGUE.presets[now.preset]?.name ?? profile.name}</b>
					{extra.length || now.knobs.length ? (
						<div className="st-chips">
							{extra.map((t) => <button key={t.id} type="button" className="st-chip on" title="Take this out" onClick={() => void apply({ ...now, traits: now.traits.filter((x) => x !== t.id) }, [`without: ${t.name}`])}>{t.name}<Icon name="close" size={9} /></button>)}
							{now.knobs.length ? <button type="button" className="st-chip on" title="Back to what the style has" onClick={() => void apply({ ...now, knobs: [] }, ['own settings taken out'])}>{now.knobs.length} own setting{now.knobs.length > 1 ? 's' : ''}<Icon name="close" size={9} /></button> : null}
						</div>
					) : <p className="dim">{aboutStyle(STYLE_CATALOGUE.presets[now.preset] ?? profile)}</p>}
				</div>
				<button type="button" className="btn" data-testid="style-edit-again" title="Auto Edit cuts the recording in this style. What an earlier Auto Edit made is replaced; your own clips stay." onClick={() => useEd.setState({ dialog: 'auto-edit' })}>Edit in this style…</button>
			</header>
			<div className="pc-seg st-tabs" role="tablist">{TABS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} data-testid={`style-tab-${id}`} onClick={() => pick(id)}>{name}</button>)}</div>
			{tab === 'browse' ? <Browse now={now} /> : tab === 'adjust' ? <Adjust now={now} profile={profile} /> : <Talk dir={dir} now={now} chosen={!!project.style} />}
		</div>
	);
};
export { colourOf as styleColour };
