import type { GraphData } from '@repo/shared';
import { describe, expect, it } from 'vitest';
import { computeGraphLayout } from '../graphLayout';

const WIDTH = 1000;
const HEIGHT = 720;

/** `linked` notes in clusters of five around a ring of hubs, plus loose ones. */
function vault(linked: number, loose: number): GraphData {
  const id = (i: number) => `note-${i}.md`;
  const nodes = Array.from({ length: linked + loose }, (_, i) => ({
    id: id(i),
    label: `note-${i}`,
    tags: [],
  }));
  const edges = Array.from({ length: linked }, (_, i) => i)
    .filter((i) => i > 0)
    .map((i) => ({ source: id(i), target: id(i % 5 === 0 ? i - 5 : i - (i % 5)) }));
  return { nodes, edges };
}

describe('computeGraphLayout', () => {
  it.each([
    [1, 0],
    [2, 0],
    [0, 12],
    [10, 4],
    [60, 20],
  ])('keeps %i linked and %i loose notes on the canvas, none overlapping', (linked, loose) => {
    const points = [...computeGraphLayout(vault(linked, loose)).values()];
    expect(points).toHaveLength(linked + loose);
    for (const [i, a] of points.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x).toBeLessThanOrEqual(WIDTH);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeLessThanOrEqual(HEIGHT);
      for (const b of points.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(12);
      }
    }
  });

  it('lays the same vault out the same way every time', () => {
    const graph = vault(20, 5);
    expect([...computeGraphLayout(graph)]).toEqual([...computeGraphLayout(graph)]);
  });

  it('spreads out instead of pinning notes along the edges', () => {
    const points = [...computeGraphLayout(vault(40, 10)).values()];
    const pinned = (values: number[]) =>
      values.filter((v) => v < Math.min(...values) + 1 || v > Math.max(...values) - 1).length;
    // One note defines each side; a pinned layout stacks many of them there.
    expect(pinned(points.map((p) => p.x))).toBeLessThanOrEqual(4);
    expect(pinned(points.map((p) => p.y))).toBeLessThanOrEqual(4);
  });
});
