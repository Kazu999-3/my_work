'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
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
  Plus,
  Trash2,
} from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';
import PageGuide from '@/components/PageGuide';
import ChampSelect from '@/app/coach/ChampSelect';
import MissionCard from '@/app/coach/MissionCard';
import InsightTipBanner from '@/app/coach/InsightTipBanner';
import { localizeCoachText } from '@/lib/localizeCoachText';
import {
  clearNextMatchRule,
  loadNextMatchRule,
  type NextMatchRule,
} from '@/lib/nextMatchRule';
import { usePilotProfile } from '@/lib/usePilotProfile';
import {
  COACH_RIOT_ID_STORAGE_KEY,
  RIOT_ID_CHANGED_EVENT,
  normalizeRiotIdString,
} from '@/lib/pilotProfile';
import { loadActiveMatchup, saveActiveMatchup } from '@/lib/activeMatchup';
import {
  resolveChampionDetail,
  registerChampionDetails,
  hasChampionDetailCached,
  getChampionJaName,
  extractKeyMatchupPoints,
  extractPersonalMatchupMemos,
  getEarlyJunglePlan,
  evaluateGankLanes,
  getEnemyJgAlertTiming,
  getMyBuildSummary,
  getRelatedIntelArticles,
  assignParticipantsToLanes,
  buildScanRiotIds,
  shouldRunPregamePolling,
  PREGAME_POLL_INTERVAL_MS,
  type GankLaneReport,
} from './pregameHelpers';
import type { LiveRosterEntry } from '@/app/coach/ScoutTab';

const STORAGE_KEY = 'coach_riot_id';
const LEGACY_KEYS = ['scout_own_riot_id', 'soloq_riot_id'];

export default function PregameBriefClient() {
  const searchParams = useSearchParams();
  const { profile, saveProfile } = usePilotProfile();
  const qMy = (searchParams.get('my') || '').trim();
  const qEnemy = (searchParams.get('enemy') || '').trim();
  const hasUrlMatchup = Boolean(qMy || qEnemy);

  // 1. 状態管理
  const [riotId, setRiotId] = useState('');
  const [riotIdDraft, setRiotIdDraft] = useState('');
  const [subRiotIds, setSubRiotIds] = useState<string[]>([]);
  const [subRiotIdDraft, setSubRiotIdDraft] = useState('');
  const [subRiotIdError, setSubRiotIdError] = useState<string | null>(null);
  const [detectedRiotId, setDetectedRiotId] = useState<string | null>(null);
  const [riotIdLoaded, setRiotIdLoaded] = useState(false);
  const [riotIdError, setRiotIdError] = useState<string | null>(null);
  const riotIdInputRef = useRef<HTMLInputElement | null>(null);

  const [autoDetecting, setAutoDetecting] = useState(false);
  const [isLiveActive, setIsLiveActive] = useState(false);
  // SPEC 66 #68: ライブ検出の結果（成功・未検出・失敗理由）を画面に残して表示する。
  type DetectState = {
    kind: 'live' | 'not-in-game' | 'error' | 'unregistered';
    title: string;
    detail?: string;
  };
  const [detectState, setDetectState] = useState<DetectState | null>(null);
  // SPEC 35: 自動検出ポーリング（30秒間隔・未検出時のみ・タブ非表示時停止）
  const [pollingEnabled, setPollingEnabled] = useState(true);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const autoDetectingRef = useRef(false);
  const initialScanKeyRef = useRef<string>('');

  // チャンピオン選択（URLクエリ ?my=&enemy= を優先し、初期サンプルは表示せず空で待機）
  const [myChamp, setMyChamp] = useState(() => qMy);
  const [enemyChamp, setEnemyChamp] = useState(() => qEnemy);

  // 優先関係は URL指定 > 前回保存（引き継ぎ）> 未選択。手動変更・ライブ検出で置き換わる。
  type MatchupSource = 'url' | 'saved' | 'empty' | 'manual' | 'live';
  const [matchupSource, setMatchupSource] = useState<MatchupSource>(
    hasUrlMatchup ? 'url' : 'empty'
  );

  // SPEC 56 (高1): /mypool 等から ?my=&enemy= 付きで遷移した際に該当対面を即時反映
  useEffect(() => {
    if (qMy) setMyChamp(qMy);
    if (qEnemy) setEnemyChamp(qEnemy);
    if (qMy || qEnemy) {
      setMatchupSource('url');
    } else {
      const savedMatchup = loadActiveMatchup();
      if (savedMatchup?.my) setMyChamp(savedMatchup.my);
      if (savedMatchup?.enemy) setEnemyChamp(savedMatchup.enemy);
      if (savedMatchup?.my || savedMatchup?.enemy) setMatchupSource('saved');
    }
  }, [qMy, qEnemy]);

  useEffect(() => {
    if (myChamp || enemyChamp) {
      saveActiveMatchup({ my: myChamp, enemy: enemyChamp, lane: 'JUNGLE' });
    }
  }, [myChamp, enemyChamp]);

  // 各レーンの顔ぶれ（初期サンプルは出さず空で待機。前回値やライブ検出があれば自動反映）
  type LanersState = {
    TOP: { ally: string; enemy: string };
    MID: { ally: string; enemy: string };
    BOT: { ally: string; allySup: string; enemy: string; enemySup: string };
  };
  const [laners, setLanersState] = useState<LanersState>({
    TOP: { ally: '', enemy: '' },
    MID: { ally: '', enemy: '' },
    BOT: { ally: '', allySup: '', enemy: '', enemySup: '' },
  });
  const [lanersTouched, setLanersTouched] = useState(false);
  const updateLaners = (next: LanersState | ((prev: LanersState) => LanersState)) => {
    setLanersTouched(true);
    setLanersState((prev) => {
      const value = typeof next === 'function' ? (next as (p: LanersState) => LanersState)(prev) : next;
      try {
        localStorage.setItem('pilot_pregame_laners_v1', JSON.stringify(value));
      } catch {}
      return value;
    });
  };
  // 前回値の復元（ライブ検出が成功すればそちらで上書きされる）
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pilot_pregame_laners_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.TOP && parsed?.MID && parsed?.BOT) {
        setLanersTouched(true);
        setLanersState({
          TOP: { ally: String(parsed.TOP.ally || ''), enemy: String(parsed.TOP.enemy || '') },
          MID: { ally: String(parsed.MID.ally || ''), enemy: String(parsed.MID.enemy || '') },
          BOT: {
            ally: String(parsed.BOT.ally || ''),
            allySup: String(parsed.BOT.allySup || ''),
            enemy: String(parsed.BOT.enemy || ''),
            enemySup: String(parsed.BOT.enemySup || ''),
          },
        });
      }
    } catch {}
  }, []);

  // ライブ参加者の詳細データ（勝率・連敗等）
  const [participantsMap, setParticipantsMap] = useState<Record<string, any>>({});
  const [sentinelStrategy, setSentinelStrategy] = useState<string | null>(null);
  const [clearTimes, setClearTimes] = useState<{ my: number | null; enemy: number | null }>({
    my: null,
    enemy: null,
  });

  // 手動モード設定ドロワー
  const [showManualEditor, setShowManualEditor] = useState(false);

  // 初期化：localStorage または pilot_profile からメイン＋サブ Riot ID を取得 & 自動スキャン試行
  useEffect(() => {
    let savedPrimary = '';
    const savedSubs = Array.isArray(profile.subRiotIds) ? profile.subRiotIds : [];
    try {
      savedPrimary =
        profile.riotId ||
        localStorage.getItem(STORAGE_KEY) ||
        LEGACY_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) ||
        '';
    } catch {}

    if (savedPrimary.includes('#') && savedPrimary !== riotId) {
      setRiotId(savedPrimary);
      setRiotIdDraft(savedPrimary);
    }
    setSubRiotIds(savedSubs);

    const targets = buildScanRiotIds(savedPrimary, savedSubs);
    const key = targets.join('|');
    if (targets.length > 0 && key !== initialScanKeyRef.current) {
      initialScanKeyRef.current = key;
      runLiveMatchScan(targets);
    }
    setRiotIdLoaded(true);
  }, [profile.riotId, profile.subRiotIds]);

  // グローバルヘッダー等の1クリック切替イベントに即時追従
  useEffect(() => {
    const onRiotIdChanged = (e: Event) => {
      const next = normalizeRiotIdString((e as CustomEvent<{ riotId?: string }>).detail?.riotId);
      if (!next) return;
      setRiotId(next);
      setRiotIdDraft(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === COACH_RIOT_ID_STORAGE_KEY) {
        const next = normalizeRiotIdString(e.newValue);
        if (!next) return;
        setRiotId(next);
        setRiotIdDraft(next);
      }
    };
    window.addEventListener(RIOT_ID_CHANGED_EVENT, onRiotIdChanged);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(RIOT_ID_CHANGED_EVENT, onRiotIdChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const scanRiotIds = useMemo(
    () => buildScanRiotIds(riotId, subRiotIds),
    [riotId, subRiotIds]
  );

  // メイン Riot ID 保存 & 即時スキャン
  const handleSaveRiotId = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRiotIdString(riotIdDraft);
    if (!norm) {
      setRiotIdError('「名前#タグ」の形式で入力してください（例: Player#JP1）');
      riotIdInputRef.current?.focus();
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, norm);
    } catch {}
    const nextSubs = subRiotIds.filter((s) => s.toLowerCase() !== norm.toLowerCase());
    setRiotId(norm);
    setRiotIdDraft(norm);
    setSubRiotIds(nextSubs);
    setRiotIdError(null);
    void saveProfile({ riotId: norm, subRiotIds: nextSubs });
    runLiveMatchScan(buildScanRiotIds(norm, nextSubs));
  };

  // サブ Riot ID 追加 & 即時スキャン
  const handleAddSubRiotId = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRiotIdString(subRiotIdDraft);
    if (!norm) {
      setSubRiotIdError('「名前#タグ」の形式で入力してください（例: SubAcc#JP1）');
      return;
    }
    if (scanRiotIds.some((id) => id.toLowerCase() === norm.toLowerCase())) {
      setSubRiotIdError('この Riot ID はすでに登録済みです');
      return;
    }
    // メインIDが未登録なら最初の1件目をメインへ登録する
    if (!riotId) {
      try {
        localStorage.setItem(STORAGE_KEY, norm);
      } catch {}
      setRiotId(norm);
      setRiotIdDraft(norm);
      setSubRiotIdDraft('');
      setSubRiotIdError(null);
      void saveProfile({ riotId: norm, subRiotIds });
      runLiveMatchScan(buildScanRiotIds(norm, subRiotIds));
      return;
    }
    const nextSubs = [...subRiotIds, norm];
    setSubRiotIds(nextSubs);
    setSubRiotIdDraft('');
    setSubRiotIdError(null);
    void saveProfile({ riotId, subRiotIds: nextSubs });
    runLiveMatchScan(buildScanRiotIds(riotId, nextSubs));
  };

  // サブ Riot ID 削除
  const handleRemoveSubRiotId = (target: string) => {
    const nextSubs = subRiotIds.filter((s) => s.toLowerCase() !== target.toLowerCase());
    setSubRiotIds(nextSubs);
    void saveProfile({ riotId, subRiotIds: nextSubs });
  };

  // サブ Riot ID をメインへ昇格
  const handlePromoteSubRiotId = (target: string) => {
    const nextSubs = [
      ...(riotId ? [riotId] : []),
      ...subRiotIds.filter((s) => s.toLowerCase() !== target.toLowerCase()),
    ];
    try {
      localStorage.setItem(STORAGE_KEY, target);
    } catch {}
    setRiotId(target);
    setRiotIdDraft(target);
    setSubRiotIds(nextSubs);
    void saveProfile({ riotId: target, subRiotIds: nextSubs });
    runLiveMatchScan(buildScanRiotIds(target, nextSubs));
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

  // ライブマッチ検出実行（登録済みのメイン＋サブ Riot ID を順に確認し、最初に試合中のアカウントを採用）
  const runLiveMatchScan = async (overrideIds?: string[] | string) => {
    const targets =
      typeof overrideIds === 'string'
        ? buildScanRiotIds(overrideIds)
        : Array.isArray(overrideIds)
        ? buildScanRiotIds(overrideIds[0], overrideIds.slice(1))
        : scanRiotIds;

    if (targets.length === 0) {
      setIsLiveActive(false);
      setDetectedRiotId(null);
      setDetectState({
        kind: 'unregistered',
        title: 'Riot IDが未登録のため、進行中の試合を自動で見つけられません',
        detail: 'Riot IDを登録すると試合を自動で見つけます（サブアカウントも複数登録できます）。登録しない場合は「手動で選ぶ」から対面を選んでください。',
      });
      return;
    }

    setAutoDetecting(true);
    autoDetectingRef.current = true;
    setRiotIdError(null);
    let scanPhase: 'fetch' | 'apply' = 'fetch';

    try {
      let lastErrorTitle = '';
      let lastErrorDetail = '';
      let sawNotInGame = false;

      for (const idToScan of targets) {
        scanPhase = 'fetch';
        const res = await fetch('/api/admin/live-match', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ riotId: idToScan }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const reason = data?.error || `サーバーがエラーを返しました（HTTP ${res.status}）`;
          lastErrorTitle =
            res.status === 404
              ? `Riot ID（${idToScan}）の検索に失敗しました`
              : `試合情報を取得できませんでした（${idToScan}）`;
          lastErrorDetail = `${reason} Riot IDが合っているか確認し、時間をおいて「再検出」を押してください。待たずに見る場合は「手動で選ぶ」から対面を選べます。`;
          continue;
        }
        scanPhase = 'apply';

        if (data.isGameActive && data.allParticipants) {
          setIsLiveActive(true);
          setDetectedRiotId(idToScan);
          setDetectState({
            kind: 'live',
            title: `進行中の試合を見つけました（${idToScan}）`,
            detail: '対面と各レーンの顔ぶれを自動で反映しています。',
          });

          if (data.myChampionName) setMyChamp(data.myChampionName);
          if (data.championName) setEnemyChamp(data.championName);
          if (data.myChampionName || data.championName) setMatchupSource('live');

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
          updateLaners({
            TOP: { ally: assigned.ally.TOP, enemy: assigned.enemy.TOP },
            MID: { ally: assigned.ally.MID, enemy: assigned.enemy.MID },
            BOT: {
              ally: assigned.ally.BOT,
              allySup: assigned.ally.SUP,
              enemy: assigned.enemy.BOT,
              enemySup: assigned.enemy.SUP,
            },
          });
          return;
        } else if (data.isGameActive) {
          lastErrorTitle = `試合は見つかりましたが、参加者の情報を取得できませんでした（${idToScan}）`;
          lastErrorDetail = '少し待って「再検出」を押してください。待たずに見る場合は「手動で選ぶ」から対面を選べます。';
        } else {
          sawNotInGame = true;
        }
      }

      // 全アカウントで確認して進行中の試合が見つからなかった場合
      setIsLiveActive(false);
      setDetectedRiotId(null);
      if (sawNotInGame) {
        setDetectState({
          kind: 'not-in-game',
          title:
            targets.length > 1
              ? `登録中の全${targets.length}アカウントで進行中の試合は見つかりませんでした`
              : '進行中の試合は見つかりませんでした',
          detail:
            'まだ試合が始まっていない可能性があります。試合が始まってから「再検出」を押してください（自動検出が有効な間は、試合開始後に自動で切り替わります）。待たずに確認したい場合は「手動で選ぶ」から対面を選べます。',
        });
      } else if (lastErrorTitle) {
        setDetectState({
          kind: 'error',
          title: lastErrorTitle,
          detail: lastErrorDetail,
        });
      } else {
        setDetectState({
          kind: 'not-in-game',
          title: '進行中の試合を検出できませんでした',
          detail: 'Riot IDが合っているか確認し、試合開始後に「再検出」を押してください。',
        });
      }
    } catch (e: any) {
      setIsLiveActive(false);
      setDetectedRiotId(null);
      setDetectState({
        kind: 'error',
        title:
          scanPhase === 'fetch'
            ? '試合情報を取得できませんでした（通信エラー）'
            : '取得した試合情報を画面に反映できませんでした',
        detail: `${e?.message || '不明なエラー'}。通信環境を確認して「再検出」を押してください。待たずに見る場合は「手動で選ぶ」から対面を選べます。`,
      });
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
    subRiotIds,
    isLiveActive,
    pollingEnabled,
    isTabHidden,
  });

  useEffect(() => {
    if (!isPollingActive) return;
    const timerId = window.setInterval(() => {
      if (!autoDetectingRef.current) {
        runLiveMatchScan(scanRiotIds);
      }
    }, PREGAME_POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timerId);
    };
  }, [isPollingActive, scanRiotIds]);

  // API経由で取得したチャンピオン詳細キャッシュの更新カウンタ
  const [detailRev, setDetailRev] = useState(0);
  useEffect(() => {
    const missing = [myChamp, enemyChamp]
      .map((s) => (s || '').trim())
      .filter((s) => s && !hasChampionDetailCached(s));
    if (missing.length === 0) return;
    let cancelled = false;
    fetch(`/api/champions/detail?ids=${encodeURIComponent(Array.from(new Set(missing)).join(','))}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(15_000),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.details) {
          registerChampionDetails(data.details);
          setDetailRev((prev) => prev + 1);
        }
      })
      .catch(() => {
        // 取得失敗時はフォールバック表示を維持
      });
    return () => {
      cancelled = true;
    };
  }, [myChamp, enemyChamp]);

  // 2. 表示用データの計算（純粋関数を活用）
  const matchupPoints = useMemo(() => {
    return extractKeyMatchupPoints(myChamp, enemyChamp, sentinelStrategy);
  }, [myChamp, enemyChamp, sentinelStrategy, detailRev]);

  const personalMemos = useMemo(() => {
    return extractPersonalMatchupMemos(sentinelStrategy, 2);
  }, [sentinelStrategy]);

  const earlyPlan = useMemo(() => {
    return getEarlyJunglePlan(myChamp, enemyChamp, clearTimes.my, clearTimes.enemy);
  }, [myChamp, enemyChamp, clearTimes, detailRev]);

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
  }, [enemyChamp, detailRev]);

  const myBuild = useMemo(() => {
    return getMyBuildSummary(myChamp);
  }, [myChamp, detailRev]);

  const relatedIntel = useMemo(() => {
    return getRelatedIntelArticles(myChamp, enemyChamp);
  }, [myChamp, enemyChamp, detailRev]);

  const hasMatchup = Boolean(myChamp && enemyChamp);
  const hasAnyLaner = Boolean(
    laners.TOP.ally ||
      laners.TOP.enemy ||
      laners.MID.ally ||
      laners.MID.enemy ||
      laners.BOT.ally ||
      laners.BOT.allySup ||
      laners.BOT.enemy ||
      laners.BOT.enemySup
  );

  // SPEC 66 #68: 未登録時は検出を試みていないため、表示用に理由を補う
  // （URLで対面指定済みの場合は手動選択済みとみなし、未登録の案内は出さない）
  const displayDetectState =
    detectState ??
    (riotIdLoaded && scanRiotIds.length === 0 && !hasUrlMatchup
      ? {
          kind: 'unregistered' as const,
          title: 'Riot IDが未登録のため、進行中の試合を自動で見つけられません',
          detail:
            'Riot IDを登録すると試合を自動で見つけます（サブアカウントも複数登録できます）。登録しない場合は「手動で選ぶ」から対面を選んでください。',
        }
      : null);

  const openRiotIdSettings = () => {
    const el = document.getElementById('pregame-riot-id-settings') as HTMLDetailsElement | null;
    if (el) el.open = true;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => riotIdInputRef.current?.focus(), 350);
  };

  const openManualEditor = () => {
    setShowManualEditor(true);
    window.setTimeout(() => {
      document
        .getElementById('pregame-manual-editor')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-16 selection:bg-amber-950/350/20">
      {/* 🚀 ファーストビュー最優先: 操作バー（SPEC 53: ダークテーマ統一・重複サンプル警告1本化） */}
      <div className="sticky top-0 z-30 bg-zinc-950/95 backdrop-blur border-b border-zinc-800 px-3 py-2.5 shadow-xs">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${isLiveActive ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'}`} />
            <h1 className="text-xs sm:text-sm font-black tracking-tight text-white truncate">
              試合前の要点
            </h1>
            <span
              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 border ${
                isLiveActive
                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/70'
                  : riotIdLoaded && scanRiotIds.length === 0
                  ? 'bg-amber-950/60 text-amber-300 border-amber-700/70'
                  : 'bg-zinc-900 text-amber-300 border-zinc-700'
              }`}
            >
              {isLiveActive
                ? `ライブ検出済${detectedRiotId ? ` (${detectedRiotId})` : ''}`
                : matchupSource === 'url'
                ? '対面指定表示中'
                : matchupSource === 'saved'
                ? '前回の対面を表示中'
                : matchupSource === 'manual'
                ? '手動設定の対面'
                : matchupSource === 'live'
                ? '検出した対面を表示中'
                : riotIdLoaded && scanRiotIds.length === 0
                ? 'Riot ID未登録'
                : '対面未設定（検出待ち）'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => runLiveMatchScan()}
              disabled={autoDetecting}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-black transition flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-60"
              title="ライブゲームを再検出"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoDetecting ? 'animate-spin' : ''}`} />
              <span>{autoDetecting ? '検出中...' : '再検出'}</span>
            </button>

            <button
              onClick={() => setShowManualEditor(!showManualEditor)}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold border border-zinc-700 transition flex items-center gap-1 cursor-pointer"
              title="チャンピオン手動設定"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">手動設定</span>
            </button>
          </div>
        </div>

        {riotIdLoaded && scanRiotIds.length > 0 && !isLiveActive && (
          <div className="max-w-4xl mx-auto mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5 font-bold text-zinc-400">
              <Radio
                className={`w-3 h-3 shrink-0 ${
                  isPollingActive ? 'text-emerald-400 animate-pulse' : 'text-zinc-500'
                }`}
              />
              <span>
                {isPollingActive
                  ? `自動検出中（30秒間隔・対象${scanRiotIds.length}件${lastCheckedAt ? `・最終確認 ${lastCheckedAt}` : ''}）`
                  : isTabHidden
                  ? `自動検出待機中（タブ非表示${lastCheckedAt ? `・最終確認 ${lastCheckedAt}` : ''}）`
                  : `自動検出停止中${lastCheckedAt ? `（最終確認 ${lastCheckedAt}）` : ''}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPollingEnabled((v) => !v)}
              className="px-2 py-0.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-bold transition cursor-pointer"
            >
              {pollingEnabled ? '自動検出を止める' : '自動検出を再開'}
            </button>
          </div>
        )}
      </div>

      <main className="max-w-4xl mx-auto p-3 sm:p-5 space-y-4">
        {/* SPEC 66 #68: ライブ検出の結果と、次にやることへの導線 */}
        {displayDetectState && (
          <section
            role={displayDetectState.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl p-3 sm:p-3.5 border text-xs space-y-2 ${
              displayDetectState.kind === 'live'
                ? 'bg-emerald-950/40 border-emerald-700/60'
                : displayDetectState.kind === 'error'
                ? 'bg-rose-950/40 border-rose-700/60'
                : 'bg-amber-950/40 border-amber-700/60'
            }`}
          >
            <p className="font-black text-zinc-100 flex items-center gap-1.5">
              {displayDetectState.kind === 'live' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span>{displayDetectState.title}</span>
              {lastCheckedAt && displayDetectState.kind !== 'unregistered' && (
                <span className="text-[10px] font-bold text-zinc-400">（最終確認 {lastCheckedAt}）</span>
              )}
            </p>
            {displayDetectState.detail && displayDetectState.kind !== 'live' && (
              <p className="text-[11px] text-zinc-300 leading-relaxed">{displayDetectState.detail}</p>
            )}
            {displayDetectState.kind !== 'live' && (
              <div className="flex flex-wrap gap-1.5">
                {displayDetectState.kind === 'unregistered' ? (
                  <button
                    type="button"
                    onClick={openRiotIdSettings}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black transition cursor-pointer"
                  >
                    Riot IDを登録する
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => runLiveMatchScan()}
                      disabled={autoDetecting}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black transition cursor-pointer disabled:opacity-50"
                    >
                      {autoDetecting ? '検出中...' : '再検出'}
                    </button>
                    <button
                      type="button"
                      onClick={openRiotIdSettings}
                      className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
                    >
                      Riot IDを確認する
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={openManualEditor}
                  className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
                >
                  手動で選ぶ
                </button>
              </div>
            )}
          </section>
        )}

        {/* SPEC 54: 役割分担（30秒版/詳細版）＋読む順ガイド＋サンプル説明 */}
        <section className="rounded-2xl p-3 sm:p-3.5 bg-zinc-900/80 border border-zinc-800 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-300">
              <strong className="text-amber-300">試合前の要点（30秒版）：</strong>ローディング中に要点だけ確認。読む順：① 相手との要点 → ② 序盤の動き → ③ ガンク判断
            </span>
            <Link
              href={
                hasMatchup
                  ? `/coach?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}&lane=JUNGLE`
                  : '/coach'
              }
              className="text-[11px] font-bold text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 shrink-0"
            >
              <span>詳しい手順・AI相談はコーチ（試合前詳細版）へ</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <details>
            <summary className="cursor-pointer text-[11px] font-bold text-zinc-400 select-none">使い方・表示の説明を開く</summary>
            <div className="space-y-1.5 pt-1.5">
          {riotIdLoaded && scanRiotIds.length > 0 && (
            <p className="text-[11px] text-zinc-400">
              入力は不要です。登録済みの Riot ID（{scanRiotIds.length}件）から進行中の試合を自動で見つけます（直したい時だけ右上の「手動設定」）。
            </p>
          )}
          {!isLiveActive && matchupSource !== 'live' && matchupSource !== 'empty' && (
            <p className="text-[11px] text-zinc-400">
              {matchupSource === 'url'
                ? `※ URL指定の対面（${getChampionJaName(myChamp)} vs ${getChampionJaName(enemyChamp)}）を表示中です。各レーン顔ぶれは必要に応じて右上の「手動設定」で変更できます。`
                : matchupSource === 'saved'
                ? '※ 前回保存した対面（引き継ぎ）を表示中です。進行中の試合が自動検出されると、その対面に置き換わります。直したい時は右上の「手動設定」から変更できます。'
                : '※ 手動で選んだ対面を表示中です（この端末に保存済みで、次回も表示されます）。自動検出で試合が見つかると、その対面に置き換わります。'}
            </p>
          )}
            </div>
          </details>
        </section>

        <PageGuide
          collapsible
          purpose="ローディング中に30秒で要点だけ確認する画面です（ジャングル向け）。"
          items={[
            { label: '今の課題', desc: 'この試合で意識すること1つ' },
            { label: '相手との要点', desc: '敵ジャングラーとの相性と注意点' },
            { label: '序盤の動きとガンク判断', desc: '最初に回る順番と、どのレーンへ行くか' },
            { label: '装備・ルーンの要点', desc: '買うものと試合前の強化' },
          ]}
          terms={[
            { term: 'ガンク', meaning: 'ジャングラーがレーンへ行って味方と一緒に敵を倒しに行くこと' },
            { term: 'クリア', meaning: 'ジャングルのモンスターを倒して回ること' },
            { term: 'インベード', meaning: '敵のジャングルへ入ってモンスターやキルを奪うこと' },
            { term: 'スパイク', meaning: 'レベルやアイテムで急に強くなる時期' },
          ]}
        />

        {/* SPEC 72-81: 読む順（対面確認→今の課題→①要点→②序盤→③ガンク）に配置を一致させる */}
        {/* 1. ヘッダー：自分JG vs 敵JG */}
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-3">
          {/* 自分 */}
          <div className="flex items-center gap-2.5 min-w-0">
            {myChamp ? (
              <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-amber-500 shrink-0 shadow-xs">
                <Image
                  src={getChampIcon(myChamp)}
                  alt={myChamp}
                  width={48}
                  height={48}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-12 h-12 rounded-xl border-2 border-dashed border-amber-500/50 bg-zinc-950 flex items-center justify-center text-sm font-black text-amber-400/70 shrink-0">
                ?
              </div>
            )}
            <div className="min-w-0">
              <span className="text-[10px] font-black text-amber-200 tracking-wider block">
                自分 JG
              </span>
              <div className="text-[13px] sm:text-base font-black text-zinc-100 leading-tight break-words">
                {myChamp ? getChampionJaName(myChamp) : '未選択'}
              </div>
            </div>
          </div>

          <div className="text-center px-2 shrink-0">
            <span className="text-xs font-black text-amber-500 bg-amber-950/350/10 px-2.5 py-1 rounded-full border border-amber-500/30">
              VS
            </span>
          </div>

          {/* 敵 */}
          <div className="flex items-center gap-2.5 justify-end text-right min-w-0">
            <div className="min-w-0">
              <span className="text-[10px] font-black text-rose-300 tracking-wider block">
                敵対面 JG
              </span>
              <div className="text-[13px] sm:text-base font-black text-zinc-100 leading-tight break-words">
                {enemyChamp ? getChampionJaName(enemyChamp) : '未選択'}
              </div>
            </div>
            {enemyChamp ? (
              <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-rose-500 shrink-0 shadow-xs">
                <Image
                  src={getChampIcon(enemyChamp)}
                  alt={enemyChamp}
                  width={48}
                  height={48}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-12 h-12 rounded-xl border-2 border-dashed border-rose-500/50 bg-zinc-950 flex items-center justify-center text-sm font-black text-rose-400/70 shrink-0">
                ?
              </div>
            )}
          </div>
          </div>

          {/* 対面未設定時の案内（初期サンプルは出さず、検出待ち／手動選択へ案内） */}
          {!hasMatchup && (
            <div className="rounded-xl border border-zinc-700 bg-zinc-950/80 p-3.5 space-y-2 text-xs">
              <p className="text-zinc-200 leading-relaxed">
                <strong className="font-black text-amber-200">対面がまだ設定されていません。</strong>
                {riotIdLoaded && scanRiotIds.length === 0
                  ? '「手動で選ぶ」から自分と敵のジャングラーを選ぶか、Riot IDを登録して試合の自動検出を有効にしてください。'
                  : '試合が始まると自動で対面と各レーンが反映されます。事前に確認したい場合は「手動で選ぶ」から設定してください。'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={openManualEditor}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black transition cursor-pointer"
                >
                  手動で選ぶ
                </button>
                {riotIdLoaded && scanRiotIds.length === 0 && (
                  <button
                    type="button"
                    onClick={openRiotIdSettings}
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
                  >
                    Riot IDを登録する
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* 手動設定パネル（折りたたみドロワー） */}
        {showManualEditor && (
          <section id="pregame-manual-editor" className="bg-zinc-900 rounded-2xl p-4 border border-amber-500/40 shadow-xs space-y-4 animate-in fade-in duration-150">
            <div className="flex items-center justify-between border-b border-stone-100 pb-2">
              <h2 className="text-xs font-black text-amber-200 flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-amber-500" />
                <span>対面 ＆ 各レーン顔ぶれ手動設定</span>
              </h2>
              <button
                onClick={() => setShowManualEditor(false)}
                className="text-xs text-stone-400 hover:text-zinc-300 font-bold"
              >
                ✕ 閉じる
              </button>
            </div>

            {/* SPEC 72-77: 保存先・更新タイミング・自動検出/引き継ぎとの優先関係を実態どおりに明記。
                実態: 対面とレーン顔ぶれはこの端末の localStorage に別々に保存され、変更のたびに即時保存。
                表示の優先は URL指定 > 前回保存 > サンプル。ライブ検出成功時は検出結果で上書きされ保存値も更新。
                未検出の間は30秒間隔で検出を試み、検出済みの後は自動上書きしない（再検出を押した場合を除く）。 */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[11px] text-zinc-300 leading-relaxed space-y-1">
              <p>
                <strong className="text-amber-200">保存先と更新：</strong>
                対面（自分／敵JG）と各レーン顔ぶれは、この端末のブラウザ内に保存されます（サーバーには保存されません）。
                保存ボタンはなく、選んだ瞬間に自動保存され、次回この画面を開いたときにその内容を表示します。
              </p>
              <p>
                <strong className="text-amber-200">優先関係：</strong>
                URLで対面が指定されている場合はそれを最優先し、指定がなければ前回保存した対面を表示します（未設定の場合は空のまま待機します）。
                進行中の試合が自動検出されると、対面・レーン顔ぶれとも検出結果で上書きされ、保存値も検出結果に更新されます。
                未検出の間は30秒ごとに検出を試みるため、その間に手動で選んでも、試合が見つかった時点で検出結果に置き換わります。
                検出済みの後は自動では上書きしません（「再検出」を押して見つかった場合は置き換わります）。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-amber-700/50 bg-amber-950/20 p-2.5">
                <label className="text-[11px] font-black text-amber-200 block mb-1">
                  🌲 あなた（自分ジャングラー）
                </label>
                <ChampSelect
                  value={myChamp}
                  onChange={(v) => {
                    if (!v) return;
                    setMyChamp(v);
                    setMatchupSource('manual');
                  }}
                  placeholder="自分のJGを検索"
                  ariaLabel="自分のジャングラーを選ぶ"
                />
              </div>
              <div className="rounded-xl border border-rose-700/50 bg-rose-950/20 p-2.5">
                <label className="text-[11px] font-black text-rose-200 block mb-1">
                  ⚔️ 相手（敵ジャングラー）
                </label>
                <ChampSelect
                  value={enemyChamp}
                  onChange={(v) => {
                    if (!v) return;
                    setEnemyChamp(v);
                    setMatchupSource('manual');
                  }}
                  placeholder="敵のJGを検索"
                  ariaLabel="敵のジャングラーを選ぶ"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-stone-100 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 block">
                レーン顔ぶれ（味方 vs 敵）
              </span>
              <p className="text-[11px] text-zinc-400">
                通常は入力不要です（ライブ自動検出・前回値で自動表示）。直したい時だけ、日本語名で検索して選んでください。変更は次回表示用に自動保存されます。
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['TOP', 'MID'] as const).map((lKey) => (
                  <div key={lKey} className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1.5">
                    <span className="text-[10px] font-black text-zinc-300">{lKey}</span>
                    <ChampSelect
                      value={laners[lKey].ally}
                      onChange={(v) =>
                        updateLaners((prev) => ({ ...prev, [lKey]: { ...prev[lKey], ally: v } }))
                      }
                      placeholder="味方"
                    />
                    <span className="text-[10px] text-stone-400 font-bold block text-center">vs</span>
                    <ChampSelect
                      value={laners[lKey].enemy}
                      onChange={(v) =>
                        updateLaners((prev) => ({ ...prev, [lKey]: { ...prev[lKey], enemy: v } }))
                      }
                      placeholder="敵"
                    />
                  </div>
                ))}
                <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1.5">
                  <span className="text-[10px] font-black text-zinc-300">BOT (ADC + SUP)</span>
                  <ChampSelect
                    value={laners.BOT.ally}
                    onChange={(v) => updateLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, ally: v } }))}
                    placeholder="味方ADC"
                  />
                  <ChampSelect
                    value={laners.BOT.allySup}
                    onChange={(v) => updateLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, allySup: v } }))}
                    placeholder="味方SUP"
                  />
                  <span className="text-[10px] text-stone-400 font-bold block text-center">vs</span>
                  <ChampSelect
                    value={laners.BOT.enemy}
                    onChange={(v) => updateLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, enemy: v } }))}
                    placeholder="敵ADC"
                  />
                  <ChampSelect
                    value={laners.BOT.enemySup}
                    onChange={(v) => updateLaners((prev) => ({ ...prev, BOT: { ...prev.BOT, enemySup: v } }))}
                    placeholder="敵SUP"
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 🎯 今の課題（試合前表示は課題1つだけ：coach_missions に一本化） */}
        {(detectedRiotId || riotId) && (detectedRiotId || riotId).includes('#') ? (
          <MissionCard riotId={detectedRiotId || riotId} />
        ) : (
          <InsightTipBanner />
        )}

        {/* 2. 対面の要点（最重要3点） */}
        {hasMatchup && (
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-zinc-100 flex items-center gap-1.5 uppercase tracking-wider">
              <Target className="w-4 h-4 text-amber-500" />
              <span>① 対面の要点（最重要3点）</span>
            </h2>
            <Link
              href={`/?c=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}&t=matchup`}
              className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5"
            >
              <span>対面の詳しい対策を読む ↗</span>
            </Link>
          </div>

          {/* SPEC 73-21: 要点の出典（登録済み対面メモ優先→敵JGプロファイル・キャラ詳細。統計ではない） */}
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            出典：登録済みの対面メモを優先し、足りない分は敵JGのプロファイル（対面法則・急所）と自／敵キャラの詳細データ（強み・弱み）から補っています。
            対面固有の登録が無い場合は一般的な注意文です。あなたの試合統計から作った要点ではありません。
            下の「あなたのメモ」は、試合後の振り返りであなた自身が残した対面メモです。
          </p>
          <div className="space-y-1.5">
            {matchupPoints.map((point, i) => (
              <div
                key={i}
                className="flex items-start gap-2 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 text-xs text-zinc-200 font-medium leading-relaxed"
              >
                <span className="w-4 h-4 rounded-full bg-amber-950/350 text-stone-950 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  {i + 1}
                </span>
                <p className="flex-1">{localizeCoachText(point)}</p>
              </div>
            ))}
          </div>

          {/* SPEC 27: 本人が試合後の自動振り返りから残した対面メモ（汎用要点3点とは区別表示・無ければ非表示） */}
          {personalMemos.length > 0 && (
            <div className="pt-2 border-t border-stone-100 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-amber-200 flex items-center gap-1">
                  <span>📝 あなたのメモ</span>
                </span>
                <span className="text-[10px] font-bold text-stone-400">
                  最新{personalMemos.length}件
                </span>
              </div>
              {personalMemos.map((m, idx) => (
                <div
                  key={`${m.date}-${idx}`}
                  className="bg-amber-950/35/80 border border-amber-700/60/80 rounded-xl p-2.5 text-xs text-amber-200 leading-relaxed space-y-0.5"
                >
                  <div className="text-[10px] font-bold text-amber-300">{m.date}</div>
                  <p className="font-bold whitespace-pre-wrap">{localizeCoachText(m.text)}</p>
                </div>
              ))}
            </div>
          )}
        </section>
        )}

        {/* 3. 序盤プラン（初動3分・クリア方針） */}
        {hasMatchup && (
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-zinc-100 flex items-center gap-1.5 uppercase tracking-wider">
              <Compass className="w-4 h-4 text-amber-500" />
              <span>② 序盤プラン（最初のクリア方針）</span>
              {/* SPEC 67 #69: 断定に見えないよう「目安」であることを見出しに明示 */}
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700 normal-case tracking-normal">
                目安
              </span>
            </h2>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-zinc-800/80 text-zinc-300 border border-zinc-800">
              {earlyPlan.badge}
            </span>
          </div>

          <p className="text-xs text-zinc-300 leading-relaxed font-bold bg-amber-950/35/60 p-2.5 rounded-xl border border-amber-800/60/60">
            💡 {earlyPlan.summary}
          </p>

          {/* SPEC 67 #69: 何をもとにした判断かを1行で示す（根拠が無い場合は一般的な目安と明示） */}
          <p className="text-[11px] text-zinc-400 leading-relaxed">{earlyPlan.basis}</p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            {earlyPlan.steps.map((st, idx) => (
              <div
                key={idx}
                className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1"
              >
                <span className="font-bold text-[10px] text-amber-400 block">
                  手順 {idx + 1}
                </span>
                <p className="text-[11px] text-zinc-300 leading-snug font-medium">{st}</p>
              </div>
            ))}
          </div>
        </section>
        )}

        {/* 4. ガンク判断パネル（TOP/MID/BOT） */}
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <div className="flex items-center gap-1.5">
              <Swords className="w-4 h-4 text-amber-500" />
              <h2 className="text-xs font-black text-zinc-100 uppercase tracking-wider">
                ③ ガンク判断パネル（3レーン）
              </h2>
            </div>
            <span className="text-[10px] text-stone-400 font-bold">
              ※推測捏造なし・客観事実のみ
            </span>
          </div>
          {!hasAnyLaner ? (
            <div className="bg-zinc-950 rounded-xl p-4 border border-zinc-800/80 text-xs text-zinc-400 space-y-2">
              <p>
                各レーンの顔ぶれが未設定です。進行中の試合を自動検出するか、右上の「手動設定」から各レーンのチャンピオンを選ぶと、ハードCC・移動手段に基づくガンク判断（高／中／低）が表示されます。
              </p>
              <button
                type="button"
                onClick={openManualEditor}
                className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
              >
                手動設定を開く
              </button>
            </div>
          ) : (
          <>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            尺度：<strong className="text-emerald-300">高（狙い目）</strong>＝味方にハードCCあり＆敵に移動手段なし ／{' '}
            <strong className="text-amber-200">中（状況次第）</strong>＝どちらかが欠ける（ウェーブ・HP次第） ／{' '}
            <strong className="text-rose-300">低（危険）</strong>＝味方ハードCCなし＆敵に移動手段あり。
            出典はスキル説明から機械分類したCC・移動手段の辞書で、相性勝率は使っていません。辞書に無いキャラは「未判定」と表示します。
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {gankLanes.map((g) => {
              const badgeClass =
                g.status === '狙い目'
                  ? 'bg-emerald-950/35 text-emerald-300 border-emerald-700/60'
                  : g.status === '危険'
                  ? 'bg-rose-950/35 text-rose-300 border-rose-700/60'
                  : g.status === '普通'
                  ? 'bg-amber-950/35 text-amber-200 border-amber-700/60'
                  : 'bg-zinc-800/80 text-zinc-400 border-zinc-700';

              // SPEC 56: 優先度と成功しやすさの二重バッジを1つに統合
              const gankUnifiedLabel =
                g.status === '狙い目'
                  ? '優先度：高（狙い目）'
                  : g.status === '危険'
                  ? '優先度：低（危険）'
                  : g.status === '普通'
                  ? '優先度：中（状況次第）'
                  : '優先度：未判定';

              return (
                <div
                  key={g.lane}
                  className="bg-zinc-950 rounded-xl p-3 border border-zinc-800/80 flex flex-col justify-between space-y-2"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1 flex-wrap">
                      <span className="text-xs font-black text-zinc-200">{g.laneLabel}</span>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${badgeClass}`}>
                        {gankUnifiedLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-300 py-1">
                      <span className="text-emerald-300 truncate">
                        {(g.allyChamps.length > 0 ? g.allyChamps : [g.allyChamp])
                          .map(getChampionJaName)
                          .join('＋')}
                      </span>
                      <span className="text-stone-300 text-[10px] shrink-0">vs</span>
                      <span className="text-rose-300 truncate">
                        {(g.enemyChamps.length > 0 ? g.enemyChamps : [g.enemyChamp])
                          .map(getChampionJaName)
                          .join('＋')}
                      </span>
                    </div>

                    <p className="text-[11px] text-zinc-400 leading-relaxed font-medium bg-zinc-900 p-2 rounded-lg border border-zinc-800/60">
                      {g.reason}
                    </p>
                  </div>

                  {g.status === 'データ不足（未判定）' && (
                    <div className="pt-1.5 border-t border-zinc-800/60 text-[9px] text-zinc-400 font-medium space-y-0.5">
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
          </>
          )}
        </section>

        {/* 30秒版の密度を守るため、詳細3節（警戒・ビルド・関連資料）は折りたたむ */}
        {hasMatchup && (
        <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <summary className="cursor-pointer px-4 py-3 text-xs font-black text-zinc-200 flex items-center justify-between select-none">
            <span>④ 詳しく見る（敵JG警戒タイミング・自分のビルド・関連資料）</span>
            <span className="text-[10px] text-zinc-400 font-normal">クリックで開閉</span>
          </summary>
          <div className="px-3 pb-3 sm:px-4 sm:pb-4 space-y-4">
          {/* SPEC 73-21: 詳細3節の出典 */}
          <p className="text-[11px] text-zinc-400 leading-relaxed pt-3">
            出典：警戒タイミングとビルド・ルーンは登録済みのキャラ詳細データ（実測ビルドがある場合はそちらを優先）、関連資料は攻略メモの保管庫に登録された記事・動画です。
          </p>
        {/* 5. 敵JGの警戒タイミング */}
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-zinc-100 flex items-center gap-1.5 uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4 text-rose-500" />
              <span>敵JGの警戒タイミング ＆ 主要スキル</span>
            </h2>
            <span className="text-[10px] font-bold text-zinc-400">
              インベード警戒: <strong className="text-rose-400">{enemyAlert.invadeRisk}</strong>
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
                  className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 text-[11px] text-zinc-300 font-medium leading-relaxed"
                >
                  {localizeCoachText(sp)}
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
                    className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 text-[11px] text-zinc-300 font-medium leading-relaxed"
                  >
                    {localizeCoachText(sk)}
                  </div>
                ))
              ) : (
                <div className="text-[11px] text-stone-400 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70">
                  スキルCD登録なし
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 6. 自分のビルド・ルーン要点 */}
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-zinc-100 flex items-center gap-1.5 uppercase tracking-wider">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>自分のビルド・ルーン要点</span>
            </h2>
            <span className="text-[10px] font-bold text-zinc-400">
              スキル上げ: <strong className="text-zinc-200">{myBuild.skillOrder}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">1st コア目標</span>
              <span className="text-xs font-black text-amber-200 block">{myBuild.firstCore}</span>
            </div>

            <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">主要コア</span>
              <span className="text-xs font-bold text-zinc-300 block leading-snug">
                {myBuild.coreItems.join(' → ') || '標準ビルド'}
              </span>
            </div>

            <div className="bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 space-y-1">
              <span className="text-[10px] font-bold text-stone-400 block">キーストーン</span>
              <span className="text-xs font-black text-zinc-200 block leading-snug">{myBuild.runes}</span>
            </div>
          </div>
        </section>

        {/* 7. 攻略メモの保管庫の関連資料：この対面の記事・動画 */}
        <section className="bg-zinc-900 rounded-2xl p-4 border border-zinc-800 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between border-b border-stone-100 pb-2">
            <h2 className="text-xs font-black text-zinc-100 flex items-center gap-1.5 tracking-wider">
              <BookOpen className="w-4 h-4 text-amber-500" />
              <span>攻略メモの保管庫の関連資料（{getChampionJaName(myChamp)} vs {getChampionJaName(enemyChamp)}）</span>
            </h2>
            <Link
              href={`/library?q=${encodeURIComponent(enemyChamp)}`}
              className="text-[10px] text-amber-400 hover:text-amber-300 font-bold"
            >
              攻略メモの保管庫で探す ↗
            </Link>
          </div>

          {relatedIntel.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {relatedIntel.map((item) => {
                const stageBadgeClass =
                  item.matchStage === 'pair'
                    ? 'bg-emerald-950/35 text-emerald-300 border-emerald-800/60'
                    : item.matchStage === 'enemy'
                    ? 'bg-rose-950/35 text-rose-300 border-rose-800/60'
                    : 'bg-amber-950/35 text-amber-300 border-amber-800/60';
                return (
                  <a
                    key={`${item.type}-${item.id}`}
                    href={item.url || `/library?id=${item.id}`}
                    target={item.type === 'video' ? '_blank' : undefined}
                    rel={item.type === 'video' ? 'noopener noreferrer' : undefined}
                    className="bg-zinc-950 hover:bg-zinc-800/80 p-2.5 rounded-xl border border-zinc-800/70 transition flex flex-col justify-between gap-1 group"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-black text-amber-600">
                        {item.type === 'video' ? '🎬 動画' : '📘 記事'}
                      </span>
                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${stageBadgeClass}`}>
                        {item.stageLabel}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-zinc-200 group-hover:text-amber-600 line-clamp-2 leading-snug">
                      {localizeCoachText(item.title)}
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
            <div className="text-xs text-zinc-400 bg-zinc-950 p-3 rounded-xl border border-zinc-800/70">
              この対面の攻略メモの保管庫記事・動画は未登録です。
            </div>
          )}
        </section>

          </div>
        </details>
        )}

        {/* SPEC 54 + 複数Riot ID対応: Riot ID 入力欄を本文下の折りたたみへ配置（未登録時のみ既定で開く） */}
        <details
          id="pregame-riot-id-settings"
          open={riotIdLoaded && scanRiotIds.length === 0}
          className={`rounded-2xl p-3 sm:p-3.5 border shadow-xs ${
            riotIdLoaded && scanRiotIds.length === 0
              ? 'bg-amber-950/40 border-amber-600/60'
              : 'bg-zinc-900 border-zinc-800'
          }`}
        >
          <summary className="cursor-pointer text-xs font-black text-zinc-200 flex items-center justify-between select-none">
            <span className="flex items-center gap-1.5 flex-wrap">
              <Search className="w-3.5 h-3.5 text-amber-400" />
              <span>
                ライブ試合の自動検出用 Riot ID 設定
                {scanRiotIds.length > 0
                  ? `（登録中: ${riotId || scanRiotIds[0]}${scanRiotIds.length > 1 ? ` 他${scanRiotIds.length - 1}件` : ''}）`
                  : '（未登録）'}
              </span>
            </span>
            <span className="text-[10px] text-zinc-400 font-normal shrink-0">クリックで開閉</span>
          </summary>
          <div className="pt-3 space-y-3">
            {/* メイン Riot ID */}
            <div className="space-y-1.5">
              <label htmlFor="pregame-riot-id" className="text-[11px] font-black text-amber-200 block">
                メイン Riot ID（ミッション・振り返りの基準）
              </label>
              <form onSubmit={handleSaveRiotId} className="flex flex-col sm:flex-row sm:items-center gap-2">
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
                  className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={autoDetecting}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition shrink-0 cursor-pointer disabled:opacity-50 ${
                    riotId && riotIdDraft.trim() === riotId
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {autoDetecting ? '検出中...' : riotId && riotIdDraft.trim() === riotId ? '再検出' : 'メインを保存して検出'}
                </button>
              </form>
              {riotIdError && (
                <p className="text-[11px] font-bold text-rose-400">{riotIdError}</p>
              )}
            </div>

            {/* サブアカウント（複数 Riot ID） */}
            <div className="pt-2.5 border-t border-zinc-800 space-y-2">
              <span className="text-[11px] font-black text-zinc-200 block">
                サブアカウント（複数登録すると、どれか1つでも試合中なら自動検出します）
              </span>

              {subRiotIds.length > 0 && (
                <ul className="space-y-1.5">
                  {subRiotIds.map((subId) => (
                    <li
                      key={subId}
                      className="flex items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs"
                    >
                      <span className="font-bold text-zinc-200 truncate">
                        {subId}
                        {detectedRiotId && detectedRiotId.toLowerCase() === subId.toLowerCase() && (
                          <span className="ml-2 text-[10px] font-black text-emerald-400">● 試合検出中</span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePromoteSubRiotId(subId)}
                          className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-300 text-[10px] font-bold border border-zinc-700 cursor-pointer"
                          title="このアカウントをメイン Riot ID に切り替える"
                        >
                          メインにする
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSubRiotId(subId)}
                          aria-label={`${subId} を削除`}
                          className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/60 text-zinc-400 hover:text-rose-300 border border-zinc-800 cursor-pointer"
                          title="削除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handleAddSubRiotId} className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label htmlFor="pregame-sub-riot-id" className="sr-only">
                  サブ Riot ID を追加
                </label>
                <input
                  id="pregame-sub-riot-id"
                  type="text"
                  value={subRiotIdDraft}
                  onChange={(e) => {
                    setSubRiotIdDraft(e.target.value);
                    if (subRiotIdError) setSubRiotIdError(null);
                  }}
                  placeholder="サブ垢を追加（例: SubAcc#JP1）"
                  className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={autoDetecting}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-black border border-zinc-700 transition shrink-0 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>サブを追加</span>
                </button>
              </form>
              {subRiotIdError && (
                <p className="text-[11px] font-bold text-rose-400">{subRiotIdError}</p>
              )}
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              保存先：この端末のブラウザとプロフィール設定（サーバーへ同期）に保存され、次回以降の自動検出に使われます。
              複数登録している場合、メイン→サブの順にチェックして最初に進行中の試合が見つかったアカウントを表示します。
            </p>
          </div>
        </details>
      </main>
    </div>
  );
}
