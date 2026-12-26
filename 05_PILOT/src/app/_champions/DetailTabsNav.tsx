"use client";

import { ShieldAlert, Swords, BookOpen } from "lucide-react";
import type { ChampionDetail, DetailTab } from "./types";

// 🧭 4大タブナビゲーション
// 2026-10-07: app/page.tsx（2,840行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function DetailTabsNav({ activeTab, setActiveTab, selectedDetail }: {
  activeTab: DetailTab;
  setActiveTab: (tab: DetailTab) => void;
  selectedDetail: ChampionDetail;
}) {
  return (
            // SPEC 71-45: タブナビを上部固定。グローバルヘッダー（sticky top-0 z-50・高さ約49px）の直下に
            // top-14（56px）で貼り付け、z-40 でヘッダーより下・本文より上に置く。
            // 背景は半透明＋ぼかしで、スクロール中の本文が角の隙間から透けて読めなくならないようにする。
            <div className="sticky top-14 z-40 rounded-xl bg-zinc-950/90 backdrop-blur-md shadow-lg shadow-black/30">
              <div id="champ-tabs-nav" className="flex flex-nowrap overflow-x-auto items-center gap-1.5 p-1 pr-8 bg-zinc-900 rounded-xl border border-zinc-800 scroll-mt-28">
                <button
                  onClick={() => setActiveTab("build")}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === "build"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  <Swords size={14} /> ビルド
                </button>
                <button
                  onClick={() => setActiveTab("matchup")}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === "matchup"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  <ShieldAlert size={14} /> 対面相性
                  {(() => {
                    const memoCount = selectedDetail.matchups?.length || 0;
                    const articleCount = selectedDetail.libraryKnowledge?.filter(k => /vs|対面/i.test(k.title))?.length || 0;
                    const total = memoCount + articleCount;
                    return total > 0 ? (
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${activeTab === "matchup" ? "bg-zinc-950 text-amber-400" : "bg-zinc-800 text-amber-300"}`}>
                        {total}
                      </span>
                    ) : null;
                  })()}
                </button>
                <button
                  onClick={() => setActiveTab("bible")}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === "bible"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  <BookOpen size={14} /> 実戦メモ
                  {selectedDetail.videoBibles && selectedDetail.videoBibles.length > 0 ? (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold">
                      {selectedDetail.videoBibles.length}
                    </span>
                  ) : selectedDetail.bible ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  ) : null}
                </button>
                <button
                  onClick={() => setActiveTab("library")}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === "library"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  }`}
                >
                  <BookOpen size={14} /> 攻略メモ
                  {selectedDetail.libraryKnowledge && selectedDetail.libraryKnowledge.length > 0 ? (
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                      activeTab === "library" ? "bg-zinc-950 text-amber-400" : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                    }`}>
                      {selectedDetail.libraryKnowledge.length}
                    </span>
                  ) : null}
                </button>
              </div>
              <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 rounded-r-xl bg-gradient-to-l from-zinc-950/90 to-transparent sm:hidden" />
            </div>
  );
}
