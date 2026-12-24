import type { AddressInfo } from 'node:net';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from '../config.js';
import { startServer } from '../server.js';

// The API has no login. These pin what keeps it private: a loopback bind by
// default, and a guard that turns away other websites open in the same browser.
describe('API exposure', () => {
  let vault = '';
  let server: http.Server | undefined;

  beforeEach(async () => {
    vault = await mkdtemp(path.join(os.tmpdir(), 'api-guard-'));
    await writeFile(path.join(vault, 'secret.md'), '# secret note');
    vi.stubEnv('CONTENT_ROOT', vault);
    vi.stubEnv('PORT', '0');
    vi.stubEnv('HOST', '');
    vi.stubEnv('FSBRAIN_ALLOWED_HOSTS', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(vault, { recursive: true, force: true });
  });

  async function start(): Promise<AddressInfo> {
    const started = startServer();
    server = started;
    await new Promise<void>((resolve) => started.once('listening', () => resolve()));
    return started.address() as AddressInfo;
  }

  type Headers = Record<string, string> | undefined;

  // `fetch` forbids setting Host, so go through node:http.
  function send(
    port: number,
    options: { method?: string; path?: string; headers?: Headers; body?: string },
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: options.method ?? 'GET',
          path: options.path ?? '/api/file?path=secret.md',
          headers: options.headers,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on('error', reject);
      req.end(options.body);
    });
  }

  it('binds to loopback unless HOST says otherwise', async () => {
    expect((await start()).address).toBe('127.0.0.1');
    vi.stubEnv('HOST', '0.0.0.0');
    expect(loadConfig().host).toBe('0.0.0.0');
  });

  it('serves non-browser clients and its own web UI', async () => {
    const { port } = await start();
    for (const headers of <Headers[]>[
      undefined,
      { Host: `localhost:${port}` },
      { Host: `[::1]:${port}` },
      { Host: '192.168.1.20:5173', Origin: 'http://192.168.1.20:5173' },
      {
        Host: 'localhost:5173',
        Origin: 'http://localhost:5173',
        'Sec-Fetch-Site': 'same-origin',
      },
    ]) {
      expect((await send(port, { headers })).status, JSON.stringify(headers)).toBe(200);
    }
  });

  it('refuses unknown or malformed Host headers (DNS rebinding)', async () => {
    const { port } = await start();
    for (const host of [
      'evil.example',
      `evil.example:${port}`,
      'localhost.evil.example',
      '127.0.0.1.evil.example',
      'evil.example@127.0.0.1',
      '127.0.0.1/evil.example',
    ]) {
      const response = await send(port, { headers: { Host: host } });
      expect(response.status, host).toBe(403);
      expect(response.body).not.toContain('secret note');
    }
  });

  it('refuses requests from other origins on every route, including the event stream', async () => {
    const { port } = await start();
    const own = `127.0.0.1:${port}`;
    for (const headers of <Headers[]>[
      { Host: own, Origin: 'https://evil.example' },
      { Host: own, Origin: 'null' },
      { Host: own, Origin: 'http://127.0.0.1:1' },
      { Host: own, 'Sec-Fetch-Site': 'cross-site' },
    ]) {
      for (const route of ['/api/file?path=secret.md', '/api/events', '/health']) {
        const response = await send(port, { path: route, headers });
        expect(response.status, `${JSON.stringify(headers)} ${route}`).toBe(403);
      }
    }
  });

  it('stops another website from writing notes or approving proposals', async () => {
    const { port } = await start();
    const filed = await send(port, {
      method: 'POST',
      path: '/api/proposals',
      headers: { 'Content-Type': 'application/json', 'X-Actor': 'agent:test' },
      body: JSON.stringify({ action: 'delete', path: 'secret.md' }),
    });
    const { id } = (JSON.parse(filed.body) as { data: { id: string } }).data;

    // `text/plain` is a CORS "simple" request, so browsers send it unasked.
    const headers = { 'Content-Type': 'text/plain', Origin: 'https://evil.example' };
    const attacks = [
      { path: '/api/file', body: JSON.stringify({ path: 'planted.md', content: 'x' }) },
      { path: '/api/proposals/resolve', body: JSON.stringify({ id, decision: 'approve' }) },
    ];
    for (const attack of attacks) {
      expect((await send(port, { method: 'POST', headers, ...attack })).status).toBe(403);
    }

    await expect(access(path.join(vault, 'planted.md'))).rejects.toThrow();
    expect(await readFile(path.join(vault, 'secret.md'), 'utf8')).toBe('# secret note');
  });

  it('accepts hostnames opted in through FSBRAIN_ALLOWED_HOSTS', async () => {
    vi.stubEnv('FSBRAIN_ALLOWED_HOSTS', 'brain.local, Vault.example');
    const { port } = await start();
    for (const headers of <Headers[]>[
      { Host: 'brain.local:3001' },
      { Host: 'vault.example', Origin: 'https://vault.example' },
      // A reverse proxy that rewrites Host to the upstream address.
      { Host: `127.0.0.1:${port}`, Origin: 'https://vault.example' },
    ]) {
      expect((await send(port, { headers })).status, JSON.stringify(headers)).toBe(200);
    }
    expect((await send(port, { headers: { Host: 'evil.example' } })).status).toBe(403);
  });
});
