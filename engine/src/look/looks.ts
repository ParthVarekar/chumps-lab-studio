import { LOOK_DATA } from './index.gen';

/**
 * A "look" is the small set of design tokens a whole video shares (blueprint §5.8):
 * one neutral, one text colour, at most two accents, at most two type families.
 * Sizes are fractions of the frame height so every resolution matches.
 */
export interface Look {
	name: string;
	background: string;
	text: string;
	/** Outline drawn behind text so it reads over any footage (0 = none). Fraction of font size. */
	textStroke: number;
	strokeColor: string;
	accent: string;
	accent2: string;
	fontDisplay: string;
	fontBody: string;
	/** Cap-height-ish sizes as a fraction of frame height. */
	titleSize: number;
	labelSize: number;
	cardRadius: number; // fraction of frame height
	shadow: string;
	/** Flat graphics (see flat.tsx): solid shapes and masked type, no outlines, glow or springs. */
	flat?: boolean;
	/** Letter spacing of display type, in em. */
	tracking?: number;
}

export const LOOKS: Record<string, Look> = LOOK_DATA;

export const getLook = (name: string): Look => Object.hasOwn(LOOKS, name) ? LOOKS[name] : LOOKS['footage-first'];
