'use client';

import { create } from 'zustand';

export type ViewMode = 'auto' | 'desktop';

const VIEW_MODE_STORAGE_KEY = 'appViewMode';

export interface ViewportState {
  viewMode: ViewMode;
  hydrated: boolean;
  windowWidth: number;
  windowHeight: number;
  isPortrait: boolean;
  isTouchDevice: boolean;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  syncFromWindow: () => void;
  hydrateFromStorage: () => void;
}

let viewportResetTimer: ReturnType<typeof setTimeout> | null = null;

function ensureViewportMeta(): HTMLMetaElement {
  let meta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'viewport');
    document.head.appendChild(meta);
  }
  return meta;
}

function applyViewportMeta(mode: ViewMode, fromToggle = false) {
  if (typeof document === 'undefined') return;
  if (viewportResetTimer) {
    clearTimeout(viewportResetTimer);
    viewportResetTimer = null;
  }

  const root = document.documentElement;
  if (mode === 'desktop') {
    root.dataset.viewMode = 'desktop';
  } else {
    delete root.dataset.viewMode;
  }

  const meta = ensureViewportMeta();
  if (mode === 'desktop') {
    meta.setAttribute(
      'content',
      'width=1280, initial-scale=0.35, maximum-scale=3, user-scalable=yes, viewport-fit=cover',
    );
    return;
  }

  if (fromToggle) {
    // Force mobile Safari/Chrome to snap zoom back to 1.0 immediately from 1280px PC view
    meta.setAttribute(
      'content',
      'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover',
    );
    viewportResetTimer = setTimeout(() => {
      viewportResetTimer = null;
      if (document.documentElement.dataset.viewMode !== 'desktop') {
        ensureViewportMeta().setAttribute(
          'content',
          'width=device-width, initial-scale=1, viewport-fit=cover',
        );
      }
    }, 180);
  } else {
    meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  }
}

function readEffectiveDimensions(mode: ViewMode): {
  w: number;
  h: number;
  isPortrait: boolean;
  isTouchDevice: boolean;
} {
  const isTouchDevice =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  const rawW = window.innerWidth || document.documentElement.clientWidth || 1280;
  const rawH = window.innerHeight || document.documentElement.clientHeight || 800;

  // When switching back to 'auto' on a touch phone, innerWidth can briefly lag at 1280px
  // while the browser animates the viewport meta reset; prefer physical CSS screen width if smaller.
  let w = rawW;
  let h = rawH;
  if (mode === 'auto' && isTouchDevice && typeof window.screen !== 'undefined') {
    const sw = window.screen.width || rawW;
    const sh = window.screen.height || rawH;
    const shortSide = Math.min(sw, sh);
    const longSide = Math.max(sw, sh);
    if (shortSide > 0 && shortSide < 768 && rawW > longSide + 40) {
      const portrait = rawH >= rawW;
      w = portrait ? shortSide : longSide;
      h = portrait ? longSide : shortSide;
    }
  }

  return {
    w,
    h,
    isPortrait: h > w,
    isTouchDevice,
  };
}

export const useViewportStore = create<ViewportState>((set, get) => ({
  viewMode: 'auto',
  hydrated: false,
  windowWidth: 1280,
  windowHeight: 800,
  isPortrait: false,
  isTouchDevice: false,

  setViewMode: (mode) => {
    const changed = get().viewMode !== mode;
    set({ viewMode: mode });
    applyViewportMeta(mode, changed);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    get().syncFromWindow();
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => get().syncFromWindow());
      setTimeout(() => get().syncFromWindow(), 120);
      setTimeout(() => get().syncFromWindow(), 320);
    }
  },

  toggleViewMode: () => {
    const next: ViewMode = get().viewMode === 'desktop' ? 'auto' : 'desktop';
    get().setViewMode(next);
  },

  syncFromWindow: () => {
    if (typeof window === 'undefined') return;
    const { w, h, isPortrait, isTouchDevice } = readEffectiveDimensions(get().viewMode);
    set({
      windowWidth: w,
      windowHeight: h,
      isPortrait,
      isTouchDevice,
      hydrated: true,
    });
  },

  hydrateFromStorage: () => {
    if (typeof window === 'undefined') return;
    let saved: ViewMode = 'auto';
    try {
      if (window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'desktop') {
        saved = 'desktop';
      }
    } catch {
      // ignore
    }
    set({ viewMode: saved });
    applyViewportMeta(saved, false);
    get().syncFromWindow();
  },
}));

/** True when the UI should render in adaptive mobile layout (narrow screen AND not forced PC view). */
export function useIsMobileUI(): boolean {
  return useViewportStore((s) => {
    if (s.viewMode === 'desktop') return false;
    return s.windowWidth < 768;
  });
}

/** True when on a compact-height landscape phone (not in forced PC view). */
export function useIsMobileLandscape(): boolean {
  return useViewportStore((s) => {
    if (s.viewMode === 'desktop') return false;
    return !s.isPortrait && s.windowHeight < 540 && (s.isTouchDevice || s.windowWidth < 960);
  });
}

/** True when on a narrow portrait phone (good cue for landscape prompt on Timeline). */
export function useIsMobilePortrait(): boolean {
  return useViewportStore((s) => {
    if (s.viewMode === 'desktop') return false;
    return s.isPortrait && s.windowWidth < 768;
  });
}
