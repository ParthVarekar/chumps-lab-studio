/** Holding shaky footage still: the shake is measured once (server, `cls_sidecar.steady`), the effect does the rest. */
import { activeSequence, type Clip } from '@cls/engine/src/seq/schema';
import type { SeqOp } from '../../shared/seqops';
import { findClip, post2, reason, useEd } from './store';

/** Measures the shake of a clip's recording: what the clip shows and three seconds around it, so that it can still be made a little longer. */
export async function measureShake(clip: Clip): Promise<string> {
	const { dir, project } = useEd.getState(), it = project?.items.find((i) => i.id === clip.itemId);
	if (!dir || !it?.path || it.kind !== 'video') throw new Error('This works on recordings.');
	const from = Math.max(0, clip.srcIn - 3), to = Math.min(it.duration ?? Infinity, clip.srcIn + clip.duration * clip.speed + 3);
	return (await post2<{ file: string }>('/api/v2/steady', { dir, path: it.path, width: it.width, height: it.height, fps: it.fps ?? 30, from, seconds: to - from })).file;
}
/** Clip > Steady the Camera: on the selected recordings, or off again when they all have it. */
export async function steadyCamera(): Promise<void> {
	const st = useEd.getState(), p = st.project, seq = p && activeSequence(p); if (!seq) return;
	const clips = st.selection.map((id) => findClip(seq, id)).filter((c) => c?.track.kind === 'video' && p.items.find((i) => i.id === c.clip.itemId)?.kind === 'video').map((c) => c!.clip), say = (status: string) => useEd.setState({ status });
	if (!clips.length) return say('Select camera footage on the timeline first');
	const have = (c: Clip) => c.effects.find((e) => e.type === 'steady');
	if (clips.every((c) => have(c)?.params.file)) { await st.run(clips.map((c): SeqOp => ({ op: 'remove_effect', id: c.id, effect: have(c)!.id })), 'Let the camera shake again'); return; }
	try {
		const ops: SeqOp[] = [];
		for (const [i, c] of clips.entries()) {
			say(`Looking at how the camera shakes${clips.length > 1 ? ` (${i + 1} of ${clips.length})` : ''}…`); const file = await measureShake(c), e = have(c);
			ops.push(e ? { op: 'set_param', id: c.id, effect: e.id, param: 'file', value: file } : { op: 'add_effect', ids: [c.id], type: 'steady', index: 0, params: { file } });
		}
		await useEd.getState().run(ops, 'Steady the camera'); say('The camera is steady now. How much is under Properties: Smoothness');
	} catch (e) { say(reason(e)); }
}
