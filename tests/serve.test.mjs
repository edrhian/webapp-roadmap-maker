import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { spawnSync } from 'node:child_process';
import { IDENTITY_PATH, createApp } from '../scripts/serve.mjs';
import { HEADERS } from '../scripts/config.mjs';

let dir, server, port;
// A raw request, so the Host header and the path can be set exactly.
const get = (path, { host, method = 'GET' } = {}) => new Promise((ok, fail) => {
  const r = request({ host: '127.0.0.1', port, path, method, headers: { Host: host ?? `127.0.0.1:${port}` } }, (res) => {
    let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body }));
  });
  r.on('error', fail); r.end();
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'roadmap-serve-'));
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'secret.txt'), 'outside');
  writeFileSync(join(dir, 'dist', 'index.html'), '<h1>app</h1>');
  writeFileSync(join(dir, 'dist', 'assets', 'a-1.js'), 'console.log(1)');
  server = createApp(join(dir, 'dist'), 0);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
  // The Host check needs the real port; rebuild the server now that it is known.
  await new Promise((ok) => server.close(ok));
  server = createApp(join(dir, 'dist'), port);
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
});
afterAll(async () => { await new Promise((ok) => server.close(ok)); rmSync(dir, { recursive: true, force: true }); });

describe('local server', () => {
  it('serves the page and the assets with the security headers', async () => {
    const page = await get('/');
    expect(page.status).toBe(200);
    expect(page.body).toBe('<h1>app</h1>');
    for (const [k, v] of Object.entries(HEADERS)) expect(page.headers[k.toLowerCase()]).toBe(v);
    const js = await get('/assets/a-1.js');
    expect(js.headers['content-type']).toContain('javascript');
    expect(js.headers['cache-control']).toContain('immutable');
  });
  it('does not serve files outside dist, however the path is written', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/..%5c..%5csecret.txt', '/%00', '/assets/']) {
      expect((await get(p)).status, p).toBeGreaterThanOrEqual(400);
    }
    expect((await get('/%E0%A4%A')).status).toBe(400);
  });
  it('only answers GET and HEAD, and only for its own host names', async () => {
    expect((await get('/', { method: 'POST' })).status).toBe(405);
    expect((await get('/', { method: 'HEAD' })).status).toBe(200);
    expect((await get('/', { host: 'evil.example' })).status).toBe(421);
    expect((await get('/', { host: `localhost:${port}` })).status).toBe(200);
  });
  it('says who it is, for the Windows scripts, and only to its own host names', async () => {
    const me = await get(IDENTITY_PATH);
    expect(me.status).toBe(200);
    expect(JSON.parse(me.body)).toEqual({ app: 'local-roadmaps', pid: process.pid, root: join(dir, 'dist'), token: null });
    expect(me.headers['cache-control']).toBe('no-store');
    expect((await get(IDENTITY_PATH, { host: 'evil.example' })).status).toBe(421);
  });
  it('has no fallback page: unknown paths are 404', async () => {
    expect((await get('/nope')).status).toBe(404);
  });
});

describe('started by a launcher that has been removed', () => {
  it('exits at once without listening', () => {
    const run = spawnSync(process.execPath, ['scripts/serve.mjs', '--launcher', join(tmpdir(), 'no-such-launcher.vbs')], { timeout: 10_000 });
    expect(run.status).toBe(0);
    expect(String(run.stdout)).not.toContain('Roadmaps:');
  });
  it('also exits when the launcher file no longer carries its token (replaced by another installation)', () => {
    const file = join(dir, 'other.vbs');
    writeFileSync(file, Buffer.from('--token someone-else', 'utf16le'));
    const run = spawnSync(process.execPath, ['scripts/serve.mjs', '--launcher', file, '--token', 'mine-123'], { timeout: 10_000 });
    expect(run.status).toBe(0);
    expect(String(run.stdout)).not.toContain('Roadmaps:');
  });
});
