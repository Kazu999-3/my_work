'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  Bot, ArrowLeft, ArrowRight, Swords, BookOpen, Compass, ShieldAlert, Sparkles, RefreshCw, Zap,
  BarChart3, TrendingUp
} from 'lucide-react';
import MatchupBlueprintCard from './MatchupBlueprintCard';
import { getPrimaryLaneKey } from './ChampSelect';
import StatsAnalyzerTab from './StatsAnalyzerTab';
import PostGameTab from './PostGameTab';
import { CoachRiotIdProvider, CoachRiotIdBar } from './riotIdContext';
import PageGuide from '@/components/PageGuide';

type TabKey = 'blueprint' | 'postgame' | 'analyzer';

// 試合の流れ（前 → 後 → スタッツ）の順に並べる
const TABS: { key: TabKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'blueprint', label: '詳しい対面対策', Icon: Swords },
  { key: 'postgame', label: '試合後', Icon: TrendingUp },
  { key: 'analyzer', label: '成績の分析', Icon: BarChart3 },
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

  // URLクエリパラメータの取得（初期サンプルは出さず、未指定時は空文字で待機）
  const qMy = (searchParams.get('my') || searchParams.get('champion') || '').trim();
  const qEnemy = (searchParams.get('enemy') || '').trim();
  const qLane = searchParams.get('lane');
  const initialLane = qLane
    ? normalizeCoachLane(qLane)
    : getPrimaryLaneKey(qEnemy) || getPrimaryLaneKey(qMy) || 'JUNGLE';

  const [myChamp, setMyChamp] = useState(() => qMy);
  const [enemyChamp, setEnemyChamp] = useState(() => qEnemy);
  const [lane, setLane] = useState(() => initialLane);

  const pregameHref =
    myChamp && enemyChamp
      ? `/pregame?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}`
      : '/pregame';

  // URLのチャンピオン指定・レーン指定が後から変わった時に反映
  useEffect(() => {
    if (qMy && qMy !== myChamp) {
      setMyChamp(qMy);
    }
  }, [qMy]);
  useEffect(() => {
    if (qEnemy && qEnemy !== enemyChamp) {
      setEnemyChamp(qEnemy);
    }
  }, [qEnemy]);
  useEffect(() => {
    if (qLane) {
      const normalized = normalizeCoachLane(qLane);
      if (normalized !== lane) {
        setLane(normalized);
      }
    }
  }, [qLane]);

  const handleLaneChange = (nextLane: string) => {
    const normalized = normalizeCoachLane(nextLane);
    setLane(normalized);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-4">

        {/* ページタイトル（1行＋試合前リンク1つに引き算） */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
          <h1 className="text-xl md:text-2xl font-black tracking-tight text-zinc-100 flex items-center gap-2">
            <Bot className="w-6 h-6 text-amber-500" />
            <span>コーチ</span>
          </h1>
          <Link
            href={pregameHref}
            className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-400 text-xs font-bold transition flex items-center gap-1.5 shrink-0"
          >
            <span>試合前の要点（30秒版）</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* ナビゲーションタブ（最上部へ直結） */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2 flex-wrap">
          <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto overflow-x-auto">
            {TABS.map(({ key, label, Icon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`flex flex-1 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  activeTab === key
                    ? 'bg-amber-500 text-white font-black shadow-md'
                    : 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* タブ 1: 詳しい対面対策 */}
        {activeTab === 'blueprint' && (
          <div className="space-y-4">
            {/* 対面設計図カード（マッチアップ選択が最上部・定番対面は入力欄直下へ） */}
            <MatchupBlueprintCard
              myChampion={myChamp}
              enemyChampion={enemyChamp}
              lane={lane}
              onMyChampionChange={(v) => setMyChamp(v)}
              onEnemyChampionChange={(v) => setEnemyChamp(v)}
              onLaneChange={handleLaneChange}
              presetsBar={
                <div className="pt-2.5 border-t border-zinc-800/80 flex items-center gap-2 overflow-x-auto text-xs">
                  <span className="text-[11px] font-bold text-zinc-400 shrink-0">定番対面:</span>
                  {[
                    { my: 'JarvanIV', enemy: 'LeeSin', lane: 'JUNGLE', label: 'ジャーヴァンⅣ vs リー・シン (JG)' },
                    { my: 'Zyra', enemy: 'Vi', lane: 'JUNGLE', label: 'ザイラ vs ヴァイ (JG)' },
                    { my: 'Darius', enemy: 'Aatrox', lane: 'TOP', label: 'ダリウス vs エイトロックス (TOP)' },
                    { my: 'Zed', enemy: 'Ahri', lane: 'MID', label: 'ゼド vs アーリ (MID)' },
                    { my: 'Jinx', enemy: 'Lucian', lane: 'ADC', label: 'ジンクス vs ルシアン (ADC)' },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => { setMyChamp(p.my); setEnemyChamp(p.enemy); setLane(p.lane); }}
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
              }
            />
          </div>
        )}

        {/* タブ 2: スタッツ深層分析 */}
        {activeTab === 'analyzer' && (
          <div className="space-y-4">
            <CoachRiotIdBar />
            <StatsAnalyzerTab />
          </div>
        )}

        {/* タブ: 試合後（詳細分析・試合メモ・集団戦・自動振り返り） */}
        {activeTab === 'postgame' && (
          <div className="space-y-4">
            <CoachRiotIdBar />
            <PostGameTab initialMatchId={searchParams.get('matchId')} />
          </div>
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
