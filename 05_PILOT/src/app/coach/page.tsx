'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  Bot, ArrowLeft, ArrowRight, Swords, BookOpen, Compass, ShieldAlert, Sparkles, RefreshCw, Zap,
  BarChart3, TrendingUp
} from 'lucide-react';
import MatchupBlueprintCard from './MatchupBlueprintCard';
import StatsAnalyzerTab from './StatsAnalyzerTab';
import PostGameTab from './PostGameTab';
import { CoachRiotIdProvider, CoachRiotIdBar } from './riotIdContext';

type TabKey = 'blueprint' | 'postgame' | 'analyzer';

// 試合の流れ（前 → 後 → スタッツ）の順に並べる
const TABS: { key: TabKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'blueprint', label: '試合前', Icon: Swords },
  { key: 'postgame', label: '試合後', Icon: TrendingUp },
  { key: 'analyzer', label: 'スタッツ分析', Icon: BarChart3 },
];

const normalizeCoachLane = (raw?: string | null): string => {
  const up = (raw || '').trim().toUpperCase();
  if (!up) return 'JUNGLE';
  if (up === 'JG' || up === 'JUNGLE') return 'JUNGLE';
  if (up === 'BOT' || up === 'BOTTOM' || up === 'ADC') return 'ADC';
  if (up === 'SUP' || up === 'SUPPORT' || up === 'UTILITY') return 'SUP';
  if (up === 'TOP' || up === 'MID' || up === 'MIDDLE') return up === 'MIDDLE' ? 'MID' : up;
  if (typeof console !== 'undefined') {
    console.warn(`[coach] 未知のレーンキー "${raw}" が指定されたため、既定値 JUNGLE にフォールバックしました`);
  }
  return 'JUNGLE';
};

const DEFAULT_MATCHUP_BY_LANE: Record<string, { my: string; enemy: string }> = {
  TOP: { my: 'Darius', enemy: 'Aatrox' },
  JUNGLE: { my: 'JarvanIV', enemy: 'LeeSin' },
  MID: { my: 'Zed', enemy: 'Ahri' },
  ADC: { my: 'Jinx', enemy: 'Lucian' },
  SUP: { my: 'Thresh', enemy: 'Nautilus' },
};

function CoachPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  // タブはURL(?tab=)に持たせる。再読み込み・戻るボタン・リンク共有でも同じタブが開く(2026-10-05)
  const qTab = searchParams.get('tab');
  // matchup-memo は旧ポータルの通知リンク互換。tempo（テンポ）と reflection（振り返りノート）は
  // 「試合後」へ統合した旧タブ(2026-10-06)
  const activeTab: TabKey =
    qTab === 'matchup-memo' || qTab === 'tempo' || qTab === 'reflection' ? 'postgame'
    : TABS.some((t) => t.key === qTab) ? (qTab as TabKey)
    : 'blueprint';
  const setActiveTab = (tab: TabKey) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === 'blueprint') params.delete('tab');
    else params.set('tab', tab);
    const qs = params.toString();
    router.push(qs ? `/coach?${qs}` : '/coach', { scroll: false });
  };

  // URLクエリパラメータの取得
  const qMy = searchParams.get('my') || searchParams.get('champion');
  const qEnemy = searchParams.get('enemy');
  const qLane = searchParams.get('lane');
  const initialLane = normalizeCoachLane(qLane);
  const initialPair = DEFAULT_MATCHUP_BY_LANE[initialLane] || DEFAULT_MATCHUP_BY_LANE.TOP;

  // 対面設計図用ステート（URLパラメータを最優先で初期値に採用し、レーン指定時はそのレーンの代表対面と連動）
  const [myChamp, setMyChamp] = useState(() => qMy || initialPair.my);
  const [enemyChamp, setEnemyChamp] = useState(() => qEnemy || initialPair.enemy);
  const [lane, setLane] = useState(() => initialLane);
  const [isSampleView, setIsSampleView] = useState(() => !qMy && !qEnemy);

  // URLのチャンピオン指定・レーン指定が後から変わった時に反映
  useEffect(() => {
    if (qMy && qMy !== myChamp) {
      setMyChamp(qMy);
      setIsSampleView(false);
    }
  }, [qMy]);
  useEffect(() => {
    if (qEnemy && qEnemy !== enemyChamp) {
      setEnemyChamp(qEnemy);
      setIsSampleView(false);
    }
  }, [qEnemy]);
  useEffect(() => {
    if (qLane) {
      const normalized = normalizeCoachLane(qLane);
      if (normalized !== lane) {
        setLane(normalized);
        if (!qMy && !qEnemy) {
          const pair = DEFAULT_MATCHUP_BY_LANE[normalized] || DEFAULT_MATCHUP_BY_LANE.TOP;
          setMyChamp(pair.my);
          setEnemyChamp(pair.enemy);
        }
      }
    }
  }, [qLane]);

  const handleLaneChange = (nextLane: string) => {
    const normalized = normalizeCoachLane(nextLane);
    setLane(normalized);
    if (isSampleView) {
      const pair = DEFAULT_MATCHUP_BY_LANE[normalized] || DEFAULT_MATCHUP_BY_LANE.TOP;
      setMyChamp(pair.my);
      setEnemyChamp(pair.enemy);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* ページタイトル */}
        <div className="border-b border-zinc-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
              <Bot className="w-6 h-6 md:w-7 md:h-7 text-amber-400" />
              🤖 AI戦術コーチング・コクピット
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              試合前の対面設計図から、試合後の深層分析・自動レビュー・振り返りまでを1画面にまとめたAIコーチです（試合中は最前面透過HUD /overlay をご利用ください）。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <Link
              href="/mypool"
              className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-black transition flex items-center gap-1.5 shadow-xs"
              title="メインJG 6体の苦手対面トップ3と対策要点を一覧確認"
            >
              <span>🎯 マイプール対策 (/mypool)</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/pregame"
              className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black transition flex items-center gap-1.5 shadow-xs"
              title="試合前30秒で要点確認できるJG専用ブリーフ画面"
            >
              <span>⚡ 試合前ブリーフ (/pregame)</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Riot ID バー（コンパクト配置・非stickyで縦スペースを確保） */}
        <CoachRiotIdBar />

        {/* ナビゲーションタブ */}
        <div className="flex items-center gap-2 border-b border-zinc-800 pb-2 overflow-x-auto [&>button]:shrink-0">
          {TABS.map(({ key, label, Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeTab === key
                  ? 'bg-amber-500 text-zinc-950 font-black shadow-md'
                  : 'bg-zinc-900/60 border border-zinc-800 text-zinc-300 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* タブ 1: 試合前（SPEC 53: マッチアップ選択 → 結論3点 → 序盤プランに集約） */}
        {activeTab === 'blueprint' && (
          <div className="space-y-4">
            {/* クイック選択プリセット（JG中心） */}
            <div className="p-2.5 bg-zinc-900/60 border border-zinc-800 rounded-xl flex items-center gap-2 overflow-x-auto text-xs">
              <span className="text-[11px] font-bold text-zinc-400 shrink-0">定番対面:</span>
              {[
                { my: 'JarvanIV', enemy: 'LeeSin', lane: 'JUNGLE', label: 'JarvanIV vs LeeSin (JG)' },
                { my: 'Zyra', enemy: 'Vi', lane: 'JUNGLE', label: 'Zyra vs Vi (JG)' },
                { my: 'Darius', enemy: 'Aatrox', lane: 'TOP', label: 'Darius vs Aatrox (TOP)' },
                { my: 'Zed', enemy: 'Ahri', lane: 'MID', label: 'Zed vs Ahri (MID)' },
                { my: 'Jinx', enemy: 'Lucian', lane: 'ADC', label: 'Jinx vs Lucian (ADC)' },
              ].map((p) => (
                <button
                  key={p.label}
                  onClick={() => { setMyChamp(p.my); setEnemyChamp(p.enemy); setLane(p.lane); setIsSampleView(false); }}
                  className={`px-2.5 py-1 rounded-lg border font-bold shrink-0 transition-colors cursor-pointer ${
                    myChamp === p.my && enemyChamp === p.enemy && lane === p.lane
                      ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                      : 'bg-zinc-950 border-zinc-800 hover:border-amber-500 text-zinc-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {isSampleView && (
              <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                サンプル表示中（{myChamp} vs {enemyChamp} / {lane === 'JUNGLE' ? 'JG' : lane}）— 下のプルダウンから対面を選ぶと即座に切り替わります。
              </div>
            )}

            {/* 対面設計図カード */}
            <MatchupBlueprintCard
              myChampion={myChamp}
              enemyChampion={enemyChamp}
              lane={lane}
              onMyChampionChange={(v) => { setMyChamp(v); setIsSampleView(false); }}
              onEnemyChampionChange={(v) => { setEnemyChamp(v); setIsSampleView(false); }}
              onLaneChange={handleLaneChange}
            />
          </div>
        )}

        {/* タブ 2: スタッツ深層分析 */}
        {activeTab === 'analyzer' && (
          <StatsAnalyzerTab />
        )}

        {/* タブ: 試合後（詳細分析・試合メモ・集団戦・自動振り返り） */}
        {activeTab === 'postgame' && (
          <PostGameTab initialMatchId={searchParams.get('matchId')} />
        )}


      </div>
    </div>
  );
}

export default function CoachPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-zinc-500 text-xs">ロード中...</div>}>
      <CoachRiotIdProvider>
        <CoachPageContent />
      </CoachRiotIdProvider>
    </Suspense>
  );
}
