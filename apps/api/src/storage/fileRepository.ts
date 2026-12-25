import { promises as fs } from 'node:fs';
import path from 'node:path';

import { documentFormatForPath, type DocumentFormat } from '@repo/shared';

import { createHistoryStore, type HistoryStore } from './historyStore.js';
import { PathResolver, StoragePathError } from './pathResolver.js';

export interface TreeNode {
  name: string;
  isDirectory: boolean;
  path: string;
  lastModified: string;
  /** Document format of a file node; absent on directories. */
  format?: DocumentFormat;
  children?: TreeNode[];
}

export interface DeleteOptions {
  recursive?: boolean;
}

export interface CreateOptions {
  /** Keep the versions already at this path, instead of starting with none. */
  keepVersions?: boolean;
}

export interface DeletedPath {
  /** The deleted file's format, or undefined for a directory. */
  format?: DocumentFormat;
  /** Id of the deleted item in the history. */
  versionId: string;
}

/**
 * Reads and writes the vault. Every write that replaces or deletes something
 * goes through the history first, so it can be undone (`historyStore.ts`).
 */
export interface FileRepository {
  readonly history: HistoryStore;
  createDirectory(logicalPath: string): Promise<void>;
  createDocumentFile(
    logicalPath: string,
    content: string | Uint8Array,
    options?: CreateOptions,
  ): Promise<void>;
  /** Returns the id of the replaced text, or undefined if nothing changed. */
  updateDocumentFile(
    logicalPath: string,
    content: string | Uint8Array,
  ): Promise<string | undefined>;
  createMarkdownFile(logicalPath: string, content?: string): Promise<void>;
  readMarkdownFile(logicalPath: string): Promise<string>;
  updateMarkdownFile(logicalPath: string, content: string): Promise<string | undefined>;
  moveMarkdownFile(fromLogicalPath: string, toLogicalPath: string): Promise<void>;
  /** Move a document or folder, along with its versions. The caller checks both paths. */
  movePath(fromLogicalPath: string, toLogicalPath: string): Promise<void>;
  deletePath(logicalPath: string, options?: DeleteOptions): Promise<DeletedPath>;
  /** Put a deleted document or folder back where it was. */
  restoreDeleted(id: string): Promise<void>;
  listTree(logicalPath?: string): Promise<TreeNode[]>;
}

export function createFileRepository(
  pathResolver: PathResolver,
  history: HistoryStore = createHistoryStore(pathResolver),
): FileRepository {
  // One change at a time. Two updates that overlap would otherwise both save
  // the same old text, and the one written in between would be lost.
  let lastChange: Promise<unknown> = Promise.resolve();
  function exclusive<T>(change: () => Promise<T>): Promise<T> {
    const run = lastChange.then(change, change);
    lastChange = run.catch(() => undefined);
    return run;
  }

  async function statOrUndefined(absolutePath: string) {
    try {
      return await fs.stat(absolutePath);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined;
      }
      throw error;
    }
  }

  async function listTree(logicalPath = ''): Promise<TreeNode[]> {
    const basePath = pathResolver.resolvePath(logicalPath);
    const stat = await statOrUndefined(basePath);

    if (!stat) {
      throw new StoragePathError('Path does not exist');
    }

    if (!stat.isDirectory()) {
      throw new StoragePathError('Tree listing can only be requested for directories');
    }

    return readTree(basePath);
  }

  async function readTree(basePath: string): Promise<TreeNode[]> {
    const entries = await fs.readdir(basePath, { withFileTypes: true });
    const nodes: TreeNode[] = [];

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      // Hidden files/directories (e.g. the `.fsbrain` audit store) are internal
      // and never surfaced in the user-facing tree.
      if (entry.name.startsWith('.')) {
        continue;
      }

      const absolutePath = path.join(basePath, entry.name);
      pathResolver.ensureInsideRoot(absolutePath);

      const stat = await fs.stat(absolutePath);
      const relativePath = path
        .relative(pathResolver.getRootPath(), absolutePath)
        .split(path.sep)
        .join('/');

      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          isDirectory: true,
          path: relativePath,
          lastModified: stat.mtime.toISOString(),
          children: await readTree(absolutePath),
        });
        continue;
      }

      // Supported documents only: markdown notes plus HTML
      // (`.html` / `.htm`). Every other extension stays out of the tree.
      const format = entry.isFile() ? documentFormatForPath(entry.name) : null;
      if (format) {
        nodes.push({
          name: entry.name,
          isDirectory: false,
          path: relativePath,
          lastModified: stat.mtime.toISOString(),
          format,
        });
      }
    }

    return nodes;
  }

  async function createDirectory(logicalPath: string): Promise<void> {
    const absolutePath = pathResolver.resolvePath(logicalPath);
    await fs.mkdir(absolutePath, { recursive: true });
  }

  async function createMarkdownFile(logicalPath: string, content = ''): Promise<void> {
    pathResolver.resolveMarkdownPath(logicalPath);
    await createDocumentFile(logicalPath, content);
  }

  async function createDocumentFile(
    logicalPath: string,
    content: string | Uint8Array,
    options: CreateOptions = {},
  ): Promise<void> {
    const { absolutePath } = pathResolver.resolveDocumentPath(logicalPath);
    await exclusive(async () => {
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      try {
        await fs.writeFile(absolutePath, content, { encoding: 'utf8', flag: 'wx' });
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new StoragePathError('File already exists');
        }
        throw error;
      }
      if (!options.keepVersions) {
        // Best-effort: the document exists, and no text is at stake.
        await history.detach(logicalPath).catch(() => undefined);
      }
    });
  }

  async function readMarkdownFile(logicalPath: string): Promise<string> {
    const absolutePath = pathResolver.resolveMarkdownPath(logicalPath);
    const stat = await statOrUndefined(absolutePath);

    if (!stat || !stat.isFile()) {
      throw new StoragePathError('Markdown file does not exist');
    }

    return fs.readFile(absolutePath, 'utf8');
  }

  async function updateMarkdownFile(
    logicalPath: string,
    content: string,
  ): Promise<string | undefined> {
    pathResolver.resolveMarkdownPath(logicalPath);
    return updateDocumentFile(logicalPath, content);
  }

  async function updateDocumentFile(
    logicalPath: string,
    content: string | Uint8Array,
  ): Promise<string | undefined> {
    const { absolutePath, format } = pathResolver.resolveDocumentPath(logicalPath);
    return exclusive(async () => {
      const stat = await statOrUndefined(absolutePath);

      if (!stat || !stat.isFile()) {
        throw new StoragePathError(
          format === 'html' ? 'HTML file does not exist' : 'Markdown file does not exist',
        );
      }

      // Bytes, not text: decoding would lose anything that isn't valid UTF-8.
      const next = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
      const current = await fs.readFile(absolutePath);
      const versionId = current.equals(next) ? undefined : await history.save(logicalPath, current);
      await fs.writeFile(absolutePath, next);
      return versionId;
    });
  }

  async function moveMarkdownFile(fromLogicalPath: string, toLogicalPath: string): Promise<void> {
    const sourcePath = pathResolver.resolveMarkdownPath(fromLogicalPath);
    const destinationPath = pathResolver.resolveMarkdownPath(toLogicalPath);

    const sourceStat = await statOrUndefined(sourcePath);
    if (!sourceStat || !sourceStat.isFile()) {
      throw new StoragePathError('Source markdown file does not exist');
    }

    const destinationStat = await statOrUndefined(destinationPath);
    if (destinationStat) {
      throw new StoragePathError('Destination already exists');
    }

    await movePath(fromLogicalPath, toLogicalPath);
  }

  async function movePath(fromLogicalPath: string, toLogicalPath: string): Promise<void> {
    const sourcePath = pathResolver.resolvePath(fromLogicalPath);
    const destinationPath = pathResolver.resolvePath(toLogicalPath);
    await exclusive(async () => {
      await fs.mkdir(path.dirname(destinationPath), { recursive: true });
      await history.move(fromLogicalPath, toLogicalPath);
      try {
        await fs.rename(sourcePath, destinationPath);
      } catch (error: unknown) {
        await history.move(toLogicalPath, fromLogicalPath).catch(() => undefined);
        throw error;
      }
    });
  }

  async function deletePath(
    logicalPath: string,
    options: DeleteOptions = {},
  ): Promise<DeletedPath> {
    const normalized = pathResolver.normalizeLogicalPath(logicalPath);
    if (!normalized) {
      throw new StoragePathError('Refusing to delete storage root');
    }

    const absolutePath = pathResolver.resolvePath(normalized);
    return exclusive(async () => {
      const stat = await statOrUndefined(absolutePath);

      if (!stat) {
        throw new StoragePathError('Path does not exist');
      }

      if (stat.isDirectory()) {
        if (!options.recursive) {
          const entries = await fs.readdir(absolutePath);
          if (entries.length > 0) {
            throw new StoragePathError('Directory is not empty. Use recursive option to delete it');
          }
        }

        return { versionId: await history.remove(normalized) };
      }

      const { format } = pathResolver.resolveDocumentPath(normalized);
      return { format, versionId: await history.remove(normalized) };
    });
  }

  async function restoreDeleted(id: string): Promise<void> {
    await exclusive(() => history.putBack(id));
  }

  return {
    history,
    createDirectory,
    createDocumentFile,
    updateDocumentFile,
    createMarkdownFile,
    readMarkdownFile,
    updateMarkdownFile,
    moveMarkdownFile,
    movePath,
    deletePath,
    restoreDeleted,
    listTree,
  };
}
