import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { createApp } from '../scripts/serve.mjs';
import viteConfig from '../vite.config';

const securityHeaders = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
};
const binaryAsset = Buffer.from([0x00, 0x80, 0xff]);

let dir, root, server, port;
// A raw request, so the Host header and the path can be set exactly.
const get = (path, { host, method = 'GET' } = {}) => new Promise((ok, fail) => {
  const r = request({ host: '127.0.0.1', port, path, method, headers: { Host: host ?? `127.0.0.1:${port}` } }, (res) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('error', fail);
    res.on('end', () => {
      const bytes = Buffer.concat(chunks);
      ok({ status: res.statusCode, headers: res.headers, body: bytes.toString(), bytes });
    });
  });
  r.on('error', fail); r.end();
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'roadmap-serve-'));
  root = join(dir, 'dist');
  mkdirSync(join(root, 'assets'), { recursive: true });
  mkdirSync(join(root, 'guide'));
  writeFileSync(join(dir, 'secret.txt'), 'outside');
  writeFileSync(join(root, 'index.html'), '<h1>app</h1>');
  writeFileSync(join(root, 'guide', 'index.html'), '<h1>guide</h1>');
  writeFileSync(join(root, 'guide', 'quick start.TXT'), 'Read me');
  writeFileSync(join(root, 'assets', 'a-1.js'), 'console.log(1)');
  writeFileSync(join(root, 'data.bin'), binaryAsset);
  server = createApp(root, 0);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
  // The Host check needs the real port; rebuild the server now that it is known.
  await new Promise((ok) => server.close(ok));
  server = createApp(root, port);
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
});
afterAll(async () => { await new Promise((ok) => server.close(ok)); rmSync(dir, { recursive: true, force: true }); });

describe('local server', () => {
  it('serves the page and the assets with the security headers', async () => {
    const page = await get('/');
    expect(page.status).toBe(200);
    expect(page.body).toBe('<h1>app</h1>');
    expect(page.headers).toMatchObject({
      ...securityHeaders,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
    });
    const js = await get('/assets/a-1.js');
    expect(js.status).toBe(200);
    expect(js.body).toBe('console.log(1)');
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });
  it('resolves nested indexes and encoded filenames with query strings', async () => {
    const index = await get('/guide/?page=1');
    expect(index).toMatchObject({ status: 200, body: '<h1>guide</h1>' });
    expect((await get('/guide')).status).toBe(404);

    const text = await get('/guide/quick%20start.TXT?download=1');
    expect(text).toMatchObject({
      status: 200,
      body: 'Read me',
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' },
    });
  });
  it('preserves binary file bytes and uses a generic type for unknown extensions', async () => {
    const file = await get('/data.bin');
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/octet-stream');
    expect(file.bytes).toEqual(binaryAsset);
  });
  it('reads updated files without restarting', async () => {
    const file = join(root, 'version.txt');
    writeFileSync(file, 'first');
    expect(await get('/version.txt')).toMatchObject({ status: 200, body: 'first' });
    writeFileSync(file, 'second');
    expect(await get('/version.txt')).toMatchObject({ status: 200, body: 'second' });
  });
  it('does not serve files outside dist, however the path is written', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%5c..%5csecret.txt', '/%00', '/assets/']) {
      expect((await get(p)).status, p).toBeGreaterThanOrEqual(400);
    }
    expect((await get('/%E0%A4%A')).status).toBe(400);
  });
  it('only answers GET and HEAD, and only for its own host names', async () => {
    const post = await get('/', { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.allow).toBe('GET, HEAD');
    expect((await get('/', { host: 'evil.example' })).status).toBe(421);
    expect((await get('/', { host: '127.0.0.1' })).status).toBe(421);
    expect((await get('/', { host: `127.0.0.1:${port === 65535 ? 65534 : port + 1}` })).status).toBe(421);
    expect((await get('/', { host: `LOCALHOST:${port}` })).status).toBe(200);
  });
  it.each(['/assets/a-1.js', '/missing.js'])('sends HEAD headers and status without a body for %s', async (path) => {
    const page = await get(path);
    const head = await get(path, { method: 'HEAD' });
    expect(page.body).not.toBe('');
    expect(head.status).toBe(page.status);
    expect(head.headers).toMatchObject(securityHeaders);
    expect(head.headers['content-type']).toBe(page.headers['content-type']);
    expect(head.headers['cache-control']).toBe(page.headers['cache-control']);
    expect(head.body).toBe('');
  });
  it('has no fallback page: unknown paths are 404', async () => {
    expect((await get('/nope')).status).toBe(404);
  });
});

it('keeps Vite dev and preview on the saved library origin and applies the production headers in preview', () => {
  const config = viteConfig({ command: 'serve', mode: 'development' });
  const origin = { host: '127.0.0.1', port: 47821, strictPort: true };
  expect(config.server).toMatchObject(origin);
  expect(config.preview).toMatchObject(origin);
  expect(Object.fromEntries(Object.entries(config.preview.headers).map(([key, value]) => [key.toLowerCase(), value])))
    .toEqual(securityHeaders);
});

it('exits with build instructions when dist is missing next to the CLI', () => {
  const scripts = join(dir, 'unbuilt-project', 'scripts');
  mkdirSync(scripts, { recursive: true });
  for (const name of ['serve.mjs', 'config.mjs']) {
    copyFileSync(new URL(`../scripts/${name}`, import.meta.url), join(scripts, name));
  }

  // The working directory has a build, but the project containing the CLI does not.
  const result = spawnSync(process.execPath, [join(scripts, 'serve.mjs')], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 3000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Run "npm run build" first');
});
