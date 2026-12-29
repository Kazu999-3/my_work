"use client";

import Image from "next/image";
import { Shield, Sparkles, Swords, Users, AlertTriangle, X } from "lucide-react";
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

export default function DraftAdvisorHud({
  session,
  advice,
  loading,
  onClosePreview,
}: DraftAdvisorHudProps) {
  return (
    <div className="fixed inset-x-0 top-3 z-40 flex justify-center px-3 pointer-events-none select-none">
      <div className="pointer-events-auto w-full max-w-2xl rounded-2xl border border-cyan-500/40 bg-slate-950/92 p-3.5 shadow-[0_12px_40px_rgba(0,0,0,0.8)] ring-1 ring-cyan-500/20 backdrop-blur-md space-y-2.5 text-left">
        {/* ヘッダー */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-950/80 px-2 py-0.5 text-[10px] font-black text-cyan-200">
              <Sparkles className="h-3 w-3 text-cyan-400" />
              ドラフトアドバイス
            </span>
            <span className="text-[11px] font-mono font-bold text-slate-300">
              ロール: {session.myRole || "JUNGLE"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {advice && (
              <span className="text-[10px] font-bold text-slate-300">
                {advice.diagnosis.summary}
              </span>
            )}
            {onClosePreview && (
              <button
                type="button"
                onClick={onClosePreview}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:border-cyan-400 hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
                閉じる
              </button>
            )}
          </div>
        </div>

        {/* 現在のピック状況（味方 vs 敵） */}
        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-1.5">
            <div className="font-bold text-emerald-300 mb-1 flex items-center gap-1">
              <Users className="h-3 w-3" /> 味方ピック
            </div>
            <div className="flex flex-wrap gap-1">
              {session.allyChampions.length > 0 ? (
                session.allyChampions.map((c, i) => (
                  <span key={`${c}-${i}`} className="rounded bg-slate-900/90 border border-emerald-500/30 px-1.5 py-0.5 font-bold text-slate-100">
                    {c}
                  </span>
                ))
              ) : (
                <span className="text-slate-400">選択待ち…</span>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 px-2.5 py-1.5">
            <div className="font-bold text-rose-300 mb-1 flex items-center gap-1">
              <Swords className="h-3 w-3" /> 敵ピック
            </div>
            <div className="flex flex-wrap gap-1">
              {session.enemyChampions.length > 0 ? (
                session.enemyChampions.map((c, i) => (
                  <span key={`${c}-${i}`} className="rounded bg-slate-900/90 border border-rose-500/30 px-1.5 py-0.5 font-bold text-slate-100">
                    {c}
                  </span>
                ))
              ) : (
                <span className="text-slate-400">選択待ち…</span>
              )}
            </div>
          </div>
        </div>

        {/* 構成バランス警告 */}
        {advice && advice.diagnosis.warnings.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-950/35 px-2.5 py-1.5 text-[10px]">
            <span className="flex items-center gap-1 font-black text-amber-300">
              <Shield className="h-3 w-3" /> 構成不足:
            </span>
            {advice.diagnosis.warnings.map((w) => (
              <span key={w} className="rounded-full border border-amber-400/40 bg-amber-950/80 px-2 py-0.5 font-bold text-amber-200">
                {w}
              </span>
            ))}
          </div>
        )}

        {/* 推奨ピック TOP3（カウンター＆シナジー理由付き） */}
        {loading ? (
          <div className="py-3 text-center text-[11px] font-bold text-cyan-300">
            カウンター＆味方シナジーを解析中…
          </div>
        ) : advice && advice.recommendations.length > 0 ? (
          <div className="space-y-1.5">
            {advice.recommendations.map((rec, idx) => (
              <div
                key={rec.championId}
                className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-2"
              >
                <div className="relative shrink-0">
                  <Image
                    src={getChampIcon(rec.championId)}
                    alt={rec.jpName}
                    width={36}
                    height={36}
                    className="h-9 w-9 rounded-lg border border-cyan-500/40 object-cover"
                  />
                  <span
                    className={`absolute -top-1 -left-1 rounded px-1 text-[9px] font-black border ${TIER_STYLE[rec.tier]}`}
                  >
                    {idx + 1}位 {rec.tier}
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-white">{rec.jpName}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-mono font-bold text-slate-300">
                        {rec.damage}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] font-black text-cyan-300 tabular-nums">
                      適合度 {rec.score}点
                    </span>
                  </div>

                  {/* カウンター理由 */}
                  {rec.counterReasons.length > 0 && (
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {rec.counterReasons.map((r) => (
                        <span
                          key={r}
                          className="rounded border border-rose-500/35 bg-rose-950/60 px-1.5 py-0.5 font-bold text-rose-200"
                        >
                          ⚔️ {r}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* 味方シナジー・構成補完理由 */}
                  {rec.synergyReasons.length > 0 && (
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {rec.synergyReasons.map((r) => (
                        <span
                          key={r}
                          className="rounded border border-emerald-500/35 bg-emerald-950/60 px-1.5 py-0.5 font-bold text-emerald-200"
                        >
                          🤝 {r}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* 対面メモ or 注意点 */}
                  {rec.matchupMemo && (
                    <div className="text-[10px] font-bold text-amber-200 truncate" title={rec.matchupMemo}>
                      📝 {rec.matchupMemo}
                    </div>
                  )}
                  {rec.caution && (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-amber-300">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {rec.caution}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-2 text-center text-[11px] text-slate-400">
            敵味方のピックが確定すると候補が表示されます。
          </div>
        )}
      </div>
    </div>
  );
}
