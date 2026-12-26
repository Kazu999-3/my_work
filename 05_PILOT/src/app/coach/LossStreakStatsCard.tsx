'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { useCoachRiotId } from './riotIdContext';
import type { LossStreakStatsResult, ConditionWinRate } from '@/lib/lossStreakStats';

// 2026-12-24: 旧自己記録パネル（PostGameTab 最下部折りたたみ）内に埋もれていた
// 「同一セッション内の連敗別勝率（95%信頼区間）」と「連敗ストッパー安全装置」を、
// 現役の成績の分析タブ（/coach?tab=analyzer）へ独立移設。

function formatConditionWinRate(stat: ConditionWinRate): string {
  if (stat.winRate === null || stat.games === 0) {
    return 'データなし（0試合）';
  }
  // SPEC 67-6.2: 表示時に整数%へ丸める（数値・判定は無変更）
  if (stat.ciLow !== null && stat.ciHigh !== null) {
    return `勝率${Math.round(stat.winRate)}%（${stat.games}試合、幅${Math.round(stat.ciLow)}〜${Math.round(stat.ciHigh)}%）`;
  }
  return `勝率${Math.round(stat.winRate)}%（${stat.games}試合）`;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}分${s < 10 ? '0' : ''}${s}秒`;
}

export default function LossStreakStatsCard({ riotId: propRiotId }: { riotId?: string } = {}) {
  const { riotId: contextRiotId } = useCoachRiotId();
  const activeRiotId = (propRiotId ?? contextRiotId ?? '').trim();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lossStreakStats, setLossStreakStats] = useState<LossStreakStatsResult | null>(null);
  const [realRecord, setRealRecord] = useState<{ totalMatches: number; wins: number; lossStreak: number } | null>(null);
  const [cooldownSec, setCooldownSec] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    if (!activeRiotId || !activeRiotId.includes('#')) {
      setLossStreakStats(null);
      setRealRecord(null);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [statsRes, recentRes] = await Promise.all([
        fetch(`/api/soloq/loss-streak?riotId=${encodeURIComponent(activeRiotId)}`, {
          credentials: 'include',
        }).catch(() => null),
        fetch('/api/soloq/recent-matches', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ign: activeRiotId, count: 20 }),
        }).catch(() => null),
      ]);

      if (statsRes && statsRes.ok) {
        const data = await statsRes.json();
        if (data && typeof data.totalGames === 'number' && data.after2Losses) {
          setLossStreakStats(data as LossStreakStatsResult);
        } else {
          setLossStreakStats(null);
        }
      } else if (statsRes) {
        const errJson = await statsRes.json().catch(() => ({}));
        setError(errJson?.error || `連敗別勝率の取得に失敗しました (${statsRes.status})`);
        setLossStreakStats(null);
      }

      if (recentRes && recentRes.ok) {
        const data = await recentRes.json();
        if (Array.isArray(data.matches)) {
          const matches: { win: boolean }[] = data.matches;
          const firstWin = matches.findIndex((m) => m.win);
          setRealRecord({
            totalMatches: matches.length,
            wins: matches.filter((m) => m.win).length,
            lossStreak: firstWin === -1 ? matches.length : firstWin,
          });
        }
      }
    } catch (e: any) {
      setError(e?.message || '連敗集計の読み込みに失敗しました');
    } finally {
      setLoading(false);
    }
  }, [activeRiotId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (cooldownSec === null || cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev === null || prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  if (!activeRiotId || !activeRiotId.includes('#')) {
    return null;
  }

  const consecutiveLosses = realRecord?.lossStreak ?? 0;

  const rows: { label: string; stat: ConditionWinRate; highlight?: boolean }[] = lossStreakStats
    ? [
        { label: '1敗直後', stat: lossStreakStats.after1Loss },
        { label: '2連敗直後', stat: lossStreakStats.after2Losses, highlight: true },
        { label: '3連敗以上直後', stat: lossStreakStats.after3PlusLosses, highlight: true },
        { label: '2連敗直後以外', stat: lossStreakStats.notAfter2Losses },
        { label: '負け→勝ち→負け直後', stat: lossStreakStats.afterLWL },
      ]
    : [];

  return (
    <div className="space-y-3">
      {/* 🛑 連敗検知時の連敗ストッパー安全装置 */}
      {consecutiveLosses >= 2 && (
        <div
          className={`rounded-2xl p-4 text-zinc-100 shadow-lg border-2 transition-all ${
            consecutiveLosses >= 3
              ? 'bg-rose-950/30 border-rose-700 shadow-rose-500/10'
              : 'bg-amber-950/30 border-amber-700 shadow-amber-500/10'
          }`}
        >
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div className="flex items-start gap-3">
              <span className="text-2xl">{consecutiveLosses >= 3 ? '🛑' : '⚠️'}</span>
              <div>
                <div
                  className={`font-black text-sm flex items-center gap-2 flex-wrap ${
                    consecutiveLosses >= 3 ? 'text-rose-300' : 'text-amber-300'
                  }`}
                >
                  <span>
                    {consecutiveLosses >= 3
                      ? `現在 ${consecutiveLosses} 連敗中！ 本日はここでランク終了を推奨`
                      : '現在 2連敗中！ 15分間のクールダウン推奨'}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-stone-900/60 border border-zinc-700">
                    Riot API直近{realRecord?.totalMatches ?? 20}戦より
                  </span>
                </div>
                <p
                  className={`text-xs mt-1 leading-relaxed ${
                    consecutiveLosses >= 3 ? 'text-rose-300' : 'text-amber-300'
                  }`}
                >
                  {consecutiveLosses >= 3
                    ? '本日のランク戦はここで終了し、リプレイ確認かノーマルに切り替えてください。'
                    : '最低15分はキューを入れず、水分補給か散歩を挟みましょう。'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {cooldownSec !== null ? (
                <div className="bg-stone-900 text-white px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold flex items-center gap-1.5 shadow">
                  <span>⏱️ 休憩残:</span>
                  <span className="text-amber-400 font-black">
                    {cooldownSec > 0 ? formatTimer(cooldownSec) : '✅ 休憩完了！'}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCooldownSec((consecutiveLosses >= 3 ? 30 : 15) * 60)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold text-white transition shadow-sm cursor-pointer ${
                    consecutiveLosses >= 3 ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  ⏱️ {consecutiveLosses >= 3 ? '30分' : '15分'} クールダウン開始
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 📊 同一セッション内の連敗別勝率（95%信頼区間・Wilson区間） */}
      <section className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs font-black text-zinc-100 flex items-center gap-2">
            <span>📉 同一セッション内の連敗別勝率（95%信頼区間）</span>
            {realRecord && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-300">
                直近{realRecord.totalMatches}戦（最大20戦）勝率
                {realRecord.totalMatches > 0
                  ? Math.round((realRecord.wins / realRecord.totalMatches) * 100)
                  : 0}
                %
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {lossStreakStats && lossStreakStats.totalGames > 0 && (
              <span className="text-[10px] text-zinc-400">
                同期済みソロ履歴 全{lossStreakStats.totalGames}戦より（間隔3時間以内＝同一セッション）
              </span>
            )}
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="p-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 transition cursor-pointer disabled:opacity-50"
              title="連敗集計を再読み込み"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading && !lossStreakStats ? (
          <div className="py-4 text-center text-xs text-zinc-400">連敗別勝率を集計中…</div>
        ) : error ? (
          <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/60 text-xs text-rose-300">
            {error}
          </div>
        ) : !lossStreakStats || lossStreakStats.totalGames === 0 ? (
          <div className="py-3 text-xs text-zinc-400">
            集計対象のソロQ履歴がありません（0試合）。
            次にすること：下の「補助分析」を開き、曜日×時間帯ヒートマップの同期ボタンでソロキュー履歴を取り込むと、ここに連敗別勝率が表示されます。
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {rows.map(({ label, stat, highlight }) => (
              <div
                key={label}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                  highlight
                    ? 'bg-rose-950/20 border-rose-800/50 text-rose-200'
                    : 'bg-zinc-950/50 border-zinc-800/80 text-zinc-300'
                }`}
              >
                <span className="font-bold shrink-0">{label}</span>
                <span className="font-mono text-[11px] text-right">{formatConditionWinRate(stat)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
