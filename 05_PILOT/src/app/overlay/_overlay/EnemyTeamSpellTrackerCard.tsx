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
  embedded?: boolean;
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
  if (p === "TOP") return "T";
  if (p === "JUNGLE" || p === "JG") return "J";
  if (p === "MIDDLE" || p === "MID") return "M";
  if (p === "BOTTOM" || p === "BOT" || p === "ADC") return "B";
  if (p === "UTILITY" || p === "SUPPORT" || p === "SUP") return "S";
  return "-";
}

export default function EnemyTeamSpellTrackerCard({
  inGame,
  gameTimeSec,
  enemies,
  interactiveHint = false,
  embedded = false,
}: EnemyTeamSpellTrackerCardProps) {
  const [flashReadyAt, setFlashReadyAt] = useState<Record<string, number>>({});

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

  const wrapperClass = embedded
    ? "space-y-1 tabular-nums"
    : `rounded-2xl border bg-slate-950/82 p-2 shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md w-56 space-y-1 tabular-nums ${
        interactiveHint
          ? "border-amber-400/75 ring-1 ring-amber-400/40"
          : "border-cyan-500/25 ring-1 ring-cyan-500/15"
      }`;

  return (
    <div className={wrapperClass}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-[9px] font-black text-amber-300">
          <Zap className="h-2.5 w-2.5 text-amber-400" />
          敵フラッシュ (5人)
        </span>
        <div className="flex items-center gap-1">
          <span
            className={`rounded px-1 py-0.2 text-[8px] font-mono font-bold ${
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

      {/* 横5列の超コンパクトアイコン並び（高さ1行分） */}
      <div className="grid grid-cols-5 gap-1">
        {sortedEnemies.slice(0, 5).map((en) => {
          const readyAt = flashReadyAt[en.championName];
          const remaining = typeof readyAt === "number" ? Math.max(0, Math.ceil(readyAt - gameTimeSec)) : 0;
          const onCd = remaining > 0;
          const almostUp = onCd && remaining <= 30;

          return (
            <button
              key={`${en.position}-${en.championName}`}
              type="button"
              onClick={() => toggleFlash(en.championName)}
              title={`${en.championName} (${en.position}) — ${onCd ? "クリックでリセット" : "クリックで300秒計測"}`}
              className={`flex flex-col items-center gap-0.5 rounded-lg border p-1 transition cursor-pointer ${
                almostUp
                  ? "border-rose-400/80 bg-rose-950/60 animate-pulse"
                  : onCd
                  ? "border-amber-400/70 bg-amber-950/55"
                  : "border-slate-700/50 bg-slate-950/35 hover:border-amber-400/70"
              }`}
            >
              <div className="relative">
                <Image
                  src={getChampIcon(en.championName)}
                  alt={en.championName}
                  width={24}
                  height={24}
                  className={`h-6 w-6 rounded object-cover ${onCd ? "opacity-55 grayscale-[40%]" : ""}`}
                />
                <span className="absolute -top-1 -left-1 rounded bg-slate-950/90 px-0.5 text-[7px] font-mono font-black text-slate-300">
                  {shortRoleLabel(en.position)}
                </span>
              </div>
              <span
                className={`text-[8px] font-mono font-black leading-none ${
                  almostUp
                    ? "text-rose-200"
                    : onCd
                    ? "text-amber-200"
                    : "text-emerald-300"
                }`}
              >
                {onCd ? formatMmSs(remaining) : "UP"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
