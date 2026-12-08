'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/data-table/DataTable';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { RelicRecordPayload, ReplayReportPayload } from '@/lib/replay-engine/types';
import { useReplayStore } from '@/stores/replayStore';
import { qualityTone, RelicBadge, RelicList } from '../components/ReplayPrimitives';

export function RelicsTab({ report }: { report: ReplayReportPayload }) {
  const { t, ts } = useI18n();
  const triggerExport = useReplayStore((s) => s.triggerExport);
  const [query, setQuery] = React.useState('');
  const allRelics = report.relics ?? [];

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allRelics;
    return allRelics.filter((r) =>
      `${r.playerName ?? ''} ${r.heroName ?? ''} ${r.relicName ?? ''} ${r.quality ?? ''} ${r.source ?? ''} ${r.kind ?? ''} ${r.optionsText ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [allRelics, query]);

  const columns = React.useMemo<ColumnDef<RelicRecordPayload, unknown>[]>(
    () => [
      {
        accessorKey: 'round',
        header: t('replay.th_round') || '回合',
        size: 64,
        cell: ({ row }) => row.original.round || '—',
      },
      {
        accessorKey: 'playerName',
        header: t('replay.th_player') || '玩家',
        cell: ({ row }) => <strong>{row.original.playerName || '—'}</strong>,
      },
      {
        accessorKey: 'heroName',
        header: t('replay.th_hero') || '角色',
        cell: ({ row }) => (
          <span style={{ color: 'var(--gp-text-sub)', fontSize: 12 }}>
            {row.original.heroName || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'source',
        header: t('replay.th_source') || '来源',
        cell: ({ row }) => <span className="replay-badge notice">{row.original.source || '—'}</span>,
      },
      {
        accessorKey: 'kind',
        header: t('replay.th_action') || '操作',
        cell: ({ row }) => (
          <span className={`replay-badge ${row.original.kind === '选择' ? 'event' : 'update'}`}>
            {row.original.kind || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'relicName',
        header: t('replay.th_relic_name') || '筹码名称',
        cell: ({ row }) =>
          (row.original.relicId ?? 0) > 0 ? <RelicBadge relic={row.original} /> : '—',
      },
      {
        accessorKey: 'quality',
        header: t('replay.th_quality') || '品质',
        cell: ({ row }) => (
          <span className={`quality-${qualityTone(row.original.quality)}`}>
            {row.original.quality || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'refreshText',
        header: t('replay.th_rerolls') || '刷新记录',
        cell: ({ row }) => row.original.refreshText || '—',
      },
      {
        id: 'options',
        header: t('replay.th_options') || '候选选项',
        enableSorting: false,
        cell: ({ row }) => (
          <div style={{ color: 'var(--gp-text-muted)', fontSize: 12, minWidth: 220 }}>
            <RelicList relics={row.original.options} fallback={row.original.optionsText || ''} />
          </div>
        ),
      },
    ],
    [t],
  );

  return (
    <div className="replay-view replay-view-flex">
      <div className="data-table-card">
        <div className="table-filter-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--gp-text-sub)', fontWeight: 700 }}>
              显示 {filtered.length} / {allRelics.length} 条筹码流转
            </span>
            <Input
              type="search"
              className="table-search-input h-8 w-[280px] rounded-full"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ts('筛选筹码、玩家、品质、来源...')}
              aria-label={ts('筛选筹码、玩家、品质、来源...')}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="v2-btn line"
              style={{ color: 'var(--gp-gold)' }}
              onClick={() => void triggerExport('relics-txt')}
            >
              {ts('导出 AI 文本 (TXT)')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => void triggerExport('relics-csv')}
            >
              {ts('导出表格 (CSV)')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => void triggerExport('relics-json')}
            >
              {ts('导出 JSON')}
            </button>
          </div>
        </div>

        <DataTable
          data={filtered}
          columns={columns}
          ariaLabel={ts('筹码详情')}
          emptyText={ts('本局无匹配的筹码流转记录')}
          variant="toys"
          maxHeightClassName="max-h-none flex-1"
          getRowId={(r, i) => `${r.frameIndex}-${i}`}
        />
      </div>
    </div>
  );
}
