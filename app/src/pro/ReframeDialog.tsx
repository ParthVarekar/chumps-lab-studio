/** A vertical, portrait or square version of the open sequence, as a new sequence next to it. */
import React, { useState } from 'react';
import { useEd, useSeq } from './store';
import { Modal, Strip } from './ui';
import { useJob } from './useJob';

const SHAPES = [['tall', 'Vertical', '9:16', 'Shorts, Reels, TikTok', 9 / 16], ['portrait', 'Portrait', '4:5', 'Posts on Instagram and LinkedIn', 4 / 5], ['square', 'Square', '1:1', 'Feeds and embedded players', 1]] as const;

export const ReframeDialog: React.FC = () => {
	const dir = useEd((s) => s.dir), seq = useSeq(), [shape, setShape] = useState<string>('tall'), { job, busy, bad, says, start, stop } = useJob('/api/v2/reframe'), wide = !!seq && seq.width / seq.height > 1.1;
	return (
		<Modal title="A version for phones" onClose={() => useEd.setState({ dialog: null })} width={520} footer={<>
			<button type="button" className="btn" onClick={() => useEd.setState({ dialog: null })}>{busy ? 'Go on editing meanwhile' : 'Close'}</button>
			{busy ? <button className="btn" onClick={stop}>Stop</button> : <button className="btn primary" data-testid="reframe-make" disabled={!dir || !wide} onClick={() => void start({ dir, shape })}>Make it</button>}
		</>}>
			<div className="rf-shapes" role="radiogroup" aria-label="Shape">{SHAPES.map(([id, name, ratio, use, a]) => (
				<button key={id} type="button" role="radio" aria-checked={shape === id} className={shape === id ? 'on' : ''} disabled={busy} data-testid={`reframe-${id}`} onClick={() => setShape(id)}>
					<i style={{ width: 54 * a, height: 54 }} /><b>{name}</b><span>{ratio}</span><small>{use}</small>
				</button>
			))}</div>
			<p className={bad ? 'bad' : 'dim'} data-testid="reframe-state" aria-live="polite">{says ?? (wide ? 'The recording fills the new frame, and the frame follows what happens on the screen. Titles, scenes, marks and captions are laid out again. The wide version stays as it is.' : 'This sequence is not wide. Open the wide version first: the new one is made from it.')}</p>
			{busy ? <Strip value={job?.progress} label="Making the version" /> : null}
		</Modal>
	);
};
