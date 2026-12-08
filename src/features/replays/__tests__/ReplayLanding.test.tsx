import * as React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/context';
import { useReplayStore } from '@/stores/replayStore';
import { ReplayLanding } from '../ReplayLanding';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
  }),
}));

vi.mock('@/lib/recentReplays', () => ({
  listRecentReplays: vi.fn().mockResolvedValue([]),
  saveRecentReplay: vi.fn().mockResolvedValue([]),
  loadRecentReplayBytes: vi.fn().mockResolvedValue(null),
  removeRecentReplay: vi.fn().mockResolvedValue([]),
}));

describe('ReplayLanding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('appLanguage', 'zh-Hans');
    useReplayStore.setState({
      status: 'idle',
      error: null,
      activeCdn: 'Auto',
      recentReplays: [],
      recentLoaded: true,
    });
  });

  it('validates replay ID on blur/submit and clears error immediately on valid input', async () => {
    render(
      <I18nProvider>
        <ReplayLanding />
      </I18nProvider>,
    );

    const input = screen.getByLabelText('回放 ID');
    fireEvent.change(input, { target: { value: 'abc-invalid' } });
    fireEvent.blur(input);

    expect(await screen.findByRole('alert')).toHaveTextContent('仅支持 1–32 位纯数字');
    expect(input).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(input, { target: { value: '1794194752305153' } });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('prevents submit during IME composition (isComposing / keyCode 229)', () => {
    const loadSpy = vi.fn().mockResolvedValue(false);
    useReplayStore.setState({ loadReplayById: loadSpy });

    render(
      <I18nProvider>
        <ReplayLanding />
      </I18nProvider>,
    );

    const input = screen.getByLabelText('回放 ID');
    fireEvent.change(input, { target: { value: '1794194752305153' } });
    const ev = fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(ev).toBe(false);
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it('submits valid replay ID with selected CDN and redirects to /replay/[id]', async () => {
    const loadSpy = vi.fn().mockResolvedValue(true);
    useReplayStore.setState({ loadReplayById: loadSpy });

    render(
      <I18nProvider>
        <ReplayLanding />
      </I18nProvider>,
    );

    const input = screen.getByLabelText('回放 ID');
    fireEvent.change(input, { target: { value: '  1794194752305153  ' } });
    fireEvent.click(screen.getByRole('button', { name: '下载并解析' }));

    await waitFor(() => {
      expect(loadSpy).toHaveBeenCalledWith('1794194752305153', 'Auto', 'zh-Hans');
      expect(mockReplace).toHaveBeenCalledWith('/replay/1794194752305153', { scroll: false });
    });
  });
});
