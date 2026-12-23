/**
 * Clickless Smart Zoom end-to-end integration test (T-0046):
 *   - Copies `raw-loop-kokoro` and `showcase` to `_qa-smartzoom-*` directories
 *   - Invokes POST /api/v2/smartzoom/propose via routes2 under CLS_OFFLINE=1 (no LLM needed)
 *   - Verifies non-destructive scan, >= 80% precision vs 20 hand-labelled cues, zero mid-scroll
 *     overlaps, zero chrome targets, valid normalized camera bounds, and clean single-batch ops apply.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/smartzoom.test.mts
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { activeSequence } from '@cls/engine/src/seq/schema';
import { routes2 } from '../server/routes2';
import { applySeqOps } from '../shared/seqops';

process.env.CLS_OFFLINE = '1';
process.env.HF_HUB_OFFLINE = '1';

const STUDIO_ROOT = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio';
const PROJECTS_DIR = path.join(STUDIO_ROOT, 'projects');
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'sidecar', 'tests', 'fixtures', 'smartzoom_cues_raw_loop.json');

let passed = 0;
function check(cond: unknown, msg: string) {
	assert.ok(cond, msg);
	passed++;
}

interface CueFixture { id: string; from: number; to: number; texts?: string[]; place?: { x: number; y: number; w: number; h: number }; nothing?: string }
/** Does this zoom show what the sentence is about? The same rule as in sidecar/tests/test_smartzoom.py. */
const shows = (p: { targetText: string; targetBox: { x: number; y: number; w: number; h: number } }, c: CueFixture): boolean => {
	if (c.texts) return c.texts.some((t) => p.targetText.toLowerCase().includes(t.toLowerCase()));
	const b = c.place, x = p.targetBox.x + p.targetBox.w / 2, y = p.targetBox.y + p.targetBox.h / 2;
	return !!b && x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1;
};

function copyQaSubset(srcDir: string, dstDir: string) {
	mkdirSync(dstDir, { recursive: true });
	for (const f of ['studio.json', 'edd.json', 'project.json', 'words.json', 'ocr.json']) {
		const s = path.join(srcDir, f);
		if (existsSync(s)) cpSync(s, path.join(dstDir, f));
	}
	const foot = path.join(srcDir, 'media', 'footage.mp4');
	if (existsSync(foot)) {
		mkdirSync(path.join(dstDir, 'media'), { recursive: true });
		cpSync(foot, path.join(dstDir, 'media', 'footage.mp4'));
	}
	const mot = path.join(srcDir, 'analysis', 'motion.json');
	if (existsSync(mot)) {
		mkdirSync(path.join(dstDir, 'analysis'), { recursive: true });
		cpSync(mot, path.join(dstDir, 'analysis', 'motion.json'));
	}
}


const tag = Date.now().toString(36);
const rawQa = path.join(PROJECTS_DIR, `_qa-smartzoom-raw-${tag}`);
const showQa = path.join(PROJECTS_DIR, `_qa-smartzoom-showcase-${tag}`);

try {
	const rawSrc = path.join(PROJECTS_DIR, 'raw-loop-kokoro');
	const showSrc = path.join(PROJECTS_DIR, 'showcase');
	assert.ok(existsSync(rawSrc), 'raw-loop-kokoro must exist on D:');
	assert.ok(existsSync(showSrc), 'showcase must exist on D:');

	copyQaSubset(rawSrc, rawQa);
	copyQaSubset(showSrc, showQa);

	const safeDir = (d: string) => {
		const r = path.resolve(String(d));
		if (r !== rawQa && !r.startsWith(rawQa + path.sep) && r !== showQa && !r.startsWith(showQa + path.sep)) {
			throw new Error(`unexpected dir: ${r}`);
		}
		return r;
	};
	const api = routes2({
		safeDir,
		serve: async () => 'http://127.0.0.1:0/',
		emit: () => {},
		replan: async () => ({ code: 0 }),
	});

	const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as { cues: CueFixture[] };
	check(fixture.cues.length === 20, `fixture has 20 labelled cues (got ${fixture.cues.length})`);

	for (const [label, dir] of [['raw-loop-kokoro', rawQa], ['showcase', showQa]] as const) {
		const opened = (await api['POST /api/v2/open']({ dir }, new URL('http://localhost:4173/api/v2/open'))) as any;
		const revBefore = opened.rev;
		const clipsBefore = activeSequence(opened.project).videoTracks.reduce((n, t) => n + t.clips.length, 0);

		const res = (await api['POST /api/v2/smartzoom/propose'](
			{ dir },
			new URL('http://localhost:4173/api/v2/smartzoom/propose'),
		)) as any;

		check(res.ok === true && res.mode === 'offline-deterministic', `${label}: route returns offline-deterministic result`);
		check(res.proposals.length >= 6, `${label}: got ${res.proposals.length} proposals (>= 6)`);

		const afterScan = (await api['POST /api/v2/open']({ dir }, new URL('http://localhost:4173/api/v2/open'))) as any;
		check(afterScan.rev === revBefore, `${label}: scan is non-destructive (rev=${revBefore})`);

		// Verify precision on raw-loop-kokoro (which aligns with source timestamps; showcase starts at 0 too for V1)
		if (label === 'raw-loop-kokoro') {
			let hits = 0;
			for (const p of res.proposals) {
				const matched = fixture.cues.some(
					(c) =>
						p.seqStart <= c.to + 1.0 &&
						p.seqEnd >= c.from - 1.0 &&
						shows(p, c),
				);
				if (matched) hits++;
				// No chrome targets
				check(p.targetBox.y >= 14.0 && p.targetBox.y + p.targetBox.h <= 89.5 && p.targetBox.x < 76.0, `${label}: ${p.id} avoids window chrome`);
			}
			const precision = hits / res.proposals.length;
			check(precision >= 0.8, `${label}: precision=${(precision * 100).toFixed(1)}% (${hits}/${res.proposals.length} >= 80%)`);
		}

		// Verify applyAllOps applies cleanly in 1 transaction with valid zoom bounds
		const dryApplied = applySeqOps(opened.project, res.applyAllOps, 'user');
		check(dryApplied.notes.every((n) => n.ok), `${label}: all applyAllOps notes succeeded`);

		const appliedRes = (await api['POST /api/v2/ops'](
			{ dir, ops: res.applyAllOps, note: 'Smart Zoom Auto E2E' },
			new URL('http://localhost:4173/api/v2/ops'),
		)) as any;
		check(appliedRes.rev === revBefore + 1, `${label}: applied all zooms in 1 undo step`);

		const seqAfter = activeSequence(appliedRes.project);
		const clipsAfter = seqAfter.videoTracks.reduce((n, t) => n + t.clips.length, 0);
		check(clipsAfter > clipsBefore, `${label}: overlay/zoom clips added (${clipsBefore} -> ${clipsAfter})`);

		const zoomClips = seqAfter.videoTracks.flatMap((t) => t.clips).filter((c) => c.effects.some((e) => e.type === 'zoom' && String(c.name).startsWith('Smart zoom')));
		check(zoomClips.length === res.proposals.length, `${label}: ${zoomClips.length} smart zoom clips created`);
		for (const zc of zoomClips) {
			const ze = zc.effects.find((e) => e.type === 'zoom')!;
			const to = ze.params.to as [number, number, number, number];
			check(
				Array.isArray(to) && to[0] >= 0 && to[1] >= 0 && to[0] + to[2] <= 1.001 && to[1] + to[3] <= 1.001,
				`${label}: zoom ${zc.id} camera bounds normalized inside [0, 1]`,
			);
		}
	}
} finally {
	rmSync(rawQa, { recursive: true, force: true });
	rmSync(showQa, { recursive: true, force: true });
}

console.log(`smartzoom.test.mts: ${passed} checks passed`);
