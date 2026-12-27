"use client";

import type { CasinoTab } from './types';

// 勝敗予想・スロット・ブッシュスカウト・バカラ・ショップのタブ
// 2026-10-07: app/casino/page.tsx（1,635行）から分割。表示内容・動作は分割前と同じ。
export default function CasinoTabNav({
  activeTab,
  setActiveTab,
  showCardsTab = false,
}: {
  activeTab: CasinoTab;
  setActiveTab: (t: CasinoTab) => void;
  showCardsTab?: boolean;
}) {
  const isGamesActive = ['games', 'slot', 'plinko', 'mines', 'baccarat'].includes(activeTab);

  const MAIN_TABS: Array<{ id: CasinoTab; label: string }> = [
    { id: 'bet', label: '🎯 勝敗予想' },
    { id: 'games', label: '🎮 ミニゲーム (4種)' },
    { id: 'shop', label: '🛒 ショップ' },
    ...(showCardsTab ? [{ id: 'cards' as CasinoTab, label: '🃏 トレカ (管理限定)' }] : []),
    { id: 'profit', label: '📊 収支ランキング' },
  ];

  return (
    <div className="rounded-2xl bg-surface/80 dark:bg-stone-900/90 text-foreground-subtle max-w-2xl mx-auto shadow-md border border-border/80 overflow-x-auto scrollbar-none backdrop-blur-md">
      <div className="flex w-max min-w-full items-center justify-center gap-1.5 p-1.5">
        {MAIN_TABS.map((tab) => {
          const isActive = tab.id === 'games' ? isGamesActive : activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as CasinoTab)}
              className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap text-center ${
                isActive
                  ? 'bg-gradient-to-r from-primary-600 to-primary-700 text-white shadow-md scale-102 font-extrabold'
                  : 'text-muted-strong hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 font-bold'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
