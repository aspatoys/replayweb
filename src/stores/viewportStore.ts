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

function applyViewportMeta(mode: ViewMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'desktop') {
    root.dataset.viewMode = 'desktop';
  } else {
    delete root.dataset.viewMode;
  }

  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'viewport');
    document.head.appendChild(meta);
  }
  if (mode === 'desktop') {
    meta.setAttribute(
      'content',
      'width=1280, initial-scale=0.35, maximum-scale=3, user-scalable=yes, viewport-fit=cover',
    );
  } else {
    meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  }
}

export const useViewportStore = create<ViewportState>((set, get) => ({
  viewMode: 'auto',
  hydrated: false,
  windowWidth: 1280,
  windowHeight: 800,
  isPortrait: false,
  isTouchDevice: false,

  setViewMode: (mode) => {
    set({ viewMode: mode });
    applyViewportMeta(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    get().syncFromWindow();
  },

  toggleViewMode: () => {
    const next: ViewMode = get().viewMode === 'desktop' ? 'auto' : 'desktop';
    get().setViewMode(next);
  },

  syncFromWindow: () => {
    if (typeof window === 'undefined') return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    const isPortrait = h > w;
    const isTouchDevice =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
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
    applyViewportMeta(saved);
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
