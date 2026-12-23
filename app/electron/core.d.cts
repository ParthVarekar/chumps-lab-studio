export const STUDIO_ROOT: string;
export const PROJECTS: string;
export function safeDir(dir: string): string;
export function createCore(opts: {
	onLog: (text: string) => void;
	sendFile: typeof import('@cls/engine/scripts/lib/files').sendFile;
	fromHere: typeof import('@cls/engine/scripts/lib/files').fromHere;
}): {
	PROJECTS: string;
	safeDir: (dir: string) => string;
	serveProject: (dir: string) => Promise<string>;
	listProjects: () => Array<{ name: string; dir: string; modified: number }>;
	openProject: (dir: string) => Promise<{
		dir: string;
		edd: unknown;
		report: unknown;
		history: number;
		assetBase: string;
	}>;
	saveEdd: (args: {
		dir: string;
		edd: unknown;
		patch: unknown;
		author: string;
		note: string;
	}) => { n: number };
	startRender: (dir: string) => Promise<{ code: number; output?: string | null; error?: string }>;
	startReplan: (dir: string, legacy?: boolean) => Promise<{ code: number; error?: string }>;
};
