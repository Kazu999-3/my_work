'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Zap, Bot, Crown, Star, BookOpen, X, ArrowRight } from 'lucide-react';
import championsSummary from '@/data/champions_summary.json';
import { CHAMP_ALIASES } from '@/lib/champAliases';
import { matchChampionToken, saveActiveMatchup } from '@/lib/activeMatchup';

interface ChampItem {
  id: string;
  name: string;
  jpName: string;
}

const CHAMP_LIST = championsSummary as ChampItem[];

export default function QuickJumpPalette({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) onClose();
      } else if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsed = useMemo(() => {
    const tokens = query
      .trim()
      .split(/[\s　/]+|(?:\s+vs\s+)/i)
      .map((t) => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      return { mode: 'empty' as const, singles: [] as ChampItem[], pair: null };
    }
    if (tokens.length >= 2) {
      const m1 = matchChampionToken(tokens[0], CHAMP_LIST, CHAMP_ALIASES)[0] || null;
      const m2 = matchChampionToken(tokens[1], CHAMP_LIST, CHAMP_ALIASES)[0] || null;
      if (m1 && m2) {
        return { mode: 'pair' as const, singles: [m1, m2], pair: { my: m1, enemy: m2 } };
      }
    }
    const singles = matchChampionToken(tokens[0], CHAMP_LIST, CHAMP_ALIASES).slice(0, 8);
    return { mode: 'single' as const, singles, pair: null };
  }, [query]);

  if (!isOpen) return null;

  const go = (href: string, matchup?: { my: string; enemy?: string }) => {
    if (matchup) {
      saveActiveMatchup({ my: matchup.my, enemy: matchup.enemy || '' });
    }
    onClose();
    router.push(href);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-start justify-center pt-16 sm:pt-24 px-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-800 bg-zinc-950/60">
          <Search className="w-4 h-4 text-amber-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="チャンプ名・略称で0msジャンプ (例: j4 / j4 lee / ザイラ ヴィエゴ)"
            className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 max-h-[65vh] overflow-y-auto space-y-3">
          {parsed.mode === 'empty' && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-zinc-400 px-1">クイック遷移</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: '試合前の要点（30秒）', href: '/pregame', icon: Zap, cls: 'text-amber-300' },
                  { label: 'AIコーチ・振り返り', href: '/coach', icon: Bot, cls: 'text-emerald-300' },
                  { label: 'マイプール苦手対策', href: '/mypool', icon: Star, cls: 'text-rose-300' },
                  { label: '攻略メモの保管庫', href: '/library', icon: BookOpen, cls: 'text-sky-300' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => go(item.href)}
                      className="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-200 transition cursor-pointer text-left"
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${item.cls}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500 px-1">
                💡 チャンピオン名・日本語名・略称で検索できます。スペース区切りで2体入力（例: <code className="text-amber-300">j4 lee</code>）すると、直接対面の試合前の要点へ飛べます。
              </p>
            </div>
          )}

          {parsed.mode === 'pair' && parsed.pair && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-amber-300 px-1">
                ⚔️ 対面ショートカット: {parsed.pair.my.jpName} vs {parsed.pair.enemy.jpName}
              </div>
              <p className="text-[10px] leading-relaxed text-zinc-500 px-1">
                2体入力時は、それぞれの入力で最も一致した候補（下の1体検索と同じ並び順の先頭）を使って対面を作ります。
              </p>
              <button
                type="button"
                onClick={() =>
                  go(
                    `/pregame?my=${encodeURIComponent(parsed.pair!.my.id)}&enemy=${encodeURIComponent(parsed.pair!.enemy.id)}`,
                    { my: parsed.pair!.my.id, enemy: parsed.pair!.enemy.id },
                  )
                }
                className="w-full flex items-center justify-between p-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-black text-amber-200 cursor-pointer transition"
              >
                <span className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span>試合前の要点（30秒）を開く（{parsed.pair.my.jpName} vs {parsed.pair.enemy.jpName}）</span>
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  go(
                    `/coach?my=${encodeURIComponent(parsed.pair!.my.id)}&enemy=${encodeURIComponent(parsed.pair!.enemy.id)}`,
                    { my: parsed.pair!.my.id, enemy: parsed.pair!.enemy.id },
                  )
                }
                className="w-full flex items-center justify-between p-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer transition"
              >
                <span className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-emerald-400" />
                  <span>AIコーチ 3フェーズ設計図を開く</span>
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {parsed.mode === 'single' && (
            <div className="space-y-1.5">
              {/* SPEC 73-8: matchChampionToken の実態どおりの並び順（完全一致100＞前方一致80＞略称の前方一致70＞部分一致40、同点は日本語名順、最大8件） */}
              <p className="text-[10px] leading-relaxed text-zinc-500 px-1">
                候補の並び順：完全一致 → 前方一致 → 略称の前方一致 → 部分一致（同じ順位では日本語名の順、最大8件まで表示）
              </p>
              {parsed.singles.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500">一致するチャンピオンが見つかりません</div>
              ) : (
                parsed.singles.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="text-xs font-black text-white truncate">{c.jpName}</span>
                      <span className="text-[10px] font-mono text-zinc-500">{c.id}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => go(`/?c=${encodeURIComponent(c.id)}`, { my: c.id })}
                        className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-zinc-200 cursor-pointer"
                      >
                        辞典
                      </button>
                      <button
                        type="button"
                        onClick={() => go(`/pregame?my=${encodeURIComponent(c.id)}`, { my: c.id })}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-bold text-amber-300 cursor-pointer"
                      >
                        試合前の要点
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
