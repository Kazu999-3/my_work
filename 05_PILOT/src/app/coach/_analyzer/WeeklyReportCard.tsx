'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Calendar,
  TrendingUp,
  Trophy,
  RefreshCw,
  ArrowRight,
  FileText,
  Swords,
} from 'lucide-react';
import type {
  WeeklyMatchSummary,
  WeeklyRankProgress,
  DailyLpPoint,
} from '@/lib/weeklyReport';
import { loadNextMatchRule, type NextMatchRule } from '@/lib/nextMatchRule';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { formatRankJa, formatAbsLpToRankJa } from '@/lib/rankDisplay';

interface WeeklyReportApiResponse {
  success: boolean;
  hasRiotId: boolean;
  summoner?: string;
  weekRange: {
    thisWeekStartDate: string;
    thisWeekEndDate: string;
  };
  matchSummary?: WeeklyMatchSummary;
  rankProgress?: WeeklyRankProgress;
  weeklySoloReviewsCount?: number;
  weeklyMissionStats?: { total: number; achieved: number; rate: number | null };
  weeklyReflectionStats?: { count: number; avgMental: number | null };
  error?: string;
}

function formatDiff(val: number | null, unit: string): { text: string; tone: string } {
  if (val === null) return { text: '先週比: 記録なし', tone: 'text-zinc-500' };
  if (val > 0) return { text: `先週比 +${val}${unit}`, tone: 'text-emerald-400' };
  if (val < 0) return { text: `先週比 ${val}${unit}`, tone: 'text-rose-400' };
  return { text: `先週比 ±0${unit}`, tone: 'text-zinc-400' };
}

/**
 * 今週（月〜日）のLPスナップショット推移。
 * SPEC 34: スナップショットが無い日は線を引かず、欠損が一目で分かる表示にする（補完・捏造なし）。
 */
function WeeklyLpSparkline({ points }: { points: DailyLpPoint[] }) {
  const recorded = points.filter((p) => p.absLp !== null);
  if (recorded.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-[11px] text-zinc-500">
        今週のLP推移: まだ記録がありません（ランク戦をプレイすると自動で記録されます）
      </div>
    );
  }

  const values = recorded.map((p) => p.absLp as number);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(20, maxVal - minVal);
  const pad = Math.round(span * 0.2);
  const low = minVal - pad;
  const high = maxVal + pad;

  const width = 280;
  const height = 64;
  const xStep = width / Math.max(1, points.length - 1);
  const getX = (idx: number) => 16 + idx * ((width - 32) / Math.max(1, points.length - 1));
  const getY = (absLp: number) => {
    const ratio = (absLp - low) / Math.max(1, high - low);
    return height - 14 - ratio * (height - 28);
  };

  // 隣接する2日ともに記録がある場合のみ線分を引く（欠損をまたぐ線は引かない）
  const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.absLp !== null && b.absLp !== null) {
      segments.push({
        x1: getX(i),
        y1: getY(a.absLp),
        x2: getX(i + 1),
        y2: getY(b.absLp),
      });
    }
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 space-y-2">
      <div className="flex items-center justify-between text-[10px] text-zinc-400">
        <span>今週のLP推移（月〜日・未プレイ日は線なし）</span>
        <span className="font-mono text-zinc-500">記録 {recorded.length}/7日</span>
      </div>
      {/* SPEC 73-126: 軸の意味（横＝曜日、縦＝LP換算ランクで上ほど高い。点が記録日、破線が未記録日） */}
      <p className="text-[10px] text-zinc-500 leading-relaxed">
        横軸は曜日（月→日）、縦軸はLP換算のランクで上ほど高い位置です。点のある日だけ記録があり、縦の破線の日は未記録（線でつながりません）。下の文字がその日のランクです。
      </p>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-16 overflow-visible">
        {/* 欠損日の縦破線ガイド */}
        {points.map((p, idx) =>
          p.absLp === null ? (
            <line
              key={`miss-${p.date}`}
              x1={getX(idx)}
              y1={10}
              x2={getX(idx)}
              y2={height - 10}
              stroke="#3f3f46"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          ) : null,
        )}
        {/* 連続記録日のみ実線で接続 */}
        {segments.map((s, idx) => (
          <line
            key={`seg-${idx}`}
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            stroke="#f59e0b"
            strokeWidth="2"
            strokeLinecap="round"
          />
        ))}
        {/* 記録日の実測ドット */}
        {points.map((p, idx) =>
          p.absLp !== null ? (
            <circle
              key={`dot-${p.date}`}
              cx={getX(idx)}
              cy={getY(p.absLp)}
              r="3.5"
              fill="#fbbf24"
              stroke="#18181b"
              strokeWidth="1.5"
            >
              <title>{`${p.date} (${p.dayLabel}): ${formatAbsLpToRankJa(p.absLp, p.rankLabel)}`}</title>
            </circle>
          ) : null,
        )}
      </svg>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px]">
        {points.map((p) => (
          <div key={p.date} className="space-y-0.5">
            <div className="text-zinc-500 font-bold">{p.dayLabel}</div>
            {p.absLp !== null ? (
              <div className="text-amber-300 text-[9px] leading-tight" title={formatAbsLpToRankJa(p.absLp, p.rankLabel)}>
                {formatAbsLpToRankJa(p.absLp, p.rankLabel)}
              </div>
            ) : (
              <div className="text-zinc-600 text-[9px]" title="この日はランク記録がありません">
                未記録
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function WeeklyReportCard({ riotId }: { riotId: string }) {
  const [data, setData] = useState<WeeklyReportApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeRule, setActiveRule] = useState<NextMatchRule | null>(null);

  useEffect(() => {
    setActiveRule(loadNextMatchRule());
  }, []);

  const loadReport = useCallback(async () => {
    const trimmed = (riotId || '').trim();
    if (!trimmed || !trimmed.includes('#')) {
      setData(null);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/coach/weekly-report?summoner=${encodeURIComponent(trimmed)}`, {
        credentials: 'include',
      });
      const json: WeeklyReportApiResponse = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || '週間レポートの取得に失敗しました');
      }
      setData(json);
    } catch (e: any) {
      setError(e?.message || '週間レポートの読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [riotId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const trimmedRiotId = (riotId || '').trim();

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 md:p-5 space-y-4 shadow-lg">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm md:text-base font-black text-white flex items-center gap-2">
              <span>週間レポート（今週のソロキュー）</span>
              {data?.weekRange && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                  {data.weekRange.thisWeekStartDate} 〜 {data.weekRange.thisWeekEndDate}（今週進行中）
                </span>
              )}
            </h2>
            <p className="text-[11px] text-zinc-400">
              今週月曜〜日曜（日本時間）にプレイした同期済みソロキュー全試合の成績・LP推移・自動振り返り件数です。先週比は前週月〜日との比較です。
            </p>
          </div>
        </div>

        {trimmedRiotId && (
          <button
            type="button"
            onClick={loadReport}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>更新</span>
          </button>
        )}
      </div>

      {/* 未登録 / ローディング / エラー */}
      {!trimmedRiotId || !trimmedRiotId.includes('#') ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-xs text-zinc-400">
          上部の Riot ID バーで自分の Riot ID（名前#タグ）を設定すると、今週の週間レポートが自動表示されます。
        </div>
      ) : loading && !data ? (
        <div className="py-6 text-center text-xs text-zinc-400">週間レポートを集計中…</div>
      ) : error ? (
        <div className="rounded-xl border border-rose-800/70 bg-rose-950/30 p-3 text-xs text-rose-300">
          ⚠️ {error}
        </div>
      ) : data?.matchSummary && data?.rankProgress && data.matchSummary.thisWeek.games === 0 && (data.weeklySoloReviewsCount ?? 0) === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>今週のソロキュー記録なし（{data.weekRange.thisWeekStartDate}〜）— ランク戦をプレイすると自動で反映されます。他カードの「直近◯戦」とは集計期間が違うため、そちらに試合があっても今週分は0件のことがあります。</span>
          <Link href="/coach?tab=postgame" className="text-amber-300 hover:text-amber-200 font-bold whitespace-nowrap">
            試合後タブへ →
          </Link>
        </div>
      ) : data?.matchSummary && data?.rankProgress ? (
        <div className="space-y-4">
          {/* 1. 今週のソロキュー KPI（先週比つき） */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 試合数 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 space-y-1">
              <div className="text-[10px] font-bold text-zinc-400 flex items-center gap-1">
                <Swords className="w-3 h-3 text-amber-400" />
                <span>今週の試合数</span>
              </div>
              {data.matchSummary.thisWeek.games > 0 ? (
                <>
                  <div className="text-lg font-black font-mono text-white">
                    {data.matchSummary.thisWeek.games}戦
                    <span className="text-xs font-normal text-zinc-400 ml-1.5">
                      ({data.matchSummary.thisWeek.wins}勝{data.matchSummary.thisWeek.losses}敗)
                    </span>
                  </div>
                  <div className={`text-[11px] font-bold ${formatDiff(data.matchSummary.diff.games, '戦').tone}`}>
                    {data.matchSummary.lastWeek.games > 0
                      ? `${formatDiff(data.matchSummary.diff.games, '戦').text}（先週 ${data.matchSummary.lastWeek.games}戦）`
                      : '先週: 記録なし'}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-zinc-500">記録なし</div>
                  <div className="text-[11px] text-zinc-500">
                    {data.matchSummary.lastWeek.games > 0
                      ? `先週: ${data.matchSummary.lastWeek.games}戦`
                      : '先週: 記録なし'}
                  </div>
                </>
              )}
            </div>

            {/* 勝率 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 space-y-1">
              <div className="text-[10px] font-bold text-zinc-400 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-emerald-400" />
                <span>今週の勝率</span>
              </div>
              {data.matchSummary.thisWeek.winRate !== null ? (
                <>
                  <div
                    className={`text-lg font-black font-mono ${
                      data.matchSummary.thisWeek.winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {Math.round(data.matchSummary.thisWeek.winRate)}%
                  </div>
                  <div className={`text-[11px] font-bold ${formatDiff(data.matchSummary.diff.winRate, 'pt').tone}`}>
                    {formatDiff(data.matchSummary.diff.winRate, 'pt').text}
                  </div>
                  <div className="text-[10px] text-zinc-500">分母は今週の{data.matchSummary.thisWeek.games}戦。色は緑＝50%以上／赤＝50%未満です。</div>
                  {data.matchSummary.thisWeek.winRate < 50 && (
                    <div className="text-[10px] text-amber-300/90 pt-0.5">
                      次アクション：連敗時は2戦区切りで休憩し、試合後タブで1敗ずつ振り返る
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-zinc-500">記録なし</div>
                  <div className="text-[11px] text-zinc-500">先週比: 記録なし</div>
                </>
              )}
            </div>

            {/* 平均KDA */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 space-y-1">
              <div className="text-[10px] font-bold text-zinc-400">今週の平均KDA</div>
              {data.matchSummary.thisWeek.avgKda !== null ? (
                <>
                  <div className="text-lg font-black font-mono text-white">
                    {data.matchSummary.thisWeek.avgKda.toFixed(2)}
                    {data.matchSummary.thisWeek.avgKills !== null && (
                      <span className="text-[11px] font-normal text-zinc-400 ml-1.5">
                        ({data.matchSummary.thisWeek.avgKills}/{data.matchSummary.thisWeek.avgDeaths}/{data.matchSummary.thisWeek.avgAssists})
                      </span>
                    )}
                  </div>
                  <div className={`text-[11px] font-bold ${formatDiff(data.matchSummary.diff.avgKda, '').tone}`}>
                    {formatDiff(data.matchSummary.diff.avgKda, '').text}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-zinc-500">記録なし</div>
                  <div className="text-[11px] text-zinc-500">先週比: 記録なし</div>
                </>
              )}
            </div>
          </div>

          {/* 1.5 行動改善トラッキング（LP以外の実力指標：平均デス先週比 ＆ 次戦ルール連動） */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-black text-amber-300">
                🎯 行動改善トラッキング（LP以外の実力指標）
              </div>
              {(() => {
                const thisD = data.matchSummary.thisWeek.avgDeaths;
                const lastD = data.matchSummary.lastWeek.avgDeaths;
                const deathDiff =
                  thisD !== null && lastD !== null ? Math.round((thisD - lastD) * 10) / 10 : null;
                return (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-zinc-300">
                      平均デス:{' '}
                      <b className="font-mono text-white">
                        {thisD !== null ? `${thisD.toFixed(1)}回` : '記録なし'}
                      </b>
                    </span>
                    {deathDiff !== null && (
                      <span
                        className={`font-bold text-[11px] ${
                          deathDiff < 0
                            ? 'text-emerald-400'
                            : deathDiff > 0
                              ? 'text-rose-400'
                              : 'text-zinc-400'
                        }`}
                      >
                        {deathDiff < 0
                          ? `先週比 ${deathDiff}回（デス減少・改善中）`
                          : deathDiff > 0
                            ? `先週比 +${deathDiff}回（被デス増・要注意 → 次戦は視界のない単独行動を控え、まず1デス減らす）`
                            : '先週比 ±0回'}
                      </span>
                    )}
                    {data.weeklyMissionStats && data.weeklyMissionStats.total > 0 && (
                      <span className="text-zinc-300">
                        課題達成:{' '}
                        <b className="font-mono text-emerald-300">
                          {data.weeklyMissionStats.achieved}/{data.weeklyMissionStats.total} ({data.weeklyMissionStats.rate}%)
                        </b>
                      </span>
                    )}
                    {data.weeklyReflectionStats && data.weeklyReflectionStats.count > 0 && (
                      <span className="text-zinc-300">
                        振り返り:{' '}
                        <b className="font-mono text-sky-300">{data.weeklyReflectionStats.count}件</b>
                        {data.weeklyReflectionStats.avgMental !== null && (
                          <span className="text-zinc-400 ml-1">
                            (平均メンタル {data.weeklyReflectionStats.avgMental}/5)
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                );
              })()}
              {activeRule && (
                <div className="text-[11px] text-amber-200/90 pt-0.5">
                  今の課題（次の試合）: <b>{activeRule.title}</b>（{activeRule.actionRule.slice(0, 60)}
                  {activeRule.actionRule.length > 60 ? '…' : ''}）
                </div>
              )}
            </div>
            <Link
              href="/pregame"
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-black transition"
            >
              <span>試合前の要点へ</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* 2. チャンピオン別成績 ＆ 3. ランク進捗（2カラム） */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* チャンピオン別 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5">
              <div className="text-xs font-black text-zinc-200">
                🏆 今週使ったチャンピオン別成績
              </div>
              {data.matchSummary.champions.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">記録なし（今週のソロキュー試合履歴がありません）</p>
              ) : (
                <div className="space-y-1.5">
                  {data.matchSummary.champions.map((c) => (
                    <div
                      key={c.champion}
                      className="flex items-center justify-between gap-2 rounded-lg bg-zinc-900/90 border border-zinc-800/80 px-3 py-1.5 text-xs"
                    >
                      <span className="font-bold text-white truncate">{getChampionJaName(c.champion)}</span>
                      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                        <span className="text-zinc-300">
                          {c.games}戦 ({c.wins}勝{c.losses}敗)
                        </span>
                        <span
                          className={`font-black w-12 text-right ${
                            c.winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {c.winRate.toFixed(0)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ランク進捗 & LP推移 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-3">
              <div className="text-xs font-black text-zinc-200 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>ランク進捗 ＆ 目標ランク（{formatRankJa(data.rankProgress.targetTierLabel)}）</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-zinc-900/90 border border-zinc-800 px-2.5 py-2">
                  <div className="text-[10px] text-zinc-400">現在ランク</div>
                  <div className="font-black text-white mt-0.5">
                    {data.rankProgress.currentRankLabel ? formatRankJa(data.rankProgress.currentRankLabel) : '記録なし'}
                  </div>
                </div>
                <div className="rounded-lg bg-zinc-900/90 border border-zinc-800 px-2.5 py-2">
                  <div className="text-[10px] text-zinc-400">今週のLP増減</div>
                  {data.rankProgress.weeklyLpDelta !== null ? (
                    <div
                      className={`font-black font-mono mt-0.5 ${
                        data.rankProgress.weeklyLpDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {data.rankProgress.weeklyLpDelta >= 0 ? '+' : ''}
                      {data.rankProgress.weeklyLpDelta} LP
                    </div>
                  ) : (
                    <div className="font-bold text-zinc-500 mt-0.5">記録なし</div>
                  )}
                </div>
              </div>

              {/* 目標までの残り & 到達見込み */}
              <div className="rounded-lg bg-zinc-900/90 border border-zinc-800 px-3 py-2 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-zinc-400">目標（{formatRankJa(data.rankProgress.targetTierLabel)}）まで:</span>
                  {data.rankProgress.remainingLp === null ? (
                    <span className="font-bold text-zinc-500">記録なし</span>
                  ) : data.rankProgress.remainingLp <= 0 ? (
                    <span className="font-black text-emerald-400">🎉 目標達成済！</span>
                  ) : (
                    <span className="font-black font-mono text-amber-300">
                      あと {data.rankProgress.remainingLp} LP
                    </span>
                  )}
                </div>
                {/* SPEC 73-129: 「あと◯LP」と到達見込みの計算根拠（達成率%の表示は無い） */}
                <p className="text-[10px] text-zinc-500 leading-relaxed">
                  根拠：「あと◯LP」は目標ランク（{formatRankJa(data.rankProgress.targetTierLabel)}）と現在ランクをLP換算（1ディビジョン＝100LP）した差です。到達見込みは、LP記録の最古日と最新日から出した1日あたりの平均の伸びで差を割った試算です。
                </p>
                {data.rankProgress.projection && !data.rankProgress.projection.reached && (
                  <div className="text-[11px] text-zinc-400">
                    {data.rankProgress.projection.days !== null && data.rankProgress.projection.reachDate ? (
                      <span>
                        到達見込み: 約 <strong className="text-white">{data.rankProgress.projection.days}日</strong>
                        （{data.rankProgress.projection.reachDate}頃 / 平均 +{data.rankProgress.projection.lpPerDay} LP/日）
                      </span>
                    ) : (
                      <span>到達見込み: 記録なし（上昇トレンドのLP履歴不足）</span>
                    )}
                  </div>
                )}
              </div>

              <WeeklyLpSparkline points={data.rankProgress.dailyPoints} />
            </div>
          </div>

          {/* 4. 今週の自動振り返り件数 & 試合後タブ導線 */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <FileText className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="text-zinc-300 font-bold">今週の自動振り返り（ソロ分）:</span>
              {(data.weeklySoloReviewsCount ?? 0) > 0 ? (
                <span className="font-black font-mono text-sky-300">
                  {data.weeklySoloReviewsCount}件
                </span>
              ) : (
                <span className="font-bold text-zinc-500">記録なし（0件）</span>
              )}
            </div>
            <Link
              href="/coach?tab=postgame"
              className="text-xs font-black text-amber-300 hover:text-amber-200 hover:underline flex items-center gap-1"
            >
              <span>試合後タブで読む</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <p className="text-[10px] text-zinc-500">
            ※ 本レポートは今週月〜日（日本時間）の同期済みソロキューのみ集計しています（フレックス戦は対象外）。
            上の総合診断（直近最大100戦）や連敗カード（直近最大20戦）とは集計期間が違うため、試合数・勝率が一致しないことがあります。
          </p>
        </div>
      ) : null}
    </section>
  );
}
