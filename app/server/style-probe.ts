/**
 * "Make it look like this video": a reference video is measured (sidecar/style_probe.py), the style whose numbers are nearest
 * is taken, and what still differs is adjusted. Only how the video is made is used; nothing of its content is kept, and a file
 * that was handed over for this is deleted afterwards.
 */
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { Project } from '@cls/engine/src/seq/schema';
import { getLook } from '@cls/engine/src/look/index';
import { z } from 'zod';
import { resolveAppPaths } from '../shared/app-paths';
import { aboutStyle, composeStyle, STYLE_CATALOGUE, type StyleInputs, type StyleProfile } from '../shared/style';
import { readTalk, withTrait, type StyleTalk } from '../shared/style-match';
import { loadContext } from './context';
import { Jobs } from './jobs';
import { kindOf } from './media';
import { sidecar } from './sidecar';
import { factsOf, type StyleOffer, type StyleSuggestion } from './style-director';

const sure = z.number().min(0).max(1);
export const ProbeReport = z.object({
	video: z.object({ seconds: z.number(), width: z.number(), height: z.number(), fps: z.number(), measured: z.number() }),
	changes: z.object({ perMin: z.number(), opening: z.number(), cutsPerMin: z.number(), scenePerMin: z.number().optional(), longest: z.number(), typical: z.number(), confidence: sure }),
	zooms: z.object({ perMin: z.number(), seconds: z.number().nullable(), scale: z.number().nullable(), slowPerMin: z.number(), confidence: sure }),
	colour: z.object({ colours: z.array(z.object({ hex: z.string(), share: z.number() })), brightness: z.number(), dark: z.boolean(), /** full-screen colour cards: the grounds of titles */ cards: z.array(z.object({ hex: z.string(), share: z.number() })).default([]), saturation: z.number(), accent: z.string().nullable(), vivid: z.number(), confidence: sure }),
	captions: z.object({ mode: z.enum(['none', 'pop', 'line']), share: z.number(), position: z.enum(['bottom', 'middle', 'top']).optional(), words: z.number().optional(), upper: z.boolean().optional(), confidence: sure }).optional(),
	text: z.object({ words: z.number(), frames: z.number() }).optional(),
	sound: z.object({ lufs: z.number().nullable(), speech: z.number(), music: z.boolean(), musicDb: z.number().nullable(), onChange: z.number().nullable(), confidence: sure }).nullable(),
});
export type ProbeReport = z.infer<typeof ProbeReport>;
export interface Measured { label: string; value: string }
export interface ProbeMatch extends StyleSuggestion { measured: Measured[]; report: ProbeReport }

// ------------------------------------------------------------------ measurement → style
/** What the probe counts in a finished video of a style. The styles say how much an edit adds, and the recording changes by itself as well. Measured where there were videos: the channel's own two, and an Auto Edit in the launch film's style. */
const PACE: Record<string, number> = { 'chumps-lab': 48, 'launch-film': 18 };
const paceOfStyle = (p: StyleProfile) => PACE[p.id] ?? ((p.pacing.visualsPerMin.body[0] + p.pacing.visualsPerMin.body[1]) / 2) * 1.2;
const hue = (hex: string): number | null => {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
	if (d < 0.12) return null;
	return (60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) + 360) % 360;
};
/** The largest difference of two colours in one of their three parts, 0 to 255. */
const apart = (a: string, b: string) => Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
const light = (hex: string) => Math.max(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
/** The launch film's look has its colours in the scenes themselves (engine/src/film/kit.tsx). */
const LAUNCH = { ink: '#121316', paper: '#F6F6F2', colors: ['#FFB224', '#9A8DFF', '#FF8AB5'] };
const octaves = (a: number, b: number) => Math.abs(Math.log2(Math.max(0.2, a) / Math.max(0.2, b)));
/** How far a style is from what was measured. What is measured poorly counts less. */
export function distanceTo(p: StyleProfile, r: ProbeReport): number {
	const look = typeof p.look === 'string' ? getLook(p.look) : p.look, tall = r.video.height > r.video.width * 1.2, captions = p.text.captions;
	// A recording that changes a lot by itself makes every style look faster than it is, never slower.
	const pace = paceOfStyle(p);
	let d = (r.changes.perMin > pace ? 0.8 : 1.7) * octaves(r.changes.perMin, pace) * r.changes.confidence;
	d += tall ? (p.fit.aspects.includes('9:16') ? 0 : 3) : p.family === 'short' ? 4 : 0;
	if (r.captions) {
		const c = r.captions;
		if ((c.mode === 'none') !== (captions.mode === 'none')) d += 1.1 * c.confidence;
		else if (c.mode !== 'none') d += ((c.mode === 'pop') !== (captions.mode === 'pop') ? 0.4 : 0) + (c.position !== captions.position ? 0.3 : 0);
	}
	const zooms = p.devices.zoom_hold?.maxPerMin ?? 0;
	if (r.zooms.perMin >= 1 && r.zooms.seconds) d += Math.min(1, 0.5 * octaves(r.zooms.seconds, p.camera.zoom.inFrames / 30)) * r.zooms.confidence + (zooms <= 2 ? 0.4 : 0);
	else if (r.zooms.perMin < 0.6 && zooms >= 6) d += 0.5;
	const ground = look.film?.ground ?? (look.flat ? 'colour' : 'ink'), own = hue(look.film?.colors[0] ?? look.accent), seen = r.colour.accent ? hue(r.colour.accent) : null;
	d += ground === 'ink' ? (r.colour.dark ? 0 : 0.5) : ground === 'paper' ? (r.colour.brightness > 0.6 ? 0 : 0.6) : r.colour.vivid > 0.08 ? 0 : 0.35;
	// The colour of its cards says most about how a style looks.
	const film = look.film ?? (look.flat ? LAUNCH : undefined), grounds = !film ? [] : ground === 'paper' ? [film.paper] : ground === 'ink' ? [film.ink] : film.colors.slice(0, 3);
	// Nearly black grounds are all alike, so there it has to be almost the same one.
	const off = Math.min(9, ...r.colour.cards.filter((c) => c.share >= 0.015).flatMap((c) => grounds.map((g) => apart(c.hex, g) / (light(g) < 40 ? 5 : 11))));
	d += off <= 1 ? (ground === 'ink' ? -0.8 : -1.2) : off <= 1.8 ? -0.4 : r.colour.cards.some((c) => c.share >= 0.03) ? 0.25 : 0;
	if (own !== null && seen !== null) { const off = Math.min(Math.abs(own - seen), 360 - Math.abs(own - seen)); d += r.colour.vivid > 0.02 ? Math.min(0.5, off / 180) : 0.2; }
	// Quiet effects under a voice cannot be heard here, so only a clear yes counts.
	if ((r.sound?.onChange ?? 0) >= 0.25) d += 0.6 * Math.max(0, r.sound!.onChange! - p.sound.sfx.density) * r.sound!.confidence;
	return d;
}

/** The style nearest to the measured video, with what still differs adjusted, and two that come next. `about`: what the creator's own video is, which decides between styles that are about equally near. */
export function matchProbe(r: ProbeReport, about?: StyleTalk): Omit<ProbeMatch, 'ms'> {
	const fits = about ? readTalk({ ...about, project: { ...about.project, aspect: undefined } }).shortlist : [], nearer = (id: string) => Math.min(1.4, Math.max(0, fits.find((f) => f.id === id)?.score ?? 0) / 8);
	const near = Object.values(STYLE_CATALOGUE.presets).map((p) => ({ p: p!, d: distanceTo(p!, r) - nearer(p!.id) })).sort((a, b) => a.d - b.d), said: string[] = [];
	const inputs = (p: StyleProfile, tell: boolean): StyleInputs => {
		let traits: string[] = [];
		const knobs: StyleInputs['knobs'] = [], add = (t: string, words: string) => { traits = withTrait(traits, t); if (tell) said.push(words); };
		const c = r.captions, own = p.text.captions;
		if (c && c.confidence >= 0.5) {
			if (c.mode === 'none' && own.mode !== 'none') add('captions-off', 'no captions');
			else if (c.mode !== 'none') {
				if (own.mode === 'none' || (c.mode === 'pop') !== (own.mode === 'pop')) add(c.mode === 'pop' ? 'captions-pop' : 'captions-line', c.mode === 'pop' ? 'big captions' : 'a subtitle line');
				if (c.position === 'top' && own.position !== 'top') add('captions-top', 'captions at the top');
				if (c.position === 'middle' && own.position !== 'middle') add('captions-center', 'captions in the middle');
				if (c.words && Math.abs(c.words - own.maxWords) >= 2) knobs.push({ path: 'text.captions.maxWords', value: Math.max(1, Math.min(10, Math.round(c.words))) });
			}
		}
		if (r.sound && r.sound.confidence >= 0.5) {
			if (!r.sound.music && p.sound.music.presence !== 'none') add('sound-music-off', 'no music');
			else if (r.sound.music && r.sound.musicDb !== null) { const db = Math.round(Math.max(-30, Math.min(-16, r.sound.musicDb))); if (Math.abs(db - p.sound.music.duckDb) >= 3) knobs.push({ path: 'sound.music.duckDb', value: db }); }
			if (r.sound.onChange !== null && r.sound.onChange - p.sound.sfx.density >= 0.25) knobs.push({ path: 'sound.sfx.density', value: Math.round(Math.min(1, r.sound.onChange) * 20) / 20 });
		}
		// More changes than the style makes may come from what was filmed; fewer cannot.
		if (r.changes.confidence >= 0.5 && r.changes.perMin / paceOfStyle(p) < 0.65) add('energy-calmer', 'calmer');
		if (r.zooms.seconds && r.zooms.perMin >= 1 && r.zooms.confidence >= 0.45) {
			const frames = Math.max(3, Math.min(45, Math.round(r.zooms.seconds * 30)));
			if (octaves(frames, p.camera.zoom.inFrames) > 0.4) knobs.push({ path: 'camera.zoom.inFrames', value: frames }, { path: 'camera.zoom.outFrames', value: Math.round(frames * 1.15) });
		} else if (r.zooms.perMin < 0.4 && r.zooms.confidence >= 0.3 && (p.devices.zoom_hold?.maxPerMin ?? 0) >= 4) add('camera-fewer-zooms', 'fewer zooms');
		const out = { preset: p.id, traits, knobs };
		composeStyle(out);
		return out;
	};
	const offer = (p: StyleProfile, tell: boolean): StyleOffer => ({ inputs: inputs(p, tell), name: p.name, about: aboutStyle(p), why: whyOf(r) });
	return { ...offer(near[0].p, true), alternatives: near.slice(1, 3).map((x) => offer(x.p, false)), said, brief: { aspect: r.video.height > r.video.width * 1.2 ? '9:16' : '16:9', durationSec: Math.min(86400, Math.round(r.video.seconds)) }, by: 'measured', measured: measuredOf(r), report: r };
}
const one = (n: number) => (n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
const whyOf = (r: ProbeReport) => `Your video changes ${one(r.changes.perMin)} times a minute${r.zooms.perMin >= 1 && r.zooms.seconds ? `, zooms ${r.zooms.seconds <= 0.35 ? 'fast' : r.zooms.seconds <= 0.7 ? 'smoothly' : 'slowly'}` : ''}${r.captions ? (r.captions.mode === 'none' ? ' and has no captions' : ` and has ${r.captions.mode === 'pop' ? 'big captions' : 'a subtitle line'}`) : ''}.`;
function measuredOf(r: ProbeReport): Measured[] {
	const c = r.captions, s = r.sound;
	return [
		{ label: 'Something new', value: `${one(r.changes.perMin)} times a minute, ${one(r.changes.opening)} at the start` },
		{ label: 'Hard cuts', value: `${one(r.changes.cutsPerMin)} a minute` },
		{ label: 'Longest hold', value: `${one(r.changes.longest)} s` },
		{ label: 'Zooms', value: r.zooms.perMin < 0.4 ? 'hardly any' : `${one(r.zooms.perMin)} a minute${r.zooms.seconds ? `, ${r.zooms.seconds.toFixed(1)} s each` : ''}` },
		...(c ? [{ label: 'Captions', value: c.mode === 'none' ? 'none' : `about ${Math.round(c.words ?? 0)} words, ${c.position === 'bottom' ? 'below' : c.position === 'top' ? 'at the top' : 'in the middle'}` }] : [{ label: 'Captions', value: 'not checked (this needs the screen-text pack, see Settings)' }]),
		{ label: 'Picture', value: `${r.colour.dark ? 'dark' : r.colour.brightness > 0.6 ? 'bright' : 'medium'}${r.colour.accent && r.colour.vivid > 0.01 ? `, accent ${r.colour.accent}` : ''}` },
		{ label: 'Music', value: !s ? 'no sound' : s.music ? `${s.musicDb !== null ? `${Math.abs(Math.round(s.musicDb))} dB under the voice` : 'yes'}` : 'none heard' },
		...(s?.lufs ? [{ label: 'Loudness', value: `${s.lufs.toFixed(1)} LUFS` }] : []),
	];
}

// ------------------------------------------------------------------ the job
const folder = () => path.join(resolveAppPaths().cacheDir, 'reference');
/** Takes a file for measuring. It goes into the cache, never into a project. */
export function receiveReference(rawName: string, req: IncomingMessage): Promise<{ reference: string }> {
	const ext = path.extname(rawName).toLowerCase();
	if (kindOf(rawName) !== 'video') { req.resume(); return Promise.reject(new Error('That is not a video.')); }
	mkdirSync(folder(), { recursive: true });
	// What an earlier run could not delete.
	for (const f of readdirSync(folder())) { const file = path.join(folder(), f); if (Date.now() - statSync(file).mtimeMs > 6 * 3600_000) rmSync(file, { force: true }); }
	const reference = `${randomUUID()}${ext}`, file = path.join(folder(), reference);
	return new Promise((resolve, reject) => {
		const out = createWriteStream(file), fail = (e: Error) => { out.destroy(); rmSync(file, { force: true }); reject(e); };
		req.on('error', fail); req.on('aborted', () => fail(new Error('Stopped'))); out.on('error', fail); out.on('finish', () => resolve({ reference }));
		req.pipe(out);
	});
}
const PARTS = { look: [0, 0.55, 'Looking at the picture'], text: [0.55, 0.9, 'Reading what is written on it'], sound: [0.9, 1, 'Listening'] } as const;
export async function probeVideo(file: string, o: { signal?: AbortSignal; progress?: (share: number, step: string) => void; seconds?: number } = {}): Promise<ProbeReport> {
	const out = path.join(folder(), `${randomUUID()}.json`);
	mkdirSync(folder(), { recursive: true });
	try {
		await sidecar(['cls_sidecar.style_probe', file, '--out', out, ...(o.seconds ? ['--seconds', String(o.seconds)] : [])], undefined, { signal: o.signal, line: (l) => { const m = /^(look|text|sound): (\d+)\/(\d+)/.exec(l); if (m) { const [a, b, what] = PARTS[m[1] as keyof typeof PARTS]; o.progress?.(a + ((b - a) * Number(m[2])) / Math.max(1, Number(m[3])), what); } } });
		return ProbeReport.parse(JSON.parse(readFileSync(out, 'utf8')));
	} finally { rmSync(out, { force: true }); }
}
const Start = z.object({ dir: z.string(), /** from receiveReference */ reference: z.string().regex(/^[\w-]+\.\w{2,5}$/).optional(), /** a video of the project */ itemId: z.string().optional(), /** a file on this computer */ path: z.string().optional(), /** what was said about the style so far */ messages: z.array(z.string().max(1200)).max(8).default([]) });
export function styleProbeRoutes(deps: { safeDir: (d: string) => string; emit: (e: unknown) => void; open: (dir: string) => { dir: string; project: Project } }) {
	const jobs = new Jobs<ProbeMatch>('style-probe', deps.emit, 'A video is being measured already. Wait for it, or stop it first.');
	return {
		'POST /api/v2/style/probe': (b: unknown) => {
			const o = Start.parse(b), dir = deps.safeDir(o.dir), { project } = deps.open(dir), item = o.itemId ? project.items.find((i) => i.id === o.itemId) : undefined;
			const file = o.reference ? path.join(folder(), o.reference) : item?.path ? path.resolve(dir, item.path) : o.path ? path.resolve(o.path) : '';
			if (!file || !existsSync(file) || !statSync(file).isFile()) throw new Error('This video is not there any more.');
			if (kindOf(file) !== 'video') throw new Error('That is not a video.');
			return jobs.start(dir, async ({ signal, progress }) => {
				const t0 = Date.now();
				try {
					const report = await probeVideo(file, { signal, progress });
					return { ...matchProbe(report, { messages: o.messages, project: factsOf(project, loadContext(dir).words) }), ms: Date.now() - t0 };
				} finally { if (o.reference) rmSync(file, { force: true }); }
			}, (r) => `${r.name}: ${r.why}`);
		},
		'POST /api/v2/style/probe/status': jobs.status,
		'POST /api/v2/style/probe/cancel': jobs.cancel,
	};
}
