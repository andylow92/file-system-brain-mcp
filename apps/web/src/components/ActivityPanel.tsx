import { useCallback, useEffect, useState } from 'react';
import {
  isAgentActor,
  type AuditAction,
  type AuditEntry,
  type DocumentFormat,
  type HistoryItem,
} from '@repo/shared';
import { HtmlPreviewPane } from './HtmlPreviewPane';
import { ModalDialog } from './ModalDialog';
import {
  fetchAudit,
  fetchFile,
  fetchVersion,
  getErrorMessage,
  isNotFound,
  restoreVersion,
  type RemoteFile,
} from '../api/files';

interface ActivityPanelProps {
  /** Changing this forces a refresh (e.g. after a save). */
  refreshKey?: string | number;
  /** Called after an old version or a deleted item was put back. */
  onRestored?: () => void;
  onSelectFile: (path: string) => void;
}

const ACTION_LABEL: Record<AuditAction, string> = {
  create: 'created',
  update: 'updated',
  move: 'moved',
  delete: 'deleted',
  restore: 'restored',
  create_dir: 'created folder',
  auth_update: 'changed vault access settings',
};

function formatTimestamp(ts: string): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    return ts;
  }
  return date.toLocaleString();
}

function actorClass(actor: string): string {
  return isAgentActor(actor) ? 'actor-badge actor-badge--agent' : 'actor-badge';
}

/**
 * Human-facing provenance feed. Shows who changed what across the vault,
 * distinguishing human edits from agent edits via the actor badge, and why. A
 * change that replaced or deleted something can be opened and undone.
 */
export function ActivityPanel({ refreshKey, onRestored, onSelectFile }: ActivityPanelProps) {
  // `null` until the first load. A refresh keeps the current list on screen.
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The `versionId` that is open, if any. */
  const [openVersion, setOpenVersion] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAudit({ limit: 100 })
      .then((result) => {
        if (!cancelled) {
          setEntries(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(getErrorMessage(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (error) {
    return <p className="empty-state">Could not load activity: {error}</p>;
  }

  if (!entries) {
    return <p className="empty-state is-loading">Loading activity…</p>;
  }

  if (entries.length === 0) {
    return <p className="empty-state">No changes recorded yet.</p>;
  }

  return (
    <ul className="activity-feed" aria-label="Vault activity">
      {entries.map((entry, index) => (
        // An open version must stay open when new entries arrive above it.
        <li key={entry.versionId ?? `${entry.ts}-${index}`} className="activity-item">
          <span className={actorClass(entry.actor)}>{entry.actor}</span>
          <span className="activity-item__body">
            <span className="activity-item__action">{ACTION_LABEL[entry.action]}</span>{' '}
            {/* The settings file is internal: there is nothing to open. */}
            {entry.action === 'auth_update' ? null : (
              <button
                type="button"
                className="activity-item__path"
                onClick={() => onSelectFile(entry.toPath ?? entry.path)}
              >
                {entry.toPath ?? entry.path}
              </button>
            )}
            {entry.action === 'move' ? (
              <span className="activity-item__from"> (from {entry.path})</span>
            ) : null}
            {entry.reason ? <span className="activity-item__reason">{entry.reason}</span> : null}
          </span>
          {entry.versionId ? (
            <button
              type="button"
              className="activity-item__toggle"
              aria-expanded={openVersion === entry.versionId}
              onClick={() =>
                setOpenVersion((open) =>
                  open === entry.versionId ? null : (entry.versionId ?? null),
                )
              }
            >
              {openVersion === entry.versionId ? 'Hide' : 'See'}{' '}
              {entry.action === 'delete' ? 'what was deleted' : 'old version'}
            </button>
          ) : null}
          <time className="activity-item__time" dateTime={entry.ts}>
            {formatTimestamp(entry.ts)}
          </time>
          {entry.versionId && openVersion === entry.versionId ? (
            <OldVersion
              id={entry.versionId}
              refreshKey={refreshKey}
              onRestored={() => {
                setOpenVersion(null);
                onRestored?.();
              }}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

interface OldVersionProps {
  id: string;
  /** Changing this re-reads both texts, so "Current" never goes stale. */
  refreshKey?: string | number;
  onRestored: () => void;
}

/** What a change replaced or deleted, beside what is there now, with Restore. */
function OldVersion({ id, refreshKey, onRestored }: OldVersionProps) {
  const [version, setVersion] = useState<HistoryItem>();
  /** `null` when nothing is at the path any more. */
  const [current, setCurrent] = useState<RemoteFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeDialog = useCallback(() => setConfirming(false), []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const item = await fetchVersion(id);
      const file = item.files
        ? null
        : await fetchFile(item.path).catch((err: unknown) => {
            if (isNotFound(err)) return null;
            throw err;
          });
      if (!cancelled) {
        setVersion(item);
        setCurrent(file);
        setError(null);
      }
    }
    load().catch((err: unknown) => {
      if (!cancelled) {
        setError(getErrorMessage(err));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, refreshKey]);

  async function restore() {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await restoreVersion({ id, etag: version?.deleted ? undefined : current?.etag });
      onRestored();
    } catch (err: unknown) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  }

  if (!version) {
    return (
      <div className="activity-item__version">
        {error ? (
          <p className="review-item__error">{error}</p>
        ) : (
          <p className="empty-state is-loading">Loading old version…</p>
        )}
      </div>
    );
  }

  return (
    <div className="activity-item__version">
      {version.files ? (
        <div className="review-pane">
          <h4>Files in {version.path}</h4>
          <pre>{version.files.join('\n') || 'This folder was empty.'}</pre>
        </div>
      ) : (
        <div className="review-item__diff">
          <TextPane
            title="Old"
            path={version.path}
            format={version.format}
            text={version.content}
          />
          <TextPane
            title="Current"
            path={version.path}
            format={version.format}
            text={current?.content}
          />
        </div>
      )}
      {error ? <p className="review-item__error">{error}</p> : null}
      <div className="review-item__actions">
        <button
          type="button"
          className="primary-btn"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          Restore
        </button>
      </div>
      <ModalDialog
        open={confirming}
        title={version.deleted ? 'Restore what was deleted?' : 'Restore the old version?'}
        description={
          version.deleted
            ? `"${version.path}" goes back to where it was.`
            : `"${version.path}" gets its old text back. The current text is kept, so you can undo this too.`
        }
        confirmLabel="Restore"
        cancelLabel="Cancel"
        onConfirm={() => void restore()}
        onClose={closeDialog}
      />
    </div>
  );
}

function TextPane(props: { title: string; path: string; format?: DocumentFormat; text?: string }) {
  const { title, path, format, text } = props;
  return (
    <div className="review-pane">
      <h4>{title}</h4>
      {format === 'html' && text !== undefined ? (
        <HtmlPreviewPane filePath={path} source={text} />
      ) : null}
      <pre>{text ?? 'Nothing is at this path now.'}</pre>
    </div>
  );
}
