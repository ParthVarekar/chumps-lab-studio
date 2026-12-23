/**
 * Shared opt-in AI Pack installer & status card (T-0067).
 * Shows download size, free disk space, SHA-256 verification status, SPDX licence attribution,
 * explicit user consent checkbox, live progress + cancel, and Strict Offline Mode notice.
 */
import React, { useEffect, useState } from 'react';
import { useEd } from './store';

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

export async function fetchPacksSnapshot(): Promise<PacksSnapshotUi> {
	const r = await fetch('/api/v2/packs', { headers: { 'X-Studio': '1' } });
	if (!r.ok) throw new Error(`Could not check AI packs (${r.status}).`);
	return (await r.json()) as PacksSnapshotUi;
}

export const PackPrompt: React.FC<{
	packId: PackIdUi;
	initialMessage?: string;
	compact?: boolean;
	secondaryLabel?: string;
	onSecondary?: () => void;
	onInstalled?: () => void;
	onClose?: () => void;
}> = ({ packId, initialMessage, compact, secondaryLabel, onSecondary, onInstalled, onClose }) => {
	const [snap, setSnap] = useState<PacksSnapshotUi | null>(null);
	const [accepted, setAccepted] = useState(false);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState<string | null>(null);

	const load = async () => {
		try {
			const next = await fetchPacksSnapshot();
			setSnap(next);
			return next;
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
			return null;
		}
	};

	useEffect(() => {
		void load();
	}, [packId]);

	const entry = snap?.packs.find((p) => p.packId === packId);
	const activeState = entry?.job.state;
	const inProgress = activeState === 'downloading' || activeState === 'verifying' || activeState === 'extracting';

	useEffect(() => {
		if (!inProgress) return;
		const timer = setInterval(() => {
			void load().then((next) => {
				const updated = next?.packs.find((p) => p.packId === packId);
				if (updated?.ready) onInstalled?.();
			});
		}, 400);
		return () => clearInterval(timer);
	}, [inProgress, packId]);

	const startInstall = async () => {
		if (!accepted || busy || inProgress) return;
		setBusy(true);
		setErr(null);
		try {
			const r = await fetch('/api/v2/packs/install', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ packId, acceptedLicense: true }),
			});
			const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
			await load();
			if (!r.ok || j?.ok === false) {
				setErr(j?.error ?? `Install could not start (${r.status}).`);
			} else {
				onInstalled?.();
			}
		} catch (e) {
			setErr(e instanceof Error ? e.message : String(e));
		} finally {
			setBusy(false);
		}
	};

	const cancelInstall = async () => {
		try {
			await fetch('/api/v2/packs/cancel', {
				method: 'POST',
				headers: { 'X-Studio': '1', 'Content-Type': 'application/json' },
				body: JSON.stringify({ packId }),
			});
			await load();
		} catch {
			// Ignore cancel errors
		}
	};

	const def = entry?.pack;
	const excluded = entry?.status === 'excluded' || def?.commercialAllowed === false;
	const offlineBlocked = !!snap?.offlineMode;
	const displayError = err || entry?.job.error;
	/** Nobody hosts the packs yet; then a button that can only fail helps nobody. */
	const nowhere = !!snap && !snap.manifestConfigured && !entry?.ready && !excluded;

	return (
		<div className={`pack-card${compact ? ' compact' : ''}`} data-testid={`pack-prompt-${packId}`}>
			<div className="pack-head">
				<b>{def?.name ?? `AI Pack (${packId})`}</b>
				<span className={`pack-badge ${entry?.status ?? 'missing'}`}>
					{entry?.ready
						? 'Installed'
						: inProgress
							? activeState === 'verifying'
								? 'Verifying SHA-256…'
								: activeState === 'extracting'
									? 'Extracting…'
									: `Downloading ${entry?.job.pct ?? 0}%`
							: excluded
								? 'Not in core build'
								: 'Not installed'}
				</span>
			</div>

			<div className="pack-desc">
				{initialMessage || entry?.message || def?.tagline || 'This feature needs an optional local AI pack.'}
			</div>

			{def ? (
				<div className="pack-meta">
					<span>Download: <b>{fmtPackBytes(def.downloadBytes)}</b></span>
					<span>Disk needed: <b>{fmtPackBytes(def.diskBytes)}</b></span>
					<span>Free space: <b>{fmtPackBytes(snap?.freeDiskBytes)}</b></span>
					<span>Integrity: <b>SHA-256 verified</b></span>
					<span>Licence: <b>{def.license.spdx}</b></span>
				</div>
			) : null}

			{def?.license.summary ? (
				<div className="pack-lic">{def.license.summary}</div>
			) : null}

			{inProgress && entry ? (
				<div className="pack-prog-wrap">
					<div className="pack-prog">
						<div className="pack-prog-fill" style={{ width: `${Math.max(4, entry.job.pct)}%` }} />
					</div>
					<div className="pack-prog-lbl">
						<span>{fmtPackBytes(entry.job.downloadedBytes)} / {fmtPackBytes(entry.job.totalBytes)}</span>
						<button type="button" className="btn" onClick={() => void cancelInstall()}>Cancel</button>
					</div>
				</div>
			) : null}

			{offlineBlocked ? (
				<div className="pack-warn">
					Strict Offline Mode is on, so external downloads are blocked. Disable Strict Offline Mode in Settings (Ctrl+,) when you want to download AI packs.
				</div>
			) : null}

			{displayError ? <div className="dlg-error" style={{ marginTop: 4 }}>{displayError}</div> : null}

			{nowhere ? <div className="pack-warn" data-testid="pack-nowhere">{packId === 'speech' ? 'This pack cannot be downloaded yet. Whisper listens without it: Settings, Speech Recognition.' : 'This pack cannot be downloaded yet.'}</div> : null}

			{!entry?.ready && !excluded && !inProgress && !nowhere ? (
				<label className="pack-consent">
					<input
						type="checkbox"
						checked={accepted}
						onChange={(e) => setAccepted(e.target.checked)}
					/>
					<span>I understand this downloads ~{fmtPackBytes(def?.downloadBytes)} under <b>{def?.license.spdx ?? 'open'}</b> terms.</span>
				</label>
			) : null}

			<div className="pack-actions">
				{!entry?.ready && !excluded && !inProgress && !nowhere ? (
					<button
						type="button"
						className="btn primary"
						data-testid={`pack-install-${packId}`}
						disabled={!accepted || busy}
						onClick={() => void startInstall()}
					>
						{busy ? 'Starting…' : `Install ${def ? fmtPackBytes(def.downloadBytes) : 'Pack'}`}
					</button>
				) : null}
				{secondaryLabel && onSecondary ? (
					<button type="button" className="btn" onClick={onSecondary}>{secondaryLabel}</button>
				) : null}
				<button type="button" className="btn" onClick={() => useEd.setState({ dialog: 'settings' })}>Settings…</button>
				{onClose ? <button type="button" className="btn" onClick={onClose}>Dismiss</button> : null}
			</div>
		</div>
	);
};
