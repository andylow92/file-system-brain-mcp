import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActivityPanel } from '../ActivityPanel';
import { fetchAudit } from '../../api/files';

// Mock only the network call; keep the real `getErrorMessage`.
vi.mock('../../api/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/files')>();
  return { ...actual, fetchAudit: vi.fn() };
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
});
