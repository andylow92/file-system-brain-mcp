import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

describe('GET /api/asset', () => {
  let directory: string;
  let root: string;
  let endpoint: string;
  let server: Server;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'vault-assets-'));
    root = path.join(directory, 'vault');
    await mkdir(path.join(root, 'report'), { recursive: true });
    vi.stubEnv('CONTENT_ROOT', root);
    vi.resetModules();
    const { createServer } = await import('../server.js');
    server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing API port');
    endpoint = `http://127.0.0.1:${address.port}/api/asset`;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });

  const get = (name: string) => fetch(`${endpoint}?path=${encodeURIComponent(name)}`);

  it.each([
    ['PNG', 'image/png'],
    ['jpg', 'image/jpeg'],
    ['jpeg', 'image/jpeg'],
    ['gif', 'image/gif'],
    ['webp', 'image/webp'],
    ['avif', 'image/avif'],
    ['svg', 'image/svg+xml'],
    ['woff', 'font/woff'],
    ['woff2', 'font/woff2'],
    ['ttf', 'font/ttf'],
    ['otf', 'font/otf'],
    ['css', 'text/css'],
  ])('returns raw bytes and fixed headers for %s', async (ext, mime) => {
    const name = `report/file name.${ext}`;
    const bytes = Buffer.from([255, 0, 60, 127]);
    await writeFile(path.join(root, name), bytes);
    const response = await get(name);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(mime);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe('sandbox');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });

  it('rejects invalid paths, directories and unsupported types, and has no write route', async () => {
    await mkdir(path.join(root, 'folder.png'));
    for (const name of [
      '',
      '../outside.png',
      'report/../a.png',
      '/root.png',
      'C:\\x.png',
      'report\\..\\x.css',
      '.fsbrain/x.css',
      'report/.hidden.png',
      'folder.png',
      'page.html',
      'note.md',
      'app.js',
      'image.png.exe',
    ]) {
      expect((await get(name)).status, name).toBe(400);
    }
    expect((await get('missing.png')).status).toBe(404);
    expect((await fetch(endpoint + '?path=x.png', { method: 'PUT' })).status).toBe(404);
  });

  it('rejects file and ancestor symlinks, including aliases into hidden directories', async () => {
    await writeFile(path.join(directory, 'outside.png'), 'secret');
    await mkdir(path.join(root, '.private'));
    await writeFile(path.join(root, '.private', 'secret.css'), 'secret');
    await link(path.join(directory, 'outside.png'), path.join(root, 'hardlink.png'));
    await symlink('../outside.png', path.join(root, 'alias.png'));
    await symlink('..', path.join(root, 'escape'), 'dir');
    await symlink('.private', path.join(root, 'internal'), 'dir');
    for (const name of ['alias.png', 'hardlink.png', 'escape/outside.png', 'internal/secret.css']) {
      const response = await get(name);
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain('secret');
    }
  });

  it('allows exactly 5 MiB and rejects a larger asset without returning its bytes', async () => {
    const size = 5 * 1024 * 1024;
    await writeFile(path.join(root, 'limit.png'), Buffer.alloc(size));
    expect((await (await get('limit.png')).arrayBuffer()).byteLength).toBe(size);
    await writeFile(path.join(root, 'large.png'), Buffer.alloc(size + 1));
    const response = await get('large.png');
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ success: false });
  });
});
