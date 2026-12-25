import { documentFormatForPath, type HistoryItem, type HistoryVersion } from '@repo/shared';

import type { StoredItem } from '../storage/historyStore.js';
import {
  loadDocumentFromContext,
  publishVaultEvent,
  readJsonBody,
  recordAudit,
  requireOptionalString,
  requireString,
  sendError,
  sendJson,
  validateDocumentWrite,
  type FileResponse,
  type RequestContext,
} from './files.js';

type Handler = (context: RequestContext) => Promise<void>;

/**
 * Undo: read what a change replaced or deleted, and put it back. Both `GET`s
 * need `readwrite` on a shared vault (`requiredAccess`), because old versions
 * include text that someone chose to remove.
 */
export async function routeHistory(
  context: RequestContext,
  execute: (context: RequestContext, handler: Handler) => Promise<void>,
): Promise<boolean> {
  const route = `${context.req.method} ${context.url.pathname}`;
  if (route === 'GET /api/history') await execute(context, handleGetHistory);
  else if (route === 'POST /api/history/restore') await execute(context, handleRestore);
  else return false;
  return true;
}

async function handleGetHistory({
  res,
  url,
  repository,
  pathResolver,
}: RequestContext): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const id = url.searchParams.get('id');
  if (id !== null) {
    const { path, ts, size, format, deleted, bytes, files } = await repository.history.read(id);
    const content = bytes?.toString('utf8');
    const data: HistoryItem = { id, path, ts, size, format, deleted, content, files };
    sendJson(res, 200, { success: true, data });
    return;
  }

  const logicalPath = requireString(url.searchParams.get('path'), 'path');
  pathResolver.resolveDocumentPath(logicalPath);
  const data = await repository.history.list(logicalPath);
  sendJson<HistoryVersion[]>(res, 200, { success: true, data });
}

/** A restored folder has no document to return, only its path. */
type RestoreResponse = FileResponse | { path: string };

async function handleRestore(context: RequestContext): Promise<void> {
  const { req, res, repository } = context;
  const body = await readJsonBody<Record<string, unknown>>(req);
  const id = requireString(body.id, 'id');
  const etag = requireOptionalString(body.etag, 'etag');

  const item = await repository.history.read(id);
  const data = item.deleted
    ? await restoreDeleted(context, item)
    : await restoreVersion(context, item, etag);
  if (data) sendJson<RestoreResponse>(res, 200, { success: true, data });
}

async function restoreDeleted(context: RequestContext, item: StoredItem): Promise<RestoreResponse> {
  await context.repository.restoreDeleted(item.id);

  if (item.files) {
    await recordAudit(context, { action: 'restore', path: item.path });
    publishVaultEvent(context, { type: 'dir_created', path: item.path });
    // One event per document: the search index and the watcher track documents,
    // not folders.
    for (const file of item.files) {
      if (documentFormatForPath(file)) publishVaultEvent(context, { type: 'created', path: file });
    }
    return { path: item.path };
  }

  const restored = await loadDocumentFromContext(context, item.path);
  await recordAudit(context, { action: 'restore', path: item.path, etag: restored.etag });
  publishVaultEvent(context, { type: 'created', path: item.path });
  return restored;
}

/** Write a version back. Returns undefined when it already sent an error. */
async function restoreVersion(
  context: RequestContext,
  item: StoredItem,
  etag: string | undefined,
): Promise<RestoreResponse | undefined> {
  const { res, repository } = context;
  const bytes = item.bytes ?? Buffer.alloc(0);

  if (item.orphaned) {
    sendError(res, 409, {
      code: 'conflict',
      message: `"${item.path}" was deleted after this version. Restore the deleted item first.`,
    });
    return undefined;
  }
  if (!validateDocumentWrite(context, item.path, bytes.toString('utf8'))) return undefined;

  // Missing only when something outside the API removed the document.
  const current = await loadDocumentFromContext(context, item.path).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined;
    throw error;
  });
  if (etag && etag !== current?.etag) {
    sendError(res, 409, {
      code: 'stale_write',
      message: 'Restore rejected because provided etag does not match current file.',
    });
    return undefined;
  }

  let versionId: string | undefined;
  if (current) versionId = await repository.updateDocumentFile(item.path, bytes);
  else await repository.createDocumentFile(item.path, bytes, { keepVersions: true });

  const restored = await loadDocumentFromContext(context, item.path);
  await recordAudit(context, {
    action: 'restore',
    path: item.path,
    etag: restored.etag,
    versionId,
  });
  publishVaultEvent(context, { type: current ? 'updated' : 'created', path: item.path });
  return restored;
}
