'use client';

import React from 'react';
import { TrendingUp, ShoppingBag } from 'lucide-react';
import { DDRAGON_FALLBACK_PATCH } from '@/lib/ddragonClient';

export interface GoldTimelinePoint {
  minute: number;
  myGold: number;
  enemyGold: number | null;
  goldDiff: number | null;
}

export interface BuildOrderItem {
  itemId: number;
  name: string;
  timestampMs: number;
  timeStr: string;
}

export default function PostGameGoldAndBuildCard({
  goldTimeline,
  buildOrder,
  ddragonPatch,
}: {
  goldTimeline?: GoldTimelinePoint[] | null;
  buildOrder?: BuildOrderItem[] | null;
  ddragonPatch?: string | null;
}) {
  const patch = ddragonPatch || DDRAGON_FALLBACK_PATCH;
  const diffPoints = (goldTimeline || []).filter(
    (p): p is GoldTimelinePoint & { goldDiff: number } => typeof p.goldDiff === 'number',
  );

  const maxAbs = diffPoints.length > 0
    ? Math.max(500, ...diffPoints.map((p) => Math.abs(p.goldDiff)))
    : 1000;
  const maxMin = diffPoints.length > 0 ? Math.max(1, diffPoints[diffPoints.length - 1].minute) : 1;

  const W = 520;
  const H = 130;
  const PAD_X = 28;
  const PAD_Y = 16;
  const innerW = W - PAD_X * 2;
  const innerH = H - PAD_Y * 2;
  const midY = PAD_Y + innerH / 2;

  const toX = (m: number) => PAD_X + (m / maxMin) * innerW;
  const toY = (d: number) => midY - (d / maxAbs) * (innerH / 2);

  const polyPoints = diffPoints.map((p) => `${toX(p.minute).toFixed(1)},${toY(p.goldDiff).toFixed(1)}`).join(' ');
  const lastPoint = diffPoints[diffPoints.length - 1];
  const maxLead = diffPoints.length > 0 ? Math.max(...diffPoints.map((p) => p.goldDiff)) : null;
  const maxDeficit = diffPoints.length > 0 ? Math.min(...diffPoints.map((p) => p.goldDiff)) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. 毎分ゴールド差推移チャート */}
      <div className="bg-stone-900/70 border border-stone-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-400" />
            <h4 className="text-xs font-black text-white">ゴールド差推移（自分 vs 対面）</h4>
          </div>
          {lastPoint && (
            <span
              className={`text-xs font-mono font-black ${
                lastPoint.goldDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              最終 {lastPoint.goldDiff >= 0 ? `+${lastPoint.goldDiff.toLocaleString()}` : lastPoint.goldDiff.toLocaleString()}G
            </span>
          )}
        </div>

        {diffPoints.length < 2 ? (
          <div className="h-32 flex items-center justify-center text-xs text-stone-500 border border-dashed border-stone-800 rounded-xl">
            データなし
          </div>
        ) : (
          <div className="space-y-2">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-32 bg-stone-950/70 rounded-xl border border-stone-800/80">
              {/* 0ライン */}
              <line x1={PAD_X} y1={midY} x2={W - PAD_X} y2={midY} stroke="#57534e" strokeDasharray="3 3" strokeWidth="1" />
              {/* 上限・下限ラベル */}
              <text x={4} y={PAD_Y + 4} fill="#34d399" fontSize="9" fontFamily="monospace">
                +{Math.round(maxAbs / 1000 * 10) / 10}k
              </text>
              <text x={4} y={midY + 3} fill="#a8a29e" fontSize="9" fontFamily="monospace">
                0
              </text>
              <text x={4} y={H - PAD_Y + 3} fill="#fb7185" fontSize="9" fontFamily="monospace">
                -{Math.round(maxAbs / 1000 * 10) / 10}k
              </text>

              {/* 折れ線 */}
              <polyline
                fill="none"
                stroke="#f59e0b"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polyPoints}
              />

              {/* 5分ごとのマーカー */}
              {diffPoints
                .filter((p) => p.minute === 0 || p.minute % 5 === 0 || p.minute === maxMin)
                .map((p) => (
                  <g key={p.minute}>
                    <circle
                      cx={toX(p.minute)}
                      cy={toY(p.goldDiff)}
                      r="3"
                      fill={p.goldDiff >= 0 ? '#34d399' : '#fb7185'}
                      stroke="#1c1917"
                      strokeWidth="1"
                    />
                    <text
                      x={toX(p.minute)}
                      y={H - 3}
                      textAnchor="middle"
                      fill="#78716c"
                      fontSize="8"
                      fontFamily="monospace"
                    >
                      {p.minute}m
                    </text>
                  </g>
                ))}
            </svg>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-stone-400">
              <span>
                最大リード:{' '}
                <strong className="text-emerald-400">
                  {maxLead != null ? `${maxLead >= 0 ? '+' : ''}${maxLead.toLocaleString()}G` : 'データなし'}
                </strong>
              </span>
              <span>
                最大ビハインド:{' '}
                <strong className="text-rose-400">
                  {maxDeficit != null ? `${maxDeficit >= 0 ? '+' : ''}${maxDeficit.toLocaleString()}G` : 'データなし'}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 2. 試合後ビルド順（購入タイムライン） */}
      <div className="bg-stone-900/70 border border-stone-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-sky-400" />
            <h4 className="text-xs font-black text-white">ビルド順（購入タイムライン）</h4>
          </div>
          <span className="text-[10px] text-stone-400 font-mono">
            {buildOrder && buildOrder.length > 0 ? `${buildOrder.length}件` : 'データなし'}
          </span>
        </div>

        {!buildOrder || buildOrder.length === 0 ? (
          <div className="h-32 flex items-center justify-center text-xs text-stone-500 border border-dashed border-stone-800 rounded-xl">
            データなし
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
            {buildOrder.map((b, idx) => (
              <div
                key={`${b.itemId}-${b.timestampMs}-${idx}`}
                className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-stone-950 border border-stone-800 text-[10px]"
                title={`${b.timeStr} ${b.name}`}
              >
                <span className="font-mono text-stone-400">{b.timeStr}</span>
                <img
                  src={`https://ddragon.leagueoflegends.com/cdn/${patch}/img/item/${b.itemId}.png`}
                  alt={b.name}
                  className="w-5 h-5 rounded border border-stone-700 object-cover"
                />
                <span className="text-stone-200 font-medium max-w-[110px] truncate">{b.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
