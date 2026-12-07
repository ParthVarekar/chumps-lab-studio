import assert from 'node:assert/strict';
import { evalExpr } from '@cls/engine/src/element/expr';
import type { NodeSpec } from '@cls/engine/src/element/spec';
import { normalizeElementNodes } from '../server/element-formulas';
import { messagesFor, verify } from '../server/elements';

const nodes: NodeSpec[] = [
	{
		type: 'rect',
		attrs: { x: 10, y: '100-(i==0?20:i==1?30:40)', width: 20, height: '=max(1,i==0?"20":30)', fill: 'accent' },
		anim: [{ prop: 'opacity', kind: 'sin', from: 0.25, to: 1, period: 1 }],
	},
	{ type: 'text', text: 'Ready? {{i==0?"72":30}}%' },
];
normalizeElementNodes(nodes);
assert.equal(nodes[0].attrs?.y, '=100-(if(i==0,20,if(i==1,30,40)))');
assert.equal(evalExpr(String(nodes[0].attrs?.y).slice(1), { i: 2 }), 60);
assert.equal(nodes[0].attrs?.height, '=max(1,if(i==0,20,30))');
assert.equal(nodes[1].text, 'Ready? {{if(i==0,72,30)}}%');
assert.equal(nodes[0].attrs?.fill, 'accent');
assert.equal(verify({ name: 'Bars', viewBox: [200, 200], nodes }).issues.some((issue) => issue.level === 'error'), false);

const literal: NodeSpec[] = [{ type: 'text', text: '=Ready? Yes: No', attrs: { x: '=i?"left":"right"', y: '=i?20' } }];
normalizeElementNodes(literal);
assert.equal(literal[0].text, '=Ready? Yes: No');
assert.equal(literal[0].attrs?.x, '=i?"left":"right"');
assert.equal(literal[0].attrs?.y, '=i?20');

const context = { heard: '', nums: [], near: [], colour: null };
const first = messagesFor({ dir: '', brief: 'First brief', time: 0, duration: 2 }, context);
const second = messagesFor({ dir: '', brief: 'Second brief', time: 10, duration: 2 }, context);
assert.deepEqual(first.slice(0, -1), second.slice(0, -1));
assert.equal(first.at(-1)?.content, 'REQUEST: First brief');
console.log('Element formula and prompt checks passed');
