'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { Trophy, TrendingUp, TrendingDown, Minus, Swords, Activity } from 'lucide-react';
import { Spinner, ErrorState } from '../../components/Feedback';
import { getKtmRank, getRankBadgeStyle } from '../../lib/mmr';
import { RankMedalIcon } from '../../components/RankMedalIcon';

interface LaneStats {
  games: number;
  wins: number;
  mmr: number;
}

interface PlayerWinrate {
  name: string;
  totalGames: number;
  totalWins: number;
  overallMmr: number;
  lanes: {
    TOP: LaneStats;
    JG: LaneStats;
    MID: LaneStats;
    ADC: LaneStats;
    SUP: LaneStats;
  };
}

export default function WinrateMatrixPanel() {
  const [data, setData] = useState<PlayerWinrate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch('/api/stats/winrates');
        if (!res.ok) throw new Error('Failed to fetch winrates');
        const json = await res.json();
        if (json.status !== 'SUCCESS') throw new Error(json.message);
        setData(json.data);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // 注意: この2つ(useState/useMemo)は元々ローディング/エラー時のearly returnより
  // 下にあった。フックはレンダーごとに同じ回数・同じ順番で呼ばれなければならないため、
  // 「読み込み中は3個、読み込み完了後は6個」のようにフック呼び出し数が変わった瞬間
  // Reactが例外を投げ、開くたびに問題が発生していました(#error.tsxの境界が捕捉)。
  // 早期returnより前に移動して、常に同じ回数呼ばれるようにする。
  const [sortKey, setSortKey] = useState<'overall' | 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'games' | 'mmr' | 'name'>('overall');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const sortedData = useMemo(() => {
    return [...data].sort((a, b) => {
      let valA = 0;
      let valB = 0;
      let gamesA = 0;
      let gamesB = 0;

      if (sortKey === 'name') {
        return sortOrder === 'desc' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      } else if (sortKey === 'games') {
        valA = a.totalGames;
        valB = b.totalGames;
      } else if (sortKey === 'mmr') {
        valA = a.overallMmr;
        valB = b.overallMmr;
      } else if (sortKey === 'overall') {
        valA = a.totalGames > 0 ? (a.totalWins / a.totalGames) * 100 : -1;
        valB = b.totalGames > 0 ? (b.totalWins / b.totalGames) * 100 : -1;
        gamesA = a.totalGames;
        gamesB = b.totalGames;
      } else {
        // TOP, JG, MID, ADC, SUP レーン勝率ソート
        const statsA = a.lanes[sortKey];
        const statsB = b.lanes[sortKey];
        valA = statsA && statsA.games > 0 ? (statsA.wins / statsA.games) * 100 : -1;
        valB = statsB && statsB.games > 0 ? (statsB.wins / statsB.games) * 100 : -1;
        gamesA = statsA ? statsA.games : 0;
        gamesB = statsB ? statsB.games : 0;
      }

      if (valA === valB) {
        return sortOrder === 'desc' ? gamesB - gamesA : gamesA - gamesB;
      }

      return sortOrder === 'desc' ? valB - valA : valA - valB;
    });
  }, [data, sortKey, sortOrder]);

  const handleHeaderClick = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc');
    } else {
      setSortKey(key);
      setSortOrder('desc');
    }
  };

  if (loading) {
    return (
      <div className="bg-surface/60 backdrop-blur-md rounded-3xl border border-black/10">
        <Spinner label="戦績データを集計中..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-surface/60 rounded-3xl border border-black/10">
        <ErrorState title="読み込みエラー" message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const renderCell = (stats: LaneStats) => {
    if (stats.games === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-full opacity-30">
          <Minus size={16} className="text-faint mb-1" />
          <span className="text-[10px] text-faint">0戦</span>
        </div>
      );
    }

    const winrate = (stats.wins / stats.games) * 100;

    // 勝率と試合数に応じた色とスタイリング
    let colorClass = "text-foreground-subtle";
    let bgClass = "bg-black/5";
    let Icon = Activity;

    // 3試合以上プレイしている場合に色を付ける（試行回数が少ないノイズを除外）
    if (stats.games >= 3) {
      if (winrate >= 60) {
        colorClass = "text-success-700";
        bgClass = "bg-success-100 border-success-edge-soft";
        Icon = TrendingUp;
      } else if (winrate > 50) {
        colorClass = "text-secondary-700";
        bgClass = "bg-secondary-100 border-secondary-edge-soft";
        Icon = Activity;
      } else if (winrate >= 45) {
        colorClass = "text-foreground-subtle";
        bgClass = "bg-black/5 border-black/10";
        Icon = Activity;
      } else if (winrate >= 40) {
        colorClass = "text-primary-700";
        bgClass = "bg-primary-100 border-primary-edge-soft";
        Icon = Activity;
      } else {
        colorClass = "text-danger-700";
        bgClass = "bg-danger-100 border-danger-edge-soft";
        Icon = TrendingDown;
      }
    }

    return (
      <div className={`flex flex-col items-center justify-center h-full p-1.5 rounded-xl border border-transparent transition-all hover:bg-black/5 ${bgClass}`}>
        <div className={`text-base font-bold flex items-center gap-0.5 whitespace-nowrap ${colorClass}`}>
          {winrate >= 60 || winrate <= 40 ? <Icon size={13} /> : null}
          {winrate.toFixed(1)}%
        </div>
        <div className="text-[10px] text-muted-strong font-medium mb-1 flex gap-1 whitespace-nowrap">
          <span>{stats.games}戦</span> <span className="text-success-600">{stats.wins}勝</span>
        </div>
        <div className="text-[11px] font-mono font-bold text-foreground-subtle bg-black/5 px-1 py-0.5 rounded border border-black/10 whitespace-nowrap">
          {stats.mmr.toLocaleString()} <span className="text-[9px] text-muted-strong font-normal">MMR</span>
        </div>
      </div>
    );
  };

  const renderSortIndicator = (key: typeof sortKey) => {
    if (sortKey !== key) return null;
    return <span className="ml-1 inline-block text-secondary-700 font-black">{sortOrder === 'desc' ? '▼' : '▲'}</span>;
  };

  return (
    <div className="bg-surface/60 backdrop-blur-md rounded-3xl p-3 sm:p-6 md:p-8 shadow-xl border border-black/10">

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8 pb-4 border-b border-black/10">
        <div className="flex items-center gap-3">
          <div className="bg-primary-100 p-3 rounded-2xl">
            <Swords className="text-primary-700" size={24} />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">レーン別勝率</h2>
            <p className="text-sm text-muted-strong mt-1">プレイヤーごとに、各レーンの勝率・試合数・レーンMMRと総合勝率を表示しています。並び替えボタンや表の見出しを押すとその項目順に並び替わり、もう一度押すと逆順になります。</p>
          </div>
        </div>

        {/* クイックソートボタン */}
        <div className="flex flex-wrap items-center gap-1.5 bg-black/5 p-1.5 rounded-2xl border border-black/10 text-xs">
          <span className="text-[10px] text-muted-strong font-bold px-1.5">並び替え:</span>
          {([
            ['overall', '総合勝率'],
            ['TOP', 'TOP勝率'],
            ['JG', 'JG勝率'],
            ['MID', 'MID勝率'],
            ['ADC', 'ADC勝率'],
            ['SUP', 'SUP勝率'],
            ['mmr', 'MMR順']
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={sortKey === k}
              onClick={() => handleHeaderClick(k as any)}
              className={`px-2.5 py-1 rounded-xl text-xs font-black transition-all ${
                sortKey === k
                  ? 'bg-gradient-to-r from-primary-500 to-secondary-500 text-white shadow-md shadow-primary-500/20'
                  : 'text-muted-strong hover:text-foreground hover:bg-black/5'
              }`}
            >
              {label} {renderSortIndicator(k as any)}
            </button>
          ))}
        </div>
      </div>

      {/* 読み方・凡例（色分けの閾値は renderCell / カード表示の実装どおり。数値・並びは不変） */}
      <div className="mb-5 rounded-2xl border border-black/10 bg-black/2 px-4 py-3 text-xs leading-relaxed text-muted-strong space-y-2">
        <p>
          <span className="font-bold text-foreground">読み方：</span>
          各レーンの大きな数字がそのレーンの勝率、その下が試合数と勝利数、枠内の数字がそのレーンのMMRです。
          「0戦」はそのレーンでの出場がありません。名前を押すと選手カルテへ移動します。
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-foreground">レーン勝率の色分け（3試合以上のみ）：</span>
          <span className="rounded-md border px-1.5 py-0.5 font-bold bg-success-100 border-success-edge-soft text-success-700">60%以上</span>
          <span className="rounded-md border px-1.5 py-0.5 font-bold bg-secondary-100 border-secondary-edge-soft text-secondary-700">50%超〜60%未満</span>
          <span className="rounded-md border px-1.5 py-0.5 font-bold bg-black/5 border-black/10 text-foreground-subtle">45%〜50%</span>
          <span className="rounded-md border px-1.5 py-0.5 font-bold bg-primary-100 border-primary-edge-soft text-primary-700">40%〜45%未満</span>
          <span className="rounded-md border px-1.5 py-0.5 font-bold bg-danger-100 border-danger-edge-soft text-danger-700">40%未満</span>
        </div>
        <ul className="list-disc pl-5 space-y-0.5">
          <li>1〜2試合のレーンは、試合数が少なく勝率が大きく振れるため色を付けていません。勝率だけでなく試合数もあわせて見てください。</li>
          <li>スマホのカードでは、レーン勝率は整数%で表示し、3試合以上で60%以上／40%以下のときだけ色で強調します。</li>
          <li>総合勝率は全レーン合計で、55%以上を強調し、45%未満を赤系で表示します。総合の枠内は総合MMR、ランクのバッジは一番高いレーンMMRを基準にしたKTMランクです。</li>
        </ul>
      </div>

      {/* スマホ用カード表示（横スクロール表の代わり。2026-12-27） */}
      <div className="sm:hidden space-y-2.5">
        {sortedData.map((player, idx) => {
          const overallWr = player.totalGames > 0 ? (player.totalWins / player.totalGames) * 100 : 0;
          const highestLaneMmr = Math.max(...Object.values(player.lanes).map(l => l.mmr));
          const ktmTier = getKtmRank(highestLaneMmr);
          const tierStyle = getRankBadgeStyle(ktmTier.name);
          return (
            <div key={player.name} className="rounded-2xl border border-black/10 bg-black/2 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 shrink-0 rounded-full bg-black/5 flex items-center justify-center text-xs font-bold text-foreground-subtle border border-black/10">{idx + 1}</span>
                  <Link href={`/player/${encodeURIComponent(player.name)}`} title={`${player.name} の選手カルテを見る`} className="font-black text-sm text-foreground truncate hover:underline hover:text-primary-700">{player.name}</Link>
                </div>
                <div className="text-right shrink-0">
                  <span className={`text-base font-black ${overallWr >= 55 ? 'text-secondary-700' : overallWr < 45 && player.totalGames > 0 ? 'text-danger-600' : 'text-foreground-subtle'}`}>
                    {player.totalGames > 0 ? `${overallWr.toFixed(1)}%` : '-'}
                  </span>
                  <span className="text-[10px] text-muted-strong font-bold"> 総合 {player.totalGames}戦</span>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map(role => {
                  const st = player.lanes[role];
                  const wr = st.games > 0 ? (st.wins / st.games) * 100 : null;
                  return (
                    <div key={role} className={`rounded-lg border px-1 py-1.5 text-center ${sortKey === role ? 'bg-secondary-100 border-secondary-edge-soft' : 'bg-surface border-black/10'}`}>
                      <div className="text-[10px] font-black text-muted-strong">{role}</div>
                      <div className={`text-xs font-black ${wr === null ? 'text-faint' : wr >= 60 && st.games >= 3 ? 'text-success-700' : wr <= 40 && st.games >= 3 ? 'text-danger-700' : 'text-foreground-subtle'}`}>
                        {wr === null ? '-' : `${wr.toFixed(0)}%`}
                      </div>
                      <div className="text-[9px] text-muted-strong font-mono">{st.games}戦</div>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono font-bold text-foreground-subtle bg-black/5 px-2 py-0.5 rounded border border-black/10">
                  {player.overallMmr.toLocaleString()} <span className="text-[10px] text-muted-strong font-normal">MMR</span>
                </span>
                <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${tierStyle.bg} ${tierStyle.color} ${tierStyle.border}`} title={`KTMランク（最高レーンMMR ${highestLaneMmr} 基準）`}>
                  <RankMedalIcon rank={ktmTier.name} size={13} title={`KTM内部MMRランク: ${ktmTier.name}`} />
                  {ktmTier.name}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden sm:block overflow-x-auto pb-4">
        <table className="w-full min-w-[740px] border-separate border-spacing-y-2">
          <thead>
            <tr>
              <th
                onClick={() => handleHeaderClick('name')}
                title="名前順に並び替え"
                className="px-2.5 sm:px-3 py-3 text-left text-xs font-bold text-muted-strong hover:text-foreground cursor-pointer tracking-wider w-32 sm:w-36 lg:w-40 sticky left-0 z-20 bg-surface shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)]"
              >
                プレイヤー {renderSortIndicator('name')}
                <span className="block text-[10px] font-medium tracking-normal">名前順に並び替え</span>
              </th>
              {(['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map(role => (
                <th
                  key={role}
                  onClick={() => handleHeaderClick(role)}
                  title={`${role}の勝率順に並び替え`}
                  className={`px-1.5 py-3 text-center text-xs font-bold cursor-pointer transition-colors ${
                    sortKey === role ? 'text-secondary-700 font-black bg-secondary-100 rounded-t-xl' : 'text-muted-strong hover:text-foreground'
                  }`}
                >
                  {role} {renderSortIndicator(role)}
                  <span className="block text-[10px] font-medium">勝率順</span>
                </th>
              ))}
              <th
                onClick={() => handleHeaderClick('overall')}
                title="総合勝率（全レーン合計）順に並び替え"
                className={`px-2.5 lg:px-3 py-3 text-right text-xs font-bold cursor-pointer transition-colors border-l border-black/10 whitespace-nowrap ${
                  sortKey === 'overall' ? 'text-primary-700 font-black bg-primary-100 rounded-t-xl' : 'text-muted-strong hover:text-foreground'
                }`}
              >
                総合勝率 {renderSortIndicator('overall')}
                <span className="block text-[10px] font-medium">全レーン合計</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedData.map((player, idx) => {
              const overallWr = player.totalGames > 0 ? (player.totalWins / player.totalGames) * 100 : 0;
              // KTMランクは募集カードの部屋分け・バランサーと同じ「一番高いレーンのMMR」で決める（2026-10-17）
              const highestLaneMmr = Math.max(...Object.values(player.lanes).map(l => l.mmr));
              const ktmTier = getKtmRank(highestLaneMmr);
              const tierStyle = getRankBadgeStyle(ktmTier.name);
              return (
                <tr key={player.name} className="group hover:bg-black/2 transition-colors rounded-2xl">
                  <td className="px-2.5 sm:px-3 py-2.5 align-middle rounded-l-2xl border-y border-l border-black/10 bg-surface sticky left-0 z-10 shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)]">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 sm:w-7 sm:h-7 shrink-0 rounded-full bg-black/5 flex items-center justify-center text-xs font-bold text-foreground-subtle border border-black/10">
                        {idx + 1}
                      </div>
                      <Link href={`/player/${encodeURIComponent(player.name)}`} title={`${player.name} の選手カルテを見る`} className="font-bold text-foreground-soft text-xs sm:text-sm truncate max-w-[78px] sm:max-w-[105px] lg:max-w-[125px] hover:underline hover:text-primary-700">{player.name}</Link>
                    </div>
                  </td>
                  <td className={`px-1 py-2 align-middle border-y border-black/10 ${sortKey === 'TOP' ? 'bg-secondary-50' : 'bg-black/2'}`}>
                    {renderCell(player.lanes.TOP)}
                  </td>
                  <td className={`px-1 py-2 align-middle border-y border-black/10 ${sortKey === 'JG' ? 'bg-secondary-50' : 'bg-black/2'}`}>
                    {renderCell(player.lanes.JG)}
                  </td>
                  <td className={`px-1 py-2 align-middle border-y border-black/10 ${sortKey === 'MID' ? 'bg-secondary-50' : 'bg-black/2'}`}>
                    {renderCell(player.lanes.MID)}
                  </td>
                  <td className={`px-1 py-2 align-middle border-y border-black/10 ${sortKey === 'ADC' ? 'bg-secondary-50' : 'bg-black/2'}`}>
                    {renderCell(player.lanes.ADC)}
                  </td>
                  <td className={`px-1 py-2 align-middle border-y border-black/10 ${sortKey === 'SUP' ? 'bg-secondary-50' : 'bg-black/2'}`}>
                    {renderCell(player.lanes.SUP)}
                  </td>
                  <td className={`px-2.5 lg:px-3 py-2.5 align-middle text-right rounded-r-2xl border-y border-r border-black/10 border-l border-l-black/10 ${sortKey === 'overall' ? 'bg-primary-50' : 'bg-black/2'}`}>
                    <div className="flex flex-col items-end">
                      <div className={`text-base font-black whitespace-nowrap ${overallWr >= 55 ? 'text-secondary-700' : overallWr < 45 && player.totalGames > 0 ? 'text-danger-600' : 'text-foreground-subtle'}`}>
                        {player.totalGames > 0 ? `${overallWr.toFixed(1)}%` : '-'}
                      </div>
                      <div className="text-[10px] text-muted-strong mb-1 whitespace-nowrap">
                        {player.totalGames}戦
                      </div>
                      <div className="text-[11px] font-mono font-bold text-foreground-subtle bg-black/5 px-1.5 py-0.5 rounded border border-black/10 whitespace-nowrap">
                        {player.overallMmr.toLocaleString()} <span className="text-[9px] text-muted-strong font-normal">MMR</span>
                      </div>
                      <div
                        className={`mt-1 inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${tierStyle.bg} ${tierStyle.color} ${tierStyle.border}`}
                        title={`KTMランク（最高レーンMMR ${highestLaneMmr} 基準。募集カードの部屋分けと同じ）`}
                      >
                        <RankMedalIcon rank={ktmTier.name} size={13} title={`KTM内部MMRランク: ${ktmTier.name}`} />
                        {ktmTier.name}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
