'use client';

import * as React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '@/i18n/context';
import type {
  DamageSourceBreakdown,
  PerformancePointPayload,
  PlayerPerformancePayload,
} from '@/lib/replay-engine/types';
import { fmtNum, SingleToggleGroup } from '../../components/ReplayPrimitives';

export type MetricMarkerShape =
  | 'circle'
  | 'diamond'
  | 'triangleUp'
  | 'square'
  | 'star'
  | 'triangleDown'
  | 'cross'
  | 'hexagon'
  | 'ring'
  | 'plus'
  | 'pentagon';

export interface MergedMetricDef {
  key: string;
  label: string;
  tag: string;
  total: keyof PerformancePointPayload;
  delta: keyof PerformancePointPayload;
  snapshotOnly?: boolean;
  snapshotLabel?: string;
}

export interface MergedDamageSourceOption {
  key: 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';
  label: string;
  color?: string;
}

const METRIC_VISUALS: Record<string, { shape: MetricMarkerShape; dash?: string }> = {
  damage: { shape: 'circle' },
  effectiveDamage: { shape: 'diamond' },
  attack: { shape: 'triangleUp', dash: '6 3' },
  damageTaken: { shape: 'square', dash: '4 2' },
  transfer: { shape: 'star', dash: '2 2' },
  receivedTransfer: { shape: 'triangleDown', dash: '8 3 2 3' },
  cards: { shape: 'cross', dash: '5 3' },
  earnedGold: { shape: 'hexagon', dash: '7 2' },
  currentGold: { shape: 'ring', dash: '3 3' },
  kills: { shape: 'plus', dash: '4 4' },
  deaths: { shape: 'pentagon', dash: '2 3' },
};

export function getMetricVisual(key: string): { shape: MetricMarkerShape; dash?: string } {
  return METRIC_VISUALS[key] ?? { shape: 'circle' };
}

function renderMarkerGeometry(
  shape: MetricMarkerShape,
  cx: number,
  cy: number,
  r: number,
  color: string,
  strokeBg: string,
): React.ReactNode {
  switch (shape) {
    case 'circle':
      return <circle cx={cx} cy={cy} r={r} fill={color} stroke={strokeBg} strokeWidth={1.3} />;
    case 'ring':
      return <circle cx={cx} cy={cy} r={r} fill={strokeBg} stroke={color} strokeWidth={2.1} />;
    case 'square':
      return (
        <rect
          x={cx - r * 0.88}
          y={cy - r * 0.88}
          width={r * 1.76}
          height={r * 1.76}
          rx={1}
          fill={color}
          stroke={strokeBg}
          strokeWidth={1.2}
        />
      );
    case 'diamond': {
      const d = r * 1.25;
      const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
      return <polygon points={pts} fill={color} stroke={strokeBg} strokeWidth={1.2} />;
    }
    case 'triangleUp': {
      const h = r * 1.25;
      const w = r * 1.15;
      const pts = `${cx},${cy - h} ${cx + w},${cy + h * 0.78} ${cx - w},${cy + h * 0.78}`;
      return <polygon points={pts} fill={color} stroke={strokeBg} strokeWidth={1.2} />;
    }
    case 'triangleDown': {
      const h = r * 1.25;
      const w = r * 1.15;
      const pts = `${cx - w},${cy - h * 0.78} ${cx + w},${cy - h * 0.78} ${cx},${cy + h}`;
      return <polygon points={pts} fill={color} stroke={strokeBg} strokeWidth={1.2} />;
    }
    case 'star': {
      const outer = r * 1.35;
      const inner = r * 0.58;
      const coords: string[] = [];
      for (let i = 0; i < 10; i++) {
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? outer : inner;
        coords.push(`${(cx + Math.cos(angle) * rad).toFixed(1)},${(cy + Math.sin(angle) * rad).toFixed(1)}`);
      }
      return <polygon points={coords.join(' ')} fill={color} stroke={strokeBg} strokeWidth={1} />;
    }
    case 'cross': {
      const d = r * 0.95;
      return (
        <g stroke={color} strokeWidth={2.2} strokeLinecap="round">
          <line x1={cx - d} y1={cy - d} x2={cx + d} y2={cy + d} />
          <line x1={cx + d} y1={cy - d} x2={cx - d} y2={cy + d} />
        </g>
      );
    }
    case 'plus': {
      const d = r * 1.1;
      return (
        <g stroke={color} strokeWidth={2.3} strokeLinecap="round">
          <line x1={cx - d} y1={cy} x2={cx + d} y2={cy} />
          <line x1={cx} y1={cy - d} x2={cx} y2={cy + d} />
        </g>
      );
    }
    case 'hexagon': {
      const rad = r * 1.15;
      const coords: string[] = [];
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        coords.push(`${(cx + Math.cos(angle) * rad).toFixed(1)},${(cy + Math.sin(angle) * rad).toFixed(1)}`);
      }
      return <polygon points={coords.join(' ')} fill={color} stroke={strokeBg} strokeWidth={1.1} />;
    }
    case 'pentagon': {
      const rad = r * 1.18;
      const coords: string[] = [];
      for (let i = 0; i < 5; i++) {
        const angle = ((Math.PI * 2) / 5) * i - Math.PI / 2;
        coords.push(`${(cx + Math.cos(angle) * rad).toFixed(1)},${(cy + Math.sin(angle) * rad).toFixed(1)}`);
      }
      return <polygon points={coords.join(' ')} fill={color} stroke={strokeBg} strokeWidth={1.1} />;
    }
  }
}

export function MetricMarkerGlyph({
  shape,
  color = 'currentColor',
  size = 14,
}: {
  shape: MetricMarkerShape;
  color?: string;
  size?: number;
}) {
  const half = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="shrink-0"
    >
      {renderMarkerGeometry(shape, half, half, size * 0.34, color, 'var(--v2-panel-solid)')}
    </svg>
  );
}

function readDamageSourceVal(
  sources: DamageSourceBreakdown | undefined,
  key: 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other',
): number {
  if (!sources) return 0;
  if (key === 'all') {
    return (
      (sources.battle ?? 0) +
      (sources.skill ?? 0) +
      (sources.card ?? 0) +
      (sources.landEvent ?? 0) +
      (sources.other ?? 0)
    );
  }
  return Number(sources[key] ?? 0) || 0;
}

const PRESETS: ReadonlyArray<{ id: string; label: string; keys: string[] }> = [
  { id: 'combat', label: '攻防输出', keys: ['effectiveDamage', 'damageTaken', 'attack'] },
  { id: 'economy', label: '经济星币', keys: ['earnedGold', 'currentGold', 'transfer'] },
  { id: 'overview', label: '综合战绩', keys: ['effectiveDamage', 'damageTaken', 'currentGold'] },
];

export function MergedMetricsChart({
  metrics,
  cumulative,
  damageSource,
  damageSourceOptions,
  onDamageSourceChange,
  rounds,
  visible,
  colorOf,
  playerName,
  isMobile,
}: {
  metrics: readonly MergedMetricDef[];
  cumulative: boolean;
  damageSource: 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';
  damageSourceOptions: readonly MergedDamageSourceOption[];
  onDamageSourceChange: (next: 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other') => void;
  rounds: number[];
  visible: PlayerPerformancePayload[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
  isMobile: boolean;
}) {
  const { ts } = useI18n();
  const [selectedKeys, setSelectedKeys] = React.useState<string[]>(['effectiveDamage', 'damageTaken']);
  const [scaleMode, setScaleMode] = React.useState<'value' | 'normalized'>('value');

  const selectedMetrics = React.useMemo(() => {
    const picked = metrics.filter((m) => selectedKeys.includes(m.key));
    return picked.length > 0 ? picked : [metrics[1] ?? metrics[0]!];
  }, [metrics, selectedKeys]);

  const toggleMetric = (key: string) => {
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev; // Keep at least 1 active metric
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const getMetricValue = React.useCallback(
    (metric: MergedMetricDef, pt: PerformancePointPayload | undefined): number => {
      if (!pt) return 0;
      if (metric.key === 'damageTaken' && damageSource !== 'all') {
        const src = cumulative ? pt.damageTakenSources : pt.damageTakenDeltaSources;
        return readDamageSourceVal(src, damageSource);
      }
      const field = metric.snapshotOnly || cumulative ? metric.total : metric.delta;
      return Number(pt[field] ?? 0) || 0;
    },
    [cumulative, damageSource],
  );

  // Use dual Y-axis automatically when exactly 2 metrics are selected in 'value' mode
  const useDualAxis = scaleMode === 'value' && selectedMetrics.length === 2;
  const rightAxisMetricKey = useDualAxis ? selectedMetrics[1]!.key : null;

  const { chartData, rawByRound, metricMaxMap } = React.useMemo(() => {
    const playerMaps = visible.map((item) => {
      const pts = new Map<number, PerformancePointPayload>();
      for (const p of item.points ?? []) pts.set(p.round, p);
      return {
        id: String(item.playerId),
        name: playerName(item.playerId),
        color: colorOf(item.playerId),
        pts,
      };
    });

    // First compute per-metric max across visible players for normalization
    const maxMap = new Map<string, number>();
    for (const m of selectedMetrics) {
      let maxVal = 0;
      for (const r of rounds) {
        for (const p of playerMaps) {
          const pt = p.pts.get(r);
          if (!pt) continue;
          const v = getMetricValue(m, pt);
          if (v > maxVal) maxVal = v;
        }
      }
      maxMap.set(m.key, Math.max(1, maxVal));
    }

    const rows: Array<Record<string, number>> = [];
    const lookup = new Map<
      number,
      Record<string, Array<{ id: string; name: string; color: string; val: number; pt?: PerformancePointPayload }>>
    >();

    for (const r of rounds) {
      const row: Record<string, number> = { round: r };
      const roundEntries: Record<
        string,
        Array<{ id: string; name: string; color: string; val: number; pt?: PerformancePointPayload }>
      > = {};

      for (const m of selectedMetrics) {
        const mMax = maxMap.get(m.key) ?? 1;
        const entries: Array<{
          id: string;
          name: string;
          color: string;
          val: number;
          pt?: PerformancePointPayload;
        }> = [];
        for (const p of playerMaps) {
          const pt = p.pts.get(r);
          if (!pt) continue;
          const rawVal = getMetricValue(m, pt);
          const plotted = scaleMode === 'normalized' ? Number(((rawVal / mMax) * 100).toFixed(1)) : rawVal;
          row[`${m.key}__${p.id}`] = plotted;
          entries.push({ id: p.id, name: p.name, color: p.color, val: rawVal, pt });
        }
        entries.sort((a, b) => b.val - a.val);
        roundEntries[m.key] = entries;
      }

      rows.push(row);
      lookup.set(r, roundEntries);
    }

    return { chartData: rows, rawByRound: lookup, metricMaxMap: maxMap };
  }, [colorOf, getMetricValue, playerName, rounds, scaleMode, selectedMetrics, visible]);

  const showDamageSourceBar = selectedKeys.includes('damageTaken');
  const dotRadius = rounds.length > 18 ? 3.5 : 4.6;

  return (
    <article className="performance-card merged-metrics-card">
      <div className="merged-metrics-head">
        <div className="merged-metrics-title-group">
          <div className="performance-card-title">
            <h5>{ts('多指标合并对比图')}</h5>
            <span className="performance-chip">
              {selectedMetrics.length} {ts('项指标')} · {visible.length} {ts('位玩家')}
            </span>
          </div>
          <p className="merged-metrics-hint">
            {ts('颜色区分玩家，端点图形与线型区分数据指标；点选下方标签可自由叠加或取消指标。')}
          </p>
        </div>

        <div className="merged-metrics-actions">
          <div className="merged-presets" role="group" aria-label={ts('快捷组合预设')}>
            {PRESETS.map((preset) => {
              const active =
                preset.keys.length === selectedKeys.length &&
                preset.keys.every((k) => selectedKeys.includes(k));
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`merged-preset-btn${active ? ' active' : ''}`}
                  onClick={() => setSelectedKeys(preset.keys)}
                >
                  {ts(preset.label)}
                </button>
              );
            })}
          </div>
          <SingleToggleGroup<'value' | 'normalized'>
            ariaLabel={ts('纵轴刻度方式')}
            value={scaleMode}
            onChange={setScaleMode}
            options={[
              { value: 'value', label: useDualAxis ? ts('双轴原值') : ts('原始数值') },
              { value: 'normalized', label: ts('归一化 %') },
            ]}
          />
        </div>
      </div>

      {/* Multi-select metric chips with unique SVG endpoint markers */}
      <div className="merged-metric-selector" role="group" aria-label={ts('选择要合并显示的指标')}>
        {metrics.map((m) => {
          const isSelected = selectedKeys.includes(m.key);
          const vis = getMetricVisual(m.key);
          const axisHint =
            isSelected && useDualAxis
              ? m.key === rightAxisMetricKey
                ? ts('右轴')
                : ts('左轴')
              : null;
          return (
            <button
              key={m.key}
              type="button"
              aria-pressed={isSelected}
              className={`merged-metric-pill${isSelected ? ' is-selected' : ''}`}
              onClick={() => toggleMetric(m.key)}
            >
              <MetricMarkerGlyph
                shape={vis.shape}
                color={isSelected ? 'var(--gp-pink)' : 'var(--gp-text-muted)'}
                size={13}
              />
              <span>{ts(m.label)}</span>
              {axisHint ? <em className="merged-axis-tag">{axisHint}</em> : null}
            </button>
          );
        })}
      </div>

      {showDamageSourceBar ? (
        <div className="performance-inline-filter" role="group" aria-label={ts('承伤来源筛选')}>
          <span className="performance-inline-filter-label">{ts('承伤来源')}</span>
          {damageSourceOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`performance-source-pill${damageSource === opt.key ? ' is-active' : ''}`}
              style={opt.color ? ({ '--source-color': opt.color } as React.CSSProperties) : undefined}
              aria-pressed={damageSource === opt.key}
              onClick={() => onDamageSourceChange(opt.key)}
            >
              {opt.color ? <i style={{ background: opt.color }} aria-hidden="true" /> : null}
              <span>{ts(opt.label)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Dual Legend: Marker Shape = Metric, Color = Player */}
      <div className="merged-legend-bar">
        <div className="merged-legend-group">
          <span className="merged-legend-label">{ts('端点图形')}</span>
          {selectedMetrics.map((m) => {
            const vis = getMetricVisual(m.key);
            return (
              <span key={m.key} className="merged-legend-item">
                <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true" className="shrink-0">
                  <line
                    x1="1"
                    y1="7"
                    x2="25"
                    y2="7"
                    stroke="var(--gp-text-sub)"
                    strokeWidth="1.8"
                    strokeDasharray={vis.dash}
                  />
                  {renderMarkerGeometry(vis.shape, 13, 7, 4.4, 'var(--gp-pink)', 'var(--v2-panel-solid)')}
                </svg>
                <span>{ts(m.label)}</span>
              </span>
            );
          })}
        </div>
        <div className="merged-legend-group">
          <span className="merged-legend-label">{ts('玩家配色')}</span>
          {visible.map((p) => (
            <span key={String(p.playerId)} className="merged-legend-item">
              <i className="merged-player-swatch" style={{ background: colorOf(p.playerId) }} aria-hidden="true" />
              <span>{playerName(p.playerId)}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Unified Multi-Metric LineChart with Distinct Per-Metric Endpoint Shapes */}
      <div className="merged-chart-stage" style={{ height: isMobile ? 300 : 380 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{
              top: 12,
              right: useDualAxis ? 8 : 14,
              bottom: 6,
              left: isMobile ? -10 : 0,
            }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
            <XAxis
              dataKey="round"
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--v2-border)' }}
              tickFormatter={(val) => `R${val}`}
            />
            <YAxis
              yAxisId="left"
              width={46}
              domain={scaleMode === 'normalized' ? [0, 100] : [0, 'auto']}
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(val) =>
                scaleMode === 'normalized' ? `${val}%` : fmtNum(Number(val))
              }
            />
            {useDualAxis ? (
              <YAxis
                yAxisId="right"
                orientation="right"
                width={44}
                domain={[0, 'auto']}
                stroke="var(--gp-gold)"
                tick={{ fill: 'var(--gp-gold)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) => fmtNum(Number(val))}
              />
            ) : null}

            <Tooltip
              cursor={{ stroke: 'rgba(244, 63, 126, 0.55)', strokeWidth: 1, strokeDasharray: '4 3' }}
              content={({ active, label }) => {
                if (!active || label == null) return null;
                const roundNum = Number(label);
                const byMetric = rawByRound.get(roundNum);
                if (!byMetric) return null;
                return (
                  <div className="merged-tooltip">
                    <div className="merged-tooltip-head">
                      <strong>
                        {ts('第')} {roundNum} {ts('回合')}
                      </strong>
                      <span>{cumulative ? ts('累计 / 快照') : ts('单回合增量')}</span>
                    </div>
                    <div className="merged-tooltip-sections">
                      {selectedMetrics.map((m) => {
                        const vis = getMetricVisual(m.key);
                        const entries = byMetric[m.key] ?? [];
                        const maxForMetric = metricMaxMap.get(m.key) ?? 1;
                        return (
                          <div key={m.key} className="merged-tooltip-section">
                            <div className="merged-tooltip-metric">
                              <MetricMarkerGlyph shape={vis.shape} color="var(--gp-pink)" size={12} />
                              <span>{ts(m.label)}</span>
                              {scaleMode === 'normalized' ? (
                                <small>max {fmtNum(maxForMetric)}</small>
                              ) : null}
                            </div>
                            <div className="merged-tooltip-rows">
                              {entries.map((e) => (
                                <div key={`${m.key}-${e.id}`} className="merged-tooltip-row">
                                  <i style={{ background: e.color }} aria-hidden="true" />
                                  <span className="merged-tooltip-name">{e.name}</span>
                                  <strong>{fmtNum(e.val)}</strong>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              }}
            />

            {selectedMetrics.flatMap((m) => {
              const vis = getMetricVisual(m.key);
              const axisId = useDualAxis && m.key === rightAxisMetricKey ? 'right' : 'left';
              return visible.map((p) => {
                const pid = String(p.playerId);
                const color = colorOf(p.playerId);
                const dataKey = `${m.key}__${pid}`;
                return (
                  <Line
                    key={dataKey}
                    yAxisId={axisId}
                    type="monotone"
                    dataKey={dataKey}
                    name={`${playerName(p.playerId)} · ${ts(m.label)}`}
                    stroke={color}
                    strokeWidth={2}
                    strokeDasharray={vis.dash}
                    connectNulls
                    isAnimationActive={false}
                    dot={(dotProps) => {
                      const { cx, cy, index } = dotProps;
                      if (typeof cx !== 'number' || typeof cy !== 'number' || Number.isNaN(cx) || Number.isNaN(cy)) {
                        return <g key={`empty-${dataKey}-${index}`} />;
                      }
                      return (
                        <g key={`dot-${dataKey}-${index}`}>
                          {renderMarkerGeometry(vis.shape, cx, cy, dotRadius, color, 'var(--v2-panel-solid)')}
                        </g>
                      );
                    }}
                    activeDot={(dotProps) => {
                      const { cx, cy, index } = dotProps;
                      if (typeof cx !== 'number' || typeof cy !== 'number' || Number.isNaN(cx) || Number.isNaN(cy)) {
                        return <g key={`empty-a-${dataKey}-${index}`} />;
                      }
                      return (
                        <g key={`adot-${dataKey}-${index}`}>
                          {renderMarkerGeometry(vis.shape, cx, cy, dotRadius + 2.2, color, '#ffffff')}
                        </g>
                      );
                    }}
                  />
                );
              });
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}
