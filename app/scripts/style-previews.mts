// The moving pictures of the styles: a few moments of an Auto Edit in each style, made by scripts/style-samples.mts.
//   node ../node_modules/tsx/dist/cli.mjs scripts/style-samples.mts - D:/ChumpsLabStudio/cache/styles no-pictures
//   node ../node_modules/tsx/dist/cli.mjs scripts/style-previews.mts [id,id…]     (both from app/; writes src/pro/previews/style-<id>.webp)
import './lib/own-temp.mjs';
import { readFileSync } from 'node:fs';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { film, type Shot } from './lib/previews.mjs';

const FROM = 'D:/ChumpsLabStudio/projects/_qa-styles', only = process.argv[2]?.split(',');
interface Sample { id: string; seq: string; tall: boolean; shots: { device: string; at: number; end: number }[] }
const samples = (JSON.parse(readFileSync('D:/ChumpsLabStudio/cache/styles/styles.json', 'utf8')) as Sample[]).filter((s) => !only || only.includes(s.id));
const p = JSON.parse(readFileSync(`${FROM}/studio.json`, 'utf8')) as Project, base = structuredClone(p.sequences[0]), model = structuredClone(base.videoTracks[0].clips[0]);
const PICTURES = ['word_illustration', 'meme', 'number', 'counter_roll'], TEXTS = ['stamp', 'kinetic_caption', 'typewriter_title', 'tilted_label', 'evidence_card', 'step_badge', 'lower_third', 'list', 'strike_replace', 'statement'], CAMERA = ['go_to', 'zoom_hold', 'highlight'];

/** The razor comes with the last word. In a preview it waits a little, so that the still can show the whole line. */
const LATER = 0.5;
const clips: Clip[] = [], shots: Shot[] = [];
let t = 0;
for (const s of samples) {
	const width = s.tall ? 1080 : 1920, height = s.tall ? 1920 : 1080, item = `preview-${s.id}`, used = new Set<number>();
	p.items.push({ id: item, name: s.id, kind: 'sequence', binId: null, sequenceId: s.seq, duration: 200, width, height, hasAudio: false } as Project['items'][number]);
	/** The first shot of one of these kinds that was not shown yet; not too near the end of the recording. */
	const next = (kinds: string[]) => { const hit = kinds.flatMap((k) => s.shots.filter((x) => x.device === k)).find((x) => !used.has(x.at)); if (hit) used.add(hit.at); return hit; };
	const put = (from: number, at: number, len: number, x?: number) => clips.push({ ...structuredClone(model), id: `${item}-${clips.length}`, name: s.id, itemId: item, start: +at.toFixed(4), duration: +len.toFixed(4), srcIn: +Math.max(0, from).toFixed(4), speed: 1, fit: 'fit', effects: x === undefined ? [] : [{ id: `m-${clips.length}`, type: 'motion', enabled: true, params: { position: [x, 540] } }], tIn: undefined, tOut: undefined } as Clip);
	/** A big line is spoken word by word: its last moments, when all of it stands there. */
	const begin = (x: Sample['shots'][number], len: number) => (x.device === 'statement' ? Math.max(x.at + 0.05, x.end - len) : x.at);
	/** Where the razor goes through the opening line: before that all of it stands there, after it the video shows. */
	const razor = (x: Sample['shots'][number]) => { const c = p.sequences.find((q) => q.id === s.seq)!.videoTracks.flatMap((v) => v.clips).find((k) => k.component?.component === 'FilmStatement' && Math.abs(k.start - x.at) < 0.1), own = c?.component?.props as { effect?: string; effectAt?: number } | undefined; if (own?.effect !== 'slice') return null; own.effectAt! += LATER; c!.duration += LATER; return c!.start + own.effectAt!; };
	const start = t, opening = next(['statement']) ?? s.shots[0], cut = razor(opening), picture = next(PICTURES), camera = next(CAMERA), words = next(TEXTS), rest = [picture, camera, words].filter((x) => !!x);
	if (s.tall) {
		// Three phones beside each other, each with a moment of its own.
		for (const [i, x] of [opening, picture ?? camera ?? opening, words ?? camera ?? opening].entries()) put(begin(x!, 2.6), start, 2.6, 352 + i * 608);
		t += 2.6;
	} else {
		for (const [x, len] of [[opening, cut === null ? 1.5 : 2.4], ...rest.map((r) => [r, 1.1])] as [Sample['shots'][number], number][]) { const d = x === opening && cut !== null ? len : Math.min(len, Math.max(0.8, x.end - x.at)); put(x === opening && cut !== null ? Math.max(x.at, cut - 1.35) : begin(x, d), t, d); t = +(t + d).toFixed(4); }
	}
	shots.push({ id: `style-${s.id}`, at: start, len: t - start, still: s.tall ? 0.85 : (cut === null ? 1.3 : Math.min(1.35, cut - opening.at) - 0.06) / (t - start) });
	t = +(Math.ceil((t + 0.2) * 15) / 15).toFixed(4);
}
// Neighbouring moments may overlap in the three phones: each column has a track of its own.
const tracks = [0, 1, 2].map((k) => ({ ...structuredClone(base.videoTracks[0]), id: `pv${k}`, clips: clips.filter((c) => { const x = (c.effects[0]?.params.position as number[] | undefined)?.[0]; return (x === undefined ? 0 : Math.round((x - 352) / 608)) === k; }) }));
p.sequences.push({ ...base, id: 'previews', name: 'Style previews', width: 1920, height: 1080, look: 'launch', captionTracks: [], markers: [], videoTracks: tracks, audioTracks: [{ ...structuredClone(base.audioTracks[0]), id: 'pa0', clips: [] }] } as Sequence);
p.activeSequence = 'previews';
film(FROM, p, shots, 24, 320, 50);
