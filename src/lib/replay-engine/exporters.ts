import { buildExportReportObject } from './analyzer/analyzeReplay';
import type { ProtocolFrameRaw, ReplayReportPayload } from './types';

function escapeCsv(val: string | number | boolean | null | undefined): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function fmtNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function buildRelicsAiSummary(report: ReplayReportPayload): string {
  const lines: string[] = [];
  const m = report.match;
  lines.push('# 《吉星派对》(Astral Party) 对局筹码流转与战术决策复盘数据');
  lines.push(`# 生成时间: ${fmtNow()}`);
  lines.push(
    '# 说明: 本文档专为大语言模型 (AI) 对局复盘设计，包含对局基础背景、参战玩家配置、全局筹码统计以及按回合推进的筹码候选与决策全量时间线。',
  );
  lines.push('');
  lines.push('================================================================================');
  lines.push('一、对局背景基本信息');
  lines.push('================================================================================');
  lines.push(`- 回放文件: ${report.file.fileName}`);
  lines.push(`- 游戏版本: ${m.gameVersion}`);
  lines.push(`- 对局地图: ${m.mapName} (地图ID: ${m.mapId})`);
  lines.push(`- 模式/难度: ${m.mapType} / ${m.difficulty}`);
  lines.push(`- 首领(BOSS): ${m.bossName}`);
  lines.push(`- 对局进程: ${m.progressText}`);
  lines.push(`- 对局结果: ${m.resultText} (最终决胜: ${m.winnerText})`);
  lines.push(`- 回合统计: 共 ${m.roundCount} 回合 (包含 ${m.turnCount} 个行动轮次, 帧数 ${m.frameCount})`);
  lines.push(`- 对局时间: ${m.startTimeText} 至 ${m.finishTimeText} (时长: ${m.durationText})`);
  lines.push(`- 玩家阵亡次数: ${m.playerDeaths} 次`);
  lines.push('');

  lines.push('================================================================================');
  lines.push('二、参战玩家与角色战绩概况');
  lines.push('================================================================================');
  for (const p of report.players) {
    lines.push(`【玩家】${p.nickname} (ID: ${p.id})`);
    lines.push(`  - 参战角色: ${p.heroName} (英雄ID: ${p.heroId} · 账号等级: ${p.accountLevel})`);
    lines.push(`  - 最终状态: ${p.finalStatus}${p.finalBossKill ? ' [★ 最终首领击杀者/MVP]' : ''}`);
    lines.push(`  - 生命值: ${p.hpText} | 拥有星币: ${p.gold} | 攻防属性: 攻击 ${p.attack} / 防御 ${p.defense}`);
    lines.push(
      `  - 输出伤害: ${p.damage.toLocaleString('en-US')}（有效 ${p.effectiveDamage.toLocaleString('en-US')}） | 承受伤害: ${p.injured.toLocaleString('en-US')} | 击杀数: ${p.kills} | 倒地次数: ${p.deaths} | 治疗量: ${p.healing}`,
    );
    lines.push(`  - 棋盘移动: ${p.movePoints} 点 | 卡牌使用: ${p.usedCards} 张 | 技能释放: ${p.usedSkills} 次`);
    lines.push(`  - 筹码地块购买次数: ${p.boughtRelics} 次 | 最终持有筹码数: ${p.selectedRelicCount} 个`);
    lines.push(`  - 最终持有筹码清单: ${p.selectedRelicsText.trim() ? p.selectedRelicsText : '无'}`);
    lines.push('');
  }

  lines.push('================================================================================');
  lines.push('三、全局筹码统计摘要');
  lines.push('================================================================================');
  const picks = report.relics.filter((r) => r.kind === '选择');
  const candidates = report.relics.filter((r) => r.kind !== '选择');
  const refreshes = report.relics.filter((r) => r.isRefresh).length;
  lines.push(
    `- 筹码流转记录总数: ${report.relics.length} 条 (最终选定 ${picks.length} 次，出现候选 ${candidates.length} 次)`,
  );
  lines.push(`- 玩家刷新候选次数: ${refreshes} 次`);

  const sourceMap = new Map<string, number>();
  for (const r of picks) sourceMap.set(r.source, (sourceMap.get(r.source) ?? 0) + 1);
  const sourceSummary = [...sourceMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v} 次`)
    .join('，');
  lines.push(`- 选定筹码来源分布: ${sourceSummary}`);

  const qualityMap = new Map<string, number>();
  for (const r of picks) {
    if (r.relicId > 0) qualityMap.set(r.quality, (qualityMap.get(r.quality) ?? 0) + 1);
  }
  const qualitySummary = [...qualityMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v} 个`)
    .join('，');
  lines.push(`- 选定筹码品质分布: ${qualitySummary}`);
  lines.push('');

  lines.push('================================================================================');
  lines.push('四、按回合详细筹码流转与决策时间线 (Chronological Relic Timeline)');
  lines.push('================================================================================');
  const byRound = new Map<number, typeof report.relics>();
  for (const r of report.relics) {
    const key = r.round > 0 ? r.round : 0;
    const arr = byRound.get(key);
    if (arr) arr.push(r);
    else byRound.set(key, [r]);
  }
  const roundKeys = [...byRound.keys()].sort((a, b) => a - b);
  for (const rk of roundKeys) {
    const group = byRound.get(rk)!;
    const roundName = rk > 0 ? `第 ${rk} 回合` : '全局 / 开局阶段';
    lines.push('--------------------------------------------------------------------------------');
    lines.push(`【${roundName}】(共 ${group.length} 条流转事件)`);
    lines.push('--------------------------------------------------------------------------------');
    let idx = 1;
    for (const r of group) {
      lines.push(`  [事件 ${idx++} | 帧 ${r.frameIndex}] 玩家「${r.playerName}」（角色：${r.heroName}）`);
      if (r.kind === '选择') {
        lines.push('    - 动作类型: 【最终选定筹码】');
        lines.push(`    - 获得筹码: 【${r.relicName}】 (品质: ${r.quality} · ID: ${r.relicId} · ${r.levelText})`);
        lines.push(`    - 筹码来源: ${r.source}`);
        lines.push(
          `    - 刷新情况: ${
            r.refreshNumber > 0
              ? `此前累计刷新了 ${r.refreshNumber} 次后才确认选择`
              : '未刷新，直接从初始候选选择'
          }`,
        );
      } else if (r.isRefresh) {
        lines.push(`    - 动作类型: 【刷新候选】(第 ${Math.max(1, r.refreshNumber)} 次刷新)`);
        lines.push(`    - 来源途径: ${r.source} (${r.levelText})`);
        lines.push(`    - 刷新后呈现的新候选池: ${r.optionsText}`);
      } else {
        lines.push('    - 动作类型: 【首次呈现候选】');
        lines.push(`    - 来源途径: ${r.source} (${r.levelText})`);
        lines.push(`    - 初始候选池: ${r.optionsText}`);
      }
      lines.push('');
    }
  }

  lines.push('================================================================================');
  lines.push('五、供 AI 智能分析与复盘的建议 Prompt 方向');
  lines.push('================================================================================');
  lines.push('你可以直接复制以下 Prompt 向大语言模型提问：');
  lines.push(
    '1. 【流派与契合度评估】请结合每位玩家的角色技能与定位，分析他们选取的筹码是否形成了有效联动（Synergy）？有没有错失更优质的候选筹码？',
  );
  lines.push(
    '2. 【刷新时机与策略分析】请评价各位玩家在各回合中的刷新决策：是否存在盲目刷新浪费机会，或是在关键轮次赌出了核心关键筹码？',
  );
  lines.push(
    `3. 【关键胜负手复盘】根据获胜者（${m.winnerText}）与其他玩家的数据，分析获胜者主要是依靠哪几个核心筹码建立优势并最终斩获胜利的？`,
  );
  lines.push(
    '4. 【改进建议】如果给表现落后或伤害不足的玩家提供改进策略，在筹码获取和资源配置上应该做出哪些针对性调整？',
  );
  lines.push('');

  return lines.join('\r\n');
}

export function buildRelicsCsv(report: ReplayReportPayload): string {
  const lines: string[] = [
    '\uFEFF帧号,回合,玩家ID,玩家名称,玩家角色,操作类型,档位,筹码ID,筹码名称,品质,来源,刷新状态,候选选项',
  ];
  for (const r of report.relics) {
    lines.push(
      [
        r.frameIndex,
        r.round,
        r.playerId,
        escapeCsv(r.playerName),
        escapeCsv(r.heroName),
        escapeCsv(r.kind),
        escapeCsv(r.levelText),
        r.relicId,
        escapeCsv(r.relicName),
        escapeCsv(r.quality),
        escapeCsv(r.source),
        escapeCsv(r.refreshText),
        escapeCsv(r.optionsText),
      ].join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

export function buildRelicsJson(report: ReplayReportPayload): string {
  const payload = {
    replayFile: report.file.fileName,
    totalRelicEvents: report.relics.length,
    relics: report.relics.map((r) => ({
      frameIndex: r.frameIndex,
      round: r.round,
      playerId: r.playerId,
      playerName: r.playerName,
      heroName: r.heroName,
      actionKind: r.kind,
      level: r.level,
      relicId: r.relicId,
      relicName: r.relicName,
      quality: r.quality,
      source: r.source,
      refreshCount: r.refreshNumber,
      isRefresh: r.isRefresh,
      refreshText: r.refreshText,
      optionsText: r.optionsText,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildShopsCsv(report: ReplayReportPayload): string {
  const lines: string[] = [
    '\uFEFF帧号,回合,玩家ID,玩家名称,玩家角色,商店类型,候选卡牌,售价,折扣,免费卡,购买结果,已售出槽位,是否关闭',
  ];
  for (const s of report.shops) {
    lines.push(
      [
        s.frameIndex,
        s.round,
        s.playerId,
        escapeCsv(s.playerName),
        escapeCsv(s.heroName),
        escapeCsv(s.shopType),
        escapeCsv(s.optionsText),
        s.price,
        s.discount,
        s.freeCard > 0 ? `${s.freeCard} x${s.freeCardNum}` : '',
        escapeCsv(s.purchaseText),
        escapeCsv(s.soldOutText),
        s.isClosed,
      ].join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

export function buildFullReportJson(
  report: ReplayReportPayload,
  rawFrames: ProtocolFrameRaw[],
): string {
  return JSON.stringify(buildExportReportObject(report, rawFrames), null, 2);
}
