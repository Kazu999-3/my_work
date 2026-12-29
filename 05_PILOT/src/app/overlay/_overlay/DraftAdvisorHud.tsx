"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Shield, Sparkles, AlertTriangle, X, Ban, Minimize2, Maximize2, ArrowLeftRight } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import type { DraftAdviceResult } from "@/lib/draftAdvisor";

export interface LiveChampSelectPayload {
  inChampSelect: boolean;
  myRole?: string;
  allyChampions: string[];
  enemyChampions: string[];
  bannedChampions?: string[];
  phase?: string;
}

interface DraftAdvisorHudProps {
  session: LiveChampSelectPayload;
  advice: DraftAdviceResult | null;
  loading: boolean;
  onClosePreview?: () => void;
}

const TIER_STYLE: Record<'S' | 'A' | 'B', string> = {
  S: "border-amber-400/70 bg-amber-500/20 text-amber-200",
  A: "border-cyan-400/60 bg-cyan-500/20 text-cyan-200",
  B: "border-slate-600 bg-slate-800/80 text-slate-300",
};

const SIDE_STORAGE_KEY = "pilot_draft_hud_side_v1";

export default function DraftAdvisorHud({
  session,
  advice,
  loading,
  onClosePreview,
}: DraftAdvisorHudProps) {
  const [side, setSide] = useState<"right" | "left">("right");
  const [collapsed, setCollapsed] = useState<boolean>(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDE_STORAGE_KEY);
      if (saved === "left" || saved === "right") setSide(saved);
    } catch {}
  }, []);

  const toggleSide = () => {
    const next = side === "right" ? "left" : "right";
    setSide(next);
    try {
      localStorage.setItem(SIDE_STORAGE_KEY, next);
    } catch {}
  };

  const anchorClass = side === "right" ? "right-3" : "left-3";

  // 最小化時は端に極小ピルだけ残して操作の邪魔を一切しない
  if (collapsed) {
    return (
      <div className={`fixed top-14 ${anchorClass} z-40 pointer-events-auto select-none`}>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="ドラフトアドバイスを展開（F9でクリック操作ON）"
          className="flex items-center gap-1.5 rounded-full border border-cyan-500/45 bg-slate-950/55 px-3 py-1.5 text-[11px] font-black text-cyan-200 shadow-xl backdrop-blur-sm hover:border-cyan-300 cursor-pointer drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
        >
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
          <span>ドラフト ({session.myRole || "JG"})</span>
          <Maximize2 className="h-3 w-3 text-slate-400" />
        </button>
      </div>
    );
  }

  return (
    <div className={`fixed top-14 ${anchorClass} z-40 w-72 max-h-[82vh] overflow-y-auto pointer-events-auto select-none`}>
      <div className="rounded-2xl border border-cyan-500/35 bg-slate-950/55 p-2.5 shadow-[0_10px_32px_rgba(0,0,0,0.5)] ring-1 ring-cyan-500/15 backdrop-blur-sm space-y-2 text-left drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
        {/* コンパクトヘッダー（左右移動・折りたたみ付き） */}
        <div className="flex items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span className="text-[11px] font-black text-cyan-200 truncate">
              ドラフト ({session.myRole || "JG"})
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleSide}
              title={side === "right" ? "左端へ移動" : "右端へ移動"}
              className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-cyan-400 hover:text-white cursor-pointer"
            >
              <ArrowLeftRight className="h-2.5 w-2.5" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="小さく折りたたむ"
              className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-cyan-400 hover:text-white cursor-pointer"
            >
              <Minimize2 className="h-2.5 w-2.5" />
            </button>
            {onClosePreview && (
              <button
                type="button"
                onClick={onClosePreview}
                title="プレビューを閉じる"
                className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-rose-400 hover:text-white cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>

        {/* 構成バランス1行サマリー＆警告 */}
        {advice && (
          <div className="space-y-1">
            <div className="text-[10px] font-bold text-slate-300">
              {advice.diagnosis.summary}
            </div>
            {advice.diagnosis.warnings.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {advice.diagnosis.warnings.map((w) => (
                  <span
                    key={w}
                    className="inline-flex items-center gap-0.5 rounded border border-amber-400/45 bg-amber-950/75 px-1.5 py-0.5 text-[9px] font-bold text-amber-200"
                  >
                    <Shield className="h-2.5 w-2.5 shrink-0" />
                    {w}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 🚫 現行OP.GGメタ × 自プール天敵 BAN候補 TOP3 */}
        {advice && advice.banRecommendations && advice.banRecommendations.length > 0 && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-black text-rose-300">
              <span className="flex items-center gap-1">
                <Ban className="h-3 w-3" /> おすすめBAN (現メタ)
              </span>
              <span className="text-[9px] font-mono text-rose-300/80">
                {advice.metaSource || "Lolalytics"}準拠
              </span>
            </div>
            <div className="space-y-1">
              {advice.banRecommendations.map((ban) => (
                <div
                  key={ban.championId}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-slate-950/40 px-1.5 py-1"
                >
                  <Image
                    src={getChampIcon(ban.championId)}
                    alt={ban.jpName}
                    width={22}
                    height={22}
                    className="h-5 w-5 rounded border border-rose-400/40 object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-black text-white truncate">{ban.jpName}</span>
                      <span className="text-[9px] font-mono font-bold text-rose-300 shrink-0">
                        {ban.tierLabel}
                      </span>
                    </div>
                    <div className="text-[9px] text-rose-200/90 truncate" title={ban.reason}>
                      {ban.reason}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ✨ おすすめピック TOP3（カウンター＆シナジー理由付き） */}
        {loading ? (
          <div className="py-2 text-center text-[10px] font-bold text-cyan-300">
            メタ＆相性を解析中…
          </div>
        ) : advice && advice.recommendations.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[10px] font-black text-cyan-300">✨ おすすめピック TOP3</div>
            {advice.recommendations.map((rec, idx) => (
              <div
                key={rec.championId}
                className="flex items-start gap-2 rounded-xl border border-slate-700/60 bg-slate-950/40 p-1.5"
              >
                <div className="relative shrink-0">
                  <Image
                    src={getChampIcon(rec.championId)}
                    alt={rec.jpName}
                    width={28}
                    height={28}
                    className="h-7 w-7 rounded-md border border-cyan-500/40 object-cover"
                  />
                  <span
                    className={`absolute -top-1 -left-1 rounded px-1 text-[8px] font-black border ${TIER_STYLE[rec.tier]}`}
                  >
                    {idx + 1}
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[11px] font-black text-white truncate">{rec.jpName}</span>
                      <span className="rounded bg-slate-800 px-1 text-[8px] font-mono font-bold text-slate-300">
                        {rec.damage}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] font-black text-cyan-300 tabular-nums shrink-0">
                      {rec.score}点
                    </span>
                  </div>

                  {rec.counterReasons.length > 0 && (
                    <div className="text-[9px] font-bold text-rose-200 leading-snug">
                      ⚔️ {rec.counterReasons.join(" / ")}
                    </div>
                  )}
                  {rec.synergyReasons.length > 0 && (
                    <div className="text-[9px] font-bold text-emerald-200 leading-snug">
                      🤝 {rec.synergyReasons.join(" / ")}
                    </div>
                  )}
                  {rec.matchupMemo && (
                    <div className="text-[9px] font-bold text-amber-200 truncate" title={rec.matchupMemo}>
                      📝 {rec.matchupMemo}
                    </div>
                  )}
                  {rec.caution && (
                    <div className="flex items-center gap-0.5 text-[9px] font-bold text-amber-300">
                      <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{rec.caution}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-1.5 text-center text-[10px] text-slate-400">
            ピック確定で候補を表示します
          </div>
        )}
      </div>
    </div>
  );
}
