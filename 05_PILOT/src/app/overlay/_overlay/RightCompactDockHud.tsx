"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Coins, Compass, Minimize2, Settings, Zap, ArrowLeftRight, Target, AlertTriangle, Sparkles, Eye, RotateCcw } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import { normalizeChampionName } from "@/lib/championNames";
import type { MacroPriorityReport } from "@/lib/lanePriorityCalculator";
import type { TacticalInsight } from "@/lib/referenceSearch";
import type { HabitRadarSummary } from "@/lib/habitRadar";
import type { NextMatchRule } from "@/lib/nextMatchRule";
import {
  formatMmSs,
  type MetricDisplay,
  type ObjectiveBuffDisplay,
  type ScoreboardGoldDiffSummary,
} from "@/lib/hudOverlayMetrics";
import { evaluateOverlayShopAndVision } from "@/lib/overlayNativeBridge";
import type { HudActionAdviceResult } from "@/lib/hudActionAdvisor";
import type { OverlayHudPrefs } from "@/lib/overlayHudPrefs";
import {
  estimateUltCdSec,
  resolveSpellSpec,
  type EnemySpellPlayer,
} from "./EnemyTeamSpellTrackerCard";

interface RightCompactDockHudProps {
  gameTimeSec: number;
  championName: string;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  wardScore: number;
  currentGold: number;
  goldPerMin: number;
  killParticipation: number;
  isDead: boolean;
  isJungle: boolean;
  items: number[];
  lastVisionChangeSec: number;
  hudPosition: "top-right" | "top-left" | "bottom-right" | "bottom-left";
  hudScale: number;
  isStaleInGame: boolean;
  staleSec: number;
  dragonCd: MetricDisplay;
  baronCd: MetricDisplay;
  baronBuff: ObjectiveBuffDisplay | null;
  elderBuff: ObjectiveBuffDisplay | null;
  prioReport: MacroPriorityReport | null;
  actionAdvice?: HudActionAdviceResult | null;
  scoreboardGoldDiff: ScoreboardGoldDiffSummary;
  enemies: EnemySpellPlayer[];
  enemyChampName: string | null;
  missionLine: string | null;
  nextRule: NextMatchRule | null;
  tacticalInsight: TacticalInsight | null;
  habit:
    | { status: "idle" | "loading" | "none" }
    | { status: "ready"; radar: HabitRadarSummary };
  benchmark?: {
    tier: string;
    role: string;
    csPerMin: number | null;
    visionPerMin: number | null;
    deaths: number | null;
  } | null;
  topWeaknesses?: Array<{ label: string; count: number; weightedScore: number }>;
  matchupNotes?: string[];
  scouterTags?: Array<{ label: string; tone: "positive" | "warning" | "info" }>;
  nativeInteractive: boolean;
  prefs: OverlayHudPrefs;
  settingsOpen: boolean;
  onChangePosition: () => void;
  onOpenSettings: () => void;
  onSwitchFocusMode: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function formatShortGold(g: number): string {
  const sign = g >= 0 ? "+" : "";
  if (Math.abs(g) >= 1000) return `${sign}${(g / 1000).toFixed(1)}k`;
  return `${sign}${g}`;
}

function normalizeEnemyRoleKey(pos?: string): "TOP" | "JUNGLE" | "MID" | "BOT" | "SUP" | null {
  const p = String(pos || "").toUpperCase();
  if (p === "TOP") return "TOP";
  if (p === "JUNGLE" || p === "JG") return "JUNGLE";
  if (p === "MIDDLE" || p === "MID") return "MID";
  if (p === "BOTTOM" || p === "BOT" || p === "ADC") return "BOT";
  if (p === "UTILITY" || p === "SUPPORT" || p === "SUP") return "SUP";
  return null;
}

export default function RightCompactDockHud(props: RightCompactDockHudProps) {
  const {
    gameTimeSec,
    championName,
    level,
    kills,
    deaths,
    assists,
    cs,
    wardScore,
    currentGold,
    goldPerMin,
    killParticipation,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
    hudPosition,
    hudScale,
    isStaleInGame,
    staleSec,
    dragonCd,
    baronCd,
    baronBuff,
    elderBuff,
    prioReport,
    actionAdvice,
    scoreboardGoldDiff,
    enemies,
    enemyChampName,
    missionLine,
    nextRule,
    tacticalInsight,
    habit,
    benchmark,
    topWeaknesses,
    matchupNotes,
    scouterTags,
    nativeInteractive,
    prefs,
    settingsOpen,
    onChangePosition,
    onOpenSettings,
    onSwitchFocusMode,
  } = props;

  const mins = Math.max(1, gameTimeSec / 60);
  const curCsNum = cs / mins;
  const curVisNum = gameTimeSec > 60 ? wardScore / mins : 0;
  const csPerMin = curCsNum.toFixed(1);
  const visPerMin = curVisNum.toFixed(2);
  const csBenchDiff = benchmark?.csPerMin != null ? Number((curCsNum - benchmark.csPerMin).toFixed(1)) : null;
  const visBenchDiff = benchmark?.visionPerMin != null ? Number((curVisNum - benchmark.visionPerMin).toFixed(2)) : null;

  const shopAndVision = evaluateOverlayShopAndVision({
    gameTimeSec,
    level,
    currentGold,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
  });

  const [spellReadyAtMap, setSpellReadyAtMap] = useState<Record<string, number>>({});

  useEffect(() => {
    if (enemies.length === 0) {
      setSpellReadyAtMap({});
    }
  }, [enemies.length]);

  const toggleEnemySpellCd = (key: string, cdSec: number) => {
    setSpellReadyAtMap((prev) => {
      const existing = prev[key];
      if (typeof existing === "number" && existing > gameTimeSec) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: gameTimeSec + cdSec };
    });
  };

  // 左右は hudPosition の left/right に従う（既定はミニマップ真上の右端）
  const isLeft = hudPosition === "top-left" || hudPosition === "bottom-left";
  const dockAnchor = isLeft ? "left-3 top-3" : "right-3 top-3";
  const scaleOrigin = isLeft ? "top left" : "top right";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none font-sans pointer-events-none">
      {/* 右端（または左端）コンパクト1列ドック：上端・反対側・中央を100%クリアに保つ */}
      <div
        className={`absolute ${dockAnchor} w-[336px] max-h-[92vh] overflow-y-auto pointer-events-auto transition-transform duration-200`}
        style={{ transform: `scale(${hudScale})`, transformOrigin: scaleOrigin }}
      >
        <div className="rounded-2xl border border-cyan-500/40 bg-slate-950/60 p-3 shadow-[0_8px_24px_rgba(0,0,0,0.55)] ring-1 ring-cyan-500/15 backdrop-blur-sm space-y-2.5 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {/* 接続断インジケータ */}
          {isStaleInGame && (
            <div className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/60 bg-rose-950/85 px-2.5 py-1 text-[11px] font-black text-rose-200">
              <span className="h-2 w-2 rounded-full bg-rose-400 animate-ping" />
              更新停止 {staleSec}秒前
            </div>
          )}

          {/* ① 極薄ヘッダー: 1コア残G ＆ 操作ボタン（使用キャラ/時計/KDA/所持Gはゲーム内重複のため非表示） */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1.5">
            <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-amber-300 min-w-0">
              <Coins className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span>
                1コア残 {Math.max(0, 3100 - currentGold).toLocaleString()}G
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onChangePosition}
                title={isLeft ? "右端へ移動" : "左端へ移動"}
                className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-cyan-400 hover:text-white cursor-pointer"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-expanded={settingsOpen}
                title="表示項目のON/OFF設定"
                className={`rounded border p-1.5 cursor-pointer ${
                  settingsOpen
                    ? "border-amber-400/80 bg-amber-500/20 text-amber-200"
                    : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400 hover:text-white"
                }`}
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onSwitchFocusMode}
                title="上端極細1行モードへ切替 [F10]"
                className="rounded border border-cyan-500/40 bg-cyan-950/80 p-1.5 text-cyan-200 hover:border-cyan-300 cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* ①-B 行動トリガー1行バナー（リコール通知 ＆ オブジェクトギブ推奨ブレーキ） */}
          {prefs.showActionAdvisor && actionAdvice?.primaryBanner && (
            <div
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-black leading-snug break-words ${
                actionAdvice.primaryBanner.tone === "rose"
                  ? "border-rose-400/70 bg-rose-950/75 text-rose-100"
                  : actionAdvice.primaryBanner.tone === "cyan"
                    ? "border-cyan-400/70 bg-cyan-950/75 text-cyan-100"
                    : "border-amber-400/70 bg-amber-950/75 text-amber-100"
              }`}
            >
              {actionAdvice.primaryBanner.text}
            </div>
          )}

          {/* ② パフォーマンス4指標（2×2 グリッド・目標ランク比付き） */}
          <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
            <div className="rounded-lg bg-slate-950/45 border border-slate-700/60 px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[11px] text-slate-300 font-bold">CS/分</span>
              <span className={`font-black ${csBenchDiff == null ? "text-emerald-300" : csBenchDiff >= 0 ? "text-emerald-300" : csBenchDiff >= -0.6 ? "text-amber-300" : "text-rose-300"}`}>
                {csPerMin}
                {csBenchDiff != null && (
                  <span className="text-[10px] ml-0.5 opacity-90">({csBenchDiff >= 0 ? "+" : ""}{csBenchDiff})</span>
                )}
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/45 border border-slate-700/60 px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[11px] text-slate-300 font-bold">G/分</span>
              <span className="font-black text-amber-300">{goldPerMin}</span>
            </div>
            <div className="rounded-lg bg-slate-950/45 border border-slate-700/60 px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[11px] text-slate-300 font-bold">KP</span>
              <span className="font-black text-sky-300">{killParticipation}%</span>
            </div>
            <div className="rounded-lg bg-slate-950/45 border border-slate-700/60 px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[11px] text-slate-300 font-bold">視界</span>
              <span className={`font-black ${visBenchDiff == null ? "text-cyan-300" : visBenchDiff >= 0 ? "text-emerald-300" : visBenchDiff >= -0.15 ? "text-amber-300" : "text-rose-300"}`}>
                {visPerMin}
                {visBenchDiff != null && (
                  <span className="text-[10px] ml-0.5 opacity-90">({visBenchDiff >= 0 ? "+" : ""}{visBenchDiff})</span>
                )}
              </span>
            </div>
          </div>

          {/* ③ オブジェクト湧き（アイコン省略版） ＆ バロン/エルダーバフ残時間 */}
          {prefs.showFullObjTimers && (
            <div className="space-y-1.5 border-t border-slate-700/60 pt-2">
              <div className="grid grid-cols-2 gap-1.5">
                <div
                  className="rounded-lg bg-slate-950/45 border border-amber-500/40 px-2.5 py-1.5 flex items-center justify-between"
                  title={dragonCd.isElder ? "エルダー・ドラゴン" : "ドラゴン"}
                >
                  <span className="text-sm leading-none">
                    {dragonCd.isElder ? "🔥" : "🐉"}
                  </span>
                  <span className={`font-mono text-[13px] font-black ${dragonCd.status === "ready" ? "text-amber-300" : "text-slate-400"}`}>
                    {dragonCd.label}
                  </span>
                </div>
                <div
                  className="rounded-lg bg-slate-950/45 border border-purple-500/40 px-2.5 py-1.5 flex items-center justify-between"
                  title="バロン・ナッシャー"
                >
                  <span className="text-sm leading-none">👾</span>
                  <span className={`font-mono text-[13px] font-black ${baronCd.status === "ready" ? "text-purple-300" : "text-slate-400"}`}>
                    {baronCd.label}
                  </span>
                </div>
              </div>
              {baronBuff && (
                <div className="rounded-lg bg-purple-950/55 border border-purple-400/60 px-2.5 py-1.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-purple-200 font-black">
                      👾 {baronBuff.owner === "ally" ? "味方" : baronBuff.owner === "enemy" ? "敵" : ""}バフ
                    </span>
                    <span className="font-mono font-black text-purple-100">{baronBuff.label}</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-purple-400 transition-all duration-500" style={{ width: `${baronBuff.percent}%` }} />
                  </div>
                </div>
              )}
              {elderBuff && (
                <div className="rounded-lg bg-amber-950/75 border border-amber-400/60 px-2.5 py-1.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-amber-200 font-black">
                      🔥 {elderBuff.owner === "ally" ? "味方" : elderBuff.owner === "enemy" ? "敵" : ""}バフ
                    </span>
                    <span className="font-mono font-black text-amber-100">{elderBuff.label}</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400 transition-all duration-500" style={{ width: `${elderBuff.percent}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ④ レーン主導権・G差 ＆ 敵5人サモスペ/ULT（敵アイコン付き縦5行へ統合） */}
          {(prefs.showFullLanePrio || prefs.showFullEnemyJgTracker) &&
            (prioReport || scoreboardGoldDiff.hasData || enemies.length > 0) && (
              <div className="space-y-1.5 border-t border-slate-700/60 pt-2">
                <div className="flex items-center justify-between text-[11px] font-black">
                  <span className="flex items-center gap-1 text-cyan-300">
                    <Compass className="h-3.5 w-3.5 text-cyan-400" />
                    {prefs.showFullLanePrio && prefs.showFullEnemyJgTracker
                      ? "主導権・G差・敵スペル"
                      : prefs.showFullEnemyJgTracker
                      ? "敵5人スペル & ULT"
                      : "主導権 & G差"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {prefs.showFullLanePrio && scoreboardGoldDiff.hasData && (
                      <span
                        className={`font-mono ${
                          scoreboardGoldDiff.teamGoldDiff >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        計 {formatShortGold(scoreboardGoldDiff.teamGoldDiff)}G
                      </span>
                    )}
                    {prefs.showFullEnemyJgTracker && enemies.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSpellReadyAtMap({})}
                        title="敵5人のCDタイマーをすべてリセット"
                        className="rounded p-1 text-slate-300 hover:text-white hover:bg-slate-800/80 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  {(["TOP", "JUNGLE", "MID", "BOT", "SUP"] as const).map((roleKey, idx) => {
                    const shortLabel =
                      roleKey === "TOP"
                        ? "T"
                        : roleKey === "JUNGLE"
                        ? "J"
                        : roleKey === "MID"
                        ? "M"
                        : roleKey === "BOT"
                        ? "B"
                        : "S";
                    const prioRow = prioReport?.lanes.find((l) => l.lane === roleKey);
                    const goldRow = scoreboardGoldDiff.laneGoldDiffs.find((g) => g.lane === roleKey);
                    const enemyRow =
                      enemies.find((e) => normalizeEnemyRoleKey(e.position) === roleKey) ||
                      enemies[idx] ||
                      null;
                    if (!prioRow && !goldRow && !enemyRow) return null;

                    const dotClass =
                      prioRow?.prio === "ally_prio"
                        ? "bg-emerald-400"
                        : prioRow?.prio === "enemy_prio"
                        ? "bg-rose-400"
                        : "bg-slate-500";

                    const sp1 = enemyRow ? resolveSpellSpec(enemyRow.spell1, "D") : null;
                    const sp2 = enemyRow ? resolveSpellSpec(enemyRow.spell2, "F") : null;
                    const ultCd = enemyRow ? estimateUltCdSec(enemyRow.level) : 110;
                    const spellButtons =
                      enemyRow && sp1 && sp2
                        ? [
                            {
                              slot: "sp1",
                              label: sp1.short,
                              cdSec: sp1.cdSec,
                              idleColor: sp1.idleColor,
                              title: `${enemyRow.championName} ${enemyRow.spell1 || "スペル1"} (${sp1.cdSec}s)`,
                            },
                            {
                              slot: "sp2",
                              label: sp2.short,
                              cdSec: sp2.cdSec,
                              idleColor: sp2.idleColor,
                              title: `${enemyRow.championName} ${enemyRow.spell2 || "スペル2"} (${sp2.cdSec}s)`,
                            },
                            {
                              slot: "ult",
                              label: "R",
                              cdSec: ultCd,
                              idleColor: "text-rose-200 border-rose-500/40",
                              title: `${enemyRow.championName} ULT (${ultCd}s目安)`,
                            },
                          ]
                        : [];

                    const canonicalEnemyId = enemyRow
                      ? normalizeChampionName(enemyRow.championName) || enemyRow.championName
                      : "";

                    return (
                      <div
                        key={roleKey}
                        className="flex items-center justify-between gap-1.5 rounded-lg bg-slate-950/45 px-2 py-1 text-[11px] font-mono"
                        title={enemyRow ? `${roleKey}: vs ${enemyRow.championName}` : roleKey}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`} />
                          {enemyRow && canonicalEnemyId ? (
                            <Image
                              src={getChampIcon(canonicalEnemyId)}
                              alt={enemyRow.championName}
                              width={22}
                              height={22}
                              unoptimized
                              className="h-[22px] w-[22px] rounded border border-slate-600/70 object-cover shrink-0"
                            />
                          ) : (
                            <span className="w-[22px] font-black text-slate-300 text-center shrink-0">
                              {shortLabel}
                            </span>
                          )}
                          {prefs.showFullLanePrio && (
                            <>
                              <span
                                className={`w-7 text-right font-bold shrink-0 ${
                                  !prioRow
                                    ? "text-slate-500"
                                    : prioRow.csDiff >= 0
                                    ? "text-emerald-300"
                                    : "text-rose-300"
                                }`}
                              >
                                {prioRow
                                  ? prioRow.csDiff >= 0
                                    ? `+${prioRow.csDiff}`
                                    : `${prioRow.csDiff}`
                                  : "--"}
                              </span>
                              <span
                                className={`w-11 text-right font-black shrink-0 ${
                                  !goldRow || goldRow.goldDiff === 0
                                    ? "text-slate-400"
                                    : goldRow.goldDiff > 0
                                    ? "text-emerald-300"
                                    : "text-rose-300"
                                }`}
                              >
                                {goldRow ? formatShortGold(goldRow.goldDiff) : "--"}
                              </span>
                              {prioRow?.spike && (
                                <Zap className="h-3 w-3 text-amber-400 shrink-0" />
                              )}
                            </>
                          )}
                        </div>

                        {prefs.showFullEnemyJgTracker && spellButtons.length > 0 && (
                          <div className="grid grid-cols-3 gap-1 w-[132px] shrink-0">
                            {spellButtons.map((b) => {
                              const key = `${enemyRow!.championName}::${b.slot}`;
                              const readyAt = spellReadyAtMap[key];
                              const remaining =
                                typeof readyAt === "number"
                                  ? Math.max(0, Math.ceil(readyAt - gameTimeSec))
                                  : 0;
                              const onCd = remaining > 0;
                              const almostUp = onCd && remaining <= 20;

                              return (
                                <button
                                  key={b.slot}
                                  type="button"
                                  onClick={() => toggleEnemySpellCd(key, b.cdSec)}
                                  title={
                                    onCd
                                      ? `${b.title} — クリックでリセット`
                                      : `${b.title} — クリックで計測開始`
                                  }
                                  className={`rounded border px-1 py-1 text-[10px] font-mono font-black leading-none text-center transition cursor-pointer ${
                                    almostUp
                                      ? "border-rose-400/85 bg-rose-950/80 text-rose-100 animate-pulse"
                                      : onCd
                                      ? "border-amber-400/75 bg-amber-950/70 text-amber-200"
                                      : `bg-slate-950/55 ${b.idleColor} hover:border-white/70`
                                  }`}
                                >
                                  {onCd ? formatMmSs(remaining) : b.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {/* ⑤ メモ・ヒント統合ボックス（折り返し全文表示・見切れなし） */}
          {(prefs.showFullLanePrio ||
            prefs.showFullHabitRadar ||
            prefs.showFullTacticalInsight ||
            prefs.showFullNextRule ||
            prefs.showFullCoachMetrics) && (
            <div className="rounded-xl border border-slate-700/60 bg-slate-950/50 px-2.5 py-2 space-y-1.5 text-[11px] leading-relaxed whitespace-normal break-words">
              {/* 条件発火バッジ（BUY / PINK / トリンケット / 視界警告 / 開幕90秒タグ） */}
              {prefs.showFullCoachMetrics &&
                (shopAndVision.showShopGuide ||
                  shopAndVision.controlWardMissing ||
                  shopAndVision.trinketSwapHint ||
                  shopAndVision.visionStaleAlert ||
                  (gameTimeSec <= 90 && scouterTags && scouterTags.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-1 pb-0.5">
                    {shopAndVision.showShopGuide && (
                      <span className="rounded border border-emerald-400/50 bg-emerald-950/65 px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-200">
                        BUY {currentGold}G
                      </span>
                    )}
                    {shopAndVision.controlWardMissing && (
                      <span className="rounded border border-rose-400/50 bg-rose-950/65 px-1.5 py-0.5 text-[10px] font-mono font-bold text-rose-200">
                        PINK 0/1
                      </span>
                    )}
                    {shopAndVision.trinketSwapHint && (
                      <span className="rounded border border-cyan-400/50 bg-cyan-950/65 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                        {shopAndVision.trinketSwapHint}
                      </span>
                    )}
                    {shopAndVision.visionStaleAlert && (
                      <span className="rounded border border-amber-400/50 bg-amber-950/65 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                        {shopAndVision.visionStaleAlert}
                      </span>
                    )}
                    {gameTimeSec <= 90 &&
                      scouterTags &&
                      scouterTags.map((t, idx) => (
                        <span
                          key={idx}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            t.tone === "positive"
                              ? "border-emerald-500/45 bg-emerald-950/65 text-emerald-200"
                              : t.tone === "warning"
                              ? "border-rose-500/45 bg-rose-950/65 text-rose-200"
                              : "border-slate-600 bg-slate-900/65 text-slate-200"
                          }`}
                        >
                          {t.label}
                        </span>
                      ))}
                  </div>
                )}

              {/* 🧭 主導権アドバイス */}
              {prefs.showFullLanePrio && prioReport?.overallAdvice && (
                <div className="text-cyan-200 font-bold">
                  🧭 {prioReport.overallAdvice}
                </div>
              )}

              {/* 👁 対面の傾向 */}
              {prefs.showFullHabitRadar && (
                <div className="flex items-start justify-between gap-1.5 text-teal-200 font-mono">
                  <span className="flex items-start gap-1">
                    <Eye className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
                    <span>
                      {gameTimeSec < 600
                        ? habit.status === "ready"
                          ? habit.radar.earlyWard.averageTimeSec > 0
                            ? `初手ワード(${habit.radar.earlyWard.dominantArea}) ${
                                gameTimeSec < habit.radar.earlyWard.averageTimeSec
                                  ? `残${formatClock(habit.radar.earlyWard.averageTimeSec - gameTimeSec)}`
                                  : "通過"
                              }`
                            : habit.radar.firstRecall.averageTimeSec > 0
                            ? `1stリコール(Lv${habit.radar.firstRecall.averageLevel}) ${
                                gameTimeSec < habit.radar.firstRecall.averageTimeSec
                                  ? `残${formatClock(habit.radar.firstRecall.averageTimeSec - gameTimeSec)}`
                                  : "通過"
                              }`
                            : "対面傾向: データなし"
                          : habit.status === "loading"
                          ? "対面傾向: 集計中…"
                          : gameTimeSec < 165
                          ? `定石川ワード 残${formatClock(165 - gameTimeSec)}`
                          : gameTimeSec < 240
                          ? `JGガンク警戒 残${formatClock(240 - gameTimeSec)}`
                          : gameTimeSec < 300
                          ? `1stリコール目安 残${formatClock(300 - gameTimeSec)}`
                          : "Lv6・ウルト警戒"
                        : `10分以降: 集団戦・視界マクロ (${wardScore}pt)`}
                    </span>
                  </span>
                  {enemyChampName && (
                    <span className="text-[10px] text-slate-400 shrink-0">vs {enemyChampName}</span>
                  )}
                </div>
              )}

              {/* ✨ 戦況ヒント（全文折り返し表示） */}
              {prefs.showFullTacticalInsight && tacticalInsight && (
                <div className="flex items-start gap-1 text-amber-200 font-bold">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {tacticalInsight.title}:{" "}
                    <span className="font-normal text-slate-100">{tacticalInsight.hint}</span>
                  </span>
                </div>
              )}

              {/* 🎯 次戦ルール／ミッション */}
              {prefs.showFullNextRule && (nextRule || missionLine) && (
                <div className="flex items-start gap-1 text-emerald-200 font-bold">
                  <Target className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    {nextRule ? `${nextRule.title}: ${nextRule.actionRule}` : missionLine}
                  </span>
                </div>
              )}

              {/* ⚠ 悪癖Top3 */}
              {prefs.showFullCoachMetrics && topWeaknesses && topWeaknesses.length > 0 && (
                <div className="flex items-start gap-1 text-rose-300 font-bold">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                  <span>
                    悪癖: {topWeaknesses.slice(0, 3).map((w) => `${w.label}(${w.count})`).join(" / ")}
                  </span>
                </div>
              )}

              {/* 📝 対面メモ */}
              {prefs.showFullCoachMetrics && matchupNotes && matchupNotes.length > 0 && (
                <div className="text-amber-100 font-bold">
                  📝 {matchupNotes[0]}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
