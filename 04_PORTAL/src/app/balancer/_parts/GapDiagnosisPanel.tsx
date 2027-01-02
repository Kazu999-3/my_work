"use client";

import React from "react";
import { getPlayerBandMmr } from "../../../lib/balancer/tierBand";

// 格差診断（対面が組めない外れ値の警告）
// 2026-10-07: app/balancer/page.tsx（3,029行）から分割。
// 2027-01-02: 見学固定除外・最高レーンMMR（getPlayerBandMmr）基準へ統一。
export default function GapDiagnosisPanel({ handicapIds, handleInputChange, toggleHandicap, gapDiagnosis, HANDICAP_MMR_PENALTY }: {
  handicapIds: any[];
  handleInputChange: (uid: string, field: string, value: any) => any;
  toggleHandicap: (id: any) => any;
  gapDiagnosis: { orphans: { player: any; gap: number; nearest: number; mmr?: number }[]; spread: number };
  HANDICAP_MMR_PENALTY: number;
}) {
  return (
    <div className="bg-surface border border-danger-edge-soft rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm font-black text-danger-700">⚠️ レート差の警告</span>
        <span className="text-[10px] text-muted-strong">最高レーンMMR幅 {gapDiagnosis.spread} — 近い実力の相手がいない人がいます</span>
      </div>
      <div className="space-y-2">
        {gapDiagnosis.orphans.map(({ player: p, gap, nearest, mmr }) => {
          const displayMmr = mmr ?? getPlayerBandMmr(p);
          return (
            <div key={p.id} className="flex items-center justify-between gap-3 flex-wrap bg-black/[0.04] rounded-lg px-3 py-2 border border-border">
              <div className="text-xs text-foreground-subtle min-w-0">
                <span className="font-black text-foreground">{p.name}</span>
                <span className="text-muted-strong font-mono ml-2" title={`最高レーンMMR: ${displayMmr} / 代表MMR: ${p.mmr || 1200}`}>
                  最高 {displayMmr}
                </span>
                <span className="text-danger-700 ml-2">次点 {nearest}（差 {gap}）</span>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleInputChange(p.id, 'is_spectator_fixed', true)}
                  className="text-[10px] font-bold px-2.5 py-1.5 min-h-[36px] rounded-lg bg-primary-100 text-primary-700 border border-primary-edge-soft hover:bg-primary-200 cursor-pointer transition"
                >
                  見学に回す
                </button>
                <button
                  type="button"
                  onClick={() => toggleHandicap(p.id)}
                  className={`text-[10px] font-bold px-2.5 py-1.5 min-h-[36px] rounded-lg border cursor-pointer transition ${handicapIds.includes(p.id) ? 'bg-primary-600 text-white border-primary-edge-strong' : 'bg-primary-100 text-primary-700 border-primary-edge-soft hover:bg-primary-200'}`}
                >
                  {handicapIds.includes(p.id) ? '✓ ハンデ参加' : 'ハンデ参加'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted-strong">
        「見学に回す」と今回は出場しません（見学固定のため待機優先度は付きません）。ハンデ参加は<strong className="text-primary-700">チーム分けの計算上のみMMRを{HANDICAP_MMR_PENALTY}下げて</strong>格差を緩和します（実際のMMR・戦績は変わりません）。
      </p>
    </div>
  );
}
