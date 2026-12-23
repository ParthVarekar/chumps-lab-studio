/**
 * What the licence system works with, and what the editor is told about it.
 *
 * It is off until app/licence.config.json says `"on": true`: then nothing is limited, nothing is sent, and the word does not appear in the
 * app. The build puts that file into the program (scripts/build-dist.mts), so it can't be switched off from outside. When the editor runs
 * from the source code it stays off, unless a test sets CLS_LICENCE_CONFIG. How to sell with it: docs/product/licence-keys.md.
 */
import { z } from 'zod';

const url = z.union([z.literal(''), z.url({ protocol: /^https?$/ })]);
export const LicenceConfig = z.strictObject({
	on: z.boolean(),
	organizationId: z.string().describe("the seller's id at Polar"),
	api: z.url({ protocol: /^https?$/ }).describe('https://api.polar.sh, or https://sandbox-api.polar.sh to try things out'),
	benefitIds: z.array(z.string()).describe('only keys of these benefits count, so that a key for another product of the seller does not; empty: any'),
	buyUrl: url.describe('the checkout page'),
	accountUrl: url.describe('where customers see their keys and PCs'),
	trialExports: z.number().int().min(0).describe('finished videos without a mark before a licence is needed'),
	sameVideoHours: z.number().min(0).describe('the same sequence again within this time does not count'),
	checkDays: z.number().positive().describe('a key is looked up again after this many days'),
	offlineDays: z.number().positive().describe('without an answer it stays valid for this long after the last one'),
	mark: z.string().min(1).describe('what stands in a corner of the videos after the trial'),
	publicKey: z.string().describe('checks the licences that the seller signs (Ed25519, PEM; scripts/licence-sign.mts)'),
	withdrawn: z.array(z.string()).describe('ids of signed licences that no longer count'),
}).refine((c) => !c.on || c.organizationId || c.publicKey, 'Selling is switched on, but there is neither a Polar organisation nor a public key to check a licence with.');
export type LicenceConfig = z.infer<typeof LicenceConfig>;

/** null: there is nothing to sell, and every export is free. */
export function licenceConfig(): LicenceConfig | null {
	const text = process.env.CLS_LICENCE_CONFIG;
	if (!text) return null;
	const c = LicenceConfig.parse(JSON.parse(text));
	return c.on ? c : null;
}

export interface LicenceStatus {
	/**
	 * off: not for sale · trial: exports without a mark are left · over: they are used up · licensed · check: a licence that has gone too long
	 * without an answer from the shop · ended: the shop says it no longer counts
	 */
	state: 'off' | 'trial' | 'over' | 'licensed' | 'check' | 'ended';
	left: number;
	of: number;
	mark: string;
	buyUrl: string;
	accountUrl: string;
	/** The name this PC would get, or has, in the customer's account. */
	device: string;
	/** For a given sequence: the next export of it uses up a free one, is a repetition that costs nothing, or gets the mark. */
	next?: 'free' | 'counts' | 'again' | 'marked';
	licence?: { shown: string; name?: string; since: number; checked?: number; offlineUntil?: number; expires?: number | null; why?: string };
}
