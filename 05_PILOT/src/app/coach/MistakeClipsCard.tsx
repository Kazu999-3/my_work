'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  ExternalLink,
  Film,
  PlayCircle,
  RefreshCw,
  Skull,
  ThumbsDown,
  ThumbsUp,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { KnowledgeFeedbackType } from '@/lib/knowledgeCard';
import {
  SITUATION_TAG_LABELS,
  type MatchedExplanationClip,
  type MistakeClipPair,
} from '@/lib/mistakeClips';
import type { SituationTag } from '@/lib/vodPhase2';

interface MistakeClipsSummary {
  analyzedMatches: number;
  totalScenes: number;
  matchedScenes: number;
  knowledgeCardCount: number;
  libraryClipCount: number;
}

interface MistakeClipsCardProps {
  summonerName: string;
  onOpenDeepAnalytics?: (matchId: string) => void;
}

const FEEDBACK_BUTTONS: {
  type: KnowledgeFeedbackType;
  label: string;
  activeClass: string;
}[] = [
  {
    type: 'helpful',
    label: '刺さった',
    activeClass: 'bg-emerald-600/30 text-emerald-200 border-emerald-500/60',
  },
  {
    type: 'known',
    label: '既知',
    activeClass: 'bg-sky-600/30 text-sky-200 border-sky-500/60',
  },
  {
    type: 'miss',
    label: 'ズレた',
    activeClass: 'bg-rose-600/30 text-rose-200 border-rose-500/60',
  },
];

export default function MistakeClipsCard({
  summonerName,
  onOpenDeepAnalytics,
}: MistakeClipsCardProps) {
  const [pairs, setPairs] = useState<MistakeClipPair[]>([]);
  const [summary, setSummary] = useState<MistakeClipsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [onlyMatched, setOnlyMatched] = useState<boolean>(false);
  const [selectedTag, setSelectedTag] = useState<'ALL' | SituationTag>('ALL');
  const [expandedAll, setExpandedAll] = useState<boolean>(false);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, KnowledgeFeedbackType>>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const loadData = async () => {
    if (!summonerName || !summonerName.includes('#')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ summoner: summonerName, limit: '15' });
      const res = await fetch(`/api/coach/mistake-clips?${qs.toString()}`);
      const json = (await res.json().catch(() => null)) as {
        pairs?: MistakeClipPair[];
        summary?: MistakeClipsSummary;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(json?.error || '再生時刻付きミス集の取得に失敗しました。');
      }
      setPairs(Array.isArray(json?.pairs) ? json.pairs : []);
      setSummary(json?.summary ?? null);
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : '再生時刻付きミス集の取得に失敗しました。時間をおいて再試行してください。'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summonerName]);

  const availableTags = useMemo(() => {
    const counts = new Map<SituationTag, number>();
    for (const pair of pairs) {
      for (const tag of pair.scene.situationTags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [pairs]);

  const filteredPairs = useMemo(() => {
    return pairs.filter((pair) => {
      if (onlyMatched && pair.clips.length === 0) return false;
      if (selectedTag !== 'ALL' && !pair.scene.situationTags.includes(selectedTag)) return false;
      return true;
    });
  }, [pairs, onlyMatched, selectedTag]);

  const visiblePairs = expandedAll ? filteredPairs : filteredPairs.slice(0, 5);

  const handleFeedback = async (
    clip: MatchedExplanationClip,
    feedbackType: KnowledgeFeedbackType,
    matchId: string
  ) => {
    if (!clip.cardId) return;
    setFeedbackError(null);
    setFeedbackSent((prev) => ({ ...prev, [clip.cardId!]: feedbackType }));
    try {
      const res = await fetch('/api/knowledge-cards/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: clip.cardId, feedbackType, matchId }),
      });
      if (!res.ok) {
        throw new Error('評価の保存に失敗しました。');
      }
    } catch {
      setFeedbackSent((prev) => {
        const next = { ...prev };
        delete next[clip.cardId!];
        return next;
      });
      setFeedbackError('評価の保存に失敗しました。通信状態を確認して再試行してください。');
    }
  };

  return (
    <section
      id="postgame-mistake-clips"
      className="scroll-mt-20 rounded-2xl border border-cyan-500/30 bg-stone-900/75 p-4 space-y-3"
    >
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Film className="w-4 h-4 text-cyan-400 shrink-0" />
          <h3 className="text-sm font-black text-white">
            再生時刻付きミス集（自分のデス × 解説動画）
          </h3>
          {summary && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
              直近{summary.analyzedMatches}試合から{summary.totalScenes}シーン抽出（解説付き {summary.matchedScenes}件）
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 text-[11px] font-bold text-stone-200 border border-stone-700 transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>再読み込み</span>
        </button>
      </div>

      <p className="text-[11px] text-stone-400 leading-relaxed">
        自動振り返りの死亡タイムラインから「孤立／単独・序盤・連続・不利状況」のデスを優先抽出し、同状況の解説動画（Knowledge Card 優先・不足分は保管庫の時刻付き記事で補完）を並べています。無関係な動画は表示しません。
      </p>

      {/* 評価エラー通知（閉じるまで残す） */}
      {feedbackError && (
        <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-700/70 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{feedbackError}</span>
          <button
            type="button"
            onClick={() => setFeedbackError(null)}
            className="text-[11px] font-bold underline shrink-0 cursor-pointer"
          >
            閉じる
          </button>
        </div>
      )}

      {/* ローディング */}
      {loading && (
        <div className="p-5 rounded-xl bg-stone-950/60 border border-stone-800 text-center text-xs text-stone-400">
          死亡シーンと解説動画の再生時刻を照合中…
        </div>
      )}

      {/* 取得エラー */}
      {!loading && error && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/70 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1 rounded-lg bg-rose-700/60 hover:bg-rose-600/70 text-white text-[11px] font-bold cursor-pointer"
          >
            再試行
          </button>
        </div>
      )}

      {/* 0件時 */}
      {!loading && !error && pairs.length === 0 && (
        <div className="p-4 rounded-xl bg-stone-950/70 border border-stone-800 text-xs text-stone-400 space-y-1">
          <p className="font-bold text-stone-200">まだ死亡タイムライン付きの振り返りデータがありません。</p>
          <p>上の「自動振り返り」で「今すぐ同期」を実行して試合を取り込むと、ここに再生時刻付きミス集が自動生成されます。</p>
        </div>
      )}

      {/* フィルタバー */}
      {!loading && !error && pairs.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOnlyMatched((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                onlyMatched
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/50'
                  : 'bg-stone-950 text-stone-400 border-stone-800 hover:text-stone-200'
              }`}
            >
              解説動画ありのみ（{pairs.filter((p) => p.clips.length > 0).length}）
            </button>
            <button
              type="button"
              onClick={() => setSelectedTag('ALL')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                selectedTag === 'ALL'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                  : 'bg-stone-950 text-stone-400 border-stone-800 hover:text-stone-200'
              }`}
            >
              すべて（{pairs.length}）
            </button>
            {availableTags.slice(0, 6).map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  selectedTag === tag
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                    : 'bg-stone-950 text-stone-400 border-stone-800 hover:text-stone-200'
                }`}
              >
                {SITUATION_TAG_LABELS[tag]}（{count}）
              </button>
            ))}
          </div>

          {filteredPairs.length === 0 ? (
            <div className="p-4 rounded-xl bg-stone-950/70 border border-stone-800 text-xs text-stone-400">
              この絞り込み条件に一致するシーンはありません。フィルタを「すべて」に戻してください。
            </div>
          ) : (
            <div className="space-y-3">
              {visiblePairs.map(({ scene, clips }) => (
                <div
                  key={scene.id}
                  className="p-3.5 rounded-xl bg-stone-950/85 border border-stone-800 space-y-2.5"
                >
                  {/* 上段: 自分の死亡シーン */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-950/60 border border-rose-800/70 text-rose-200 text-xs font-mono font-black">
                        <Clock className="w-3 h-3" />
                        {scene.deathTimeLabel}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black border ${
                          scene.win
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                            : 'bg-rose-950/50 text-rose-300 border-rose-800/60'
                        }`}
                      >
                        {scene.win ? 'WIN' : 'LOSE'}
                      </span>
                      <span className="text-xs font-black text-white">
                        {scene.champion}
                        {scene.enemyChampion ? (
                          <span className="text-stone-400 font-normal"> vs {scene.enemyChampion}</span>
                        ) : null}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-700 text-[10px] font-bold text-stone-300">
                        {scene.role}
                      </span>
                      {scene.killer && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-stone-400">
                          <Skull className="w-3 h-3 text-rose-400" />
                          <span>{scene.killer} にキル</span>
                        </span>
                      )}
                    </div>

                    {onOpenDeepAnalytics && (
                      <button
                        type="button"
                        onClick={() => onOpenDeepAnalytics(scene.matchId)}
                        className="px-2 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 border border-stone-700 text-[11px] font-bold text-amber-300 transition cursor-pointer"
                      >
                        🎬 この試合を深掘り
                      </button>
                    )}
                  </div>

                  {/* 理由バッジ */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {scene.reasonBadges.map((badge, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-300 border border-rose-500/30"
                      >
                        {badge}
                      </span>
                    ))}
                    {scene.playedAt && (
                      <span className="text-[10px] text-stone-500 ml-auto">
                        {new Date(scene.playedAt).toLocaleDateString('ja-JP')}
                      </span>
                    )}
                  </div>

                  {/* 下段: 対になる解説動画の再生時刻リンク */}
                  {clips.length === 0 ? (
                    <div className="px-3 py-2 rounded-lg bg-stone-900/60 border border-stone-800/80 text-[11px] text-stone-500">
                      この状況（{scene.champion} / {scene.role}）に厳格一致する時刻付き解説はまだありません。
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1 border-t border-stone-800/80">
                      {clips.map((clip) => {
                        const sent = clip.cardId ? feedbackSent[clip.cardId] : undefined;
                        return (
                          <div
                            key={clip.id}
                            className="p-2.5 rounded-lg bg-stone-900/90 border border-cyan-900/50 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <a
                                  href={clip.youtubeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-200 text-xs font-mono font-black transition"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  <span>{clip.timestampLabel}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    clip.sourceKind === 'knowledge_card'
                                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                      : 'bg-stone-800 text-stone-300 border-stone-700'
                                  }`}
                                >
                                  {clip.sourceKind === 'knowledge_card'
                                    ? 'Knowledge Card'
                                    : 'ライブラリ時刻'}
                                </span>
                                {clip.matchReasons.map((r, i) => (
                                  <span
                                    key={i}
                                    className="px-1.5 py-0.5 rounded bg-stone-950 border border-stone-800 text-[10px] text-stone-400"
                                  >
                                    {r}
                                  </span>
                                ))}
                              </div>

                              {/* Knowledge Card 由来のみ 1クリック評価ボタン連動 */}
                              {clip.sourceKind === 'knowledge_card' && clip.cardId && (
                                <div className="flex items-center gap-1">
                                  {FEEDBACK_BUTTONS.map((btn) => {
                                    const isActive = sent === btn.type;
                                    return (
                                      <button
                                        key={btn.type}
                                        type="button"
                                        disabled={Boolean(sent)}
                                        onClick={() =>
                                          void handleFeedback(clip, btn.type, scene.matchId)
                                        }
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border transition cursor-pointer disabled:cursor-default ${
                                          isActive
                                            ? btn.activeClass
                                            : 'bg-stone-950 text-stone-400 border-stone-800 hover:text-stone-200 disabled:opacity-40'
                                        }`}
                                      >
                                        {btn.type === 'helpful' && <ThumbsUp className="w-2.5 h-2.5" />}
                                        {btn.type === 'known' && <Check className="w-2.5 h-2.5" />}
                                        {btn.type === 'miss' && <ThumbsDown className="w-2.5 h-2.5" />}
                                        <span>{btn.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            <p className="text-xs text-stone-200 leading-relaxed break-words">
                              {clip.title}
                            </p>
                            {clip.actionTrigger && (
                              <p className="text-[11px] text-stone-400 break-words">
                                {clip.sourceKind === 'knowledge_card' ? '思考トリガー: ' : '元記事: '}
                                {clip.actionTrigger}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              {filteredPairs.length > 5 && (
                <button
                  type="button"
                  onClick={() => setExpandedAll((v) => !v)}
                  className="w-full py-2 rounded-xl bg-stone-950 hover:bg-stone-900 border border-stone-800 text-xs font-bold text-stone-300 flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  {expandedAll ? (
                    <>
                      <ChevronUp className="w-4 h-4" />
                      <span>最初の5件に戻す</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" />
                      <span>残り{filteredPairs.length - 5}件をすべて表示</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
