'use client';

import React, { useState } from 'react';
import { Lightbulb, RefreshCw } from 'lucide-react';
import { getDailyInsight, getInsightByIndex, INSIGHT_POOL } from '@/lib/insightPool';

export default function InsightTipBanner() {
  const [idx, setIdx] = useState<number>(() => getDailyInsight().index);
  const { item } = getInsightByIndex(idx);

  return (
    <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
      <div className="flex items-start gap-2 min-w-0">
        <Lightbulb className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
              今日の気づき・{item.category}
            </span>
            <span className="font-black text-zinc-100">{item.title}</span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">{item.detail}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setIdx((prev) => (prev + 1) % INSIGHT_POOL.length)}
        className="shrink-0 self-start sm:self-center inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-zinc-300 transition cursor-pointer"
        title="気づきプールから別のワンポイントを表示"
      >
        <RefreshCw className="w-3 h-3" />
        <span>別の気づき</span>
      </button>
    </div>
  );
}
