'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import type { RelicDisplay, RelicRecordPayload } from '@/lib/replay-engine/types';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * Matches AstralParty.Toys commit 0a05523 COLOR_LIST exactly:
 * 1号位 红, 2号位 绿, 3号位 蓝, 4号位 黄
 */
export const PLAYER_COLORS = [
  '#ef4444',
  '#4ade80',
  '#38bdf8',
  '#f5b942',
  '#a855f7',
  '#fb923c',
  '#2dd4bf',
  '#f472b6',
  '#fbbf24',
  '#a3e635',
] as const;

export function playerColor(index: number): string {
  return PLAYER_COLORS[index % PLAYER_COLORS.length] ?? '#ef4444';
}

export function fmtBytes(bytes: number | null | undefined): string {
  const value = Number(bytes ?? 0);
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

export function fmtNum(n: number | string | null | undefined): string {
  if (n == null || n === '') return '0';
  const num = Number(n);
  return Number.isFinite(num) ? num.toLocaleString() : String(n);
}

const QUALITY_TONE: Record<string, string> = {
  blue: 'blue',
  普通: 'blue',
  common: 'blue',
  通常: 'blue',
  一般: 'blue',
  purple: 'purple',
  稀有: 'purple',
  rare: 'purple',
  レア: 'purple',
  epic: 'epic',
  史诗: 'epic',
  史詩: 'epic',
  gold: 'gold',
  orange: 'gold',
  传说: 'gold',
  傳說: 'gold',
  legendary: 'gold',
  レジェンド: 'gold',
  传奇: 'gold',
  傳奇: 'gold',
};

export function qualityTone(quality?: string): string {
  const trimmed = String(quality ?? '').trim();
  const key = trimmed.toLowerCase();
  return QUALITY_TONE[key] ?? QUALITY_TONE[trimmed] ?? 'unknown';
}

export type AnyRelicLike =
  | RelicDisplay
  | Pick<RelicRecordPayload, 'relicId' | 'relicName' | 'quality' | 'image'>;

export function AssetImage({
  src,
  alt,
  className,
  fallback,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
}) {
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-center justify-center rounded bg-muted/60 text-[10px] font-medium text-muted-foreground select-none',
          className,
        )}
      >
        {fallback ?? alt.slice(0, 1)}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn('object-contain', className)}
    />
  );
}

/**
 * 1:1 parity with Toys RelicBadge (36x36 rarity-framed icon + optional label + Tooltip).
 */
export function RelicBadge({
  relic,
  iconOnly = false,
}: {
  relic: AnyRelicLike;
  iconOnly?: boolean;
}) {
  const name =
    ('name' in relic ? relic.name : undefined) ||
    ('relicName' in relic ? relic.relicName : undefined) ||
    '未知筹码';
  const id = ('id' in relic ? relic.id : undefined) ?? ('relicId' in relic ? relic.relicId : undefined) ?? 0;
  const label = [name, relic.quality].filter(Boolean).join(' · ');
  const rarity = qualityTone(relic.quality);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={`replay-relic replay-relic-${rarity}`}
            {...(iconOnly ? { role: 'img', 'aria-label': label } : {})}
          />
        }
      >
        {relic.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={relic.image}
            alt=""
            width={36}
            height={36}
            loading="lazy"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        ) : null}
        {iconOnly ? null : <span>{name}</span>}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        <div className="space-y-0.5">
          <div className="font-semibold">{name}</div>
          <div className="text-[11px] opacity-80">
            {id > 0 ? `ID #${id} · ` : ''}
            {relic.quality || '—'}
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function RelicList({
  relics,
  fallback = '',
  iconOnly = false,
}: {
  relics?: AnyRelicLike[] | null;
  fallback?: string;
  iconOnly?: boolean;
}) {
  if (!relics?.length) return <>{fallback}</>;
  return (
    <span className="replay-relic-list">
      {relics.map((relic, idx) => {
        const keyId =
          ('relicId' in relic ? relic.relicId : undefined) ??
          ('id' in relic ? relic.id : undefined) ??
          idx;
        return <RelicBadge key={`${keyId}-${idx}`} relic={relic} iconOnly={iconOnly} />;
      })}
    </span>
  );
}

export interface SingleToggleOption<T extends string> {
  value: T;
  label: React.ReactNode;
}

export function SingleToggleGroup<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: SingleToggleOption<T>[];
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(vals) => {
        const picked = vals.find((v) => v !== value) ?? vals[0];
        if (picked) onChange(picked as T);
      }}
      spacing={0}
      aria-label={ariaLabel}
      className={cn('ui-segmented', className)}
    >
      {options.map((opt) => (
        <ToggleGroupItem
          key={opt.value}
          value={opt.value}
          className="ui-segmented-item h-auto rounded-[6px] border border-transparent px-3 text-[12.5px] font-medium"
        >
          {opt.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
