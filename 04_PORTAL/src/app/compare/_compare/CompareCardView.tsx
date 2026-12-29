"use client";

import React from 'react';
import {
  COMPARE_TOPICS,
  COMPARE_TOPIC_LABELS,
  type CompareCardSpec,
  type CompareTopicKey,
} from '../../../lib/compareGame';

const ARCHETYPE_THEME: Record<
  string,
  { accent: string; badge: string; bar: string; glyph: 'scale' | 'eye' | 'prism' | 'fort' | 'flame' | 'star' }
> = {
  バランス: {
    accent: 'from-slate-600/30 to-slate-900/80 border-slate-500/40',
    badge: 'bg-slate-800 text-slate-200 border-slate-500/50',
    bar: 'bg-slate-400',
    glyph: 'scale',
  },
  '視界・連携': {
    accent: 'from-sky-600/30 to-slate-900/85 border-sky-400/45',
    badge: 'bg-sky-950 text-sky-200 border-sky-400/50',
    bar: 'bg-sky-400',
    glyph: 'eye',
  },
  オブジェ系: {
    accent: 'from-violet-600/30 to-slate-900/85 border-violet-400/45',
    badge: 'bg-violet-950 text-violet-200 border-violet-400/50',
    bar: 'bg-violet-400',
    glyph: 'prism',
  },
  'タワー・農業': {
    accent: 'from-emerald-600/30 to-slate-900/85 border-emerald-400/45',
    badge: 'bg-emerald-950 text-emerald-200 border-emerald-400/50',
    bar: 'bg-emerald-400',
    glyph: 'fort',
  },
  '火力・農業': {
    accent: 'from-rose-600/30 to-slate-900/85 border-rose-400/45',
    badge: 'bg-rose-950 text-rose-200 border-rose-400/50',
    bar: 'bg-rose-400',
    glyph: 'flame',
  },
  '複合・異色': {
    accent: 'from-amber-600/30 to-slate-900/85 border-amber-400/45',
    badge: 'bg-amber-950 text-amber-200 border-amber-400/50',
    bar: 'bg-amber-400',
    glyph: 'star',
  },
};

/** 権利・Egressゼロの軽量抽象SVGエンブレム */
function AbstractGlyph({ type }: { type: 'scale' | 'eye' | 'prism' | 'fort' | 'flame' | 'star' }) {
  return (
    <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0 opacity-90" fill="none" aria-hidden="true">
      {type === 'scale' && (
        <>
          <circle cx="16" cy="16" r="11" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3 2" />
          <path d="M8 16h16M16 7v18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="16" cy="16" r="3" fill="currentColor" />
        </>
      )}
      {type === 'eye' && (
        <>
          <path d="M4 16c3-6 7.5-9 12-9s9 3 12 9c-3 6-7.5 9-12 9s-9-3-12-9Z" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="16" cy="16" r="4" fill="currentColor" />
        </>
      )}
      {type === 'prism' && (
        <>
          <polygon points="16,4 28,16 16,28 4,16" stroke="currentColor" strokeWidth="1.8" />
          <polygon points="16,9 23,16 16,23 9,16" fill="currentColor" opacity="0.55" />
        </>
      )}
      {type === 'fort' && (
        <>
          <path d="M7 26V10l9-5 9 5v16H7Z" stroke="currentColor" strokeWidth="1.8" />
          <path d="M13 26v-8h6v8" stroke="currentColor" strokeWidth="1.8" />
        </>
      )}
      {type === 'flame' && (
        <>
          <path d="M16 4c4 5 8 8 8 14a8 8 0 1 1-16 0c0-4 2-7 5-10 0 3 1.5 4 3 4 0-3 0-6 0-8Z" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="16" cy="19" r="2.8" fill="currentColor" />
        </>
      )}
      {type === 'star' && (
        <>
          <polygon points="16,3 19.5,12.5 29,16 19.5,19.5 16,29 12.5,19.5 3,16 12.5,12.5" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="16" cy="16" r="2.5" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/** ディーラーの伏せ札（裏向きカード） */
export function DealerBackCard({ roundLabel }: { roundLabel: string }) {
  return (
    <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-b from-[#131d33] via-[#0d1629] to-[#080e1c] p-3 text-center flex flex-col items-center justify-center min-h-[118px] shadow-inner">
      <div className="text-[10px] font-black tracking-widest text-amber-300/80 uppercase">{roundLabel}</div>
      <div className="mt-1.5 w-10 h-10 rounded-full border border-amber-400/40 bg-amber-500/10 flex items-center justify-center text-lg font-black text-amber-300">
        ?
      </div>
      <div className="mt-1.5 text-[11px] font-bold text-slate-300">ディーラー伏せ札</div>
    </div>
  );
}

/** プレイヤー・ディーラー共通の6ステータス表示カード */
export function CompareCardView({
  card,
  highlightTopic = null,
  used = false,
  selected = false,
  disabled = false,
  actionLabel,
  onClick,
  compact = false,
}: {
  card: CompareCardSpec;
  highlightTopic?: CompareTopicKey | null;
  used?: boolean;
  selected?: boolean;
  disabled?: boolean;
  actionLabel?: string;
  onClick?: () => void;
  compact?: boolean;
}) {
  const theme = ARCHETYPE_THEME[card.archetype] || ARCHETYPE_THEME['バランス'];
  const isClickable = Boolean(onClick) && !disabled && !used;
  const highlightVal = highlightTopic ? card.stats[highlightTopic] : null;

  const Wrapper = isClickable ? 'button' : 'div';

  return (
    <Wrapper
      {...(isClickable ? { type: 'button' as const, onClick } : {})}
      className={`relative w-full text-left rounded-2xl border bg-gradient-to-b text-slate-100 transition-all ${
        theme.accent
      } ${compact ? 'p-3' : 'p-3.5'} ${
        used
          ? 'opacity-40 grayscale cursor-not-allowed'
          : selected
            ? 'ring-2 ring-amber-400 border-amber-300 shadow-lg shadow-amber-500/20'
            : isClickable
              ? 'cursor-pointer hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md'
              : ''
      }`}
    >
      {/* 使用済みスタンプ */}
      {used && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <span className="px-3 py-1 rounded-lg bg-slate-950/90 border border-slate-500 text-xs font-black tracking-widest text-slate-300 -rotate-6">
            使用済み
          </span>
        </div>
      )}

      {/* カードヘッダー */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="text-amber-300">
            <AbstractGlyph type={theme.glyph} />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-black text-white leading-tight truncate">{card.name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded border ${theme.badge}`}>
                {card.archetype}
              </span>
              <span className="text-[10px] font-bold text-slate-300">偏り {card.skewScore}</span>
            </div>
          </div>
        </div>

        {/* 今のお題の数値バッジ */}
        {highlightTopic && highlightVal !== null && (
          <div className="shrink-0 rounded-xl bg-amber-400/20 border border-amber-300/80 px-2.5 py-1 text-center">
            <div className="text-[9px] font-black text-amber-200 leading-none">
              {COMPARE_TOPIC_LABELS[highlightTopic]}
            </div>
            <div className="text-lg font-black text-amber-300 leading-tight">{highlightVal}</div>
          </div>
        )}
      </div>

      {/* 全6ステータス（お題だけ光らせる） */}
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        {COMPARE_TOPICS.map(({ key, label }) => {
          const val = card.stats[key];
          const isTarget = highlightTopic === key;
          const pct = Math.max(8, Math.min(100, Math.round(((val - 40) / 55) * 100)));
          return (
            <div
              key={key}
              className={`rounded-lg px-2 py-1 border ${
                isTarget
                  ? 'bg-amber-400/20 border-amber-300/80'
                  : 'bg-slate-950/55 border-slate-700/60'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] leading-none">
                <span className={isTarget ? 'font-black text-amber-200' : 'font-bold text-slate-300'}>
                  {label}
                </span>
                <span className={isTarget ? 'font-black text-amber-300' : 'font-black text-white'}>
                  {val}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${isTarget ? 'bg-amber-400' : theme.bar}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* アクションCTA */}
      {actionLabel && !used && (
        <div className="mt-3 rounded-xl bg-amber-400 text-slate-950 text-center py-2 text-xs font-black tracking-wide">
          {actionLabel}
        </div>
      )}
    </Wrapper>
  );
}
