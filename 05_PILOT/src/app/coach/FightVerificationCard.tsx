'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  evaluateTeamfightPositioning,
  type FightEventKind,
  type FightPositionTag,
  type FightVerificationItem,
  type FightVerificationReport,
} from '@/lib/fightPositionVerifier';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import type { MatchClassificationResult } from '@/lib/matchClassification';

const MAP_W = 14870;
const MAP_H = 14980;
const SIZE = 512;

const toX = (x: number) => (x / MAP_W) * SIZE;
const toY = (y: number) => SIZE - (y / MAP_H) * SIZE;
const toR = (r: number) => (r / MAP_W) * SIZE;

const KIND_META: Record<FightEventKind, { label: string; icon: string; badge: string }> = {
  turning_point: {
    label: '分かれ目',
    icon: '🌪️',
    badge: 'bg-amber-950/60 text-amber-300 border-amber-700/70',
  },
  objective_fight: {
    label: 'オブジェクト戦',
    icon: '🐉',
    badge: 'bg-sky-950/60 text-sky-300 border-sky-700/70',
  },
  self_death: {
    label: '本人デス',
    icon: '💀',
    badge: 'bg-rose-950/60 text-rose-300 border-rose-700/70',
  },
};

const TAG_META: Record<FightPositionTag, { label: string; cls: string }> = {
  BACKDOOR_LOSS: { label: '建造物喪失(バックドア)', cls: 'bg-fuchsia-950/70 text-fuchsia-200 border-fuchsia-700/70' },
  BACKDOOR_AND_FIGHT: { label: 'バックドア＋交戦', cls: 'bg-fuchsia-950/70 text-fuchsia-200 border-fuchsia-700/70' },
  ABSENT: { label: 'ファイト不在', cls: 'bg-rose-950/60 text-rose-300 border-rose-700/60' },
  LATE_ARRIVAL: { label: '到着遅れ', cls: 'bg-amber-950/60 text-amber-300 border-amber-700/60' },
  ISOLATED: { label: '孤立デス', cls: 'bg-rose-950/60 text-rose-300 border-rose-700/60' },
  OUTNUMBERED: { label: '数的不利', cls: 'bg-orange-950/60 text-orange-300 border-orange-700/60' },
  PARTICIPATED: { label: '交戦参加', cls: 'bg-emerald-950/50 text-emerald-300 border-emerald-700/60' },
  CONTESTED: { label: '交戦圏内デス', cls: 'bg-stone-800 text-stone-300 border-stone-700' },
  NO_FIGHT_POSITION: { label: '位置データ不足', cls: 'bg-stone-900 text-stone-400 border-stone-700' },
};

function shortChamp(name: string): string {
  if (!name) return '?';
  return name.length <= 4 ? name : name.slice(0, 3);
}

export default function FightVerificationCard({
  report,
  patch,
  focusItemId,
  classification,
}: {
  report: FightVerificationReport;
  patch?: string | null;
  focusItemId?: string | null;
  classification?: MatchClassificationResult | null;
}) {
  const [filter, setFilter] = useState<'all' | FightEventKind>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    focusItemId ?? report.items[0]?.id ?? null
  );

  useEffect(() => {
    if (focusItemId && report.items.some((i) => i.id === focusItemId)) {
      setFilter('all');
      setSelectedId(focusItemId);
    }
  }, [focusItemId, report.items]);

  const counts = useMemo(() => {
    return {
      all: report.items.length,
      turning_point: report.items.filter((i) => i.kind === 'turning_point').length,
      objective_fight: report.items.filter((i) => i.kind === 'objective_fight').length,
      self_death: report.items.filter((i) => i.kind === 'self_death').length,
    };
  }, [report.items]);

  const filtered = useMemo(() => {
    if (filter === 'all') return report.items;
    return report.items.filter((i) => i.kind === filter);
  }, [report.items, filter]);

  const activeItem: FightVerificationItem | null = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((i) => i.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const positioningEval = useMemo(() => {
    const killAllyDistances: number[] = [];
    const deathAllyDistances: number[] = [];
    for (const item of report.items) {
      if (item.nearestAllyDistance == null) continue;
      if (item.kind === 'self_death') {
        deathAllyDistances.push(item.nearestAllyDistance);
      } else if (item.selfInvolved) {
        killAllyDistances.push(item.nearestAllyDistance);
      }
    }
    return evaluateTeamfightPositioning({ killAllyDistances, deathAllyDistances });
  }, [report.items]);

  const mapUrl = `https://ddragon.leagueoflegends.com/cdn/${patch || '16.19.1'}/img/map/map11.png`;
  const radius = report.thresholds.FIGHT_PRESENCE_RADIUS;

  if (report.items.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-800 bg-stone-950/60 p-6 text-center text-xs text-stone-400">
        この試合では対象となる分かれ目・オブジェクト戦・本人デスが検出されませんでした。
      </div>
    );
  }

  const nearestAllyPlot =
    activeItem && activeItem.kind === 'self_death' && activeItem.nearestAllyChampion
      ? activeItem.participants
          .filter((p) => p.team === 'ally' && !p.isMe)
          .sort((a, b) => (a.distanceToFight ?? Infinity) - (b.distanceToFight ?? Infinity))[0] ?? null
      : null;

  return (
    <div className="rounded-2xl border border-stone-800 bg-stone-950/60 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-black text-stone-100">📍 ファイト位置・流れ検証</h4>
            {classification && (
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${
                  classification.category === 'unavoidable_loss'
                    ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                    : classification.category === 'free_win'
                    ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                    : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
                }`}
                title={classification.summaryLine}
              >
                {classification.label}（重み×{classification.weaknessWeight}）
              </span>
            )}
          </div>
          <p className="text-[11px] text-stone-400 mt-0.5">
            Riotタイムラインの1分ごとの位置スナップショットとイベント地点に基づく近似検証です（秒単位の移動追跡ではありません）。
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {(
            [
              { key: 'all', label: `すべて (${counts.all})` },
              { key: 'turning_point', label: `🌪️ 分かれ目 (${counts.turning_point})` },
              { key: 'objective_fight', label: `🐉 オブジェクト戦 (${counts.objective_fight})` },
              { key: 'self_death', label: `💀 本人デス (${counts.self_death})` },
            ] as const
          ).map((b) => (
            <button
              key={b.key}
              type="button"
              onClick={() => setFilter(b.key)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                filter === b.key
                  ? 'bg-amber-500/15 text-amber-300 border-amber-700/60'
                  : 'bg-stone-900/70 text-stone-400 border-stone-800 hover:text-stone-200'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {/* 集団戦位置取り評価 */}
      <div className="rounded-xl border border-stone-800 bg-stone-900/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-stone-200">{positioningEval.summaryLine}</span>
        <span
          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
            !positioningEval.hasData
              ? 'bg-stone-800 text-stone-400 border-stone-700'
              : positioningEval.verdict === '連動良好'
                ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/60'
                : positioningEval.verdict === 'デス時孤立傾向'
                  ? 'bg-rose-950/40 text-rose-300 border-rose-700/60'
                  : 'bg-amber-950/40 text-amber-300 border-amber-700/60'
          }`}
        >
          {positioningEval.verdict}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 左：対象イベント一覧 */}
        <div className="lg:col-span-5 space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
          {filtered.map((item) => {
            const isSelected = activeItem?.id === item.id;
            const km = KIND_META[item.kind];
            const tm = TAG_META[item.positionTag];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer space-y-1 ${
                  isSelected
                    ? 'bg-stone-800/90 border-amber-500/70 ring-1 ring-amber-500/40'
                    : 'bg-stone-900/60 border-stone-800 hover:border-stone-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${km.badge}`}>
                      {km.icon} {km.label}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-stone-300 shrink-0">
                      {item.timeFormatted}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.allyDeathIsolations && item.allyDeathIsolations.some((a) => a.isIsolated) && (
                      <span className="px-1.5 py-0.5 rounded border text-[10px] font-bold bg-rose-950/60 text-rose-300 border-rose-700/60">
                        味方孤立
                      </span>
                    )}
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${tm.cls}`}>
                      {tm.label}
                    </span>
                  </div>
                </div>
                <div className="text-xs font-bold text-stone-100 truncate">{localizeCoachText(item.title)}</div>
                <div className="text-[11px] text-stone-400 flex flex-wrap gap-x-3 gap-y-0.5 font-mono">
                  {item.kind === 'self_death' ? (
                    <span>
                      最寄り味方:{' '}
                      {item.nearestAllyDistance != null
                        ? `${item.nearestAllyDistance.toLocaleString()}`
                        : '不明'}
                    </span>
                  ) : (
                    <span>
                      本人距離:{' '}
                      {item.selfDistance != null ? item.selfDistance.toLocaleString() : '不明'}
                    </span>
                  )}
                  <span>
                    半径{radius}内: 味方{item.alliesInRadius} vs 敵{item.enemiesInRadius}
                  </span>
                  <span>関与: {item.selfInvolved ? 'あり' : 'なし'}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* 右：選択イベントのミニマップ＋数値文章 */}
        {activeItem && (
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-xl border border-stone-800 bg-stone-900/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-stone-100">{localizeCoachText(activeItem.title)}</span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${TAG_META[activeItem.positionTag].cls}`}>
                    {TAG_META[activeItem.positionTag].label}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-stone-400">
                  参照フレーム: {activeItem.snapshotMinute}:00（イベントと約{activeItem.snapshotDiffSec}秒差）
                </span>
              </div>

              <p className="text-xs text-stone-200 leading-relaxed">{localizeCoachText(activeItem.summaryText)}</p>

              {/* 数値グリッド */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-lg bg-stone-950/80 border border-stone-800 p-2">
                  <div className="text-stone-400 text-[10px]">
                    {activeItem.kind === 'self_death' ? '最寄り味方距離' : 'ファイト地点まで'}
                  </div>
                  <div className="font-mono font-bold text-stone-100 mt-0.5">
                    {activeItem.kind === 'self_death'
                      ? activeItem.nearestAllyDistance != null
                        ? `${activeItem.nearestAllyDistance.toLocaleString()} (${activeItem.nearestAllyChampion ? getChampionJaName(activeItem.nearestAllyChampion) : '味方'})`
                        : '—'
                      : activeItem.selfDistance != null
                      ? `${activeItem.selfDistance.toLocaleString()}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-stone-950/80 border border-stone-800 p-2">
                  <div className="text-stone-400 text-[10px]">半径{radius}内の味方</div>
                  <div className="font-mono font-bold text-sky-300 mt-0.5">
                    {activeItem.alliesInRadius}人
                  </div>
                </div>
                <div className="rounded-lg bg-stone-950/80 border border-stone-800 p-2">
                  <div className="text-stone-400 text-[10px]">半径{radius}内の敵</div>
                  <div className="font-mono font-bold text-rose-300 mt-0.5">
                    {activeItem.enemiesInRadius}人
                  </div>
                </div>
                <div className="rounded-lg bg-stone-950/80 border border-stone-800 p-2">
                  <div className="text-stone-400 text-[10px]">本人のキル関与</div>
                  <div className={`font-bold mt-0.5 ${activeItem.selfInvolved ? 'text-emerald-300' : 'text-stone-400'}`}>
                    {activeItem.selfInvolved ? '関与あり' : '関与なし'}
                  </div>
                </div>
              </div>
            </div>

            {/* ミニマップ */}
            <div className="relative w-full max-w-[440px] mx-auto aspect-square rounded-xl overflow-hidden border border-stone-800 bg-stone-900">
              <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 w-full h-full">
                <image href={mapUrl} x={0} y={0} width={SIZE} height={SIZE} opacity={0.75} />

                {/* ファイト発生地点と判定半径 */}
                {activeItem.fightPosition && (
                  <g>
                    <circle
                      cx={toX(activeItem.fightPosition.x)}
                      cy={toY(activeItem.fightPosition.y)}
                      r={toR(radius)}
                      fill="rgba(244, 63, 94, 0.10)"
                      stroke="#fb7185"
                      strokeWidth={1.8}
                      strokeDasharray="6 4"
                    />
                    <circle
                      cx={toX(activeItem.fightPosition.x)}
                      cy={toY(activeItem.fightPosition.y)}
                      r={6}
                      fill="#f43f5e"
                      stroke="#fff"
                      strokeWidth={1.5}
                    >
                      <title>{`ファイト発生地点 (${activeItem.fightPosition.x}, ${activeItem.fightPosition.y})`}</title>
                    </circle>
                  </g>
                )}

                {/* 本人とファイト地点を結ぶ線 */}
                {activeItem.fightPosition && activeItem.selfPosition && (activeItem.selfDistance ?? 0) > 0 && (
                  <line
                    x1={toX(activeItem.selfPosition.x)}
                    y1={toY(activeItem.selfPosition.y)}
                    x2={toX(activeItem.fightPosition.x)}
                    y2={toY(activeItem.fightPosition.y)}
                    stroke="#fbbf24"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}

                {/* デス時：本人と最寄り味方を結ぶ線 */}
                {activeItem.kind === 'self_death' && activeItem.selfPosition && nearestAllyPlot && (
                  <line
                    x1={toX(activeItem.selfPosition.x)}
                    y1={toY(activeItem.selfPosition.y)}
                    x2={toX(nearestAllyPlot.x)}
                    y2={toY(nearestAllyPlot.y)}
                    stroke="#38bdf8"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                  />
                )}

                {/* SPEC 48: 建造物破壊地点のプロット */}
                {(activeItem.buildingEvents || []).map((b, bi) => {
                  const bx = toX(b.x);
                  const by = toY(b.y);
                  const fill = b.isBackdoor ? '#e879f9' : b.team === 'ally' ? '#fb923c' : '#34d399';
                  return (
                    <g key={`b-${bi}-${b.timestampMs}`}>
                      <rect
                        x={bx - 7}
                        y={by - 7}
                        width={14}
                        height={14}
                        rx={2}
                        fill={fill}
                        stroke="#0c0a09"
                        strokeWidth={2}
                      >
                        <title>
                          {`${b.timeFormatted} ${b.label}破壊${b.killerChampion ? ` (by ${b.killerChampion})` : ''}${b.isBackdoor ? ' [バックドア]' : ''}`}
                        </title>
                      </rect>
                      <text
                        x={bx + 10}
                        y={by + 3}
                        fontSize={9.5}
                        fontWeight={800}
                        fill={fill}
                        stroke="#000"
                        strokeWidth={2.5}
                        paintOrder="stroke"
                      >
                        {b.isBackdoor ? `🏰${b.label}` : b.label}
                      </text>
                    </g>
                  );
                })}

                {/* 全参加者の点プロット */}
                {activeItem.participants.map((p) => {
                  const cx = toX(p.x);
                  const cy = toY(p.y);
                  const fill = p.isMe ? '#fbbf24' : p.team === 'ally' ? '#38bdf8' : '#fb7185';
                  const r = p.isMe ? 8 : 6;
                  return (
                    <g key={p.participantId}>
                      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#0c0a09" strokeWidth={2}>
                        <title>
                          {`${p.isMe ? '★自分: ' : p.team === 'ally' ? '味方: ' : '敵: '}${p.championName}${
                            p.distanceToFight != null ? ` (地点まで約${p.distanceToFight.toLocaleString()})` : ''
                          }`}
                        </title>
                      </circle>
                      <text
                        x={cx + (p.isMe ? 10 : 8)}
                        y={cy + 3}
                        fontSize={p.isMe ? 11 : 9.5}
                        fontWeight={p.isMe ? 800 : 700}
                        fill={fill}
                        stroke="#000"
                        strokeWidth={2.5}
                        paintOrder="stroke"
                      >
                        {p.isMe ? `自分(${shortChamp(p.championName)})` : shortChamp(p.championName)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* 凡例 */}
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-stone-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> 自分
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> 味方
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" /> 敵
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full border border-dashed border-rose-400 inline-block" /> 判定半径({radius})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-400 inline-block" /> 建造物破壊(バックドア)
              </span>
            </div>

            {/* SPEC 48: 建造物喪失・バックドア検証 */}
            {activeItem.buildingEvents && activeItem.buildingEvents.length > 0 && (
              <div className="rounded-xl border border-stone-800 bg-stone-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-stone-200">
                    🏰 建造物破壊イベント（{activeItem.buildingEvents.length}件）
                  </span>
                  {activeItem.backdoorDetected && (
                    <span className="px-1.5 py-0.5 rounded border text-[10px] font-bold bg-fuchsia-950/70 text-fuchsia-200 border-fuchsia-700/70">
                      {activeItem.backdoorAndFight ? 'バックドア＋交戦併発' : 'バックドア主因'}
                    </span>
                  )}
                </div>
                <ul className="space-y-1.5">
                  {activeItem.buildingEvents.map((b, i) => (
                    <li
                      key={`be-${i}-${b.timestampMs}`}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex items-start justify-between gap-2 ${
                        b.isBackdoor
                          ? 'bg-fuchsia-950/40 border-fuchsia-800/70 text-fuchsia-100'
                          : 'bg-stone-950/70 border-stone-800 text-stone-300'
                      }`}
                    >
                      <span className="leading-relaxed">
                        {b.timeFormatted} {b.label}破壊
                        {b.killerChampion ? `（by ${b.killerChampion}）` : ''}
                        {' '}／ 周辺味方{b.defendersInRadius}人
                        {b.distanceFromKillCenter != null
                          ? `・キル中心から約${b.distanceFromKillCenter.toLocaleString()}`
                          : ''}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${
                          b.isBackdoor
                            ? 'bg-fuchsia-900/70 text-fuchsia-100 border-fuchsia-600/70'
                            : b.team === 'ally'
                            ? 'bg-amber-950/60 text-amber-300 border-amber-700/60'
                            : 'bg-emerald-950/50 text-emerald-300 border-emerald-700/60'
                        }`}
                      >
                        {b.isBackdoor ? 'バックドア' : b.team === 'ally' ? '自軍喪失' : '敵軍破壊'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* SPEC 48: スプリットプッシュ検知 */}
            {activeItem.splitPushers && activeItem.splitPushers.length > 0 && (
              <div className="rounded-xl border border-stone-800 bg-stone-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-stone-200">
                    🏃 スプリットプッシュ検知（{activeItem.splitPushers.length}人）
                  </span>
                  <span className="text-[10px] text-stone-400 font-mono">
                    地点から 4,500 以上・前後1分のレーンCS増分 / 建造物関与で判定
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {activeItem.splitPushers.map((sp, i) => (
                    <li
                      key={`sp-${sp.participantId}-${i}`}
                      className="rounded-lg border border-stone-800 bg-stone-950/70 px-2.5 py-1.5 text-[11px] text-stone-200 flex items-start justify-between gap-2"
                    >
                      <span className="leading-relaxed">{sp.summaryText}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${
                          sp.confidence === 'confirmed'
                            ? 'bg-sky-950/60 text-sky-300 border-sky-700/60'
                            : 'bg-stone-900 text-stone-300 border-stone-700'
                        }`}
                      >
                        {sp.confidence === 'confirmed' ? 'スプリット中' : '推定'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* SPEC 46: 分かれ目・オブジェクト戦で死んだ味方の孤立判定 */}
            {activeItem.allyDeathIsolations && activeItem.allyDeathIsolations.length > 0 && (
              <div className="rounded-xl border border-stone-800 bg-stone-900/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-stone-200">
                    味方デスの孤立判定（{activeItem.allyDeathIsolations.length}人）
                  </span>
                  <span className="text-[10px] text-stone-400 font-mono">
                    孤立基準: 最寄り味方 {report.thresholds.ISOLATION_ALLY_DISTANCE_THRESHOLD.toLocaleString()} 以上 ＆ 半径 {radius.toLocaleString()} 内に味方なし
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {activeItem.allyDeathIsolations.map((ally, i) => (
                    <li
                      key={`${ally.participantId}-${ally.timestampMs}-${i}`}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex items-start justify-between gap-2 ${
                        ally.isIsolated
                          ? 'bg-rose-950/40 border-rose-800/70 text-rose-100'
                          : 'bg-stone-950/70 border-stone-800 text-stone-300'
                      }`}
                    >
                      <span className="leading-relaxed">{ally.summaryText}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${
                          ally.nearestAllyDistance == null
                            ? 'bg-stone-900 text-stone-400 border-stone-700'
                            : ally.isIsolated
                            ? 'bg-rose-900/60 text-rose-200 border-rose-700/70'
                            : 'bg-emerald-950/50 text-emerald-300 border-emerald-700/60'
                        }`}
                      >
                        {ally.nearestAllyDistance == null
                          ? '判定不可'
                          : ally.isIsolated
                          ? '孤立'
                          : 'カバー圏内'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 関連イベント一覧 */}
            {activeItem.relatedEvents.length > 0 && (
              <div className="rounded-xl border border-stone-800 bg-stone-900/50 p-3 space-y-1">
                <div className="text-[11px] font-bold text-stone-300">この場面の主な出来事</div>
                <ul className="space-y-0.5 text-[11px] text-stone-400 font-mono">
                  {activeItem.relatedEvents.map((ev, i) => (
                    <li key={i}>・{ev}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
