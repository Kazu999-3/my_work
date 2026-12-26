import { Suspense } from 'react';
import type { Metadata } from 'next';
import PregameBriefClient from './_pregame/PregameBriefClient';

export const metadata: Metadata = {
  title: '試合前の要点 | KTM PILOT',
  description: 'ジャングル向け、試合前30秒で見る要点。進行中の試合を自動で見つけ、相手との要点・序盤の動き・ガンク判断を1画面にまとめます。',
};

export default function PregamePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-6 text-xs text-zinc-400 font-bold">
          試合前の要点を読み込み中...
        </div>
      }
    >
      <PregameBriefClient />
    </Suspense>
  );
}
