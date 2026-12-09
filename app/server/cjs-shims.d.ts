declare module 'serve-handler' {
	import type { IncomingMessage, ServerResponse } from 'node:http';
	function handler(
		req: IncomingMessage,
		res: ServerResponse,
		options?: { public?: string; directoryListing?: boolean; cleanUrls?: boolean; etag?: boolean },
	): Promise<void>;
	export = handler;
}
