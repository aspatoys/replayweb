'use client';

import * as React from 'react';
import { ArrowUpRight, Cpu, Tag } from 'lucide-react';
import { GitHubIcon } from '@/components/GitHubIcon';
import { useI18n } from '@/i18n/context';
import {
  APP_RELEASES_URL,
  APP_REPO_SLUG,
  APP_REPO_URL,
  APP_VERSION,
  SUPPORTED_GAME_VERSION,
} from '@/lib/appMeta';
import { AssetImage } from './ReplayPrimitives';

export function SiteFooter() {
  const { ts } = useI18n();

  return (
    <footer className="site-footer relative mt-auto shrink-0 border-t border-[var(--v2-border)] bg-[var(--v2-panel)]/70 backdrop-blur-sm">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--gp-pink)]/45 to-transparent"
      />
      <div className="mx-auto flex w-full max-w-4xl flex-col items-center justify-between gap-2.5 px-4 py-3.5 text-xs text-muted-foreground sm:flex-row">
        <div className="flex items-center gap-2">
          <AssetImage
            src="/assets/UT_AccountHeadShot_70902.webp"
            alt="Astral Party"
            className="size-4 rounded [image-rendering:pixelated]"
          />
          <span className="font-medium text-foreground/90">{ts('吉星派对回放解析')}</span>
          <span className="text-border" aria-hidden="true">
            ·
          </span>
          <span className="text-[11px] text-muted-foreground">AGPL-3.0</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <a
            href={APP_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={`${ts('查看发行版本')} v${APP_VERSION}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--v2-border-strong)] bg-background/60 px-2.5 py-1 font-mono text-[11px] font-semibold text-foreground/90 transition-colors hover:border-[var(--gp-pink)]/50 hover:text-foreground"
          >
            <span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]" aria-hidden="true" />
            <Tag className="size-3 text-muted-foreground" aria-hidden="true" />
            <span>v{APP_VERSION}</span>
          </a>

          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--v2-border)] bg-background/45 px-2.5 py-1 font-mono text-[11px] text-muted-foreground"
            title={`${ts('已适配游戏协议版本')} ${SUPPORTED_GAME_VERSION}`}
          >
            <Cpu className="size-3 text-sky-400" aria-hidden="true" />
            <span>
              {ts('游戏协议')} {SUPPORTED_GAME_VERSION}
            </span>
          </span>

          <a
            href={APP_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--v2-border-strong)] bg-background/60 px-2.5 py-1 text-[11px] font-medium text-foreground/85 transition-colors hover:border-[var(--gp-pink)]/50 hover:text-foreground"
          >
            <GitHubIcon className="size-3.5" />
            <span>{APP_REPO_SLUG}</span>
            <ArrowUpRight className="size-3 opacity-65" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
