import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backlink, GraphData, MaintenanceFinding } from '@repo/shared';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

interface FileData {
  path: string;
  content: string;
  encoding: string;
  lastModified: string;
  etag: string;
  format: string;
  mimeType: string;
  id?: string;
}

// A self-contained report whose text *looks* like markdown metadata — a
// frontmatter block, `[[wikilinks]]`, `#tags`, a skill `type:` — and shares
// words with the markdown notes, so any leak into a markdown-only pipeline
// (tag search, backlinks, graph, maintenance, skills, `?id=`) would surface it.
// BOM, CRLF line endings, and non-ASCII text prove the read is verbatim.
const REPORT_HTML =
  '﻿---\r\nid: html-note-id\r\ntype: skill\r\nname: Zebrafish skill\r\n---\r\n' +
  '<!DOCTYPE html>\r\n<html><head><meta charset="utf-8"><title>Zebrafish report</title>' +
  '<style>body { background: #102030; color: #f0e0d0; }</style></head>\r\n' +
  '<body><h1>Zebrafish quarterly — résumé 🐟</h1>\r\n' +
  '<p>See [[Target]] and [[missing-from-html]] #htmltag #shared</p>\r\n' +
  '<p>zebrafish zebrafish zebrafish aquaculture metrics</p>\r\n' +
  '<script>alert("never executed by the API")</script>\r\n</body></html>\r\n';

describe('HTML documents', () => {
  let contentRoot = '';
  let outsideRoot = '';
  let baseUrl = '';
  let server: http.Server | undefined;

  async function api<T>(
    method: string,
    pathname: string,
    body?: unknown,
    actor = 'human',
  ): Promise<{ status: number; body: ApiResponse<T> }> {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Actor': actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as ApiResponse<T> };
  }

  async function seed(relativePath: string, content: string): Promise<void> {
    const absolutePath = path.join(contentRoot, relativePath);
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, content, 'utf8');
  }

  /** Snapshot a file's bytes + mtime so a test can prove it was left untouched. */
  async function fingerprint(relativePath: string): Promise<{ bytes: string; mtimeMs: number }> {
    const absolutePath = path.join(contentRoot, relativePath);
    const [bytes, info] = await Promise.all([readFile(absolutePath, 'utf8'), stat(absolutePath)]);
    return { bytes, mtimeMs: info.mtimeMs };
  }

  beforeEach(async () => {
    contentRoot = await mkdtemp(path.join(os.tmpdir(), 'html-docs-root-'));
    outsideRoot = await mkdtemp(path.join(os.tmpdir(), 'html-docs-outside-'));
    process.env.CONTENT_ROOT = contentRoot;
    vi.resetModules();

    await seed('report.html', REPORT_HTML);
    await seed('target.md', '---\nid: target-id\n---\n# Target\n\nZebrafish basics.\n');
    await seed('linker.md', '# Linker\n\nLinks to [[Target]] #shared about zebrafish.\n');

    const { createServer } = await import('../server.js');
    server = createServer();
    await new Promise<void>((resolve) => server!.listen(0, () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Unable to determine server address');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (!server) {
        resolve();
        return;
      }
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server = undefined;
    await rm(contentRoot, { recursive: true, force: true });
    await rm(outsideRoot, { recursive: true, force: true });
  });

  it('lists html documents in the tree with format "html"', async () => {
    await seed('reports/legacy.htm', '<p>legacy</p>');

    const { status, body } = await api<Array<Record<string, unknown>>>('GET', '/api/tree');

    expect(status).toBe(200);
    expect(body.data).toContainEqual({
      name: 'report.html',
      path: 'report.html',
      isDirectory: false,
      format: 'html',
    });
    expect(body.data).toContainEqual({
      name: 'target.md',
      path: 'target.md',
      isDirectory: false,
      format: 'markdown',
    });
    const reports = body.data?.find((node) => node.path === 'reports') as
      { format?: string; children: Array<{ path: string; format: string }> } | undefined;
    expect(reports?.format).toBeUndefined();
    expect(reports?.children).toEqual([
      expect.objectContaining({ path: 'reports/legacy.htm', format: 'html' }),
    ]);
  });

  it('reads html source verbatim with an explicit format and mime type, and no id', async () => {
    const { status, body } = await api<FileData>('GET', '/api/file?path=report.html');

    expect(status).toBe(200);
    const data = body.data!;
    expect(data.content).toBe(REPORT_HTML);
    expect(Buffer.from(data.content, 'utf8').equals(Buffer.from(REPORT_HTML, 'utf8'))).toBe(true);
    expect(data).toMatchObject({
      path: 'report.html',
      encoding: 'utf-8',
      format: 'html',
      mimeType: 'text/html',
    });
    expect(data.etag).toMatch(/^[0-9a-f]{40}$/);
    const { mtime } = await stat(path.join(contentRoot, 'report.html'));
    expect(data.lastModified).toBe(mtime.toISOString());
    // The frontmatter-looking `id:` inside HTML is never treated as a note id.
    expect(data).not.toHaveProperty('id');
  });

  it('reads .htm and upper-case extensions as html too', async () => {
    await seed('Legacy.HTM', '<p>legacy</p>');

    const { status, body } = await api<FileData>('GET', '/api/file?path=Legacy.HTM');

    expect(status).toBe(200);
    expect(body.data).toMatchObject({ content: '<p>legacy</p>', format: 'html' });
  });

  it('keeps the markdown read shape, adding only format + mimeType', async () => {
    const { status, body } = await api<FileData>('GET', '/api/file?path=target.md');

    expect(status).toBe(200);
    expect(body.data).toEqual({
      path: 'target.md',
      content: '---\nid: target-id\n---\n# Target\n\nZebrafish basics.\n',
      encoding: 'utf-8',
      lastModified: expect.any(String),
      etag: expect.stringMatching(/^[0-9a-f]{40}$/),
      format: 'markdown',
      mimeType: 'text/markdown',
      id: 'target-id',
    });
  });

  it('rejects traversal, absolute, hidden, outside-root, and non-document reads with 400', async () => {
    await seed('.fsbrain/internal.html', '<p>internal</p>');
    await seed('docs/.hidden/x.html', '<p>hidden dir</p>');
    await seed('.x.html', '<p>dotfile</p>');
    await seed('notes.txt', 'plain text');
    await writeFile(path.join(outsideRoot, 'secret.html'), '<p>outside</p>', 'utf8');
    const outsideRelative = path.relative(contentRoot, path.join(outsideRoot, 'secret.html'));

    for (const requested of [
      '../x.html',
      'a/../../x.html',
      '..\\x.html',
      '/etc/x.html',
      path.join(outsideRoot, 'secret.html'),
      outsideRelative,
      '.fsbrain/internal.html',
      'docs/.hidden/x.html',
      '.x.html',
      'a\u0000.html',
      'notes.txt',
    ]) {
      const { status, body } = await api<FileData>(
        'GET',
        `/api/file?path=${encodeURIComponent(requested)}`,
      );
      expect({ requested, status }).toEqual({ requested, status: 400 });
      expect(body.error?.code).toBe('invalid_path');
    }
  });

  it('returns 404 for a missing html document', async () => {
    const { status, body } = await api<FileData>('GET', '/api/file?path=missing.html');

    expect(status).toBe(404);
    expect(body.error?.code).toBe('not_found');
  });

  it('keeps block reads markdown-only', async () => {
    const block = await api('GET', '/api/block?path=report.html&block=intro');
    expect(block.status).toBe(400);
    expect(block.body.error?.code).toBe('invalid_path');

    const anchors = await api('GET', '/api/block-anchors?path=report.html');
    expect(anchors.status).toBe(400);
    expect(anchors.body.error?.code).toBe('invalid_path');
  });

  it('writes nested HTML verbatim and rejects duplicates and stale mutations', async () => {
    const file = 'reports/2026/Q3.HTM';
    const target = 'archive/2026/q3.html';
    const created = await api<FileData>('POST', '/api/file', { path: file, content: REPORT_HTML });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      path: file,
      format: 'html',
      mimeType: 'text/html',
      content: REPORT_HTML,
    });
    expect(created.body.data).not.toHaveProperty('id');
    expect((await fingerprint(file)).bytes).toBe(REPORT_HTML);
    expect((await api('POST', '/api/file', { path: file, content: 'duplicate' })).status).toBe(409);

    const etag = created.body.data!.etag;
    const updated = await api<FileData>('PUT', '/api/file', {
      path: file,
      etag,
      content: '<p>new</p>',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      content: '<p>new</p>',
      format: 'html',
      mimeType: 'text/html',
    });
    expect(updated.body.data!.etag).not.toBe(etag);
    const before = await fingerprint(file);
    const move = { fromPath: file, toPath: target };
    for (const result of [
      await api('PUT', '/api/file', { path: file, etag, content: 'stale' }),
      await api('PUT', '/api/file', { path: file, lastModified: 'old', content: 'stale' }),
      await api('PATCH', '/api/path', { ...move, etag }),
      await api('DELETE', '/api/path?path=' + file + '&etag=' + etag),
    ]) {
      expect(result.status).toBe(409);
      expect(result.body.error?.code).toBe('stale_write');
    }
    expect((await api('PATCH', '/api/path', { ...move, toPath: 'report.html' })).status).toBe(409);
    expect(await fingerprint(file)).toEqual(before);
    const latest = updated.body.data!.etag;
    expect((await api('PATCH', '/api/path', { ...move, etag: latest })).status).toBe(200);
    expect((await fingerprint(target)).bytes).toBe('<p>new</p>');
    await expect(fingerprint(file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await api('DELETE', '/api/path?path=' + target + '&etag=' + latest)).status).toBe(200);
    await expect(fingerprint(target)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await api<unknown[]>('GET', '/api/audit')).body.data).toHaveLength(4);
  });

  it('rejects markdown patches, invalid paths and cross-format renames without changing files', async () => {
    const before = await fingerprint('report.html');

    const cachedPatch = {
      op: { type: 'append', text: 'preview' },
      dryRun: true,
      idempotencyKey: 'preview',
    };
    expect((await api('PATCH', '/api/file', { ...cachedPatch, path: 'target.md' })).status).toBe(
      200,
    );
    const attempts: Array<[string, string, unknown]> = [
      ['PATCH', '/api/file', { ...cachedPatch, path: 'report.html' }],
      ['PUT', '/api/file', { path: 'docs/../report.html', content: '<p>overwritten</p>' }],
      ['PATCH', '/api/file', { path: 'report.html', op: { type: 'append', text: 'x' } }],
      ['PATCH', '/api/file', { path: 'report.html', op: { type: 'ensure_id' } }],
      ['POST', '/api/file', { path: '.fsbrain/created.html', content: '<p>new</p>' }],
      ['POST', '/api/file', { path: '../created.html', content: '<p>new</p>' }],
      ['POST', '/api/proposals', { action: 'delete', path: 'docs/.hidden/a.htm' }],
      ['PATCH', '/api/path', { fromPath: 'report.html', toPath: 'docs/.hidden/moved.html' }],
      ['PATCH', '/api/path', { fromPath: 'report.html', toPath: 'report.md' }],
      ['PATCH', '/api/path', { fromPath: 'linker.md', toPath: 'linker.html' }],
      ['DELETE', '/api/path?path=../report.html', undefined],
    ];
    for (const [method, pathname, body] of attempts) {
      const result = await api(method, pathname, body);
      expect({ method, pathname, status: result.status }).toEqual({
        method,
        pathname,
        status: 400,
      });
      expect(result.body.error?.code).toBe('invalid_path');
    }

    expect(await fingerprint('report.html')).toEqual(before);
    for (const neverCreated of ['created.html', 'moved.html', 'report.md', 'linker.html']) {
      await expect(stat(path.join(contentRoot, neverCreated))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    }
    await expect(readFile(path.join(contentRoot, 'linker.md'), 'utf8')).resolves.toContain(
      'Links to [[Target]]',
    );

    // Nothing was recorded as a change.
    const audit = await api<unknown[]>('GET', '/api/audit');
    expect(audit.body.data).toEqual([]);
  });

  it('checks the 5 MiB limit on UTF-8 source at write, proposal filing and approval', async () => {
    const limit = 5 * 1024 * 1024;
    const content = 'é'.repeat(limit / 2 - 1) + '"\n';
    const accepted = await api<FileData>('POST', '/api/file', { path: 'exact.htm', content });
    expect(accepted.status).toBe(201);
    expect(accepted.body.data!.content).toBe(content);
    const oversized = content + 'x';
    const before = await fingerprint('report.html');
    for (const [action, file] of [
      ['create', 'new.htm'],
      ['update', 'report.html'],
    ]) {
      const body = { path: file, content: oversized };
      expect((await api(action === 'create' ? 'POST' : 'PUT', '/api/file', body)).status).toBe(413);
      expect((await api('POST', '/api/proposals', { ...body, action })).status).toBe(413);
    }
    expect((await api('GET', '/api/proposals')).body.data).toEqual([]);

    // A pending proposal written before the limit was introduced must be rechecked.
    await seed(
      '.fsbrain/proposals/old.json',
      JSON.stringify({
        id: 'old',
        actor: 'agent:test',
        status: 'pending',
        action: 'update',
        path: 'report.html',
        content: oversized,
      }),
    );
    expect(
      (await api('POST', '/api/proposals/resolve', { id: 'old', decision: 'approve' })).status,
    ).toBe(413);
    expect(await fingerprint('report.html')).toEqual(before);
    await expect(fingerprint('new.htm')).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await api<unknown[]>('GET', '/api/audit')).body.data).toHaveLength(1);
  });

  it('approves HTML create, update and delete as the proposer and rejects without writing', async () => {
    const file = 'nested/reports/agent.htm';
    const actor = 'agent:reports';
    async function propose(action: string, content?: string, baseEtag?: string) {
      const result = await api<{ id: string }>(
        'POST',
        '/api/proposals',
        { action, path: file, content, baseEtag },
        actor,
      );
      expect(result.status).toBe(201);
      return result.body.data!.id;
    }
    const resolve = (id: string, decision = 'approve', who = 'human') =>
      api('POST', '/api/proposals/resolve', { id, decision }, who);

    const create = await propose('create', REPORT_HTML);
    expect((await resolve(create, 'approve', actor)).status).toBe(403);
    await expect(fingerprint(file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await resolve(create)).body.data).toMatchObject({
      status: 'approved',
      resolvedBy: 'human',
    });
    const first = (await api<FileData>('GET', '/api/file?path=' + file)).body.data!;
    expect(first.content).toBe(REPORT_HTML);
    expect(first.format).toBe('html');
    const before = await fingerprint(file);
    const rejected = await resolve(await propose('update', 'discard', first.etag), 'reject');
    expect(rejected.body.data).toMatchObject({ status: 'rejected' });
    expect(await fingerprint(file)).toEqual(before);

    const staleUpdate = await propose('update', 'stale', first.etag);
    const staleDelete = await propose('delete', undefined, first.etag);
    expect((await resolve(await propose('update', '<p>new</p>', first.etag))).status).toBe(200);
    const updated = (await api<FileData>('GET', '/api/file?path=' + file)).body.data!;
    expect(updated.content).toBe('<p>new</p>');
    for (const id of [staleUpdate, staleDelete]) {
      const stale = await resolve(id);
      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe('stale_write');
    }
    expect((await fingerprint(file)).bytes).toBe(updated.content);
    expect((await resolve(await propose('delete', undefined, updated.etag))).status).toBe(200);
    await expect(fingerprint(file)).rejects.toMatchObject({ code: 'ENOENT' });
    const audit = await api<unknown[]>('GET', '/api/audit');
    expect(audit.body.data).toHaveLength(3);
    for (const action of ['create', 'update', 'delete']) {
      expect(audit.body.data).toContainEqual(
        expect.objectContaining({ action, actor, path: file }),
      );
    }
  });

  it('does not report a document format for folders with HTML extensions', async () => {
    await seed('site.html/index.htm', '<h1>site</h1>');
    const moved = await api('PATCH', '/api/path?includeFormat=1', {
      fromPath: 'site.html',
      toPath: 'archive.htm',
    });
    expect(moved.status).toBe(200);
    expect(moved.body.data).toEqual({ fromPath: 'site.html', toPath: 'archive.htm' });
    const removed = await api(
      'DELETE',
      '/api/path?path=archive.htm&recursive=true&includeFormat=1',
    );
    expect(removed.status).toBe(200);
    expect(removed.body.data).toEqual({ path: 'archive.htm', deleted: true });
  });

  it('keeps folder operations format-agnostic for folders that contain html', async () => {
    await seed('site/index.html', '<h1>site</h1>');
    await seed('site/notes.md', '# notes');

    const moved = await api('PATCH', '/api/path', { fromPath: 'site', toPath: 'archive/site' });
    expect(moved.status).toBe(200);
    await expect(readFile(path.join(contentRoot, 'archive/site/index.html'), 'utf8')).resolves.toBe(
      '<h1>site</h1>',
    );

    const deleted = await api('DELETE', '/api/path?path=archive&recursive=true');
    expect(deleted.status).toBe(200);
    await expect(stat(path.join(contentRoot, 'archive'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('retrieves HTML beside Markdown with formats across all five endpoints', async () => {
    for (const endpoint of [
      '/api/search?q=zebrafish',
      '/api/semantic-search?q=zebrafish%20aquaculture%20metrics',
      '/api/hybrid-search?q=zebrafish',
      '/api/context?q=zebrafish',
      '/api/think?q=zebrafish%20quarterly%20report',
    ]) {
      type Hit = { path: string; format: string };
      const { status, body } = await api<
        Hit[] | { items: Hit[] } | { passages: Hit[]; citations: Hit[] }
      >('GET', endpoint);
      expect(status, endpoint).toBe(200);
      const data = body.data!;
      const hits = Array.isArray(data) ? data : 'items' in data ? data.items : data.passages;
      expect(hits, endpoint).toContainEqual(
        expect.objectContaining({ path: 'report.html', format: 'html' }),
      );
      expect(hits, endpoint).toContainEqual(
        expect.objectContaining({ path: 'target.md', format: 'markdown' }),
      );
      if ('citations' in data) {
        expect(data.citations).toContainEqual(
          expect.objectContaining({ path: 'report.html', format: 'html' }),
        );
      }
      expect(JSON.stringify(data)).not.toContain('never executed');
    }
    const tagged = await api<unknown[]>('GET', '/api/search?q=zebrafish&tag=shared');
    expect(tagged.body.data).toEqual([
      expect.objectContaining({ path: 'linker.md', format: 'markdown' }),
    ]);
  });

  it('keeps extracted sections in context and cites HTML by path without block anchors', async () => {
    await seed(
      'reports/shelf.HTM',
      '<title>Coastal atlas</title><h2>Sea <em>grass</em></h2>' +
        '<p class="hiddenneedle">Eelgrass habitat #habitat ^pretend</p>' +
        '<style>hiddenneedle</style><script>hiddenneedle</script><p>data:,hiddenneedle</p>',
    );
    const match = { path: 'reports/shelf.HTM', format: 'html', heading: 'Sea grass' };
    const context = await api<{ items: unknown[] }>('GET', '/api/context?q=eelgrass');
    expect(context.body.data?.items).toEqual([
      expect.objectContaining({
        ...match,
        text: 'Eelgrass habitat #habitat ^pretend',
        kind: 'match',
      }),
    ]);
    const kit = await api<{ citations: unknown[] }>('GET', '/api/think?q=eelgrass');
    expect(kit.body.data?.citations[0]).toMatchObject(match);
    expect(kit.body.data?.citations[0]).not.toHaveProperty('block');
    const focused = await api<{ items: unknown[] }>(
      'GET',
      '/api/context?q=absentword&path=reports/shelf.HTM',
    );
    expect(focused.body.data?.items).toContainEqual(
      expect.objectContaining({ ...match, kind: 'neighbor' }),
    );
    const byName = await api<{ citations: unknown[] }>('GET', '/api/think?q=shelf');
    expect(byName.body.data?.citations).toEqual([
      expect.objectContaining({ path: match.path, format: 'html', excerpt: 'Coastal atlas' }),
    ]);
    const semanticOnly = await api<unknown[]>('GET', '/api/hybrid-search?q=habitat%20eelgrass');
    expect(semanticOnly.body.data).toEqual([
      expect.objectContaining({ ...match, sources: ['semantic'], tags: [] }),
    ]);
    for (const endpoint of ['search', 'semantic-search', 'hybrid-search']) {
      const hidden = await api<unknown[]>('GET', '/api/' + endpoint + '?q=hiddenneedle');
      expect(hidden.body.data).toEqual([]);
    }
  });

  it('invalidates warm text and semantic results on an external HTML change', async () => {
    const initial = await api<unknown[]>('GET', '/api/search?q=aquaculture');
    expect(initial.body.data).toEqual([
      expect.objectContaining({ path: 'report.html', format: 'html', tags: [] }),
    ]);
    await seed('report.html', '<h2>New survey</h2><p>Seahorse count</p>');
    await vi.waitFor(
      async () => {
        const updated = await api<unknown[]>('GET', '/api/semantic-search?q=seahorse');
        expect(updated.body.data).toEqual([
          expect.objectContaining({ path: 'report.html', format: 'html', heading: 'New survey' }),
        ]);
      },
      { timeout: 3000 },
    );
    for (const endpoint of ['search', 'semantic-search']) {
      const stale = await api<unknown[]>('GET', '/api/' + endpoint + '?q=aquaculture');
      expect(stale.body.data).toEqual([]);
    }
  });

  it('resolves HTML backlinks and graph leaves again after a rename without rewriting notes', async () => {
    const fromPath = 'reports/q3.html';
    const toPath = 'reports/final.htm';
    const source = '[[reports/q3.html|Results]] [[q3]]';
    await seed(fromPath, REPORT_HTML);
    await seed('q3.md', '# Q3');
    await seed('summary.md', source);
    await seed('review.md', '[[reports/final.htm|rel:cites]]');

    const backlinks = async (target: string) => {
      const result = await api<Backlink[]>(
        'GET',
        '/api/backlinks?path=' + encodeURIComponent(target),
      );
      expect(result.status).toBe(200);
      return result.body.data;
    };
    expect(await backlinks(fromPath)).toEqual([{ name: 'summary.md', path: 'summary.md' }]);
    expect(await backlinks('q3.md')).toEqual([{ name: 'summary.md', path: 'summary.md' }]);
    expect(await backlinks(toPath)).toEqual([]);

    const before = (await api<GraphData>('GET', '/api/graph')).body.data!;
    expect(before.nodes).toContainEqual({
      id: fromPath,
      label: 'q3.html',
      format: 'html',
      tags: [],
    });
    expect(before.nodes).toContainEqual({
      id: toPath,
      label: 'final.htm',
      unresolved: true,
      tags: [],
    });
    expect(before.edges).toContainEqual({ source: 'summary.md', target: fromPath });
    expect(before.edges).toContainEqual({ source: 'summary.md', target: 'q3.md' });
    expect(before.edges.some((edge) => edge.source === fromPath)).toBe(false);

    expect((await api('PATCH', '/api/path', { fromPath, toPath })).status).toBe(200);
    expect((await fingerprint('summary.md')).bytes).toBe(source);
    expect(await backlinks(fromPath)).toEqual([]);
    expect(await backlinks(toPath)).toEqual([
      { name: 'review.md', path: 'review.md', type: 'cites' },
    ]);
    const after = (await api<GraphData>('GET', '/api/graph')).body.data!;
    expect(after.nodes).toContainEqual({
      id: fromPath,
      label: 'q3.html',
      unresolved: true,
      tags: [],
    });
    expect(after.nodes).toContainEqual({
      id: toPath,
      label: 'final.htm',
      format: 'html',
      tags: [],
    });
    expect(after.edges).toContainEqual({ source: 'review.md', target: toPath, type: 'cites' });
    expect(after.edges.some((edge) => edge.source === toPath)).toBe(false);
  });

  it('checks HTML destinations in maintenance preview and scan without scanning HTML', async () => {
    await seed('summary.md', '[[report.html]]');
    await seed('unused.htm', REPORT_HTML);
    const preview = await api<{ findings: MaintenanceFinding[] }>('GET', '/api/maintenance');
    expect(preview.body.data?.findings).toEqual([]);

    const runScan = () =>
      api<{ findings: MaintenanceFinding[]; proposalsFiled: unknown[] }>(
        'POST',
        '/api/maintenance/scan',
      );
    expect((await runScan()).body.data).toMatchObject({ findings: [], proposalsFiled: [] });

    const move = await api('PATCH', '/api/path', { fromPath: 'report.html', toPath: 'new.htm' });
    expect(move.status).toBe(200);
    const scan = await runScan();
    expect(scan.body.data?.findings).toEqual([
      {
        kind: 'broken_link',
        paths: ['summary.md'],
        detail: expect.stringContaining('report.html'),
      },
      { kind: 'orphan', paths: ['summary.md'], detail: expect.any(String) },
    ]);
    expect(scan.body.data?.proposalsFiled).toEqual([]);
  });

  it('never feeds html into markdown-only pipelines', async () => {
    // HTML cannot be a backlink source or supply a Markdown note ID.
    const backlinks = await api<Array<{ path: string }>>('GET', '/api/backlinks?path=target.md');
    expect(backlinks.status).toBe(200);
    expect(backlinks.body.data?.map((link) => link.path)).toEqual(['linker.md']);

    const byId = await api<FileData>('GET', '/api/file?id=target-id');
    expect(byId.status).toBe(200);
    expect(byId.body.data).toMatchObject({ path: 'target.md', format: 'markdown' });

    const htmlId = await api('GET', '/api/file?id=html-note-id');
    expect(htmlId.status).toBe(400);

    const reads: Array<[string, (data: unknown) => void]> = [
      [
        '/api/context?q=absentword&path=target.md',
        (data) =>
          expect(
            (data as { items: Array<{ path: string }> }).items.map((item) => item.path),
          ).toEqual(['target.md', 'linker.md']),
      ],
      ['/api/search?tag=htmltag', (data) => expect(data).toEqual([])],
      [
        '/api/search?tag=shared',
        (data) =>
          expect((data as Array<{ path: string }>).map((m) => m.path)).toEqual(['linker.md']),
      ],
      ['/api/search?q=zebrafish&tag=htmltag', (data) => expect(data).toEqual([])],
      [
        '/api/graph',
        (data) =>
          expect((data as { nodes: Array<{ id: string }> }).nodes.map((n) => n.id).sort()).toEqual([
            'linker.md',
            'target.md',
          ]),
      ],
      ['/api/maintenance', () => undefined],
      ['/api/skills', (data) => expect(data).toEqual([])],
      ['/api/skills/curator', () => undefined],
      ['/api/feedback', () => undefined],
    ];
    for (const [pathname, check] of reads) {
      const { status, body } = await api('GET', pathname);
      expect({ pathname, status }).toEqual({ pathname, status: 200 });
      const serialized = JSON.stringify(body.data);
      expect(serialized, pathname).not.toContain('report.html');
      expect(serialized, pathname).not.toContain('missing-from-html');
      expect(serialized, pathname).not.toContain('htmltag');
      check(body.data);
    }
  });
});
