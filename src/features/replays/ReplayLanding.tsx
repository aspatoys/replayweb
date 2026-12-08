'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useDropzone } from 'react-dropzone';
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  CloudDownload,
  FileUp,
  Loader2,
  RotateCcw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { GitHubIcon } from '@/components/GitHubIcon';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/context';
import { APP_REPO_SLUG, APP_REPO_URL } from '@/lib/appMeta';
import { isValidReplayId, normalizeReplayId, type ReplayCdnOption } from '@/lib/cdn';
import { formatSize } from '@/lib/replay-engine/frameReader';
import { useReplayStore } from '@/stores/replayStore';
import { AssetImage } from './components/ReplayPrimitives';

const CDN_ITEMS: Array<{ value: ReplayCdnOption; label: string }> = [
  { value: 'Auto', label: '自动识别' },
  { value: 'CnProd', label: '国服正式服' },
  { value: 'JpProd', label: '日服/国际服' },
  { value: 'CnDev', label: '国服测试服' },
  { value: 'JpDev', label: '日服测试服' },
];

export function ReplayLanding({ initialReplayId = '' }: { initialReplayId?: string }) {
  const router = useRouter();
  const { lang, ts } = useI18n();
  const status = useReplayStore((s) => s.status);
  const progressMessage = useReplayStore((s) => s.progressMessage);
  const downloadBytesReceived = useReplayStore((s) => s.downloadBytesReceived);
  const downloadTotalBytes = useReplayStore((s) => s.downloadTotalBytes);
  const error = useReplayStore((s) => s.error);
  const activeCdn = useReplayStore((s) => s.activeCdn);
  const recentReplays = useReplayStore((s) => s.recentReplays);
  const recentLoaded = useReplayStore((s) => s.recentLoaded);

  const setActiveCdn = useReplayStore((s) => s.setActiveCdn);
  const refreshRecent = useReplayStore((s) => s.refreshRecent);
  const deleteRecent = useReplayStore((s) => s.deleteRecent);
  const openRecent = useReplayStore((s) => s.openRecent);
  const loadReplayById = useReplayStore((s) => s.loadReplayById);
  const loadReplayFromFile = useReplayStore((s) => s.loadReplayFromFile);
  const abortDownload = useReplayStore((s) => s.abortDownload);

  const [replayId, setReplayId] = React.useState(initialReplayId);
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [touched, setTouched] = React.useState(false);

  React.useEffect(() => {
    if (!recentLoaded) {
      void refreshRecent();
    }
  }, [recentLoaded, refreshRecent]);

  const validateId = React.useCallback(
    (raw: string): string | null => {
      const cleaned = normalizeReplayId(raw);
      if (!cleaned) return ts('请输入回放 ID（例如 1794194752305153）。');
      if (!isValidReplayId(cleaned)) {
        return ts('回放 ID 格式不正确：仅支持 1–32 位纯数字。');
      }
      return null;
    },
    [ts],
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setReplayId(val);
    if (validationError && !validateId(val)) {
      setValidationError(null);
    }
  };

  const handleInputBlur = () => {
    setTouched(true);
    if (replayId.trim().length > 0) {
      setValidationError(validateId(replayId));
    }
  };

  const submitReplayId = async () => {
    setTouched(true);
    const err = validateId(replayId);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    const cleanId = normalizeReplayId(replayId);
    const ok = await loadReplayById(cleanId, activeCdn, lang);
    if (ok) {
      const qs = activeCdn !== 'Auto' ? `?cdn=${encodeURIComponent(activeCdn)}` : '';
      router.replace(`/replay/${encodeURIComponent(cleanId)}${qs}`, { scroll: false });
    }
  };

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitReplayId();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
      e.preventDefault();
    }
  };

  const onDrop = React.useCallback(
    (acceptedFiles: File[]) => {
      const file = acceptedFiles[0];
      if (!file) return;
      void loadReplayFromFile(file, lang);
    },
    [lang, loadReplayFromFile],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    multiple: false,
    disabled: status === 'downloading' || status === 'analyzing',
  });

  const isBusy = status === 'downloading' || status === 'analyzing';
  const progressPercent =
    status === 'analyzing'
      ? 92
      : downloadTotalBytes && downloadTotalBytes > 0
        ? Math.min(90, Math.round((downloadBytesReceived / downloadTotalBytes) * 90))
        : status === 'downloading'
          ? 35
          : 0;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-5 px-4 py-8">
      {/* Compact Hero */}
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {ts('吉星派对 · 回放解析')}
        </h1>
        <p className="text-xs text-muted-foreground sm:text-sm">
          {ts('输入回放 ID 或打开本地回放文件，在线解析对局数据。')}
        </p>
        <div className="flex items-center justify-center pt-0.5">
          <a
            href={APP_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/80 px-3 py-1 text-xs font-medium text-foreground/90 shadow-xs transition-colors hover:border-[var(--gp-pink)]/55 hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GitHubIcon className="size-3.5 shrink-0" />
            <span>GitHub</span>
            <span className="text-muted-foreground font-mono text-[11px]">{APP_REPO_SLUG}</span>
            <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Primary Input Card */}
      <Card className="border-border/80 bg-card/85 shadow-lg shadow-black/15">
        <CardContent className="space-y-4 pt-5">
          <search>
            <form noValidate onSubmit={handleFormSubmit} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-[1fr_176px]">
                <div className="space-y-1.5">
                  <Label htmlFor="replay-id-input">{ts('回放 ID')}</Label>
                  <Input
                    id="replay-id-input"
                    name="replayId"
                    value={replayId}
                    onChange={handleInputChange}
                    onBlur={handleInputBlur}
                    onKeyDown={handleKeyDown}
                    disabled={isBusy}
                    placeholder={ts('例如：1794194752305153')}
                    inputMode="numeric"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="go"
                    aria-invalid={touched && !!validationError}
                    aria-describedby={validationError ? 'replay-id-error' : undefined}
                    className="h-10 bg-background/80 font-mono text-sm sm:text-base"
                  />
                  {validationError ? (
                    <p id="replay-id-error" role="alert" className="text-xs text-destructive">
                      {validationError}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="replay-cdn-select" className="flex items-center gap-1.5">
                    <Server className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    {ts('服务器')}
                  </Label>
                  <Select
                    value={activeCdn}
                    onValueChange={(v) => {
                      if (v) setActiveCdn(v as ReplayCdnOption);
                    }}
                    disabled={isBusy}
                  >
                    <SelectTrigger id="replay-cdn-select" className="h-10 w-full bg-background/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CDN_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {ts(item.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  size="default"
                  disabled={isBusy}
                  className="h-10 flex-1 sm:flex-none sm:min-w-[160px] gap-2 font-semibold"
                >
                  {isBusy ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudDownload className="size-4" aria-hidden="true" />
                  )}
                  {status === 'downloading'
                    ? ts('正在下载…')
                    : status === 'analyzing'
                      ? ts('正在解析…')
                      : ts('下载并解析')}
                </Button>

                {isBusy && (
                  <Button
                    type="button"
                    variant="outline"
                    size="default"
                    onClick={abortDownload}
                    className="h-10 gap-1.5"
                  >
                    <X className="size-4" aria-hidden="true" />
                    {ts('取消')}
                  </Button>
                )}
              </div>
            </form>
          </search>

          {isBusy && (
            <div className="space-y-2 rounded-lg border border-border/70 bg-background/50 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">{progressMessage || ts('处理中…')}</span>
                {status === 'downloading' && (
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {formatSize(downloadBytesReceived)}
                    {downloadTotalBytes ? ` / ${formatSize(downloadTotalBytes)}` : ''}
                  </span>
                )}
              </div>
              <Progress value={progressPercent} className="h-2" />
            </div>
          )}

          {status === 'error' && error && (
            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertTitle>{ts('解析失败')}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>{error}</span>
                {isValidReplayId(replayId) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void submitReplayId()}
                    className="gap-1.5"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {ts('重试')}
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Secondary Local File Dropzone + Recent Replays */}
      <div className="grid gap-3.5 md:grid-cols-2">
        <Card className="border-border/70 bg-card/60">
          <CardHeader className="pb-2.5">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <FileUp className="size-4 text-sky-400" aria-hidden="true" />
              {ts('本地回放文件')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              {...getRootProps()}
              className={`flex min-h-[104px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-4 text-center transition-colors ${
                isDragActive
                  ? 'border-primary bg-primary/10'
                  : 'border-border/80 bg-background/40 hover:border-primary/50 hover:bg-muted/30'
              }`}
            >
              <input {...getInputProps()} aria-label={ts('选择本地回放文件')} />
              <FileUp className="size-5 text-muted-foreground" aria-hidden="true" />
              <div className="text-xs font-medium text-foreground">
                {isDragActive ? ts('松开立即解析…') : ts('拖放或点击选择回放文件')}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card/60">
          <CardHeader className="pb-2.5">
            <CardTitle className="flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-2">
                <Clock className="size-4 text-amber-400" aria-hidden="true" />
                {ts('最近记录')}
              </span>
              {recentReplays.length > 0 && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {recentReplays.length}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recentReplays.length === 0 ? (
              <div className="flex min-h-[104px] items-center justify-center rounded-lg border border-border/50 bg-background/30 text-xs text-muted-foreground">
                {ts('暂无记录')}
              </div>
            ) : (
              <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
                {recentReplays.map((entry) => (
                  <div
                    key={entry.key}
                    className="group flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/40 px-2.5 py-1.5 transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void openRecent(entry, lang)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <div className="flex -space-x-1.5 shrink-0">
                        {entry.players.slice(0, 4).map((p, i) => (
                          <AssetImage
                            key={`${entry.key}-p-${i}`}
                            src={p.avatar}
                            alt={p.heroName}
                            className="size-5 rounded-full border border-background bg-card object-cover"
                          />
                        ))}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-mono text-xs font-semibold text-foreground">
                            {entry.replayId}
                          </span>
                          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                            {entry.resultText}
                          </Badge>
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {entry.mapName} · {entry.roundCount} {ts('回合')}
                        </div>
                      </div>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${ts('删除记录')} ${entry.replayId}`}
                      onClick={() => void deleteRecent(entry.key)}
                      className="opacity-60 hover:opacity-100 hover:text-destructive shrink-0"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
