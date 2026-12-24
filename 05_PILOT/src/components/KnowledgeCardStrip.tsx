'use client';

import React from 'react';
import { BookOpen, ThumbsUp, Check, X } from 'lucide-react';
import type {
  KnowledgeCard,
  KnowledgeCardEvidence,
  KnowledgeFeedbackType,
} from '@/lib/knowledgeCard';

const CATEGORY_LABEL: Record<KnowledgeCard['category'], string> = {
  build: 'ビルド',
  matchup: '対面',
  decision_reason: '判断基準',
};

interface KnowledgeCardStripProps {
  title: string;
  cards: KnowledgeCard[];
  onFeedback?: (cardId: string, feedbackType: KnowledgeFeedbackType) => void;
  /** SPEC 60: 辞典集約時の根拠一覧（代表カードID → 全メンバーの videoId + MM:SS）。2件以上で表示 */
  evidenceByCardId?: Record<string, KnowledgeCardEvidence[]>;
}

/**
 * Knowledge Card 共通表示コンポーネント。
 * データがない場合（cards.length === 0）は何も表示しない（出さない勇気）。
 */
export default function KnowledgeCardStrip({
  title,
  cards,
  onFeedback,
  evidenceByCardId,
}: KnowledgeCardStripProps) {
  if (!cards || cards.length === 0) return null;

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-3.5 space-y-2.5">
      <div className="flex items-center gap-2 text-xs font-black text-amber-300">
        <BookOpen className="w-3.5 h-3.5 shrink-0" />
        <span>{title}</span>
      </div>

      <div className="space-y-2">
        {cards.map((card) => (
          <div
            key={card.id}
            className="rounded-xl border border-stone-800 bg-stone-900/80 p-3 space-y-1.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                  {CATEGORY_LABEL[card.category] || card.category}
                </span>
                <span className="text-[10px] font-mono text-stone-400">
                  {card.source.timestampLabel}
                </span>
              </div>
              {onFeedback && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onFeedback(card.id, 'helpful')}
                    className="px-1.5 py-0.5 rounded bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/50 text-emerald-300 text-[10px] flex items-center gap-1 cursor-pointer"
                  >
                    <ThumbsUp className="w-2.5 h-2.5" /> 刺さった
                  </button>
                  <button
                    type="button"
                    onClick={() => onFeedback(card.id, 'known')}
                    className="px-1.5 py-0.5 rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-300 text-[10px] flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-2.5 h-2.5" /> 既知
                  </button>
                  <button
                    type="button"
                    onClick={() => onFeedback(card.id, 'miss')}
                    className="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-700/50 text-rose-300 text-[10px] flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" /> ズレた
                  </button>
                </div>
              )}
            </div>

            <p className="font-bold text-stone-100">{card.ruleSummary}</p>
            <p className="text-stone-400 text-[11px]">条件: {card.condition}</p>
            {card.exception && (
              <p className="text-stone-500 text-[11px]">例外: {card.exception}</p>
            )}
            <p className="text-amber-300/90 text-[11px] font-medium">
              ▶ {card.actionTrigger}
            </p>
            {evidenceByCardId?.[card.id] && evidenceByCardId[card.id].length >= 2 && (
              <p className="text-stone-500 text-[10px] font-mono leading-relaxed">
                根拠 {evidenceByCardId[card.id].length}件:{' '}
                {evidenceByCardId[card.id]
                  .map((e) => (e.videoId ? `${e.videoId} ${e.timestampLabel}` : e.timestampLabel))
                  .join('、')}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
