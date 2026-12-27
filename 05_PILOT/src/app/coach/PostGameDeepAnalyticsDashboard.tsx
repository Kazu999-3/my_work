'use client';

import LiteMarkdown from "@/components/LiteMarkdown";
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { formatChampId, getChampIcon } from '@/lib/ddragonClient';
import type { SituationTag } from '@/lib/vodPhase2';
import type { TimePhase } from '@/lib/knowledgeCard';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { AlertCircle, RefreshCw, Layers, Zap, BarChart3, Info, Bot, ChevronDown, ChevronUp } from 'lucide-react';
import type { PostgameTempoReport } from '@/lib/postgameTempo';
import PostGameTempoSections from './PostGameTempoSections';
import TargetComparisonCard from './TargetComparisonCard';
import PostGameReflectionForm from './PostGameReflectionForm';
import JgRelativeTrackerCard from './JgRelativeTrackerCard';
import VodReviewPointsCard from './VodReviewPointsCard';
import type { PostgameJgAnalysisReport } from '@/lib/postgameJgMetrics';
import type { PathMapReport } from '@/lib/pathMap';
import PathMapCard from './PathMapCard';
import type { TrollAnalysisResult } from '@/lib/trollDetector';
import {
  getClassificationReviewGuidance,
  type MatchClassificationResult,
} from '@/lib/matchClassification';
import type { WhatIfAnalysisReport } from '@/lib/whatIfAnalyzer';
import type { PostgameBibleAuditReport } from '@/lib/postgameBibleAudit';
import type { FightVerificationReport } from '@/lib/fightPositionVerifier';
import type { ObjectiveConversionResult } from '@/lib/objectiveConversion';
import type { ObjectiveContestEvaluation, EarlyLaneDeaths15m } from '@/lib/coachReviewGrounding';
import FightVerificationCard from './FightVerificationCard';
import PostGameGoldAndBuildCard, {
  type GoldTimelinePoint,
  type BuildOrderItem,
} from './PostGameGoldAndBuildCard';

// 試合後: 詳細分析（2026-10-05 全面見直し）
// 旧版はリコールのテンポ損失・ワード監査の採点・ランク水準ラベル・「最重要改善アクション」など、
// 実データを見ていない数値や定型文を表示していた。ここでは試合データに実在する数値だけを
// 対面と並べて出し、良し悪しの判断はプレイヤーに委ねる。
// 2026-10-06: 「試合後: テンポ」タブを統合し、15分テンポ逆再生・帰還・ビルド監査もこの下に表示する。
// 2026-10-15: 17ブロックが縦一列で「ごちゃごちゃ」していたため整理（ユーザー判断）。
//   常時表示 = 試合選択（直近の通算を見出しに吸収）・試合ヘッダー・事故マッチ・「この試合の要点」
//   （AI自動振り返り＋What-Ifの敗因分岐点を1枚に統合。What-Ifの得た/失った2列表は省いた）。
//   詳細は小タブ（対面比較〔CW購入時刻を吸収〕/ 目標ランク比較 / テンポ・ビルド / JG分析 / 振り返りメモ）に分けた。

interface RecentMatchMeta {
  matchId: string;
  championName: string;
  isWin: boolean;
  kdaStr: string;
  gameDurationStr: string;
  gameStartTimestamp: number;
  trollSignal?: {
    detected: boolean;
    severity: 'severe' | 'moderate';
    trollChampion: string | null;
    reason: string | null;
  } | null;
  classification?: {
    category: 'free_win' | 'unavoidable_loss' | 'contested';
    label: '拾い勝ち' | '不可抗力負け' | '勝負勝ち' | '勝負負け' | '勝負試合';
    shortLabel: '拾い勝ち' | '不可抗力' | '勝負勝ち' | '勝負負け' | '勝負試合';
  } | null;
}

interface LaneSide { cs: number; gold: number; xp: number; level: number }

interface MatchStats {
  cs_per_min: number;
  gold_earned: number;
  damage_to_champions: number;
  damage_share: number;
  kill_participation: number;
  deaths: number;
  vision_score: number;
  vision_per_min: number;
  wards_placed: number;
  wards_killed: number;
  control_wards_bought: number;
}

interface PostGameData {
  success: boolean;
  selected_match_id: string;
  recent_matches: RecentMatchMeta[];
  cross_match_summary: {
    total_matches: number;
    wins: number;
    win_rate: number;
    avg_kda: string;
    avg_cs_per_min: number;
    avg_vision_score: number;
  };
  my_champion: string;
  enemy_champion: string | null;
  my_position: string;
  is_win: boolean;
  match_duration_str: string;
  game_duration_sec: number;
  my_cs: number;
  kda_str: string;
  timeline_available: boolean;
  lane_snapshot: {
    minute: number;
    me: LaneSide;
    enemy: LaneSide | null;
    gold_diff: number | null;
    cs_diff: number | null;
    xp_diff: number | null;
    lane_result: string;
    thresholds: { big: number; small: number };
  } | null;
  match_stats: { me: MatchStats; enemy: MatchStats | null };
  control_ward_times: string[];
  tempo: PostgameTempoReport | null;
  tempo_error: string | null;
  timeline_error: string | null;
  auto_review: { weaknesses: string[]; focus: string | null; advice: string; created_at: string } | null;
  role_recent: {
    count: number;
    avg: Record<'cs_per_min' | 'deaths' | 'vision_per_min' | 'kill_participation' | 'damage_share' | 'control_wards_bought', number | null>;
  };
  jg_analysis?: PostgameJgAnalysisReport | null;
  path_map?: PathMapReport | null;
  ddragon_patch?: string | null;
  allies_troll_analysis?: TrollAnalysisResult | null;
  match_classification?: MatchClassificationResult | null;
  what_if_analysis?: WhatIfAnalysisReport | null;
  tactical_bible_audit?: PostgameBibleAuditReport | null;
  fight_verification?: FightVerificationReport | null;
  objective_conversion?: ObjectiveConversionResult | null;
  objective_contests?: ObjectiveContestEvaluation[];
  early_lane_deaths_15m?: EarlyLaneDeaths15m | null;
  build_order?: BuildOrderItem[] | null;
  gold_timeline?: GoldTimelinePoint[] | null;
}

interface PostGameDashboardProps {
  controlledMatchId?: string;
  onSelectMatchId?: (mId: string) => void;
  onMatchClassificationChange?: (
    classification: MatchClassificationResult | null,
    matchId: string,
    knowledgeContext?: { championId: string; situationTags: SituationTag[]; timePhase: TimePhase } | null,
  ) => void;
  summonerName?: string;
  puuid?: string;
  focusVodToken?: number;
}

const POSITION_LABEL: Record<string, string> = {
  TOP: 'TOP', JUNGLE: 'JG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP',
};

const COMPARE_ROWS: { key: keyof MatchStats; label: string; unit?: string; lowerIsBetter?: boolean }[] = [
  { key: 'cs_per_min', label: 'CS/分' },
  { key: 'gold_earned', label: '獲得ゴールド', unit: 'G' },
  { key: 'damage_to_champions', label: 'チャンピオンへの与ダメージ' },
  { key: 'damage_share', label: 'チーム内ダメージ割合', unit: '%' },
  { key: 'kill_participation', label: 'キル関与率', unit: '%' },
  { key: 'deaths', label: 'デス', lowerIsBetter: true },
  { key: 'vision_score', label: '視界スコア' },
  { key: 'wards_placed', label: 'ワード設置' },
  { key: 'wards_killed', label: 'ワード破壊' },
  { key: 'control_wards_bought', label: 'コントロールワード購入' },
];

type DetailTab = 'core' | 'vod' | 'bible' | 'note';

const signed = (v: number) => (v > 0 ? `+${v.toLocaleString()}` : v.toLocaleString());
const diffColor = (v: number | null) => (v == null || v === 0 ? 'text-stone-300' : v > 0 ? 'text-emerald-400' : 'text-rose-400');

export default function PostGameDeepAnalyticsDashboard({
  controlledMatchId,
  onSelectMatchId,
  onMatchClassificationChange,
  summonerName,
  puuid,
  focusVodToken,
}: PostGameDashboardProps = {}) {
  const [data, setData] = useState<PostGameData | null>(null);
  const [internalMatchId, setInternalMatchId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentMatchId = controlledMatchId || internalMatchId;
  // 2026-10-08: ユーザー要望で最初から開いた状態にする（以前は閉じた状態で始まっていた）
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('core');
  const [showMoreCore, setShowMoreCore] = useState(false);
  const [focusedFightId, setFocusedFightId] = useState<string | null>(null);

  // SPEC 36: 自動振り返り行の「深層分析・VOD検証を見る」から遷移時はVOD検証タブを開く
  useEffect(() => {
    if (focusVodToken && focusVodToken > 0) {
      setDetailTab('vod');
    }
  }, [focusVodToken]);

  const fetchAnalytics = async (matchId?: string) => {
    setSwitching(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (matchId) params.set('matchId', matchId);
      if (summonerName) params.set('summoner', summonerName);
      if (puuid) params.set('puuid', puuid);
      const res = await fetch(`/api/lol/postgame-deep-analytics?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || json.error || !json.success) throw new Error(json.error || '解析データの取得に失敗しました');
      setData(json);
      setReviewExpanded(false);
      // Knowledge Card厳格AND検索用コンテキスト: 自チャンピオンと、実測から導出できる状況タグのみ。
      // 導出できない場合はタグ空（呼び出し側で0件表示、無関係カードを出さない）。
      const situationTags: SituationTag[] = [];
      if ((json.match_stats?.me?.deaths ?? 0) >= 6) situationTags.push('rapid_death');
      if ((json.lane_snapshot?.gold_diff ?? 0) <= -500) situationTags.push('matchup_trade');
      if ((json.objective_contests ?? []).some((c: ObjectiveContestEvaluation) => c.killerTeam === '敵')) situationTags.push('object_setup');
      if ((json.fight_verification?.items?.length ?? 0) > 0) situationTags.push('teamfight_positioning');
      const durationSec = json.game_duration_sec ?? 0;
      const timePhase: TimePhase = durationSec < 14 * 60 ? 'early' : durationSec < 25 * 60 ? 'mid' : 'late';
      onMatchClassificationChange?.(
        json.match_classification ?? null,
        json.selected_match_id || '',
        json.my_champion ? { championId: formatChampId(json.my_champion), situationTags, timePhase } : null,
      );
      if (!internalMatchId && json.selected_match_id) setInternalMatchId(json.selected_match_id);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'データ取得エラー');
    } finally {
      setLoading(false);
      setSwitching(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(currentMatchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatchId]);

  const handleSelect = (mId: string) => {
    if (onSelectMatchId) onSelectMatchId(mId);
    else setInternalMatchId(mId);
  };

  if (loading) {
    return (
      <div className="bg-stone-900/60 border border-stone-800 rounded-2xl p-5 md:p-6 animate-pulse space-y-4">
        <div className="h-5 bg-stone-800 rounded w-1/3" />
        <div className="h-20 bg-stone-900 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-44 bg-stone-900 rounded-xl" />
          <div className="h-44 bg-stone-900 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-stone-900/60 border border-stone-800 rounded-2xl p-5 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
        <h4 className="text-sm font-bold text-stone-100">試合後の詳細分析</h4>
        <p className="text-xs text-stone-400 max-w-md mx-auto">
          {error || '直近のランク戦データが見つかりませんでした。'}
        </p>
        <button
          onClick={() => fetchAnalytics(currentMatchId)}
          className="px-4 py-2 bg-stone-800 hover:bg-stone-700 text-stone-100 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5"
        >
          <RefreshCw size={12} />
          <span>再読み込み</span>
        </button>
      </div>
    );
  }

  const lane = data.lane_snapshot;
  const sm = data.match_stats;
  const pos = POSITION_LABEL[data.my_position] || data.my_position;
  const cms = data.cross_match_summary;
  const tp = data.what_if_analysis?.turningPoint ?? null;
  const turningPoints =
    data.what_if_analysis?.turningPoints && data.what_if_analysis.turningPoints.length > 0
      ? data.what_if_analysis.turningPoints
      : tp
      ? [tp]
      : [];
  const review = data.auto_review;

  // SPEC 53: 深層分析の小タブを最大8個 → 4個に集約
  const detailTabs: { key: DetailTab; label: string }[] = [
    { key: 'core', label: '⚔️ 対面・テンポ・ビルド' },
    { key: 'vod', label: '🎬 ファイト・VOD・動線' },
    ...(data.tactical_bible_audit ? [{ key: 'bible' as const, label: '📘 教本' }] : []),
    { key: 'note', label: '📝 振り返りメモ' },
  ];
  const activeTab: DetailTab = detailTabs.some((t) => t.key === detailTab) ? detailTab : 'core';
  const selectedMatchMeta = data.recent_matches.find((m) => m.matchId === data.selected_match_id);
  const selectedMatchDateStr = selectedMatchMeta?.gameStartTimestamp
    ? new Date(selectedMatchMeta.gameStartTimestamp).toLocaleString('ja-JP', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="bg-stone-900/60 border border-stone-800 rounded-2xl p-5 md:p-6 text-stone-100 space-y-6">
      {/* 直近の試合選択 */}
      {data.recent_matches.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
            <h4 className="text-xs font-black text-stone-200 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-amber-400" />
              <span>振り返る試合を選ぶ（直近 {data.recent_matches.length}試合）</span>
            </h4>
            {cms.total_matches > 1 && (
              <span className="text-[11px] font-mono text-stone-400 flex items-center gap-x-2.5 gap-y-0.5 flex-wrap">
                <span>
                  {cms.wins}勝{cms.total_matches - cms.wins}敗（
                  <strong className={cms.win_rate >= 50 ? 'text-emerald-400' : 'text-rose-400'}>{cms.win_rate}%</strong>）
                </span>
                <span>KDA {cms.avg_kda}</span>
                <span>CS/分 {cms.avg_cs_per_min}</span>
                <span>視界 {cms.avg_vision_score}</span>
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
            {data.recent_matches.map((m, idx) => {
              const isSelected = data.selected_match_id === m.matchId;
              const d = new Date(m.gameStartTimestamp);
              const timeStr = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
              return (
                <button
                  key={m.matchId}
                  type="button"
                  onClick={() => handleSelect(m.matchId)}
                  disabled={switching}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                    isSelected
                      ? 'bg-stone-800 border-amber-500/70 ring-1 ring-amber-500/50'
                      : m.isWin
                      ? 'bg-emerald-950/30 border-emerald-800/60 hover:border-emerald-600/60'
                      : 'bg-rose-950/30 border-rose-800/60 hover:border-rose-600/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <span className={`text-[9px] font-black px-1.5 rounded font-mono text-white ${m.isWin ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                        {m.isWin ? '勝' : '負'}
                      </span>
                      {(() => {
                        const rowCls = isSelected && data.match_classification
                          ? data.match_classification
                          : m.classification;
                        if (m.trollSignal?.detected) {
                          return (
                            <span className="text-[9px] font-bold px-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40" title={m.trollSignal.reason || '事故マッチ'}>
                              ⚠️ 事故
                            </span>
                          );
                        }
                        if (rowCls?.category === 'unavoidable_loss') {
                          return (
                            <span className="text-[9px] font-bold px-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40" title="数値根拠による不可抗力負け">
                              不可抗力
                            </span>
                          );
                        }
                        if (rowCls?.category === 'free_win') {
                          return (
                            <span className="text-[9px] font-bold px-1 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40" title="数値根拠による拾い勝ち">
                              拾い勝ち
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                    <span className="text-[9px] font-mono text-stone-500">{timeStr}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Image
                      src={getChampIcon(m.championName)}
                      alt={m.championName}
                      width={24}
                      height={24}
                      className="w-6 h-6 rounded-full border border-stone-700 shrink-0"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                    <span className="text-[11px] font-black truncate">{getChampionJaName(m.championName)}</span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-stone-400">
                    <span className="font-bold">{m.kdaStr}</span>
                    <span>{m.gameDurationStr}</span>
                  </div>
                  <span className="sr-only">#{idx + 1}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 選択中の試合ヘッダー */}
      <div className="flex items-center justify-between border-b border-stone-800 pb-3 flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`px-2 py-0.5 rounded text-[10px] font-black text-white ${data.is_win ? 'bg-emerald-600' : 'bg-rose-600'}`}>
            {data.is_win ? '勝利' : '敗北'}
          </span>
          {data.match_classification && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                data.match_classification.category === 'unavoidable_loss'
                  ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                  : data.match_classification.category === 'free_win'
                  ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                  : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
              }`}
              title={data.match_classification.summaryLine}
            >
              {data.match_classification.label}
            </span>
          )}
          <span className="bg-stone-900 px-2 py-0.5 rounded border border-stone-800 text-stone-200 text-xs font-bold flex items-center gap-1.5">
            <Image
              src={getChampIcon(data.my_champion)}
              alt={data.my_champion}
              width={16}
              height={16}
              className="w-4 h-4 rounded-full"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
            {getChampionJaName(data.my_champion)}
            {data.enemy_champion && <span className="text-stone-400">vs {getChampionJaName(data.enemy_champion)}</span>}
            <span className="text-stone-500 font-mono text-[10px]">({pos})</span>
          </span>
          <span className="text-xs font-mono text-stone-400">KDA {data.kda_str}</span>
          <span className="text-xs font-mono text-stone-400">{data.match_duration_str}</span>
          {selectedMatchDateStr && (
            <span className="text-xs font-mono text-stone-400">({selectedMatchDateStr})</span>
          )}
          {switching && (
            <span className="text-xs text-amber-400 font-bold flex items-center gap-1">
              <RefreshCw size={12} className="animate-spin" /> 読み込み中...
            </span>
          )}
        </div>
        <button
          onClick={() => fetchAnalytics(currentMatchId)}
          title="再読み込み"
          className="p-1 rounded-lg hover:bg-stone-800 text-stone-400 hover:text-stone-100 transition"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      {/* 試合分類（数値根拠に基づく決定的判定） */}
      {data.match_classification && (
        <div className={`px-3.5 py-2.5 rounded-xl border space-y-2 ${
          data.match_classification.category === 'unavoidable_loss'
            ? 'bg-rose-950/25 border-rose-800/60'
            : data.match_classification.category === 'free_win'
            ? 'bg-sky-950/25 border-sky-800/60'
            : 'bg-stone-950/80 border-stone-800'
        }`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-stone-400">試合分類（数値根拠）:</span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-black border ${
                data.match_classification.category === 'unavoidable_loss'
                  ? 'bg-rose-600/20 text-rose-300 border-rose-600/50'
                  : data.match_classification.category === 'free_win'
                  ? 'bg-sky-600/20 text-sky-300 border-sky-600/50'
                  : 'bg-indigo-600/20 text-indigo-300 border-indigo-600/50'
              }`}>
                {data.match_classification.label}
              </span>
            </div>
            {data.match_classification.evidenceBadges.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {data.match_classification.evidenceBadges.map((badge, i) => (
                  <span
                    key={i}
                    className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-[10px] font-mono text-stone-300"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            )}
          </div>
          {data.match_classification.reasons.length > 0 && (
            <p className="text-[11px] text-stone-300 leading-relaxed">
              {data.match_classification.reasons.join(' ／ ')}
            </p>
          )}
          <p className="text-[10px] text-stone-400 leading-relaxed border-t border-stone-800/70 pt-1.5">
            {getClassificationReviewGuidance(data.match_classification)}
          </p>
        </div>
      )}

      {/* 味方トロール・事故マッチ検知カード */}
      {data.allies_troll_analysis?.detected && (
        <div className={`p-4 rounded-xl border space-y-3 ${
          data.allies_troll_analysis.severity === 'severe'
            ? 'bg-rose-950/40 border-rose-800/80 ring-1 ring-rose-700/50'
            : 'bg-amber-950/40 border-amber-800/80 ring-1 ring-amber-700/50'
        }`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded text-[10px] font-black tracking-wide ${
                data.allies_troll_analysis.severity === 'severe'
                  ? 'bg-rose-600 text-white'
                  : 'bg-amber-600 text-white'
              }`}>
                {data.allies_troll_analysis.verdictTitle}
              </span>
              <span className="text-xs font-bold text-stone-200">
                不可抗力の事故マッチ（メンタル保護判定）
              </span>
            </div>
            {data.allies_troll_analysis.trollPlayer && (
              <div className="flex items-center gap-1.5 text-xs bg-black/50 px-2.5 py-1 rounded-lg border border-white/10">
                <Image
                  src={getChampIcon(data.allies_troll_analysis.trollPlayer.championName)}
                  alt={data.allies_troll_analysis.trollPlayer.championName}
                  width={18}
                  height={18}
                  className="w-4.5 h-4.5 rounded-full"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
                <span className="font-bold text-stone-200">
                  {data.allies_troll_analysis.trollPlayer.championName} ({data.allies_troll_analysis.trollPlayer.lane})
                </span>
                <span className="font-mono text-rose-300 font-bold ml-1">
                  KDA {data.allies_troll_analysis.trollPlayer.kdaStr}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <p className="text-stone-300 leading-relaxed font-medium">
              {data.allies_troll_analysis.verdictDescription}
            </p>
            <div className="p-2.5 rounded-lg bg-black/30 border border-white/5 text-[11px] text-amber-200/90 flex items-start gap-2">
              <span className="text-base shrink-0">🛡️</span>
              <span className="leading-relaxed font-medium">
                {data.allies_troll_analysis.cheerMessage}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* この試合の要点: AI自動振り返り（通知と同じ内容）＋ What-If の敗因分岐点 ＋ オブジェクト争奪可否 */}
      {(review || tp || (data.objective_contests && data.objective_contests.length > 0) || data.early_lane_deaths_15m) && (
        <div className="bg-stone-950 border border-amber-800/60 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-black text-stone-100 flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-amber-400" />
              この試合の要点
            </span>
            {review && (
              <span className="text-[10px] text-stone-500">
                AI振り返り {new Date(review.created_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 作成（通知と同じ内容）
              </span>
            )}
          </div>

          {review && (
            <div className="space-y-1.5">
              {review.weaknesses.length > 0 && (
                <p className="text-[11px]"><span className="font-bold text-rose-400">弱点: </span><span className="text-stone-300">{review.weaknesses.map((w) => localizeCoachText(w)).join(' / ')}</span></p>
              )}
              {review.focus && (
                <p className="text-[11px]"><span className="font-bold text-amber-300">次に意識すること: </span><span className="text-stone-300">{localizeCoachText(review.focus)}</span></p>
              )}
              <LiteMarkdown
                text={localizeCoachText(review.advice)}
                className={`text-[11px] text-stone-300 leading-relaxed space-y-0.5 ${reviewExpanded ? '' : 'max-h-20 overflow-hidden'}`}
              />
              <button
                type="button"
                onClick={() => setReviewExpanded((v) => !v)}
                className="text-[11px] font-bold text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                {reviewExpanded ? <><ChevronUp className="w-3 h-3" /> 折りたたむ</> : <><ChevronDown className="w-3 h-3" /> 全文を表示</>}
              </button>
            </div>
          )}

          {turningPoints.length > 0 && (
            <div className={`space-y-2.5 text-[11px] ${review ? 'border-t border-stone-800 pt-3' : ''}`}>
              {turningPoints.map((tpItem, idx) => {
                const rankLabel = tpItem.rankLabel || `第${tpItem.rank ?? idx + 1}分岐点`;
                const fightId = `tp-${tpItem.minuteStart}-${tpItem.minuteEnd}`;
                const linkedFight = data.fight_verification?.items.find((i) => i.id === fightId) ?? null;
                const isolatedAllies = linkedFight?.allyDeathIsolations?.filter((a) => a.isIsolated) ?? [];

                return (
                  <div
                    key={fightId}
                    className={`space-y-1 ${idx > 0 ? 'border-t border-stone-800/70 pt-2' : ''}`}
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-stone-200">
                        🌪️ {turningPoints.length > 1 ? `${rankLabel}` : '試合の分かれ目'}: {tpItem.timeFormatted}
                      </span>
                      <span className="font-mono font-bold text-rose-300">{tpItem.goldSwing.toLocaleString()}G 急落</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                        tpItem.tradeoffVerdict === 'CRITICAL_SPLIT_FAULT'
                          ? 'bg-amber-950/40 text-amber-300 border-amber-800/60'
                          : tpItem.tradeoffVerdict === 'WORTHWHILE_TRADE'
                          ? 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60'
                          : 'bg-stone-900 text-stone-300 border-stone-700'
                      }`}>
                        {tpItem.verdictTitle}
                      </span>
                      {linkedFight && (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedFightId(fightId);
                            setDetailTab('vod');
                          }}
                          className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-700/60 hover:bg-amber-500/25 transition cursor-pointer"
                        >
                          📍 ファイト検証を見る
                        </button>
                      )}
                    </div>
                    <p className="text-stone-300 leading-relaxed">{tpItem.verdictAdvice}</p>
                    {/* SPEC 55: 20秒・近距離戦闘集約 ＋ 直後75秒オブジェクト紐づけ ＋ 重み付け根拠（二重表示せず統合） */}
                    {(tpItem.combatClusterSummary || (tpItem.linkedObjectivesAfter75s && tpItem.linkedObjectivesAfter75s.length > 0) || (tpItem.priorityReasons && tpItem.priorityReasons.length > 0)) && (
                      <div className="pt-1.5 border-t border-stone-800/70 space-y-1 text-[10px] text-stone-300">
                        {tpItem.combatClusterSummary && (
                          <div>
                            <span className="text-stone-400 font-bold">戦闘集約: </span>
                            <span>{tpItem.combatClusterSummary}</span>
                          </div>
                        )}
                        {tpItem.linkedObjectivesAfter75s && tpItem.linkedObjectivesAfter75s.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-stone-400 font-bold">直後75秒の結果: </span>
                            {tpItem.linkedObjectivesAfter75s.map((obj, oIdx) => (
                              <span key={oIdx} className="px-1.5 py-0.5 rounded bg-stone-900 border border-stone-700 text-amber-200 font-bold">
                                {obj}
                              </span>
                            ))}
                          </div>
                        )}
                        {tpItem.priorityReasons && tpItem.priorityReasons.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-stone-400 font-bold">優先度根拠: </span>
                            {tpItem.priorityReasons.map((r, rIdx) => (
                              <span key={rIdx} className="px-1.5 py-0.5 rounded bg-amber-950/40 border border-amber-800/60 text-amber-300">
                                {r}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {linkedFight && linkedFight.positionVerified && (
                      <div className="text-[10px] font-mono text-stone-400 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>
                          本人距離: {linkedFight.selfDistance != null ? `約${linkedFight.selfDistance.toLocaleString()}` : '不明'}
                        </span>
                        <span>
                          半径{data.fight_verification?.thresholds.FIGHT_PRESENCE_RADIUS ?? 2500}内: 味方{linkedFight.alliesInRadius} vs 敵{linkedFight.enemiesInRadius}
                        </span>
                        <span>関与: {linkedFight.selfInvolved ? 'あり' : 'なし'}</span>
                        {isolatedAllies.length > 0 && (
                          <span className="text-rose-300 font-bold">
                            味方孤立: {isolatedAllies.map((a) => `${getChampionJaName(a.championName)}(約${a.nearestAllyDistance?.toLocaleString()})`).join(' / ')}
                          </span>
                        )}
                        {linkedFight.backdoorDetected && (
                          <span className="text-fuchsia-300 font-bold">
                            🏰 バックドア検知: {linkedFight.buildingEvents.filter((b) => b.isBackdoor).map((b) => b.label).join('・')}
                          </span>
                        )}
                        {linkedFight.splitPushers && linkedFight.splitPushers.length > 0 && (
                          <span className="text-sky-300">
                            🏃 スプリット: {linkedFight.splitPushers.map((s) => `${getChampionJaName(s.championName)}(${s.confidence === 'confirmed' ? '中' : '推定'})`).join(' / ')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* SPEC 55: この試合のキル後オブジェクト接続率（定義注記つき） */}
          {data.objective_conversion && (
            <div className="mt-3 p-3 rounded-xl bg-stone-950/80 border border-amber-800/40 space-y-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-amber-300">この試合のキル後オブジェクト接続率</span>
                <span className="font-mono font-black text-white">
                  {data.objective_conversion.conversionRate !== null
                    ? `${data.objective_conversion.conversionRate}%`
                    : '対象キル関与なし'}
                  <span className="text-[11px] font-normal text-stone-400 ml-1.5">
                    ({data.objective_conversion.convertedCount} / {data.objective_conversion.totalKillInvolvements} キル関与)
                  </span>
                </span>
              </div>
              {data.objective_conversion.hits.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {data.objective_conversion.hits.map((h, hIdx) => (
                    <span
                      key={hIdx}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/50 border border-emerald-800/60 text-emerald-300 font-mono"
                    >
                      +{h.delaySec}秒 → {h.objectiveLabel}
                    </span>
                  ))}
                </div>
              )}
              <p className="text-[10px] text-stone-400 leading-relaxed">
                ※ {data.objective_conversion.definition}
              </p>
            </div>
          )}

          {/* SPEC 57: オブジェクト争奪可否の決定的判定（数値根拠付き）＋ 15分味方デス */}
          {((data.objective_contests && data.objective_contests.length > 0) || data.early_lane_deaths_15m) && (
            <div className="mt-3 p-3 rounded-xl bg-stone-950/80 border border-stone-800 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-stone-200">オブジェクト争奪可否の決定的判定</span>
                {data.early_lane_deaths_15m && (
                  <span className="text-[10px] font-mono text-stone-400">
                    {data.early_lane_deaths_15m.summaryLine}
                  </span>
                )}
              </div>
              {data.objective_contests && data.objective_contests.length > 0 ? (
                <div className="space-y-1.5">
                  {data.objective_contests.map((oc, ocIdx) => {
                    const badgeCls =
                      oc.verdict === '争えた'
                        ? oc.killerTeam === '味方'
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/70'
                          : 'bg-amber-950/60 text-amber-300 border-amber-700/70'
                        : oc.verdict === '交換妥当'
                        ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                        : 'bg-stone-800 text-stone-300 border-stone-600';
                    return (
                      <div key={ocIdx} className="flex flex-col gap-0.5 border-t border-stone-800/70 pt-1.5 first:border-t-0 first:pt-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] text-stone-400">{oc.timeLabel}</span>
                          <span className="font-bold text-stone-200">
                            {oc.objectiveName}（{oc.killerTeam}獲得）
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${badgeCls}`}>
                            {oc.verdict}
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-stone-400 leading-relaxed">
                          根拠: {oc.reasonWithNumbers}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[10px] text-stone-500">エリートモンスターの記録: データなし</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* SPEC 73-116: 詳細タブの読む順（番号順）と、結論の正本の場所 */}
      <p className="text-[11px] text-stone-400 leading-relaxed">
        詳細タブの読む順：1 対面・テンポ・ビルド → 2 ファイト・VOD・動線{data.tactical_bible_audit ? ' → 3 教本 → 4 振り返りメモ' : ' → 3 振り返りメモ'}。
        この試合の結論は上の「この試合の要点」が正本で、詳細タブはその根拠を見る場所です（②自動振り返り一覧は最新履歴が対象で、選択中の試合と違う場合があります）。
      </p>
      {/* 詳細は小タブで切り替える */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-stone-800 pb-2 -mx-1 px-1">
        {detailTabs.map((t, tabIdx) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setDetailTab(t.key)}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              activeTab === t.key
                ? 'bg-amber-500/15 text-amber-300 border border-amber-700/60'
                : 'text-stone-400 border border-transparent hover:text-stone-100 hover:bg-stone-800'
            }`}
          >
            {tabIdx + 1}. {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'core' && (
        <div className="space-y-3">
          <PostGameGoldAndBuildCard
            goldTimeline={data.gold_timeline}
            buildOrder={data.build_order}
            ddragonPatch={data.ddragon_patch}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowMoreCore((v) => !v)}
              className="text-[11px] font-bold text-amber-300 hover:text-amber-200 underline cursor-pointer"
            >
              {showMoreCore ? '目標ランク比較・テンポ/ビルド詳細を閉じる' : '目標ランク比較・テンポ/ビルド詳細も見る'}
            </button>
          </div>
          {showMoreCore && (
            <div className="space-y-4">
              <TargetComparisonCard
                role={data.my_position}
                thisMatch={{
                  cs_per_min: sm.me.cs_per_min,
                  cs_at_15: lane && lane.minute === 15 ? lane.me.cs : null,
                  deaths: sm.me.deaths,
                  vision_per_min: sm.me.vision_per_min,
                  kill_participation: sm.me.kill_participation,
                  damage_share: sm.me.damage_share,
                  control_wards_bought: sm.me.control_wards_bought,
                }}
                recentAvg={data.role_recent.avg}
                recentCount={data.role_recent.count}
              />
              {data.tempo && <PostGameTempoSections report={data.tempo} />}
            </div>
          )}
        </div>
      )}

      {activeTab === 'vod' && (
        <div className="space-y-4">
          {data.fight_verification && (
            <FightVerificationCard
              key={data.selected_match_id}
              report={data.fight_verification}
              patch={data.ddragon_patch}
              focusItemId={focusedFightId}
              classification={data.match_classification ?? null}
            />
          )}
          {data.path_map && (
            <PathMapCard report={data.path_map} patch={data.ddragon_patch} />
          )}
        </div>
      )}

      {activeTab === 'vod' && (
        <div className="space-y-4">
          {data.jg_analysis ? (
            <>
              {/* 対面JG相対トラッカー（序盤テンポの目安） */}
              <JgRelativeTrackerCard
                report={data.jg_analysis}
                classification={data.match_classification ?? null}
              />
              {/* VODピンポイント検証リスト（セルフコーチング） */}
              <VodReviewPointsCard
                points={data.jg_analysis.vodReviewPoints || []}
                classification={data.match_classification ?? null}
                champion={data.my_champion}
                enemyChampion={data.enemy_champion}
                role={data.my_position}
                matchId={data.selected_match_id}
              />
            </>
          ) : (
            <VodReviewPointsCard
              points={[]}
              classification={data.match_classification ?? null}
              unavailableReason={
                data.timeline_error
                  ? `タイムラインデータ取得エラーのため、この試合のVODピンポイント検証リストを生成できませんでした（${data.timeline_error}）。`
                  : !data.timeline_available
                  ? 'この試合のタイムラインデータが取得できなかったため、VODピンポイント検証リストを生成できませんでした。'
                  : 'この試合はJGタイムライン解析データが不足しているため、VODピンポイント検証リストを生成できませんでした。'
              }
            />
          )}
        </div>
      )}

      {activeTab === 'core' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. レーン戦 */}
        <div className="bg-stone-950 border border-stone-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-black text-stone-100 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-400" />
              {lane ? `${lane.minute}分時点の対面比較` : 'レーン戦（15分時点）'}
            </span>
            {lane && (
              <span className={`text-[11px] font-black px-2 py-0.5 rounded border ${
                lane.gold_diff == null ? 'text-stone-300 bg-stone-900 border-stone-700'
                : lane.gold_diff >= lane.thresholds.small ? 'text-emerald-400 bg-emerald-950/30 border-emerald-800/60'
                : lane.gold_diff > -lane.thresholds.small ? 'text-stone-200 bg-stone-900 border-stone-700'
                : 'text-rose-400 bg-rose-950/30 border-rose-800/60'
              }`}>
                {lane.lane_result}
              </span>
            )}
          </div>

          {!lane ? (
            <p className="text-[11px] text-stone-400">
              {data.timeline_available ? 'この試合のタイムラインに自分のデータがありませんでした。' : `この試合のタイムラインを取得できませんでした（${data.timeline_error || '理由不明'}）。`}
            </p>
          ) : (
            <>
              {lane.minute < 15 && (
                <p className="text-[10px] text-amber-300">試合が15分より前に終わったため、{lane.minute}分時点の値です。</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] font-mono">
                  <thead>
                    <tr className="text-stone-500 text-[10px]">
                      <th className="text-left font-bold py-1"></th>
                      <th className="text-right font-bold py-1">自分</th>
                      <th className="text-right font-bold py-1">{data.enemy_champion ? getChampionJaName(data.enemy_champion) : '対面'}</th>
                      <th className="text-right font-bold py-1">差</th>
                    </tr>
                  </thead>
                  <tbody>
                    {([
                      ['CS', 'cs', lane.cs_diff],
                      ['ゴールド', 'gold', lane.gold_diff],
                      ['経験値', 'xp', lane.xp_diff],
                      ['レベル', 'level', lane.enemy ? lane.me.level - lane.enemy.level : null],
                    ] as const).map(([label, key, diff]) => (
                      <tr key={key} className="border-t border-stone-800/60">
                        <td className="py-1.5 text-stone-400 font-sans font-bold">{label}</td>
                        <td className="py-1.5 text-right text-stone-100">{lane.me[key].toLocaleString()}</td>
                        <td className="py-1.5 text-right text-stone-400">{lane.enemy ? lane.enemy[key].toLocaleString() : '-'}</td>
                        <td className={`py-1.5 text-right font-bold ${diffColor(diff)}`}>{diff == null ? '-' : signed(diff)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[10px] text-stone-500">
                判定はゴールド差の目安です（±{lane.thresholds.small}G 未満でほぼ互角、±{lane.thresholds.big}G 以上で「大きく」）。
              </p>
            </>
          )}
        </div>

        {/* 2. 試合全体の対面比較 */}
        <div className="bg-stone-950 border border-stone-800 rounded-xl p-4 space-y-3">
          <span className="text-xs font-black text-stone-100 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-amber-400" />
            試合全体の対面比較
          </span>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono">
              <thead>
                <tr className="text-stone-500 text-[10px]">
                  <th className="text-left font-bold py-1"></th>
                  <th className="text-right font-bold py-1">自分</th>
                  <th className="text-right font-bold py-1">{data.enemy_champion ? getChampionJaName(data.enemy_champion) : '対面'}</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE_ROWS.map((row) => {
                  const mine = sm.me[row.key];
                  const theirs = sm.enemy ? sm.enemy[row.key] : null;
                  const better = theirs == null || mine === theirs ? null : row.lowerIsBetter ? mine < theirs : mine > theirs;
                  return (
                    <tr key={row.key} className="border-t border-stone-800/60">
                      <td className="py-1.5 text-stone-400 font-sans font-bold">{row.label}</td>
                      <td className={`py-1.5 text-right font-bold ${better == null ? 'text-stone-100' : better ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {/* SPEC 67 (111): 割合（%）は整数%に丸めて表示 */}
                        {(row.unit === '%' ? Math.round(mine) : mine).toLocaleString()}{row.unit || ''}
                      </td>
                      <td className="py-1.5 text-right text-stone-400">
                        {theirs == null ? '-' : `${(row.unit === '%' ? Math.round(theirs) : theirs).toLocaleString()}${row.unit || ''}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!sm.enemy && <p className="text-[10px] text-stone-500">敵チームに同じポジションのプレイヤーが見つからなかったため、自分の値のみ表示しています。</p>}
          {/* コントロールワード購入時刻（2026-10-15: 独立ブロックからここへ吸収） */}
          <p className="text-[11px] text-stone-400 border-t border-stone-800/60 pt-2 flex items-center gap-1.5 flex-wrap">
            <span className="font-bold">CWの購入時刻:</span>
            {data.control_ward_times.length > 0 ? (
              data.control_ward_times.map((t, i) => (
                <span key={i} className="font-mono font-bold bg-stone-900 text-stone-200 px-1.5 py-0.5 rounded border border-stone-800">
                  {t}
                </span>
              ))
            ) : (
              <span>{data.timeline_available ? '購入なし' : '不明（タイムラインを取得できませんでした）'}</span>
            )}
          </p>
        </div>

      </div>
      )}

      {/* 📘 教本原則監査（D原則） */}
      {activeTab === 'bible' && data.tactical_bible_audit && (
        <div className="space-y-3">
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-primary-950/40 via-stone-900 to-stone-950 border border-primary-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-black text-white">教本遵守度</span>
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-black font-mono border ${
                  data.tactical_bible_audit.overallGrade === 'S'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : data.tactical_bible_audit.overallGrade === 'A'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-stone-800 text-stone-300 border-stone-700'
                }`}>
                  GRADE {data.tactical_bible_audit.overallGrade}
                </span>
              </div>
              <p className="text-xs text-stone-300 leading-relaxed">
                {data.tactical_bible_audit.summary}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {data.tactical_bible_audit.items.map((item) => (
              <div
                key={item.code}
                className={`p-3 rounded-xl border flex flex-col justify-between text-xs ${
                  item.status === 'passed'
                    ? 'bg-stone-950/80 border-emerald-500/30'
                    : item.status === 'warning'
                    ? 'bg-stone-950/80 border-amber-500/30'
                    : 'bg-stone-950/80 border-rose-500/30'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1.5">
                    <span className="text-[10px] font-black font-mono px-1.5 py-0.5 rounded bg-stone-900 border border-stone-800 text-primary-400">
                      {item.code}
                    </span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      item.status === 'passed'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                        : item.status === 'warning'
                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                    }`}>
                      {item.status === 'passed' ? '達成' : item.status === 'warning' ? '要調整' : '未達'}
                    </span>
                  </div>
                  <div className="font-black text-stone-200 text-xs mb-1">
                    {item.name}
                  </div>
                  <div className="text-[11px] font-mono text-stone-400 mb-1.5">
                    {item.scoreText}
                  </div>
                  <p className="text-[11px] text-stone-400 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
                <div className="mt-2.5 pt-2 border-t border-stone-800/80 text-[10px] font-bold text-stone-300">
                  判定: {item.verdict}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2026-10-08: 集団戦レビューはユーザー判断で外した */}

      {/* この試合の振り返り（旧「振り返りノート」タブ）。
          タブ切り替えで書きかけの内容が消えないよう、外さずに隠すだけにする */}
      <div className={activeTab === 'note' ? '' : 'hidden'}>
        <PostGameReflectionForm
          matchId={data.selected_match_id}
          champion={data.my_champion}
          enemyChampion={data.enemy_champion}
          isWin={data.is_win}
          kda={data.kda_str}
          cs={data.my_cs}
          gameDurationSec={data.game_duration_sec}
        />
      </div>
    </div>
  );
}
