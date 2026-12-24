import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import { StoragePathError, type PathResolver } from '../storage/pathResolver.js';

const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const MIME_TYPES = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.svg', 'image/svg+xml'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
  ['.css', 'text/css'],
]);

interface AssetContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  pathResolver: PathResolver;
}

export async function routeAsset<T extends AssetContext>(
  context: T,
  execute: (ctx: T, handler: (ctx: T) => Promise<void>) => Promise<void>,
) {
  if (context.req.method !== 'GET' || context.url.pathname !== '/api/asset') return false;
  await execute(context, handleGetAsset);
  return true;
}

async function handleGetAsset({ res, url, pathResolver }: AssetContext) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'no-store');

  const logical = pathResolver.normalizeLogicalPath(url.searchParams.get('path') ?? '');
  const mime = MIME_TYPES.get(path.extname(logical).toLowerCase());
  if (!mime || logical.includes(':')) {
    throw new StoragePathError('Invalid asset path or unsupported extension');
  }
  const root = pathResolver.getRootPath();
  const absolute = path.resolve(root, logical);
  pathResolver.ensureInsideRoot(absolute);

  // The configured root itself can be an alias (e.g. /tmp on macOS). Reject
  // symlinks below it, even those pointing back into a hidden vault directory.
  const expected = path.join(await realpath(root), logical);
  if ((await realpath(absolute)) !== expected) {
    throw new StoragePathError('Asset paths cannot follow symlinks');
  }
  const entry = await lstat(absolute);
  if (!entry.isFile()) throw new StoragePathError('Expected a regular asset file');

  const file = await open(
    absolute,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    // A hard link can also alias a file outside the vault or a hidden file.
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      entry.dev !== stat.dev ||
      entry.ino !== stat.ino ||
      (await realpath(absolute)) !== expected
    ) {
      throw new StoragePathError('Asset must be a regular file without aliases');
    }
    if (stat.size > MAX_ASSET_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: false,
          error: { code: 'validation_error', message: 'Asset exceeds 5 MiB' },
        }),
      );
      return;
    }

    // Bound the read itself even if another process grows the file after stat.
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': offset });
    res.end(bytes.subarray(0, offset));
  } finally {
    await file.close();
  }
}
