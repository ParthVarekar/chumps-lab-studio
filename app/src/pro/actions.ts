/**
 * Premiere's editing commands, built on the v2 ops. Each one reads the editor state (playhead, selection, targeted
 * tracks, source patching, In/Out) the way Premiere does and sends one batch of ops.
 */
import { activeSequence, allTracks, type Clip, type Item, type Sequence, type Track } from '@cls/engine/src/seq/schema';
import { clipsAt, editPoints, seqDuration, type SeqOp } from '../../shared/seqops';
import { findClip, itemById, seqNow, useEd } from './store';
import { ask } from './ui';
import { nextTrackId } from './quick';

const S = () => useEd.getState();
const fpsOf = (s: Sequence) => s.fps;
const snapF = (t: number, fps: number) => Math.round(t * fps) / fps;
const say = (status: string) => useEd.setState({ status });
const defTrans = (kind: 'video' | 'audio') => { try { return localStorage.getItem(`cls.defTrans.${kind}`) ?? (kind === 'video' ? 'cross_dissolve' : 'constant_power'); } catch { return kind === 'video' ? 'cross_dissolve' : 'constant_power'; } };

/** Tracks the command acts on: targeted ones, or all unlocked ones when nothing is targeted. */
export function targetTracks(seq: Sequence): Track[] {
	const t = S().targets;
	const list = allTracks(seq).filter((tr) => t.includes(tr.id) && !tr.locked);
	return list.length ? list : allTracks(seq).filter((tr) => !tr.locked);
}

// ------------------------------------------------------------------ source → sequence (three- and four-point edits)
export function sourceMarks(it: Item) {
	const len = it.duration ?? (it.kind === 'image' || it.kind === 'color' || it.kind === 'adjustment' || it.kind === 'black' || it.kind === 'transparent' ? 5 : 5);
	return { srcIn: it.inPoint, srcOut: it.outPoint, len };
}

export async function editFromSource(mode: 'insert' | 'overwrite', opts: { itemId?: string; videoOnly?: boolean; audioOnly?: boolean; at?: number; fit?: 'speed' | 'head' | 'tail' | 'ignoreIn' | 'ignoreOut' } = {}) {
	const st = S();
	const seq = seqNow();
	const it = itemById(st.project, opts.itemId ?? st.sourceItem);
	if (!seq || !it) return say('Open a clip in the Source Monitor first (double-click it in the Project panel)');
	const { len } = sourceMarks(it);
	let srcIn = it.inPoint ?? 0;
	let srcOut = it.outPoint ?? len;
	const seqIn = opts.at ?? seq.inPoint;
	const seqOut = opts.at !== undefined ? null : seq.outPoint;
	let at = seqIn ?? st.time;
	let speed = 1;
	const srcMarked = it.inPoint !== null || it.outPoint !== null;
	if (seqIn !== null && seqOut !== null && seqOut > seqIn) {
		const seqLen = seqOut - seqIn;
		if (it.inPoint !== null && it.outPoint !== null && Math.abs(srcOut - srcIn - seqLen) > 0.5 / seq.fps) {
			// four-point edit with different durations: Premiere asks (Fit Clip)
			if (!opts.fit) { useEd.setState({ dialog: 'fit-clip', fitClip: { srcIn, srcOut, seqIn, seqOut, itemId: it.id, mode } }); return; }
			if (opts.fit === 'speed') speed = (srcOut - srcIn) / seqLen;
			else if (opts.fit === 'head') srcIn = srcOut - seqLen;
			else if (opts.fit === 'tail') srcOut = srcIn + seqLen;
			else if (opts.fit === 'ignoreOut') { /* three-point from seqIn */ }
			else if (opts.fit === 'ignoreIn') at = seqOut - (srcOut - srcIn);
		} else if (it.outPoint !== null && it.inPoint === null) { srcIn = Math.max(0, srcOut - seqLen); }
		else srcOut = srcIn + seqLen; // reverse three-point: fill the marked sequence range
	} else if (seqIn === null && seqOut !== null) at = seqOut - (srcOut - srcIn); // back-timed
	if (it.duration) { srcIn = Math.max(0, srcIn); srcOut = Math.min(it.duration, srcOut); }
	if (srcOut - srcIn < 1 / seq.fps) return say('Nothing between the In and Out marks');
	const videoTrack = opts.audioOnly || st.patchOffV || it.kind === 'audio' ? null : st.patchV ?? seq.videoTracks[0].id;
	const audioTrack = opts.videoOnly || st.patchOffA ? null : st.patchA ?? seq.audioTracks[0].id;
	const op: SeqOp = { op: 'place', itemId: it.id, at: Math.max(0, at), mode, srcIn, srcOut, video: videoTrack, audio: audioTrack, speed: speed !== 1 ? speed : undefined };
	if (!(it.kind === 'video' || it.kind === 'audio')) { Object.assign(op, { srcIn: 0, srcOut: undefined, duration: srcMarked ? srcOut - srcIn : 5 }); }
	const notes = await st.run([op, ...(seq.inPoint !== null || seq.outPoint !== null ? [{ op: 'set_in_out', in: null, out: null } as SeqOp] : [])], `${mode === 'insert' ? 'Insert' : 'Overwrite'} ${it.name}`);
	const n = notes[0];
	if (n?.ok) { const ns = seqNow()!; const c = n.id ? findClip(ns, n.id) : null; if (c) st.seek(c.clip.start + c.clip.duration); }
}

// ------------------------------------------------------------------ remove
export async function liftExtract(kind: 'lift' | 'extract') {
	const seq = seqNow();
	if (!seq) return;
	if (seq.inPoint === null || seq.outPoint === null || seq.outPoint <= seq.inPoint) return say('Mark an In (I) and an Out (O) in the sequence first');
	const tracks = S().targets.filter((id) => allTracks(seq).some((t) => t.id === id && !t.locked));
	await S().run([{ op: kind, from: seq.inPoint, to: seq.outPoint, tracks: tracks.length ? tracks : undefined }, { op: 'set_in_out', in: null, out: null }], kind === 'lift' ? 'Lift' : 'Extract');
	S().seek(seq.inPoint);
}

export async function deleteSelection(ripple: boolean) {
	const st = S();
	if (st.selectedTransition) { await st.run([{ op: 'set_transition', id: st.selectedTransition.clipId, side: st.selectedTransition.side, type: null }]); useEd.setState({ selectedTransition: null }); return; }
	if (st.selectedMarker) { await st.run([{ op: 'remove_marker', id: st.selectedMarker }]); useEd.setState({ selectedMarker: null }); return; }
	if (!st.selection.length) {
		if (ripple) { // ripple delete a gap under the playhead on the first targeted track
			const seq = seqNow();
			const t = seq ? targetTracks(seq)[0] : null;
			if (t) await st.run([{ op: 'close_gap', track: t.id, at: st.time }]);
		}
		return;
	}
	await st.run([{ op: 'delete', ids: st.selection, ripple, alone: true }], ripple ? 'Ripple Delete' : 'Clear');
	useEd.setState({ selection: [] });
}

// ------------------------------------------------------------------ cut and trim at the playhead
export async function addEdit(allTracksToo = false) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const at = snapF(st.time, seq.fps);
	if (allTracksToo) return void st.run([{ op: 'razor', at }], 'Add Edit to All Tracks');
	if (st.selection.length) {
		const under = st.selection.filter((id) => { const f = findClip(seq, id); return f && f.clip.start < at && f.clip.start + f.clip.duration > at; });
		if (under.length) return void st.run([{ op: 'razor', at, ids: under, alone: true }], 'Add Edit');
	}
	await st.run([{ op: 'razor', at, tracks: targetTracks(seq).map((t) => t.id) }], 'Add Edit');
}

/** Q / W: ripple trim the previous (Q) or next (W) edit to the playhead on the targeted tracks; ctrl+alt = no ripple. */
export async function trimToPlayhead(side: 'prev' | 'next', ripple = true) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const t = snapF(st.time, seq.fps);
	const tracks = targetTracks(seq);
	const ops: SeqOp[] = [];
	const done = new Set<string>();
	for (const tr of tracks) {
		const c = tr.clips.find((k) => k.start < t - 1e-4 && k.start + k.duration > t + 1e-4);
		if (!c || done.has(c.id)) continue;
		done.add(c.id);
		if (side === 'prev') ops.push({ op: 'trim', id: c.id, edge: 'in', delta: t - c.start, ripple, alone: true });
		else ops.push({ op: 'trim', id: c.id, edge: 'out', delta: t - (c.start + c.duration), ripple, alone: true });
	}
	if (!ops.length) return say('No clip under the playhead on the targeted tracks');
	await st.run(ops, side === 'prev' ? 'Ripple Trim Previous Edit to Playhead' : 'Ripple Trim Next Edit to Playhead');
	if (side === 'prev' && ripple) {
		const first = seqNow() && ops[0].op === 'trim' ? findClip(seqNow()!, (ops[0] as { id: string }).id) : null;
		if (first) st.seek(first.clip.start);
	}
}

/** E: extend the selected edit point (or the nearest edit on the targeted tracks) to the playhead. */
export async function extendEdit() {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const t = st.time;
	const ops: SeqOp[] = [];
	const edits = st.edits.length ? st.edits : st.selection.map((id) => { const f = findClip(seq, id); return f ? { clipId: id, edge: (Math.abs(f.clip.start - t) < Math.abs(f.clip.start + f.clip.duration - t) ? 'in' : 'out') as 'in' | 'out' } : null; }).filter(Boolean) as { clipId: string; edge: 'in' | 'out' }[];
	for (const e of edits) { const f = findClip(seq, e.clipId); if (f) ops.push({ op: 'trim', id: e.clipId, edge: e.edge, delta: e.edge === 'in' ? t - f.clip.start : t - (f.clip.start + f.clip.duration), alone: true }); }
	if (!ops.length) return say('Select an edit point or a clip first');
	await st.run(ops, 'Extend Edit');
}

// ------------------------------------------------------------------ clipboard
export function copySelection(cut = false) {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.selection.length) return;
	const clips = st.selection.map((id) => findClip(seq, id)).filter(Boolean) as { track: Track; clip: Clip }[];
	const t0 = Math.min(...clips.map((c) => c.clip.start));
	useEd.setState({ clipboard: { t0, clips: clips.map(({ track, clip }) => ({ kind: track.kind, trackIndex: (track.kind === 'video' ? seq.videoTracks : seq.audioTracks).indexOf(track), clip: structuredClone(clip) })) }, status: `${cut ? 'Cut' : 'Copied'} ${clips.length} clip${clips.length > 1 ? 's' : ''}` });
	if (cut) void st.run([{ op: 'delete', ids: st.selection, alone: true }], 'Cut');
}

export async function paste(insert = false) {
	const st = S();
	const seq = seqNow();
	const cb = st.clipboard;
	if (!seq || !cb) return;
	// Premiere pastes onto the lowest targeted track of each kind, keeping the copied layout above it
	const lowV = seq.videoTracks.findIndex((t) => st.targets.includes(t.id));
	const lowA = seq.audioTracks.findIndex((t) => st.targets.includes(t.id));
	const minV = Math.min(...cb.clips.filter((c) => c.kind === 'video').map((c) => c.trackIndex), Infinity);
	const minA = Math.min(...cb.clips.filter((c) => c.kind === 'audio').map((c) => c.trackIndex), Infinity);
	// Clips that would need tracks above the last one get them: put onto the same track they would overwrite each other.
	const more: SeqOp[] = [], made: Record<'video' | 'audio', string[]> = { video: [], audio: [] };
	const clips = cb.clips.map((c) => {
		const list = c.kind === 'video' ? seq.videoTracks : seq.audioTracks, base = c.kind === 'video' ? (lowV >= 0 ? lowV : 0) - minV : (lowA >= 0 ? lowA : 0) - minA, idx = Math.max(0, c.trackIndex + base);
		while (idx >= list.length + made[c.kind].length) { made[c.kind].push(nextTrackId(seq, c.kind, made[c.kind])); more.push({ op: 'add_track', kind: c.kind }); }
		return { track: list[idx]?.id ?? made[c.kind][idx - list.length], clip: { ...c.clip, start: st.time + (c.clip.start - cb.t0) } as unknown as Record<string, unknown> };
	});
	const notes = await st.run([...more, { op: 'add_clips', clips, mode: insert ? 'insert' : 'overwrite' }], insert ? 'Paste Insert' : 'Paste');
	const ids = notes.at(-1)?.ids ?? [];
	if (ids.length) { useEd.setState({ selection: ids }); const end = Math.max(...cb.clips.map((c) => c.clip.start + c.clip.duration)) - cb.t0; st.seek(st.time + end); }
}

export async function duplicate() {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.selection.length) return;
	const clips = st.selection.map((id) => findClip(seq, id)).filter(Boolean) as { track: Track; clip: Clip }[];
	const t1 = Math.max(...clips.map((c) => c.clip.start + c.clip.duration)), t0 = Math.min(...clips.map((c) => c.clip.start));
	const notes = await st.run([{ op: 'add_clips', clips: clips.map(({ track, clip }) => ({ track: track.id, clip: { ...clip, start: clip.start + (t1 - t0) } as unknown as Record<string, unknown> })), mode: 'overwrite' }], 'Duplicate');
	if (notes[0]?.ids) useEd.setState({ selection: notes[0].ids });
}

export async function pasteAttributes() {
	const st = S();
	const cb = st.clipboard;
	if (!cb || !st.selection.length) return say('Copy a clip, select others, then Paste Attributes');
	const src = cb.clips[0].clip;
	const seq = seqNow()!;
	if (!findClip(seq, src.id)) return say('The copied clip is no longer in the sequence');
	await st.run([{ op: 'paste_attributes', from: src.id, to: st.selection.filter((id) => id !== src.id), scaleKeyframes: true }], 'Paste Attributes');
}

// ------------------------------------------------------------------ nudge, slip, slide by frames
export async function nudge(frames: number, kind: 'move' | 'slip' | 'slide' = 'move') {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.selection.length) return;
	const d = frames / seq.fps;
	if (kind === 'move') await st.run([{ op: 'move', ids: st.selection, delta: d, alone: true }], `Nudge ${frames > 0 ? '+' : ''}${frames}`);
	else await st.run(st.selection.filter((id, i, a) => { const f = findClip(seq, id); return f && !a.slice(0, i).some((o) => { const g = findClip(seq, o); return g && g.clip.linkId && g.clip.linkId === f.clip.linkId; }); }).map((id) => ({ op: kind, id, delta: d } as SeqOp)), kind === 'slip' ? 'Slip' : 'Slide');
}

// ------------------------------------------------------------------ navigation
export function goToEdit(dir: 1 | -1, anyTrack = false) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const pts = editPoints(seq, anyTrack ? undefined : targetTracks(seq).map((t) => t.id));
	const t = st.time;
	const next = dir > 0 ? pts.find((p) => p > t + 1e-3) : [...pts].reverse().find((p) => p < t - 1e-3);
	if (next !== undefined) st.seek(next);
}
export function goToMarker(dir: 1 | -1) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const t = st.time;
	const m = dir > 0 ? seq.markers.find((k) => k.at > t + 1e-3) : [...seq.markers].reverse().find((k) => k.at < t - 1e-3);
	if (m) { st.seek(m.at); useEd.setState({ selectedMarker: m.id }); }
}
export function step(frames: number) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	if (st.focus === 'source' && st.sourceItem) { st.seekSource(Math.max(0, st.sourceTime + frames / seq.fps)); return; }
	st.seek(Math.max(0, st.time + frames / seq.fps));
}

// ------------------------------------------------------------------ marks and markers
export async function markIn(which: 'in' | 'out', clear = false) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	if (st.focus === 'source' && st.sourceItem) {
		const it = itemById(st.project, st.sourceItem);
		if (!it) return;
		await st.run([{ op: 'set_item', id: it.id, [which === 'in' ? 'inPoint' : 'outPoint']: clear ? null : snapF(st.sourceTime, seq.fps) } as SeqOp], `Source ${which === 'in' ? 'In' : 'Out'}`);
		return;
	}
	await st.run([{ op: 'set_in_out', [which]: clear ? null : snapF(st.time, fpsOf(seq)) } as SeqOp], `Mark ${which === 'in' ? 'In' : 'Out'}`);
}
export async function clearInOut() {
	const st = S();
	if (st.focus === 'source' && st.sourceItem) return void st.run([{ op: 'set_item', id: st.sourceItem, inPoint: null, outPoint: null }], 'Clear Source In and Out');
	await st.run([{ op: 'set_in_out', in: null, out: null }], 'Clear In and Out');
}
/** X: In/Out around the clip under the playhead on the targeted tracks (or the selection). */
export async function markClip() {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	let span: [number, number] | null = null;
	if (st.selection.length) { const cs = st.selection.map((id) => findClip(seq, id)!).filter(Boolean); span = [Math.min(...cs.map((c) => c.clip.start)), Math.max(...cs.map((c) => c.clip.start + c.clip.duration))]; }
	else { const under = clipsAt(seq, st.time, targetTracks(seq).map((t) => t.id))[0]; if (under) span = [under.clip.start, under.clip.start + under.clip.duration]; }
	if (!span) return say('No clip under the playhead');
	await st.run([{ op: 'set_in_out', in: span[0], out: span[1] }], 'Mark Clip');
}
export async function addMarker() {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const notes = await st.run([{ op: 'add_marker', at: st.time }], 'Add Marker');
	if (notes[0]?.id) useEd.setState({ selectedMarker: notes[0].id });
}
export async function clearMarker(all = false) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	if (all) return void st.run([{ op: 'remove_marker', id: 'all' }], 'Clear All Markers');
	const m = st.selectedMarker ? seq.markers.find((k) => k.id === st.selectedMarker) : seq.markers.find((k) => Math.abs(k.at - st.time) < 0.5 / seq.fps);
	if (m) await st.run([{ op: 'remove_marker', id: m.id }], 'Clear Marker');
}

// ------------------------------------------------------------------ selection
export function selectAtPlayhead() {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const ids = clipsAt(seq, st.time, targetTracks(seq).map((t) => t.id)).map((c) => c.clip.id);
	st.select(ids);
}
export function selectAll() { const seq = seqNow(); if (seq) useEd.setState({ selection: allTracks(seq).filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id)) }); }
export function trackSelectFrom(trackId: string | null, t: number, backward = false) {
	const seq = seqNow();
	if (!seq) return;
	const tracks = allTracks(seq).filter((x) => !x.locked && (!trackId || x.id === trackId));
	const ids = tracks.flatMap((tr) => tr.clips.filter((c) => (backward ? c.start < t : c.start + c.duration > t)).map((c) => c.id));
	useEd.getState().select(ids);
}

// ------------------------------------------------------------------ clip commands
export async function renameClip(id: string) {
	const seq = seqNow(), c = seq && findClip(seq, id)?.clip, name = c ? await ask('Rename the clip', c.name, { ok: 'Rename' }) : null;
	if (c && name && name !== c.name) await S().run([{ op: 'set_clip', id, name, alone: true }], 'Rename');
}
export async function toggleEnable() {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.selection.length) return;
	const first = findClip(seq, st.selection[0])?.clip;
	if (!first) return;
	await st.run(st.selection.map((id) => ({ op: 'set_clip', id, enabled: !first.enabled, alone: true } as SeqOp)), first.enabled ? 'Disable' : 'Enable');
}
export async function linkToggle() {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.selection.length) return;
	const cs = st.selection.map((id) => findClip(seq, id)?.clip).filter((c) => !!c);
	if (!cs.length) return;
	const linked = cs.every((c) => c.linkId && c.linkId === cs[0].linkId);
	await st.run([linked ? { op: 'unlink', ids: st.selection } : { op: 'link', ids: st.selection }], linked ? 'Unlink' : 'Link');
}
export async function group(on: boolean) {
	const st = S();
	if (!st.selection.length) return;
	await st.run([on ? { op: 'group', ids: st.selection } : { op: 'ungroup', ids: st.selection }], on ? 'Group' : 'Ungroup');
}
export async function nest() {
	const st = S();
	if (!st.selection.length) return say('Select clips to nest');
	const notes = await st.run([{ op: 'nest', ids: st.selection }], 'Nest');
	if (notes[0]?.id) useEd.setState({ selection: [notes[0].id] });
}
export async function applyDefaultTransition(kind: 'video' | 'audio' | 'both') {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const ops: SeqOp[] = [];
	const add = (tr: Track, c: Clip, side: 'in' | 'out') => ops.push({ op: 'set_transition', id: c.id, side, type: defTrans(tr.kind), duration: 1 });
	if (kind === 'both' && st.selection.length) {
		// Shift+D: both ends of every selected clip
		for (const id of st.selection) { const f = findClip(seq, id); if (!f) continue; add(f.track, f.clip, 'in'); if (!f.track.clips.some((k) => Math.abs(k.start - (f.clip.start + f.clip.duration)) < 1e-4)) add(f.track, f.clip, 'out'); }
	} else {
		// Ctrl+D / Ctrl+Shift+D: the edit nearest the playhead on the targeted tracks of that kind
		for (const tr of targetTracks(seq).filter((x) => x.kind === kind)) {
			let best: { c: Clip; side: 'in' | 'out'; d: number } | null = null;
			for (const c of tr.clips) for (const [side, at] of [['in', c.start], ['out', c.start + c.duration]] as const) {
				if (side === 'out' && tr.clips.some((k) => Math.abs(k.start - at) < 1e-4)) continue; // that cut belongs to the next clip's head
				const d = Math.abs(at - st.time);
				if (!best || d < best.d) best = { c, side, d };
			}
			if (best) add(tr, best.c, best.side);
		}
	}
	if (!ops.length) return say('No edit to put a transition on');
	await st.run(ops, 'Apply Default Transition');
}

export async function setSpeed(percent: number, ripple: boolean, reverse?: boolean) {
	const st = S();
	if (!st.selection.length) return;
	await st.run(st.selection.map((id) => ({ op: 'set_clip', id, speed: Math.max(1, percent) / 100, ripple, reverse, alone: true } as SeqOp)), `Speed ${percent}%`);
}
export async function audioGain(db: number, mode: 'set' | 'adjust') {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const ops: SeqOp[] = [];
	for (const id of st.selection) {
		const f = findClip(seq, id);
		if (!f || f.track.kind !== 'audio') continue;
		const cur = Number(f.clip.effects.find((e) => e.type === 'volume')?.params.gain ?? 0);
		ops.push({ op: 'set_param', id, effect: 'volume', param: 'gain', value: mode === 'set' ? db : cur + db });
	}
	if (!ops.length) return say('Select audio clips first');
	await st.run(ops, `Audio Gain ${db} dB`);
}
export async function clipVolume(db: number) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const ops: SeqOp[] = [];
	for (const id of st.selection) {
		const f = findClip(seq, id);
		if (!f || f.track.kind !== 'audio') continue;
		const v = f.clip.effects.find((e) => e.type === 'volume')?.params.level;
		const cur = typeof v === 'number' ? v : 0;
		ops.push({ op: 'set_param', id, effect: 'volume', param: 'level', value: Math.round((cur + db) * 10) / 10, at: st.time });
	}
	if (ops.length) await st.run(ops, `Clip volume ${db > 0 ? '+' : ''}${db} dB`);
}

export function matchFrame() {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	const under = clipsAt(seq, st.time, targetTracks(seq).map((t) => t.id)).find((c) => c.clip.itemId);
	if (!under) return say('No clip with media under the playhead');
	const { clip } = under, into = (st.time - clip.start) * clip.speed;
	st.openSource(clip.itemId!, clip.reverse ? clip.srcIn + clip.duration * clip.speed - into : clip.srcIn + into);
}
export function reverseMatchFrame() {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.sourceItem) return;
	for (const t of allTracks(seq)) for (const c of t.clips) if (c.itemId === st.sourceItem) {
		const into = (st.sourceTime - c.srcIn) / c.speed;
		if (into >= 0 && into < c.duration) { st.seek(c.start + into); return; }
	}
	say('That frame is not in this sequence');
}

// ------------------------------------------------------------------ zoom
/** Pixels a second: from hours in one view to single frames. */
export const clampZoom = (z: number) => Math.min(2000, Math.max(0.05, z));
export function zoomTimeline(f: number | 'fit', width?: number) {
	const st = S();
	const seq = seqNow();
	if (!seq) return;
	if (f === 'fit') { useEd.setState({ zoom: clampZoom(((width ?? 900) - 40) / Math.max(5, seqDuration(seq))), scrollX: 0 }); return; }
	const z = clampZoom(st.zoom * f);
	const anchorPx = st.time * st.zoom - st.scrollX;
	useEd.setState({ zoom: z, scrollX: Math.max(0, st.time * z - anchorPx) });
}

// ------------------------------------------------------------------ project items
export async function newSyntheticItem(kind: 'adjustment' | 'color' | 'black' | 'transparent', color?: string) {
	const st = S();
	const seq = seqNow();
	if (!seq || !st.project) return;
	let n = st.project.items.length + 1;
	while (st.project.items.some((i) => i.id === `i${n}`)) n++;
	const names = { adjustment: 'Adjustment Layer', color: 'Color Matte', black: 'Black Video', transparent: 'Transparent Video' };
	const notes = await st.run([{ op: 'add_item', item: { id: `i${n}`, name: names[kind], kind, color, width: seq.width, height: seq.height, fps: seq.fps, hasVideo: true, binId: null } }], `New ${names[kind]}`);
	if (notes[0]?.ok) useEd.setState({ itemSelection: [`i${n}`] });
}

export const seqDurationNow = () => { const s = seqNow(); return s ? seqDuration(s) : 0; };
export { activeSequence };
