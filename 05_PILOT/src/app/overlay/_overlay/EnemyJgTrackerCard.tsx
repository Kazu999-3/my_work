'use client';

import React, { useEffect, useState, useRef } from 'react';
import { Flame, Sparkles, Crosshair, MapPin, RotateCcw } from 'lucide-react';
import { formatChampId } from '@/lib/ddragonClient';
import {
  FLASH_BASE_CD_SEC,
  SMITE_BASE_CD_SEC,
  SIGHTING_ZONE_LABEL,
  resolveUltBaseCooldownSec,
  computeCooldownStatus,
  formatGameClock,
  formatElapsedSinceSighting,
  type EnemyJgTimerKey,
  type SightingZone,
  type SightingEntry,
} from '@/lib/hudEnemyJgTracker';
import { getEnemyJgSightingTone } from '@/lib/hudOverlayMetrics';

interface EnemyJgTrackerCardProps {
  inGame: boolean;
  gameTimeSec: number;
  enemyJgChamp: string | null;
  enemyJgLevel: number;
}

const ultCdCache = new Map<string, number[]>();

/**
 * Pilot 指示文38: HUD 敵JGトラッキング支援（手動タイマー＋目撃ログ）。
 * - 敵スキルCDはAPI取得不可のため、目視確認からのワンタップ手動タイマー（目安）として提供。
 * - 試合中のみメモリ保持し、試合終了・新試合開始・敵JG切替時に自動リセット（DB保存なし）。
 */
export default function EnemyJgTrackerCard({
  inGame,
  gameTimeSec,
  enemyJgChamp,
  enemyJgLevel,
}: EnemyJgTrackerCardProps) {
  const [timers, setTimers] = useState<Record<EnemyJgTimerKey, { startedAt: number | null; baseCd: number | null }>>({
    flash: { startedAt: null, baseCd: FLASH_BASE_CD_SEC },
    ult: { startedAt: null, baseCd: null },
    smite: { startedAt: null, baseCd: SMITE_BASE_CD_SEC },
  });
  const [ultCooldowns, setUltCooldowns] = useState<number[] | null>(null);
  const [sightings, setSightings] = useState<SightingEntry[]>([]);

  const prevGameTimeRef = useRef<number>(0);
  const prevChampRef = useRef<string | null>(null);

  // 試合終了・新試合開始（gameTime巻き戻り）・敵JG変化時に記録をリセット（DB保存なし）
  useEffect(() => {
    const isNewMatch =
      !inGame ||
      (prevGameTimeRef.current > 30 && gameTimeSec < prevGameTimeRef.current - 15) ||
      (prevChampRef.current !== null && enemyJgChamp !== prevChampRef.current);

    if (isNewMatch) {
      setTimers({
        flash: { startedAt: null, baseCd: FLASH_BASE_CD_SEC },
        ult: { startedAt: null, baseCd: null },
        smite: { startedAt: null, baseCd: SMITE_BASE_CD_SEC },
      });
      setSightings([]);
    }
    prevGameTimeRef.current = gameTimeSec;
    prevChampRef.current = enemyJgChamp;
  }, [inGame, gameTimeSec, enemyJgChamp]);

  // 敵JGの DataDragon ウルト基本CD配列を1回だけ取得
  useEffect(() => {
    if (!enemyJgChamp) {
      setUltCooldowns(null);
      return;
    }
    const champId = formatChampId(enemyJgChamp);
    if (ultCdCache.has(champId)) {
      setUltCooldowns(ultCdCache.get(champId) || null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const vRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
        if (!vRes.ok) return;
        const versions = await vRes.json();
        const latest = versions?.[0];
        if (!latest) return;
        const cRes = await fetch(`https://ddragon.leagueoflegends.com/cdn/${latest}/data/ja_JP/champion/${champId}.json`);
        if (!cRes.ok) return;
        const cJson = await cRes.json();
        const cdArr = cJson?.data?.[champId]?.spells?.[3]?.cooldown;
        if (Array.isArray(cdArr) && cdArr.length > 0) {
          ultCdCache.set(champId, cdArr);
          if (!cancelled) setUltCooldowns(cdArr);
        }
      } catch {
        // 取得失敗時はウルトCD未取得のまま安全に継続
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enemyJgChamp]);

  if (!inGame || !enemyJgChamp) return null;

  const currentUltBaseCd = resolveUltBaseCooldownSec(ultCooldowns, enemyJgLevel);

  const startTimer = (key: EnemyJgTimerKey) => {
    const baseCd =
      key === 'flash'
        ? FLASH_BASE_CD_SEC
        : key === 'smite'
        ? SMITE_BASE_CD_SEC
        : currentUltBaseCd;
    if (!baseCd) return;
    setTimers((prev) => ({
      ...prev,
      [key]: { startedAt: gameTimeSec, baseCd },
    }));
  };

  const resetAll = () => {
    setTimers({
      flash: { startedAt: null, baseCd: FLASH_BASE_CD_SEC },
      ult: { startedAt: null, baseCd: currentUltBaseCd },
      smite: { startedAt: null, baseCd: SMITE_BASE_CD_SEC },
    });
    setSightings([]);
  };

  const recordSighting = (zone: SightingZone) => {
    setSightings((prev) => [{ zone, gameTimeSec }, ...prev].slice(0, 5));
  };

  const flashStatus = computeCooldownStatus(timers.flash.startedAt, timers.flash.baseCd, gameTimeSec);
  const ultStatus = computeCooldownStatus(
    timers.ult.startedAt,
    timers.ult.startedAt !== null ? timers.ult.baseCd : currentUltBaseCd,
    gameTimeSec,
  );
  const smiteStatus = computeCooldownStatus(timers.smite.startedAt, timers.smite.baseCd, gameTimeSec);

  const latestSighting = sightings[0] || null;

  const timerButtons: {
    key: EnemyJgTimerKey;
    label: string;
    icon: React.ReactNode;
    status: ReturnType<typeof computeCooldownStatus>;
    baseSec: number | null;
    subLabel: string;
  }[] = [
    {
      key: 'flash',
      label: 'フラッシュ',
      icon: <Sparkles className="w-3 h-3 text-yellow-300" />,
      status: flashStatus,
      baseSec: FLASH_BASE_CD_SEC,
      subLabel: '基本300s',
    },
    {
      key: 'ult',
      label: `ウルト(Lv${enemyJgLevel})`,
      icon: <Flame className="w-3 h-3 text-rose-300" />,
      status: ultStatus,
      baseSec: currentUltBaseCd,
      subLabel: currentUltBaseCd ? `基本${currentUltBaseCd}s` : 'CD取得中',
    },
    {
      key: 'smite',
      label: 'スマイト',
      icon: <Crosshair className="w-3 h-3 text-cyan-300" />,
      status: smiteStatus,
      baseSec: SMITE_BASE_CD_SEC,
      subLabel: '基本90s',
    },
  ];

  return (
    <div className="bg-slate-950/75 backdrop-blur-md border border-slate-700/70 rounded-2xl p-3 space-y-2.5 shadow-xl">
      {/* ヘッダー */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-black text-slate-100 flex items-center gap-1.5">
            <span>🎯 敵JGトラッキング</span>
            <span className="text-[10px] font-mono text-rose-300 truncate">{enemyJgChamp}</span>
          </div>
          <div className="text-[9px] text-slate-400">
            手動タイマー・目安（ヘイスト等で変動／自動検出ではありません）。「未記録」は使用を確認していない状態です
          </div>
          {sightings.length > 0 && (
            <div className="text-[10px] font-bold text-emerald-300 mt-0.5">
              最終目撃: {SIGHTING_ZONE_LABEL[sightings[0].zone]}（{formatElapsedSinceSighting(sightings[0].gameTimeSec, gameTimeSec)}）
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={resetAll}
          title="この試合のタイマーと目撃ログをリセット"
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {/* 1. スキルCD手動タイマー（ワンタップ開始） */}
      <div className="grid grid-cols-3 gap-1.5">
        {timerButtons.map((btn) => {
          const disabled = !btn.baseSec;
          // SPEC 67 #152: 未記録（startedAt が無い）と、記録済みでCDが明けた
          // 「使用可能」を区別する。未記録を「使用可能」と出すと試合中の判断を誤る。
          const isUnrecorded = btn.status.startedAtGameSec === null;
          const isRecordedReady = !isUnrecorded && !btn.status.isRunning;
          const boxClass = btn.status.isAlmostUp
            ? 'bg-rose-950/80 border-rose-400 text-rose-100 animate-pulse'
            : btn.status.isRunning
            ? 'bg-amber-950/50 border-amber-500/60 text-amber-100'
            : isRecordedReady
            ? 'bg-emerald-950/50 border-emerald-500/60 text-slate-200 hover:border-cyan-400/70'
            : 'bg-slate-900/80 border-slate-700/80 text-slate-200 hover:border-cyan-400/70';

          return (
            <button
              key={btn.key}
              type="button"
              onClick={() => startTimer(btn.key)}
              disabled={disabled}
              className={`rounded-xl border px-2 py-1.5 text-left transition cursor-pointer disabled:opacity-50 ${boxClass}`}
              title="目視で使用を確認したらワンタップでカウントダウン開始（再押下で再開）"
            >
              <div className="flex items-center gap-1 text-[10px] font-bold truncate">
                {btn.icon}
                <span className="truncate">{btn.label}</span>
              </div>
              <div className="mt-0.5 font-mono text-xs font-black">
                {btn.status.isRunning ? (
                  <span className="flex items-center gap-1">
                    <span>{formatGameClock(btn.status.remainingSec)}</span>
                    {btn.status.isAlmostUp ? (
                      <span className="text-[9px] font-black text-rose-200 bg-rose-600/60 px-1 rounded">まもなく</span>
                    ) : (
                      <span className="text-[9px] font-normal opacity-80">目安</span>
                    )}
                  </span>
                ) : isUnrecorded ? (
                  <span className="text-[10px] text-slate-400 font-bold">
                    {disabled ? '取得中…' : '未記録'}
                  </span>
                ) : (
                  <span className="text-[10px] text-emerald-300 font-bold">
                    使用可能(目安)
                  </span>
                )}
              </div>
              <div className="text-[9px] text-slate-400 font-mono">{btn.subLabel}</div>
            </button>
          );
        })}
      </div>

      {/* 2. 敵JG目撃ログ */}
      <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold text-slate-300 flex items-center gap-1">
            <MapPin className="w-3 h-3 text-emerald-400" />
            <span>敵JG目撃ログ</span>
          </span>
          <div className="flex items-center gap-1">
            {(['TOP', 'RIVER', 'BOT'] as SightingZone[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => recordSighting(z)}
                className="px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-500/70 text-[10px] font-bold text-slate-200 hover:text-emerald-200 transition cursor-pointer"
              >
                {SIGHTING_ZONE_LABEL[z]}
              </button>
            ))}
          </div>
        </div>

        {latestSighting ? (() => {
          const tone = getEnemyJgSightingTone(latestSighting.gameTimeSec, gameTimeSec);
          const boxToneClass =
            tone === 'recent'
              ? 'bg-rose-950/75 border-rose-500/70 text-rose-200'
              : tone === 'mid'
              ? 'bg-amber-950/60 border-amber-500/60 text-amber-200'
              : 'bg-slate-900/80 border-slate-700/60 text-slate-400';
          const elapsedToneClass =
            tone === 'recent'
              ? 'text-rose-300'
              : tone === 'mid'
              ? 'text-amber-300'
              : 'text-slate-400';

          return (
            <div className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] transition-colors ${boxToneClass}`}>
              <span className="font-bold">
                直近: {SIGHTING_ZONE_LABEL[latestSighting.zone]}
                <span className="font-mono opacity-80 ml-1.5">
                  ({formatGameClock(latestSighting.gameTimeSec)})
                </span>
              </span>
              <span className={`font-mono font-black ${elapsedToneClass}`}>
                {formatElapsedSinceSighting(latestSighting.gameTimeSec, gameTimeSec)}
              </span>
            </div>
          );
        })() : (
          <div className="text-[10px] text-slate-500 px-1">
            未記録（敵JGを見かけたらボタンで記録）
          </div>
        )}
      </div>
    </div>
  );
}
