// One-click cuts, looks and the pictures on the tiles: the rules behind the Effects panel.
//   node ../node_modules/tsx/dist/cli.mjs test/cuts.test.mts      (from app/)
import { STYLE_CATALOGUE } from '../shared/style';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { inkOn } from '@cls/engine/src/look/flat';
import { getLook, LOOKS } from '@cls/engine/src/look/index';
import { LookTokens } from '@cls/engine/src/look/style-schema';
import { EFFECT_BY_TYPE, TRANSITION_BY_TYPE } from '@cls/engine/src/seq/defs';
import { emptyProject } from '@cls/engine/src/seq/migrate';
import { transitionWindows } from '@cls/engine/src/seq/render';
import type { Project } from '@cls/engine/src/seq/schema';
import { binOps } from '../server/film';
import { effectTileOps, LIGHT_TILES, tileTargets } from '../shared/effect-tiles';
import { CUT_SOUND, CUT_TILES, cutNear, cutOps, cutsOf } from '../shared/cuts';
import { SCENE_TILES } from '../shared/scenes';
import { applySeqOps, ownCopy, type SeqOp } from '../shared/seqops';
import { COMBOS } from '../src/pro/combos';
import * as Q from '../src/pro/quick';
import { ADD_TILES, CAPTION_STYLES, EFFECT_TILES, TRANSITION_TILES } from '../src/ui/tiles';

const run = (p: Project, ops: unknown[]) => { const r = applySeqOps(p, ops as SeqOp[], 'user'); assert.deepEqual(r.notes.filter((n) => !n.ok).map((n) => n.message), []); return ownCopy(r.project); };
const item = (id: string, kind: string, duration: number) => ({ id, name: id, kind, path: `media/${id}`, duration, width: 1920, height: 1080, hasAudio: kind === 'audio', hasVideo: kind === 'video', binId: null, fps: 30 });
let p = emptyProject('cuts', 1920, 1080, 30);
p.items = [item('a.mp4', 'video', 60), item('fx.wav', 'audio', 0.4)] as never;
const clip = (track: string, at: number, duration: number, srcIn = 5) => ({ op: 'add_clip', track, at, duration, srcIn, itemId: 'a.mp4', name: `${track} ${at}` });
p = run(p, [clip('V1', 0, 4), clip('V1', 4, 3), clip('V1', 7, 0.6), clip('V1', 9, 2), clip('V2', 1, 1), clip('V2', 2, 5)]);
const seq = () => p.sequences[0];

// ---- which cut a tile means: where the visible picture changes
const cuts = () => cutsOf(p, seq()).map((c) => [c.at, c.clip.start, c.side]), v2 = () => seq().videoTracks[1];
assert.deepEqual(cuts(), [[1, 1, 'in'], [2, 2, 'in'], [7, 2, 'out']], 'a cut below another picture is not a cut');
v2().hidden = true; assert.deepEqual(cuts(), [[4, 4, 'in'], [7, 7, 'in']], 'with that track hidden, the ones below are'); v2().hidden = false;
assert.equal(cutNear(p, seq(), 4.4)!.at, 2); assert.equal(cutNear(p, seq(), 50)!.at, 7, 'far away: the nearest one');
assert.equal(cutNear(p, seq(), 6.9, [v2().clips.find((c) => c.start === 1)!.id])!.at, 2, 'a selected clip keeps the tile to its own cuts');
v2().locked = true; assert.equal(cutNear(p, seq(), 2), undefined, 'not on a locked track'); v2().locked = false;
assert.equal(cutNear(p, emptyProject('none', 1920, 1080, 30).sequences[0], 0), undefined);
// Scenes fill the frame, words over the video do not; a statement that slices open needs no cut at its end.
const scene = (at: number, duration: number, props: object, component = 'FilmStatement') => ({ op: 'add_clip', track: 'V3', at, duration, name: 'scene', component: { component, props: { text: 'Now', ...props }, box: { x: 0, y: 0, w: 100, h: 100, rotation: 0 }, space: 'screen', enter: { preset: 'cut', direction: 'center', durationFrames: 0 } } });
{
	const q = run(p, [scene(3, 1, {}), scene(5, 1, { over: true })]), z = run(p, [scene(3, 1, { effect: 'slice' })]);
	assert.deepEqual(cutsOf(q, q.sequences[0]).filter((c) => c.at >= 3 && c.at < 7).map((c) => [c.at, c.clip.start, c.side, c.align]), [[3, 3, 'in', 'start'], [4, 3, 'out', 'start']], 'a scene enters and leaves over the footage');
	assert.deepEqual(cutsOf(z, z.sequences[0]).map((c) => c.at).filter((t) => t >= 3 && t < 7), [3]);
	const out = cutsOf(q, q.sequences[0]).find((c) => c.at === 4)!, done = run(q, cutOps(q, q.sequences[0], CUT_TILES[0], out));
	assert.deepEqual([done.sequences[0].videoTracks[2].clips[0].tOut?.type, done.sequences[0].videoTracks[2].clips[0].tOut?.align], ['razor_slice', 'start']);
	const w = transitionWindows(done.sequences[0].videoTracks[2], done.sequences[0].videoTracks[2].clips[0]);
	assert.ok(w.post > 0.5 && w.tailWin![0] === 1, 'the scene opens after its end, onto the picture that follows');
}
p = ownCopy(p); v2().clips = [];
// ---- what it does there
const [slice, dive] = [CUT_TILES[0], CUT_TILES[1]], sound = { itemId: 'fx.wav', duration: 0.4, gain: 0, track: () => ({ ops: [], track: 'A2' }) };
p = run(p, cutOps(p, seq(), slice, cutNear(p, seq(), 4)!, sound));
const tIn = () => seq().videoTracks[0].clips.find((c) => c.start === 4)!.tIn!, heard = () => seq().audioTracks.flatMap((t) => t.clips).filter((c) => c.meta.reason === CUT_SOUND);
assert.deepEqual([tIn().type, tIn().duration, tIn().align], ['razor_slice', 0.9, 'center']);
assert.equal(heard().length, 1); assert.ok(heard()[0].start >= 3.5 && heard()[0].start < 4, 'the sound starts with the move');
p = run(p, cutOps(p, seq(), dive, cutNear(p, seq(), 4)!, sound));
assert.equal(tIn().type, 'dive'); assert.equal(heard().length, 1, 'another tile on the same cut replaces its sound too');
p = run(p, cutOps(p, seq(), slice, cutNear(p, seq(), 7)!));
assert.ok(seq().videoTracks[0].clips.find((c) => c.start === 7)!.tIn!.duration <= 0.54 + 1 / 30, 'no longer than the shortest clip allows');
for (const t of CUT_TILES) assert.equal(TRANSITION_BY_TYPE[t.type]?.kind, 'video', t.id);

// ---- effects of light, lens and film: onto the selection or what is seen, and off again
for (const t of LIGHT_TILES) { const def = EFFECT_BY_TYPE[t.type]; assert.equal(def?.kind, 'video', t.id); for (const [k, v] of Object.entries(t.params ?? {})) { const d = def.params.find((q) => q.key === k); assert.ok(d && (!d.options || d.options.includes(String(v))), `${t.id}: ${k}`); } }
{
	const [framed, blurred] = LIGHT_TILES, at = () => tileTargets(p, seq(), framed, 1), fx = () => at()[0].effects.filter((e) => e.type === 'frame');
	assert.equal(at()[0].start, 0, 'the picture at this time'); assert.equal(tileTargets(p, seq(), framed, 1, [seq().videoTracks[0].clips[1].id])[0], seq().videoTracks[0].clips[1], 'or the selected one');
	p = run(p, effectTileOps(framed, at())); assert.equal(fx().length, 1);
	p = run(p, effectTileOps(blurred, at())); assert.deepEqual(fx().map((e) => e.params.background), ['The Picture, Blurred'], 'another version replaces the first');
	p = run(p, effectTileOps(blurred, at())); assert.equal(fx().length, 0, 'a second click takes it off');
	assert.deepEqual(tileTargets(p, seq(), framed, 500), []);
}

// ---- looks
for (const [id, look] of Object.entries(LOOKS)) { LookTokens.parse(look); assert.equal(look.name, id); }
assert.ok(getLook('launch').flat && !getLook('footage-first').flat && !getLook('terminal-noir').flat);
assert.deepEqual(['#FFB224', '#fff', '#121316', '#0A84FF', 'rgb(255, 106, 74)', '#5b21b6'].map((c) => /#\w{6}/.exec(inkOn(c))![0]), ['#121316', '#121316', '#F6F6F2', '#121316', '#121316', '#F6F6F2'], 'type stays readable on any colour');
const title = ADD_TILES.find((t) => t.id === 'title')!;
p = run(p, [{ op: 'set_sequence', look: 'launch' }]); p = run(p, Q.tileOps(p, seq(), title, { time: 1, point: { x: 50, y: 50 } }));
const made = () => seq().videoTracks.flatMap((t) => t.clips).filter((c) => c.component?.component === 'Title');
assert.equal((made()[0].component!.props as { uppercase: boolean }).uppercase, false, 'a flat look writes titles as they are typed');
(made()[0].component as { look?: string }).look = 'footage-first';
p = run(p, [{ op: 'set_sequence', look: 'terminal-noir' }]);
assert.ok(!('look' in made()[0].component!), 'a new look reaches graphics that had one of their own');
p = run(p, Q.tileOps(p, seq(), title, { time: 20, point: { x: 50, y: 50 } }));
assert.equal((made().find((c) => c.start > 15)!.component!.props as { uppercase: boolean }).uppercase, true, 'the other looks keep their capitals');

// ---- media that tools bring along is filed away once
const tidy = binOps(p, 'Scene sounds', ['media/fx.wav']);
p = run(p, tidy); assert.equal(p.bins.find((b) => b.id === p.items.find((i) => i.id === 'fx.wav')!.binId)!.name, 'Scene sounds');
assert.deepEqual(binOps(p, 'Scene sounds', ['media/fx.wav']), []);

// ---- every tile has its little film
const dir = new URL('../src/pro/previews/', import.meta.url), tiles = [...SCENE_TILES, ...CUT_TILES, ...LIGHT_TILES, ...ADD_TILES, ...EFFECT_TILES, ...TRANSITION_TILES, ...Q.ZOOM_TILES].map((t) => t.id).concat(COMBOS.map((c) => c.id).filter((id) => id !== 'meme-punchline'), Q.MOODS.map((m) => `mood-${m}`), CAPTION_STYLES.map((c) => `cap-${c.id}`));
assert.deepEqual(tiles.filter((id) => !existsSync(new URL(`${id}.webp`, dir)) || !existsSync(new URL(`${id}.still.webp`, dir))), [], 'missing films: run scripts/tile-previews.mts or scene-previews.mts');
assert.deepEqual(readdirSync(dir).filter((f) => !tiles.includes(f.replace(/(\.still)?\.webp$/, '')) && !STYLE_CATALOGUE.presets[/^style-(.+?)(\.still)?\.webp$/.exec(f)?.[1] ?? '']), [], 'films of tiles that are gone');
const heavy = (styles: boolean) => readdirSync(dir).filter((f) => f.startsWith('style-') === styles).reduce((a, f) => a + statSync(new URL(f, dir)).size, 0);
assert.ok(heavy(false) < 5e6 && heavy(true) < 6e6, 'the films stay small');
assert.ok(readFileSync(new URL('../../engine/src/look/index.gen.ts', import.meta.url), 'utf8').includes('launch.json'));
assert.ok(REGISTRY.Title);
console.log(`Cuts, looks and tile films: all checks passed (${tiles.length} tiles)`);
process.exit(0);
