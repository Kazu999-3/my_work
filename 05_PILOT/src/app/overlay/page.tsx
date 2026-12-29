"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { loadNextMatchRule, syncNextMatchRuleFromCloud, type NextMatchRule } from "@/lib/nextMatchRule";
import { loadKnowledgeCardsFromStorage, selectMissionKnowledgeCard } from "@/lib/knowledgeCard";
import { buildOverlayMissionLine } from "@/lib/overlayMission";
import Image from "next/image";
import { formatChampId, getChampIcon } from "@/lib/ddragonClient";
import { Shield, Swords, Coins, Eye, Activity, Clock, Target, Minimize2, Maximize2, Compass, Zap, Sparkles, ShoppingBag, AlertTriangle, Settings } from "lucide-react";
import type { HabitRadarSummary } from "@/lib/habitRadar";
import { evaluateOverlayShopAndVision, isNativeOverlayQuery } from "@/lib/overlayNativeBridge";
import {
  DEFAULT_OVERLAY_HUD_PREFS,
  loadOverlayHudPrefs,
  resolveInitialFocusMode,
  saveOverlayHudPrefs,
  type OverlayHudPrefs,
} from "@/lib/overlayHudPrefs";
import { calculateLanePriority, MacroPriorityReport } from "@/lib/lanePriorityCalculator";
import { getLiveTacticalInsight, TacticalInsight } from "@/lib/referenceSearch";
import { findEnemyJungler } from "@/lib/hudEnemyJgTracker";
import {
  computeObjectiveCountdown,
  computeObjectiveBuffRemaining,
  computeKillParticipation,
  computeEffectiveGoldPerMin,
  computeScoreboardGoldDiff,
  formatFlashRemaining,
  formatMinWardRemaining,
  computeMissionProgress,
  type LiveEventLike,
} from "@/lib/hudOverlayMetrics";
import type { DraftAdviceResult } from "@/lib/draftAdvisor";
import EnemyJgTrackerCard from "./_overlay/EnemyJgTrackerCard";
import MinimalFocusHud from "./_overlay/MinimalFocusHud";
import HudCustomizePanel from "./_overlay/HudCustomizePanel";
import DraftAdvisorHud, { type LiveChampSelectPayload } from "./_overlay/DraftAdvisorHud";

// 対面の癖は /api/lol/habit-radar（対面の直近試合のタイムライン実測）から、試合ごとに1回だけ取る。
// 2026-10-16: 以前は全対面に同じ固定時刻（2:48・5:15）を出していた。実測が無い時は何も推測しない。
type HabitState =
  | { status: 'idle' | 'loading' | 'none' }
  | { status: 'ready'; radar: HabitRadarSummary };

interface LiveGameData {
  inGame: boolean;
  gameTimeSec?: number;
  activePlayer?: {
    championName: string;
    summonerName: string;
    level: number;
    currentGold: number;
    kills: number;
    deaths: number;
    assists: number;
    cs: number;
    wardScore: number;
  };
  allPlayers?: Array<{
    championName: string;
    summonerName?: string;
    team: string;
    position: string;
    level?: number;
    isDead?: boolean;
    kills: number;
    deaths: number;
    assists: number;
    cs: number;
    items: number[];
    itemGold?: number;
  }>;
  enemyPlayer?: {
    championName: string;
    riotId: string | null;
  } | null;
  recentEvents?: LiveEventLike[];
  events?: LiveEventLike[];
  flashRemainingSec?: number | null;
  wardRemainingSeconds?: number[] | null;
  missionProgress?: { label?: string; current?: number | null; target?: number | null } | null;
}

export default function OverlayPage() {
  const [data, setData] = useState<LiveGameData>({ inGame: false });
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const [lastUpdated, setLastUpdated] = useState<number>(Date.now());
  // SPEC 68 #151: 接続断時は直前の試合中表示を残し、更新停止からの経過秒を表示する。
  const [connError, setConnError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const isStaleInGame = data.inGame && connError !== null;
  useEffect(() => {
    if (!isStaleInGame) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isStaleInGame]);
  const [compact, setCompact] = useState<boolean>(false);
  const [showSamplePreview, setShowSamplePreview] = useState<boolean>(false);
  const [nextRule, setNextRule] = useState<NextMatchRule | null>(null);
  // SPEC 66 #150: 位置＝対面パネル（右上スタック）の置き場所、サイズ＝HUD全体の拡大率。
  // 以前は state を変えるだけで表示に反映されていなかった。選択は次回表示用に保存する。
  const [hudPosition, setHudPosition] = useState<'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'>('top-right');
  const [hudScale, setHudScale] = useState<0.85 | 1 | 1.15>(1);
  useEffect(() => {
    try {
      const savedPosition = localStorage.getItem('pilot_overlay_position');
      if (
        savedPosition === 'top-right' ||
        savedPosition === 'top-left' ||
        savedPosition === 'bottom-right' ||
        savedPosition === 'bottom-left'
      ) {
        setHudPosition(savedPosition);
      }
      const savedScale = Number(localStorage.getItem('pilot_overlay_scale'));
      if (savedScale === 0.85 || savedScale === 1 || savedScale === 1.15) {
        setHudScale(savedScale);
      }
    } catch {}
  }, []);
  const changeHudPosition = () => {
    const next =
      hudPosition === 'top-right' ? 'top-left' : hudPosition === 'top-left' ? 'bottom-left' : hudPosition === 'bottom-left' ? 'bottom-right' : 'top-right';
    setHudPosition(next);
    try {
      localStorage.setItem('pilot_overlay_position', next);
    } catch {}
  };
  const changeHudScale = () => {
    const next = hudScale === 1 ? 1.15 : hudScale === 1.15 ? 0.85 : 1;
    setHudScale(next);
    try {
      localStorage.setItem('pilot_overlay_scale', String(next));
    } catch {}
  };
  const [missionLedger, setMissionLedger] = useState<{
    mission?: { metric: string; target: number; action_rule?: string | null } | null;
    stats?: { total: number; achieved: number } | null;
  } | null>(null);
  const [coachBridge, setCoachBridge] = useState<{
    topWeaknesses?: Array<{ label: string; count: number; weightedScore: number }>;
    recentMistakeFocus?: { category: string; label: string; count: number; tip: string } | null;
    matchupNotes?: string[];
    benchmark?: { tier: string; role: string; csPerMin: number | null; visionPerMin: number | null; deaths: number | null } | null;
    scouterTags?: Array<{ label: string; tone: 'positive' | 'warning' | 'info' }>;
  } | null>(null);
  const [postgameSyncMsg, setPostgameSyncMsg] = useState<string | null>(null);
  const [isNativeMode, setIsNativeMode] = useState<boolean>(false);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [nativeInteractive, setNativeInteractive] = useState<boolean>(false);
  const [hudPrefs, setHudPrefs] = useState<OverlayHudPrefs>(DEFAULT_OVERLAY_HUD_PREFS);
  const [showSettingsPopover, setShowSettingsPopover] = useState<boolean>(false);
  const [champSelect, setChampSelect] = useState<LiveChampSelectPayload | null>(null);
  const [draftAdvice, setDraftAdvice] = useState<DraftAdviceResult | null>(null);
  const [draftAdviceLoading, setDraftAdviceLoading] = useState<boolean>(false);
  const [draftPreviewMode, setDraftPreviewMode] = useState<boolean>(false);
  const lastDraftKeyRef = useRef<string>('');
  const handleUpdateHudPrefs = (next: OverlayHudPrefs) => {
    setHudPrefs(next);
    saveOverlayHudPrefs(next);
  };
  const nativeBridgeActiveRef = useRef<boolean>(false);
  const lastVisionScoreRef = useRef<number>(0);
  const lastVisionChangeSecRef = useRef<number>(0);
  const coachBridgeFetchedForRef = useRef<string | null>(null);
  const [pinnedMissionCard, setPinnedMissionCard] = useState<{ actionTrigger: string } | null>(null);
  const missionFetchedForRef = useRef<string | null>(null);
  const [flashEndGameTimeSec, setFlashEndGameTimeSec] = useState<number | null>(null);
  const [wardEndGameTimeSec, setWardEndGameTimeSec] = useState<number | null>(null);

  // 次戦ルールをローカル＆クラウド(ktm_settings)から同期
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const nativeFlag = isNativeOverlayQuery(window.location.search);
      const loadedPrefs = loadOverlayHudPrefs();
      setHudPrefs(loadedPrefs);
      setIsNativeMode(nativeFlag);
      setFocusMode(resolveInitialFocusMode(loadedPrefs, nativeFlag));
      if (nativeFlag) {
        document.documentElement.style.background = 'transparent';
        document.body.style.background = 'transparent';
      }
    }
    setNextRule(loadNextMatchRule());
    // 試合前は自チャンピオン未定のためカードは出さない（試合開始検知後に再選定）
    syncNextMatchRuleFromCloud().then((r) => {
      if (r) setNextRule(r);
    });
  }, []);

  // 試合開始検知後、自チャンピオン（Live Clientの表示名→DataDragon IDへ正規化）でカードを再選定。
  // championId側もDataDragon ID前提（knowledgeCard.ts参照）のため表記を揃える。
  const overlayChampionName = data.inGame ? data.activePlayer?.championName : undefined;
  useEffect(() => {
    if (!overlayChampionName) {
      setPinnedMissionCard(null);
      return;
    }
    const championId = formatChampId(overlayChampionName);
    // SPEC 62 §5.2: localStorage で即時選定し、軽量取得（view=overlay）で置換する。
    // 取得失敗・0件時は localStorage 選定を維持する。
    setPinnedMissionCard(
      selectMissionKnowledgeCard(loadKnowledgeCardsFromStorage(), { championId }),
    );
    let cancelled = false;
    fetch(
      `/api/knowledge-cards?view=overlay&championId=${encodeURIComponent(championId)}&limit=1`,
      { cache: 'no-store' },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        const card = json?.cards?.[0];
        if (card?.actionTrigger) {
          setPinnedMissionCard({ actionTrigger: card.actionTrigger });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [overlayChampionName]);

  // ミッション台帳（/api/coach/mission）を試合中に1回取得
  useEffect(() => {
    const riotId = data.activePlayer?.summonerName;
    if (!data.inGame || !riotId || !riotId.includes('#')) return;
    if (missionFetchedForRef.current === riotId) return;
    missionFetchedForRef.current = riotId;
    fetch(`/api/coach/mission?riotId=${encodeURIComponent(riotId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json) setMissionLedger(json);
      })
      .catch(() => {});
  }, [data.inGame, data.activePlayer?.summonerName]);

  // 案D: 共通ブリッジAPI（/api/overlay/coach-bridge）を試合中に1回取得（悪癖Top3・目標ランク基準・スカウター・対面メモ）
  const overlayEnemyChamp = data.inGame ? data.enemyPlayer?.championName || '' : '';
  useEffect(() => {
    if (!data.inGame || !overlayChampionName) return;
    const myId = formatChampId(overlayChampionName);
    const enemyId = overlayEnemyChamp ? formatChampId(overlayEnemyChamp) : '';
    const key = `${myId}_vs_${enemyId}`;
    if (coachBridgeFetchedForRef.current === key) return;
    coachBridgeFetchedForRef.current = key;
    const riotId = data.activePlayer?.summonerName || '';
    const qs = new URLSearchParams({ my: myId, enemy: enemyId });
    if (riotId.includes('#')) qs.set('riotId', riotId);
    fetch(`/api/overlay/coach-bridge?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.ok) setCoachBridge(json);
      })
      .catch(() => {});
  }, [data.inGame, overlayChampionName, overlayEnemyChamp, data.activePlayer?.summonerName]);

  // M キーでミニモード/通常モードをトグル切替
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setCompact((prev) => !prev);
      } else if (e.key === 'F10') {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    let mounted = true;
    let inFlight = false;
    // SPEC 68 #151: /api/overlay/live-client-data は「試合終了」と
    // 「LoLクライアントへ一時的に届かない」の両方を { inGame: false } で返すため、
    // 1回の false では待機画面へ落とさない。試合中に false が連続した場合のみ
    // 試合終了が確認できたものとして待機画面へ戻す（1秒間隔で5回連続）。
    let consecutiveNotInGame = 0;
    const NOT_IN_GAME_CONFIRM_COUNT = 5;

    const applyIncomingData = (json: any) => {
      if (!mounted) return;
      if (json?.inGame) {
        consecutiveNotInGame = 0;
        const gSec = Number(json.gameTimeSec || 0);
        const wScore = Number(json.activePlayer?.wardScore || 0);
        if (wScore > lastVisionScoreRef.current || gSec < lastVisionChangeSecRef.current) {
          lastVisionScoreRef.current = wScore;
          lastVisionChangeSecRef.current = gSec;
        }
        setData(json);
        setLastUpdated(Date.now());
        setConnError(null);
      } else if (json?.error) {
        consecutiveNotInGame = 0;
        setConnError(String(json.error));
      } else if (dataRef.current.inGame) {
        consecutiveNotInGame += 1;
        if (consecutiveNotInGame >= NOT_IN_GAME_CONFIRM_COUNT) {
          // 試合終了が確認できた場合のみ待機画面へ落とす
          const endedState = dataRef.current;
          consecutiveNotInGame = 0;
          coachBridgeFetchedForRef.current = null;
          lastVisionScoreRef.current = 0;
          lastVisionChangeSecRef.current = 0;
          setData({ inGame: false });
          setLastUpdated(Date.now());
          setConnError(null);

          // 案D: 5分以上の試合終了時に共通ブリッジへ自動振り返り＆ミッション更新トリガー
          const endedSec = Number(endedState?.gameTimeSec || 0);
          if (endedSec >= 300) {
            setPostgameSyncMsg('試合終了を検知しました。25秒後に自動振り返り＆1課題更新を実行します…');
            const payload = {
              action: 'postgame_sync',
              myChampion: endedState.activePlayer?.championName || '',
              enemyChampion: endedState.enemyPlayer?.championName || '',
              gameTimeSec: endedSec,
              riotId: endedState.activePlayer?.summonerName || '',
            };
            const runSync = async (attempt: number) => {
              if (!mounted) return;
              try {
                const sRes = await fetch('/api/overlay/coach-bridge', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                });
                const sJson = await sRes.json().catch(() => null);
                if (!mounted) return;
                if (sJson?.ok && sJson?.pending && attempt === 0) {
                  setPostgameSyncMsg('Riot戦績の反映待ちです。45秒後に1回だけ再同期します…');
                  setTimeout(() => { void runSync(1); }, 45000);
                  return;
                }
                if (sJson?.ok) {
                  const cnt = Number(sJson?.reviewSync?.analyzedCount || 0);
                  const nextLine = sJson?.missionSync?.mission?.summaryLine;
                  setPostgameSyncMsg(
                    `勝利ループ同期完了（振り返り ${cnt}戦${nextLine ? ` / 次戦課題: ${nextLine}` : ''}）`,
                  );
                } else {
                  setPostgameSyncMsg('自動同期に失敗しました。/coach の「今すぐ同期」をお試しください。');
                }
              } catch {
                if (mounted) {
                  setPostgameSyncMsg('自動同期に接続できませんでした。/coach から手動同期できます。');
                }
              }
            };
            setTimeout(() => { void runSync(0); }, 25000);
          }
        } else {
          // 一時的な取得失敗の可能性を残し、直前の試合中表示を保持する
          setConnError('試合データを取得できません');
        }
      } else {
        consecutiveNotInGame = 0;
        setData(json && typeof json === 'object' ? json : { inGame: false });
        setLastUpdated(Date.now());
        setConnError(null);
      }
    };

    // WebView2 ネイティブ透過シェルからの直接データ注入フック
    if (typeof window !== 'undefined') {
      (window as any).__SOVEREIGN_RECEIVE_LIVE_DATA__ = (payload: any) => {
        nativeBridgeActiveRef.current = true;
        applyIncomingData(payload);
      };
      (window as any).__SOVEREIGN_SET_INTERACTIVE__ = (enabled: boolean) => {
        if (mounted) setNativeInteractive(Boolean(enabled));
      };
      (window as any).__SOVEREIGN_TOGGLE_FOCUS_MODE__ = () => {
        if (mounted) setFocusMode((prev) => !prev);
      };
      (window as any).__SOVEREIGN_RECEIVE_CHAMP_SELECT__ = (csPayload: any) => {
        if (!mounted) return;
        if (csPayload && csPayload.inChampSelect) {
          setChampSelect({
            inChampSelect: true,
            myRole: csPayload.myRole || 'JUNGLE',
            allyChampions: Array.isArray(csPayload.allyChampions) ? csPayload.allyChampions : [],
            enemyChampions: Array.isArray(csPayload.enemyChampions) ? csPayload.enemyChampions : [],
            bannedChampions: Array.isArray(csPayload.bannedChampions) ? csPayload.bannedChampions : [],
            phase: csPayload.phase || '',
          });
        } else {
          setChampSelect(null);
        }
      };
    }

    const poll = async () => {
      // WebView2 ネイティブシェルから直接注入されている間はサーバーAPIポーリングを停止
      if (nativeBridgeActiveRef.current) return;
      // 画面が非表示（裏タブ）の時はCPUとネットワークを節約するためスキップ
      if (typeof document !== 'undefined' && document.hidden) return;
      // 前回の取得が終わる前に重ねて投げると応答順序が入れ替わり得るため直列化する
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/overlay/live-client-data');
        if (!mounted) return;
        if (!res.ok) {
          // 接続断・サーバーエラー時は直前の試合中表示を残す（待機画面へ落とさない）
          consecutiveNotInGame = 0;
          setConnError(`サーバー応答エラー (HTTP ${res.status})`);
          return;
        }
        const json = await res.json();
        applyIncomingData(json);
      } catch (err) {
        if (mounted) {
          // 以前はここで setData({ inGame: false }) して待機画面へ落ちていた。
          // 接続断時は直前の試合中表示を残し、再接続（次の成功）で自動復帰する。
          consecutiveNotInGame = 0;
          setConnError('HUDサーバーに接続できません');
        }
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = setInterval(poll, 1000);

    // 💓 HUD起動中の生存シグナル送信（初回 + 10秒おき）
    const sendHeartbeat = async () => {
      try {
        await fetch('/api/overlay/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inGame: !!dataRef.current?.inGame }),
        });
      } catch {}
    };
    sendHeartbeat();
    const hbTimer = setInterval(sendHeartbeat, 10000);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        poll();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      mounted = false;
      clearInterval(timer);
      clearInterval(hbTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, []);

  // 対面が決まったら、その人の直近試合の実測（初手ワード・1stリコール）を1回だけ取得する
  const enemyRiotId = data.inGame ? data.enemyPlayer?.riotId || null : null;
  const [habit, setHabit] = useState<HabitState>({ status: 'idle' });
  useEffect(() => {
    if (!enemyRiotId) {
      setHabit({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setHabit({ status: 'loading' });
    fetch(`/api/lol/habit-radar?riotId=${encodeURIComponent(enemyRiotId)}&count=5`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        const radar: HabitRadarSummary | undefined = json?.radar;
        setHabit(radar && radar.sampleGames > 0 ? { status: 'ready', radar } : { status: 'none' });
      })
      .catch(() => {
        if (!cancelled) setHabit({ status: 'none' });
      });
    return () => {
      cancelled = true;
    };
  }, [enemyRiotId]);

  const formatTime = (sec?: number) => {
    if (!sec) return '00:00';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // チャンプセレクト中のドラフトアドバイス取得（敵味方ピックが変わった時だけ再計算）
  useEffect(() => {
    if (!champSelect?.inChampSelect) {
      lastDraftKeyRef.current = '';
      setDraftAdvice(null);
      return;
    }
    const key = JSON.stringify({
      r: champSelect.myRole || 'JUNGLE',
      a: champSelect.allyChampions,
      e: champSelect.enemyChampions,
      b: champSelect.bannedChampions || [],
    });
    if (lastDraftKeyRef.current === key) return;
    lastDraftKeyRef.current = key;

    let cancelled = false;
    setDraftAdviceLoading(true);
    fetch('/api/overlay/draft-advice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        myRole: champSelect.myRole || 'JUNGLE',
        allyChampions: champSelect.allyChampions,
        enemyChampions: champSelect.enemyChampions,
        bannedChampions: champSelect.bannedChampions || [],
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json?.ok && json.advice) {
          setDraftAdvice(json.advice);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDraftAdviceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [champSelect]);

  // ゲーム未起動時の待機画面（SPEC 53: 表示プレビュー・ステータス色点凡例・コントラスト改善）
  if (!data.inGame) {
    // チャンピオンピック画面（LCU検知 or 手動プレビュー）ではドラフトアドバイスHUDを表示
    if (champSelect?.inChampSelect) {
      return (
        <div className={isNativeMode ? "fixed inset-0 bg-transparent pointer-events-none select-none" : "min-h-screen w-screen bg-zinc-950/95 select-none"}>
          <DraftAdvisorHud
            session={champSelect}
            advice={draftAdvice}
            loading={draftAdviceLoading}
            onClosePreview={
              draftPreviewMode
                ? () => {
                    setDraftPreviewMode(false);
                    setChampSelect(null);
                  }
                : undefined
            }
          />
        </div>
      );
    }
    // WebView2 ネイティブ透過シェル時は画面を塞がない極小ガラスピルのみ表示
    if (isNativeMode) {
      return (
        <div className="fixed inset-0 pointer-events-none select-none flex flex-col items-center pt-2">
          <div className="flex items-center gap-2 rounded-full border border-cyan-500/30 bg-slate-950/75 px-3.5 py-1 text-[11px] text-slate-200 backdrop-blur-md shadow-lg">
            <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
            <span className="font-bold tracking-tight">Sovereign HUD 待機中</span>
            <span className="text-slate-600">|</span>
            <span className="text-[10px] text-slate-400 font-mono tabular-nums">
              F8:表示 / F9:{nativeInteractive ? '操作中' : '貫通'}
            </span>
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-expanded={showSettingsPopover}
              aria-label="HUD表示項目のカスタマイズを開く"
              title="表示項目のON/OFF設定（F9でクリック操作ONにして変更）"
              className={`pointer-events-auto ml-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                showSettingsPopover
                  ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900/90 text-slate-200 hover:border-cyan-400'
              }`}
            >
              <Settings className="h-3 w-3" />
              設定
            </button>
          </div>
          {postgameSyncMsg && (
            <div className="mt-1.5 rounded-full border border-emerald-500/40 bg-emerald-950/85 px-3.5 py-1 text-[11px] font-bold text-emerald-200 backdrop-blur-md shadow-lg">
              {postgameSyncMsg}
            </div>
          )}
          {showSettingsPopover && (
            <HudCustomizePanel
              variant="popover"
              prefs={hudPrefs}
              onChange={handleUpdateHudPrefs}
              onClose={() => setShowSettingsPopover(false)}
            />
          )}
        </div>
      );
    }

    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-zinc-950/95 select-none p-4">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-cyan-500/30 bg-zinc-900/95 px-5 py-5 text-xs text-zinc-100 shadow-2xl max-w-2xl w-full text-center">
          <div className="w-full flex items-center justify-between border-b border-zinc-800 pb-2">
            <Link
              href="/coach"
              className="text-[11px] font-bold text-amber-400 hover:text-amber-300 transition"
            >
              ← コーチ画面へ戻る
            </Link>
            <Link
              href="/"
              className="text-[11px] font-bold text-zinc-400 hover:text-zinc-200 transition"
            >
              チャンピオン辞典
            </Link>
          </div>
          <div className="flex items-center gap-2 font-black text-sm">
            <span className="relative flex h-2.5 w-2.5">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${connError ? 'bg-rose-400' : 'bg-cyan-400'}`}></span>
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${connError ? 'bg-rose-500' : 'bg-cyan-500'}`}></span>
            </span>
            <span>
              {connError ? `KTM HUD: 接続エラー (${connError})` : 'KTM HUD: LoL試合待機中'}
            </span>
          </div>

          <p className="text-xs text-zinc-200 leading-relaxed">
            {connError
              ? 'Pilotサーバー自体に接続できていません。サーバーが起動しているか確認してください。再接続を自動試行しています。'
              : 'LoLを起動して試合（またはプラクティス）に入ると自動でHUDへ切り替わります。'}
          </p>

          {postgameSyncMsg && (
            <div className="w-full rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3.5 py-2 text-[11px] font-bold text-emerald-200">
              {postgameSyncMsg}
            </div>
          )}

          {/* 前提条件と設定手順（コード上の実際の接続方法に基づく） */}
          <div className="w-full rounded-xl bg-zinc-950/80 border border-zinc-800 px-3.5 py-3 text-left space-y-2.5">
            <p className="text-[11px] font-black text-zinc-100">表示の前提条件と手順</p>
            <ol className="list-decimal pl-4 space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
              <li>Pilotにログインした状態でこの画面を開いたままにします（1秒ごとに試合データを自動確認します。タブが裏側にある間は確認を止め、表に戻すと再開します）。</li>
              <li>LoLクライアントを起動し、試合（またはプラクティス）に入ります。試合に入るまでは試合データが出ないため、この待機画面のままです。</li>
              <li>試合を検出すると自動でHUDへ切り替わり、試合が終わると待機画面に戻ります。試合中は M キーでミニモードに切り替えられます。</li>
              <li>ゲーム画面上に重ねて表示する場合は、OverwolfデスクトップアプリからHUDを起動するか、OBSのブラウザソース・サブモニタでこのページを開いてください。</li>
            </ol>
            <div className="border-t border-zinc-800 pt-2 space-y-1.5 text-[11px] text-zinc-400 leading-relaxed">
              <p>
                試合データは、LoLクライアントのLive Client Data（127.0.0.1:2999）をPilotのサーバー側で取得しています。そのため現在の実装では、PilotサーバーとLoLクライアントが同じPCで動いている必要があります。別PCやクラウド上のサーバーからは、このPCの試合を検出できません。
              </p>
              <p>
                「試合待機中」はサーバーと通信できていて試合が未検出の状態、「接続エラー」はPilotサーバー自体に届いていない状態です。
              </p>
            </div>
          </div>

          {/* ステータス色点の凡例 */}
          <div className="w-full rounded-xl bg-zinc-950/80 border border-zinc-800 px-3 py-2 flex items-center justify-center gap-4 text-[11px] text-zinc-300">
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400" />試合中</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-cyan-400" />試合待機</span>
            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" />未接続</span>
          </div>

          {/* 小窓の設定項目の説明（試合中HUDのボタンと同じ設定をここでも変更できる） */}
          <div className="w-full rounded-xl bg-zinc-950/80 border border-zinc-800 px-3.5 py-3 text-left space-y-2.5">
            <p className="text-[11px] font-black text-zinc-100">小窓（HUD）の設定</p>
            <ul className="space-y-2 text-[11px] text-zinc-300 leading-relaxed">
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1">
                  <strong className="text-zinc-100">位置</strong>：対面パネル（対面の傾向・タイマー）の置き場所を右上→左上→左下→右下の順に切り替えます。レーン主導権など他のパネルは動きません（左上にしたときだけ重なり回避で右上へ逃げます）。
                </span>
                <button
                  type="button"
                  onClick={changeHudPosition}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-100 border border-slate-700 hover:border-cyan-400 font-bold cursor-pointer shrink-0"
                  title="対面パネルの表示位置を切り替え（右上→左上→左下→右下）。この端末のブラウザに保存されます"
                >
                  位置:{hudPosition === 'top-right' ? '右上' : hudPosition === 'top-left' ? '左上' : hudPosition === 'bottom-left' ? '左下' : '右下'}
                </button>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1">
                  <strong className="text-zinc-100">大きさ</strong>：HUD全体の拡大率を中（標準）→大→小の順に切り替えます。表示内容や判定は変わりません。
                </span>
                <button
                  type="button"
                  onClick={changeHudScale}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-100 border border-slate-700 hover:border-cyan-400 font-bold cursor-pointer shrink-0"
                  title="HUD全体の大きさを切り替え（中→大→小）。この端末のブラウザに保存されます"
                >
                  大きさ:{hudScale === 1 ? '中' : hudScale === 1.15 ? '大' : '小'}
                </button>
              </li>
              <li>
                <strong className="text-zinc-100">ミニモード</strong>：試合中に M キー（またはパネルの最小化ボタン）で対面パネルを小さなピル表示に切り替えます。もう一度 M キーかピルを押すと戻ります。
              </li>
            </ul>
            <p className="text-[11px] text-zinc-400 leading-relaxed border-t border-zinc-800 pt-2">
              保存先：位置と大きさはこの端末のブラウザ内（localStorage）に保存され、次回この画面を開いたときも引き継がれます。別の端末・ブラウザには同期されません。ミニモードは保存されず、画面を開き直すと通常表示に戻ります。
            </p>
          </div>

          {/* 説明付き ON/OFF カスタマイズ設定パネル */}
          <HudCustomizePanel
            variant="embedded"
            prefs={hudPrefs}
            onChange={handleUpdateHudPrefs}
          />

          {/* 表示プレビュー（サンプルHUD）＆ ドラフトアドバイス試算トグル */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
            <button
              type="button"
              onClick={() => setShowSamplePreview((v) => !v)}
              className="w-full py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-black text-xs transition cursor-pointer"
            >
              {showSamplePreview ? 'サンプルプレビューを閉じる' : '試合中の表示プレビューを見る'}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftPreviewMode(true);
                setChampSelect({
                  inChampSelect: true,
                  myRole: 'JUNGLE',
                  allyChampions: ['Yasuo', 'Jinx', 'Thresh'],
                  enemyChampions: ['Ornn', 'Sejuani', 'Orianna'],
                  bannedChampions: ['Kindred'],
                  phase: 'PLANNING',
                });
              }}
              className="w-full py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-black text-xs transition cursor-pointer"
            >
              ピック画面ドラフトアドバイスを試す
            </button>
          </div>

          {showSamplePreview && (
            <div className="w-full rounded-xl border border-amber-500/30 bg-zinc-950 p-3 text-left space-y-2">
              <div className="flex items-center justify-between text-[11px] border-b border-zinc-800 pb-1.5">
                <span className="font-black text-amber-300">ジャーヴァンⅣ (Lv6) vs リー・シン</span>
                <span className="font-mono text-zinc-300">06:15 / CS 42（対面比 +6）</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-zinc-900 p-2 border border-zinc-800">
                  <div className="text-zinc-400 text-[10px]">次オブジェクト</div>
                  <div className="font-bold text-emerald-300">グラブ湧き 08:00</div>
                </div>
                <div className="rounded-lg bg-zinc-900 p-2 border border-zinc-800">
                  <div className="text-zinc-400 text-[10px]">次戦ルール</div>
                  <div className="font-bold text-amber-200">Lv6前に無理な単騎侵入しない</div>
                </div>
              </div>
            </div>
          )}

          <a
            href="/"
            className="mt-1 px-4 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold border border-zinc-700 transition"
          >
            ← 辞典トップへ戻る
          </a>
        </div>
      </div>
    );
  }

  const me = data.activePlayer;
  const gameMin = Math.max(1, (data.gameTimeSec || 0) / 60);
  const csPerMin = me ? (me.cs / gameMin).toFixed(1) : '0.0';

  // 対面の特定（同じpositionの敵チームプレイヤー）
  const myTeam = data.allPlayers?.find((p) => p.championName === me?.championName)?.team || 'ORDER';
  const myPos = data.allPlayers?.find((p) => p.championName === me?.championName)?.position;
  const enemy = data.allPlayers?.find((p) => p.team !== myTeam && p.position === myPos && myPos !== 'NONE');
  const csDiff = enemy && me ? me.cs - enemy.cs : null;

  // 🌲 JG向け: 全レーン主導権 (Lane Prio) ＆ パワースパイク計算
  const prioReport: MacroPriorityReport | null =
    data.inGame && data.allPlayers && data.allPlayers.length > 0
      ? calculateLanePriority(data.allPlayers as any, myTeam, data.gameTimeSec || 0)
      : null;

  // 🧠 HUD リアルタイム戦況RAGインサイト計算（全149件の正本戦術知見から0ms抽出）
  const tacticalInsight: TacticalInsight | null = data.inGame
    ? getLiveTacticalInsight({
        gameTimeSec: data.gameTimeSec,
        currentGold: me?.currentGold,
        lane: myPos,
        myChampion: me?.championName,
        enemyChampion: enemy?.championName,
      })
    : null;

  // 対面パネルの置き場所（位置ボタンで四隅を巡回）。左上に置く場合は
  // レーン主導権パネルを右上へ逃がして重なりを避ける。
  const habitPanelCornerClass =
    hudPosition === 'top-right'
      ? 'top-4 right-4'
      : hudPosition === 'top-left'
      ? 'top-4 left-4'
      : hudPosition === 'bottom-left'
      ? 'bottom-4 left-4'
      : 'bottom-4 right-4';
  const prioPanelSideClass = hudPosition === 'top-left' ? 'right-4' : 'left-4';

  // Sovereign HUD v3.0 共通パフォーマンス・オブジェクト・ゴールド差算出
  const myPlayerRowCommon = me
    ? (data.allPlayers || []).find(
        (p) =>
          (me.summonerName && p.summonerName === me.summonerName) ||
          p.championName === me.championName,
      )
    : undefined;
  const myTeamCommon = myPlayerRowCommon?.team || null;
  const allEventsCommon = data.events ?? data.recentEvents;
  const dragonCdCommon = computeObjectiveCountdown({
    type: 'dragon',
    gameTimeSec: data.gameTimeSec,
    events: allEventsCommon,
  });
  const baronCdCommon = computeObjectiveCountdown({
    type: 'baron',
    gameTimeSec: data.gameTimeSec,
    events: allEventsCommon,
  });
  const baronBuffCommon = computeObjectiveBuffRemaining({
    type: 'baron',
    gameTimeSec: data.gameTimeSec,
    events: allEventsCommon,
    allPlayers: data.allPlayers,
    myTeam: myTeamCommon,
  });
  const elderBuffCommon = computeObjectiveBuffRemaining({
    type: 'elder',
    gameTimeSec: data.gameTimeSec,
    events: allEventsCommon,
    allPlayers: data.allPlayers,
    myTeam: myTeamCommon,
  });
  const kpPercentCommon = me
    ? computeKillParticipation({
        myKills: me.kills,
        myAssists: me.assists,
        allPlayers: data.allPlayers,
        myTeam: myTeamCommon,
      })
    : 0;
  const goldPerMinCommon =
    me && typeof data.gameTimeSec === 'number'
      ? computeEffectiveGoldPerMin({
          itemGold: myPlayerRowCommon?.itemGold ?? 0,
          currentGold: me.currentGold,
          gameTimeSec: data.gameTimeSec,
        })
      : 0;
  const scoreboardGoldDiff = computeScoreboardGoldDiff({
    allPlayers: data.allPlayers,
    myTeam: myTeamCommon,
  });

  // Sovereign HUD v3.0 引き算UI（F1周辺視野 / WeakAuras短バッジ / LCKコンテクスト展開）
  // ?native=1 時はデフォルトON、[F10]キーまたはボタンでフル表示と相互切替
  if (focusMode && me && typeof data.gameTimeSec === 'number') {
    const missionLine = buildOverlayMissionLine({
      pinnedCard: pinnedMissionCard,
      missionActionRule: missionLedger?.mission?.action_rule ?? null,
      nextRule,
    });
    return (
      <>
        <MinimalFocusHud
          gameTimeSec={data.gameTimeSec}
          championName={me.championName}
          level={me.level}
          kills={me.kills}
          deaths={me.deaths}
          assists={me.assists}
          cs={me.cs}
          wardScore={me.wardScore}
          currentGold={me.currentGold}
          goldPerMin={goldPerMinCommon}
          killParticipation={kpPercentCommon}
          teamGoldDiff={scoreboardGoldDiff.hasData ? scoreboardGoldDiff.teamGoldDiff : null}
          baronBuff={baronBuffCommon}
          elderBuff={elderBuffCommon}
          isDead={Boolean(myPlayerRowCommon?.isDead)}
          isJungle={String(myPlayerRowCommon?.position || '').toUpperCase() === 'JUNGLE'}
          items={myPlayerRowCommon?.items || []}
          lastVisionChangeSec={lastVisionChangeSecRef.current}
          hudScale={hudScale}
          isStaleInGame={isStaleInGame}
          staleSec={Math.max(0, Math.floor((nowMs - lastUpdated) / 1000))}
          missionLine={missionLine}
          benchmark={coachBridge?.benchmark}
          topWeaknesses={coachBridge?.topWeaknesses}
          recentMistakeFocus={coachBridge?.recentMistakeFocus}
          matchupNotes={coachBridge?.matchupNotes}
          scouterTags={coachBridge?.scouterTags}
          dragonCd={dragonCdCommon}
          baronCd={baronCdCommon}
          prioReport={prioReport}
          prefs={hudPrefs}
          settingsOpen={showSettingsPopover}
          onOpenSettings={() => setShowSettingsPopover((v) => !v)}
          onExitFocusMode={() => setFocusMode(false)}
        />
        {showSettingsPopover && (
          <HudCustomizePanel
            variant="popover"
            prefs={hudPrefs}
            onChange={handleUpdateHudPrefs}
            onClose={() => setShowSettingsPopover(false)}
          />
        )}
      </>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none font-sans pointer-events-none">
      {/* サイズボタンはこの全体を拡大・縮小する */}
      <div
        className="absolute inset-0 p-4 transition-transform duration-200"
        style={{ transform: `scale(${hudScale})`, transformOrigin: 'center center' }}
      >
      {/* 画面上部: リアルタイムタクティカルバー（Hextech Slate & Glass HUD） */}
      <div className="mx-auto flex flex-col items-center">
        {/* SPEC 68 #151: 接続断時は直前の試合中表示を残したまま更新停止を明示する */}
        {isStaleInGame && (
          <div
            role="status"
            aria-live="polite"
            className="mb-1.5 flex w-fit max-w-xl items-center gap-2 rounded-full border border-rose-500/60 bg-rose-950/90 px-4 py-1.5 text-[11px] font-black text-rose-100 shadow-[0_4px_20px_rgba(244,63,94,0.35)] backdrop-blur-md pointer-events-auto"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
            </span>
            <span>
              更新停止{Math.max(0, Math.floor((nowMs - lastUpdated) / 1000))}秒前（接続が切れています）
              <span className="font-bold text-rose-200">
                {' '}— 直前の表示を保持中です。再接続すると自動で更新に戻ります
              </span>
            </span>
          </div>
        )}
        <div className="flex w-fit items-center gap-4 rounded-full border border-cyan-500/30 bg-slate-950/80 px-5 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.6)] ring-1 ring-cyan-500/20 backdrop-blur-md">
          {/* チャンピオン & レベル */}
          {me && (
            <div className="flex items-center gap-2.5 border-r border-cyan-500/20 pr-4">
              <div className="relative">
                <Image
                  src={getChampIcon(me.championName)}
                  alt={me.championName}
                  width={36}
                  height={36}
                  className="h-8 w-8 rounded-full border border-cyan-400/40 shadow-sm object-cover"
                />
                <span className="absolute -bottom-1 -right-1 rounded-full bg-cyan-600 px-1 text-[9px] font-black text-white shadow ring-1 ring-black/80">
                  {me.level}
                </span>
              </div>
              <div>
                <div className="text-xs font-black text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">{me.championName}</div>
                <div className="text-[10px] font-mono font-bold text-slate-300">
                  <span className="text-emerald-400 font-black">{me.kills}</span> / <span className="text-slate-400">{me.deaths}</span> / <span className="text-cyan-400 font-black">{me.assists}</span>
                </div>
              </div>
            </div>
          )}

          {/* 試合時間 */}
          <div className="flex items-center gap-1.5 border-r border-cyan-500/20 pr-4 text-xs font-mono font-black text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            <Clock className="h-3.5 w-3.5 text-cyan-400" />
            <span className="tracking-wider">{formatTime(data.gameTimeSec)}</span>
          </div>

          {/* リアルタイムパフォーマンス4指標（CS/分・ゴールド/分・キル関与率・毎分視界スコア） */}
          {me && (
            <div className="flex items-center gap-3 border-r border-cyan-500/20 pr-4 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[9px] font-bold text-slate-300">CS / 分</div>
                <div className="text-sm font-black text-emerald-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  {csPerMin} <span className="text-[10px] text-slate-300 font-bold">({me.cs})</span>
                </div>
              </div>
              <div>
                <div className="text-[9px] font-bold text-slate-300">G / 分</div>
                <div className="text-sm font-black text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  {goldPerMinCommon}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-bold text-slate-300">キル関与</div>
                <div className="text-sm font-black text-sky-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  {kpPercentCommon}%
                </div>
              </div>
              <div>
                <div className="text-[9px] font-bold text-slate-300">視界 / 分</div>
                <div className="text-sm font-black text-cyan-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  {data.gameTimeSec && data.gameTimeSec > 60
                    ? (me.wardScore / (data.gameTimeSec / 60)).toFixed(2)
                    : '0.00'}
                </div>
              </div>
              {scoreboardGoldDiff.hasData && (
                <div>
                  <div className="text-[9px] font-bold text-slate-300">チームG差</div>
                  <div className={`text-sm font-black drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                    scoreboardGoldDiff.teamGoldDiff >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}>
                    {scoreboardGoldDiff.teamGoldDiff >= 0 ? "+" : ""}
                    {Math.abs(scoreboardGoldDiff.teamGoldDiff) >= 1000
                      ? `${(scoreboardGoldDiff.teamGoldDiff / 1000).toFixed(1)}k`
                      : scoreboardGoldDiff.teamGoldDiff}G
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 所持ゴールド ＆ 1コア目まで */}
          {me && (
            <div className="flex items-center gap-2 text-xs font-mono font-black text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              <Coins className="h-4 w-4 text-amber-400" />
              <span className="text-sm tracking-wide">{me.currentGold.toLocaleString()} G</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900/80 border border-amber-500/40 text-amber-200">
                1コア目まで {Math.max(0, 3100 - me.currentGold).toLocaleString()}G
              </span>
            </div>
          )}

          {/* 今日の1行ミッション（データがない場合は非表示） */}
          {(() => {
            const line = buildOverlayMissionLine({
              pinnedCard: pinnedMissionCard,
              missionActionRule: missionLedger?.mission?.action_rule ?? null,
              nextRule,
            });
            if (!line) return null;
            return (
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-950/70 border border-amber-500/40 text-amber-200 text-[11px] font-bold max-w-xs truncate"
                title={line}
              >
                <Target className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span className="truncate">{line}</span>
              </div>
            );
          })()}

          {/* 位置・サイズ調整（親が pointer-events-none のため、ここだけ押せるようにする） */}
          <div className="flex items-center gap-1 pl-2 border-l border-cyan-500/20 text-[10px] font-bold pointer-events-auto">
            <button
              type="button"
              onClick={changeHudPosition}
              className="px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-200 border border-slate-700 hover:border-cyan-400 cursor-pointer"
              title="対面パネルの表示位置を切り替え（右上→左上→左下→右下）。この端末のブラウザに保存されます"
            >
              位置:{hudPosition === 'top-right' ? '右上' : hudPosition === 'top-left' ? '左上' : hudPosition === 'bottom-left' ? '左下' : '右下'}
            </button>
            <button
              type="button"
              onClick={changeHudScale}
              className="px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-200 border border-slate-700 hover:border-cyan-400 cursor-pointer"
              title="HUD全体の大きさを切り替え（中→大→小）。この端末のブラウザに保存されます"
            >
              大きさ:{hudScale === 1 ? '中' : hudScale === 1.15 ? '大' : '小'}
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsPopover((v) => !v)}
              aria-expanded={showSettingsPopover}
              aria-label="HUD表示項目のカスタマイズを開く"
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border cursor-pointer transition ${
                showSettingsPopover
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/70'
                  : 'bg-slate-900/80 text-slate-200 border-slate-700 hover:border-cyan-400'
              }`}
              title="表示項目のON/OFF設定（F9でクリック操作ONにして変更）"
            >
              <Settings className="h-3 w-3" />
              設定
            </button>
            <button
              type="button"
              onClick={() => setFocusMode(true)}
              className="px-1.5 py-0.5 rounded bg-cyan-950/90 text-cyan-200 border border-cyan-500/40 hover:border-cyan-300 cursor-pointer"
              title="F1/WeakAuras/LCK式の極細フォーカスUIへ切り替え [F10]"
            >
              極細 [F10]
            </button>
          </div>
        </div>

        {/* 🎯 試合後・試合前から引き継いだ次戦ルール（HUD常時表示） */}
        {hudPrefs.showFullNextRule && nextRule && (
          <div className="mt-1.5 flex w-fit max-w-xl items-center gap-2 rounded-full border border-emerald-500/35 bg-slate-950/85 px-3.5 py-1 shadow-[0_4px_16px_rgba(16,185,129,0.18)] backdrop-blur-md pointer-events-auto">
            <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0">
              🎯 次戦ルール
            </span>
            <span className="text-[11px] font-bold text-white truncate" title={nextRule.actionRule}>
              {nextRule.title}: {nextRule.actionRule}
            </span>
          </div>
        )}

        {/* 🧠 HUD リアルタイム戦況インサイトバッジ */}
        {hudPrefs.showFullTacticalInsight && tacticalInsight && (
          <div className="mt-2 flex w-fit items-center gap-2 rounded-full border border-amber-500/30 bg-slate-950/85 px-4 py-1 shadow-[0_4px_20px_rgba(245,158,11,0.2)] ring-1 ring-amber-500/20 backdrop-blur-md animate-fade-in pointer-events-auto">
            <span className="flex items-center gap-1 text-[9px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
              <Sparkles className="h-2.5 w-2.5 text-amber-400" />
              戦況ヒント
            </span>
            <span className="text-[11px] font-black text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
              {tacticalInsight.title}
            </span>
            <span className="text-[10px] text-slate-300 max-w-sm truncate hidden sm:inline">
              — {tacticalInsight.hint}
            </span>
          </div>
        )}

        {/* 🎯 試合中ミッション & リアルタイムペース（v3.0: 等幅数字・目標ランク比較・悪癖Top3・Zar.gg買い物・Blitz視界） */}
        {hudPrefs.showFullCoachMetrics && data.activePlayer && typeof data.gameTimeSec === 'number' && data.gameTimeSec > 0 && (() => {
          const mins = Math.max(1, data.gameTimeSec / 60);
          const curCs = data.activePlayer.cs / mins;
          const curVis = data.activePlayer.wardScore / mins;
          const bench = coachBridge?.benchmark;
          const csDiff = bench?.csPerMin != null ? Number((curCs - bench.csPerMin).toFixed(1)) : null;
          const visDiff = bench?.visionPerMin != null ? Number((curVis - bench.visionPerMin).toFixed(2)) : null;
          const myPlayerRow = (data.allPlayers || []).find(
            (p) => p.championName === data.activePlayer?.championName,
          );
          const shopAndVision = evaluateOverlayShopAndVision({
            gameTimeSec: data.gameTimeSec,
            level: data.activePlayer.level || 1,
            currentGold: data.activePlayer.currentGold || 0,
            isDead: Boolean(myPlayerRow?.isDead),
            isJungle: String(myPlayerRow?.position || '').toUpperCase() === 'JUNGLE',
            items: myPlayerRow?.items || [],
            lastVisionChangeSec: lastVisionChangeSecRef.current,
          });
          return (
            <div className="mt-1.5 flex flex-col items-center gap-1">
              <div className="flex w-fit flex-wrap items-center gap-2 rounded-full border border-cyan-500/30 bg-slate-950/85 px-3.5 py-1 text-[10px] text-slate-200 backdrop-blur-md pointer-events-auto tabular-nums">
                {bench && (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/35">
                    {bench.tier}比
                  </span>
                )}
                <span className={`font-mono font-bold ${csDiff == null ? 'text-cyan-300' : csDiff >= 0 ? 'text-emerald-300' : csDiff >= -0.6 ? 'text-amber-300' : 'text-rose-300'}`}>
                  CS/分 {curCs.toFixed(1)}{csDiff != null ? ` (${csDiff >= 0 ? '+' : ''}${csDiff.toFixed(1)})` : ''}
                </span>
                <span className="text-slate-600">|</span>
                <span className="font-mono font-bold text-rose-300">
                  デス {data.activePlayer.deaths}{bench?.deaths != null ? `/${bench.deaths.toFixed(1)}` : ''}
                </span>
                <span className="text-slate-600">|</span>
                <span className={`font-mono font-bold ${visDiff == null ? 'text-teal-300' : visDiff >= 0 ? 'text-emerald-300' : visDiff >= -0.15 ? 'text-amber-300' : 'text-rose-300'}`}>
                  視界/分 {curVis.toFixed(2)}{visDiff != null ? ` (${visDiff >= 0 ? '+' : ''}${visDiff.toFixed(2)})` : ''}
                </span>
                {nextRule && (
                  <>
                    <span className="text-slate-600">|</span>
                    <span className="flex items-center gap-1 font-bold text-amber-300 truncate max-w-xs" title={nextRule.actionRule}>
                      <Target className="h-3 w-3 shrink-0" />
                      {nextRule.title}
                    </span>
                  </>
                )}
              </div>

              {/* 自分の悪癖Top3 ＆ あなたの対面メモ（Lucide SVG統一） */}
              {((coachBridge?.topWeaknesses && coachBridge.topWeaknesses.length > 0) || (coachBridge?.matchupNotes && coachBridge.matchupNotes.length > 0)) && (
                <div className="flex w-fit max-w-2xl flex-wrap items-center gap-2 rounded-full border border-rose-500/30 bg-slate-950/85 px-3.5 py-1 text-[10px] text-slate-200 backdrop-blur-md pointer-events-auto">
                  {coachBridge?.topWeaknesses && coachBridge.topWeaknesses.length > 0 && (
                    <span className="flex items-center gap-1 font-bold text-rose-300">
                      <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                      悪癖Top3: {coachBridge.topWeaknesses.slice(0, 3).map((w) => `${w.label}(${w.count})`).join(' / ')}
                    </span>
                  )}
                  {coachBridge?.matchupNotes && coachBridge.matchupNotes.length > 0 && (
                    <>
                      <span className="text-slate-600">|</span>
                      <span className="font-bold text-amber-200 truncate max-w-xs" title={coachBridge.matchupNotes[0]}>
                        メモ: {coachBridge.matchupNotes[0]}
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* Zar.gg式 リコール/デス中買い物ガイド ＆ Blitz式 視界/トリンケット警告 */}
              {(shopAndVision.showShopGuide || shopAndVision.visionStaleAlert) && (
                <div className="flex w-fit flex-wrap items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-950/85 px-3.5 py-1 text-[10px] font-bold text-emerald-100 backdrop-blur-md pointer-events-auto shadow-lg">
                  {shopAndVision.showShopGuide && (
                    <span className="flex items-center gap-1 text-emerald-300">
                      <ShoppingBag className="h-3 w-3 shrink-0" />
                      {shopAndVision.controlWardMissing
                        ? 'ピンクワード(75G)買い忘れ注意'
                        : shopAndVision.trinketSwapHint || `所持 ${data.activePlayer.currentGold}G（買い物検討）`}
                    </span>
                  )}
                  {shopAndVision.showShopGuide && shopAndVision.trinketSwapHint && shopAndVision.controlWardMissing && (
                    <>
                      <span className="text-emerald-700">|</span>
                      <span className="text-cyan-200">{shopAndVision.trinketSwapHint}</span>
                    </>
                  )}
                  {shopAndVision.visionStaleAlert && (
                    <>
                      {shopAndVision.showShopGuide && <span className="text-emerald-700">|</span>}
                      <span className="flex items-center gap-1 text-amber-300">
                        <Eye className="h-3 w-3 shrink-0" />
                        {shopAndVision.visionStaleAlert}
                      </span>
                    </>
                  )}
                </div>
              )}

              {/* 案C: 試合開始90秒限定スカウタータグ */}
              {data.gameTimeSec <= 90 && coachBridge?.scouterTags && coachBridge.scouterTags.length > 0 && (
                <div className="flex w-fit flex-wrap items-center gap-1.5 rounded-full border border-purple-500/40 bg-purple-950/80 px-3 py-1 text-[10px] font-bold text-purple-100 backdrop-blur-md pointer-events-auto">
                  <span className="text-purple-300">開幕スカウター:</span>
                  {coachBridge.scouterTags.map((t, idx) => (
                    <span
                      key={idx}
                      className={`px-2 py-0.5 rounded-full border ${
                        t.tone === 'positive'
                          ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-200'
                          : t.tone === 'warning'
                          ? 'bg-rose-950/80 border-rose-500/40 text-rose-200'
                          : 'bg-slate-900/80 border-slate-600 text-slate-200'
                      }`}
                    >
                      {t.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* 画面左上: 全レーン主導権 ＆ パワースパイク HUD */}
      {hudPrefs.showFullLanePrio && prioReport && (
        <div className={`absolute top-4 ${prioPanelSideClass} space-y-2 pointer-events-auto w-64`}>
          <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/75 p-3 shadow-[0_8px_32px_rgba(0,0,0,0.6)] ring-1 ring-cyan-500/15 backdrop-blur-md space-y-2">
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1.5 text-xs font-black text-slate-200">
              <span className="flex items-center gap-1.5 text-cyan-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                <Compass className="h-3.5 w-3.5 text-cyan-400" /> レーン主導権
              </span>
              <span className="text-[10px] text-slate-400 font-bold">レーン状況</span>
            </div>

            <div className="space-y-1.5">
              {prioReport.lanes.map((l) => {
                const isAlly = l.prio === 'ally_prio';
                const isEnemy = l.prio === 'enemy_prio';
                const prioColor = isAlly
                  ? 'text-emerald-300 bg-emerald-950/70 border-emerald-500/40'
                  : isEnemy
                  ? 'text-rose-300 bg-rose-950/70 border-rose-500/40'
                  : 'text-slate-300 bg-slate-900/70 border-slate-700/50';
                const prioText = isAlly ? '味方主導権' : isEnemy ? '敵プッシュ' : '互角';

                return (
                  <div key={l.lane} className="flex items-center justify-between p-1.5 rounded-xl border border-slate-800/80 bg-slate-900/50 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-black text-[10px] text-slate-400 w-7">{l.laneLabel}</span>
                      <span className="font-bold text-white truncate max-w-[70px]" title={l.allyChamp}>{l.allyChamp}</span>
                      {l.spike && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/25 text-amber-300 border border-amber-500/40 font-mono font-bold flex items-center gap-0.5 animate-pulse">
                          <Zap className="h-2.5 w-2.5 text-amber-400" /> {l.spike}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono text-slate-300">
                        {l.csDiff >= 0 ? `+${l.csDiff}` : l.csDiff}
                      </span>
                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${prioColor}`}>
                        {prioText}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl bg-cyan-950/30 border border-cyan-500/25 p-2 text-[10px] text-cyan-200">
              <span className="font-bold text-cyan-300">🧭 方針:</span> {prioReport.overallAdvice}
            </div>

            {/* スコアボードのレーン別ゴールド差（アイテム総額ベース） */}
            {scoreboardGoldDiff.hasData && scoreboardGoldDiff.laneGoldDiffs.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2 space-y-1 tabular-nums">
                <div className="flex items-center justify-between text-[10px] font-black border-b border-slate-800 pb-1">
                  <span className="text-amber-300">💰 スコアボードG差</span>
                  <span className={`font-mono ${scoreboardGoldDiff.teamGoldDiff >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    計 {scoreboardGoldDiff.teamGoldDiff >= 0 ? '+' : ''}
                    {scoreboardGoldDiff.teamGoldDiff.toLocaleString()}G
                  </span>
                </div>
                <div className="space-y-0.5">
                  {scoreboardGoldDiff.laneGoldDiffs.map((lg) => (
                    <div key={lg.lane} className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-slate-400 font-bold w-8">{lg.laneLabel}</span>
                      <span className="text-slate-300 truncate flex-1 text-[9px]">{lg.allyChamp}</span>
                      <span className={`font-black ${lg.goldDiff > 0 ? 'text-emerald-300' : lg.goldDiff < 0 ? 'text-rose-300' : 'text-slate-400'}`}>
                        {lg.goldDiff >= 0 ? '+' : ''}{lg.goldDiff.toLocaleString()}G
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 対面の癖 (Habit Radar) ＆ 戦術タイマー（位置ボタンで四隅へ移動） */}
      {(hudPrefs.showFullHabitRadar || hudPrefs.showFullObjTimers || hudPrefs.showFullEnemyJgTracker) && (
      <div className={`absolute ${habitPanelCornerClass} space-y-2 pointer-events-auto`}>
        {hudPrefs.showFullHabitRadar && (compact ? (
          /* 🚀 コンパクト・ミニモード（極小ピル型常駐表示） */
          <div
            onClick={() => setCompact(false)}
            className="cursor-pointer group rounded-full border border-cyan-500/30 bg-slate-950/80 px-3 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.6)] ring-1 ring-cyan-500/20 backdrop-blur-md flex items-center gap-2 hover:border-cyan-400 transition"
            title="クリックまたは [M] キーで詳細展開"
          >
            <span className="flex items-center gap-1 text-[11px] font-black text-cyan-300">
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
              {enemy ? `vs ${enemy.championName}` : '対面癖'}
            </span>

            {/* 最優先の直近カウントダウン */}
            {data.gameTimeSec !== undefined && data.gameTimeSec < 600 ? (
              habit.status === 'ready' && habit.radar.earlyWard.averageTimeSec > data.gameTimeSec ? (
                <span className="font-mono text-[10px] font-black text-teal-300 bg-teal-950/80 px-2 py-0.5 rounded-full border border-teal-500/40">
                  👁️ {formatTime(habit.radar.earlyWard.averageTimeSec - data.gameTimeSec)}
                </span>
              ) : habit.status === 'ready' && habit.radar.firstRecall.averageTimeSec > data.gameTimeSec ? (
                <span className="font-mono text-[10px] font-black text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded-full border border-amber-500/40">
                  🛒 {formatTime(habit.radar.firstRecall.averageTimeSec - data.gameTimeSec)}
                </span>
              ) : data.gameTimeSec < 165 ? (
                <span className="font-mono text-[10px] font-black text-teal-300 bg-teal-950/80 px-2 py-0.5 rounded-full border border-teal-500/40">
                  🛡️ {formatTime(165 - data.gameTimeSec)}
                </span>
              ) : data.gameTimeSec < 300 ? (
                <span className="font-mono text-[10px] font-black text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded-full border border-amber-500/40">
                  🛒 {formatTime(300 - data.gameTimeSec)}
                </span>
              ) : (
                <span className="text-[10px] font-bold text-indigo-300">⚔️ Lv6</span>
              )
            ) : (
              <span className="font-mono text-[10px] font-bold text-teal-300">👁️ {me?.wardScore || 0}pt</span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCompact(false);
              }}
              className="text-slate-400 group-hover:text-white p-0.5 cursor-pointer"
              title="詳細を展開 [M]"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        ) : (
          /* 通常モード（詳細パネル: Hextech Slate & Glass HUD） */
          <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/75 p-3 shadow-[0_8px_32px_rgba(0,0,0,0.6)] ring-1 ring-cyan-500/15 backdrop-blur-md w-64 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-200 border-b border-cyan-500/20 pb-1.5">
              <span className="flex items-center gap-1.5 text-cyan-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                <Eye className="h-3.5 w-3.5 text-cyan-400" /> 対面の傾向
              </span>
              <div className="flex items-center gap-1.5">
                {enemy && (
                  <span className="text-[10px] font-mono text-slate-300 font-bold">
                    vs {enemy.championName}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setCompact(true)}
                  className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-white/10 transition cursor-pointer"
                  title="ミニモードに最小化 [M]（保存されず、画面を開き直すと通常表示に戻ります）"
                >
                  <Minimize2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* リアルタイムカウントダウン ＆ プログレスバー */}
            {data.gameTimeSec !== undefined && data.gameTimeSec < 600 ? (
              habit.status === 'ready' ? (
                <div className="space-y-2">
                  {/* 1. 初手ワード */}
                  {habit.radar.earlyWard.placementRate > 0 && habit.radar.earlyWard.averageTimeSec > 0 && (
                    <div className="rounded-xl bg-slate-900/60 border border-teal-500/30 p-2 space-y-1.5">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-teal-200 font-bold flex items-center gap-1">
                          <span>👁️</span> 初手ワード
                        </span>
                        <span className="font-mono font-black text-teal-300">
                          {data.gameTimeSec < habit.radar.earlyWard.averageTimeSec
                            ? `あと ${formatTime(habit.radar.earlyWard.averageTimeSec - data.gameTimeSec)}`
                            : `通過 (${habit.radar.earlyWard.averageTimeFormatted})`}
                        </span>
                      </div>
                      {/* プログレスバー */}
                      {data.gameTimeSec < habit.radar.earlyWard.averageTimeSec && (
                        <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-teal-500 to-cyan-400 transition-all duration-1000"
                            style={{
                              width: `${Math.min(100, Math.max(0, (data.gameTimeSec / habit.radar.earlyWard.averageTimeSec) * 100))}%`,
                            }}
                          />
                        </div>
                      )}
                      <div className="text-[10px] text-slate-300 flex justify-between">
                        <span>場所: {habit.radar.earlyWard.dominantArea}</span>
                        <span className="font-mono text-teal-400 font-bold">{Math.round(habit.radar.earlyWard.placementRate * 100)}%</span>
                      </div>
                    </div>
                  )}

                  {/* 2. 1stリコール */}
                  {habit.radar.firstRecall.averageTimeSec > 0 && (
                    <div className="rounded-xl bg-slate-900/60 border border-amber-500/30 p-2 space-y-1.5">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-amber-200 font-bold flex items-center gap-1">
                          <span>🛒</span> 1stリコール
                        </span>
                        <span className="font-mono font-black text-amber-300">
                          {data.gameTimeSec < habit.radar.firstRecall.averageTimeSec
                            ? `あと ${formatTime(habit.radar.firstRecall.averageTimeSec - data.gameTimeSec)}`
                            : '帰還目安通過'}
                        </span>
                      </div>
                      {/* プログレスバー */}
                      {data.gameTimeSec < habit.radar.firstRecall.averageTimeSec && (
                        <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-1000"
                            style={{
                              width: `${Math.min(100, Math.max(0, (data.gameTimeSec / habit.radar.firstRecall.averageTimeSec) * 100))}%`,
                            }}
                          />
                        </div>
                      )}
                      <div className="text-[10px] text-slate-300 flex justify-between">
                        <span>平均帰還 Lv</span>
                        <span className="font-mono text-amber-400 font-bold">Lv{habit.radar.firstRecall.averageLevel}</span>
                      </div>
                    </div>
                  )}

                  <div className="text-[9px] text-slate-400 text-right font-mono">
                    直近{habit.radar.sampleGames}試合実測 ({habit.radar.analyzedChampion})
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {habit.status === 'loading' ? (
                    <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                      <span className="animate-spin h-3 w-3 border border-cyan-400 border-t-transparent rounded-full" />
                      対面データを集計中…
                    </div>
                  ) : (
                    <>
                      {/* 定石フォールバックタイマー */}
                      {data.gameTimeSec < 165 ? (
                        <div className="rounded-xl bg-slate-900/60 border border-teal-500/30 p-2 space-y-1.5">
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-teal-200 font-bold flex items-center gap-1">
                              <span>🛡️</span> 定石川ワード
                            </span>
                            <span className="font-mono font-black text-teal-300">
                              あと {formatTime(165 - data.gameTimeSec)}
                            </span>
                          </div>
                          <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-teal-500 to-cyan-400 transition-all duration-1000"
                              style={{ width: `${Math.min(100, Math.max(0, (data.gameTimeSec / 165) * 100))}%` }}
                            />
                          </div>
                          <div className="text-[9px] text-slate-300">相手JG Lv3警戒（川・トライ視界）</div>
                        </div>
                      ) : data.gameTimeSec < 240 ? (
                        <div className="rounded-xl bg-slate-900/60 border border-rose-500/30 p-2 space-y-1.5">
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-rose-200 font-bold flex items-center gap-1">
                              <span>⚠️</span> JGガンク警戒帯
                            </span>
                            <span className="font-mono font-black text-rose-300">
                              〜 {formatTime(240 - data.gameTimeSec)}
                            </span>
                          </div>
                          <div className="text-[9px] text-slate-300">深追い厳禁・敵JG位置を注視</div>
                        </div>
                      ) : data.gameTimeSec < 300 ? (
                        <div className="rounded-xl bg-slate-900/60 border border-amber-500/30 p-2 space-y-1.5">
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="text-amber-200 font-bold flex items-center gap-1">
                              <span>🛒</span> 1stリコール目安
                            </span>
                            <span className="font-mono font-black text-amber-300">
                              あと {formatTime(300 - data.gameTimeSec)}
                            </span>
                          </div>
                          <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-1000"
                              style={{ width: `${Math.min(100, Math.max(0, ((data.gameTimeSec - 240) / 60) * 100))}%` }}
                            />
                          </div>
                          <div className="text-[9px] text-slate-300">キャノン押し切り後 1100G/1300G帰還</div>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-slate-900/60 border border-indigo-500/30 p-2 space-y-1">
                          <div className="text-[11px] font-bold text-indigo-200 flex items-center gap-1">
                            <span>⚔️</span> Lv6・ウルトスパイク帯
                          </div>
                          <div className="text-[9px] text-slate-300">装備更新とウルト習得に注意</div>
                        </div>
                      )}
                      <div className="text-[9px] text-slate-400 text-right font-mono">
                        定石タイマー
                      </div>
                    </>
                  )}
                </div>
              )
            ) : (
              <div className="text-[11px] text-slate-300 space-y-1">
                <div className="flex justify-between">
                  <span>視界スコア:</span>
                  <span className="font-mono text-teal-300 font-bold">{me?.wardScore || 0} pt</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  10分経過: オブジェクト・集団戦マクロ
                </div>
              </div>
            )}
          </div>
        ))}

        {/* オブジェクト・サモナー・視界・ミッションHUD（データなし時は推測せず「データなし」表示） */}
        {hudPrefs.showFullObjTimers && !compact && data.inGame && (() => {
          const allEvents = data.events ?? data.recentEvents;
          const dragonCd = computeObjectiveCountdown({
            type: 'dragon',
            gameTimeSec: data.gameTimeSec,
            events: allEvents,
          });
          const baronCd = computeObjectiveCountdown({
            type: 'baron',
            gameTimeSec: data.gameTimeSec,
            events: allEvents,
          });
          const manualFlashSec =
            flashEndGameTimeSec !== null && typeof data.gameTimeSec === 'number'
              ? Math.max(0, flashEndGameTimeSec - data.gameTimeSec)
              : null;
          const flashStatus = formatFlashRemaining(manualFlashSec ?? data.flashRemainingSec);

          const manualWardSec =
            wardEndGameTimeSec !== null && typeof data.gameTimeSec === 'number'
              ? Math.max(0, wardEndGameTimeSec - data.gameTimeSec)
              : null;
          const wardMinStatus = formatMinWardRemaining(
            manualWardSec !== null ? [manualWardSec] : data.wardRemainingSeconds,
          );

          const ledgerProgress = (() => {
            if (data.missionProgress) return data.missionProgress;
            const stats = missionLedger?.stats;
            if (stats && stats.total > 0) {
              return { label: 'ミッション達成率', current: stats.achieved, target: stats.total };
            }
            return null;
          })();
          const missionStatus = computeMissionProgress(ledgerProgress);

          return (
            <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/75 p-3 shadow-[0_8px_32px_rgba(0,0,0,0.6)] ring-1 ring-cyan-500/15 backdrop-blur-md w-64 space-y-2">
              <div className="grid grid-cols-2 gap-1.5 text-[10px] tabular-nums">
                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2 py-1 flex items-center justify-between">
                  <span className="text-slate-400 font-bold">{dragonCd.isElder ? 'エルダー' : 'ドラゴン'}</span>
                  <span className={`font-mono font-black ${dragonCd.status === 'ready' ? 'text-amber-300' : 'text-slate-500'}`}>
                    {dragonCd.label}
                  </span>
                </div>
                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2 py-1 flex items-center justify-between">
                  <span className="text-slate-400 font-bold">バロン</span>
                  <span className={`font-mono font-black ${baronCd.status === 'ready' ? 'text-purple-300' : 'text-slate-500'}`}>
                    {baronCd.label}
                  </span>
                </div>
                {/* バロンバフ・エルダーバフ残り時間カウントダウン（発動中のみ表示） */}
                {baronBuffCommon && (
                  <div className="col-span-2 rounded-lg bg-purple-950/60 border border-purple-500/50 px-2 py-1 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-purple-200 font-bold">
                        🟣 {baronBuffCommon.owner === 'ally' ? '味方' : baronBuffCommon.owner === 'enemy' ? '敵' : ''}バロンバフ残り
                      </span>
                      <span className="font-mono font-black text-purple-200">{baronBuffCommon.label}</span>
                    </div>
                    <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-purple-400 transition-all duration-500" style={{ width: `${baronBuffCommon.percent}%` }} />
                    </div>
                  </div>
                )}
                {elderBuffCommon && (
                  <div className="col-span-2 rounded-lg bg-amber-950/60 border border-amber-500/50 px-2 py-1 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-amber-200 font-bold">
                        🔥 {elderBuffCommon.owner === 'ally' ? '味方' : elderBuffCommon.owner === 'enemy' ? '敵' : ''}エルダーバフ残り
                      </span>
                      <span className="font-mono font-black text-amber-200">{elderBuffCommon.label}</span>
                    </div>
                    <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-amber-400 transition-all duration-500" style={{ width: `${elderBuffCommon.percent}%` }} />
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (flashEndGameTimeSec !== null) {
                      setFlashEndGameTimeSec(null);
                    } else if (typeof data.gameTimeSec === 'number') {
                      setFlashEndGameTimeSec(data.gameTimeSec + 300);
                    }
                  }}
                  title="クリックで300秒手動タイマー開始/リセット（Live Client API非対応のため手動計測）"
                  className="rounded-lg bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 px-2 py-1 flex items-center justify-between cursor-pointer transition text-left"
                >
                  <span className="text-slate-400 font-bold">自分F</span>
                  <span className={`font-mono font-black ${flashStatus.status === 'ready' ? 'text-yellow-300' : 'text-slate-500'}`}>
                    {flashStatus.status === 'ready' ? flashStatus.label : '手動計測'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (wardEndGameTimeSec !== null) {
                      setWardEndGameTimeSec(null);
                    } else if (typeof data.gameTimeSec === 'number') {
                      setWardEndGameTimeSec(data.gameTimeSec + 90);
                    }
                  }}
                  title="クリックで90秒手動タイマー開始/リセット（Live Client API非対応のため手動計測）"
                  className="rounded-lg bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 px-2 py-1 flex items-center justify-between cursor-pointer transition text-left"
                >
                  <span className="text-slate-400 font-bold">ワード最短</span>
                  <span className={`font-mono font-black ${wardMinStatus.status === 'ready' ? 'text-teal-300' : 'text-slate-500'}`}>
                    {wardMinStatus.status === 'ready' ? wardMinStatus.label : '手動計測'}
                  </span>
                </button>
              </div>

              <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2 py-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-300 font-bold truncate">
                    {ledgerProgress?.label || 'ミッション達成率'}
                  </span>
                  <span className={`font-mono font-black ${missionStatus.status === 'ready' ? 'text-cyan-300' : 'text-slate-500'}`}>
                    {missionStatus.label}
                  </span>
                </div>
                {missionStatus.status === 'ready' && missionStatus.percent !== null && (
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all duration-500"
                      style={{ width: `${missionStatus.percent}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* SPEC 38: 敵JGトラッキング支援（手動CDタイマー＋目撃ログ、試合中のみメモリ保持） */}
        {hudPrefs.showFullEnemyJgTracker && !compact && (() => {
          const enemyJg = findEnemyJungler(
            data.allPlayers,
            me?.championName,
            enemy?.championName || null,
          );
          return (
            <EnemyJgTrackerCard
              inGame={data.inGame}
              gameTimeSec={data.gameTimeSec ?? 0}
              enemyJgChamp={enemyJg?.championName || null}
              enemyJgLevel={enemyJg?.level ?? 6}
            />
          );
        })()}
      </div>
      )}
      </div>
      {showSettingsPopover && (
        <HudCustomizePanel
          variant="popover"
          prefs={hudPrefs}
          onChange={handleUpdateHudPrefs}
          onClose={() => setShowSettingsPopover(false)}
        />
      )}
    </div>
  );
}
