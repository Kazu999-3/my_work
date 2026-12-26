'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { getChampIcon } from '@/lib/ddragonClient';
import { Swords, Trophy, AlertTriangle, ShieldCheck, Flame, ChevronRight, Activity, Timer, Target, Sparkles, TrendingUp } from 'lucide-react';
import type { PostgameJgAnalysisReport } from '@/lib/postgameJgMetrics';
import type { MatchClassificationResult } from '@/lib/matchClassification';

interface JgRelativeTrackerCardProps {
  report: PostgameJgAnalysisReport;
  classification?: MatchClassificationResult | null;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

// SPEC 67 (111): lib が返す目安文の過剰精度（小数%）を表示時に整数%へ丸める。
// 出典はコード内コメント・設計書の記載までで原典（モデル名の出所）は未確認のため、
// 「実証」と断定する言い回しも目安表現に置き換える。数値そのものは変えない（表示の丸めのみ）。
const formatBenchmarkText = (text: string) =>
  text
    .replace(/(\d+\.\d+)%/g, (_m, num: string) => `約${Math.round(parseFloat(num))}%`)
    .replace('10,000試合の実証データ上', '1万試合の目安データ上（原典未確認）')
    .replace('3.7万試合実証で', '目安データでは');
const diffColor = (n: number, reverse = false) => {
  if (n === 0) return 'text-stone-400';
  const isPositive = reverse ? n < 0 : n > 0;
  return isPositive ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold';
};

export default function JgRelativeTrackerCard({ report, classification }: JgRelativeTrackerCardProps) {
  const [selectedMinute, setSelectedMinute] = useState<10 | 15>(15);

  const snapshot = selectedMinute === 15 ? report.fifteenMinSnapshot : report.tenMinSnapshot;
  if (!snapshot) return null;

  const { me, enemy, diff, foresterBorder } = snapshot;
  const effectiveClassification = classification ?? report.matchClassification ?? null;

  return (
    <section className="p-5 rounded-2xl bg-stone-900/90 border border-stone-800 space-y-4">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800/80 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Swords className="w-4 h-4 text-amber-400" />
            <h4 className="text-xs font-black text-stone-100 uppercase tracking-wider">
              対面JG相対トラッカー（序盤テンポの目安）
            </h4>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/30">
              目安
            </span>
            {effectiveClassification && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                  effectiveClassification.category === 'unavoidable_loss'
                    ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                    : effectiveClassification.category === 'free_win'
                    ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                    : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
                }`}
                title={effectiveClassification.summaryLine}
              >
                {effectiveClassification.label}
              </span>
            )}
          </div>
          <p className="text-[11px] text-stone-400">
            味方JG vs 敵JGの直接比較。15分時点で敵JGより「KP多く＋Death少ない」側の勝率は目安で <strong className="text-amber-300 font-bold">約74%</strong> です。
            <span className="block text-[10px] text-stone-500">
              根拠：日本サーバー1万試合の統計としてコード内コメント・設計書に記載（原典は未確認のため、目安として表示しています）。
            </span>
          </p>
          {effectiveClassification?.category === 'unavoidable_loss' && (
            <p className="text-[10px] text-rose-300/90">
              ※ 不可抗力負け（弱点集計重み×{effectiveClassification.weaknessWeight}）：チーム崩壊後の影響を除き、10〜15分の対面JG相対指標単体で序盤テンポを評価してください。
            </p>
          )}
        </div>

        {/* 10分 / 15分 切替タブ */}
        <div className="flex items-center rounded-lg bg-stone-950 p-1 border border-stone-800">
          <button
            type="button"
            onClick={() => setSelectedMinute(10)}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
              selectedMinute === 10
                ? 'bg-stone-800 text-stone-100 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            10分時点 (勝率約68%)
          </button>
          <button
            type="button"
            onClick={() => setSelectedMinute(15)}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
              selectedMinute === 15
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            15分時点 (勝率約74%)
          </button>
        </div>
      </div>

      {/* 勝利ボーダー判定バナー */}
      <div
        className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
          foresterBorder.status === 'success'
            ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-200'
            : foresterBorder.status === 'danger'
            ? 'bg-rose-950/30 border-rose-800/60 text-rose-200'
            : 'bg-amber-950/30 border-amber-800/60 text-amber-200'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`p-2.5 rounded-xl ${
              foresterBorder.status === 'success'
                ? 'bg-emerald-500/20 text-emerald-400'
                : foresterBorder.status === 'danger'
                ? 'bg-rose-500/20 text-rose-400'
                : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            {foresterBorder.status === 'success' ? (
              <Trophy className="w-5 h-5" />
            ) : foresterBorder.status === 'danger' ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider">{formatBenchmarkText(foresterBorder.badge)}</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-stone-900/80 border border-stone-700">
                期待勝率: {formatBenchmarkText(foresterBorder.borderRate)}
              </span>
            </div>
            <p className="text-xs text-stone-300 mt-0.5">{formatBenchmarkText(foresterBorder.description)}</p>
          </div>
        </div>
      </div>

      {/* 対比テーブル */}
      <div className="overflow-x-auto rounded-xl border border-stone-800 bg-stone-950/60">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-stone-800/80 text-[11px] text-stone-400 bg-stone-900/40">
              <th className="py-2.5 px-3">指標</th>
              <th className="py-2.5 px-3">
                <div className="flex items-center gap-2">
                  <Image
                    src={getChampIcon(me.championName)}
                    alt={me.championName}
                    width={20}
                    height={20}
                    className="rounded-full border border-stone-700"
                  />
                  <span>あなた ({me.championName})</span>
                </div>
              </th>
              <th className="py-2.5 px-3 text-center">対面差分</th>
              <th className="py-2.5 px-3 text-right">
                <div className="flex items-center justify-end gap-2">
                  <span>敵JG ({enemy.championName})</span>
                  <Image
                    src={getChampIcon(enemy.championName)}
                    alt={enemy.championName}
                    width={20}
                    height={20}
                    className="rounded-full border border-stone-700"
                  />
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-800/50">
            {/* KP */}
            <tr className="hover:bg-stone-900/30">
              <td className="py-2.5 px-3 font-medium text-stone-300">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  <span>KP (Kill+Assist絶対数)</span>
                </div>
              </td>
              <td className="py-2.5 px-3 font-mono font-bold text-stone-100">{me.kp}</td>
              <td className={`py-2.5 px-3 font-mono text-center ${diffColor(diff.kpDiff)}`}>
                {signed(diff.kpDiff)}
              </td>
              <td className="py-2.5 px-3 font-mono text-right text-stone-400">{enemy.kp}</td>
            </tr>

            {/* Death */}
            <tr className="hover:bg-stone-900/30">
              <td className="py-2.5 px-3 font-medium text-stone-300">
                <span>デス数</span>
              </td>
              <td className="py-2.5 px-3 font-mono font-bold text-stone-100">{me.deaths}</td>
              <td className={`py-2.5 px-3 font-mono text-center ${diffColor(diff.deathDiff, true)}`}>
                {signed(diff.deathDiff)}
              </td>
              <td className="py-2.5 px-3 font-mono text-right text-stone-400">{enemy.deaths}</td>
            </tr>

            {/* Gold */}
            <tr className="hover:bg-stone-900/30">
              <td className="py-2.5 px-3 font-medium text-stone-300">
                <span>獲得ゴールド</span>
              </td>
              <td className="py-2.5 px-3 font-mono text-stone-100">{me.gold.toLocaleString()} G</td>
              <td className={`py-2.5 px-3 font-mono text-center ${diffColor(diff.goldDiff)}`}>
                {signed(diff.goldDiff)} G
              </td>
              <td className="py-2.5 px-3 font-mono text-right text-stone-400">{enemy.gold.toLocaleString()} G</td>
            </tr>

            {/* CS */}
            <tr className="hover:bg-stone-900/30">
              <td className="py-2.5 px-3 font-medium text-stone-300">
                <span>CS（通常+中立）</span>
              </td>
              <td className="py-2.5 px-3 font-mono text-stone-100">{me.cs}</td>
              <td className={`py-2.5 px-3 font-mono text-center ${diffColor(diff.csDiff)}`}>
                {signed(diff.csDiff)}
              </td>
              <td className="py-2.5 px-3 font-mono text-right text-stone-400">{enemy.cs}</td>
            </tr>

            {/* Dragon */}
            <tr className="hover:bg-stone-900/30">
              <td className="py-2.5 px-3 font-medium text-stone-300">
                <span>チームドラゴン獲得数</span>
              </td>
              <td className="py-2.5 px-3 font-mono text-stone-100">{me.dragons} 体</td>
              <td className={`py-2.5 px-3 font-mono text-center ${diffColor(diff.dragonDiff)}`}>
                {signed(diff.dragonDiff)}
              </td>
              <td className="py-2.5 px-3 font-mono text-right text-stone-400">{enemy.dragons} 体</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 毎分KP/Death推移ミニタイムライン */}
      {report.history15m.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-[11px] text-stone-400">
            <span className="font-bold flex items-center gap-1.5 text-stone-300">
              <Activity className="w-3.5 h-3.5 text-amber-400" /> 0分〜15分のKP・Death推移
            </span>
            <span className="text-[10px] text-stone-500">（各分時点の累計）</span>
          </div>
          <div className="grid grid-cols-8 sm:grid-cols-16 gap-1 p-2 rounded-xl bg-stone-950 border border-stone-800/80">
            {report.history15m.map((h) => {
              const kpLead = h.myKp - h.enemyKp;
              const deathLead = h.enemyDeaths - h.myDeaths; // 敵の方が多い＝自分リード
              const isDominant = kpLead > 0 && deathLead > 0;
              const isLosing = kpLead < 0 || deathLead < 0;

              return (
                <div
                  key={h.minute}
                  className={`flex flex-col items-center justify-center p-1.5 rounded-lg border text-[10px] font-mono transition-all ${
                    h.minute === selectedMinute
                      ? 'ring-2 ring-amber-400 border-amber-500 bg-stone-800'
                      : isDominant
                      ? 'bg-emerald-950/40 border-emerald-800/50 text-emerald-300'
                      : isLosing
                      ? 'bg-rose-950/30 border-rose-900/40 text-rose-300'
                      : 'bg-stone-900/60 border-stone-800 text-stone-400'
                  }`}
                  title={`${h.minute}分: 自分(KP:${h.myKp}, D:${h.myDeaths}) vs 敵(KP:${h.enemyKp}, D:${h.enemyDeaths}) / G差: ${signed(h.goldDiff)}G`}
                >
                  <span className="text-[9px] text-stone-500">{h.minute}分</span>
                  <span className="font-bold">{h.myKp}:{h.enemyKp}</span>
                  <span className="text-[8px] text-stone-500">D:{h.myDeaths}:{h.enemyDeaths}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {/* プロ・OTP基準 10分ベンチマーク直接比較（SPEC 67: 出典未確認のモデル名は一般表現へ） */}
      {report.benchmark && (
        <div className="pt-3 border-t border-stone-800/80 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h5 className="text-xs font-black text-stone-100 uppercase tracking-wider">
                プロ・OTP基準 序盤ベンチマーク（目安）
              </h5>
            </div>
            <span className="text-[10px] text-stone-400">黄金タイムラインとの直接比較</span>
          </div>
          <p className="text-[10px] text-stone-500">
            根拠：3.7万試合のデータとしてコード内コメントに記載（原典は未確認のため、目安として表示しています）。
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* 1. 1周目フルクリア完了タイム */}
            <div className="p-3.5 rounded-xl bg-stone-950/70 border border-stone-800/80 space-y-2">
              <div className="flex items-center justify-between text-stone-400">
                <span className="text-xs font-bold flex items-center gap-1.5 text-stone-300">
                  <Timer className="w-3.5 h-3.5 text-cyan-400" /> 1周目フルクリア (Lv4)
                </span>
                {report.benchmark.firstClearGrade && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                      report.benchmark.firstClearGrade === 'S'
                        ? 'bg-emerald-950/60 border-emerald-600 text-emerald-300'
                        : report.benchmark.firstClearGrade === 'A'
                        ? 'bg-cyan-950/60 border-cyan-600 text-cyan-300'
                        : 'bg-rose-950/60 border-rose-600 text-rose-300'
                    }`}
                  >
                    {report.benchmark.firstClearGrade === 'S'
                      ? 'S (爆速)'
                      : report.benchmark.firstClearGrade === 'A'
                      ? 'A (標準)'
                      : '遅延 (要改善)'}
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-mono font-black text-stone-100">
                  {report.benchmark.firstClearTimeStr || '測定外'}
                </span>
                <span className="text-[11px] text-stone-500 font-mono">
                  目標: {report.benchmark.firstClearTargetStr}
                </span>
              </div>
              <p className="text-[10px] text-stone-400 leading-relaxed">
                3:30のカニ湧き前に狩り終えることで、対面JGに対して視界・ファイトの絶対的先手（テンポ）を握れます。
              </p>
            </div>

            {/* 2. 10分ファーム維持目標 */}
            <div className="p-3.5 rounded-xl bg-stone-950/70 border border-stone-800/80 space-y-2">
              <div className="flex items-center justify-between text-stone-400">
                <span className="text-xs font-bold flex items-center gap-1.5 text-stone-300">
                  <Target className="w-3.5 h-3.5 text-amber-400" /> 10分ファーム目標
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                    report.benchmark.tenMinCsTarget.isMaintained
                      ? 'bg-emerald-950/60 border-emerald-600 text-emerald-300'
                      : 'bg-amber-950/60 border-amber-600 text-amber-300'
                  }`}
                >
                  {report.benchmark.tenMinCsTarget.ratioPercent}% 達成
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-mono font-black text-stone-100">
                  {report.benchmark.tenMinCsTarget.actual} CS
                </span>
                <span className="text-[11px] text-stone-500 font-mono">
                  目標: {report.benchmark.tenMinCsTarget.target} CS（上限帯）
                </span>
              </div>
              <p className="text-[10px] text-stone-400 leading-relaxed">
                0キル0アシストでも0デスで72CS以上を回せば、目安では勝率約51%（イーブン）を維持できます。
              </p>
            </div>

            {/* 3. 10分ゴールド格差ボーダー */}
            <div className="p-3.5 rounded-xl bg-stone-950/70 border border-stone-800/80 space-y-2">
              <div className="flex items-center justify-between text-stone-400">
                <span className="text-xs font-bold flex items-center gap-1.5 text-stone-300">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> 10分ゴールド格差
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/10 text-amber-300 border border-amber-500/30">
                  期待勝率: {formatBenchmarkText(report.benchmark.tenMinGoldBorder.expectedWinRate)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className={`text-lg font-mono font-black ${diffColor(report.benchmark.tenMinGoldBorder.diff)}`}>
                  {signed(report.benchmark.tenMinGoldBorder.diff)} G
                </span>
                <span className="text-[11px] text-stone-300 font-bold">
                  {formatBenchmarkText(report.benchmark.tenMinGoldBorder.title)}
                </span>
              </div>
              <p className="text-[10px] text-stone-400 leading-relaxed">
                {formatBenchmarkText(report.benchmark.tenMinGoldBorder.description)}
              </p>
            </div>
          </div>

          {/* 敵先行K+A時のファーム逆転ハイライト */}
          {report.benchmark.farmComebackLead.message && (
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 text-xs ${
                report.benchmark.farmComebackLead.highComebackAchieved
                  ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                  : report.benchmark.farmComebackLead.comebackAchieved
                  ? 'bg-cyan-950/40 border-cyan-700/60 text-cyan-200'
                  : 'bg-stone-950 border-stone-800 text-stone-300'
              }`}
            >
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="leading-relaxed">
                {formatBenchmarkText(report.benchmark.farmComebackLead.message ?? '')}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
