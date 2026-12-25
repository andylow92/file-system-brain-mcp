import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { documentFormatForPath, type HistoryItem, type HistoryVersion } from '@repo/shared';

import type { PathResolver } from './pathResolver.js';

/**
 * Old text, kept so that every change made through the API can be undone:
 *
 *   .fsbrain/history/versions/<path>/<id>.md         text that a write replaced
 *   .fsbrain/history/deleted/<id>/files/<path>       a deleted document or folder
 *   .fsbrain/history/deleted/<id>/versions/<path>/   the versions it had
 *   .fsbrain/history/deleted/<id>/item.json          which path was deleted
 *
 * The web API and every MCP server are separate processes that write to the
 * same vault, so there is no shared index: the files are the only state. They
 * mirror the vault's paths, so a rename is one `rename` here too, and a person
 * can find and erase old text by hand.
 *
 * Paths are normalized by the `PathResolver` on the way in, and ids are checked
 * before they become part of a file path.
 */
export interface HistoryStore {
  /** Keep the text a write is about to replace. Returns the version's id. */
  save(logicalPath: string, bytes: Uint8Array): Promise<string>;
  /** Move a document or folder out of the vault, along with its versions. */
  remove(logicalPath: string): Promise<string>;
  /** Move a deleted document or folder back to where it was. */
  putBack(id: string): Promise<void>;
  /** Make versions follow a renamed or moved document or folder. */
  move(fromLogicalPath: string, toLogicalPath: string): Promise<void>;
  /**
   * Detach the versions at a path from whatever is created there next. They only
   * exist when a document disappeared outside the API.
   */
  detach(logicalPath: string): Promise<void>;
  /** A document's versions, newest first. */
  list(logicalPath: string): Promise<HistoryVersion[]>;
  read(id: string): Promise<StoredItem>;
}

/** A `HistoryItem` with its raw bytes, so a restore is exact. */
export interface StoredItem extends Omit<HistoryItem, 'content'> {
  bytes?: Buffer;
  /** Set when the document this version belongs to was deleted. */
  orphaned?: true;
}

export interface HistoryOptions {
  now?: () => number;
  /** Versions kept per document. */
  maxVersions?: number;
  /** Bytes of old versions kept in all. Deleted items follow `deletedTtlMs`. */
  maxTotalBytes?: number;
  deletedTtlMs?: number;
}

export type HistoryErrorCode = 'bad_request' | 'not_found' | 'conflict' | 'io_error';

export class HistoryError extends Error {
  constructor(
    message: string,
    public code: HistoryErrorCode,
  ) {
    super(message);
    this.name = 'HistoryError';
  }
}

export const HISTORY_DIR = '.fsbrain/history';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// The fixed-width UTC timestamp makes ids sort by age.
const ID = /^\d{8}T\d{9}Z-[0-9a-f]{12}$/;
const VERSION_FILE = /^(\d{8}T\d{9}Z-[0-9a-f]{12})\.(?:md|html?)$/i;
const TEMP_FILE = /^(\d{8}T\d{9}Z-[0-9a-f]{12})\.tmp$/;

function idTimestamp(id: string): string {
  return id.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z-.*$/, '$1-$2-$3T$4:$5:$6.$7Z');
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException)?.code;
}

/** Name the cause (`ENOSPC`, `EACCES`…): it's what the owner has to fix. */
function causeOf(error: unknown): string {
  return errorCode(error) ?? 'unknown error';
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.lstat(file);
    return true;
  } catch (error: unknown) {
    // ENOTDIR: a file has taken the place of a parent folder.
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') return false;
    throw error;
  }
}

/** Directory entries, or none if it doesn't exist (another process may move it). */
async function entriesOf(directory: string) {
  try {
    return await fs.readdir(directory, { withFileTypes: true });
  } catch (error: unknown) {
    if (errorCode(error) === 'ENOENT') return [];
    throw error;
  }
}

/** Rename, or copy and remove when part of the vault is a separate volume. */
async function relocate(from: string, to: string): Promise<void> {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (error: unknown) {
    if (errorCode(error) !== 'EXDEV') throw error;
    try {
      await fs.cp(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    } catch (copyError: unknown) {
      await fs.rm(to, { recursive: true, force: true });
      throw copyError;
    }
    await fs.rm(from, { recursive: true });
  }
}

interface VersionFile {
  id: string;
  /** Path of the document it belongs to. */
  path: string;
  file: string;
  /** Left behind by a crash while saving. Never a version. */
  temporary: boolean;
}

async function* versionFiles(directory: string, documentPath = ''): AsyncGenerator<VersionFile> {
  for (const entry of await entriesOf(directory)) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* versionFiles(file, documentPath ? `${documentPath}/${entry.name}` : entry.name);
      continue;
    }
    const temporary = TEMP_FILE.exec(entry.name);
    const id = (temporary ?? VERSION_FILE.exec(entry.name))?.[1];
    if (id && entry.isFile()) {
      yield { id, path: documentPath, file, temporary: temporary !== null };
    }
  }
}

/** Every file in a deleted folder. Hidden ones come back too, but aren't listed. */
async function listFiles(directory: string, logicalPath: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await entriesOf(directory)) {
    if (entry.name.startsWith('.')) continue;
    const child = `${logicalPath}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path.join(directory, entry.name), child)));
    } else {
      files.push(child);
    }
  }
  return files.sort();
}

export function createHistoryStore(
  pathResolver: PathResolver,
  options: HistoryOptions = {},
): HistoryStore {
  const now = options.now ?? Date.now;
  const maxVersions = options.maxVersions ?? 50;
  const maxTotalBytes = options.maxTotalBytes ?? 200 * 1024 * 1024;
  const deletedTtlMs = options.deletedTtlMs ?? 30 * DAY_MS;

  const root = path.join(pathResolver.getRootPath(), HISTORY_DIR);
  const versionsRoot = path.join(root, 'versions');
  const deletedRoot = path.join(root, 'deleted');

  const versionsOf = (logicalPath: string) =>
    path.join(versionsRoot, pathResolver.normalizeLogicalPath(logicalPath));

  let lastTime = 0;
  /** Later ids always sort after earlier ones, even within one millisecond. */
  function newId(): string {
    lastTime = Math.max(now(), lastTime + 1);
    const timestamp = new Date(lastTime).toISOString().replace(/[-:.]/g, '');
    return `${timestamp}-${randomBytes(6).toString('hex')}`;
  }

  async function ensureRoot(): Promise<void> {
    await fs.mkdir(path.dirname(root), { recursive: true });
    // Owner-only: this holds text that someone chose to remove. For the same
    // reason, a vault kept in Git must not commit it.
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(path.join(root, '.gitignore'), '*\n', { flag: 'wx' });
    } catch {
      // Already there (or unwritable, which the save itself will report).
    }
  }

  async function writeVersion(logicalPath: string, id: string, bytes: Uint8Array): Promise<void> {
    const directory = versionsOf(logicalPath);
    await ensureRoot();
    await fs.mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `${id}.tmp`);
    try {
      await fs.writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, path.join(directory, id + path.extname(logicalPath)));
    } catch (error: unknown) {
      await fs.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async function save(logicalPath: string, bytes: Uint8Array): Promise<string> {
    const id = newId();
    try {
      await writeVersion(logicalPath, id, bytes);
    } catch (error: unknown) {
      throw new HistoryError(
        `Nothing was changed: the current text could not be saved to ${HISTORY_DIR} (${causeOf(error)}).`,
        'io_error',
      );
    }
    await applyLimits(bytes.byteLength, versionsOf(logicalPath));
    return id;
  }

  /** Start an entry under `deleted/`. Returns its directory. */
  async function startDeleted(id: string, logicalPath: string): Promise<string> {
    const directory = path.join(deletedRoot, id);
    await ensureRoot();
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'item.json'), JSON.stringify({ path: logicalPath }), {
      mode: 0o600,
    });
    return directory;
  }

  async function remove(logicalPath: string): Promise<string> {
    const normalized = pathResolver.normalizeLogicalPath(logicalPath);
    const id = newId();
    let directory: string;
    try {
      directory = await startDeleted(id, normalized);
      await relocate(
        pathResolver.resolvePath(normalized),
        path.join(directory, 'files', normalized),
      );
    } catch (error: unknown) {
      throw new HistoryError(
        `Nothing was deleted: "${normalized}" could not be moved to ${HISTORY_DIR} (${causeOf(error)}).`,
        'io_error',
      );
    }
    try {
      if (await exists(versionsOf(normalized))) {
        await relocate(versionsOf(normalized), path.join(directory, 'versions', normalized));
      }
    } catch {
      // The delete is done and can be undone. `detach` clears what stayed behind.
    }
    await applyLimits(0);
    return id;
  }

  async function detach(logicalPath: string): Promise<void> {
    const normalized = pathResolver.normalizeLogicalPath(logicalPath);
    if (!(await exists(versionsOf(normalized)))) return;
    const directory = await startDeleted(newId(), normalized);
    await relocate(versionsOf(normalized), path.join(directory, 'versions', normalized));
  }

  async function move(fromLogicalPath: string, toLogicalPath: string): Promise<void> {
    await detach(toLogicalPath);
    const source = versionsOf(fromLogicalPath);
    if (await exists(source)) await relocate(source, versionsOf(toLogicalPath));
  }

  /** A deleted item's path and location, unless it was put back or erased. */
  async function findDeleted(id: string) {
    const directory = path.join(deletedRoot, id);
    try {
      const { path: recorded } = JSON.parse(
        await fs.readFile(path.join(directory, 'item.json'), 'utf8'),
      ) as { path: string };
      const logicalPath = pathResolver.normalizeLogicalPath(recorded);
      const location = path.join(directory, 'files', logicalPath);
      return { directory, path: logicalPath, location, stat: await fs.lstat(location) };
    } catch {
      return undefined;
    }
  }

  async function deletedIds(): Promise<string[]> {
    return (await entriesOf(deletedRoot))
      .map((entry) => entry.name)
      .filter((name) => ID.test(name));
  }

  async function putBack(id: string): Promise<void> {
    if (!ID.test(id)) throw new HistoryError('Malformed version id.', 'bad_request');
    const item = await findDeleted(id);
    if (!item) throw notFound();
    const destination = pathResolver.resolvePath(item.path);
    let taken = await exists(destination);
    if (!taken) {
      try {
        await fs.mkdir(path.dirname(destination), { recursive: true });
      } catch (error: unknown) {
        // A file has taken the place of one of its folders.
        if (errorCode(error) !== 'ENOTDIR' && errorCode(error) !== 'EEXIST') throw error;
        taken = true;
      }
    }
    if (taken) {
      throw new HistoryError(
        `Can't put back "${item.path}": its place is taken. Move what is there first.`,
        'conflict',
      );
    }
    await detach(item.path).catch(() => undefined);
    await relocate(item.location, destination);
    try {
      const versions = path.join(item.directory, 'versions', item.path);
      if (await exists(versions)) await relocate(versions, versionsOf(item.path));
      await fs.rm(item.directory, { recursive: true, force: true });
    } catch {
      // The item is back. Its older versions stay readable by id until they expire.
    }
  }

  function notFound(): HistoryError {
    return new HistoryError(
      'This version is no longer kept: it was put back, erased, or dropped with age.',
      'not_found',
    );
  }

  async function list(logicalPath: string): Promise<HistoryVersion[]> {
    const normalized = pathResolver.normalizeLogicalPath(logicalPath);
    const format = documentFormatForPath(normalized) ?? undefined;
    const versions: HistoryVersion[] = [];
    const directory = versionsOf(normalized);
    for (const entry of await entriesOf(directory)) {
      const id = entry.isFile() && VERSION_FILE.exec(entry.name)?.[1];
      if (!id) continue;
      const { size } = await fs.stat(path.join(directory, entry.name));
      versions.push({ id, path: normalized, ts: idTimestamp(id), size, format });
    }
    // A document created at the path of a deleted one starts with no versions.
    if (!(await exists(pathResolver.resolvePath(normalized)))) {
      for (const id of await deletedIds()) {
        const item = await findDeleted(id);
        if (item?.path !== normalized || item.stat.isDirectory()) continue;
        const { size } = item.stat;
        versions.push({ id, path: normalized, ts: idTimestamp(id), size, format, deleted: true });
      }
    }
    return versions.sort((a, b) => b.id.localeCompare(a.id));
  }

  async function read(id: string): Promise<StoredItem> {
    if (!ID.test(id)) throw new HistoryError('Malformed version id.', 'bad_request');
    const ts = idTimestamp(id);

    const item = await findDeleted(id);
    if (item) {
      const base = { id, path: item.path, ts, deleted: true as const };
      if (item.stat.isDirectory()) {
        return { ...base, files: await listFiles(item.location, item.path) };
      }
      const format = documentFormatForPath(item.path) ?? undefined;
      // Never follow a link: from in here it may point somewhere else.
      const bytes = item.stat.isFile() ? await fs.readFile(item.location) : undefined;
      return { ...base, size: item.stat.size, format, bytes };
    }

    const roots = [versionsRoot];
    for (const deletedId of await deletedIds()) {
      roots.push(path.join(deletedRoot, deletedId, 'versions'));
    }
    for (const directory of roots) {
      for await (const version of versionFiles(directory)) {
        if (version.id !== id || version.temporary) continue;
        const bytes = await fs.readFile(version.file);
        const format = documentFormatForPath(version.path) ?? undefined;
        const stored = { id, path: version.path, ts, size: bytes.byteLength, format, bytes };
        return directory === versionsRoot ? stored : { ...stored, orphaned: true };
      }
    }
    throw notFound();
  }

  let sweptAt = -Infinity;
  let savedSinceSweep = 0;

  /** Runs after a save. The text is already safe, so a failure here is ignored. */
  async function applyLimits(savedBytes: number, documentVersions?: string): Promise<void> {
    try {
      if (documentVersions) {
        const names = (await entriesOf(documentVersions))
          .map((entry) => entry.name)
          .filter((name) => VERSION_FILE.test(name))
          .sort();
        for (const name of names.slice(0, -maxVersions)) {
          await fs.rm(path.join(documentVersions, name), { force: true });
        }
      }
      // The other limits need a walk over the whole history. Once an hour, or
      // once per 1% of the total, keeps that off the path of every write.
      savedSinceSweep += savedBytes;
      if (now() - sweptAt < HOUR_MS && savedSinceSweep < maxTotalBytes / 100) return;
      sweptAt = now();
      savedSinceSweep = 0;
      await sweep();
    } catch {
      // Tried again after a later save.
    }
  }

  async function sweep(): Promise<void> {
    const roots = [versionsRoot];
    for (const id of await deletedIds()) {
      const directory = path.join(deletedRoot, id);
      if (now() - Date.parse(idTimestamp(id)) > deletedTtlMs) {
        await fs.rm(directory, { recursive: true, force: true });
      } else {
        roots.push(path.join(directory, 'versions'));
      }
    }

    const versions: Array<{ id: string; file: string; size: number }> = [];
    const newest = new Map<string, string>();
    let total = 0;
    for (const directory of roots) {
      for await (const { id, file, temporary } of versionFiles(directory)) {
        if (temporary) {
          if (now() - Date.parse(idTimestamp(id)) > HOUR_MS) await fs.rm(file, { force: true });
          continue;
        }
        const { size } = await fs.stat(file);
        total += size;
        versions.push({ id, file, size });
        const document = path.dirname(file);
        if (id > (newest.get(document) ?? '')) newest.set(document, id);
      }
    }
    versions.sort((a, b) => a.id.localeCompare(b.id));
    for (const { id, file, size } of versions) {
      if (total <= maxTotalBytes) break;
      if (newest.get(path.dirname(file)) === id) continue;
      await fs.rm(file, { force: true });
      total -= size;
    }
  }

  return { save, remove, putBack, move, detach, list, read };
}
