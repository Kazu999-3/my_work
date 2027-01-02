'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Shield, Sparkles, AlertTriangle, CheckCircle2, Swords, Target, BookOpen, ChevronDown, ChevronUp, RefreshCw
} from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { localizeCoachText } from '@/lib/localizeCoachText';
import EarlyJunglePathingCard from './EarlyJunglePathingCard';
import CoachFreeQuestionCard from './CoachFreeQuestionCard';
import ChampSelect, { getPrimaryLaneKey } from './ChampSelect';
import ChampionSkillsStrip from './ChampionSkillsStrip';
import { buildPregameLaneObjectiveBriefing } from '@/lib/lanePriorityCalculator';
import { suggestPregameMissionFromWeaknesses } from '@/lib/missionLoop';
import KnowledgeCardStrip from '@/components/KnowledgeCardStrip';
import {
  applyKnowledgeCardFeedback,
  fetchKnowledgeCardsCached,
  loadKnowledgeCardsFromStorage,
  postKnowledgeCardFeedback,
  queryPreGameCards,
  saveKnowledgeCardsToStorage,
  type KnowledgeCard,
  type KnowledgeFeedbackType,
} from '@/lib/knowledgeCard';

// SPEC 54: Phase英語ラベルを日本語化
function formatPhaseLabel(raw: string): string {
  const s = (raw || '').trim();
  if (/phase\s*1/i.test(s)) return s.replace(/phase\s*1/i, '序盤');
  if (/phase\s*2/i.test(s)) return s.replace(/phase\s*2/i, '中盤');
  if (/phase\s*3/i.test(s)) return s.replace(/phase\s*3/i, '終盤');
  return s;
}

// SPEC 54: 周回/制圧/掌握ラベルに補足を付与
function formatBadgeLabel(raw: string): string {
  const s = (raw || '').trim();
  if (s === '周回') return '周回（ファーム重視）';
  if (s === '制圧') return '制圧（主導権・オブジェクト）';
  if (s === '掌握') return '掌握（集団戦・試合締め）';
  return s;
}

// SPEC 54: 詳細手順を「行動（太字）＋理由（短文）」の2行構成に分割
function splitActionAndReason(text: string): { action: string; reason: string | null } {
  const clean = (text || '').trim();
  if (!clean) return { action: '', reason: null };
  const sentences = clean.split(/(?<=。)\s*/).filter(Boolean);
  if (sentences.length >= 2) {
    return { action: sentences[0], reason: sentences.slice(1).join('') };
  }
  return { action: clean, reason: null };
}

interface Phase {
  phase: string;
  title: string;
  action: string;
  win_trigger: string;
  badge: string;
}

interface RejectedIntel {
  weaknesses: string | null;
  counter_champions: string | null;
  is_enemy_counter: boolean;
  matchup_memo: string | null;
  source_patch: string | null;
  current_patch?: string;
  confidence: string | null;
}

interface BlueprintResponse {
  success: boolean;
  my_champion: string;
  enemy_champion: string;
  lane?: string;
  jungle_clear?: { my: number | null; enemy: number | null };
  blueprint: {
    phases: Phase[];
    phases_are_generic?: boolean;
  };
  rejected_intel?: RejectedIntel;
}

const LANES = [
  { key: 'TOP', label: 'TOP', icon: '🛡️' },
  { key: 'JUNGLE', label: 'JG', icon: '🌲' },
  { key: 'MID', label: 'MID', icon: '⚡' },
  { key: 'ADC', label: 'ADC', icon: '🏹' },
  { key: 'SUP', label: 'SUP', icon: '💖' },
] as const;

export default function MatchupBlueprintCard({
  myChampion: initialMyChampion = '',
  enemyChampion: initialEnemyChampion = '',
  lane: initialLaneProp,
  onMyChampionChange,
  onEnemyChampionChange,
  onLaneChange,
  presetsBar,
}: {
  myChampion?: string;
  enemyChampion?: string;
  lane?: string;
  onMyChampionChange?: (champ: string) => void;
  onEnemyChampionChange?: (champ: string) => void;
  onLaneChange?: (lane: string) => void;
  presetsBar?: React.ReactNode;
}) {
  const [myChamp, setMyChamp] = useState(initialMyChampion);
  const [enemyChamp, setEnemyChamp] = useState(initialEnemyChampion);
  const normalizeBlueprintLane = (l: string) => {
    const up = (l || '').toUpperCase();
    if (up === 'SUPPORT' || up === 'UTILITY') return 'SUP';
    if (up === 'JG') return 'JUNGLE';
    if (up === 'BOT') return 'ADC';
    return up || 'TOP';
  };
  const initialLane =
    initialLaneProp ||
    getPrimaryLaneKey(initialEnemyChampion) ||
    getPrimaryLaneKey(initialMyChampion) ||
    'JUNGLE';
  const [currentLane, setCurrentLane] = useState(() => normalizeBlueprintLane(initialLane));
  const [showAllWeakness, setShowAllWeakness] = useState(false);
  const [data, setData] = useState<BlueprintResponse | null>(null);
  const [loading, setLoading] = useState(false);
  // SPEC 67-95: 取得失敗を「データなし」と混同しないよう、失敗状態を保持してエラー帯＋再試行を出す
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [allKnowledgeCards, setAllKnowledgeCards] = useState<KnowledgeCard[]>([]);

  useEffect(() => {
    setMyChamp(initialMyChampion);
  }, [initialMyChampion]);

  useEffect(() => {
    setEnemyChamp(initialEnemyChampion);
  }, [initialEnemyChampion]);

  useEffect(() => {
    // 親からレーンが明示された場合だけ同期する。未指定時にチャンピオン変更で
    // 本職レーンへ戻すと、手動で変えたレーンが上書きされてしまうため（SPEC 72-78）
    if (initialLaneProp) setCurrentLane(normalizeBlueprintLane(initialLaneProp));
  }, [initialLaneProp]);

  const handleMyChange = (val: string) => {
    setMyChamp(val);
    if (onMyChampionChange) onMyChampionChange(val);
  };

  const handleEnemyChange = (val: string) => {
    setEnemyChamp(val);
    if (onEnemyChampionChange) onEnemyChampionChange(val);
  };

  const handleLaneSelect = (l: string) => {
    setCurrentLane(l);
    if (onLaneChange) onLaneChange(l);
  };

  const hasBothChamps = Boolean(myChamp && enemyChamp);

  useEffect(() => {
    if (!myChamp || !enemyChamp) {
      setLoading(false);
      setData(null);
      setFetchError(null);
      return;
    }
    setLoading(true);
    setFetchError(null);
    let cancelled = false;
    fetch(`/api/lol/matchup-blueprint?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}&lane=${encodeURIComponent(currentLane)}`)
      .then(async (res) => {
        const d = await res.json().catch(() => null);
        if (!res.ok || !d || d.success === false) {
          throw new Error(`対面データの取得に失敗しました（HTTP ${res.status}）`);
        }
        return d;
      })
      .then((d) => {
        if (cancelled) return;
        // レースコンディション防止: 現在の選択チャンプと一致する場合のみ反映。
        // 一致しない応答は無言で捨てず、取得失敗として表示する（SPEC 67-95）
        if (d.my_champion === myChamp && d.enemy_champion === enemyChamp) {
          setData(d);
          setFetchError(null);
        } else {
          setFetchError('取得した対面データが、選択中の対面と一致しませんでした。');
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error(err);
          setFetchError(
            err instanceof Error && err.message
              ? err.message
              : '対面データの取得に失敗しました。通信環境を確認して再試行してください。',
          );
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [myChamp, enemyChamp, currentLane, retryNonce]);

  // SPEC 60: 試合前30秒チェック本接続。他画面と同型に localStorage 即時表示→API取得で置換
  useEffect(() => {
    if (!myChamp) return;
    setAllKnowledgeCards(loadKnowledgeCardsFromStorage());
    let cancelled = false;
    fetchKnowledgeCardsCached(myChamp).then((cards) => {
      if (!cancelled) setAllKnowledgeCards(cards);
    });
    return () => { cancelled = true; };
  }, [myChamp]);

  const handleKnowledgeFeedback = (cardId: string, feedbackType: KnowledgeFeedbackType) => {
    const next = allKnowledgeCards.map((c) =>
      c.id === cardId ? applyKnowledgeCardFeedback(c, feedbackType) : c
    );
    setAllKnowledgeCards(next);
    saveKnowledgeCardsToStorage(next);
    postKnowledgeCardFeedback(cardId, feedbackType);
  };

  // 選択中の対面・レーンと一致する取得結果だけを結論として表示する。
  // 対面を変えた直後の旧データや、取得失敗時の空データを結論として出さない（SPEC 67-95）
  const dataMatchesSelection =
    !!data &&
    data.my_champion === myChamp &&
    data.enemy_champion === enemyChamp &&
    (!data.lane || normalizeBlueprintLane(data.lane) === currentLane);
  const isJungleLane = currentLane === 'JUNGLE';
  const laneLabel = isJungleLane ? 'JG' : currentLane;

  const blueprint: { phases: Phase[]; phases_are_generic?: boolean } = data?.blueprint || { phases: [] };
  const rejected = data?.rejected_intel;
  const briefing = buildPregameLaneObjectiveBriefing({
    myChampion: myChamp,
    enemyChampion: enemyChamp,
    lane: currentLane,
  });
  const missionSuggestion = suggestPregameMissionFromWeaknesses({
    recentMetrics: [],
    role: currentLane,
  });
  // 警戒ポイント要約（旧・対面対策カード）。JGは結論内の警戒ボックス、JG以外は
  // 旧「対面JG傾向」ボックスの位置にレーン向け警戒として出す（SPEC 67-92/93）
  const cautionSummary = rejected?.matchup_memo
    ? localizeCoachText(rejected.matchup_memo)
    : rejected?.weaknesses
    ? localizeCoachText(rejected.weaknesses)
    : null;

  // SPEC 67-91/92: 読む順（①対面を選ぶ→②結論→③AIコーチへ質問）と配置を一致させる。
  // 旧3層（試合前の要点まとめ／対面対策カード／結論3点）は②の統合結論カード1枚に集約し、
  // 重複していた「勝ち筋」（結論3点・序盤の勝ち条件と同一文）だけを落とす。
  return (
    <div className="space-y-4">
      {/* ① 対面セレクター ＆ 定番対面 */}
      {/* SPEC 72-98: 自キャラ（琥珀・左）と相手（赤・右）をパネル・バッジ・色で分け、
          どちらが自分かを取り違えにくくする。保存値・判定は従来どおり。 */}
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 sm:gap-3">
          {/* あなた（自キャラ） */}
          <div className="min-w-0 rounded-2xl border-2 border-amber-500/60 bg-amber-950/25 p-2.5 sm:p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-zinc-950 text-[10px] font-black shrink-0">あなた</span>
              <span className="text-[11px] font-black text-amber-200">自キャラ</span>
              {myChamp && (
                <Link
                  href={`/?c=${encodeURIComponent(myChamp)}`}
                  className="ml-auto text-[10px] text-amber-400 hover:text-amber-300 font-bold whitespace-nowrap"
                  title={`${getChampionJaName(myChamp)}のチャンピオン辞典を開く`}
                >
                  辞典
                </Link>
              )}
            </div>
            <div className="flex items-center gap-2 min-w-0">
              {myChamp ? (
                <img
                  src={getChampIcon(myChamp)}
                  alt={getChampionJaName(myChamp)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border-2 border-amber-500 shadow shrink-0"
                />
              ) : (
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border-2 border-dashed border-amber-500/50 bg-zinc-950 flex items-center justify-center text-xs font-black text-amber-400/70 shrink-0">
                  ?
                </div>
              )}
              <span className="text-sm font-black text-amber-100 truncate">
                {myChamp ? getChampionJaName(myChamp) : '未選択'}
              </span>
            </div>
            <ChampSelect
              value={myChamp}
              onChange={(v) => v && handleMyChange(v)}
              placeholder="キャラを検索"
              ariaLabel="自分のキャラクターを選ぶ"
              className="!p-1.5 !rounded-lg !text-xs !font-bold !text-amber-300 !border-amber-700/60"
            />
          </div>

          <div className="self-center">
            <span className="flex w-8 h-8 items-center justify-center rounded-full border border-zinc-700 bg-zinc-950 text-[11px] font-black text-zinc-300">
              VS
            </span>
          </div>

          {/* 相手（敵キャラ） */}
          <div className="min-w-0 rounded-2xl border-2 border-rose-500/60 bg-rose-950/25 p-2.5 sm:p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="px-1.5 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-black shrink-0">相手</span>
              <span className="text-[11px] font-black text-rose-200">敵キャラ</span>
              {enemyChamp && (
                <Link
                  href={`/?c=${encodeURIComponent(enemyChamp)}`}
                  className="ml-auto text-[10px] text-rose-300 hover:text-rose-200 font-bold whitespace-nowrap"
                  title={`${getChampionJaName(enemyChamp)}のチャンピオン辞典を開く`}
                >
                  辞典
                </Link>
              )}
            </div>
            <div className="flex items-center gap-2 min-w-0">
              {enemyChamp ? (
                <img
                  src={getChampIcon(enemyChamp)}
                  alt={getChampionJaName(enemyChamp)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border-2 border-rose-500 shadow shrink-0"
                />
              ) : (
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border-2 border-dashed border-rose-500/50 bg-zinc-950 flex items-center justify-center text-xs font-black text-rose-400/70 shrink-0">
                  ?
                </div>
              )}
              <span className="text-sm font-black text-rose-100 truncate">
                {enemyChamp ? getChampionJaName(enemyChamp) : '未選択'}
              </span>
            </div>
            <ChampSelect
              value={enemyChamp}
              onChange={(v) => v && handleEnemyChange(v)}
              placeholder="キャラを検索"
              ariaLabel="相手のキャラクターを選ぶ"
              className="!p-1.5 !rounded-lg !text-xs !font-bold !text-rose-300 !border-rose-700/60"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold text-zinc-400 shrink-0">レーン：</span>
          {/* レーン選択ボタングループ */}
          <div className="flex flex-nowrap overflow-x-auto items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
            {LANES.map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => handleLaneSelect(l.key)}
                className={`px-1.5 sm:px-2 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                  currentLane === l.key
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/60 shadow-xs'
                    : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
                }`}
                title={`${l.label}レーンの方針に切り替え`}
              >
                <span>{l.icon}</span>
                <span>{l.label}</span>
              </button>
            ))}
          </div>

          {myChamp && enemyChamp && (
            <Link
              href={`/?c=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}`}
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-xs font-bold transition"
              title="チャンピオン辞典でこの対面のスキル詳細・直接比較を開く"
            >
              <BookOpen size={14} />
              <span>チャンピオン辞典で比較</span>
            </Link>
          )}
        </div>

        {/* SPEC 54: 定番対面を入力欄直下へ配置 */}
        {presetsBar}
      </div>

      {/* 未選択時の待機ガイド */}
      {!hasBothChamps && (
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 text-center space-y-2">
          <p className="text-sm font-black text-zinc-100">
            自分と相手のチャンピオンを選ぶと対策が表示されます
          </p>
          <p className="text-xs text-zinc-400">
            上の欄から自キャラと相手キャラを検索して選ぶか、上の「定番対面」ボタンから選んでください。
          </p>
        </div>
      )}

      {/* SPEC 67-95: 取得失敗のエラー帯＋再試行（本当にデータが無い場合と表示を分ける） */}
      {fetchError && !loading && (
        <div
          role="alert"
          className="px-4 py-3 rounded-2xl bg-rose-950/60 border-2 border-rose-700/70 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"
        >
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          <span className="text-rose-200">
            <strong className="font-black">対面データの取得に失敗しました。</strong>
            {fetchError}
            {dataMatchesSelection
              ? ' 下に表示している結論は、前回取得できた内容です。'
              : ' データが無いわけではないため、結論は表示していません。'}
          </span>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="ml-auto px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/60 text-rose-200 font-black flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            再試行
          </button>
        </div>
      )}

      {/* 取得中（選択に一致するデータがまだ無い場合のみ。対面選択は上に残す） */}
      {loading && !dataMatchesSelection && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 animate-pulse space-y-4" role="status">
          <div className="text-xs text-zinc-400">対面データを取得中…</div>
          <div className="h-20 bg-zinc-950 rounded-xl"></div>
          <div className="h-32 bg-zinc-950 rounded-xl"></div>
        </div>
      )}
      {loading && dataMatchesSelection && (
        <div className="text-[11px] text-zinc-400" role="status">対面データを再取得中…（表示中は前回取得分）</div>
      )}

      {/* ② 統合結論カード（旧: 試合前の要点まとめ＋対面対策カード＋結論3点） */}
      {dataMatchesSelection && (
        <div className="p-5 rounded-2xl bg-slate-900/95 border-2 border-amber-500/50 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Swords className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-black text-white">
                結論（{laneLabel}: {getChampionJaName(myChamp)} vs {getChampionJaName(enemyChamp)} 対策）
              </h3>
              <span
                className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                  rejected?.is_enemy_counter
                    ? 'bg-rose-950/70 text-rose-300 border-rose-700/70'
                    : rejected?.counter_champions
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                    : 'bg-zinc-950 text-zinc-400 border-zinc-700'
                }`}
              >
                {rejected?.is_enemy_counter
                  ? '相性: 不利・要警戒'
                  : rejected?.counter_champions
                  ? '相性: 標準'
                  : '相性: データなし'}
              </span>
              {blueprint.phases_are_generic ? (
                <span className="text-[10px] text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">
                  {laneLabel}共通フロー
                </span>
              ) : (
                <span className="text-[11px] text-amber-300 font-bold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60">
                  {getChampionJaName(enemyChamp)} 専用対策
                </span>
              )}
            </div>
            <span className="text-xs text-slate-400">要点・結論3点・警戒をここに集約（詳細は下の折りたたみ）</span>
          </div>
          {/* SPEC 73-22: 結論の根拠（登録済み対面データと定型方針。直近試合の統計ではない） */}
          <p className="text-[11px] text-slate-400 leading-relaxed">
            根拠：結論3点・相性・警戒は登録済みの対面データ{rejected?.source_patch ? `（出典パッチ ${rejected.source_patch}）` : ''}{blueprint.phases_are_generic ? 'とレーン共通フロー' : ''}、
            狙うオブジェクトはレーン別の定型方針をもとにしています。あなたの直近試合の統計から作った結論ではありません。
            {rejected?.confidence ? `登録データの確度表示：${rejected.confidence}。` : ''}
          </p>

          {/* 要点3ボックス（狙うオブジェクト・ミッション提案・警戒） */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-700/60 space-y-1">
              <div className="text-[11px] font-bold text-emerald-300">狙うオブジェクト</div>
              <div className="text-sm font-black text-white leading-snug">{briefing.objectivePriority}</div>
              <div className="text-xs text-slate-300">{briefing.lanePriorityVerdict}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-700/60 space-y-1">
              <div className="text-[11px] font-bold text-amber-300">今戦のミッション提案</div>
              <div className="text-sm font-black text-white leading-snug">
                {missionSuggestion.hasData && missionSuggestion.label && missionSuggestion.target != null
                  ? `${missionSuggestion.label} ${missionSuggestion.target}`
                  : missionSuggestion.evidenceLine}
              </div>
              <div className="text-xs text-slate-300">{missionSuggestion.actionRule}</div>
            </div>
            {/* SPEC 67-93: JG専用の「対面JG傾向・敵JG周回目安」はJGレーンの時だけ。
                JG以外はそのレーンの対面警戒点に切り替える */}
            {isJungleLane ? (
              <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-700/60 space-y-1">
                <div className="text-[11px] font-bold text-rose-300">対面JG傾向・警戒点</div>
                <div className="text-sm font-black text-white leading-snug">
                  {rejected?.is_enemy_counter ? '不利マッチアップ（序盤警戒）' : '標準〜有利マッチアップ'}
                </div>
                <div className="text-xs text-slate-300">
                  {data?.jungle_clear?.enemy != null
                    ? `敵JG周回目安: ${data.jungle_clear.enemy}秒`
                    : '周回速度データなし'}
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-700/60 space-y-1">
                <div className="text-[11px] font-bold text-rose-300">対面の警戒点（{laneLabel}）</div>
                <div className="text-sm font-black text-white leading-snug">
                  {rejected?.is_enemy_counter ? '不利マッチアップ（序盤警戒）' : '標準〜有利マッチアップ'}
                </div>
                <div className="text-xs text-slate-300 line-clamp-3">
                  {cautionSummary || '警戒ポイントのデータなし'}
                </div>
              </div>
            )}
          </div>

          {/* 結論3点（1行×3フェーズ）。取得成功で空の場合は「データなし」と明示する */}
          {blueprint.phases.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {blueprint.phases.map((p) => {
                const cleanText = (t: string) =>
                  t
                    .replace(/[（(][A-Za-z][A-Za-z0-9'\s.-]{1,20}[）)]/g, '')
                    .replace(/^[・、。,\s]+/, '')
                    .replace(/^(また、|さらに、|そして、|で、|を、)/, '')
                    .trim();
                return (
                <div
                  key={p.phase}
                  className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold text-amber-400 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-900/40">
                      {formatPhaseLabel(p.phase)}
                    </span>
                    <span className="text-[10px] font-bold text-zinc-400">{formatBadgeLabel(p.badge)}</span>
                  </div>
                  <h4 className="text-xs font-black text-white leading-snug">{localizeCoachText(cleanText(p.title))}</h4>
                  <p className="text-[11px] text-emerald-400 leading-snug">
                    <CheckCircle2 className="w-3 h-3 inline mr-1 -mt-0.5" />
                    {localizeCoachText(cleanText(p.win_trigger))}
                  </p>
                </div>
                );
              })}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/90 text-[11px] text-zinc-400">
              この対面の結論3点データはまだありません（取得自体は成功しています）。
            </div>
          )}

          {/* 旧・対面対策カードの残り（序盤の立ち回り指針／警戒ポイント）。
              「勝ち筋」は上の結論3点・序盤の勝ち条件と同一文のため重複として削除。
              警戒ポイントはJG以外のレーンでは上の警戒ボックスに表示済みのため、ここではJGのみ */}
          <div className={`grid grid-cols-1 ${isJungleLane ? 'md:grid-cols-2' : ''} gap-2.5 text-xs`}>
            <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1">
              <span className="text-[10px] font-bold text-amber-400 block">序盤の立ち回り指針</span>
              <p className="text-[11px] text-zinc-200 leading-relaxed line-clamp-3">
                {blueprint.phases?.[0]?.action
                  ? localizeCoachText(splitActionAndReason(blueprint.phases[0].action).action)
                  : 'データなし'}
              </p>
            </div>
            {isJungleLane && (
              <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1">
                <span className="text-[10px] font-bold text-rose-400 block">警戒ポイント・弱み</span>
                <p className="text-[11px] text-zinc-200 leading-relaxed line-clamp-3">
                  {cautionSummary || 'データなし'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ③ AIコーチへ質問（対面選択後） */}
      {hasBothChamps && (
        <CoachFreeQuestionCard
          myChampion={myChamp}
          enemyChampion={enemyChamp}
          lane={currentLane}
        />
      )}

      {/* Knowledge Card 試合前30秒チェック（0件時は非表示） */}
      {myChamp && (
        <KnowledgeCardStrip
          title="⚡ 試合前30秒チェック（Knowledge Card）"
          cards={queryPreGameCards(allKnowledgeCards, {
            championId: myChamp,
            enemyChampionId: enemyChamp || null,
          })}
          onFeedback={handleKnowledgeFeedback}
        />
      )}

      {/* 対面チャンピオンスキル一覧（comaneci LoLOverlay参考） */}
      {enemyChamp && (
        <ChampionSkillsStrip championId={enemyChamp} label="対面スキル一覧" />
      )}

      {/* 詳細（序盤〜終盤の長文手順・初動プラン・弱みメモ）は折りたたみ */}
      {dataMatchesSelection && (
        <details className="rounded-2xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5">
          <summary className="cursor-pointer text-xs font-bold text-amber-300 hover:text-amber-200 select-none">
            序盤〜終盤の詳細手順・初動プラン・弱みメモを開く
          </summary>
          <div className="pt-3 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {blueprint.phases.map((p) => {
                const { action, reason } = splitActionAndReason(localizeCoachText(p.action));
                return (
                <div
                  key={`detail-${p.phase}`}
                  className="p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-1.5"
                >
                  <div className="text-[11px] font-black text-amber-300">{formatPhaseLabel(p.phase)}: {localizeCoachText(p.title)}</div>
                  <p className="text-[11px] font-bold text-zinc-100 leading-relaxed">{action}</p>
                  {reason && (
                    <p className="text-[11px] text-zinc-400 leading-relaxed">{reason}</p>
                  )}
                </div>
                );
              })}
            </div>

            <EarlyJunglePathingCard
              myChampion={myChamp}
              enemyChampion={enemyChamp}
              lane={currentLane}
              myFastestClearSec={data?.jungle_clear?.my ?? null}
              enemyFastestClearSec={data?.jungle_clear?.enemy ?? null}
            />

            {rejected && (rejected.weaknesses || rejected.counter_champions || rejected.matchup_memo) && (
              <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
                  <Shield className="w-4 h-4 text-amber-400" />
                  <h4 className="text-xs font-black text-white">
                    実戦の罠・自陣弱み ＆ 対面特化メモ
                  </h4>
                  {(rejected.current_patch || rejected.source_patch) && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-zinc-800 text-amber-300 border border-zinc-700 ml-auto">
                      パッチ {String(rejected.current_patch || rejected.source_patch).replace(/^1(\d)\./, '2$1.')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {rejected.weaknesses && (
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-400 flex items-center gap-1.5 text-[11px]">
                          <AlertTriangle className="w-3.5 h-3.5" /> {getChampionJaName(myChamp)} の主な弱み・隙
                        </span>
                        {rejected.weaknesses.length > 120 && (
                          <button
                            type="button"
                            onClick={() => setShowAllWeakness((prev) => !prev)}
                            className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5 cursor-pointer"
                          >
                            <span>{showAllWeakness ? '折りたたむ' : '全文表示'}</span>
                            {showAllWeakness ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                        )}
                      </div>
                      <p className={`text-zinc-300 text-[11px] leading-relaxed whitespace-pre-wrap ${showAllWeakness ? '' : 'line-clamp-4'}`}>
                        {localizeCoachText(rejected.weaknesses)}
                      </p>
                    </div>
                  )}

                  {rejected.counter_champions && (
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                      <span className="font-bold text-rose-400 flex items-center gap-1.5 text-[11px]">
                        <Target className="w-3.5 h-3.5" /> 苦手なカウンターチャンピオン
                      </span>
                      <p className="text-zinc-300 text-[11px] leading-relaxed">
                        {localizeCoachText(rejected.counter_champions)}
                      </p>
                      {rejected.is_enemy_counter && (
                        <div className="mt-2 p-2 rounded bg-rose-950/80 border border-rose-800 text-rose-200 text-[10px] font-bold">
                          警戒: 対面の {getChampionJaName(enemyChamp)} は相性的に不利な相手として登録されています
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {rejected.matchup_memo && (
                  <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-800/40 space-y-1 text-xs">
                    <span className="font-bold text-amber-300 flex items-center gap-1.5 text-[11px]">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      対面特化メモ
                    </span>
                    <p className="text-zinc-200 text-[11px] leading-relaxed whitespace-pre-wrap">
                      {localizeCoachText(rejected.matchup_memo)}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
