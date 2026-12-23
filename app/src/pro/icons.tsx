/** Small line icons in the spirit of Premiere's glyphs (16×16 grid, currentColor). */
import React from 'react';

const P: Record<string, React.ReactNode> = {
	// transport
	play: <path d="M5 3l8 5-8 5z" fill="currentColor" stroke="none" />,
	pause: <><rect x="4" y="3" width="3" height="10" fill="currentColor" stroke="none" /><rect x="9" y="3" width="3" height="10" fill="currentColor" stroke="none" /></>,
	stepBack: <><path d="M11 4L6 8l5 4z" fill="currentColor" stroke="none" /><path d="M4.5 4v8" /></>,
	stepFwd: <><path d="M5 4l5 4-5 4z" fill="currentColor" stroke="none" /><path d="M11.5 4v8" /></>,
	goIn: <><path d="M3 3v10M6 3H4v10h2" /><path d="M13 4L8 8l5 4z" fill="currentColor" stroke="none" /></>,
	goOut: <><path d="M13 3v10M10 3h2v10h-2" /><path d="M3 4l5 4-5 4z" fill="currentColor" stroke="none" /></>,
	in: <path d="M10 3H6v10h4" strokeWidth="1.8" />,
	out: <path d="M6 3h4v10H6" strokeWidth="1.8" />,
	marker: <path d="M4 2h8v9l-4 3-4-3z" />,
	lift: <><path d="M3 12h10" /><path d="M8 10V3M5 6l3-3 3 3" /></>,
	extract: <><path d="M3 12h3M10 12h3" /><path d="M8 10V3M5 6l3-3 3 3" /></>,
	insert: <><path d="M2 12h12" /><path d="M8 3v7M5 7l3 3 3-3" /><path d="M4 10v4M12 10v4" /></>,
	overwrite: <><rect x="3" y="10" width="10" height="4" /><path d="M8 2v6M5 5l3 3 3-3" /></>,
	safe: <><rect x="2" y="3" width="12" height="10" /><rect x="4" y="5" width="8" height="6" strokeDasharray="1.5 1.5" /></>,
	trim: <><path d="M6 3v10M10 3v10" /><path d="M3 8h2M11 8h2" /></>,
	close: <path d="M4 4l8 8M12 4l-8 8" />,
	check: <path d="M3 8.5l3.5 3.5L13 4.5" strokeWidth="1.8" />,
	// tools
	select: <path d="M4 2l8 7H8l2 5-1.5.6L6.5 9.6 4 12z" fill="currentColor" stroke="none" />,
	trackFwd: <><path d="M3 4h4M3 8h4M3 12h4" /><path d="M9 4l4 4-4 4" /></>,
	trackBack: <><path d="M9 4h4M9 8h4M9 12h4" /><path d="M7 4L3 8l4 4" /></>,
	ripple: <><path d="M5 3v10" /><path d="M5 3h3M5 13h3" /><path d="M9 8h5M12 6l2 2-2 2" /></>,
	roll: <><path d="M6 3v10M10 3v10" /><path d="M2 8h3M11 8h3" /></>,
	rate: <><path d="M3 4v8M13 4v8" /><path d="M5 8h6M7 6L5 8l2 2M9 6l2 2-2 2" /></>,
	razor: <><path d="M3 13L12 4" /><path d="M10 2l4 4-2 2-4-4z" fill="currentColor" stroke="none" /></>,
	slip: <><rect x="4" y="5" width="8" height="6" /><path d="M2 8h2M12 8h2M1 8l2-2M1 8l2 2M15 8l-2-2M15 8l-2 2" /></>,
	slide: <><rect x="5" y="5" width="6" height="6" /><path d="M2 3v10M14 3v10" /></>,
	pen: <><path d="M3 13l2-5 6-6 3 3-6 6z" /><path d="M5 8l3 3" /></>,
	hand: <path d="M6 14l-3-4 1-1 2 2V3.5a1 1 0 012 0V8V2.5a1 1 0 012 0V8V3.5a1 1 0 012 0V10c0 2.5-1.5 4-4 4z" />,
	zoom: <><circle cx="7" cy="7" r="4" /><path d="M10 10l4 4M5 7h4M7 5v4" /></>,
	type: <path d="M3 4V3h10v1M8 3v10M6 13h4" strokeWidth="1.6" />,
	rect: <rect x="3" y="4" width="10" height="8" />,
	ellipse: <ellipse cx="8" cy="8" rx="5.5" ry="4" />,
	// track headers and panel chrome
	lock: <><rect x="4" y="7" width="8" height="6" /><path d="M5.5 7V5a2.5 2.5 0 015 0v2" /></>,
	unlock: <><rect x="4" y="7" width="8" height="6" /><path d="M5.5 7V5a2.5 2.5 0 015 0" /></>,
	sync: <><path d="M3 8a5 5 0 019-3M13 8a5 5 0 01-9 3" /><path d="M12 2v3H9M4 14v-3h3" /></>,
	syncOff: <><path d="M3 8a5 5 0 019-3M13 8a5 5 0 01-9 3" /><path d="M2 14L14 2" /></>,
	eye: <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></>,
	eyeOff: <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><path d="M2 14L14 2" /></>,
	mic: <><rect x="6" y="2" width="4" height="7" rx="2" /><path d="M4 8a4 4 0 008 0M8 12v2" /></>,
	wrench: <path d="M10 2a3.5 3.5 0 00-3 5L2.5 11.5l2 2L9 9a3.5 3.5 0 005-3l-2 1-2-2 1-2z" />,
	magnet: <><path d="M4 2v6a4 4 0 008 0V2" /><path d="M4 5h3M9 5h3" /></>,
	link: <><path d="M7 9l2-2" /><path d="M6 6L4.5 7.5a2.1 2.1 0 003 3L9 9M10 10l1.5-1.5a2.1 2.1 0 00-3-3L7 7" /></>,
	plus: <path d="M8 3v10M3 8h10" />,
	folder: <path d="M2 4h4l1.5 1.5H14V13H2z" />,
	newItem: <><rect x="3" y="3" width="10" height="10" /><path d="M8 5.5v5M5.5 8h5" /></>,
	trash: <><path d="M3 4h10M6 4V2.5h4V4M4.5 4l.8 9.5h5.4l.8-9.5" /></>,
	list: <path d="M3 4h10M3 8h10M3 12h10" />,
	grid: <><rect x="3" y="3" width="4" height="4" /><rect x="9" y="3" width="4" height="4" /><rect x="3" y="9" width="4" height="4" /><rect x="9" y="9" width="4" height="4" /></>,
	search: <><circle cx="7" cy="7" r="4" /><path d="M10 10l4 4" /></>,
	fx: <path d="M4 13l2-9h3M4 8h4M9 7l4 6M13 7l-4 6" />,
	stopwatch: <><circle cx="8" cy="9" r="5" /><path d="M8 9V6.5M6.5 2h3M12 4l1-1" /></>,
	reset: <><path d="M3 8a5 5 0 105-5H6" /><path d="M6 1v4h4" transform="translate(-1 -1)" /></>,
	diamond: <path d="M8 3l5 5-5 5-5-5z" />,
	diamondOn: <path d="M8 3l5 5-5 5-5-5z" fill="currentColor" />,
	chevLeft: <path d="M10 3L5 8l5 5" />,
	chevRight: <path d="M6 3l5 5-5 5" />,
	chevDown: <path d="M3 6l5 5 5-5" />,
	home: <path d="M2 8l6-5 6 5M4 7v7h8V7" />,
	export: <><path d="M8 10V2M5 5l3-3 3 3" /><path d="M3 9v5h10V9" /></>,
	sparkle: <path d="M8 1.5l1.5 5 5 1.5-5 1.5L8 14.5 6.5 9.5l-5-1.5 5-1.5z" />,
	audio: <path d="M3 6h3l3-3v10l-3-3H3zM11 5.5a3 3 0 010 5" />,
	video: <><rect x="2" y="4" width="9" height="8" /><path d="M11 7l3-2v6l-3-2" /></>,
	image: <><rect x="2" y="3" width="12" height="10" /><circle cx="6" cy="6.5" r="1.3" /><path d="M2 12l4-4 3 3 2-2 3 3" /></>,
	sequence: <><rect x="2" y="3" width="12" height="10" /><path d="M2 7h12M5 7v6M9 7v6" /></>,
};

export const Icon: React.FC<{ name: string; size?: number; title?: string }> = ({ name, size = 16, title }) => (
	<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true}>
		{title ? <title>{title}</title> : null}
		{P[name] ?? <circle cx="8" cy="8" r="2" />}
	</svg>
);
