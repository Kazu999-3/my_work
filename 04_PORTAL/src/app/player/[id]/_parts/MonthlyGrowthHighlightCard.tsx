"use client";

import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import {
  computeMonthlyGrowthHighlights,
  type GrowthMatchRecord,
  type GrowthHighlightItem,
} from '../../../../lib/monthlyGrowth';

const TONE_STYLES: Record<GrowthHighlightItem['tone'], string> = {
  emerald: 'bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-200',
  sky: 'bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-200',
  amber: 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200',
  violet: 'bg-violet-500/10 border-violet-500/35 text-violet-800 dark:text-violet-200',
};

export default function MonthlyGrowthHighlightCard({
  history,
}: {
  history: GrowthMatchRecord[];
}) {
  const report = useMemo(() => computeMonthlyGrowthHighlights(history), [history]);

  if (report.recentGames === 0 || report.highlights.length === 0) {
    return null;
  }

  return (
    <section className="rounded-3xl bg-surface border border-border p-5 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary-600" />
          <h3 className="text-sm font-black text-foreground">
            今月の成長ハイライト（MMR以外の伸びしろ）
          </h3>
        </div>
        <span className="text-[11px] font-bold text-muted">
          直近30日（{report.recentGames}戦）{report.prevGames > 0 ? ` vs 先月（${report.prevGames}戦）` : ''}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {report.highlights.map((item) => (
          <div
            key={item.id}
            className={`rounded-2xl border p-3.5 space-y-1 ${TONE_STYLES[item.tone]}`}
          >
            <span className="inline-block text-[10px] font-black px-2 py-0.5 rounded-full bg-black/10 dark:bg-white/10">
              {item.badge}
            </span>
            <div className="text-sm font-black leading-snug">{item.title}</div>
            <p className="text-[11px] font-bold opacity-85 leading-relaxed">{item.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
