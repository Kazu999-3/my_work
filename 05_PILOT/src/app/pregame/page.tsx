import { Suspense } from 'react';
import type { Metadata } from 'next';
import PregameBriefClient from './_pregame/PregameBriefClient';

export const metadata: Metadata = {
  title: '試合前ブリーフ | KTM PILOT',
  description: 'JG専用設計の試合前30秒ブリーフ。ライブゲーム自動検出から対面要点・序盤プラン・ガンク判断を1画面集約。',
};

export default function PregamePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-6 text-xs text-zinc-400 font-bold">
          試合前ブリーフを読み込み中...
        </div>
      }
    >
      <PregameBriefClient />
    </Suspense>
  );
}
