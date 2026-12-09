/**
 * Review polish pass applied cleanly to `Launch Extended 16x9` (never altering seq1/seq2)
 * via dry-run-first `POST /api/v2/ops`:
 *  1. Sync updated `11-color-scopes.mp4` (V1 footage Lumetri grading + clean VS Code frame, no yellow wipe) into project media/.
 *  2. Push widened SVG `Generated` specs for `StrictOfflineShield` & `OtioHandoffDiagram` (fix pill & right-box clipping).
 *  3. Adjust Beat 6 `Zoom · Scopes & Color Grid` box so Scopes, Monitor & Color Clip Grid stay visible together.
 *  4. Advance `Captions · Three Styles Live` (`05-program-playback.mp4`) srcIn 1.5 -> 2.8 to skip the 1.5s yellow wipe flash.
 *  5. Lower Beat 9 `Header · Real Showcase` to y: 12 so it never crowds top captions.
 *
 * Usage (from app/):
 *   node ../node_modules/tsx/dist/cli.mjs scripts/launch-ext-fix.mts
 */
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { OtioHandoffDiagram, StrictOfflineShield } from './launch-ext-elements.mts';

const PORT = Number(process.env.CLS_WEB_PORT || 4174);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = 'D:\\ChumpsLabStudio\\projects\\launch-chumps-lab-studio';
const SRC_COLOR = 'D:/ChumpsLabStudio/cache/launch-footage-ext/11-color-scopes.mp4';
const DST_COLOR = 'D:/ChumpsLabStudio/projects/launch-chumps-lab-studio/media/11-color-scopes.mp4';
const H = { 'X-Studio': '1', 'Content-Type': 'application/json' };

async function api(p: string, b: unknown) {
	const r = await fetch(`${BASE}${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) });
	const d = (await r.json()) as any;
	if (!r.ok || d.error) throw new Error(`${p}: ${d.error ?? r.status}`);
	return d;
}

async function main() {
	cpSync(SRC_COLOR, DST_COLOR);
	const durStr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', DST_COLOR], { encoding: 'utf8' }).stdout.trim();
	const newColorDur = Math.max(10, +Number(durStr).toFixed(3));

	const opened = await api('/api/v2/open', { dir: DIR, reload: true });
	const proj = opened.project;
	const extSeq = proj.sequences.find((s: any) => s.name === 'Launch Extended 16x9');
	if (!extSeq) throw new Error('Launch Extended 16x9 not found');
	const colorItem = proj.items.find((i: any) => i.name === '11-color-scopes.mp4');

	const findClip = (nameSub: string) => {
		for (const tr of extSeq.videoTracks) {
			const c = tr.clips.find((x: any) => (x.name || '').includes(nameSub));
			if (c) return c;
		}
		return null;
	};

	const ops: Record<string, unknown>[] = [];
	if (colorItem) {
		ops.push({ op: 'set_item', id: colorItem.id, duration: newColorDur });
	}
	const colorZoomClip = findClip('Color · Live Scopes & Clip Grid Zoom');
	if (colorZoomClip && newColorDur) {
		ops.push({ op: 'delete', ids: [colorZoomClip.id] });
		ops.push({
			op: 'add_clip',
			track: 'V1',
			at: 73.80,
			duration: 5.60,
			srcIn: +(Math.min(6.2, Math.max(0, newColorDur - 5.8))).toFixed(3),
			itemId: colorZoomClip.itemId,
			name: 'Color · Live Scopes & Clip Grid Zoom',
		});
	}
	const zoomScopes = findClip('Zoom · Scopes & Color Grid');
	if (zoomScopes) {
		ops.push({ op: 'set_param', id: zoomScopes.id, effect: 'zoom', param: 'to', value: [0.0, 0.24, 0.72, 0.72] });
	}
	const capLive = findClip('Captions · Three Styles Live');
	if (capLive) {
		ops.push({ op: 'delete', ids: [capLive.id] });
		ops.push({ op: 'add_clip', track: 'V1', at: 97.60, duration: 7.00, srcIn: 2.8, itemId: capLive.itemId, name: 'Captions · Three Styles Live' });
	}
	const hdrShowcase = findClip('Header · Real Showcase');
	if (hdrShowcase) {
		ops.push({ op: 'set_clip', id: hdrShowcase.id, box: { x: 50, y: 12, w: 46, h: 6 } });
	}
	const offlineClip = findClip('StrictOfflineShield');
	if (offlineClip) {
		ops.push({ op: 'set_clip', id: offlineClip.id, props: { spec: StrictOfflineShield.spec, params: StrictOfflineShield.params } });
	}
	const otioClip = findClip('OtioHandoffDiagram');
	if (otioClip) {
		ops.push({ op: 'set_clip', id: otioClip.id, props: { spec: OtioHandoffDiagram.spec, params: OtioHandoffDiagram.params } });
	}

	const tagged = ops.map((o) => (o.op === 'set_item' ? o : { ...o, seq: extSeq.id }));
	const note = 'Fix StrictOfflineShield/OtioHandoffDiagram box padding, update 11-color-scopes, skip caption flash, lower Real Showcase header';
	const dry = await api('/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: true });
	const bad = (dry.notes ?? []).filter((n: any) => !n.ok);
	if (bad.length) throw new Error(`DryRun failed: ${bad.map((n: any) => n.message).join(' | ')}`);
	const res = await api('/api/v2/ops', { dir: DIR, ops: tagged, author: 'ai', note, dryRun: false });
	console.log(`[rev ${res.rev}] Applied ${res.applied} polish ops to Launch Extended 16x9 (colorDur=${newColorDur}s)`);
}

void main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
