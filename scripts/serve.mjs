// Serves the built app (dist/) on 127.0.0.1 only. No dependencies: `npm run build`, then `npm run serve`.
// The pages are read from disk on every request, so a new build is picked up without a restart.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HEADERS, HOST, PORT } from './config.mjs';

export const IDENTITY_PATH = '/__local-roadmaps';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8',
};

/** Creates the server for the files in `root`. `port` is the port the Host header must name; `token` (from the Windows installer) is repeated in the identity answer. */
export function createApp(root, port = PORT, token = null) {
  const base = resolve(root);
  const hosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);

  return createServer(async (req, res) => {
    const send = (status, body = '', extra = {}) => {
      res.writeHead(status, { ...HEADERS, 'Cache-Control': 'no-cache', ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD' });
      // Refuse other Host names (DNS rebinding: a web page pointing its own name at 127.0.0.1).
      if (!hosts.has(String(req.headers.host).toLowerCase())) return send(421, 'Misdirected request');

      let path;
      try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return send(400, 'Bad request'); }
      if (path.includes('\0') || path.includes('\\')) return send(400, 'Bad request');
      if (path.endsWith('/')) path += 'index.html';

      // Who is listening here? The Windows install/uninstall scripts ask this instead of guessing from process
      // command lines. Only a local caller with this server's own Host name can read it.
      if (path === IDENTITY_PATH) {
        return send(200, JSON.stringify({ app: 'local-roadmaps', pid: process.pid, root: base, token }), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      }

      const file = join(base, path);
      if (file !== base && !file.startsWith(base + sep)) return send(404, 'Not found');
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) return send(404, 'Not found');

      const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
      // Built assets have a hash in their name, so they never change under the same name.
      const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      return send(200, await readFile(file), { 'Content-Type': type, 'Cache-Control': cache });
    } catch {
      return send(500, 'Server error');
    }
  });
}

// Only start listening when run directly (`node scripts/serve.mjs`), not when imported by the tests.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Started by the Windows launcher (--launcher <its path> --token <its token>): stay only while that very
  // launcher is installed, i.e. the file exists AND still contains this token. Removing it (uninstall), or
  // replacing it with another installation's, therefore also ends a launch that is still under way.
  // Without the flags nothing changes.
  const flag = process.argv.indexOf('--launcher');
  const launcher = flag > 0 ? process.argv[flag + 1] : null;
  const at = process.argv.indexOf('--token');
  const token = at > 0 && /^[\w-]{1,64}$/.test(process.argv[at + 1] ?? '') ? process.argv[at + 1] : null;
  const installed = () => {
    if (!launcher) return true;
    try {
      const text = readFileSync(launcher).toString('utf16le'); // throws when the file is gone
      return !token || text.includes(`--token ${token}`);
    } catch { return false; }
  };
  if (!installed()) process.exit(0);

  const root = fileURLToPath(new URL('../dist', import.meta.url));
  if (!existsSync(join(root, 'index.html'))) {
    console.error('There is no build yet. Run "npm run build" first.');
    process.exit(1);
  }
  const server = createApp(root, PORT, token);
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use (is the app already running?). It must be ${PORT}: saved roadmaps belong to this address.`
      : String(e));
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    if (!installed()) { server.close(); process.exit(0); } // removed while starting
    console.log(`Roadmaps: http://${HOST}:${PORT}`);
  });
}
