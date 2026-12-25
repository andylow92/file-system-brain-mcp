import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BacklinksPanel } from '../BacklinksPanel';
import { SearchDialog } from '../SearchDialog';
import { fetchBacklinks, hybridSearch, searchNotes, semanticSearch } from '../../api/files';

// Mock only the network calls; keep the real `getErrorMessage`.
vi.mock('../../api/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/files')>();
  return {
    ...actual,
    fetchBacklinks: vi.fn(),
    hybridSearch: vi.fn(),
    searchNotes: vi.fn(),
    semanticSearch: vi.fn(),
  };
});

/** A note that others have replaced says so wherever a person finds it. */
describe('replaced notes', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it.each(['Text', 'Semantic', 'Hybrid'])('labels a replaced hit in %s search', async (mode) => {
    const hit = { format: 'markdown' as const, score: 1, snippet: 'Text', line: 1, tags: [] };
    const current = { ...hit, path: 'decisions/postgres.md', name: 'postgres.md' };
    const old = {
      ...hit,
      path: 'decisions/mysql.md',
      name: 'mysql.md',
      supersededBy: ['decisions/postgres.md', 'decisions/cache.md'],
    };
    vi.mocked(searchNotes).mockResolvedValue([current, old]);
    vi.mocked(semanticSearch).mockResolvedValue([
      { ...current, chunkIndex: 0 },
      { ...old, chunkIndex: 0 },
    ]);
    vi.mocked(hybridSearch).mockResolvedValue([
      { ...current, sources: ['text'] },
      { ...old, sources: ['text'] },
    ]);

    render(<SearchDialog open onClose={() => undefined} onSelectFile={() => undefined} />);
    fireEvent.click(screen.getByRole('tab', { name: mode }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'database' } });

    expect(await screen.findByText('Replaced by postgres.md, cache.md')).toBeInTheDocument();
    const [first, second] = within(screen.getByRole('list')).getAllByRole('button');
    expect(first).toHaveTextContent('decisions/postgres.md');
    expect(first).not.toHaveTextContent('Replaced by');
    expect(second).toHaveTextContent('decisions/mysql.md');
    expect(second).toHaveTextContent('Replaced by');
  });

  it('lists the note that replaced this one first among its backlinks', async () => {
    vi.mocked(fetchBacklinks).mockResolvedValue([
      { path: 'a.md', name: 'a.md' },
      { path: 'b.md', name: 'b.md', type: 'related' },
      { path: 'decisions/postgres.md', name: 'postgres.md', type: 'supersedes' },
    ]);
    const onSelectFile = vi.fn();
    render(<BacklinksPanel filePath="decisions/mysql.md" onSelectFile={onSelectFile} />);

    const replacement = await screen.findByRole('button', { name: /^Replaced by postgres\.md/ });
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Replaced by postgres.mddecisions/postgres.md',
      'a.mda.md',
      'b.mdb.md',
    ]);
    fireEvent.click(replacement);
    expect(onSelectFile).toHaveBeenCalledWith('decisions/postgres.md');
  });
});
