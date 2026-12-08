import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeReplayBytes } from '../analyzer/analyzeReplay';
import { GameProtocolContext } from '../protoContext';
import type { GameDataBundle, ReplayReportPayload } from '../types';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const GENERATED_DIR = path.join(REPO_ROOT, 'src/lib/replay-engine/generated');
const GOLDEN_DIR = path.join(REPO_ROOT, '.cache/golden');

function loadProtocol(): GameProtocolContext {
  const bytes = fs.readFileSync(path.join(GENERATED_DIR, 'descriptors.binpb'));
  return new GameProtocolContext(new Uint8Array(bytes));
}

function loadGameData(lang: string): GameDataBundle {
  return JSON.parse(
    fs.readFileSync(path.join(GENERATED_DIR, `gamedata.${lang}.json`), 'utf-8'),
  ) as GameDataBundle;
}

const CASES = [
  {
    name: '1794194752305153 (zh-Hans)',
    replayId: '1794194752305153',
    lang: 'zh-Hans',
    replayPath:
      'C:\\Users\\shimikoi\\AppData\\LocalLow\\feimo\\AstralParty_CN\\Temp\\Replay\\1794194752305153\\1794194752305153',
    goldenPath: path.join(GOLDEN_DIR, '1794194752305153.zh-Hans.json'),
  },
  {
    name: '1794194752305153 (en)',
    replayId: '1794194752305153',
    lang: 'en',
    replayPath:
      'C:\\Users\\shimikoi\\AppData\\LocalLow\\feimo\\AstralParty_CN\\Temp\\Replay\\1794194752305153\\1794194752305153',
    goldenPath: path.join(GOLDEN_DIR, '1794194752305153.en.json'),
  },
  {
    name: '1796230559997774 (zh-Hans)',
    replayId: '1796230559997774',
    lang: 'zh-Hans',
    replayPath:
      'C:\\Users\\shimikoi\\AppData\\LocalLow\\feimo\\AstralParty_CN\\Temp\\Replay\\1796230559997774\\1796230559997774',
    goldenPath: path.join(GOLDEN_DIR, '1796230559997774.zh-Hans.json'),
  },
];

describe('Golden C# parity', () => {
  const protocol = loadProtocol();

  for (const tc of CASES) {
    const available = fs.existsSync(tc.replayPath) && fs.existsSync(tc.goldenPath);

    it.skipIf(!available)(`matches C# golden report for ${tc.name}`, () => {
      const rawBytes = new Uint8Array(fs.readFileSync(tc.replayPath));
      const golden = JSON.parse(
        fs.readFileSync(tc.goldenPath, 'utf-8'),
      ) as ReplayReportPayload;
      const gameData = loadGameData(tc.lang);

      const { report, rawFrames } = analyzeReplayBytes(
        rawBytes,
        tc.replayId,
        protocol,
        gameData,
        undefined,
        tc.replayPath,
      );

      expect(rawFrames.length).toBe(golden.match.frameCount);

      expect(report.file).toEqual(golden.file);
      expect(report.assets).toEqual(golden.assets);
      expect(report.match).toEqual(golden.match);
      expect(report.players).toEqual(golden.players);
      expect(report.performance).toEqual(golden.performance);
      expect(report.monsters).toEqual(golden.monsters);
      expect(report.monsterTileSteps).toEqual(golden.monsterTileSteps);
      expect(report.monsterSummary).toEqual(golden.monsterSummary);
      expect(report.relics).toEqual(golden.relics);
      expect(report.shops).toEqual(golden.shops);
      expect(report.events).toEqual(golden.events);
      expect(report.statistics).toEqual(golden.statistics);
      expect(report.frames).toEqual(golden.frames);
      expect(report.timeline.frameCount).toEqual(golden.timeline.frameCount);
      expect(report.timeline.rounds).toEqual(golden.timeline.rounds);
      expect(report.timeline.spans).toEqual(golden.timeline.spans);
      expect(report.timeline.events).toEqual(golden.timeline.events);
      expect(report.timeline.snapshots).toEqual(golden.timeline.snapshots);
      expect(report.timeline).toEqual(golden.timeline);

      // Verify frame formatting produces valid JSON for decoded frames
      const firstFrameText = protocol.formatFrame(rawFrames[0]!);
      expect(firstFrameText.length).toBeGreaterThan(2);
    });
  }
});
