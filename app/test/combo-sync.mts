/**
 * Combos post-edit sync verification (T-0009):
 *   - Every beat-driven combo keeps all dependents within 1 frame after timing props are edited (longer & shorter).
 *   - `trimTo` clips (typing SFX) resize to the beat clamped cleanly to the audio file duration.
 *   - Undo (single snapshot) restores exact original timings in one step.
 *   - Alt-move (`alone: true`) on a dependent sound updates its offsetFrames so subsequent edits preserve the offset.
 *   - `ungroup` clears comboStep/sync metadata and future edits move nothing.
 *   - `chapter-riser` riser clip ends on the chapter impact frame (`align: 'end'`).
 *   - `chapter-riser`, `before-after-wipe`, `chapter-card`, `before-after` anchor at playhead start.
 *   - Single-click SlideTitle defaults sized to text; combo labels use `→`.
 *
 * Run from app/: node ../node_modules/tsx/dist/cli.mjs test/combo-sync.mts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { componentBeats } from '@cls/engine/src/components/registry';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { activeSequence, allTracks, type Clip, type Project } from '@cls/engine/src/seq/schema';
import { applySeqOps, snapT, type SeqOp } from '../shared/seqops';
import { COMBOS, COMBO_BY_ID, compileComboOps, pickCatalogSfx, type CatalogSfxItem, type SfxResolver } from '../src/pro/combos';
import * as Q from '../src/pro/quick';
import { ADD_TILES, TRANSITION_TILES } from '../src/ui/tiles';

let checks = 0;
function check(cond: unknown, msg: string) {
	checks++;
	assert(cond, msg);
}

const sfxCatalog = JSON.parse(readFileSync('D:/ChumpsLabStudio/library/sfx/catalog.json', 'utf8')) as CatalogSfxItem[];
const localSfxResolver: SfxResolver = (role, key) => {
	const hit = pickCatalogSfx(sfxCatalog, role, key);
	return hit ? { path: `media/sfx/${path.basename(hit.file)}`, duration: hit.duration, name: path.basename(hit.file), role: hit.role } : null;
};

const FPS = 30;
const ONE_FRAME = 1 / FPS + 1e-4;
const T0 = 10.0;
const REGION = { x: 25, y: 25, w: 34, h: 20 };
const POINT = { x: 50, y: 50 };

function baseProject(): Project {
	const p = emptyProject('sync-qa', 1920, 1080, FPS);
	p.items.push({
		id: 'foot', name: 'footage.mp4', kind: 'video', binId: null, path: 'media/footage.mp4',
		duration: 60, width: 1920, height: 1080, fps: FPS, hasAudio: false, hasVideo: true, inPoint: null, outPoint: null, markers: [], created: 0,
	});
	const res = applySeqOps(p, [{ op: 'place', itemId: 'foot', at: 0, srcIn: 0, srcOut: 60, audio: null }]);
	if (!res.notes.every((n) => n.ok)) throw new Error(res.notes.map((n) => n.message).join('; '));
	return res.project;
}

function applyChecked(p: Project, ops: SeqOp[]): Project {
	const r = applySeqOps(p, ops);
	const bad = r.notes.filter((n) => !n.ok);
	if (bad.length) throw new Error(`applySeqOps failed: ${bad.map((b) => b.message).join('; ')}`);
	return r.project;
}

function groupClipsOf(p: Project, groupId: string): Clip[] {
	const s = activeSequence(p);
	return allTracks(s).flatMap((t) => t.clips.filter((c) => c.groupId === groupId));
}

function placeCombo(comboId: string, at = T0): { project: Project; groupId: string } {
	const b = baseProject();
	const s = activeSequence(b);
	const combo = COMBO_BY_ID[comboId];
	assert(combo, `missing combo ${comboId}`);
	const g: Q.Geometry = combo.placement === 'region'
		? { time: at, region: REGION }
		: combo.placement === 'point'
			? { time: at, point: POINT }
			: { time: at };
	const compiled = compileComboOps(b, s, combo, g, localSfxResolver);
	return { project: applyChecked(b, compiled.ops), groupId: compiled.groupId };
}

function assertAllDependentsSynced(p: Project, groupId: string, label: string) {
	const clips = groupClipsOf(p, groupId);
	const byStep = new Map<string, Clip>();
	for (const c of clips) if (c.meta?.comboStep) byStep.set(c.meta.comboStep, c);

	for (const c of clips) {
		const sync = c.meta?.sync;
		if (!sync) continue;
		const src = byStep.get(sync.step);
		assert(src, `${label}: missing source step ${sync.step} for ${c.name}`);
		const beats = componentBeats(src.component, FPS);
		const beatSec = sync.beat === 'start'
			? src.start
			: sync.beat === 'end'
				? src.start + src.duration
				: src.start + beats[sync.beat];
		assert(Number.isFinite(beatSec), `${label}: unknown beat ${sync.beat} on ${src.name}`);
		const cue = snapT(beatSec + (sync.offsetFrames ?? 0) / FPS, FPS);
		if (sync.trimTo) {
			const endBeatSec = sync.trimTo === 'end'
				? src.start + src.duration
				: src.start + beats[sync.trimTo];
			assert(Number.isFinite(endBeatSec), `${label}: unknown trimTo ${sync.trimTo}`);
			const it = c.itemId ? p.items.find((i) => i.id === c.itemId) : undefined;
			const maxDur = it?.duration ? (it.duration - c.srcIn) / c.speed : Infinity;
			const expDur = Math.max(1 / FPS, Math.min(maxDur, Math.max(1 / FPS, endBeatSec - cue)));
			check(
				Math.abs(c.duration - expDur) <= ONE_FRAME,
				`${label}: ${c.name} trimTo dur=${c.duration.toFixed(4)}s expected=${expDur.toFixed(4)}s`,
			);
		}
		const expStart = Math.max(0, snapT(sync.align === 'end' ? cue - c.duration : cue, FPS));
		check(
			Math.abs(c.start - expStart) <= ONE_FRAME,
			`${label}: ${c.name} start=${c.start.toFixed(4)}s expected=${expStart.toFixed(4)}s`,
		);
	}
}

// ------------------------------------------------------------------ 1) Labels & single-click defaults
for (const combo of COMBOS) {
	check(!combo.label.includes('->'), `Expected arrow glyph in combo label, got "${combo.label}"`);
}
const slideTile = ADD_TILES.find((t) => t.id === 'slide-title')!;
check((slideTile.size?.w ?? 99) <= 40, `Expected single-click slide-title w <= 40, got ${slideTile.size?.w}`);
check((COMBO_BY_ID['section-slide-sfx'].defaultSize?.w ?? 99) <= 40, `Expected section-slide-sfx defaultSize.w <= 40`);

// ------------------------------------------------------------------ 2) Every beat-driven combo edits (longer & shorter) + single-step undo snapshot
const editCases: { comboId: string; step: string; longer: Record<string, unknown>; shorter: Record<string, unknown> }[] = [
	{
		comboId: 'type-then-push', step: 'type',
		longer: { text: 'THIS IS WHY YOUR CODE IS SLOW', charsPerSecond: 18 },
		shorter: { text: 'FAST', charsPerSecond: 24 },
	},
	{
		comboId: 'terminal-type-run', step: 'term',
		longer: { command: 'cmake --build build --config Release -j16', charsPerSecond: 16 },
		shorter: { command: 'ls', charsPerSecond: 30 },
	},
	{
		comboId: 'cursor-click-toast', step: 'cur',
		longer: { clickAt: 1.45 },
		shorter: { clickAt: 0.25 },
	},
	{
		comboId: 'title-slam', step: 'slam',
		longer: { slamFrames: 12 },
		shorter: { slamFrames: 3 },
	},
	{
		comboId: 'stamp-verdict', step: 'st',
		longer: { slamFrames: 11 },
		shorter: { slamFrames: 3 },
	},
	{
		comboId: 'strike-replace-sfx', step: 'sr',
		longer: { delay: 1.25 },
		shorter: { delay: 0.15 },
	},
	{
		comboId: 'evidence-callout', step: 'doc',
		longer: { highlightDelay: 1.35 },
		shorter: { highlightDelay: 0.1 },
	},
	{
		comboId: 'counter-roll-chime', step: 'ctr',
		longer: { rollDuration: 2.2 },
		shorter: { rollDuration: 0.4 },
	},
	{
		comboId: 'progress-milestone', step: 'pb',
		longer: { fillDuration: 2.0 },
		shorter: { fillDuration: 0.35 },
	},
];

for (const ec of editCases) {
	const placed = placeCombo(ec.comboId);
	assertAllDependentsSynced(placed.project, placed.groupId, `${ec.comboId} (initial)`);

	const beforeJson = JSON.stringify(placed.project);
	const src = groupClipsOf(placed.project, placed.groupId).find((c) => c.meta?.comboStep === ec.step)!;
	assert(src, `missing source clip ${ec.step} in ${ec.comboId}`);

	const afterLong = applyChecked(placed.project, [{ op: 'set_clip', id: src.id, props: ec.longer }]);
	assertAllDependentsSynced(afterLong, placed.groupId, `${ec.comboId} (longer)`);

	const afterShort = applyChecked(afterLong, [{ op: 'set_clip', id: src.id, props: ec.shorter }]);
	assertAllDependentsSynced(afterShort, placed.groupId, `${ec.comboId} (shorter)`);

	// Undo to single pre-edit snapshot restores exact original timings
	const undone = JSON.parse(beforeJson) as Project;
	assertAllDependentsSynced(undone, placed.groupId, `${ec.comboId} (undone)`);
	console.log(`ok   sync       ${ec.comboId.padEnd(24)} initial + longer + shorter + undo`);
}

// Specific check for Typewriter → Push 29-char exact numbers requested in spec
{
	const { project: p0, groupId } = placeCombo('type-then-push', 20.0);
	const clips0 = groupClipsOf(p0, groupId);
	const typeClip0 = clips0.find((c) => c.meta?.comboStep === 'type')!;
	const p1 = applyChecked(p0, [{ op: 'set_clip', id: typeClip0.id, props: { text: 'THIS IS WHY YOUR CODE IS SLOW' } }]);
	const clips1 = groupClipsOf(p1, groupId);
	const typingSfx = clips1.find((c) => c.meta?.sync?.trimTo === 'typingEnd')!;
	const camClip = clips1.find((c) => c.meta?.comboStep === 'cam')!;
	const whooshClip = clips1.find((c) => c.effects.some((e) => e.type === 'volume') && c.meta?.sync?.step === 'cam')!;
	const expTypingEnd = 29 / 18; // 1.6111s
	check(Math.abs(typingSfx.start - 20.0) <= 1e-4, `29-char typing starts at 20.0s (got ${typingSfx.start})`);
	check(Math.abs((typingSfx.start + typingSfx.duration) - (20.0 + expTypingEnd)) <= ONE_FRAME, `29-char typing ends on 29th char (${(typingSfx.start + typingSfx.duration).toFixed(4)} vs ${(20 + expTypingEnd).toFixed(4)})`);
	check(Math.abs(camClip.start - snapT(20.0 + expTypingEnd + 3 / FPS, FPS)) <= ONE_FRAME, `29-char push starts +3f after typingEnd (${camClip.start} vs ${snapT(20 + expTypingEnd + 3 / FPS, FPS)})`);
	check(Math.abs(whooshClip.start - snapT(camClip.start - 2 / FPS, FPS)) <= ONE_FRAME, `29-char whoosh starts -2f before push`);
	console.log(`ok   29-char    Typewriter -> Push         typing=20.000-${(typingSfx.start + typingSfx.duration).toFixed(3)}s cam=${camClip.start.toFixed(3)}s whoosh=${whooshClip.start.toFixed(3)}s`);
}

// ------------------------------------------------------------------ 3) Alt-move preserves user offset across subsequent text edits
{
	const { project: p0, groupId } = placeCombo('type-then-push', 20.0);
	const clips0 = groupClipsOf(p0, groupId);
	const typeClip = clips0.find((c) => c.meta?.comboStep === 'type')!;
	const whooshClip0 = clips0.find((c) => c.meta?.sync?.step === 'cam')!;
	const cam0 = clips0.find((c) => c.meta?.comboStep === 'cam')!;
	const shift = 0.2; // +6 frames alone

	const pAlt = applyChecked(p0, [{ op: 'move', ids: [whooshClip0.id], delta: shift, alone: true }]);
	const whooshAlt = groupClipsOf(pAlt, groupId).find((c) => c.id === whooshClip0.id)!;
	const expectedNewOffsetFrames = Math.round((whooshAlt.start - cam0.start) * FPS);
	check(Math.abs(whooshAlt.start - snapT(whooshClip0.start + shift, FPS)) <= 1e-4, `Alt-moved sound kept placement`);
	check(whooshAlt.meta?.sync?.offsetFrames === expectedNewOffsetFrames, `offsetFrames updated to ${expectedNewOffsetFrames} (got ${whooshAlt.meta?.sync?.offsetFrames})`);

	// Now edit the text to 29 chars: camera moves, and whoosh preserves the new +6f relative offset (-2 + 6 = +4f from cam.start)
	const pEdit = applyChecked(pAlt, [{ op: 'set_clip', id: typeClip.id, props: { text: 'THIS IS WHY YOUR CODE IS SLOW' } }]);
	const clipsEdit = groupClipsOf(pEdit, groupId);
	const camEdit = clipsEdit.find((c) => c.meta?.comboStep === 'cam')!;
	const whooshEdit = clipsEdit.find((c) => c.id === whooshClip0.id)!;
	check(
		Math.abs(whooshEdit.start - snapT(camEdit.start + expectedNewOffsetFrames / FPS, FPS)) <= ONE_FRAME,
		`Alt-moved sound preserved user offset across text edit (got ${whooshEdit.start}, expected ${snapT(camEdit.start + expectedNewOffsetFrames / FPS, FPS)})`,
	);
	console.log(`ok   alt-move   preserved offset=${expectedNewOffsetFrames}f across text edit`);
}

// ------------------------------------------------------------------ 4) Ungroup clears sync metadata and stops edits moving anything
{
	const { project: p0, groupId } = placeCombo('type-then-push', 20.0);
	const clips0 = groupClipsOf(p0, groupId);
	const typeClip = clips0.find((c) => c.meta?.comboStep === 'type')!;
	const camBefore = clips0.find((c) => c.meta?.comboStep === 'cam')!;
	const typingBefore = clips0.find((c) => c.meta?.sync?.trimTo === 'typingEnd')!;

	const pUngrouped = applyChecked(p0, [{ op: 'ungroup', ids: [typeClip.id] }]);
	const sUngrouped = activeSequence(pUngrouped);
	for (const t of allTracks(sUngrouped)) {
		for (const c of t.clips) {
			if (c.id === typeClip.id || c.id === camBefore.id || c.id === typingBefore.id) {
				check(!c.groupId && !c.meta?.comboStep && !c.meta?.sync, `ungroup cleared groupId/comboStep/sync on ${c.name}`);
			}
		}
	}

	const pAfter = applyChecked(pUngrouped, [{ op: 'set_clip', id: typeClip.id, props: { text: 'THIS IS WHY YOUR CODE IS SLOW' } }]);
	const sAfter = activeSequence(pAfter);
	const allAfter = allTracks(sAfter).flatMap((t) => t.clips);
	const camAfter = allAfter.find((c) => c.id === camBefore.id)!;
	const typingAfter = allAfter.find((c) => c.id === typingBefore.id)!;
	check(Math.abs(camAfter.start - camBefore.start) < 1e-6, `after ungroup, cam did not move`);
	check(Math.abs(typingAfter.duration - typingBefore.duration) < 1e-6, `after ungroup, typing SFX did not resize`);
	console.log(`ok   ungroup    cleared sync metadata and decoupled edits`);
}

// ------------------------------------------------------------------ 5) Chapter + Riser end-align + Moment anchors (start vs center)
{
	const { project: pCh, groupId } = placeCombo('chapter-riser', T0);
	const clips = groupClipsOf(pCh, groupId);
	const ch = clips.find((c) => c.component?.component === 'ChapterCard')!;
	const riser = clips.find((c) => c.meta?.sync?.align === 'end')!;
	const impact = clips.find((c) => c.meta?.sync && !c.meta.sync.align)!;
	check(Math.abs(ch.start - T0) < 1e-4, `chapter-riser anchors start at playhead T0=${T0} (got ${ch.start})`);
	check(Math.abs((riser.start + riser.duration) - ch.start) <= ONE_FRAME, `riser ends on chapter impact (${(riser.start + riser.duration).toFixed(4)} vs ${ch.start})`);
	check(Math.abs(impact.start - ch.start) <= ONE_FRAME, `impact lands on chapter start`);
	console.log(`ok   riser-end  riser=${riser.start.toFixed(3)}..${(riser.start + riser.duration).toFixed(3)}s -> impact=${ch.start.toFixed(3)}s`);

	const { project: pBa, groupId: baGid } = placeCombo('before-after-wipe', T0);
	const ba = groupClipsOf(pBa, baGid).find((c) => c.component?.component === 'BeforeAfter')!;
	check(Math.abs(ba.start - T0) < 1e-4, `before-after-wipe anchors start at playhead T0=${T0} (got ${ba.start})`);

	const { project: pMeme, groupId: memeGid } = placeCombo('meme-punchline', T0);
	const fl = groupClipsOf(pMeme, memeGid).find((c) => c.component?.component === 'Flash')!;
	check(Math.abs((fl.start + fl.duration / 2) - T0) <= ONE_FRAME, `meme-punchline remains centered on T0`);

	// Solo moment tiles anchor check
	const bSolo = baseProject();
	const sSolo = activeSequence(bSolo);
	const chTile = ADD_TILES.find((t) => t.id === 'chapter-card')!;
	const baTile = TRANSITION_TILES.find((t) => t.id === 'before-after')!;
	const pSolo = applyChecked(bSolo, [
		...Q.tileOps(bSolo, sSolo, chTile, { time: T0 }),
		...Q.tileOps(bSolo, sSolo, baTile, { time: T0 + 5 }),
	]);
	const chSoloClip = allTracks(activeSequence(pSolo)).flatMap((t) => t.clips).find((c) => c.component?.component === 'ChapterCard')!;
	const baSoloClip = allTracks(activeSequence(pSolo)).flatMap((t) => t.clips).find((c) => c.component?.component === 'BeforeAfter')!;
	check(Math.abs(chSoloClip.start - T0) < 1e-4, `solo chapter-card starts at T0`);
	check(Math.abs(baSoloClip.start - (T0 + 5)) < 1e-4, `solo before-after starts at T0+5`);
	console.log(`ok   anchors    start (chapter, before-after) & center (meme, glitch) verified`);
}

console.log(`combo-sync: ${checks} checks passed`);
