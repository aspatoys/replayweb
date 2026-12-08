'use client';

import * as React from 'react';
import { useI18n } from '@/i18n/context';
import { normalizeCdnOption, type ReplayCdnOption } from '@/lib/cdn';
import { useReplayStore } from '@/stores/replayStore';
import { SiteFooter } from './components/SiteFooter';
import { ReplayHeader } from './ReplayHeader';
import { ReplayLanding } from './ReplayLanding';
import { ReplayWorkspace } from './ReplayWorkspace';

export function ReplayDetailShell({
  replayId,
  initialCdn,
}: {
  replayId: string;
  initialCdn?: string;
}) {
  const { lang } = useI18n();
  const status = useReplayStore((s) => s.status);
  const report = useReplayStore((s) => s.report);
  const activeReplayId = useReplayStore((s) => s.activeReplayId);
  const loadReplayById = useReplayStore((s) => s.loadReplayById);

  const cdn: ReplayCdnOption = normalizeCdnOption(initialCdn);
  const triggeredKeyRef = React.useRef<string>('');

  React.useEffect(() => {
    const key = `${replayId}:${cdn}`;
    if (triggeredKeyRef.current === key) return;
    if (status === 'ready' && report && (report.match.replayId === replayId || activeReplayId === replayId)) {
      triggeredKeyRef.current = key;
      return;
    }
    triggeredKeyRef.current = key;
    void loadReplayById(replayId, cdn, lang);
  }, [replayId, cdn, lang, status, report, activeReplayId, loadReplayById]);

  const isMatchedReport =
    status === 'ready' &&
    report !== null &&
    (report.match.replayId === replayId || activeReplayId === replayId);

  return (
    <div className={isMatchedReport ? 'flex h-dvh flex-col overflow-hidden' : 'flex min-h-dvh flex-col'}>
      <ReplayHeader />
      {isMatchedReport && report ? (
        <ReplayWorkspace report={report} />
      ) : (
        <>
          <ReplayLanding initialReplayId={replayId} />
          <SiteFooter />
        </>
      )}
    </div>
  );
}
