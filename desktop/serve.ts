// Static server for the built renderer on a fixed loopback port (fixed origin: Yomitan and IndexedDB need it).
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * mGBA's threads need cross-origin isolation, so it is on by default (`require-corp`, same as the Vite dev server).
 * APP_COEP=credentialless or APP_COEP=off switch it for testing.
 */
export function isolationHeaders(coep = 'require-corp'): Record<string, string> {
  if (coep === 'off') return {};
  if (coep !== 'require-corp' && coep !== 'credentialless') throw new Error(`APP_COEP must be require-corp, credentialless or off, got ${coep}`);
  return { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': coep };
}

/** Absolute file for a request path inside root, or null if it would leave root. */
export function resolvePath(root: string, urlPath: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(urlPath, 'http://x').pathname);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  const base = resolve(root);
  const file = resolve(base, '.' + path);
  return file === base || file.startsWith(base + sep) ? file : null;
}

export function serve(root: string, port: number, headers: Record<string, string>): Promise<Server> {
  const server = createServer(async (req, res) => {
    let file = resolvePath(root, req.url ?? '/');
    if (!file) return void res.writeHead(400).end();
    const info = await stat(file).catch(() => null);
    if (info?.isDirectory()) file = join(file, 'index.html');
    const ok = info && (await stat(file).catch(() => null))?.isFile();
    if (!ok) return void res.writeHead(404, headers).end('not found');
    // No ETag/Last-Modified, so never a 304: a cached 304 would let Chromium reuse headers from an earlier mode.
    res.writeHead(200, { ...headers, 'Cache-Control': 'no-cache', 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}
