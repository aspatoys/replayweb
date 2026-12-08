'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { saveAs } from 'file-saver';
import { domToBlob } from 'modern-screenshot';
import { exportPerformanceReportPng } from '@/lib/replay-engine/performanceSnapshot';
import type { ReplayReportPayload } from '@/lib/replay-engine/types';
import { PerformanceTab } from '../tabs/PerformanceTab';

function waitFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    let left = count;
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function PerformanceCaptureHost({
  report,
  active,
  lightTheme,
  onDone,
  onError,
}: {
  report: ReplayReportPayload;
  active: boolean;
  lightTheme: boolean;
  onDone: (fileName: string) => void;
  onError: (err: unknown) => void;
}) {
  const stageRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const run = async () => {
      try {
        // Recharts uses debounce=0 and isAnimationActive=false in captureMode, so 2 frames + 120ms is enough
        await waitFrames(2);
        await waitMs(120);
        await waitFrames(1);
        if (cancelled) return;

        const node = stageRef.current;
        if (!node) throw new Error('截图容器未就绪。');

        const bgColor = lightTheme ? '#f4f6fb' : '#111622';
        const fileName = `astralparty-performance-${report.match.replayId || 'report'}.png`;
        const h = Math.max(400, node.scrollHeight);

        // Pick crisp 1.5x (1920px wide) unless height would exceed safe mobile canvas bounds
        const maxSafeScale = h * 1.5 > 14000 ? 1 : 1.5;
        const scales = maxSafeScale > 1 ? [maxSafeScale, 1] : [1];

        let blob: Blob | null = null;
        for (const scale of scales) {
          try {
            const candidate = await domToBlob(node, {
              scale,
              backgroundColor: bgColor,
              width: 1280,
              height: h,
              font: false,
              timeout: 8000,
              features: {
                copyScrollbar: false,
              },
              style: {
                position: 'static',
                left: '0',
                top: '0',
                transform: 'none',
              },
            });
            if (candidate && candidate.size > 1024) {
              blob = candidate;
              break;
            }
          } catch {
            // Try lower scale
          }
        }

        if (cancelled) return;

        if (blob) {
          saveAs(blob, fileName);
          onDone(fileName);
          return;
        }

        const fallbackName = await exportPerformanceReportPng(report, { lightTheme });
        if (!cancelled) onDone(fallbackName);
      } catch (err) {
        if (!cancelled) onError(err);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [active, lightTheme, onDone, onError, report]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div ref={stageRef} className="perf-capture-stage" data-capture="true" aria-hidden="true">
      <PerformanceTab report={report} captureMode />
    </div>,
    document.body,
  );
}
