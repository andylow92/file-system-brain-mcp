import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { documentFormatForPath, type ApiResponse, type FileNode } from '@repo/shared';
import type { RemoteFile } from '../api/files';
import { extractHtmlMeta, type HtmlMeta } from '../html/meta';
import { buildSandboxedSrcdoc, HTML_PREVIEW_SANDBOX } from '../html/sandbox';
import { usePrefersDark } from '../html/usePrefersDark';
import { IconArrowLeft } from './icons';

const MAX_LIVE = 24;
const MAX_FETCHES = 4;

interface FolderGalleryProps {
  folder: FileNode;
  onOpen: (path: string) => void;
  onClose: () => void;
}

type Thumbnail = HtmlMeta & { srcdoc?: string };

// Gallery reads must be abortable as cards leave the viewport.
async function readThumbnail(
  path: string,
  signal: AbortSignal,
  buildFrame: boolean,
  hostDark: boolean,
): Promise<Thumbnail | null> {
  const response = await fetch(`/api/file?path=${encodeURIComponent(path)}`, { signal });
  if (!response.ok || signal.aborted) return null;
  const result = (await response.json()) as ApiResponse<RemoteFile>;
  if (signal.aborted || !result.success || result.data.format !== 'html') return null;
  const source = result.data.content;
  if (!source.trim()) return null;

  // As in HtmlPreviewPane, read metadata before the builder sanitises the detached document.
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const meta = extractHtmlMeta(doc);
  if (!buildFrame) return meta;
  return {
    ...meta,
    srcdoc: buildSandboxedSrcdoc(
      source,
      { parseFromString: () => doc },
      { colorScheme: 'light', hostDark },
    ),
  };
}

export function FolderGallery({ folder, onOpen, onClose }: FolderGalleryProps) {
  const grid = useRef<HTMLUListElement>(null);
  const hostDark = usePrefersDark();
  const files = useMemo(
    () =>
      (folder.children ?? []).filter(
        (node) => !node.isDirectory && (node.format ?? documentFormatForPath(node.path)) === 'html',
      ),
    [folder],
  );
  const [thumbnails, setThumbnails] = useState(new Map<string, Thumbnail | null>());
  const [focused, setFocused] = useState<string>();
  const tabStop = files.some((file) => file.path === focused) ? focused : files[0]?.path;

  useEffect(() => {
    const list = grid.current;
    if (!list || typeof IntersectionObserver === 'undefined') return;

    const visible = new Set<string>();
    const pending = new Map<string, AbortController>();
    const ready = new Map<string, Thumbnail | null>();
    const reserved = new Set<string>();
    let disposed = false;

    function pump() {
      if (disposed) return;
      for (const path of visible) {
        if (pending.size >= MAX_FETCHES) break;
        if (pending.has(path) || reserved.has(path) || ready.get(path) === null) continue;
        // Metadata stays available beyond the cap. Re-read only when a
        // frame opens up, so placeholders never retain full document bodies.
        const buildFrame = reserved.size < MAX_LIVE;
        if (!buildFrame && ready.has(path)) continue;
        if (buildFrame) reserved.add(path);

        const controller = new AbortController();
        pending.set(path, controller);
        void readThumbnail(path, controller.signal, buildFrame, hostDark)
          .catch(() => null)
          .then((thumbnail) => {
            if (controller.signal.aborted) return;
            pending.delete(path);
            if (!thumbnail) reserved.delete(path);
            ready.set(path, thumbnail);
            setThumbnails(new Map(ready));
            pump();
          });
      }
    }

    // Edge contact alone can count as intersecting. Request a callback as pixels enter view.
    const observer = new IntersectionObserver(
      (entries) => {
        if (disposed) return;
        for (const entry of entries) {
          const path = (entry.target as HTMLElement).dataset.path!;
          if (entry.isIntersecting && entry.intersectionRatio !== 0) {
            visible.add(path);
          } else {
            visible.delete(path);
            pending.get(path)?.abort();
            pending.delete(path);
            reserved.delete(path);
            ready.delete(path);
          }
        }
        setThumbnails(new Map(ready));
        pump();
      },
      { threshold: 0.001 },
    );
    for (const card of Array.from(list.children)) observer.observe(card);
    return () => {
      disposed = true;
      observer.disconnect();
      for (const controller of pending.values()) controller.abort();
    };
  }, [files, hostDark]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!grid.current) return;
    const cards = Array.from(grid.current.children) as HTMLElement[];
    // The responsive grid may have reflowed since the last key press.
    const columns = cards.findIndex((card) => card.offsetTop !== cards[0].offsetTop);
    const step = columns > 0 ? columns : cards.length;
    const targets: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - step,
      ArrowDown: index + step,
      Home: 0,
      End: cards.length - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    cards[next]?.querySelector('button')?.focus();
  }

  return (
    <section className="folder-gallery" aria-label="HTML gallery">
      <div className="folder-gallery__header">
        <h2 dir="auto">{folder.name}</h2>
        <button type="button" className="primary-btn" onClick={onClose}>
          <IconArrowLeft />
          Back to viewer
        </button>
      </div>
      {!files.length && <p className="empty-state">No HTML documents in this folder.</p>}
      <ul className="folder-gallery__grid" ref={grid}>
        {files.map((file, index) => {
          const preview = thumbnails.get(file.path);
          const title = preview?.title ?? file.name;
          return (
            <li className="folder-gallery__card" key={file.path} data-path={file.path}>
              <span className="folder-gallery__thumbnail" aria-hidden="true">
                {preview?.srcdoc ? (
                  <iframe
                    title={`${title} — HTML thumbnail`}
                    sandbox={HTML_PREVIEW_SANDBOX}
                    srcDoc={preview.srcdoc}
                    referrerPolicy="no-referrer"
                    tabIndex={-1}
                  />
                ) : preview === null ? (
                  'Preview unavailable'
                ) : (
                  'HTML'
                )}
              </span>
              <button
                type="button"
                title={file.name}
                tabIndex={file.path === tabStop ? 0 : -1}
                onFocus={() => setFocused(file.path)}
                onKeyDown={(event) => moveFocus(event, index)}
                onClick={() => onOpen(file.path)}
              >
                <strong dir="auto">{title}</strong>
                <span dir="auto">{preview?.description ?? (preview?.title ? file.name : '')}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
