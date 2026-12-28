import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PANE_BACKGROUNDS } from '../../html/meta';
import { HTML_PREVIEW_CSP } from '../../html/sandbox';
import { HtmlPreviewPane, HtmlSourcePane } from '../HtmlPreviewPane';

const failBuild = vi.hoisted(() => ({ current: false }));

vi.mock('../../html/sandbox', async () => {
  const actual = await vi.importActual<typeof import('../../html/sandbox')>('../../html/sandbox');
  return {
    ...actual,
    buildSandboxedSrcdoc: (...args: Parameters<typeof actual.buildSandboxedSrcdoc>) => {
      if (failBuild.current) {
        throw new Error('parser unavailable');
      }
      return actual.buildSandboxedSrcdoc(...args);
    },
  };
});

const REPORT = '<html><head><style>h1{color:teal}</style></head><body><h1>Q3</h1></body></html>';

describe('HtmlPreviewPane', () => {
  afterEach(() => {
    cleanup();
    failBuild.current = false;
    vi.unstubAllGlobals();
  });

  it('renders the document in an empty-sandbox frame with the CSP and an accessible title', () => {
    render(<HtmlPreviewPane filePath="reports/q3.html" source={REPORT} />);

    const frame = screen.getByTitle('q3.html — HTML preview');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    const srcdoc = frame.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain(`content="${HTML_PREVIEW_CSP}"`);
    expect(srcdoc).toContain('<h1>Q3</h1>');
    expect(screen.getByText('HTML · read-only · scripts and network disabled')).toBeInTheDocument();
  });

  it('shows metadata as text, updates the frame title and falls back to the file name', () => {
    const source =
      '<title>Q3 &amp; Q4</title><meta name="description" content="&lt;img src=x&gt;">';
    const { rerender } = render(<HtmlPreviewPane filePath="reports/q3.html" source={source} />);
    const frame = screen.getByTitle('Q3 & Q4 — HTML preview');
    expect(screen.getByText('Q3 & Q4')).toBeInTheDocument();
    expect(screen.getByText('<img src=x>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();

    rerender(<HtmlPreviewPane filePath="reports/q3.html" source={REPORT} />);
    expect(screen.getByText('q3.html')).toBeInTheDocument();
    expect(frame).toHaveAttribute('title', 'q3.html — HTML preview');
    expect(screen.queryByText('<img src=x>')).toBeNull();
  });

  it('defaults to Fit and remembers the chosen viewport across reloads and tab switches', () => {
    const preview = <HtmlPreviewPane filePath="report.html" source={REPORT} />;
    const { rerender } = render(preview);
    const button = (name: string) => screen.getByRole('button', { name });
    const frame = screen.getByTitle('report.html — HTML preview');
    expect(button('Fit')).toHaveAttribute('aria-pressed', 'true');
    expect(frame.style.width).toBe('');
    for (const [label, size] of [
      ['Desktop 1280', 1280],
      ['Tablet 768', 768],
      ['Phone 390', 390],
    ] as const) {
      fireEvent.click(button(label));
      expect(button(label)).toHaveAttribute('aria-pressed', 'true');
      expect(button('Fit')).toHaveAttribute('aria-pressed', 'false');
      expect(frame.style.width).toBe(`${size}px`);
    }

    rerender(<HtmlPreviewPane filePath="next.htm" source={undefined} />);
    rerender(<HtmlPreviewPane filePath="next.htm" source="<p>Next</p>" />);
    expect(screen.getByTitle('next.htm — HTML preview').style.width).toBe('390px');
    rerender(<HtmlSourcePane filePath="next.htm" source={REPORT} />);
    rerender(preview);
    expect(button('Phone 390')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('Fit'));
    expect(screen.getByTitle('report.html — HTML preview').style.width).toBe('');
  });

  it('scales a preset wider than the pane to fit, and follows the pane as it resizes', () => {
    let room = 642;
    let resize = () => {};
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      render(<HtmlPreviewPane filePath="q3.html" source={REPORT} />);
      const frame = screen.getByTitle('q3.html — HTML preview');
      expect(frame.style.transform).toBe('');
      expect(screen.queryByText(/^Scaled to/)).toBeNull();

      // 640px of room inside the 1px borders: half of 1280, which stays the layout width.
      fireEvent.click(screen.getByRole('button', { name: 'Desktop 1280' }));
      expect(frame.style.width).toBe('1280px');
      expect(frame.style.transform).toBe('scale(0.5)');
      expect(frame.style.height).toBe('200%');
      expect(screen.getByText('Scaled to 50%')).toBeInTheDocument();

      room = 1600;
      act(() => resize());
      expect(frame.style.width).toBe('1280px');
      expect(frame.style.transform).toBe('');
      expect(frame.parentElement!.style.width).toBe('1282px');
      expect(screen.queryByText(/^Scaled to/)).toBeNull();
    } finally {
      fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
      vi.restoreAllMocks();
    }
  });

  it('explains missing content when the document relies on scripts or web files', () => {
    const { rerender } = render(
      <HtmlPreviewPane filePath="q3.html" source="<canvas></canvas><script>draw()</script>" />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('uses scripts');
    rerender(
      <HtmlPreviewPane
        filePath="q3.html"
        source="<style>@import 'https://example.com/a.css';</style><p>x</p>"
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('files from the web');
    rerender(<HtmlPreviewPane filePath="q3.html" source={REPORT} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('hides full screen when unavailable', () => {
    render(<HtmlPreviewPane filePath="q3.html" source={REPORT} />);
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
  });

  it('requests full screen on the app wrapper and follows browser exits', () => {
    const request = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: request,
    });
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
    try {
      render(<HtmlPreviewPane filePath="q3.html" source={REPORT} />);
      const frame = screen.getByTitle('q3.html — HTML preview');
      const button = screen.getByRole('button', { name: 'Full screen' });
      expect(button.tabIndex).toBe(0);
      fireEvent.click(button);
      const wrapper = frame.closest('.html-pane');
      expect(request.mock.contexts).toEqual([wrapper]);
      expect(frame).not.toHaveAttribute('allowfullscreen');
      expect(frame).not.toHaveAttribute('allow');
      expect(frame).toHaveAttribute('sandbox', '');

      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: wrapper });
      fireEvent(document, new Event('fullscreenchange'));
      expect(button).toHaveAccessibleName('Exit full screen');
      fireEvent.keyDown(button, { key: 'Escape' });
      expect(exit).toHaveBeenCalledOnce();
      Reflect.deleteProperty(document, 'fullscreenElement');
      fireEvent(document, new Event('fullscreenchange'));
      expect(button).toHaveAccessibleName('Full screen');
    } finally {
      Reflect.deleteProperty(Element.prototype, 'requestFullscreen');
      Reflect.deleteProperty(document, 'fullscreenEnabled');
      Reflect.deleteProperty(document, 'fullscreenElement');
      Reflect.deleteProperty(document, 'exitFullscreen');
    }
  });

  it('tints only the frame and caption accent when the colour passes in both themes', () => {
    const supports = vi.fn((_property: string, value: string) => value !== 'bogus');
    vi.stubGlobal('CSS', { supports });
    const preview = (color: string) => (
      <HtmlPreviewPane filePath="q3.html" source={`<meta name="theme-color" content="${color}">`} />
    );
    const { rerender } = render(preview('#777777'));
    const frame = screen.getByTitle('q3.html — HTML preview').parentElement!;
    const summary = screen.getByText('q3.html').parentElement!;
    expect(supports).toHaveBeenCalledWith('color', '#777777');
    expect(frame.style.borderColor).toBe('rgb(119, 119, 119)');
    expect(summary.style.borderInlineStartColor).toBe(frame.style.borderColor);
    expect(frame.closest('.html-pane')).not.toHaveAttribute('style');

    for (const color of [
      '#ffffff',
      '#000000',
      ...PANE_BACKGROUNDS,
      '#77777710',
      'bogus',
      'var(--x)',
    ]) {
      rerender(preview(color));
      expect(frame.style.borderColor).toBe('');
      expect(summary.style.borderInlineStartColor).toBe('');
    }
  });

  it('keeps the preview when a colour cannot be measured', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('Canvas disabled');
    });
    try {
      render(
        <HtmlPreviewPane filePath="q3.html" source='<meta name="theme-color" content="teal">' />,
      );
      expect(screen.getByTitle('q3.html — HTML preview').parentElement!.style.borderColor).toBe('');
      expect(canvas).toHaveBeenCalled();
    } finally {
      canvas.mockRestore();
    }
  });

  it('falls back to a notice plus the raw source when the preview cannot be built', () => {
    failBuild.current = true;
    render(<HtmlPreviewPane filePath="q3.html" source={REPORT} />);

    expect(screen.queryByTitle('q3.html — HTML preview')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'This HTML document could not be previewed (parser unavailable). Showing its source instead.',
    );
    expect(screen.getByText(REPORT)).toBeInTheDocument();
  });

  it('shows a limit notice, leaving the skipped reference behind the same CSP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 413 })),
    );
    render(<HtmlPreviewPane filePath="reports/test.htm" source='<img src="big.png">' />);
    expect(await screen.findByRole('status')).toHaveTextContent('size or request limit');
    const frame = screen.getByTitle('test.htm — HTML preview');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toContain(HTML_PREVIEW_CSP);
    expect(frame.getAttribute('srcdoc')).toContain('src="big.png"');
  });

  it('aborts outstanding asset reads and never shows the old document on a switch', async () => {
    const fetchAsset = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      () => new Promise<Response>(() => {}),
    );
    vi.stubGlobal('fetch', fetchAsset);
    const { rerender } = render(
      <HtmlPreviewPane filePath="a/old.html" source='<img src="a.png">' />,
    );
    expect(fetchAsset.mock.calls[0][0]).toBe('/api/asset?path=a%2Fa.png');
    expect(document.querySelector('iframe')).toBeNull();
    rerender(<HtmlPreviewPane filePath="b/next.htm" source={REPORT} />);
    expect(fetchAsset.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(screen.getByTitle('next.htm — HTML preview').getAttribute('srcdoc')).toContain('Q3');
  });

  it('lists only distinct, existing relative documents as plain path buttons', () => {
    const onNavigate = vi.fn();
    const source = `<base href="https://outside.test/">
      <a href="../one.md#heading">Misleading label</a><a href="../one.md">Duplicate</a>
      <a href="Next%20report.HTML">Next</a><area href="more.htm">
      <a href="missing.md">Missing</a><a href="folder.md">Directory</a>
      <a href="//host/one.md">Host</a><a href="javascript:one.md">Script</a>
      <a href="../../one.md">Traversal</a><a href="../.hidden.md">Hidden</a>
      <a href="/one.md">Absolute</a><a href="#here">Fragment</a>`;
    const tree = [
      { name: 'one.md', path: 'one.md', isDirectory: false },
      {
        name: 'reports',
        path: 'reports',
        isDirectory: true,
        children: [
          { name: 'Next report.HTML', path: 'reports/Next report.HTML', isDirectory: false },
          { name: 'more.htm', path: 'reports/more.htm', isDirectory: false },
          { name: 'folder.md', path: 'reports/folder.md', isDirectory: true },
        ],
      },
    ];
    render(
      <HtmlPreviewPane
        filePath="reports/q3.htm"
        source={source}
        tree={tree}
        onNavigate={onNavigate}
      />,
    );
    const strip = screen.getByRole('navigation', { name: 'Linked documents' });
    expect(Array.from(strip.querySelectorAll('button'), (button) => button.textContent)).toEqual([
      'one.md',
      'reports/Next report.HTML',
      'reports/more.htm',
    ]);
    expect(strip.querySelector('a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'reports/Next report.HTML' }));
    expect(onNavigate).toHaveBeenCalledWith('reports/Next report.HTML');
  });

  it('defaults adaptive documents to Light without inheriting dark mode, toggles Dark without refetching assets, and hides the toggle for single-scheme documents', async () => {
    const adaptive =
      '<style>:root{color-scheme:light dark;background:#fff}@media (prefers-color-scheme:dark){:root{background:#121f2b}}</style>' +
      '<img src="dot.png" alt=""><h1>Guide</h1>';
    const png = new Uint8Array([137, 80, 78, 71]);
    const fetchAsset = vi.fn(
      async () => new Response(png, { headers: { 'content-type': 'image/png' } }),
    );
    vi.stubGlobal('fetch', fetchAsset);
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const { rerender } = render(<HtmlPreviewPane filePath="reports/guide.html" source={REPORT} />);
    // Single-scheme report: no Light/Dark toggle, frame stays on light canvas.
    expect(screen.queryByRole('group', { name: 'Preview theme' })).toBeNull();
    expect(screen.getByTitle('guide.html — HTML preview')).toHaveAttribute('data-scheme', 'light');

    rerender(<HtmlPreviewPane filePath="reports/guide.html" source={adaptive} />);
    const frame = await screen.findByTitle('guide.html — HTML preview');
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    const lightBtn = screen.getByRole('button', { name: 'Light' });
    const darkBtn = screen.getByRole('button', { name: 'Dark' });
    expect(lightBtn).toHaveAttribute('aria-pressed', 'true');
    expect(darkBtn).toHaveAttribute('aria-pressed', 'false');
    expect(frame).toHaveAttribute('data-scheme', 'light');
    expect(frame.getAttribute('srcdoc')).toContain('color-scheme:light;');
    expect(frame.getAttribute('srcdoc')).toContain('@media (prefers-color-scheme:light)');

    fireEvent.click(darkBtn);
    expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
    expect(frame).toHaveAttribute('data-scheme', 'dark');
    expect(frame.getAttribute('srcdoc')).toContain('color-scheme:dark;');
    expect(frame.getAttribute('srcdoc')).toContain('@media (prefers-color-scheme:dark)');
    // Switching scheme must reuse the cached inlined document without re-fetching assets.
    expect(fetchAsset).toHaveBeenCalledTimes(1);

    // Reset session preference for subsequent tests.
    fireEvent.click(lightBtn);
  });

  it('says so when the document is empty', () => {
    render(<HtmlPreviewPane filePath="blank.html" source="   " />);

    expect(screen.getByRole('status')).toHaveTextContent('This HTML document is empty.');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shows a loading state until the source arrives', () => {
    render(<HtmlPreviewPane filePath="q3.html" source={undefined} />);

    expect(screen.getByText('Loading preview…')).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });
});

describe('HtmlSourcePane', () => {
  afterEach(cleanup);

  it('shows the raw source as escaped, read-only text', () => {
    const source = '<script>alert("x")</script><p onclick="y()">hi</p>';
    render(<HtmlSourcePane filePath="q3.html" source={source} />);

    const code = screen.getByText(source);
    expect(code.tagName).toBe('CODE');
    expect(code.closest('pre')).not.toBeNull();
    // Shown as text, never parsed into elements.
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('p[onclick]')).toBeNull();
    expect(screen.getByText('HTML source · read-only')).toBeInTheDocument();
  });
});
