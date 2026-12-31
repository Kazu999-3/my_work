'use client';

import { useState, useEffect, useCallback } from 'react';

export type PilotTheme = 'light' | 'dark';

export const PILOT_THEME_STORAGE_KEY = 'pilot_theme';
const THEME_CHANGE_EVENT = 'pilot-theme-change';

/**
 * localStorage 等に保存された値から初期テーマを決定する純粋関数。
 * 既定値は明るい 'light' とし、明示的に 'dark' が保存されている場合のみ 'dark' にする。
 */
export function resolveInitialTheme(saved: string | null | undefined): PilotTheme {
  return saved === 'dark' ? 'dark' : 'light';
}

/**
 * ドキュメントルートへテーマを適用する。
 * /overlay（data-overlay-page="true"）表示中は透過ダークを崩さないため、.dark を維持する。
 */
export function applyThemeToDocument(theme: PilotTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (root.getAttribute('data-overlay-page') === 'true') {
    root.classList.add('dark');
    return;
  }
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

/**
 * 05_PILOT のライト／ソフトダークテーマを管理・同期する共通フック。
 */
export function usePilotTheme() {
  const [theme, setThemeState] = useState<PilotTheme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let initial: PilotTheme = 'light';
    try {
      initial = resolveInitialTheme(localStorage.getItem(PILOT_THEME_STORAGE_KEY));
    } catch {
      initial = 'light';
    }
    setThemeState(initial);
    applyThemeToDocument(initial);
    setMounted(true);

    const handleSync = (e: Event) => {
      const next = (e as CustomEvent<PilotTheme>).detail;
      if (next === 'light' || next === 'dark') {
        setThemeState(next);
        applyThemeToDocument(next);
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === PILOT_THEME_STORAGE_KEY) {
        const next = resolveInitialTheme(e.newValue);
        setThemeState(next);
        applyThemeToDocument(next);
      }
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setTheme = useCallback((next: PilotTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem(PILOT_THEME_STORAGE_KEY, next);
    } catch {}
    applyThemeToDocument(next);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<PilotTheme>(THEME_CHANGE_EVENT, { detail: next }));
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return { theme, setTheme, toggleTheme, mounted };
}
