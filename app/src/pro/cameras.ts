/** Commands for several cameras: make a set of clips, switch while it plays, or let the sound choose. */
import { activeSequence, type Clip } from '@cls/engine/src/seq/schema';
import { apartOps, arrange, bySound, cameraOps, camerasAt, hasCameras, switchOps } from '../../shared/cameras';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { peaksOf } from './panels/media';
import { matchAll } from './soundTools';
import { findClip, reason, useEd } from './store';

const S = () => useEd.getState(), say = (status: string) => useEd.setState({ status });
export const camerasHere = (): boolean => { const p = S().project; return !!p && camerasAt(activeSequence(p), S().time).length > 1; };
export const anyCameras = (): boolean => { const p = S().project; return !!p && hasCameras(activeSequence(p)); };

/** Clip > Use as Cameras: matches them by their sound, lays them over each other, and shows the panel. */
export async function useAsCameras(): Promise<void> {
	const st = S(), p = st.project, seq = p && activeSequence(p); if (!st.dir || !p || !seq) return;
	const video = (ids: readonly string[]) => ids.map((id) => findClip(seq, id)).filter((c) => c?.track.kind === 'video' && p.items.find((i) => i.id === c.clip.itemId)?.kind === 'video').map((c) => c!), chosen = [...new Map(video(st.selection).map((c) => [c.clip.id, c])).values()].sort((a, b) => seq.videoTracks.indexOf(a.track) - seq.videoTracks.indexOf(b.track) || a.clip.start - b.clip.start).map((c) => c.clip);
	if (chosen.length < 2) return say('Select the clips of two or more cameras first');
	if (chosen.length > 9) return say('Nine cameras at most');
	say('Listening to where the cameras belong…');
	try {
		const ops: SeqOp[] = apartOps(seq, chosen); let now = p; const go = (o: SeqOp[]) => { const r = applySeqOps(now, o), bad = r.notes.find((n) => !n.ok); if (bad) throw new Error(bad.message); now = r.project; };
		go(ops); const again = (c: Clip) => findClip(activeSequence(now), c.id)!.clip, m = await matchAll(now, chosen.map((c) => c.id)); ops.push(...m.ops); go(m.ops);
		const tags = cameraOps(activeSequence(now), chosen.map(again)); ops.push(...tags); await st.run(ops, 'Use as cameras'); st.show('cameras');
		// The panel shows what is at the playhead, so it goes to where all of them run.
		{ const q = S().project!, s = activeSequence(q), set = chosen.map((c) => findClip(s, c.id)!.clip); if (camerasAt(s, S().time).length < chosen.length) S().seek(Math.max(...set.map((c) => c.start))); }
		say(m.not.length ? `${chosen.length} cameras. By their sound these could not be matched, so they stay where they lay: ${m.not.join(', ')}` : `${chosen.length} cameras. Press 1 to ${chosen.length} to cut to one, also while it plays`);
	} catch (e) { say(reason(e)); }
}
/** The keys 1 to 9 and the pictures in the panel. */
export async function switchCamera(n: number, whole = false): Promise<void> {
	const st = S(), p = st.project; if (!p) return; const seq = activeSequence(p), ops = switchOps(p, seq.id, st.time, n, whole);
	if (ops.length) await st.run(ops, `Camera ${n}`);
}
export async function letSoundChoose(): Promise<void> {
	const st = S(), p = st.project; if (!st.dir || !p) return; const seq = activeSequence(p), here = camerasAt(seq, st.time); if (here.length < 2) return say('Put the playhead where the cameras are');
	try {
		const set = here[0].set, clips = seq.videoTracks.flatMap((t) => t.clips).filter((c) => c.meta.camera?.startsWith(`${set}/`)), of = (n: number) => clips.filter((c) => c.meta.camera === `${set}/${n}`), from = Math.max(...here.map((a) => Math.min(...of(a.n).map((c) => c.start)))), to = Math.min(...here.map((a) => Math.max(...of(a.n).map((c) => c.start + c.duration)))), step = 0.1;
		const levels = (await Promise.all(here.map(async (a) => { const it = p.items.find((i) => i.id === a.clip.itemId); if (!it?.path || !it.hasAudio) return null; const pk = await peaksOf(st.dir!, it.path), k = pk.rate * step; return { n: a.n, level: Array.from({ length: Math.max(0, Math.floor((to - from) / step)) }, (_, i) => { const s = (a.clip.srcIn + (from + i * step - a.clip.start) * a.clip.speed) * pk.rate; let v = 0; for (let j = 0; j < k; j++) v += pk.peaks[Math.round(s + j)] ?? 0; return v / k; }) }; }))).filter((l) => !!l);
		if (levels.length < 2) return say('Only one of these cameras has a sound');
		const list = bySound(levels, step, from), ops = arrange(p, seq.id, list, to); if (!ops.length) return say('The sound would not change anything');
		await st.run(ops, 'Cameras by sound'); say(list.length < 2 ? 'One camera is loudest all the time, so it stays' : `${list.length} shots, whoever speaks. Change one with Alt and its number`);
	} catch (e) { say(reason(e)); }
}
