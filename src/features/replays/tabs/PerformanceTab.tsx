'use client';

import * as React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { create } from 'zustand';
import { DataTable } from '@/components/data-table/DataTable';
import { Checkbox } from '@/components/ui/checkbox';
import { useI18n } from '@/i18n/context';
import type {
  DamageSourceBreakdown,
  DiceRollPayload,
  PerformancePointPayload,
  PlayerPerformancePayload,
  PlayerSummaryPayload,
  ReplayReportPayload,
} from '@/lib/replay-engine/types';
import { fmtNum, PLAYER_COLORS, SingleToggleGroup } from '../components/ReplayPrimitives';
import { useIsMobileUI } from '@/stores/viewportStore';
import { MergedMetricsChart } from './performance/MergedMetricsChart';

const DICE_KIND_COLORS = {
  move: '#38bdf8',
  battle_attack: '#f43f7e',
  battle_defense: '#f5b942',
  event: '#a855f7',
} as const;

const DAMAGE_SOURCE_COLORS = {
  battle: '#f43f7e',
  skill: '#a855f7',
  card: '#38bdf8',
  landEvent: '#f5b942',
  other: '#94a3b8',
} as const;

type DamageSourceFilter = 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';

const DAMAGE_SOURCE_OPTIONS: ReadonlyArray<{
  key: DamageSourceFilter;
  label: string;
  color?: string;
}> = [
  { key: 'all', label: '全部来源' },
  { key: 'battle', label: '战斗', color: DAMAGE_SOURCE_COLORS.battle },
  { key: 'skill', label: '技能', color: DAMAGE_SOURCE_COLORS.skill },
  { key: 'card', label: '卡牌', color: DAMAGE_SOURCE_COLORS.card },
  { key: 'landEvent', label: '地块/事件', color: DAMAGE_SOURCE_COLORS.landEvent },
  { key: 'other', label: 'Buff/其他', color: DAMAGE_SOURCE_COLORS.other },
];

type PointNumericKey = keyof Pick<
  PerformancePointPayload,
  | 'damage'
  | 'damageDelta'
  | 'effectiveDamage'
  | 'effectiveDamageDelta'
  | 'transfer'
  | 'transferDelta'
  | 'receivedTransfer'
  | 'receivedTransferDelta'
  | 'cards'
  | 'cardsDelta'
  | 'earnedGold'
  | 'earnedGoldDelta'
  | 'currentGold'
  | 'attack'
  | 'damageTaken'
  | 'damageTakenDelta'
  | 'kills'
  | 'killsDelta'
  | 'deaths'
  | 'deathsDelta'
>;

interface MetricConfig {
  key: string;
  label: string;
  tag: string;
  total: PointNumericKey;
  delta: PointNumericKey;
  snapshotOnly?: boolean;
  snapshotLabel?: string;
}

const METRICS: readonly MetricConfig[] = [
  { key: 'damage', label: '造成伤害', tag: '输出', total: 'damage', delta: 'damageDelta' },
  {
    key: 'effectiveDamage',
    label: '有效伤害',
    tag: '有效输出',
    total: 'effectiveDamage',
    delta: 'effectiveDamageDelta',
  },
  {
    key: 'attack',
    label: '攻击成长',
    tag: '攻击',
    total: 'attack',
    delta: 'attack',
    snapshotOnly: true,
    snapshotLabel: '回合开始含筹码',
  },
  {
    key: 'damageTaken',
    label: '受到伤害',
    tag: '承伤',
    total: 'damageTaken',
    delta: 'damageTakenDelta',
  },
  { key: 'transfer', label: '星币转账', tag: '转出', total: 'transfer', delta: 'transferDelta' },
  {
    key: 'receivedTransfer',
    label: '收到转账',
    tag: '受援',
    total: 'receivedTransfer',
    delta: 'receivedTransferDelta',
  },
  { key: 'cards', label: '手牌使用数', tag: '手牌', total: 'cards', delta: 'cardsDelta' },
  { key: 'earnedGold', label: '累计获得星币', tag: '经济', total: 'earnedGold', delta: 'earnedGoldDelta' },
  {
    key: 'currentGold',
    label: '当前持有星币',
    tag: '持币',
    total: 'currentGold',
    delta: 'currentGold',
    snapshotOnly: true,
  },
  { key: 'kills', label: '击破怪物数', tag: '击破', total: 'kills', delta: 'killsDelta' },
  { key: 'deaths', label: '倒地次数', tag: '生存', total: 'deaths', delta: 'deathsDelta' },
];

// Independent micro-store so horizontal hover/touch never re-renders the 11 Recharts SVGs
interface PerfHoverState {
  round: number | null;
  sourceKey: string | null;
  setHover: (round: number | null, sourceKey: string | null) => void;
  clear: () => void;
}

const usePerfHoverStore = create<PerfHoverState>((set, get) => ({
  round: null,
  sourceKey: null,
  setHover: (round, sourceKey) => {
    const cur = get();
    if (cur.round === round && cur.sourceKey === sourceKey) return;
    set({ round, sourceKey });
  },
  clear: () => {
    const cur = get();
    if (cur.round === null && cur.sourceKey === null) return;
    set({ round: null, sourceKey: null });
  },
}));

type DiceScope = 'all' | 'move' | 'battle';

interface DiceHistogramRow {
  face: number;
  label: string;
  total: number;
  move: number;
  battleAttack: number;
  battleDefense: number;
  event: number;
}

interface DiceSummaryStats {
  rollCount: number;
  dieCount: number;
  avgText: string;
  avgValue: number;
  sixCount: number;
  oneCount: number;
  controlledCount: number;
  hasEventDice: boolean;
  rows: DiceHistogramRow[];
}

function readDamageSource(sources: DamageSourceBreakdown | undefined, key: DamageSourceFilter): number {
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

function normalizeDiceKind(roll: DiceRollPayload): 'move' | 'battle_attack' | 'battle_defense' | 'event' {
  const k = roll.kind ?? 'move';
  if (k === 'battle_attack' || k === 'battle_defense' || k === 'event') return k;
  return 'move';
}

function buildDiceStats(dice: DiceRollPayload[], scope: DiceScope): DiceSummaryStats {
  const scopedRolls = dice.filter((roll) => {
    const kind = normalizeDiceKind(roll);
    if (scope === 'move') return kind === 'move';
    if (scope === 'battle') return kind === 'battle_attack' || kind === 'battle_defense';
    return true;
  });

  const bucketMap = new Map<
    number,
    { move: number; battleAttack: number; battleDefense: number; event: number }
  >();
  for (let face = 1; face <= 6; face += 1) {
    bucketMap.set(face, { move: 0, battleAttack: 0, battleDefense: 0, event: 0 });
  }

  let dieCount = 0;
  let sum = 0;
  let sixCount = 0;
  let oneCount = 0;
  let hasEventDice = false;
  const controlledCount = scopedRolls.filter((r) => Boolean(r.controlled)).length;

  for (const roll of scopedRolls) {
    const kind = normalizeDiceKind(roll);
    for (const raw of roll.values ?? []) {
      const val = Number(raw);
      if (!Number.isFinite(val) || val <= 0) continue;
      dieCount += 1;
      sum += val;
      if (val === 6) sixCount += 1;
      if (val === 1) oneCount += 1;
      const entry = bucketMap.get(val) ?? { move: 0, battleAttack: 0, battleDefense: 0, event: 0 };
      if (kind === 'move') entry.move += 1;
      else if (kind === 'battle_attack') entry.battleAttack += 1;
      else if (kind === 'battle_defense') entry.battleDefense += 1;
      else {
        entry.event += 1;
        hasEventDice = true;
      }
      bucketMap.set(val, entry);
    }
  }

  const rows: DiceHistogramRow[] = [...bucketMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([face, counts]) => ({
      face,
      label: `${face} 点`,
      total: counts.move + counts.battleAttack + counts.battleDefense + counts.event,
      move: counts.move,
      battleAttack: counts.battleAttack,
      battleDefense: counts.battleDefense,
      event: counts.event,
    }));

  const avgValue = dieCount > 0 ? sum / dieCount : 0;
  return {
    rollCount: scopedRolls.length,
    dieCount,
    avgText: dieCount > 0 ? avgValue.toFixed(2) : '—',
    avgValue,
    sixCount,
    oneCount,
    controlledCount,
    hasEventDice,
    rows,
  };
}

const NICE_STEPS = [1, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

function calcNiceYScale(rawMax: number): { yMax: number; yTicks: number[] } {
  const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 1;
  const roughStep = safeMax / 4;
  const power = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / power;
  const niceFraction = NICE_STEPS.find((candidate) => candidate >= fraction) ?? 10;
  const step = Math.max(1, niceFraction * power);
  const yMax = step * 4;
  return {
    yMax,
    yTicks: [0, step, step * 2, step * 3, yMax],
  };
}

interface SyncRoundPlayerEntry {
  id: string;
  name: string;
  color: string;
  val: number | null;
  pt: PerformancePointPayload | undefined;
}

const SyncSectionSubtitle = memo(function SyncSectionSubtitle() {
  const { ts } = useI18n();
  const hoveredRound = usePerfHoverStore((s) => s.round);
  return (
    <p>
      {hoveredRound != null
        ? ts(`当前正在同步对照第 ${hoveredRound} 回合的所有图表纵坐标数值。`)
        : ts(
            '悬停或触摸拖动任意图表即可跟随查看详情并同步高亮同回合数值；攻击成长取行动回合开始时的面板攻击力（含筹码）。',
          )}
    </p>
  );
});

const SyncPlotOverlay = memo(function SyncPlotOverlay({
  metric,
  rounds,
  roundIndexMap,
  rowsByRound,
  yMax,
}: {
  metric: MetricConfig;
  rounds: number[];
  roundIndexMap: Map<number, number>;
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  yMax: number;
}) {
  const hoveredRound = usePerfHoverStore((s) => s.round);
  const sourceKey = usePerfHoverStore((s) => s.sourceKey);

  if (hoveredRound == null) return null;
  const idx = roundIndexMap.get(hoveredRound);
  if (idx == null) return null;

  const isSource = sourceKey === metric.key;
  const ratio = rounds.length > 1 ? idx / (rounds.length - 1) : 0.5;
  const entries = rowsByRound.get(hoveredRound) ?? [];

  return (
    <div
      className={`performance-plot-overlay ${isSource ? 'is-source' : 'is-sibling'}`}
      aria-hidden="true"
    >
      <div
        className={`performance-crosshair-rail ${isSource ? 'is-source' : 'is-sibling'}`}
        style={{ transform: `translate3d(${ratio * 100}%, 0, 0)` }}
      >
        {!isSource ? (
          <span
            className="performance-crosshair-badge"
            style={{
              transform:
                ratio > 0.85
                  ? 'translateX(-100%)'
                  : ratio < 0.15
                    ? 'translateX(0)'
                    : 'translateX(-50%)',
            }}
          >
            R{hoveredRound}
          </span>
        ) : null}
        {entries.map((entry) => {
          if (entry.val == null) return null;
          const yRatio = Math.min(1, Math.max(0, 1 - entry.val / yMax));
          return (
            <span
              key={entry.id}
              className={`performance-crosshair-dot ${isSource ? 'is-source' : 'is-sibling'}`}
              style={
                {
                  top: `${yRatio * 100}%`,
                  background: entry.color,
                  '--dot-color': entry.color,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>
    </div>
  );
});

const SyncValueStrip = memo(function SyncValueStrip({
  metricKey,
  rounds,
  rowsByRound,
  fallbackEntries,
}: {
  metricKey: string;
  rounds: number[];
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  fallbackEntries: SyncRoundPlayerEntry[];
}) {
  const { ts } = useI18n();
  const hoveredRound = usePerfHoverStore((s) => s.round);
  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const activeRound = hoveredRound ?? lastRound;
  const entries = (activeRound != null ? rowsByRound.get(activeRound) : undefined) ?? fallbackEntries;

  return (
    <div
      className={`performance-sync-strip${hoveredRound != null ? ' is-live' : ''}`}
      aria-live="off"
    >
      <span className="performance-sync-round">
        {hoveredRound != null
          ? `R${hoveredRound}`
          : activeRound != null
            ? `${ts('末')} R${activeRound}`
            : '—'}
      </span>
      <div className="performance-sync-values">
        {entries.map((entry) => (
          <span key={entry.id} className="performance-sync-chip">
            <i style={{ background: entry.color }} aria-hidden="true" />
            <span className="performance-sync-name">{entry.name}</span>
            <strong>
              {entry.val != null ? fmtNum(entry.val) : '—'}
              {metricKey === 'attack' && entry.pt && (entry.pt.relicAttackBonus ?? 0) > 0
                ? ` (+${entry.pt.relicAttackBonus})`
                : ''}
            </strong>
          </span>
        ))}
      </div>
    </div>
  );
});

const MetricTooltipBody = memo(function MetricTooltipBody({
  active,
  label,
  metric,
  modeText,
  rowsByRound,
  renderTooltipRowDetail,
}: {
  active?: boolean;
  label?: string | number;
  metric: MetricConfig;
  modeText: string;
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  renderTooltipRowDetail: (pt: PerformancePointPayload | undefined) => ReactNode;
}) {
  const { ts } = useI18n();
  const activeSourceKey = usePerfHoverStore((s) => s.sourceKey);
  const hoveredRound = usePerfHoverStore((s) => s.round);
  if (!active || hoveredRound == null || activeSourceKey !== metric.key) return null;
  const roundNum = hoveredRound ?? Number(label);
  const entries = rowsByRound.get(roundNum);
  if (!entries?.length) return null;
  return (
    <div className="merged-tooltip">
      <div className="merged-tooltip-head">
        <strong>
          {ts('第')} {roundNum} {ts('回合')} · {ts(metric.label)}
        </strong>
        <span>{modeText}</span>
      </div>
      <div className="merged-tooltip-rows">
        {entries.map((entry) => (
          <div key={entry.id} className="merged-tooltip-row">
            <i style={{ background: entry.color }} aria-hidden="true" />
            <span className="merged-tooltip-name">{entry.name}</span>
            <strong>{entry.val != null ? fmtNum(entry.val) : ts('未记录')}</strong>
            {renderTooltipRowDetail(entry.pt)}
          </div>
        ))}
      </div>
    </div>
  );
});

const PureMetricAreaChart = memo(function PureMetricAreaChart({
  metric,
  modeText,
  chartData,
  rowsByRound,
  visible,
  colorOf,
  playerName,
  yMax,
  yTicks,
  renderTooltipRowDetail,
  captureMode = false,
}: {
  metric: MetricConfig;
  modeText: string;
  chartData: Array<Record<string, number>>;
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  visible: PlayerPerformancePayload[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
  yMax: number;
  yTicks: number[];
  renderTooltipRowDetail: (pt: PerformancePointPayload | undefined) => ReactNode;
  captureMode?: boolean;
}) {
  return (
    <div className="performance-chart-svg-layer">
      <ResponsiveContainer width="100%" height="100%" minHeight={214} debounce={captureMode ? 0 : 120}>
        <AreaChart data={chartData} margin={{ top: 10, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
          <XAxis
            dataKey="round"
            height={30}
            stroke="var(--gp-text-muted)"
            tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--v2-border)' }}
            tickFormatter={(val) => `R${val}`}
          />
          <YAxis
            width={44}
            domain={[0, yMax]}
            ticks={yTicks}
            stroke="var(--gp-text-muted)"
            tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val) => fmtNum(Number(val))}
          />
          <Tooltip
            cursor={false}
            content={({ active, label }) => (
              <MetricTooltipBody
                active={active}
                label={label}
                metric={metric}
                modeText={modeText}
                rowsByRound={rowsByRound}
                renderTooltipRowDetail={renderTooltipRowDetail}
              />
            )}
          />
          {visible.map((item) => {
            const idStr = String(item.playerId);
            const color = colorOf(item.playerId);
            const dotRadius = chartData.length > 18 ? 2.8 : 3.6;
            return (
              <Area
                key={idStr}
                type="monotone"
                dataKey={idStr}
                name={playerName(item.playerId)}
                stroke={color}
                strokeWidth={2.2}
                fill={color}
                fillOpacity={0.07}
                dot={{ r: dotRadius, fill: color, stroke: 'var(--v2-panel-solid)', strokeWidth: 1.2 }}
                activeDot={false}
                connectNulls
                isAnimationActive={false}
              />
            );
          })}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
});

const MetricTrendCard = memo(function MetricTrendCard({
  metric,
  cumulative,
  damageSource,
  onDamageSourceChange,
  rounds,
  visible,
  players,
  colorOf,
  playerName,
  captureMode = false,
}: {
  metric: MetricConfig;
  cumulative: boolean;
  damageSource: DamageSourceFilter;
  onDamageSourceChange: (next: DamageSourceFilter) => void;
  rounds: number[];
  visible: PlayerPerformancePayload[];
  players: PlayerSummaryPayload[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
  captureMode?: boolean;
}) {
  const { ts } = useI18n();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingRoundRef = useRef<number | null | undefined>(undefined);
  const setHover = usePerfHoverStore((s) => s.setHover);
  const isSnapshot = Boolean(metric.snapshotOnly);
  const field = (isSnapshot || cumulative ? metric.total : metric.delta) as PointNumericKey;
  const modeText = metric.snapshotLabel
    ? ts(metric.snapshotLabel)
    : isSnapshot
      ? ts('回合末快照')
      : cumulative
        ? ts('累计')
        : ts('单回合增量');

  const getValue = useCallback(
    (pt: PerformancePointPayload | undefined): number => {
      if (!pt) return 0;
      if (metric.key === 'damageTaken' && damageSource !== 'all') {
        const src = cumulative ? pt.damageTakenSources : pt.damageTakenDeltaSources;
        return readDamageSource(src, damageSource);
      }
      return Number(pt[field]) || 0;
    },
    [cumulative, damageSource, field, metric.key],
  );

  const roundIndexMap = useMemo(() => {
    const map = new Map<number, number>();
    rounds.forEach((r, idx) => map.set(r, idx));
    return map;
  }, [rounds]);

  const { chartData, rowsByRound, fallbackEntries, yMax, yTicks } = useMemo(() => {
    const rows: Array<Record<string, number>> = [];
    const roundMap = new Map<number, SyncRoundPlayerEntry[]>();
    const playerPointMaps = visible.map((item) => {
      const ptsByRound = new Map<number, PerformancePointPayload>();
      for (const pt of item.points ?? []) {
        ptsByRound.set(pt.round, pt);
      }
      return {
        id: String(item.playerId),
        name: playerName(item.playerId),
        color: colorOf(item.playerId),
        ptsByRound,
      };
    });

    let maxVal = 0;
    for (const r of rounds) {
      const chartRow: Record<string, number> = { round: r };
      const syncEntries: SyncRoundPlayerEntry[] = [];
      for (const p of playerPointMaps) {
        const pt = p.ptsByRound.get(r);
        const val = pt ? getValue(pt) : null;
        if (val != null) {
          chartRow[p.id] = val;
          if (val > maxVal) maxVal = val;
        }
        syncEntries.push({ id: p.id, name: p.name, color: p.color, val, pt });
      }
      syncEntries.sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
      rows.push(chartRow);
      roundMap.set(r, syncEntries);
    }

    const scale = calcNiceYScale(maxVal);
    return {
      chartData: rows,
      rowsByRound: roundMap,
      fallbackEntries: playerPointMaps.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        val: null,
        pt: undefined,
      })),
      yMax: scale.yMax,
      yTicks: scale.yTicks,
    };
  }, [colorOf, getValue, playerName, rounds, visible]);

  const leaderSummary = useMemo(() => {
    if (!visible.length) return null;
    let bestId: string | number | null = null;
    let bestValue = -Infinity;
    for (const item of visible) {
      const pts = item.points ?? [];
      if (!pts.length) continue;
      const value =
        metric.key === 'attack'
          ? Math.max(...pts.map((p) => getValue(p)))
          : isSnapshot || cumulative
            ? getValue(pts[pts.length - 1])
            : Math.max(...pts.map((p) => getValue(p)));
      if (value > bestValue) {
        bestValue = value;
        bestId = item.playerId;
      }
    }
    if (bestId == null || !Number.isFinite(bestValue)) return null;
    const heroName = players.find((p) => String(p.id) === String(bestId))?.heroName;
    return {
      playerId: bestId,
      name: playerName(bestId),
      heroName,
      value: bestValue,
      color: colorOf(bestId),
    };
  }, [colorOf, cumulative, getValue, isSnapshot, metric.key, playerName, players, visible]);

  const renderTooltipRowDetail = useCallback(
    (pt: PerformancePointPayload | undefined): ReactNode => {
      if (!pt) return null;
      if (metric.key === 'attack') {
        const bonusItems = pt.attackBonusItems ?? [];
        const base = pt.baseAttack ?? pt.attack ?? 0;
        if (!bonusItems.length) {
          return <em className="performance-tip-sub">（{ts('面板')} {fmtNum(base)}）</em>;
        }
        return (
          <em className="performance-tip-sub">
            （{ts('面板')} {fmtNum(base)}
            {bonusItems.map((b) => ` + ${b.name ?? ts('筹码')} ${fmtNum(b.value ?? 0)}`).join('')}）
          </em>
        );
      }
      if (metric.key === 'effectiveDamage') {
        const raw = Number(cumulative ? pt.damage : pt.damageDelta) || 0;
        const eff = getValue(pt);
        if (raw > 0) {
          const pct = Math.min(100, Math.round((eff / raw) * 100));
          return (
            <em className="performance-tip-sub">
              （{ts('总伤害')} {fmtNum(raw)} · {pct}%）
            </em>
          );
        }
        return null;
      }
      if (metric.key === 'damageTaken') {
        const src = cumulative ? pt.damageTakenSources : pt.damageTakenDeltaSources;
        if (!src) return null;
        const parts = [
          src.battle ? `${ts('战斗')}${src.battle}` : '',
          src.skill ? `${ts('技能')}${src.skill}` : '',
          src.card ? `${ts('卡牌')}${src.card}` : '',
          src.landEvent ? `${ts('地块/事件')}${src.landEvent}` : '',
          src.other ? `${ts('其他')}${src.other}` : '',
        ].filter(Boolean);
        return parts.length ? <em className="performance-tip-sub">（{parts.join(' · ')}）</em> : null;
      }
      return null;
    },
    [cumulative, getValue, metric.key, ts],
  );

  useEffect(() => {
    const invalidate = () => {
      rectRef.current = null;
    };
    window.addEventListener('resize', invalidate);
    return () => {
      window.removeEventListener('resize', invalidate);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const clientXToRound = useCallback(
    (clientX: number): number | null => {
      if (!rounds.length || !Number.isFinite(clientX)) return null;
      let box = rectRef.current;
      if (!box) {
        const el = wrapRef.current;
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        box = { left: rect.left, width: rect.width };
        rectRef.current = box;
      }
      const plotWidth = Math.max(1, box.width - 56);
      const ratio = Math.min(1, Math.max(0, (clientX - box.left - 44) / plotWidth));
      const idx = rounds.length > 1 ? Math.round(ratio * (rounds.length - 1)) : 0;
      return rounds[idx] ?? null;
    },
    [rounds],
  );

  const scheduleHover = useCallback(
    (nextRound: number | null) => {
      if (pendingRoundRef.current === nextRound && rafRef.current != null) return;
      pendingRoundRef.current = nextRound;
      if (rafRef.current != null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const targetRound = pendingRoundRef.current;
        pendingRoundRef.current = undefined;
        if (targetRound === undefined) return;
        setHover(targetRound, targetRound == null ? null : metric.key);
      });
    },
    [metric.key, setHover],
  );

  const syncFromClientX = useCallback(
    (clientX: number) => {
      const round = clientXToRound(clientX);
      if (round == null) return;
      const cur = usePerfHoverStore.getState();
      if (cur.round === round && cur.sourceKey === metric.key && pendingRoundRef.current === undefined) {
        return;
      }
      scheduleHover(round);
    },
    [clientXToRound, metric.key, scheduleHover],
  );

  const clearSync = useCallback(() => {
    rectRef.current = null;
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingRoundRef.current = undefined;
    const cur = usePerfHoverStore.getState();
    if (cur.sourceKey === metric.key || cur.round != null) {
      setHover(null, null);
    }
  }, [metric.key, setHover]);

  return (
    <article className="performance-chart-card performance-metric-card">
      <header className="performance-card-head">
        <div className="performance-card-title">
          <h4>{ts(metric.label)}</h4>
          <span className="performance-tag">{ts(metric.tag)}</span>
          <span className="performance-mode-pill">{modeText}</span>
        </div>
        {leaderSummary ? (
          <div
            className="performance-leader-pill"
            title={
              leaderSummary.heroName
                ? `${leaderSummary.name}（${leaderSummary.heroName}）`
                : leaderSummary.name
            }
          >
            <i style={{ background: leaderSummary.color }} aria-hidden="true" />
            <span>
              {metric.key === 'attack' || (!isSnapshot && !cumulative)
                ? ts('峰值')
                : ts('最高')}{' '}
              {fmtNum(leaderSummary.value)}
            </span>
          </div>
        ) : null}
      </header>

      {metric.key === 'damageTaken' ? (
        <div className="performance-source-filters" role="group" aria-label={ts('承伤来源筛选')}>
          {DAMAGE_SOURCE_OPTIONS.map((opt) => {
            const active = damageSource === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                className={`performance-source-pill${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onDamageSourceChange(opt.key)}
              >
                {opt.color ? <i style={{ background: opt.color }} aria-hidden="true" /> : null}
                <span>{ts(opt.label)}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <SyncValueStrip
        metricKey={metric.key}
        rounds={rounds}
        rowsByRound={rowsByRound}
        fallbackEntries={fallbackEntries}
      />

      <div
        ref={wrapRef}
        className="performance-chart performance-chart-synced-wrap"
        role="img"
        aria-label={`${ts(metric.label)} · ${modeText}`}
        onMouseMove={(e) => syncFromClientX(e.clientX)}
        onMouseLeave={clearSync}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) syncFromClientX(t.clientX);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) syncFromClientX(t.clientX);
        }}
        onTouchEnd={clearSync}
        onTouchCancel={clearSync}
      >
        <PureMetricAreaChart
          metric={metric}
          modeText={modeText}
          chartData={chartData}
          rowsByRound={rowsByRound}
          visible={visible}
          colorOf={colorOf}
          playerName={playerName}
          yMax={yMax}
          yTicks={yTicks}
          renderTooltipRowDetail={renderTooltipRowDetail}
          captureMode={captureMode}
        />
        <SyncPlotOverlay
          metric={metric}
          rounds={rounds}
          roundIndexMap={roundIndexMap}
          rowsByRound={rowsByRound}
          yMax={yMax}
        />
      </div>
    </article>
  );
});

const PlayerDiceHistogramCard = memo(function PlayerDiceHistogramCard({
  playerId,
  name,
  heroName,
  color,
  dice,
  scope,
}: {
  playerId: string | number;
  name: string;
  heroName?: string;
  color: string;
  dice: DiceRollPayload[];
  scope: DiceScope;
}) {
  const { ts } = useI18n();
  const stats = useMemo(() => buildDiceStats(dice, scope), [dice, scope]);

  return (
    <article
      className="performance-dice-card"
      style={{ '--player-color': color } as React.CSSProperties}
    >
      <header className="performance-dice-head">
        <div>
          <h4>{name}</h4>
          {heroName ? <small className="performance-dice-hero">{heroName}</small> : null}
        </div>
        <div className="performance-dice-avg">
          <small>{ts('均点')}</small>
          <strong>{stats.avgText}</strong>
        </div>
      </header>

      <div className="performance-dice-pills">
        <span>
          {fmtNum(stats.dieCount)} {ts('颗骰子')}
        </span>
        {scope === 'move' && stats.controlledCount > 0 ? (
          <span className="pill-accent">
            {ts('遥控')} {fmtNum(stats.controlledCount)} {ts('次')}
          </span>
        ) : null}
        {stats.dieCount > 0 ? (
          <>
            <span>6 点 ×{fmtNum(stats.sixCount)}</span>
            <span>1 点 ×{fmtNum(stats.oneCount)}</span>
          </>
        ) : null}
      </div>

      {stats.dieCount > 0 ? (
        <div
          className="performance-dice-chart"
          role="img"
          aria-label={`${name} ${scope} 骰子点数分布`}
          style={{ width: '100%', height: 196 }}
        >
          <ResponsiveContainer width="100%" height={196} debounce={120}>
            <BarChart
              data={stats.rows}
              margin={{ top: 10, right: 8, bottom: 2, left: -12 }}
              barCategoryGap="22%"
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="var(--gp-text-muted)"
                tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--v2-border)' }}
              />
              <YAxis
                allowDecimals={false}
                width={38}
                stroke="var(--gp-text-muted)"
                tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as DiceHistogramRow | undefined;
                  if (!row) return null;
                  return (
                    <div className="performance-tooltip" style={{ marginTop: 0 }}>
                      <strong>
                        {name} · {row.label}（{ts('共')} {row.total} {ts('次')}）
                      </strong>
                      {scope === 'all' ? (
                        <>
                          <span style={{ '--player-color': DICE_KIND_COLORS.move } as React.CSSProperties}>
                            {ts('移动掷骰')}：{row.move} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                          {stats.hasEventDice ? (
                            <span style={{ '--player-color': DICE_KIND_COLORS.event } as React.CSSProperties}>
                              {ts('事件 / 炸弹 / 赌场')}：{row.event} 次
                            </span>
                          ) : null}
                        </>
                      ) : scope === 'battle' ? (
                        <>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                        </>
                      ) : (
                        <span style={{ '--player-color': color } as React.CSSProperties}>
                          {ts('移动掷骰')}：{row.move} 次
                        </span>
                      )}
                    </div>
                  );
                }}
              />
              {scope === 'all' ? (
                <>
                  <Bar
                    dataKey="move"
                    name={ts('移动掷骰')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.move}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="battleAttack"
                    name={ts('战斗攻击')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_attack}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="battleDefense"
                    name={ts('防御 / 闪避')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_defense}
                    radius={stats.hasEventDice ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  {stats.hasEventDice ? (
                    <Bar
                      dataKey="event"
                      name={ts('事件 / 炸弹 / 赌场')}
                      stackId={`dice-${playerId}`}
                      fill={DICE_KIND_COLORS.event}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  ) : null}
                </>
              ) : scope === 'battle' ? (
                <>
                  <Bar
                    dataKey="battleAttack"
                    name={ts('战斗攻击')}
                    stackId={`battle-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_attack}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="battleDefense"
                    name={ts('防御 / 闪避')}
                    stackId={`battle-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_defense}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                </>
              ) : (
                <Bar dataKey="move" name={ts('移动掷骰')} radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  {stats.rows.map((entry) => (
                    <Cell
                      key={entry.face}
                      fill={color}
                      fillOpacity={entry.face === 6 ? 1 : entry.face === 1 ? 0.55 : 0.82}
                    />
                  ))}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="performance-note">{ts('本局未记录该类型的掷骰数据')}</p>
      )}
    </article>
  );
});

interface RoundDetailRow {
  rowKey: string;
  playerName: string;
  round: number;
  damageDelta: number;
  damage: number;
  effectiveDamageDelta: number;
  effectiveDamage: number;
  attack: number;
  baseAttack: number;
  relicAttackBonus: number;
  damageTakenDelta: number;
  damageTaken: number;
  transferDelta: number;
  transfer: number;
  receivedTransferDelta: number;
  receivedTransfer: number;
  currentGold: number;
  killsDelta: number;
  deaths: number;
}

export function PerformanceTab({
  report,
  captureMode = false,
}: {
  report: ReplayReportPayload;
  captureMode?: boolean;
}) {
  const { ts } = useI18n();
  const isMobileUI = useIsMobileUI();
  const data = report.performance ?? [];
  const players = report.players ?? [];

  const [cumulative, setCumulative] = useState(true);
  const [chartLayoutOverride, setChartLayoutOverride] = useState<'split' | 'merged' | null>(null);
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(() => new Set());
  const [damageSource, setDamageSource] = useState<DamageSourceFilter>('all');

  const mergedMode = captureMode
    ? false
    : (chartLayoutOverride ?? (isMobileUI ? 'merged' : 'split')) === 'merged';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        usePerfHoverStore.getState().clear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      usePerfHoverStore.getState().clear();
    };
  }, []);

  const colorOf = useCallback(
    (id: string | number): string => {
      const idx = Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
      return PLAYER_COLORS[idx % PLAYER_COLORS.length] ?? '#ef4444';
    },
    [players],
  );
  const playerMeta = useCallback(
    (id: string | number) => players.find((p) => String(p.id) === String(id)),
    [players],
  );
  const playerName = useCallback(
    (id: string | number) => playerMeta(id)?.nickname || `玩家 ${id}`,
    [playerMeta],
  );

  const rounds = useMemo(
    () =>
      [...new Set(data.flatMap((item) => (item.points ?? []).map((pt) => pt.round)))].sort(
        (a, b) => a - b,
      ),
    [data],
  );

  const visible = useMemo(
    () => data.filter((item) => !hiddenPlayers.has(String(item.playerId))),
    [data, hiddenPlayers],
  );

  const damageTakenOverviewData = useMemo(
    () =>
      visible.map((item) => {
        const meta = playerMeta(item.playerId);
        const lastPt = item.points?.[item.points.length - 1];
        const src = meta?.damageTakenSources ?? lastPt?.damageTakenSources;
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: meta?.heroName ?? '',
          battle: src?.battle ?? 0,
          skill: src?.skill ?? 0,
          card: src?.card ?? 0,
          landEvent: src?.landEvent ?? 0,
          other: src?.other ?? 0,
          total: readDamageSource(src, 'all'),
        };
      }),
    [playerMeta, playerName, visible],
  );

  const hasDamageTakenSources = useMemo(
    () => damageTakenOverviewData.some((row) => row.total > 0),
    [damageTakenOverviewData],
  );

  const diceOverviewData = useMemo(
    () =>
      visible.map((item) => {
        const dice = item.dice ?? [];
        const allStats = buildDiceStats(dice, 'all');
        const moveStats = buildDiceStats(dice, 'move');
        const battleStats = buildDiceStats(dice, 'battle');
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: playerMeta(item.playerId)?.heroName ?? '',
          allAvg: Number(allStats.avgValue.toFixed(2)),
          moveAvg: Number(moveStats.avgValue.toFixed(2)),
          battleAvg: Number(battleStats.avgValue.toFixed(2)),
          allCount: allStats.dieCount,
          moveCount: moveStats.dieCount,
          battleCount: battleStats.dieCount,
        };
      }),
    [playerMeta, playerName, visible],
  );

  const totalDiceCount = useMemo(
    () =>
      data.reduce(
        (sum, item) =>
          sum + (item.dice ?? []).reduce((inner, roll) => inner + (roll.values?.length ?? 0), 0),
        0,
      ),
    [data],
  );

  const hasBattleDice = useMemo(
    () =>
      data.some((item) =>
        (item.dice ?? []).some(
          (roll) => roll.kind === 'battle_attack' || roll.kind === 'battle_defense',
        ),
      ),
    [data],
  );

  // 10-column settlement DataTable matching Toys ReplaysPerformanceTab exactly
  const settlementColumns = useMemo<ColumnDef<PlayerSummaryPayload, unknown>[]>(
    () => [
      {
        accessorKey: 'nickname',
        header: ts('玩家 / 角色'),
        cell: ({ row }) => {
          const p = row.original;
          return (
            <span className="performance-table-player">
              <i style={{ background: colorOf(p.id) }} aria-hidden="true" />
              <strong>{p.nickname}</strong>
              {p.heroName ? <small>{p.heroName}</small> : null}
            </span>
          );
        },
      },
      {
        accessorKey: 'damage',
        header: ts('造成伤害'),
        cell: ({ row }) => fmtNum(row.original.damage),
      },
      {
        accessorKey: 'effectiveDamage',
        header: ts('有效伤害'),
        cell: ({ row }) => (
          <span style={{ color: '#38bdf8', fontWeight: 700 }}>
            {fmtNum(row.original.effectiveDamage ?? 0)}
          </span>
        ),
      },
      {
        accessorKey: 'injured',
        header: ts('承受伤害'),
        cell: ({ row }) => fmtNum(row.original.injured),
      },
      {
        accessorKey: 'healing',
        header: ts('恢复生命'),
        cell: ({ row }) => fmtNum(row.original.healing),
      },
      {
        accessorKey: 'transferGold',
        header: ts('转出星币'),
        cell: ({ row }) => (
          <span style={{ color: 'var(--gp-gold)', fontWeight: 800 }}>
            {fmtNum(row.original.transferGold ?? 0)}
          </span>
        ),
      },
      {
        accessorKey: 'receivedTransferGold',
        header: ts('收到转账'),
        cell: ({ row }) => (
          <span style={{ color: '#4ade80', fontWeight: 800 }}>
            {fmtNum(row.original.receivedTransferGold ?? 0)}
          </span>
        ),
      },
      {
        accessorKey: 'kills',
        header: ts('击破怪物'),
        cell: ({ row }) => fmtNum(row.original.kills),
      },
      {
        accessorKey: 'movePoints',
        header: ts('累计步数'),
        cell: ({ row }) => fmtNum(row.original.movePoints),
      },
      {
        accessorKey: 'usedCards',
        header: ts('手牌 / 技能'),
        cell: ({ row }) => `${fmtNum(row.original.usedCards)} / ${fmtNum(row.original.usedSkills)}`,
      },
    ],
    [colorOf, ts],
  );

  // 16-column raw per-round details table
  const roundDetailRows = useMemo<RoundDetailRow[]>(
    () =>
      data.flatMap((item) =>
        (item.points ?? []).map((pt) => ({
          rowKey: `${item.playerId}-${pt.round}`,
          playerName: playerName(item.playerId),
          round: pt.round,
          damageDelta: pt.damageDelta,
          damage: pt.damage,
          effectiveDamageDelta: pt.effectiveDamageDelta ?? 0,
          effectiveDamage: pt.effectiveDamage ?? 0,
          attack: pt.attack ?? 0,
          baseAttack: pt.baseAttack ?? 0,
          relicAttackBonus: pt.relicAttackBonus ?? 0,
          damageTakenDelta: pt.damageTakenDelta ?? 0,
          damageTaken: pt.damageTaken ?? 0,
          transferDelta: pt.transferDelta,
          transfer: pt.transfer,
          receivedTransferDelta: pt.receivedTransferDelta ?? 0,
          receivedTransfer: pt.receivedTransfer ?? 0,
          currentGold: pt.currentGold,
          killsDelta: pt.killsDelta,
          deaths: pt.deaths,
        })),
      ),
    [data, playerName],
  );

  const roundDetailColumns = useMemo<ColumnDef<RoundDetailRow, unknown>[]>(
    () => [
      { accessorKey: 'playerName', header: ts('玩家') },
      { accessorKey: 'round', header: ts('回合') },
      { accessorKey: 'damageDelta', header: ts('新增伤害'), cell: ({ row }) => fmtNum(row.original.damageDelta) },
      { accessorKey: 'damage', header: ts('累计伤害'), cell: ({ row }) => fmtNum(row.original.damage) },
      {
        accessorKey: 'effectiveDamageDelta',
        header: ts('新增有效伤害'),
        cell: ({ row }) => fmtNum(row.original.effectiveDamageDelta),
      },
      {
        accessorKey: 'effectiveDamage',
        header: ts('累计有效伤害'),
        cell: ({ row }) => fmtNum(row.original.effectiveDamage),
      },
      {
        accessorKey: 'attack',
        header: ts('攻击力(含筹码)'),
        cell: ({ row }) =>
          `${fmtNum(row.original.attack)}${
            row.original.relicAttackBonus > 0
              ? ` (${fmtNum(row.original.baseAttack)}+${fmtNum(row.original.relicAttackBonus)})`
              : ''
          }`,
      },
      {
        accessorKey: 'damageTakenDelta',
        header: ts('新增承伤'),
        cell: ({ row }) => fmtNum(row.original.damageTakenDelta),
      },
      {
        accessorKey: 'damageTaken',
        header: ts('累计承伤'),
        cell: ({ row }) => fmtNum(row.original.damageTaken),
      },
      { accessorKey: 'transferDelta', header: ts('新增转出'), cell: ({ row }) => fmtNum(row.original.transferDelta) },
      { accessorKey: 'transfer', header: ts('累计转出'), cell: ({ row }) => fmtNum(row.original.transfer) },
      {
        accessorKey: 'receivedTransferDelta',
        header: ts('新增收到转账'),
        cell: ({ row }) => fmtNum(row.original.receivedTransferDelta),
      },
      {
        accessorKey: 'receivedTransfer',
        header: ts('累计收到转账'),
        cell: ({ row }) => fmtNum(row.original.receivedTransfer),
      },
      { accessorKey: 'currentGold', header: ts('当前星币'), cell: ({ row }) => fmtNum(row.original.currentGold) },
      { accessorKey: 'killsDelta', header: ts('新增击破'), cell: ({ row }) => fmtNum(row.original.killsDelta) },
      { accessorKey: 'deaths', header: ts('累计倒地'), cell: ({ row }) => fmtNum(row.original.deaths) },
    ],
    [ts],
  );

  if (!data.length) {
    return (
      <div className="replay-view">
        <div className="data-table-card performance-empty" style={{ padding: 30 }}>
          <h3>{ts('对局表现分析')}</h3>
          <p>{ts('当前报告没有逐回合数据，请重新打开原始回放。')}</p>
        </div>
      </div>
    );
  }

  const totalTransfer = players.reduce((sum, p) => sum + (p.transferGold ?? 0), 0);
  const totalEffectiveDamage = players.reduce((sum, p) => sum + (p.effectiveDamage ?? 0), 0);

  return (
    <div
      className="replay-view"
      onScroll={captureMode ? undefined : () => usePerfHoverStore.getState().clear()}
    >
      <section className="performance-panel">
        {captureMode ? (
          <div className="perf-capture-banner">
            <strong>
              {report.match.mapName || ts('对局复盘')} · {report.match.resultText || ''}
              {report.match.difficulty != null ? ` · ${ts('难度')} ${report.match.difficulty}` : ''}
              {report.match.roundCount ? ` · ${report.match.roundCount} ${ts('回合')}` : ''}
              {report.match.durationText ? ` · ${report.match.durationText}` : ''}
            </strong>
            <span>
              {report.match.replayId ? `#${report.match.replayId}` : report.file.fileName} · replay.astralparty.org
            </span>
          </div>
        ) : null}
        <header className="performance-hero">
          <div>
            <p className="performance-eyebrow">{ts('战局复盘')}</p>
            <h3>{ts('对局表现与骰运分析')}</h3>
            <p>
              {ts(
                '逐回合平铺展示输出与有效伤害、行动回合含筹码攻击力成长、多来源承伤、转账往来、手牌与经济走势；鼠标移到任意图表上，所有回合图将同步高亮对应回合的数值。',
              )}
            </p>
          </div>
          <div className="performance-hero-stats">
            <div className="performance-total">
              <small>{ts('有效伤害')}</small>
              <strong>{fmtNum(totalEffectiveDamage)}</strong>
              <span>{ts('点')}</span>
            </div>
            <div className="performance-total">
              <small>{ts('全队转账')}</small>
              <strong>{fmtNum(totalTransfer)}</strong>
              <span>{ts('星币')}</span>
            </div>
            <div className="performance-total">
              <small>{ts('全队掷骰')}</small>
              <strong>{fmtNum(totalDiceCount)}</strong>
              <span>{ts('颗')}</span>
            </div>
          </div>
        </header>

        <div className="performance-controls">
          <div className="performance-control-group">
            <span className="performance-control-label">{ts('指标口径')}</span>
            <SingleToggleGroup<'cumulative' | 'delta'>
              ariaLabel={ts('指标口径')}
              value={cumulative ? 'cumulative' : 'delta'}
              onChange={(next) => setCumulative(next === 'cumulative')}
              options={[
                { value: 'cumulative', label: ts('累计数值') },
                { value: 'delta', label: ts('单回合增量') },
              ]}
            />
          </div>

          <div className="performance-control-group">
            <span className="performance-control-label">{ts('图表模式')}</span>
            <SingleToggleGroup<'split' | 'merged'>
              ariaLabel={ts('图表展示模式')}
              value={mergedMode ? 'merged' : 'split'}
              onChange={(next) => setChartLayoutOverride(next)}
              options={[
                { value: 'split', label: ts('分表展示') },
                { value: 'merged', label: ts('合并图表') },
              ]}
            />
          </div>

          <div className="performance-players">
            {data.map((item) => {
              const idStr = String(item.playerId);
              const meta = playerMeta(item.playerId);
              const checked = !hiddenPlayers.has(idStr);
              return (
                <label
                  key={idStr}
                  className={`performance-player-toggle${checked ? '' : ' is-off'}`}
                  style={{ '--player-color': colorOf(item.playerId) } as React.CSSProperties}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(nextChecked) => {
                      setHiddenPlayers((prev) => {
                        const next = new Set(prev);
                        if (nextChecked) next.delete(idStr);
                        else next.add(idStr);
                        return next;
                      });
                    }}
                    className="size-3.5"
                  />
                  <span>
                    {playerName(item.playerId)}
                    {meta?.heroName ? ` · ${meta.heroName}` : ''}
                  </span>
                </label>
              );
            })}
            {hiddenPlayers.size > 0 ? (
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                onClick={() => setHiddenPlayers(new Set())}
              >
                {ts('全部显示')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="performance-section-head">
          <h4>{mergedMode ? ts('多指标合并走势对比') : ts('逐回合核心指标走势')}</h4>
          {mergedMode ? (
            <p>
              {ts(
                '已将多个回合趋势合并至同一图表，不同指标采用独立端点图形与线型；随时可切回「分表展示」查看全部 11 项独立曲线。',
              )}
            </p>
          ) : (
            <SyncSectionSubtitle />
          )}
        </div>

        {mergedMode ? (
          <MergedMetricsChart
            metrics={METRICS}
            cumulative={cumulative}
            damageSource={damageSource}
            damageSourceOptions={DAMAGE_SOURCE_OPTIONS}
            onDamageSourceChange={setDamageSource}
            rounds={rounds}
            visible={visible}
            colorOf={colorOf}
            playerName={playerName}
            isMobile={isMobileUI}
          />
        ) : (
          <div className="performance-charts-grid">
            {METRICS.map((metric) => (
              <MetricTrendCard
                key={metric.key}
                metric={metric}
                cumulative={cumulative}
                damageSource={damageSource}
                onDamageSourceChange={setDamageSource}
                rounds={rounds}
                visible={visible}
                players={players}
                colorOf={colorOf}
                playerName={playerName}
                captureMode={captureMode}
              />
            ))}
          </div>
        )}

        <div className="performance-section-head">
          <h4>{ts('玩家承受伤害来源构成')}</h4>
          <p>
            {hasDamageTakenSources
              ? ts('按战斗、技能、卡牌、地块/事件与 Buff/其他拆分每位玩家整局承受的实际伤害。')
              : ts('本局回放未记录到逐帧扣血来源数据。')}
          </p>
        </div>
        {hasDamageTakenSources ? (
          <div className="performance-chart-card">
            <div
              className="performance-chart"
              role="img"
              aria-label={ts('玩家承受伤害来源构成')}
              style={{ width: '100%', height: 240 }}
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  data={damageTakenOverviewData}
                  margin={{ top: 12, right: 20, bottom: 4, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="var(--gp-text-muted)"
                    tick={{ fill: 'var(--gp-text-sub)', fontSize: 12 }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--v2-border)' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    width={42}
                    stroke="var(--gp-text-muted)"
                    tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, color: 'var(--gp-text-sub)' }} iconType="circle" />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]?.payload as
                        | (typeof damageTakenOverviewData)[number]
                        | undefined;
                      if (!row) return null;
                      return (
                        <div className="performance-tooltip" style={{ marginTop: 0 }}>
                          <strong>
                            {row.name}
                            {row.heroName ? ` · ${row.heroName}` : ''}（{ts('总承伤')}{' '}
                            {fmtNum(row.total)}）
                          </strong>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.battle } as React.CSSProperties}>
                            {ts('战斗伤害')}：{fmtNum(row.battle)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.skill } as React.CSSProperties}>
                            {ts('技能伤害')}：{fmtNum(row.skill)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.card } as React.CSSProperties}>
                            {ts('卡牌伤害')}：{fmtNum(row.card)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.landEvent } as React.CSSProperties}>
                            {ts('地块 / 事件')}：{fmtNum(row.landEvent)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.other } as React.CSSProperties}>
                            {ts('Buff / 其他')}：{fmtNum(row.other)}
                          </span>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="battle" name={ts('战斗伤害')} stackId="taken-src" fill={DAMAGE_SOURCE_COLORS.battle} maxBarSize={42} isAnimationActive={false} />
                  <Bar dataKey="skill" name={ts('技能伤害')} stackId="taken-src" fill={DAMAGE_SOURCE_COLORS.skill} maxBarSize={42} isAnimationActive={false} />
                  <Bar dataKey="card" name={ts('卡牌伤害')} stackId="taken-src" fill={DAMAGE_SOURCE_COLORS.card} maxBarSize={42} isAnimationActive={false} />
                  <Bar dataKey="landEvent" name={ts('地块 / 事件')} stackId="taken-src" fill={DAMAGE_SOURCE_COLORS.landEvent} maxBarSize={42} isAnimationActive={false} />
                  <Bar dataKey="other" name={ts('Buff / 其他')} stackId="taken-src" fill={DAMAGE_SOURCE_COLORS.other} radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : null}

        <div className="performance-section-head">
          <h4>{ts('参战角色结算数据对照')}</h4>
          <p>{ts('结算快照中的总伤害、有效伤害、承伤、恢复、转出/收到转账、击破数与行动统计。')}</p>
        </div>
        <DataTable
          data={players}
          columns={settlementColumns}
          ariaLabel={ts('参战角色结算数据对照')}
          variant="toys"
          className="performance-table-wrap"
          maxHeightClassName="max-h-none"
          getRowId={(r) => String(r.id)}
        />

        <div className="performance-section-head">
          <h4>{ts('全队骰运均点对比')}</h4>
          <p>{ts('汇总移动掷骰、战斗攻防掷骰与事件掷骰；虚线为标准六面骰理论均值 3.50 点。')}</p>
        </div>
        <div className="performance-chart-card">
          <div
            className="performance-chart"
            role="img"
            aria-label={ts('全队骰运均点对比')}
            style={{ width: '100%', height: 240 }}
          >
            <ResponsiveContainer width="100%" height={240}>
              <BarChart
                data={diceOverviewData}
                margin={{ top: 12, right: 20, bottom: 4, left: 0 }}
                barGap={6}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-sub)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--v2-border)' }}
                />
                <YAxis
                  domain={[0, 6]}
                  ticks={[1, 2, 3, 4, 5, 6]}
                  width={36}
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine y={3.5} stroke="var(--gp-gold)" strokeDasharray="4 4" strokeOpacity={0.7} />
                <Legend wrapperStyle={{ fontSize: 12, color: 'var(--gp-text-sub)' }} iconType="circle" />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0]?.payload as (typeof diceOverviewData)[number] | undefined;
                    if (!row) return null;
                    return (
                      <div className="performance-tooltip" style={{ marginTop: 0 }}>
                        <strong>
                          {row.name}
                          {row.heroName ? ` · ${row.heroName}` : ''}
                        </strong>
                        <span style={{ '--player-color': '#f5b942' } as React.CSSProperties}>
                          {ts('全部掷骰')}：{row.allCount ? `${row.allAvg.toFixed(2)} 点（${row.allCount} 颗）` : ts('无记录')}
                        </span>
                        <span style={{ '--player-color': '#38bdf8' } as React.CSSProperties}>
                          {ts('移动掷骰')}：{row.moveCount ? `${row.moveAvg.toFixed(2)} 点（${row.moveCount} 颗）` : ts('无记录')}
                        </span>
                        <span style={{ '--player-color': '#f43f7e' } as React.CSSProperties}>
                          {ts('战斗掷骰')}：{row.battleCount ? `${row.battleAvg.toFixed(2)} 点（${row.battleCount} 颗）` : ts('无记录')}
                        </span>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="allAvg" name={ts('全部均点')} fill="#f5b942" radius={[5, 5, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="moveAvg" name={ts('移动均点')} fill="#38bdf8" radius={[5, 5, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="battleAvg" name={ts('战斗均点')} fill="#f43f7e" radius={[5, 5, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="performance-section-head">
          <h4>{ts('全类型掷骰点数分布（按玩家平铺）')}</h4>
          <p>{ts('堆叠展示每位玩家全部掷出的骰子点数，直观查看移动、战斗攻击、防御/闪避与事件骰构成。')}</p>
          <div className="performance-dice-legend">
            <span style={{ '--legend-color': DICE_KIND_COLORS.move } as React.CSSProperties}>
              {ts('移动掷骰')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}>
              {ts('战斗攻击')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}>
              {ts('防御 / 闪避')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.event } as React.CSSProperties}>
              {ts('事件 / 炸弹 / 赌场')}
            </span>
          </div>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`all-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
              scope="all"
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('移动掷骰点数分布（按玩家平铺）')}</h4>
          <p>{ts('统计回放中实际收到的移动掷骰点数；多骰逐颗计数，使用遥控骰子卡会单独标注次数。')}</p>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`move-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
              scope="move"
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('战斗掷骰点数分布（按玩家平铺）')}</h4>
          <p>
            {hasBattleDice
              ? ts('统计战斗阶段中的进攻掷骰与防御 / 闪避掷骰点数分布。')
              : ts('本局回放未记录到玩家的战斗掷骰数据（旧版或纯非战斗对局）。')}
          </p>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`battle-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
              scope="battle"
            />
          ))}
        </div>

        <details className="performance-rounds">
          <summary>{ts('逐回合原始明细表')}</summary>
          <DataTable
            data={roundDetailRows}
            columns={roundDetailColumns}
            ariaLabel={ts('逐回合原始明细表')}
            variant="toys"
            tableMinWidth={1120}
            maxHeightClassName="max-h-[480px]"
            getRowId={(r) => r.rowKey}
          />
        </details>
      </section>
    </div>
  );
}
