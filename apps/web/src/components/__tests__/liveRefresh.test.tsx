import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry, EditProposal } from '@repo/shared';
import { ActivityPanel } from '../ActivityPanel';
import { BacklinksPanel } from '../BacklinksPanel';
import { ReviewPanel } from '../ReviewPanel';
import { fetchAudit, fetchBacklinks, fetchFile, fetchProposals } from '../../api/files';
import type { RemoteFile } from '../../api/files';

vi.mock('../../api/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/files')>();
  return {
    ...actual,
    fetchAudit: vi.fn(),
    fetchBacklinks: vi.fn(),
    fetchFile: vi.fn(),
    fetchProposals: vi.fn(),
  };
});

const onSelectFile = vi.fn();
const entry = (path: string): AuditEntry => ({
  ts: '2026-06-06T00:00:00.000Z',
  actor: 'human',
  action: 'update',
  path,
});
const file = (content: string) => ({ path: 'note.md', content }) as RemoteFile;

/** Panels re-fetch on every vault change; what's on screen must not blink. */
describe('panels during a live refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('Activity keeps its list until the new one arrives', async () => {
    let finish!: (entries: AuditEntry[]) => void;
    vi.mocked(fetchAudit)
      .mockResolvedValueOnce([entry('first.md')])
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    const { rerender } = render(<ActivityPanel refreshKey={0} onSelectFile={onSelectFile} />);
    expect(screen.getByText('Loading activity…')).toBeInTheDocument();
    await screen.findByText('first.md');

    rerender(<ActivityPanel refreshKey={1} onSelectFile={onSelectFile} />);
    expect(fetchAudit).toHaveBeenCalledTimes(2);
    expect(screen.getByText('first.md')).toBeInTheDocument();

    finish([entry('second.md')]);
    expect(await screen.findByText('second.md')).toBeInTheDocument();
    expect(screen.queryByText('first.md')).not.toBeInTheDocument();
  });

  it('Review keeps its cards, and re-reads the current file behind them', async () => {
    const proposal: EditProposal = {
      id: 'p1',
      ts: '2026-06-06T00:00:00.000Z',
      actor: 'agent:test',
      action: 'update',
      path: 'note.md',
      content: 'proposed',
      status: 'pending',
    };
    vi.mocked(fetchProposals)
      .mockResolvedValueOnce([proposal])
      .mockReturnValueOnce(new Promise(() => {}));
    vi.mocked(fetchFile)
      .mockResolvedValueOnce(file('old text'))
      .mockResolvedValueOnce(file('new text'));

    const { rerender } = render(<ReviewPanel refreshKey={0} onSelectFile={onSelectFile} />);
    await screen.findByText('old text');

    rerender(<ReviewPanel refreshKey={1} onSelectFile={onSelectFile} />);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(await screen.findByText('new text')).toBeInTheDocument();
  });

  it("Backlinks keep their list on refresh, but never show another file's", async () => {
    vi.mocked(fetchBacklinks)
      .mockResolvedValueOnce([{ path: 'linker.md', name: 'linker.md' }])
      .mockReturnValue(new Promise(() => {}));

    const { rerender } = render(
      <BacklinksPanel filePath="a.md" refreshKey={0} onSelectFile={onSelectFile} />,
    );
    await screen.findByRole('button', { name: /linker\.md/ });

    rerender(<BacklinksPanel filePath="a.md" refreshKey={1} onSelectFile={onSelectFile} />);
    expect(screen.getByRole('button', { name: /linker\.md/ })).toBeInTheDocument();

    rerender(<BacklinksPanel filePath="b.md" refreshKey={1} onSelectFile={onSelectFile} />);
    expect(screen.queryByRole('button', { name: /linker\.md/ })).not.toBeInTheDocument();
  });
});
