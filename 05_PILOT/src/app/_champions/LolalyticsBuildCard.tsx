"use client";

import React from "react";
import { Zap, ShieldCheck, Trophy, Sparkles } from "lucide-react";
import type { LolalyticsData } from "./useLolalyticsData";
import { getWinRateBadgeClass, getWinRateTextClass, formatWinRate } from "@/lib/winRateStyle";

export default function LolalyticsBuildCard({
  data,
  loading,
  currentRole,
  error,
  onRetry,
}: {
  data: LolalyticsData | null;
  loading: boolean;
  currentRole: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  // SPEC 71-56: 画面内のレーン表記は ADC に統一する（保存値・判定の BOT は変えない）
  const displayRole = currentRole === "BOT" ? "ADC" : currentRole;
  if (loading) {
    return (
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 animate-pulse">
        <div className="h-4 bg-zinc-800 rounded w-48 mb-3" />
        <div className="space-y-2">
          <div className="h-16 bg-zinc-800/50 rounded-xl" />
          <div className="h-16 bg-zinc-800/50 rounded-xl" />
        </div>
      </div>
    );
  }

  // SPEC 71-51: 取得失敗は理由と再試行を出し、データなしと区別する（無言で消さない）
  if (error) {
    return (
      <div className="bg-zinc-900/60 border border-rose-500/30 rounded-2xl p-4 text-xs space-y-2">
        <p className="font-black text-rose-300">Lolalytics 統計を取得できませんでした（{displayRole}）</p>
        <p className="text-zinc-400 leading-relaxed">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black transition cursor-pointer"
          >
            再試行する
          </button>
        )}
      </div>
    );
  }

  if (!data) return null;

  const core1 = data.builds?.core1 || [];
  const core2 = data.builds?.core2 || [];
  // SPEC 56 (高4): ブーツは試合数降順で並べ、表示候補の合計に対する採用率を正規化
  const boots = [...(data.builds?.boots || [])].sort((a, b) => (b.games || 0) - (a.games || 0));
  const totalBootGames = boots.reduce((acc, b) => acc + (Number(b.games) || 0), 0);
  const pickRune = data.runes?.pick;
  const winRune = data.runes?.win;

  // 取得は成功したが中身が空＝このレーンの統計データなし（失敗ではないので理由・再試行は出さない）
  if (core1.length === 0 && core2.length === 0 && boots.length === 0 && !pickRune && !winRune) {
    return (
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 text-xs text-zinc-400">
        Lolalytics のビルド統計は、{displayRole} ではデータがありませんでした。
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-zinc-900 to-zinc-950 border border-zinc-800/90 rounded-2xl p-4 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
            <Trophy size={14} className="text-amber-400" />
            Lolalytics 実測ビルド ＆ ルーン統計
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 font-mono">
            {displayRole} / 世界エメラルド以上実戦
          </span>
        </div>
        {data.stats?.games ? (
          <span className="text-[10px] text-zinc-400 font-mono">
            世界Em+全体母数: {data.stats.games.toLocaleString()} 試合
          </span>
        ) : null}
      </div>
      <p className="text-[10px] text-zinc-500 -mt-2">
        勝率の色分け: <span className="text-emerald-400 font-bold">50.0%以上=緑</span> / <span className="text-rose-400 font-bold">50.0%未満=赤</span> / <span className="text-zinc-400 font-bold">データなし=灰</span>（母数の大きさは色に反映されません）
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* おすすめアイテム（1手目・2手目） */}
        <div className="space-y-3">
          {core1.length > 0 && (
            <div>
              <div className="text-[11px] font-black text-zinc-400 mb-1.5 flex items-center justify-between gap-1 flex-wrap">
                <span className="flex items-center gap-1">
                  <Zap size={12} className="text-amber-400" />
                  <span>1手目コア（1st Core）実測ランキング</span>
                </span>
                <span className="text-[9px] font-normal text-zinc-500">※1コア完成到達試合の勝率（2手目コンボとは集計母数が異なります）</span>
              </div>
              <div className="space-y-1">
                {core1.slice(0, 3).map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/60 text-xs"
                  >
                    <span className="font-bold text-zinc-200">
                      {entry.items.map((i) => i.name).join(" ")}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono font-black text-[11px] ${getWinRateBadgeClass(entry.winRate)}`}>
                        勝率 {formatWinRate(entry.winRate, 1)}
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {entry.games.toLocaleString()}戦
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {core2.length > 0 && (
            <div>
              <div className="text-[11px] font-black text-zinc-400 mb-1.5 flex items-center justify-between gap-1">
                <span className="flex items-center gap-1">
                  <Sparkles size={12} className="text-cyan-400" />
                  <span>2手目コンボ（1st + 2nd Core）</span>
                </span>
                <span className="text-[9px] font-normal text-zinc-500">※2コア到達試合のみ集計（全体勝率より高め）</span>
              </div>
              <div className="space-y-1">
                {core2.slice(0, 3).map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-lg bg-zinc-950/70 border border-zinc-800/60 text-xs"
                  >
                    <span className="font-bold text-zinc-200 truncate mr-2">
                      {entry.items.map((i) => i.name).join(" ➔ ")}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-1.5 py-0.5 rounded border font-mono font-black text-[11px] ${getWinRateBadgeClass(entry.winRate)}`}>
                        勝率 {formatWinRate(entry.winRate, 1)}
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {entry.games.toLocaleString()}戦
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {boots.length > 0 && (
            <div>
              <div className="text-[11px] font-black text-zinc-400 mb-1.5 flex items-center justify-between gap-1">
                <span>採用ブーツ（試合数順）</span>
                <span className="text-[9px] font-normal text-zinc-500">※割合は上位ブーツ合計比</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {boots.slice(0, 3).map((entry, idx) => {
                  const share = totalBootGames > 0 ? Math.round(((entry.games || 0) / totalBootGames) * 100) : null;
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-950/70 border border-zinc-800/60 text-xs"
                    >
                      <span className="text-zinc-300 font-bold">{entry.items[0]?.name}</span>
                      <span className={`text-[10px] font-mono font-bold ${getWinRateTextClass(entry.winRate)}`}>
                        勝率 {formatWinRate(entry.winRate, 1)}
                      </span>
                      {share !== null && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          (採用 {share}%)
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 推奨ルーン */}
        <div className="space-y-3">
          {pickRune && (
            <div className="bg-zinc-950/70 border border-zinc-800/60 rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-amber-300 flex items-center gap-1">
                  <ShieldCheck size={13} className="text-amber-400" />
                  最多ピックルーン（鉄板）
                </span>
                <span className={`font-mono font-bold ${getWinRateTextClass(pickRune.winRate)}`}>
                  勝率 {formatWinRate(pickRune.winRate, 1)} ({pickRune.games.toLocaleString()}戦)
                </span>
              </div>
              <div className="space-y-1 text-zinc-300">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold">メイン</span>
                  <span className="font-bold text-zinc-100">{pickRune.primaryPerks.map((p) => p.name).join(" > ")}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 font-bold">サブ</span>
                  <span className="text-zinc-300">{pickRune.subPerks.map((p) => p.name).join(" + ")}</span>
                </div>
              </div>
            </div>
          )}

          {winRune && winRune !== pickRune && winRune.winRate > (pickRune?.winRate || 0) && (
            <div className="bg-zinc-950/70 border border-emerald-950/60 rounded-xl p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-emerald-400 flex items-center gap-1">
                  <Trophy size={13} />
                  最高勝率ルーン（高勝率特化）
                </span>
                <span className={`font-mono font-bold ${getWinRateTextClass(winRune.winRate)}`}>
                  勝率 {formatWinRate(winRune.winRate, 1)} ({winRune.games.toLocaleString()}戦)
                </span>
              </div>
              <div className="space-y-1 text-zinc-300">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">メイン</span>
                  <span className="font-bold text-zinc-100">{winRune.primaryPerks.map((p) => p.name).join(" > ")}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 font-bold">サブ</span>
                  <span className="text-zinc-300">{winRune.subPerks.map((p) => p.name).join(" + ")}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
