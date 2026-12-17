/**
 * Small local web server: `npm start`, then open the printed address.
 * Needed because browsers don't load ES modules from file:// pages.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

export function serve(port = 0) {
    const server = createServer(async (request, response) => {
        try {
            const { pathname } = new URL(request.url, 'http://localhost');
            const file = path.join(ROOT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
            if (!file.startsWith(ROOT + path.sep)) throw new Error('outside the project');
            const body = await readFile(file);
            response.writeHead(200, { 'Content-Type': `${TYPES[path.extname(file)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-cache' });
            response.end(body);
        } catch {
            response.writeHead(404, { 'Content-Type': 'text/plain' });
            response.end('Not found');
        }
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://localhost:${server.address().port}/` }));
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT) || 8000;
    const { url } = await serve(port).catch(error => {
        if (error.code !== 'EADDRINUSE') throw error;
        return serve(0); // that port is taken: use any free one
    });
    console.log(`UMLify is running at ${url}`);
}
