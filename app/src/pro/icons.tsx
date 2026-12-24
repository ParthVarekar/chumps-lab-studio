/**
 * The editor's own icons: 16×16, one line weight, square ends and sharp corners, straight lines on half pixels so they stay
 * crisp. A solid shape is the clip or the thing that acts; a line is a boundary, a track or a direction.
 */
import React from 'react';

const F = { fill: 'currentColor', stroke: 'none' } as const;
const P = {
	// transport
	record: <circle cx="8" cy="8" r="4.6" {...F} />,
	play: <path d="M4.5 2.5v11L13 8z" {...F} />,
	pause: <><rect x="4" y="3" width="3" height="10" {...F} /><rect x="9" y="3" width="3" height="10" {...F} /></>,
	stepBack: <><path d="M12 3.5v9L6 8z" {...F} /><path d="M4.5 3.5v9" /></>,
	stepFwd: <><path d="M4 3.5v9L10 8z" {...F} /><path d="M11.5 3.5v9" /></>,
	goIn: <><path d="M5.5 2.5h-3v11h3" /><path d="M13.5 4.5v7L8 8z" {...F} /></>,
	goOut: <><path d="M10.5 2.5h3v11h-3" /><path d="M2.5 4.5v7L8 8z" {...F} /></>,
	in: <path d="M10.5 2.5h-4v11h4" />,
	out: <path d="M5.5 2.5h4v11h-4" />,
	marker: <path d="M4 2.5h8v7L8 13 4 9.5z" />,
	lift: <><rect x="1" y="11" width="4" height="3" {...F} /><rect x="11" y="11" width="4" height="3" {...F} /><path d="M8 10.5V3M5.3 5.7 8 3l2.7 2.7" /></>,
	extract: <><rect x="3" y="11" width="4.5" height="3" {...F} /><rect x="8.5" y="11" width="4.5" height="3" {...F} /><path d="M8 9.5V2.5M5.3 5.2 8 2.5l2.7 2.7" /></>,
	insert: <><rect x="1" y="11" width="4" height="3" {...F} /><rect x="11" y="11" width="4" height="3" {...F} /><path d="M8 2v8.5M5.3 7.8 8 10.5l2.7-2.7" /></>,
	overwrite: <><rect x="3" y="11" width="10" height="3" {...F} /><path d="M8 1.5V9M5.3 6.3 8 9l2.7-2.7" /></>,
	safe: <><path d="M1.5 3.5h13v9h-13z" /><path d="M4 6.5V5.8h1.5M10.5 5.8H12v.7M12 9.5v.7h-1.5M5.5 10.2H4v-.7" /></>,
	trim: <><path d="M6.5 2.5v11M9.5 2.5v11" /><path d="M4.5 5.5v5L1.5 8z M11.5 5.5v5l3-2.5z" {...F} /></>,
	loop: <><path d="M3.5 8.5v-4h8M12.5 7.5v4h-8" /><path d="M10 1.8 13 4.5l-3 2.7z M6 8.8 3 11.5l3 2.7z" {...F} /></>,
	// tools
	select: <path d="M4 1.5l8.6 7.7H8.4l2.3 4.7-2 1-2.3-4.8L4 12.6z" {...F} />,
	trackFwd: <><path d="M2 4.5h6M2 8h8M2 11.5h6" /><path d="M9.5 3.8 14 8l-4.5 4.2z" {...F} /></>,
	trackBack: <><path d="M14 4.5H8M14 8H6M14 11.5H8" /><path d="M6.5 3.8 2 8l4.5 4.2z" {...F} /></>,
	ripple: <><path d="M6.5 2.5h-3v11h3" /><path d="M6 8h5" /><path d="M10 5l4.5 3L10 11z" {...F} /></>,
	roll: <><path d="M8 2.5v11" /><path d="M5.8 5v6L1.5 8z M10.2 5v6l4.3-3z" {...F} /></>,
	rate: <><path d="M2.5 3.5v9M13.5 3.5v9M4.5 8h7" /><path d="M7 5.6v4.8L4 8z M9 5.6v4.8L12 8z" {...F} /></>,
	razor: <><path d="M2.2 10.3 10.3 2.2l3.5 3.5-8.1 8.1z" /><path d="M6 10l4-4" /></>,
	slip: <><path d="M2.5 3v10M13.5 3v10" /><path d="M5 5.5h6v5H5z" {...F} /></>,
	slide: <><path d="M6 4.5h4v7H6z" {...F} /><path d="M4 8H1.8M12 8h2.2" /><path d="M3.8 5.8v4.4L1 8z M12.2 5.8v4.4L15 8z" {...F} /></>,
	pen: <><path d="M8 1.8 11.5 9 9.8 12.5H6.2L4.5 9z" /><path d="M8 2v6" /><path d="M6 14.2h4" /></>,
	hand: <path d="M5.5 9V4.2a1 1 0 012 0V8V2.9a1 1 0 012 0V8V3.9a1 1 0 012 0V10c0 2.6-1.4 4-3.6 4-1.8 0-2.7-.8-3.5-2.2L2.5 9.2l1-.9z" strokeLinejoin="round" />,
	zoom: <><circle cx="6.8" cy="6.8" r="4.3" /><path d="M10 10l4.2 4.2M4.8 6.8h4M6.8 4.8v4" /></>,
	type: <path d="M3 5V2.8h10V5M8 2.8v10.4M5.7 13.2h4.6" />,
	rect: <path d="M2.5 4.5h11v7h-11z" />,
	ellipse: <ellipse cx="8" cy="8" rx="5.8" ry="4" />,
	// tracks and panels
	lock: <><path d="M3.5 7.5h9v6h-9z" {...F} /><path d="M5.5 7.5V5a2.5 2.5 0 015 0v2.5" /></>,
	unlock: <><path d="M3.5 7.5h9v6h-9z" /><path d="M5.5 7.5V4.6a2.5 2.5 0 014.8-1" /></>,
	sync: <><path d="M1.5 5.5h9M14.5 10.5h-9" /><path d="M9.5 2.8 13 5.5 9.5 8.2z M6.5 7.8 3 10.5l3.5 2.7z" {...F} /></>,
	syncOff: <><path d="M1.5 5.5h9M14.5 10.5h-9" /><path d="M2.5 14 13.5 2" /></>,
	eye: <><path d="M1.3 8C3 5 5.2 3.7 8 3.7S13 5 14.7 8C13 11 10.8 12.3 8 12.3S3 11 1.3 8z" /><circle cx="8" cy="8" r="2" {...F} /></>,
	eyeOff: <><path d="M1.3 8C3 5 5.2 3.7 8 3.7S13 5 14.7 8C13 11 10.8 12.3 8 12.3S3 11 1.3 8z" /><path d="M2.5 14 13.5 2" /></>,
	wrench: <><path d="M1.5 4.5h7M12.5 4.5h2M1.5 11.5h2M7.5 11.5h7" /><rect x="9" y="2.8" width="3" height="3.4" {...F} /><rect x="4" y="9.8" width="3" height="3.4" {...F} /></>,
	magnet: <><path d="M3.5 2.5v5.7a4.5 4.5 0 009 0V2.5h-3v5.6a1.5 1.5 0 01-3 0V2.5z" /><path d="M3.5 5.3h3M9.5 5.3h3" /></>,
	link: <><path d="M6.5 4.5h-2a3.5 3.5 0 000 7h2M9.5 4.5h2a3.5 3.5 0 010 7h-2M5 8h6" /></>,
	plus: <path d="M8 2.5v11M2.5 8h11" />,
	minus: <path d="M2.5 8h11" />,
	fit: <path d="M1.5 3v10M14.5 3v10M4 8h8M6 5.5 3.6 8 6 10.5M10 5.5 12.4 8 10 10.5" />,
	folder: <path d="M1.5 3.5h5l1.5 2h6.5v8h-13z" />,
	newItem: <><path d="M9.5 1.5h-6v13h9v-10z" /><path d="M8 6.5v5M5.5 9h5" /></>,
	trash: <path d="M2 4.5h12M6 4.5v-2h4v2M3.8 4.5l.7 9h7l.7-9M6.5 7v4M9.5 7v4" />,
	list: <path d="M2 4.5h12M2 8h12M2 11.5h12" />,
	grid: <><rect x="2" y="3" width="5" height="4" {...F} /><rect x="9" y="3" width="5" height="4" {...F} /><rect x="2" y="9" width="5" height="4" {...F} /><rect x="9" y="9" width="5" height="4" {...F} /></>,
	more: <><rect x="2.5" y="7" width="2" height="2" {...F} /><rect x="7" y="7" width="2" height="2" {...F} /><rect x="11.5" y="7" width="2" height="2" {...F} /></>,
	search: <><circle cx="6.8" cy="6.8" r="4.3" /><path d="M10 10l4.2 4.2" /></>,
	fx: <path d="M7.5 3.5H6.3C5.4 3.5 5 4 4.8 5L3.3 13M3 7.5h4M8.5 7.5l4.5 5.5M13 7.5 8.5 13" />,
	stopwatch: <><circle cx="8" cy="9" r="4.8" /><path d="M8 9.3V6.5M6.3 1.8h3.4M8 1.8v2.4" /></>,
	reset: <><path d="M4.2 5A4.8 4.8 0 118 12.8" /><path d="M2.5 2.5v4.2h4.2" /></>,
	diamond: <path d="M8 3l5 5-5 5-5-5z" />,
	diamondOn: <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" {...F} />,
	chevLeft: <path d="M10 3.5 5.5 8l4.5 4.5" />,
	chevRight: <path d="M6 3.5 10.5 8 6 12.5" />,
	chevDown: <path d="M3.5 6 8 10.5 12.5 6" />,
	chevUp: <path d="M3.5 10 8 5.5 12.5 10" />,
	close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />,
	check: <path d="M2.8 8.3 6.4 12l6.8-7.6" strokeWidth={1.6} />,
	home: <path d="M1.8 8.2 8 2.6l6.2 5.6M3.8 6.6v6.9h8.4V6.6" />,
	import: <><path d="M8 2v7.5M5 6.7l3 3 3-3" /><path d="M2.5 9.5v4h11v-4" /></>,
	export: <><path d="M8 10V2.5M5 5.3l3-3 3 3" /><path d="M2.5 9.5v4h11v-4" /></>,
	reveal: <><path d="M1.5 3.5h5l1.5 2h6.5v8h-13z" /><path d="M8 11.8V8M6.2 9.6 8 7.8l1.8 1.8" /></>,
	shield: <><path d="M8 1.8 13 3.6v4c0 3.2-1.8 5.4-5 6.8-3.2-1.4-5-3.6-5-6.8v-4z" /><path d="M5.6 7.8 7.4 9.6l3.2-3.4" /></>,
	person: <><circle cx="8" cy="5.2" r="2.6" /><path d="M2.8 13.8c.6-3 2.4-4.4 5.2-4.4s4.6 1.4 5.2 4.4" /></>,
	info: <><circle cx="8" cy="8" r="5.8" /><path d="M8 7.3v3.9M8 4.6v1.4" /></>,
	// what is on the timeline, and what makes it
	auto: <><path d="M1.5 4.5h13" /><rect x="1" y="8" width="4.5" height="4.5" {...F} /><rect x="6.5" y="8" width="2.5" height="4.5" {...F} /><rect x="10" y="8" width="5" height="4.5" {...F} /></>,
	ask: <><path d="M1.5 2.5h13v8.5H7.8l-3.3 2.8V11h-3z" /><path d="M4.5 5.6h7M4.5 8h4" /></>,
	audio: <path d="M1.8 6v4M4.3 3.5v9M6.8 5.5v5M9.3 2v12M11.8 5v6M14.2 6.8v2.4" />,
	video: <><path d="M1.5 3.5h13v9h-13z" /><path d="M6.5 5.8v4.4L10.3 8z" {...F} /></>,
	image: <><path d="M1.5 3.5h13v9h-13z" /><path d="M1.8 11.3 6 7.4l2.8 2.6 2-1.7 3.4 3" /><rect x="10" y="5" width="2" height="2" {...F} /></>,
	sequence: <><rect x="1.5" y="3" width="7" height="3" {...F} /><rect x="5" y="7" width="9.5" height="3" {...F} /><rect x="1.5" y="11" width="5" height="2.6" {...F} /></>,
	captions: <><path d="M1.5 3.5h13v9h-13z" /><path d="M4 9.8h3.5M8.8 9.8H12" /></>,
	camera: <><path d="M1.5 5V2.5H4M12 2.5h2.5V5M14.5 11v2.5H12M4 13.5H1.5V11" /><rect x="5" y="5.7" width="6" height="4.6" {...F} /></>,
	adjust: <><path d="M1.5 3.5h13v9h-13z" /><path d="M1.5 12.5 14.5 3.5v9z" {...F} /></>,
} satisfies Record<string, React.ReactNode>;
export type IconName = keyof typeof P;

export const Icon: React.FC<{ name: IconName; size?: number; title?: string }> = ({ name, size = 16, title }) => (
	<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="butt" strokeLinejoin="miter" style={{ flex: 'none' }} aria-hidden={title ? undefined : true}>
		{title ? <title>{title}</title> : null}
		{P[name]}
	</svg>
);

/** Open or closed, in front of a list that folds. */
export const Twisty: React.FC<{ open: boolean }> = ({ open }) => <span className={`fx-twisty${open ? ' open' : ''}`}><Icon name="chevRight" size={11} /></span>;

/** The mark: a tile cut in two between its letters. The app icon is the same drawing (scripts/brand.mts makes it). */
export const MARK = 'M11 0h19.5v64H11A11 11 0 0 1 0 53V11A11 11 0 0 1 11 0zM33.5 0H53a11 11 0 0 1 11 11v42a11 11 0 0 1-11 11H33.5z';
export const MARK_C = 'M24.1 25.2A9.4 9.4 0 1 0 24.1 38.8', MARK_L = 'M39.5 19h7.2v19h9.8v7h-17z';
export const Mark: React.FC<{ size?: number }> = ({ size = 22 }) => (
	<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none' }}><path fill="#ffb224" d={MARK} /><path fill="none" stroke="#121316" strokeWidth={7.2} d={MARK_C} /><path fill="#121316" d={MARK_L} /></svg>
);
export const ICONS = Object.keys(P);
