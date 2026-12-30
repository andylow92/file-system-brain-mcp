import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchVersionInfo } from '../../api/files';
import { SettingsDialog } from '../SettingsDialog';

vi.mock('../../api/files', async () => {
  const actual = await vi.importActual<typeof import('../../api/files')>('../../api/files');
  return { ...actual, fetchVersionInfo: vi.fn() };
});

describe('SettingsDialog', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(fetchVersionInfo).mockReturnValue(new Promise(() => {}));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  function renderDialog(props: Partial<React.ComponentProps<typeof SettingsDialog>> = {}) {
    const onClose = vi.fn();
    const view = render(<SettingsDialog open onClose={onClose} {...props} />);
    return { ...view, onClose };
  }

  it('renders nothing while closed', () => {
    render(<SettingsDialog open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the OpenRouter settings and an About section', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'OpenRouter' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument();
    expect(screen.getByText('Checking installed version…')).toBeInTheDocument();
  });

  it('shows the installed version, commit and date', async () => {
    vi.mocked(fetchVersionInfo).mockResolvedValue({
      version: '0.0.1',
      commit: '162f4c3',
      committedAt: '2026-12-28T19:14:11+01:00',
      dirty: false,
    });
    renderDialog();

    expect(await screen.findByText('0.0.1')).toBeInTheDocument();
    expect(screen.getByText('162f4c3')).toBeInTheDocument();
    expect(screen.getByText('2026-12-28')).toBeInTheDocument();
    expect(screen.queryByText(/local changes/)).not.toBeInTheDocument();
  });

  it('marks uncommitted local changes', async () => {
    vi.mocked(fetchVersionInfo).mockResolvedValue({
      version: '0.0.1',
      commit: '162f4c3',
      dirty: true,
    });
    renderDialog();

    expect(await screen.findByText(/local changes/)).toBeInTheDocument();
  });

  it('shows the version alone when the install has no git metadata', async () => {
    vi.mocked(fetchVersionInfo).mockResolvedValue({ version: '0.0.1' });
    renderDialog();

    expect(await screen.findByText('0.0.1')).toBeInTheDocument();
    expect(screen.queryByText('Commit')).not.toBeInTheDocument();
  });

  it('keeps the rest of Settings usable when version info is unavailable', async () => {
    vi.mocked(fetchVersionInfo).mockRejectedValue(new Error('offline'));
    renderDialog();

    expect(await screen.findByText('Version information is unavailable.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'OpenRouter' })).toBeInTheDocument();
  });

  it('persists OpenRouter settings and reports them to the caller', () => {
    const onOpenRouterSaved = vi.fn();
    renderDialog({ onOpenRouterSaved });

    fireEvent.change(screen.getByPlaceholderText('sk-or-...'), {
      target: { value: '  sk-or-test-key  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(localStorage.getItem('openrouter:apiKey')).toBe('sk-or-test-key');
    expect(onOpenRouterSaved).toHaveBeenCalledWith({
      apiKey: 'sk-or-test-key',
      model: 'anthropic/claude-3.5-sonnet',
    });
    expect(screen.getByText('OpenRouter settings saved.')).toBeInTheDocument();
  });

  it('closes on Escape and on the backdrop', async () => {
    const { onClose } = renderDialog();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });
});
