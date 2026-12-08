'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowUpCircle,
  Camera,
  Check,
  ChevronDown,
  Download,
  FileJson,
  Globe,
  Link2,
  Loader2,
  Monitor,
  Moon,
  MoreHorizontal,
  Search,
  Smartphone,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { GitHubIcon } from '@/components/GitHubIcon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { SUPPORTED_LANGUAGES, type AppLanguage } from '@/i18n/engine';
import { APP_REPO_SLUG, APP_REPO_URL } from '@/lib/appMeta';
import { isValidReplayId, normalizeReplayId, type ReplayCdnOption } from '@/lib/cdn';
import { useReplayStore } from '@/stores/replayStore';
import { useIsMobileLandscape, useIsMobileUI, useViewportStore } from '@/stores/viewportStore';
import { PerformanceCaptureHost } from './components/PerformanceCaptureHost';
import { AssetImage } from './components/ReplayPrimitives';

const CDN_LABELS: Record<ReplayCdnOption, string> = {
  Auto: '自动 (国服→日服)',
  CnProd: '国服正式 (CnProd)',
  JpProd: '日服正式 (JpProd)',
  CnDev: '国服测试 (CnDev)',
  JpDev: '日服测试 (JpDev)',
};

const THEME_STORAGE_KEY = 'appTheme';

function applyThemeToDocument(theme: 'dark' | 'light') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'light') {
    root.dataset.theme = 'light';
    root.classList.remove('dark');
  } else {
    delete root.dataset.theme;
    root.classList.add('dark');
  }
}

export function ReplayHeader() {
  const router = useRouter();
  const { lang, setLanguage, ts } = useI18n();
  const report = useReplayStore((s) => s.report);
  const status = useReplayStore((s) => s.status);
  const activeReplayId = useReplayStore((s) => s.activeReplayId);
  const activeCdn = useReplayStore((s) => s.activeCdn);
  const resolvedCdn = useReplayStore((s) => s.resolvedCdn);
  const versionInfo = useReplayStore((s) => s.versionInfo);
  const setActiveCdn = useReplayStore((s) => s.setActiveCdn);
  const switchLanguage = useReplayStore((s) => s.switchLanguage);
  const triggerExport = useReplayStore((s) => s.triggerExport);
  const resetToLanding = useReplayStore((s) => s.resetToLanding);

  const viewMode = useViewportStore((s) => s.viewMode);
  const toggleViewMode = useViewportStore((s) => s.toggleViewMode);
  const isMobileUI = useIsMobileUI();
  const isMobileLandscape = useIsMobileLandscape();

  const [quickId, setQuickId] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  const [savingImage, setSavingImage] = React.useState(false);
  const [theme, setTheme] = React.useState<'dark' | 'light'>('dark');

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const next = saved === 'light' ? 'light' : 'dark';
      setTheme(next);
      applyThemeToDocument(next);
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  React.useEffect(() => {
    if (activeReplayId && /^\d{1,32}$/.test(activeReplayId)) {
      setQuickId(activeReplayId);
    }
  }, [activeReplayId]);

  const handleQuickJump = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeReplayId(quickId);
    if (!isValidReplayId(cleaned)) {
      toast.error(ts('请输入 1–32 位纯数字回放 ID。'));
      return;
    }
    const qs = activeCdn !== 'Auto' ? `?cdn=${encodeURIComponent(activeCdn)}` : '';
    router.push(`/replay/${encodeURIComponent(cleaned)}${qs}`);
  };

  const handleLanguageChange = async (next: string | null) => {
    if (!next) return;
    const code = next as AppLanguage;
    setLanguage(code);
    await switchLanguage(code);
  };

  const handleShareLink = async () => {
    const id = report?.match.replayId || activeReplayId;
    if (!id || !isValidReplayId(id)) {
      toast.error(ts('仅支持为官方数字回放 ID 生成分享链接。'));
      return;
    }
    const cdnForShare =
      resolvedCdn && resolvedCdn !== 'Local' && resolvedCdn !== 'Auto' ? resolvedCdn : activeCdn;
    const url = new URL(`/replay/${encodeURIComponent(id)}`, window.location.origin);
    if (cdnForShare !== 'Auto') url.searchParams.set('cdn', cdnForShare);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      toast.success(ts('已复制分享链接到剪贴板'));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.info(url.toString());
    }
  };

  const handleGoHome = () => {
    resetToLanding();
    router.push('/');
  };

  const handleToggleViewMode = () => {
    const goingDesktop = viewMode !== 'desktop';
    toggleViewMode();
    toast.success(goingDesktop ? ts('已切换为宽屏模式（支持双指缩放）') : ts('已恢复自适应视图'));
  };

  const saveToastIdRef = React.useRef<string | number | undefined>(undefined);

  const handleSavePerformanceImage = () => {
    if (!report || savingImage) return;
    setSavingImage(true);
    saveToastIdRef.current = toast.loading(ts('正在生成表现长图…'));
  };

  const handleCaptureDone = React.useCallback(
    (fileName: string) => {
      setSavingImage(false);
      toast.success(`${ts('已保存表现长图')} ${fileName}`, { id: saveToastIdRef.current });
      saveToastIdRef.current = undefined;
    },
    [ts],
  );

  const handleCaptureError = React.useCallback(
    (err: unknown) => {
      setSavingImage(false);
      toast.error(err instanceof Error ? err.message : ts('保存表现截图失败。'), {
        id: saveToastIdRef.current,
      });
      saveToastIdRef.current = undefined;
    },
    [ts],
  );

  const busy = status === 'downloading' || status === 'analyzing';
  const frameCountText =
    report?.match?.frameCount != null ? `${report.match.frameCount.toLocaleString()} ${ts('帧')}` : '';
  const fileTitle = report?.file?.fileName || report?.match?.replayId || ts('对战回放');
  const fileMeta = [report?.file?.fileSizeText, frameCountText].filter(Boolean).join(' · ');
  const mobileTitle = report?.match?.mapName || fileTitle;
  const isDesktopForced = viewMode === 'desktop';
  const compactBar = isMobileUI || isMobileLandscape;

  return (
    <header className="replay-topbar sticky top-0 z-30 shrink-0 border-b border-[var(--v2-border)] bg-[var(--v2-panel)] backdrop-blur-md">
      <div
        className={`replay-topbar-inner flex w-full items-center justify-between gap-2 px-3 ${
          isMobileLandscape ? 'h-9' : compactBar ? 'h-10' : 'h-11'
        }`}
      >
        {/* Left: Brand (on landing) OR Compact Back + Replay Title (when viewing report) */}
        {report ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleGoHome}
              aria-label={ts('返回首页')}
              title={ts('返回首页')}
              className="h-7 shrink-0 gap-1 px-2 text-xs"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {!compactBar ? <span>{ts('返回')}</span> : null}
            </Button>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="truncate text-[13px] font-bold text-foreground sm:text-[14px]">
                  {compactBar ? mobileTitle : fileTitle}
                </h1>
                {!compactBar && fileMeta ? (
                  <span className="hidden md:inline shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {fileMeta}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleGoHome}
              className="flex items-center gap-2 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-[var(--v2-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AssetImage
                src="/assets/UT_AccountHeadShot_70902.webp"
                alt="Astral Party"
                className="size-6 rounded-md [image-rendering:pixelated]"
              />
              <span className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                {ts('吉星派对回放解析')}
              </span>
            </button>
          </div>
        )}

        {/* Quick Replay ID Jump (Desktop Wide only, so header stays single slim row) */}
        {report && !compactBar && (
          <form
            onSubmit={handleQuickJump}
            className="hidden xl:flex items-center gap-1.5 w-[340px] shrink-0"
          >
            <Input
              value={quickId}
              onChange={(e) => setQuickId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                  e.preventDefault();
                }
              }}
              placeholder={ts('输入回放 ID 快速跳转…')}
              inputMode="numeric"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              aria-label={ts('输入回放 ID 快速跳转')}
              className="h-7 bg-card/80 text-xs font-mono"
            />
            <Select
              value={activeCdn}
              onValueChange={(v) => {
                if (v) setActiveCdn(v as ReplayCdnOption);
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-[118px] bg-card/80 text-xs" aria-label={ts('服务器线路')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(CDN_LABELS) as ReplayCdnOption[]).map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {ts(CDN_LABELS[opt])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" size="sm" variant="secondary" disabled={busy} className="h-7 gap-1 px-2.5 text-xs">
              <Search className="size-3.5" aria-hidden="true" />
              {ts('解析')}
            </Button>
          </form>
        )}

        {/* Right Controls */}
        <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
          {/* Always pinned Save Performance Screenshot button when a replay is open */}
          {report && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingImage}
              onClick={handleSavePerformanceImage}
              aria-label={ts('保存对局表现长图')}
              title={ts('保存当前对局完整分表表现长图 PNG（含 11 项曲线、步数与投点分布）')}
              className="h-7 gap-1 px-2 text-xs whitespace-nowrap shrink-0"
            >
              {savingImage ? (
                <Loader2 className="size-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Camera className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{ts('保存')}</span>
            </Button>
          )}

          {!compactBar && report && (
            <>
              {isValidReplayId(report.match.replayId || activeReplayId) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleShareLink}
                  aria-label={ts('分享链接')}
                  className="h-7 gap-1 px-2 text-xs whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="size-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Link2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span className="hidden md:inline">{ts('分享')}</span>
                </Button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs whitespace-nowrap" />
                  }
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>{ts('导出')}</span>
                  {versionInfo?.canUpgrade && (
                    <Badge
                      variant="secondary"
                      className="ml-0.5 h-4 px-1 text-[10px] bg-amber-500/20 text-amber-400 border-amber-400/40"
                    >
                      {ts('可升级')}
                    </Badge>
                  )}
                  <ChevronDown className="size-3 opacity-70" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => void triggerExport('report-json')}>
                      <FileJson className="size-4" aria-hidden="true" />
                      {ts('导出完整 JSON')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void triggerExport('raw-bin')}>
                      <Download className="size-4" aria-hidden="true" />
                      {ts('下载原始回放文件')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  {versionInfo?.canUpgrade && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuGroup>
                        <DropdownMenuItem onClick={() => void triggerExport('upgraded-bin')}>
                          <ArrowUpCircle className="size-4 text-amber-400" aria-hidden="true" />
                          <div className="flex flex-col">
                            <span>
                              {ts('升级到')} {versionInfo.targetVersion} {ts('下载')}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {ts('当前')} {versionInfo.currentVersion} → {versionInfo.targetVersion}
                            </span>
                          </div>
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => void triggerExport('relics-txt')}>
                      {ts('导出 AI 复盘摘要 (.txt)')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void triggerExport('relics-csv')}>
                      {ts('导出筹码表格 (.csv)')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void triggerExport('shops-csv')}>
                      {ts('导出商店记录 (.csv)')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          {/* Always pinned Widescreen toggle in top bar on both Mobile & PC */}
          <Button
            type="button"
            size="sm"
            variant={isDesktopForced ? 'default' : 'outline'}
            onClick={handleToggleViewMode}
            aria-pressed={isDesktopForced}
            aria-label={isDesktopForced ? ts('退出宽屏模式') : ts('切换到宽屏模式')}
            title={isDesktopForced ? ts('当前：宽屏模式（点击恢复自适应）') : ts('切换为宽屏完整视图')}
            className="h-7 gap-1 px-2 text-xs whitespace-nowrap shrink-0"
          >
            {isDesktopForced ? (
              <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Monitor className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{isDesktopForced ? ts('自适应') : ts('宽屏')}</span>
          </Button>

          {/* Always pinned GitHub Repository button in top bar on both Mobile & PC */}
          <a
            href={APP_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={ts('访问 GitHub 仓库')}
            title={`GitHub · ${APP_REPO_SLUG}`}
            className={`inline-flex h-7 shrink-0 items-center justify-center rounded-md border border-input bg-background/60 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              compactBar ? 'w-7 px-0' : 'gap-1.5 px-2 whitespace-nowrap'
            }`}
          >
            <GitHubIcon className="size-3.5 shrink-0" />
            {!compactBar ? <span>GitHub</span> : null}
          </a>

          {!compactBar ? (
            <>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? ts('切换到浅色主题') : ts('切换到深色主题')}
                title={theme === 'dark' ? ts('切换到浅色主题') : ts('切换到深色主题')}
                className="h-7 w-7 shrink-0"
              >
                {theme === 'dark' ? (
                  <Sun className="size-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="size-3.5" aria-hidden="true" />
                )}
              </Button>

              <Select value={lang} onValueChange={handleLanguageChange}>
                <SelectTrigger size="sm" className="h-7 w-[104px] bg-card/80 text-xs shrink-0" aria-label={ts('界面语言')}>
                  <Globe className="size-3.5 text-muted-foreground mr-1" aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {SUPPORTED_LANGUAGES.map((opt) => (
                    <SelectItem key={opt.code} value={opt.code}>
                      {opt.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label={ts('更多操作与设置')}
                    className="h-7 w-7 shrink-0"
                  />
                }
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {report && (
                  <>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground truncate">
                        {fileTitle} {fileMeta ? `· ${fileMeta}` : ''}
                      </DropdownMenuLabel>
                      {isValidReplayId(report.match.replayId || activeReplayId) && (
                        <DropdownMenuItem onClick={handleShareLink}>
                          <Link2 className="size-4" aria-hidden="true" />
                          {ts('复制分享链接')}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => void triggerExport('report-json')}>
                        <FileJson className="size-4" aria-hidden="true" />
                        {ts('导出完整 JSON')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void triggerExport('raw-bin')}>
                        <Download className="size-4" aria-hidden="true" />
                        {ts('下载原始回放文件')}
                      </DropdownMenuItem>
                      {versionInfo?.canUpgrade && (
                        <DropdownMenuItem onClick={() => void triggerExport('upgraded-bin')}>
                          <ArrowUpCircle className="size-4 text-amber-400" aria-hidden="true" />
                          <span>
                            {ts('升级到')} {versionInfo.targetVersion} {ts('下载')}
                          </span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => void triggerExport('relics-txt')}>
                        {ts('导出 AI 复盘摘要 (.txt)')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void triggerExport('relics-csv')}>
                        {ts('导出筹码表格 (.csv)')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void triggerExport('shops-csv')}>
                        {ts('导出商店记录 (.csv)')}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                  </>
                )}

                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                    {ts('外观')}
                  </DropdownMenuLabel>
                  <DropdownMenuItem onClick={toggleTheme}>
                    {theme === 'dark' ? (
                      <Sun className="size-4" aria-hidden="true" />
                    ) : (
                      <Moon className="size-4" aria-hidden="true" />
                    )}
                    {theme === 'dark' ? ts('切换到浅色主题') : ts('切换到深色主题')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>

                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                    {ts('界面语言')}
                  </DropdownMenuLabel>
                  {SUPPORTED_LANGUAGES.map((opt) => (
                    <DropdownMenuItem
                      key={opt.code}
                      onClick={() => void handleLanguageChange(opt.code)}
                    >
                      <Globe className="size-3.5 opacity-70" aria-hidden="true" />
                      <span className="flex-1">{opt.name}</span>
                      {lang === opt.code ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : null}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {report && savingImage ? (
        <PerformanceCaptureHost
          report={report}
          active={savingImage}
          lightTheme={theme === 'light'}
          onDone={handleCaptureDone}
          onError={handleCaptureError}
        />
      ) : null}
    </header>
  );
}
