/** Commands that listen first: match recordings by their sound, mark the beats of a song, set what a voice needs. */
import { activeSequence, allTracks, type Clip, type Item, type Project, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { beatMarks, beatOps, cutsToBeats, matchOps, voiceOps, voiceWords, type VoiceNeeds } from '../../shared/sound-help';
import { applySeqOps, type SeqOp } from '../../shared/seqops';
import { post2, reason, useEd } from './store';

const S = () => useEd.getState(), say = (status: string) => useEd.setState({ status });
interface Heard { clip: Clip; track: Track; item: Item }
/** The clips of the selection that can be heard: of a picture and its sound, the sound. */
function heard(seq: Sequence, ids: readonly string[]): Heard[] {
	const items = new Map(S().project!.items.map((i) => [i.id, i])), out: Heard[] = [], links = new Set<string>();
	const all = allTracks(seq).flatMap((track) => track.clips.map((clip) => ({ clip, track, item: items.get(clip.itemId ?? '')! }))).filter((c) => c.item?.path && (c.item.kind === 'audio' || (c.item.kind === 'video' && c.item.hasAudio)) && ids.includes(c.clip.id)).sort((a, b) => Number(b.track.kind === 'audio') - Number(a.track.kind === 'audio'));
	for (const c of all) { const l = c.clip.linkId; if (l && links.has(l)) continue; if (l) links.add(l); out.push(c); }
	return out;
}
const stretch = (c: Heard) => ({ path: c.item.path!, from: c.clip.srcIn, seconds: c.clip.duration * c.clip.speed });

/** The changes that lay recordings over each other by what is heard in them. `not`: those in which nothing in common was heard. */
export async function matchAll(p: Project, ids: readonly string[]): Promise<{ ops: SeqOp[]; not: string[]; tried: number }> {
	const dir = S().dir!, seq = activeSequence(p), list = heard(seq, [...ids, ...allTracks(seq).flatMap((t) => t.clips).filter((c) => c.linkId && ids.some((id) => allTracks(seq).some((t) => t.clips.some((x) => x.id === id && x.linkId === c.linkId)))).map((c) => c.id)]).sort((a, b) => b.clip.duration - a.clip.duration), [ref, ...others] = list;
	if (list.some((c) => Math.abs(c.clip.speed - 1) > 1e-6 || c.clip.reverse)) throw new Error('Set the speed of these clips to 100 % first');
	const has = (id: string) => list.some((c) => c.clip.id === id || (!!c.clip.linkId && allTracks(seq).some((t) => t.clips.some((x) => x.id === id && x.linkId === c.clip.linkId))));
	let now = p; const ops: SeqOp[] = [], not = ids.filter((id) => !has(id)).map((id) => allTracks(seq).flatMap((t) => t.clips).find((c) => c.id === id)?.name ?? id); // (without a sound there is nothing to go by)
	const found = await Promise.all(others.map((o) => post2<{ offset: number; sure: number } | null>('/api/v2/sound/match', { dir, a: stretch(ref), b: stretch(o) })));
	for (const [i, o] of others.entries()) {
		const m = found[i]; if (!m || m.sure < 1) { not.push(o.clip.name || o.item.name); continue; }
		const mine = matchOps(seq, ref.clip, o.clip, m.offset, o.item.duration ?? undefined); if (!mine.length) continue;
		const r = applySeqOps(now, mine), bad = r.notes.find((n) => !n.ok); if (bad) throw new Error(bad.message); now = r.project; ops.push(...mine);
	}
	return { ops, not, tried: others.length };
}
/** Clip > Match by Sound: the longest stays, the others move until everybody says the same thing at the same time. */
export async function matchBySound(): Promise<void> {
	const st = S(), p = st.project, seq = p && activeSequence(p); if (!st.dir || !p || !seq) return;
	if (heard(seq, st.selection).length < 2) return say('Select two or more recordings of the same moment first, for example the screen and the camera');
	say('Listening to where they say the same…');
	try {
		const { ops, not, tried } = await matchAll(p, st.selection); if (ops.length) await st.run(ops, 'Match by sound');
		say(not.length === tried ? 'Nothing in common was heard. Are they of the same moment?' : `${ops.length ? 'They lie on each other now' : 'They lay on each other already'}${not.length ? `. Not matched: ${not.join(', ')}` : ''}`);
	} catch (e) { say(reason(e)); }
}

/** The song that is meant: a selected sound, or the longest one marked as music. */
const songOf = (seq: Sequence): Heard | undefined => heard(seq, S().selection)[0] ?? heard(seq, seq.audioTracks.filter((t) => !t.muted).flatMap((t) => t.clips).filter((c) => c.meta.audioType === 'music').map((c) => c.id)).sort((a, b) => b.clip.duration - a.clip.duration)[0];
export const hasBeats = (): boolean => { const p = S().project; return !!p && beatMarks(activeSequence(p)).length > 0; };
export async function markBeats(): Promise<void> {
	const st = S(), dir = st.dir, p = st.project, seq = p && activeSequence(p), song = seq && songOf(seq); if (!dir || !seq) return;
	if (!song) return say('Select the music on the timeline first');
	say('Listening for the beat…');
	try {
		const b = await post2<{ bpm: number; beats: number[]; first: number } | null>('/api/v2/sound/beats', { dir, ...stretch(song) });
		if (!b) return say('No steady beat was heard in it');
		const ops = beatOps(seq, song.clip, b.beats, b.first); await st.run(ops, 'Mark the beats');
		say(`${Math.round(b.bpm)} beats a minute. Clips snap to the marks now; Sequence > Move Cuts to the Beat does it for all of them`);
	} catch (e) { say(reason(e)); }
}
export async function clearBeats(): Promise<void> { const p = S().project; if (p) await S().run(beatMarks(activeSequence(p)).map((m) => ({ op: 'remove_marker', id: m.id })), 'Take the beats away'); }
export async function moveCutsToBeat(): Promise<void> {
	const st = S(), p = st.project; if (!p) return;
	const { ops, cuts } = cutsToBeats(activeSequence(p), st.selection);
	if (!cuts) return say('There is no cut near a beat. Put clips next to each other, over the marked beats');
	if (ops.length) await st.run(ops, 'Cuts to the beat');
	say(ops.length ? `${ops.length === 1 ? 'One cut is' : `${ops.length} cuts are`} on the beat now` : 'All cuts are on the beat already');
}

/** Sound panel > Listen and set. Returns what was found, in words. */
export async function cleanVoice(ids: readonly string[]): Promise<string> {
	const st = S(), p = st.project, seq = p && activeSequence(p), list = seq ? heard(seq, ids) : []; if (!st.dir || !seq || !list.length) throw new Error('There is no recording in this clip.');
	// Clips cut from one recording have the same faults: the longest speaks for all of them.
	const one = [...list].sort((a, b) => b.clip.duration - a.clip.duration)[0], n = await post2<VoiceNeeds | null>('/api/v2/sound/voice', { dir: st.dir, ...stretch(one) });
	if (!n) throw new Error('This is too short or too quiet to judge.');
	const bad = (await st.run(voiceOps(list.map((c) => c.clip), n), 'Clean the voice')).find((x) => !x.ok); if (bad) throw new Error(bad.message);
	return voiceWords(n);
}
