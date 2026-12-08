/// <reference lib="webworker" />

import { analyzeReplayBytes } from '@/lib/replay-engine/analyzer/analyzeReplay';
import {
  buildFullReportJson,
  buildRelicsAiSummary,
  buildRelicsCsv,
  buildRelicsJson,
  buildShopsCsv,
} from '@/lib/replay-engine/exporters';
import { GameProtocolContext, PROTOCOL_META } from '@/lib/replay-engine/protoContext';
import type {
  GameDataBundle,
  ProtocolFrameRaw,
  ReplayReportPayload,
} from '@/lib/replay-engine/types';
import {
  compareGameVersion,
  tryReadReplayVersion,
  tryUpgradeReplayVersion,
} from '@/lib/replay-engine/versionUpgrader';

export type WorkerExportKind =
  | 'report-json'
  | 'relics-txt'
  | 'relics-csv'
  | 'relics-json'
  | 'shops-csv'
  | 'raw-bin'
  | 'upgraded-bin';

export interface ReplayVersionInfo {
  currentVersion: string;
  targetVersion: string;
  canUpgrade: boolean;
}

export interface FrameDetailResult {
  index: number;
  cmdId: number;
  messageName: string;
  payloadLength: number;
  offset: number;
  detail: string;
}

export interface AnalyzeWorkerResult {
  report: ReplayReportPayload;
  versionInfo: ReplayVersionInfo;
}

export interface ExportWorkerResult {
  fileName: string;
  mimeType: string;
  content: string | ArrayBuffer;
}

export type WorkerRequest =
  | { id: number; type: 'analyze'; bytes: ArrayBuffer; fileName: string; lang: string }
  | { id: number; type: 'setLanguage'; lang: string }
  | { id: number; type: 'getFrame'; index: number }
  | { id: number; type: 'export'; kind: WorkerExportKind };

export type WorkerResponse =
  | { id: number; type: 'progress'; message: string }
  | { id: number; type: 'result'; payload: unknown }
  | { id: number; type: 'error'; message: string };

const TARGET_VERSION = PROTOCOL_META.supportedGameVersion || '3.3.0-2.0.0';

let protocolPromise: Promise<GameProtocolContext> | null = null;
const gameDataPromises = new Map<string, Promise<GameDataBundle>>();

let cachedBytes: Uint8Array | null = null;
let cachedFileName = '';
let cachedRawFrames: ProtocolFrameRaw[] = [];
let cachedReport: ReplayReportPayload | null = null;
let cachedVersionInfo: ReplayVersionInfo = {
  currentVersion: '',
  targetVersion: TARGET_VERSION,
  canUpgrade: false,
};

function normalizeLang(lang: string): string {
  if (lang === 'zh-Hant' || lang === 'en' || lang === 'ja') return lang;
  return 'zh-Hans';
}

function getProtocol(): Promise<GameProtocolContext> {
  if (!protocolPromise) {
    protocolPromise = fetch('/data/descriptors.binpb')
      .then((res) => {
        if (!res.ok) throw new Error(`加载协议描述符失败 (HTTP ${res.status})`);
        return res.arrayBuffer();
      })
      .then((buf) => new GameProtocolContext(new Uint8Array(buf)));
  }
  return protocolPromise;
}

function getGameData(rawLang: string): Promise<GameDataBundle> {
  const lang = normalizeLang(rawLang);
  let p = gameDataPromises.get(lang);
  if (!p) {
    p = fetch(`/data/gamedata.${lang}.json`).then((res) => {
      if (!res.ok) throw new Error(`加载游戏配置表 (${lang}) 失败 (HTTP ${res.status})`);
      return res.json() as Promise<GameDataBundle>;
    });
    gameDataPromises.set(lang, p);
  }
  return p;
}

function computeVersionInfo(bytes: Uint8Array): ReplayVersionInfo {
  const read = tryReadReplayVersion(bytes);
  const currentVersion = read.ok ? read.version : '';
  const canUpgrade =
    read.ok &&
    currentVersion.length > 0 &&
    compareGameVersion(currentVersion, TARGET_VERSION) < 0;
  return {
    currentVersion,
    targetVersion: TARGET_VERSION,
    canUpgrade,
  };
}

function postProgress(id: number, message: string): void {
  self.postMessage({ id, type: 'progress', message } satisfies WorkerResponse);
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    if (req.type === 'analyze') {
      postProgress(req.id, '正在加载协议描述符与游戏数据表…');
      const [protocol, gameData] = await Promise.all([getProtocol(), getGameData(req.lang)]);
      const bytes = new Uint8Array(req.bytes);
      const { report, rawFrames } = analyzeReplayBytes(
        bytes,
        req.fileName,
        protocol,
        gameData,
        (msg) => postProgress(req.id, msg),
      );
      cachedBytes = bytes;
      cachedFileName = req.fileName;
      cachedRawFrames = rawFrames;
      cachedReport = report;
      cachedVersionInfo = computeVersionInfo(bytes);

      self.postMessage({
        id: req.id,
        type: 'result',
        payload: { report, versionInfo: cachedVersionInfo } satisfies AnalyzeWorkerResult,
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'setLanguage') {
      if (!cachedBytes) {
        self.postMessage({ id: req.id, type: 'result', payload: null } satisfies WorkerResponse);
        return;
      }
      postProgress(req.id, '正在切换语言并重新解析…');
      const [protocol, gameData] = await Promise.all([getProtocol(), getGameData(req.lang)]);
      const { report, rawFrames } = analyzeReplayBytes(
        cachedBytes,
        cachedFileName,
        protocol,
        gameData,
        (msg) => postProgress(req.id, msg),
      );
      cachedRawFrames = rawFrames;
      cachedReport = report;
      self.postMessage({
        id: req.id,
        type: 'result',
        payload: { report, versionInfo: cachedVersionInfo } satisfies AnalyzeWorkerResult,
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'getFrame') {
      const frame = cachedRawFrames[req.index];
      if (!frame) {
        throw new Error(`找不到帧 #${req.index}。`);
      }
      const protocol = await getProtocol();
      const detail = protocol.formatFrame(frame);
      self.postMessage({
        id: req.id,
        type: 'result',
        payload: {
          index: frame.index,
          cmdId: frame.cmdId,
          messageName: frame.messageName,
          payloadLength: frame.payloadLength,
          offset: frame.offset,
          detail,
        } satisfies FrameDetailResult,
      } satisfies WorkerResponse);
      return;
    }

    if (req.type === 'export') {
      if (!cachedReport || !cachedBytes) {
        throw new Error('当前尚未加载回放数据。');
      }
      const base = cachedReport.match.replayId || cachedFileName || 'replay';
      let result: ExportWorkerResult;
      const transfer: Transferable[] = [];

      switch (req.kind) {
        case 'report-json':
          result = {
            fileName: `${base}.report.json`,
            mimeType: 'application/json;charset=utf-8',
            content: buildFullReportJson(cachedReport, cachedRawFrames),
          };
          break;
        case 'relics-txt':
          result = {
            fileName: `${base}.relics.ai.txt`,
            mimeType: 'text/plain;charset=utf-8',
            content: buildRelicsAiSummary(cachedReport),
          };
          break;
        case 'relics-csv':
          result = {
            fileName: `${base}.relics.csv`,
            mimeType: 'text/csv;charset=utf-8',
            content: buildRelicsCsv(cachedReport),
          };
          break;
        case 'relics-json':
          result = {
            fileName: `${base}.relics.json`,
            mimeType: 'application/json;charset=utf-8',
            content: buildRelicsJson(cachedReport),
          };
          break;
        case 'shops-csv':
          result = {
            fileName: `${base}.shops.csv`,
            mimeType: 'text/csv;charset=utf-8',
            content: buildShopsCsv(cachedReport),
          };
          break;
        case 'raw-bin': {
          const copy = cachedBytes.slice().buffer;
          transfer.push(copy);
          result = {
            fileName: base,
            mimeType: 'application/octet-stream',
            content: copy,
          };
          break;
        }
        case 'upgraded-bin': {
          const upgraded = tryUpgradeReplayVersion(cachedBytes, TARGET_VERSION);
          if (!upgraded.ok) {
            throw new Error(upgraded.error || '回放版本升级失败。');
          }
          const copy = upgraded.upgraded.slice().buffer;
          transfer.push(copy);
          result = {
            fileName: `${base}.${TARGET_VERSION}`,
            mimeType: 'application/octet-stream',
            content: copy,
          };
          break;
        }
      }

      self.postMessage({ id: req.id, type: 'result', payload: result } satisfies WorkerResponse, transfer);
      return;
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
});
