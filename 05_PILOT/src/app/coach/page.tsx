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
  // SPEC 72-78: レーン未指定でチャンピオンだけ指定された場合は、固定の JUNGLE ではなく
  // 対象チャンピオン（相手を優先、次に自分）の本職（主）レーンを初期値にする。
  // レーン指定がある場合・どちらも未指定（見本対面）の場合は従来どおり。
  // 手動でレーンを変えた後の挙動（handleLaneChange）・保存値は変えない。
  const initialLane = qLane
    ? normalizeCoachLane(qLane)
    : getPrimaryLaneKey(qEnemy) || getPrimaryLaneKey(qMy) || normalizeCoachLane(qLane);
  const initialPair = DEFAULT_MATCHUP_BY_LANE[initialLane] || DEFAULT_MATCHUP_BY_LANE.TOP;
  // 片側だけ指定されたとき、もう片側の代表対面が指定チャンピオンと同キャラ（ミラー）にならないよう入れ替える
  const initialMy = qMy || (initialPair.my === qEnemy ? initialPair.enemy : initialPair.my);
  const initialEnemy = qEnemy || (initialPair.enemy === qMy ? initialPair.my : initialPair.enemy);

  // 対面設計図用ステート（URLパラメータを最優先で初期値に採用し、レーン指定時はそのレーンの代表対面と連動）
  const [myChamp, setMyChamp] = useState(() => initialMy);
  const [enemyChamp, setEnemyChamp] = useState(() => initialEnemy);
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
              <span>試合の対策と振り返り（コーチ）</span>
            </h1>
            <p className="text-xs text-zinc-300 mt-1.5">
              <strong className="text-amber-300">試合前30秒は「試合前の要点」、詳しい対策・振り返りはこの画面</strong>
              <span className="text-zinc-400">（この画面）。ローディング中の要点確認は</span>
              <Link
                href={`/pregame?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}`}
                className="text-amber-400 hover:text-amber-300 font-bold inline-flex items-center gap-0.5"
              >
                試合前の要点（30秒版）<ArrowRight className="w-3 h-3" />
              </Link>
              <span className="text-zinc-400">へ。</span>
            </p>
            <ul className="text-xs text-zinc-400 mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <li>① 詳しい対面対策：対面対策と初動プラン</li>
              <li>② 試合後：自動振り返りと今の課題</li>
              <li>③ 成績の分析：直近の成績と目標ランクの差</li>
            </ul>
            <p className="text-[11px] text-zinc-500 mt-1">
              利用条件：全機能無料（有料プランなし・AI相談と傾向分析は1日の無料枠を共有するため、ボタンを押した時だけ実行します）
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <Link
              href="/mypool"
              className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-black transition flex items-center gap-1.5 shadow-xs"
              title="よく使うメインJG 6体の苦手対面と対策を一覧確認"
            >
              <span>よく使うキャラの対策</span>
              <span className="text-[10px] font-medium text-rose-200/80 hidden sm:inline">（苦手対面一覧）</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href={`/pregame?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}`}
              className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black transition flex items-center gap-1.5 shadow-xs"
              title="試合直前に30秒で要点確認できるジャングル向け画面（現在の対面を引き継ぎます）"
            >
              <span>試合前の要点</span>
              <span className="text-[10px] font-medium text-amber-200/80 hidden sm:inline">（30秒版）</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/overlay"
              className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition flex items-center gap-1.5"
              title="試合中にゲーム画面へ重ねて表示する小窓（HUD）を開く"
            >
              <span>試合中の小窓</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <PageGuide
          purpose="試合の前・後・成績をまとめて見る画面です。上の3つの切り替え（詳しい対面対策／試合後／成績の分析）で内容が変わります。"
          items={[
            { label: '詳しい対面対策', desc: '相手を選ぶと、対策の結論と初めの動きが出ます' },
            { label: '試合後', desc: '直近の試合の振り返りと、今の課題' },
            { label: '成績の分析', desc: '勝率や弱点の傾向と、目標ランクとの差' },
          ]}
          terms={[
            { term: '対面', meaning: '同じレーンで向かい合う相手キャラ' },
            { term: 'ガンク', meaning: 'ジャングラーがレーンへ行って味方と一緒に敵を倒しに行くこと' },
            { term: 'オブジェクト', meaning: 'ドラゴンやバロンなど、取るとチームが有利になる中立モンスター' },
            { term: 'ビルド', meaning: '買うアイテムの組み合わせと順番' },
          ]}
        />

        {/* ナビゲーションタブ（最上部へ配置し、IDバーはタブ下へスリム配置） */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2 flex-wrap">
          <div className="flex items-center gap-2 overflow-x-auto [&>button]:shrink-0">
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
        </div>

        {/* タブ 1: 詳しい対面対策（SPEC 53 / 54 / 67-91: 読む順と配置を一致させる。
            配置は MatchupBlueprintCard 内で ①対面選択→②統合結論→③AIコーチ質問→詳細 の順） */}
        {activeTab === 'blueprint' && (
          <div className="space-y-4">
            <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
              <span>
                <strong className="text-amber-300">読む順：</strong>① 対面を選ぶ → ② 結論（要点・結論3点・警戒）を確認 → ③ 疑問はAIコーチへ質問（スキル・詳細手順はその下）
              </span>
              <Link
                href={`/pregame?my=${encodeURIComponent(myChamp)}&enemy=${encodeURIComponent(enemyChamp)}`}
                className="text-[11px] font-bold text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 shrink-0"
              >
                <span>ローディング中に30秒で確認するなら「試合前の要点」へ</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            {/* SPEC 66-90: 初期表示の見本対面を自分の選択と誤認しないよう帯で示す。
                自分で対面（自キャラ／相手／定番対面）を選ぶと isSampleView が false になり消える */}
            {isSampleView && (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border-2 border-amber-500/60 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
              >
                <span className="px-2 py-0.5 rounded-md bg-amber-500 text-zinc-950 font-black shrink-0">
                  見本表示中
                </span>
                <span className="text-amber-200">
                  これは見本の対面です。あなたの試合・選択ではありません。下の欄で自分のキャラと相手を選ぶと、選んだ対面の対策に切り替わります。
                </span>
              </div>
            )}

            {/* 対面設計図カード（マッチアップ選択が最上部・定番対面は入力欄直下へ） */}
            <MatchupBlueprintCard
              myChampion={myChamp}
              enemyChampion={enemyChamp}
              lane={lane}
              onMyChampionChange={(v) => { setMyChamp(v); setIsSampleView(false); }}
              onEnemyChampionChange={(v) => { setEnemyChamp(v); setIsSampleView(false); }}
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
