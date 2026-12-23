// Licences the seller signs: for the press, for a customer without internet, or if the shop is ever gone. The text goes into the same field
// as a key from the shop. The app holds only the public half of the pair. Guide: docs/product/licence-keys.md. From app/:
//   node ../node_modules/tsx/dist/cli.mjs scripts/licence-sign.mts keys <folder outside this repository>      once; keep the private file safe
//   node ../node_modules/tsx/dist/cli.mjs scripts/licence-sign.mts sign <private file> --name "Marta Example" [--until 2027-12-31] [--id press-3]
//   node ../node_modules/tsx/dist/cli.mjs scripts/licence-sign.mts check "CLS1.…"
import { createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LicenceConfig } from '../shared/licence';
import { readSigned, signLicence } from '../server/licence';

const [what, arg, ...rest] = process.argv.slice(2), flag = (k: string) => (rest.includes(`--${k}`) ? rest[rest.indexOf(`--${k}`) + 1] : undefined);
const fail = (text: string): never => { console.error(text); process.exit(2); };
const root = path.resolve(import.meta.dirname, '../..');
if (what === 'keys' && arg) {
	const dir = path.resolve(arg), inside = path.relative(root, dir);
	if (!inside || (!inside.startsWith('..') && !path.isAbsolute(inside))) fail('Choose a folder outside this repository: whoever has the private file can make licences.');
	const [secret, open] = ['licence-private.pem', 'licence-public.pem'].map((f) => path.join(dir, f));
	if (existsSync(secret)) fail(`${secret} exists already. Licences signed with it would stop working with a new pair.`);
	const pair = generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
	mkdirSync(dir, { recursive: true });
	writeFileSync(secret, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
	writeFileSync(open, publicKey);
	console.log(`Private half: ${secret}\n  Put it into your password manager, and never into this repository.\nPublic half, for app/licence.config.json:\n  "publicKey": ${JSON.stringify(publicKey)}`);
} else if (what === 'sign' && arg) {
	const name = flag('name') ?? fail('Who is it for? --name "…" (the app shows it)');
	console.log(signLicence({ id: flag('id') ?? randomBytes(4).toString('hex'), name, issued: new Date().toISOString().slice(0, 10), until: flag('until') ?? null }, createPrivateKey(readFileSync(arg))));
} else if (what === 'check' && arg) {
	const cfg = LicenceConfig.parse(JSON.parse(readFileSync(path.join(root, 'app/licence.config.json'), 'utf8')));
	if (!cfg.publicKey) fail('app/licence.config.json has no publicKey yet, so the app would not accept any signed licence.');
	const r = readSigned(arg.trim(), cfg);
	if ('why' in r) fail(r.why); else console.log(`${r.licence.name} (${r.licence.id}), ${r.licence.until ? `until ${r.licence.until}` : 'without an end'}: valid`);
} else fail('keys <folder> · sign <private file> --name "…" [--until yyyy-mm-dd] [--id …] · check "CLS1.…"');
