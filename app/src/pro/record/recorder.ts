/** Recording the screen, a camera and the microphone, as one thing that can be started, paused and stopped. The work is done in worker.ts. */
import { create } from 'zustand';
import { studio, type Source } from './desktop';
import type { ZoomWish } from '../../../shared/recording';
import type { FilePart, FromWorker, ToWorker } from './worker';

export interface Wishes { mic: string | null; /** louder and without noise, as in a call */ clear: boolean; camera: string | null; pcSound: boolean; fps: 30 | 60; keys: boolean; pointer: boolean; zoom: ZoomWish & { keys: string } }
/**
 * How a microphone is opened. `clear`: the browser makes the voice louder and takes noise away. Without that, what a laptop's microphones deliver is a whisper: 13 to 20 dB less,
 * measured on the owner's.
 */
export const micWish = (id: string, clear: boolean): MediaTrackConstraints => ({ deviceId: { exact: id }, echoCancellation: false, noiseSuppression: clear, autoGainControl: clear, sampleRate: 48000 });
export interface Recorded { files: { kind: 'screen' | 'camera' | 'sound'; path: string; name: string }[]; pointer: string | null; clicks: number; voice: { loudness: number; gain: number; silent: boolean } | null; /** Seconds to leave out at the beginning and the end: there our own window was to be seen. */ skip: [number, number]; seconds: number; fps: number; width: number; height: number }
interface State {
	phase: 'off' | 'choosing' | 'countdown' | 'recording' | 'paused' | 'saving';
	count: number; seconds: number; bytes: number; level: number; late: number; error: string | null; /** The microphone has not heard anything for a while. */ quiet: boolean;
	/** What is recorded, in the words of the browser: a screen, a window or a tab. */
	what: 'screen' | 'window' | 'tab'; ownPointer: boolean;
}
export const useRecorder = create<State>(() => ({ phase: 'off', count: 0, seconds: 0, bytes: 0, level: 0, late: 0, error: null, quiet: false, what: 'screen', ownPointer: false }));
const set = useRecorder.setState;

const post = async <T>(path: string, body: unknown): Promise<T> => { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, body: JSON.stringify(body) }), d = (await r.json().catch(() => ({}))) as T & { error?: string }; if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`); return d; };
type Processor = new (o: { track: MediaStreamTrack }) => { readable: ReadableStream };
const frames = <T>(track: MediaStreamTrack) => new (window as unknown as { MediaStreamTrackProcessor: Processor }).MediaStreamTrackProcessor({ track }).readable as ReadableStream<T>;
export const canRecord = () => 'MediaStreamTrackProcessor' in window && !!navigator.mediaDevices?.getDisplayMedia && 'VideoEncoder' in window;
/** In words somebody can do something with. */
const plain = (e: unknown, what: string): string => {
	const n = (e as DOMException)?.name, m = e instanceof Error ? e.message : String(e);
	return n === 'NotAllowedError' ? (/system/i.test(m) ? `Windows does not allow ${what}. Allow it in Settings > Privacy.` : what === 'the screen' ? '' : `The ${what.replace(/^the /, '')} was not allowed.`) : n === 'NotFoundError' ? `No ${what.replace(/^the /, '')} was found.` : n === 'NotReadableError' ? `Another program is using ${what}.` : m;
};

let session: { id: string; worker: Worker; streams: MediaStream[]; began: number; left: number | null; back: number | null; wishes: Wishes; width: number; height: number; off: () => void; ended: (r: FromWorker & { type: 'stopped' }) => void } | null = null;
const clock = () => (performance.timeOrigin + performance.now()) / 1000;
const close = (streams: MediaStream[]) => { for (const s of streams) for (const t of s.getTracks()) t.stop(); };

/** Asks for everything, counts down, records. Comes back when recording runs; false: the choice of the screen was called off. */
export async function startRecording(dir: string, wishes: Wishes, stopped: () => void, source?: Source): Promise<boolean> {
	if (useRecorder.getState().phase !== 'off') return false;
	set({ phase: 'choosing', error: null, seconds: 0, bytes: 0, level: 0, late: 0, quiet: false });
	const streams: MediaStream[] = [];
	let id = '';
	try {
		if (source) studio!.recordChoose!(source.id, wishes.pcSound);
		// (The browser asks for the screen first: a click counts for that only for a short time.)
		const screen = await navigator.mediaDevices.getDisplayMedia({ // (Only limits: a wished size would make the browser enlarge a smaller screen.)
			video: { frameRate: { ideal: wishes.fps, max: 60 }, width: { max: 3840 }, height: { max: 2160 }, cursor: wishes.pointer ? 'never' : 'always' } as MediaTrackConstraints, audio: wishes.pcSound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false, ...({ systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'include' } as object) });
		streams.push(screen);
		const picture = screen.getVideoTracks()[0], s = picture.getSettings() as MediaTrackSettings & { cursor?: string; displaySurface?: string };
		const what = source ? (source.screen ? 'screen' : 'window') : s.displaySurface === 'monitor' ? 'screen' : s.displaySurface === 'browser' ? 'tab' : 'window';
		const mic = wishes.mic ? await navigator.mediaDevices.getUserMedia({ audio: micWish(wishes.mic, wishes.clear) }).catch((e) => { throw new Error(plain(e, 'the microphone')); }) : null;
		if (mic) streams.push(mic);
		const camera = wishes.camera ? await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: wishes.camera }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } }).catch((e) => { throw new Error(plain(e, 'the camera')); }) : null;
		if (camera) streams.push(camera);
		// The helper that follows the pointer knows screens and windows, not tabs. Without it the system's own pointer has to be in the picture.
		const r = await post<{ id: string; pointer: boolean }>('/api/v2/record/start', { dir, target: source?.id ?? picture.label, pointer: what !== 'tab' && (wishes.pointer || wishes.keys || wishes.zoom.by !== 'none'), keys: wishes.keys, by: wishes.zoom.by, zoom: wishes.zoom.keys });
		id = r.id;
		if (wishes.pointer && !r.pointer) await picture.applyConstraints({ cursor: 'always' } as MediaTrackConstraints).catch(() => {});
		if (source && wishes.zoom.by === 'keys' && !(await studio!.recordKeys!({ ...wishes.zoom, screen: source.screen }))) throw new Error(`Another program uses ${wishes.zoom.keys} already. Choose another shortcut for zooming.`);
		if (source) studio!.recordBar!('start');
		for (let n = 3; n > 0; n--) { set({ phase: 'countdown', count: n, what, ownPointer: r.pointer && wishes.pointer }); await new Promise((d) => setTimeout(d, 800)); if (picture.readyState === 'ended') throw new DOMException('', 'NotAllowedError'); }
		const size = picture.getSettings(), width = size.width ?? 1920, height = size.height ?? 1080, soundOf = (t: MediaStreamTrack) => { const a = t.getSettings(); return { stream: frames<AudioData>(t), rate: a.sampleRate ?? 48000, channels: Math.min(2, a.channelCount ?? 1) }; };
		const files: FilePart[] = [{ name: 'screen', video: { stream: frames<VideoFrame>(picture), width, height, fps: wishes.fps }, ...(mic ? { audio: soundOf(mic.getAudioTracks()[0]) } : {}) }];
		if (camera) { const t = camera.getVideoTracks()[0], c = t.getSettings(); files.push({ name: 'camera', video: { stream: frames<VideoFrame>(t), width: c.width ?? 1280, height: c.height ?? 720, fps: 30 } }); }
		if (screen.getAudioTracks().length) files.push({ name: 'sound', audio: soundOf(screen.getAudioTracks()[0]) });

		const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		// Whoever records leaves our window and comes back to stop. What is recorded of our window in between is left out later.
		const away = () => { if (session && !session.left) session.left = clock(); if (session) session.back = null; }, home = () => { if (session?.left) session.back ??= clock(); };
		window.addEventListener('blur', away); window.addEventListener('focus', home);
		const off = () => { window.removeEventListener('blur', away); window.removeEventListener('focus', home); };
		let voiceAt = 0, aliveAt = 0;
		await new Promise<void>((done, fail) => {
			session = { id, worker, streams, began: 0, left: null, back: null, wishes, width: width & ~1, height: height & ~1, off, ended: () => {} };
			worker.onmessage = (m: MessageEvent<FromWorker>) => {
				const d = m.data;
				if (d.type === 'began') { session!.began = d.at; set({ phase: 'recording' }); done(); }
				else if (d.type === 'state') {
					// Somebody who just doesn't speak for a while is not warned: only when there has been no voice since the beginning, or when the microphone doesn't even hear the room any more.
					if (d.level > 0.004) voiceAt = d.seconds; if (d.level > 1e-5) aliveAt = d.seconds;
					set({ seconds: d.seconds, bytes: d.bytes, level: d.level, late: d.late, quiet: !!mic && (voiceAt ? d.seconds - aliveAt > 4 : d.seconds > 6) });
				}
				else if (d.type === 'stopped') session?.ended(d);
				else if (d.type === 'failed') { const e = new Error(d.message); fail(e); set({ error: d.message }); void giveUp(); }
			};
			worker.onerror = (e) => { fail(new Error(e.message || 'the recorder could not start')); };
			worker.postMessage({ type: 'start', url: `/api/record/write?id=${id}`, files } satisfies ToWorker, files.flatMap((f) => [f.video?.stream, f.audio?.stream]).filter((x) => !!x) as unknown as Transferable[]);
		});
		// "Stop sharing" in the browser's own bar is a way to stop as well.
		picture.addEventListener('ended', () => { if (useRecorder.getState().phase === 'recording' || useRecorder.getState().phase === 'paused') stopped(); });
		return true;
	} catch (e) {
		const said = plain(e, 'the screen');
		session?.worker.terminate(); session?.off(); session = null;
		close(streams);
		if (id) void post('/api/v2/record/cancel', { id }).catch(() => {});
		if (source) { studio!.recordBar!('stop'); void studio!.recordKeys?.(null); }
		set({ phase: 'off', error: said || null });
		return false;
	}
}
const tell = (m: ToWorker) => session?.worker.postMessage(m);
export const pauseRecording = () => { if (useRecorder.getState().phase === 'recording') { tell({ type: 'pause' }); set({ phase: 'paused', level: 0 }); } };
export const resumeRecording = () => { if (useRecorder.getState().phase === 'paused') { tell({ type: 'resume' }); set({ phase: 'recording' }); } };

export async function stopRecording(name: string): Promise<Recorded | null> {
	const s = session;
	if (!s || !['recording', 'paused'].includes(useRecorder.getState().phase)) return null;
	set({ phase: 'saving', level: 0 });
	const at = clock();
	try {
		const end = await new Promise<FromWorker & { type: 'stopped' }>((done, fail) => { s.ended = done; const late = setTimeout(() => fail(new Error('The recorder did not finish.')), 60_000); const was = s.ended; s.ended = (r) => { clearTimeout(late); was(r); }; tell({ type: 'stop' }); });
		close(s.streams);
		const r = await post<Pick<Recorded, 'files' | 'pointer' | 'clicks' | 'voice'>>('/api/v2/record/finish', { id: s.id, name, began: s.began, pauses: end.pauses, files: end.files, width: s.width, height: s.height, fullRange: end.fullRange });
		const inside = (t: number) => { let v = t - s.began; for (const [a, b] of end.pauses) if (t >= b) v -= b - a; else if (t > a) v -= t - a; return v; };
		// Only what was really ours: somebody who left at once, and came back just to stop.
		const first = s.left && s.left - s.began < 12 ? Math.max(0, inside(s.left) + 0.25) : 0, last = s.back && at - s.back < 20 ? Math.max(0, end.seconds - inside(s.back) + 0.3) : 0;
		const skip: [number, number] = useRecorder.getState().what === 'screen' && end.seconds - first - last > 1 ? [first, last] : [0, 0];
		return { ...r, skip, seconds: end.seconds, fps: s.wishes.fps, width: s.width, height: s.height };
	} catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); return null; } finally { s.worker.terminate(); s.off(); close(s.streams); session = null; set({ phase: 'off' }); studio?.recordBar?.('stop'); void studio?.recordKeys?.(null); }
}
/** Throws the recording away. */
export async function giveUp() { const s = session; session = null; if (!s) { set({ phase: 'off' }); return; } s.worker.terminate(); s.off(); close(s.streams); set({ phase: 'off' }); studio?.recordBar?.('stop'); void studio?.recordKeys?.(null); await post('/api/v2/record/cancel', { id: s.id }).catch(() => {}); }
