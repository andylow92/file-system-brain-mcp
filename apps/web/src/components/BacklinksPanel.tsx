import { useEffect, useState } from 'react';
import { SUPERSEDES_RELATION, type Backlink } from '@repo/shared';
import { fetchBacklinks, getErrorMessage } from '../api/files';

interface BacklinksPanelProps {
  filePath: string | null;
  /** Changing this value forces a re-fetch (e.g. after the vault changes). */
  refreshKey?: string | number;
  onSelectFile: (path: string) => void;
}

interface BacklinksResult {
  filePath: string;
  backlinks: Backlink[];
  error?: string;
}

const replacesThis = (backlink: Backlink) => backlink.type === SUPERSEDES_RELATION;

export function BacklinksPanel({ filePath, refreshKey, onSelectFile }: BacklinksPanelProps) {
  // Tagged with its file: a refresh keeps the list on screen, while another
  // file's links are never shown for this one.
  const [result, setResult] = useState<BacklinksResult | null>(null);

  useEffect(() => {
    if (!filePath) {
      return;
    }

    let cancelled = false;

    fetchBacklinks(filePath)
      .then((backlinks) => {
        if (!cancelled) {
          setResult({ filePath, backlinks });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({ filePath, backlinks: [], error: getErrorMessage(err) });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [filePath, refreshKey]);

  if (!filePath) {
    return null;
  }

  const loaded = result?.filePath === filePath ? result : null;
  // Whoever opens an outdated note should see first what replaced it.
  const backlinks = [...(loaded?.backlinks ?? [])].sort(
    (a, b) => Number(replacesThis(b)) - Number(replacesThis(a)),
  );

  return (
    <section className="backlinks-panel" aria-label="Backlinks">
      <h2 className="backlinks-panel__title">
        Backlinks{backlinks.length > 0 ? ` (${backlinks.length})` : ''}
      </h2>
      {!loaded ? (
        <p className="backlinks-panel__empty is-loading">Loading backlinks…</p>
      ) : loaded.error ? (
        <p className="backlinks-panel__empty">Could not load backlinks: {loaded.error}</p>
      ) : backlinks.length === 0 ? (
        <p className="backlinks-panel__empty">No notes link here yet.</p>
      ) : (
        <ul className="backlinks-panel__list">
          {backlinks.map((backlink) => (
            <li key={backlink.path}>
              <button
                type="button"
                className="backlinks-panel__link"
                onClick={() => onSelectFile(backlink.path)}
              >
                <span className="backlinks-panel__name">
                  {replacesThis(backlink) ? (
                    <>
                      <span className="backlinks-panel__relation">Replaced by</span>{' '}
                    </>
                  ) : null}
                  {backlink.name}
                </span>
                <span className="backlinks-panel__path">{backlink.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
