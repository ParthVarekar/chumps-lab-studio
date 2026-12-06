/**
 * v1 EDD (beats) → v2 project (tracks), done once when a project is first opened in the new editor.
 *
 *   V1            the beats' footage (consecutive beats of one continuous take become one clip)
 *   V2…           'stage' overlays (labels on the UI), packed so higher z stays on higher tracks
 *   Zoom track    each camera move as an adjustment-layer clip with the Zoom effect (same maths as v1)
 *   …             'screen' overlays (titles, captions, stickers)
 *   Mood track    each mood as an adjustment-layer clip with the Mood effect
 *   A1            the narration; A2… sound effects; then music
 *
 * Probing media (durations, sizes) needs the file system, so the caller passes `probe`.
 */
import type { Beat, Edd, Layer } from '../edd/schema';
import { Project, PROJECT_VERSION, type Clip, type Effect, type Item, type Track } from './schema';

export interface Probe { kind: 'video' | 'audio' | 'image'; duration: number | null; width: number | null; height: number | null; fps: number | null; hasAudio: boolean }
export type ProbeFn = (path: string) => Probe | null;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const isContinuation = (l: Layer) => /^continues /.test(String(l.meta?.reason ?? ''));
const baseId = (id: string) => id.replace(/-b\d+$/, '');
const extKind = (p: string): Probe['kind'] => (/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(p) ? 'image' : /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(p) ? 'audio' : 'video');

export const videoFixed = (): Effect[] => [{ id: 'motion', type: 'motion', enabled: true, params: {} }, { id: 'opacity', type: 'opacity', enabled: true, params: {} }];
export const audioFixed = (levelDb = 0): Effect[] => [{ id: 'volume', type: 'volume', enabled: true, params: levelDb ? { level: r3(levelDb) } : {} }, { id: 'panner', type: 'panner', enabled: true, params: {} }];
export const newTrack = (kind: 'video' | 'audio', n: number): Track => ({ id: `${kind === 'video' ? 'V' : 'A'}${n}`, name: `${kind === 'video' ? 'V' : 'A'}${n}`, kind, clips: [], locked: false, syncLock: true, hidden: false, muted: false, solo: false, volume: 0, height: 0 });

/** Pack spans into lanes. `minLane(span)` lets a caller force order (higher z above every overlapping lower z). */
function pack<T extends { start: number; end: number }>(spans: T[], order: (a: T, b: T) => number, minLane: (s: T, placed: { s: T; lane: number }[]) => number = () => 0): { s: T; lane: number }[] {
	const placed: { s: T; lane: number }[] = [];
	for (const s of [...spans].sort(order)) {
		let lane = minLane(s, placed);
		while (placed.some((p) => p.lane === lane && p.s.start < s.end - 1e-3 && s.start < p.s.end - 1e-3)) lane++;
		placed.push({ s, lane });
	}
	return placed;
}

export function migrateEdd(edd: Edd, name: string, probe: ProbeFn): Project {
	const { width, height, fps } = edd.format;
	const total = edd.beats[edd.beats.length - 1].end;
	const items: Item[] = [];
	const byPath = new Map<string, Item>();
	const itemFor = (path: string): Item => {
		const have = byPath.get(path);
		if (have) return have;
		const p = probe(path);
		const kind = p?.kind ?? extKind(path);
		const it: Item = {
			id: `i${items.length + 1}`, name: path.split('/').pop() ?? path, kind, binId: null, path,
			duration: p?.duration ?? null, width: p?.width ?? null, height: p?.height ?? null, fps: p?.fps ?? null,
			hasAudio: p?.hasAudio ?? kind === 'audio', hasVideo: kind !== 'audio', inPoint: null, outPoint: null, markers: [], created: items.length,
		};
		items.push(it);
		byPath.set(path, it);
		return it;
	};
	let adj: Item | null = null;
	const adjustment = () => adj ?? (adj = (() => { const it: Item = { id: 'adj', name: 'Adjustment Layer', kind: 'adjustment', binId: null, duration: null, width, height, fps, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 999 }; items.push(it); return it; })());
	const mattes = new Map<string, Item>();
	const matte = (color: string) => {
		const have = mattes.get(color);
		if (have) return have;
		const it: Item = { id: `cm${mattes.size + 1}`, name: `Color Matte ${color}`, kind: 'color', color, binId: null, duration: null, width, height, fps, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 500 + mattes.size };
		items.push(it);
		mattes.set(color, it);
		return it;
	};

	// ---- V1: footage
	const v1: Clip[] = [];
	edd.beats.forEach((b: Beat, i) => {
		const dur = b.end - b.start;
		if (b.base.kind === 'color') {
			if (b.meta.reason === 'empty sequence') return;
			v1.push({ id: `v1-${b.id}`, name: 'Color Matte', start: b.start, duration: dur, srcIn: 0, speed: 1, itemId: matte(b.base.color).id, enabled: true, fit: 'fill', effects: videoFixed(), meta: { origin: b.meta.origin, reason: b.intent ?? b.narration?.slice(0, 80) } });
			return;
		}
		const it = itemFor(b.base.src);
		const from = b.base.kind === 'video' ? b.base.from : 0;
		const prev = v1[v1.length - 1];
		// One continuous take across beats becomes one clip (no through edits).
		if (prev && prev.itemId === it.id && it.kind === 'video' && Math.abs(prev.start + prev.duration - b.start) < 1e-3 && Math.abs(prev.srcIn + prev.duration - from) < 1 / fps) {
			prev.duration = r3(prev.duration + dur);
			return;
		}
		v1.push({ id: `v1-${b.id}`, name: it.name, start: b.start, duration: r3(dur), srcIn: r3(from), speed: 1, itemId: it.id, enabled: true, fit: b.base.fit === 'contain' ? 'fit' : 'fill', effects: videoFixed(), meta: { origin: b.meta.origin, reason: b.intent } });
		void i;
	});

	// ---- overlays (layers spanning several beats were split into continuations in v1: join them back)
	interface Span { start: number; end: number; z: number; clip: Clip; space: 'stage' | 'screen' }
	const spans: Span[] = [];
	const seen = new Set<string>();
	for (const b of edd.beats)
		for (const l of b.layers) {
			const root = baseId(l.id);
			if (isContinuation(l) || seen.has(root)) continue;
			seen.add(root);
			const segs = edd.beats.flatMap((bb) => bb.layers.filter((x) => x.id === root || (x.id.startsWith(`${root}-`) && isContinuation(x))).map((x) => ({ beat: bb, layer: x })));
			const first = segs.find((s) => s.layer.id === root) ?? segs[0];
			const last = segs[segs.length - 1];
			const start = first.beat.start + first.layer.enter.at;
			// v1 only draws a layer inside its beats: an exit timed past the last beat's end never shows
			const exitEnd = last.layer.exit ? last.beat.start + last.layer.exit.at + last.layer.exit.durationFrames / fps : Infinity;
			const end = Math.min(last.beat.end, exitEnd);
			const keepExit = exitEnd <= last.beat.end + 1e-3;
			if (end - start < 0.02) continue;
			const L = first.layer;
			const text = String(L.props.text ?? L.props.label ?? L.props.title ?? (L.component === 'Generated' ? (L.props.spec as { name?: string } | undefined)?.name ?? '' : ''));
			const clip: Clip = {
				id: root, name: `${L.component}${text ? ` · ${text.replace(/\s+/g, ' ').slice(0, 40)}` : ''}`, start: r3(start), duration: r3(end - start), srcIn: 0, speed: 1,
				component: {
					component: L.component, props: L.props, box: { x: L.box.x, y: L.box.y, w: L.box.w, h: L.box.h, rotation: L.box.rotation ?? 0 }, space: L.space,
					enter: { preset: L.enter.preset, direction: L.enter.direction, durationFrames: L.enter.durationFrames },
					exit: last.layer.exit && keepExit ? { preset: last.layer.exit.preset, durationFrames: last.layer.exit.durationFrames } : undefined,
					motion: L.motion ? { dx: L.motion.dx, dy: L.motion.dy, scale: L.motion.scale, rotate: L.motion.rotate, opacity: L.motion.opacity, ease: L.motion.ease } : undefined,
				},
				enabled: !L.meta.disabled, groupId: L.meta.group, fit: 'fit', effects: videoFixed(), meta: { origin: L.meta.origin, reason: L.meta.reason, locked: L.meta.locked || undefined },
			};
			spans.push({ start, end, z: L.z, clip, space: L.space });
		}
	const zOrder = (a: Span, b: Span) => a.z - b.z || a.start - b.start;
	const above = (s: Span, placed: { s: Span; lane: number }[]) => Math.max(0, ...placed.filter((p) => p.s.z < s.z && p.s.start < s.end - 1e-3 && s.start < p.s.end - 1e-3).map((p) => p.lane + 1));
	const lanesOf = (space: 'stage' | 'screen') => {
		const placed = pack(spans.filter((s) => s.space === space), zOrder, above);
		const n = Math.max(0, ...placed.map((p) => p.lane + 1));
		return Array.from({ length: n }, (_, k) => placed.filter((p) => p.lane === k).map((p) => p.s.clip));
	};
	const stage = lanesOf('stage');
	const screen = lanesOf('screen');

	// ---- zooms: one adjustment clip per camera move, starting from wherever the previous move left the view
	const zooms: Clip[] = [];
	for (const b of edd.beats) {
		const moves = b.camera.map((c, i) => ({ c, i })).sort((a, z) => a.c.at - z.c.at);
		moves.forEach(({ c, i }, k) => {
			const start = b.start + c.at;
			const next = moves[k + 1];
			const prev = moves[k - 1];
			const nominal = c.inFrames / fps + c.hold + c.outFrames / fps;
			const limit = Math.min(b.end, next ? b.start + next.c.at : b.end);
			const end = c.outFrames === 0 ? limit : Math.min(start + nominal, limit);
			if (end - start < 1 / fps) return;
			const prevEnd = prev ? b.start + prev.c.at + prev.c.inFrames / fps + prev.c.hold + prev.c.outFrames / fps : -1;
			const from = prev && (prev.c.outFrames === 0 || prevEnd > start + 1e-3) ? prev.c.to : { x: 0, y: 0, w: 100, h: 100 };
			const fx: Effect = { id: 'zoom', type: 'zoom', enabled: true, params: { to: [c.to.x / 100, c.to.y / 100, c.to.w / 100, c.to.h / 100], from: [from.x / 100, from.y / 100, from.w / 100, from.h / 100], inFrames: c.inFrames, outFrames: c.outFrames, tilt: c.tiltDeg } };
			zooms.push({ id: `${b.id}cam${i + 1}`, name: 'Zoom', start: r3(start), duration: r3(end - start), srcIn: 0, speed: 1, itemId: adjustment().id, enabled: !c.meta.disabled, groupId: c.meta.group, fit: 'fit', effects: [...videoFixed(), fx], meta: { origin: c.meta.origin, reason: c.meta.reason, locked: c.meta.locked || undefined } });
		});
	}
	// ---- moods
	const moodClips: Clip[] = [];
	for (const b of edd.beats)
		b.moods.forEach((m, i) => {
			moodClips.push({ id: `mood-${b.id}-${i}`, name: `Mood · ${m.kind}`, start: r3(b.start + m.at), duration: r3(Math.min(m.duration, total - b.start - m.at)), srcIn: 0, speed: 1, itemId: adjustment().id, enabled: !m.meta.disabled, groupId: m.meta.group, fit: 'fit', effects: [...videoFixed(), { id: 'mood', type: 'mood', enabled: true, params: { kind: m.kind, intensity: m.intensity } }], meta: { origin: m.meta.origin, reason: m.meta.reason } });
		});
	const moodLanes = pack(moodClips.map((c) => ({ start: c.start, end: c.start + c.duration, c })), (a, b) => a.start - b.start);

	// ---- video tracks, bottom-up
	const vLanes: Clip[][] = [v1, ...stage];
	if (zooms.length) vLanes.push(zooms);
	vLanes.push(...screen);
	const nMood = Math.max(0, ...moodLanes.map((p) => p.lane + 1));
	for (let k = 0; k < nMood; k++) vLanes.push(moodLanes.filter((p) => p.lane === k).map((p) => p.s.c));
	while (vLanes.length < 3) vLanes.push([]);
	const videoTracks = vLanes.map((clips, k) => ({ ...newTrack('video', k + 1), clips: clips.sort((a, b) => a.start - b.start) }));

	// ---- audio
	const aLanes: Clip[][] = [];
	const voice = edd.audio.voice;
	if (voice) {
		const it = itemFor(voice.src);
		const len = Math.min(total - voice.start, it.duration ? it.duration - voice.from : Infinity);
		if (len > 0.05) aLanes.push([{ id: 'voice', name: it.name, start: r3(voice.start), duration: r3(len), srcIn: r3(voice.from), speed: 1, itemId: it.id, enabled: true, fit: 'fit', effects: audioFixed(voice.volume !== 1 ? 20 * Math.log10(Math.max(1e-4, voice.volume)) : 0), meta: { origin: 'ai', reason: 'narration' } }]);
	} else aLanes.push([]);
	const sfx = edd.audio.sfx.map((s) => {
		const it = itemFor(s.src);
		const len = Math.max(0.1, Math.min(it.duration ?? 1, total - s.at));
		return { start: s.at, end: s.at + len, c: { id: s.id, name: s.role ? `${s.role} · ${it.name}` : it.name, start: r3(s.at), duration: r3(len), srcIn: 0, speed: 1, itemId: it.id, enabled: !s.meta.disabled, groupId: s.meta.group, fit: 'fit', effects: audioFixed(20 * Math.log10(Math.max(1e-4, s.volume))), meta: { origin: s.meta.origin, reason: s.meta.reason } } as Clip };
	});
	const sl = pack(sfx, (a, b) => a.start - b.start);
	const nS = Math.max(0, ...sl.map((p) => p.lane + 1));
	for (let k = 0; k < nS; k++) aLanes.push(sl.filter((p) => p.lane === k).map((p) => p.s.c));
	edd.audio.music.forEach((m, k) => {
		const it = itemFor(m.src);
		const len = Math.min(total - m.start, it.duration ? it.duration - m.from : total - m.start);
		if (len > 0.05) aLanes.push([{ id: `music${k + 1}`, name: it.name, start: r3(m.start), duration: r3(len), srcIn: r3(m.from), speed: 1, itemId: it.id, enabled: true, fit: 'fit', effects: audioFixed(20 * Math.log10(Math.max(1e-4, m.volume))), meta: { origin: 'ai', reason: 'music' } }]);
	});
	while (aLanes.length < 3) aLanes.push([]);
	const audioTracks = aLanes.map((clips, k) => ({ ...newTrack('audio', k + 1), clips: clips.sort((a, b) => a.start - b.start) }));

	return Project.parse({
		version: PROJECT_VERSION,
		name,
		componentLibrary: edd.componentLibrary,
		items,
		bins: [],
		sequences: [{
			id: 'seq1', name: 'Sequence 01', width, height, fps, sampleRate: 48000, videoTracks, audioTracks, captionTracks: [],
			markers: edd.markers.map((m) => ({ id: m.id, at: m.at, duration: 0, name: m.label, comment: '', color: 'green' })),
			inPoint: null, outPoint: null, workArea: null, look: edd.look, loudness: -14,
		}],
		activeSequence: 'seq1',
		migratedFrom: 'edd.json v1',
	});
}

/** A fresh project with one empty sequence (File > New Project). */
export function emptyProject(name: string, width: number, height: number, fps: number): Project {
	return Project.parse({
		version: PROJECT_VERSION, name, items: [], bins: [],
		sequences: [{ id: 'seq1', name: 'Sequence 01', width, height, fps, videoTracks: [1, 2, 3].map((n) => newTrack('video', n)), audioTracks: [1, 2, 3].map((n) => newTrack('audio', n)) }],
		activeSequence: 'seq1',
	});
}
