import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeReplayBytes } from '../analyzer/analyzeReplay';
import {
  buildFullReportJson,
  buildRelicsAiSummary,
  buildRelicsCsv,
  buildRelicsJson,
  buildShopsCsv,
} from '../exporters';
import { cleanNickname } from '../nickSanitizer';
import { GameProtocolContext } from '../protoContext';
import { evaluateRelicAtkBonus } from '../relicAtkBonus';
import type { GameDataBundle } from '../types';
import {
  compareGameVersion,
  tryReadReplayVersion,
  tryUpgradeReplayVersion,
} from '../versionUpgrader';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const GENERATED_DIR = path.join(REPO_ROOT, 'src/lib/replay-engine/generated');
const SAMPLE_REPLAY =
  'C:\\Users\\shimikoi\\AppData\\LocalLow\\feimo\\AstralParty_CN\\Temp\\Replay\\1794194752305153\\1794194752305153';

describe('nickSanitizer', () => {
  it('strips rich text and UBB tags and collapses whitespace', () => {
    expect(cleanNickname('<color=#ff0000><b>Player 1</b></color>')).toBe('Player 1');
    expect(cleanNickname('[#ff0000]  星币  [/#]')).toBe('星币');
    expect(cleanNickname('')).toBe('');
  });
});

describe('relicAtkBonus', () => {
  it('computes coin hammer, flashlight, and knife atk bonuses', () => {
    const res = evaluateRelicAtkBonus(2, {
      hasCoinHammer: true,
      hasFlashlight: true,
      hasKnifeBasic: true,
      hasKnifeSharp: false,
      gold: 40,
      cureLayers: 2,
      salaryLayers: 8,
      hp: 10,
      maxHp: 10,
    });
    // CoinHammer: trunc((40*30+50)/100)=12, Flashlight: trunc(8/4)=2, KnifeBasic: 2 => bonus 16, total 18
    expect(res.bonusAttack).toBe(16);
    expect(res.totalAttack).toBe(18);
    expect(res.items).toHaveLength(3);
  });
});

describe('versionUpgrader', () => {
  it('compares dotted game versions correctly', () => {
    expect(compareGameVersion('3.3.0-0.0.0', '3.3.0-1.0.0')).toBeLessThan(0);
    expect(compareGameVersion('3.3.0-1.0.0', '3.3.0-1.0.0')).toBe(0);
    expect(compareGameVersion('3.3.1-0.0.0', '3.3.0-9.9.9')).toBeGreaterThan(0);
    expect(compareGameVersion('3.2.0-211', '3.3.0-1.0.0')).toBeLessThan(0);
  });

  it.skipIf(!fs.existsSync(SAMPLE_REPLAY))(
    'reads and upgrades version field inside 1016 frame without corrupting replay',
    () => {
      const bytes = new Uint8Array(fs.readFileSync(SAMPLE_REPLAY));
      const read = tryReadReplayVersion(bytes);
      expect(read.ok).toBe(true);
      expect(read.version).toBe('3.3.0-1.0.0');

      const upgraded = tryUpgradeReplayVersion(bytes, '3.9.9-2.5.0');
      expect(upgraded.ok).toBe(true);
      expect(upgraded.oldVersion).toBe('3.3.0-1.0.0');

      const reRead = tryReadReplayVersion(upgraded.upgraded);
      expect(reRead.ok).toBe(true);
      expect(reRead.version).toBe('3.9.9-2.5.0');

      // Re-analyzing upgraded bytes should still succeed and report new version
      const protocol = new GameProtocolContext(
        new Uint8Array(fs.readFileSync(path.join(GENERATED_DIR, 'descriptors.binpb'))),
      );
      const gameData = JSON.parse(
        fs.readFileSync(path.join(GENERATED_DIR, 'gamedata.zh-Hans.json'), 'utf-8'),
      ) as GameDataBundle;
      const { report } = analyzeReplayBytes(upgraded.upgraded, '1794194752305153', protocol, gameData);
      expect(report.match.gameVersion).toBe('3.9.9-2.5.0');
    },
  );
});

describe('exporters', () => {
  it.skipIf(!fs.existsSync(SAMPLE_REPLAY))(
    'produces UTF-8 BOM CSVs, 5-section AI summary, relics JSON, and full report JSON',
    () => {
      const bytes = new Uint8Array(fs.readFileSync(SAMPLE_REPLAY));
      const protocol = new GameProtocolContext(
        new Uint8Array(fs.readFileSync(path.join(GENERATED_DIR, 'descriptors.binpb'))),
      );
      const gameData = JSON.parse(
        fs.readFileSync(path.join(GENERATED_DIR, 'gamedata.zh-Hans.json'), 'utf-8'),
      ) as GameDataBundle;
      const { report, rawFrames } = analyzeReplayBytes(bytes, '1794194752305153', protocol, gameData);

      const relicsCsv = buildRelicsCsv(report);
      expect(relicsCsv.startsWith('\uFEFF帧号,回合,玩家ID')).toBe(true);
      expect(relicsCsv.split('\r\n').length).toBeGreaterThan(2);

      const shopsCsv = buildShopsCsv(report);
      expect(shopsCsv.startsWith('\uFEFF帧号,回合,玩家ID')).toBe(true);

      const aiTxt = buildRelicsAiSummary(report);
      expect(aiTxt).toContain('一、对局背景基本信息');
      expect(aiTxt).toContain('二、参战玩家与角色战绩概况');
      expect(aiTxt).toContain('三、全局筹码统计摘要');
      expect(aiTxt).toContain('四、按回合详细筹码流转与决策时间线');
      expect(aiTxt).toContain('五、供 AI 智能分析与复盘的建议 Prompt 方向');

      const relicsJson = JSON.parse(buildRelicsJson(report)) as {
        replayFile: string;
        totalRelicEvents: number;
      };
      expect(relicsJson.replayFile).toBe('1794194752305153');
      expect(relicsJson.totalRelicEvents).toBe(report.relics.length);

      const fullJson = JSON.parse(buildFullReportJson(report, rawFrames)) as {
        frames: unknown[];
      };
      expect(fullJson.frames.length).toBe(rawFrames.length);
    },
  );
});
