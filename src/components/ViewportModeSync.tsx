'use client';

import * as React from 'react';
import { useViewportStore } from '@/stores/viewportStore';

export function ViewportModeSync() {
  const hydrateFromStorage = useViewportStore((s) => s.hydrateFromStorage);
  const syncFromWindow = useViewportStore((s) => s.syncFromWindow);

  React.useEffect(() => {
    hydrateFromStorage();
    const onChange = () => syncFromWindow();
    window.addEventListener('resize', onChange, { passive: true });
    window.addEventListener('orientationchange', onChange, { passive: true });
    window.visualViewport?.addEventListener('resize', onChange, { passive: true });
    return () => {
      window.removeEventListener('resize', onChange);
      window.removeEventListener('orientationchange', onChange);
      window.visualViewport?.removeEventListener('resize', onChange);
    };
  }, [hydrateFromStorage, syncFromWindow]);

  return null;
}
