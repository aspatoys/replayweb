import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/context';
import { useReplayStore } from '@/stores/replayStore';
import { useViewportStore } from '@/stores/viewportStore';
import { ReplayHeader } from '../ReplayHeader';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

describe('ReplayHeader mobile overflow menu and PC toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('appLanguage', 'zh-Hans');
    useReplayStore.setState({
      status: 'idle',
      report: null,
      activeReplayId: '',
    });
    useViewportStore.setState({
      viewMode: 'auto',
      hydrated: true,
      windowWidth: 390,
      windowHeight: 844,
      isPortrait: true,
      isTouchDevice: true,
    });
  });

  it('pins the widescreen toggle in the top bar and opens the mobile three-dots menu without Base UI errors', async () => {
    render(
      <I18nProvider>
        <ReplayHeader />
      </I18nProvider>,
    );

    // Widescreen toggle & GitHub repo link are always pinned in top bar
    expect(screen.getByRole('button', { name: '切换到宽屏模式' })).toBeInTheDocument();
    const ghLink = screen.getByRole('link', { name: '访问 GitHub 仓库' });
    expect(ghLink).toHaveAttribute('href', 'https://github.com/aspatoys/replayweb');

    // Three-dots menu opens cleanly with grouped labels
    const trigger = screen.getByRole('button', { name: '更多操作与设置' });
    fireEvent.click(trigger);

    expect(await screen.findByText('外观')).toBeInTheDocument();
    expect(screen.getByText('界面语言')).toBeInTheDocument();
  });
});
