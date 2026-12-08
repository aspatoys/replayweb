'use client';

import { useReplayStore } from '@/stores/replayStore';
import { SiteFooter } from './components/SiteFooter';
import { ReplayHeader } from './ReplayHeader';
import { ReplayLanding } from './ReplayLanding';
import { ReplayWorkspace } from './ReplayWorkspace';

export function ReplayHomeShell() {
  const status = useReplayStore((s) => s.status);
  const report = useReplayStore((s) => s.report);
  const showWorkspace = status === 'ready' && report !== null;

  return (
    <div className={showWorkspace ? 'flex h-dvh flex-col overflow-hidden' : 'flex min-h-dvh flex-col'}>
      <ReplayHeader />
      {showWorkspace && report ? (
        <ReplayWorkspace report={report} />
      ) : (
        <>
          <ReplayLanding />
          <SiteFooter />
        </>
      )}
    </div>
  );
}
