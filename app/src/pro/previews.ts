/** The little films on the effect tiles, rendered by `scripts/scene-previews.mts`: a still, and a loop that plays under the pointer. */
declare global { interface ImportMeta { glob<T>(pattern: string, options?: object): Record<string, T> } }
const files = import.meta.glob<string>('./previews/*.webp', { eager: true, query: '?url&no-inline', import: 'default' });
export const previewOf = (id: string) => {
	const still = files[`./previews/${id}.still.webp`], moving = files[`./previews/${id}.webp`];
	return still && moving ? { still, moving } : null;
};
