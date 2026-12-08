import { saveAs } from 'file-saver';
import type {
  DiceRollPayload,
  PerformancePointPayload,
  ReplayReportPayload,
} from './types';

const PLAYER_COLORS = [
  '#ef4444',
  '#4ade80',
  '#38bdf8',
  '#f5b942',
  '#a855f7',
  '#fb923c',
  '#2dd4bf',
  '#f472b6',
];

const DAMAGE_SOURCE_COLORS = {
  battle: '#f43f7e',
  skill: '#a855f7',
  card: '#38bdf8',
  landEvent: '#f5b942',
  other: '#94a3b8',
} as const;

const DICE_KIND_COLORS = {
  move: '#38bdf8',
  battle_attack: '#f43f7e',
  battle_defense: '#f5b942',
  event: '#a855f7',
} as const;

type PointKey = keyof Pick<
  PerformancePointPayload,
  | 'damage'
  | 'effectiveDamage'
  | 'attack'
  | 'damageTaken'
  | 'transfer'
  | 'receivedTransfer'
  | 'cards'
  | 'earnedGold'
  | 'currentGold'
  | 'kills'
  | 'deaths'
>;

const SPLIT_METRICS: ReadonlyArray<{ key: PointKey; label: string; tag: string; isPeak?: boolean }> = [
  { key: 'damage', label: '造成伤害', tag: '输出' },
  { key: 'effectiveDamage', label: '有效伤害', tag: '有效输出' },
  { key: 'attack', label: '攻击成长', tag: '回合含筹码', isPeak: true },
  { key: 'damageTaken', label: '受到伤害', tag: '承伤' },
  { key: 'transfer', label: '星币转账', tag: '转出' },
  { key: 'receivedTransfer', label: '收到转账', tag: '受援' },
  { key: 'cards', label: '手牌使用数', tag: '手牌' },
  { key: 'earnedGold', label: '累计获得星币', tag: '经济' },
  { key: 'currentGold', label: '当前持有星币', tag: '持币' },
  { key: 'kills', label: '击破怪物数', tag: '击破' },
  { key: 'deaths', label: '倒地次数', tag: '生存' },
];

interface Palette {
  bg: string;
  card: string;
  well: string;
  border: string;
  grid: string;
  text: string;
  sub: string;
  muted: string;
  accent: string;
  gold: string;
}

function getPalette(isLight: boolean): Palette {
  if (isLight) {
    return {
      bg: '#f4f6fb',
      card: '#ffffff',
      well: '#f1f5f9',
      border: 'rgba(15, 23, 42, 0.12)',
      grid: 'rgba(15, 23, 42, 0.08)',
      text: '#0f172a',
      sub: '#334155',
      muted: '#64748b',
      accent: '#e11d48',
      gold: '#b45309',
    };
  }
  return {
    bg: '#111622',
    card: '#181e2d',
    well: '#121826',
    border: 'rgba(255, 255, 255, 0.12)',
    grid: 'rgba(255, 255, 255, 0.07)',
    text: '#f8fafc',
    sub: '#cbd5e1',
    muted: '#94a3b8',
    accent: '#f43f7e',
    gold: '#f5b942',
  };
}

function fmt(n: number | null | undefined): string {
  return Number(n ?? 0).toLocaleString();
}

function calcNiceMax(raw: number): number {
  const safe = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const rough = safe / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  const steps = [1, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const nice = steps.find((s) => s >= frac) ?? 10;
  return Math.max(1, nice * pow) * 4;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function buildDiceSummary(dice: DiceRollPayload[]) {
  const faces = [1, 2, 3, 4, 5, 6].map((face) => ({
    face,
    move: 0,
    battleAttack: 0,
    battleDefense: 0,
    event: 0,
    total: 0,
  }));
  let sumAll = 0;
  let cntAll = 0;
  let sumMove = 0;
  let cntMove = 0;
  let sumBattle = 0;
  let cntBattle = 0;
  let sixCount = 0;
  let oneCount = 0;
  let controlled = 0;

  for (const roll of dice) {
    if (roll.controlled) controlled += 1;
    const kind =
      roll.kind === 'battle_attack' || roll.kind === 'battle_defense' || roll.kind === 'event'
        ? roll.kind
        : 'move';
    for (const raw of roll.values ?? []) {
      const v = Number(raw);
      if (!Number.isFinite(v) || v <= 0) continue;
      sumAll += v;
      cntAll += 1;
      if (v === 6) sixCount += 1;
      if (v === 1) oneCount += 1;
      if (kind === 'move') {
        sumMove += v;
        cntMove += 1;
      } else if (kind === 'battle_attack' || kind === 'battle_defense') {
        sumBattle += v;
        cntBattle += 1;
      }
      const bucket = faces[v - 1];
      if (bucket) {
        if (kind === 'move') bucket.move += 1;
        else if (kind === 'battle_attack') bucket.battleAttack += 1;
        else if (kind === 'battle_defense') bucket.battleDefense += 1;
        else bucket.event += 1;
        bucket.total += 1;
      }
    }
  }

  return {
    faces,
    cntAll,
    avgAll: cntAll > 0 ? sumAll / cntAll : 0,
    avgMove: cntMove > 0 ? sumMove / cntMove : 0,
    avgBattle: cntBattle > 0 ? sumBattle / cntBattle : 0,
    sixCount,
    oneCount,
    controlled,
  };
}

/**
 * Generates a 2x Retina PNG long-screenshot of the full split Performance report
 * (hero summary, 11 split trend charts with dots, damage-taken sources,
 * 10-column settlement table including move steps & cards/skills, and dice distributions).
 */
export async function exportPerformanceReportPng(
  report: ReplayReportPayload,
  opts?: { lightTheme?: boolean },
): Promise<string> {
  const isLight =
    opts?.lightTheme ??
    (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light');
  const pal = getPalette(isLight);

  const players = report.players ?? [];
  const perf = report.performance ?? [];
  const rounds = [
    ...new Set(perf.flatMap((item) => (item.points ?? []).map((pt) => pt.round))),
  ].sort((a, b) => a - b);

  const colorOf = (id: string | number) => {
    const idx = Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
    return PLAYER_COLORS[idx % PLAYER_COLORS.length] ?? '#ef4444';
  };
  const nameOf = (id: string | number) => {
    const p = players.find((item) => String(item.id) === String(id));
    return p?.nickname || `玩家 ${id}`;
  };

  // Layout geometry (logical px, rendered at 2x DPR)
  const W = 1240;
  const PAD = 28;
  const GAP = 16;
  const CONTENT_W = W - PAD * 2;
  const HALF_W = (CONTENT_W - GAP) / 2;

  const HERO_H = 112;
  const LEGEND_H = 44;
  const SECTION_HEAD_H = 34;
  const CHART_CARD_H = 266;
  const SPLIT_ROWS = Math.ceil(SPLIT_METRICS.length / 2); // 6 rows for 11 metrics
  const SPLIT_GRID_H = SPLIT_ROWS * CHART_CARD_H + (SPLIT_ROWS - 1) * GAP;
  const DMG_BAR_H = 220;
  const TABLE_ROW_H = 36;
  const TABLE_H = 44 + Math.max(1, players.length) * TABLE_ROW_H + 12;
  const DICE_AVG_H = 216;
  const DICE_CARD_H = 210;
  const DICE_ROWS = Math.ceil(Math.max(1, perf.length) / 2);
  const DICE_GRID_H = DICE_ROWS * DICE_CARD_H + Math.max(0, DICE_ROWS - 1) * GAP;
  const FOOTER_H = 36;

  const totalH =
    PAD +
    HERO_H +
    14 +
    LEGEND_H +
    20 +
    SECTION_HEAD_H +
    SPLIT_GRID_H +
    24 +
    SECTION_HEAD_H +
    DMG_BAR_H +
    20 +
    SECTION_HEAD_H +
    TABLE_H +
    24 +
    SECTION_HEAD_H +
    DICE_AVG_H +
    16 +
    DICE_GRID_H +
    20 +
    FOOTER_H +
    PAD;

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(totalH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 上下文不可用。');
  ctx.scale(dpr, dpr);

  const fontSans =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  // Background
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, totalH);

  let y = PAD;

  // 1. Hero Header Card
  const totalEffectiveDamage = players.reduce((s, p) => s + (p.effectiveDamage ?? 0), 0);
  const totalTransfer = players.reduce((s, p) => s + (p.transferGold ?? 0), 0);
  const totalDice = perf.reduce(
    (s, item) => s + (item.dice ?? []).reduce((a, r) => a + (r.values?.length ?? 0), 0),
    0,
  );

  roundRect(ctx, PAD, y, CONTENT_W, HERO_H, 14);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = pal.accent;
  ctx.font = `700 12px ${fontSans}`;
  ctx.fillText('ASTRAL PARTY · 对局表现复盘长图', PAD + 22, y + 28);

  ctx.fillStyle = pal.text;
  ctx.font = `800 22px ${fontSans}`;
  const headline = `${report.match.mapName || '未知地图'} · ${report.match.resultText || '对局结束'}`;
  ctx.fillText(truncateText(ctx, headline, 560), PAD + 22, y + 60);

  ctx.fillStyle = pal.muted;
  ctx.font = `500 13px ${fontSans}`;
  const metaLine = [
    report.match.replayId ? `回放 #${report.match.replayId}` : report.file.fileName,
    report.match.difficulty != null ? `难度 ${report.match.difficulty}` : '',
    report.match.roundCount ? `${report.match.roundCount} 回合` : '',
    report.match.durationText || '',
    report.match.bossName ? `首领：${report.match.bossName}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  ctx.fillText(truncateText(ctx, metaLine, 620), PAD + 22, y + 88);

  const heroBoxes = [
    { label: '全队有效伤害', val: fmt(totalEffectiveDamage), unit: '点', color: '#38bdf8' },
    { label: '全队转账星币', val: fmt(totalTransfer), unit: '星币', color: pal.gold },
    { label: '全队掷骰总数', val: fmt(totalDice), unit: '颗', color: pal.accent },
  ];
  const boxW = 148;
  const boxGap = 12;
  const startBoxX = PAD + CONTENT_W - (boxW * 3 + boxGap * 2) - 20;
  heroBoxes.forEach((b, i) => {
    const bx = startBoxX + i * (boxW + boxGap);
    roundRect(ctx, bx, y + 18, boxW, HERO_H - 36, 10);
    ctx.fillStyle = pal.well;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.stroke();

    ctx.fillStyle = pal.muted;
    ctx.font = `600 11px ${fontSans}`;
    ctx.fillText(b.label, bx + 14, y + 40);

    ctx.fillStyle = b.color;
    ctx.font = `800 22px ${fontMono}`;
    ctx.fillText(b.val, bx + 14, y + 72);

    ctx.fillStyle = pal.muted;
    ctx.font = `500 11px ${fontSans}`;
    ctx.fillText(b.unit, bx + 14 + ctx.measureText(b.val).width + 6, y + 72);
  });

  y += HERO_H + 14;

  // 2. Player Color Legend Bar
  roundRect(ctx, PAD, y, CONTENT_W, LEGEND_H, 10);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  let lx = PAD + 18;
  ctx.fillStyle = pal.muted;
  ctx.font = `700 12px ${fontSans}`;
  ctx.fillText('玩家配色：', lx, y + 26);
  lx += 74;

  for (const p of players) {
    const col = colorOf(p.id);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(lx + 5, y + 22, 5, 0, Math.PI * 2);
    ctx.fill();
    lx += 16;
    ctx.fillStyle = pal.text;
    ctx.font = `700 13px ${fontSans}`;
    const label = `${p.nickname}${p.heroName ? ` (${p.heroName})` : ''}`;
    const shown = truncateText(ctx, label, 230);
    ctx.fillText(shown, lx, y + 26);
    lx += ctx.measureText(shown).width + 26;
  }

  y += LEGEND_H + 20;

  // Helper: section title
  const drawSectionTitle = (title: string, subtitle: string) => {
    ctx.fillStyle = pal.text;
    ctx.font = `800 16px ${fontSans}`;
    ctx.fillText(title, PAD + 4, y + 20);
    ctx.fillStyle = pal.muted;
    ctx.font = `500 12px ${fontSans}`;
    ctx.fillText(subtitle, PAD + 4 + ctx.measureText(title).width + 14, y + 20);
    y += SECTION_HEAD_H;
  };

  // 3. All 11 Split Metric Trend Charts (2-col grid, dots on every point)
  drawSectionTitle('逐回合核心指标走势（分表全览）', '累计与回合快照 · 含全部 11 项核心指标');

  const playerPointsMap = perf.map((item) => {
    const map = new Map<number, PerformancePointPayload>();
    for (const pt of item.points ?? []) map.set(pt.round, pt);
    return {
      id: item.playerId,
      name: nameOf(item.playerId),
      color: colorOf(item.playerId),
      map,
    };
  });

  SPLIT_METRICS.forEach((metric, mIdx) => {
    const colIdx = mIdx % 2;
    const rowIdx = Math.floor(mIdx / 2);
    const cx = PAD + colIdx * (HALF_W + GAP);
    const cy = y + rowIdx * (CHART_CARD_H + GAP);

    roundRect(ctx, cx, cy, HALF_W, CHART_CARD_H, 12);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.stroke();

    // Card header
    ctx.fillStyle = pal.text;
    ctx.font = `700 14px ${fontSans}`;
    ctx.fillText(metric.label, cx + 16, cy + 26);

    const titleW = ctx.measureText(metric.label).width;
    roundRect(ctx, cx + 24 + titleW, cy + 12, ctx.measureText(metric.tag).width + 14, 18, 9);
    ctx.fillStyle = pal.well;
    ctx.fill();
    ctx.fillStyle = pal.muted;
    ctx.font = `600 10.5px ${fontSans}`;
    ctx.fillText(metric.tag, cx + 31 + titleW, cy + 24);

    // Find max value & leader
    let rawMax = 0;
    let leaderName = '';
    let leaderColor = pal.accent;
    let leaderVal = -Infinity;

    for (const p of playerPointsMap) {
      let bestForPlayer = -Infinity;
      for (const r of rounds) {
        const pt = p.map.get(r);
        if (!pt) continue;
        const v = Number(pt[metric.key] ?? 0) || 0;
        if (v > rawMax) rawMax = v;
        if (metric.isPeak) {
          if (v > bestForPlayer) bestForPlayer = v;
        } else {
          bestForPlayer = v;
        }
      }
      if (bestForPlayer > leaderVal) {
        leaderVal = bestForPlayer;
        leaderName = p.name;
        leaderColor = p.color;
      }
    }

    if (leaderName && Number.isFinite(leaderVal)) {
      const badgeText = `${metric.isPeak ? '峰值' : '最高'} ${fmt(leaderVal)} · ${leaderName}`;
      ctx.font = `700 11px ${fontSans}`;
      const bw = Math.min(220, ctx.measureText(badgeText).width + 24);
      const bx = cx + HALF_W - bw - 14;
      roundRect(ctx, bx, cy + 10, bw, 22, 11);
      ctx.fillStyle = pal.well;
      ctx.fill();
      ctx.fillStyle = leaderColor;
      ctx.beginPath();
      ctx.arc(bx + 10, cy + 21, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.sub;
      ctx.fillText(truncateText(ctx, badgeText, bw - 22), bx + 18, cy + 25);
    }

    // Last round value strip
    const lastRound = rounds[rounds.length - 1];
    let sx = cx + 16;
    const sy = cy + 48;
    ctx.font = `600 11px ${fontMono}`;
    for (const p of playerPointsMap) {
      const val = lastRound != null ? Number(p.map.get(lastRound)?.[metric.key] ?? 0) : 0;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx + 4, sy - 3, 3.5, 0, Math.PI * 2);
      ctx.fill();
      sx += 12;
      ctx.fillStyle = pal.sub;
      const seg = `${truncateText(ctx, p.name, 78)} ${fmt(val)}`;
      ctx.fillText(seg, sx, sy);
      sx += ctx.measureText(seg).width + 14;
    }

    // Plot area
    const plotX = cx + 48;
    const plotY = cy + 64;
    const plotW = HALF_W - 66;
    const plotH = CHART_CARD_H - 96;
    const yMax = calcNiceMax(rawMax);

    // Horizontal grid & Y ticks
    ctx.font = `500 10.5px ${fontMono}`;
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const gy = plotY + plotH - (i / 4) * plotH;
      const tickVal = Math.round((i / 4) * yMax);
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();

      ctx.fillStyle = pal.muted;
      ctx.fillText(fmt(tickVal), plotX - 7, gy + 3.5);
    }
    ctx.textAlign = 'left';

    // X ticks
    const xStep = Math.max(1, Math.ceil(rounds.length / 8));
    ctx.textAlign = 'center';
    rounds.forEach((r, i) => {
      if (i % xStep !== 0 && i !== rounds.length - 1) return;
      const px = rounds.length > 1 ? plotX + (i / (rounds.length - 1)) * plotW : plotX + plotW / 2;
      ctx.fillStyle = pal.muted;
      ctx.fillText(`R${r}`, px, plotY + plotH + 16);
    });
    ctx.textAlign = 'left';

    // Lines + visible endpoint dots on every round
    for (const p of playerPointsMap) {
      const pts: Array<{ x: number; y: number }> = [];
      rounds.forEach((r, i) => {
        const pt = p.map.get(r);
        if (!pt) return;
        const val = Number(pt[metric.key] ?? 0) || 0;
        const px = rounds.length > 1 ? plotX + (i / (rounds.length - 1)) * plotW : plotX + plotW / 2;
        const py = plotY + plotH - (Math.max(0, val) / yMax) * plotH;
        pts.push({ x: px, y: py });
      });
      if (!pts.length) continue;

      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // Draw every data point dot
      const dotR = rounds.length > 20 ? 2.6 : 3.4;
      for (const pt of pts) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.card;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }
  });

  y += SPLIT_GRID_H + 24;

  // 4. Damage Taken Sources Stacked Bar Chart
  drawSectionTitle('全队承伤来源拆分', '战斗 / 技能 / 卡牌 / 地块事件 / Buff与其他');

  roundRect(ctx, PAD, y, CONTENT_W, DMG_BAR_H, 12);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  const dmgSources: Array<{ key: keyof typeof DAMAGE_SOURCE_COLORS; label: string }> = [
    { key: 'battle', label: '战斗' },
    { key: 'skill', label: '技能' },
    { key: 'card', label: '卡牌' },
    { key: 'landEvent', label: '地块/事件' },
    { key: 'other', label: 'Buff/其他' },
  ];
  let dlx = PAD + 18;
  for (const s of dmgSources) {
    ctx.fillStyle = DAMAGE_SOURCE_COLORS[s.key];
    roundRect(ctx, dlx, y + 16, 10, 10, 2);
    ctx.fill();
    ctx.fillStyle = pal.sub;
    ctx.font = `600 11.5px ${fontSans}`;
    ctx.fillText(s.label, dlx + 15, y + 25);
    dlx += ctx.measureText(s.label).width + 32;
  }

  const maxDmgTotal = Math.max(
    1,
    ...players.map((p) => {
      const s = p.damageTakenSources;
      return (s?.battle ?? 0) + (s?.skill ?? 0) + (s?.card ?? 0) + (s?.landEvent ?? 0) + (s?.other ?? 0);
    }),
  );

  const barAreaX = PAD + 180;
  const barAreaW = CONTENT_W - 260;
  const rowStep = Math.min(38, (DMG_BAR_H - 54) / Math.max(1, players.length));

  players.forEach((p, idx) => {
    const ry = y + 48 + idx * rowStep;
    ctx.fillStyle = pal.text;
    ctx.font = `700 12.5px ${fontSans}`;
    ctx.fillText(truncateText(ctx, p.nickname, 150), PAD + 18, ry + 15);

    const s = p.damageTakenSources;
    let curX = barAreaX;
    let total = 0;
    for (const src of dmgSources) {
      const v = Number(s?.[src.key] ?? 0) || 0;
      total += v;
      if (v <= 0) continue;
      const segW = Math.max(2, (v / maxDmgTotal) * barAreaW);
      ctx.fillStyle = DAMAGE_SOURCE_COLORS[src.key];
      ctx.fillRect(curX, ry + 2, segW, 18);
      curX += segW;
    }

    ctx.fillStyle = pal.sub;
    ctx.font = `700 12px ${fontMono}`;
    ctx.fillText(fmt(total), curX + 10, ry + 15);
  });

  y += DMG_BAR_H + 20;

  // 5. Full 10-Column Settlement Summary Table (including 累计步数, 手牌 / 技能)
  drawSectionTitle('全队结算表现总表', '包含输出、有效伤害、承伤、治疗、转账、击破、累计步数与手牌/技能');

  roundRect(ctx, PAD, y, CONTENT_W, TABLE_H, 12);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  const cols = [
    { label: '玩家 / 角色', x: PAD + 16, align: 'left' as const },
    { label: '造成伤害', x: PAD + 260, align: 'right' as const },
    { label: '有效伤害', x: PAD + 360, align: 'right' as const },
    { label: '承受伤害', x: PAD + 460, align: 'right' as const },
    { label: '恢复生命', x: PAD + 560, align: 'right' as const },
    { label: '转出星币', x: PAD + 670, align: 'right' as const },
    { label: '收到转账', x: PAD + 780, align: 'right' as const },
    { label: '击破怪物', x: PAD + 880, align: 'right' as const },
    { label: '累计步数', x: PAD + 995, align: 'right' as const },
    { label: '手牌 / 技能', x: PAD + CONTENT_W - 18, align: 'right' as const },
  ];

  ctx.fillStyle = pal.well;
  roundRect(ctx, PAD + 1, y + 1, CONTENT_W - 2, 38, 11);
  ctx.fill();

  ctx.font = `700 12px ${fontSans}`;
  ctx.fillStyle = pal.muted;
  for (const c of cols) {
    ctx.textAlign = c.align;
    ctx.fillText(c.label, c.x, y + 25);
  }
  ctx.textAlign = 'left';

  players.forEach((p, idx) => {
    const ry = y + 40 + idx * TABLE_ROW_H;
    if (idx > 0) {
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(PAD + 10, ry);
      ctx.lineTo(PAD + CONTENT_W - 10, ry);
      ctx.stroke();
    }

    ctx.fillStyle = colorOf(p.id);
    ctx.beginPath();
    ctx.arc(PAD + 22, ry + 18, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.text;
    ctx.font = `700 12.5px ${fontSans}`;
    ctx.fillText(
      truncateText(ctx, `${p.nickname}${p.heroName ? ` · ${p.heroName}` : ''}`, 175),
      PAD + 33,
      ry + 22,
    );

    const vals: Array<{ text: string; color?: string }> = [
      { text: fmt(p.damage) },
      { text: fmt(p.effectiveDamage ?? 0), color: '#38bdf8' },
      { text: fmt(p.injured) },
      { text: fmt(p.healing), color: '#34d399' },
      { text: fmt(p.transferGold ?? 0), color: pal.gold },
      { text: fmt(p.receivedTransferGold ?? 0), color: '#4ade80' },
      { text: fmt(p.kills) },
      { text: fmt(p.movePoints), color: pal.text },
      { text: `${fmt(p.usedCards)} / ${fmt(p.usedSkills)}` },
    ];

    ctx.font = `700 12.5px ${fontMono}`;
    vals.forEach((v, i) => {
      const col = cols[i + 1]!;
      ctx.textAlign = col.align;
      ctx.fillStyle = v.color ?? pal.sub;
      ctx.fillText(v.text, col.x, ry + 22);
    });
    ctx.textAlign = 'left';
  });

  y += TABLE_H + 24;

  // 6. Dice Analysis Section (Team Average + Per-Player 1-6 Face Histograms)
  drawSectionTitle('掷骰与投点分析', '全队均值对比（理论期望 3.50）与个人 1~6 点分布');

  const diceSummaries = perf.map((item) => ({
    playerId: item.playerId,
    name: nameOf(item.playerId),
    color: colorOf(item.playerId),
    stats: buildDiceSummary(item.dice ?? []),
  }));

  // Team Average Dice Card
  roundRect(ctx, PAD, y, CONTENT_W, DICE_AVG_H, 12);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  ctx.fillStyle = pal.text;
  ctx.font = `700 13.5px ${fontSans}`;
  ctx.fillText('全队投点均值对比（全部 / 移动 / 战斗）', PAD + 18, y + 26);

  const avgLegend = [
    { label: '全部均值', color: '#a855f7' },
    { label: '移动投点', color: DICE_KIND_COLORS.move },
    { label: '战斗投点', color: DICE_KIND_COLORS.battle_attack },
  ];
  let alx = PAD + CONTENT_W - 280;
  for (const item of avgLegend) {
    ctx.fillStyle = item.color;
    roundRect(ctx, alx, y + 15, 10, 10, 2);
    ctx.fill();
    ctx.fillStyle = pal.sub;
    ctx.font = `600 11px ${fontSans}`;
    ctx.fillText(item.label, alx + 14, y + 24);
    alx += 86;
  }

  const avgPlotX = PAD + 52;
  const avgPlotY = y + 46;
  const avgPlotW = CONTENT_W - 80;
  const avgPlotH = DICE_AVG_H - 80;

  // Y ticks 0..6 + 3.5 dashed expectation line
  ctx.font = `500 10.5px ${fontMono}`;
  ctx.textAlign = 'right';
  for (let v = 0; v <= 6; v += 2) {
    const gy = avgPlotY + avgPlotH - (v / 6) * avgPlotH;
    ctx.strokeStyle = pal.grid;
    ctx.beginPath();
    ctx.moveTo(avgPlotX, gy);
    ctx.lineTo(avgPlotX + avgPlotW, gy);
    ctx.stroke();
    ctx.fillStyle = pal.muted;
    ctx.fillText(String(v), avgPlotX - 8, gy + 3.5);
  }
  const refY = avgPlotY + avgPlotH - (3.5 / 6) * avgPlotH;
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = pal.gold;
  ctx.beginPath();
  ctx.moveTo(avgPlotX, refY);
  ctx.lineTo(avgPlotX + avgPlotW, refY);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = pal.gold;
  ctx.textAlign = 'left';
  ctx.fillText('3.5 期望', avgPlotX + avgPlotW - 56, refY - 5);

  const groupW = avgPlotW / Math.max(1, diceSummaries.length);
  diceSummaries.forEach((d, idx) => {
    const gx = avgPlotX + idx * groupW + groupW / 2;
    const bars = [
      { val: d.stats.avgAll, color: '#a855f7' },
      { val: d.stats.avgMove, color: DICE_KIND_COLORS.move },
      { val: d.stats.avgBattle, color: DICE_KIND_COLORS.battle_attack },
    ];
    const bw = 24;
    const bgap = 6;
    const startX = gx - (bw * 3 + bgap * 2) / 2;
    bars.forEach((b, bi) => {
      const bx = startX + bi * (bw + bgap);
      const bh = Math.max(0, (b.val / 6) * avgPlotH);
      const by = avgPlotY + avgPlotH - bh;
      ctx.fillStyle = b.color;
      roundRect(ctx, bx, by, bw, bh, 4);
      ctx.fill();
      if (b.val > 0) {
        ctx.fillStyle = pal.sub;
        ctx.font = `700 10px ${fontMono}`;
        ctx.textAlign = 'center';
        ctx.fillText(b.val.toFixed(2), bx + bw / 2, by - 4);
      }
    });
    ctx.fillStyle = pal.text;
    ctx.font = `700 12px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(truncateText(ctx, d.name, groupW - 14), gx, avgPlotY + avgPlotH + 20);
  });
  ctx.textAlign = 'left';

  y += DICE_AVG_H + 16;

  // Per-Player 1-6 Face Histograms (2-col grid)
  diceSummaries.forEach((d, idx) => {
    const colIdx = idx % 2;
    const rowIdx = Math.floor(idx / 2);
    const dx = PAD + colIdx * (HALF_W + GAP);
    const dy = y + rowIdx * (DICE_CARD_H + GAP);

    roundRect(ctx, dx, dy, HALF_W, DICE_CARD_H, 12);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.border;
    ctx.stroke();

    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(dx + 20, dy + 22, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.text;
    ctx.font = `700 13.5px ${fontSans}`;
    ctx.fillText(truncateText(ctx, d.name, 190), dx + 31, dy + 26);

    ctx.fillStyle = pal.muted;
    ctx.font = `600 11px ${fontMono}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${d.stats.cntAll} 颗 · 均值 ${d.stats.cntAll ? d.stats.avgAll.toFixed(2) : '—'} · 6点×${d.stats.sixCount} · 1点×${d.stats.oneCount}${
        d.stats.controlled ? ` · 控骰×${d.stats.controlled}` : ''
      }`,
      dx + HALF_W - 16,
      dy + 26,
    );
    ctx.textAlign = 'left';

    const hx = dx + 38;
    const hy = dy + 48;
    const hw = HALF_W - 56;
    const hh = DICE_CARD_H - 80;
    const faceMax = Math.max(1, ...d.stats.faces.map((f) => f.total));
    const slotW = hw / 6;

    d.stats.faces.forEach((f, fi) => {
      const fx = hx + fi * slotW + slotW * 0.2;
      const fw = slotW * 0.6;
      const segs = [
        { v: f.move, color: DICE_KIND_COLORS.move },
        { v: f.battleAttack, color: DICE_KIND_COLORS.battle_attack },
        { v: f.battleDefense, color: DICE_KIND_COLORS.battle_defense },
        { v: f.event, color: DICE_KIND_COLORS.event },
      ];
      let curY = hy + hh;
      for (const seg of segs) {
        if (seg.v <= 0) continue;
        const sh = (seg.v / faceMax) * hh;
        ctx.fillStyle = seg.color;
        ctx.fillRect(fx, curY - sh, fw, sh);
        curY -= sh;
      }
      if (f.total > 0) {
        ctx.fillStyle = pal.sub;
        ctx.font = `700 11px ${fontMono}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(f.total), fx + fw / 2, curY - 5);
      }
      ctx.fillStyle = pal.muted;
      ctx.font = `600 11px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${f.face}点`, fx + fw / 2, hy + hh + 17);
    });
    ctx.textAlign = 'left';
  });

  y += DICE_GRID_H + 20;

  // Footer
  ctx.fillStyle = pal.muted;
  ctx.font = `500 11.5px ${fontMono}`;
  ctx.fillText(
    `replay.astralparty.org  ·  ${report.match.replayId ? `#${report.match.replayId}` : report.file.fileName}  ·  ${new Date().toLocaleString()}`,
    PAD + 4,
    y + 20,
  );

  const fileName = `astralparty-performance-${report.match.replayId || 'report'}.png`;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('生成 PNG 图片失败。');
  saveAs(blob, fileName);
  return fileName;
}
