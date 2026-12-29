"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Zap, RotateCcw } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import { formatMmSs } from "@/lib/hudOverlayMetrics";

export interface EnemySpellPlayer {
  championName: string;
  position: string;
}

interface EnemyTeamSpellTrackerCardProps {
  inGame: boolean;
  gameTimeSec: number;
  enemies: EnemySpellPlayer[];
  interactiveHint?: boolean;
}

const FLASH_CD_SEC = 300;

const ROLE_ORDER: Record<string, number> = {
  TOP: 0,
  JUNGLE: 1,
  JG: 1,
  MIDDLE: 2,
  MID: 2,
  BOTTOM: 3,
  BOT: 3,
  ADC: 3,
  UTILITY: 4,
  SUPPORT: 4,
  SUP: 4,
};

function shortRoleLabel(pos: string): string {
  const p = String(pos || "").toUpperCase();
  if (p === "TOP") return "TOP";
  if (p === "JUNGLE" || p === "JG") return "JG";
  if (p === "MIDDLE" || p === "MID") return "MID";
  if (p === "BOTTOM" || p === "BOT" || p === "ADC") return "BOT";
  if (p === "UTILITY" || p === "SUPPORT" || p === "SUP") return "SUP";
  return "---";
}

export default function EnemyTeamSpellTrackerCard({
  inGame,
  gameTimeSec,
  enemies,
  interactiveHint = false,
}: EnemyTeamSpellTrackerCardProps) {
  // championName -> フラッシュ復活予定の gameTimeSec
  const [flashReadyAt, setFlashReadyAt] = useState<Record<string, number>>({});

  // 試合終了時はタイマーを自動クリア
  useEffect(() => {
    if (!inGame) {
      setFlashReadyAt({});
    }
  }, [inGame]);

  const sortedEnemies = [...enemies].sort((a, b) => {
    const ra = ROLE_ORDER[String(a.position || "").toUpperCase()] ?? 9;
    const rb = ROLE_ORDER[String(b.position || "").toUpperCase()] ?? 9;
    return ra - rb;
  });

  if (sortedEnemies.length === 0) return null;

  const toggleFlash = (champ: string) => {
    setFlashReadyAt((prev) => {
      const existing = prev[champ];
      if (typeof existing === "number" && existing > gameTimeSec) {
        const next = { ...prev };
        delete next[champ];
        return next;
      }
      return { ...prev, [champ]: gameTimeSec + FLASH_CD_SEC };
    });
  };

  const resetAll = () => setFlashReadyAt({});

  return (
    <div
      className={`rounded-2xl border bg-slate-950/82 p-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md w-56 space-y-1.5 tabular-nums ${
        interactiveHint
          ? "border-amber-400/75 ring-1 ring-amber-400/40"
          : "border-cyan-500/25 ring-1 ring-cyan-500/15"
      }`}
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
        <div className="flex items-center gap-1 text-[10px] font-black text-amber-300">
          <Zap className="h-3 w-3 text-amber-400" />
          <span>敵フラッシュ (5人)</span>
        </div>
        <div className="flex items-center gap-1">
          <span
            className={`rounded px-1 py-0.5 text-[8px] font-mono font-bold ${
              interactiveHint
                ? "bg-amber-500/25 text-amber-200 border border-amber-400/60"
                : "bg-slate-900 text-slate-400 border border-slate-700"
            }`}
          >
            {interactiveHint ? "クリック可" : "F9で操作"}
          </span>
          <button
            type="button"
            onClick={resetAll}
            title="全員のフラッシュタイマーをリセット"
            className="rounded p-0.5 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      <div className="space-y-1">
        {sortedEnemies.map((en) => {
          const readyAt = flashReadyAt[en.championName];
          const remaining = typeof readyAt === "number" ? Math.max(0, Math.ceil(readyAt - gameTimeSec)) : 0;
          const onCd = remaining > 0;
          const almostUp = onCd && remaining <= 30;

          return (
            <div
              key={`${en.position}-${en.championName}`}
              className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-800/80 bg-slate-900/65 px-1.5 py-1"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-6 text-[9px] font-mono font-bold text-slate-400 shrink-0">
                  {shortRoleLabel(en.position)}
                </span>
                <Image
                  src={getChampIcon(en.championName)}
                  alt={en.championName}
                  width={20}
                  height={20}
                  className="h-5 w-5 rounded border border-slate-700 object-cover shrink-0"
                />
                <span className="text-[10px] font-bold text-slate-200 truncate">
                  {en.championName}
                </span>
              </div>

              <button
                type="button"
                onClick={() => toggleFlash(en.championName)}
                title={onCd ? "クリックでリセット" : "クリックでフラッシュ300秒計測開始"}
                className={`shrink-0 min-w-[54px] rounded-md border px-2 py-0.5 text-[10px] font-mono font-black transition cursor-pointer ${
                  almostUp
                    ? "border-rose-400/80 bg-rose-950/90 text-rose-200 animate-pulse"
                    : onCd
                    ? "border-amber-400/70 bg-amber-950/85 text-amber-200"
                    : "border-emerald-500/40 bg-emerald-950/60 text-emerald-300 hover:border-amber-400 hover:text-amber-200"
                }`}
              >
                {onCd ? formatMmSs(remaining) : "F UP"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
