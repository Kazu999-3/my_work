"use client";

import Image from "next/image";
import { Clock, Coins, Compass, Minimize2, Settings, Zap, ArrowLeftRight, Target, AlertTriangle, Sparkles, Eye } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import { normalizeChampionName } from "@/lib/championNames";
import type { MacroPriorityReport } from "@/lib/lanePriorityCalculator";
import type { TacticalInsight } from "@/lib/referenceSearch";
import type { HabitRadarSummary } from "@/lib/habitRadar";
import type { NextMatchRule } from "@/lib/nextMatchRule";
import type {
  MetricDisplay,
  MissionProgressDisplay,
  ObjectiveBuffDisplay,
  ScoreboardGoldDiffSummary,
} from "@/lib/hudOverlayMetrics";
import { evaluateOverlayShopAndVision } from "@/lib/overlayNativeBridge";
import type { OverlayHudPrefs } from "@/lib/overlayHudPrefs";
import EnemyTeamSpellTrackerCard, { type EnemySpellPlayer } from "./EnemyTeamSpellTrackerCard";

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
  scoreboardGoldDiff: ScoreboardGoldDiffSummary;
  enemies: EnemySpellPlayer[];
  enemyChampName: string | null;
  missionLine: string | null;
  nextRule: NextMatchRule | null;
  tacticalInsight: TacticalInsight | null;
  habit:
    | { status: "idle" | "loading" | "none" }
    | { status: "ready"; radar: HabitRadarSummary };
  flashStatus: MetricDisplay;
  wardMinStatus: MetricDisplay;
  missionStatus: MissionProgressDisplay;
  missionLabel: string;
  onToggleManualFlash: () => void;
  onToggleManualWard: () => void;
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
  if (Math.abs(g) >= 1000) return `${sign}${(g / 1000).toFixed(1)}kG`;
  return `${sign}${g}G`;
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
    scoreboardGoldDiff,
    enemies,
    enemyChampName,
    missionLine,
    nextRule,
    tacticalInsight,
    habit,
    flashStatus,
    wardMinStatus,
    missionStatus,
    missionLabel,
    onToggleManualFlash,
    onToggleManualWard,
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
  const canonicalMyChamp = normalizeChampionName(championName) || championName;

  const shopAndVision = evaluateOverlayShopAndVision({
    gameTimeSec,
    level,
    currentGold,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
  });

  // 左右は hudPosition の left/right に従う（既定はミニマップ真上の右端）
  const isLeft = hudPosition === "top-left" || hudPosition === "bottom-left";
  const dockAnchor = isLeft ? "left-3 top-3" : "right-3 top-3";
  const scaleOrigin = isLeft ? "top left" : "top right";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none font-sans pointer-events-none">
      {/* 右端（または左端）コンパクト1列ドック：上端・反対側・中央を100%クリアに保つ */}
      <div
        className={`absolute ${dockAnchor} w-64 max-h-[92vh] overflow-y-auto pointer-events-auto transition-transform duration-200`}
        style={{ transform: `scale(${hudScale})`, transformOrigin: scaleOrigin }}
      >
        <div className="rounded-2xl border border-cyan-500/35 bg-slate-950/45 p-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)] ring-1 ring-cyan-500/15 backdrop-blur-sm space-y-2 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {/* 接続断インジケータ */}
          {isStaleInGame && (
            <div className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/60 bg-rose-950/85 px-2 py-0.5 text-[9px] font-black text-rose-200">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-ping" />
              更新停止 {staleSec}秒前
            </div>
          )}

          {/* ① ヘッダー: 時計・自チャンプ・所持G・操作ボタン */}
          <div className="flex items-center justify-between gap-1 border-b border-slate-800 pb-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="relative shrink-0">
                <Image
                  src={getChampIcon(canonicalMyChamp)}
                  alt={championName}
                  width={26}
                  height={26}
                  unoptimized
                  className="h-6 w-6 rounded-full border border-cyan-400/50 object-cover"
                />
                <span className="absolute -bottom-1 -right-1 rounded-full bg-cyan-600 px-1 text-[8px] font-black text-white">
                  {level}
                </span>
              </div>
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1 text-[10px] font-mono font-black text-white">
                  <Clock className="h-2.5 w-2.5 text-cyan-400 shrink-0" />
                  <span>{formatClock(gameTimeSec)}</span>
                  <span className="text-slate-400">
                    <span className="text-emerald-300">{kills}</span>/{deaths}/<span className="text-cyan-300">{assists}</span>
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[9px] font-mono font-bold text-amber-300">
                  <Coins className="h-2.5 w-2.5 text-amber-400 shrink-0" />
                  <span>{currentGold.toLocaleString()}G</span>
                  <span className="text-[8px] text-amber-200/80">
                    (1コア残{Math.max(0, 3100 - currentGold).toLocaleString()}G)
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onChangePosition}
                title={isLeft ? "右端へ移動" : "左端へ移動"}
                className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-cyan-400 hover:text-white cursor-pointer"
              >
                <ArrowLeftRight className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-expanded={settingsOpen}
                title="表示項目のON/OFF設定"
                className={`rounded border p-1 cursor-pointer ${
                  settingsOpen
                    ? "border-amber-400/80 bg-amber-500/20 text-amber-200"
                    : "border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400 hover:text-white"
                }`}
              >
                <Settings className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                onClick={onSwitchFocusMode}
                title="上端極細1行モードへ切替 [F10]"
                className="rounded border border-cyan-500/40 bg-cyan-950/80 p-1 text-cyan-200 hover:border-cyan-300 cursor-pointer"
              >
                <Minimize2 className="h-2.5 w-2.5" />
              </button>
            </div>
          </div>

          {/* ② パフォーマンス4指標（2×2 極小グリッド・目標ランク比付き） */}
          <div className="grid grid-cols-2 gap-1 text-[10px] font-mono">
            <div className="rounded-lg bg-slate-950/35 border border-slate-700/50 px-2 py-1 flex items-center justify-between gap-1">
              <span className="text-[9px] text-slate-300 font-bold">CS/分</span>
              <span className={`font-black ${csBenchDiff == null ? "text-emerald-300" : csBenchDiff >= 0 ? "text-emerald-300" : csBenchDiff >= -0.6 ? "text-amber-300" : "text-rose-300"}`}>
                {csPerMin}
                {csBenchDiff != null && (
                  <span className="text-[8px] ml-0.5 opacity-85">({csBenchDiff >= 0 ? "+" : ""}{csBenchDiff})</span>
                )}
              </span>
            </div>
            <div className="rounded-lg bg-slate-950/35 border border-slate-700/50 px-2 py-1 flex items-center justify-between">
              <span className="text-[9px] text-slate-300 font-bold">G/分</span>
              <span className="font-black text-amber-300">{goldPerMin}</span>
            </div>
            <div className="rounded-lg bg-slate-950/35 border border-slate-700/50 px-2 py-1 flex items-center justify-between">
              <span className="text-[9px] text-slate-300 font-bold">KP</span>
              <span className="font-black text-sky-300">{killParticipation}%</span>
            </div>
            <div className="rounded-lg bg-slate-950/35 border border-slate-700/50 px-2 py-1 flex items-center justify-between gap-1">
              <span className="text-[9px] text-slate-300 font-bold">視界</span>
              <span className={`font-black ${visBenchDiff == null ? "text-cyan-300" : visBenchDiff >= 0 ? "text-emerald-300" : visBenchDiff >= -0.15 ? "text-amber-300" : "text-rose-300"}`}>
                {visPerMin}
                {visBenchDiff != null && (
                  <span className="text-[8px] ml-0.5 opacity-85">({visBenchDiff >= 0 ? "+" : ""}{visBenchDiff})</span>
                )}
              </span>
            </div>
          </div>

          {/* ③ オブジェクト湧き ＆ バロン/エルダーバフ残時間 */}
          {prefs.showFullObjTimers && (
            <div className="space-y-1 border-t border-slate-700/50 pt-1.5">
              <div className="grid grid-cols-2 gap-1">
                <div className="rounded-lg bg-slate-950/35 border border-amber-500/35 px-2 py-1 flex items-center justify-between">
                  <span className="text-[9px] font-bold text-amber-200/90">
                    {dragonCd.isElder ? "🔥エルダー" : "🐉ドラ"}
                  </span>
                  <span className={`font-mono text-[11px] font-black ${dragonCd.status === "ready" ? "text-amber-300" : "text-slate-400"}`}>
                    {dragonCd.label}
                  </span>
                </div>
                <div className="rounded-lg bg-slate-950/35 border border-purple-500/35 px-2 py-1 flex items-center justify-between">
                  <span className="text-[9px] font-bold text-purple-200/90">👾バロン</span>
                  <span className={`font-mono text-[11px] font-black ${baronCd.status === "ready" ? "text-purple-300" : "text-slate-400"}`}>
                    {baronCd.label}
                  </span>
                </div>
              </div>
              {baronBuff && (
                <div className="rounded-lg bg-purple-950/45 border border-purple-400/60 px-2 py-1 space-y-0.5">
                  <div className="flex items-center justify-between text-[9px]">
                    <span className="text-purple-200 font-black">
                      🟣 {baronBuff.owner === "ally" ? "味方" : baronBuff.owner === "enemy" ? "敵" : ""}バロン残り
                    </span>
                    <span className="font-mono font-black text-purple-100">{baronBuff.label}</span>
                  </div>
                  <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-purple-400 transition-all duration-500" style={{ width: `${baronBuff.percent}%` }} />
                  </div>
                </div>
              )}
              {elderBuff && (
                <div className="rounded-lg bg-amber-950/75 border border-amber-400/60 px-2 py-1 space-y-0.5">
                  <div className="flex items-center justify-between text-[9px]">
                    <span className="text-amber-200 font-black">
                      🔥 {elderBuff.owner === "ally" ? "味方" : elderBuff.owner === "enemy" ? "敵" : ""}エルダー残り
                    </span>
                    <span className="font-mono font-black text-amber-100">{elderBuff.label}</span>
                  </div>
                  <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400 transition-all duration-500" style={{ width: `${elderBuff.percent}%` }} />
                  </div>
                </div>
              )}
              {/* 自分F / ワード最短 手動計測 ＆ ミッション達成率 */}
              <div className="grid grid-cols-2 gap-1 text-[9px]">
                <button
                  type="button"
                  onClick={onToggleManualFlash}
                  title="クリックで自分フラッシュ300秒手動計測開始/リセット"
                  className="rounded bg-slate-950/35 hover:bg-slate-800/60 border border-slate-700/50 px-1.5 py-0.5 flex items-center justify-between cursor-pointer"
                >
                  <span className="text-slate-300 font-bold">自分F</span>
                  <span className={`font-mono font-black ${flashStatus.status === "ready" ? "text-yellow-300" : "text-slate-400"}`}>
                    {flashStatus.status === "ready" ? flashStatus.label : "手動"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onToggleManualWard}
                  title="クリックでワード最短90秒手動計測開始/リセット"
                  className="rounded bg-slate-950/35 hover:bg-slate-800/60 border border-slate-700/50 px-1.5 py-0.5 flex items-center justify-between cursor-pointer"
                >
                  <span className="text-slate-300 font-bold">ワード</span>
                  <span className={`font-mono font-black ${wardMinStatus.status === "ready" ? "text-teal-300" : "text-slate-400"}`}>
                    {wardMinStatus.status === "ready" ? wardMinStatus.label : "手動"}
                  </span>
                </button>
              </div>
              <div className="rounded bg-slate-950/35 border border-slate-700/50 px-1.5 py-1 space-y-0.5">
                <div className="flex items-center justify-between text-[9px]">
                  <span className="text-slate-300 font-bold truncate">{missionLabel}</span>
                  <span className={`font-mono font-black ${missionStatus.status === "ready" ? "text-cyan-300" : "text-slate-400"}`}>
                    {missionStatus.label}
                  </span>
                </div>
                {missionStatus.status === "ready" && missionStatus.percent !== null && (
                  <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-500"
                      style={{ width: `${missionStatus.percent}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ④ レーン主導権 ＆ スコアボードG差（超スリム5行統合） */}
          {prefs.showFullLanePrio && (prioReport || scoreboardGoldDiff.hasData) && (
            <div className="space-y-1 border-t border-slate-800/80 pt-1.5">
              <div className="flex items-center justify-between text-[9px] font-black">
                <span className="flex items-center gap-1 text-cyan-300">
                  <Compass className="h-2.5 w-2.5 text-cyan-400" /> 主導権 & G差
                </span>
                {scoreboardGoldDiff.hasData && (
                  <span className={`font-mono ${scoreboardGoldDiff.teamGoldDiff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    計 {formatShortGold(scoreboardGoldDiff.teamGoldDiff)}
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                {(["TOP", "JUNGLE", "MID", "BOT", "SUP"] as const).map((roleKey) => {
                  const label = roleKey === "JUNGLE" ? "JG" : roleKey;
                  const prioRow = prioReport?.lanes.find((l) => l.lane === roleKey);
                  const goldRow = scoreboardGoldDiff.laneGoldDiffs.find((g) => g.lane === roleKey);
                  if (!prioRow && !goldRow) return null;

                  const dotClass =
                    prioRow?.prio === "ally_prio"
                      ? "bg-emerald-400"
                      : prioRow?.prio === "enemy_prio"
                      ? "bg-rose-400"
                      : "bg-slate-500";

                  return (
                    <div
                      key={roleKey}
                      className="flex items-center justify-between gap-1 rounded bg-slate-950/35 px-1.5 py-0.5 text-[9px] font-mono"
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotClass}`} />
                        <span className="w-6 font-black text-slate-400 shrink-0">{label}</span>
                        {prioRow && (
                          <span className={`font-bold ${prioRow.csDiff >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                            {prioRow.csDiff >= 0 ? `+${prioRow.csDiff}` : prioRow.csDiff}cs
                          </span>
                        )}
                        {prioRow?.spike && <Zap className="h-2.5 w-2.5 text-amber-400 shrink-0" />}
                      </div>
                      {goldRow ? (
                        <span className={`font-black shrink-0 ${goldRow.goldDiff > 0 ? "text-emerald-300" : goldRow.goldDiff < 0 ? "text-rose-300" : "text-slate-400"}`}>
                          {formatShortGold(goldRow.goldDiff)}
                        </span>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </div>
                  );
                })}
              </div>
              {prioReport?.overallAdvice && (
                <div className="rounded bg-cyan-950/35 border border-cyan-500/20 px-1.5 py-0.5 text-[9px] text-cyan-200 truncate" title={prioReport.overallAdvice}>
                  🧭 {prioReport.overallAdvice}
                </div>
              )}
            </div>
          )}

          {/* ⑤ 敵5人フラッシュ（横5列アイコン＝高さ1行分） */}
          {prefs.showFullEnemyJgTracker && enemies.length > 0 && (
            <div className="border-t border-slate-800/80 pt-1.5">
              <EnemyTeamSpellTrackerCard
                inGame={true}
                gameTimeSec={gameTimeSec}
                enemies={enemies}
                interactiveHint={nativeInteractive}
                embedded={true}
              />
            </div>
          )}

          {/* ⑥ 対面の傾向（Habit Radar / 定石タイマー） */}
          {prefs.showFullHabitRadar && (
            <div className="space-y-1 border-t border-slate-700/50 pt-1.5 text-[9px]">
              <div className="flex items-center justify-between font-black text-cyan-300">
                <span className="flex items-center gap-1">
                  <Eye className="h-2.5 w-2.5 text-cyan-400" /> 対面の傾向
                </span>
                {enemyChampName && <span className="font-mono text-slate-300">vs {enemyChampName}</span>}
              </div>
              {gameTimeSec < 600 ? (
                habit.status === "ready" ? (
                  <div className="space-y-0.5 font-mono">
                    {habit.radar.earlyWard.averageTimeSec > 0 && (
                      <div className="flex justify-between rounded bg-slate-950/35 px-1.5 py-0.5 text-teal-200">
                        <span>👁 初手ワード({habit.radar.earlyWard.dominantArea})</span>
                        <span className="font-black">
                          {gameTimeSec < habit.radar.earlyWard.averageTimeSec
                            ? `残${formatClock(habit.radar.earlyWard.averageTimeSec - gameTimeSec)}`
                            : "通過"}
                        </span>
                      </div>
                    )}
                    {habit.radar.firstRecall.averageTimeSec > 0 && (
                      <div className="flex justify-between rounded bg-slate-950/35 px-1.5 py-0.5 text-amber-200">
                        <span>🛒 1stリコール(Lv{habit.radar.firstRecall.averageLevel})</span>
                        <span className="font-black">
                          {gameTimeSec < habit.radar.firstRecall.averageTimeSec
                            ? `残${formatClock(habit.radar.firstRecall.averageTimeSec - gameTimeSec)}`
                            : "通過"}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded bg-slate-950/35 px-1.5 py-0.5 text-slate-300 flex justify-between font-mono">
                    <span>
                      {habit.status === "loading"
                        ? "集計中…"
                        : gameTimeSec < 165
                        ? "🛡 定石川ワード"
                        : gameTimeSec < 240
                        ? "⚠ JGガンク警戒帯"
                        : gameTimeSec < 300
                        ? "🛒 1stリコール目安"
                        : "⚔ Lv6・ウルト警戒"}
                    </span>
                    <span className="font-black text-teal-300">
                      {habit.status === "loading"
                        ? ""
                        : gameTimeSec < 165
                        ? formatClock(165 - gameTimeSec)
                        : gameTimeSec < 240
                        ? formatClock(240 - gameTimeSec)
                        : gameTimeSec < 300
                        ? formatClock(300 - gameTimeSec)
                        : "Lv6"}
                    </span>
                  </div>
                )
              ) : (
                <div className="rounded bg-slate-950/35 px-1.5 py-0.5 text-slate-300 flex justify-between font-mono">
                  <span>10分以降: 集団戦・視界マクロ</span>
                  <span className="text-teal-300 font-bold">{wardScore}pt</span>
                </div>
              )}
            </div>
          )}

          {/* ⑦ 戦況ヒント・次戦ルール・悪癖Top3・対面メモ・買い物/視界警告・開幕スカウター */}
          {(prefs.showFullTacticalInsight || prefs.showFullNextRule || prefs.showFullCoachMetrics) && (
            <div className="space-y-1 border-t border-slate-700/50 pt-1.5 text-[9px] font-bold">
              {prefs.showFullTacticalInsight && tacticalInsight && (
                <div className="rounded bg-amber-950/35 border border-amber-500/35 px-1.5 py-1 text-amber-100 leading-snug">
                  <div className="flex items-center gap-1 text-amber-300 font-black">
                    <Sparkles className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{tacticalInsight.title}</span>
                  </div>
                  <div className="text-[8px] text-slate-200/90 truncate" title={tacticalInsight.hint}>
                    {tacticalInsight.hint}
                  </div>
                </div>
              )}

              {prefs.showFullNextRule && (nextRule || missionLine) && (
                <div className="flex items-center gap-1 rounded bg-emerald-950/35 border border-emerald-500/35 px-1.5 py-0.5 text-emerald-200" title={nextRule ? `${nextRule.title}: ${nextRule.actionRule}` : (missionLine || "")}>
                  <Target className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {nextRule ? `${nextRule.title}: ${nextRule.actionRule}` : missionLine}
                  </span>
                </div>
              )}

              {prefs.showFullCoachMetrics && (shopAndVision.showShopGuide || shopAndVision.controlWardMissing || shopAndVision.trinketSwapHint || shopAndVision.visionStaleAlert) && (
                <div className="flex flex-wrap items-center gap-1">
                  {shopAndVision.showShopGuide && (
                    <span className="rounded border border-emerald-400/50 bg-emerald-950/55 px-1.5 py-0.5 font-mono text-emerald-200">
                      BUY {currentGold}G
                    </span>
                  )}
                  {shopAndVision.controlWardMissing && (
                    <span className="rounded border border-rose-400/50 bg-rose-950/55 px-1.5 py-0.5 font-mono text-rose-200">
                      PINK 0/1
                    </span>
                  )}
                  {shopAndVision.trinketSwapHint && (
                    <span className="rounded border border-cyan-400/50 bg-cyan-950/55 px-1.5 py-0.5 text-cyan-200">
                      {shopAndVision.trinketSwapHint}
                    </span>
                  )}
                  {shopAndVision.visionStaleAlert && (
                    <span className="rounded border border-amber-400/50 bg-amber-950/55 px-1.5 py-0.5 text-amber-200">
                      {shopAndVision.visionStaleAlert}
                    </span>
                  )}
                </div>
              )}

              {prefs.showFullCoachMetrics && gameTimeSec <= 90 && scouterTags && scouterTags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {scouterTags.map((t, idx) => (
                    <span
                      key={idx}
                      className={`rounded-full border px-1.5 py-0.2 text-[8px] ${
                        t.tone === "positive"
                          ? "border-emerald-500/45 bg-emerald-950/55 text-emerald-200"
                          : t.tone === "warning"
                          ? "border-rose-500/45 bg-rose-950/55 text-rose-200"
                          : "border-slate-600 bg-slate-900/55 text-slate-200"
                      }`}
                    >
                      {t.label}
                    </span>
                  ))}
                </div>
              )}

              {prefs.showFullCoachMetrics && topWeaknesses && topWeaknesses.length > 0 && (
                <div className="flex items-center gap-1 text-rose-300 truncate" title={topWeaknesses.map((w) => `${w.label}(${w.count})`).join(" / ")}>
                  <AlertTriangle className="h-2.5 w-2.5 text-rose-400 shrink-0" />
                  <span className="truncate">
                    悪癖Top3: {topWeaknesses.slice(0, 3).map((w) => `${w.label}(${w.count})`).join(" / ")}
                  </span>
                </div>
              )}
              {prefs.showFullCoachMetrics && matchupNotes && matchupNotes.length > 0 && (
                <div className="text-amber-100/90 truncate" title={matchupNotes[0]}>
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
