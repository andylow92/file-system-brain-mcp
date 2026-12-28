import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FileNode } from '@repo/shared';
import { inlineAssets } from '../html/assets';
import { blockedContentNotice, findBlockedContent } from '../html/blocked';
import { extractHtmlMeta, previewTint } from '../html/meta';
import { HtmlLinksStrip } from './HtmlLinksStrip';
import {
  buildSandboxedSrcdoc,
  hasAdaptiveColorScheme,
  HTML_PREVIEW_SANDBOX,
} from '../html/sandbox';
import { usePrefersDark } from '../html/usePrefersDark';

interface HtmlPaneProps {
  filePath: string | null;
  /** The document's verbatim source; `undefined` while it is still loading. */
  source: string | undefined;
}

interface PreviewProps extends HtmlPaneProps {
  tree?: FileNode[];
  onNavigate?: (path: string) => void;
}

type PreviewScheme = 'light' | 'dark';

const SCHEMES: ReadonlyArray<{ label: string; value: PreviewScheme }> = [
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
];

const WIDTHS = [
  { label: 'Fit', width: 0 },
  { label: 'Desktop 1280', width: 1280 },
  { label: 'Tablet 768', width: 768 },
  { label: 'Phone 390', width: 390 },
];

/** `.html-pane__frame` draws a 1px border on each side, outside the preset width. */
const FRAME_BORDERS = 2;

// The tab panel unmounts on a switch to Source. Keep the last choices for
// newly opened previews without writing preferences into the vault or storage.
let lastWidth = 0;
let lastScheme: PreviewScheme = 'light';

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

function buildPreview(
  source: string,
  colorScheme: PreviewScheme,
  hostDark: boolean,
  assets?: { doc?: Document; limited?: boolean },
) {
  try {
    const doc = assets?.doc
      ? (assets.doc.cloneNode(true) as Document)
      : new DOMParser().parseFromString(source, 'text/html');
    const meta = extractHtmlMeta(doc);
    const hrefs = Array.from(
      doc.querySelectorAll('a, area'),
      (link) => link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '',
    );
    const blocked = blockedContentNotice(findBlockedContent(doc));
    const adaptive = hasAdaptiveColorScheme(doc);
    const srcdoc = buildSandboxedSrcdoc(
      source,
      { parseFromString: () => doc },
      { colorScheme, hostDark },
    );
    return {
      srcdoc,
      hrefs,
      meta,
      blocked,
      adaptive,
      tint: previewTint(meta.themeColor),
      limited: assets?.limited,
    };
  } catch (error: unknown) {
    return { srcdoc: null, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

function usePreview(
  source: string | undefined,
  filePath: string | null,
  scheme: PreviewScheme,
  hostDark: boolean,
) {
  // Keep self-contained previews synchronous. Never mount a provisional frame
  // with unresolved references while the app is fetching a report's assets.
  const input = useMemo(() => {
    if (!source?.trim() || !filePath) return { empty: true as const };
    if (!/<(?:img|image|source|link)\b|url\(|\sstyle\s*=/i.test(source)) {
      return { sync: true as const, source };
    }
    return { sync: false as const, source, filePath };
  }, [source, filePath]);
  const [ready, setReady] = useState<{
    input: typeof input;
    assets?: { doc?: Document; limited?: boolean };
  }>();

  useEffect(() => {
    if (input.empty || input.sync) return;
    const controller = new AbortController();
    const { signal } = controller;
    void inlineAssets(input.source, input.filePath, (path) =>
      fetch('/api/asset?path=' + encodeURIComponent(path), { signal, redirect: 'error' }),
    ).then(
      (assets) => {
        if (!signal.aborted) setReady({ input, assets });
      },
      () => {
        if (!signal.aborted) setReady({ input, assets: undefined });
      },
    );
    return () => controller.abort();
  }, [input]);

  return useMemo(() => {
    if (input.empty) return { srcdoc: null, error: null };
    if (input.sync) return buildPreview(input.source, scheme, hostDark);
    if (ready?.input !== input) return null;
    return buildPreview(input.source, scheme, hostDark, ready.assets);
  }, [input, ready, scheme, hostDark]);
}

/** Shrink a preset wider than the pane until it fits, so no edge is ever cropped.
 * Only the painting scales: the document still lays out at the preset's width. */
function useFitScale(viewport: HTMLElement | null, width: number): number {
  const [room, setRoom] = useState(Infinity);

  // Measure before the first paint, then follow the pane (sidebar, full screen…).
  useLayoutEffect(() => {
    if (!viewport || typeof ResizeObserver === 'undefined') return;
    setRoom(viewport.clientWidth);
    const observer = new ResizeObserver(() => setRoom(viewport.clientWidth));
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [viewport]);

  return width && room > FRAME_BORDERS ? Math.min(1, (room - FRAME_BORDERS) / width) : 1;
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
  const [scheme, setScheme] = useState<PreviewScheme>(() => lastScheme);
  const hostDark = usePrefersDark();
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const scale = useFitScale(viewport, width);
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

  const built = usePreview(source, filePath, scheme, hostDark);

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
  const effectiveScheme: PreviewScheme = built.adaptive ? scheme : 'light';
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
          <strong dir="auto" title={title}>
            {title}
          </strong>
          <span>HTML · read-only · scripts and network disabled</span>
          {built.meta.description && (
            <span className="html-pane__description" dir="auto" title={built.meta.description}>
              {built.meta.description}
            </span>
          )}
        </div>
        <div className="html-pane__actions">
          {scale < 1 && (
            <span className="html-pane__scale">Scaled to {Math.round(scale * 100)}%</span>
          )}
          {built.adaptive && (
            <div className="html-pane__schemes" role="group" aria-label="Preview theme">
              {SCHEMES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="toolbar-btn"
                  aria-pressed={scheme === option.value}
                  onClick={() => {
                    lastScheme = option.value;
                    setScheme(option.value);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          <div className="html-pane__widths" role="group" aria-label="Preview width">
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
      </div>
      {built.blocked && (
        <p className="html-pane__blocked" role="status">
          {built.blocked}
        </p>
      )}
      {built.limited && (
        <p className="html-pane__notice" role="status">
          Some assets were skipped because the preview reached its size or request limit.
        </p>
      )}
      <div className="html-pane__viewport" ref={setViewport}>
        {/* The border sits on an unscaled box, so it stays crisp at any scale. */}
        <div
          className="html-pane__frame"
          style={{
            width: width && scale === 1 ? width + FRAME_BORDERS : undefined,
            borderColor: built.tint,
          }}
        >
          <iframe
            className="html-preview-frame"
            data-scheme={effectiveScheme}
            title={`${title} — HTML preview`}
            style={{
              width: width || undefined,
              ...(scale < 1 && { height: `${100 / scale}%`, transform: `scale(${scale})` }),
            }}
            sandbox={HTML_PREVIEW_SANDBOX}
            srcDoc={built.srcdoc}
            referrerPolicy="no-referrer"
          />
        </div>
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
