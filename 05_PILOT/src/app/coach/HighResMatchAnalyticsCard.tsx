'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Crosshair, Map as MapIcon, Skull, Timer, ShieldAlert, CheckCircle2, XCircle, BookOpen } from 'lucide-react';
import type { HighResMatchAnalytics, DeathCauseCategory } from '@/lib/coachHighResAnalytics';

const DEATH_STUDY_LINK: Record<DeathCauseCategory, { label: string; href: string }> = {
  tower_dive: {
    label: 'ダイブ対処を復習',
    href: `/library?q=${encodeURIComponent('ダイブ')}`,
  },
  isolated_catch: {
    label: '視界・孤立回避を復習',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('ワード')}`,
  },
  solo_kill: {
    label: '1v1・ファイト判断を復習',
    href: `/library?q=${encodeURIComponent('ファイト')}`,
  },
  teamfight_burst: {
    label: '集団戦立ち回りを復習',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('集団戦')}`,
  },
};

const PIN_COLOR: Record<'kill' | 'death' | 'objective' | 'enemy_jg', string> = {
  kill: '#34d399',      // emerald
  death: '#fb7185',     // rose
  objective: '#fbbf24', // amber
  enemy_jg: '#c084fc',  // purple
};

export default function HighResMatchAnalyticsCard({
  highRes,
  myChampion,
  opponentChampion,
}: {
  highRes: HighResMatchAnalytics;
  myChampion: string;
  opponentChampion: string | null;
}) {
  const maxMin = Math.max(
    1,
    highRes.minimap.myPath[highRes.minimap.myPath.length - 1]?.minute || 15,
  );
  const [untilMin, setUntilMin] = useState<number>(Math.min(10, maxMin));

  const visibleMy = highRes.minimap.myPath.filter((p) => p.minute <= untilMin);
  const visibleEnemy = highRes.minimap.enemyPath.filter((p) => p.minute <= untilMin);
  const visiblePins = highRes.minimap.pins.filter((p) => p.minute <= untilMin);

  const toPolyline = (pts: { xPct: number; yPct: number }[]) =>
    pts.map((p) => `${p.xPct},${p.yPct}`).join(' ');

  return (
    <section className="p-5 rounded-2xl bg-stone-900/90 border border-sky-800/50 space-y-5">
      <div className="border-b border-stone-800 pb-3">
        <h4 className="text-xs font-black text-sky-300 uppercase tracking-wider flex items-center gap-2">
          <Crosshair className="w-4 h-4 text-sky-400" />
          高解像度タイムライン分析（デス解剖・カウンター率・4:00通信簿・オブジェクト準備・動線マップ）
        </h4>
        <p className="text-[11px] text-stone-400 mt-1">
          Riot タイムラインの秒単位イベント座標と被ダメージ内訳から、リプレイを開かずに判断の質を分解します。
        </p>
      </div>

      {/* 上段：序盤 4:00 通信簿 ＆ 敵JG露出カウンターアクション率 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* 3. 序盤 4:00 通信簿 */}
        {highRes.earlyFourMin && (
          <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <Timer className="w-4 h-4 text-amber-400" />
                序盤 4:00 通信簿（1周目テンポ）
              </span>
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-black font-mono">
                評価 {highRes.earlyFourMin.grade}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-stone-200">
              <span>3:00 CS: <b>{highRes.earlyFourMin.min3Cs}</b></span>
              <span>4:00 CS: <b className="text-amber-300">{highRes.earlyFourMin.min4Cs}</b></span>
              <span>Lv<b>{highRes.earlyFourMin.min4Level}</b></span>
              {highRes.earlyFourMin.oppMin4Cs !== null && (
                <span className="text-stone-400">
                  (対面CS: {highRes.earlyFourMin.oppMin4Cs})
                </span>
              )}
              {highRes.earlyFourMin.firstActionStr && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-stone-900 border border-stone-700">
                  初動: {highRes.earlyFourMin.firstActionStr}
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-300">{highRes.earlyFourMin.verdict}</p>
          </div>
        )}

        {/* 2. 敵JG露出 → 60秒以内カウンターアクション採点 */}
        <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-purple-300 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-purple-400" />
              敵JG露出 ➔ 60秒以内カウンター率
            </span>
            <span className="font-mono text-xs font-black text-white">
              {highRes.counterActionAudit.ratePct !== null
                ? `${highRes.counterActionAudit.succeeded}/${highRes.counterActionAudit.opportunities} (${highRes.counterActionAudit.ratePct}%)`
                : '該当機会なし'}
            </span>
          </div>
          {highRes.counterActionAudit.events.length === 0 ? (
            <p className="text-[11px] text-stone-500">
              15分までに敵JGが逆サイドで露出した機会は検出されませんでした。
            </p>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {highRes.counterActionAudit.events.map((ev, i) => (
                <div
                  key={i}
                  className="text-[11px] flex items-start gap-1.5 p-1.5 rounded-lg bg-stone-900/80 border border-stone-800"
                >
                  {ev.succeeded ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span className="text-stone-200 leading-snug">
                    <b className="font-mono">{ev.timeStr}</b> 敵JG{ev.enemySide}露出（自{ev.mySide}）→ {ev.actionSummary}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 中段：1. デス原因自動解剖 ＆ 4. オブジェクト60秒前準備採点 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* 1. デス原因自動解剖 */}
        <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2">
          <div className="text-xs font-black text-rose-300 flex items-center gap-1.5">
            <Skull className="w-4 h-4 text-rose-400" />
            デス原因の自動解剖（被ダメ内訳＆味方距離）
          </div>
          {highRes.topDeathCauseSummary && (
            <p className="text-[11px] font-bold text-rose-200 bg-rose-950/30 border border-rose-800/50 rounded-lg px-2.5 py-1.5">
              {highRes.topDeathCauseSummary}
            </p>
          )}
          {highRes.deathAutopsies.length === 0 ? (
            <p className="text-[11px] text-emerald-400 font-bold">✨ 0デス試合！素晴らしい生存管理です。</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {highRes.deathAutopsies.map((d, i) => {
                const study = DEATH_STUDY_LINK[d.category];
                return (
                  <div key={i} className="p-2 rounded-lg bg-stone-900/80 border border-stone-800 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-black text-stone-100">
                        <span className="font-mono text-rose-300 mr-1.5">{d.timeStr}</span>
                        {d.categoryLabel}
                      </span>
                      <span className="text-[10px] text-stone-400 font-mono">敵{d.attackersCount}人</span>
                    </div>
                    <p className="text-[10px] text-stone-400 leading-snug">{d.summary}</p>
                    {study && (
                      <Link
                        href={study.href}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                      >
                        <BookOpen className="w-3 h-3" />
                        {study.label}
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. オブジェクト出現 60秒前準備採点 */}
        <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2">
          <div className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
            🐉 オブジェクト 60秒前準備チェック（買い物・視界・無死）
          </div>
          {highRes.objectivePreps.length === 0 ? (
            <p className="text-[11px] text-stone-500">エリートモンスター獲得イベントがありません。</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {highRes.objectivePreps.map((op, i) => (
                <div
                  key={i}
                  className="p-2 rounded-lg bg-stone-900/80 border border-stone-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-stone-400">{op.timeStr}</span>
                    <span className="font-bold text-stone-100">{op.monsterLabel}</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded font-black ${
                        op.securedByUs ? 'bg-emerald-950/60 text-emerald-300' : 'bg-rose-950/60 text-rose-300'
                      }`}
                    >
                      {op.securedByUs ? '味方獲得' : '敵獲得'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10px]">
                    <span className={op.preBought ? 'text-emerald-400' : 'text-stone-500'}>
                      買{op.preBought ? '○' : '×'}
                    </span>
                    <span className={op.preWarded ? 'text-emerald-400' : 'text-stone-500'}>
                      視{op.preWarded ? '○' : '×'}
                    </span>
                    <span className={op.noPreDeath ? 'text-emerald-400' : 'text-rose-400'}>
                      生{op.noPreDeath ? '○' : '×'}
                    </span>
                    <b className="text-amber-300">{op.prepScore}/3</b>
                    {op.prepScore <= 1 && (
                      <Link
                        href={`/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('オブジェクト')}`}
                        className="text-sky-300 hover:text-sky-200 underline underline-offset-2 font-sans"
                      >
                        復習
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 下段：5. 15分間ミニマップ動線ビューア（SVG重ね描画＋スライダー） */}
      {highRes.minimap.myPath.length > 0 && (
        <div className="p-4 rounded-xl bg-stone-950 border border-stone-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-sky-300 flex items-center gap-1.5">
              <MapIcon className="w-4 h-4 text-sky-400" />
              15分間ミニマップ動線（{myChampion} 青線 vs {opponentChampion || '対面'} 赤線）
            </span>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-stone-400">表示範囲:</span>
              <b className="font-mono text-amber-300">1分 〜 {untilMin}分</b>
            </div>
          </div>

          <input
            type="range"
            min={1}
            max={maxMin}
            value={untilMin}
            onChange={(e) => setUntilMin(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div className="w-full max-w-[260px] mx-auto aspect-square rounded-xl overflow-hidden border border-stone-700 bg-slate-950 relative">
              <svg viewBox="0 0 100 100" className="w-full h-full">
                {/* サモナーズリフト簡易地形（川・レーン・自陣/敵陣） */}
                <rect x="0" y="0" width="100" height="100" fill="#0c141d" />
                <line x1="8" y1="8" x2="92" y2="92" stroke="#1e3a5f" strokeWidth="4" opacity="0.55" />
                <line x1="8" y1="92" x2="92" y2="8" stroke="#334155" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.5" />
                <polyline points="8,92 8,8 92,8" fill="none" stroke="#334155" strokeWidth="1.5" opacity="0.5" />
                <polyline points="8,92 92,92 92,8" fill="none" stroke="#334155" strokeWidth="1.5" opacity="0.5" />
                <text x="10" y="15" fontSize="4.5" fill="#64748b" fontWeight="bold">TOP</text>
                <text x="45" y="52" fontSize="4.5" fill="#64748b" fontWeight="bold">MID</text>
                <text x="80" y="90" fontSize="4.5" fill="#64748b" fontWeight="bold">BOT</text>

                {/* 敵対面の動線（赤線） */}
                {visibleEnemy.length > 1 && (
                  <polyline
                    points={toPolyline(visibleEnemy)}
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="1.4"
                    strokeDasharray="2 1.5"
                    opacity="0.85"
                  />
                )}
                {/* 自分の動線（青線） */}
                {visibleMy.length > 1 && (
                  <polyline
                    points={toPolyline(visibleMy)}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="1.8"
                    opacity="0.95"
                  />
                )}
                {/* 最新分マーカー */}
                {visibleMy.length > 0 && (
                  <circle
                    cx={visibleMy[visibleMy.length - 1].xPct}
                    cy={visibleMy[visibleMy.length - 1].yPct}
                    r="2.6"
                    fill="#38bdf8"
                    stroke="#ffffff"
                    strokeWidth="0.7"
                  />
                )}
                {visibleEnemy.length > 0 && (
                  <circle
                    cx={visibleEnemy[visibleEnemy.length - 1].xPct}
                    cy={visibleEnemy[visibleEnemy.length - 1].yPct}
                    r="2.3"
                    fill="#f43f5e"
                    stroke="#ffffff"
                    strokeWidth="0.6"
                  />
                )}
                {/* 秒単位イベントピン */}
                {visiblePins.map((pin, idx) => (
                  <circle
                    key={idx}
                    cx={pin.xPct}
                    cy={pin.yPct}
                    r="2.1"
                    fill={PIN_COLOR[pin.kind]}
                    stroke="#09090b"
                    strokeWidth="0.5"
                  >
                    <title>{`${pin.timeStr} ${pin.label}`}</title>
                  </circle>
                ))}
              </svg>
            </div>

            <div className="space-y-2 text-[11px]">
              <div className="flex flex-wrap gap-2 text-[10px]">
                <span className="text-sky-300 font-bold">━ 自分({myChampion})</span>
                <span className="text-rose-400 font-bold">┅ 対面({opponentChampion || '敵'})</span>
                <span className="text-emerald-400">● キル</span>
                <span className="text-rose-400">● デス</span>
                <span className="text-amber-400">● オブジェクト</span>
                <span className="text-purple-400">● 敵JG露出</span>
              </div>
              <div className="space-y-1 max-h-44 overflow-y-auto">
                {visiblePins.length === 0 ? (
                  <p className="text-stone-500">この時間帯の座標付きイベントはありません。</p>
                ) : (
                  visiblePins.map((pin, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-stone-300">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: PIN_COLOR[pin.kind] }}
                      />
                      <span className="font-mono text-stone-400">{pin.timeStr}</span>
                      <span className="truncate">{pin.label}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
