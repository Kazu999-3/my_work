'use client';

import React, { useState, useEffect } from 'react';
import { ShieldCheck, AlertTriangle, BookOpen, Award, CheckCircle2 } from 'lucide-react';
import type { TacticVerificationReport } from '@/lib/tacticVerifier';
import {
  getClassificationReviewGuidance,
  type MatchClassificationResult,
} from '@/lib/matchClassification';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';

export default function TacticScoreCard({
  riotId,
  matchId,
  sharedClassification,
}: {
  riotId: string;
  matchId?: string;
  sharedClassification?: MatchClassificationResult | null;
}) {
  const [report, setReport] = useState<TacticVerificationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!riotId) return;

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const query = new URLSearchParams({ riotId });
        if (matchId) query.set('matchId', matchId);

        const res = await fetch(`/api/lol/tactic-verify?${query.toString()}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        if (!cancelled && data.report) {
          setReport(data.report);
        }
      } catch (err: any) {
        if (!cancelled) setError(err.message || '戦術スコアの取得に失敗しました');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [riotId, matchId]);

  if (!riotId) return null;

  if (loading) {
    return (
      <div className="p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 text-xs text-zinc-400 flex items-center gap-2">
        <div className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
        <span>教本の攻略知識の実戦遵守度を照合中…</span>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="p-3.5 rounded-2xl bg-zinc-900/60 border border-zinc-800 text-xs text-zinc-400 flex items-center justify-between gap-2">
        <span>📘 レーン別の基本遵守スコア: {error || '対象試合のタイムラインデータがありません'}</span>
      </div>
    );
  }

  const getRatingBadge = (rating: TacticVerificationReport['rating']) => {
    switch (rating) {
      case 'PERFECT':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-950/60 text-emerald-400 border border-emerald-700">PERFECT 100点</span>;
      case 'GOOD':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-950/60 text-amber-400 border border-amber-700">GOOD {report.totalScore}点</span>;
      case 'NEEDS_WORK':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-orange-950/60 text-orange-400 border border-orange-700">要改善 {report.totalScore}点</span>;
      default:
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-950/60 text-rose-400 border border-rose-700">POOR {report.totalScore}点</span>;
    }
  };

  const classification = sharedClassification ?? report.matchClassification ?? null;

  return (
    <div className="p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <BookOpen className="w-4 h-4 text-amber-400" />
          <h3 className="text-xs font-black text-zinc-100 flex items-center gap-1.5">
            <span>📘 レーン別の基本遵守スコア</span>
            <span className="text-[10px] text-zinc-400 font-normal">（{getChampionJaName(report.championName)}）</span>
          </h3>
          {classification && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                classification.category === 'unavoidable_loss'
                  ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                  : classification.category === 'free_win'
                  ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                  : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
              }`}
              title={classification.summaryLine}
            >
              {classification.label}
            </span>
          )}
        </div>
        <div>{getRatingBadge(report.rating)}</div>
      </div>

      {classification && (
        <div className="px-3 py-2 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-zinc-400">
              弱点集計重み ×{classification.weaknessWeight}
            </span>
            {classification.evidenceBadges.slice(0, 3).map((b, i) => (
              <span key={i} className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-300">
                {b}
              </span>
            ))}
          </div>
          <p className="text-[10px] text-zinc-400 leading-relaxed">
            {getClassificationReviewGuidance(classification)}
          </p>
        </div>
      )}

      <p className="text-xs text-zinc-300 bg-zinc-950/60 p-2.5 rounded-xl border border-zinc-800/80 leading-relaxed">
        {localizeCoachText(report.summaryMessage)}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
        {report.rules.map((rule) => (
          <div
            key={rule.id}
            className={`p-2.5 rounded-xl border flex flex-col justify-between text-xs transition ${
              rule.complied
                ? 'bg-zinc-950/40 border-emerald-900/40 text-zinc-300'
                : 'bg-zinc-950/40 border-amber-900/40 text-zinc-300'
            }`}
          >
            <div className="flex items-start justify-between gap-1 mb-1">
              <span className="font-bold text-[11px] text-zinc-200">{rule.title}</span>
              {rule.complied ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              )}
            </div>
            <div className="text-[10px] text-zinc-400">{localizeCoachText(rule.evidence)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
