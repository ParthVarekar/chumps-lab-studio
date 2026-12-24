// Stands in for Codex and Claude Code in test/minds.test.mts. The file `says` beside `seen.json` tells what it does; what it was given is written to seen.json.
const fs = require('node:fs'), path = require('node:path'), place = process.env.STAND_IN, args = process.argv.slice(2), says = fs.readFileSync(path.join(place, 'says'), 'utf8').trim(), codex = args[0] === 'exec' || args[0] === 'login';
if (args.at(-1) === 'status') { // (Claude Code with its user's settings may be led to somebody else, and calls that "signed in" too)
	if (!codex && args[args.indexOf('--setting-sources') + 1] !== 'local') { console.log('{ "loggedIn": true, "authMethod": "oauth_token" }'); process.exit(0); }
	const out = says === 'signed out'; if (codex) console.error(out ? 'Not logged in' : 'Logged in using ChatGPT'); else console.log(JSON.stringify({ loggedIn: !out }, null, 2)); process.exit(out ? 1 : 0); }
const asked = fs.readFileSync(0, 'utf8'), seen = path.join(place, 'seen.json'), before = fs.existsSync(seen) ? JSON.parse(fs.readFileSync(seen, 'utf8')) : [];
fs.writeFileSync(seen, JSON.stringify([...before, { args, asked, env: Object.keys(process.env), cwd: process.cwd(), files: fs.readdirSync('.') }]));
const answer = (text) => { if (codex) fs.writeFileSync(args[args.indexOf('-o') + 1], text); else console.log(JSON.stringify({ type: 'result', is_error: false, result: '', structured_output: JSON.parse(text) })); process.exit(0); };
if (says === 'limit') { if (codex) console.error("ERROR: You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Dec 27th, 2026 10:52 PM."); else console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your limit · resets 7pm (Europe/Berlin)" })); process.exit(1); }
if (says === 'nonsense') answer('{"strong":[],"weak":[]}');
if (says === 'slow') setTimeout(() => {}, 60000);
else {
	const lines = [...asked.matchAll(/^(\d+)\. (.+)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }));
	// A little too much on purpose: a number that doesn't exist, and more words than were asked for.
	answer(JSON.stringify(/Where does something new begin/.test(asked) ? { chapters: [{ n: 4, title: 'The first part' }, { n: 12, title: 'The second part of it all' }, { n: 9999, title: 'Nowhere' }] } : { strong: [{ n: lines[1].n, text: lines[1].text }, { n: 9999, text: 'does not exist' }], weak: [] }));
}
