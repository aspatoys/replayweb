'use client';

import { del, get, set } from 'idb-keyval';
import type { ReplayCdnOption } from '@/lib/cdn';
import type { ReplayReportPayload } from '@/lib/replay-engine/types';

export interface RecentReplayPlayer {
  nickname: string;
  heroName: string;
  avatar: string;
}

export interface RecentReplayEntry {
  key: string;
  replayId: string;
  fileName: string;
  cdn: ReplayCdnOption | 'Local';
  parsedAt: number;
  mapName: string;
  bossName: string;
  resultText: string;
  roundCount: number;
  gameVersion: string;
  fileSizeText: string;
  players: RecentReplayPlayer[];
  hasCachedBytes: boolean;
}

const INDEX_KEY = 'astralparty:recent-replays:v1';
const BYTES_PREFIX = 'astralparty:replay-bytes:v1:';
const MAX_ENTRIES = 12;
const MAX_CACHED_BYTES = 10 * 1024 * 1024; // 10 MB

export async function listRecentReplays(): Promise<RecentReplayEntry[]> {
  try {
    const list = await get<RecentReplayEntry[]>(INDEX_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function saveRecentReplay(
  report: ReplayReportPayload,
  cdn: ReplayCdnOption | 'Local',
  rawBytes?: Uint8Array,
): Promise<RecentReplayEntry[]> {
  const replayId = report.match.replayId || report.file.fileName;
  const key = `${cdn}:${replayId}`;
  const canCacheBytes = !!rawBytes && rawBytes.byteLength <= MAX_CACHED_BYTES;

  if (canCacheBytes && rawBytes) {
    try {
      await set(`${BYTES_PREFIX}${key}`, rawBytes);
    } catch {
      // IndexedDB quota exceeded — keep metadata only
    }
  }

  const entry: RecentReplayEntry = {
    key,
    replayId,
    fileName: report.file.fileName,
    cdn,
    parsedAt: Date.now(),
    mapName: report.match.mapName,
    bossName: report.match.bossName,
    resultText: report.match.resultText,
    roundCount: report.match.roundCount,
    gameVersion: report.match.gameVersion,
    fileSizeText: report.file.fileSizeText,
    players: report.players.slice(0, 4).map((p) => ({
      nickname: p.nickname,
      heroName: p.heroName,
      avatar: p.avatar,
    })),
    hasCachedBytes: canCacheBytes,
  };

  try {
    const existing = await listRecentReplays();
    const filtered = existing.filter((e) => e.key !== key);
    const next = [entry, ...filtered];
    const removed = next.slice(MAX_ENTRIES);
    const trimmed = next.slice(0, MAX_ENTRIES);
    await set(INDEX_KEY, trimmed);
    for (const r of removed) {
      await del(`${BYTES_PREFIX}${r.key}`).catch(() => {});
    }
    return trimmed;
  } catch {
    return [entry];
  }
}

export async function loadRecentReplayBytes(key: string): Promise<Uint8Array | null> {
  try {
    const data = await get<Uint8Array>(`${BYTES_PREFIX}${key}`);
    return data instanceof Uint8Array ? data : null;
  } catch {
    return null;
  }
}

export async function removeRecentReplay(key: string): Promise<RecentReplayEntry[]> {
  try {
    const existing = await listRecentReplays();
    const next = existing.filter((e) => e.key !== key);
    await set(INDEX_KEY, next);
    await del(`${BYTES_PREFIX}${key}`).catch(() => {});
    return next;
  } catch {
    return [];
  }
}
