import { post2, reason, useEd } from './store';

/** Opens the folder of a file with the file marked, or plays it with the program Windows uses for it. */
export async function reveal(file: string, how: 'folder' | 'play' = 'folder'): Promise<void> {
	try { await post2('/api/v2/reveal', { file, how }); } catch (e) { useEd.setState({ status: reason(e) }); }
}
