'use client';

import React, { useState, useEffect } from 'react';
import { useCoachRiotId } from './riotIdContext';
import type { LossStreakStatsResult, ConditionWinRate } from '@/lib/lossStreakStats';

interface SoloQReflection {
  id: string;
  created_at: string;
  match_id: string;
  champion: string;
  enemy_champion: string;
  win: boolean;
  kda: string;
  cs: number;
  mental_rating: number;
  win_lose_reason_tags: string[];
  reflection_note: string;
  matchup_memo: string;
  next_focus_point: string;
}

export default function MySoloQDashboard({ refreshSignal }: { refreshSignal?: number } = {}) {
  const { riotId: ownRiotId } = useCoachRiotId();
  const [reflections, setReflections] = useState<SoloQReflection[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  // 「振り返り試合の勝率」(手動記録分のみの集計)を実際の直近成績と誤認させていた問題
  // (2026-08-10発覚)。記録し忘れた試合が母数に入らず実態とズレるため、Riot APIの
  // 実試合履歴から別途正しく集計し直す。取得できない間は手動記録側の値を暫定表示する。
  const [realRecord, setRealRecord] = useState<{ totalMatches: number; wins: number; lossStreak: number } | null>(null);
  const [realRecordError, setRealRecordError] = useState(false);
  const [lossStreakStats, setLossStreakStats] = useState<LossStreakStatsResult | null>(null);

  const fetchAllReflections = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/soloq/reflections?limit=200');
      const data = await res.json();
      setReflections(data.reflections || (data.reflection ? [data.reflection] : []));
    } catch {
      setReflections([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchRealRecord = async () => {
    const savedIgn = ownRiotId;
    if (!savedIgn) { setRealRecordError(true); return; }
    try {
      const res = await fetch('/api/soloq/recent-matches', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ign: savedIgn, count: 20 }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.matches)) throw new Error(data.error || '取得失敗');
      const matches: { win: boolean }[] = data.matches; // Riot の試合ID順（新しい順）
      const firstWin = matches.findIndex((m) => m.win);
      setRealRecord({
        totalMatches: matches.length,
        wins: matches.filter((m) => m.win).length,
        lossStreak: firstWin === -1 ? matches.length : firstWin,
      });
      setRealRecordError(false);
    } catch {
      setRealRecordError(true);
    }
  };

  const fetchLossStreakStats = async () => {
    if (!ownRiotId) {
      setLossStreakStats(null);
      return;
    }
    try {
      const res = await fetch(`/api/soloq/loss-streak?riotId=${encodeURIComponent(ownRiotId)}`, {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data.totalGames === 'number' && data.after2Losses) {
        setLossStreakStats(data as LossStreakStatsResult);
      }
    } catch {
      // 取得失敗時は非表示のままにする
    }
  };

  useEffect(() => {
    fetchAllReflections();
    fetchRealRecord();
    fetchLossStreakStats();
    // refreshSignalは振り返り保存完了時にインクリメントされる。このダッシュボードは
    // 常時マウントのため、保存後も再fetchせず「保存したのに一覧が更新されない」状態に
    // なっていた(2026-08-05発覚)。自分のRiot IDの読み込み・変更時も取り直す。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal, ownRiotId]);

  const filtered = reflections.filter((r) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.champion?.toLowerCase().includes(q) ||
      r.enemy_champion?.toLowerCase().includes(q) ||
      r.reflection_note?.toLowerCase().includes(q) ||
      r.matchup_memo?.toLowerCase().includes(q) ||
      r.next_focus_point?.toLowerCase().includes(q)
    );
  });

  const totalMatches = reflections.length;
  const wins = reflections.filter((r) => r.win).length;
  const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;
  const avgMental =
    totalMatches > 0
      ? (reflections.reduce((acc, r) => acc + (r.mental_rating || 3), 0) / totalMatches).toFixed(1)
      : '3.0';

  // 直近の連敗数。Riot API の実戦績を優先し、取れない時だけ手動の振り返り記録から数える
  // （振り返り記録だけだと、記録し忘れた勝ち試合を挟んでも連敗に見えてしまう。2026-10-05）
  const reflectionLossStreak = (() => {
    const sorted = [...reflections].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    let count = 0;
    for (const r of sorted) {
      if (!r.win) count++;
      else break;
    }
    return count;
  })();
  const consecutiveLosses = realRecord ? realRecord.lossStreak : reflectionLossStreak;

  // クールダウンタイマー状態 (秒)
  const [dashboardCooldownSec, setDashboardCooldownSec] = useState<number | null>(null);

  useEffect(() => {
    if (dashboardCooldownSec === null || dashboardCooldownSec <= 0) return;
    const timer = setInterval(() => {
      setDashboardCooldownSec((prev) => (prev === null || prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [dashboardCooldownSec]);

  const startCooldown = (mins: number) => {
    setDashboardCooldownSec(mins * 60);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}分${s < 10 ? '0' : ''}${s}秒`;
  };

  return (
    <div className="space-y-4">
      {/* SPEC 27: 2026-08-25で止まって見える旧自己記録パネルへの一本化注記（撤去はしない） */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
        ℹ️ <strong>この履歴は 2026-08-25 以前の自己記録です。</strong>
        現在は試合後の<strong>自動振り返り</strong>に一本化されています（上部の自動振り返り一覧から各対面のひとことメモを残せます）。
      </div>

      {/* 🛑 連敗検知時のAI連敗ストッパー安全装置 */}
      {consecutiveLosses >= 2 && (
        <div
          className={`rounded-2xl p-4.5 text-zinc-100 shadow-lg border-2 transition-all ${
            consecutiveLosses >= 3
              ? 'bg-rose-950/30 border-rose-700 shadow-rose-500/10 animate-pulse'
              : 'bg-amber-950/30 border-amber-700 shadow-amber-500/10'
          }`}
        >
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div className="flex items-start gap-3">
              <span className="text-3xl">{consecutiveLosses >= 3 ? '🛑' : '⚠️'}</span>
              <div>
                <div className={`font-black text-sm flex items-center gap-2 ${consecutiveLosses >= 3 ? 'text-rose-300' : 'text-amber-300'}`}>
                  <span>{consecutiveLosses >= 3 ? `現在 ${consecutiveLosses} 連敗中！ 本日はここでランク終了を推奨` : '現在 2連敗中！ 15分間のクールダウン推奨'}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-stone-900/60 border">
                    {realRecord ? 'Riot APIの戦績' : '振り返り記録'}より
                  </span>
                </div>
                <p className={`text-xs mt-1 leading-relaxed ${consecutiveLosses >= 3 ? 'text-rose-300' : 'text-amber-300'}`}>
                  {consecutiveLosses >= 3 ? '本日のランク戦はここで終了し、リプレイ確認かノーマルに切り替えてください。' : '最低15分はキューを入れず、水分補給か散歩を挟みましょう。'}
                </p>
              </div>
            </div>

            {/* タイマー操作ボタン */}
            <div className="flex items-center gap-2">
              {dashboardCooldownSec !== null ? (
                <div className="bg-stone-900 text-white px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold flex items-center gap-1.5 shadow">
                  <span>⏱️ 休憩残:</span>
                  <span className="text-amber-400 font-black">{dashboardCooldownSec > 0 ? formatTimer(dashboardCooldownSec) : '✅ 休憩完了！'}</span>
                </div>
              ) : (
                <button
                  onClick={() => startCooldown(consecutiveLosses >= 3 ? 30 : 15)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold text-white transition shadow-sm ${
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

      {/* スタッツハイライト */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 text-center shadow-sm">
          <span className="text-[11px] text-zinc-400 font-medium block">総振り返り数</span>
          <span className="text-xl font-extrabold text-zinc-100">{totalMatches} <span className="text-xs font-normal text-zinc-400">試合</span></span>
        </div>
        <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 text-center shadow-sm">
          <span className="text-[11px] text-zinc-400 font-medium block">
            {realRecord ? `直近${realRecord.totalMatches}戦の勝率` : realRecordError ? '振り返り試合の勝率' : '取得中...'}
          </span>
          {realRecord ? (
            <span className={`text-xl font-extrabold ${(Math.round((realRecord.wins / realRecord.totalMatches) * 100) || 0) >= 50 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {Math.round((realRecord.wins / realRecord.totalMatches) * 100) || 0}%
            </span>
          ) : realRecordError ? (
            <span className={`text-xl font-extrabold ${winRate >= 50 ? 'text-emerald-300' : 'text-rose-300'}`}>{winRate}%</span>
          ) : (
            <span className="text-xl font-extrabold text-zinc-500">-</span>
          )}
        </div>
        <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 text-center shadow-sm">
          <span className="text-[11px] text-zinc-400 font-medium block">平均集中・メンタル度</span>
          <span className="text-xl font-extrabold text-amber-300">{avgMental} <span className="text-xs font-normal text-zinc-400">/ 5</span></span>
        </div>
      </div>

      {/* 📊 同一セッション内の連敗別勝率（95%信頼区間・Wilson区間） */}
      {lossStreakStats && lossStreakStats.totalGames > 0 && (() => {
        const formatConditionWinRate = (stat: ConditionWinRate) => {
          if (stat.winRate === null || stat.games === 0) {
            return 'データなし（0試合）';
          }
          if (stat.ciLow !== null && stat.ciHigh !== null) {
            return `勝率${stat.winRate}%（${stat.games}試合、幅${Math.round(stat.ciLow)}〜${Math.round(stat.ciHigh)}%）`;
          }
          return `勝率${stat.winRate}%（${stat.games}試合）`;
        };
        const rows: { label: string; stat: ConditionWinRate; highlight?: boolean }[] = [
          { label: '1敗直後', stat: lossStreakStats.after1Loss },
          { label: '2連敗直後', stat: lossStreakStats.after2Losses, highlight: true },
          { label: '3連敗以上直後', stat: lossStreakStats.after3PlusLosses, highlight: true },
          { label: '2連敗直後以外', stat: lossStreakStats.notAfter2Losses },
          { label: '負け→勝ち→負け直後', stat: lossStreakStats.afterLWL },
        ];
        return (
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 shadow-sm">
            <div className="text-xs font-black text-zinc-200 mb-2.5 flex items-center justify-between">
              <span>📉 同一セッション内の連敗別勝率（95%信頼区間）</span>
              <span className="text-[10px] text-zinc-400 font-normal">全{lossStreakStats.totalGames}戦の履歴より</span>
            </div>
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
          </div>
        );
      })()}

      {/* 検索バー */}
      <div className="flex justify-between items-center bg-black/5 p-3 rounded-xl border border-black/10">
        <h4 className="font-bold text-zinc-200 text-xs flex items-center gap-1.5">
          <span>📊</span> 過去ログ ＆ 対面メモ検索
        </h4>
        <input
          type="text"
          placeholder="チャンプ名、メモキーワード検索..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="px-3 py-1.5 border border-zinc-800 rounded-lg text-xs bg-zinc-900/60 text-zinc-100 w-64 focus:outline-none focus:ring-2 focus:ring-amber-500"
        />
      </div>

      {loading && <div className="text-center py-8 text-xs text-zinc-400">ダッシュボードデータをロード中...</div>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-8 text-xs text-zinc-400 italic">該当する振り返りログが見つかりません。</div>
      )}

      {/* 🧠 メンタル評価と勝率の相関サマリー */}
      {!loading && reflections.length > 0 && (() => {
        const highMental = reflections.filter((r) => r.mental_rating >= 4);
        const lowMental = reflections.filter((r) => r.mental_rating <= 2);
        const highWinRate = highMental.length ? Math.round((highMental.filter((r) => r.win).length / highMental.length) * 100) : 0;
        const lowWinRate = lowMental.length ? Math.round((lowMental.filter((r) => r.win).length / lowMental.length) * 100) : 0;

        return (
          <div className="bg-gradient-to-r from-amber-500/10 to-emerald-500/10 border border-amber-800/60 rounded-2xl p-4 mb-4 shadow-sm">
            <div className="text-xs font-black text-amber-300 mb-2 flex items-center justify-between">
              <span>🧠 メンタル状態 × 勝率の可視化分析</span>
              <span className="text-[10px] text-amber-300 font-normal">過去{reflections.length}戦のデータ</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-zinc-900/60 p-3 rounded-xl border border-emerald-800/60 shadow-sm">
                <div className="text-emerald-300 font-bold text-[11px] mb-0.5">🟢 冷静・安定時 (メンタル4〜5)</div>
                <div className="text-xl font-black text-emerald-300">{highWinRate}% <span className="text-xs font-normal text-zinc-400">({highMental.length}試合)</span></div>
              </div>
              <div className="bg-zinc-900/60 p-3 rounded-xl border border-rose-800/60 shadow-sm">
                <div className="text-rose-300 font-bold text-[11px] mb-0.5">🔴 焦り・イライラ時 (メンタル1〜2)</div>
                <div className="text-xl font-black text-rose-300">{lowWinRate}% <span className="text-xs font-normal text-zinc-400">({lowMental.length}試合)</span></div>
              </div>
            </div>

            {/* 直近10試合のメンタルスコア×勝敗の視覚的トレンドミニグラフ */}
            <div className="mt-3 bg-zinc-900/60 p-3 rounded-xl border border-zinc-800 shadow-sm">
              <span className="text-[10px] font-bold text-zinc-400 block mb-2 uppercase">📈 直近10試合のメンタル ⇄ 勝敗トレンド</span>
              <div className="flex items-end justify-between gap-1.5 h-16 pt-2 px-1">
                {reflections.slice(0, 10).reverse().map((r, idx) => {
                  const rating = r.mental_rating || 3;
                  const heightPct = (rating / 5) * 100;
                  return (
                    <div key={r.id || idx} className="flex-1 flex flex-col items-center gap-1 group relative">
                      {/* ホバーツールチップ */}
                      <div className="opacity-0 group-hover:opacity-100 absolute -top-7 bg-stone-900 text-white text-[9px] font-bold px-1.5 py-0.5 rounded pointer-events-none transition whitespace-nowrap z-20">
                        {r.champion || 'Champ'} ({r.win ? 'WIN' : 'LOSE'}) / メンタル{rating}
                      </div>
                      <div className="w-full bg-zinc-900 rounded-t h-full flex items-end overflow-hidden">
                        <div
                          className={`w-full transition-all duration-300 ${
                            r.win
                              ? 'bg-gradient-to-t from-emerald-500 to-emerald-400'
                              : 'bg-gradient-to-t from-rose-500 to-rose-400'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span className={`text-[9px] font-black ${r.win ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {r.win ? 'W' : 'L'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 🏷️ 勝因・敗因タグの集計（メンタル相関カードと同じ枠組みで、選択式タグを集計するだけ） */}
      {!loading && reflections.length > 0 && (() => {
        const countTags = (list: SoloQReflection[]) => {
          const counts: Record<string, number> = {};
          for (const r of list) {
            for (const tag of r.win_lose_reason_tags || []) {
              counts[tag] = (counts[tag] || 0) + 1;
            }
          }
          return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
        };
        const winTags = countTags(reflections.filter((r) => r.win));
        const loseTags = countTags(reflections.filter((r) => !r.win));

        if (winTags.length === 0 && loseTags.length === 0) return null;

        return (
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 mb-4 shadow-sm">
            <div className="text-xs font-black text-zinc-200 mb-2 flex items-center justify-between">
              <span>🏷️ 勝因・敗因タグの傾向</span>
              <span className="text-[10px] text-zinc-400 font-normal">過去{reflections.length}戦のデータ</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-emerald-950/30 p-3 rounded-xl border border-emerald-800/60">
                <div className="text-emerald-300 font-bold text-[11px] mb-1.5">🟢 勝因TOP{Math.min(5, winTags.length)}</div>
                {winTags.length === 0 ? (
                  <div className="text-zinc-500 text-[11px]">データなし</div>
                ) : (
                  <ul className="space-y-1">
                    {winTags.map(([tag, count]) => (
                      <li key={tag} className="flex justify-between gap-2 text-emerald-300">
                        <span className="truncate">{tag}</span>
                        <span className="font-bold shrink-0">{count}回</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="bg-rose-950/30 p-3 rounded-xl border border-rose-800/60">
                <div className="text-rose-300 font-bold text-[11px] mb-1.5">🔴 敗因TOP{Math.min(5, loseTags.length)}</div>
                {loseTags.length === 0 ? (
                  <div className="text-zinc-500 text-[11px]">データなし</div>
                ) : (
                  <ul className="space-y-1">
                    {loseTags.map(([tag, count]) => (
                      <li key={tag} className="flex justify-between gap-2 text-rose-300">
                        <span className="truncate">{tag}</span>
                        <span className="font-bold shrink-0">{count}回</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {!loading && filtered.length > 0 && (
        <div className="space-y-3">
          {filtered.map((ref) => (
            <div key={ref.id} className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4 shadow-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 font-bold text-[10px] rounded text-white ${ref.win ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                    {ref.win ? 'WIN' : 'LOSE'}
                  </span>
                  <span className="font-bold text-zinc-100 text-sm">{ref.champion}</span>
                  <span className="text-xs text-zinc-500">vs</span>
                  <span className="font-bold text-zinc-300 text-sm">{ref.enemy_champion || 'Unknown'}</span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  {new Date(ref.created_at).toLocaleString('ja-JP')}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
                <span>KDA: <strong>{ref.kda || '-'}</strong></span>
                <span>CS: <strong>{ref.cs ?? '-'}</strong></span>
                <span>メンタル: <strong className="text-amber-300">{ref.mental_rating}/5</strong></span>
                {ref.next_focus_point && (
                  <span className="text-emerald-300">次回テーマ: <strong>{ref.next_focus_point}</strong></span>
                )}
              </div>

              {ref.reflection_note && (
                <div className="text-xs bg-zinc-950 p-2 rounded border border-stone-100 text-zinc-200">
                  <strong className="text-zinc-100">反省メモ:</strong> {ref.reflection_note}
                </div>
              )}
              {ref.matchup_memo && (
                <div className="text-xs bg-amber-950/30 p-2 rounded border border-amber-800/60 text-amber-300 font-medium">
                  <strong className="text-amber-300">対面メモ:</strong> {ref.matchup_memo}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
