"use client";

import { Compass, Eye, Maximize2, Settings, ShoppingBag, Target, AlertTriangle } from "lucide-react";
import type { MacroPriorityReport } from "@/lib/lanePriorityCalculator";
import type { MetricDisplay, ObjectiveBuffDisplay } from "@/lib/hudOverlayMetrics";
import type { HudActionAdviceResult } from "@/lib/hudActionAdvisor";
import type { OpeningGankLaneItem } from "@/lib/hudOpeningBrief";
import {
  evaluateMinimalHudState,
  type MinimalHudTone,
} from "@/lib/overlayNativeBridge";
import {
  filterMinimalHudByPrefs,
  type OverlayHudPrefs,
} from "@/lib/overlayHudPrefs";

interface MinimalFocusHudProps {
  gameTimeSec: number;
  championName: string;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  wardScore: number;
  currentGold: number;
  goldPerMin?: number | null;
  killParticipation?: number | null;
  teamGoldDiff?: number | null;
  baronBuff?: ObjectiveBuffDisplay | null;
  elderBuff?: ObjectiveBuffDisplay | null;
  isDead: boolean;
  isJungle: boolean;
  items: number[];
  lastVisionChangeSec: number;
  hudScale: number;
  isStaleInGame: boolean;
  staleSec: number;
  missionLine: string | null;
  benchmark?: {
    tier: string;
    role: string;
    csPerMin: number | null;
    visionPerMin: number | null;
    deaths: number | null;
  } | null;
  topWeaknesses?: Array<{ label: string; count: number; weightedScore: number }>;
  recentMistakeFocus?: { category: string; label: string; count: number; tip: string } | null;
  matchupNotes?: string[];
  scouterTags?: Array<{ label: string; tone: "positive" | "warning" | "info" }>;
  dragonCd: MetricDisplay;
  baronCd: MetricDisplay;
  prioReport: MacroPriorityReport | null;
  actionAdvice?: HudActionAdviceResult | null;
  openingGankLanes?: OpeningGankLaneItem[];
  hudRecurringAlert?: string | null;
  prefs: OverlayHudPrefs;
  settingsOpen: boolean;
  onOpenSettings: () => void;
  onExitFocusMode: () => void;
}

const BAR_COLOR: Record<MinimalHudTone, string> = {
  emerald: "bg-emerald-400",
  amber: "bg-amber-400",
  rose: "bg-rose-400",
  cyan: "bg-cyan-400",
  purple: "bg-purple-400",
};

const TEXT_COLOR: Record<MinimalHudTone, string> = {
  emerald: "text-emerald-300",
  amber: "text-amber-300",
  rose: "text-rose-300",
  cyan: "text-cyan-300",
  purple: "text-purple-300",
};

const BADGE_STYLE: Record<MinimalHudTone, string> = {
  emerald: "border-emerald-400/60 bg-emerald-950/90 text-emerald-200",
  amber: "border-amber-400/60 bg-amber-950/90 text-amber-200",
  rose: "border-rose-400/60 bg-rose-950/90 text-rose-200 animate-pulse",
  cyan: "border-cyan-400/60 bg-cyan-950/90 text-cyan-200",
  purple: "border-purple-400/60 bg-purple-950/90 text-purple-200",
};

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function MinimalFocusHud(props: MinimalFocusHudProps) {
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
    teamGoldDiff,
    baronBuff,
    elderBuff,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
    hudScale,
    isStaleInGame,
    staleSec,
    missionLine,
    benchmark,
    topWeaknesses,
    recentMistakeFocus,
    matchupNotes,
    scouterTags,
    dragonCd,
    baronCd,
    prioReport,
    actionAdvice,
    openingGankLanes,
    hudRecurringAlert,
    prefs,
    settingsOpen,
    onOpenSettings,
    onExitFocusMode,
  } = props;

  const hud = filterMinimalHudByPrefs(
    evaluateMinimalHudState({
      gameTimeSec,
      level,
      currentGold,
      cs,
      wardScore,
      deaths,
      isDead,
      isJungle,
      items,
      lastVisionChangeSec,
      goldPerMin,
      killParticipation,
      baronBuff: baronBuff ? { remainingSec: baronBuff.remainingSec, owner: baronBuff.owner } : null,
      elderBuff: elderBuff ? { remainingSec: elderBuff.remainingSec, owner: elderBuff.owner } : null,
      benchmark,
      dragonRemainingSec: dragonCd.status === "ready" ? dragonCd.remainingSec : null,
      dragonIsElder: dragonCd.isElder,
      baronRemainingSec: baronCd.status === "ready" ? baronCd.remainingSec : null,
    }),
    prefs,
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none font-sans pointer-events-none">
      <div
        className="absolute inset-x-0 top-2 flex flex-col items-center gap-1.5 px-3 transition-transform duration-200"
        style={{ transform: `scale(${hudScale})`, transformOrigin: "top center" }}
      >
        {/* 接続断インジケータ（極小） */}
        {isStaleInGame && (
          <div className="flex items-center gap-1.5 rounded-full border border-rose-500/60 bg-rose-950/90 px-2.5 py-0.5 text-[10px] font-bold text-rose-200 backdrop-blur-md tabular-nums">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-ping" />
            更新停止 {staleSec}s
          </div>
        )}

        {/* ②-B 行動トリガー1行バナー（リコールタイミング通知 / オブジェクトギブ推奨ブレーキ） */}
        {prefs.showActionAdvisor && actionAdvice?.primaryBanner && (
          <div
            className={`max-w-[92vw] rounded-full border px-3 py-1 text-[11px] font-black tracking-tight shadow-lg backdrop-blur-md ${BADGE_STYLE[actionAdvice.primaryBanner.tone]}`}
          >
            {actionAdvice.primaryBanner.text}
          </div>
        )}

        {/* ① F1周辺視野UI: 上端極細テレメトリ1行 ＋ マイクロバー ＋ WeakAuras短バッジ（ゲーム内重複の時計/チャンプ/KDA/所持Gは除外） */}
        <div className="flex w-fit max-w-[96vw] flex-wrap items-center gap-2.5 rounded-full border border-cyan-500/35 bg-slate-950/45 px-3.5 py-1 shadow-[0_6px_24px_rgba(0,0,0,0.45)] backdrop-blur-sm tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {/* F1式 色付きマイクロバー（ONのものだけ表示） */}
          {hud.microBars.length > 0 && (
            <div className="flex items-center gap-2.5">
              {hud.microBars.map((bar) => (
                <div key={bar.id} className="flex flex-col gap-0.5 w-14">
                  <div className="flex items-center justify-between text-[9px] font-mono font-bold leading-none">
                    <span className="text-slate-400">{bar.label}</span>
                    <span className={TEXT_COLOR[bar.tone]}>{bar.valueText}</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${BAR_COLOR[bar.tone]}`}
                      style={{ width: `${bar.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* スコアボードチームゴールド差 */}
          {prefs.showFocusGoldDiff && typeof teamGoldDiff === "number" && (
            <div
              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-mono font-black leading-none ${
                teamGoldDiff > 0
                  ? "border-emerald-500/45 bg-emerald-950/75 text-emerald-300"
                  : teamGoldDiff < 0
                  ? "border-rose-500/45 bg-rose-950/75 text-rose-300"
                  : "border-slate-700 bg-slate-900/75 text-slate-300"
              }`}
              title="スコアボード（アイテム総額）基準の味方vs敵チームゴールド差"
            >
              差 {teamGoldDiff >= 0 ? "+" : ""}
              {Math.abs(teamGoldDiff) >= 1000
                ? `${(teamGoldDiff / 1000).toFixed(1)}k`
                : `${teamGoldDiff}`}G
            </div>
          )}

          {/* ② WeakAuras式 条件発火短バッジ（条件成立時のみ出現） */}
          {hud.badges.length > 0 && (
            <div className="flex items-center gap-1 border-l border-slate-700/70 pl-2">
              {hud.badges.map((b) => (
                <span
                  key={b.id}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-mono font-black leading-none tracking-tight ${BADGE_STYLE[b.tone]}`}
                >
                  {b.label}
                </span>
              ))}
            </div>
          )}

          {/* 設定＆フル表示へ切替ボタン（操作モード/ブラウザ時） */}
          <div className="pointer-events-auto ml-0.5 flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenSettings}
              aria-expanded={settingsOpen}
              aria-label="HUD表示項目のカスタマイズを開く"
              title="表示項目のON/OFF設定（F9でクリック操作ONにして変更）"
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold transition cursor-pointer ${
                settingsOpen
                  ? "border-amber-400/80 bg-amber-500/20 text-amber-200"
                  : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-cyan-400 hover:text-white"
              }`}
            >
              <Settings className="h-2.5 w-2.5" />
              設定
            </button>
            <button
              type="button"
              onClick={onExitFocusMode}
              title="フルHUD表示に切り替え [F10]"
              className="flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 text-[9px] font-bold text-slate-300 hover:border-cyan-400 hover:text-white transition cursor-pointer"
            >
              <Maximize2 className="h-2.5 w-2.5" />
              フル [F10]
            </button>
          </div>
        </div>

        {/* ③ LCK式 コンテクスト・モジュラリティ（条件時のみ1枚スライド展開、通常戦闘中は完全格納） */}
        {hud.activeDrawer === "opening" && (
          <div className="w-fit max-w-2xl rounded-xl border border-purple-500/40 bg-slate-950/55 px-3.5 py-2 text-[11px] text-slate-100 shadow-xl backdrop-blur-sm space-y-1.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-purple-500/20 border border-purple-500/40 px-1.5 py-0.5 text-[9px] font-black text-purple-200">
                開幕90秒ブリーフ
              </span>
              {missionLine && (
                <span className="flex items-center gap-1 font-bold text-amber-200">
                  <Target className="h-3 w-3 text-amber-400 shrink-0" />
                  {missionLine}
                </span>
              )}
            </div>
            {scouterTags && scouterTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                {scouterTags.map((t, idx) => (
                  <span
                    key={idx}
                    className={`rounded-full border px-2 py-0.5 font-bold ${
                      t.tone === "positive"
                        ? "border-emerald-500/40 bg-emerald-950/80 text-emerald-200"
                        : t.tone === "warning"
                        ? "border-rose-500/40 bg-rose-950/80 text-rose-200"
                        : "border-slate-600 bg-slate-900/80 text-slate-200"
                    }`}
                  >
                    {t.label}
                  </span>
                ))}
              </div>
            )}
            {openingGankLanes && openingGankLanes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="font-bold text-slate-400">ガンク優先:</span>
                {openingGankLanes.map((g) => (
                  <span
                    key={g.lane}
                    className={`rounded-md border px-1.5 py-0.5 font-bold ${
                      g.tone === "emerald"
                        ? "border-emerald-500/50 bg-emerald-950/75 text-emerald-200"
                        : g.tone === "rose"
                          ? "border-rose-500/50 bg-rose-950/75 text-rose-200"
                          : "border-amber-500/40 bg-amber-950/60 text-amber-200"
                    }`}
                    title={g.reason}
                  >
                    {g.lane} {g.status}
                  </span>
                ))}
              </div>
            )}
            {hudRecurringAlert && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-500/55 bg-rose-950/70 px-2 py-1 text-[10px] font-black text-rose-200">
                <AlertTriangle className="h-3 w-3 shrink-0 text-rose-300" />
                <span>直近5戦HUD警告: {hudRecurringAlert}</span>
              </div>
            )}
            {recentMistakeFocus && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-950/60 px-2 py-1 text-[10px] font-bold text-amber-200">
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-300" />
                <span>
                  直近ミス意識: {recentMistakeFocus.label}({recentMistakeFocus.count}回) — {recentMistakeFocus.tip}
                </span>
              </div>
            )}
            {((topWeaknesses && topWeaknesses.length > 0) || (matchupNotes && matchupNotes.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                {topWeaknesses && topWeaknesses.length > 0 && (
                  <span className="flex items-center gap-1 font-bold text-rose-300">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    悪癖: {topWeaknesses.slice(0, 3).map((w) => `${w.label}(${w.count})`).join(" / ")}
                  </span>
                )}
                {matchupNotes && matchupNotes.length > 0 && (
                  <span className="font-bold text-amber-200 truncate max-w-sm">
                    メモ: {matchupNotes[0]}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {hud.activeDrawer === "shop" && (
          <div className="flex w-fit max-w-xl flex-wrap items-center gap-2.5 rounded-xl border border-emerald-500/45 bg-emerald-950/55 px-3.5 py-1.5 text-[11px] font-bold text-emerald-100 shadow-xl backdrop-blur-sm drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <span className="flex items-center gap-1 text-emerald-300 font-black">
              <ShoppingBag className="h-3.5 w-3.5" />
              リコール買い物 ({currentGold.toLocaleString()}G)
            </span>
            {hud.shopAndVision.controlWardMissing && (
              <span className="rounded bg-rose-950/90 border border-rose-400/50 px-2 py-0.5 text-[10px] text-rose-200">
                ピンクワード(75G)購入
              </span>
            )}
            {hud.shopAndVision.trinketSwapHint && (
              <span className="rounded bg-cyan-950/90 border border-cyan-400/50 px-2 py-0.5 text-[10px] text-cyan-200">
                {hud.shopAndVision.trinketSwapHint}
              </span>
            )}
            {hud.shopAndVision.visionStaleAlert && (
              <span className="flex items-center gap-1 text-[10px] text-amber-200">
                <Eye className="h-3 w-3" />
                ワード更新注意
              </span>
            )}
          </div>
        )}

        {hud.activeDrawer === "objective" && (
          <div className="flex w-fit max-w-2xl flex-wrap items-center gap-2.5 rounded-xl border border-amber-500/45 bg-slate-950/55 px-3.5 py-1.5 text-[11px] text-slate-100 shadow-xl backdrop-blur-sm tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            <span className="flex items-center gap-1 font-black text-amber-300">
              <Compass className="h-3.5 w-3.5" />
              オブジェクト60秒前
            </span>
            {dragonCd.status === "ready" && dragonCd.remainingSec !== null && dragonCd.remainingSec <= 60 && (
              <span className="font-mono font-black text-amber-200">🐉 {dragonCd.label}</span>
            )}
            {baronCd.status === "ready" && baronCd.remainingSec !== null && baronCd.remainingSec <= 60 && (
              <span className="font-mono font-black text-purple-200">👾 {baronCd.label}</span>
            )}
            {prioReport && (
              <div className="flex items-center gap-1.5 border-l border-slate-700 pl-2 text-[10px]">
                {prioReport.lanes.map((l) => (
                  <span
                    key={l.lane}
                    className={`rounded px-1.5 py-0.5 font-mono font-bold ${
                      l.prio === "ally_prio"
                        ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/40"
                        : l.prio === "enemy_prio"
                        ? "bg-rose-950/80 text-rose-300 border border-rose-500/40"
                        : "bg-slate-900 text-slate-400 border border-slate-700"
                    }`}
                  >
                    {l.laneLabel}:{l.prio === "ally_prio" ? "優位" : l.prio === "enemy_prio" ? "劣勢" : "互角"}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
