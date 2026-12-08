'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/data-table/DataTable';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type { ReplayReportPayload, ShopRecordPayload } from '@/lib/replay-engine/types';
import { useReplayStore } from '@/stores/replayStore';
import { fmtNum } from '../components/ReplayPrimitives';

interface EnrichedShopRow extends ShopRecordPayload {
  roundTransferDelta: number | null;
}

export function ShopsTab({ report }: { report: ReplayReportPayload }) {
  const { t, ts } = useI18n();
  const triggerExport = useReplayStore((s) => s.triggerExport);
  const [query, setQuery] = React.useState('');
  const allShops = report.shops ?? [];
  const performance = report.performance ?? [];

  const transferFor = React.useCallback(
    (playerId: string | number, round?: number): number | null => {
      const item = performance.find((p) => String(p.playerId) === String(playerId));
      const point = (item?.points ?? []).find((v) => v.round === round);
      return point ? (point.transferDelta ?? null) : null;
    },
    [performance],
  );

  const filtered = React.useMemo<EnrichedShopRow[]>(() => {
    const q = query.trim().toLowerCase();
    return allShops
      .filter((s) => {
        if (!q) return true;
        return `${s.playerName} ${s.heroName ?? ''} ${s.shopType} ${s.optionsText ?? ''} ${s.boughtText ?? ''} ${s.purchaseText ?? ''}`
          .toLowerCase()
          .includes(q);
      })
      .map((s) => ({
        ...s,
        roundTransferDelta: transferFor(s.playerId, s.round),
      }));
  }, [allShops, query, transferFor]);

  const columns = React.useMemo<ColumnDef<EnrichedShopRow, unknown>[]>(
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
        cell: ({ row }) => <strong>{row.original.playerName}</strong>,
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
        accessorKey: 'shopType',
        header: t('replay.th_shop_type') || '商店',
        cell: ({ row }) => (
          <span className={`replay-badge ${row.original.shopType === 'PVE商店' ? 'event' : 'update'}`}>
            {row.original.shopType}
          </span>
        ),
      },
      {
        accessorKey: 'optionsText',
        header: t('replay.th_shop_cards') || '候选卡牌',
        cell: ({ row }) => (
          <div style={{ color: 'var(--gp-text-muted)', fontSize: 12, maxWidth: 340 }}>
            {row.original.optionsText || '—'}
          </div>
        ),
      },
      {
        accessorKey: 'priceText',
        header: t('replay.th_price') || '售价',
        cell: ({ row }) => row.original.priceText || '—',
      },
      {
        accessorKey: 'purchaseText',
        header: t('replay.th_purchase_result') || '购买结果',
        cell: ({ row }) => (
          <span className={`replay-badge ${row.original.hasPurchase ? 'event' : 'muted'}`}>
            {row.original.purchaseText || '—'}
          </span>
        ),
      },
      {
        accessorKey: 'soldOutText',
        header: t('replay.col_actions') || '已售出',
        cell: ({ row }) =>
          row.original.soldOutText ? (
            <span className="replay-badge muted">{row.original.soldOutText}</span>
          ) : null,
      },
      {
        accessorKey: 'roundTransferDelta',
        header: ts('本回合转账'),
        cell: ({ row }) => {
          const transfer = row.original.roundTransferDelta;
          return (
            <span title="该玩家本回合快照区间内的转账增量；同回合多次进店显示相同值，不重复累计。">
              {transfer === null ? (
                <span style={{ color: 'var(--gp-text-muted)' }}>{ts('未记录')}</span>
              ) : (
                <strong style={{ color: 'var(--gp-gold)' }}>
                  {fmtNum(transfer)} {ts('星币')}
                </strong>
              )}
            </span>
          );
        },
      },
    ],
    [t, ts],
  );

  return (
    <div className="replay-view replay-view-flex">
      <div className="data-table-card">
        <div className="table-filter-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--gp-text-sub)', fontWeight: 700 }}>
              显示 {filtered.length} / {allShops.length} 次商店进店
            </span>
            <Input
              type="search"
              className="table-search-input h-8 w-[280px] rounded-full"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ts('筛选商店类型、玩家、卡牌、购买结果...')}
              aria-label={ts('筛选商店类型、玩家、卡牌、购买结果...')}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => void triggerExport('shops-csv')}
            >
              {ts('导出表格 (CSV)')}
            </button>
          </div>
        </div>

        <DataTable
          data={filtered}
          columns={columns}
          ariaLabel={ts('商店记录')}
          emptyText={ts('本局没有商店进店记录')}
          variant="toys"
          maxHeightClassName="max-h-none flex-1"
          getRowId={(r, i) => `${r.playerId}-${r.round}-${i}`}
        />
      </div>
    </div>
  );
}
