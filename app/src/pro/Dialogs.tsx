/**
 * OWNED BY ANTIGRAVITY (see docs/premiere/handoff-antigravity.md, task C).
 * Every modal dialog of the editor, chosen by `useEd().dialog`. This stub only closes itself; the real dialogs land here.
 */
import React from 'react';
import { useEd } from './store';
import { Modal } from './ui';

export const Dialogs: React.FC = () => {
	const dialog = useEd((s) => s.dialog);
	if (!dialog || dialog === 'new-project' || dialog === 'open-project') return null; // the Home screen handles these two
	return (
		<Modal title={dialog} onClose={() => useEd.setState({ dialog: null })}>
			<p className="dim">This dialog is being built (see docs/premiere/handoff-antigravity.md).</p>
		</Modal>
	);
};
