import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { FileNode } from '@repo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sandbox from '../../html/sandbox';
import { FolderGallery } from '../FolderGallery';

function folder(count: number, name = 'Reports'): FileNode {
  return {
    name,
    path: name,
    isDirectory: true,
    children: Array.from({ length: count }, (_, i) => ({
      name: `${i}.html`,
      path: `${name}/${i}.html`,
      isDirectory: false,
      format: 'html',
    })),
  };
}

function report(content = '<h1>Report</h1>') {
  return Response.json({ success: true, data: { format: 'html', content } });
}

class Visibility {
  static current: Visibility;
  observed = new Set<Element>();
  observe = (card: Element) => this.observed.add(card);
  disconnect = vi.fn(() => this.observed.clear());

  constructor(private callback: IntersectionObserverCallback) {
    Visibility.current = this;
  }

  show(cards: Element[], isIntersecting = true, intersectionRatio = isIntersecting ? 1 : 0) {
    const entries = cards.map((target) => {
      expect(this.observed.has(target)).toBe(true);
      return { target, isIntersecting, intersectionRatio } as IntersectionObserverEntry;
    });
    act(() => this.callback(entries, this as unknown as IntersectionObserver));
  }
}

describe('FolderGallery', () => {
  const fetchSource = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', Visibility);
    vi.stubGlobal('fetch', fetchSource);
    fetchSource.mockReset().mockImplementation(async () => report());
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('only reads and builds visible direct HTML children, with inert metadata and filename fallback', async () => {
    const mixed = folder(1);
    mixed.children!.push(
      { name: 'draft.md', path: 'Reports/draft.md', isDirectory: false, format: 'markdown' },
      { name: 'Q & A.HTM', path: 'Reports/Q & A.HTM', isDirectory: false },
      folder(1, 'Reports/nested.html'),
    );
    const build = vi.spyOn(sandbox, 'buildSandboxedSrcdoc');
    fetchSource.mockResolvedValueOnce(
      report(
        '<title>Q &amp; A</title><meta name="description" content="&lt;img src=x&gt;">' +
          '<h1>Visible</h1><script>alert(1)</script>',
      ),
    );
    const open = vi.fn();
    render(<FolderGallery folder={mixed} onOpen={open} onClose={vi.fn()} />);
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    Visibility.current.show(cards, true, 0);
    expect(fetchSource).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();

    Visibility.current.show([cards[1]]);
    const frame = await screen.findByTitle('Q & A — HTML thumbnail');
    expect(fetchSource).toHaveBeenCalledTimes(1);
    expect(fetchSource.mock.calls[0][0]).toBe('/api/file?path=Reports%2FQ%20%26%20A.HTM');
    expect(build).toHaveBeenCalledTimes(1);
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame).toHaveAttribute('tabindex', '-1');
    expect(frame.getAttribute('srcdoc')).toContain(sandbox.HTML_PREVIEW_CSP);
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Visible</h1>');
    expect(frame.getAttribute('srcdoc')).not.toContain('<script>');
    expect(screen.getByText('<img src=x>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    fireEvent.click(within(cards[1]).getByRole('button'));
    expect(open).toHaveBeenCalledWith('Reports/Q & A.HTM');

    Visibility.current.show([cards[1]], false);
    expect(frame).not.toBeInTheDocument();
    Visibility.current.show([cards[0]]);
    expect(await screen.findByTitle('0.html — HTML thumbnail')).toBeInTheDocument();
  });

  it('caps live frames at 24 and promotes a placeholder when a slot is freed', async () => {
    const build = vi.spyOn(sandbox, 'buildSandboxedSrcdoc');
    fetchSource.mockImplementation(async (url) =>
      String(url).endsWith('24.html')
        ? report('<title>Report 25</title><meta name="description" content="Beyond the cap">')
        : report(),
    );
    render(<FolderGallery folder={folder(26)} onOpen={vi.fn()} onClose={vi.fn()} />);
    const cards = screen.getAllByRole('listitem');
    Visibility.current.show(cards);
    await waitFor(() => expect(document.querySelectorAll('iframe')).toHaveLength(24));
    expect(await within(cards[24]).findByText('Report 25')).toBeInTheDocument();
    expect(within(cards[24]).getByText('Beyond the cap')).toBeInTheDocument();
    expect(fetchSource).toHaveBeenCalledTimes(26);
    expect(build).toHaveBeenCalledTimes(24);
    expect(within(cards[24]).getByText('HTML')).toBeInTheDocument();
    Visibility.current.show([cards[0]], false);
    expect(cards[0].querySelector('iframe')).toBeNull();
    expect(await screen.findByTitle('Report 25 — HTML thumbnail')).toBeInTheDocument();
    expect(document.querySelectorAll('iframe')).toHaveLength(24);
    expect(build).toHaveBeenCalledTimes(25);
    expect(cards[25].querySelector('iframe')).toBeNull();
  });

  it('limits concurrent reads, drops queued cards and ignores late replies even after re-entry', async () => {
    const replies: Array<(response: Response) => void> = [];
    fetchSource.mockImplementation(() => new Promise<Response>((resolve) => replies.push(resolve)));
    const build = vi.spyOn(sandbox, 'buildSandboxedSrcdoc');
    const { unmount } = render(
      <FolderGallery folder={folder(7)} onOpen={vi.fn()} onClose={vi.fn()} />,
    );
    const cards = screen.getAllByRole('listitem');
    Visibility.current.show(cards);
    expect(fetchSource).toHaveBeenCalledTimes(4);
    const signal = (index: number) => fetchSource.mock.calls[index][1]?.signal;
    Visibility.current.show([cards[0], cards[4], cards[6]], false);
    expect(signal(0)?.aborted).toBe(true);
    expect(fetchSource).toHaveBeenCalledTimes(5);
    expect(fetchSource.mock.calls[4][0]).toBe('/api/file?path=Reports%2F5.html');
    Visibility.current.show([cards[0]]);
    await act(async () => replies[1](report()));
    expect(fetchSource).toHaveBeenCalledTimes(6);
    expect(fetchSource.mock.calls[5][0]).toBe('/api/file?path=Reports%2F0.html');
    await act(async () => replies[0](report('<title>Stale</title>')));
    expect(build).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Stale')).toBeNull();
    await act(async () => replies[5](report('<title>Fresh</title>')));
    expect(screen.getByText('Fresh')).toBeInTheDocument();
    unmount();
    for (const index of [2, 3, 4]) expect(signal(index)?.aborted).toBe(true);
    expect(Visibility.current.disconnect).toHaveBeenCalledOnce();
  });

  it('cancels the old folder and keeps failed cards usable when switching folders', async () => {
    let finish!: (response: Response) => void;
    fetchSource.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    const open = vi.fn();
    const { rerender } = render(
      <FolderGallery folder={folder(1)} onOpen={open} onClose={vi.fn()} />,
    );
    const old = Visibility.current;
    old.show(screen.getAllByRole('listitem'));
    fetchSource.mockRejectedValueOnce(new Error('File removed'));
    rerender(<FolderGallery folder={folder(26, 'Next')} onOpen={open} onClose={vi.fn()} />);
    expect(old.disconnect).toHaveBeenCalledOnce();
    expect(fetchSource.mock.calls[0][1]?.signal?.aborted).toBe(true);
    Visibility.current.show(screen.getAllByRole('listitem'));
    await act(async () => finish(report('<title>Old report</title>')));
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument();
    expect(await screen.findByTitle('1.html — HTML thumbnail')).toBeInTheDocument();
    // The failed first card must not prevent the 25th card from getting a frame.
    expect(await screen.findByTitle('24.html — HTML thumbnail')).toBeInTheDocument();
    expect(document.querySelectorAll('iframe')).toHaveLength(24);
    expect(screen.queryByText('Old report')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '0.html' }));
    expect(open).toHaveBeenCalledWith('Next/0.html');
    rerender(<FolderGallery folder={folder(0)} onOpen={open} onClose={vi.fn()} />);
    expect(screen.getByText('No HTML documents in this folder.')).toBeInTheDocument();
  });

  it('moves a single tab stop across rows and to the ends without fetching hidden cards', () => {
    render(<FolderGallery folder={folder(4)} onOpen={vi.fn()} onClose={vi.fn()} />);
    const cards = screen.getAllByRole('listitem');
    const buttons = cards.map((card, i) => {
      Object.defineProperty(card, 'offsetTop', { value: i < 2 ? 0 : 200 });
      return within(card).getByRole('button');
    });
    act(() => buttons[0].focus());
    for (const [key, index] of [
      ['ArrowRight', 1],
      ['ArrowDown', 3],
      ['ArrowLeft', 2],
      ['ArrowUp', 0],
      ['End', 3],
      ['Home', 0],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(buttons[index]).toHaveFocus();
      expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[index]]);
    }
    expect(fetchSource).not.toHaveBeenCalled();
  });
});
