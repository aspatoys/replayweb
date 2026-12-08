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
  return {
    title: `回放 #${id} · Astral Party Replay Inspector`,
    description: `查看《吉星派对》回放 #${id} 的完整对局总览、曲线表现、交互时间线、筹码流转、商店记录与原始协议帧。`,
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
