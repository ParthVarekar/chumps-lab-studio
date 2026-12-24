/**
 * A recording in the picture. In the editor and in the browser-by-screenshot export this is Remotion's OffthreadVideo.
 * The fast export (src/fast/) brings a reader along that decodes the recording inside the page, on the graphics card; then
 * the same place in the tree is a canvas with the wanted picture on it.
 */
import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { OffthreadVideo, useCurrentFrame, useVideoConfig } from 'remotion';

export interface FootageReader {
	/** Puts the picture a recording shows at `seconds` onto the canvas. The reader itself holds the frame back until that is done. */
	show(canvas: HTMLCanvasElement, src: string, seconds: number): void;
	/** The canvas leaves the page. */
	gone(canvas: HTMLCanvasElement): void;
}
export const FootageReaderContext = createContext<FootageReader | null>(null);

type Props = Pick<React.ComponentProps<typeof OffthreadVideo>, 'src' | 'style' | 'muted' | 'trimBefore' | 'playbackRate' | 'pauseWhenBuffering'>;

const Decoded: React.FC<Props & { reader: FootageReader }> = ({ reader, src, style, trimBefore = 0, playbackRate = 1 }) => {
	const ref = useRef<HTMLCanvasElement>(null), frame = useCurrentFrame(), { fps } = useVideoConfig();
	const seconds = (trimBefore + frame * playbackRate) / fps; // (the same sum as in OffthreadVideo)
	useLayoutEffect(() => { reader.show(ref.current!, src, seconds); }, [reader, src, seconds]);
	useLayoutEffect(() => { const canvas = ref.current!; return () => reader.gone(canvas); }, [reader]);
	return <canvas ref={ref} style={style} />;
};

export const Footage: React.FC<Props> = (props) => {
	const reader = useContext(FootageReaderContext);
	return reader ? <Decoded {...props} reader={reader} /> : <OffthreadVideo {...props} />;
};
