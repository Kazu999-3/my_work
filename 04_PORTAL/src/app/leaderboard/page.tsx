'use client';

import { useEffect, useState, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Spinner, SkeletonList } from '../../components/Feedback';
import Image from 'next/image';
import { getChampIcon } from '../../lib/ddragonClient';
import RosterPanel from './RosterPanel';
import SynergyPanel from './SynergyPanel';
import { Trophy, Activity, Info, Users, HeartHandshake, Sparkles, Sliders, Grid3x3, ChevronDown } from 'lucide-react';
import { RankMedalIcon } from '../../components/RankMedalIcon';
import { LaneBadge } from '../balancer/_parts/helpers';

type Role = 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP';
const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

interface PlayerStats {
  name: string;
  discordId: string;
  mmr: number;
  games: number;
  winRate: string;
  rankBadge: { name: string; color: string; bg: string };
}

interface LeaderboardData {
  TOP: PlayerStats[];
  JG: PlayerStats[];
  MID: PlayerStats[];
  ADC: PlayerStats[];
  SUP: PlayerStats[];
}

export type LeaderboardTab = 'ranking' | 'roster' | 'synergy' | 'meta' | 'winrate';

function LeaderboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const initialTab: LeaderboardTab = ['ranking', 'roster', 'synergy', 'meta', 'winrate'].includes(rawTab as any)
    ? (rawTab as LeaderboardTab)
    : 'ranking';

  const [data, setData] = useState<LeaderboardData>({
    TOP: [], JG: [], MID: [], ADC: [], SUP: []
  });
  const [loading, setLoading] = useState(true);
  // 初回取得が終わったか（最低試合数の変更時は全画面ローディングにしないための判定）
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTab, setActiveTab] = useState<LeaderboardTab>(initialTab);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['ranking', 'roster', 'synergy', 'meta', 'winrate'].includes(tabParam as any)) {
      setActiveTab(tabParam as LeaderboardTab);
    }
  }, [searchParams]);

  const handleTabChange = (tab: LeaderboardTab) => {
    setActiveTab(tab);
    router.replace(`/leaderboard?tab=${tab}`, { scroll: false });
  };

  // メタ統計
  const [metaData, setMetaData] = useState<any[] | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metaMinGames, setMetaMinGames] = useState(2);
  const [metaSortKey, setMetaSortKey] = useState<'games' | 'winRate' | 'avgKda'>('games');
  const [metaSortDir, setMetaSortDir] = useState<'asc' | 'desc'>('desc');
  const [showMetaPlayers, setShowMetaPlayers] = useState(true);

  const toggleMetaSort = (key: 'games' | 'winRate' | 'avgKda') => {
    if (metaSortKey === key) {
      setMetaSortDir(d => d === 'desc' ? 'asc' : 'desc');
    } else {
      setMetaSortKey(key);
      setMetaSortDir('desc');
    }
  };

  const sortedMetaData = (rows: any[]) => {
    const sorted = [...rows].sort((a, b) => (a[metaSortKey] - b[metaSortKey]));
    return metaSortDir === 'desc' ? sorted.reverse() : sorted;
  };

  // 最低試合数で絞り込んだ後のメタ統計（0件案内の判定にも使う）
  const filteredMetaRows = metaData
    ? sortedMetaData(metaData.filter((r) => r.games >= metaMinGames))
    : [];

  const fetchMetaData = async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const res = await fetch('/api/leaderboard/meta');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '取得に失敗しました');
      setMetaData(data.rows || []);
    } catch (e) {
      console.error('meta stats fetch failed', e);
      // 失敗を「集計対象なし（0件）」と混同しないよう、エラーとして保持する
      setMetaError(e instanceof Error ? e.message : 'メタ統計の取得に失敗しました');
    } finally {
      setMetaLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'meta' || metaData !== null || metaLoading || metaError) return;
    fetchMetaData();
    // fetchMetaData は再読み込みボタンからも呼ぶため依存には含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, metaData, metaLoading, metaError]);

  const [minGames, setMinGames] = useState<number>(3);
  const [search, setSearch] = useState('');
  const [sortMetric, setSortMetric] = useState<'mmr' | 'winRate' | 'games'>('mmr');
  const [mobileRole, setMobileRole] = useState<Role | 'ALL'>('ALL');

  // 順位は「絞り込み前の全員」を選択中の並びで並べた位置。名前検索で絞り込んでも
  // 本来の順位バッジを維持する（絞り込み後の並びで振り直すと誰でも1位表示になるため）。
  const getSortedRows = (rows: PlayerStats[]): { player: PlayerStats; rank: number }[] => {
    const sorted = [...rows].sort((a, b) => {
      if (sortMetric === 'winRate') return parseFloat(b.winRate) - parseFloat(a.winRate);
      if (sortMetric === 'games') return b.games - a.games;
      return b.mmr - a.mmr;
    });
    const ranked = sorted.map((player, idx) => ({ player, rank: idx + 1 }));
    if (!search.trim()) return ranked;
    const q = search.trim().toLowerCase();
    return ranked.filter(({ player }) => player.name.toLowerCase().includes(q));
  };

  const [isGuideOpen, setIsGuideOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchLeaderboard() {
      setLoading(true);
      try {
        const res = await fetch(`/api/leaderboard?minGames=${minGames}`);
        const newLeaderboard = await res.json();
        if (!res.ok) throw new Error(newLeaderboard.error || '取得に失敗しました');
        if (cancelled) return;
        setData(newLeaderboard);
        setLoadError(null);
        setHasLoaded(true);
      } catch (e) {
        if (cancelled) return;
        console.error("fetchLeaderboard Error:", e);
        // 失敗を「対象データなし」と混同しないよう、エラーとして保持する
        setLoadError(e instanceof Error ? e.message : '順位表の取得に失敗しました');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchLeaderboard();
    return () => { cancelled = true; };
  }, [minGames, reloadKey]);

  // 全画面ローディングは初回取得時だけ。最低試合数の変更など再取得時は
  // タブ内の表示だけを更新し、画面全体を隠さない。
  if (loading && !hasLoaded && !loadError) {
    return (
      <div className="min-h-screen bg-background py-6 md:py-10 px-4 sm:px-6 lg:px-10">
        <div className="max-w-4xl mx-auto space-y-4">
          <Spinner
            label="リーダーボードを読み込み中..."
            description="ロール別MMR順位・勝率・メンバー統計データを取得しています"
            className="py-8"
          />
          <SkeletonList rows={6} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background py-6 md:py-10 px-4 sm:px-6 lg:px-10 text-foreground-soft">
      <div className="max-w-[1680px] w-full mx-auto space-y-5">

        {/* ヘッダー */}
        <div className="bg-surface dark:bg-stone-900 border border-border/90 dark:border-stone-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
          <div className="flex items-center gap-3">
            <div className="text-2xl p-2.5 bg-primary-50 dark:bg-primary-950/40 rounded-xl border border-primary-edge-soft/80 dark:border-primary-edge-strong/60 shrink-0 text-primary-600">
              <Trophy size={24} />
            </div>
            <div>
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-base sm:text-lg font-black tracking-tight text-foreground dark:text-stone-100 min-w-0">
                  KTM 順位表 ＆ コミュニティ名簿
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/40 border border-primary-edge dark:border-primary-edge-strong text-primary-800 dark:text-primary-300 text-[10px] font-extrabold whitespace-nowrap shrink-0">
                  コミュニティ
                </span>
              </div>
              <p className="text-[11px] text-muted-strong font-medium mt-0.5">
                レーン別MMR順位（TOP/JG/MID/ADC/SUP）・メンバー名簿・デュオ相性・メタ統計（採用率/勝率の高いチャンピオン集計）・レーン別勝率
                <span className="ml-2">
                  <Link href="/guide#portal-mmr" className="text-primary-700 hover:underline font-bold">
                    📖 推定MMRランクの見方・帯基準(最高レーン1450)ガイド
                  </Link>
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* 💡 推定MMRランク・順位表の見方（折りたたみ） */}
        <details className="bg-surface dark:bg-stone-900 border border-border/90 dark:border-stone-800 rounded-2xl text-xs group shadow-2xs">
          <summary className="p-3.5 sm:p-4 cursor-pointer flex items-center gap-2 font-bold text-primary-700 dark:text-primary-400 list-none select-none">
            <Info className="h-4 w-4 shrink-0" />
            <span>💡 推定MMRランク・順位表の仕組みについて（クリックで展開）</span>
            <ChevronDown className="h-4 w-4 ml-auto transition-transform duration-300 group-open:rotate-180 text-muted" />
          </summary>
          <div className="px-4 pb-4 pt-1 grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-border/50">
            <div className="bg-surface-subtle dark:bg-stone-800/40 p-3 rounded-xl border border-border/60 space-y-1">
              <span className="font-black text-primary-700 dark:text-primary-400 block">SoloQランク vs 推定MMRランク</span>
              <p className="text-muted leading-relaxed">
                SoloQランクはRiot公式のソロランク指標、推定MMRランクは本サーバーのカスタム戦績から算出される内部推定値です。チーム分けや帯分けにはこの推定MMRランクが使われます。
              </p>
            </div>
            <div className="bg-surface-subtle dark:bg-stone-800/40 p-3 rounded-xl border border-border/60 space-y-1">
              <span className="font-black text-primary-700 dark:text-primary-400 block">レーン別MMRと延べ人数</span>
              <p className="text-muted leading-relaxed">
                この順位表はロールごとの適性を考慮した「レーン別MMR」を表示しています。複数ロールで出場したプレイヤーは各ロールに計上されるため、各列の合計件数（延べ件数）は名簿の実人数（ユニーク人数）とは一致しません。
              </p>
            </div>
            <div className="bg-surface-subtle dark:bg-stone-800/40 p-3 rounded-xl border border-border/60 space-y-1">
              <span className="font-black text-amber-700 dark:text-amber-400 block">初参加者のMMR初期値（仮値）</span>
              <p className="text-muted leading-relaxed">
                初参加プレイヤーはSoloQランクから推定した初期値（仮値）からスタートし、カスタム戦に出場するごとに実力相応の確定MMRへと収束・変動します。
              </p>
            </div>
          </div>
        </details>

        {/* 1段フラット タブナビゲーション */}
        <div className="flex justify-center px-1">
          <div className="inline-flex items-center gap-1.5 p-1 bg-surface-subtle dark:bg-stone-900 rounded-2xl border border-border dark:border-stone-800 shadow-2xs max-w-full overflow-x-auto scrollbar-none">
            {[
              { id: 'ranking', label: 'ロール別順位', icon: <Trophy className="w-4 h-4 text-primary-500" /> },
              { id: 'roster', label: 'メンバー名簿', icon: <Users className="w-4 h-4 text-primary-500" /> },
              { id: 'synergy', label: 'デュオ相性', icon: <HeartHandshake className="w-4 h-4 text-success-500" /> },
              { id: 'meta', label: 'メタ統計', icon: <Sparkles className="w-4 h-4 text-amber-500" /> },
              { id: 'winrate', label: 'レーン別勝率', icon: <Activity className="w-4 h-4 text-secondary-500" /> },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabChange(tab.id as LeaderboardTab)}
                  className={`flex items-center gap-1.5 px-3 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-surface dark:bg-primary-500/20 text-foreground dark:text-primary-300 dark:ring-1 dark:ring-primary-edge-strong shadow-xs font-black'
                      : 'text-muted dark:text-stone-400 hover:text-foreground dark:hover:text-stone-200 hover:bg-surface-hover/60 dark:hover:bg-stone-800/60'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* プレイヤー名簿タブ */}
        {activeTab === 'roster' && <RosterPanel />}

        {/* チーム相性タブ */}
        {activeTab === 'synergy' && <SynergyPanel />}

        {/* レーン別勝率マトリクスタブ */}
        {activeTab === 'winrate' && <WinrateMatrixPanel />}

        {/* メタ統計タブ */}
        {activeTab === 'meta' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-surface/90 p-4 rounded-2xl border border-border/90 shadow-2xs">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-muted">最低試合数:</span>
                  {[1, 2, 3, 5].map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => setMetaMinGames(cnt)}
                      className={`px-3 py-1 rounded-xl text-xs font-black transition cursor-pointer ${
                        metaMinGames === cnt
                          ? 'bg-primary-600 text-white'
                          : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                      }`}
                    >
                      {cnt}戦以上
                    </button>
                  ))}
                </div>

                <div className="h-4 w-px bg-stone-300 hidden sm:block"></div>

                {/* 使用プレイヤー情報の切り替えトグル */}
                <button
                  type="button"
                  onClick={() => setShowMetaPlayers(!showMetaPlayers)}
                  className={`px-3 py-1 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                    showMetaPlayers
                      ? 'bg-primary-600 text-white shadow-xs'
                      : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                  }`}
                  title="各チャンピオンを誰が使用したかを表示/非表示に切り替えます"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{showMetaPlayers ? '👤 使用者を表示中' : '👤 使用者を非表示'}</span>
                </button>
              </div>

              <span className="text-xs text-muted-strong font-bold">
                ※ KTMカスタム内での実戦集計データ
              </span>
            </div>

            {/* KDAの読み方（スマホでは表見出しの注釈が見えないため常時表示） */}
            <p className="text-[11px] text-muted font-medium">
              ※平均KDA＝全試合合計の（キル＋アシスト）÷デスです。3.0以上が好成績の目安です（デス合計が0の場合はキル＋アシストの合計を表示します）。
            </p>

            {/* スマホ用並び替え（デスクトップは表見出しクリックで並び替え） */}
            <div className="flex md:hidden flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-muted">並び替え:</span>
              {([
                { key: 'games', label: 'ピック数順' },
                { key: 'winRate', label: '勝率順' },
                { key: 'avgKda', label: '平均KDA順' },
              ] as const).map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={metaSortKey === key}
                  onClick={() => toggleMetaSort(key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                    metaSortKey === key
                      ? 'bg-stone-800 text-white dark:bg-primary-600'
                      : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                  }`}
                >
                  {label}{metaSortKey === key ? (metaSortDir === 'desc' ? ' ▼' : ' ▲') : ''}
                </button>
              ))}
            </div>

            {metaLoading ? (
              <div className="py-12 text-center text-xs font-bold text-muted-strong animate-pulse">
                メタ統計を集計中...
              </div>
            ) : metaError ? (
              <div role="alert" className="py-10 px-4 text-center bg-danger-100 dark:bg-danger-950/40 rounded-2xl border border-danger-edge space-y-3">
                <p className="text-sm font-black text-danger-700 dark:text-danger-300">⚠️ メタ統計の取得に失敗しました</p>
                <p className="text-xs font-bold text-danger-700/80 dark:text-danger-300/80 break-words">{metaError}</p>
                <button
                  type="button"
                  onClick={fetchMetaData}
                  className="px-4 py-2 min-h-[44px] rounded-xl bg-danger-600 hover:bg-danger-500 text-white text-xs font-black transition cursor-pointer"
                >
                  再読み込み
                </button>
              </div>
            ) : !metaData || metaData.length === 0 ? (
              <div className="py-12 px-4 text-center bg-surface rounded-2xl border border-border space-y-1.5">
                <p className="text-xs font-bold text-faint">集計対象の試合データがありません</p>
                <p className="text-[11px] text-muted">チャンピオンが記録されたカスタム試合が記録されると、ここにピック数・勝率・平均KDAが表示されます。</p>
              </div>
            ) : filteredMetaRows.length === 0 ? (
              <div className="py-12 px-4 text-center bg-surface rounded-2xl border border-border space-y-3">
                <p className="text-xs font-bold text-faint">最低試合数「{metaMinGames}戦以上」に一致するチャンピオンがいません</p>
                <p className="text-[11px] text-muted">最低試合数を下げると表示される場合があります。</p>
                {metaMinGames > 1 && (
                  <button
                    type="button"
                    onClick={() => setMetaMinGames(1)}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs font-black transition cursor-pointer"
                  >
                    1戦以上で表示する
                  </button>
                )}
              </div>
            ) : (
              <>
              {/* スマホ用カード表示 */}
              <div className="md:hidden space-y-3">
                {filteredMetaRows.map((row) => (
                  <div key={row.champion} className="bg-surface rounded-2xl border border-border p-4 shadow-xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={getChampIcon(row.champion)}
                          alt={row.champion}
                          className="w-8 h-8 rounded-lg border border-border shrink-0"
                        />
                        <span className="font-black text-sm text-foreground truncate">{row.champion}</span>
                      </div>
                      <span className={`text-sm font-black font-mono shrink-0 ${row.winRate >= 60 ? 'text-success-600' : row.winRate <= 40 ? 'text-danger-600' : 'text-foreground-soft'}`}>
                        勝率 {row.winRate}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-strong font-bold bg-surface-subtle px-3 py-2 rounded-xl border border-border/60">
                      <span>ピック数: <strong className="text-foreground font-mono">{row.games}試合</strong></span>
                      <span>平均KDA: <strong className="text-foreground font-mono">{row.avgKda}</strong></span>
                    </div>
                    {showMetaPlayers && row.players && row.players.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {row.players.map((p: any) => (
                          <Link
                            key={p.name}
                            href={`/player/${encodeURIComponent(p.name)}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-subtle hover:bg-primary-100 border border-border text-foreground-soft text-xs whitespace-nowrap"
                          >
                            <span className="font-bold">{p.name}</span>
                            <span className="text-[11px] text-muted-strong font-mono">
                              ({p.wins}W{p.games - p.wins}L)
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* デスクトップ用テーブル（見出し行固定） */}
              <div className="hidden md:block bg-surface rounded-2xl border border-border overflow-hidden shadow-xs">
                <div className="overflow-auto max-h-[70vh]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 z-20 bg-surface-subtle shadow-2xs">
                      <tr className="bg-surface-subtle/95 text-foreground-subtle border-b border-border font-black">
                        <th className="p-3 sticky left-0 z-30 bg-surface shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)] min-w-[130px] sm:min-w-[160px]">チャンピオン</th>
                        <th className="p-3 cursor-pointer hover:text-primary-700 whitespace-nowrap" onClick={() => toggleMetaSort('games')}>
                          ピック数 {metaSortKey === 'games' && (metaSortDir === 'desc' ? '▼' : '▲')}
                        </th>
                        <th className="p-3 cursor-pointer hover:text-primary-700 whitespace-nowrap" onClick={() => toggleMetaSort('winRate')}>
                          勝率 {metaSortKey === 'winRate' && (metaSortDir === 'desc' ? '▼' : '▲')}
                        </th>
                        <th className="p-3 cursor-pointer hover:text-primary-700 whitespace-nowrap" onClick={() => toggleMetaSort('avgKda')}>
                          <span title="(キル+アシスト)÷デスの平均値（3.0以上で好成績の目安）">平均KDA</span> {metaSortKey === 'avgKda' && (metaSortDir === 'desc' ? '▼' : '▲')}
                        </th>
                        {showMetaPlayers && (
                          <th className="p-3 min-w-[140px] sm:min-w-[200px]">主な使用者 (試合数・勝率)</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-foreground-subtle">
                      {filteredMetaRows.map((row) => (
                        <tr key={row.champion} className="hover:bg-background transition">
                          <td className="p-3 font-black text-foreground whitespace-nowrap sticky left-0 z-10 bg-surface shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)] align-middle">
                            <div className="flex items-center gap-2">
                              <img
                                src={getChampIcon(row.champion)}
                                alt={row.champion}
                                className="w-7 h-7 rounded-lg border border-border shrink-0"
                              />
                              <span>{row.champion}</span>
                            </div>
                          </td>
                          <td className="p-3 font-bold whitespace-nowrap">{row.games}試合</td>
                          <td className="p-3 font-black whitespace-nowrap">
                            <span className={row.winRate >= 60 ? 'text-success-600' : row.winRate <= 40 ? 'text-danger-600' : 'text-foreground-soft'}>
                              {row.winRate}%
                            </span>
                          </td>
                          <td className="p-3 font-mono font-bold whitespace-nowrap">{row.avgKda}</td>
                          {showMetaPlayers && (
                            <td className="p-3">
                              {row.players && row.players.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5 items-center">
                                  {row.players.map((p: any) => (
                                    <Link
                                      key={p.name}
                                      href={`/player/${encodeURIComponent(p.name)}`}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface-subtle hover:bg-primary-100 hover:border-primary-edge border border-border text-foreground-soft text-[11px] transition-colors whitespace-nowrap"
                                      title={`${p.name} の選手カルテを見る`}
                                    >
                                      <span className="font-bold">{p.name}</span>
                                      <span className="text-[10px] text-muted-strong font-mono">
                                        ({p.wins}W{p.games - p.wins}L / {p.winRate}%)
                                      </span>
                                    </Link>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-faint text-[10px]">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              </>
            )}
          </div>
        )}

        {/* ロール別ランキングタブ */}
        {activeTab === 'ranking' && (
          <div className="space-y-4">
            {/* コントロールバー */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-surface/90 p-4 rounded-2xl border border-border/90 shadow-2xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-muted">最低試合数:</span>
                {[1, 3, 5, 10].map((cnt) => (
                  <button
                    key={cnt}
                    onClick={() => setMinGames(cnt)}
                    className={`px-3 py-1 rounded-xl text-xs font-black transition cursor-pointer ${
                      minGames === cnt
                        ? 'bg-primary-600 text-white'
                        : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                    }`}
                  >
                    {cnt}戦以上
                  </button>
                ))}
              </div>

              {/* プレイヤー名検索 */}
              <div className="flex items-center gap-2 min-w-[200px] max-w-xs flex-1">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="プレイヤー名で絞り込み..."
                  className="w-full bg-background border border-border rounded-xl px-3 py-1.5 text-xs font-bold text-foreground-soft placeholder-stone-400 focus:outline-none focus:border-primary-edge-strong focus:bg-surface transition"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="text-faint hover:text-foreground-subtle text-xs px-2 py-1 rounded-lg bg-surface-subtle cursor-pointer"
                  >
                    クリア
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-muted">ソート:</span>
                {(['mmr', 'winRate', 'games'] as const).map((metric) => (
                  <button
                    key={metric}
                    onClick={() => setSortMetric(metric)}
                    className={`px-3 py-1 rounded-xl text-xs font-black transition cursor-pointer ${
                      sortMetric === metric
                        ? 'bg-stone-800 text-white dark:bg-primary-600'
                        : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                    }`}
                  >
                    {metric === 'mmr' ? 'MMR順' : metric === 'winRate' ? '勝率順' : '試合数順'}
                  </button>
                ))}
              </div>
            </div>

            {/* 注記バー（レーン別MMRと延べ人数について） */}
            <div className="text-[11px] text-muted font-medium bg-surface-subtle dark:bg-stone-900 px-3.5 py-2 rounded-xl border border-border dark:border-stone-800 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-primary-600 shrink-0" />
              <span>
                ※この表は「{sortMetric === 'winRate' ? '勝率' : sortMetric === 'games' ? '試合数' : 'レーン別MMR'}」順で表示しています（順位バッジは、名前検索で絞り込んでも本来の順位のままです）。複数レーンで出場したプレイヤーは各レーンに計上されるため、全ロールの合計件数（延べ件数）は名簿の実人数（ユニーク人数）とは一致しません。
              </span>
            </div>

            {/* 再取得中はタブ内だけに読み込み表示（全画面ローディングにしない） */}
            {loading && (hasLoaded || loadError) && (
              <div aria-live="polite" className="flex items-center gap-2 text-[11px] font-bold text-muted-strong bg-surface-subtle px-3.5 py-2 rounded-xl border border-border">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-primary-500 border-t-transparent animate-spin shrink-0" />
                <span>最低試合数「{minGames}戦以上」で順位表を更新中...</span>
              </div>
            )}

            {/* 取得失敗時は「対象データなし」に見せず、エラーと再読み込みを出す */}
            {loadError && !loading && (
              <div role="alert" className="py-8 px-4 text-center bg-danger-100 dark:bg-danger-950/40 rounded-2xl border border-danger-edge space-y-3">
                <p className="text-sm font-black text-danger-700 dark:text-danger-300">⚠️ 順位表の取得に失敗しました</p>
                <p className="text-xs font-bold text-danger-700/80 dark:text-danger-300/80 break-words">{loadError}</p>
                {hasLoaded && (
                  <p className="text-[11px] text-muted">下の表は前回取得できた内容を表示しています。</p>
                )}
                <button
                  type="button"
                  onClick={() => setReloadKey((k) => k + 1)}
                  className="px-4 py-2 min-h-[44px] rounded-xl bg-danger-600 hover:bg-danger-500 text-white text-xs font-black transition cursor-pointer"
                >
                  再読み込み
                </button>
              </div>
            )}

            {/* 初回取得に失敗した場合は空の表（対象データなし）を出さない */}
            {(!loadError || hasLoaded) && (
            <>
            {/* スマホ用ロール切り替えピル（md以上では非表示） */}
            <div className="flex md:hidden items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setMobileRole('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black shrink-0 transition ${
                  mobileRole === 'ALL'
                    ? 'bg-primary-600 text-white shadow-xs'
                    : 'bg-surface border border-border text-muted'
                }`}
              >
                🌐 全レーン並列
              </button>
              {ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setMobileRole(role)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black shrink-0 transition ${
                    mobileRole === role
                      ? 'bg-primary-600 text-white shadow-xs'
                      : 'bg-surface border border-border text-muted'
                  }`}
                >
                  {role} ({getSortedRows(data[role] || []).length})
                </button>
              ))}
            </div>

            {/* 5レーングリッド */}
            <div aria-busy={loading} className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4 ${loading && hasLoaded ? 'opacity-60' : ''}`}>
              {ROLES.filter((role) => mobileRole === 'ALL' || mobileRole === role).map((role) => {
                const rows = getSortedRows(data[role] || []);
                return (
                  <div
                    key={role}
                    className="bg-surface rounded-2xl border border-border/90 overflow-hidden shadow-xs flex flex-col"
                  >
                    <div className="bg-gradient-to-r from-stone-50 to-surface-subtle/60 border-b border-border p-3.5 flex items-center justify-between">
                      <LaneBadge
                        role={role}
                        className="font-black text-sm text-foreground tracking-wider uppercase"
                        iconClassName="w-4 h-4"
                      />
                      <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-surface-hover/70 text-muted">
                        {rows.length}名
                      </span>
                    </div>

                    <div className="divide-y divide-stone-100 flex-1 overflow-y-auto max-h-[650px]">
                      {rows.map(({ player, rank }) => {
                        const winRateNum = parseFloat(player.winRate);
                        return (
                          <Link
                            key={player.name + rank}
                            href={`/player/${encodeURIComponent(player.name)}`}
                            className={`p-3 flex items-center justify-between gap-2 transition group ${
                              rank === 1
                                ? 'bg-amber-500/10 hover:bg-amber-500/15 border-l-2 border-l-amber-500'
                                : rank === 2
                                ? 'bg-slate-500/10 hover:bg-slate-500/15 border-l-2 border-l-slate-400'
                                : rank === 3
                                ? 'bg-amber-700/10 hover:bg-amber-700/15 border-l-2 border-l-amber-700'
                                : 'hover:bg-primary-50/40 dark:hover:bg-white/5'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                                rank === 1 ? 'bg-gradient-to-br from-amber-400 to-amber-600 text-stone-950 shadow-xs' :
                                rank === 2 ? 'bg-gradient-to-br from-slate-300 to-slate-400 text-stone-900 shadow-xs' :
                                rank === 3 ? 'bg-gradient-to-br from-amber-600 to-amber-800 text-white shadow-xs' : 'bg-surface-subtle text-muted border border-border'
                              }`}>
                                {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-black text-foreground truncate group-hover:text-primary-700 transition">
                                  {player.name}
                                </div>
                                <div className="text-[10px] text-muted-strong font-medium flex items-center gap-1.5 whitespace-nowrap">
                                  <span className="font-mono whitespace-nowrap">{player.games}戦</span>
                                  <span className={`font-bold font-mono ${
                                    winRateNum >= 60 ? 'text-success-600' : winRateNum <= 40 ? 'text-danger-600' : 'text-muted'
                                  }`}>
                                    {player.winRate}%
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-xs sm:text-sm font-black font-mono text-primary-800 dark:text-primary-400">
                                {player.mmr}
                              </div>
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-black border border-primary-edge-soft/60 bg-primary-100/60 dark:bg-primary-950/40 text-primary-900 dark:text-primary-300 whitespace-nowrap" title={`KTM内部MMRランク: ${player.rankBadge?.name || 'UNRANKED'}`}>
                                {player.rankBadge?.name && player.rankBadge.name !== 'UNRANKED' ? (
                                  <>
                                    <RankMedalIcon rank={player.rankBadge.name} size={12} title={`KTM内部MMRランク: ${player.rankBadge.name}`} />
                                    <span>{player.rankBadge.name}</span>
                                  </>
                                ) : (
                                  'ランクなし'
                                )}
                              </div>
                            </div>
                          </Link>
                        );
                      })}

                      {rows.length === 0 && (
                        <div className="p-8 text-center text-faint text-xs font-bold">
                          {search ? '一致するプレイヤーはいません' : '対象データなし'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </>
            )}
          </div>
        )}

      </div>
    </div>
  );
}

// レーン別勝率マトリクスは専用タブを開いたときだけ読み込む（初期表示を重くしない）。
// 2026-09-23: import だけされて未配線のまま放置されていたのをタブとして復活させた。
const WinrateMatrixPanel = dynamic(() => import('./WinrateMatrixPanel'), {
  ssr: false,
  loading: () => <div className="py-10 text-center text-xs text-faint">読み込み中…</div>,
});


export default function LeaderboardPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Spinner label="リーダーボードを読み込み中..." />
      </div>
    }>
      <LeaderboardContent />
    </Suspense>
  );
}
