import { useEffect, useMemo, useRef, useState } from 'react';
import type { FileNode } from '@repo/shared';
import { inlineAssets } from '../html/assets';
import { extractHtmlMeta, previewTint } from '../html/meta';
import { HtmlLinksStrip } from './HtmlLinksStrip';
import { buildSandboxedSrcdoc, HTML_PREVIEW_SANDBOX } from '../html/sandbox';

interface HtmlPaneProps {
  filePath: string | null;
  /** The document's verbatim source; `undefined` while it is still loading. */
  source: string | undefined;
}

interface PreviewProps extends HtmlPaneProps {
  tree?: FileNode[];
  onNavigate?: (path: string) => void;
}

const WIDTHS = [
  { label: 'Fit', width: 0 },
  { label: 'Desktop 1280', width: 1280 },
  { label: 'Tablet 768', width: 768 },
  { label: 'Phone 390', width: 390 },
];

// The tab panel unmounts on a switch to Source. Keep the last choice for
// newly opened previews without writing preferences into the vault or storage.
let lastWidth = 0;

function fileName(filePath: string): string {
  return filePath.split('/').pop() ?? filePath;
}

/** Read-only raw source, escaped by React — never parsed or rendered. */
function SourceBlock({ source }: { source: string }) {
  return (
    <pre className="html-source">
      <code>{source}</code>
    </pre>
  );
}

function buildPreview(source: string, assets?: Awaited<ReturnType<typeof inlineAssets>>) {
  try {
    const doc = assets?.doc ?? new DOMParser().parseFromString(source, 'text/html');
    const meta = extractHtmlMeta(doc);
    const hrefs = Array.from(
      doc.querySelectorAll('a, area'),
      (link) => link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '',
    );
    const srcdoc = buildSandboxedSrcdoc(source, { parseFromString: () => doc });
    return { srcdoc, hrefs, meta, tint: previewTint(meta.themeColor), limited: assets?.limited };
  } catch (error: unknown) {
    return { srcdoc: null, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

function usePreview(source: string | undefined, filePath: string | null) {
  // Keep self-contained previews synchronous. Never mount a provisional frame
  // with unresolved references while the app is fetching a report's assets.
  const input = useMemo(() => {
    if (!source?.trim() || !filePath) return { built: { srcdoc: null, error: null } };
    if (!/<(?:img|image|source|link)\b|url\(|\sstyle\s*=/i.test(source)) {
      return { built: buildPreview(source) };
    }
    return { source, filePath };
  }, [source, filePath]);
  const [ready, setReady] = useState<{
    input: typeof input;
    built: ReturnType<typeof buildPreview>;
  }>();

  useEffect(() => {
    if (input.built) return;
    const controller = new AbortController();
    const { signal } = controller;
    void inlineAssets(input.source, input.filePath, (path) =>
      fetch('/api/asset?path=' + encodeURIComponent(path), { signal, redirect: 'error' }),
    ).then(
      (assets) => {
        if (!signal.aborted) setReady({ input, built: buildPreview(input.source, assets) });
      },
      () => {
        if (!signal.aborted) setReady({ input, built: buildPreview(input.source) });
      },
    );
    return () => controller.abort();
  }, [input]);

  return input.built ?? (ready?.input === input ? ready.built : null);
}

/**
 * Renders a read-only HTML document with its own design, isolated from the app
 * in a sandboxed, opaque-origin frame (see `html/sandbox.ts` for the security
 * model). The document's CSS can never reach the app, and vice versa. If the
 * preview can't be built — or there is nothing to show — the raw source stays
 * available instead.
 */
export function HtmlPreviewPane({ filePath, source, tree, onNavigate }: PreviewProps) {
  const pane = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => lastWidth);
  const [fullscreen, setFullscreen] = useState(false);
  const canFullscreen =
    document.fullscreenEnabled !== false &&
    typeof HTMLElement.prototype.requestFullscreen === 'function';

  useEffect(() => {
    function syncFullscreen() {
      setFullscreen(!!pane.current && document.fullscreenElement === pane.current);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === pane.current) {
        await document.exitFullscreen();
      } else {
        await pane.current?.requestFullscreen();
      }
    } catch {
      // The browser may deny a request. Only fullscreenchange updates the UI.
    }
  }

  const built = usePreview(source, filePath);

  if (!filePath) {
    return <p className="empty-state">Select a document to preview.</p>;
  }

  if (source === undefined || !built) {
    return <p className="empty-state is-loading">Loading preview…</p>;
  }

  if (!built.srcdoc) {
    return (
      <div className="html-pane">
        <p className="html-pane__notice" role="status">
          {built.error
            ? `This HTML document could not be previewed (${built.error}). Showing its source instead.`
            : 'This HTML document is empty.'}
        </p>
        {source ? <SourceBlock source={source} /> : null}
      </div>
    );
  }

  const title = built.meta.title ?? fileName(filePath);
  return (
    <div
      className="html-pane html-pane--preview"
      ref={pane}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && document.fullscreenElement === event.currentTarget) {
          void toggleFullscreen();
        }
      }}
    >
      <div className="html-pane__caption">
        <div className="html-pane__summary" style={{ borderInlineStartColor: built.tint }}>
          <strong dir="auto">{title}</strong>
          {built.meta.description && <span dir="auto">{built.meta.description}</span>}
          <span>HTML · read-only · scripts and network disabled</span>
        </div>
        <div className="html-pane__controls" role="group" aria-label="Preview width">
          {WIDTHS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="toolbar-btn"
              aria-pressed={width === preset.width}
              onClick={() => {
                lastWidth = preset.width;
                setWidth(preset.width);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
        {canFullscreen && (
          <button type="button" className="toolbar-btn" onClick={toggleFullscreen}>
            {fullscreen ? 'Exit full screen' : 'Full screen'}
          </button>
        )}
      </div>
      {built.limited && (
        <p className="html-pane__notice" role="status">
          Some assets were skipped because the preview reached its size or request limit.
        </p>
      )}
      <div className="html-pane__viewport">
        <iframe
          className="html-preview-frame"
          title={`${title} — HTML preview`}
          style={{ width: width || undefined, borderColor: built.tint }}
          sandbox={HTML_PREVIEW_SANDBOX}
          srcDoc={built.srcdoc}
          referrerPolicy="no-referrer"
        />
      </div>
      {tree && onNavigate && (
        <HtmlLinksStrip
          hrefs={built.hrefs}
          filePath={filePath}
          tree={tree}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}

/** The Source tab for an HTML document: its raw text, read-only. */
export function HtmlSourcePane({ filePath, source }: HtmlPaneProps) {
  if (!filePath) {
    return <p className="empty-state">Select a document to view its source.</p>;
  }

  if (source === undefined) {
    return <p className="empty-state is-loading">Loading source…</p>;
  }

  return (
    <div className="html-pane">
      <p className="html-pane__caption">HTML source · read-only</p>
      {source ? (
        <SourceBlock source={source} />
      ) : (
        <p className="empty-state">This HTML document is empty.</p>
      )}
    </div>
  );
}
