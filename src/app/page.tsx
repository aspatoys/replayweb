import { Suspense } from 'react';
import { ReplayHomeShell } from '@/features/replays/ReplayHomeShell';
import { Skeleton } from '@/components/ui/skeleton';

function PageFallback() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-4 px-4 py-12">
      <Skeleton className="h-10 w-64 mx-auto" />
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <ReplayHomeShell />
    </Suspense>
  );
}
