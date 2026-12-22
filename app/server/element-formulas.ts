import { exprNames } from '@cls/engine/src/element/expr';
import { coerceAttr, coerceNum, type NodeSpec } from '@cls/engine/src/element/spec';

/** Translate generated arithmetic into the element language. Invalid input is left for spec validation. */
function normalizeExpression(raw: string): string {
	// "$flameSize" inside a formula is the parameter flameSize: the "$" belongs to whole values only.
	const source = raw.replace(/\$(?=[A-Za-z_])/g, '');
	if (!/[?'"]/.test(source) || source.length > 512) return source;
	const text = source.replace(/(['"])(-?(?:\d+(?:\.\d*)?|\.\d+))\1/g, '$2');
	if (/['"]/.test(text)) return source;
	let index = 0;
	function expression(): string {
		let out = '';
		while (index < text.length && !/[?:,)]/.test(text[index])) {
			const char = text[index++];
			if (char !== '(') { out += char; continue; }
			const args = [expression()];
			while (text[index] === ',') { index++; args.push(expression()); }
			if (text[index++] !== ')') throw new Error('unclosed expression');
			out += `(${args.join(',')})`;
		}
		if (text[index] !== '?') return out;
		index++;
		const yes = expression();
		if (text[index++] !== ':') throw new Error('incomplete conditional');
		return `if(${out.trim()},${yes.trim()},${expression().trim()})`;
	}
	try {
		const result = expression();
		if (index !== text.length) return source;
		exprNames(result);
		return result;
	} catch {
		return source;
	}
}

function normalizeTemplates(value: string): string {
	return value.replace(/\{\{([^{}]+)\}\}/g, (_, expr: string) => `{{${normalizeExpression(expr)}}}`);
}

/** A caption that is only a formula ("=floor(count*(1-t/duration))") is meant as a number, not printed as code. */
function normalizeText(value: string): string {
	const bare = /^=\s*([\w\s.+\-*/%^(),<>]+)$/.exec(value.trim())?.[1];
	if (bare && /[\d(]/.test(bare)) { try { const expr = normalizeExpression(bare); exprNames(expr); return `{{${expr}}}`; } catch { /* ordinary text that starts with "=" */ } }
	return normalizeTemplates(value);
}

/**
 * Coordinates in a list ("90,140 100,=140+$size 110,140"): a formula there has to be a {{template}}, but small models
 * write it the way single numbers are written, and the shape then silently disappears.
 */
function normalizeGeometry(value: string): string {
	if (!/[=$]/.test(value.replace(/\{\{[^{}]*\}\}/g, ''))) return normalizeTemplates(value);
	const tokens: string[] = [];
	let depth = 0, cur = '';
	for (const char of value) {
		if (char === '(' || char === '{') depth++;
		if (char === ')' || char === '}') depth--;
		if (depth === 0 && /[\s,]/.test(char)) { tokens.push(cur, char); cur = ''; } else cur += char;
	}
	tokens.push(cur);
	return tokens.map((token) => {
		const formula = /^([MmLlHhVvCcSsQqTtAa]?)=(.+)$/.exec(token), ref = /^([MmLlHhVvCcSsQqTtAa]?)\$([A-Za-z_]\w*)$/.exec(token);
		return formula ? `${formula[1]}{{${normalizeExpression(formula[2])}}}` : ref ? `${ref[1]}{{${ref[2]}}}` : normalizeTemplates(token);
	}).join('');
}

function normalizeValue(value: string): string {
	return value.startsWith('=') ? `=${normalizeExpression(value.slice(1))}` : normalizeTemplates(value);
}

const normalizeNumber = (value: string | number) => typeof value === 'string' ? normalizeValue(String(coerceNum(value))) : value;

/** The caller supplies parsed nodes so labels, identifiers and parameter defaults keep their literal values. */
export function normalizeElementNodes(nodes: NodeSpec[]): void {
	function normalizeFields(record: Record<string, unknown>, keys: readonly string[]) {
		for (const key of keys) {
			const value = record[key];
			if (typeof value === 'string') record[key] = normalizeNumber(value);
			else if (Array.isArray(value)) record[key] = value.map(normalizeNumber);
		}
	}
	function normalizeTiming(record: Pick<NodeSpec, 'show' | 'repeat' | 'appear'>) {
		normalizeFields(record, ['show']);
		if (record.repeat) normalizeFields(record.repeat, ['count']);
		if (record.appear) normalizeFields(record.appear, ['at', 'until', 'duration']);
	}
	for (const node of nodes) {
		normalizeTiming(node);
		if (node.origin) node.origin = [normalizeNumber(node.origin[0]), normalizeNumber(node.origin[1])];
		if (node.text) node.text = normalizeText(node.text);
		for (const [key, value] of Object.entries(node.attrs ?? {})) {
			if (typeof value === 'string') node.attrs![key] = key === 'points' || key === 'd' ? normalizeGeometry(value) : normalizeValue(String(coerceAttr(key, value)));
		}
		for (const anim of node.anim ?? []) normalizeFields(anim, ['from', 'to', 'duration', 'period', 'delay', 'phase', 'rate']);
		if (node.camera) normalizeFields(node.camera, ['yaw', 'pitch', 'zoom']);
		for (const object of node.objects ?? []) {
			normalizeTiming(object);
			normalizeFields(object, ['size', 'at', 'to', 'rotate', 'opacity', 'fontSize', 'width']);
			if (object.text) object.text = normalizeText(object.text);
		}
		if (node.children) normalizeElementNodes(node.children);
	}
}
