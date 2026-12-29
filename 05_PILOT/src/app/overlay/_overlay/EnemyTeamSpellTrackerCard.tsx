"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Zap, RotateCcw } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import { normalizeChampionName } from "@/lib/championNames";
import { formatMmSs } from "@/lib/hudOverlayMetrics";

export interface EnemySpellPlayer {
  championName: string;
  position: string;
  level?: number;
  spell1?: string;
  spell2?: string;
}

interface EnemyTeamSpellTrackerCardProps {
  inGame: boolean;
  gameTimeSec: number;
  enemies: EnemySpellPlayer[];
  interactiveHint?: boolean;
  embedded?: boolean;
}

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

export interface SpellSpec {
  short: string;
  cdSec: number;
  idleColor: string;
}

export function resolveSpellSpec(rawName?: string, fallbackShort: string = "F"): SpellSpec {
  const s = String(rawName || "").trim().toLowerCase();
  if (!s) {
    return {
      short: fallbackShort,
      cdSec: fallbackShort === "F" ? 300 : 210,
      idleColor: "text-amber-200 border-amber-500/35",
    };
  }
  if (s.includes("flash") || s.includes("フラッシュ")) {
    return { short: "F", cdSec: 300, idleColor: "text-yellow-200 border-yellow-500/40" };
  }
  if (s.includes("teleport") || s.includes("テレポート")) {
    return { short: "TP", cdSec: 300, idleColor: "text-purple-200 border-purple-500/40" };
  }
  if (s.includes("ignite") || s.includes("イグナイト")) {
    return { short: "IG", cdSec: 180, idleColor: "text-orange-200 border-orange-500/40" };
  }
  if (s.includes("ghost") || s.includes("ゴースト")) {
    return { short: "GH", cdSec: 210, idleColor: "text-sky-200 border-sky-500/40" };
  }
  if (s.includes("heal") || s.includes("ヒール")) {
    return { short: "HL", cdSec: 240, idleColor: "text-emerald-200 border-emerald-500/40" };
  }
  if (s.includes("exhaust") || s.includes("イグゾースト")) {
    return { short: "EX", cdSec: 210, idleColor: "text-amber-200 border-amber-500/40" };
  }
  if (s.includes("barrier") || s.includes("バリア")) {
    return { short: "BR", cdSec: 180, idleColor: "text-amber-100 border-amber-400/40" };
  }
  if (s.includes("cleanse") || s.includes("クレンズ")) {
    return { short: "CL", cdSec: 210, idleColor: "text-cyan-200 border-cyan-500/40" };
  }
  if (s.includes("smite") || s.includes("スマイト")) {
    return { short: "SM", cdSec: 90, idleColor: "text-orange-300 border-orange-500/40" };
  }
  return { short: fallbackShort, cdSec: 240, idleColor: "text-slate-200 border-slate-600/50" };
}

export function estimateUltCdSec(level?: number): number {
  const lv = Number(level || 6);
  if (lv >= 16) return 75;
  if (lv >= 11) return 90;
  return 110;
}

export default function EnemyTeamSpellTrackerCard({
  inGame,
  gameTimeSec,
  enemies,
  interactiveHint = false,
  embedded = false,
}: EnemyTeamSpellTrackerCardProps) {
  // key: `${championName}::sp1 | sp2 | ult` -> 復活予定の gameTimeSec
  const [readyAtMap, setReadyAtMap] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!inGame) {
      setReadyAtMap({});
    }
  }, [inGame]);

  const sortedEnemies = [...enemies].sort((a, b) => {
    const ra = ROLE_ORDER[String(a.position || "").toUpperCase()] ?? 9;
    const rb = ROLE_ORDER[String(b.position || "").toUpperCase()] ?? 9;
    return ra - rb;
  });

  if (sortedEnemies.length === 0) return null;

  const toggleCooldown = (key: string, cdSec: number) => {
    setReadyAtMap((prev) => {
      const existing = prev[key];
      if (typeof existing === "number" && existing > gameTimeSec) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: gameTimeSec + cdSec };
    });
  };

  const resetAll = () => setReadyAtMap({});

  const wrapperClass = embedded
    ? "space-y-1 tabular-nums"
    : `rounded-2xl border bg-slate-950/50 p-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-sm w-60 space-y-1 tabular-nums ${
        interactiveHint
          ? "border-amber-400/75 ring-1 ring-amber-400/40"
          : "border-cyan-500/25 ring-1 ring-cyan-500/15"
      }`;

  return (
    <div className={wrapperClass}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-[9px] font-black text-amber-300">
          <Zap className="h-2.5 w-2.5 text-amber-400" />
          敵5人 サモスペ & ULT
        </span>
        <div className="flex items-center gap-1">
          <span
            className={`rounded px-1 py-0.2 text-[8px] font-mono font-bold ${
              interactiveHint
                ? "bg-amber-500/25 text-amber-200 border border-amber-400/60"
                : "bg-slate-900/60 text-slate-300 border border-slate-700/60"
            }`}
          >
            {interactiveHint ? "クリック可" : "ホバーで操作"}
          </span>
          <button
            type="button"
            onClick={resetAll}
            title="全員のCDタイマーをリセット"
            className="rounded p-0.5 text-slate-400 hover:text-white hover:bg-slate-800/70 cursor-pointer"
          >
            <RotateCcw className="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      {/* 敵5人 × 3ボタン（スペル1 / スペル2 / R(ULT)） */}
      <div className="space-y-1">
        {sortedEnemies.slice(0, 5).map((en) => {
          const canonicalId = normalizeChampionName(en.championName) || en.championName;
          const sp1 = resolveSpellSpec(en.spell1, "D");
          const sp2 = resolveSpellSpec(en.spell2, "F");
          const ultCd = estimateUltCdSec(en.level);

          const buttons = [
            { slot: "sp1", label: sp1.short, cdSec: sp1.cdSec, idleColor: sp1.idleColor, title: `${en.championName} ${en.spell1 || "スペル1"} (${sp1.cdSec}s)` },
            { slot: "sp2", label: sp2.short, cdSec: sp2.cdSec, idleColor: sp2.idleColor, title: `${en.championName} ${en.spell2 || "スペル2"} (${sp2.cdSec}s)` },
            { slot: "ult", label: "R", cdSec: ultCd, idleColor: "text-rose-200 border-rose-500/40", title: `${en.championName} ULT (${ultCd}s目安)` },
          ];

          return (
            <div
              key={`${en.position}-${en.championName}`}
              className="flex items-center justify-between gap-1 rounded-lg border border-slate-700/45 bg-slate-950/35 px-1.5 py-0.5"
            >
              <div className="flex items-center gap-1 shrink-0">
                <span className="w-3 text-[8px] font-mono font-black text-slate-400 text-center">
                  {shortRoleLabel(en.position)}
                </span>
                <Image
                  src={getChampIcon(canonicalId)}
                  alt={en.championName}
                  width={20}
                  height={20}
                  unoptimized
                  className="h-5 w-5 rounded border border-slate-600/60 object-cover shrink-0"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 flex-1 min-w-0">
                {buttons.map((b) => {
                  const key = `${en.championName}::${b.slot}`;
                  const readyAt = readyAtMap[key];
                  const remaining =
                    typeof readyAt === "number" ? Math.max(0, Math.ceil(readyAt - gameTimeSec)) : 0;
                  const onCd = remaining > 0;
                  const almostUp = onCd && remaining <= 20;

                  return (
                    <button
                      key={b.slot}
                      type="button"
                      onClick={() => toggleCooldown(key, b.cdSec)}
                      title={onCd ? `${b.title} — クリックでリセット` : `${b.title} — クリックで計測開始`}
                      className={`rounded border px-1 py-0.5 text-[9px] font-mono font-black leading-none text-center transition cursor-pointer ${
                        almostUp
                          ? "border-rose-400/85 bg-rose-950/75 text-rose-100 animate-pulse"
                          : onCd
                          ? "border-amber-400/75 bg-amber-950/65 text-amber-200"
                          : `bg-slate-950/45 ${b.idleColor} hover:border-white/70`
                      }`}
                    >
                      {onCd ? formatMmSs(remaining) : b.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
