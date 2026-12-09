'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Compass,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Flame,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  BookOpen,
  ArrowRight,
  Eye,
  Radio,
  Zap,
  Target,
  FileText,
  SlidersHorizontal,
} from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';
import ChampSelect from '@/app/coach/ChampSelect';
import MissionCard from '@/app/coach/MissionCard';
import {
  clearNextMatchRule,
  loadNextMatchRule,
  type NextMatchRule,
} from '@/lib/nextMatchRule';
import {
  resolveChampionDetail,
  getChampionJaName,
  extractKeyMatchupPoints,
  extractPersonalMatchupMemos,
  getEarlyJunglePlan,
  evaluateGankLanes,
  getEnemyJgAlertTiming,
  getMyBuildSummary,
  getRelatedIntelArticles,
  assignParticipantsToLanes,
  shouldRunPregamePolling,
  PREGAME_POLL_INTERVAL_MS,
  type GankLaneReport,
} from './pregameHelpers';
import type { LiveRosterEntry } from '@/app/coach/ScoutTab';

const STORAGE_KEY = 'coach_riot_id';
const LEGACY_KEYS = ['scout_own_riot_id', 'soloq_riot_id'];

export default function PregameBriefClient() {
  // 1. 状態管理
  const [riotId, setRiotId] = useState('');
  const [riotIdDraft, setRiotIdDraft] = useState('');
  const [riotIdLoaded, setRiotIdLoaded] = useState(false);
  const [riotIdError, setRiotIdError] = useState<string | null>(null);
  const riotIdInputRef = useRef<HTMLInputElement | null>(null);

  const [autoDetecting, setAutoDetecting] = useState(false);
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  // SPEC 35: 自動検出ポーリング（30秒間隔・未検出時のみ・タブ非表示時停止）
  const [pollingEnabled, setPollingEnabled] = useState(true);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const autoDetectingRef = useRef(false);

  // チャンピオン選択（手動でも切替可）
  const [myChamp, setMyChamp] = useState('JarvanIV');
  const [enemyChamp, setEnemyChamp] = useState('LeeSin');

  // 各レーンの顔ぶれ（TOP, MID, BOT=ADC+SUP）
  const [laners, setLaners] = useState<{
    TOP: { ally: string; enemy: string };
    MID: { ally: string; enemy: string };
    BOT: { ally: string; allySup: string; enemy: string; enemySup: string };
  }>({
    TOP: { ally: 'Darius', enemy: 'Aatrox' },
    MID: { ally: 'Ahri', enemy: 'Zed' },
    BOT: { ally: 'Jinx', allySup: 'Thresh', enemy: 'Lucian', enemySup: 'Nautilus' },
  });

  // ライブ参加者の詳細データ（勝率・連敗等）
  const [participantsMap, setParticipantsMap] = useState<Record<string, any>>({});
  const [sentinelStrategy, setSentinelStrategy] = useState<string | null>(null);
  const [clearTimes, setClearTimes] = useState<{ my: number | null; enemy: number | null }>({
    my: null,
    enemy: null,
  });

  // 手動モード設定ドロワー
  const [showManualEditor, setShowManualEditor] = useState(false);

  // 初期化：localStorage から Riot ID 取得 & 自動スキャン試行
  useEffect(() => {
    let saved = '';
    try {
      saved =
        localStorage.getItem(STORAGE_KEY) ||
        LEGACY_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) ||
        '';
      if (saved.includes('#')) {
        setRiotId(saved);
        setRiotIdDraft(saved);
        runLiveMatchScan(saved);
      }
    } catch {}
    setRiotIdLoaded(true);
  }, []);

  // Riot ID 保存 & 即時スキャン
  const handleSaveRiotId = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = riotIdDraft.trim();
    if (!trimmed || !trimmed.includes('#')) {
      setRiotIdError('「名前#タグ」の形式で入力してください（例: Player#JP1）');
      riotIdInputRef.current?.focus();
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } catch {}
    setRiotId(trimmed);
    setRiotIdDraft(trimmed);
    setRiotIdError(null);
    runLiveMatchScan(trimmed);
  };

  // 試合後処方箋から引き継いだ次戦ルール（PDCA連携）
  const [nextMatchRule, setNextMatchRule] = useState<NextMatchRule | null>(null);
  useEffect(() => {
    setNextMatchRule(loadNextMatchRule());
  }, []);

  // 敵JGまたは自チャンプ変更時に、matchup_sentinel およびクリア速度を取得
  useEffect(() => {
    if (!myChamp || !enemyChamp) return;
    let cancelled = false;

    // 対面メモとクリア速度の取得
    fetch(
      `/api/lol/matchup-blueprint?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(
        enemyChamp
      )}&lane=JUNGLE`
    )
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d.success) {
          if (d.rejected_intel?.matchup_memo) {
            setSentinelStrategy(d.rejected_intel.matchup_memo);
          } else {
            setSentinelStrategy(null);
          }
          if (d.jungle_clear) {
            setClearTimes({
              my: d.jungle_clear.my ?? null,
              enemy: d.jungle_clear.enemy ?? null,
            });
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [myChamp, enemyChamp]);

  // ライブマッチ検出実行
  const runLiveMatchScan = async (targetRiotId?: string) => {
    const idToScan = (targetRiotId ?? riotId).trim();
    if (!idToScan || !idToScan.includes('#')) {
      setIsLiveActive(false);
      setDetectMessage(null);
      setRiotIdError('Riot IDが未登録です。下の入力欄に「名前#タグ」を入力して保存してください。');
      riotIdInputRef.current?.focus();
      return;
    }

    setAutoDetecting(true);
    autoDetectingRef.current = true;
    setDetectMessage(null);
    setRiotIdError(null);

    try {
      const res = await fetch('/api/admin/live-match', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ riotId: idToScan }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'スキャンに失敗しました');

      if (data.isGameActive && data.allParticipants) {
        setIsLiveActive(true);
        setDetectMessage('🔴 進行中ライブマッチを検出・自動反映しました');

        // 自分と対面JGのセット
        if (data.myChampionName) setMyChamp(data.myChampionName);
        if (data.championName) setEnemyChamp(data.championName);

        // 参加者マップの作成
        const pMap: Record<string, any> = {};
        const roster: LiveRosterEntry[] = [];

        data.allParticipants.forEach((p: any) => {
          if (p.championName) {
            pMap[p.championName] = p;
            roster.push({
              champion: p.championName,
              isEnemy: !!p.isEnemy,
              isJungle: p.role === 'JG',
            });
          }
        });
        setParticipantsMap(pMap);

        // レーン別自動割り当て（/api/champions/primary-roles を利用）
        const lanersList = roster.filter((r) => !r.isJungle);
        let preferredRoles: Record<string, string> = {};
        if (lanersList.length > 0) {
          try {
            const roleRes = await fetch(
              `/api/champions/primary-roles?champions=${lanersList
                .map((l) => l.champion)
                .join(',')}`,
              { credentials: 'include' }
            );
            const roleData = await roleRes.json();
            preferredRoles = roleData.roles || {};
          } catch {}
        }

        const assigned = assignParticipantsToLanes(roster, preferredRoles);
        setLaners({
          TOP: { ally: assigned.ally.TOP, enemy: assigned.enemy.TOP },
          MID: { ally: assigned.ally.MID, enemy: assigned.enemy.MID },
          BOT: {
            ally: assigned.ally.BOT,
            allySup: assigned.ally.SUP,
            enemy: assigned.enemy.BOT,
            enemySup: assigned.enemy.SUP,
          },
        });
      } else {
        setIsLiveActive(false);
        setDetectMessage(
          data.isPreMatch
            ? 'ℹ️ 現在試合外のため未検出です（サンプルを表示中）'
            : 'ℹ️ ライブ試合が見つかりませんでした（サンプルを表示中）'
        );
      }
    } catch (e: any) {
      setIsLiveActive(false);
      setDetectMessage(`未検出（取得エラー: ${e.message}）`);
    } finally {
      setAutoDetecting(false);
      autoDetectingRef.current = false;
      setLastCheckedAt(
        new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
      );
    }
  };

  // SPEC 35: タブの表示/非表示を監視（非表示時はポーリング停止、表示復帰で再開）
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncVisibility = () => {
      setIsTabHidden(document.visibilityState !== 'visible');
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  // SPEC 35: 未検出の間、30秒間隔で自動検出を実行（検出成功・タブ非表示・停止操作・ID未登録時は停止）
  const isPollingActive = shouldRunPregamePolling({
    riotIdLoaded,
    riotId,
    isLiveActive,
    pollingEnabled,
    isTabHidden,
  });

  useEffect(() => {
    if (!isPollingActive) return;
    const timerId = window.setInterval(() => {
      if (!autoDetectingRef.current) {
        runLiveMatchScan(riotId);
      }
    }, PREGAME_POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timerId);
    };
  }, [isPollingActive, riotId]);

  // 2. 表示用データの計算（純粋関数を活用）
  const matchupPoints = useMemo(() => {
    return extractKeyMatchupPoints(myChamp, enemyChamp, sentinelStrategy);
  }, [myChamp, enemyChamp, sentinelStrategy]);

  const personalMemos = useMemo(() => {
    return extractPersonalMatchupMemos(sentinelStrategy, 2);
  }, [sentinelStrategy]);

  const earlyPlan = useMemo(() => {
    return getEarlyJunglePlan(myChamp, enemyChamp, clearTimes.my, clearTimes.enemy);
  }, [myChamp, enemyChamp, clearTimes]);

  const gankLanes = useMemo(() => {
    const list: {
      lane: 'TOP' | 'MID' | 'BOT';
      ally: string;
      enemy: string;
      allySup?: string;
      enemySup?: string;
      enemyParticipant?: any;
    }[] = [
      {
        lane: 'TOP',
        ally: laners.TOP.ally,
        enemy: laners.TOP.enemy,
        enemyParticipant: participantsMap[laners.TOP.enemy],
      },
      {
        lane: 'MID',
        ally: laners.MID.ally,
        enemy: laners.MID.enemy,
        enemyParticipant: participantsMap[laners.MID.enemy],
      },
      {
        lane: 'BOT',
        ally: laners.BOT.ally,
        allySup: laners.BOT.allySup,
        enemy: laners.BOT.enemy,
        enemySup: laners.BOT.enemySup,
        enemyParticipant: participantsMap[laners.BOT.enemy] || participantsMap[laners.BOT.enemySup],
      },
    ];
    return evaluateGankLanes(list);
  }, [laners, participantsMap]);

  const enemyAlert = useMemo(() => {
    return getEnemyJgAlertTiming(enemyChamp);
  }, [enemyChamp]);

  const myBuild = useMemo(() => {
    return getMyBuildSummary(myChamp);
  }, [myChamp]);

  const relatedIntel = useMemo(() => {
    return getRelatedIntelArticles(myChamp, enemyChamp);
  }, [myChamp, enemyChamp]);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 pb-16 selection:bg-amber-500/20">
      {/* 🚀 ファーストビュー最優先: スティッキー操作バー */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200/90 px-3 py-2.5 shadow-xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full shrink-0 animate-pulse bg-emerald-500" />
            <h1 className="text-xs sm:text-sm font-black tracking-tight truncate">
              ⚡ 試合前ブリーフ <span className="text-[10px] text-stone-500 font-bold hidden sm:inline">(/pregame)</span>
            </h1>
            <span
              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 border ${
                isLiveActive
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : riotIdLoaded && !riotId
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : 'bg-stone-100 text-stone-700 border-stone-300'
              }`}
            >
              {isLiveActive
                ? '🔴 ライブ検出済'
                : riotIdLoaded && !riotId
                ? '⚠️ Riot ID未登録'
                : 'ℹ️ 試合未検出'}
            </span>
            {!isLiveActive && (
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 bg-amber-100 text-amber-950 border border-amber-300">
                サンプル表示中
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => runLiveMatchScan()}
              disabled={autoDetecting}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-black transition flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
              title="ライブゲームを再検出"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoDetecting ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{autoDetecting ? '検出中...' : '再検出'}</span>
            </button>

            <button
              onClick={() => setShowManualEditor(!showManualEditor)}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold border border-stone-200 transition flex items-center gap-1 cursor-pointer"
              title="チャンピオン手動設定"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">手動設定</span>
            </button>

            <Link
              href="/mypool"
              className="px-2 py-1.5 rounded-xl text-rose-600 hover:text-rose-800 hover:bg-rose-50 text-xs font-bold transition flex items-center gap-0.5"
              title="メインJG 6体の苦手対面トップ3と対策要点"
            >
              <span>🎯 マイプール</span>
            </Link>

            <Link
              href="/coach"
              className="px-2 py-1.5 rounded-xl text-stone-500 hover:text-stone-900 text-xs font-bold transition flex items-center gap-0.5"
            >
              <span>コーチ</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {riotIdLoaded && riotId && !isLiveActive && (
          <div className="max-w-4xl mx-auto mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5 font-bold text-stone-600">
              <Radio
                className={`w-3 h-3 shrink-0 ${
                  isPollingActive ? 'text-emerald-600 animate-pulse' : 'text-stone-400'
                }`}
              />
              <span>
                {isPollingActive
                  ? `自動検出中（30秒間隔${lastCheckedAt ? `・最終確認 ${lastCheckedAt}` : ''}）`
                  : isTabHidden
                  ? `自動検出待機中（タブ非表示${lastCheckedAt ? `・最終確認 ${lastCheckedAt}` : ''}）`
                  : `自動検出停止中${lastCheckedAt ? `（最終確認 ${lastCheckedAt}）` : ''}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPollingEnabled((v) => !v)}
              className="px-2 py-0.5 rounded-lg border border-stone-300 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold transition cursor-pointer"
            >
              {pollingEnabled ? '自動検出を止める' : '自動検出を再開'}
            </button>
          </div>
        )}

        {detectMessage && (
          <div className="max-w-4xl mx-auto mt-1.5 text-[10px] font-bold text-stone-600 flex items-center gap-1 truncate">
            <Radio className="w-3 h-3 text-amber-500 shrink-0" />
            <span className="truncate">{detectMessage}</span>
          </div>
        )}
      </div>

      <main className="max-w-4xl mx-auto p-3 sm:p-5 space-y-4">
        {/* 🎯 試合後処方箋から引き継いだ次戦ルール（PDCA連携） */}
        {nextMatchRule && (
          <section className="rounded-2xl p-3.5 sm:p-4 border border-amber-400 bg-amber-50/95 shadow-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black">
                  🎯 試合後から引き継いだ次戦ルール
                </span>
                <span className="text-xs sm:text-sm font-black text-stone-900">{nextMatchRule.title}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearNextMatchRule();
                  setNextMatchRule(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-300 text-[11px] font-bold text-stone-700 transition cursor-pointer"
              >
                ✓ 意識できた・クリア
              </button>
            </div>
            <p className="text-xs sm:text-sm font-bold text-stone-800 leading-relaxed">
              {nextMatchRule.actionRule}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
              <span className="font-mono">根拠: {nextMatchRule.triggerEvidence}</span>
              {nextMatchRule.studyUrl && (
                <Link
                  href={nextMatchRule.studyUrl}
                  className="text-sky-700 hover:text-sky-900 font-bold underline"
                >
                  📘 {nextMatchRule.studyLabel || 'ゆにか記事で復習'} ↗
                </Link>
              )}
            </div>
          </section>
        )}

        {/* 🎯 今日の1課題（1試合1課題ループ：/coach と共通） */}
        {riotId && riotId.includes('#') && (
          <MissionCard riotId={riotId} />
        )}

        {/* 0. Riot ID 登録・自動検出バー（コーチページと coach_riot_id を共有） */}
        <section
          className={`rounded-2xl p-3 sm:p-3.5 border shadow-xs space-y-2 ${
            riotIdLoaded && !riotId
              ? 'bg-amber-50/90 border-amber-400'
              : 'bg-white border-stone-200/90'
          }`}
        >
          {riotIdLoaded && !riotId && (
            <div className="flex items-start gap-2 text-xs font-bold text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p>
                Riot IDが未登録です。下の入力欄に「名前#タグ」を登録すると、自動でライブ試合を検出します（コーチ画面と共通保存）。
              </p>
            </div>
          )}

          <form onSubmit={handleSaveRiotId} className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label
              htmlFor="pregame-riot-id"
              className="text-[11px] font-black text-stone-700 shrink-0 flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5 text-amber-600" />
              <span>自分の Riot ID</span>
            </label>
            <input
              id="pregame-riot-id"
              ref={riotIdInputRef}
              type="text"
              value={riotIdDraft}
              onChange={(e) => {
                setRiotIdDraft(e.target.value);
                if (riotIdError) setRiotIdError(null);
              }}
              placeholder="名前#JP1"
              className="flex-1 bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={autoDetecting}
              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-black transition shrink-0 cursor-pointer disabled:opacity-50"
            >
              {autoDetecting ? '検出中...' : riotId && riotIdDraft.trim() === riotId ? '再検出' : '保存して自動検出'}
            </button>
          </form>

          {riotIdError && (
            <p className="text-[11px] font-bold text-rose-600">{riotIdError}</p>
          )}
        </section>

        {/* 手動設定パネル（折りたたみドロワー） */}
        {showManualEditor && (
          <section className="bg-white rounded-2xl p-4 border border-amber-500/40 shadow-xs space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <h2 className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-amber-500" />
                <span>対面 ＆ 各レーン顔ぶれ手動設定</span>
              </h2>
              <button
                onClick={() => setShowManualEditor(false)}
                className="text-xs text-stone-400 hover:text-stone-700 font-bold"
              >
                ✕ 閉じる
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">
                  🌲 自分ジャングラー
                </label>
                <ChampSelect
                  value={myChamp}
                  onChange={(v) => v && setMyChamp(v)}
                  placeholder="自分のJG"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-stone-600 block mb-1">
                  ⚔️ 敵ジャングラー
                </label>
                <ChampSelect
                  value={enemyChamp}
                  onChange={(v) => v && setEnemyChamp(v)}
                  placeholder="敵のJG"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-stone-100 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                レーン顔ぶれ（味方 vs 敵）
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['TOP', 'MID'] as const).map((lKey) => (
                  <div key={lKey} className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1.5">
                    <span className="text-[10px] font-black text-stone-700">{lKey}</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={laners[lKey].ally}
                        onChange={(e) =>
                          setLaners((prev) => ({
                            ...prev,
                            [lKey]: { ...prev[lKey], ally: e.target.value },
                          }))
                        }
                        placeholder="味方"
                        className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                      />
                      <span className="text-[10px] text-stone-400 font-bold">vs</span>
                      <input
                        type="text"
                        value={laners[lKey].enemy}
                        onChange={(e) =>
                          setLaners((prev) => ({
                            ...prev,
                            [lKey]: { ...prev[lKey], enemy: e.target.value },
                          }))
                        }
                        placeholder="敵"
                        className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                      />
                    </div>
                  </div>
                ))}
                <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1.5">
                  <span className="text-[10px] font-black text-stone-700">BOT (ADC + SUP)</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={laners.BOT.ally}
                      onChange={(e) =>
                        setLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, ally: e.target.value } }))
                      }
                      placeholder="味方ADC"
                      className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                    />
                    <span className="text-[10px] text-stone-400 font-bold">vs</span>
                    <input
                      type="text"
                      value={laners.BOT.enemy}
                      onChange={(e) =>
                        setLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, enemy: e.target.value } }))
                      }
                      placeholder="敵ADC"
                      className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={laners.BOT.allySup}
                      onChange={(e) =>
                        setLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, allySup: e.target.value } }))
                      }
                      placeholder="味方SUP"
                      className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                    />
                    <span className="text-[10px] text-stone-400 font-bold">vs</span>
                    <input
                      type="text"
                      value={laners.BOT.enemySup}
                      onChange={(e) =>
                        setLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, enemySup: e.target.value } }))
                      }
                      placeholder="敵SUP"
                      className="w-1/2 bg-white border border-stone-200 rounded px-2 py-1 text-xs font-bold"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 1. ヘッダー：自分JG vs 敵JG */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-3">
          {!isLiveActive && (
            <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-300/80 text-amber-950 px-3 py-1.5 rounded-xl text-[11px] font-bold">
              <span>📋 サンプル表示中 — 試合が検出されると実際の顔ぶれに自動で切り替わります</span>
              <span className="text-[10px] font-black text-amber-700 shrink-0">未検出</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
          {/* 自分 */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-amber-500 shrink-0 shadow-xs">
              <Image
                src={getChampIcon(myChamp)}
                alt={myChamp}
                width={48}
                height={48}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black text-amber-950 uppercase tracking-wider block">
                自分 JG
              </span>
              <div className="text-sm sm:text-base font-black text-stone-900 truncate">
                {getChampionJaName(myChamp)}
              </div>
              <span className="text-[10px] text-stone-400 font-mono">{myChamp}</span>
            </div>
          </div>

          <div className="text-center px-2 shrink-0">
            <span className="text-xs font-black text-amber-500 bg-amber-500/10 px-2.5 py-1 rounded-full border border-amber-500/30">
              VS
            </span>
          </div>

          {/* 敵 */}
          <div className="flex items-center gap-2.5 justify-end text-right min-w-0">
            <div className="min-w-0">
              <span className="text-[10px] font-black text-rose-700 uppercase tracking-wider block">
                敵対面 JG
              </span>
              <div className="text-sm sm:text-base font-black text-stone-900 truncate">
                {getChampionJaName(enemyChamp)}
              </div>
              <span className="text-[10px] text-stone-400 font-mono">{enemyChamp}</span>
            </div>
            <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-rose-500 shrink-0 shadow-xs">
              <Image
                src={getChampIcon(enemyChamp)}
                alt={enemyChamp}
                width={48}
                height={48}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          </div>
        </section>

        {/* 2. 対面の要点（最重要3点） */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-stone-900 flex items-center gap-1.5 uppercase tracking-wider">
              <Target className="w-4 h-4 text-amber-500" />
              <span>対面の要点（最重要3点）</span>
            </h2>
            <Link
              href={`/?c=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}&t=matchup`}
              className="text-[10px] text-amber-600 hover:text-amber-700 font-bold flex items-center gap-0.5"
            >
              <span>対面タブ ↗</span>
            </Link>
          </div>

          <div className="space-y-1.5">
            {matchupPoints.map((point, i) => (
              <div
                key={i}
                className="flex items-start gap-2 bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 text-xs text-stone-800 font-medium leading-relaxed"
              >
                <span className="w-4 h-4 rounded-full bg-amber-500 text-stone-950 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  {i + 1}
                </span>
                <p className="flex-1">{point}</p>
              </div>
            ))}
          </div>

          {/* SPEC 27: 本人が試合後の自動振り返りから残した対面メモ（汎用要点3点とは区別表示・無ければ非表示） */}
          {personalMemos.length > 0 && (
            <div className="pt-2 border-t border-stone-100 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-amber-900 flex items-center gap-1">
                  <span>📝 あなたのメモ</span>
                </span>
                <span className="text-[10px] font-bold text-stone-400">
                  最新{personalMemos.length}件
                </span>
              </div>
              {personalMemos.map((m, idx) => (
                <div
                  key={`${m.date}-${idx}`}
                  className="bg-amber-50/80 border border-amber-300/80 rounded-xl p-2.5 text-xs text-amber-950 leading-relaxed space-y-0.5"
                >
                  <div className="text-[10px] font-bold text-amber-700">{m.date}</div>
                  <p className="font-bold whitespace-pre-wrap">{m.text}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. 序盤プラン（初動3分・クリア方針） */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-stone-900 flex items-center gap-1.5 uppercase tracking-wider">
              <Compass className="w-4 h-4 text-amber-500" />
              <span>序盤プラン（最初のクリア方針）</span>
            </h2>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200">
              {earlyPlan.badge}
            </span>
          </div>

          <p className="text-xs text-stone-700 leading-relaxed font-bold bg-amber-50/60 p-2.5 rounded-xl border border-amber-200/60">
            💡 {earlyPlan.summary}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {earlyPlan.steps.map((st, idx) => (
              <div
                key={idx}
                className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1"
              >
                <span className="font-mono font-black text-[10px] text-amber-600 block">
                  STEP {idx + 1}
                </span>
                <p className="text-[11px] text-stone-700 leading-snug font-medium">{st}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4. ガンク判断パネル（TOP/MID/BOT） */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <div className="flex items-center gap-1.5">
              <Swords className="w-4 h-4 text-amber-500" />
              <h2 className="text-xs font-black text-stone-900 uppercase tracking-wider">
                ガンク判断パネル（3レーン）
              </h2>
            </div>
            <span className="text-[10px] text-stone-400 font-bold">
              ※推測捏造なし・客観事実のみ
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {gankLanes.map((g) => {
              const badgeClass =
                g.status === '狙い目'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : g.status === '危険'
                  ? 'bg-rose-50 text-rose-800 border-rose-300'
                  : g.status === '普通'
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : 'bg-stone-100 text-stone-600 border-stone-300';

              return (
                <div
                  key={g.lane}
                  className="bg-stone-50 rounded-xl p-3 border border-stone-200/80 flex flex-col justify-between space-y-2"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-stone-800">{g.laneLabel}</span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${badgeClass}`}>
                        {g.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-bold text-stone-700 py-1">
                      <span className="text-emerald-700 truncate">
                        {(g.allyChamps.length > 0 ? g.allyChamps : [g.allyChamp])
                          .map(getChampionJaName)
                          .join('＋')}
                      </span>
                      <span className="text-stone-300 text-[10px] shrink-0">vs</span>
                      <span className="text-rose-700 truncate">
                        {(g.enemyChamps.length > 0 ? g.enemyChamps : [g.enemyChamp])
                          .map(getChampionJaName)
                          .join('＋')}
                      </span>
                    </div>

                    <p className="text-[11px] text-stone-600 leading-relaxed font-medium bg-white p-2 rounded-lg border border-stone-200/60">
                      {g.reason}
                    </p>
                  </div>

                  {g.status === 'データ不足（未判定）' && (
                    <div className="pt-1.5 border-t border-stone-200/60 text-[9px] text-stone-500 font-medium space-y-0.5">
                      <span className="font-bold text-stone-400 block">未整備データ（推測回避）:</span>
                      {g.missingDataNotes.map((note, nIdx) => (
                        <div key={nIdx}>・{note}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. 敵JGの警戒タイミング */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-stone-900 flex items-center gap-1.5 uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4 text-rose-500" />
              <span>敵JGの警戒タイミング ＆ 主要スキル</span>
            </h2>
            <span className="text-[10px] font-bold text-stone-500">
              インベード警戒: <strong className="text-rose-600">{enemyAlert.invadeRisk}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1.5">
              <span className="text-[10px] font-black text-stone-400 uppercase tracking-wider block">
                ⚡ 敵パワースパイク
              </span>
              {enemyAlert.spikes.map((sp, i) => (
                <div
                  key={i}
                  className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 text-[11px] text-stone-700 font-medium leading-relaxed"
                >
                  {sp}
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-black text-stone-400 uppercase tracking-wider block">
                🎯 警戒スキル目安
              </span>
              {enemyAlert.keySkills.length > 0 ? (
                enemyAlert.keySkills.map((sk, i) => (
                  <div
                    key={i}
                    className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 text-[11px] text-stone-700 font-medium leading-relaxed"
                  >
                    {sk}
                  </div>
                ))
              ) : (
                <div className="text-[11px] text-stone-400 bg-stone-50 p-2.5 rounded-xl border border-stone-200/70">
                  スキルCD登録なし
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 6. 自分のビルド・ルーン要点 */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-stone-900 flex items-center gap-1.5 uppercase tracking-wider">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>自分のビルド・ルーン要点</span>
            </h2>
            <span className="text-[10px] font-bold text-stone-500">
              スキル上げ: <strong className="text-stone-800">{myBuild.skillOrder}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">1st コア目標</span>
              <span className="text-xs font-black text-amber-950 block">{myBuild.firstCore}</span>
            </div>

            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">主要コア</span>
              <span className="text-xs font-bold text-stone-700 block truncate">
                {myBuild.coreItems.join(' → ') || '標準ビルド'}
              </span>
            </div>

            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">キーストーン</span>
              <span className="text-xs font-black text-stone-800 block truncate">{myBuild.runes}</span>
            </div>
          </div>
        </section>

        {/* 7. 関連資料：この対面の記事・動画 */}
        <section className="bg-white rounded-2xl p-4 border border-stone-200/90 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-stone-900 flex items-center gap-1.5 uppercase tracking-wider">
              <BookOpen className="w-4 h-4 text-amber-500" />
              <span>関連資料（{myChamp} vs {enemyChamp}）</span>
            </h2>
            <Link
              href={`/library?q=${encodeURIComponent(enemyChamp)}`}
              className="text-[10px] text-amber-600 hover:text-amber-700 font-bold"
            >
              ライブラリ検索 ↗
            </Link>
          </div>

          {relatedIntel.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {relatedIntel.map((item) => {
                const stageBadgeClass =
                  item.matchStage === 'pair'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : item.matchStage === 'enemy'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';
                return (
                  <a
                    key={`${item.type}-${item.id}`}
                    href={item.url || `/library?id=${item.id}`}
                    target={item.type === 'video' ? '_blank' : undefined}
                    rel={item.type === 'video' ? 'noopener noreferrer' : undefined}
                    className="bg-stone-50 hover:bg-stone-100 p-2.5 rounded-xl border border-stone-200/70 transition flex flex-col justify-between gap-1 group"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-black text-amber-600">
                        {item.type === 'video' ? '🎬 動画' : '📘 記事'}
                      </span>
                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${stageBadgeClass}`}>
                        {item.stageLabel}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-stone-800 group-hover:text-amber-600 line-clamp-2 leading-snug">
                      {item.title}
                    </p>
                    <span className="text-[9px] text-stone-400 flex items-center gap-0.5 mt-1">
                      <span>開く</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </span>
                  </a>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-stone-500 bg-stone-50 p-3 rounded-xl border border-stone-200/70">
              この対面に特化したライブラリ記事・動画は未登録です。汎用バイブルを参照してください。
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
