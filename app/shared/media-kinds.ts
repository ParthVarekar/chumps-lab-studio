/** The files the editor can use, by the end of their names. The window asks here before it sends anything, the server before it keeps anything. */
export type MediaKind = 'video' | 'image' | 'audio';
const EXT: Record<MediaKind, string[]> = {
	video: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
	image: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif'],
	audio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'],
};
export const kindOf = (file: string): MediaKind | null => {
	const end = /\.[^./\\]+$/.exec(file)?.[0].toLowerCase() ?? '';
	return (Object.keys(EXT) as MediaKind[]).find((k) => EXT[k].includes(end)) ?? null;
};
export const ACCEPT = Object.values(EXT).flat();
export const NOT_USABLE = `This is not a video, a sound or a picture the editor can use. It takes ${ACCEPT.map((e) => e.slice(1)).join(', ')}.`;
