// Licence keys and the trial (server/licence.ts), against a stand-in for Polar that answers like the real one (test/lib/polar.ts).
// Nothing leaves this PC, and the settings of the person who runs it stay untouched. From app/:
//   node ../node_modules/tsx/dist/cli.mjs test/licence.test.mts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpegPath } from '../../engine/scripts/lib/ffmpeg';
import { fakePolar, sellerConfig } from './lib/polar';

const STUDIO = process.env.CLS_STUDIO_ROOT || 'D:\\ChumpsLabStudio', CONFIG = path.join(STUDIO, 'tmp', '_qa-licence-config'), FILE = path.join(CONFIG, 'licence.json');
rmSync(CONFIG, { recursive: true, force: true });
process.env.CLS_CONFIG_DIR = CONFIG;
delete process.env.CLS_LICENCE_CONFIG;
const { activateLicence, checkLicence, exportPermit, licenceStatus, lookAtLicence, readSigned, removeLicence, signLicence } = await import('../server/licence');
const { licenceConfig, LicenceConfig } = await import('../shared/licence');

let passed = 0, shift = 0;
const ok = (c: unknown, what: string) => { assert.ok(c, what); passed++; }, same = (a: unknown, b: unknown, what: string) => { assert.deepEqual(a, b, what); passed++; };
const realNow = Date.now.bind(Date), DAY = 86400_000;
Date.now = () => realNow() + shift;
const refuses = async (p: Promise<unknown>, text: RegExp, what: string) => { const e = await p.then(() => null, (x: Error) => x); ok(e && text.test(e.message), `${what}: ${e?.message ?? 'it was accepted'}`); };
const state = async () => (await licenceStatus()).state;
const forget = () => { rmSync(FILE, { force: true }); shift = 0; };
const shop = await fakePolar(), sell = (more: object = {}) => { process.env.CLS_LICENCE_CONFIG = JSON.stringify(sellerConfig(shop, more)); };
const KEY = 'STUDIO-1C285B2D-6CE6-4BC7-B8BE-ADB6A7E304DA';

// ---- As it is today: nothing is for sale. No limit, no file, no call, no word.
same(LicenceConfig.parse(JSON.parse(readFileSync('licence.config.json', 'utf8'))).on, false, 'selling is switched off in the repository');
same(licenceConfig(), null, 'from the source code it is off');
same((await licenceStatus()).state, 'off', 'and says so');
for (let i = 0; i < 5; i++) { const p = await exportPermit('C:/x', `s${i}`); ok(!p.mark && !p.note, 'every export is free'); await p.finished(); }
await activateLicence(KEY); await checkLicence(); await removeLicence(); await lookAtLicence();
ok(!existsSync(FILE) && !shop.calls.length, 'nothing is written, and nobody is asked');
assert.throws(() => LicenceConfig.parse({ ...sellerConfig(shop), organizationId: '', publicKey: '' }), /neither/); passed++;

// ---- The trial.
sell();
same([await state(), (await licenceStatus()).left], ['trial', 3], 'three free exports at the start');
const make = async (seq: string, finishes = true) => { const p = await exportPermit('C:/videos/one', seq); if (finishes) await p.finished(); return p.mark ? 'mark' : 'free'; };
same([await make('a', false), (await licenceStatus()).left], ['free', 3], 'an export that fails or is stopped does not count');
same([await make('a'), await make('a'), await make('a'), (await licenceStatus()).left], ['free', 'free', 'free', 2], 'the same video again does not count');
same((await licenceStatus({ dir: 'C:\\VIDEOS\\one', seq: 'a' })).next, 'again', 'and the editor can say so beforehand, however the folder is written');
same((await licenceStatus({ dir: 'C:/videos/one', seq: 'b' })).next, 'counts', 'another one would count');
await make('b'); await make('c');
same([await state(), await make('d'), await make('c')], ['over', 'mark', 'free'], 'after three the fourth gets the mark; the third can still be corrected');
shift = 25 * 3600_000; same(await make('c'), 'mark', 'a day later it cannot'); shift = 0;
ok(/free exports are used up.*Help > Licence/.test((await exportPermit('C:/videos/one', 'd')).note!), 'the reason is given in words');
ok(!shop.calls.length, 'the trial asks nobody');
const onDisk = () => readFileSync(FILE, 'utf8');
if (process.platform === 'win32') ok(/"sealed"/.test(onDisk()) && !/used|C:/.test(onDisk()), 'what is remembered is encrypted');

// ---- Entering a key.
await refuses(activateLicence('  '), /Paste your licence key/, 'an empty field');
await refuses(activateLicence('STUDIO-NOBODY-KNOWS-THIS'), /not known/, 'an unknown key');
shop.key('OLD', { expires: '2026-01-01T00:00:00Z' }); shop.keys.set('STUDIO-EXPIRED', shop.keys.get('OLD')!);
await refuses(activateLicence('STUDIO-EXPIRED'), /run out/, 'a key that has run out');
shop.key('STUDIO-REFUNDED', { status: 'revoked' }); await refuses(activateLicence('STUDIO-REFUNDED'), /turned off/, 'a key that was refunded');
const other = shop.key('STUDIO-OTHER-THING', { benefit: 'course' }); await refuses(activateLicence('STUDIO-OTHER-THING'), /another product/, 'a key for something else'); same(other.activations.size, 0, 'and its place is given back');
for (const mood of ['broken', 'login page', 'proxy error', 'other version'] as const) { shop.mood = mood; await refuses(activateLicence(KEY), /doesn't answer as it should/, `the shop: ${mood}`); }
shop.mood = 'open';
sell({ api: 'http://127.0.0.1:9' }); await refuses(activateLicence(KEY), /can't be reached/, 'no connection'); sell();
same([await state(), (await licenceStatus()).licence], ['over', undefined], 'none of that leaves a licence behind');

const key = shop.key(KEY); shop.calls.length = 0;
let s = await activateLicence(` “${KEY}”\r\n`, 'Studio laptop');
same([s.state, s.licence!.shown, s.device, s.licence!.expires], ['licensed', '****-E304DA', 'Studio laptop', null], 'a key pasted with quotes and a line break works');
same(shop.calls.map((c) => [c.path, c.body]), [['activate', { organization_id: shop.organization, key: KEY, label: 'Studio laptop' }]], 'exactly these three things are sent, once');
ok(!JSON.stringify(s).includes(KEY), 'the editor never gets the whole key back');
ok(!onDisk().includes('1C285B2D'), 'it is not readable on disk');
same([await make('d'), await make('e'), await make('f')], ['free', 'free', 'free'], 'exports are free');
s = await activateLicence(KEY, 'Studio laptop'); same([s.state, key.activations.size], ['licensed', 1], 'the same key again does not use up another PC');
same((await activateLicence(KEY.toLowerCase()).catch(() => null)), null, 'a wrong letter does not take away what is there'); same(await state(), 'licensed', 'still licensed');

// ---- No answer is not a "no".
for (const mood of ['broken', 'login page', 'proxy error', 'other version'] as const) { shop.mood = mood; await refuses(checkLicence(), /doesn't answer/, `checking, the shop: ${mood}`); same(await state(), 'licensed', 'it stays'); }
shop.mood = 'open';
shift = 29 * DAY; same(await state(), 'licensed', '29 days without internet');
shift = 31 * DAY; same([await state(), await make('g')], ['check', 'mark'], '31 days: it has to be looked at once');
s = await checkLicence(); same([s.state, s.licence!.checked], ['licensed', Date.now() - (Date.now() - s.licence!.checked!)], 'one look is enough');
shift = 36 * DAY; shop.calls.length = 0; same([await lookAtLicence(), shop.calls.length], [false, 0], 'in the background it asks once a week, not every day');
shift = 39 * DAY; await lookAtLicence(); same(shop.calls.map((c) => c.path), ['validate'], 'after a week it does');
shift = 80 * DAY; shop.mood = 'broken'; await lookAtLicence().catch(() => undefined); same(await state(), 'check', 'too long without an answer');
shift = 45 * DAY; same(await state(), 'check', 'setting the clock back does not help'); shop.mood = 'open';
same((await checkLicence()).state, 'licensed', 'and with an answer the right time counts again');

// ---- A clear "no", and back again.
key.status = 'revoked'; s = await checkLicence(); same([s.state, /refund/.test(s.licence!.why!)], ['ended', true], 'a refund ends it');
same(await make('h'), 'mark', 'and exports get the mark');
key.status = 'granted'; shift += 2 * DAY; ok(await lookAtLicence(), 'the next day it notices by itself that the key counts again'); same(await state(), 'licensed', 'licensed again');
key.activations.clear(); await refuses(checkLicence(), /doesn't know this PC any more/, 'the PC was removed in the account'); same(await state(), 'licensed', 'a bare "not found" ends nothing at once');
const then = shift; shift += 31 * DAY; same(await state(), 'check', 'but after 30 days it does'); shift = then;
s = await activateLicence(KEY, 'Studio laptop'); same([s.state, key.activations.size], ['licensed', 1], 'entering the key again brings it back');
ok(shop.calls.every((c) => !c.headers['polar-version'] && !c.headers.authorization), 'no version that dies in nine months, and no secret');

// ---- Several PCs, another key, giving it back.
key.activations.set('desk', 'Desk'); await removeLicence(); same([await state(), [...key.activations.values()]], ['over', ['Desk']], 'removed: the place is free, the used up trial is not new');
key.activations.set('third', 'Third'); await refuses(activateLicence(KEY), /as many PCs as it allows/, 'too many PCs');
key.activations.delete('third'); await activateLicence(KEY); shop.mood = 'broken'; await refuses(removeLicence(), /doesn't answer/, 'removing it without an answer'); same(await state(), 'licensed', 'then it stays, because the PC would still count');
shop.mood = 'open'; const next = shop.key('STUDIO-SECOND-KEY', { expires: new Date(realNow() + 400 * DAY).toISOString() }); s = await activateLicence('STUDIO-SECOND-KEY');
same([s.state, key.activations.size, next.activations.size], ['licensed', 1, 1], 'a new key gives the old one back'); ok(s.licence!.expires! > Date.now(), 'and its end is known');
shift += 401 * DAY; same(await state(), 'ended', 'when it has run out it needs nobody to say so'); forget();
shop.key('STUDIO-ANY-NUMBER', { limit: null }); same((await activateLicence('STUDIO-ANY-NUMBER')).state, 'licensed', 'a product without a limit of PCs'); same((await checkLicence()).state, 'licensed', 'is checked too'); await removeLicence();

// ---- Licences the seller signs: no network at all.
forget();
const pair = generateKeyPairSync('ed25519'), wrong = generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
sell({ organizationId: '', publicKey, api: 'http://127.0.0.1:9' });
const paper = { id: 'press-3', name: 'Märta Example', issued: '2026-12-23', until: '2027-12-31' }, text = signLicence(paper, pair.privateKey);
s = await activateLicence(`${text.slice(0, 40)}\n${text.slice(40)}`); same([s.state, s.licence!.name, s.licence!.offlineUntil], ['licensed', 'Märta Example', undefined], 'a signed licence works without any network, and with a line break in it');
same(await make('i'), 'free', 'exports are free');
await refuses(activateLicence(`${text.slice(0, -4)}AAAA`), /not complete/, 'a changed letter');
await refuses(activateLicence(signLicence({ ...paper, name: 'Somebody else' }, wrong.privateKey)), /not complete/, 'signed by somebody else');
await refuses(activateLicence(signLicence({ ...paper, until: '2026-01-31' }, pair.privateKey)), /valid until 2026-01-31/, 'one that has run out');
await refuses(activateLicence(KEY), /not a licence for Chumps Lab Studio/, 'a shop key without a shop');
same(await state(), 'licensed', 'the good one is still there');
sell({ publicKey, withdrawn: ['press-3'] }); same([await state(), (await licenceStatus()).licence!.why], ['ended', 'This licence was withdrawn.'], 'the next version can withdraw one');
ok('why' in readSigned('CLS1.x', { publicKey: '', withdrawn: [] }), 'without a public key nothing counts');
await removeLicence(); same(await state(), 'trial', 'removing it works offline');

// ---- A file Windows can't decrypt (another user, another PC, a moment of trouble) is not overwritten behind somebody's back.
sell(); writeFileSync(FILE, JSON.stringify({ v: 1, sealed: Buffer.from('from another PC').toString('base64') })); const foreign = onDisk();
await make('j'); same(onDisk(), foreign, 'a finished export leaves it alone'); key.activations.clear();
same((await activateLicence(KEY)).state, 'licensed', 'entering a key replaces it'); ok(onDisk() !== foreign, 'and writes it down');

// ---- Real exports through the editor's own route: the mark, the count, and the project stays as it is.
const { routes2 } = await import('../server/routes2'), { emptyProject } = await import('@cls/engine/src/seq/migrate'), { writeStudio } = await import('../server/studio'), { applySeqOps } = await import('../shared/seqops');
const api = routes2({ emit: () => undefined, safeDir: (d: string) => d } as never) as Record<string, (b: Record<string, unknown>, url: URL) => Promise<any>>;
forget(); sell({ trialExports: 1 });
const DIR = path.join(STUDIO, 'projects', '_qa-licence'); rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
let project = emptyProject('Licence test', 640, 360, 30);
project = applySeqOps(project, [{ op: 'add_item', item: { id: 'bg', name: 'Grey', kind: 'color', color: '#606060' } }, { op: 'add_clip', track: 'V1', itemId: 'bg', at: 0, duration: 1 }] as never).project; assert.equal(project.sequences[0].videoTracks[0].clips.length, 1); writeStudio(DIR, project);
const before = readFileSync(path.join(DIR, 'studio.json'), 'utf8'), at = new URL('http://local/');
const pixels = (file: string) => { const r = spawnSync(ffmpegPath(), ['-loglevel', 'error', '-ss', '0.4', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1e8 }); assert.equal(r.stdout.length, 640 * 360); return r.stdout; };
const busy = (g: Buffer, x0: number, y0: number, x1: number, y1: number) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (Math.abs(g[y * 640 + x] - g[0]) > 12) n++; return n; };
const first = await api['POST /api/v2/export']({ dir: DIR, name: 'first' }, at); same([first.state, first.notice], ['done', null], `the first export: ${first.message}`);
same(busy(pixels(first.output), 0, 0, 640, 360), 0, 'nothing is in the picture');
same((await licenceStatus()).left, 0, 'and it was counted');
project = applySeqOps(project, [{ op: 'add_marker', at: 0.5, name: 'x' }] as never).project;
shift = 2 * DAY; const second = await api['POST /api/v2/export']({ dir: DIR, name: 'second' }, at); same(second.state, 'done', 'after the trial an export still works'); ok(/used up/.test(second.notice), 'and says what is different');
const g = pixels(second.output), box = [640, 360, 0, 0]; for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) if (Math.abs(g[y * 640 + x] - g[0]) > 12) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
ok(box[2] - box[0] > 100 && box[2] - box[0] < 170 && box[3] - box[1] < 24 && box[2] < 635 && box[3] < 355 && box[0] > 440 && box[1] > 320, `one line in the corner, inside the picture (${box})`);
same(readFileSync(path.join(DIR, 'studio.json'), 'utf8'), before, 'the project knows nothing of it');
await activateLicence(KEY); const third = await api['POST /api/v2/export']({ dir: DIR, name: 'third' }, at); same(busy(pixels(third.output), 0, 0, 640, 360), 0, 'with a licence it is gone again');
same((await api['GET /api/v2/licence']({}, new URL(`http://local/?${new URLSearchParams({ dir: DIR, seq: project.activeSequence })}`))).next, 'free', 'and the export page knows');

// ---- Strict Offline Mode: the shop is not even looked up. (Last, because it can't be switched off again.)
sell({ api: 'https://api.polar.sh' }); process.env.CLS_OFFLINE = '0'; const log = console.log; console.log = () => undefined; (await import('../server/offline')).enableOfflineGuard(); console.log = log;
await refuses(checkLicence(), /Strict Offline Mode is on/, 'offline'); same(await state(), 'licensed', 'the licence stays');

await shop.close(); rmSync(CONFIG, { recursive: true, force: true });
console.log(`licence: ${passed} checks passed`);
process.exit(0);
