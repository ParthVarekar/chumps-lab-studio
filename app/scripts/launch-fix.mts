/**
 * Review fix pass applied through POST /api/v2/ops (dryRun first, author:'ai', descriptive notes)
 * to fix visual bugs caught during the 2 fps contact-sheet review:
 *   1. CTA end-card overwrite on V5 (wordmark & tagline were overwritten by ToastCard) -> separate V3/V4/V5/V6 tracks.
 *   2. Beat 2 StrikeReplace overwrite of EditingHoursClock on V5 -> move StrikeReplace to V4.
 *   3. Beat 1 Hook Title position (y: 9 overlapped showcase header) -> y: 22, move Flash/Glitch to V3/V4.
 *   4. Beat 6 Header · Real Showcase overlapped showcase's "Why loops exist" -> move to top-right.
 *   5. Beat 6 top captions offset -> 2% to clear BeforeAfter tags cleanly.
 *   6. Beat 8 meta timeline srcIn 0.2->0 so 5.7s fits inside 5.83s clip.
 *   7. Update Generated element specs (wider LocalStackDiagram pill, OpsCommandPulse box, EditingHoursClock bars).
 *   8. Fix ASR caption typos ("AI-planned edit", "typed command", "Qwen", "Chumps", "LUFS", "Premiere").
 *   9. Apply identical fixes (separate tracks, updated specs, phrase-level A2 ducking) to seq2 (Vertical 9:16).
 */
import { readFileSync } from 'node:fs';
import { ChumpsLabWordmark, EditingHoursClock, LocalStackDiagram, OpsCommandPulse } from './launch-elements.mts';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-chumps-lab-studio';
const CACHE_ASSETS = 'D:/ChumpsLabStudio/cache/launch-assets';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

async function api(p: string, b: unknown) {
	const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
	const d = (await r.json()) as any;
	if (!r.ok || d.error) throw new Error(`${p}: ${d.error ?? r.status}`);
	return d;
}

async function batch(ops: Record<string, unknown>[], note: string, seq: string) {
	const tagged = ops.map((o) => ({ ...o, seq }));
	const dry = await api('/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: true });
	const badDry = (dry.notes ?? []).filter((n: any) => !n.ok);
	if (badDry.length) throw new Error(`DryRun "${note}": ${badDry.map((n: any) => n.message).join(' | ')}`);
	const res = await api('/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: false });
	console.log(`[rev ${res.rev}] ${note} (${res.applied} ops)`);
	return res;
}

function normalizeWordsClean(rawPath: string): { text: string; start: number; end: number }[] {
	const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
	const arr = (Array.isArray(raw) ? raw : raw.words) as { text: string; start: number; end: number }[];
	return arr.map((w, idx) => {
		let t = w.text
			.replace(/\bQuen\b/g, 'Qwen')
			.replace(/\bKwen\b/g, 'Qwen')
			.replace(/\bChump's\b/g, 'Chumps')
			.replace(/\bLUFs\b/g, 'LUFS')
			.replace(/\bminus14\b/g, 'minus 14')
			.replace(/\bpremier\b/gi, 'Premiere')
			.replace(/\bPremier's\b/g, "Premiere's");
		const prev = arr[idx - 1]?.text ?? '';
		const next = arr[idx + 1]?.text ?? '';
		if (t.toLowerCase() === 'plan' && prev === 'AI') t = 'planned';
		if (t.toLowerCase() === 'type' && next.toLowerCase().startsWith('command')) t = 'typed';
		return { text: t, start: +w.start.toFixed(2), end: +w.end.toFixed(2) };
	});
}

function comp(component: string, props: Record<string, unknown>, box: { x: number; y: number; w: number; h: number; rotation?: number }, space: 'stage' | 'screen' = 'screen', enterPreset = 'pop', enterFrames = 7) {
	return {
		component,
		props,
		box: { rotation: 0, ...box },
		space,
		enter: { preset: enterPreset, direction: 'center', durationFrames: enterFrames },
		exit: { preset: 'fade', durationFrames: 5 },
	};
}

async function main() {
	const opened = await api('/api/v2/open', { dir: DIR, reload: true });
	const proj = opened.project;
	const seq1 = proj.sequences[0];
	const seq2 = proj.sequences[1];

	const find1 = (nameSub: string) => {
		for (const tr of seq1.videoTracks) {
			const c = tr.clips.find((x: any) => (x.name || '').includes(nameSub));
			if (c) return { track: tr.id, clip: c };
		}
		return null;
	};

	const ops1: Record<string, unknown>[] = [];

	// Update Generated specs on seq1
	const clock = find1('EditingHoursClock');
	if (clock) ops1.push({ op: 'set_clip', id: clock.clip.id, props: { spec: EditingHoursClock.spec, params: EditingHoursClock.params } });
	const localDiag = find1('LocalStackDiagram');
	if (localDiag) ops1.push({ op: 'set_clip', id: localDiag.clip.id, props: { spec: LocalStackDiagram.spec, params: LocalStackDiagram.params } });
	const opsDiag = find1('OpsCommandPulse');
	if (opsDiag) ops1.push({ op: 'set_clip', id: opsDiag.clip.id, props: { spec: OpsCommandPulse.spec, params: OpsCommandPulse.params } });

	// Beat 1: Hook Title lowered to y: 22 so it clears showcase top-left header
	const hookTitle = find1('Hook Title');
	if (hookTitle) ops1.push({ op: 'set_clip', id: hookTitle.clip.id, box: { x: 10, y: 22, w: 80, h: 16 } });

	// Beat 2: Re-add EditingHoursClock (was overwritten at 7.4s!) on V5 + StrikeReplace on V4
	const strike = find1('Strike Manual Edits');
	if (strike) ops1.push({ op: 'move', ids: [strike.clip.id], delta: 0, trackDelta: -1 }); // V5 -> V4
	if (!clock) {
		ops1.push({
			op: 'add_clip',
			track: 'V5',
			at: 4.15,
			duration: 7.70,
			name: 'Generated · EditingHoursClock',
			component: comp('Generated', { spec: EditingHoursClock.spec, params: EditingHoursClock.params }, { x: 51, y: 18, w: 43, h: 48 }, 'screen', 'cut', 0),
		});
	}

	// Beat 6: Header · Real Showcase moved to top-right clear of "Why loops exist"
	const hdrProof = find1('Header · Real Showcase');
	if (hdrProof) {
		ops1.push({ op: 'set_clip', id: hdrProof.clip.id, box: { x: 50, y: 4, w: 46, h: 6 }, props: { align: 'right' } });
	}

	// Beat 6: Captions · Proof (Top) style offset -> 2% so it sits cleanly above BeforeAfter pills
	const capProof = find1('Captions · Proof (Top)');
	if (capProof) {
		const words16 = normalizeWordsClean(`${CACHE_ASSETS}/vo-16x9/words.json`);
		const segB = words16.filter((w) => w.start >= 44.8 && w.end <= 55.1);
		ops1.push({ op: 'set_clip', id: capProof.clip.id, props: { words: segB } });
	}
	const cap1 = find1('Captions · Part 1');
	const cap2 = find1('Captions · Part 2');
	{
		const words16 = normalizeWordsClean(`${CACHE_ASSETS}/vo-16x9/words.json`);
		if (cap1) ops1.push({ op: 'set_clip', id: cap1.clip.id, props: { words: words16.filter((w) => w.end <= 44.8) } });
		if (cap2) ops1.push({ op: 'set_clip', id: cap2.clip.id, props: { words: words16.filter((w) => w.start >= 55.1 && w.end <= 79.3) } });
	}

	// Beat 8: Fix 08-launch-timeline.mp4 srcIn 0.2 -> 0 so 5.70s fits inside 5.833s source
	const metaClip = find1('Meta · This Launch Timeline');
	if (metaClip) {
		ops1.push({ op: 'delete', ids: [metaClip.clip.id] });
		ops1.push({ op: 'add_clip', track: 'V1', at: 73.60, duration: 5.70, srcIn: 0, itemId: metaClip.clip.itemId, name: 'Meta · This Launch Timeline' });
	}

	// Beat 8: Fix CTA End Card V5 overwrite! Place Wordmark on V3, Tagline on V4, ToastCard on V5, FadeBlack on V6
	const ctaToast = find1('CTA · Placeholder Link');
	const ctaFade = find1('End Fade Out');
	if (ctaToast) ops1.push({ op: 'set_clip', id: ctaToast.clip.id, box: { x: 26, y: 67, w: 48, h: 14 } });
	if (!find1('CTA · Wordmark')) {
		ops1.push({
			op: 'add_clip',
			track: 'V3',
			at: 79.40,
			duration: 7.40,
			name: 'CTA · Wordmark',
			component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 21, y: 9, w: 58, h: 35 }, 'screen', 'cut', 0),
		});
	}
	if (!find1('CTA · Tagline')) {
		ops1.push({
			op: 'add_clip',
			track: 'V4',
			at: 79.80,
			duration: 7.00,
			name: 'CTA · Tagline',
			component: comp('Title', { text: "Premiere's timeline. AI's first cut.", variant: 'title', align: 'center', color: 'white', uppercase: false }, { x: 8, y: 47, w: 84, h: 13 }, 'screen', 'pop', 7),
		});
	}
	if (ctaFade) {
		ops1.push({ op: 'move', ids: [ctaFade.clip.id], delta: 0, trackDelta: 1 }); // V5 -> V6
	}

	await batch(ops1, 'Fix 16:9 CTA track separation, Generated box padding, Proof header, and caption spelling', seq1.id);

	// ------------------------------------------------------------------ Fix seq2 (Vertical 9:16) before export
	const find2 = (nameSub: string) => {
		for (const tr of seq2.videoTracks) {
			const c = tr.clips.find((x: any) => (x.name || '').includes(nameSub));
			if (c) return { track: tr.id, clip: c };
		}
		return null;
	};
	const ops2: Record<string, unknown>[] = [];
	const vClock = find2('V · Hours Clock');
	if (vClock) ops2.push({ op: 'set_clip', id: vClock.clip.id, props: { spec: EditingHoursClock.spec, params: EditingHoursClock.params } });
	const vLocal = find2('V · LocalStack');
	if (vLocal) ops2.push({ op: 'set_clip', id: vLocal.clip.id, props: { spec: LocalStackDiagram.spec, params: LocalStackDiagram.params } });
	const vFlash = find2('V · Flash');
	if (vFlash) ops2.push({ op: 'move', ids: [vFlash.clip.id], delta: 0, trackDelta: -1 }); // V4 -> V3

	// Fix Vertical CTA End Card overwrites (Wordmark on V2, ToastCard on V3, FadeBlack on V4)
	const vCtaToast = find2('V · CTA Card');
	const vFade = find2('V · Fade Out');
	if (vCtaToast) ops2.push({ op: 'move', ids: [vCtaToast.clip.id], delta: 0, trackDelta: -1 }); // V4 -> V3
	if (!find2('V · End Wordmark')) {
		ops2.push({
			op: 'add_clip',
			track: 'V2',
			at: 37.40,
			duration: 4.60,
			name: 'V · End Wordmark',
			component: comp('Generated', { spec: ChumpsLabWordmark.spec, params: ChumpsLabWordmark.params }, { x: 6, y: 24, w: 88, h: 19 }, 'screen', 'cut', 0),
		});
	}
	if (!find2('V · End Tagline')) {
		ops2.push({
			op: 'add_clip',
			track: 'V4',
			at: 37.65,
			duration: 3.60,
			name: 'V · End Tagline',
			component: comp('Title', { text: "Premiere's timeline.\nAI's first cut.", variant: 'title', align: 'center', color: 'white', uppercase: false }, { x: 6, y: 64, w: 88, h: 12 }, 'screen', 'pop', 6),
		});
	}
	if (vFade) ops2.push({ op: 'move', ids: [vFade.clip.id], delta: 0, trackDelta: 1 }); // V4 -> V5

	// Update Vertical captions with cleaned words
	const vCap = find2('V · Captions');
	if (vCap) {
		const wordsVert = normalizeWordsClean(`${CACHE_ASSETS}/vo-vertical/words.json`);
		ops2.push({ op: 'set_clip', id: vCap.clip.id, props: { words: wordsVert.filter((w) => w.end <= 37.35) } });
	}
	// Phrase-level music ducking on seq2 A2
	const vMus = seq2.audioTracks[1]?.clips[0];
	if (vMus) {
		ops2.push({ op: 'set_track', id: 'A2', volume: -16 });
		ops2.push({
			op: 'set_keyframes',
			id: vMus.id,
			effect: 'volume',
			param: 'level',
			keyframes: [
				{ t: 0.0, v: -10, i: 'linear' },
				{ t: 0.25, v: -12, i: 'linear' },
				{ t: 21.0, v: -12, i: 'linear' },
				{ t: 21.3, v: -4, i: 'linear' },
				{ t: 22.0, v: -12, i: 'linear' },
				{ t: 39.8, v: -12, i: 'linear' },
				{ t: 40.3, v: 0, i: 'linear' },
			],
		});
	}

	await batch(ops2, 'Fix 9:16 vertical CTA separation, updated Generated specs, clean captions, and A2 ducking', seq2.id);
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
