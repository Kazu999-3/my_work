'use client';

import React from 'react';
import { Clock, Layers, BarChart2 } from 'lucide-react';
import type { ReviewBacklogSummaryData } from './backlogSummary';

interface ReviewBacklogSummaryProps {
  summary: ReviewBacklogSummaryData;
  activeSearchQuery: string;
  onSelectChampionFilter: (term: string) => void;
  groupByChampion: boolean;
  setGroupByChampion: (v: boolean) => void;
}

/**
 * Pilot 指示文39・42: 記事承認画面上部の滞留サマリー。
 * - 承認待ち総数・最古の承認待ち日数
 * - 絞り込み側と同一の3区分内訳（チャンプ確定／複数チャンプ／チャンプ未定、合計＝総数）
 * - チャンプ確定がある場合はチャンピオン別の件数内訳も併記
 */
export default function ReviewBacklogSummary({
  summary,
  activeSearchQuery,
  onSelectChampionFilter,
  groupByChampion,
  setGroupByChampion,
}: ReviewBacklogSummaryProps) {
  const topChamps = summary.determinedByChampion.slice(0, 12);
  const remainingChampCount = Math.max(0, summary.determinedByChampion.length - topChamps.length);

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 md:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5 font-black text-white">
            <BarChart2 className="w-4 h-4 text-amber-400" />
            <span>承認待ち滞留サマリー</span>
          </div>

          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-200 font-mono font-black">
            総数 {summary.totalPending}件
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

      {/* 3区分内訳（絞り込み側と同一集計・合計＝総数） */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="text-[10px] font-bold text-zinc-400">内訳:</span>
        <span className="px-2 py-0.5 rounded-lg border border-emerald-800/70 bg-emerald-950/30 text-emerald-200 font-bold">
          🎯 チャンプ確定 <span className="font-mono">{summary.breakdown.determined}件</span>
        </span>
        <span className="px-2 py-0.5 rounded-lg border border-purple-800/70 bg-purple-950/30 text-purple-200 font-bold">
          ✂️ 複数チャンプ <span className="font-mono">{summary.breakdown.multi}件</span>
        </span>
        <span className="px-2 py-0.5 rounded-lg border border-amber-800/70 bg-amber-950/30 text-amber-200 font-bold">
          ❓ チャンプ未定 <span className="font-mono">{summary.breakdown.unknown}件</span>
        </span>
      </div>

      {/* チャンプ確定がある場合のチャンピオン別内訳 */}
      {topChamps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[10px] font-bold text-zinc-400 mr-1">チャンプ確定の内訳:</span>
          {topChamps.map((c) => {
            const isSelected = Boolean(c.searchTerm) && activeSearchQuery.trim() === c.searchTerm;
            return (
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
            );
          })}
          {remainingChampCount > 0 && (
            <span className="text-[10px] text-zinc-500 font-mono">他 {remainingChampCount}体</span>
          )}
        </div>
      )}
    </section>
  );
}
