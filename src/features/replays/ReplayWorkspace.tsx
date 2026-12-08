'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { parseAsStringEnum, useQueryState } from 'nuqs';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n } from '@/i18n/context';
import type { ReplayReportPayload } from '@/lib/replay-engine/types';
import { useReplayStore } from '@/stores/replayStore';
import { PerformanceTab } from './tabs/PerformanceTab';
import { PlayersTab } from './tabs/PlayersTab';
import { RelicsTab } from './tabs/RelicsTab';
import { ShopsTab } from './tabs/ShopsTab';
import { SummaryTab } from './tabs/SummaryTab';
import { TechnicalTab } from './tabs/TechnicalTab';
import { TimelineTab } from './tabs/TimelineTab';

const TAB_KEYS = [
  'summary',
  'performance',
  'players',
  'timeline',
  'relics',
  'shops',
  'technical',
] as const;

type ReplayTabKey = (typeof TAB_KEYS)[number];

const DETAIL_TABS: Array<{ id: ReplayTabKey; key: string; fallback: string }> = [
  { id: 'summary', key: 'replay.tab_summary', fallback: '对局总览' },
  { id: 'performance', key: 'replay.tab_performance', fallback: '表现分析' },
  { id: 'players', key: 'replay.tab_players', fallback: '玩家统计' },
  { id: 'timeline', key: 'replay.tab_timeline', fallback: 'Timeline' },
  { id: 'relics', key: 'replay.tab_relics', fallback: '筹码详情' },
  { id: 'shops', key: 'replay.tab_shops', fallback: '商店记录' },
  { id: 'technical', key: 'replay.tab_technical', fallback: '技术细节' },
];

export function ReplayWorkspace({ report }: { report: ReplayReportPayload }) {
  const router = useRouter();
  const { t, ts } = useI18n();
  const triggerExport = useReplayStore((s) => s.triggerExport);
  const resetToLanding = useReplayStore((s) => s.resetToLanding);

  const [activeTab, setActiveTab] = useQueryState(
    'tab',
    parseAsStringEnum<ReplayTabKey>([...TAB_KEYS]).withDefault('summary'),
  );

  const frameCountText =
    report.match?.frameCount != null ? `${report.match.frameCount.toLocaleString()} ${ts('帧')}` : '';
  const fileTitle = report.file?.fileName || report.match?.replayId || ts('对战回放');
  const fileMeta = [report.file?.fileSizeText, frameCountText].filter(Boolean).join(' · ');

  const handleBack = () => {
    resetToLanding();
    router.push('/');
  };

  return (
    <main className="v2-replays-root flex-1 min-h-0">
      <div className="v2-detail-head">
        <div className="v2-head" style={{ marginBottom: 12 }}>
          <button type="button" className="v2-btn line" onClick={handleBack}>
            <ArrowLeft style={{ width: 15, height: 15 }} />
            {t('replay.back_to_list') || ts('返回回放列表')}
          </button>
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                fontSize: 18,
                fontWeight: 700,
                margin: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {fileTitle}
            </h1>
            {fileMeta ? (
              <div className="v2-muted" style={{ fontSize: 12 }}>
                {fileMeta}
              </div>
            ) : null}
          </div>
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            onClick={() => void triggerExport('report-json')}
          >
            {ts('导出完整 JSON')}
          </button>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) => {
            if (v && (TAB_KEYS as readonly string[]).includes(v as string)) {
              void setActiveTab(v as ReplayTabKey);
            }
          }}
          className="gap-0"
        >
          <TabsList
            variant="line"
            aria-label={ts('回放分析标签')}
            className="v2-tabs h-auto w-full justify-start rounded-none bg-transparent p-0"
          >
            {DETAIL_TABS.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className={`h-auto flex-none rounded-none border-0 border-b-2 border-transparent px-[14px] py-[8px] text-[14px] font-normal shadow-none after:hidden ${
                  activeTab === tab.id ? 'on' : ''
                }`}
              >
                {t(tab.key) || ts(tab.fallback)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="tools-workspace">
        {activeTab === 'summary' ? <SummaryTab report={report} /> : null}
        {activeTab === 'performance' ? <PerformanceTab report={report} /> : null}
        {activeTab === 'players' ? <PlayersTab report={report} /> : null}
        {activeTab === 'timeline' ? <TimelineTab report={report} /> : null}
        {activeTab === 'relics' ? <RelicsTab report={report} /> : null}
        {activeTab === 'shops' ? <ShopsTab report={report} /> : null}
        {activeTab === 'technical' ? <TechnicalTab report={report} /> : null}
      </div>
    </main>
  );
}
