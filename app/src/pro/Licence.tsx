/**
 * The licence: its window (Help > Licence…), and the line next to every export button that says what the next video will look like before
 * it is made. While there is nothing to sell (shared/licence.ts), none of it shows.
 */
import React, { useCallback, useEffect, useState } from 'react';
import type { LicenceStatus } from '../../shared/licence';
import { post2, refreshLicence, useEd, useSeq } from './store';
import { Modal } from './ui';

const openLicence = () => useEd.setState({ dialog: 'licence' });

export const LicenceLine: React.FC = () => {
	const s = useEd((x) => x.licence), dir = useEd((x) => x.dir), seq = useSeq()?.id;
	useEffect(() => { void refreshLicence(); }, [dir, seq]);
	if (!s || s.state === 'off' || s.state === 'licensed') return null;
	const text = s.next === 'again' ? 'Exporting this video again is free.'
		: s.next === 'counts' ? `Trial: free export ${s.of - s.left + 1} of ${s.of}.`
		: `The free exports are used up: this video gets “${s.mark}” in a corner.`;
	return <span className={`lic-line${s.next === 'marked' ? ' warn' : ''}`} data-testid="licence-line">{text} <button type="button" onClick={openLicence}>Licence…</button></span>;
};

/** On the start screen, beside Settings. */
export const LicenceButton: React.FC = () => {
	const s = useEd((x) => x.licence);
	if (!s || s.state === 'off') return null;
	return <button type="button" className="btn" data-testid="home-licence-btn" onClick={openLicence}>{s.state === 'trial' ? `Trial: ${s.left} of ${s.of}` : 'Licence…'}</button>;
};

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const link = (url: string) => { window.open(url, '_blank', 'noreferrer'); };

export const LicenceDialog: React.FC = () => {
	const s = useEd((x) => x.licence), [key, setKey] = useState(''), [device, setDevice] = useState<string | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState(''), [sure, setSure] = useState(false);
	const close = useCallback(() => useEd.setState({ dialog: null }), []);
	useEffect(() => { void refreshLicence(); }, []);
	useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }; window.addEventListener('keydown', esc, true); return () => window.removeEventListener('keydown', esc, true); }, [close]);
	if (!s) return null;
	const ask = async (what: 'activate' | 'check' | 'remove', doing: string, body: object = {}) => {
		setBusy(doing); setError(''); setSure(false);
		try { useEd.setState({ licence: await post2<LicenceStatus>(`/api/v2/licence/${what}`, body) }); if (what === 'activate') setKey(''); }
		catch (e) { setError(e instanceof Error ? e.message : String(e)); void refreshLicence(); }
		setBusy('');
	};
	const l = s.licence, licensed = s.state === 'licensed', isKey = l?.checked !== undefined, activate = () => { if (key.trim() && !busy) void ask('activate', 'Activating…', { key, device: device ?? s.device }); }, enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') activate(); };
	const [title, text] = licensed ? ['Licensed', l?.name ? `For ${l.name}. Thank you!` : 'Thank you for buying Chumps Lab Studio.']
		: s.state === 'ended' ? ['This licence no longer counts', `${l?.why ?? ''} Everything keeps working; exported videos get “${s.mark}” in a corner.`]
		: s.state === 'check' ? ['This licence needs a look online', `It was last checked on ${day(l?.checked ?? 0)}. Connect to the internet once and press “Check now”. Until then exported videos get “${s.mark}” in a corner.`]
		: s.left ? [`${s.left} of ${s.of} free exports left`, `Everything works during the trial, and after it too: then exported videos get “${s.mark}” in a corner. Exporting the same video again within a day doesn't count.`]
		: ['The free exports are used up', `Everything keeps working. Exported videos get “${s.mark}” in a corner until you enter a licence.`];
	return (
		<Modal title="Licence" onClose={close} width={470} footer={
			<div className="dlg-foot-split">
				{licensed && isKey ? <button className="btn" type="button" disabled={!!busy} onClick={() => (sure ? void ask('remove', 'Removing…') : setSure(true))} data-testid="licence-remove">{sure ? 'Remove it: yes, really' : 'Remove from this PC'}</button> : null}
				{!licensed && s.buyUrl ? <button className="btn" type="button" onClick={() => link(s.buyUrl)} data-testid="licence-buy">Buy a licence</button> : null}
				{licensed && isKey && s.accountUrl ? <button className="btn" type="button" onClick={() => link(s.accountUrl)}>Your account</button> : null}
				<span className="grow" />
				{l && isKey ? <button className="btn" type="button" disabled={!!busy} onClick={() => void ask('check', 'Checking…')} data-testid="licence-check">Check now</button> : null}
				{licensed ? <button className="btn primary" type="button" onClick={close}>Close</button> : <button className="btn primary" type="button" disabled={!key.trim() || !!busy} onClick={activate} data-testid="licence-activate">Activate</button>}
			</div>
		}>
			<div className="dlg-form lic" data-testid="licence-dialog" data-state={s.state}>
				<div className={`lic-head ${s.state}`}><b>{title}</b>{s.state === 'trial' || s.state === 'over' ? <span className="lic-dots" aria-hidden="true">{Array.from({ length: Math.min(12, s.of) }, (_, i) => <i key={i} className={i < s.left ? 'on' : ''} />)}</span> : null}</div>
				<div className="lic-text">{text}</div>
				{licensed && l ? (
					<div className="dlg-grid">
						<span className="dlg-lbl">Key</span><span className="dlg-val">{l.shown}</span>
						{isKey ? <><span className="dlg-lbl">This PC</span><span className="dlg-val">{s.device}</span></> : null}
						<span className="dlg-lbl">Since</span><span className="dlg-val">{day(l.since)}</span>
						{l.expires ? <><span className="dlg-lbl">Valid until</span><span className="dlg-val">{day(l.expires)}</span></> : null}
						<span className="dlg-lbl">Internet</span><span className="dlg-val">{l.offlineUntil ? `Not needed until ${day(l.offlineUntil)}` : 'Never needed'}</span>
					</div>
				) : (
					<>
						<label className="lic-field">Licence key<input type="text" autoFocus spellCheck={false} autoComplete="off" value={key} placeholder="Paste it here" onChange={(e) => { setKey(e.target.value); setError(''); }} onKeyDown={enter} data-testid="licence-key" /></label>
						<label className="lic-field">Name of this PC<input type="text" value={device ?? s.device} maxLength={80} onChange={(e) => setDevice(e.target.value)} onKeyDown={enter} data-testid="licence-device" /></label>
						<div className="dlg-note">You find the key in your account at Polar, the shop that sells the licences{s.accountUrl ? <> (<button type="button" className="dlg-link" onClick={() => link(s.accountUrl)}>open it</button>)</> : null}. The key and the name of this PC are sent there, so that you recognise it. Nothing about your videos is sent.</div>
					</>
				)}
				{sure ? <div className="dlg-note">After that the key is free for another PC, and exports here get the line in the corner again.</div> : null}
				{busy ? <div className="dlg-note">{busy}</div> : null}
				{error ? <div className="dlg-error" role="alert" data-testid="licence-error">{error}</div> : null}
			</div>
		</Modal>
	);
};
