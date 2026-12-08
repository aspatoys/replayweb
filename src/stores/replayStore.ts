'use client';

import { saveAs } from 'file-saver';
import { toast } from 'sonner';
import { create } from 'zustand';
import { isValidReplayId, normalizeReplayId, type ReplayCdnOption } from '@/lib/cdn';
import {
  listRecentReplays,
  loadRecentReplayBytes,
  removeRecentReplay,
  saveRecentReplay,
  type RecentReplayEntry,
} from '@/lib/recentReplays';
import { formatSize } from '@/lib/replay-engine/frameReader';
import type { ReplayReportPayload } from '@/lib/replay-engine/types';
import { replayWorkerClient } from '@/lib/workerClient';
import type {
  FrameDetailResult,
  ReplayVersionInfo,
  WorkerExportKind,
} from '@/workers/replay.worker';

export type ReplayLoadStatus = 'idle' | 'downloading' | 'analyzing' | 'ready' | 'error';

export type PerfDamageSourceKey = 'total' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';
export type PerfDiceKindFilter = 'all' | 'move' | 'battle';

export interface TimelineUiState {
  startFrame: number;
  endFrame: number;
  selectedEventId: number | null;
  selectedSpanId: string | null;
  selectedRange: { start: number; end: number } | null;
  toolMode: 'pan' | 'select';
  categoryFilter: string;
  showRoutine: boolean;
  searchQuery: string;
  inspectorTab: 'events' | 'span' | 'snapshots' | 'frames';
  inspectorOpen: boolean;
  hoverFrame: number | null;
}

const DEFAULT_TIMELINE_STATE: TimelineUiState = {
  startFrame: 0,
  endFrame: 100,
  selectedEventId: null,
  selectedSpanId: null,
  selectedRange: null,
  toolMode: 'pan',
  categoryFilter: 'all',
  showRoutine: false,
  searchQuery: '',
  inspectorTab: 'events',
  inspectorOpen: true,
  hoverFrame: null,
};

export interface ReplayStoreState {
  status: ReplayLoadStatus;
  progressMessage: string;
  downloadBytesReceived: number;
  downloadTotalBytes: number | null;
  error: string | null;

  activeReplayId: string;
  activeCdn: ReplayCdnOption;
  resolvedCdn: ReplayCdnOption | 'Local' | null;
  report: ReplayReportPayload | null;
  versionInfo: ReplayVersionInfo | null;

  recentReplays: RecentReplayEntry[];
  recentLoaded: boolean;

  selectedFrameIndex: number | null;
  frameDetailCache: Record<number, FrameDetailResult>;
  frameDetailLoading: boolean;

  // Performance tab state
  perfMetricMode: 'cumulative' | 'delta';
  perfDamageSource: PerfDamageSourceKey;
  perfHiddenPlayers: Record<string, boolean>;
  perfDiceKindFilter: PerfDiceKindFilter;

  // Timeline tab state
  timeline: TimelineUiState;

  // Actions
  refreshRecent: () => Promise<void>;
  deleteRecent: (key: string) => Promise<void>;
  openRecent: (entry: RecentReplayEntry, lang: string) => Promise<void>;
  abortDownload: () => void;
  resetToLanding: () => void;
  setActiveCdn: (cdn: ReplayCdnOption) => void;
  loadReplayById: (rawId: string, cdn: ReplayCdnOption, lang: string) => Promise<boolean>;
  loadReplayFromFile: (file: File, lang: string) => Promise<boolean>;
  loadReplayFromBytes: (
    bytes: Uint8Array,
    fileName: string,
    sourceCdn: ReplayCdnOption | 'Local',
    lang: string,
  ) => Promise<boolean>;
  switchLanguage: (lang: string) => Promise<void>;
  selectFrame: (index: number | null) => Promise<void>;
  triggerExport: (kind: WorkerExportKind) => Promise<void>;

  setPerfMetricMode: (mode: 'cumulative' | 'delta') => void;
  setPerfDamageSource: (source: PerfDamageSourceKey) => void;
  togglePerfPlayer: (playerId: string) => void;
  setPerfDiceKindFilter: (filter: PerfDiceKindFilter) => void;
  patchTimeline: (patch: Partial<TimelineUiState>) => void;
}

let activeAbortController: AbortController | null = null;
let loadSeq = 0;

export const useReplayStore = create<ReplayStoreState>((set, get) => ({
  status: 'idle',
  progressMessage: '',
  downloadBytesReceived: 0,
  downloadTotalBytes: null,
  error: null,

  activeReplayId: '',
  activeCdn: 'Auto',
  resolvedCdn: null,
  report: null,
  versionInfo: null,

  recentReplays: [],
  recentLoaded: false,

  selectedFrameIndex: null,
  frameDetailCache: {},
  frameDetailLoading: false,

  perfMetricMode: 'cumulative',
  perfDamageSource: 'total',
  perfHiddenPlayers: {},
  perfDiceKindFilter: 'all',

  timeline: { ...DEFAULT_TIMELINE_STATE },

  refreshRecent: async () => {
    const list = await listRecentReplays();
    set({ recentReplays: list, recentLoaded: true });
  },

  deleteRecent: async (key: string) => {
    const next = await removeRecentReplay(key);
    set({ recentReplays: next });
  },

  openRecent: async (entry: RecentReplayEntry, lang: string) => {
    const bytes = entry.hasCachedBytes ? await loadRecentReplayBytes(entry.key) : null;
    if (bytes) {
      await get().loadReplayFromBytes(bytes, entry.fileName, entry.cdn, lang);
      return;
    }
    if (entry.cdn !== 'Local' && isValidReplayId(entry.replayId)) {
      await get().loadReplayById(entry.replayId, entry.cdn, lang);
      return;
    }
    toast.error('本地缓存已被清理，请重新选择文件或通过回放 ID 下载。');
  },

  abortDownload: () => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    set((s) => ({
      status: s.report ? 'ready' : 'idle',
      progressMessage: '',
      downloadBytesReceived: 0,
      downloadTotalBytes: null,
    }));
  },

  resetToLanding: () => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    set({
      status: 'idle',
      progressMessage: '',
      downloadBytesReceived: 0,
      downloadTotalBytes: null,
      error: null,
      report: null,
      versionInfo: null,
      selectedFrameIndex: null,
      frameDetailCache: {},
    });
  },

  setActiveCdn: (cdn) => set({ activeCdn: cdn }),

  loadReplayFromBytes: async (bytes, fileName, sourceCdn, lang) => {
    const seq = ++loadSeq;
    set({
      status: 'analyzing',
      progressMessage: '正在初始化回放解析引擎…',
      error: null,
      selectedFrameIndex: null,
      frameDetailCache: {},
    });
    try {
      const { report, versionInfo } = await replayWorkerClient.analyze(
        bytes,
        fileName,
        lang,
        (msg) => {
          if (seq === loadSeq) set({ progressMessage: msg });
        },
      );
      if (seq !== loadSeq) return false;

      const totalFrames = Math.max(1, report.timeline.frameCount - 1);
      const recent = await saveRecentReplay(report, sourceCdn, bytes);
      set({
        status: 'ready',
        progressMessage: '',
        error: null,
        activeReplayId: report.match.replayId || fileName,
        resolvedCdn: sourceCdn,
        report,
        versionInfo,
        recentReplays: recent,
        recentLoaded: true,
        selectedFrameIndex: report.frames.length > 0 ? report.frames[0]!.index : null,
        perfHiddenPlayers: {},
        timeline: {
          ...DEFAULT_TIMELINE_STATE,
          startFrame: 0,
          endFrame: totalFrames,
        },
      });
      return true;
    } catch (err) {
      if (seq !== loadSeq) return false;
      const message = err instanceof Error ? err.message : String(err);
      set({
        status: 'error',
        progressMessage: '',
        error: message,
      });
      toast.error(message);
      return false;
    }
  },

  loadReplayFromFile: async (file, lang) => {
    try {
      const buf = await file.arrayBuffer();
      return await get().loadReplayFromBytes(new Uint8Array(buf), file.name, 'Local', lang);
    } catch (err) {
      const message = err instanceof Error ? err.message : '读取本地文件失败。';
      set({ status: 'error', error: message });
      toast.error(message);
      return false;
    }
  },

  loadReplayById: async (rawId, cdn, lang) => {
    const id = normalizeReplayId(rawId);
    if (!isValidReplayId(id)) {
      set({ status: 'error', error: '回放 ID 格式不正确（仅支持 1–32 位纯数字）。' });
      return false;
    }

    if (activeAbortController) {
      activeAbortController.abort();
    }
    const controller = new AbortController();
    activeAbortController = controller;
    const seq = ++loadSeq;

    set({
      status: 'downloading',
      activeReplayId: id,
      activeCdn: cdn,
      progressMessage: `正在从官方服务器下载回放 ${id}…`,
      downloadBytesReceived: 0,
      downloadTotalBytes: null,
      error: null,
    });

    try {
      const res = await fetch(`/api/replays/${encodeURIComponent(id)}/raw?cdn=${encodeURIComponent(cdn)}`, {
        signal: controller.signal,
      });

      if (!res.ok) {
        let errText = `下载失败 (HTTP ${res.status})`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) errText = body.error;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }

      const resolvedHeader = (res.headers.get('X-Resolved-Cdn') as ReplayCdnOption | null) ?? cdn;
      const contentLenHeader = res.headers.get('Content-Length');
      const totalBytes = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : null;
      const validTotal = totalBytes && Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : null;

      if (seq === loadSeq) {
        set({
          downloadTotalBytes: validTotal,
          progressMessage: validTotal
            ? `正在下载回放 ${id}（0 B / ${formatSize(validTotal)}）…`
            : `正在下载回放 ${id}…`,
        });
      }

      let bytes: Uint8Array;
      if (res.body) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        let lastUpdate = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          chunks.push(value);
          received += value.byteLength;
          const now = performance.now();
          if (now - lastUpdate >= 60 && seq === loadSeq) {
            lastUpdate = now;
            set({
              downloadBytesReceived: received,
              progressMessage: validTotal
                ? `正在下载回放 ${id}（${formatSize(received)} / ${formatSize(validTotal)}）…`
                : `正在下载回放 ${id}（${formatSize(received)}）…`,
            });
          }
        }

        bytes = new Uint8Array(received);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
        if (seq === loadSeq) {
          set({ downloadBytesReceived: received });
        }
      } else {
        bytes = new Uint8Array(await res.arrayBuffer());
      }

      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      if (seq !== loadSeq) return false;

      return await get().loadReplayFromBytes(bytes, id, resolvedHeader, lang);
    } catch (err) {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return false;
      }
      if (seq !== loadSeq) return false;
      const message = err instanceof Error ? err.message : String(err);
      set({
        status: 'error',
        progressMessage: '',
        error: message,
      });
      toast.error(message);
      return false;
    }
  },

  switchLanguage: async (lang) => {
    if (!get().report) return;
    try {
      const res = await replayWorkerClient.setLanguage(lang);
      if (res) {
        set({
          report: res.report,
          versionInfo: res.versionInfo,
          frameDetailCache: {},
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '语言切换失败。');
    }
  },

  selectFrame: async (index) => {
    set({ selectedFrameIndex: index });
    if (index === null) return;
    const cached = get().frameDetailCache[index];
    if (cached) return;
    set({ frameDetailLoading: true });
    try {
      const detail = await replayWorkerClient.getFrame(index);
      set((s) => ({
        frameDetailCache: { ...s.frameDetailCache, [index]: detail },
        frameDetailLoading: false,
      }));
    } catch {
      set({ frameDetailLoading: false });
    }
  },

  triggerExport: async (kind) => {
    try {
      const res = await replayWorkerClient.exportData(kind);
      const blob = new Blob([res.content], { type: res.mimeType });
      saveAs(blob, res.fileName);
      toast.success(`已导出 ${res.fileName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败。');
    }
  },

  setPerfMetricMode: (mode) => set({ perfMetricMode: mode }),
  setPerfDamageSource: (source) => set({ perfDamageSource: source }),
  togglePerfPlayer: (playerId) =>
    set((s) => ({
      perfHiddenPlayers: {
        ...s.perfHiddenPlayers,
        [playerId]: !s.perfHiddenPlayers[playerId],
      },
    })),
  setPerfDiceKindFilter: (filter) => set({ perfDiceKindFilter: filter }),
  patchTimeline: (patch) =>
    set((s) => ({
      timeline: { ...s.timeline, ...patch },
    })),
}));
