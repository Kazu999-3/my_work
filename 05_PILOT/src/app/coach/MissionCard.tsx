'use client';

import { useCallback, useEffect, useState } from 'react';
import { Target, RefreshCw, Shuffle, CheckCircle2, XCircle } from 'lucide-react';
import {
  MISSION_METRIC_BY_KEY,
  describeTarget,
  MASTERY_STREAK,
  evaluateMissionBeforeAfter,
  type MissionMetricKey,
} from '@/lib/missionLoop';
import { formatRankJa } from '@/lib/rankDisplay';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { formatChampId } from '@/lib/ddragonClient';
import InsightTipBanner from './InsightTipBanner';
import KnowledgeCardStrip from '@/components/KnowledgeCardStrip';
import {
  applyKnowledgeCardFeedback,
  loadKnowledgeCardsFromStorage,
  fetchKnowledgeCardsCached,
  postKnowledgeCardFeedback,
  saveKnowledgeCardsToStorage,
  selectMissionKnowledgeCard,
  type KnowledgeCard,
  type KnowledgeFeedbackType,
} from '@/lib/knowledgeCard';

// 🎯 今日の1課題（1試合1課題ループ、2026-10-19）。試合前タブと試合後タブに出す。
// 課題は次のランク戦（同じロール）の実測で自動判定され、結果から次の課題が決まる（/api/coach/mission）。
// 課題の数値は目標ランク平均と自分の直近平均の実測から作る。AI は使わない。

interface Mission {
  id: number;
  role: string;
  metric: MissionMetricKey;
  target: number;
  baseline: number | null;
  benchmark: number | null;
  target_tier: string | null;
  reason: string | null;
  source_type?: string | null;
  evidence_summary?: string | null;
  action_rule?: string | null;
  effect_delta?: number | null;
  status: string;
  actual: number | null;
  champion: string | null;
  match_id: string | null;
  created_at: string;
}

interface Payload {
  mission: Mission | null;
  evaluated: Mission | null;
  history: Mission[];
  stats: { total: number; achieved: number; rate: number | null; avgEffectDelta?: number | null };
  notice: string | null;
}

const ROLE_LABEL: Record<string, string> = { TOP: 'TOP', JUNGLE: 'JG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };

function ResultLine({ m }: { m: Mission }) {
  const ok = m.status === 'achieved';
  return (
    <div className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
      ok ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300' : 'bg-rose-950/30 border-rose-800/60 text-rose-300'
    }`}>
      {ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
      <span>
        前回の課題「{describeTarget(m.metric, Number(m.target))}」は
        <b>{ok ? '達成' : '未達'}</b>（{m.champion ? `${getChampionJaName(m.champion)}の試合で ` : ''}実測 {m.actual}）
      </span>
    </div>
  );
}

export default function MissionCard({ riotId }: { riotId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [allKnowledgeCards, setAllKnowledgeCards] = useState<KnowledgeCard[]>([]);

  useEffect(() => {
    setAllKnowledgeCards(loadKnowledgeCardsFromStorage());
    fetchKnowledgeCardsCached().then(setAllKnowledgeCards);
  }, [riotId]);

  // ミッション対象チャンピオンが判明している場合はそのチャンピオンのカードのみ。
  // 未判明（次戦チャンピオン未定）の場合は従来どおり全体から1件。
  const missionKnowledgeCard = selectMissionKnowledgeCard(allKnowledgeCards, {
    championId: data?.mission?.champion ? formatChampId(data.mission.champion) : null,
  });

  const handleKnowledgeFeedback = (cardId: string, feedbackType: KnowledgeFeedbackType) => {
    const next = allKnowledgeCards.map((c) =>
      c.id === cardId ? applyKnowledgeCardFeedback(c, feedbackType) : c
    );
    setAllKnowledgeCards(next);
    saveKnowledgeCardsToStorage(next);
    postKnowledgeCardFeedback(cardId, feedbackType);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/coach/mission?riotId=${encodeURIComponent(riotId)}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '課題の取得に失敗しました');
      setData(json);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [riotId]);

  useEffect(() => { load(); }, [load]);

  const skip = async () => {
    if (!confirm('この課題を外して、別の指標の課題にしますか？')) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/coach/mission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'skip', riotId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '課題の変更に失敗しました');
      setData(json);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const m = data?.mission;
  const def = m ? MISSION_METRIC_BY_KEY[m.metric] : null;
  // 直近の結果（今回判定した試合があればそれ、なければ履歴の最新）
  const lastResult = data?.evaluated || data?.history?.[0] || null;
  const recent = (data?.history || []).slice(0, 10).reverse();
  const targetMetric = m?.metric || lastResult?.metric;
  const beforeAfterEffect = targetMetric
    ? evaluateMissionBeforeAfter({
        metric: targetMetric,
        beforeValues: (data?.history || [])
          .filter((h) => h.metric === targetMetric && h.baseline != null && Number.isFinite(Number(h.baseline)))
          .map((h) => Number(h.baseline)),
        afterValues: (data?.history || [])
          .filter((h) => h.metric === targetMetric && h.actual != null && Number.isFinite(Number(h.actual)))
          .map((h) => Number(h.actual)),
      })
    : null;

  return (
    <section className="p-4 rounded-2xl bg-stone-900/70 border border-amber-800/40 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-black text-stone-100 flex items-center gap-2">
          <Target className="w-4 h-4 text-amber-400" />
          <span>今の課題</span>
        </h3>
        <button type="button" onClick={load} disabled={loading} className="text-stone-400 hover:text-stone-100 cursor-pointer disabled:opacity-50" aria-label="再読み込み">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}
      {loading && !data && <p className="text-xs text-stone-500">直近のランク戦を確認しています...</p>}

      {lastResult && (lastResult.status === 'achieved' || lastResult.status === 'missed') && <ResultLine m={lastResult} />}

      {m && def ? (
        <div className="space-y-2">
          <div className="p-3 rounded-xl bg-stone-950/70 border border-stone-700/60">
            <p className="text-[11px] text-stone-400">次のランク戦（{ROLE_LABEL[m.role] || m.role}）でこれだけを狙う</p>
            <p className="text-lg font-black text-amber-300 mt-0.5">{describeTarget(m.metric, Number(m.target))}</p>
            <p className="text-[11px] text-stone-400 mt-1">
              直近平均 {m.baseline ?? '-'}
              {m.benchmark != null && <> ／ 最終目標（{m.target_tier ? formatRankJa(m.target_tier) : '目標ランク'}平均） {Number(m.benchmark)}</>}
              <span className="text-stone-500 ml-1">※この課題は段階ステップ目標</span>
            </p>
          </div>
          <p className="text-xs text-stone-300">
            <span className="text-stone-500">意識すること: </span>{m.action_rule || def.focus}
          </p>
          {m.evidence_summary && (
            <p className="text-[11px] text-emerald-300/90 bg-emerald-950/30 border border-emerald-800/40 rounded-lg px-2.5 py-1.5">
              <span className="text-emerald-400 font-bold">紐づけ根拠: </span>{m.evidence_summary}
            </p>
          )}
          {m.reason && <p className="text-[11px] text-stone-500">{m.reason}</p>}
          {beforeAfterEffect && (
            <p className="text-[11px] text-sky-300 bg-sky-950/30 border border-sky-800/40 rounded-lg px-2.5 py-1.5">
              <span className="font-bold">効果測定（意識前後）: </span>{beforeAfterEffect.summaryLine}
            </p>
          )}
        </div>
      ) : (
        !loading && data?.notice && <p className="text-xs text-stone-400">{data.notice}</p>
      )}
      {m && data?.notice && <p className="text-[11px] text-stone-500">{data.notice}</p>}

      {(data?.stats?.total ?? 0) > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
            <span>これまで {data!.stats.achieved}/{data!.stats.total} 達成</span>
            {data!.stats.avgEffectDelta != null && (
              <span className={data!.stats.avgEffectDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                （平均改善幅: {data!.stats.avgEffectDelta >= 0 ? `+${data!.stats.avgEffectDelta}` : data!.stats.avgEffectDelta}）
              </span>
            )}
            <span className="flex gap-1" aria-label="直近の結果（古い順）">
              {recent.map((h) => {
                const roleLabel = ROLE_LABEL[h.role] || h.role || '—';
                const dateLabel = h.created_at
                  ? new Date(h.created_at).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
                  : '';
                const basisLabel = h.benchmark != null
                  ? `根拠:${h.target_tier ? formatRankJa(h.target_tier) : '目標ランク'}平均${Number(h.benchmark)}に向けた段階目標`
                  : '当時の直近平均からの段階目標';
                return (
                  <span
                    key={h.id}
                    title={`${dateLabel} [${roleLabel}] ${describeTarget(h.metric, Number(h.target))} → 実測 ${h.actual}（${basisLabel}）`}
                    className={`w-2.5 h-2.5 rounded-full ${h.status === 'achieved' ? 'bg-emerald-500' : 'bg-rose-500/70'}`}
                  />
                );
              })}
            </span>
          </div>
          {recent.length > 0 && (
            <div className="space-y-1">
              <div className="flex flex-wrap gap-1.5">
                {recent.slice(-4).reverse().map((h) => {
                  const roleLabel = ROLE_LABEL[h.role] || h.role || '—';
                  const dateLabel = h.created_at
                    ? new Date(h.created_at).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
                    : '';
                  const basisText = h.benchmark != null
                    ? `${h.target_tier ? formatRankJa(h.target_tier) : '目標ランク'}平均${Number(h.benchmark)}基準`
                    : '段階目標';
                  const ok = h.status === 'achieved';
                  return (
                    <span
                      key={`chip-${h.id}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] ${
                        ok
                          ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-300'
                          : 'bg-stone-950/70 border-stone-800 text-stone-300'
                      }`}
                    >
                      <span className="font-mono text-stone-400">{dateLabel}</span>
                      <span className="px-1 rounded bg-stone-800 text-stone-200 font-bold">{roleLabel}</span>
                      <span>{describeTarget(h.metric, Number(h.target))}</span>
                      <span className="text-stone-400">({basisText})</span>
                    </span>
                  );
                })}
              </div>
              <p className="text-[10px] text-stone-500">
                ※ 履歴の数値は当時のロール・直近平均・目標ランク平均から算出された過去の段階目標です（現在の目標とは条件が異なります）。
              </p>
            </div>
          )}
        </div>
      )}

      {m && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-stone-500">
            同じ課題を{MASTERY_STREAK}回続けて達成すると次の課題に進みます。試合後にこのカードを開くと自動で判定します
          </p>
          <button
            type="button"
            onClick={skip}
            disabled={busy}
            className="px-2.5 py-1 rounded-lg border border-stone-700 text-stone-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 hover:text-stone-100"
          >
            <Shuffle className="w-3.5 h-3.5" /> 別の課題にする
          </button>
        </div>
      )}

      {/* Knowledge Card 次戦1件（データがない場合は非表示） */}
      {missionKnowledgeCard && (
        <KnowledgeCardStrip
          title="📚 次戦に効く Knowledge Card"
          cards={[missionKnowledgeCard]}
          onFeedback={handleKnowledgeFeedback}
        />
      )}

      {/* SPEC 55: 気づきプール（既存6指標のfocusと重複しないワンポイント） */}
      <InsightTipBanner />
    </section>
  );
}
