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
import LossStreakStatsCard from './LossStreakStatsCard';
import { formatRankJa } from '@/lib/rankDisplay';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { aggregateEnemyJgMatchups } from '@/lib/matchupJgStats';
import { buildObjectiveConversionTrend } from '@/lib/objectiveConversion';
import { buildDeathQualityTrend } from '@/lib/coachReviewGrounding';
import { buildVisionBreakdownTrend } from '@/lib/visionTarget';

// 成績の分析タブ。2026-10-08: 04 の外部分析（/analyzer）をそのまま移植した。
// それまでの 05 版はスキル指数・チャンピオン戦績表・連戦疲労の3つだけの簡易版だった。
// 計算は /api/analyzer/deep-intel（04 と同じ lib/sessionAnalyticsCalculator.ts）。画面部品は ./_analyzer/（04 と同じ）。
// 04 との違い: 検索欄にコーチ画面で保存した自分の Riot ID を最初から入れる。2人比較モードは 05 に比較 API が無いため移していない。
const RECENT_KEY = 'lol_analyzer_recent_searches';

export default function StatsAnalyzerTab() {
  const { riotId } = useCoachRiotId();
  const [summonerInput, setSummonerInput] = useState('');
  // SPEC 68 (130): 目標ランクは保存済み値（ktm_settings）を正とし、設定入口は補助分析のランク目標カード1か所。
  const [targetTier, setTargetTier] = useState<string>('Emerald IV');
  const [targetTierLoaded, setTargetTierLoaded] = useState(false);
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

  // SPEC 68 (130): 保存済みの目標ランクを読み、解析の比較基準に使う（取得失敗時は既定値のまま進める）
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/coach/target-tier', { credentials: 'include' });
        const json = await res.json();
        if (json.targetTier) setTargetTier(json.targetTier);
      } catch {
        // 読めなくても既定値で解析できる
      } finally {
        setTargetTierLoaded(true);
      }
    })();
  }, []);

  const openRankGoalSettings = () => {
    setShowExtras(true);
    window.setTimeout(() => {
      document.getElementById('rank-goal-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  // 他の場所（試合前カード等）の導線から #rank-goal-settings で来たら補助分析を開いて設定場所へ寄せる
  useEffect(() => {
    if (window.location.hash === '#rank-goal-settings') openRankGoalSettings();
  }, []);

  // SPEC 53: 保存済みの自分の Riot ID があれば、初期表示から自動で解析を実行する（空表示にしない）
  // SPEC 68 (130): 保存済み目標ランクの読込後に実行し、比較基準が保存値と食い違わないようにする
  useEffect(() => {
    if (targetTierLoaded && riotId && riotId.includes('#') && autoRanForId.current !== riotId) {
      autoRanForId.current = riotId;
      setSummonerInput(riotId);
      handleRunAnalysis(riotId);
    }
  }, [riotId, targetTierLoaded]);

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
    } catch {
      // SPEC 73: 生の例外文は画面に出さない
      setError('解析に失敗しました。Riot ID（名前#タグ）を確認し、時間をおいて再度お試しください。');
    } finally {
      setLoading(false);
    }
  };

  const selectedChampion =
    report?.championProfiles?.find((c: any) => c.id === selectedChampId) || report?.championProfiles?.[0];

  return (
    <div className="space-y-5">
      {/* SPEC 54: 成績の分析タブ冒頭の「読む順」ガイド */}
      <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-amber-300">読む順：</strong>① 目標ランク（変更は下の補助分析「ランク目標と到達見込み」）で解析 → ② 総合診断サマリー（結論）を確認 → ③ 下の週間レポートで推移をチェック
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

      {/* SPEC 73-120/24: 数字の母数・期間の定義（カードごとに集計範囲が違うため、勝率等が一致しない理由を明記） */}
      <details className="px-3.5 py-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800 text-[11px] text-zinc-400 leading-relaxed">
        <summary className="cursor-pointer font-bold text-zinc-300 select-none">数字の集計範囲・指標の読み方を開く（カードごとに期間が違うため試合数・勝率は一致しないことがあります）</summary>
        <div className="space-y-1 pt-2">
        <p>
          <strong className="text-zinc-200">数字の集計範囲（期間）：</strong>
          総合診断＝直近最大100戦のソロキュー（日付の区切りなし。ソロ履歴が無い場合のみ全キュー最大30戦）
          {report?.summoner?.sampleMatchesCount != null && (
            <>で、今回の解析対象は<strong className="text-zinc-200">{report.summoner.sampleMatchesCount}試合</strong></>
          )}
          ／成長判定＝直近10試合とその前10試合／推移グラフ＝デスの質・オブジェクト接続率は直近最大5試合のタイムライン、視界内訳は直近最大10試合、対面JG別は解析対象全体／
          連敗カードの「直近◯戦」＝直近最大20戦、連敗別勝率＝同期済みソロ履歴全体／
          週間レポート＝今週月〜日（日本時間）にプレイした同期済みソロキュー全試合（先週比は前週月〜日）。
          集計範囲が違うため、カード間で試合数・勝率が一致しないことがあります。
        </p>
        <p>
          <strong className="text-zinc-200">指標の読み方：</strong>
          勝率＝勝ち試合÷対象試合数／KDA＝（キル＋アシスト）÷デス／分間CS＝CS合計÷試合時間（分）／
          キル関与率＝各試合の（キル＋アシスト）÷味方キル数の平均／分間視界スコア＝視界スコア合計÷試合時間（分）。
          母数が小さい（目安として10試合未満）指標は、1試合の結果で大きく振れるため参考程度に読んでください。各カードの試合数が母数です。
        </p>
        </div>
      </details>

      {/* SPEC 53: 解析本体を週間サマリーより上に配置 */}
      <AnalyzerSearchPanel
        targetTier={targetTier} onOpenRankGoalSettings={openRankGoalSettings} summonerInput={summonerInput} setSummonerInput={setSummonerInput}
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
          {/* SPEC 68 (119): 結論（強み・ボトルネック・次にやること）はこの総合診断サマリー＋詳細の1か所に集約。
              以前 OverviewTab 下部にも再掲されていた AI総合診断の詳細はここへ移した。 */}
          <div id="analyzer-conclusion" className="space-y-3 scroll-mt-24">
          {/* 🎯 結論の要約（強み・最大のボトルネック・次にやること） */}
          {(() => {
            const gap = report.sessionAnalytics?.targetRankGap;
            const sampleMatchesCount =
              typeof report.summoner?.sampleMatchesCount === 'number'
                ? report.summoner.sampleMatchesCount
                : Array.isArray(report.recentMatches)
                  ? report.recentMatches.length
                  : null;

            // SPEC 67 (118): 比較基準（目標ランク実測平均）が無い／試合データが無い時は
            // 定型文を「AIコーチの結論」として出さず、データ不足であることを明示する。
            if (!gap) {
              return (
                <div className="p-5 rounded-2xl bg-zinc-900/90 border border-zinc-700 shadow-lg space-y-3">
                  <div className="flex items-center gap-2 border-b border-zinc-800 pb-2.5">
                    <Target className="w-5 h-5 text-zinc-400" />
                    <h3 className="text-sm font-black text-white tracking-wide">
                      総合診断サマリー（データ不足のため結論なし）
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 ml-auto">
                      データ不足
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    データ不足のため、AIコーチの結論（最大の強み・最大のボトルネック・次にやること）は出せません。
                    {sampleMatchesCount === 0
                      ? '解析対象の試合データが0試合です。試合をプレイしてから、もう一度解析してください。'
                      : sampleMatchesCount !== null
                        ? `解析対象は${sampleMatchesCount}試合ありますが、目標ランク【${formatRankJa(targetTier)}】・同ロールの実測平均（比較基準）がまだ収集中のため、強み・ボトルネックを判定できません。比較基準が集まると表示されます（毎日自動で収集しています）。`
                        : `目標ランク【${formatRankJa(targetTier)}】・同ロールの実測平均（比較基準）がまだ収集中のため、強み・ボトルネックを判定できません。比較基準が集まると表示されます（毎日自動で収集しています）。`}
                  </p>
                  {/* SPEC 55: 30/30/40ルールの心構え表示（断定分類せず心構えの一文のみ） */}
                  <p className="text-[11px] text-zinc-400 pt-2 border-t border-zinc-800/80 leading-relaxed">
                    心構え（30/30/40ルール）：ソロキューはおおよそ30%が自分の出来に関わらず勝ち、30%が不可抗力で負け、残りの40%が自分の判断と実力で結果が変わると言われます。1試合の勝敗に振り回されず、動かせる40%の再現性を積み上げましょう。
                  </p>
                </div>
              );
            }

            // 強みとボトルの抽出（実測比較の結果だけから組み立てる。定型文で埋めない）
            // SPEC 80: SUPでは分間CSをボトルネック候補から外し、僅差は「平均並み」として断定しない
            const roleUpper = String(report.summoner?.role || '').toUpperCase();
            const isSupportRole = roleUpper === 'UTILITY' || roleUpper === 'SUPPORT';
            const passedItems: string[] = [];
            const failedItems: string[] = [];
            const evenItems: string[] = [];
            const classify = (diff: number | undefined, passed: boolean | undefined, threshold: number, good: string, bad: string, even: string) => {
              if (typeof diff === 'number' && Math.abs(diff) <= threshold) { evenItems.push(even); return; }
              if (passed) passedItems.push(good); else failedItems.push(bad);
            };
            classify(gap.gaps.deathsDiff?.value, gap.gaps.deathsDiff?.passed, 0.3, '低平均デス', '平均デスの多さ', '平均デスは平均並み');
            if (!isSupportRole) {
              classify(gap.gaps.csDiff?.value, gap.gaps.csDiff?.passed, 0.3, '安定した分間CS', '分間CSの伸び悩み', '分間CSは平均並み');
            }
            classify(gap.gaps.kpDiff?.value, gap.gaps.kpDiff?.passed, 2, '高いキル関与率', 'キル関与率の低さ', 'キル関与率は平均並み');
            classify(gap.gaps.visionDiff?.value, gap.gaps.visionDiff?.passed, 0.1, '積極的な視界確保', '分間視界スコア', '分間視界スコアは平均並み');

            const strengthText = passedItems.length > 0
              ? `${formatRankJa(gap.benchmark.tierName)}基準を上回る「${passedItems.join('・')}」が現在の最大の武器です。${evenItems.length > 0 ? `（${evenItems.join('・')}）` : ''}`
              : evenItems.length > 0
                ? `平均を明確に上回る項目はまだありません（${evenItems.join('・')}）。まずは下のボトルネックを1つずつ平均水準へ近づけましょう。`
                : `${formatRankJa(gap.benchmark.tierName)}平均を上回る項目はまだありません（${gap.totalCount}項目中0項目）。まずは下のボトルネックを1つずつ平均水準へ近づけましょう。`;

            let bottleneckText: string;
            let nextActionText: string;
            if (failedItems.length > 0) {
              bottleneckText = `昇格に向けた最大のボトルネックは「${failedItems[0]}」です（実測値が目標平均を下回っています）。`;
              if (failedItems[0].includes('デス')) {
                nextActionText = '視界のないエリアでの単独ファームを自重し、まずは平均デスを1試合あたり1回減らすことを最優先課題にしましょう。';
              } else if (failedItems[0].includes('CS')) {
                nextActionText = isSupportRole
                  ? 'CSはADCに譲り、視界確保とロームのタイミングを優先しましょう。'
                  : '中盤のローテーション時にサイドレーンの2ウェーブを確実に回収し、分間CS 7.0+ を維持しましょう。';
              } else if (failedItems[0].includes('視界')) {
                nextActionText = '毎リコールでコントロールワードを1本購入し、敵JGの侵入ルートに常時視界を置きましょう。';
              } else {
                nextActionText = '味方JGのアクションに合わせて寄りを1手早くし、オブジェクト前の戦闘参加率を高めましょう。';
              }
            } else {
              bottleneckText = `目標平均を下回る項目はありません（${gap.totalCount}項目とも${formatRankJa(gap.benchmark.tierName)}平均以上です）。`;
              nextActionText = '現在の水準を維持しながら、試合ごとの振り返りで再現性を高めましょう。';
            }

            return (
              <div className="p-5 rounded-2xl bg-gradient-to-r from-zinc-900 via-zinc-900/90 to-amber-950/20 border border-amber-500/40 shadow-lg space-y-3">
                <div className="flex items-center gap-2 border-b border-zinc-800 pb-2.5">
                  <Target className="w-5 h-5 text-amber-400" />
                  <h3 className="text-sm font-black text-white tracking-wide">
                    総合診断サマリー（AIコーチの結論）
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800/60 ml-auto">
                    目標 {formatRankJa(gap.benchmark.tierName)} 適合度: {gap.passedCount}/{gap.totalCount} 項目クリア
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  根拠：{sampleMatchesCount !== null ? `直近${sampleMatchesCount}試合（日付の区切りなし・最大100戦）の実測平均` : '実測平均'}と、
                  目標ランク【{formatRankJa(gap.benchmark.tierName)}】・同ロールの実測平均（直近30日・{gap.benchmark.sampleCount}試合分{gap.lowSample ? '・試合数が少ないため参考値' : ''}）との比較です。
                  比べているのは平均デス・分間CS・キル関与率・分間視界スコアの{gap.totalCount}項目で、「適合度」はそのうち平均以上だった項目数（{gap.passedCount}/{gap.totalCount}）です。
                  {sampleMatchesCount !== null && sampleMatchesCount < 10 && '解析対象が10試合未満のため、結論は参考程度に読んでください。'}
                </p>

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

          {/* SPEC 73-116: 結論の詳細は正本（上の総合診断サマリー）と重なるため再掲として折りたたむ。情報は落とさない */}
          {report.analysis && (report.analysis.strengths?.length > 0 || report.analysis.coreBottleNeck || report.analysis.actionPlan) && (
            <details className="p-5 rounded-2xl bg-zinc-900/90 border border-zinc-800 shadow-lg">
              <summary className="cursor-pointer flex items-center gap-2 flex-wrap select-none">
                <h3 className="text-sm font-black text-white tracking-wide inline">結論の詳細（AI総合診断・再掲）</h3>
                <span className="text-[10px] text-zinc-400">
                  結論は上の総合診断サマリーが正本で、ここはその根拠の詳細です（クリックで開閉）。
                  {!report.sessionAnalytics?.targetRankGap && '比較基準が不足しているため、以下は参考表示です。'}
                </span>
              </summary>
              <div className="pt-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-emerald-900/40 space-y-1.5">
                  <span className="font-bold text-emerald-400 text-[11px]">🌟 実測データから導かれた「3大強み」</span>
                  <ul className="space-y-1.5">
                    {report.analysis.strengths?.map((st: string, idx: number) => (
                      <li key={idx} className="flex items-start gap-1.5 text-zinc-300 text-[11px] leading-relaxed">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{localizeCoachText(st)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-rose-900/40 space-y-1.5">
                  <span className="font-bold text-rose-400 text-[11px]">⚠️ 【{formatRankJa(targetTier)}】到達を阻む最大のボトルネック（詳細）</span>
                  <p className="text-zinc-300 text-[11px] leading-relaxed">{localizeCoachText(report.analysis.coreBottleNeck || '')}</p>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-amber-900/40 space-y-1.5">
                  <span className="font-bold text-amber-400 text-[11px]">✨ 【{formatRankJa(targetTier)}】昇格への決定版アクション（詳細）</span>
                  <p className="text-zinc-300 text-[11px] leading-relaxed">{localizeCoachText(report.analysis.actionPlan || '')}</p>
                  {report.analysis.goldenDeepWard && (
                    <div className="pt-2 border-t border-zinc-800 text-[11px] text-zinc-400 space-y-1">
                      <div className="font-bold text-zinc-200">📍 推奨: {report.analysis.goldenDeepWard.spot}</div>
                      <div>⏰ {report.analysis.goldenDeepWard.timing}</div>
                      <div>{report.analysis.goldenDeepWard.reason}</div>
                    </div>
                  )}
                </div>
              </div>
              </div>
            </details>
          )}
          </div>

          {/* SPEC 55: 成長判定（効果量 / 直近10試合 vs その前10試合）＋ キル後オブジェクト接続率 */}
          <GrowthAssessmentCard
            growth={report.growthAssessment}
            objectiveConversion={report.objectiveConversion}
          />

          {/* 推移グラフ（デスの質・オブジェクト接続率・対面JG別） */}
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
              Array.isArray(report.objectiveConversionMatches) && report.objectiveConversionMatches.length > 0
                ? report.objectiveConversionMatches
                : report.objectiveConversion
                  ? [{ matchId: 'recent', result: report.objectiveConversion }]
                  : [],
              35,
              10,
            );
            const deathTrend = buildDeathQualityTrend(
              Array.isArray(report.deathQualityMatches) ? report.deathQualityMatches : [],
            );
            const visionTrend = buildVisionBreakdownTrend(
              Array.isArray(report.visionBreakdownMatches) ? report.visionBreakdownMatches : [],
            );
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 1. デスの質 推移グラフ */}
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-100">デスの質（推移）</h4>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      !deathTrend.hasData || deathTrend.isolatedRatePct == null
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : deathTrend.isolatedRatePct <= 25
                          ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/60'
                          : 'bg-rose-950/40 text-rose-300 border-rose-700/60'
                    }`}>
                      {deathTrend.hasData && deathTrend.isolatedRatePct != null ? `孤立率 ${deathTrend.isolatedRatePct}%` : 'データなし'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-200">{deathTrend.summaryLine}</p>
                  <p className="text-[10px] text-slate-400 leading-relaxed">棒1本＝1試合（左が最新）。高さ＝孤立デス＋連続デス（150秒以内）の回数。色は緑＝0回／黄＝1〜2回／赤＝3回以上で、低いほど良い指標です。対象は直近最大5試合です。</p>
                  {deathTrend.hasData && deathTrend.entries.length > 0 && (
                    <div className="flex items-end gap-1.5 h-16 pt-2">
                      {deathTrend.entries.map((pt, i) => {
                        const badCount = pt.isolatedDeaths + pt.consecutiveDeaths150s;
                        const heightPct = Math.min(100, Math.max(15, badCount * 25));
                        const barColor = badCount === 0 ? 'bg-emerald-500' : badCount <= 2 ? 'bg-amber-500' : 'bg-rose-500';
                        return (
                          <div key={pt.matchId || i} className="flex-1 flex flex-col items-center gap-1" title={`孤立:${pt.isolatedDeaths} 連続:${pt.consecutiveDeaths150s}`}>
                            <div className="w-full bg-slate-800 rounded-t h-12 flex items-end overflow-hidden">
                              <div className={`w-full ${barColor} rounded-t`} style={{ height: `${heightPct}%` }} />
                            </div>
                            <span className="text-[9px] text-slate-400">{i === 0 ? '最新' : `${i}戦前`}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. オブジェクト接続率 推移グラフ */}
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-100">オブジェクト接続率（目標35%）</h4>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      !objTrend.hasData
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : (objTrend.overallRate ?? 0) >= 35
                          ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/60'
                          : 'bg-amber-950/40 text-amber-300 border-amber-700/60'
                    }`}>
                      {objTrend.hasData && objTrend.overallRate != null ? `最新 ${objTrend.overallRate}%` : 'データなし'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-200">{objTrend.summaryLine}</p>
                  <p className="text-[10px] text-slate-400 leading-relaxed">棒1本＝1試合（左が最新）、高さと下の数字＝その試合の接続率（%）。色は緑＝目標35%以上／黄＝20〜34%／赤＝20%未満で、高いほど良い指標です。対象は直近最大5試合です。</p>
                  {objTrend.hasData && objTrend.entries.length > 0 && (
                    <div className="flex items-end gap-1.5 h-16 pt-2">
                      {objTrend.entries.map((pt, i) => {
                        const rate = pt.conversionRate ?? 0;
                        const heightPct = Math.min(100, Math.max(12, rate));
                        const barColor = rate >= 35 ? 'bg-emerald-500' : rate >= 20 ? 'bg-amber-500' : 'bg-rose-500';
                        return (
                          <div key={pt.matchId || i} className="flex-1 flex flex-col items-center gap-1" title={`${rate}%`}>
                            <div className="w-full bg-slate-800 rounded-t h-12 flex items-end overflow-hidden">
                              <div className={`w-full ${barColor} rounded-t`} style={{ height: `${heightPct}%` }} />
                            </div>
                            <span className="text-[9px] text-slate-400">{rate}%</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 3. 対面JG別 勝率グラフ */}
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-100">対面JG別 勝率・序盤被キル</h4>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                      {jgReport.hasData ? `${jgReport.stats.length}体` : 'データなし'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-200">{jgReport.summaryLine}</p>
                  <p className="text-[10px] text-slate-400 leading-relaxed">横棒の長さ＝その敵JGとの対戦勝率（%、右の勝敗数が母数）。色は緑＝55%以上／黄＝45〜54%／赤＝45%未満です。対戦数が少ない相手は1試合で大きく振れます。</p>
                  {jgReport.hasData && (
                    <div className="space-y-1.5 pt-1">
                      {jgReport.stats.slice(0, 4).map((s) => {
                        const barColor = s.winRate >= 55 ? 'bg-emerald-500' : s.winRate >= 45 ? 'bg-amber-500' : 'bg-rose-500';
                        return (
                          <div key={s.enemyChampion} className="space-y-0.5 text-[11px]">
                            <div className="flex justify-between text-slate-300">
                              <span className="font-bold">{s.enemyChampion}</span>
                              <span>{s.winRate}% ({s.wins}勝{s.losses}敗)</span>
                            </div>
                            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                              <div className={`h-full ${barColor} rounded-full`} style={{ width: `${Math.max(8, s.winRate)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 4. 視界内訳 推移グラフ */}
                <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-100">視界内訳（推移）</h4>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      !visionTrend.hasData || visionTrend.avgVisionPerMin == null
                        ? 'bg-slate-800 text-slate-400 border-slate-700'
                        : visionTrend.avgVisionPerMin >= 1.0
                          ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/60'
                          : 'bg-amber-950/40 text-amber-300 border-amber-700/60'
                    }`}>
                      {visionTrend.hasData && visionTrend.avgVisionPerMin != null ? `平均 ${visionTrend.avgVisionPerMin}/分` : 'データなし'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-200">{visionTrend.summaryLine}</p>
                  <p className="text-[10px] text-slate-400 leading-relaxed">棒1本＝1試合（左が最新）、高さと下の数字＝分間視界スコア。色は緑＝1.0/分以上／黄＝0.7〜0.99/分／赤＝0.7/分未満で、高いほど良い指標です。対象は直近最大10試合です。</p>
                  {visionTrend.hasData && visionTrend.entries.length > 0 && (
                    <div className="flex items-end gap-1.5 h-16 pt-2">
                      {visionTrend.entries.map((pt, i) => {
                        const heightPct = Math.min(100, Math.max(12, Math.round(pt.visionPerMin * 50)));
                        const barColor = pt.visionPerMin >= 1.0 ? 'bg-emerald-500' : pt.visionPerMin >= 0.7 ? 'bg-amber-500' : 'bg-rose-500';
                        return (
                          <div key={pt.matchId || i} className="flex-1 flex flex-col items-center gap-1" title={`${pt.visionPerMin}/分 (設置:${pt.wardsPlaced} 破壊:${pt.wardsKilled} ピンク:${pt.controlWardsBought})`}>
                            <div className="w-full bg-slate-800 rounded-t h-12 flex items-end overflow-hidden">
                              <div className={`w-full ${barColor} rounded-t`} style={{ height: `${heightPct}%` }} />
                            </div>
                            <span className="text-[9px] text-slate-400">{pt.visionPerMin}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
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

      {/* 連敗別勝率（95%信頼区間）＆ 連敗ストッパー（2026-12-24 試合後折りたたみから移設） */}
      <LossStreakStatsCard riotId={riotId} />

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
              <div id="rank-goal-settings" className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 space-y-2 scroll-mt-24">
                <h4 className="text-xs font-black text-zinc-200">ランク目標と到達見込み（目標ランクの設定場所）</h4>
                <RankGoalCard riotId={riotId} onTargetTierChange={setTargetTier} />
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
