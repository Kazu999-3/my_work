'use client';

import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Coins, ShieldAlert } from 'lucide-react';
import {
  computeHudFiveMatchEffect,
  loadHudSessionLogsFromStorage,
  type HudFiveMatchEffectSummary,
  type HudSessionLogEntry,
} from '@/lib/hudSessionLog';
import { formatMmSs } from '@/lib/hudOverlayMetrics';

export default function HudSessionReviewCard() {
  const [logs, setLogs] = useState<HudSessionLogEntry[]>([]);
  const [effect, setEffect] = useState<HudFiveMatchEffectSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const localLogs = loadHudSessionLogsFromStorage();
    if (localLogs.length > 0) {
      setLogs(localLogs);
      setEffect(computeHudFiveMatchEffect(localLogs));
    }

    fetch('/api/overlay/session-logs', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json?.ok && Array.isArray(json.logs) && json.logs.length > 0) {
          setLogs(json.logs);
          setEffect(json.effect ?? computeHudFiveMatchEffect(json.logs));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading && logs.length === 0) return null;

  if (logs.length === 0) {
    return (
      <section className="rounded-2xl border border-stone-800 bg-stone-900/50 px-4 py-3 text-xs text-stone-400 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-bold text-stone-300">
          <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
          HUD 1秒ログ答え合わせ（未記録）
        </span>
        <span className="text-[11px] text-stone-400">
          Sovereign HUD を起動して5分以上の試合を終えると、リコール/ギブ遵守と抱え落ちデスが自動で記録されます。
        </span>
      </section>
    );
  }

  const latest = logs[0];
  const eff = effect ?? computeHudFiveMatchEffect(logs);

  return (
    <section className="rounded-2xl border border-cyan-500/35 bg-stone-900/75 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2.5">
        <h3 className="text-sm font-black text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <span>HUD 1秒ログ答え合わせ ＆ 直近5戦の癖チェック</span>
        </h3>
        <span className="text-[10px] font-bold text-stone-400">
          直近 {eff.recent5Games} 戦実測（全 {eff.sampleGames} 戦保存）
        </span>
      </div>

      {/* 直近5戦ビフォーアフター効果測定サマリー */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <div className="rounded-xl border border-stone-800 bg-stone-950/80 px-3 py-2">
          <div className="text-[10px] text-stone-400 font-bold">1,000G+ 抱え落ちデス</div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className={`text-base font-black font-mono ${eff.recentHoardingDeathsPerGame >= 1.5 ? 'text-rose-400' : 'text-emerald-300'}`}>
              {eff.recentHoardingDeathsPerGame}回/試合
            </span>
            {eff.prevHoardingDeathsPerGame !== null && (
              <span className="text-[10px] text-stone-400">
                （前5戦: {eff.prevHoardingDeathsPerGame}回）
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-stone-800 bg-stone-950/80 px-3 py-2">
          <div className="text-[10px] text-stone-400 font-bold">ギブ推奨無視デス（直近5戦）</div>
          <div className="mt-0.5">
            <span className={`text-base font-black font-mono ${eff.recentGiveIgnoredCount >= 2 ? 'text-rose-400' : eff.recentGiveIgnoredCount === 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
              {eff.recentGiveIgnoredCount}回
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-stone-800 bg-stone-950/80 px-3 py-2">
          <div className="text-[10px] text-stone-400 font-bold">オブジェクト前リコール遵守率</div>
          <div className="mt-0.5">
            <span className="text-base font-black font-mono text-cyan-300">
              {eff.recentRecallFollowRate !== null ? `${eff.recentRecallFollowRate}%` : 'データなし'}
            </span>
          </div>
        </div>
      </div>

      {eff.recurringFocusAlert && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{eff.recurringFocusAlert}（次戦HUDの開幕ブリーフにも自動表示されます）</span>
        </div>
      )}

      {/* 最新試合の詳細答え合わせ */}
      <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-black text-stone-100">
            最新試合: {latest.championName}
            {latest.enemyChampion ? ` vs ${latest.enemyChampion}` : ''}（{formatMmSs(latest.durationSec)}）
          </span>
          <span className="text-[11px] font-mono text-stone-400">
            デス {latest.totalDeaths}回 / 抱え落ち {latest.goldHoardingDeaths}回
          </span>
        </div>

        {/* 行動トリガーの答え合わせ */}
        {latest.adviceOutcomes.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-stone-400">HUD通知の答え合わせ</div>
            {latest.adviceOutcomes.map((item, idx) => (
              <div
                key={`${item.eventKey}_${idx}`}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                  item.outcome === 'ignored_and_died'
                    ? 'border-rose-500/50 bg-rose-950/35 text-rose-200'
                    : item.outcome === 'followed'
                      ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                      : 'border-stone-800 bg-stone-900/70 text-stone-300'
                }`}
              >
                <span className="flex items-center gap-1.5 font-bold">
                  {item.outcome === 'ignored_and_died' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span className="font-mono text-[10px] opacity-80">{formatMmSs(item.triggeredAtSec)}</span>
                  <span>{item.detail}</span>
                </span>
                <span className="text-[10px] font-black">
                  {item.outcome === 'followed' ? '✅ 遵守' : item.outcome === 'ignored_and_died' ? '🚨 無視デス' : '➖ 未実行'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-stone-400">この試合ではリコール/ギブ通知の発火はありませんでした。</p>
        )}

        {/* デス直前スナップショット（HP% ＆ 未消費ゴールド） */}
        {latest.deathSnapshots.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold text-stone-400 flex items-center gap-1">
              <Coins className="w-3 h-3 text-amber-400" />
              デス直前の所持ゴールド ＆ HP%
            </div>
            <div className="flex flex-wrap gap-1.5">
              {latest.deathSnapshots.map((d, idx) => (
                <span
                  key={idx}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-mono font-bold ${
                    d.isGoldHoarding
                      ? 'border-rose-500/60 bg-rose-950/50 text-rose-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300'
                  }`}
                >
                  {formatMmSs(d.gameTimeSec)} / {d.unspentGold.toLocaleString()}G
                  {d.hpPercent !== null ? ` / HP${d.hpPercent}%` : ''}
                  {d.isGoldHoarding ? ' ⚠️抱え落ち' : ''}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
