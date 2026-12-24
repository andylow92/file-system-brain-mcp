import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '@repo/shared';
import { GraphView } from '../GraphView';
import { fetchGraph } from '../../api/files';

// Partially mock the API client so the Graph view renders from a fixed graph
// instead of hitting the network; keep the real `getErrorMessage`.
vi.mock('../../api/files', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/files')>();
  return { ...actual, fetchGraph: vi.fn() };
});

const graph: GraphData = {
  nodes: [
    { id: 'alpha.md', label: 'alpha', tags: ['topic'] },
    { id: 'beta.md', label: 'beta', tags: [] },
    { id: 'reports/q3.htm', label: 'q3.htm', tags: [], format: 'html' },
    { id: 'ghost', label: 'ghost', tags: [], unresolved: true },
  ],
  edges: [
    { source: 'alpha.md', target: 'beta.md' },
    { source: 'alpha.md', target: 'reports/q3.htm' },
    { source: 'alpha.md', target: 'ghost' },
  ],
};

describe('GraphView', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders graph nodes from /api/graph and opens a note when a node is clicked', async () => {
    vi.mocked(fetchGraph).mockResolvedValue(graph);
    const onSelectFile = vi.fn();

    render(<GraphView refreshKey={0} onSelectFile={onSelectFile} />);

    // Resolved notes render as accessible buttons labelled by their basename.
    const betaNode = await screen.findByRole('button', { name: 'beta' });
    expect(screen.getByRole('button', { name: 'alpha' })).toBeInTheDocument();

    fireEvent.click(betaNode);
    expect(onSelectFile).toHaveBeenCalledWith('beta.md');

    const report = screen.getByRole('button', { name: 'q3.htm' });
    expect(report.querySelector('rect.graph-node__dot')).toBeInTheDocument();
    expect(betaNode.querySelector('circle.graph-node__dot')).toBeInTheDocument();
    fireEvent.click(report);
    expect(onSelectFile).toHaveBeenCalledWith('reports/q3.htm');
  });

  it('zooms around the middle of the canvas, not its corner', async () => {
    vi.mocked(fetchGraph).mockResolvedValue(graph);
    const { container } = render(<GraphView refreshKey={0} onSelectFile={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Zoom in' }));

    const [, tx, ty, scale] = container
      .querySelector('.graph-svg > g')!
      .getAttribute('transform')!
      .match(/translate\((\S+) (\S+)\) scale\((\S+)\)/)!
      .map(Number);
    expect(scale).toBeCloseTo(1.2);
    // The 1000 × 720 canvas' centre maps onto itself.
    expect(500 * scale + tx).toBeCloseTo(500);
    expect(360 * scale + ty).toBeCloseTo(360);
  });

  it('renders an unresolved link target as a non-clickable placeholder', async () => {
    vi.mocked(fetchGraph).mockResolvedValue(graph);

    render(<GraphView refreshKey={0} onSelectFile={vi.fn()} />);

    await screen.findByRole('button', { name: 'alpha' });
    expect(screen.queryByRole('button', { name: 'ghost' })).toBeNull();
    expect(screen.getByLabelText('ghost (unresolved link)')).toBeInTheDocument();
  });
});
