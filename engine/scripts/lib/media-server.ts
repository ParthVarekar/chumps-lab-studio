import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fromHere, sendFile } from './files';

/** Serves a project folder over HTTP while a video is made, so that the footage is read in place and not copied into the bundle. */
export const startMediaServer = async (root: string, port = 0) => {
	const server = http.createServer((req, res) => {
		if (!fromHere(req)) { res.writeHead(403).end(); return; }
		if (req.headers.origin) { res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin'); }
		void sendFile(req, res, root).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
	});
	await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
	const { port: actual } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${actual}/`,
		// A browser that was closed can leave a connection open; waiting for it would keep a finished export from ending.
		close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
	};
};
