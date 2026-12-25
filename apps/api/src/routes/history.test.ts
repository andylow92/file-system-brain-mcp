import type { Server } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ApiResponse,
  AuditEntry,
  EditProposal,
  HistoryItem,
  HistoryVersion,
  SearchMatch,
  VaultEvent,
} from '@repo/shared';

import type { PatchFileResponse } from './files.js';

// A BOM, CRLF and no final newline: a restore must not tidy any of it.
const ORIGINAL = '\ufeff---\r\ntitle: Plan\r\n---\r\n# Plan\r\n\r\nMeet the walrus 🦭';
const ENTRY_COUNT = 100;

describe('undo', () => {
  let contentRoot = '';
  let baseUrl = '';
  let server: Server;

  async function call<T>(method: string, pathname: string, body?: unknown, actor = 'human') {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Actor': actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = (await response.json()) as ApiResponse<T>;
    return {
      status: response.status,
      data: payload.success ? payload.data : (undefined as unknown as T),
      error: payload.success ? undefined : payload.error,
    };
  }

  type FileData = PatchFileResponse;
  const seed = async (name: string, content: string | Uint8Array) => {
    await mkdir(path.dirname(path.join(contentRoot, name)), { recursive: true });
    await writeFile(path.join(contentRoot, name), content);
  };
  const onDisk = (name: string) => readFile(path.join(contentRoot, name), 'utf8');
  const query = (params: Record<string, string>) => new URLSearchParams(params).toString();
  const versions = async (name: string) =>
    (await call<HistoryVersion[]>('GET', `/api/history?${query({ path: name })}`)).data;
  const readVersion = (id: string) => call<HistoryItem>('GET', `/api/history?${query({ id })}`);
  const restore = (id: string, etag?: string) =>
    call<FileData>('POST', '/api/history/restore', { id, etag });
  const lastChange = async () =>
    (await call<AuditEntry[]>('GET', `/api/audit?limit=${ENTRY_COUNT}`)).data[0];
  const found = async (q: string) =>
    (await call<SearchMatch[]>('GET', `/api/search?${query({ q })}`)).data.map((hit) => hit.path);
  const remove = (name: string, extra: Record<string, string> = {}) =>
    call('DELETE', `/api/path?${query({ path: name, recursive: 'true', ...extra })}`);

  async function approve(proposal: Record<string, unknown>) {
    const filed = await call<EditProposal>('POST', '/api/proposals', proposal, 'agent:mcp');
    const resolved = await call('POST', '/api/proposals/resolve', {
      id: filed.data.id,
      decision: 'approve',
    });
    expect(resolved.status).toBe(200);
  }

  beforeEach(async () => {
    contentRoot = await mkdtemp(path.join(os.tmpdir(), 'history-routes-'));
    vi.stubEnv('CONTENT_ROOT', contentRoot);
    vi.resetModules();
    const { createServer } = await import('../server.js');
    server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing API port');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(contentRoot, { recursive: true, force: true });
  });

  it.each([
    ['PUT', () => call('PUT', '/api/file', { path: 'plan.md', content: 'replaced' })],
    [
      'PATCH',
      () =>
        call('PATCH', '/api/file', { path: 'plan.md', op: { type: 'append', text: 'replaced' } }),
    ],
    [
      'an approved update',
      () => approve({ action: 'update', path: 'plan.md', content: 'replaced' }),
    ],
  ])('restores the exact original after %s', async (_name, change) => {
    await seed('plan.md', ORIGINAL);
    await change();
    expect(await onDisk('plan.md')).toContain('replaced');

    const { action, versionId } = await lastChange();
    expect(action).toBe('update');
    expect((await versions('plan.md')).map((version) => version.id)).toEqual([versionId]);
    expect((await readVersion(versionId!)).data).toMatchObject({
      path: 'plan.md',
      format: 'markdown',
      content: ORIGINAL,
    });

    const restored = await restore(versionId!);
    expect(restored.status).toBe(200);
    expect(restored.data).toMatchObject({ path: 'plan.md', content: ORIGINAL, format: 'markdown' });
    expect(await onDisk('plan.md')).toBe(ORIGINAL);
    expect(await found('walrus')).toEqual(['plan.md']);
    expect(await found('replaced')).toEqual([]);
  });

  it.each([
    ['a delete', () => remove('notes/plan.md')],
    ['an approved delete', () => approve({ action: 'delete', path: 'notes/plan.md' })],
  ])('restores a document and its versions after %s', async (_name, change) => {
    await seed('notes/plan.md', 'v1');
    await call('PUT', '/api/file', { path: 'notes/plan.md', content: ORIGINAL });
    const [older] = await versions('notes/plan.md');
    await change();
    expect(await found('walrus')).toEqual([]);

    const { versionId } = await lastChange();
    expect(await versions('notes/plan.md')).toEqual([
      expect.objectContaining({ id: versionId, deleted: true }),
    ]);
    expect((await readVersion(versionId!)).data).toMatchObject({
      deleted: true,
      content: ORIGINAL,
    });
    // An older version of a deleted note can be read, but the note comes first.
    expect((await readVersion(older.id)).data.content).toBe('v1');
    expect(await restore(older.id)).toMatchObject({ status: 409, error: { code: 'conflict' } });

    expect((await restore(versionId!)).data).toMatchObject({ content: ORIGINAL });
    expect(await onDisk('notes/plan.md')).toBe(ORIGINAL);
    expect(await found('walrus')).toEqual(['notes/plan.md']);
    expect(await versions('notes/plan.md')).toEqual([older]);
    expect((await readVersion(versionId!)).status).toBe(404);
  });

  it('restores a deleted folder whole, images included', async () => {
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]);
    await seed('trip/notes/plan.md', ORIGINAL);
    await seed('trip/report.html', '<h1>Report</h1>');
    await seed('trip/img/map.png', image);
    await call('PUT', '/api/file', { path: 'trip/report.html', content: '<h1>Walrus</h1>' });
    const [older] = await versions('trip/report.html');
    expect(await found('walrus')).toHaveLength(2);

    await remove('trip');
    const { versionId, path: deletedPath } = await lastChange();
    expect(deletedPath).toBe('trip');
    expect(await readdir(contentRoot)).toEqual(['.fsbrain']);
    const { data } = await readVersion(versionId!);
    expect(data).toMatchObject({ path: 'trip', deleted: true });
    expect(data.files).toEqual(['trip/img/map.png', 'trip/notes/plan.md', 'trip/report.html']);
    expect(data.content).toBeUndefined();

    // A different note lived at the same path meanwhile, and the index saw it.
    await call('POST', '/api/file', { path: 'trip/notes/plan.md', content: 'pelican' });
    expect(await found('pelican')).toEqual(['trip/notes/plan.md']);
    await remove('trip');

    expect((await restore(versionId!)).data).toEqual({ path: 'trip' });
    expect(await readFile(path.join(contentRoot, 'trip/img/map.png'))).toEqual(image);
    expect(await onDisk('trip/notes/plan.md')).toBe(ORIGINAL);
    expect((await found('walrus')).sort()).toEqual(['trip/notes/plan.md', 'trip/report.html']);
    expect(await found('pelican')).toEqual([]);
    expect(await versions('trip/report.html')).toEqual([older]);
  });

  it('audits a restore, publishes an event, and can undo it', async () => {
    await seed('plan.md', 'v1');
    await call('PUT', '/api/file', { path: 'plan.md', content: 'v2' });
    const first = (await lastChange()).versionId!;

    const controller = new AbortController();
    const stream = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
    const reader = stream.body!.getReader();
    const restored = await call<FileData>(
      'POST',
      '/api/history/restore',
      { id: first },
      'agent:undo',
    );
    let text = '';
    while (!text.includes('data:')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    controller.abort();
    const event = JSON.parse(/^data: (.*)$/m.exec(text)![1]) as VaultEvent;
    expect(event).toMatchObject({ type: 'updated', path: 'plan.md', actor: 'agent:undo' });

    const entry = await lastChange();
    expect(entry).toMatchObject({
      action: 'restore',
      actor: 'agent:undo',
      path: 'plan.md',
      etag: restored.data.etag,
    });
    expect((await restore(entry.versionId!)).data.content).toBe('v2');
    expect((await versions('plan.md')).map((version) => version.id)).toContain(first);
  });

  it('saves no version for a dry run, a replayed key, or an unchanged write', async () => {
    await seed('plan.md', 'text\n');
    const op = { type: 'append', text: 'more' };
    await call('PATCH', '/api/file', { path: 'plan.md', op, dryRun: true });
    await call('PUT', '/api/file', { path: 'plan.md', content: 'text\n' });
    expect((await lastChange()).versionId).toBeUndefined();
    expect(await versions('plan.md')).toEqual([]);

    await call('PATCH', '/api/file', { path: 'plan.md', op, idempotencyKey: 'once' });
    await call('PATCH', '/api/file', { path: 'plan.md', op, idempotencyKey: 'once' });
    expect(await versions('plan.md')).toHaveLength(1);

    await call('PATCH', '/api/file', { path: 'plan.md', op: { type: 'ensure_id', id: 'x' } });
    await call('PATCH', '/api/file', { path: 'plan.md', op: { type: 'ensure_id' } });
    expect(await versions('plan.md')).toHaveLength(2);
  });

  it('refuses a write whose old text cannot be saved', async () => {
    await seed('plan.md', ORIGINAL);
    await seed('.fsbrain/history', 'a file where the folder belongs');
    const put = await call('PUT', '/api/file', { path: 'plan.md', content: 'lost?' });
    expect(put).toMatchObject({ status: 500, error: { code: 'io_error' } });
    expect(put.error?.message).toMatch(/Nothing was changed/);
    const patch = { path: 'plan.md', op: { type: 'append', text: 'lost?' } };
    expect((await call('PATCH', '/api/file', patch)).status).toBe(500);
    expect((await remove('plan.md')).error?.message).toMatch(/Nothing was deleted/);
    expect(await onDisk('plan.md')).toBe(ORIGINAL);
    expect((await call<AuditEntry[]>('GET', '/api/audit')).data).toEqual([]);
  });

  it('answers 409 on a stale etag and when the place is taken', async () => {
    await seed('plan.md', 'v1');
    const before = (await call<FileData>('GET', '/api/file?path=plan.md')).data.etag;
    const { etag } = (await call<FileData>('PUT', '/api/file', { path: 'plan.md', content: 'v2' }))
      .data;
    const update = (await lastChange()).versionId!;
    expect(await restore(update, before)).toMatchObject({
      status: 409,
      error: { code: 'stale_write' },
    });
    expect(await onDisk('plan.md')).toBe('v2');
    expect((await restore(update, etag)).status).toBe(200);

    await remove('plan.md');
    const deleted = (await lastChange()).versionId!;
    await call('POST', '/api/file', { path: 'plan.md', content: 'newcomer' });
    expect(await restore(deleted)).toMatchObject({ status: 409, error: { code: 'conflict' } });
    expect(await onDisk('plan.md')).toBe('newcomer');

    // The same when a file has replaced the folder it was in.
    await seed('box.md/inner.md', 'inside');
    await remove('box.md/inner.md');
    const inner = (await lastChange()).versionId!;
    await remove('box.md');
    await call('POST', '/api/file', { path: 'box.md', content: 'now a note' });
    expect(await restore(inner)).toMatchObject({ status: 409, error: { code: 'conflict' } });
    expect((await readVersion(inner)).data.content).toBe('inside');
  });

  it('keeps versions with a document through renames, and starts a new one with none', async () => {
    await seed('a/plan.md', 'v1');
    await call('PUT', '/api/file', { path: 'a/plan.md', content: 'v2' });
    const { id } = (await versions('a/plan.md'))[0];

    await call('PATCH', '/api/path', { fromPath: 'a/plan.md', toPath: 'a/final.md' });
    expect(await versions('a/plan.md')).toEqual([]);
    expect(await versions('a/final.md')).toMatchObject([{ id, path: 'a/final.md' }]);

    await call('PATCH', '/api/path', { fromPath: 'a', toPath: 'b/c' });
    expect(await versions('b/c/final.md')).toMatchObject([{ id, path: 'b/c/final.md' }]);
    expect((await readVersion(id)).data).toMatchObject({ path: 'b/c/final.md', content: 'v1' });

    for (const name of ['a/plan.md', 'a/final.md']) {
      await call('POST', '/api/file', { path: name, content: 'new' });
      expect(await versions(name)).toEqual([]);
    }
    await remove('b/c/final.md');
    await call('POST', '/api/file', { path: 'b/c/final.md', content: 'new' });
    expect(await versions('b/c/final.md')).toEqual([]);
  });

  it('brings back a document that something outside the API removed', async () => {
    await seed('plan.md', 'v1');
    await call('PUT', '/api/file', { path: 'plan.md', content: 'v2' });
    await rm(path.join(contentRoot, 'plan.md'));
    const [{ id }] = await versions('plan.md');
    expect((await restore(id, 'any')).status).toBe(409);
    expect((await restore(id)).data.content).toBe('v1');
    expect((await versions('plan.md')).map((version) => version.id)).toEqual([id]);
  });

  it('never shows history anywhere else', async () => {
    await seed('trip/plan.md', 'walrus');
    await seed('trip/map.png', 'image');
    await call('PUT', '/api/file', { path: 'trip/plan.md', content: 'pelican' });
    const saved = (await lastChange()).versionId!;
    await remove('trip');
    const deleted = (await lastChange()).versionId!;

    expect((await call('GET', '/api/tree')).data).toEqual([]);
    for (const word of ['walrus', 'pelican']) {
      expect(await found(word)).toEqual([]);
      const semantic = await call('GET', `/api/semantic-search?${query({ q: word })}`);
      expect(semantic.data).toEqual([]);
    }
    expect((await call('GET', '/api/graph')).data).toEqual({ nodes: [], edges: [] });
    const store = '.fsbrain/history';
    for (const hidden of [
      `${store}/deleted/${deleted}/files/trip/plan.md`,
      `${store}/deleted/${deleted}/versions/trip/plan.md/${saved}.md`,
      `trip/../${store}/deleted/${deleted}/files/trip/plan.md`,
    ]) {
      await readFile(path.join(contentRoot, hidden));
      expect((await call('GET', `/api/file?${query({ path: hidden })}`)).status).toBe(400);
      expect((await call('GET', `/api/history?${query({ path: hidden })}`)).status).toBe(400);
    }
    const image = `${store}/deleted/${deleted}/files/trip/map.png`;
    await readFile(path.join(contentRoot, image));
    expect((await call('GET', `/api/asset?${query({ path: image })}`)).status).toBe(400);
  });

  it('validates ids and paths', async () => {
    for (const id of ['', 'nope', '../../auth.json', '20261225T100000000Z-0123456789ab/..']) {
      expect((await readVersion(id)).status).toBe(400);
      if (id) expect((await restore(id)).status).toBe(400);
    }
    const unknown = '20261225T100000000Z-0123456789ab';
    expect((await readVersion(unknown)).status).toBe(404);
    expect((await restore(unknown)).status).toBe(404);
    expect((await call('GET', '/api/history')).status).toBe(422);
    expect((await call('GET', '/api/history?path=image.png')).status).toBe(400);
    expect(await versions('never/existed.md')).toEqual([]);
  });

  it('records a one-line reason for every kind of change', async () => {
    const reason = 'Because the\n  plan changed';
    const line = 'Because the plan changed';
    await call('POST', '/api/file', { path: 'a.md', content: 'v1', reason });
    expect(await lastChange()).toMatchObject({ action: 'create', reason: line });
    await call('PUT', '/api/file', { path: 'a.md', content: 'v2', reason });
    expect(await lastChange()).toMatchObject({ action: 'update', reason: line });
    const op = { type: 'append', text: 'v3' };
    await call('PATCH', '/api/file', { path: 'a.md', op, reason });
    expect(await lastChange()).toMatchObject({ action: 'update', reason: line });
    await call('PATCH', '/api/path', { fromPath: 'a.md', toPath: 'b.md', reason });
    expect(await lastChange()).toMatchObject({ action: 'move', reason: line });
    await remove('b.md', { reason });
    expect(await lastChange()).toMatchObject({ action: 'delete', reason: line });

    await approve({ action: 'create', path: 'c.md', content: 'v1', note: '🦭'.repeat(600) });
    expect(await lastChange()).toMatchObject({ action: 'create', reason: '🦭'.repeat(500) });
    await approve({ action: 'delete', path: 'c.md', note: 'Not needed' });
    expect(await lastChange()).toMatchObject({ action: 'delete', reason: 'Not needed' });
  });

  it('refuses a reason that is too long, before changing anything', async () => {
    await seed('a.md', 'v1');
    const reason = 'x'.repeat(501);
    const op = { type: 'append', text: 'v2' };
    for (const refused of [
      await call('POST', '/api/file', { path: 'b.md', reason }),
      await call('PUT', '/api/file', { path: 'a.md', content: 'v2', reason }),
      await call('PATCH', '/api/file', { path: 'a.md', op, reason }),
      await call('PATCH', '/api/path', { fromPath: 'a.md', toPath: 'b.md', reason }),
      await remove('a.md', { reason }),
    ]) {
      expect(refused).toMatchObject({ status: 422, error: { code: 'validation_error' } });
    }
    expect(await onDisk('a.md')).toBe('v1');
    expect((await readdir(contentRoot)).filter((name) => name.endsWith('.md'))).toEqual(['a.md']);
  });
});
