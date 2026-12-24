/** Small files with numbers that belong to a recording (its pointer, how its camera shook): loaded once, and nothing is drawn before they are there. */
import { useLayoutEffect, useState } from 'react';
import { useDelayRender } from 'remotion';

const known = new Map<string, unknown>(), loading = new Map<string, Promise<unknown>>();
const load = (url: string) => {
	let job = loading.get(url);
	if (!job) { job = fetch(url).then(async (r) => (r.ok ? ((await r.json()) as unknown) : null)).catch(() => null).then((t) => { known.set(url, (t as { path?: unknown[] } | null)?.path ? t : null); return known.get(url)!; }); loading.set(url, job); }
	return job;
};
export function useNotes<T extends object>(url: string | null, what: string): T | null {
	const [notes, set] = useState<T | null>(() => (url ? ((known.get(url) as T | undefined) ?? null) : null)), { delayRender, continueRender } = useDelayRender();
	useLayoutEffect(() => {
		if (!url) { set(null); return; }
		if (known.has(url)) { set(known.get(url) as T | null); return; }
		const hold = delayRender(what);
		let here = true;
		void load(url).then((t) => { if (here) set(t as T | null); continueRender(hold); });
		return () => { here = false; continueRender(hold); };
	}, [url, what, delayRender, continueRender]);
	return notes;
}
