/** An add-on that is not here yet: what it does, how large it is, its licence, and one button that installs it after a yes. */
import React, { useEffect, useRef, useState } from 'react';
import { openSettings } from './Settings';
import { post2, get2 } from './store';
import { Strip } from './ui';

export type PackIdUi = 'speech' | 'ocr' | 'cuda' | 'kokoro-creator';

export interface PackViewUi {
	packId: PackIdUi;
	ready: boolean;
	status: 'ready' | 'missing' | 'downloading' | 'verifying' | 'extracting' | 'error' | 'excluded';
	reason: string;
	message: string;
	freeDiskBytes: number | null;
	offlineMode: boolean;
	pack: {
		id: PackIdUi;
		name: string;
		tagline: string;
		downloadBytes: number;
		diskBytes: number;
		tier: 'core-optional' | 'creator-optional';
		includedInCore: boolean;
		commercialAllowed: boolean;
		excludedReason?: string;
		checksumAlgorithm: 'sha256';
		license: {
			spdx: string;
			summary: string;
			attribution?: string;
		};
		features: string[];
	};
	job: {
		packId: PackIdUi;
		state: 'idle' | 'downloading' | 'verifying' | 'extracting' | 'ready' | 'cancelled' | 'failed';
		downloadedBytes: number;
		totalBytes: number;
		pct: number;
		sha256?: string;
		error?: string;
	};
}

export interface PacksSnapshotUi {
	studioRoot: string;
	freeDiskBytes: number | null;
	offlineMode: boolean;
	manifestConfigured: boolean;
	runtime: { available: boolean; source: string };
	packs: PackViewUi[];
	ai: {
		mode: 'auto' | 'local' | 'cloud' | 'off';
		localModelUrl: string;
		cloudProvider: string;
		cloudConfigured: boolean;
		offlineMode: boolean;
		configured: boolean;
	};
}

export function fmtPackBytes(bytes: number | null | undefined): string {
	if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—';
	if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
	if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}

export const fetchPacksSnapshot = () => get2<PacksSnapshotUi>('/api/v2/packs');

export const PackPrompt: React.FC<{
	packId: PackIdUi;
	/** why it is needed right now */
	initialMessage?: string;
	secondaryLabel?: string;
	onSecondary?: () => void;
	onInstalled?: () => void;
	onClose?: () => void;
	inSettings?: boolean;
}> = ({ packId, initialMessage, secondaryLabel, onSecondary, onInstalled, onClose, inSettings }) => {
	const [snap, setSnap] = useState<PacksSnapshotUi | null>(null), [agreed, setAgreed] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
	const here = useRef(true), told = useRef(false);
	const load = () => fetchPacksSnapshot().then((next) => { if (here.current) setSnap(next); return next; }, (e) => { if (here.current) setErr(e instanceof Error ? e.message : String(e)); return null; });
	useEffect(() => { here.current = true; void load(); return () => { here.current = false; }; }, [packId]);

	const entry = snap?.packs.find((p) => p.packId === packId), def = entry?.pack, job = entry?.job, doing = job && ['downloading', 'verifying', 'extracting'].includes(job.state) ? job.state : '';
	const out = entry?.status === 'excluded' || def?.commercialAllowed === false;
	// Nobody hosts the add-ons yet; a button that can only fail helps nobody.
	const nowhere = !!snap && !snap.manifestConfigured && !entry?.ready && !out, can = !!entry && !entry.ready && !out && !doing && !nowhere;
	const done = () => { if (!told.current) { told.current = true; onInstalled?.(); } };
	useEffect(() => {
		if (!doing) return;
		const t = window.setInterval(() => void load().then((next) => { if (next?.packs.find((p) => p.packId === packId)?.ready) done(); }), 400);
		return () => clearInterval(t);
	}, [doing, packId]);

	const install = async () => {
		if (!agreed || busy || doing) return;
		setBusy(true); setErr('');
		// The answer comes when everything is there, so the card is read again at once and shows how far it is.
		const all = post2<{ ok?: boolean; error?: string }>('/api/v2/packs/install', { packId, acceptedLicense: true });
		window.setTimeout(() => void load(), 250);
		const r = await all.catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
		await load();
		if (!here.current) return;
		setBusy(false);
		if (r.ok === false) setErr(r.error ?? 'It could not be installed.'); else done();
	};

	return (
		<div className="pack-card" data-testid={`pack-prompt-${packId}`}>
			<div className="pack-head"><b>{def?.name ?? 'An add-on is needed'}</b><span className={`pack-badge ${entry?.status ?? ''}`}>{!entry ? '' : entry.ready ? 'Installed' : out ? 'Not part of this version' : 'Not installed'}</span></div>
			<div className="pack-desc">{initialMessage || entry?.message || def?.tagline}</div>
			{def ? <div className="pack-meta">
				<span>Download <b>{fmtPackBytes(def.downloadBytes)}</b></span><span>On the disk <b>{fmtPackBytes(def.diskBytes)}</b></span><span>Free <b>{fmtPackBytes(snap?.freeDiskBytes)}</b></span><span>Licence <b>{def.license.spdx}</b></span>
			</div> : null}
			{def && !out ? <div className="pack-lic">{def.license.summary} Every download is checked against its SHA-256 sum before it is used.</div> : null}
			{doing && job ? <div className="pack-prog-wrap">
				<Strip value={doing === 'downloading' ? job.pct / 100 : undefined} label="Installing" />
				<div className="pack-prog-lbl"><span>{doing === 'downloading' ? `${fmtPackBytes(job.downloadedBytes)} of ${fmtPackBytes(job.totalBytes)}` : doing === 'verifying' ? 'Checking the download' : 'Unpacking'}</span><button type="button" className="btn mini" onClick={() => void post2('/api/v2/packs/cancel', { packId }).then(load, () => undefined)}>Cancel</button></div>
			</div> : null}
			{snap?.offlineMode && !entry?.ready ? <div className="pack-warn">Strict Offline Mode is on, so nothing can be downloaded. You can switch it off in the settings, under Privacy.</div> : null}
			{err || job?.error ? <div className="dlg-error">{err || job?.error}</div> : null}
			{nowhere ? <div className="pack-warn" data-testid="pack-nowhere">{packId === 'speech' ? 'It can not be downloaded yet. Whisper listens without it: see the settings, under Speech.' : 'It can not be downloaded yet.'}</div> : null}
			{can ? <label className="pack-consent"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>I agree to the licence ({def?.license.spdx}). Download {fmtPackBytes(def?.downloadBytes)}.</span></label> : null}
			<div className="pack-actions">
				{can ? <button type="button" className="btn primary" data-testid={`pack-install-${packId}`} disabled={!agreed || busy} onClick={() => void install()}>{busy ? 'Starting…' : 'Install'}</button> : null}
				{secondaryLabel && onSecondary ? <button type="button" className="btn" onClick={onSecondary}>{secondaryLabel}</button> : null}
				{inSettings ? null : <button type="button" className="btn" onClick={() => openSettings('packs')}>Settings…</button>}
				{onClose ? <button type="button" className="btn" onClick={onClose}>Close</button> : null}
			</div>
		</div>
	);
};
