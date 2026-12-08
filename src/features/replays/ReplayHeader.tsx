'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  Download,
  Globe,
  Link2,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { isValidReplayId, normalizeReplayId, type ReplayCdnOption } from '@/lib/cdn';
import { useReplayStore } from '@/stores/replayStore';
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

  const [quickId, setQuickId] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  const [theme, setTheme] = React.useState<'dark' | 'light'>('dark');

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const next = saved === 'light' ? 'light' : 'dark';
      setTheme(next);
      applyThemeToDocument(next);
    } catch {
      // ignore storage errors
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

  const busy = status === 'downloading' || status === 'analyzing';

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-[var(--v2-border)] bg-[var(--v2-panel)] backdrop-blur-md">
      <div className="flex h-12 w-full items-center justify-between gap-3 px-4">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleGoHome}
            className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--v2-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AssetImage
              src="/assets/UT_AccountHeadShot_70902.webp"
              alt="Astral Party"
              className="size-7 rounded-md [image-rendering:pixelated]"
            />
            <div className="hidden sm:block leading-tight">
              <div className="text-[13px] font-semibold tracking-tight text-foreground">
                Astral Party Replay
              </div>
              <div className="text-[11px] text-muted-foreground">{ts('吉星派对在线回放解析')}</div>
            </div>
          </button>
        </div>

        {/* Quick Replay ID Jump when viewing a report */}
        {report && (
          <form
            onSubmit={handleQuickJump}
            className="hidden lg:flex items-center gap-1.5 flex-1 max-w-md"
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
              className="h-8 bg-card/80 text-xs font-mono"
            />
            <Select
              value={activeCdn}
              onValueChange={(v) => {
                if (v) setActiveCdn(v as ReplayCdnOption);
              }}
            >
              <SelectTrigger size="sm" className="w-[148px] bg-card/80 text-xs" aria-label={ts('服务器线路')}>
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
            <Button type="submit" size="sm" variant="secondary" disabled={busy} className="gap-1">
              <Search className="size-3.5" />
              {ts('解析')}
            </Button>
          </form>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {report && (
            <>
              {isValidReplayId(report.match.replayId || activeReplayId) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleShareLink}
                  className="h-8 gap-1.5 text-xs"
                >
                  {copied ? (
                    <Check className="size-3.5 text-emerald-400" />
                  ) : (
                    <Link2 className="size-3.5" />
                  )}
                  <span className="hidden sm:inline">{ts('分享链接')}</span>
                </Button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" />
                  }
                >
                  <Download className="size-3.5" />
                  <span className="hidden sm:inline">{ts('回放文件')}</span>
                  {versionInfo?.canUpgrade && (
                    <Badge
                      variant="secondary"
                      className="ml-0.5 h-4 px-1 text-[10px] bg-amber-500/20 text-amber-400 border-amber-400/40"
                    >
                      {ts('可升级')}
                    </Badge>
                  )}
                  <ChevronDown className="size-3 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuItem onClick={() => void triggerExport('raw-bin')}>
                    <Download className="size-4" />
                    {ts('下载原始回放文件')}
                  </DropdownMenuItem>
                  {versionInfo?.canUpgrade && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => void triggerExport('upgraded-bin')}>
                        <ArrowUpCircle className="size-4 text-amber-400" />
                        <div className="flex flex-col">
                          <span>
                            {ts('升级到')} {versionInfo.targetVersion} {ts('下载')}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {ts('当前')} {versionInfo.currentVersion} → {versionInfo.targetVersion}
                          </span>
                        </div>
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void triggerExport('relics-txt')}>
                    {ts('导出 AI 复盘摘要 (.txt)')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void triggerExport('relics-csv')}>
                    {ts('导出筹码表格 (.csv)')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void triggerExport('shops-csv')}>
                    {ts('导出商店记录 (.csv)')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}

          {/* Theme Toggle (Toys Dark / Light parity) */}
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? ts('切换到浅色主题') : ts('切换到深色主题')}
            title={theme === 'dark' ? ts('切换到浅色主题') : ts('切换到深色主题')}
            className="h-8 w-8"
          >
            {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </Button>

          {/* Language Selector */}
          <Select value={lang} onValueChange={handleLanguageChange}>
            <SelectTrigger size="sm" className="h-8 w-[116px] bg-card/80 text-xs" aria-label={ts('界面语言')}>
              <Globe className="size-3.5 text-muted-foreground mr-1" />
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
        </div>
      </div>
    </header>
  );
}
