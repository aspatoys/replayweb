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

const SITE_URL = 'https://replay.astralparty.org';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: '吉星派对回放解析 · Astral Party Replay',
    template: '%s · 吉星派对回放解析',
  },
  description:
    '《吉星派对》（Astral Party）在线回放解析工具：输入官方回放 ID 或打开本地回放文件，一键查看对局总览、表现曲线、玩家统计、交互时间轴、筹码流转、商店记录与协议帧。',
  keywords: [
    '吉星派对',
    'Astral Party',
    '吉星派对回放解析',
    'Astral Party Replay',
    '回放分析',
    '对局复盘',
    '时间轴',
    '筹码统计',
  ],
  applicationName: '吉星派对回放解析',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'zh_CN',
    url: SITE_URL,
    siteName: '吉星派对回放解析',
    title: '吉星派对回放解析 · Astral Party Replay',
    description:
      '输入《吉星派对》官方回放 ID 或本地回放文件，在线解析对局总览、表现分析、时间轴、筹码与商店记录。',
    images: [
      {
        url: '/assets/UT_AccountHeadShot_70902.webp',
        width: 128,
        height: 128,
        alt: '吉星派对回放解析',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: '吉星派对回放解析 · Astral Party Replay',
    description:
      '输入《吉星派对》官方回放 ID 或本地回放文件，在线解析对局总览、表现分析、时间轴、筹码与商店记录。',
    images: ['/assets/UT_AccountHeadShot_70902.webp'],
  },
  icons: {
    icon: [
      { url: '/assets/UT_AccountHeadShot_70902.ico', sizes: 'any' },
      { url: '/assets/UT_AccountHeadShot_70902.webp', type: 'image/webp' },
    ],
    shortcut: '/assets/UT_AccountHeadShot_70902.ico',
    apple: '/assets/UT_AccountHeadShot_70902.webp',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#111622' },
    { media: '(prefers-color-scheme: light)', color: '#f4f6fb' },
  ],
};

const JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: '吉星派对回放解析',
  alternateName: 'Astral Party Replay Inspector',
  url: SITE_URL,
  applicationCategory: 'GameApplication',
  operatingSystem: 'Any',
  inLanguage: ['zh-Hans', 'zh-Hant', 'en', 'ja'],
  description:
    '《吉星派对》（Astral Party）在线回放解析工具，支持输入回放 ID 或上传本地回放文件查看对局数据与交互时间轴。',
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'CNY',
  },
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
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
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
