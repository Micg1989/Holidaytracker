/**
 * A tiny static file server for local use: `npm run serve`.
 *
 * Browsers refuse to load ES modules over file://, so double-clicking index.html does
 * not work. Either serve the folder with this, use the single-file build
 * (`npm run build`), or put the folder on GitHub Pages.
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT ?? 8000);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://localhost:${port}`);
    // normalize collapses any ../ before it can climb out of the project folder.
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    let filePath = join(root, relative);

    const info = await stat(filePath).catch(() => null);
    if (!info || info.isDirectory()) filePath = join(root, 'index.html');
    if (!resolve(filePath).startsWith(root)) {
      response.writeHead(403).end('Forbidden');
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': TYPES[extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, () => {
  console.log(`Holiday tracker running at http://localhost:${port}`);
  console.log('Press Ctrl+C to stop.');
});
