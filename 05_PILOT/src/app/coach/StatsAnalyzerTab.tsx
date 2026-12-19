'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, TrendingUp, Zap, Target, ChevronDown, ChevronUp } from 'lucide-react';
import { useCoachRiotId } from './riotIdContext';
import WeeklyReportCard from './_analyzer/WeeklyReportCard';
import GrowthAssessmentCard from './_analyzer/GrowthAssessmentCard';
import AnalyzerSearchPanel from './_analyzer/AnalyzerSearchPanel';
import WelcomeGuide from './_analyzer/WelcomeGuide';
import ReportHeader from './_analyzer/ReportHeader';
import TargetGapCard from './_analyzer/TargetGapCard';
import ReportTabNav from './_analyzer/ReportTabNav';
import OverviewTab from './_analyzer/OverviewTab';
import ChampionsTab from './_analyzer/ChampionsTab';
import SessionTab from './_analyzer/SessionTab';
import PsychologyTab from './_analyzer/PsychologyTab';
import PlayRecommendationCard from './PlayRecommendationCard';
import TimingHeatmapCard from './TimingHeatmapCard';
import RankGoalCard from './RankGoalCard';
import { formatRankJa } from '@/lib/rankDisplay';
import { aggregateEnemyJgMatchups } from '@/lib/matchupJgStats';
import { buildObjectiveConversionTrend } from '@/lib/objectiveConversion';

// スタッツ分析タブ。2026-10-08: 04 の外部分析（/analyzer）をそのまま移植した。
// それまでの 05 版はスキル指数・チャンピオン戦績表・連戦疲労の3つだけの簡易版だった。
// 計算は /api/analyzer/deep-intel（04 と同じ lib/sessionAnalyticsCalculator.ts）。画面部品は ./_analyzer/（04 と同じ）。
// 04 との違い: 検索欄にコーチ画面で保存した自分の Riot ID を最初から入れる。2人比較モードは 05 に比較 API が無いため移していない。
const RECENT_KEY = 'lol_analyzer_recent_searches';

export default function StatsAnalyzerTab() {
  const { riotId } = useCoachRiotId();
  const [summonerInput, setSummonerInput] = useState('');
  const [targetTier, setTargetTier] = useState<string>('Emerald IV');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<'overview' | 'champions' | 'session' | 'psychology'>('overview');
  const [selectedChampId, setSelectedChampId] = useState<string>('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [showExtras, setShowExtras] = useState(false);
  const autoRanForId = useRef<string>('');

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      if (Array.isArray(saved)) setRecentSearches(saved);
    } catch {
      // 端末保存が使えなくても検索はできる
    }
  }, []);

  // SPEC 53: 保存済みの自分の Riot ID があれば、初期表示から自動で解析を実行する（空表示にしない）
  useEffect(() => {
    if (riotId && riotId.includes('#') && autoRanForId.current !== riotId) {
      autoRanForId.current = riotId;
      setSummonerInput(riotId);
      handleRunAnalysis(riotId);
    }
  }, [riotId]);

  const writeRecents = (list: string[]) => {
    setRecentSearches(list);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* 保存できなくても続行 */ }
  };
  const saveRecentSearch = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    writeRecents([trimmed, ...recentSearches.filter((s) => s.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8));
  };
  const removeRecentSearch = (e: React.MouseEvent, target: string) => {
    e.stopPropagation();
    writeRecents(recentSearches.filter((s) => s !== target));
  };
  const clearAllRecents = () => writeRecents([]);

  const handleRunAnalysis = async (targetRawInput?: string, targetT?: string) => {
    const raw = targetRawInput !== undefined ? targetRawInput : summonerInput;
    const parts = raw.trim().split('#');
    const name = parts[0]?.trim() || '';
    const tag = parts[1]?.trim() || 'JP1';
    const tier = targetT !== undefined ? targetT : targetTier;
    if (!name) return;

    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/analyzer/deep-intel', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameName: name, tagLine: tag, targetTier: tier }),
      });
      const text = await res.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 504 || res.status === 408
            ? 'サーバーがタイムアウトしました。もう一度実行してください。'
            : `サーバー通信エラー (${res.status}): しばらく待ってから再試行してください。`
        );
      }
      if (!res.ok || !data.success) throw new Error(data.error || '解析に失敗しました');

      setReport(data.report);
      saveRecentSearch(`${name}#${tag}`);
      if (data.report?.championProfiles?.length > 0) setSelectedChampId(data.report.championProfiles[0].id);
    } catch (err: any) {
      setError(err.message || 'データ解析の取得中にエラーが発生しました');
    } finally {
      setLoading(false);
    }
  };

  const selectedChampion =
    report?.championProfiles?.find((c: any) => c.id === selectedChampId) || report?.championProfiles?.[0];

  return (
    <div className="space-y-5">
      {/* SPEC 54: スタッツ分析タブ冒頭の「読む順」ガイド */}
      <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-amber-300">読む順：</strong>① 目標ランクを選んで解析 → ② 総合診断サマリー（結論）を確認 → ③ 下の週間レポートで推移をチェック
        </span>
        {report && !loading && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 shrink-0">
            解析済み
            {report.generatedAt
              ? `（${new Date(report.generatedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}時点）`
              : ''}
          </span>
        )}
      </div>

      {/* SPEC 53: 解析本体を週間サマリーより上に配置 */}
      <AnalyzerSearchPanel
        targetTier={targetTier} setTargetTier={setTargetTier} summonerInput={summonerInput} setSummonerInput={setSummonerInput}
        loading={loading} hasReport={Boolean(report)} handleRunAnalysis={handleRunAnalysis} recentSearches={recentSearches}
        removeRecentSearch={removeRecentSearch} clearAllRecents={clearAllRecents}
      />

      {error && (
        <div className="p-4 bg-danger-50 border border-danger-edge-soft text-danger-800 rounded-2xl text-xs font-bold flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <WelcomeGuide
        report={report} targetTier={targetTier} setSummonerInput={setSummonerInput} loading={loading}
        handleRunAnalysis={handleRunAnalysis} recentSearches={recentSearches} error={error}
      />

      {report && (
        <div className="space-y-6 animate-in fade-in">
          {/* 🎯 結論の要約（強み・最大のボトルネック・次にやること） */}
          {(() => {
            const gap = report.sessionAnalytics?.targetRankGap;
            const radar = report.radarData || [];

            // 強みとボトルの抽出
            let strengthText = 'キル関与とチーム戦闘への参加率が高く、集団戦での存在感を発揮しています。';
            let bottleneckText = '中盤以降の不必要なデスと視界管理に課題があります。';
            let nextActionText = 'オブジェクト発生1分前の先行視界確保と、孤立デスを減らすレーン管理を意識しましょう。';

            if (gap) {
              const passedItems: string[] = [];
              const failedItems: string[] = [];
              if (gap.gaps.deathsDiff?.passed) passedItems.push('低平均デス'); else failedItems.push('平均デスの多さ');
              if (gap.gaps.csDiff?.passed) passedItems.push('安定した分間CS'); else failedItems.push('分間CSの伸び悩み');
              if (gap.gaps.kpDiff?.passed) passedItems.push('高いキル関与率'); else failedItems.push('キル関与率の低さ');
              if (gap.gaps.visionDiff?.passed) passedItems.push('積極的な視界確保'); else failedItems.push('分間視界スコア');

              if (passedItems.length > 0) {
                strengthText = `${formatRankJa(gap.benchmark.tierName)}基準を上回る「${passedItems.join('・')}」が現在の最大の武器です。`;
              }
              if (failedItems.length > 0) {
                bottleneckText = `昇格に向けた最大のボトルネックは「${failedItems[0]}」です（実測値が目標平均を下回っています）。`;
                if (failedItems[0].includes('デス')) {
                  nextActionText = '視界のないエリアでの単独ファームを自重し、まずは平均デスを1試合あたり1回減らすことを最優先課題にしましょう。';
                } else if (failedItems[0].includes('CS')) {
                  nextActionText = '中盤のローテーション時にサイドレーンの2ウェーブを確実に回収し、分間CS 7.0+ を維持しましょう。';
                } else if (failedItems[0].includes('視界')) {
                  nextActionText = '毎リコールでコントロールワードを1本購入し、敵JGの侵入ルートに常時視界を置きましょう。';
                } else {
                  nextActionText = '味方JGのアクションに合わせて寄りを1手早くし、オブジェクト前の戦闘参加率を高めましょう。';
                }
              }
            }

            return (
              <div className="p-5 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-900/90 to-amber-950/20 border border-amber-500/40 shadow-lg space-y-3">
                <div className="flex items-center gap-2 border-b border-zinc-800 pb-2.5">
                  <Target className="w-5 h-5 text-amber-400" />
                  <h3 className="text-sm font-black text-white tracking-wide">
                    総合診断サマリー（AIコーチの結論）
                  </h3>
                  {gap && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800/60 ml-auto">
                      目標 {formatRankJa(gap.benchmark.tierName)} 適合度: {gap.passedCount}/{gap.totalCount} 項目クリア
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-zinc-950/70 border border-emerald-900/40 space-y-1">
                    <span className="font-bold text-emerald-400 flex items-center gap-1 text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 最大の強み
                    </span>
                    <p className="text-zinc-300 text-[11px] leading-relaxed">{strengthText}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950/70 border border-rose-900/40 space-y-1">
                    <span className="font-bold text-rose-400 flex items-center gap-1 text-[11px]">
                      <AlertTriangle className="w-3.5 h-3.5" /> 最大のボトルネック
                    </span>
                    <p className="text-zinc-300 text-[11px] leading-relaxed">{bottleneckText}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950/70 border border-amber-900/40 space-y-1">
                    <span className="font-bold text-amber-400 flex items-center gap-1 text-[11px]">
                      <Zap className="w-3.5 h-3.5" /> 次にやること
                    </span>
                    <p className="text-zinc-300 text-[11px] leading-relaxed">{nextActionText}</p>
                  </div>
                </div>

                {/* SPEC 55: 30/30/40ルールの心構え表示（断定分類せず心構えの一文のみ） */}
                <p className="text-[11px] text-zinc-400 pt-2 border-t border-zinc-800/80 leading-relaxed">
                  心構え（30/30/40ルール）：ソロキューはおおよそ30%が自分の出来に関わらず勝ち、30%が不可抗力で負け、残りの40%が自分の判断と実力で結果が変わると言われます。1試合の勝敗に振り回されず、動かせる40%の再現性を積み上げましょう。
                </p>
              </div>
            );
          })()}

          {/* SPEC 55: 成長判定（効果量 / 直近10試合 vs その前10試合）＋ キル後オブジェクト接続率 */}
          <GrowthAssessmentCard
            growth={report.growthAssessment}
            objectiveConversion={report.objectiveConversion}
          />

          {/* 対面JG別勝率・序盤被キル率 & オブジェクト接続率推移 */}
          {(() => {
            const jgSamples = Array.isArray(report.recentMatches)
              ? report.recentMatches.map((m: any, idx: number) => ({
                  matchId: String(m.matchId || idx),
                  enemyJgChampion: m.enemyJgChampion || m.enemyChampion || null,
                  isWin: Boolean(m.win),
                  earlyDeaths15m: Number(m.earlyDeaths15m ?? 0),
                  earlyKilledByEnemyJg15m: Number(m.earlyKilledByEnemyJg15m ?? 0),
                  goldDiff15m: typeof m.goldDiff15m === 'number' ? m.goldDiff15m : null,
                }))
              : [];
            const jgReport = aggregateEnemyJgMatchups(jgSamples);
            const objTrend = buildObjectiveConversionTrend(
              report.objectiveConversion
                ? [{ matchId: 'recent', result: report.objectiveConversion }]
                : [],
              35,
              10,
            );
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-1.5">
                  <h4 className="text-xs font-black text-zinc-200">対面JG別戦績・序盤被キル率</h4>
                  <p className="text-[11px] text-zinc-400">{jgReport.summaryLine}</p>
                  {jgReport.hasData && (
                    <ul className="space-y-1 text-[11px] text-zinc-300">
                      {jgReport.stats.slice(0, 4).map((s) => (
                        <li key={s.enemyChampion}>{s.summaryLine}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-1.5">
                  <h4 className="text-xs font-black text-zinc-200">オブジェクト接続率推移（目標35%）</h4>
                  <p className="text-[11px] text-zinc-300">{objTrend.summaryLine}</p>
                </div>
              </div>
            );
          })()}

          {/* セクション切替（画面上部固定 sticky でスクロール不要） */}
          <div className="sticky top-20 z-20 bg-zinc-900/95 backdrop-blur-md p-2 rounded-2xl border border-zinc-800 shadow-xl">
            <ReportTabNav activeTab={activeTab} setActiveTab={setActiveTab} />
          </div>

          <ReportHeader report={report} targetTier={targetTier} />
          <TargetGapCard report={report} targetTier={targetTier} />
          {activeTab === 'overview' && <OverviewTab report={report} targetTier={targetTier} />}
          {activeTab === 'champions' && selectedChampion && (
            <ChampionsTab report={report} selectedChampion={selectedChampion} setSelectedChampId={setSelectedChampId} />
          )}
          {activeTab === 'session' && report.sessionAnalytics && <SessionTab report={report} />}
          {activeTab === 'psychology' && report.sessionAnalytics?.playstyleMbti && <PsychologyTab report={report} />}
        </div>
      )}

      {/* 週間サマリー（解析本体の下へ配置） */}
      <WeeklyReportCard riotId={riotId} />

      {/* SPEC 53: 試合前から移管した補助分析（時間帯ヒートマップ・ランク目標・次戦判定）を折りたたみ収容 */}
      {riotId && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <button
            type="button"
            onClick={() => setShowExtras((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-4 py-3 text-xs font-black text-zinc-200 cursor-pointer"
          >
            <span>補助分析（次戦判定・曜日×時間帯ヒートマップ・ランク目標）</span>
            {showExtras ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
          </button>
          {showExtras && (
            <div className="px-4 pb-4 space-y-4 border-t border-zinc-800/80 pt-3">
              <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 space-y-2">
                <h4 className="text-xs font-black text-zinc-200">次の試合に行くべきか</h4>
                <PlayRecommendationCard riotId={riotId} />
              </div>
              <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 space-y-2">
                <h4 className="text-xs font-black text-zinc-200">曜日×時間帯 勝率ヒートマップ</h4>
                <TimingHeatmapCard riotId={riotId} />
              </div>
              <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 space-y-2">
                <h4 className="text-xs font-black text-zinc-200">ランク目標と到達見込み</h4>
                <RankGoalCard riotId={riotId} />
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
