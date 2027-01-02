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
  countDragonsByTeam,
  evaluateHudActionAdvice,
} from "@/lib/hudActionAdvisor";
import {
  HudSoundCooldownTracker,
  triggerHudNotificationSound,
  type HudSoundMode,
} from "@/lib/hudSoundNotifier";
import { isJungleRole } from "@/lib/roleNormalizer";
import { computeOpeningGankLanes } from "@/lib/hudOpeningBrief";
import {
  HudSessionRecorder,
  saveHudSessionLogToStorage,
} from "@/lib/hudSessionLog";

function HudSoundEffectBridge({
  enabled,
  mode,
  eventKey,
  tone,
  voiceText,
  tracker,
}: {
  enabled: boolean;
  mode: HudSoundMode;
  eventKey: string | null;
  tone: 'cyan' | 'amber' | 'rose';
  voiceText: string | null;
  tracker: HudSoundCooldownTracker;
}) {
  useEffect(() => {
    if (!enabled || mode === 'off' || !eventKey) return;
    triggerHudNotificationSound({
      mode,
      eventKey,
      tone,
      voiceText,
      tracker,
    });
  }, [enabled, mode, eventKey, tone, voiceText, tracker]);
  return null;
}
import {
  computeObjectiveCountdown,
  computeObjectiveBuffRemaining,
  computeKillParticipation,
  computeEffectiveGoldPerMin,
  computeScoreboardGoldDiff,
  type LiveEventLike,
} from "@/lib/hudOverlayMetrics";
import type { DraftAdviceResult } from "@/lib/draftAdvisor";
import RightCompactDockHud from "./_overlay/RightCompactDockHud";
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
    currentHealth?: number | null;
    maxHealth?: number | null;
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
    spell1?: string;
    spell2?: string;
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
  const soundTrackerRef = useRef<HudSoundCooldownTracker>(new HudSoundCooldownTracker());
  const sessionRecorderRef = useRef<HudSessionRecorder>(new HudSessionRecorder());
  const wasInGameRef = useRef<boolean>(false);
  const lastVisionScoreRef = useRef<number>(0);
  const lastVisionChangeSecRef = useRef<number>(0);
  const coachBridgeFetchedForRef = useRef<string | null>(null);
  const [pinnedMissionCard, setPinnedMissionCard] = useState<{ actionTrigger: string } | null>(null);
  const missionFetchedForRef = useRef<string | null>(null);

  // /overlay は常に透過ダーク表示へ分離固定し、アンマウント時にユーザー設定テーマを復元する
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-overlay-page', 'true');
    root.classList.add('dark');
    return () => {
      root.removeAttribute('data-overlay-page');
      try {
        const saved = localStorage.getItem('pilot_theme');
        if (saved === 'dark') {
          root.classList.add('dark');
        } else {
          root.classList.remove('dark');
        }
      } catch {
        root.classList.remove('dark');
      }
    };
  }, []);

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

  // 試合終了検知（inGame: true -> false）時に HUD 1秒粒度ログをローカル＆サーバーへ自動送信
  useEffect(() => {
    if (data.inGame) {
      wasInGameRef.current = true;
      return;
    }
    if (!wasInGameRef.current) return;
    wasInGameRef.current = false;
    soundTrackerRef.current.reset();

    const finalized = sessionRecorderRef.current.finalize();
    sessionRecorderRef.current.reset();
    if (!finalized) return;

    saveHudSessionLogToStorage(finalized);
    fetch('/api/overlay/session-logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ log: finalized }),
    }).catch(() => {});
  }, [data.inGame]);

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

  // ネイティブ透過シェル(pywebview)へ画面上のクリック可能矩形(.pointer-events-auto)を自動同期し、
  // カーソルがパネル上にある時だけ自動でクリック可にする（ゲーム画面側は常に100%貫通）
  useEffect(() => {
    if (!isNativeMode || typeof window === 'undefined') return;
    let lastSig = '';
    const syncRects = () => {
      const api = (window as any).pywebview?.api;
      if (!api || typeof api.set_interactive_rects !== 'function') return;
      const nodes = document.querySelectorAll('.pointer-events-auto');
      const rects: Array<{ l: number; t: number; r: number; b: number }> = [];
      nodes.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 2 && rect.height > 2) {
          rects.push({
            l: Math.round(rect.left),
            t: Math.round(rect.top),
            r: Math.round(rect.right),
            b: Math.round(rect.bottom),
          });
        }
      });
      const payload = { rects, vw: window.innerWidth, vh: window.innerHeight };
      const sig = JSON.stringify(payload);
      if (sig === lastSig) return;
      lastSig = sig;
      try {
        api.set_interactive_rects(payload);
      } catch {}
    };

    syncRects();
    const timer = setInterval(syncRects, 350);
    window.addEventListener('resize', syncRects);
    window.addEventListener('pywebviewready', syncRects);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', syncRects);
      window.removeEventListener('pywebviewready', syncRects);
    };
  }, [isNativeMode, focusMode, showSettingsPopover, hudPosition, hudScale, data.inGame, champSelect]);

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
            <span className="flex items-center gap-1.5 opacity-60"><span className="w-2 h-2 rounded-full bg-emerald-400" />試合中</span>
            <span className={`flex items-center gap-1.5 ${connError ? 'opacity-60' : 'font-black text-cyan-200 underline underline-offset-4'}`}><span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />試合待機{!connError && '（現在）'}</span>
            <span className={`flex items-center gap-1.5 ${connError ? 'font-black text-rose-200 underline underline-offset-4' : 'opacity-60'}`}><span className="w-2.5 h-2.5 rounded-full bg-rose-500" />未接続{connError && '（現在）'}</span>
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
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-100 border border-slate-700 hover:border-cyan-400 font-bold cursor-pointer shrink-0 whitespace-nowrap"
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
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-100 border border-slate-700 hover:border-cyan-400 font-bold cursor-pointer shrink-0 whitespace-nowrap"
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

  // 2027 Phase A: リコールタイミング通知 ＆ オブジェクトギブ推奨ブレーキ
  const dragonCountsCommon = countDragonsByTeam({
    events: allEventsCommon,
    allPlayers: data.allPlayers,
    myTeam: myTeamCommon,
  });
  const enemyJgRowCommon = (data.allPlayers || []).find(
    (p) => myTeamCommon && p.team !== myTeamCommon && isJungleRole(p.position),
  );
  const actionAdviceCommon =
    me && typeof data.gameTimeSec === 'number'
      ? evaluateHudActionAdvice({
          gameTimeSec: data.gameTimeSec,
          isDead: Boolean(myPlayerRowCommon?.isDead),
          currentGold: me.currentGold,
          myLevel: me.level,
          enemyJgLevel: typeof enemyJgRowCommon?.level === 'number' ? enemyJgRowCommon.level : null,
          items: myPlayerRowCommon?.items || [],
          dragonRemainingSec: dragonCdCommon.status === 'ready' ? dragonCdCommon.remainingSec : null,
          dragonIsElder: dragonCdCommon.isElder,
          baronRemainingSec: baronCdCommon.status === 'ready' ? baronCdCommon.remainingSec : null,
          allyDragonCount: dragonCountsCommon.allyDragons,
          enemyDragonCount: dragonCountsCommon.enemyDragons,
          teamGoldDiff: scoreboardGoldDiff.hasData ? scoreboardGoldDiff.teamGoldDiff : null,
          prioReport,
        })
      : null;

  const soundBannerToTrigger =
    hudPrefs.showActionAdvisor &&
    actionAdviceCommon?.primaryBanner &&
    actionAdviceCommon.primaryBanner.id !== 'normal_recall'
      ? actionAdviceCommon.primaryBanner
      : null;

  const openingGankLanesCommon = computeOpeningGankLanes({
    allPlayers: data.allPlayers,
    myTeam: myTeamCommon,
  });

  // 1秒粒度イベント記録（デス直前HP%/未消費G・リコール/ギブ通知の遵守・無視）
  if (me && typeof data.gameTimeSec === 'number') {
    sessionRecorderRef.current.recordTick({
      gameTimeSec: data.gameTimeSec,
      championName: me.championName,
      enemyChampion: enemy?.championName ?? null,
      role: String(myPlayerRowCommon?.position || 'JUNGLE'),
      isDead: Boolean(myPlayerRowCommon?.isDead),
      currentGold: me.currentGold,
      currentHealth: typeof me.currentHealth === 'number' ? me.currentHealth : null,
      maxHealth: typeof me.maxHealth === 'number' ? me.maxHealth : null,
      activeBanner: actionAdviceCommon?.primaryBanner
        ? {
            id: actionAdviceCommon.primaryBanner.id,
            eventKey: actionAdviceCommon.primaryBanner.eventKey,
            text: actionAdviceCommon.primaryBanner.text,
          }
        : null,
    });
  }

  // Sovereign HUD v3.0:
  // - 上端極細1行バー (focusMode) ⇔ 右端コンパクト1列ドック (!focusMode) を F10 またはボタンで切替
  const missionLineCommon = buildOverlayMissionLine({
    pinnedCard: pinnedMissionCard,
    missionActionRule: missionLedger?.mission?.action_rule ?? null,
    nextRule,
  });

  if (focusMode && me && typeof data.gameTimeSec === 'number') {
    return (
      <>
        <HudSoundEffectBridge
          enabled={Boolean(soundBannerToTrigger)}
          mode={hudPrefs.soundMode}
          eventKey={soundBannerToTrigger?.eventKey ?? null}
          tone={soundBannerToTrigger?.tone ?? 'cyan'}
          voiceText={soundBannerToTrigger?.voiceText ?? null}
          tracker={soundTrackerRef.current}
        />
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
          missionLine={missionLineCommon}
          benchmark={coachBridge?.benchmark}
          topWeaknesses={coachBridge?.topWeaknesses}
          recentMistakeFocus={coachBridge?.recentMistakeFocus}
          matchupNotes={coachBridge?.matchupNotes}
          scouterTags={coachBridge?.scouterTags}
          dragonCd={dragonCdCommon}
          baronCd={baronCdCommon}
          prioReport={prioReport}
          actionAdvice={actionAdviceCommon}
          openingGankLanes={openingGankLanesCommon}
          hudRecurringAlert={(coachBridge as { hudRecurringAlert?: string | null } | null)?.hudRecurringAlert ?? null}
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

  const enemySpellRows = (data.allPlayers || [])
    .filter((p) => (myTeamCommon ? p.team !== myTeamCommon : false))
    .map((p) => ({
      championName: p.championName,
      position: p.position,
      level: p.level,
      spell1: p.spell1,
      spell2: p.spell2,
    }));

  return (
    <>
      <HudSoundEffectBridge
        enabled={Boolean(soundBannerToTrigger)}
        mode={hudPrefs.soundMode}
        eventKey={soundBannerToTrigger?.eventKey ?? null}
        tone={soundBannerToTrigger?.tone ?? 'cyan'}
        voiceText={soundBannerToTrigger?.voiceText ?? null}
        tracker={soundTrackerRef.current}
      />
      {me && (
        <RightCompactDockHud
          gameTimeSec={data.gameTimeSec ?? 0}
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
          isDead={Boolean(myPlayerRowCommon?.isDead)}
          isJungle={String(myPlayerRowCommon?.position || '').toUpperCase() === 'JUNGLE'}
          items={myPlayerRowCommon?.items || []}
          lastVisionChangeSec={lastVisionChangeSecRef.current}
          hudPosition={hudPosition}
          hudScale={hudScale}
          isStaleInGame={isStaleInGame}
          staleSec={Math.max(0, Math.floor((nowMs - lastUpdated) / 1000))}
          dragonCd={dragonCdCommon}
          baronCd={baronCdCommon}
          baronBuff={baronBuffCommon}
          elderBuff={elderBuffCommon}
          prioReport={prioReport}
          actionAdvice={actionAdviceCommon}
          scoreboardGoldDiff={scoreboardGoldDiff}
          enemies={enemySpellRows}
          enemyChampName={enemy?.championName || null}
          missionLine={missionLineCommon}
          nextRule={nextRule}
          tacticalInsight={tacticalInsight}
          habit={habit}
          benchmark={coachBridge?.benchmark}
          topWeaknesses={coachBridge?.topWeaknesses}
          matchupNotes={coachBridge?.matchupNotes}
          scouterTags={coachBridge?.scouterTags}
          nativeInteractive={nativeInteractive}
          prefs={hudPrefs}
          settingsOpen={showSettingsPopover}
          onChangePosition={changeHudPosition}
          onOpenSettings={() => setShowSettingsPopover((v) => !v)}
          onSwitchFocusMode={() => setFocusMode(true)}
        />
      )}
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
