'use client';

import React from 'react';
import { Clock, Layers, BarChart2, ArrowRight } from 'lucide-react';
import type { ReviewBacklogSummaryData } from './backlogSummary';

interface ReviewBacklogSummaryProps {
  summary: ReviewBacklogSummaryData;
  activeSearchQuery: string;
  onSelectChampionFilter: (term: string) => void;
  groupByChampion: boolean;
  setGroupByChampion: (v: boolean) => void;
  /** 現在の品質区分絞り込み（'' | 'determined' | 'multi' | 'unknown' など） */
  activeQuality: string;
  onSelectQuality: (quality: string) => void;
  /** 現在の並び順の表示名（例: 登録古い順） */
  sortLabel: string;
}

/**
 * 記事承認画面上部の滞留サマリー（UX画面別指摘8）。
 * - 承認待ち総数・最古の承認待ち日数を常時表示する
 * - 3区分内訳（チャンプ確定／複数チャンプ／チャンプ未定、合計＝総数）を
 *   おすすめの処理順（優先順位）として示し、押すとその区分に絞り込める
 * - チャンピオン別の内訳は折りたたんで密度を下げる
 */
const PRIORITY_STEPS = [
  {
    quality: 'determined',
    step: '優先1',
    label: '🎯 チャンプ確定',
    hint: '対象が1体に決まっていて、そのまま統合しやすい',
    activeClass: 'bg-emerald-500/25 border-emerald-400 text-emerald-100',
    idleClass: 'border-emerald-800/70 bg-emerald-950/30 text-emerald-200 hover:border-emerald-500/70',
  },
  {
    quality: 'multi',
    step: '優先2',
    label: '✂️ 複数チャンプ',
    hint: 'チャンプ別に分解してから統合する',
    activeClass: 'bg-purple-500/25 border-purple-400 text-purple-100',
    idleClass: 'border-purple-800/70 bg-purple-950/30 text-purple-200 hover:border-purple-500/70',
  },
  {
    quality: 'unknown',
    step: '優先3',
    label: '❓ チャンプ未定',
    hint: '統合先を決めてから判断する',
    activeClass: 'bg-amber-500/25 border-amber-400 text-amber-100',
    idleClass: 'border-amber-800/70 bg-amber-950/30 text-amber-200 hover:border-amber-500/70',
  },
] as const;

export default function ReviewBacklogSummary({
  summary,
  activeSearchQuery,
  onSelectChampionFilter,
  groupByChampion,
  setGroupByChampion,
  activeQuality,
  onSelectQuality,
  sortLabel,
}: ReviewBacklogSummaryProps) {
  const topChamps = summary.determinedByChampion.slice(0, 12);
  const remainingChampCount = Math.max(0, summary.determinedByChampion.length - topChamps.length);
  const counts: Record<string, number> = {
    determined: summary.breakdown.determined,
    multi: summary.breakdown.multi,
    unknown: summary.breakdown.unknown,
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 space-y-3" aria-label="承認待ちの内訳と優先順位">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-1.5 font-black text-white">
            <BarChart2 className="w-4 h-4 text-amber-400" />
            <span>承認待ち</span>
          </div>

          <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-200 font-black">
            全 <span className="font-mono">{summary.totalPending}</span>件
          </span>

          <span className="px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-700 text-zinc-200 font-bold flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-rose-400" />
            {summary.oldestDays !== null ? (
              <span>
                最も古いものは{summary.oldestDays}日前
                {summary.oldestDate ? `（${summary.oldestDate}）` : ''}
              </span>
            ) : (
              <span>承認待ちはありません</span>
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setGroupByChampion(!groupByChampion)}
          aria-pressed={groupByChampion}
          className={`px-3 py-2 rounded-xl border text-sm font-bold flex items-center gap-1.5 transition cursor-pointer ${
            groupByChampion
              ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-200'
              : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500'
          } min-h-[44px]`}
          title="同一チャンピオンの記事をまとめて連続処理しやすく表示（各グループ内も古い順）"
        >
          <Layers className="w-4 h-4" />
          <span>{groupByChampion ? '同一チャンプまとめ表示中' : '同一チャンプでまとめる'}</span>
        </button>
      </div>

      {/* 内訳＝おすすめの処理順。押すとその区分だけに絞り込む（もう一度押すと解除） */}
      <div>
        <p className="text-sm text-zinc-300 leading-relaxed">
          おすすめの進め方は<span className="font-bold text-white">優先1 → 優先2 → 優先3</span>の順です。
          各区分の中は現在「{sortLabel}」で並んでいます。区分を押すとその分だけに絞り込めます。
        </p>
        <div className="mt-2 flex flex-wrap items-stretch gap-2">
          {PRIORITY_STEPS.map((s, i) => {
            const isActive = activeQuality === s.quality;
            const count = counts[s.quality] ?? 0;
            return (
              <React.Fragment key={s.quality}>
                {i > 0 && <ArrowRight className="w-4 h-4 text-zinc-600 self-center shrink-0" aria-hidden />}
                <button
                  type="button"
                  onClick={() => onSelectQuality(isActive ? '' : s.quality)}
                  aria-pressed={isActive}
                  disabled={count === 0}
                  className={`flex-1 min-w-44 text-left px-3 py-2 rounded-xl border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive ? s.activeClass : s.idleClass
                  } min-h-[44px]`}
                  title={isActive ? '絞り込みを解除して全区分に戻す' : `${s.label}の${count}件だけに絞り込む`}
                >
                  <span className="block text-xs font-black tracking-wide opacity-80">{s.step}{isActive ? '・絞り込み中' : ''}</span>
                  <span className="block text-sm font-black">
                    {s.label} <span className="font-mono">{count}件</span>
                  </span>
                  <span className="block text-xs opacity-80 mt-0.5">{s.hint}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* チャンプ確定のチャンピオン別内訳（密度を下げるため折りたたみ） */}
      {topChamps.length > 0 && (
        <details className="rounded-xl border border-zinc-800 bg-zinc-950/50 px-3 py-1">
          <summary className="cursor-pointer text-sm font-bold text-zinc-300 hover:text-amber-300 select-none flex items-center min-h-[44px]">
            チャンプ確定の内訳（チャンピオン別・多い順）
          </summary>
          <div className="pb-3 flex flex-wrap items-center gap-1.5 text-sm">
            {topChamps.map((c) => {
              const isSelected = Boolean(c.searchTerm) && activeSearchQuery.trim() === c.searchTerm;
              return (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => onSelectChampionFilter(isSelected ? '' : c.searchTerm)}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-1 rounded-lg border font-bold transition cursor-pointer min-h-[44px] ${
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
              <span className="text-xs text-zinc-500">他 {remainingChampCount}体</span>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
