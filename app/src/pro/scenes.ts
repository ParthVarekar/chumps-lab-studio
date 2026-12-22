/** Film scenes from the Effects panel: click a tile, draw a box if it asks for one, and the scene lands on a track of its own with its sounds. */
import { camAt, type CamKey, type R } from '@cls/engine/src/film/stage';
import type { Clip } from '@cls/engine/src/seq/schema';
import { boxPlace, ROLE_DB } from '../../shared/film';
import { placeScene, refreshOps, sceneAt, sceneTile, sourceOf, type SaidWord, type SceneTile } from '../../shared/scenes';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { placeWords } from '../../shared/transcript';
import { pickAudioTrack, pickTrack, type Region } from './quick';
import { useEd } from './store';

type Sounds = Record<string, { itemId: string; duration: number }[]>;
const sets = new Map<string, Sounds>();

/** A box drawn on the monitor, as a place on the picture: inside a framed screen the camera and the window are taken into account. */
function onPicture(host: Clip | null, time: number, r: Region): R {
	const flat = { x: r.x / 100, y: r.y / 100, w: r.w / 100, h: r.h / 100 };
	// The find-it game shows its picture in a fixed frame until the answers come.
	const props = (sourceOf(host ?? ({} as Clip))?.scene.type === 'quiz' ? { slabs: [{ r: { x: 176, y: 172, w: 1568, h: 882 } }], camera: [{ t: 0, dur: 0, x: 960, y: 540, z: 1 }] } : host?.component?.props) as { slabs?: { r: R; crop?: R }[]; camera?: CamKey[] } | undefined, slab = props?.slabs?.[0];
	if (!host || !slab || !props?.camera?.length) return flat;
	const cam = camAt(props.camera, time - host.start), c = slab.crop ?? { x: 0, y: 0, w: 1, h: 1 };
	const px = (v: number) => ((v * 1920 - 960) / cam.z + cam.x - slab.r.x) / slab.r.w, py = (v: number) => ((v * 1080 - 540) / cam.z + cam.y - slab.r.y) / slab.r.h;
	const x0 = px(flat.x), y0 = py(flat.y), x1 = px(flat.x + flat.w), y1 = py(flat.y + flat.h);
	return { x: c.x + x0 * c.w, y: c.y + y0 * c.h, w: (x1 - x0) * c.w, h: (y1 - y0) * c.h };
}

async function put(tile: SceneTile, region?: Region, o: { at?: number; said?: SaidWord[] } = {}) {
	const dir = useEd.getState().dir;
	if (!dir) return;
	if (!sets.has(dir)) {
		const res = await fetch('/api/v2/film/sounds', { method: 'POST', headers: { 'X-Studio': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) }).then((x) => x.json()).catch(() => null) as { sounds?: Sounds } | null;
		if (res?.sounds) sets.set(dir, res.sounds);
	}
	const st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq) return;
	const time = o.at ?? st.time, words = placeWords(st.words, seq, p.items), host = tile.into ? sceneAt(seq, time, tile.into) : null;
	const made = placeScene(p, seq, tile, { time, words, said: o.said, place: region ? boxPlace(onPicture(host, time, region)) : undefined, trackFor: (q, s, at, len) => pickTrack(q, s, at, len, 'screen') });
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
	if (tile.draw) { useEd.getState().seek(at); await sceneClick(tile); } else await put(tile, undefined, { at });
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
	useEd.setState({ quickPick: { kind: 'box', label: 'the place', done: (r) => done(boxPlace(onPicture(clip, useEd.getState().time, r))) }, status: 'Drag a box on the Program Monitor' });
}
/** Every scene brought back in line with the words under it (after moving clips or cutting speech). */
export async function syncScenes() {
	const st = useEd.getState(), p = st.project, seq = p?.sequences.find((s) => s.id === p.activeSequence) ?? p?.sequences[0];
	if (!p || !seq) return;
	const ops = refreshOps(p, seq, placeWords(st.words, seq, p.items), 'all');
	if (ops.length) await st.run(ops, `${ops.length} scene${ops.length > 1 ? 's' : ''} synced to the voice`); else useEd.setState({ status: 'Every scene already follows the voice' });
}

export async function sceneClick(tile: SceneTile) {
	if (!tile.draw) { await put(tile); return; }
	useEd.setState({ quickPick: { kind: 'box', label: tile.label, done: (r) => void put(tile, r) }, status: `Drag a box on the Program Monitor: ${tile.label}` });
}
