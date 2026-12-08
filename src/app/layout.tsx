import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { Toaster } from 'sonner';
import { ViewportModeSync } from '@/components/ViewportModeSync';
import { TooltipProvider } from '@/components/ui/tooltip';
import { I18nProvider } from '@/i18n/context';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Astral Party Replay Inspector · 吉星派对回放解析',
  description:
    '输入官方回放 ID 一键下载并解析《吉星派对》对局回放：总览、曲线表现、玩家统计、交互时间线、筹码流转、商店记录与原始 Protobuf 帧检视。',
  icons: {
    icon: '/assets/UT_AccountHeadShot_70902.ico',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-Hans"
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ViewportModeSync />
        <NuqsAdapter>
          <I18nProvider>
            <TooltipProvider delay={150}>
              {children}
              <Toaster
                theme="dark"
                position="bottom-right"
                richColors
                closeButton
              />
            </TooltipProvider>
          </I18nProvider>
        </NuqsAdapter>
      </body>
    </html>
  );
}
