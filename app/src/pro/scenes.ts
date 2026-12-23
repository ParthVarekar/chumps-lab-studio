/** Film scenes from the Effects panel: click a tile, draw a box if it asks for one, and the scene lands on a track of its own with its sounds. */
import { boardFor, WIDE, type BoardSize } from '@cls/engine/src/film/kit';
import { quizSlab } from '@cls/engine/src/film/play';
import { camAt, type CamKey, type R } from '@cls/engine/src/film/stage';
import { getLook } from '@cls/engine/src/look/index';
import type { Clip, Project, Sequence } from '@cls/engine/src/seq/schema';
import { boxPlace, ROLE_DB } from '../../shared/film';
import { footageAt, placeScene, refreshOps, sceneAt, sceneTile, sourceOf, type SaidWord, type SceneTile } from '../../shared/scenes';
import { onPicture as onClip, pictureBox } from '../../shared/shape';
import { recapOps } from '../../shared/recap';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { followCaptions, placeWords } from '../../shared/transcript';
import { ideaById, ideaProps } from '../../shared/ideas';
import { componentContent, pickAudioTrack, pickTrack, type Region } from './quick';
import { useEd } from './store';
import { cutNear, cutOps, type CutTile } from '../../shared/cuts';

type Sounds = Record<string, { itemId: string; duration: number }[]>;
const sets = new Map<string, Sounds>();

/** A box drawn on the monitor, as a place on the picture: inside a framed screen the camera and the window are taken into account, on plain footage its position and scale. */
function onPicture(p: Project, seq: Sequence, host: Clip | null, time: number, r: Region): R {
	const flat = { x: r.x / 100, y: r.y / 100, w: r.w / 100, h: r.h / 100 }, footage = host ? null : footageAt(p, seq, time);
	if (footage) return onClip(p, seq, footage.clip, time, r);
	const quiz = host?.component?.props as { aspect?: number; crop?: R } | undefined, own = boardFor(seq.width, seq.height);
	// The find-it game shows its picture in a fixed frame until the answers come.
	const props = (sourceOf(host ?? ({} as Clip))?.scene.type === 'quiz' ? { board: own, slabs: [{ r: quizSlab(own, (quiz?.aspect ?? 16 / 9) * (quiz?.crop ? quiz.crop.w / quiz.crop.h : 1)), crop: quiz?.crop }], camera: [{ t: 0, dur: 0, x: own.W / 2, y: own.H / 2, z: 1 }] } : host?.component?.props) as { board?: BoardSize; slabs?: { r: R; crop?: R }[]; camera?: CamKey[] } | undefined, slab = props?.slabs?.[0];
	if (!host || !slab || !props?.camera?.length) return flat;
	const cam = camAt(props.camera, time - host.start), c = slab.crop ?? { x: 0, y: 0, w: 1, h: 1 };
	// The board may be letterboxed in the frame.
	const b = props.board ?? WIDE, k = Math.min(seq.width / b.W, seq.height / b.H), bx = (v: number) => (v * seq.width - (seq.width - b.W * k) / 2) / k, by = (v: number) => (v * seq.height - (seq.height - b.H * k) / 2) / k;
	const px = (v: number) => ((bx(v) - b.W / 2) / cam.z + cam.x - slab.r.x) / slab.r.w, py = (v: number) => ((by(v) - b.H / 2) / cam.z + cam.y - slab.r.y) / slab.r.h;
	const x0 = px(flat.x), y0 = py(flat.y), x1 = px(flat.x + flat.w), y1 = py(flat.y + flat.h);
	return { x: c.x + x0 * c.w, y: c.y + y0 * c.h, w: (x1 - x0) * c.w, h: (y1 - y0) * c.h };
}

/** The scene sounds of this project, put into it the first time they are needed. */
async function soundsOf(dir: string): Promise<Sounds> {
	if (!sets.has(dir)) {
		const res = await fetch('/api/v2/film/sounds', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) }).then((x) => x.json()).catch(() => null) as { sounds?: Sounds } | null;
		if (res?.sounds) sets.set(dir, res.sounds);
	}
	return sets.get(dir) ?? {};
}

/** A short montage of earlier moments at the playhead, silent, with one sound where it begins. */
async function recap(at?: number) {
	const { dir } = useEd.getState();
	if (!dir) return;
	const { zoom } = await soundsOf(dir), st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq) return;
	const time = at ?? st.time, made = recapOps(p, seq, time, placeWords(st.words, seq, p.items), (q, s, t, len) => pickTrack(q, s, t, len, 'screen'));
	if (made.error) { useEd.setState({ status: made.error }); return; }
	const ops = [...made.ops], take = zoom?.[0];
	if (take) { const tr = pickAudioTrack(applySeqOps(p, ops, 'user').project.sequences.find((x) => x.id === seq.id)!, time, take.duration); ops.push(...tr.ops, { op: 'add_clip', track: tr.track, at: time, duration: take.duration, itemId: take.itemId, name: 'zoom', audioType: 'sfx', effects: [{ type: 'volume', params: { level: ROLE_DB.zoom ?? 0 } }], why: 'Recap (scene sound)' } as unknown as SeqOp); }
	await st.run(ops, `Recap of ${made.shots} moments`);
	if (made.id) useEd.setState({ selection: [made.id] });
}

async function put(tile: SceneTile, region?: Region, o: { at?: number; said?: SaidWord[] } = {}) {
	const dir = useEd.getState().dir;
	if (!dir) return;
	await soundsOf(dir);
	const st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq) return;
	const time = o.at ?? st.time, words = placeWords(st.words, seq, p.items), host = tile.into ? sceneAt(seq, time, tile.into) : null;
	const made = placeScene(p, seq, tile, { time, words, said: o.said, place: region ? boxPlace(onPicture(p, seq, host, time, region)) : undefined, trackFor: (q, s, at, len) => pickTrack(q, s, at, len, 'screen') });
	if (made.error) { useEd.setState({ status: made.error }); return; }
	const ops: SeqOp[] = [...made.ops], sounds = sets.get(dir) ?? {};
	made.sounds.slice(0, 14).forEach((s, i) => {
		const takes = sounds[s.role], take = takes?.[i % Math.max(1, takes.length)];
		if (!take) return;
		const now = applySeqOps(p, ops, 'user').project, tr = pickAudioTrack(now.sequences.find((x) => x.id === seq.id)!, s.at, take.duration);
		ops.push(...tr.ops, { op: 'add_clip', track: tr.track, at: s.at, duration: take.duration, itemId: take.itemId, name: s.role, audioType: 'sfx', effects: [{ type: 'volume', params: { level: s.gain + (ROLE_DB[s.role] ?? 0) } }], why: `${tile.label} (scene sound)` } as unknown as SeqOp);
	});
	await st.run(ops, tile.label);
	if (made.id) useEd.setState({ selection: [made.id] });
	if (made.issues.length) useEd.setState({ status: made.issues[0] });
}

/** Dropped on the timeline or the monitor. A tile that needs a box asks for it at that moment. */
export async function sceneDrop(id: string, at: number) {
	const tile = sceneTile(id);
	if (!tile) return;
	if (tile.montage) await recap(at); else if (tile.draw) { useEd.getState().seek(at); await sceneClick(tile); } else await put(tile, undefined, { at });
}
/** Words picked in the transcript, shown as a scene: it starts with the first of them and each lands as it is spoken. */
export async function showWords(id: string, said: SaidWord[]) {
	const tile = sceneTile(id);
	if (tile && said.length) { await put(tile, undefined, { at: Math.max(0, said[0].start - 0.12), said }); useEd.getState().seek(Math.max(0, said[0].start)); }
}
/** Draw a place for a scene that is already there. */
export function drawPlace(clip: Clip, done: (place: string) => void) {
	const st = useEd.getState(), quiz = sourceOf(clip)?.scene.type === 'quiz';
	if (quiz || st.time < clip.start || st.time >= clip.start + clip.duration) st.seek(clip.start + Math.min(0.9, clip.duration / 2));
	useEd.setState({ quickPick: { kind: 'box', label: 'the place', done: (r) => { const now = useEd.getState(), p = now.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0]; if (p && seq) done(boxPlace(onPicture(p, seq, clip, now.time, r))); } }, status: 'Drag a box on the Program Monitor' });
}
/** The ops that bring captions back to the voice after clips moved or speech was cut (none: they already follow it). */
export function captionOpsNow(st = useEd.getState()): SeqOp[] {
	const p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq || !st.words.length) return [];
	const placed = placeWords(st.words, seq, p.items);
	return seq.captionTracks.flatMap((ct): SeqOp[] => { const segments = followCaptions(ct.segments, st.words, placed); return segments ? [{ op: 'set_captions', track: ct.id, segments } as SeqOp] : []; });
}
export async function syncCaptions() {
	const ops = captionOpsNow();
	if (ops.length) await useEd.getState().run(ops, 'Captions synced to the voice'); else useEd.setState({ status: 'The captions already follow the voice' });
}
/** Every scene and caption brought back in line with the words (after moving clips or cutting speech). */
export async function syncScenes() {
	const st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq) return;
	const scenes = refreshOps(p, seq, placeWords(st.words, seq, p.items), 'all'), captions = captionOpsNow(st), what = [scenes.length ? `${scenes.length} scene${scenes.length > 1 ? 's' : ''}` : '', captions.length ? 'the captions' : ''].filter(Boolean).join(' and ');
	if (what) await st.run([...scenes, ...captions], `Synced ${what} to the voice`); else useEd.setState({ status: 'Scenes and captions already follow the voice' });
}

export async function sceneClick(tile: SceneTile) {
	if (tile.montage) { await recap(); return; }
	if (!tile.draw) { await put(tile); return; }
	useEd.setState({ quickPick: { kind: 'box', label: tile.label, done: (r) => void put(tile, r) }, status: `Drag a box on the Program Monitor: ${tile.label}` });
}

/** A cut tile: onto the cut nearest the playhead (or `at`), or the selected clip's own, with its sound. */
export async function cutClick(tile: CutTile, at?: number) {
	const dir = useEd.getState().dir, now = () => { const st = useEd.getState(), p = st.project; return { st, p, seq: p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0] }; };
	if (!dir) return;
	const first = now();
	if (!first.p || !first.seq || !cutNear(first.p, first.seq, at ?? first.st.time)) { useEd.setState({ status: `${tile.label} goes between two clips. Split a clip (C) or put two clips next to each other first.` }); return; }
	const sounds = tile.sound ? await soundsOf(dir) : {}, { st, p, seq } = now();
	const hit = p && seq ? cutNear(p, seq, at ?? st.time, at === undefined ? st.selection : []) : undefined;
	if (!p || !seq || !hit) return;
	const takes = tile.sound ? sounds[tile.sound.role] : undefined, take = takes?.length ? takes[Math.round(hit.at * 7) % takes.length] : undefined;
	await st.run(cutOps(p, seq, tile, hit, take && tile.sound ? {
		...take, gain: ROLE_DB[tile.sound.role] ?? 0,
		track: (ops, t, len) => pickAudioTrack(applySeqOps(p, ops, 'user').project.sequences.find((x) => x.id === seq.id)!, t, len),
	} : undefined), `${tile.label} cut`);
	// Show it: the playhead goes to just before the cut when it was somewhere else.
	if (Math.abs(st.time - hit.at) > 1.5) st.seek(Math.max(0, hit.at - 0.6));
}

export type Picture = { kind: 'icon' | 'sticker' | 'idea'; id: string } | { kind: 'item'; id: string };
/**
 * A picture on the word: on screen half a second before it is said (never before its sentence begins), large and in the
 * middle, gone shortly after. That is how the creator's own videos place them.
 */
export async function pictureOnWord(pic: Picture, said: readonly SaidWord[]) {
	const dir = useEd.getState().dir;
	if (!dir || !said.length) return;
	// In a flat look a logo sits on a light tile, so it reads on any footage.
	const tiled = !!getLook((useEd.getState().project?.sequences.find((s) => s.id === useEd.getState().project!.activeSequence))?.look ?? '').flat;
	const idea = pic.kind === 'idea' ? ideaById(pic.id) : undefined;
	const lib = pic.kind === 'item' ? null : idea ? { component: 'IdeaPicture', props: ideaProps(idea, tiled ? {} : { card: 'none' }), name: idea.words[0] } as { component: string; props: Record<string, unknown>; name: string; error?: string } : await fetch('/api/v2/library', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir, kind: pic.kind, id: pic.id, ink: pic.kind === 'icon' && tiled }) }).then((x) => x.json()).catch((e) => ({ error: String(e) })) as { component: string; props: Record<string, unknown>; name: string; error?: string };
	if (lib?.error) { useEd.setState({ status: `Couldn't add it: ${lib.error}` }); return; }
	const takes = (await soundsOf(dir)).mark, st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0], item = pic.kind === 'item' ? p?.items.find((i) => i.id === pic.id) : undefined;
	if (!p || !seq || (pic.kind === 'item' && !item?.path)) return;
	const first = said[0], last = said[said.length - 1], before = placeWords(st.words, seq, p.items).filter((w) => w.end <= first.start + 0.01).pop();
	const at = Math.max(0, before && /[.!?]$/.test(before.text) ? before.end : 0, first.start - 0.5), len = Math.max(1.5, last.end + 1.2 - at);
	const box = pictureBox(seq, item?.width && item.height ? item.width / item.height : 1, 0.58);
	const content = lib ? componentContent(lib.component, { ...lib.props, ...(pic.kind === 'icon' && tiled ? { card: 'light' } : {}) }, box, 'screen') : componentContent('PopImage', { src: item!.path, rounded: true }, box, 'screen');
	const tr = pickTrack(p, seq, at, len, 'screen'), ops: SeqOp[] = [...tr.ops, { op: 'add_clip', track: tr.track, at, duration: len, name: `Picture · ${said.map((x) => x.text).join(' ').replace(/[.,!?;:]+$/, '').slice(0, 40)}`, component: content, why: 'a picture on the word' } as SeqOp];
	if (takes?.length) { const now = applySeqOps(p, ops, 'user').project.sequences.find((x) => x.id === seq.id)!, au = pickAudioTrack(now, at, takes[0].duration); ops.push(...au.ops, { op: 'add_clip', track: au.track, at, duration: takes[0].duration, itemId: takes[0].itemId, name: 'mark', audioType: 'sfx', effects: [{ type: 'volume', params: { level: (ROLE_DB.mark ?? 0) - 5 } }], why: 'a picture on the word' } as unknown as SeqOp); }
	const notes = await st.run(ops, 'Picture on the word'), id = notes.find((n) => n.ok && n.id && (n.op as { op: string }).op === 'add_clip')?.id;
	if (id) useEd.setState({ selection: [id] });
	useEd.getState().seek(first.start);
}
