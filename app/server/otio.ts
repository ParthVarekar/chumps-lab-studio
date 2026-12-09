/**
 * OpenTimelineIO (.otio) export: hand a Chumps Lab edit to Premiere Pro (26/27), DaVinci Resolve (18.5+) or Avid.
 *
 * What travels as real timeline objects:
 *   media clips (video, audio, stills) with their cuts, source in-points, track placement and enabled state,
 *   gaps, two-sided transitions (dissolves; other types as custom with their name), fades to/from black next to a
 *   gap, speed and reverse (LinearTimeWarp), solid colour mattes (GeneratorReference), sequence markers.
 * What doesn't (an NLE can't rebuild our components, graphics, zooms, moods or effect stacks): each becomes a
 * coloured timeline marker spanning the clip, carrying the clip's full data in metadata.chumps_lab, and is listed in
 * the manifest. Pre-rendered transparent overlays (T-0045) can be placed on a top "CL Overlays" track.
 *
 * Schemas: Timeline.1, Stack.1, Track.1, Clip.1 (oldest widely readable; newer readers upgrade it), Gap.1,
 * Transition.1, ExternalReference.1, GeneratorReference.1, LinearTimeWarp.1, Marker.1, TimeRange.1, RationalTime.1.
 * Times use the sequence frame rate.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Clip, Item, Marker, Project, Sequence, Track } from '@cls/engine/src/seq/schema';
import { activeSequence, sequenceDuration } from '@cls/engine/src/seq/schema';

const EPS = 1e-6;
type Json = Record<string, unknown>;

export interface OverlayRef { path: string; start: number; duration: number; name?: string }
export interface OtioOptions { seqId?: string; projectDir: string; overlays?: OverlayRef[]; overlayMarkers?: boolean }
export interface NotPortable { kind: 'component' | 'graphic' | 'adjustment' | 'nested-sequence' | 'transparent' | 'fade'; track: string; clipId: string; name: string; start: number; end: number; detail: string }
export interface Manifest {
	sequence: { name: string; fps: number; width: number; height: number; duration: number };
	exported: { videoTracks: number; audioTracks: number; mediaClips: number; gaps: number; transitions: number; markers: number; colorMattes: number };
	notPortable: NotPortable[];
	approximations: { clipId: string; track: string; note: string }[];
	media: { path: string; exists: boolean; proxy: boolean; clips: number }[];
	overlays: string;
	files?: { otio: string; manifest: string; srt?: string };
}

const MARKER_COLORS: Record<string, string> = { green: 'GREEN', red: 'RED', purple: 'PURPLE', orange: 'ORANGE', yellow: 'YELLOW', white: 'WHITE', blue: 'BLUE', cyan: 'CYAN' };
const DISSOLVES = new Set(['cross_dissolve', 'dissolve', 'film_dissolve', 'additive_dissolve']);
const QUIET_FIXED = new Set(['motion', 'opacity', 'volume', 'panner']);

export function toOtio(p: Project, opts: OtioOptions): { otio: Json; manifest: Manifest } {
	const seq: Sequence = (opts.seqId && p.sequences.find((s) => s.id === opts.seqId)) || activeSequence(p);
	const fps = seq.fps;
	const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
	const rt = (sec: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate: fps, value: r6(sec * fps) });
	const range = (start: number, dur: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: rt(start), duration: rt(dur) });
	const items = new Map(p.items.map((i) => [i.id, i] as const));
	const duration = sequenceDuration(seq);
	const manifest: Manifest = {
		sequence: { name: seq.name, fps, width: seq.width, height: seq.height, duration: r6(duration) },
		exported: { videoTracks: 0, audioTracks: 0, mediaClips: 0, gaps: 0, transitions: 0, markers: 0, colorMattes: 0 },
		notPortable: [], approximations: [], media: [],
		overlays: opts.overlays?.length ? `${opts.overlays.length} pre-rendered overlay file(s) on the "CL Overlays" track` : 'not pre-rendered: overlays are timeline markers (pre-rendering: board task T-0045)',
	};
	const mediaUse = new Map<string, { exists: boolean; proxy: boolean; clips: number }>();
	const stackMarkers: Json[] = [];

	const gap = (dur: number): Json => { manifest.exported.gaps++; return { OTIO_SCHEMA: 'Gap.1', name: '', source_range: range(0, dur), effects: [], markers: [], metadata: {} }; };
	const transition = (t: NonNullable<Clip['tIn']>, maxIn: number, maxOut: number): Json => {
		const d = t.duration;
		let inOff = t.align === 'start' ? 0 : t.align === 'end' ? d : d / 2;
		let outOff = d - inOff;
		inOff = Math.min(inOff, maxIn); outOff = Math.min(outOff, maxOut);
		manifest.exported.transitions++;
		return {
			OTIO_SCHEMA: 'Transition.1', name: t.type, transition_type: DISSOLVES.has(t.type) ? 'SMPTE_Dissolve' : 'Custom_Transition',
			in_offset: rt(inOff), out_offset: rt(outOff), metadata: { chumps_lab: { type: t.type, align: t.align, params: t.params } },
		};
	};
	const markerOf = (m: Marker): Json => ({ OTIO_SCHEMA: 'Marker.1', name: m.name, marked_range: range(m.at, m.duration), color: MARKER_COLORS[m.color] ?? 'GREEN', metadata: { chumps_lab: { comment: m.comment, id: m.id } } });
	const describe = (c: Clip, it: Item | undefined): { kind: NotPortable['kind']; detail: string } => {
		if (c.component) {
			const pr = c.component.props as Record<string, unknown>;
			const text = ['text', 'title', 'label', 'command', 'headline', 'word'].map((k) => pr[k]).find((v) => typeof v === 'string');
			return { kind: 'component', detail: `${c.component.component}${text ? ` "${String(text).slice(0, 60)}"` : ''} at ${Math.round(c.component.box.x)},${Math.round(c.component.box.y)} ${Math.round(c.component.box.w)}x${Math.round(c.component.box.h)}% (${c.component.space})` };
		}
		if (c.graphic) return { kind: 'graphic', detail: `graphic with ${c.graphic.layers.length} layer(s): ${c.graphic.layers.map((l) => (l.type === 'text' ? `"${l.text.slice(0, 40)}"` : l.type)).join(', ')}` };
		if (it?.kind === 'adjustment') {
			const fx = c.effects.filter((e) => e.enabled && !QUIET_FIXED.has(e.type));
			const zoom = fx.find((e) => e.type === 'zoom');
			if (zoom) {
				const to = zoom.params.to as unknown;
				const box = Array.isArray(to) ? (to as number[]).map((v) => Math.round(v * 100)) : null;
				return { kind: 'adjustment', detail: `zoom${box ? ` to x${box[0]} y${box[1]} w${box[2]} h${box[3]}%` : ''} (in ${zoom.params.inFrames ?? '?'}f, out ${zoom.params.outFrames ?? '?'}f${zoom.params.tilt ? `, tilt ${zoom.params.tilt}°` : ''})` };
			}
			return { kind: 'adjustment', detail: `adjustment layer: ${fx.map((e) => (e.type === 'mood' ? `mood ${String(e.params.kind ?? '')}` : e.type)).join(', ') || 'no effects'}` };
		}
		if (it?.kind === 'sequence') return { kind: 'nested-sequence', detail: 'nested sequence: export it on its own and place it in the NLE' };
		return { kind: 'transparent', detail: `${it?.kind ?? 'unknown'} item` };
	};

	const trackToOtio = (t: Track, kind: 'Video' | 'Audio'): Json => {
		const children: Json[] = [];
		const clips = [...t.clips].sort((a, b) => a.start - b.start);
		let cursor = 0;
		let lastClip: { clip: Clip; json: Json } | null = null;
		for (const c of clips) {
			const it = c.itemId ? items.get(c.itemId) : undefined;
			const isMedia = !!it && (it.kind === 'video' || it.kind === 'audio' || it.kind === 'image') && !!it.path;
			const isMatte = !!it && it.kind === 'color';
			const isBlack = !!it && it.kind === 'black';
			if (!isMedia && !isMatte && !isBlack) {
				const d = describe(c, it);
				manifest.notPortable.push({ kind: d.kind, track: t.name, clipId: c.id, name: c.name || d.kind, start: r6(c.start), end: r6(c.start + c.duration), detail: d.detail });
				if (opts.overlayMarkers !== false) {
					stackMarkers.push({ OTIO_SCHEMA: 'Marker.1', name: `CL ${d.kind}: ${(c.name || d.detail).slice(0, 60)}`, marked_range: range(c.start, c.duration), color: d.kind === 'adjustment' ? 'CYAN' : 'PURPLE', metadata: { chumps_lab: { kind: d.kind, track: t.name, detail: d.detail, clip: c } } });
					manifest.exported.markers++;
				}
				continue;
			}
			let start = c.start, srcIn = c.srcIn, dur = c.duration;
			if (start < cursor - EPS) { // overlap on one track (shouldn't happen): keep the later clip's visible part
				const cut = cursor - start;
				if (cut >= dur - EPS) { manifest.approximations.push({ clipId: c.id, track: t.name, note: 'fully covered by the previous clip on its track; skipped' }); continue; }
				start = cursor; dur -= cut; srcIn += cut * c.speed;
				manifest.approximations.push({ clipId: c.id, track: t.name, note: `overlapped the previous clip by ${r6(cut)} s; trimmed at its head` });
			}
			const before = start - cursor;
			if (before > EPS) {
				// a single-sided fade to black on the previous clip goes between it and this gap
				if (lastClip?.clip.tOut && children[children.length - 1] === lastClip.json) children.push(transition(lastClip.clip.tOut, lastClip.clip.duration, before));
				children.push(gap(before));
			}
			if (c.tIn) {
				const prev = children[children.length - 1];
				if (prev) {
					const prevDur = prev === lastClip?.json ? lastClip.clip.duration : before;
					children.push(transition(c.tIn, prevDur, dur));
				} else manifest.notPortable.push({ kind: 'fade', track: t.name, clipId: c.id, name: c.name, start: r6(start), end: r6(start + c.tIn.duration), detail: `${c.tIn.type} from black at the very start of the track (add it in the NLE)` });
			}
			let json: Json;
			if (isBlack) { json = gap(dur); }
			else {
				let ref: Json;
				if (isMatte) {
					manifest.exported.colorMattes++;
					ref = { OTIO_SCHEMA: 'GeneratorReference.1', name: it!.name, generator_kind: 'SolidColor', parameters: { color: it!.color ?? '#000000' }, available_range: null, metadata: {} };
				} else {
					const abs = path.resolve(opts.projectDir, it!.path!);
					const proxy = /[\\/]_proxies[\\/]/.test(it!.path!);
					const m = mediaUse.get(it!.path!) ?? { exists: existsSync(abs), proxy, clips: 0 };
					m.clips++; mediaUse.set(it!.path!, m);
					ref = { OTIO_SCHEMA: 'ExternalReference.1', name: it!.name, target_url: pathToFileURL(abs).href, available_range: it!.kind === 'image' || !it!.duration ? null : range(0, it!.duration), metadata: { chumps_lab: { relative_path: it!.path, proxy } } };
				}
				const effects: Json[] = [];
				if (c.speed !== 1 || c.reverse) {
					effects.push({ OTIO_SCHEMA: 'LinearTimeWarp.1', name: 'speed', effect_name: 'LinearTimeWarp', time_scalar: r6((c.reverse ? -1 : 1) * c.speed), metadata: {} });
					if (c.reverse) manifest.approximations.push({ clipId: c.id, track: t.name, note: 'reversed playback: check the direction in the NLE' });
				}
				const vol = c.effects.find((e) => e.type === 'volume' && e.enabled);
				const volumeDb = typeof vol?.params?.level === 'number' && vol.params.level !== 0 ? r6(vol.params.level) : undefined;
				if (volumeDb !== undefined) manifest.approximations.push({ clipId: c.id, track: t.name, note: `clip volume ${volumeDb > 0 ? '+' : ''}${volumeDb} dB: set it in the NLE (kept in metadata.chumps_lab.volumeDb)` });
				const extra = c.effects.filter((e) => e.enabled && e.type !== 'volume' && (!QUIET_FIXED.has(e.type) || Object.keys(e.params ?? {}).length > 0));
				if (extra.length) manifest.approximations.push({ clipId: c.id, track: t.name, note: `effects not carried over: ${[...new Set(extra.map((e) => e.type))].join(', ')}` });
				if (c.effects.some((e) => e.type === 'time_remapping' && e.enabled)) manifest.approximations.push({ clipId: c.id, track: t.name, note: 'time remapping curve exported as a constant speed' });
				json = {
					OTIO_SCHEMA: 'Clip.1', name: c.name || it!.name, source_range: range(it!.kind === 'image' ? 0 : srcIn, dur), media_reference: ref,
					effects, markers: [], enabled: c.enabled,
					metadata: { chumps_lab: { clipId: c.id, itemId: c.itemId, origin: c.meta?.origin, groupId: c.groupId, linkId: c.linkId, label: c.label, audioType: c.meta?.audioType, volumeDb } },
				};
				manifest.exported.mediaClips++;
			}
			children.push(json);
			lastClip = { clip: { ...c, start, duration: dur, srcIn }, json };
			cursor = start + dur;
		}
		// a fade to black on the last clip: room for it only inside the sequence length
		if (lastClip?.clip.tOut && children[children.length - 1] === lastClip.json) {
			const room = duration - cursor;
			if (room > EPS) { children.push(transition(lastClip.clip.tOut, lastClip.clip.duration, room)); children.push(gap(Math.min(room, lastClip.clip.tOut.duration))); }
			else manifest.notPortable.push({ kind: 'fade', track: t.name, clipId: lastClip.clip.id, name: lastClip.clip.name, start: r6(cursor - lastClip.clip.tOut.duration), end: r6(cursor), detail: `${lastClip.clip.tOut.type} to black at the end of the timeline (add it in the NLE)` });
		}
		return {
			OTIO_SCHEMA: 'Track.1', name: t.name, kind, children, effects: [], markers: [], source_range: null,
			enabled: !(t.hidden || t.muted), metadata: { chumps_lab: { trackId: t.id, volumeDb: t.volume, locked: t.locked } },
		};
	};

	const video = seq.videoTracks.map((t) => trackToOtio(t, 'Video'));
	const audio = seq.audioTracks.map((t) => trackToOtio(t, 'Audio'));
	if (opts.overlays?.length) {
		const ov: Json[] = [];
		let cur = 0;
		for (const o of [...opts.overlays].sort((a, b) => a.start - b.start)) {
			if (o.start > cur + EPS) ov.push(gap(o.start - cur));
			ov.push({ OTIO_SCHEMA: 'Clip.1', name: o.name ?? path.basename(o.path), source_range: range(0, o.duration), media_reference: { OTIO_SCHEMA: 'ExternalReference.1', name: path.basename(o.path), target_url: pathToFileURL(path.resolve(opts.projectDir, o.path)).href, available_range: range(0, o.duration), metadata: {} }, effects: [], markers: [], enabled: true, metadata: { chumps_lab: { overlay: true } } });
			cur = Math.max(cur, o.start + o.duration);
		}
		video.push({ OTIO_SCHEMA: 'Track.1', name: 'CL Overlays', kind: 'Video', children: ov, effects: [], markers: [], source_range: null, enabled: true, metadata: { chumps_lab: { overlays: true } } });
	}
	for (const m of seq.markers) { stackMarkers.push(markerOf(m)); manifest.exported.markers++; }
	stackMarkers.sort((a, b) => ((a.marked_range as { start_time: { value: number } }).start_time.value - (b.marked_range as { start_time: { value: number } }).start_time.value));
	manifest.exported.videoTracks = video.length;
	manifest.exported.audioTracks = audio.length;
	manifest.media = [...mediaUse].map(([pth, m]) => ({ path: pth, ...m }));

	const otio: Json = {
		OTIO_SCHEMA: 'Timeline.1', name: `${p.name} - ${seq.name}`, global_start_time: rt(0),
		metadata: { chumps_lab: { exporter: 'Chumps Lab Studio', sequenceId: seq.id, width: seq.width, height: seq.height, fps, sampleRate: seq.sampleRate } },
		tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', children: [...video, ...audio], effects: [], markers: stackMarkers, source_range: null, metadata: {} },
	};
	return { otio: JSON.parse(JSON.stringify(otio)) as Json, manifest }; // exactly what the file holds (no undefined fields)
}

const fmtSrt = (s: number) => { const ms = Math.round(Math.max(0, s) * 1000); return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };

/** Write <project>/renders/<name>.otio, its manifest and (when the sequence has captions) an .srt. */
export function exportOtio(p: Project, projectDir: string, opts: Omit<OtioOptions, 'projectDir'> & { name?: string } = {}): Manifest {
	const { otio, manifest } = toOtio(p, { ...opts, projectDir });
	const seq = (opts.seqId && p.sequences.find((s) => s.id === opts.seqId)) || activeSequence(p);
	const safe = (opts.name || `${p.name} - ${seq.name}`).replace(/[^\w.\- ]+/g, '_').trim() || 'timeline';
	const outDir = path.join(projectDir, 'renders');
	mkdirSync(outDir, { recursive: true });
	const otioPath = path.join(outDir, `${safe}.otio`);
	const manifestPath = path.join(outDir, `${safe}.otio.manifest.json`);
	writeFileSync(otioPath, JSON.stringify(otio, null, 2));
	const caps = seq.captionTracks.find((t) => t.enabled && t.segments.length);
	let srtPath: string | undefined;
	if (caps) {
		srtPath = path.join(outDir, `${safe}.srt`);
		writeFileSync(srtPath, caps.segments.slice().sort((a, b) => a.start - b.start).map((g, i) => `${i + 1}\n${fmtSrt(g.start)} --> ${fmtSrt(g.end)}\n${g.text}\n`).join('\n'));
	}
	manifest.files = { otio: otioPath, manifest: manifestPath, ...(srtPath ? { srt: srtPath } : {}) };
	writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
	return manifest;
}
