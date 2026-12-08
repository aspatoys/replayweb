'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Copy } from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table/DataTable';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import type {
  ProtocolFrameSummary,
  ReplayReportPayload,
  StatItemPayload,
} from '@/lib/replay-engine/types';
import { useReplayStore } from '@/stores/replayStore';
import { useIsMobileUI } from '@/stores/viewportStore';
import { fmtNum, qualityTone } from '../components/ReplayPrimitives';

const QUALITY_CHART_COLORS: Record<string, string> = {
  blue: '#38bdf8',
  purple: '#a855f7',
  epic: '#c084fc',
  gold: '#f5b942',
  unknown: '#94a3b8',
};

const BAR_PALETTE = ['#38bdf8', '#f43f7e', '#f5b942', '#4ade80', '#a855f7', '#fb923c'];

function HorizontalStatChartCard({ title, items }: { title: string; items?: StatItemPayload[] }) {
  const { ts } = useI18n();
  const list = React.useMemo(() => (items ?? []).slice(0, 12), [items]);
  const totalCount = React.useMemo(
    () => (items ?? []).reduce((s, x) => s + (x.count || 0), 0),
    [items],
  );

  if (!list.length) {
    return (
      <div className="data-table-card" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>{title}</h4>
        <p style={{ color: 'var(--gp-text-muted)', fontSize: 12, margin: 0 }}>{ts('暂无统计数据')}</p>
      </div>
    );
  }

  const chartHeight = Math.max(220, list.length * 28 + 24);

  return (
    <div className="data-table-card" style={{ padding: 18 }}>
      <div className="tech-stat-head">
        <h4>{title}</h4>
        <span>
          {ts('合计')} {fmtNum(totalCount)}
        </span>
      </div>
      <div role="img" aria-label={title} style={{ width: '100%', height: chartHeight }}>
        <ResponsiveContainer width="100%" height={chartHeight}>
          <BarChart
            data={list}
            layout="vertical"
            margin={{ top: 4, right: 16, bottom: 4, left: 4 }}
            barCategoryGap="24%"
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--v2-border)' }}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={132}
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-sub)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v) => {
                const s = String(v ?? '');
                return s.length > 18 ? `${s.slice(0, 17)}…` : s;
              }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0]?.payload as StatItemPayload | undefined;
                if (!item) return null;
                return (
                  <div className="performance-tooltip" style={{ marginTop: 0 }}>
                    <strong>{item.name}</strong>
                    <span>
                      {fmtNum(item.count)} 次（{((item.percent || 0) * 100).toFixed(1)}%）
                    </span>
                  </div>
                );
              }}
            />
            <Bar dataKey="count" radius={[0, 5, 5, 0]} isAnimationActive={false}>
              {list.map((entry, idx) => (
                <Cell key={entry.name} fill={BAR_PALETTE[idx % BAR_PALETTE.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function QualityPieStatCard({ title, items }: { title: string; items?: StatItemPayload[] }) {
  const { ts } = useI18n();
  const list = items ?? [];
  const totalCount = React.useMemo(() => list.reduce((s, x) => s + (x.count || 0), 0), [list]);

  if (!list.length) {
    return (
      <div className="data-table-card" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 10px', fontSize: 15 }}>{title}</h4>
        <p style={{ color: 'var(--gp-text-muted)', fontSize: 12, margin: 0 }}>{ts('暂无统计数据')}</p>
      </div>
    );
  }

  return (
    <div className="data-table-card" style={{ padding: 18 }}>
      <div className="tech-stat-head">
        <h4>{title}</h4>
        <span>
          {ts('共选')} {fmtNum(totalCount)} {ts('枚')}
        </span>
      </div>
      <div role="img" aria-label={title} style={{ width: '100%', height: 220 }}>
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie
              data={list}
              dataKey="count"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={84}
              paddingAngle={3}
              stroke="none"
              isAnimationActive={false}
            >
              {list.map((entry) => {
                const tone = qualityTone(entry.name);
                return (
                  <Cell
                    key={entry.name}
                    fill={QUALITY_CHART_COLORS[tone] ?? QUALITY_CHART_COLORS.unknown}
                  />
                );
              })}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0]?.payload as StatItemPayload | undefined;
                if (!item) return null;
                return (
                  <div className="performance-tooltip" style={{ marginTop: 0 }}>
                    <strong>{item.name}</strong>
                    <span>
                      {fmtNum(item.count)} 枚（{((item.percent || 0) * 100).toFixed(1)}%）
                    </span>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="tech-quality-legend">
        {list.map((entry) => {
          const tone = qualityTone(entry.name);
          const color = QUALITY_CHART_COLORS[tone] ?? QUALITY_CHART_COLORS.unknown;
          return (
            <div key={entry.name} className="tech-quality-item">
              <i style={{ background: color }} aria-hidden="true" />
              <span>{entry.name}</span>
              <b>
                {fmtNum(entry.count)} ({((entry.percent || 0) * 100).toFixed(1)}%)
              </b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TechnicalTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const isMobileUI = useIsMobileUI();
  const selectedFrameIndex = useReplayStore((s) => s.selectedFrameIndex);
  const frameDetailCache = useReplayStore((s) => s.frameDetailCache);
  const frameDetailLoading = useReplayStore((s) => s.frameDetailLoading);
  const selectFrame = useReplayStore((s) => s.selectFrame);

  const [techPane, setTechPane] = React.useState<'stats' | 'proto'>('stats');
  const [protoQuery, setProtoQuery] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  const allFrames = report.frames ?? [];
  const filteredFrames = React.useMemo(() => {
    const q = protoQuery.trim().toLowerCase();
    if (!q) return allFrames;
    return allFrames.filter((f) =>
      `${f.index} ${f.offsetText} ${f.cmdId} ${f.messageName}`.toLowerCase().includes(q),
    );
  }, [allFrames, protoQuery]);

  React.useEffect(() => {
    if (
      techPane === 'proto' &&
      selectedFrameIndex !== null &&
      !frameDetailCache[selectedFrameIndex]
    ) {
      void selectFrame(selectedFrameIndex);
    }
  }, [techPane, selectedFrameIndex, frameDetailCache, selectFrame]);

  const currentFrameMeta =
    selectedFrameIndex !== null ? allFrames[selectedFrameIndex] ?? null : null;
  const currentDetail =
    selectedFrameIndex !== null ? frameDetailCache[selectedFrameIndex] ?? null : null;

  const detailText = React.useMemo(() => {
    if (frameDetailLoading && !currentDetail) return ts('正在解码 Protobuf 载荷…');
    if (currentDetail) {
      const offsetStr =
        currentFrameMeta?.offsetText ??
        `0x${currentDetail.offset.toString(16).toUpperCase().padStart(6, '0')}`;
      return `帧号: ${currentDetail.index} · ${offsetStr}\nCMD: ${currentDetail.cmdId} · ${currentDetail.messageName}\n载荷大小: ${fmtNum(currentDetail.payloadLength)} 字节\n\n${currentDetail.detail}`;
    }
    return ts('请在左侧点击任意协议帧进行查看解码数据');
  }, [currentDetail, currentFrameMeta, frameDetailLoading, ts]);

  const frameColumns = React.useMemo<ColumnDef<ProtocolFrameSummary, unknown>[]>(
    () => [
      {
        accessorKey: 'index',
        header: ts('帧'),
        size: 68,
        cell: ({ row }) => row.original.index,
      },
      {
        accessorKey: 'offsetText',
        header: ts('偏移'),
        size: 92,
        cell: ({ row }) => (
          <span style={{ color: 'var(--gp-text-muted)', fontFamily: 'monospace' }}>
            {row.original.offsetText}
          </span>
        ),
      },
      {
        accessorKey: 'cmdId',
        header: 'CMD',
        size: 72,
      },
      {
        accessorKey: 'messageName',
        header: ts('消息类型'),
        cell: ({ row }) => <strong>{row.original.messageName}</strong>,
      },
      {
        accessorKey: 'payloadLength',
        header: ts('载荷字节'),
        size: 94,
        cell: ({ row }) => `${fmtNum(row.original.payloadLength)} B`,
      },
    ],
    [ts],
  );

  const handleCopy = async () => {
    if (!currentDetail) return;
    try {
      await navigator.clipboard.writeText(detailText);
      setCopied(true);
      toast.success(ts('已复制到剪贴板'));
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(ts('复制失败'));
    }
  };

  const stats = report.statistics;

  return (
    <div className="replay-view replay-view-flex">
      <div className="tech-pane-tabs" role="tablist" aria-label={ts('技术细节')}>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'stats'}
          className={`subnav-tab${techPane === 'stats' ? ' active' : ''}`}
          onClick={() => setTechPane('stats')}
        >
          {ts('数据统计')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={techPane === 'proto'}
          className={`subnav-tab${techPane === 'proto' ? ' active' : ''}`}
          onClick={() => setTechPane('proto')}
        >
          {ts('原始协议帧')}
        </button>
      </div>

      {techPane === 'stats' ? (
        <div className="tech-pane-scroll">
          <div className="tech-stats-grid">
            <HorizontalStatChartCard title={ts('协议命令统计')} items={stats?.commands} />
            <HorizontalStatChartCard title={ts('去重玩家动作统计')} items={stats?.actions} />
            <QualityPieStatCard title={ts('筹码选择品质分布')} items={stats?.relicQualities} />
          </div>
        </div>
      ) : (
        <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }}>
          <Group orientation={isMobileUI ? 'vertical' : 'horizontal'} className="h-full">
            <Panel defaultSize="54%" minSize="30%" className="tl-resizable-panel">
              <div
                className="data-table-card"
                style={{
                  marginBottom: 0,
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div className="table-filter-bar">
                  <span style={{ fontSize: 13, color: 'var(--gp-text-sub)' }}>
                    显示 {filteredFrames.length.toLocaleString()} / {allFrames.length.toLocaleString()} 帧
                  </span>
                  <Input
                    type="search"
                    className="table-search-input h-8 w-[260px] rounded-full"
                    value={protoQuery}
                    onChange={(e) => setProtoQuery(e.target.value)}
                    placeholder={ts('搜索帧号、CMD、消息名...')}
                    aria-label={ts('搜索帧号、CMD、消息名...')}
                  />
                </div>
                <DataTable
                  data={filteredFrames}
                  columns={frameColumns}
                  ariaLabel={ts('原始协议帧')}
                  variant="toys"
                  virtualized
                  estimateRowHeight={38}
                  maxHeightClassName="max-h-none flex-1"
                  onRowClick={(f) => void selectFrame(f.index)}
                  getRowId={(r) => String(r.index)}
                  getRowClassName={(r) =>
                    `proto-frame-row${selectedFrameIndex === r.index ? ' selected' : ''}`
                  }
                />
              </div>
            </Panel>

            <Separator className={isMobileUI ? 'tl-resize-sep-v' : 'tl-resize-sep-h'} />

            <Panel defaultSize="46%" minSize="26%" className="tl-resizable-panel">
              <div className="frame-detail-box" style={{ height: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <h4 style={{ margin: 0 }}>{ts('协议载荷解码详情')}</h4>
                  {currentDetail ? (
                    <button
                      type="button"
                      className="v2-btn line"
                      style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                      onClick={() => void handleCopy()}
                    >
                      {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                      {copied ? ts('已复制') : ts('复制')}
                    </button>
                  ) : null}
                </div>
                <pre className="proto-frame-pre">{detailText}</pre>
              </div>
            </Panel>
          </Group>
        </div>
      )}
    </div>
  );
}
