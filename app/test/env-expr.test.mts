import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { envExpr } from '@cls/engine/scripts/lib/pipeline2';

// Small piecewise-linear check: exact boundary evaluation
const small: [number, number][] = [[0, 0.2], [2, 1.0], [5, 0.5]];
const exprSmall = envExpr(small, 0);
const evalAt = (expr: string, t: number): number => {
	const js = expr.replace(/if\(/g, '((c,a,b)=>c?a:b)(').replace(/lt\(/g, '((x,y)=>x<y?1:0)(');
	return Number(Function('t', `return ${js}`)(t));
};
assert.ok(Math.abs(evalAt(exprSmall, -0.5) - 0.2) < 1e-4);
assert.ok(Math.abs(evalAt(exprSmall, 1.0) - 0.6) < 1e-4);
assert.ok(Math.abs(evalAt(exprSmall, 3.5) - 0.75) < 1e-4);
assert.ok(Math.abs(evalAt(exprSmall, 6.0) - 0.5) < 1e-4);

// Large ducked envelope (300 points): must stay shallow enough for FFmpeg av_expr_parse
const many: [number, number][] = [];
for (let i = 0; i < 300; i++) many.push([i * 0.4, i % 2 === 0 ? 0.2 : 1.0]);
const exprMany = envExpr(many, 0);
assert.ok(Math.abs(evalAt(exprMany, 0.2) - 0.6) < 1e-4);
assert.ok(Math.abs(evalAt(exprMany, 59.8) - 0.6) < 1e-4);

const r = spawnSync('ffmpeg', [
	'-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-t', '1', '-i', 'sine=r=48000',
	'-af', `volume='${exprMany}':eval=frame`, '-f', 'null', '-',
], { encoding: 'utf8' });
assert.equal(r.status, 0, `ffmpeg rejected 300-point envExpr: ${r.stderr}`);

console.log('envExpr balanced-tree and FFmpeg checks passed');
