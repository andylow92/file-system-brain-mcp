import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry, HistoryItem } from '@repo/shared';
import { ActivityPanel } from '../ActivityPanel';
import {
  fetchAudit,
  fetchFile,
  fetchVersion,
  restoreVersion,
  type RemoteFile,
} from '../../api/files';

// Mock only the network calls; keep the real `getErrorMessage`.
vi.mock('../../api/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/files')>();
  return {
    ...actual,
    fetchAudit: vi.fn(),
    fetchFile: vi.fn(),
    fetchVersion: vi.fn(),
    restoreVersion: vi.fn(),
  };
});

describe('ActivityPanel', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('badges agents and verified SPIFFE workloads as agents, people as people', async () => {
    const ts = '2026-12-24T00:00:00.000Z';
    const actors = ['human', 'agent:mcp', 'spiffe://example.org/agent/a'];
    vi.mocked(fetchAudit).mockResolvedValue(
      actors.map((actor) => ({ ts, actor, action: 'update', path: 'note.md' })),
    );
    render(<ActivityPanel onSelectFile={() => undefined} />);

    const badge = async (actor: string) => (await screen.findByText(actor)).className;
    expect(await badge('human')).not.toContain('actor-badge--agent');
    expect(await badge('agent:mcp')).toContain('actor-badge--agent');
    expect(await badge('spiffe://example.org/agent/a')).toContain('actor-badge--agent');
  });

  it('reports a vault access change without linking to the internal settings file', async () => {
    vi.mocked(fetchAudit).mockResolvedValue([
      {
        ts: '2026-12-24T00:00:00.000Z',
        actor: 'spiffe://example.org/ops',
        action: 'auth_update',
        path: '.fsbrain/auth.json',
      },
    ]);
    render(<ActivityPanel onSelectFile={() => undefined} />);
    expect(await screen.findByText('changed vault access settings')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  describe('undo', () => {
    const ts = '2026-12-24T00:00:00.000Z';
    const updated: AuditEntry = {
      ts,
      actor: 'agent:mcp',
      action: 'update',
      path: 'plan.md',
      reason: 'Prices changed',
      versionId: 'v1',
    };

    function mockVersion(entry: AuditEntry, item: Partial<HistoryItem>, current?: string) {
      vi.mocked(fetchAudit).mockResolvedValue([entry]);
      vi.mocked(fetchVersion).mockResolvedValue({ id: 'v1', path: entry.path, ts, ...item });
      vi.mocked(fetchFile).mockResolvedValue({ content: current, etag: 'e2' } as RemoteFile);
    }

    it('shows the reason, and the old text beside the current text', async () => {
      mockVersion(updated, { content: 'old price', format: 'markdown' }, 'new price');
      render(<ActivityPanel onSelectFile={() => undefined} />);
      expect(await screen.findByText('Prices changed')).toBeTruthy();

      const toggle = screen.getByRole('button', { name: 'See old version' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(toggle);
      const old = (await screen.findByRole('heading', { name: 'Old' })).parentElement!;
      const current = screen.getByRole('heading', { name: 'Current' }).parentElement!;
      expect(within(old).getByText('old price')).toBeTruthy();
      expect(within(current).getByText('new price')).toBeTruthy();
      expect(fetchVersion).toHaveBeenCalledWith('v1');

      fireEvent.click(screen.getByRole('button', { name: 'Hide old version' }));
      expect(screen.queryByText('old price')).toBeNull();
    });

    it('restores only after a confirmation, and only over the text it showed', async () => {
      const onRestored = vi.fn();
      mockVersion(updated, { content: 'old price', format: 'markdown' }, 'new price');
      vi.mocked(restoreVersion).mockResolvedValue({ path: 'plan.md' });
      render(<ActivityPanel onSelectFile={() => undefined} onRestored={onRestored} />);

      fireEvent.click(await screen.findByRole('button', { name: 'See old version' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(restoreVersion).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restore' }));
      await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
      expect(restoreVersion).toHaveBeenCalledWith({ id: 'v1', etag: 'e2' });
      expect(screen.queryByText('old price')).toBeNull();
    });

    it('says why a restore was refused and keeps the old text open', async () => {
      mockVersion(updated, { content: 'old price', format: 'markdown' }, 'new price');
      vi.mocked(restoreVersion).mockRejectedValue(new Error('Its place is taken.'));
      render(<ActivityPanel onSelectFile={() => undefined} />);
      fireEvent.click(await screen.findByRole('button', { name: 'See old version' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restore' }));
      expect(await screen.findByText('Its place is taken.')).toBeTruthy();
      expect(screen.getByText('old price')).toBeTruthy();
    });

    it('renders old HTML only inside the sandboxed preview', async () => {
      const source = '<h1>Q3</h1><script>alert(1)</script>';
      const entry = { ...updated, action: 'delete' as const, path: 'q3.html' };
      mockVersion(entry, { content: source, format: 'html', deleted: true });
      vi.mocked(fetchFile).mockRejectedValue(new Error('offline'));
      const { container, rerender } = render(
        <ActivityPanel onSelectFile={() => undefined} refreshKey={0} />,
      );
      fireEvent.click(await screen.findByRole('button', { name: 'See what was deleted' }));
      // A failed read must not pass for "nothing is there".
      expect(await screen.findByText('offline')).toBeTruthy();

      vi.mocked(fetchFile).mockRejectedValue(
        Object.assign(new Error('gone'), { code: 'not_found' }),
      );
      rerender(<ActivityPanel onSelectFile={() => undefined} refreshKey={1} />);
      expect(await screen.findByText('Nothing is at this path now.')).toBeTruthy();
      const frames = container.querySelectorAll('iframe');
      expect(frames).toHaveLength(1);
      expect(frames[0].getAttribute('sandbox')).toBe('');
      expect(container.querySelector('h1')).toBeNull();
      expect(screen.getByText(source).tagName).toBe('PRE');
    });

    it('lists the files of a deleted folder and restores it', async () => {
      const entry = { ...updated, action: 'delete' as const, path: 'trip' };
      mockVersion(entry, { files: ['trip/map.png', 'trip/plan.md'], deleted: true });
      vi.mocked(restoreVersion).mockResolvedValue({ path: 'trip' });
      const onRestored = vi.fn();
      render(<ActivityPanel onSelectFile={() => undefined} onRestored={onRestored} />);
      fireEvent.click(await screen.findByRole('button', { name: 'See what was deleted' }));
      expect(await screen.findByText(/trip\/map\.png/)).toBeTruthy();
      expect(fetchFile).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restore' }));
      await waitFor(() => expect(onRestored).toHaveBeenCalled());
      expect(restoreVersion).toHaveBeenCalledWith({ id: 'v1', etag: undefined });
    });

    it('keeps an open version open when newer entries arrive', async () => {
      mockVersion(updated, { content: 'old price', format: 'markdown' }, 'new price');
      const { rerender } = render(<ActivityPanel onSelectFile={() => undefined} refreshKey={0} />);
      fireEvent.click(await screen.findByRole('button', { name: 'See old version' }));
      const old = await screen.findByText('old price');
      vi.mocked(fetchAudit).mockResolvedValue([
        { ts, actor: 'human', action: 'create', path: 'newer.md' },
        updated,
      ]);
      rerender(<ActivityPanel onSelectFile={() => undefined} refreshKey={1} />);
      expect(await screen.findByText('newer.md')).toBeTruthy();
      expect(screen.getByText('old price')).toBe(old);
    });
  });
});
