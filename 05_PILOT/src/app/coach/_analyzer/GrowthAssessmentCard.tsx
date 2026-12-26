'use client';

import React from 'react';
import { TrendingUp, TrendingDown, Minus, HelpCircle, Target } from 'lucide-react';
import type { GrowthAssessmentReport, GrowthStatus } from '@/lib/growthEffectSize';
import type { AggregatedObjectiveConversion } from '@/lib/objectiveConversion';

const STATUS_STYLE: Record<GrowthStatus, { badge: string; icon: React.ComponentType<{ className?: string }> }> = {
  growing: {
    badge: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/70',
    icon: TrendingUp,
  },
  stagnant: {
    badge: 'bg-zinc-900 text-zinc-300 border-zinc-700',
    icon: Minus,
  },
  declining: {
    badge: 'bg-rose-950/60 text-rose-300 border-rose-700/70',
    icon: TrendingDown,
  },
  insufficient: {
    badge: 'bg-zinc-900/60 text-zinc-400 border-zinc-800',
    icon: HelpCircle,
  },
};

export default function GrowthAssessmentCard({
  growth,
  objectiveConversion,
}: {
  growth?: GrowthAssessmentReport | null;
  objectiveConversion?: AggregatedObjectiveConversion | null;
}) {
  if (!growth && !objectiveConversion) return null;

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-4 shadow-sm">
      {growth && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2.5">
            <div>
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-400" />
                <span>成長判定（直近{growth.windowSize}試合 vs その前{growth.windowSize}試合）</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                平均差をばらつき（合算標準偏差）で割った効果量で比較しています。±{growth.threshold}超を成長・悪化の目安とし、片側{growth.minSideGames}試合未満はデータ不足とします。
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold shrink-0">
              <span className="px-2 py-0.5 rounded-full bg-emerald-950/50 border border-emerald-800/60 text-emerald-300">
                成長 {growth.summary.growingCount}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-300">
                停滞 {growth.summary.stagnantCount}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-rose-950/50 border border-rose-800/60 text-rose-300">
                悪化 {growth.summary.decliningCount}
              </span>
              {growth.summary.insufficientCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-500">
                  不足 {growth.summary.insufficientCount}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {growth.metrics.map((m) => {
              const st = STATUS_STYLE[m.status];
              const Icon = st.icon;
              return (
                <div
                  key={m.key}
                  className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800/90 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-zinc-200">{m.label}</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black ${st.badge}`}>
                      <Icon className="w-3 h-3" />
                      <span>{m.statusLabel}</span>
                    </span>
                  </div>

                  {/* SPEC 67-6.2: %指標は表示時に整数%へ丸める（数値・判定は無変更） */}
                  <div className="text-[11px] font-mono text-zinc-300">
                    直近: <strong className="text-white">{m.recentMean !== null ? `${m.unit === '%' ? Math.round(m.recentMean) : m.recentMean}${m.unit}` : '—'}</strong>
                    <span className="text-zinc-500 ml-1">({m.recentCount}戦)</span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400">
                    前期: <span>{m.previousMean !== null ? `${m.unit === '%' ? Math.round(m.previousMean) : m.previousMean}${m.unit}` : '—'}</span>
                    <span className="text-zinc-500 ml-1">({m.previousCount}戦)</span>
                  </div>

                  <div className="text-[10px] text-zinc-500 pt-1 border-t border-zinc-800/70 flex items-center justify-between">
                    <span>{m.lowerIsBetter ? '低いほど改善' : '高いほど改善'}</span>
                    <span className="font-mono">
                      効果量: {m.effectSize !== null ? `${m.effectSize >= 0 ? '+' : ''}${m.effectSize.toFixed(2)}` : '—'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SPEC 55: キル後オブジェクト接続率（定義注記つき） */}
      {objectiveConversion && (
        <div className="rounded-xl border border-amber-500/30 bg-zinc-950/70 p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-amber-300">
              <Target className="w-4 h-4" />
              <span>キル後オブジェクト接続率（直近{objectiveConversion.sampleMatches}試合の実測）</span>
            </div>
            <div className="text-sm font-black font-mono text-white">
              {objectiveConversion.conversionRate !== null
                ? `${objectiveConversion.conversionRate}%`
                : 'データなし'}
              <span className="text-[11px] font-normal text-zinc-400 ml-1.5">
                ({objectiveConversion.convertedCount} / {objectiveConversion.totalKillInvolvements} キル関与)
              </span>
            </div>
          </div>
          <p className="text-[10px] text-zinc-400 leading-relaxed">
            ※ {objectiveConversion.definition}
          </p>
        </div>
      )}
    </section>
  );
}
