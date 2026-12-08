'use client';

import * as React from 'react';
import { Monitor, RotateCw, Smartphone, ZoomIn, ZoomOut } from 'lucide-react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/i18n/context';
import type {
  ReplayReportPayload,
  TimelineFrameEventPayload,
  TimelineSpanPayload,
} from '@/lib/replay-engine/types';
import {
  useIsMobileLandscape,
  useIsMobilePortrait,
  useIsMobileUI,
  useViewportStore,
} from '@/stores/viewportStore';
import { TimelineInspector } from './timeline/TimelineInspector';
import { TimelineOverviewStrip } from './timeline/TimelineOverviewStrip';
import { TimelineTracksViewport } from './timeline/TimelineTracksViewport';
import {
  TIMELINE_FILTER_PILLS,
  type TimelineCategoryFilter,
  buildTimelineAssetLookup,
  matchesCategoryFilter,
  resolveNormalizedTimeline,
} from './timeline/timelineModel';

export function TimelineTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const isMobileUI = useIsMobileUI();
  const isMobilePortrait = useIsMobilePortrait();
  const isMobileLandscape = useIsMobileLandscape();
  const setViewMode = useViewportStore((s) => s.setViewMode);
  const timeline = React.useMemo(() => resolveNormalizedTimeline(report), [report]);
  const assetLookup = React.useMemo(() => buildTimelineAssetLookup(report), [report]);
  const maxIdx = Math.max(0, timeline.frameCount - 1);

  const [query, setQuery] = React.useState('');
  const [catFilter, setCatFilter] = React.useState<TimelineCategoryFilter>('all');
  const [showAllFrames, setShowAllFrames] = React.useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = React.useState(false);
  const [dismissedPortraitPrompt, setDismissedPortraitPrompt] = React.useState(false);
  const [dragTool, setDragTool] = React.useState<'pan' | 'select'>('pan');
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const hoverFrameRef = React.useRef<number | null>(null);
  const autoCollapsedLandscapeRef = React.useRef(false);

  // On compact landscape phones, collapse the bottom inspector initially so tracks get full room
  React.useEffect(() => {
    if (isMobileLandscape && !autoCollapsedLandscapeRef.current) {
      autoCollapsedLandscapeRef.current = true;
      setInspectorCollapsed(true);
    } else if (!isMobileLandscape) {
      autoCollapsedLandscapeRef.current = false;
    }
  }, [isMobileLandscape]);

  const handleRequestLandscape = React.useCallback(async () => {
    try {
      const rootEl = document.documentElement;
      if (rootEl.requestFullscreen && !document.fullscreenElement) {
        await rootEl.requestFullscreen();
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
        return;
      }
    } catch {
      // iOS Safari and some mobile browsers disallow programmatic orientation lock
    }
    toast.info(ts('请横向旋转手机，并确认系统未开启“竖屏方向锁定”。'));
  }, [ts]);

  const [viewRange, setViewRange] = React.useState<[number, number]>([0, maxIdx]);
  const [focusRange, setFocusRange] = React.useState<[number, number]>([0, maxIdx]);
  const [focusLabel, setFocusLabel] = React.useState<string>('整局总览');
  const [selectedSpan, setSelectedSpan] = React.useState<TimelineSpanPayload | null>(null);
  const [selectedEvent, setSelectedEvent] = React.useState<TimelineFrameEventPayload | null>(null);

  React.useEffect(() => {
    const end = Math.max(0, timeline.frameCount - 1);
    setViewRange([0, end]);
    const firstRound = timeline.rounds.find((r) => r.round >= 1);
    if (firstRound) {
      setFocusRange([firstRound.startFrame, firstRound.endFrame]);
      setFocusLabel(`第 ${firstRound.round} 回合`);
    } else {
      setFocusRange([0, end]);
      setFocusLabel('整局总览');
    }
    setSelectedSpan(null);
    setSelectedEvent(null);
  }, [report, timeline.frameCount, timeline.rounds]);

  const filteredEvents = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return timeline.events.filter((ev) => {
      if (!matchesCategoryFilter(ev.category, catFilter)) return false;
      if (!q) return true;
      return `#${ev.frameIndex} R${ev.round} ${ev.playerName ?? ''} ${ev.targetName ?? ''} ${ev.title} ${ev.detail} ${ev.messageName}`
        .toLowerCase()
        .includes(q);
    });
  }, [catFilter, query, timeline.events]);

  const filteredSpans = React.useMemo(() => {
    if (catFilter === 'all' && !query.trim()) return timeline.spans;
    const matchedSpanIds = new Set(filteredEvents.map((e) => e.spanId).filter(Boolean));
    const q = query.trim().toLowerCase();
    return timeline.spans.filter((s) => {
      if (s.level === 0) return true;
      if (matchedSpanIds.has(s.id)) return true;
      if (q && `${s.title} ${s.subtitle ?? ''}`.toLowerCase().includes(q)) return true;
      return catFilter === 'all' && !q;
    });
  }, [catFilter, filteredEvents, query, timeline.spans]);

  const navSpans = React.useMemo(
    () => timeline.spans.filter((s) => s.level === 1),
    [timeline.spans],
  );
  const currentNavIdx = React.useMemo(() => {
    if (!selectedSpan) return -1;
    return navSpans.findIndex((s) => s.id === selectedSpan.id);
  }, [navSpans, selectedSpan]);

  const handleViewportChange = React.useCallback(
    (start: number, end: number) => {
      const a = Math.max(0, Math.min(maxIdx, Math.round(start)));
      const b = Math.max(a, Math.min(maxIdx, Math.round(end)));
      setViewRange([a, b]);
    },
    [maxIdx],
  );

  const handleSelectRange = React.useCallback(
    (start: number, end: number, label?: string) => {
      const a = Math.max(0, Math.min(maxIdx, start));
      const b = Math.max(a, Math.min(maxIdx, end));
      setFocusRange([a, b]);
      setFocusLabel(label || `帧区间 #${a} ~ #${b}`);
      setSelectedSpan(null);
      setSelectedEvent(null);
    },
    [maxIdx],
  );

  const handleSelectSpan = React.useCallback(
    (span: TimelineSpanPayload) => {
      setSelectedSpan(span);
      setSelectedEvent(null);
      setFocusRange([span.startFrame, span.endFrame]);
      const pName = assetLookup.playerById.get(String(span.playerId))?.heroName || '';
      setFocusLabel(`R${Math.max(1, span.round)}${pName ? ` · ${pName}` : ''} · ${span.title}`);
    },
    [assetLookup.playerById],
  );

  const handleSelectEvent = React.useCallback(
    (ev: TimelineFrameEventPayload) => {
      setSelectedEvent(ev);
      const parentSpan = ev.spanId ? timeline.spans.find((s) => s.id === ev.spanId) ?? null : null;
      if (parentSpan) {
        setSelectedSpan(parentSpan);
        setFocusRange([parentSpan.startFrame, parentSpan.endFrame]);
        const pName = ev.playerName || '';
        setFocusLabel(`R${Math.max(1, parentSpan.round)}${pName ? ` · ${pName}` : ''} · ${parentSpan.title}`);
      } else {
        setSelectedSpan(null);
        const padBefore = Math.max(0, ev.frameIndex - 3);
        const padAfter = Math.min(maxIdx, ev.frameIndex + 3);
        setFocusRange([padBefore, padAfter]);
        setFocusLabel(`#${ev.frameIndex} · ${ev.title}`);
      }
    },
    [maxIdx, timeline.spans],
  );

  const [viewStart, viewEnd] = viewRange;
  const [focusStart, focusEnd] = focusRange;
  const visibleRoundsText = React.useMemo(() => {
    const visRounds = timeline.rounds.filter(
      (r) => r.round > 0 && r.endFrame >= viewStart && r.startFrame <= viewEnd,
    );
    const first = visRounds[0]?.round;
    const last = visRounds[visRounds.length - 1]?.round;
    if (first == null || last == null) return '';
    return first === last ? `R${first}` : `R${first} ~ R${last}`;
  }, [timeline.rounds, viewEnd, viewStart]);

  const zoomAround = React.useCallback(
    (factor: number) => {
      const curSpan = Math.max(1, viewEnd - viewStart);
      const anchor =
        hoverFrameRef.current !== null &&
        hoverFrameRef.current >= viewStart &&
        hoverFrameRef.current <= viewEnd
          ? hoverFrameRef.current
          : Math.round(
              (focusStart + focusEnd) / 2 >= viewStart && (focusStart + focusEnd) / 2 <= viewEnd
                ? (focusStart + focusEnd) / 2
                : (viewStart + viewEnd) / 2,
            );
      const ratio = (anchor - viewStart) / curSpan;
      const nextSpan = Math.min(maxIdx, Math.max(8, Math.round(curSpan * factor)));
      const nextStart = Math.max(0, Math.min(maxIdx - nextSpan, Math.round(anchor - ratio * nextSpan)));
      handleViewportChange(nextStart, nextStart + nextSpan);
    },
    [focusEnd, focusStart, handleViewportChange, maxIdx, viewEnd, viewStart],
  );

  const panByRatio = React.useCallback(
    (ratioDelta: number) => {
      const curSpan = Math.max(1, viewEnd - viewStart);
      if (curSpan >= maxIdx) return;
      const shift = Math.round(curSpan * ratioDelta) || (ratioDelta > 0 ? 1 : -1);
      const nextStart = Math.max(0, Math.min(maxIdx - curSpan, viewStart + shift));
      handleViewportChange(nextStart, nextStart + curSpan);
    },
    [handleViewportChange, maxIdx, viewEnd, viewStart],
  );

  const stepSpan = React.useCallback(
    (dir: -1 | 1) => {
      if (!navSpans.length) return;
      const next =
        dir < 0
          ? currentNavIdx <= 0
            ? navSpans[0]
            : navSpans[currentNavIdx - 1]
          : currentNavIdx < 0
            ? navSpans[0]
            : navSpans[Math.min(navSpans.length - 1, currentNavIdx + 1)];
      if (!next) return;
      handleSelectSpan(next);
      handleViewportChange(Math.max(0, next.startFrame - 8), Math.min(maxIdx, next.endFrame + 8));
    },
    [currentNavIdx, handleSelectSpan, handleViewportChange, maxIdx, navSpans],
  );

  const stepRound = React.useCallback(
    (dir: -1 | 1) => {
      const validRounds = timeline.rounds.filter((r) => r.round > 0);
      if (!validRounds.length) return;
      const midFrame = Math.round((focusStart + focusEnd) / 2);
      let idx = validRounds.findIndex((r) => midFrame >= r.startFrame && midFrame <= r.endFrame);
      if (idx < 0) idx = 0;
      const target = validRounds[Math.max(0, Math.min(validRounds.length - 1, idx + dir))];
      if (!target) return;
      handleViewportChange(target.startFrame, Math.max(target.startFrame + 1, target.endFrame));
      handleSelectRange(target.startFrame, target.endFrame, `第 ${target.round} 回合`);
    },
    [focusEnd, focusStart, handleSelectRange, handleViewportChange, timeline.rounds],
  );

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (isEditing && target === searchInputRef.current) {
          setQuery('');
          searchInputRef.current?.blur();
          return;
        }
        setSelectedEvent(null);
        setSelectedSpan(null);
        return;
      }

      if (isEditing || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === 'w' || e.key === '=' || e.key === '+') {
        e.preventDefault();
        zoomAround(0.7);
      } else if (key === 's' || e.key === '-') {
        e.preventDefault();
        zoomAround(1.42);
      } else if (key === 'a' || e.key === 'ArrowLeft') {
        e.preventDefault();
        panByRatio(-0.18);
      } else if (key === 'd' || e.key === 'ArrowRight') {
        e.preventDefault();
        panByRatio(0.18);
      } else if (key === '0' || key === 'r' || e.key === 'Home') {
        e.preventDefault();
        handleViewportChange(0, maxIdx);
      } else if (key === 'f') {
        e.preventDefault();
        const pad = Math.max(4, Math.round((focusEnd - focusStart + 1) * 0.15));
        handleViewportChange(Math.max(0, focusStart - pad), Math.min(maxIdx, focusEnd + pad));
      } else if (key === 'm') {
        e.preventDefault();
        setDragTool((prev) => (prev === 'pan' ? 'select' : 'pan'));
      } else if (key === 'b') {
        e.preventDefault();
        setInspectorCollapsed((prev) => !prev);
      } else if (e.key === '[') {
        e.preventDefault();
        stepSpan(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        stepSpan(1);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        stepRound(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        stepRound(1);
      } else if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (/^[1-9]$/.test(e.key)) {
        const roundNum = Number(e.key);
        const r = timeline.rounds.find((item) => item.round === roundNum);
        if (r) {
          e.preventDefault();
          handleViewportChange(r.startFrame, Math.max(r.startFrame + 1, r.endFrame));
          handleSelectRange(r.startFrame, r.endFrame, `第 ${r.round} 回合`);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    focusEnd,
    focusStart,
    handleSelectRange,
    handleViewportChange,
    maxIdx,
    panByRatio,
    shortcutsOpen,
    stepRound,
    stepSpan,
    timeline.rounds,
    zoomAround,
  ]);

  const tracksNode = (
    <TimelineTracksViewport
      frameCount={timeline.frameCount}
      viewStart={viewStart}
      viewEnd={viewEnd}
      rounds={timeline.rounds}
      spans={filteredSpans}
      events={filteredEvents}
      players={report.players ?? []}
      mapImage={report.match?.mapImage}
      mapName={report.match?.mapName}
      assetLookup={assetLookup}
      selectedSpanId={selectedSpan?.id ?? null}
      selectedEventId={selectedEvent?.id ?? null}
      selectionStart={focusStart}
      selectionEnd={focusEnd}
      showAllFrames={showAllFrames}
      dragTool={dragTool}
      onViewportChange={handleViewportChange}
      onSelectSpan={handleSelectSpan}
      onSelectEvent={handleSelectEvent}
      onSelectRange={handleSelectRange}
      onHoverFrameChange={(f) => {
        hoverFrameRef.current = f;
      }}
    />
  );

  const inspectorNode = (
    <TimelineInspector
      focusStart={focusStart}
      focusEnd={focusEnd}
      focusLabel={focusLabel}
      selectedSpan={selectedSpan}
      selectedEvent={selectedEvent}
      allEvents={filteredEvents}
      snapshots={timeline.snapshots}
      players={report.players ?? []}
      rawFrames={report.frames ?? []}
      assetLookup={assetLookup}
      showAllFrames={showAllFrames}
      collapsed={inspectorCollapsed}
      onToggleCollapse={() => setInspectorCollapsed((v) => !v)}
      canPrevSpan={navSpans.length > 0 && (currentNavIdx > 0 || currentNavIdx === -1)}
      canNextSpan={navSpans.length > 0 && (currentNavIdx === -1 || currentNavIdx < navSpans.length - 1)}
      onPrevSpan={() => stepSpan(-1)}
      onNextSpan={() => stepSpan(1)}
      onZoomToFocus={() => {
        const pad = Math.max(4, Math.round((focusEnd - focusStart + 1) * 0.15));
        handleViewportChange(Math.max(0, focusStart - pad), Math.min(maxIdx, focusEnd + pad));
      }}
      onClearFocus={() => handleSelectRange(0, maxIdx, ts('整局全览'))}
      onSelectEvent={handleSelectEvent}
    />
  );

  const showPortraitGate = isMobilePortrait && !dismissedPortraitPrompt;
  const showTouchZoom = isMobileUI || isMobileLandscape;

  return (
    <div
      className={`replay-view replay-view-flex tl-page-shell${inspectorCollapsed ? ' inspector-collapsed' : ''}${
        isMobileLandscape ? ' is-mobile-landscape' : ''
      }`}
    >
      {showPortraitGate ? (
        <div className="tl-landscape-gate" role="dialog" aria-modal="false" aria-label={ts('建议横屏观看时间轴')}>
          <div className="tl-landscape-gate-card">
            <div className="tl-landscape-icon-wrap" aria-hidden="true">
              <Smartphone className="tl-landscape-phone-icon size-11" />
              <RotateCw className="tl-landscape-rotate-badge size-5" />
            </div>
            <h3>{ts('建议横屏观看时间轴')}</h3>
            <p>
              {ts(
                '帧级多玩家泳道与阶段条需要更宽的横向视野。请将手机横向旋转以获得最佳操作与缩放体验。',
              )}
            </p>
            <div className="tl-landscape-gate-actions">
              <Button type="button" onClick={() => void handleRequestLandscape()} className="gap-1.5">
                <RotateCw className="size-4" aria-hidden="true" />
                {ts('切换横屏观看')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setViewMode('desktop')}
                className="gap-1.5"
              >
                <Monitor className="size-4" aria-hidden="true" />
                {ts('切换 PC 视角')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDismissedPortraitPrompt(true)}
                className="text-muted-foreground"
              >
                {ts('继续竖屏查看')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Top Timeline Toolbar */}
      <div className="tl-toolbar">
        <div className="tl-toolbar-left">
          <div className="tl-tool-switch" role="group" aria-label={ts('鼠标操作模式')}>
            <button
              type="button"
              className={`tl-tool-btn${dragTool === 'pan' ? ' active' : ''}`}
              onClick={() => setDragTool('pan')}
              title={ts('平移视野（左键拖动平移 / Shift+左键拖拽框选 · 快捷键 M）')}
            >
              ✋ {ts('平移')}
            </button>
            <button
              type="button"
              className={`tl-tool-btn${dragTool === 'select' ? ' active' : ''}`}
              onClick={() => setDragTool('select')}
              title={ts('框选片段（左键拖出时间片段 / 中键或Alt拖动平移 · 快捷键 M）')}
            >
              ⬚ {ts('框选')}
            </button>
          </div>

          {showTouchZoom ? (
            <div className="tl-tool-switch" role="group" aria-label={ts('缩放时间轴')}>
              <button
                type="button"
                className="tl-tool-btn"
                onClick={() => zoomAround(0.65)}
                aria-label={ts('放大时间轴')}
                title={ts('放大')}
              >
                <ZoomIn className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="tl-tool-btn"
                onClick={() => zoomAround(1.5)}
                aria-label={ts('缩小时间轴')}
                title={ts('缩小')}
              >
                <ZoomOut className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <div className="timeline-type-pills" role="group" aria-label={ts('事件类型筛选')}>
            {TIMELINE_FILTER_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`timeline-type-pill${catFilter === pill.id ? ' active' : ''}`}
                onClick={() => setCatFilter(pill.id)}
              >
                {ts(pill.label)}
              </button>
            ))}
          </div>

          <label className="tl-toggle-check">
            <Checkbox
              checked={showAllFrames}
              onCheckedChange={(checked) => setShowAllFrames(Boolean(checked))}
              className="size-3.5"
            />
            <span>{ts('显示系统同步帧')}</span>
          </label>
        </div>

        <div className="tl-toolbar-right">
          <span className="tl-viewport-readout">
            #{viewStart} ~ #{viewEnd} ({(viewEnd - viewStart + 1).toLocaleString()} /{' '}
            {timeline.frameCount.toLocaleString()} {ts('帧')})
            {visibleRoundsText ? ` · ${visibleRoundsText}` : ''}
          </span>
          <input
            ref={searchInputRef}
            type="search"
            className="table-search-input tl-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ts('按玩家、技能、筹码、事件搜索 ( / )...')}
            aria-label={ts('按玩家、技能、筹码、事件搜索...')}
          />

          <Popover open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
            <PopoverTrigger
              render={
                <button
                  type="button"
                  className={`tl-mini-btn${shortcutsOpen ? ' active' : ''}`}
                  title={ts('查看键盘与鼠标快捷键 (?)')}
                />
              }
            >
              ? {ts('快捷键')}
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              className="w-[344px] border-[rgba(255,255,255,0.16)] bg-[rgba(15,20,34,0.98)] p-[10px_12px] text-[11px] shadow-[0_12px_30px_rgba(0,0,0,0.55)]"
            >
              <div className="tl-shortcut-title">{ts('交互与快捷键')}</div>
              <div className="tl-shortcut-list">
                <div>
                  <kbd>W</kbd> / <kbd>S</kbd> <span>{ts('以指针/中心为锚点 放大 / 缩小')}</span>
                </div>
                <div>
                  <kbd>A</kbd> / <kbd>D</kbd> 或 <kbd>←</kbd>
                  <kbd>→</kbd> <span>{ts('左右平移时间视野')}</span>
                </div>
                <div>
                  <kbd>[</kbd> / <kbd>]</kbd> <span>{ts('跳转 上一个 / 下一个 行动片段')}</span>
                </div>
                <div>
                  <kbd>1</kbd>~<kbd>9</kbd> / <kbd>PgUp</kbd>
                  <kbd>PgDn</kbd> <span>{ts('定位指定或上下回合')}</span>
                </div>
                <div>
                  <kbd>F</kbd> / <kbd>0</kbd> / <kbd>R</kbd> <span>{ts('聚焦选区 / 重置整局全览')}</span>
                </div>
                <div>
                  <kbd>M</kbd> / <kbd>B</kbd> <span>{ts('切换平移框选 / 收起展开详情')}</span>
                </div>
                <div>
                  <kbd>{ts('顶部曲线图 滚轮')}</kbd> <span>{ts('缩放视野；主轨道滚轮纵向滚动')}</span>
                </div>
                <div>
                  <kbd>Shift+左键拖拽</kbd> <span>{ts('任意位置框选帧片段')}</span>
                </div>
                <div>
                  <kbd>中键拖拽</kbd> / <kbd>Shift+滚轮</kbd> <span>{ts('快速水平平移')}</span>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Overview Minimap + R1/R2 Ruler */}
      <TimelineOverviewStrip
        frameCount={timeline.frameCount}
        rounds={timeline.rounds}
        events={filteredEvents}
        viewStart={viewStart}
        viewEnd={viewEnd}
        selectionStart={focusStart}
        selectionEnd={focusEnd}
        onViewportChange={handleViewportChange}
        onSelectRange={handleSelectRange}
        onResetZoom={() => handleViewportChange(0, maxIdx)}
      />

      {/* Multi-Track Swimlanes + Resizable Bottom Selection Inspector */}
      {inspectorCollapsed ? (
        <>
          {tracksNode}
          {inspectorNode}
        </>
      ) : (
        <Group orientation="vertical" className="tl-resizable-group">
          <Panel defaultSize="44%" minSize="22%" className="tl-resizable-panel">
            {tracksNode}
          </Panel>
          <Separator className="tl-resize-sep-v" />
          <Panel defaultSize="56%" minSize="24%" className="tl-resizable-panel">
            {inspectorNode}
          </Panel>
        </Group>
      )}
    </div>
  );
}
