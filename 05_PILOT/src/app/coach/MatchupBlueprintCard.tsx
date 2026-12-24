'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Shield, Sparkles, AlertTriangle, CheckCircle2, Swords, Target, BookOpen, ChevronDown, ChevronUp
} from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { localizeCoachText } from '@/lib/localizeCoachText';
import EarlyJunglePathingCard from './EarlyJunglePathingCard';
import CoachFreeQuestionCard from './CoachFreeQuestionCard';
import ChampSelect from './ChampSelect';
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
  myChampion: initialMyChampion = 'JarvanIV',
  enemyChampion: initialEnemyChampion = 'LeeSin',
  lane: initialLane = 'TOP',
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
  const [currentLane, setCurrentLane] = useState(() => normalizeBlueprintLane(initialLane));
  const [showAllWeakness, setShowAllWeakness] = useState(false);
  const [data, setData] = useState<BlueprintResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [allKnowledgeCards, setAllKnowledgeCards] = useState<KnowledgeCard[]>([]);

  useEffect(() => {
    if (initialMyChampion) setMyChamp(initialMyChampion);
  }, [initialMyChampion]);

  useEffect(() => {
    if (initialEnemyChampion) setEnemyChamp(initialEnemyChampion);
  }, [initialEnemyChampion]);

  useEffect(() => {
    if (initialLane) setCurrentLane(normalizeBlueprintLane(initialLane));
  }, [initialLane]);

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

  useEffect(() => {
    if (!enemyChamp) return;
    setLoading(true);
    let cancelled = false;
    fetch(`/api/lol/matchup-blueprint?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}&lane=${encodeURIComponent(currentLane)}`)
      .then((res) => res.json())
      .then((d) => {
        if (!cancelled) {
          // レースコンディション防止: 現在の選択チャンプと一致する場合のみ反映
          if (d.my_champion === myChamp && d.enemy_champion === enemyChamp) {
            setData(d);
          }
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error(err);
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [myChamp, enemyChamp, currentLane]);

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

  if (loading && !data) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 animate-pulse space-y-4">
        <div className="h-6 bg-zinc-800 rounded w-1/3"></div>
        <div className="h-20 bg-zinc-950 rounded-xl"></div>
        <div className="h-32 bg-zinc-950 rounded-xl"></div>
      </div>
    );
  }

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

  return (
    <div className="space-y-6">
      {/* 試合前ブリーフィング結論カード（狙うオブジェクト・ミッション提案・対面JG傾向） */}
      <div className="p-5 rounded-2xl bg-slate-900/95 border-2 border-amber-500/50 shadow-lg space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
            試合前ブリーフィング（結論）
          </span>
          <span className="text-xs text-slate-400">結論 → 数値 → 詳細</span>
        </div>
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
        </div>
      </div>
      
      {/* Knowledge Card 試合前30秒チェック（0件時は非表示） */}
      <KnowledgeCardStrip
        title="⚡ 試合前30秒チェック（Knowledge Card）"
        cards={queryPreGameCards(allKnowledgeCards, {
          championId: myChamp,
          enemyChampionId: enemyChamp || null,
        })}
        onFeedback={handleKnowledgeFeedback}
      />

      {/* 1. 対面セレクター ＆ キルライン判定バナー */}
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-5 shadow-lg space-y-3">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full sm:w-auto justify-center sm:justify-start">
            {/* 自分 */}
            <div className="flex items-center gap-2">
              <img
                src={getChampIcon(myChamp)}
                alt={getChampionJaName(myChamp)}
                className="w-10 h-10 rounded-xl object-cover border-2 border-amber-500 shadow shrink-0"
              />
              <div className="w-36 sm:w-40">
                <div className="flex items-center justify-between gap-1 mb-0.5">
                  <span className="text-[10px] text-zinc-400 font-bold tracking-wider block">自チャンピオン</span>
                  {myChamp && (
                    <Link
                      href={`/?c=${encodeURIComponent(myChamp)}`}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5"
                      title={`${getChampionJaName(myChamp)}のチャンピオン辞典を開く`}
                    >
                      チャンピオン辞典
                    </Link>
                  )}
                </div>
                <ChampSelect
                  value={myChamp}
                  onChange={(v) => v && handleMyChange(v)}
                  placeholder="日本語名で検索"
                  className="!p-1.5 !rounded-lg !text-xs !font-bold !text-amber-300"
                />
              </div>
            </div>

            <div className="text-zinc-600 font-black text-base px-0.5">VS</div>

            {/* 敵 */}
            <div className="flex items-center gap-2">
              <img
                src={getChampIcon(enemyChamp)}
                alt={getChampionJaName(enemyChamp)}
                className="w-10 h-10 rounded-xl object-cover border-2 border-rose-500 shadow shrink-0"
              />
              <div className="w-36 sm:w-40">
                <div className="flex items-center justify-between gap-1 mb-0.5">
                  <span className="text-[10px] text-zinc-400 font-bold tracking-wider block">対面相手</span>
                  {enemyChamp && (
                    <Link
                      href={`/?c=${encodeURIComponent(enemyChamp)}`}
                      className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5"
                      title={`${getChampionJaName(enemyChamp)}のチャンピオン辞典を開く`}
                    >
                      チャンピオン辞典
                    </Link>
                  )}
                </div>
                <ChampSelect
                  value={enemyChamp}
                  onChange={(v) => v && handleEnemyChange(v)}
                  placeholder="日本語名で検索"
                  className="!p-1.5 !rounded-lg !text-xs !font-bold !text-rose-300"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* レーン選択ボタングループ */}
            <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
              {LANES.map((l) => (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => handleLaneSelect(l.key)}
                  className={`px-2 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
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
        </div>

        {/* SPEC 54: 定番対面を入力欄直下へ配置 */}
        {presetsBar}
      </div>

      {/* 1.5. 対面対策サマリーカード（Vallheimガイド構成参考：相性・勝ち筋・警戒ポイント） */}
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 shadow-md space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-black text-white">
              対面対策カード（{getChampionJaName(myChamp)} vs {getChampionJaName(enemyChamp)}）
            </h3>
          </div>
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1">
            <span className="text-[10px] font-bold text-emerald-400 block">勝ち筋（Win Condition）</span>
            <p className="text-[11px] text-zinc-200 leading-relaxed">
              {blueprint.phases?.[0]?.win_trigger
                ? localizeCoachText(blueprint.phases[0].win_trigger)
                : 'データなし'}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1">
            <span className="text-[10px] font-bold text-amber-400 block">序盤の立ち回り指針</span>
            <p className="text-[11px] text-zinc-200 leading-relaxed line-clamp-3">
              {blueprint.phases?.[0]?.action
                ? localizeCoachText(splitActionAndReason(blueprint.phases[0].action).action)
                : 'データなし'}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/90 space-y-1">
            <span className="text-[10px] font-bold text-rose-400 block">警戒ポイント・弱み</span>
            <p className="text-[11px] text-zinc-200 leading-relaxed line-clamp-3">
              {rejected?.matchup_memo
                ? localizeCoachText(rejected.matchup_memo)
                : rejected?.weaknesses
                ? localizeCoachText(rejected.weaknesses)
                : 'データなし'}
            </p>
          </div>
        </div>
      </div>

      {/* 1.6. 対面チャンピオンスキル一覧（comaneci LoLOverlay参考） */}
      {enemyChamp && (
        <ChampionSkillsStrip championId={enemyChamp} label="対面スキル一覧" />
      )}

      {/* 2. 3段階フェーズ別 戦術手順書 */}
      {/* 2. 結論3点（初期表示は結論のみ・序盤〜終盤の長文詳細は折りたたみ） */}
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 shadow-lg space-y-3">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              結論3点（{currentLane === 'JUNGLE' ? 'JG' : currentLane}: {getChampionJaName(enemyChamp)} 対策）
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {blueprint.phases_are_generic ? (
              <span className="text-[10px] text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800">
                {currentLane === 'JUNGLE' ? 'JG' : currentLane}共通フロー
              </span>
            ) : (
              <span className="text-[11px] text-amber-300 font-bold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/60">
                {getChampionJaName(enemyChamp)} 専用対策
              </span>
            )}
          </div>
        </div>

        {/* 結論サマリー（1行×3フェーズ） */}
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

        {/* SPEC 54: AIコーチ質問欄を結論直後へ配置 */}
        <CoachFreeQuestionCard
          myChampion={myChamp}
          enemyChampion={enemyChamp}
          lane={currentLane}
        />

        {/* 序盤〜終盤の長文詳細・初動プラン・弱みメモは折りたたみ */}
        <details className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5">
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
      </div>

    </div>
  );
}
