'use client';

import React from 'react';
import { Clock, Layers, BarChart2 } from 'lucide-react';
import type { ReviewBacklogSummaryData } from './backlogSummary';

interface ReviewBacklogSummaryProps {
  summary: ReviewBacklogSummaryData;
  totalAll: number;
  activeSearchQuery: string;
  onSelectChampionFilter: (term: string) => void;
  groupByChampion: boolean;
  setGroupByChampion: (v: boolean) => void;
}

/**
 * Pilot 指示文39: 記事承認画面上部の滞留サマリー（総数・最古日数・チャンピオン別内訳）と
 * 同一チャンピオン連続処理用のグルーピング切替バー。
 */
export default function ReviewBacklogSummary({
  summary,
  totalAll,
  activeSearchQuery,
  onSelectChampionFilter,
  groupByChampion,
  setGroupByChampion,
}: ReviewBacklogSummaryProps) {
  const displayTotal = totalAll || summary.totalPending;
  const topChamps = summary.byChampion.slice(0, 12);
  const remainingChampCount = Math.max(0, summary.byChampion.length - topChamps.length);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 md:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5 font-black text-white">
            <BarChart2 className="w-4 h-4 text-amber-400" />
            <span>承認待ち滞留サマリー</span>
          </div>

          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-200 font-mono font-black">
            総数 {displayTotal}件
          </span>

          <span className="px-2.5 py-0.5 rounded-full bg-zinc-950 border border-zinc-700 text-zinc-200 font-mono font-bold flex items-center gap-1">
            <Clock className="w-3 h-3 text-rose-400" />
            {summary.oldestDays !== null ? (
              <span>
                最古 {summary.oldestDays}日前
                {summary.oldestDate ? ` (${summary.oldestDate})` : ''}
              </span>
            ) : (
              <span>最古: なし</span>
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setGroupByChampion(!groupByChampion)}
          className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
            groupByChampion
              ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-200'
              : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500'
          }`}
          title="同一チャンピオンの記事をまとめて連続処理しやすく表示（各グループ内も古い順）"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{groupByChampion ? '同一チャンプまとめ表示 ON' : '同一チャンプでまとめる'}</span>
        </button>
      </div>

      {/* チャンピオン別件数内訳 */}
      {topChamps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[10px] font-bold text-zinc-400 mr-1">チャンピオン別内訳:</span>
          {topChamps.map((c) => {
            const isSelected = Boolean(c.searchTerm) && activeSearchQuery.trim() === c.searchTerm;
            const clickable = Boolean(c.searchTerm);
            return clickable ? (
              <button
                key={c.label}
                type="button"
                onClick={() => onSelectChampionFilter(isSelected ? '' : c.searchTerm)}
                className={`px-2 py-0.5 rounded-lg border font-bold transition cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                    : 'bg-zinc-950/80 border-zinc-800 text-zinc-300 hover:border-amber-500/60 hover:text-white'
                }`}
                title={`${c.label} で絞り込んで連続処理`}
              >
                {c.label} <span className="font-mono text-amber-300">({c.count})</span>
              </button>
            ) : (
              <span
                key={c.label}
                className="px-2 py-0.5 rounded-lg border border-zinc-800 bg-zinc-950/60 text-zinc-400 font-bold"
              >
                {c.label} <span className="font-mono">({c.count})</span>
              </span>
            );
          })}
          {remainingChampCount > 0 && (
            <span className="text-[10px] text-zinc-500 font-mono">他 {remainingChampCount}区分</span>
          )}
        </div>
      )}
    </section>
  );
}
