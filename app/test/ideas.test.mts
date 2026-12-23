/** Pictures for ideas: the table is sound, words find the right drawing, and every drawing is a valid clip. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { REGISTRY } from '@cls/engine/src/components/registry';
import { IDEAS, ideaProps, ideasIn, ideaSvg, searchIdeas } from '../shared/ideas';

let n = 0;
const check = (name: string, ok: boolean, info = '') => { n++; assert.ok(ok, `${name} ${info}`); };
const say = (s: string, loose = false) => ideasIn(s.split(' ').map((text) => ({ text })), { loose }).map((h) => h.idea.id);

const gen = spawnSync(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'scripts/gen-ideas.mts', '--check'], { encoding: 'utf8' });
check('the generated table is up to date', gen.status === 0, gen.stderr);
check('there are plenty of pictures', IDEAS.length > 240 && new Set(IDEAS.map((i) => i.id)).size === IDEAS.length);
for (const i of IDEAS) {
	check(`${i.id} fills shapes it has`, i.fill.every((k) => k < i.nodes.length));
	const parsed = REGISTRY.IdeaPicture.props.safeParse(ideaProps(i));
	check(`${i.id} is a valid clip`, parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues[0]));
	check(`${i.id} draws only known shapes`, i.nodes.every(([t]) => ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(t)));
	check(`${i.id} is a clean svg`, !/undefined|NaN|<script/i.test(ideaSvg(i)));
}

// spoken words, in the forms people say them
for (const [said, want] of [
	['the server is down', 'server'], ['I turned off the wifi', 'wifi'], ['two bugs left', 'bug'], ['stop copying it', 'copy'], ['the deadline is tomorrow', 'calendar-days'],
	['dark mode', 'moon'], ['it takes forever', 'hourglass'], ['pointers are scary', 'pointer'], ['save me', 'life-buoy'], ['one click', 'mouse-pointer-click'], ['your password leaked', 'key'],
] as const) check(`"${said}"`, say(said)[0] === want, `gave ${say(said).join(', ') || 'nothing'}`);
check('a longer name hides the words inside it', !say('dark mode is on').includes('sun') && say('dark mode is on')[0] === 'moon');
check('everyday words stay quiet', !say('I like this one right here').length, say('I like this one right here').join());
check('unless they are asked for', say('time', true)[0] === 'clock');
check('nothing for nothing', !say('').length && !say('... !').length);
const hit = ideasIn(['please', 'open', 'the', 'terminal'].map((text) => ({ text })))[0];
check('it knows which word it stands for', hit.at === 3 && hit.count === 1 && hit.word === 'terminal');

// the search box takes half a word
check('half a word is enough', searchIdeas('termin')[0].id === 'terminal' && searchIdeas('dead')[0].words.some((w) => w.startsWith('dead')));
check('no query lists them all in order', searchIdeas('', 10).length === 10);
check('nonsense finds nothing', !searchIdeas('zzzqx').length);
console.log(`ideas: ${n} checks passed`);
