import React from 'react';
import { useVideoConfig } from 'remotion';
import { useStudio } from '../../context';

/** Shared dark panel behind technical visuals, so they read over any footage. */
export const Panel: React.FC<{ show: boolean; padding?: number; children: React.ReactNode; title?: string }> = ({ show, padding = 0.02, children, title }) => {
	const { look } = useStudio();
	const { width: W, height: H } = useVideoConfig(), S = Math.min(W, H);
	if (!show) return <div style={{ width: '100%', height: '100%', position: 'relative' }}>{children}</div>;
	return (
		<div
			style={{
				width: '100%',
				height: '100%',
				background: look.flat ? look.background : 'rgba(16,17,20,0.92)',
				border: look.flat ? undefined : '1px solid rgba(255,255,255,0.08)',
				borderRadius: look.cardRadius * S * (look.flat ? 1 : 1.4),
				boxShadow: look.shadow,
				padding: padding * S,
				boxSizing: 'border-box',
				display: 'flex',
				flexDirection: 'column',
				gap: 0.012 * S,
			}}
		>
			{title ? (
				<div style={{ fontFamily: look.fontBody, fontWeight: 800, fontSize: 0.03 * S, color: look.text, opacity: 0.9 }}>{title}</div>
			) : null}
			<div style={{ position: 'relative', flex: 1, minHeight: 0 }}>{children}</div>
		</div>
	);
};

export const MONO = "'JetBrains Mono', Consolas, monospace";
