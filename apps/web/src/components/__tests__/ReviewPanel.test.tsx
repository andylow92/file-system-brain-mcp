import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewPanel } from '../ReviewPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ReviewPanel HTML comparisons', () => {
  it.each(['reports/q3.html', 'nested/site/index.HTM'])(
    'isolates both versions of %s and preserves raw source',
    async (path) => {
      const before = '<h1>Before</h1><script>alert(1)</script>';
      const after = '<h1>After</h1><img src="/external" onerror="alert(2)">';
      const proposal = {
        id: 'p1',
        path,
        actor: 'agent:test',
        action: 'update',
        status: 'pending',
        content: after,
      };
      const request = vi.fn(async (url: string) => {
        const data =
          url === '/api/proposals?status=pending'
            ? [proposal]
            : { path, content: before, format: 'html' };
        return { ok: true, json: async () => ({ success: true, data }) };
      });
      vi.stubGlobal('fetch', request);
      const { container } = render(<ReviewPanel onSelectFile={vi.fn()} />);
      await waitFor(() => expect(container.querySelectorAll('iframe')).toHaveLength(2));
      expect(request.mock.calls.map(([url]) => url)).toContain(
        '/api/file?path=' + encodeURIComponent(path),
      );
      for (const [heading, source, title] of [
        ['Current', before, 'Before'],
        ['Proposed', after, 'After'],
      ]) {
        const pane = screen.getByRole('heading', { name: heading }).parentElement!;
        const frame = pane.querySelector('iframe')!;
        expect(frame.getAttribute('sandbox')).toBe('');
        expect(frame.getAttribute('srcdoc')).toContain('<h1>' + title + '</h1>');
        expect(frame.getAttribute('srcdoc')).not.toMatch(/<script|onerror=/i);
        expect(pane.querySelector('pre')?.textContent).toBe(source);
      }
      expect(container.querySelector('script, img')).toBeNull();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
    },
  );
});
