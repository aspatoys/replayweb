import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ReplayDetailShell } from '@/features/replays/ReplayDetailShell';
import { Skeleton } from '@/components/ui/skeleton';

interface ReplayPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cdn?: string }>;
}

export async function generateMetadata({ params }: ReplayPageProps): Promise<Metadata> {
  const { id } = await params;
  const cleanId = id.replace(/[^\d]/g, '') || id;
  const title = `回放 #${cleanId}`;
  const description = `在线查看《吉星派对》回放 #${cleanId} 的对局总览、表现曲线、玩家统计、交互时间轴、筹码流转与商店记录。`;

  return {
    title,
    description,
    alternates: {
      canonical: `/replay/${encodeURIComponent(cleanId)}`,
    },
    openGraph: {
      type: 'article',
      title: `${title} · 吉星派对回放解析`,
      description,
      url: `/replay/${encodeURIComponent(cleanId)}`,
      images: ['/assets/UT_AccountHeadShot_70902.webp'],
    },
    twitter: {
      card: 'summary',
      title: `${title} · 吉星派对回放解析`,
      description,
      images: ['/assets/UT_AccountHeadShot_70902.webp'],
    },
  };
}

function DetailFallback() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-8">
      <Skeleton className="h-12 w-full rounded-lg" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export default async function ReplayDetailPage({ params, searchParams }: ReplayPageProps) {
  const { id } = await params;
  const { cdn } = await searchParams;
  return (
    <Suspense fallback={<DetailFallback />}>
      <ReplayDetailShell replayId={id} initialCdn={cdn} />
    </Suspense>
  );
}
