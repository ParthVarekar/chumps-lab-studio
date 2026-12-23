/**
 * Licence keys (Polar.sh) and the trial before one is bought. See shared/licence.ts for when it is on.
 *
 * - Everything in the editor always works: opening, editing, saving, handing over to other editors. After the trial, exported videos carry
 *   a small line in a corner. That is all a missing licence does.
 * - What goes out is the key and a name for this PC, to Polar: on activating, about once a week, and on removing it. Nothing about videos.
 * - Polar needs no secret for that, so there is no server of ours. Its last answer lies in licence.json, encrypted for this Windows user, and
 *   counts for `offlineDays`. Whoever wants to get around this can; it is there for honest people, and must never be in their way.
 * - Only a clear "no" from Polar ends a licence. No network, an error page or a login page in a hotel changes nothing, and neither does a bare
 *   "not found": that can also mean that Polar has changed, and this program may be years old by then.
 * - The seller can also sign a licence themselves (scripts/licence-sign.mts): a text that is checked here without any network.
 */
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { resolveAppPaths } from '../shared/app-paths';
import { licenceConfig, type LicenceConfig, type LicenceStatus } from '../shared/licence';

const DAY = 86400_000, HOUR = 3600_000;

// ------------------------------------------------------------------ what is remembered on this PC
interface Key { kind: 'key'; key: string; shown: string; activation: string | null; device: string; since: number; checked: number; expires: number | null; ended?: string }
interface Signed { kind: 'signed'; text: string; since: number }
interface Store {
	v: 1;
	/** Finished exports of the trial: which sequence, and when. */
	used: { id: string; at: number }[];
	licence: Key | Signed | null;
	/** The latest time this PC has shown. Setting the clock back does not bring days back. */
	seen: number;
}
const empty = (): Store => ({ v: 1, used: [], licence: null, seen: 0 });
const file = () => path.join(resolveAppPaths().configDir, 'licence.json');

/** Windows encrypts and decrypts for the user who is signed in: on another PC, or for another user, the file is worthless. */
function dpapi(what: 'Protect' | 'Unprotect', b64: string): Promise<string | null> {
	if (process.platform !== 'win32') return Promise.resolve(null);
	const script = `Add-Type -AssemblyName System.Security; [Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::${what}([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()), $null, 'CurrentUser')))`;
	return new Promise((resolve) => {
		const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
		const timer = setTimeout(() => child.kill(), 20_000);
		let out = '';
		child.stdout.on('data', (d: Buffer) => { out += d; });
		child.on('error', () => { clearTimeout(timer); resolve(null); });
		child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 && out ? out.trim() : null); });
		child.stdin.on('error', () => undefined);
		child.stdin.end(b64);
	});
}

let cache: { stamp: string; store: Store } | null = null;
/** false: there is a file, but Windows did not decrypt it just now. Then nothing is written over it, except a licence that is entered. */
let readable = true;
const stamp = () => { const f = file(); if (!existsSync(f)) return `${f} none`; const s = statSync(f); return `${f} ${s.mtimeMs} ${s.size}`; };
async function load(): Promise<Store> {
	const now = stamp();
	if (cache?.stamp === now) return structuredClone(cache.store);
	let store: Store | null = existsSync(file()) ? null : empty();
	if (!store) try {
		const raw = JSON.parse(readFileSync(file(), 'utf8')) as { sealed?: string; open?: Store };
		const text = raw.sealed ? await dpapi('Unprotect', raw.sealed) ?? await dpapi('Unprotect', raw.sealed) : null;
		const read = text ? JSON.parse(Buffer.from(text, 'base64').toString('utf8')) as Store : raw.open;
		if (read?.v === 1 && Array.isArray(read.used)) store = { ...empty(), ...read };
	} catch { /* damaged */ }
	readable = !!store;
	if (!store) return empty(); // not remembered: the next look tries again
	cache = { stamp: now, store };
	return structuredClone(store);
}
async function save(store: Store): Promise<void> {
	const sealed = await dpapi('Protect', Buffer.from(JSON.stringify(store), 'utf8').toString('base64'));
	mkdirSync(path.dirname(file()), { recursive: true });
	const part = `${file()}.${process.pid}.part`;
	// Where Windows can't encrypt (PowerShell is locked), a customer must still be able to use what they paid for.
	writeFileSync(part, JSON.stringify(sealed ? { v: 1, sealed } : { v: 1, open: store }), { mode: 0o600 });
	renameSync(part, file());
	cache = { stamp: stamp(), store: structuredClone(store) };
}
/** One change after the other: an export may finish while a key is being checked. */
let queue: Promise<unknown> = Promise.resolve();
function change(work: (store: Store) => void, entered = false): Promise<void> {
	const next = queue.then(async () => { const store = await load(); work(store); if (readable || entered) await save(store); });
	queue = next.catch(() => undefined);
	return next;
}

// ------------------------------------------------------------------ licences the seller signs
const SignedLicence = z.strictObject({ id: z.string().min(1), name: z.string().min(1), issued: z.iso.date(), until: z.iso.date().nullable() });
export type SignedLicence = z.infer<typeof SignedLicence>;
const PREFIX = 'CLS1.', message = (body: string) => Buffer.from(`chumps-lab-studio-licence-v1\n${body}`);
export function signLicence(p: SignedLicence, privateKey: KeyObject): string {
	const body = Buffer.from(JSON.stringify(SignedLicence.parse(p))).toString('base64url');
	return `${PREFIX}${body}.${sign(null, message(body), privateKey).toString('base64url')}`;
}
/** The licence in a signed text, or why it doesn't count. */
export function readSigned(text: string, cfg: Pick<LicenceConfig, 'publicKey' | 'withdrawn'>, now = Date.now()): { licence: SignedLicence; ends: number | null } | { why: string } {
	const [body, signature] = text.slice(PREFIX.length).split('.');
	let ok = false;
	try { ok = !!cfg.publicKey && !!body && !!signature && verify(null, message(body), createPublicKey(cfg.publicKey), Buffer.from(signature, 'base64url')); } catch { /* not a signature */ }
	if (!ok) return { why: 'This licence text is not complete. Copy all of it, from “CLS1.” to the last letter.' };
	const licence = SignedLicence.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
	if (cfg.withdrawn.includes(licence.id)) return { why: 'This licence was withdrawn.' };
	const ends = licence.until ? Date.parse(`${licence.until}T23:59:59`) : null;
	return ends && now > ends ? { why: `This licence was valid until ${licence.until}.` } : { licence, ends };
}

// ------------------------------------------------------------------ Polar
export class LicenceError extends Error { constructor(text: string, /** the shop answered, and said no */ readonly final = false) { super(text); this.name = 'LicenceError'; } }
/** All that is needed of an answer; the rest may change. */
interface PolarKey { benefit_id?: string; display_key?: string; status?: string; expires_at?: string | null }
type Answer = { status: number; body: Record<string, unknown> | null };
async function polar(cfg: LicenceConfig, what: 'activate' | 'validate' | 'deactivate', body: object): Promise<Answer> {
	let r: Response;
	try {
		// No Polar-Version on purpose: Polar removes a version after about nine months and then answers 404, and this program stays installed for years.
		r = await fetch(`${cfg.api.replace(/\/$/, '')}/v1/customer-portal/license-keys/${what}`, {
			method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(15_000), redirect: 'error',
			body: JSON.stringify({ organization_id: cfg.organizationId, ...body }),
		});
	} catch (e) {
		if ((e as Error).name === 'OfflineBlocked') throw new LicenceError('Strict Offline Mode is on, so the shop can\'t be asked. Turn it off in Settings for a moment, or ask the seller for a licence that works without internet.');
		throw new LicenceError('The shop can\'t be reached. Check the internet connection and try again.');
	}
	const data = r.status === 204 ? null : await r.json().catch(() => null) as Record<string, unknown> | null;
	const said = r.status === 204 || (r.ok && !!data?.id) || (r.status === 404 && data?.error === 'ResourceNotFound') || (r.status === 403 && data?.error === 'NotPermitted');
	if (!said) throw new LicenceError('The shop doesn\'t answer as it should right now. Try again in a few minutes.');
	return { status: r.status, body: data };
}
const TURNED_OFF = 'This key has been turned off, for example after a refund.';
/** Polar's reasons, in the words of someone who only wants to use the app. */
function reason(a: Answer): string {
	const s = String(a.body?.detail ?? '');
	if (/limit already reached/i.test(s)) return 'This key is already used on as many PCs as it allows. Remove it on one of them (Help > Licence), or in your account.';
	if (/no longer active/i.test(s)) return TURNED_OFF;
	if (/expired/i.test(s)) return 'This key has run out.';
	return 'This key is not known. Copy all of it, from the first letter to the last.';
}
const facts = (k: PolarKey, key: string) => ({ shown: k.display_key || `****-${key.slice(-6)}`, expires: k.expires_at ? Date.parse(k.expires_at) : null });

// ------------------------------------------------------------------ what counts now
const OFF: LicenceStatus = { state: 'off', left: 0, of: 0, mark: '', buyUrl: '', accountUrl: '', device: '' };
function judge(cfg: LicenceConfig, store: Store): LicenceStatus {
	const now = Math.max(Date.now(), store.seen), left = Math.max(0, cfg.trialExports - store.used.length), l = store.licence;
	const base = { left, of: cfg.trialExports, mark: cfg.mark, buyUrl: cfg.buyUrl, accountUrl: cfg.accountUrl, device: l?.kind === 'key' ? l.device : os.hostname() };
	if (!l) return { ...base, state: left ? 'trial' : 'over' };
	if (l.kind === 'signed') {
		const r = readSigned(l.text, cfg, now);
		return 'why' in r ? { ...base, state: 'ended', licence: { shown: 'Signed licence', since: l.since, why: r.why } } : { ...base, state: 'licensed', licence: { shown: `Signed licence ${r.licence.id}`, name: r.licence.name, since: l.since, expires: r.ends } };
	}
	const offlineUntil = l.checked + cfg.offlineDays * DAY, licence = { shown: l.shown, since: l.since, checked: l.checked, offlineUntil, expires: l.expires };
	if (l.ended) return { ...base, state: 'ended', licence: { ...licence, why: l.ended } };
	if (l.expires && now >= l.expires) return { ...base, state: 'ended', licence: { ...licence, why: 'This key has run out.' } };
	return { ...base, state: now > offlineUntil ? 'check' : 'licensed', licence };
}
export async function licenceStatus(video?: { dir: string; seq: string }): Promise<LicenceStatus> {
	const cfg = licenceConfig();
	if (!cfg) return OFF;
	const store = await load(), s = judge(cfg, store);
	return video ? { ...s, next: next(cfg, store, s, videoId(video.dir, video.seq)) } : s;
}

// ------------------------------------------------------------------ entering, checking and removing one
async function release(cfg: LicenceConfig, l: Key): Promise<void> {
	if (l.activation) await polar(cfg, 'deactivate', { key: l.key, activation_id: l.activation });
}
export async function activateLicence(input: string, deviceName?: string): Promise<LicenceStatus> {
	const cfg = licenceConfig();
	if (!cfg) return OFF;
	const key = input.replace(/[\s"'“”]/g, ''), now = Date.now(), device = (deviceName ?? '').trim().slice(0, 80) || os.hostname();
	if (key.length < 8 || key.length > 4000) throw new LicenceError('Paste your licence key here. It is in your account at the shop.');
	const before = (await load()).licence;
	let next: Key | Signed;
	if (key.startsWith(PREFIX)) {
		const r = readSigned(key, cfg);
		if ('why' in r) throw new LicenceError(r.why, true);
		next = { kind: 'signed', text: key, since: now };
	} else {
		if (!cfg.organizationId) throw new LicenceError('This is not a licence for Chumps Lab Studio. It starts with “CLS1.”');
		// The same key on the same PC again would use up another PC of the customer: look at what is there first.
		const again = before?.kind === 'key' && before.key === key ? before : null;
		let a = again ? await polar(cfg, 'validate', { key, ...(again.activation ? { activation_id: again.activation } : {}) }) : null, activation = again?.activation ?? null;
		if (a?.status !== 200) {
			a = await polar(cfg, 'activate', { key, label: device });
			activation = a.status === 200 ? String(a.body!.id) : null;
			// A product sold without a limit of PCs has keys that are only looked up.
			if (a.status === 403 && /not support activations/i.test(String(a.body?.detail))) a = await polar(cfg, 'validate', { key });
		}
		if (a.status !== 200) throw new LicenceError(reason(a), true);
		const k = (a.body!.license_key ?? a.body) as PolarKey;
		next = { kind: 'key', key, activation, device, since: again?.since ?? now, checked: now, ...facts(k, key) };
		if (cfg.benefitIds.length && !cfg.benefitIds.includes(String(k.benefit_id))) {
			await release(cfg, next).catch(() => undefined);
			throw new LicenceError('This key belongs to another product.', true);
		}
	}
	await change((s) => { s.licence = next; s.seen = now; }, true);
	if (before?.kind === 'key' && !(next.kind === 'key' && next.key === before.key)) await release(cfg, before).catch(() => undefined);
	return licenceStatus();
}

/** Looks the key up again. Throws when there is no clear answer; the licence then stays as it is. */
export async function checkLicence(): Promise<LicenceStatus> {
	const cfg = licenceConfig(), l = cfg ? (await load()).licence : null;
	if (!cfg || l?.kind !== 'key') return licenceStatus();
	const a = await polar(cfg, 'validate', { key: l.key, ...(l.activation ? { activation_id: l.activation } : {}) }), k = a.body as PolarKey, now = Date.now(), off = a.status === 200 && !!k.status && k.status !== 'granted';
	if (a.status !== 200 && !/no longer active|expired/i.test(String(a.body?.detail))) throw new LicenceError('The shop doesn\'t know this PC any more. It was removed in your account, or the key was replaced by a new one: enter the key again. What is written here stays valid until then.');
	const ended = off ? TURNED_OFF : a.status === 200 ? undefined : reason(a);
	await change((s) => {
		if (s.licence?.kind !== 'key' || s.licence.key !== l.key) return; // changed meanwhile
		s.seen = now;
		s.licence = { ...s.licence, checked: ended ? s.licence.checked : now, ...(ended ? {} : facts(k, l.key)), ended };
	});
	return licenceStatus();
}

/** Takes the licence off this PC, so that it can be used on another one. */
export async function removeLicence(): Promise<LicenceStatus> {
	const cfg = licenceConfig(), l = cfg ? (await load()).licence : null;
	if (!cfg || !l) return licenceStatus();
	if (l.kind === 'key') await release(cfg, l); // not reached: it stays, because the PC would still count
	await change((s) => { s.licence = null; });
	return licenceStatus();
}

let tried = 0;
/** One look in the background: about once a week, and every day while a key doesn't count. True if that changed something. */
export async function lookAtLicence(): Promise<boolean> {
	const cfg = licenceConfig(), store = cfg ? await load() : empty(), l = store.licence, now = Date.now();
	if (!cfg || !l) return false;
	if (now > store.seen + 6 * HOUR) await change((s) => { s.seen = Math.max(s.seen, now); });
	if (l.kind !== 'key' || Math.abs(now - tried) < DAY || (!l.ended && now - l.checked < cfg.checkDays * DAY)) return false;
	tried = now;
	return (await checkLicence()).state !== judge(cfg, store).state;
}
/** While the editor runs. */
export function watchLicence(changed: () => void): void {
	if (!licenceConfig()) return;
	const go = () => void lookAtLicence().then((c) => { if (c) changed(); }).catch(() => undefined);
	setTimeout(go, 20_000).unref();
	setInterval(go, 6 * HOUR).unref();
}

// ------------------------------------------------------------------ exporting
const videoId = (dir: string, seq: string) => createHash('sha256').update(`${path.resolve(dir).toLowerCase()}|${seq}`).digest('hex').slice(0, 16);
function next(cfg: LicenceConfig, store: Store, s: LicenceStatus, id: string): NonNullable<LicenceStatus['next']> {
	if (s.state === 'licensed') return 'free';
	return store.used.some((u) => u.id === id && Math.abs(Date.now() - u.at) < cfg.sameVideoHours * HOUR) ? 'again' : s.left ? 'counts' : 'marked';
}
export interface ExportPermit {
	/** What has to stand in the corner, and why, in words for the customer. */
	mark?: string;
	note?: string;
	/** Call it when the video is finished; one that fails or is stopped costs nothing. True: it used up a free one. */
	finished: () => Promise<boolean>;
}
/** `sequence`: the one that is exported; without it, the open one of the project. */
export async function exportPermit(projectDir: string, sequence?: string): Promise<ExportPermit> {
	const cfg = licenceConfig(), free = async () => false;
	if (!cfg) return { finished: free };
	sequence ||= (() => { try { return String((JSON.parse(readFileSync(path.join(projectDir, 'studio.json'), 'utf8')) as { activeSequence?: string }).activeSequence); } catch { return ''; } })();
	const store = await load().catch(empty), id = videoId(projectDir, sequence), what = next(cfg, store, judge(cfg, store), id); // whatever is wrong with a licence, a video must come out
	if (what === 'marked') return { mark: cfg.mark, note: `This video has “${cfg.mark}” in a corner, because the free exports are used up. A licence takes it away: Help > Licence.`, finished: free };
	return { finished: what === 'counts' ? () => change((s) => { s.used.push({ id, at: Date.now() }); }).then(() => true, () => false) : free };
}
