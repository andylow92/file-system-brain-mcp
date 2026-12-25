import { promises as fsPromises } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFileRepository } from '../fileRepository.js';
import { createHistoryStore, type HistoryOptions } from '../historyStore.js';
import { createPathResolver } from '../pathResolver.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('historyStore', () => {
  let contentRoot = '';
  let time = Date.parse('2026-12-25T10:00:00.000Z');

  function open(options: HistoryOptions = {}) {
    const resolver = createPathResolver(contentRoot);
    const history = createHistoryStore(resolver, { now: () => time, ...options });
    return { history, repository: createFileRepository(resolver, history) };
  }

  const texts = async (history: ReturnType<typeof open>['history'], logicalPath: string) =>
    Promise.all(
      (await history.list(logicalPath)).map(async ({ id }) =>
        (await history.read(id)).bytes?.toString(),
      ),
    );

  beforeEach(async () => {
    contentRoot = await mkdtemp(path.join(os.tmpdir(), 'history-store-'));
    time = Date.parse('2026-12-25T10:00:00.000Z');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(contentRoot, { recursive: true, force: true });
  });

  it('keeps the exact bytes in an owner-only file at the mirrored path', async () => {
    const { history, repository } = open();
    // Not valid UTF-8: decoding it would lose the original.
    const original = Buffer.from([0xef, 0xbb, 0xbf, 0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a]);
    await mkdir(path.join(contentRoot, 'notes'));
    await writeFile(path.join(contentRoot, 'notes/a.md'), original);

    const id = await repository.updateDocumentFile('notes/a.md', 'new');

    const file = path.join(contentRoot, '.fsbrain/history/versions/notes/a.md', `${id}.md`);
    expect(await readFile(file)).toEqual(original);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(path.join(contentRoot, '.fsbrain/history'))).mode & 0o777).toBe(0o700);
    expect(await readFile(path.join(contentRoot, '.fsbrain/history/.gitignore'), 'utf8')).toBe(
      '*\n',
    );
    expect((await history.read(id!)).bytes).toEqual(original);
    expect(await history.list('notes/a.md')).toEqual([
      {
        id,
        path: 'notes/a.md',
        ts: '2026-12-25T10:00:00.000Z',
        size: original.length,
        format: 'markdown',
      },
    ]);
  });

  it('refuses the change and leaves the vault alone when the old text cannot be saved', async () => {
    const { repository } = open();
    await writeFile(path.join(contentRoot, 'a.md'), 'original');
    await mkdir(path.join(contentRoot, '.fsbrain'));
    // A file where the history directory belongs.
    await writeFile(path.join(contentRoot, '.fsbrain/history'), '');

    await expect(repository.updateDocumentFile('a.md', 'new')).rejects.toThrow(
      /Nothing was changed/,
    );
    await expect(repository.deletePath('a.md')).rejects.toThrow(/Nothing was deleted/);
    expect(await readFile(path.join(contentRoot, 'a.md'), 'utf8')).toBe('original');
  });

  it('saves every text in turn when updates overlap', async () => {
    const { history, repository } = open();
    await writeFile(path.join(contentRoot, 'a.md'), 'v0');
    await Promise.all(
      ['v1', 'v2', 'v3'].map((text) => repository.updateDocumentFile('a.md', text)),
    );
    expect(await texts(history, 'a.md')).toEqual(['v2', 'v1', 'v0']);
    expect(await readFile(path.join(contentRoot, 'a.md'), 'utf8')).toBe('v3');
  });

  it('keeps the newest versions of each document', async () => {
    const { history, repository } = open({ maxVersions: 3 });
    await writeFile(path.join(contentRoot, 'a.md'), 'v0');
    await writeFile(path.join(contentRoot, 'b.md'), 'b0');
    await repository.updateDocumentFile('b.md', 'b1');
    for (const text of ['v1', 'v2', 'v3', 'v4', 'v5']) {
      await repository.updateDocumentFile('a.md', text);
    }
    expect(await texts(history, 'a.md')).toEqual(['v4', 'v3', 'v2']);
    expect(await texts(history, 'b.md')).toEqual(['b0']);
  });

  it('drops the oldest versions past the total, but never the newest of a document', async () => {
    const { history, repository } = open({ maxTotalBytes: 25 });
    const ten = (letter: string) => letter.repeat(10);
    await writeFile(path.join(contentRoot, 'old.md'), ten('o'));
    await writeFile(path.join(contentRoot, 'a.md'), ten('0'));
    await repository.updateDocumentFile('old.md', 'x');
    await repository.updateDocumentFile('a.md', ten('1'));
    await repository.updateDocumentFile('a.md', ten('2'));
    await repository.updateDocumentFile('a.md', ten('3'));
    // 40 bytes saved. `old.md` has the oldest version, and it is its only one.
    expect(await texts(history, 'old.md')).toEqual([ten('o')]);
    expect(await texts(history, 'a.md')).toEqual([ten('2')]);
  });

  it('keeps deleted files and folders for 30 days', async () => {
    const { history, repository } = open({ maxTotalBytes: 5 });
    await mkdir(path.join(contentRoot, 'docs'));
    await writeFile(path.join(contentRoot, 'docs/a.md'), 'more than five bytes');
    await writeFile(path.join(contentRoot, 'b.md'), 'b0');
    const { versionId } = await repository.deletePath('docs', { recursive: true });

    time += 30 * DAY_MS - 60_000;
    await repository.updateDocumentFile('b.md', 'b1');
    expect((await history.read(versionId)).files).toEqual(['docs/a.md']);

    time += 2 * 60 * 60_000;
    await repository.updateDocumentFile('b.md', 'b2');
    await expect(history.read(versionId)).rejects.toThrow(/no longer kept/);
    expect(await readdir(path.join(contentRoot, '.fsbrain/history/deleted'))).toEqual([]);
    // Versions of documents that still exist don't expire.
    expect(await texts(history, 'b.md')).toEqual(['b1', 'b0']);
  });

  it('starts a document with no versions, even if the last one vanished outside the API', async () => {
    const { history, repository } = open();
    await repository.createDocumentFile('a.md', 'first');
    const id = await repository.updateDocumentFile('a.md', 'second');
    await rm(path.join(contentRoot, 'a.md'));

    await repository.createDocumentFile('a.md', 'unrelated');
    expect(await history.list('a.md')).toEqual([]);
    expect((await history.read(id!)).bytes?.toString()).toBe('first');

    // The same leftovers must not block a rename onto that path.
    await repository.updateDocumentFile('a.md', 'changed');
    await rm(path.join(contentRoot, 'a.md'));
    await repository.createDocumentFile('b.md', 'b0');
    await repository.updateDocumentFile('b.md', 'b1');
    await repository.movePath('b.md', 'a.md');
    expect(await texts(history, 'a.md')).toEqual(['b0']);
  });

  it('keeps versions with the document when the rename fails', async () => {
    const { history, repository } = open();
    await repository.createDocumentFile('dir/a.md', 'v0');
    await repository.updateDocumentFile('dir/a.md', 'v1');
    const rename = fsPromises.rename;
    vi.spyOn(fsPromises, 'rename').mockImplementation(async (from, to) => {
      if (from === path.join(contentRoot, 'dir')) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      return rename(from, to);
    });
    await expect(repository.movePath('dir', 'moved')).rejects.toThrow('busy');
    expect(await texts(history, 'dir/a.md')).toEqual(['v0']);
  });

  it('copies when part of the vault is on another volume', async () => {
    const { history, repository } = open();
    await mkdir(path.join(contentRoot, 'mounted/sub'), { recursive: true });
    await writeFile(path.join(contentRoot, 'mounted/sub/a.md'), 'text');
    const before = new Date('2026-01-02T03:04:05.000Z');
    await utimes(path.join(contentRoot, 'mounted/sub/a.md'), before, before);
    const rename = fsPromises.rename;
    vi.spyOn(fsPromises, 'rename').mockImplementation(async (from, to) => {
      const inside = (file: unknown) => String(file).startsWith(path.join(contentRoot, 'mounted'));
      if (inside(from) !== inside(to)) {
        throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
      }
      return rename(from, to);
    });
    const { versionId } = await repository.deletePath('mounted/sub', { recursive: true });
    await expect(stat(path.join(contentRoot, 'mounted/sub'))).rejects.toThrow('ENOENT');
    expect((await history.read(versionId)).files).toEqual(['mounted/sub/a.md']);

    await repository.restoreDeleted(versionId);
    const file = path.join(contentRoot, 'mounted/sub/a.md');
    expect(await readFile(file, 'utf8')).toBe('text');
    expect((await stat(file)).mtime).toEqual(before);
  });

  it('checks ids before using them in a path', async () => {
    const { history } = open();
    for (const id of ['', '../../auth.json', '20261225T100000000Z-../../auth', 'x'.repeat(33)]) {
      await expect(history.read(id)).rejects.toMatchObject({ code: 'bad_request' });
      await expect(history.putBack(id)).rejects.toMatchObject({ code: 'bad_request' });
    }
    await expect(history.read('20261225T100000000Z-0123456789ab')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('cleans up after a crash in the middle of a save', async () => {
    const { history, repository } = open();
    const directory = path.join(contentRoot, '.fsbrain/history/versions/a.md');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, '20261224T100000000Z-0123456789ab.tmp'), 'half');
    await writeFile(path.join(contentRoot, 'a.md'), 'v0');
    expect(await history.list('a.md')).toEqual([]);
    const id = await repository.updateDocumentFile('a.md', 'v1');
    expect(await readdir(directory)).toEqual([`${id}.md`]);
  });
});
