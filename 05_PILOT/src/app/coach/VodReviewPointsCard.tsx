'use client';

import React, { useEffect, useState } from 'react';
import {
  Video,
  AlertCircle,
  Clock,
  Lightbulb,
  PlayCircle,
  ExternalLink,
  ThumbsUp,
  ThumbsDown,
  Check,
} from 'lucide-react';
import type { VodReviewPoint } from '@/lib/postgameJgMetrics';
import {
  getClassificationVodGuidance,
  type MatchClassificationResult,
} from '@/lib/matchClassification';
import { localizeCoachText } from '@/lib/localizeCoachText';
import type { KnowledgeCard, KnowledgeFeedbackType } from '@/lib/knowledgeCard';
import {
  mapVodPointToSituation,
  matchClipsForContext,
  normalizeRoleForMistake,
  type LibraryTimestampClip,
  type MatchedExplanationClip,
} from '@/lib/mistakeClips';

interface VodReviewPointsCardProps {
  points: VodReviewPoint[];
  unavailableReason?: string | null;
  classification?: MatchClassificationResult | null;
  champion?: string | null;
  enemyChampion?: string | null;
  role?: string | null;
  matchId?: string | null;
}

// SPEC 67 (111): 出典未確認のモデル名は見出しから外し、文中の小数%は整数%に丸めて表示する
const roundPercentText = (text: string) =>
  text.replace(/(\d+\.\d+)%/g, (_m, num: string) => `約${Math.round(parseFloat(num))}%`);

function classificationBadgeClass(category: MatchClassificationResult['category']): string {
  if (category === 'unavoidable_loss') return 'bg-rose-950/60 text-rose-300 border-rose-700/70';
  if (category === 'free_win') return 'bg-sky-950/60 text-sky-300 border-sky-700/70';
  return 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70';
}

export default function VodReviewPointsCard({
  points,
  unavailableReason,
  classification,
  champion,
  enemyChampion,
  role,
  matchId,
}: VodReviewPointsCardProps) {
  const [vodSources, setVodSources] = useState<{
    knowledgeCards: KnowledgeCard[];
    libraryClips: LibraryTimestampClip[];
  } | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, KnowledgeFeedbackType>>({});

  useEffect(() => {
    if (!champion || points.length === 0) {
      setVodSources(null);
      return;
    }
    let cancelled = false;
    const qs = new URLSearchParams({
      mode: 'vod',
      champion,
      role: role || 'JUNGLE',
    });
    fetch(`/api/coach/mistake-clips?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { knowledgeCards?: KnowledgeCard[]; libraryClips?: LibraryTimestampClip[] } | null) => {
        if (cancelled || !json) return;
        setVodSources({
          knowledgeCards: Array.isArray(json.knowledgeCards) ? json.knowledgeCards : [],
          libraryClips: Array.isArray(json.libraryClips) ? json.libraryClips : [],
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [champion, role, points.length]);

  const handleFeedback = async (
    clip: MatchedExplanationClip,
    feedbackType: KnowledgeFeedbackType
  ) => {
    if (!clip.cardId) return;
    setFeedbackSent((prev) => ({ ...prev, [clip.cardId!]: feedbackType }));
    try {
      const res = await fetch('/api/knowledge-cards/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: clip.cardId,
          feedbackType,
          matchId: matchId ?? undefined,
        }),
      });
      if (!res.ok) throw new Error('failed');
    } catch {
      setFeedbackSent((prev) => {
        const next = { ...prev };
        delete next[clip.cardId!];
        return next;
      });
    }
  };
  if (unavailableReason) {
    return (
      <section className="p-5 rounded-2xl bg-stone-900/90 border border-amber-800/60 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Video className="w-4 h-4 text-amber-400" />
          <h4 className="text-xs font-black text-stone-100 uppercase tracking-wider">
            VODピンポイント検証リスト（セルフコーチング）
          </h4>
          {classification && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${classificationBadgeClass(classification.category)}`}
              title={classification.summaryLine}
            >
              {classification.label}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            データ不足
          </span>
        </div>
        <p className="text-xs text-amber-200/90 p-3 rounded-xl bg-amber-950/30 border border-amber-800/50 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>{unavailableReason}</span>
        </p>
      </section>
    );
  }

  if (points.length === 0) {
    return (
      <section className="p-5 rounded-2xl bg-stone-900/90 border border-stone-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Video className="w-4 h-4 text-cyan-400" />
          <h4 className="text-xs font-black text-stone-100 uppercase tracking-wider">
            VODピンポイント検証リスト（セルフコーチング）
          </h4>
          {classification && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${classificationBadgeClass(classification.category)}`}
              title={classification.summaryLine}
            >
              {classification.label}
            </span>
          )}
        </div>
        {classification && (
          <div className="px-3 py-2 rounded-xl bg-stone-950/70 border border-stone-800 text-[11px] text-stone-300 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {classification.evidenceBadges.slice(0, 3).map((b, i) => (
                <span key={i} className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-[10px] font-mono text-stone-300">
                  {b}
                </span>
              ))}
            </div>
            <p className="text-[10px] text-stone-400">{getClassificationVodGuidance(classification)}</p>
          </div>
        )}
        <p className="text-xs text-stone-400 p-3 rounded-xl bg-stone-950 border border-stone-800">
          オブジェクト直前デスや連続デスなどの深刻なテンポ崩壊イベントは検出されませんでした。安定した立ち回りが維持されています。
        </p>
      </section>
    );
  }

  return (
    <section className="p-5 rounded-2xl bg-stone-900/90 border border-stone-800 space-y-4">
      {/* ヘッダー */}
      <div className="space-y-2 border-b border-stone-800/80 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Video className="w-4 h-4 text-cyan-400" />
          <h4 className="text-xs font-black text-stone-100 uppercase tracking-wider">
            VODピンポイント検証リスト（セルフコーチング）
          </h4>
          {classification && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${classificationBadgeClass(classification.category)}`}
              title={classification.summaryLine}
            >
              {classification.label}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
            {points.length}件の抽出ポイント
          </span>
        </div>
        <p className="text-[11px] text-stone-400">
          30分の動画を漫然と眺めるのではなく、タイムラインから自動検出された特定時刻（ミリ秒単位）のプレイを録画で集中的にチェックします。
        </p>
        {classification && (
          <div className="px-3 py-2 rounded-xl bg-stone-950/70 border border-stone-800/80 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {classification.evidenceBadges.slice(0, 4).map((b, i) => (
                <span key={i} className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-[10px] font-mono text-stone-300">
                  {b}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-stone-300 leading-relaxed">
              {getClassificationVodGuidance(classification)}
            </p>
          </div>
        )}
      </div>

      {/* ポイント一覧 */}
      <div className="space-y-3">
        {points.map((p) => {
          const isGood = p.importance === 'GOOD';
          const isHigh = p.importance === 'HIGH';

          return (
            <div
              key={p.id}
              className={`p-3.5 rounded-xl border space-y-2 transition-all ${
                isGood
                  ? 'bg-emerald-950/20 border-emerald-900/50 hover:border-emerald-700/60'
                  : isHigh
                  ? 'bg-rose-950/25 border-rose-900/50 hover:border-rose-700/60'
                  : 'bg-amber-950/20 border-amber-900/50 hover:border-amber-700/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {/* タイムスタンプ */}
                  <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-black bg-stone-950 border border-stone-800 text-stone-100">
                    <Clock className="w-3.5 h-3.5 text-stone-400" />
                    {p.timeStr}
                  </span>

                  {/* ステータスバッジ */}
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                      isGood
                        ? 'bg-emerald-900/40 text-emerald-300 border-emerald-700'
                        : p.type === 'FARM_LOSS_GANK'
                        ? 'bg-amber-950/60 text-amber-300 border-amber-600'
                        : isHigh
                        ? 'bg-rose-900/40 text-rose-300 border-rose-700'
                        : 'bg-amber-900/40 text-amber-300 border-amber-700'
                    }`}
                  >
                    {isGood
                      ? '好テンポ'
                      : p.type === 'FARM_LOSS_GANK'
                      ? 'Lv9境界ファームロス'
                      : isHigh
                      ? '要重点検証'
                      : '注意'}
                  </span>

                  <h5 className="text-xs font-bold text-stone-100">{roundPercentText(localizeCoachText(p.title))}</h5>
                </div>
              </div>

              {/* 説明文 */}
              <p className="text-xs text-stone-300 leading-relaxed pl-1">{roundPercentText(localizeCoachText(p.description))}</p>

              {/* VOD確認ヒント */}
              <div className="flex items-start gap-2 p-2 rounded-lg bg-stone-950/80 border border-stone-800/80 text-[11px] text-stone-300">
                <Lightbulb className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-amber-300">VOD検証ポイント: </strong>
                  {roundPercentText(localizeCoachText(p.vodTip))}
                </span>
              </div>

              {/* 同状況の解説動画（再生時刻リンク連動・0件時は非表示） */}
              {(() => {
                if (!vodSources || !champion) return null;
                const situation = mapVodPointToSituation(p);
                const matched = matchClipsForContext(
                  {
                    champion,
                    enemyChampion: enemyChampion ?? null,
                    role: normalizeRoleForMistake(role),
                    situationTags: situation.situationTags,
                    timePhase: situation.timePhase,
                  },
                  vodSources,
                  { maxClips: 2 }
                );
                if (matched.length === 0) return null;
                return (
                  <div className="space-y-1.5 pt-1.5 border-t border-stone-800/70">
                    <div className="text-[10px] font-bold text-cyan-300 flex items-center gap-1">
                      <PlayCircle className="w-3 h-3" />
                      <span>同状況の解説動画（再生時刻リンク）</span>
                    </div>
                    {matched.map((clip) => {
                      const sent = clip.cardId ? feedbackSent[clip.cardId] : undefined;
                      return (
                        <div
                          key={clip.id}
                          className="p-2 rounded-lg bg-stone-950/90 border border-cyan-900/50 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={clip.youtubeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-200 text-[11px] font-mono font-black transition"
                              >
                                <PlayCircle className="w-3 h-3" />
                                <span>{clip.timestampLabel}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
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
                                  className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-[10px] text-stone-400"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                            {clip.sourceKind === 'knowledge_card' && clip.cardId && (
                              <div className="flex items-center gap-1">
                                {(
                                  [
                                    { type: 'helpful', label: '刺さった' },
                                    { type: 'known', label: '既知' },
                                    { type: 'miss', label: 'ズレた' },
                                  ] as const
                                ).map((btn) => (
                                  <button
                                    key={btn.type}
                                    type="button"
                                    disabled={Boolean(sent)}
                                    onClick={() => void handleFeedback(clip, btn.type)}
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold border transition cursor-pointer disabled:cursor-default ${
                                      sent === btn.type
                                        ? 'bg-emerald-600/30 text-emerald-200 border-emerald-500/60'
                                        : 'bg-stone-900 text-stone-400 border-stone-800 hover:text-stone-200 disabled:opacity-40'
                                    }`}
                                  >
                                    {btn.type === 'helpful' && <ThumbsUp className="w-2.5 h-2.5" />}
                                    {btn.type === 'known' && <Check className="w-2.5 h-2.5" />}
                                    {btn.type === 'miss' && <ThumbsDown className="w-2.5 h-2.5" />}
                                    <span>{btn.label}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-200 leading-relaxed break-words">
                            {clip.title}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </section>
  );
}
