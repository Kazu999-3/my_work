'use client';

import { useEffect } from 'react';

// 画面の描画エラーの受け皿（2027-01-02 05_PILOT 完結 /api/logs/error へ移行）。
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    const errorLogUrl = process.env.NEXT_PUBLIC_ERROR_LOG_URL || '/api/logs/error';
    const isExternal = /^https?:\/\//i.test(errorLogUrl);
    fetch(errorLogUrl, {
      method: 'POST',
      ...(isExternal
        ? { mode: 'no-cors' as const, headers: { 'Content-Type': 'text/plain' } }
        : { credentials: 'include' as const, headers: { 'Content-Type': 'application/json' } }),
      body: JSON.stringify({
        app: '05',
        source: 'CLIENT',
        message: error?.message || 'Client UI Error',
        stack: error?.stack,
        path: window.location.pathname,
        userAgent: navigator.userAgent,
      }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full p-6 rounded-2xl bg-zinc-900/80 border border-zinc-800 text-center space-y-3">
        <h2 className="text-base font-black text-white">画面の読み込みで問題が発生しました</h2>
        <p className="text-xs text-zinc-400">エラー内容は管理者へ自動で通知されました。</p>
        {error?.message && (
          <p className="text-xs font-mono text-rose-400 break-all line-clamp-3 text-left p-3 rounded-xl bg-zinc-950 border border-zinc-800">
            {error.message}
          </p>
        )}
        <button
          onClick={() => reset()}
          className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs"
        >
          もう一度読み込む
        </button>
      </div>
    </div>
  );
}
