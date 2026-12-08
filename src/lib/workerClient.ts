'use client';

import type {
  AnalyzeWorkerResult,
  ExportWorkerResult,
  FrameDetailResult,
  WorkerExportKind,
  WorkerRequest,
  WorkerResponse,
} from '@/workers/replay.worker';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (msg: string) => void;
}

type WorkerRequestBody =
  | { type: 'analyze'; bytes: ArrayBuffer; fileName: string; lang: string }
  | { type: 'setLanguage'; lang: string }
  | { type: 'getFrame'; index: number }
  | { type: 'export'; kind: WorkerExportKind };

class ReplayWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../workers/replay.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener('message', (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      const call = this.pending.get(msg.id);
      if (!call) return;
      if (msg.type === 'progress') {
        call.onProgress?.(msg.message);
        return;
      }
      this.pending.delete(msg.id);
      if (msg.type === 'error') {
        call.reject(new Error(msg.message));
      } else {
        call.resolve(msg.payload);
      }
    });
    worker.addEventListener('error', (err) => {
      const error = new Error(err.message || '回放解析 Worker 发生异常。');
      for (const call of this.pending.values()) {
        call.reject(error);
      }
      this.pending.clear();
      worker.terminate();
      this.worker = null;
    });
    this.worker = worker;
    return worker;
  }

  private call<T>(
    reqWithoutId: WorkerRequestBody,
    transfer?: Transferable[],
    onProgress?: (msg: string) => void,
  ): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    const req = { ...reqWithoutId, id } as WorkerRequest;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      if (transfer && transfer.length > 0) {
        worker.postMessage(req, transfer);
      } else {
        worker.postMessage(req);
      }
    });
  }

  analyze(
    bytes: Uint8Array,
    fileName: string,
    lang: string,
    onProgress?: (msg: string) => void,
  ): Promise<AnalyzeWorkerResult> {
    const copy = bytes.slice().buffer;
    return this.call<AnalyzeWorkerResult>(
      { type: 'analyze', bytes: copy, fileName, lang },
      [copy],
      onProgress,
    );
  }

  setLanguage(
    lang: string,
    onProgress?: (msg: string) => void,
  ): Promise<AnalyzeWorkerResult | null> {
    return this.call<AnalyzeWorkerResult | null>({ type: 'setLanguage', lang }, undefined, onProgress);
  }

  getFrame(index: number): Promise<FrameDetailResult> {
    return this.call<FrameDetailResult>({ type: 'getFrame', index });
  }

  exportData(kind: WorkerExportKind): Promise<ExportWorkerResult> {
    return this.call<ExportWorkerResult>({ type: 'export', kind });
  }
}

export const replayWorkerClient = new ReplayWorkerClient();
