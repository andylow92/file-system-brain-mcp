import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { VaultEvent } from '@repo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import * as filesApi from '../api/files';
import type { RemoteFile } from '../api/files';

vi.mock('../api/files', async () => {
  const actual = await vi.importActual<typeof import('../api/files')>('../api/files');

  return {
    ...actual,
    fetchTree: vi.fn(),
    fetchFile: vi.fn(),
    fetchBacklinks: vi.fn(),
    searchNotes: vi.fn(),
    semanticSearch: vi.fn(),
    hybridSearch: vi.fn(),
    renamePath: vi.fn(),
    updateFile: vi.fn(),
  };
});

function renderApp() {
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
}

function readme(content: string): RemoteFile {
  return {
    path: 'README.md',
    content,
    encoding: 'utf-8',
    lastModified: '2026-04-21T00:00:00.000Z',
    etag: content,
    format: 'markdown',
    mimeType: 'text/markdown',
  };
}

function stubEventSource() {
  const sources: FakeEventSource[] = [];
  class FakeEventSource {
    onopen: (() => void) | null = null;
    onmessage: ((message: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      sources.push(this);
    }
    close() {}
  }
  vi.stubGlobal('EventSource', FakeEventSource as unknown as typeof EventSource);
  return {
    send(event: Pick<VaultEvent, 'type' | 'path' | 'source'>) {
      const full: VaultEvent = { actor: 'human', ts: '2026-04-22T00:00:00.000Z', ...event };
      sources.at(-1)?.onmessage?.({ data: JSON.stringify(full) });
    },
  };
}

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(filesApi.fetchBacklinks).mockResolvedValue([]);
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('loads the tree, then renders it and fetches file content when a file is selected', async () => {
    vi.mocked(filesApi.fetchTree).mockResolvedValue([
      {
        name: 'README.md',
        path: 'README.md',
        isDirectory: false,
      },
    ]);

    vi.mocked(filesApi.fetchFile).mockResolvedValue({
      path: 'README.md',
      content: '# Loaded from API',
      encoding: 'utf-8',
      lastModified: '2026-04-21T00:00:00.000Z',
      etag: 'readme-v1',
      format: 'markdown',
      mimeType: 'text/markdown',
    });

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByText('Loading files...')).toBeInTheDocument();

    expect(await screen.findByRole('tree', { name: 'Repository file tree' })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: /README.md/ })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByText('Loading files...')).not.toBeInTheDocument();
      expect(filesApi.fetchTree).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('treeitem', { name: /README.md/ }));

    await waitFor(() => {
      expect(filesApi.fetchFile).toHaveBeenCalledWith('README.md');
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Loaded from API' }),
    ).toBeInTheDocument();
  });

  it('renames a directory and remaps the selected nested file before refreshing file content', async () => {
    vi.mocked(filesApi.fetchTree)
      .mockResolvedValueOnce([
        {
          name: 'docs',
          path: 'docs',
          isDirectory: true,
          children: [
            {
              name: 'note.md',
              path: 'docs/note.md',
              isDirectory: false,
            },
          ],
        },
      ])
      .mockResolvedValueOnce([
        {
          name: 'renamed',
          path: 'renamed',
          isDirectory: true,
          children: [
            {
              name: 'note.md',
              path: 'renamed/note.md',
              isDirectory: false,
            },
          ],
        },
      ]);

    vi.mocked(filesApi.fetchFile).mockImplementation(async (path: string) => {
      if (path === 'docs/note.md') {
        return {
          path,
          content: '# Original',
          encoding: 'utf-8',
          lastModified: '2026-04-21T00:00:00.000Z',
          etag: 'note-v1',
          format: 'markdown',
          mimeType: 'text/markdown',
        };
      }

      if (path === 'renamed/note.md') {
        return {
          path,
          content: '# Renamed',
          encoding: 'utf-8',
          lastModified: '2026-04-22T00:00:00.000Z',
          etag: 'note-v2',
          format: 'markdown',
          mimeType: 'text/markdown',
        };
      }

      throw new Error(`Path does not exist: ${path}`);
    });

    vi.mocked(filesApi.renamePath).mockResolvedValue({
      fromPath: 'docs',
      toPath: 'renamed',
    });

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('treeitem', { name: /note.md/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('treeitem', { name: /note.md/ }));
    await waitFor(() => {
      expect(filesApi.fetchFile).toHaveBeenCalledWith('docs/note.md');
    });

    fireEvent.click(screen.getByRole('treeitem', { name: /docs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(filesApi.renamePath).toHaveBeenCalledWith('docs', 'renamed');
      expect(filesApi.fetchFile).toHaveBeenCalledWith('renamed/note.md');
    });

    expect(vi.mocked(filesApi.fetchFile).mock.calls.at(-1)?.[0]).toBe('renamed/note.md');
  });

  it('keeps rename success when refreshing remapped file returns not found', async () => {
    vi.mocked(filesApi.fetchTree)
      .mockResolvedValueOnce([
        {
          name: 'docs',
          path: 'docs',
          isDirectory: true,
          children: [{ name: 'note.md', path: 'docs/note.md', isDirectory: false }],
        },
      ])
      .mockResolvedValueOnce([
        {
          name: 'renamed',
          path: 'renamed',
          isDirectory: true,
          children: [{ name: 'note.md', path: 'renamed/note.md', isDirectory: false }],
        },
      ]);

    vi.mocked(filesApi.fetchFile).mockImplementation(async (path: string) => {
      if (path === 'docs/note.md') {
        return {
          path,
          content: '# Original',
          encoding: 'utf-8',
          lastModified: '2026-04-21T00:00:00.000Z',
          etag: 'note-v1',
          format: 'markdown',
          mimeType: 'text/markdown',
        };
      }

      throw new Error('Path does not exist.');
    });

    vi.mocked(filesApi.renamePath).mockResolvedValue({
      fromPath: 'docs',
      toPath: 'renamed',
    });

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('treeitem', { name: /note.md/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('treeitem', { name: /note.md/ }));
    await waitFor(() => expect(filesApi.fetchFile).toHaveBeenCalledWith('docs/note.md'));

    fireEvent.click(screen.getByRole('treeitem', { name: /docs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Renamed to renamed.')).toBeInTheDocument();
    expect(await screen.findByRole('treeitem', { name: /renamed/ })).toBeInTheDocument();
    expect(
      await screen.findByRole('dialog', { name: 'Rename completed with warning' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Moved successfully, but could not refresh "renamed\/note.md"/),
    ).toBeInTheDocument();
  });

  it('keeps text typed while a save is in flight as an unsaved edit of the saved file', async () => {
    const readme = (content: string, etag: string): RemoteFile => ({
      path: 'README.md',
      content,
      encoding: 'utf-8',
      lastModified: '2026-04-21T00:00:00.000Z',
      etag,
      format: 'markdown',
      mimeType: 'text/markdown',
    });
    vi.mocked(filesApi.fetchTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', isDirectory: false },
    ]);
    vi.mocked(filesApi.fetchFile).mockResolvedValue(readme('# Original', 'readme-v1'));
    let finishSave!: (file: RemoteFile) => void;
    vi.mocked(filesApi.updateFile).mockReturnValueOnce(
      new Promise((resolve) => (finishSave = resolve)),
    );

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('treeitem', { name: /README.md/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    const editor = await screen.findByRole('textbox', { name: 'Markdown source' });
    await waitFor(() => expect(editor).toHaveValue('# Original'));

    fireEvent.change(editor, { target: { value: '# First edit' } });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(filesApi.updateFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ content: '# First edit', etag: 'readme-v1' }),
    );
    fireEvent.change(editor, { target: { value: '# Second edit' } });

    const saved = readme('# First edit', 'readme-v2');
    vi.mocked(filesApi.fetchFile).mockResolvedValue(saved);
    await act(async () => finishSave(saved));
    // Let the refresh that follows a save finish: it must not drop the draft either.
    await waitFor(() => expect(filesApi.fetchTree).toHaveBeenCalledTimes(2));
    await act(async () => {});

    expect(editor).toHaveValue('# Second edit');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    // The kept draft saves on top of the version just written, and is then clean.
    vi.mocked(filesApi.updateFile).mockResolvedValueOnce(readme('# Second edit', 'readme-v3'));
    vi.mocked(filesApi.fetchFile).mockResolvedValue(readme('# Second edit', 'readme-v3'));
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(filesApi.updateFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ content: '# Second edit', etag: 'readme-v2' }),
    );
    expect(await screen.findByText('All changes saved')).toBeInTheDocument();
    expect(editor).toHaveValue('# Second edit');
  });

  it('surfaces an error dialog when the Cmd/Ctrl+S shortcut fails to save', async () => {
    vi.mocked(filesApi.fetchTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', isDirectory: false },
    ]);

    vi.mocked(filesApi.fetchFile).mockResolvedValue({
      path: 'README.md',
      content: '# Original',
      encoding: 'utf-8',
      lastModified: '2026-04-21T00:00:00.000Z',
      etag: 'readme-v1',
      format: 'markdown',
      mimeType: 'text/markdown',
    });

    vi.mocked(filesApi.updateFile).mockRejectedValue(new Error('Network error'));

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('treeitem', { name: /README.md/ }));
    await waitFor(() => expect(filesApi.fetchFile).toHaveBeenCalledWith('README.md'));

    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Markdown source' }), {
      target: { value: '# Original\nedited' },
    });

    fireEvent.keyDown(window, { key: 's', ctrlKey: true });

    expect(filesApi.updateFile).toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: 'Could not save file' })).toBeInTheDocument();
    expect(screen.getByText('Network error')).toBeInTheDocument();
  });

  it('never calls a note empty while it is still loading', async () => {
    vi.mocked(filesApi.fetchTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', isDirectory: false },
    ]);
    let finish!: (file: RemoteFile) => void;
    vi.mocked(filesApi.fetchFile).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderApp();

    fireEvent.click(await screen.findByRole('treeitem', { name: /README.md/ }));
    expect(await screen.findByText('Loading preview…')).toBeInTheDocument();
    expect(screen.queryByText('This file has no content yet.')).not.toBeInTheDocument();

    finish(readme('# Loaded'));
    expect(await screen.findByRole('heading', { name: 'Loaded' })).toBeInTheDocument();
  });

  it('opens search from the sidebar and returns focus to the button', async () => {
    vi.mocked(filesApi.fetchTree).mockResolvedValue([]);
    renderApp();

    const button = await screen.findByRole('button', { name: 'Search notes' });
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('textbox'), { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  describe('saving with the live layer on', () => {
    /** Edits README.md, starts a save that hasn't answered, and echoes an event. */
    async function saveWithEventFirst(onDisk: string) {
      const events = stubEventSource();
      vi.mocked(filesApi.fetchTree).mockResolvedValue([
        { name: 'README.md', path: 'README.md', isDirectory: false },
      ]);
      vi.mocked(filesApi.fetchFile).mockResolvedValue(readme('# Original'));
      let finishSave!: (file: RemoteFile) => void;
      vi.mocked(filesApi.updateFile).mockReturnValue(
        new Promise((resolve) => (finishSave = resolve)),
      );
      renderApp();

      fireEvent.click(await screen.findByRole('treeitem', { name: /README.md/ }));
      await screen.findByRole('heading', { name: 'Original' });
      fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
      fireEvent.change(await screen.findByRole('textbox', { name: 'Markdown source' }), {
        target: { value: '# Mine' },
      });
      fireEvent.keyDown(window, { key: 's', ctrlKey: true });

      vi.mocked(filesApi.fetchFile).mockClear().mockResolvedValue(readme(onDisk));
      act(() => events.send({ type: 'updated', path: 'README.md', source: 'api' }));
      await waitFor(() => expect(filesApi.fetchFile).toHaveBeenCalled());
      await act(async () => finishSave(readme('# Mine')));
    }

    it("doesn't mistake the save's own event for a change by someone else", async () => {
      await saveWithEventFirst('# Mine');
      expect(await screen.findByText('All changes saved')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('still asks when the file really changed underneath', async () => {
      await saveWithEventFirst('# Theirs');
      expect(
        await screen.findByRole('dialog', { name: 'File changed on disk' }),
      ).toBeInTheDocument();
    });
  });

  describe('html documents', () => {
    const REPORT_V1 =
      '<!DOCTYPE html><html><head><style>h1 { color: teal; }</style></head>' +
      '<body><h1>Quarterly report</h1><script>alert(1)</script></body></html>';

    function remote(path: string, content: string, format: 'markdown' | 'html'): RemoteFile {
      return {
        path,
        content,
        encoding: 'utf-8',
        lastModified: '2026-04-21T00:00:00.000Z',
        etag: `${path}-etag`,
        format,
        mimeType: format === 'html' ? 'text/html' : 'text/markdown',
      };
    }

    function mockVault(htmlContent = () => REPORT_V1) {
      vi.mocked(filesApi.fetchTree).mockResolvedValue([
        { name: 'README.md', path: 'README.md', isDirectory: false, format: 'markdown' },
        { name: 'report.html', path: 'report.html', isDirectory: false, format: 'html' },
      ]);
      vi.mocked(filesApi.fetchFile).mockImplementation(async (path: string) =>
        path === 'report.html'
          ? remote(path, htmlContent(), 'html')
          : remote(path, '# Loaded from API', 'markdown'),
      );
    }

    it('switches galleries from the tree and opens a card in Preview even from Source', async () => {
      vi.mocked(filesApi.fetchTree).mockResolvedValue([
        { name: 'first.html', path: 'first.html', isDirectory: false, format: 'html' },
        ...['Reports', 'Archive'].map((name) => ({
          name,
          path: name,
          isDirectory: true,
          children: [{ name: 'index.htm', path: `${name}/index.htm`, isDirectory: false }],
        })),
      ]);
      vi.mocked(filesApi.fetchFile).mockImplementation(async (path) =>
        remote(path, `<title>${path}</title>`, 'html'),
      );
      renderApp();
      fireEvent.click(await screen.findByRole('treeitem', { name: /first\.html/ }));
      await screen.findByTitle('first.html — HTML preview');
      fireEvent.click(screen.getByRole('tab', { name: 'Source' }));
      const reports = screen.getByRole('treeitem', { name: 'Reports' });
      fireEvent.keyDown(reports, { key: 'Enter' });
      expect(reports).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('treeitem', { name: 'Archive' }));
      expect(screen.getByRole('heading', { name: 'Archive' })).toBeInTheDocument();
      expect(filesApi.fetchFile).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'index.htm' }));
      expect(await screen.findByTitle('Archive/index.htm — HTML preview')).toHaveAttribute(
        'sandbox',
        '',
      );
      expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByRole('region', { name: 'HTML gallery' })).toBeNull();
      expect(filesApi.fetchFile).toHaveBeenLastCalledWith('Archive/index.htm');
    });

    it('keeps the draft while browsing folders and respects cancelled card navigation', async () => {
      vi.mocked(filesApi.fetchTree).mockResolvedValue([
        { name: 'note.md', path: 'note.md', isDirectory: false },
        {
          name: 'Reports',
          path: 'Reports',
          isDirectory: true,
          children: [{ name: 'q3.html', path: 'Reports/q3.html', isDirectory: false }],
        },
      ]);
      vi.mocked(filesApi.fetchFile).mockResolvedValue(remote('note.md', '# Saved', 'markdown'));
      renderApp();
      fireEvent.click(await screen.findByRole('treeitem', { name: 'note.md' }));
      fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
      const editor = await screen.findByRole('textbox', { name: 'Markdown source' });
      await waitFor(() => expect(editor).toHaveValue('# Saved'));
      fireEvent.change(editor, { target: { value: '# Draft' } });
      fireEvent.click(screen.getByRole('treeitem', { name: 'Reports' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'q3.html' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
      expect(filesApi.fetchFile).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Back to viewer' }));
      expect(await screen.findByRole('textbox', { name: 'Markdown source' })).toHaveValue(
        '# Draft',
      );
    });

    it.each(['Text', 'Semantic', 'Hybrid'])(
      'opens a badged HTML result from %s search',
      async (mode) => {
        mockVault();
        const hit = {
          path: 'report.html',
          format: 'html' as const,
          name: 'report.html',
          snippet: 'Quarterly report',
          tags: [],
          score: 1,
          line: 1,
        };
        vi.mocked(filesApi.searchNotes).mockResolvedValue([hit]);
        vi.mocked(filesApi.semanticSearch).mockResolvedValue([{ ...hit, chunkIndex: 0 }]);
        vi.mocked(filesApi.hybridSearch).mockResolvedValue([
          { ...hit, sources: ['text', 'semantic'] },
        ]);
        renderApp();
        fireEvent.click(await screen.findByRole('treeitem', { name: /report\.html/ }));
        await screen.findByTitle('report.html — HTML preview');
        fireEvent.click(screen.getByRole('tab', { name: 'Source' }));
        expect(screen.queryByTitle('report.html — HTML preview')).not.toBeInTheDocument();
        fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
        const dialog = within(screen.getByRole('dialog', { name: 'Search notes' }));
        fireEvent.click(dialog.getByRole('tab', { name: mode }));
        fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'quarterly' } });
        const result = await dialog.findByRole('button', { name: /report\.html.*HTML/ });
        expect(result.querySelector('.tree-badge')).toHaveTextContent('HTML');
        fireEvent.click(result);
        const frame = await screen.findByTitle('report.html — HTML preview');
        expect(frame).toHaveAttribute('sandbox', '');
        expect(frame.getAttribute('srcdoc')).toContain('Quarterly report');
        expect(screen.queryByRole('dialog', { name: 'Search notes' })).not.toBeInTheDocument();
      },
    );

    it.each(['reports/q3.html', 'Q3 results'])(
      'opens the sandboxed HTML preview from the wikilink "%s" and follows its backlink',
      async (label) => {
        const report = 'reports/q3.html';
        const note = '[[reports/q3.html]] [[reports/q3.html|Q3 results]] [[q3]]';
        vi.mocked(filesApi.fetchTree).mockResolvedValue([
          { name: 'index.md', path: 'index.md', isDirectory: false, format: 'markdown' },
          {
            name: 'reports',
            path: 'reports',
            isDirectory: true,
            children: [{ name: 'q3.html', path: report, isDirectory: false, format: 'html' }],
          },
        ]);
        vi.mocked(filesApi.fetchFile).mockImplementation(async (path) =>
          path === report ? remote(path, REPORT_V1, 'html') : remote(path, note, 'markdown'),
        );
        vi.mocked(filesApi.fetchBacklinks).mockImplementation(async (path) =>
          path === report ? [{ name: 'index.md', path: 'index.md' }] : [],
        );
        renderApp();
        fireEvent.click(await screen.findByRole('treeitem', { name: /index\.md/ }));
        const bare = await screen.findByRole('link', { name: 'q3' });
        expect(bare).toHaveClass('wikilink--unresolved');
        fireEvent.click(bare);
        expect(filesApi.fetchFile).not.toHaveBeenCalledWith(report);
        fireEvent.click(screen.getByRole('link', { name: label }));
        const frame = await screen.findByTitle('q3.html — HTML preview');
        expect(frame).toHaveAttribute('sandbox', '');
        expect(frame.getAttribute('srcdoc')).toContain('Quarterly report');
        expect(filesApi.fetchFile).toHaveBeenCalledWith(report);
        const panel = within(screen.getByRole('region', { name: 'Backlinks' }));
        fireEvent.click(await panel.findByRole('button', { name: /index\.md/ }));
        await waitFor(() => {
          expect(screen.queryByTitle('q3.html — HTML preview')).not.toBeInTheDocument();
          expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
          expect(filesApi.fetchFile).toHaveBeenLastCalledWith('index.md');
        });
      },
    );

    it('opens read-only: sandboxed preview and raw source, editing unavailable, then back to markdown', async () => {
      mockVault();
      renderApp();

      fireEvent.click(await screen.findByRole('treeitem', { name: /report\.html/ }));

      const frame = await screen.findByTitle('report.html — HTML preview');
      expect(frame.getAttribute('sandbox')).toBe('');
      expect(frame.getAttribute('srcdoc')).toContain('<h1>Quarterly report</h1>');
      expect(frame.getAttribute('srcdoc')).not.toContain('<script>');
      const panel = screen.getByRole('region', { name: 'Backlinks' });
      expect(await within(panel).findByText('No notes link here yet.')).toBeInTheDocument();
      expect(filesApi.fetchBacklinks).toHaveBeenCalledWith('report.html');
      expect(screen.getByText('Read-only', { selector: '.topbar-status' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();

      // Edit is visibly unavailable and cannot be entered.
      const editTab = screen.getByRole('tab', { name: 'Edit' });
      expect(editTab).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(editTab);
      expect(screen.queryByRole('textbox', { name: 'Markdown source' })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');

      // Source shows the verbatim text.
      fireEvent.click(screen.getByRole('tab', { name: 'Source' }));
      expect(screen.getByText(REPORT_V1)).toBeInTheDocument();

      // Back to markdown: rendered preview, no Source tab, editing works again.
      fireEvent.click(screen.getByRole('treeitem', { name: /README\.md/ }));
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Loaded from API' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Source' })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');
      const markdownEdit = screen.getByRole('tab', { name: 'Edit' });
      expect(markdownEdit).not.toHaveAttribute('aria-disabled');
      fireEvent.click(markdownEdit);
      expect(await screen.findByRole('textbox', { name: 'Markdown source' })).toHaveValue(
        '# Loaded from API',
      );
    });

    it('opens a linked note from the app strip below an HTML report', async () => {
      mockVault(() => '<a href="./README.md#topic" target="_self">Read the note</a>');
      renderApp();
      fireEvent.click(await screen.findByRole('treeitem', { name: /report\.html/ }));
      const strip = await screen.findByRole('navigation', { name: 'Linked documents' });
      fireEvent.click(strip.querySelector('button')!);
      expect(await screen.findByRole('heading', { name: 'Loaded from API' })).toBeInTheDocument();
      expect(screen.queryByTitle('report.html — HTML preview')).not.toBeInTheDocument();
    });

    it('never shows the markdown editor for an html document, even while it loads', async () => {
      mockVault();
      renderApp();

      fireEvent.click(await screen.findByRole('treeitem', { name: /README\.md/ }));
      fireEvent.click(await screen.findByRole('tab', { name: 'Edit' }));
      expect(await screen.findByRole('textbox', { name: 'Markdown source' })).toBeInTheDocument();

      let resolveHtml: (file: RemoteFile) => void = () => {};
      vi.mocked(filesApi.fetchFile).mockImplementationOnce(
        () => new Promise<RemoteFile>((resolve) => (resolveHtml = resolve)),
      );
      fireEvent.click(screen.getByRole('treeitem', { name: /report\.html/ }));

      expect(screen.queryByRole('textbox', { name: 'Markdown source' })).not.toBeInTheDocument();
      expect(screen.getByText('Loading preview…')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-disabled', 'true');

      await act(async () => resolveHtml(remote('report.html', REPORT_V1, 'html')));
      expect(await screen.findByTitle('report.html — HTML preview')).toBeInTheDocument();
    });

    it('refreshes the open preview when the html file changes on disk', async () => {
      const events = stubEventSource();
      let html = REPORT_V1;
      mockVault(() => html);
      renderApp();

      fireEvent.click(await screen.findByRole('treeitem', { name: /report\.html/ }));
      const frame = await screen.findByTitle('report.html — HTML preview');
      expect(frame.getAttribute('srcdoc')).toContain('Quarterly report');

      html = REPORT_V1.replace('Quarterly report', 'Revised report');
      act(() => events.send({ type: 'updated', path: 'report.html', source: 'watch' }));

      await waitFor(() =>
        expect(screen.getByTitle('report.html — HTML preview').getAttribute('srcdoc')).toContain(
          'Revised report',
        ),
      );
      expect(
        vi.mocked(filesApi.fetchFile).mock.calls.filter(([p]) => p === 'report.html'),
      ).toHaveLength(2);
    });
  });
});
