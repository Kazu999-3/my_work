"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import dynamic from 'next/dynamic';
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Spinner, SkeletonList } from "../../../components/Feedback";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import PlayerSettingsPanel from "../PlayerSettingsPanel";
import MentorshipProgressCard from "../MentorshipProgressCard";
import MonthlyGrowthHighlightCard from "./_parts/MonthlyGrowthHighlightCard";
import confetti from "canvas-confetti";
import { 
  Activity, 
  Shield, 
  Swords, 
  Star, 
  Zap, 
  Crosshair, 
  RefreshCw, 
  CheckCircle2, 
  TrendingUp, 
  Users, 
  Clock, 
  Sparkles, 
  Trophy, 
  Flame, 
  Award, 
  Settings,
  ChevronDown,
  ChevronUp,
  HeartHandshake,
  Gift,
  Coins
} from "lucide-react";
import Image from "next/image";
import { getChampIcon, getChampNameById, getChampSplash } from "../../../lib/ddragonClient";
// ★ 2026-09-22: recharts(約500KB)を直接importしていたため、このページの初回JSは
// 実測1,325KBと他ページ(684〜820KB)の倍近くあった。チャートを別モジュールへ切り出し、
// next/dynamic で遅延読込することで初回表示に必要なJSから recharts を外す。
const chartLoading = () => (
  <div className="w-full h-full min-h-[120px] rounded-xl bg-black/[0.03] animate-pulse" />
);
const HextechRadarChart = dynamic(() => import('./charts/PlayerCharts').then(m => m.HextechRadarChart), { ssr: false, loading: chartLoading });
const MiniMmrChart = dynamic(() => import('./charts/PlayerCharts').then(m => m.MiniMmrChart), { ssr: false, loading: chartLoading });
const MainMmrChart = dynamic(() => import('./charts/PlayerCharts').then(m => m.MainMmrChart), { ssr: false, loading: chartLoading });
const WinRateChart = dynamic(() => import('./charts/PlayerCharts').then(m => m.WinRateChart), { ssr: false, loading: chartLoading });
import { KTM_TIERS, getKtmRank } from "../../../lib/mmr";
import { RankMedalIcon } from "../../../components/RankMedalIcon";
import { OfficialLaneIcon } from "../../../components/OfficialLaneIcon";
import { LaneBadge } from "../../balancer/_parts/helpers";
import { motion, AnimatePresence } from "framer-motion";

const roleIcons: Record<string, any> = {
  TOP: <OfficialLaneIcon role="TOP" className="w-4 h-4 text-primary-600" />,
  JG: <OfficialLaneIcon role="JG" className="w-4 h-4 text-success-600" />,
  MID: <OfficialLaneIcon role="MID" className="w-4 h-4 text-danger-600" />,
  ADC: <OfficialLaneIcon role="ADC" className="w-4 h-4 text-primary-700" />,
  SUP: <OfficialLaneIcon role="SUP" className="w-4 h-4 text-primary-600" />
};

const roleColors: Record<string, string> = {
  TOP: "from-primary-100 to-primary-50 border-primary-edge text-primary-800",
  JG: "from-success-100 to-success-50 border-success-edge-soft text-success-700",
  MID: "from-danger-100 to-danger-50 border-danger-edge-soft text-danger-700",
  ADC: "from-primary-100 to-primary-50 border-primary-edge text-primary-800",
  SUP: "from-primary-100 to-primary-50 border-primary-edge-soft text-primary-700"
};

// 全レーン同時表示の各レーン色（RoleIconの色味に合わせる）
const LANE_COLORS: Record<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP', string> = {
  TOP: '#fb923c', JG: '#4ade80', MID: '#f87171', ADC: '#60a5fa', SUP: '#5eead4',
};

// カルテに出る用語の凡例（ポータル第4弾 項目2）。実際に画面へ出る用語だけを載せる。
const KARTE_TERMS: { term: string; desc: string }[] = [
  { term: "IGN（Riot ID）", desc: "ゲーム内の名前（名前#タグ）。ソロキュー戦績やマスタリーの連携に使います。" },
  { term: "MMR（推定MMR）", desc: "KTMカスタムでの実力値の目安。チーム分けを均等にするために使う内部指標で、Riot公式ランクとは別物です。" },
  { term: "KDA", desc: "（キル＋アシスト）÷デス。倒されずにどれだけ貢献したかの比率で、3.0以上が好成績の目安です。" },
  { term: "Hextech 5軸能力", desc: "キャリー力・集団戦・安定度・プール広さ（使えるチャンピオンの幅）・勝負強さを、各5.0満点（基準3.0）で表したレーダーチャートです。" },
  { term: "Victory Blueprint（勝ちパターン分析）", desc: "主力ロールとスタッツから、勝ち方の型（アーキタイプ）と「勝率最大化のカギ」を診断したものです。" },
  { term: "マスタリー", desc: "Riot公式のチャンピオン習熟度（レベルとポイント）。よく使う・得意なチャンピオンの目安です。" },
  { term: "シナジー", desc: "特定の味方と同チームになったときの相性（勝率）。「最強」は高勝率、「課題」は伸びしろのある組み合わせです。" },
];

// 勝ちパターン診断文（archetype / desc / keyFactor）に出る専門用語の注釈（項目2）。
// 診断文の生成ロジック・文面は変えず、表示の近くに凡例として置く。
const DIAGNOSIS_TERMS: { term: string; desc: string }[] = [
  { term: "CC", desc: "スタンやスネアなど、敵の動きを止める・制限する効果（行動阻害）。" },
  { term: "ピール", desc: "敵に張り付かれた味方キャリーを守り、敵を引き剥がす動き。" },
  { term: "エンゲージ／イニシエーター", desc: "集団戦を自分から仕掛けること／仕掛ける役。" },
  { term: "デワード", desc: "敵のワード（視界）を消して、敵から見えなくすること。" },
  { term: "ワード", desc: "マップに置く視界。敵の動きを見るための道具。" },
  { term: "ローム", desc: "自分のレーンを離れて、他レーンへ援護に行くこと。" },
  { term: "ガンク／カウンターガンク", desc: "ジャングラーなどがレーンに奇襲して人数有利で仕掛けること。カウンターガンクは、それを待ち伏せて返すこと。" },
  { term: "TP（テレポート）", desc: "味方ユニットなどへ瞬間移動するサモナースペル。遠くの戦闘へ合流するのに使います。" },
  { term: "スプリット／サイドプッシュ", desc: "一人でサイドレーンを押し込み、敵を分断して圧力をかける戦い方。" },
  { term: "ファーム", desc: "ミニオンやモンスターを倒してゴールド・経験値を稼ぐこと。" },
  { term: "インベード", desc: "敵ジャングルへ侵入して、モンスターや視界を奪うこと。" },
  { term: "パワースパイク", desc: "レベルや装備が揃って、急に強くなるタイミング。" },
  { term: "オブジェクト", desc: "ドラゴン・バロン・ヘラルドなど、取るとチームが有利になる大型モンスターなど。" },
  { term: "Ult", desc: "アルティメット。必殺技級の強力なスキル（Rキー）。" },
  { term: "フォーカス", desc: "集団戦で攻撃する相手を味方と合わせること。" },
  { term: "ウェーブ", desc: "レーンを進むミニオンの集団。押し引きでレーンの主導権が変わります。" },
  { term: "ダイブ", desc: "タワー下にいる敵へ飛び込んで倒しに行くこと。" },
];

// 折りたたみ凡例。375pxでも横スクロールを出さないよう1列→sm以上で2列、長文は折り返す。
function TermGlossary({
  title,
  terms,
  className = "",
}: {
  title: string;
  terms: { term: string; desc: string }[];
  className?: string;
}) {
  return (
    <details className={`group rounded-2xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] px-4 py-3 ${className}`}>
      <summary className="flex items-center justify-between gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-xs font-black text-foreground-soft">
        <span className="min-w-0 break-words">{title}</span>
        <span className="shrink-0 text-[10px] text-muted-strong font-bold group-open:rotate-180 transition-transform">▼ 開く</span>
      </summary>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 pt-3">
        {terms.map((t) => (
          <div key={t.term} className="min-w-0">
            <dt className="text-xs font-black text-foreground break-words">{t.term}</dt>
            <dd className="text-[11px] leading-relaxed text-muted-strong break-words">{t.desc}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default function PlayerMyPage() {
  const { id } = useParams(); // Discord ID or Player Name
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as any) || "summary";
  const { user: currentUser, loading: currentUserLoading, refreshUser } = useCurrentUser();
  const [player, setPlayer] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [matchups, setMatchups] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [riotMasteries, setRiotMasteries] = useState<any[]>([]);
  const [activeLane, setActiveLane] = useState<'TOTAL' | 'ALL' | 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'>('TOTAL');
  const [chemistry, setChemistry] = useState<any[]>([]);
  const [rivals, setRivals] = useState<any[]>([]);
  const [laneRivals, setLaneRivals] = useState<any[]>([]);
  const [rivalMode, setRivalMode] = useState<'lane' | 'team'>('lane');
  const [rivalSort, setRivalSort] = useState<'winRate_desc' | 'winRate_asc' | 'games'>('winRate_desc');
  const [rivalMinGames, setRivalMinGames] = useState<number>(1);
  const [overall, setOverall] = useState<any>(null);
  
  // プレイスタイル関連State
  const [playstyle, setPlaystyle] = useState<any>(null);
  const [playstyleSource, setPlaystyleSource] = useState<'custom' | 'soloq'>('custom');
  const [syncingSoloq, setSyncingSoloq] = useState(false);
  // ソロQ同期の結果・失敗は alert ではなく soloq タブ内の通知エリアに出す（項目5）
  const [syncNotice, setSyncNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  
  // タブ管理用のステートを追加 (案B: KTMカスタムとソロキューの明確な分離)
  const rawTab = (searchParams.get("tab") as string) || "summary";
  const normalizeTab = (t: string): 'summary' | 'analytics' | 'soloq' | 'chemistry' | 'history' | 'settings' => {
    if (t === 'lanes' || t === 'champions') return 'analytics';
    if (['summary', 'analytics', 'soloq', 'chemistry', 'history', 'settings'].includes(t)) return t as any;
    return 'summary';
  };
  const [activeTab, setActiveTab] = useState<'summary' | 'analytics' | 'soloq' | 'chemistry' | 'history' | 'settings'>(normalizeTab(rawTab));

  // タブとURL（?tab=）の同期（ポータル第3弾 項目8）: 切替でURLが変わり、再読み込み・
  // ブックマーク・共有で同じタブが開く。router.replace + scroll:false でページ全体の
  // 再読み込み・スクロール位置リセットは起こさない（guide / leaderboard と同じ方式）。
  const router = useRouter();
  const pathname = usePathname();
  // 上部サマリー（ヘッダーカード＋要約カード）の折りたたみ（項目9）。
  // 設定タブでは目的のフォームまでスクロールしなくて済むよう最初から畳み、
  // 設定タブを離れたら（自動で畳んだ分だけ）開き直す。手動で開閉した分はそのまま残す。
  const [summaryCollapsed, setSummaryCollapsed] = useState(normalizeTab(rawTab) === 'settings');
  const [summaryAutoCollapsed, setSummaryAutoCollapsed] = useState(normalizeTab(rawTab) === 'settings');
  const syncSummaryForTab = (tab: string) => {
    if (tab === 'settings') {
      setSummaryCollapsed(true);
      setSummaryAutoCollapsed(true);
    } else if (summaryAutoCollapsed) {
      setSummaryCollapsed(false);
      setSummaryAutoCollapsed(false);
    }
  };
  const selectTab = (tab: 'summary' | 'analytics' | 'soloq' | 'chemistry' | 'history' | 'settings') => {
    if (tab !== activeTab) {
      setActiveTab(tab);
      syncSummaryForTab(tab);
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`${pathname ?? ''}?${params.toString()}`, { scroll: false });
  };
  // URL側の変化（同じカルテへの ?tab= 付きリンク遷移等）にもタブを追従させる。
  // 自分の selectTab によるURL更新では同じタブになるため実質何もしない。
  const urlTab = normalizeTab(rawTab);
  const lastUrlTabRef = useRef(urlTab);
  useEffect(() => {
    if (urlTab === lastUrlTabRef.current) return;
    lastUrlTabRef.current = urlTab;
    setActiveTab(urlTab);
    syncSummaryForTab(urlTab);
    // syncSummaryForTab は summaryAutoCollapsed を読むが、URL変化のたびに1回だけ効けばよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab]);

  // 🎁 デイリーボーナス関連ステート
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [dailyBonusMsg, setDailyBonusMsg] = useState<string | null>(null);
  const [dailyBonusError, setDailyBonusError] = useState<string | null>(null);

  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date()).replace(/\//g, '-');
  }, []);
  const claimedDailyToday = Boolean(currentUser?.claimedDaily || player?.role_preferences?.lastDailyClaim === todayStr);

  const handleClaimDaily = async () => {
    if (claimingDaily || claimedDailyToday) return;
    setClaimingDaily(true);
    setDailyBonusError(null);
    try {
      const res = await fetch('/api/bet', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: currentUser?.discordId,
          playerName: player?.name,
          type: 'daily'
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setDailyBonusMsg(data.message || '🎁 デイリーおみくじを受け取りました！');
        try {
          confetti({
            particleCount: 70,
            spread: 60,
            origin: { y: 0.6 },
            colors: ['#f59e0b', '#10b981', '#3b82f6', '#ec4899']
          });
        } catch {}
        // プレイヤーのコイン＆最終受取日を即時更新
        setPlayer((prev: any) => ({
          ...prev,
          coins: data.remainingCoins,
          role_preferences: {
            ...(prev?.role_preferences || {}),
            lastDailyClaim: todayStr
          }
        }));
        if (refreshUser) refreshUser();
      } else {
        // 失敗もalertではなく画面内（受取ボタンの近く）に表示する
        setDailyBonusError(data.error || 'デイリー受取に失敗しました。時間をおいて再度お試しください');
      }
    } catch (err: any) {
      setDailyBonusError('通信エラーが発生しました。時間をおいて再度お試しください');
    } finally {
      setClaimingDaily(false);
    }
  };

  // グラフの表示期間フィルタ（#49）: 直近10 / 30 / 全部
  const [chartPeriod, setChartPeriod] = useState<10 | 30 | 0>(0);
  // 勝率トレンドをMMRグラフに重ねるか（成長の可視化）
  const [showWinRate, setShowWinRate] = useState(false);
  // Hextech 5軸能力と勝ちパターン分析の連動開閉ステート（初期状態は閉じ）
  const [analysisOpen, setAnalysisOpen] = useState(false);

  // MMR推移グラフ用のデータを計算（useMemoで最適化）。移動平均(5戦)も付与する。
  const mmrChartData = useMemo(() => {
    if (!history || history.length === 0) return [];

    // 最新の試合が先頭にあるので、古い順に並び替え
    const sortedHistory = [...history].reverse();

    const base = sortedHistory.map((match, idx) => {
      const historyObj = match.mmrHistory || { TOTAL: match.mmr || 1200 };
      const val = historyObj[activeLane] !== undefined ? historyObj[activeLane] : (historyObj.TOTAL || 1200);
      return {
        game: idx + 1,
        mmr: val,
        // 全レーン同時表示用に各レーンの累積MMRも保持
        TOP: historyObj.TOP, JG: historyObj.JG, MID: historyObj.MID, ADC: historyObj.ADC, SUP: historyObj.SUP,
        isWin: match.isWin,
        champion: match.champion || "Unknown",
        date: match.date
          ? new Date(match.date).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })
          : "-",
        mmrDelta: match.mmrDelta || 0,
        role: match.role,
        breakdown: match.mmrBreakdown || null, // M-03
        opponentChampion: match.opponentChampion || null,
        opponentName: match.opponentName || null,
        allMmr: historyObj,
        bigSwing: Math.abs(match.mmrDelta || 0) >= 30, // 大勝/大敗の注釈用
      };
    });

    // 5戦移動平均 ＋ 累積勝率（成長が「勝てるようになったか」でも見えるように）
    const W = 5;
    let cumWins = 0;
    const withMa = base.map((d, i) => {
      const from = Math.max(0, i - W + 1);
      const slice = base.slice(from, i + 1);
      const ma = Math.round(slice.reduce((s, x) => s + x.mmr, 0) / slice.length);
      if (d.isWin) cumWins++;
      const winRate = Math.round((cumWins / (i + 1)) * 100);
      // 直近10戦の勝率（短期の調子。累積より変化が見えやすい）
      const recent = base.slice(Math.max(0, i - 9), i + 1);
      const recentRate = Math.round((recent.filter(x => x.isWin).length / recent.length) * 100);
      return { ...d, ma, winRate, recentRate };
    });

    return chartPeriod > 0 ? withMa.slice(-chartPeriod) : withMa;
  }, [history, activeLane, chartPeriod]);

  // 「全レーン」表示用: 各レーンごとに、そのレーンで実際にプレイした試合だけを抜き出した推移データ。
  const perLaneChartData = useMemo(() => {
    const result: Record<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP', any[]> = { TOP: [], JG: [], MID: [], ADC: [], SUP: [] };
    if (!history || history.length === 0) return result;
    const sortedHistory = [...history].reverse(); // 古い順
    (['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).forEach(lane => {
      const pts = sortedHistory
        .filter(m => (m.role || '').toUpperCase() === lane)
        .map((m, idx) => {
          const obj = m.mmrHistory || {};
          return {
            game: idx + 1,
            mmr: obj[lane] ?? 1200,
            isWin: m.isWin,
            champion: m.champion || 'Unknown',
            opponentChampion: m.opponentChampion || null,
            opponentName: m.opponentName || null,
            mmrDelta: m.mmrDelta || 0,
            date: m.date ? new Date(m.date).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '-',
          };
        });
      result[lane] = chartPeriod > 0 ? pts.slice(-chartPeriod) : pts;
    });
    return result;
  }, [history, chartPeriod]);

  // グラフに重ねるティア境界（表示中データのMMR範囲に入るティアのみ）
  const visibleTierBounds = useMemo(() => {
    if (mmrChartData.length === 0) return [] as { name: string; min: number }[];
    const vals = mmrChartData.map(d => d.mmr);
    const lo = Math.min(...vals) - 30, hi = Math.max(...vals) + 30;
    return KTM_TIERS.filter(t => t.min >= lo && t.min <= hi).slice(0, 6);
  }, [mmrChartData]);

  const currentLaneMmr = useMemo(() => {
    if (!player) return 1200;
    if (activeLane === 'TOTAL') return player.mmr || 1200;
    const key = `mmr_${activeLane.toLowerCase()}`;
    return player[key] || 1200;
  }, [player, activeLane]);

  // レーン別戦績のソートキー (勝率順/試合数順/KDA順/デフォルト)
  const [laneSortKey, setLaneSortKey] = useState<'winRate' | 'games' | 'kda' | 'default'>('winRate');

  const sortedLaneRoles = useMemo(() => {
    const defaultRoles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
    if (!stats || laneSortKey === 'default') return defaultRoles;

    return [...defaultRoles].sort((a, b) => {
      const sa = stats[a];
      const sb = stats[b];
      if (!sa && !sb) return 0;
      if (!sa) return 1;
      if (!sb) return -1;

      if (laneSortKey === 'winRate') {
        return (sb.winRate || 0) - (sa.winRate || 0) || (sb.totalGames || 0) - (sa.totalGames || 0);
      } else if (laneSortKey === 'games') {
        return (sb.totalGames || 0) - (sa.totalGames || 0) || (sb.winRate || 0) - (sa.winRate || 0);
      } else if (laneSortKey === 'kda') {
        const kdaA = sa.avgDeaths === 0 ? (sa.avgKills + sa.avgAssists) * 1.2 : (sa.avgKills + sa.avgAssists) / sa.avgDeaths;
        const kdaB = sb.avgDeaths === 0 ? (sb.avgKills + sb.avgAssists) * 1.2 : (sb.avgKills + sb.avgAssists) / sb.avgDeaths;
        return kdaB - kdaA;
      }
      return 0;
    });
  }, [stats, laneSortKey]);

  // 昇降格の演出(L-04): 前回訪問時のティアと比較して変動があればバナー表示
  const [tierChange, setTierChange] = useState<{ from: string; to: string; up: boolean } | null>(null);
  useEffect(() => {
    if (!player || !id) return;
    try {
      const currentTier = getKtmRank(player.mmr || 1200).name;
      const key = `ktm_last_tier_${id}`;
      const prevTier = localStorage.getItem(key);
      if (prevTier && prevTier !== currentTier) {
        const tiers = KTM_TIERS.map(t => t.name);
        const up = tiers.indexOf(currentTier) < tiers.indexOf(prevTier); // KTM_TIERSは上位が先頭
        setTierChange({ from: prevTier, to: currentTier, up });
      }
      localStorage.setItem(key, currentTier);
    } catch { /* localStorage不可でも無視 */ }
  }, [player, id]);

  // 直近の調子サマリー（history は新しい順）
  const recentForm = useMemo(() => {
    if (!history || history.length === 0) return null;
    const last10 = history.slice(0, 10);
    const wins10 = last10.filter((m: any) => m.isWin).length;
    const streakWin = history[0]?.isWin;
    let streak = 0;
    for (const m of history) { if (m.isWin === streakWin) streak++; else break; }
    return {
      last10Games: last10.length,
      last10Wins: wins10,
      last10Rate: Math.round((wins10 / last10.length) * 100),
      streak,
      streakWin,
      seq: last10.map((m: any) => !!m.isWin), // 新しい→古い
    };
  }, [history]);

  // チャンピオンプール(P-06): 全レーンの使用チャンプを集約
  const champPool = useMemo(() => {
    if (!stats) return [];
    const agg: Record<string, { games: number; wins: number }> = {};
    Object.values(stats).forEach((r: any) => {
      (r?.topChampions || []).forEach((c: any) => {
        if (!agg[c.name]) agg[c.name] = { games: 0, wins: 0 };
        agg[c.name].games += c.games; agg[c.name].wins += c.wins;
      });
    });
    return Object.entries(agg)
      .map(([name, s]) => ({ name, games: s.games, winRate: s.games > 0 ? Math.round((s.wins / s.games) * 100) : 0 }))
      .sort((a, b) => b.games - a.games).slice(0, 8);
  }, [stats]);

  // 味方プレイヤー別の勝率集計（シナジー計算用）。
  // /api/player/chemistry が ktm_match_participants を正しくJOINして集計済みなので、
  // それをそのまま使う（2戦以上のペアを優先し、新メンバーでも相性が即座に表示されるよう緩和）。
  const qualifiedChemistry = useMemo(() => {
    const atLeast2 = (chemistry || []).filter((t: any) => t.games >= 2);
    if (atLeast2.length > 0) return atLeast2;
    return (chemistry || []).filter((t: any) => t.games >= 1);
  }, [chemistry]);

  // 相性抜群パートナー TOP3
  const topPartners = useMemo(() => {
    if (qualifiedChemistry.length === 0) return [];
    return [...qualifiedChemistry]
      .sort((a, b) => b.winRate - a.winRate || b.games - a.games)
      .slice(0, 3);
  }, [qualifiedChemistry]);

  // チームシナジー分析 (最強のチーム相性 vs 課題のあるチーム相性)
  const synergyPair = useMemo(() => {
    if (qualifiedChemistry.length === 0) return null;
    const sorted = [...qualifiedChemistry].sort((a, b) => b.winRate - a.winRate || b.games - a.games);
    const best = sorted[0];
    // 1人しかいないか、同じ人が選ばれないよう保護
    const challenging = sorted.length > 1 && sorted[sorted.length - 1].name !== best.name ? sorted[sorted.length - 1] : null;
    return { best, challenging };
  }, [qualifiedChemistry]);

  // 伸びしろのある味方相性リスト (課題のシナジー)
  const challengingTeammates = useMemo(() => {
    return [...qualifiedChemistry]
      .filter((t: any) => t.winRate < 60) // 勝率60%以上は課題リストから除外
      .sort((a, b) => a.winRate - b.winRate || b.games - a.games)
      .slice(0, 5);
  }, [qualifiedChemistry]);

  // 対面別の得意/苦手（3戦以上の相手のみ）
  const matchupExtremes = useMemo(() => {
    const qualified = (matchups || []).filter((m: any) => m.games >= 3);
    // 勝率50%以上を得意候補、50%未満を苦手候補に明確分離
    const bestCandidates = qualified.filter((m: any) => m.winRate >= 50);
    const worstCandidates = qualified.filter((m: any) => m.winRate < 50);

    const best = [...bestCandidates].sort((a, b) => b.winRate - a.winRate || b.games - a.games).slice(0, 3);
    const bestKeys = new Set(best.map((b: any) => b.champion || b.name));

    // worstからbestに含まれるものは絶対に除外
    const worst = [...worstCandidates]
      .filter((w: any) => !bestKeys.has(w.champion || w.name))
      .sort((a, b) => a.winRate - b.winRate || b.games - a.games)
      .slice(0, 3);

    return { best, worst };
  }, [matchups]);

  // 得意チャンピオンの公式スプラッシュアートURL (Unknown除外)
  const topChampSplash = useMemo(() => {
    const validChamps = champPool.filter(c => c.name && c.name !== 'Unknown');
    if (validChamps.length > 0) {
      return getChampSplash(validChamps[0].name);
    }
    return '';
  }, [champPool]);

  // OP.GG URL の生成
  const opggUrl = useMemo(() => {
    const raw = player?.ign || (player?.name && player.name.includes('#') ? player.name : null);
    if (!raw) return null;
    const trimmed = raw.trim();
    if (trimmed.includes('#')) {
      const [gameName, tagLine] = trimmed.split('#');
      return `https://www.op.gg/summoners/jp/${encodeURIComponent(gameName.trim())}-${encodeURIComponent(tagLine.trim() || 'JP1')}`;
    }
    return `https://www.op.gg/summoners/jp/${encodeURIComponent(trimmed)}-JP1`;
  }, [player]);

  // ヘッダー表示用メインタグ (history & champPool から Unknown を100%排除して得意キャラ名 or 主力ロール名を表示)
  const mainDisplayTag = useMemo(() => {
    // 1. history から直接有効なチャンピオンをカウント
    if (history && history.length > 0) {
      const counts: Record<string, number> = {};
      history.forEach((m: any) => {
        const c = m.champion;
        if (c && c !== 'Unknown' && c !== 'unknown' && c !== 'null' && c !== 'undefined') {
          counts[c] = (counts[c] || 0) + 1;
        }
      });
      const sortedByHistory = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      if (sortedByHistory.length > 0) {
        return sortedByHistory[0][0];
      }
    }

    // 2. champPool から有効なチャンピオンを取得
    const validChamps = champPool.filter(c => c.name && c.name !== 'Unknown' && c.name !== 'unknown');
    if (validChamps.length > 0) {
      return validChamps[0].name;
    }

    // 3. 希望レーン
    if (player?.role_preferences?.primary && player.role_preferences.primary !== 'ALL') {
      return player.role_preferences.primary;
    }

    // 4. フォールバック
    return 'FLEX';
  }, [history, champPool, player]);

  // Hextech 5軸能力パラメーター計算 (キャリー力/集団戦/安定度/プール広さ/勝負強さ)
  // 【最低保証のゲタを完全撤廃 ＆ ベイズ平滑化（基準50%に6戦分の事前重み）による数戦のブレ防止】
  // ロールごとの職能期待値（キル/アシスト/デス）を基に、SUPやタンクでも正当に実力値が反映されるよう精密計算
  const hextechRadarData = useMemo(() => {
    const totalG = history?.length || 0;
    if (totalG === 0) {
      return null;
    }

    // 通算データと直近履歴を複合活用
    const wins = history.filter(m => m.isWin).length;
    // ベイズ平滑化: 基準50%に6戦分の事前重み（数戦の連敗・連勝で急激にグラフが歪まないようにする）
    const smoothedWinRate = Math.round(((wins + 3.0) / (totalG + 6)) * 100);

    // 主力ロール判定（最も試合数が多いロール）
    const roleCounts: Record<string, number> = {};
    history.forEach(m => {
      const r = (m.role || '').toUpperCase();
      if (r) roleCounts[r] = (roleCounts[r] || 0) + 1;
    });
    const mainRole = Object.entries(roleCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'MID';

    // 全試合の平均K/D/A計算
    let totalKills = 0, totalDeaths = 0, totalAssists = 0;
    history.forEach(m => {
      totalKills += m.kills || 0;
      totalDeaths += m.deaths || 0;
      totalAssists += m.assists || 0;
    });
    const avgKills = totalKills / totalG;
    const avgDeaths = totalDeaths / totalG;
    const avgAssists = totalAssists / totalG;
    const kdaRatio = avgDeaths === 0 ? (avgKills + avgAssists) : (avgKills + avgAssists) / avgDeaths;

    // ロールごとの職能期待値（キル/アシストの偏りを公平化）
    let expectedKills = 4.5;
    let expectedAssists = 7.0;
    let expectedDeaths = 5.0;
    if (mainRole === 'SUP') {
      expectedKills = 1.2;
      expectedAssists = 10.5;
      expectedDeaths = 4.8;
    } else if (mainRole === 'ADC') {
      expectedKills = 6.5;
      expectedAssists = 5.5;
      expectedDeaths = 4.5;
    } else if (mainRole === 'MID') {
      expectedKills = 5.8;
      expectedAssists = 6.2;
      expectedDeaths = 4.7;
    } else if (mainRole === 'JG') {
      expectedKills = 4.5;
      expectedAssists = 8.0;
      expectedDeaths = 4.8;
    } else if (mainRole === 'TOP') {
      expectedKills = 4.0;
      expectedAssists = 5.0;
      expectedDeaths = 4.8;
    }

    // 1. キャリー力 (ロール別期待キル・KDA・平滑化勝率から算出、最低保証なし)
    let carryRaw = 3.0;
    if (mainRole === 'SUP') {
      carryRaw = 3.0 + (kdaRatio - 2.8) * 0.4 + (smoothedWinRate - 50) * 0.03 + (avgAssists - expectedAssists) * 0.15;
    } else {
      carryRaw = 3.0 + (avgKills - expectedKills) * 0.3 + (smoothedWinRate - 50) * 0.025 + (kdaRatio - 2.5) * 0.2;
    }
    const carry = Number(Math.min(5.0, Math.max(1.0, carryRaw)).toFixed(1));

    // 2. 集団戦 (ロール別期待アシスト・複数キル関与から算出、最低保証なし)
    const teamfightRaw = 3.0 + (avgAssists - expectedAssists) * 0.25 + (kdaRatio - 2.5) * 0.15 + (smoothedWinRate - 50) * 0.015;
    const teamfight = Number(Math.min(5.0, Math.max(1.0, teamfightRaw)).toFixed(1));

    // 3. 安定度 (低デス率 ＆ 平均デス数から算出、最低保証なし)
    const lowDeathGames = history.filter(m => (m.deaths || 0) <= 4).length;
    const lowDeathRatio = (lowDeathGames / totalG) * 100;
    const consistencyRaw = 3.0 + (expectedDeaths - avgDeaths) * 0.35 + (lowDeathRatio - 50) * 0.02;
    const consistency = Number(Math.min(5.0, Math.max(1.0, consistencyRaw)).toFixed(1));

    // 4. プール広さ (使用チャンピオン数と偏り度、最低保証なし)
    const validChampsCount = champPool.filter(c => c.name && c.name !== 'Unknown').length;
    // 1体特化=1.8, 3体=2.8, 5体=3.6, 8体以上=4.5〜5.0
    const poolRaw = 1.2 + Math.min(validChampsCount, 10) * 0.38;
    const poolSize = Number(Math.min(5.0, Math.max(1.0, poolRaw)).toFixed(1));

    // 5. 勝負強さ (平滑化勝率 ＆ 直近フォーム、最低保証なし)
    const recentRate = recentForm?.last10Rate !== undefined ? recentForm.last10Rate : smoothedWinRate;
    const clutchRaw = 3.0 + (smoothedWinRate - 50) * 0.03 + (recentRate - 50) * 0.02;
    const clutch = Number(Math.min(5.0, Math.max(1.0, clutchRaw)).toFixed(1));

    return [
      { subject: 'キャリー力', value: carry, fullMark: 5.0 },
      { subject: '集団戦', value: teamfight, fullMark: 5.0 },
      { subject: '安定度', value: consistency, fullMark: 5.0 },
      { subject: 'プール広さ', value: poolSize, fullMark: 5.0 },
      { subject: '勝負強さ', value: clutch, fullMark: 5.0 },
    ];
  }, [history, recentForm, champPool]);

  // 勝ちパターン分析 (Victory Blueprint) - 5ロール×5大スタイル＝全25系統の精密ディープ診断
  const victoryBlueprint = useMemo(() => {
    if (!history || history.length === 0) return null;
    const wins = history.filter(m => m.isWin);
    const winRate = Math.round((wins.length / history.length) * 100);
    const totalG = history.length;

    let totalK = 0, totalD = 0, totalA = 0;
    history.forEach(m => {
      totalK += m.kills || 0;
      totalD += m.deaths || 0;
      totalA += m.assists || 0;
    });
    const avgK = totalK / totalG;
    const avgD = totalD / totalG;
    const avgA = totalA / totalG;
    const kdaRatio = avgD === 0 ? (avgK + avgA) : (avgK + avgA) / avgD;

    // ロール集計
    const roleCounts: Record<string, number> = {};
    history.forEach(m => {
      const r = (m.role || '').toUpperCase();
      if (r) roleCounts[r] = (roleCounts[r] || 0) + 1;
    });
    const mainRole = Object.entries(roleCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'MID';

    const validChamps = champPool.filter(c => c.name && c.name !== 'Unknown');
    const bestRoleName = validChamps.length > 0 ? validChamps[0].name : '主力チャンピオン';

    let archetype = "🔥 アグレッシブ・チャレンジャー型";
    let desc = "積極的なレーン戦と先手のアクションで試合を動かす攻撃的スタイルです。";
    let keyFactor = "集団戦での立ち位置意識 ＆ 孤立デスの削減";

    // 25系統のディープ・アーキタイプ判定（ロール×KDA×デス率×アシスト×勝率）
    if (mainRole === 'SUP') {
      if (avgA >= 9.5 && avgD <= 4.0) {
        archetype = "✨ 神域のプロテクター（エンチャンター型）";
        desc = "驚異的なアシストと低いデス率で味方を完全保護し、集団戦の勝利を裏から絶対保証する守護神です。";
        keyFactor = "重要キャリーへの張り付きガード ＆ 相手アサシンへのピール徹底";
      } else if (avgA >= 8.5 && avgD > 5.0) {
        archetype = "🛡️ 決死のイニシエーター（タンク・エンゲージ型）";
        desc = "自らの身を投げ出して先手を取り、決定的なCCと視界確保でチームの勝ち筋を自らこじ開ける突撃隊長です。";
        keyFactor = "味方の寄り速度に合わせた仕掛けのタイミング管理 ＆ 引く判断";
      } else if (avgK >= 3.0) {
        archetype = "💥 隠れメインキャリー（メイジ・高火力SUP型）";
        desc = "サポートの枠に収まらない高火力を叩き出し、キル関与とエリア制圧で敵ボットレーンを破壊する超攻撃型です。";
        keyFactor = "視界確保時の孤立デス回避 ＆ 集団戦での安全な立ち位置";
      } else if (kdaRatio >= 3.0) {
        archetype = "🤝 献身のガーディアン（戦術的サポート型）";
        desc = "要所でのスキル命中と的確なサポートでキャリーを育て上げ、チーム全体の事故を最小限に抑えます。";
        keyFactor = "ドラゴン・バロン出現1分前の先行視界取り ＆ デワード徹底";
      } else {
        archetype = "👀 マップ掌握・ビジョンマスター型";
        desc = "マップ全体を広く見渡し、味方のガンク合わせやロームで各レーンを援護する司令塔型サポートです。";
        keyFactor = "ローム時のADC単独レーンのウェーブ状況への配慮";
      }
    } else if (mainRole === 'ADC') {
      if (avgK >= 7.0 && winRate >= 52) {
        archetype = "👑 終盤無双・ハイパーキャリー型";
        desc = "圧倒的な火力とDPSで終盤の集団戦を制圧し、ゲームを決定づける絶対的メインキャリーです。";
        keyFactor = "集団戦開幕時の安全確保 ＆ 敵の主要CC・Ult消費後の突入";
      } else if (avgD <= 3.8 && kdaRatio >= 3.0) {
        archetype = "🎯 絶対生存・スナイパーマークスマン型";
        desc = "徹底したポジション管理でデスを最小限に抑え、安全圏から堅実にダメージを出し続ける安定志向のADCです。";
        keyFactor = "安全圏からの前線削り ＆ 無理な深追いキル狙いの自制";
      } else if (avgK >= 5.5 && avgD >= 5.0) {
        archetype = "🌪️ 突撃型・フリースタイルガンナー型";
        desc = "リスクを恐れずインファイトに飛び込み、自らキルをもぎ取ってハイリスクハイリターンを狙う攻撃型ADCです。";
        keyFactor = "飛び込む前の味方前衛のエンゲージ状況の確認";
      } else if (avgA >= 6.5) {
        archetype = "🤝 ユーティリティ・スナイパー型";
        desc = "長距離CCや味方との連携スキルでチーム戦を支え、集団戦のフォーカスを合わせる支援型ADCです。";
        keyFactor = "孤立した敵への先手CC ＆ 味方キャリーとのフォーカス一致";
      } else {
        archetype = "🏹 レーン制圧・ラインブレイカー型";
        desc = "レーン戦から積極的に有利を築き、タワー破壊とプレッシャーで敵Botを押し込む前傾姿勢のADCです。";
        keyFactor = "サイドプッシュ時の敵JGの位置把握 ＆ 味方サポートとの同調";
      }
    } else if (mainRole === 'TOP') {
      if (avgD <= 3.6 && winRate >= 52) {
        archetype = "🧱 絶対防壁・要塞タンク型";
        desc = "レーン戦で崩れず、敵のガンクを耐え抜いて集団戦で難攻不落の要塞となる重厚なトップレーナーです。";
        keyFactor = "TPを使ったBot・ドラゴン戦への合流判断 ＆ サイド圧力維持";
      } else if (avgK >= 5.5 && winRate >= 50) {
        archetype = "⚔️ 孤高のスプリット・スライサー型";
        desc = "1v1の強さを活かしてサイドレーンを猛烈に押し込み、敵を分断して勝利を掴むファイターです。";
        keyFactor = "オブジェクト戦に合わせたサイドプッシュの引き際管理";
      } else if (avgK >= 5.0 && avgD >= 5.0) {
        archetype = "💥 レーンクラッシャー・ブルーザー型";
        desc = "序盤から強烈なトレードを仕掛け、トップレーンでのキル獲得と主導権奪取に命を燃やす超好戦的スタイルです。";
        keyFactor = "有利時の敵ジャングル荒らし ＆ 敵JGのガンク時間の計算";
      } else if (avgA >= 6.0) {
        archetype = "🛡️ チームファースト・アンカー型";
        desc = "トップレーンの均衡を保ち、チームが必要な場面で確実に前線を張る頼れる大黒柱です。";
        keyFactor = "集団戦での敵メインキャリーへの粘着・妨害";
      } else {
        archetype = "🌪️ ハイリスク・ハイリターン特攻型";
        desc = "キルもデスも恐れず激しいレーン戦を展開し、一度有利を掴めばゲームを壊すポテンシャルを秘めたトップです。";
        keyFactor = "デッドタイムの短縮 ＆ 不利時のセーフプレイ徹底";
      }
    } else if (mainRole === 'JG') {
      if (avgA >= 8.0 && avgK >= 4.5 && winRate >= 52) {
        archetype = "⚡ 全レーン支配・マップドミネーター型";
        desc = "縦横無尽のガンクと的確なオブジェクト管理で全レーンに有利をもたらす支配的ジャングラーです。";
        keyFactor = "有利レーンへのリソース集中 ＆ ドラゴン・ヘラルドのタイマー管理";
      } else if (avgK >= 6.0) {
        archetype = "🗡️ シャドウ・アサシン・キャリー型";
        desc = "自らがゴールドを集めてゲームを動かし、集団戦で敵キャリーを仕留める高火力ジャングラーです。";
        keyFactor = "ガンク失敗時のファーム挽回 ＆ 無理なインベードの回避";
      } else if (avgD <= 3.8 && avgA >= 7.0) {
        archetype = "🌲 鉄壁コントロール・ナビゲーター型";
        desc = "視界管理と堅実なルート取りで味方を支え、隙のない試合運びを実現する司令塔型ジャングラーです。";
        keyFactor = "相手JGの動向予測ピン ＆ カウンターガンクの徹底";
      } else if (avgK >= 4.5 && avgD >= 5.0) {
        archetype = "🎯 ガンク・スペシャリスト型";
        desc = "ファームよりもレーン介入を最優先し、序盤から激しいガンクで味方を勝たせようとする積極派JGです。";
        keyFactor = "敵のワード位置把握 ＆ ガンク失敗時のリカバリー計画";
      } else {
        archetype = "🌾 パワースパイク・ファーマー型";
        desc = "堅実に森を回り、自らのレベルと装備が揃ったタイミングで一気にゲームを掌握する成長型ジャングラーです。";
        keyFactor = "自軍レーナーのピンチ時のカバー ＆ カウンタージャングル";
      }
    } else if (mainRole === 'MID') {
      if (avgK >= 6.5 && kdaRatio >= 3.0) {
        archetype = "🎯 電光石火・プレシジョンアサシン型";
        desc = "的確なロームと急襲で相手の急所を突破し、一瞬で人数有利を作り出すミッドレーナーです。";
        keyFactor = "ウェーブプッシュ後のサイドレーン・川沿いへの素早い寄り";
      } else if (winRate >= 58) {
        archetype = "🔮 戦局支配・ディザスターメイジ型";
        desc = "終盤の集団戦で絶大な存在感を発揮し、ゾーン制圧と範囲火力で勝利を決定づける賢者です。";
        keyFactor = "序盤の安定ファーム ＆ 中盤以降のオブジェクト前の先行陣取り";
      } else if (avgA >= 6.5) {
        archetype = "🤝 ユーティリティ・ロームサポーター型";
        desc = "JGやサイドレーンへの迅速な寄りによって味方を助け、盤面全体をサポートする司令塔型ミッドです。";
        keyFactor = "サイドレーンダイブのセットアップ ＆ 味方JGとの同調";
      } else if (avgK >= 5.5 && avgD >= 4.8) {
        archetype = "⚔️ アグレッシブ・デュエリスト型";
        desc = "1v1のミッド対面戦で圧倒的な圧力をかけ、ソロキルからゲームの主導権を奪う好戦派です。";
        keyFactor = "敵JGのミッドガンク警戒 ＆ 味方川沿い視界との連動";
      } else {
        archetype = "⚖️ レーン統率・テンポマスター型";
        desc = "レーン戦の主導権を握り、マップ中央から味方の動きを安定してバックアップする万能型ミッドです。";
        keyFactor = "JGとの連携による川沿い視界支配 ＆ 2v2戦闘の先手取り";
      }
    }

    return {
      archetype,
      desc,
      keyFactor,
      winRate,
      bestChamp: bestRoleName,
    };
  }, [history, champPool]);

  // 通算戦績・全体勝率の集計（APIの全対戦集計overallを最優先、なければhistoryからフォールバック）
  const overallStats = useMemo(() => {
    if (overall && overall.total !== undefined) {
      return overall;
    }
    const total = history?.length || 0;
    const wins = history?.filter(m => m.isWin).length || 0;
    const losses = total - wins;
    const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
    let totalK = 0, totalD = 0, totalA = 0;
    history?.forEach(m => {
      totalK += m.kills || 0;
      totalD += m.deaths || 0;
      totalA += m.assists || 0;
    });
    const avgK = total > 0 ? (totalK / total).toFixed(1) : "0.0";
    const avgD = total > 0 ? (totalD / total).toFixed(1) : "0.0";
    const avgA = total > 0 ? (totalA / total).toFixed(1) : "0.0";
    const kda = totalD > 0 ? ((totalK + totalA) / totalD).toFixed(2) : (totalK + totalA).toFixed(2);
    return { total, wins, losses, winRate, avgK, avgD, avgA, kda };
  }, [overall, history]);

  useEffect(() => {
    async function fetchData() {
      if (!id) return;
      try {
        const rawId = Array.isArray(id) ? id[0] : id;
        const decodedId = decodeURIComponent(rawId || '').trim();

        // 1. discord_id/name/ign/idのいずれかで柔軟照合してプレイヤーを取得
        const lookupRes = await fetch(`/api/player/lookup?id=${encodeURIComponent(decodedId)}`);
        const lookupData = await lookupRes.json();
        const pData = lookupData.player;

        if (!pData) {
          console.error("Player not found for:", decodedId);
          setLoading(false);
          return;
        }

        setPlayer(pData);

        // 2 & 4. KTM戦績と相性・ライバルを取得
        // ⚠️ 2026-09-23 修正: 以前は profile → chemistry を直列に await していたため、
        // lookup と合わせて本番実測で 1.31s + 3.33s + 2.42s = 7.07秒かかっていた。
        // 両者に依存関係は無い（どちらも pData.name しか使わない）ので並列化する。
        // 実測上限は一番遅い profile の 3.33秒に縮む。
        const encodedName = encodeURIComponent(pData.name);
        const [sData, cData] = await Promise.all([
          fetch(`/api/player/profile?name=${encodedName}`)
            .then((r) => r.json())
            .catch(() => ({})),
          fetch(`/api/player/chemistry?name=${encodedName}`)
            .then((r) => r.json())
            .catch(() => ({})),
        ]);

        if (sData.stats) setStats(sData.stats);
        if (sData.matchups) setMatchups(sData.matchups);
        if (sData.history) setHistory(sData.history);
        if (sData.playstyle) setPlaystyle(sData.playstyle);
        if (sData.overall) setOverall(sData.overall);

        if (cData.success) {
          setChemistry(cData.chemistry || []);
          setRivals(cData.rivals || []);
          setLaneRivals(cData.laneRivals || []);
        }

        // 3. マスタリーの解決
        let mainChamps = pData.main_champions;
        if (typeof mainChamps === 'string') {
          try { mainChamps = JSON.parse(mainChamps); } catch (e) {}
        }
        
        if (mainChamps && Array.isArray(mainChamps)) {
          const resolved = await Promise.all(
            mainChamps.map(async (m: any) => {
              const name = await getChampNameById(m.championId);
              return { ...m, name, iconUrl: getChampIcon(name) };
            })
          );
          setRiotMasteries(resolved);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [id]);

  const handleSyncSoloq = async () => {
    if (!player) return;
    setSyncingSoloq(true);
    setSyncNotice(null);
    try {
      const res = await fetch('/api/player/sync-soloq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: player.name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同期エラー');

      setSyncNotice({ kind: 'success', message: data.message || 'ソロキュー戦績を同期しました。' });
      if (data.playstyle) {
        setPlaystyle((prev: any) => ({
          ...prev,
          soloq: data.playstyle
        }));
      }
    } catch (err: any) {
      setSyncNotice({ kind: 'error', message: `❌ ソロキュー同期失敗: ${err.message}` });
    } finally {
      setSyncingSoloq(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground p-4 md:p-8">
        <div className="max-w-4xl mx-auto space-y-4">
          <Spinner
            label="選手カルテを読み込み中..."
            description="カスタム通算戦績・レーン別MMR推移・相性データを取得しています"
            className="py-8"
          />
          <SkeletonList rows={5} />
        </div>
      </div>
    );
  }

  if (!player) {
    return (
      <div className="flex-1 min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="glass-panel border border-danger-edge-soft p-8 rounded-3xl max-w-md w-full text-center space-y-6">
          <div className="text-5xl text-danger-600 flex justify-center"><Shield className="w-12 h-12" /></div>
          <h1 className="text-xl font-extrabold text-foreground">プレイヤーが見つかりません</h1>
          <p className="text-muted-strong text-xs">
            指定されたプレイヤー（{(() => { try { return decodeURIComponent(String(id || '')); } catch { return String(id || ''); } })()}）の名簿登録が見つかりませんでした。Riot ID（サモナー名#タグ）や名前の表記をご確認ください。
          </p>
          <Link href="/leaderboard" className="px-6 py-2.5 bg-surface-subtle border border-black/10 text-foreground-subtle rounded-xl hover:bg-[#c89b3c] hover:text-black font-bold transition-all text-xs inline-block">
            リーダーボードに戻る
          </Link>
        </div>
      </div>
    );
  }

  // ログイン中の自分自身かどうか判定
  const isMe = currentUser && (
    (player?.discord_id && player.discord_id === currentUser.discordId) ||
    (player?.name && (player.name === currentUser.displayName || player.name === currentUser.username))
  );

  // タブアイテム定義（案B: KTMカスタムとソロキューを完全分離）
  const tabItems = [
    { id: "summary", name: "総合カルテ", shortName: "総合", icon: <Activity className="w-4 h-4" /> },
    { id: "analytics", name: "⚔️ KTMカスタム分析", shortName: "カスタム", icon: <Swords className="w-4 h-4" /> },
    { id: "soloq", name: "🎮 ソロキュー戦績", shortName: "ソロQ", icon: <Award className="w-4 h-4" /> },
    { id: "chemistry", name: "🤝 相性＆好敵手", shortName: "相性", icon: <Users className="w-4 h-4" /> },
    { id: "history", name: "📜 試合履歴", shortName: "履歴", icon: <Clock className="w-4 h-4" /> },
    ...(isMe ? [{ id: "settings", name: "⚙️ 希望設定", shortName: "設定", icon: <Settings className="w-4 h-4 text-primary-500" /> }] : []),
  ] as const;

  return (
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8 font-sans selection:bg-primary-300/40">
      {/* 背景ネオンデコレーション */}
      <div className="absolute top-0 left-1/4 w-[min(500px,60vw)] h-[500px] bg-primary-500/5 rounded-full blur-[120px] pointer-events-none -z-10"></div>
      <div className="absolute top-1/3 right-1/4 w-[min(400px,70vw)] h-[400px] bg-primary-500/5 rounded-full blur-[120px] pointer-events-none -z-10"></div>

      <div className="max-w-[1600px] w-full mx-auto space-y-6">
        
        {/* 👑 ログイン中の自分自身のカルテを開いている場合のマイページ案内 ＆ デイリーボーナスバナー */}
        {isMe && (
          <div className="bg-gradient-to-r from-primary-500/20 via-primary-500/10 to-transparent border border-primary-edge/50 rounded-3xl p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-md animate-fade-in">
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              <div className="w-12 h-12 rounded-2xl bg-primary-500 text-stone-950 flex items-center justify-center font-black text-2xl shadow-sm shrink-0">
                👑
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-black text-primary-950 whitespace-nowrap">
                    あなたのマイページ（公式カルテ）
                  </h4>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary-400 text-stone-950 font-black whitespace-nowrap">YOU</span>
                  <span className="text-xs font-bold text-primary-800 flex items-center gap-1 bg-primary-100/80 px-2.5 py-0.5 rounded-lg whitespace-nowrap">
                    <Coins size={13} className="text-primary-600" />
                    <span>所持コイン: <strong>{(player.coins ?? 1000).toLocaleString()}</strong> コイン</span>
                  </span>
                </div>
                <p className="text-xs text-muted">
                  希望レーン設定・所持コインの確認が可能です。教えて先輩の募集・カード作成は専用ページからどうぞ。
                </p>
                <p className="text-[11px] text-muted leading-relaxed break-words">
                  ※「今日のボーナス」はカジノのデイリーおみくじと同じ1日1回枠です。受取額は固定ではなく抽選で100〜300コイン（ラッキーデー7・17・27日は2倍）で、どこで受け取ってもその日は終了します。
                </p>
                {dailyBonusMsg && (
                  <p className="text-xs font-black text-success-700 animate-pulse mt-1">
                    {dailyBonusMsg}
                  </p>
                )}
                {dailyBonusError && (
                  <p role="alert" className="text-xs font-black text-danger-600 mt-1 break-words">
                    {dailyBonusError}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
              {/* 🎁 デイリーボーナス受取ボタン */}
              <button
                type="button"
                onClick={handleClaimDaily}
                disabled={claimingDaily || claimedDailyToday}
                title="カジノのデイリーおみくじと同じ1日1回枠（抽選100〜300コイン、ラッキーデー7・17・27日は2倍）"
                className={`px-4 py-2.5 rounded-2xl font-black text-xs transition-all shadow-sm flex items-center gap-1.5 ${
                  claimedDailyToday
                    ? 'bg-surface-hover/90 text-success-700 border border-success-edge-soft/60 cursor-not-allowed select-none'
                    : 'bg-gradient-to-r from-primary-500 via-primary-400 to-primary-500 hover:from-primary-400 hover:to-primary-300 text-stone-950 shadow-primary-500/20 hover:scale-102 active:scale-98 animate-pulse cursor-pointer'
                }`}
              >
                {claimedDailyToday ? (
                  <CheckCircle2 size={16} className="text-success-600 stroke-[2.5]" />
                ) : (
                  <Gift size={16} className="text-primary-900" />
                )}
                <span>
                  {claimingDaily
                    ? '受取中...'
                    : claimedDailyToday
                    ? '本日デイリー受取済み'
                    : '🎁 今日のボーナス受取 (抽選100〜300コイン)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectTab('settings')}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-1.5 transition border cursor-pointer ${
                  activeTab === 'settings'
                    ? 'bg-stone-900 text-white border-stone-800 dark:bg-primary-600 dark:border-primary-edge-strong'
                    : 'bg-surface/90 hover:bg-surface text-foreground-soft border-border'
                }`}
              >
                <Settings size={14} />
                <span>⚙️ 希望設定</span>
              </button>

              {/* 教えて先輩の設定項目は希望設定タブには無いため、専用ページへ誘導する（項目3） */}
              <Link
                href="/mentorship"
                className="px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-1.5 transition border bg-surface/90 hover:bg-surface text-foreground-soft border-border"
              >
                <HeartHandshake size={14} />
                <span>🤝 教えて先輩（募集・カード作成）→</span>
              </Link>
            </div>
          </div>
        )}

        {/* 上部サマリーの開閉（項目9）: 畳むとヘッダーカードと要約カードが隠れ、タブと本文がすぐ見える */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted-strong truncate">
            {summaryCollapsed ? `${player.name} のサマリー（畳んでいます）` : 'プレイヤーサマリー'}
          </span>
          <button
            type="button"
            aria-expanded={!summaryCollapsed}
            onClick={() => { setSummaryCollapsed((v) => !v); setSummaryAutoCollapsed(false); }}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-border bg-surface/80 hover:bg-surface text-xs font-black text-foreground-soft transition cursor-pointer"
          >
            {summaryCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            <span>{summaryCollapsed ? 'サマリーを表示' : 'サマリーを畳む'}</span>
          </button>
        </div>

        {/* Header / Control Panel (得意チャンピオンの公式スプラッシュアート背景 ＆ グラスモルフィズム) */}
        {!summaryCollapsed && (
        <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-[0_8px_32px_0_rgba(32,28,43,0.08)] relative overflow-hidden group">
          {/* 公式スプラッシュアート背景 */}
          {topChampSplash && (
            <div 
              className="absolute inset-0 bg-cover bg-center opacity-30 transition-transform duration-700 group-hover:scale-105"
              style={{ backgroundImage: `url(${topChampSplash})` }}
            />
          )}
          {/* 暗めグラデーションオーバーレイ */}
          <div className="absolute inset-0 bg-gradient-to-r from-stone-900/92 via-stone-900/80 to-stone-800/55 z-0"></div>
          <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-br from-primary-500/20 to-primary-600/20 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>
          
          <div className="relative z-10 flex flex-col 2xl:flex-row justify-between items-start 2xl:items-center gap-4 md:gap-6">
            <div className="flex items-center gap-4 sm:gap-5 min-w-0 w-full 2xl:w-auto">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br from-primary-500 to-primary-600 rounded-full flex items-center justify-center text-2xl sm:text-3xl font-black border-2 border-black/15 shadow-md shrink-0">
                {player.ign ? player.ign.charAt(0).toUpperCase() : player.name.charAt(0)}
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                  <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent min-w-0 break-words">
                    {player.name}
                  </h1>
                  {mainDisplayTag && mainDisplayTag !== 'Unknown' && mainDisplayTag !== 'unknown' && (
                    <span className="bg-primary-100 border border-primary-edge text-primary-800 text-[10px] font-black px-2.5 py-0.5 rounded-full backdrop-blur-md whitespace-nowrap">
                      Main: {mainDisplayTag}
                    </span>
                  )}
                  {playstyle?.tags && playstyle.tags.length > 0 && playstyle.tags.map((tag: any) => (
                    <span
                      key={tag.id}
                      title={tag.reason || tag.description}
                      className="bg-secondary-500/25 border border-secondary-400/40 text-secondary-200 text-[10px] font-black px-2 py-0.5 rounded-full backdrop-blur-md whitespace-nowrap flex items-center gap-1 shadow-2xs"
                    >
                      <Sparkles size={10} className="text-secondary-300" />
                      <span>{tag.name}</span>
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:flex sm:items-center gap-2 pt-1">
                  {/* 🎮 ソロキュー情報 */}
                  <div className="flex flex-wrap items-center justify-between sm:justify-start gap-1.5 gap-y-1 bg-black/50 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-xs">
                    <span className="text-[10px] font-black text-secondary-400 flex items-center gap-1 shrink-0">
                      <span>🎮 ソロ:</span>
                    </span>
                    <span className="text-white font-bold font-mono text-xs truncate max-w-[120px] sm:max-w-none">{player.ign || "未登録"}</span>
                    <span className="inline-flex items-center gap-1 text-primary-300 font-extrabold text-[10px] bg-primary-400/20 px-1.5 py-0.5 rounded border border-primary-edge/30 shrink-0" title={player.highest_rank && player.highest_rank !== "UNRANKED" ? `Riot公式最高ランク: ${player.highest_rank}` : "ランクなし"}>
                      {player.highest_rank && player.highest_rank !== "UNRANKED" ? player.highest_rank : "ランクなし"}
                    </span>
                    {opggUrl && (
                      <a
                        href={opggUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#5383e8] hover:bg-[#4168c4] text-white rounded-lg text-[10px] font-black transition-all shadow-xs hover:scale-105 shrink-0 ml-auto sm:ml-0"
                        title="OP.GGで戦績を確認"
                      >
                        <span>OP.GG ↗</span>
                      </a>
                    )}
                  </div>

                  {/* ⚔️ KTMカスタム情報 */}
                  <div className="flex flex-wrap items-center justify-between sm:justify-start gap-1.5 gap-y-1 bg-primary-950/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-primary-edge-strong/30 text-xs">
                    <span className="text-[10px] font-black text-primary-400 flex items-center gap-1 shrink-0">
                      <span>⚔️ KTM:</span>
                    </span>
                    <span className="text-white font-black font-mono shrink-0">
                      MMR {player.mmr || 1200}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-primary-300 bg-primary-500/20 px-1.5 py-0.5 rounded border border-primary-edge-strong/30 shrink-0" title={`KTM内部MMRランク: ${getKtmRank(player.mmr || 1200).name}`}>
                      <RankMedalIcon rank={getKtmRank(player.mmr || 1200).name} size={13} title={`KTM内部MMRランク: ${getKtmRank(player.mmr || 1200).name}`} />
                      <span>{getKtmRank(player.mmr || 1200).name}</span>
                    </span>
                    {overallStats.total > 0 && (
                      <span className="text-success-400 font-extrabold text-[10px] shrink-0 ml-auto sm:ml-0">
                        {overallStats.winRate}% ({overallStats.wins}W{overallStats.losses}L)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Participation Status & Recent Form */}
            <div className="bg-surface/70 border border-black/10 backdrop-blur-md rounded-2xl p-3 sm:p-4 w-full 2xl:w-auto min-w-0 flex items-center justify-between 2xl:justify-start gap-x-4 gap-y-3 sm:gap-6 shadow-xl flex-wrap">
              <div className="space-y-1">
                <div className="text-[10px] text-faint font-black tracking-wider uppercase">直近コンディション</div>
                <div className="flex items-center gap-1.5">
                  {recentForm ? (
                    <span className={`text-xs font-black px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                      recentForm.streak >= 3 && recentForm.streakWin
                        ? 'bg-success-100 text-success-800 border-success-edge'
                        : recentForm.last10Rate >= 60
                        ? 'bg-primary-100 text-primary-800 border-primary-edge'
                        : recentForm.last10Rate <= 40
                        ? 'bg-danger-100 text-danger-800 border-danger-edge'
                        : 'bg-surface-subtle text-foreground-subtle border-border'
                    }`}>
                      <span>
                        {recentForm.streak >= 3 && recentForm.streakWin ? '🔥' : recentForm.last10Rate >= 60 ? '📈' : recentForm.last10Rate <= 40 ? '⚠️' : '⚖️'}
                      </span>
                      <span>
                        {recentForm.streak >= 3 && recentForm.streakWin 
                          ? `${recentForm.streak}連勝中！` 
                          : `直近10戦 ${recentForm.last10Wins}勝 (${recentForm.last10Rate}%)`}
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-faint font-bold">データ収集中</span>
                  )}
                </div>
              </div>

              <div className="h-8 w-[1px] bg-black/5 hidden md:block"></div>

              <div className="space-y-1">
                <div className="text-[10px] text-faint font-black tracking-wider uppercase">カスタムステータス</div>
                <div className={`flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-black border ${
                  player.is_active 
                    ? 'bg-success-100 text-success-700 border-success-edge-soft'
                    : 'bg-black/5 text-muted-strong border-black/10'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${player.is_active ? 'bg-success-400 animate-pulse' : 'bg-gray-500'}`}></span>
                  {player.is_active ? '参加中' : '未参加'}
                </div>
              </div>
              <div className="h-8 w-[1px] bg-black/5 hidden md:block"></div>
              <div className="flex gap-4 sm:gap-6">
                <div className="flex flex-col">
                  <span className="text-[10px] text-faint font-black tracking-wider uppercase mb-1">カスタム第1希望</span>
                  <LaneBadge
                    role={player.role_preferences?.primary || "ALL"}
                    className="text-foreground font-bold text-sm bg-black/5 px-2 py-0.5 rounded border border-black/10 justify-center min-w-[36px]"
                    iconClassName="w-3.5 h-3.5"
                  />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-faint font-black tracking-wider uppercase mb-1">カスタム第2希望</span>
                  <LaneBadge
                    role={player.role_preferences?.secondary || "ALL"}
                    className="text-foreground-subtle font-bold text-sm bg-black/5 px-2 py-0.5 rounded border border-black/10 justify-center min-w-[36px]"
                    iconClassName="w-3.5 h-3.5"
                  />
                </div>
              </div>
              {typeof (typeof player.coins === 'number' ? player.coins : player.role_preferences?.coins) === 'number' && (
                <>
                  <div className="h-8 w-[1px] bg-black/5 hidden md:block"></div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-faint font-black tracking-wider uppercase mb-1">所持コイン</span>
                    <span className="text-amber-800 dark:text-amber-300 font-black font-mono text-sm bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded text-center">
                      🪙 {(typeof player.coins === 'number' ? player.coins : player.role_preferences?.coins).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
              <div className="text-[10px] text-muted-strong pt-1 md:pt-0">
                <Link href="/guide#portal-mmr" className="text-primary-700 hover:underline font-bold">
                  📖 MMR・KDA(3.0以上で好成績)・勝率の見方ガイド
                </Link>
              </div>
            </div>
          </div>
        </div>
        )}

        {/* 昇降格バナー(L-04) */}
        {tierChange && (
          <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${tierChange.up ? 'bg-success-100 border-success-edge-soft' : 'bg-danger-100 border-danger-edge-soft'}`}>
            <p className={`text-sm font-black ${tierChange.up ? 'text-success-700' : 'text-danger-700'}`}>
              {tierChange.up ? '🎉 昇格しました！' : '📉 降格しました…'}
              <span className="ml-2 text-foreground-subtle font-bold">{tierChange.from} → {tierChange.to}</span>
            </p>
            <button onClick={() => setTierChange(null)} className="text-muted-strong hover:text-foreground text-xs font-bold shrink-0">✕</button>
          </div>
        )}

        {/* 👑 サマリーカード（総合カルテ以外のタブで要約として常駐表示、総合カルテでは下部詳細との重複を防ぐため非表示） */}
        {!summaryCollapsed && activeTab !== 'summary' && Boolean(
          (champPool.filter((c: any) => c.name && c.name !== 'Unknown').length > 0) ||
          (recentForm && recentForm.seq && recentForm.seq.length > 0) ||
          (topPartners && topPartners.length > 0) ||
          (matchupExtremes?.worst && matchupExtremes.worst.length > 0)
        ) && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* 1. 得意チャンピオン TOP3 */}
            {champPool.filter((c: any) => c.name && c.name !== 'Unknown').length > 0 && (
              <div className="bg-surface/90 border border-border/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-faint uppercase tracking-wider flex items-center gap-1">
                    <span>⚔️ 得意チャンピオン TOP3</span>
                  </span>
                  <span className="text-[10px] font-bold text-faint font-mono">勝率 (試合数)</span>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  {champPool.filter((c: any) => c.name && c.name !== 'Unknown').slice(0, 3).map((c: any, idx: number) => (
                    <div key={idx} className="flex-1 flex items-center gap-1.5 bg-background border border-border/80 p-1.5 rounded-xl">
                      <Image
                        src={getChampIcon(c.name)}
                        alt={c.name}
                        width={22}
                        height={22}
                        className="w-5.5 h-5.5 rounded-full border border-border shrink-0"
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-black text-foreground truncate">{c.name}</div>
                        <div className="text-[9px] font-mono font-bold text-success-700">{c.winRate}% ({c.games}戦)</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. 直近の調子 ＆ モメンタム */}
            {recentForm && recentForm.seq && recentForm.seq.length > 0 && (
              <div className="bg-surface/90 border border-border/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-faint uppercase tracking-wider flex items-center gap-1.5">
                    <span>🔥 直近の調子 ＆ モメンタム</span>
                  </span>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${
                    recentForm.streak >= 3 && recentForm.streakWin
                      ? 'bg-success-100 text-success-800 border-success-edge'
                      : recentForm.streak >= 2 && !recentForm.streakWin
                      ? 'bg-danger-100 text-danger-800 border-danger-edge'
                      : 'bg-surface-subtle text-foreground-subtle border-border'
                  }`}>
                    {recentForm.streakWin ? `🔥 ${recentForm.streak}連勝中` : `❄️ ${recentForm.streak}連敗中`}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {recentForm.seq.slice(0, 5).map((isWin: boolean, idx: number) => (
                      <span
                        key={idx}
                        className={`w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black font-mono shadow-2xs ${
                          isWin
                            ? 'bg-success-500 text-white shadow-success-500/20'
                            : 'bg-danger-500 text-white shadow-danger-500/20'
                        }`}
                        title={`直近 ${idx + 1} 試合前: ${isWin ? '勝利 (WIN)' : '敗北 (LOSS)'}`}
                      >
                        {isWin ? 'W' : 'L'}
                      </span>
                    ))}
                  </div>
                  <span className="text-[10px] font-mono font-bold text-faint">
                    直近5戦
                  </span>
                </div>
              </div>
            )}

            {/* 3. 🏆 名コンビ（最高勝率の相棒） */}
            {topPartners && topPartners.length > 0 && (
              <div className="bg-surface/90 border border-border/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-faint uppercase tracking-wider flex items-center gap-1.5">
                    <span>🤝 名コンビ（最高勝率の相棒）</span>
                  </span>
                  <span className="text-[9px] font-bold text-faint">同チーム時</span>
                </div>

                <div className="pt-0.5 space-y-1.5">
                  {topPartners.map((partner: any, idx: number) => (
                    <Link
                      key={partner.name}
                      href={`/player/${encodeURIComponent(partner.name)}`}
                      className="flex items-center justify-between group p-1.5 rounded-xl hover:bg-success-50/60 dark:hover:bg-success-950/30 transition"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${
                          idx === 0 ? 'bg-amber-100 text-amber-800' : idx === 1 ? 'bg-stone-200 text-stone-700' : 'bg-orange-100 text-orange-800'
                        }`}>
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-black text-foreground group-hover:text-success-700 dark:group-hover:text-success-400 transition truncate max-w-[120px]">
                            {partner.name}
                          </div>
                          <div className="text-[10px] text-muted-strong font-medium">
                            {partner.games}試合 共にプレイ
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <span className="text-xs font-black text-success-600 dark:text-success-400 bg-success-50 dark:bg-success-950/40 border border-success-edge-soft px-2 py-0.5 rounded-md">
                          {partner.winRate}%
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* 4. ⚔️ 最大の天敵（苦手な対面チャンピオン。プレイヤーではないのでカルテへリンクしない） */}
            {matchupExtremes?.worst && matchupExtremes.worst.length > 0 && (
              <div className="bg-surface/90 border border-border/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-faint uppercase tracking-wider flex items-center gap-1.5">
                    <span>⚔️ 最大の天敵（苦手な対面チャンピオン）</span>
                  </span>
                  <span className="text-[9px] font-bold text-faint">敵対時</span>
                </div>

                <div className="pt-0.5">
                  <div className="flex items-center justify-between p-1.5 rounded-xl">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-danger-100 text-danger-700 flex items-center justify-center text-xs font-black">
                        ⚠️
                      </div>
                      <div>
                        <div className="text-xs font-black text-foreground">
                          {matchupExtremes.worst[0].opponentChampion || matchupExtremes.worst[0].champion || matchupExtremes.worst[0].name}
                        </div>
                        <div className="text-[10px] text-muted-strong font-medium">
                          {matchupExtremes.worst[0].games}試合 対戦
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <span className="text-xs font-black text-danger-600 bg-danger-50 border border-danger-edge-soft px-2 py-0.5 rounded-md">
                        勝率 {matchupExtremes.worst[0].winRate}%
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab Controls (横スライド対応、現在位置とタブ名を強調) */}
        <div className="space-y-2">
          <div className="flex gap-1.5 bg-surface/80 backdrop-blur-md p-1.5 rounded-2xl border border-black/10 overflow-x-auto scrollbar-none shadow-lg">
            {tabItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => selectTab(tab.id as any)}
                  title={tab.name}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center justify-center gap-1.5 shrink-0 px-3 sm:px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-primary-600 to-primary-700 text-white font-black shadow-md ring-2 ring-primary-400/50'
                      : 'text-muted hover:text-foreground hover:bg-black/5'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden sm:inline">{tab.name}</span>
                  <span className="sm:hidden">{isActive ? tab.name : tab.shortName}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between px-2 text-xs text-muted-strong font-bold">
            <span>
              現在の表示: <strong className="text-foreground">{tabItems.find((t) => t.id === activeTab)?.name}</strong>
            </span>
          </div>
        </div>

        {/* Tab Contents Area */}
        <div className="min-h-[400px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.25 }}
            >
              


              {/* 1. 総合分析タブ */}
              {activeTab === 'summary' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">


                  {/* 🤝 あなたの師弟関係 ＆ 目標ランク進捗レポート */}
                  <div className="lg:col-span-3">
                    <MentorshipProgressCard
                      discordId={player?.discord_id}
                      playerName={player?.name || ''}
                      isCurrentUser={Boolean(isMe)}
                    />
                  </div>

                  {/* ✨ 今月の成長ハイライト（脱MMR依存のポジティブ指標） */}
                  <div className="lg:col-span-3">
                    <MonthlyGrowthHighlightCard history={history} />
                  </div>

                  {/* 通算戦績サマリーカード (全体勝率 / 試合数 / KDA) */}
                  <div className="lg:col-span-3 bg-surface/70 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/10 pb-4 mb-6">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center text-white shadow-md">
                          <Trophy className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-lg font-black text-foreground">👑 KTMカスタム 通算戦績サマリー</h2>
                          <p className="text-xs text-muted-strong font-bold">全対戦履歴から集計された公式スタッツ</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-muted-strong">総試合数:</span>
                        <span className="text-sm font-black px-3 py-1 bg-surface-subtle rounded-full border border-border text-foreground-soft">
                          {overallStats.total} 試合
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      {/* 全体勝率 */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <div>
                          <span className="text-xs font-bold text-muted-strong uppercase tracking-wider">全体勝率</span>
                          <span className="block text-[11px] text-muted font-medium">カスタム通算の勝利割合</span>
                        </div>
                        <div className="my-2">
                          <span className={`text-3xl sm:text-4xl font-black ${
                            overallStats.winRate >= 60 ? 'text-primary-600' : overallStats.winRate >= 50 ? 'text-success-600' : 'text-danger-600'
                          }`}>
                            {overallStats.winRate}<span className="text-lg font-bold ml-0.5">%</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-bold text-muted-strong">
                          <span className="text-success-700">{overallStats.wins} 勝</span>
                          <span>/</span>
                          <span className="text-danger-700">{overallStats.losses} 敗</span>
                        </div>
                      </div>

                      {/* 平均 KDA */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <div>
                          <span className="text-xs font-bold text-muted-strong uppercase tracking-wider">平均 KDA</span>
                          <span className="block text-[11px] text-muted font-medium">(K+A)÷D 貢献比率</span>
                        </div>
                        <div className="my-2">
                          <span className="text-3xl sm:text-4xl font-black text-primary-700">
                            {overallStats.kda}
                          </span>
                          <span className="text-xs font-bold text-muted-strong ml-1">倍</span>
                        </div>
                        <div className="text-xs font-bold text-muted truncate">
                          平均 {overallStats.avgK} / {overallStats.avgD} / {overallStats.avgA}
                        </div>
                      </div>

                      {/* 勝ちパターン判定 */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <span className="text-xs font-bold text-muted-strong uppercase tracking-wider">プレイスタイル</span>
                        <div className="my-2">
                          <span className="text-sm font-black text-foreground line-clamp-2">
                            {victoryBlueprint?.archetype.replace(/^[^\s]+ /, '') || "データ収集中"}
                          </span>
                        </div>
                        <span className="text-xs font-bold text-muted">
                          {victoryBlueprint ? 'スタッツ適性判定完了' : '未判定'}
                        </span>
                      </div>

                      {/* KTM代表MMR */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <div>
                          <span className="text-xs font-bold text-muted-strong uppercase tracking-wider">推定MMR（実力値）</span>
                          <span className="block text-[11px] text-muted font-medium">帯分けは最高レーンMMR 1450基準</span>
                        </div>
                        <div className="my-2">
                          <span className="text-3xl sm:text-4xl font-black text-primary-700">
                            {player.mmr || 1200}
                          </span>
                          <span className="text-sm font-bold text-muted-strong ml-1">pt</span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-primary-800 bg-primary-100 px-2.5 py-0.5 rounded border border-primary-edge-soft self-start whitespace-nowrap">
                          <RankMedalIcon rank={getKtmRank(player.mmr || 1200).name} size={13} title={`KTM内部MMRランク: ${getKtmRank(player.mmr || 1200).name}`} />
                          Tier: {getKtmRank(player.mmr || 1200).name}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* カルテの用語凡例（項目2）: IGN・MMR・KDA・Hextech 5軸・Victory Blueprint・マスタリー・シナジー */}
                  <TermGlossary
                    title="📖 カルテの用語（IGN・MMR・KDA・Hextech 5軸・マスタリー・シナジーなど）"
                    terms={KARTE_TERMS}
                    className="lg:col-span-3"
                  />

                  {/* 🎮 ソロキュー戦績クイックサマリーカード（案B: 混合を防ぐため独立配置） */}
                  <div className="lg:col-span-3 bg-gradient-to-r from-secondary-950/10 via-secondary-950/5 to-transparent border border-secondary-edge-strong/25 rounded-3xl p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-2xl bg-secondary-600 text-white flex items-center justify-center font-black text-xl shadow-xs shrink-0">
                        🎮
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-black text-foreground">
                            ソロキュー公式ステータス (Riot連携)
                          </h4>
                          <span className="text-xs font-black px-2 py-0.5 rounded-md bg-secondary-100 text-secondary-800 border border-secondary-edge">
                            {player.highest_rank && player.highest_rank !== "UNRANKED" ? player.highest_rank : "ランクなし"}
                          </span>
                          <span className="text-xs text-muted-strong font-mono">
                            {player.ign || "IGN未登録"}
                          </span>
                        </div>
                        <p className="text-xs text-muted-strong">
                          Riot公式マスタリーやソロキュー戦績は「🎮 ソロキュー戦績」タブで詳しく確認できます。
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {opggUrl && (
                        <a
                          href={opggUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-[#5383e8] hover:bg-[#4168c4] text-white text-xs font-black transition-all flex items-center gap-1 shadow-2xs"
                        >
                          <span>OP.GG ↗</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => selectTab('soloq')}
                        className="px-3.5 py-1.5 rounded-xl bg-secondary-50 hover:bg-secondary-100 text-secondary-900 text-xs font-black transition-all border border-secondary-edge-soft cursor-pointer"
                      >
                        <span>ソロキュー詳細を見る →</span>
                      </button>
                    </div>
                  </div>

                  {/* 直近の調子 & 対面の得意/苦手 */}
                  <div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* 直近の調子 */}
                    <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                      <h3 className="text-base font-black flex items-center gap-2 mb-4 border-b border-black/10 pb-3">
                        <TrendingUp className="w-5 h-5 text-success-600" />
                        <span>直近の調子</span>
                      </h3>
                      {recentForm ? (
                        <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
                          <div>
                            <p className="text-[10px] text-muted-strong font-bold uppercase tracking-widest mb-1">現在の連続</p>
                            <p className={`text-2xl font-black ${recentForm.streakWin ? 'text-success-600' : 'text-danger-600'}`}>
                              {recentForm.streak}{recentForm.streakWin ? '連勝' : '連敗'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-strong font-bold uppercase tracking-widest mb-1">直近{recentForm.last10Games}戦</p>
                            <p className="text-2xl font-black text-foreground">
                              {recentForm.last10Wins}<span className="text-sm text-muted-strong">勝{recentForm.last10Games - recentForm.last10Wins}敗</span>
                              <span className={`ml-2 text-base ${recentForm.last10Rate >= 50 ? 'text-success-600' : 'text-danger-600'}`}>{recentForm.last10Rate}%</span>
                            </p>
                          </div>
                          <div className="flex-1 min-w-[140px]">
                            <p className="text-[10px] text-muted-strong font-bold uppercase tracking-widest mb-1.5">最近の流れ（左が最新）</p>
                            <div className="flex gap-1">
                              {recentForm.seq.map((w, i) => (
                                <div key={i} title={w ? '勝ち' : '負け'} className={`w-5 h-5 rounded-md flex items-center justify-center text-[9px] font-black ${w ? 'bg-success-500/20 text-success-600 border border-success-edge-strong/30' : 'bg-danger-500/20 text-danger-600 border border-danger-edge-strong/30'}`}>
                                  {w ? 'W' : 'L'}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-muted-strong py-4">まだ試合データがありません</p>
                      )}
                    </div>

                    {/* 対面の得意/苦手（データがある場合のみ表示） */}
                    {(matchupExtremes.best.length > 0 || matchupExtremes.worst.length > 0) && (
                      <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                        <h3 className="text-base font-black flex items-center gap-2 mb-4 border-b border-black/10 pb-3">
                          <Swords className="w-5 h-5 text-primary-600" />
                          <span>対面の得意 / 苦手</span>
                          <span className="text-[9px] text-muted-strong font-medium">(3戦以上)</span>
                        </h3>
                        <div className={`grid ${matchupExtremes.best.length > 0 && matchupExtremes.worst.length > 0 ? 'grid-cols-2' : 'grid-cols-1'} gap-4`}>
                          {matchupExtremes.best.length > 0 && (
                            <div>
                              <p className="text-[10px] text-success-600 font-black uppercase tracking-widest mb-2">👍 得意</p>
                              <div className="space-y-1.5">
                                {matchupExtremes.best.map((m: any) => (
                                  <div key={m.opponentChampion} className="flex items-center gap-2 text-xs">
                                    <Image src={getChampIcon(m.opponentChampion)} alt={m.opponentChampion} width={24} height={24} className="w-6 h-6 rounded-full border border-black/10" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                                    <span className="text-foreground-soft truncate flex-1">{m.opponentChampion}</span>
                                    <span className="text-success-600 font-bold">{m.winRate}%</span>
                                    <span className="text-[10px] text-muted">({m.games})</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {matchupExtremes.worst.length > 0 && (
                            <div>
                              <p className="text-[10px] text-danger-600 font-black uppercase tracking-widest mb-2">👎 苦手</p>
                              <div className="space-y-1.5">
                                {matchupExtremes.worst.map((m: any) => (
                                  <div key={m.opponentChampion} className="flex items-center gap-2 text-xs">
                                    <Image src={getChampIcon(m.opponentChampion)} alt={m.opponentChampion} width={24} height={24} className="w-6 h-6 rounded-full border border-black/10" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                                    <span className="text-foreground-soft truncate flex-1">{m.opponentChampion}</span>
                                    <span className="text-danger-600 font-bold">{m.winRate}%</span>
                                    <span className="text-[10px] text-muted">({m.games})</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* チャンピオンプール & チームシナジー (P-06/P-07) */}
                  {(champPool.length > 0 || synergyPair) && (
                    <div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-6">
                      {champPool.length > 0 && (
                        <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                          <h3 className="text-base font-black mb-4 border-b border-black/10 pb-3">🎯 チャンピオンプール</h3>
                          <div className="space-y-2">
                            {champPool.filter(c => c.name && c.name !== 'Unknown').map(c => (
                              <div key={c.name} className="flex items-center gap-2 text-xs">
                                <Image
                                  src={getChampIcon(c.name)}
                                  alt={c.name}
                                  width={24}
                                  height={24}
                                  className="w-6 h-6 rounded-full border border-black/10 shrink-0 bg-black/5 object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = getChampIcon('Unknown');
                                  }}
                                />
                                <span className="w-24 truncate font-bold text-foreground-soft">{c.name}</span>
                                <div className="flex-1 h-2 bg-black/5 rounded-full overflow-hidden">
                                  <div className={`h-full ${c.winRate >= 50 ? 'bg-success-500/70' : 'bg-danger-500/60'}`} style={{ width: `${Math.min(100, c.games * 10)}%` }} />
                                </div>
                                <span className="w-10 text-right text-faint">{c.games}戦</span>
                                <span className={`w-10 text-right font-bold ${c.winRate >= 50 ? 'text-success-600' : 'text-danger-600'}`}>{c.winRate}%</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {synergyPair && (
                        <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                          <div className="flex items-center justify-between border-b border-black/10 pb-3">
                            <span className="flex items-center gap-2">
                              <Users className="w-5 h-5 text-primary-700" />
                              <span className="text-base font-black">チーム相性 ＆ シナジー分析</span>
                            </span>
                            <span className="text-[9px] text-muted-strong font-medium">(味方同チーム・2戦以上)</span>
                          </div>
                          <p className="text-[11px] text-muted-strong leading-relaxed pt-2 break-words">
                            シナジーは、特定の味方と同チームになったときの相性（勝率）です。「最強」は高勝率の組み合わせ、「課題」は伸びしろのある組み合わせを指します。
                          </p>
                          <div className="grid grid-cols-2 gap-4 text-center pt-4">
                            <div className="bg-success-50 border border-success-edge-soft rounded-2xl p-4">
                              <p className="text-[10px] text-success-700 font-black mb-1">🏆 最強のシナジー (高勝率)</p>
                              <p className="text-lg font-black text-foreground truncate">{synergyPair.best.name}</p>
                              <p className="text-xs text-muted-strong">同チーム{synergyPair.best.games}戦・勝率<span className="text-success-700 font-bold ml-1">{synergyPair.best.winRate}%</span></p>
                              {synergyPair.best.games <= 3 && (
                                <p className="text-[9px] text-faint mt-0.5">※参考データ（3戦）</p>
                              )}
                            </div>
                            <div className="bg-primary-50 border border-primary-edge-soft rounded-2xl p-4">
                              <p className="text-[10px] text-primary-700 font-black mb-1">⚠️ 課題のシナジー (伸びしろ)</p>
                              {synergyPair.challenging ? (
                                <>
                                  <p className="text-lg font-black text-foreground truncate">{synergyPair.challenging.name}</p>
                                  <p className="text-xs text-muted-strong">同チーム{synergyPair.challenging.games}戦・勝率<span className="text-primary-700 font-bold ml-1">{synergyPair.challenging.winRate}%</span></p>
                                  {synergyPair.challenging.games <= 3 && (
                                    <p className="text-[9px] text-faint mt-0.5">※参考データ（3戦）</p>
                                  )}
                                </>
                              ) : (
                                <p className="text-xs text-muted-strong py-3">十分な対戦データがありません</p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 🎮 Hextech 5軸能力パラメーター (レーダーチャート) */}
                  {hextechRadarData && (
                    <details
                      open={analysisOpen}
                      onToggle={(e) => {
                        const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                        if (nextOpen !== analysisOpen) setAnalysisOpen(nextOpen);
                      }}
                      className="group bg-gradient-to-br from-surface/90 via-surface/70 to-surface/80 backdrop-blur-2xl border border-primary-edge-strong/30 rounded-3xl p-6 shadow-xl lg:col-span-1 relative overflow-hidden"
                    >
                      <div className="absolute top-0 right-0 w-32 h-32 bg-primary-500/10 rounded-full blur-2xl pointer-events-none -mr-10 -mt-10"></div>
                      <summary className="flex items-center justify-between cursor-pointer list-none [&::-webkit-details-marker]:hidden border-b border-black/10 dark:border-white/10 pb-3">
                        <span className="flex items-center gap-2">
                          <Zap className="w-5 h-5 text-primary-600" />
                          <span className="font-extrabold text-base tracking-tight">Hextech 5軸能力</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] bg-primary-100 text-primary-800 dark:bg-primary-950/60 dark:text-primary-300 px-2.5 py-0.5 rounded-full border border-primary-edge font-mono font-bold">
                            基準 3.0
                          </span>
                          <span className="text-xs text-muted-strong font-bold group-open:rotate-180 transition-transform">▼ 開く</span>
                        </div>
                      </summary>
                      <div className="pt-4 space-y-4">
                        <p className="text-[11px] text-muted-strong leading-relaxed break-words">
                          キャリー力・集団戦・安定度・プール広さ（使えるチャンピオンの幅）・勝負強さの5つを、各5.0満点（基準3.0）で表しています。
                        </p>
                        <div className="w-full h-56 relative">
                          <HextechRadarChart data={hextechRadarData} playerName={player.name} />
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[10px] pt-3 border-t border-black/10 dark:border-white/10 text-muted-strong font-bold">
                          {hextechRadarData.map((d, index) => (
                            <div
                              key={d.subject}
                              className={`flex justify-between items-center bg-black/5 dark:bg-white/5 px-3 py-2 rounded-xl border border-black/5 dark:border-white/5 ${
                                index === 4 ? 'col-span-2' : ''
                              }`}
                            >
                              <span className="text-muted">{d.subject}:</span>
                              <span className={`font-black text-xs font-mono ${
                                d.value >= 4.0 ? 'text-primary-700 dark:text-primary-400' : d.value >= 3.0 ? 'text-foreground' : 'text-danger-600'
                              }`}>
                                {d.value} <span className="text-[9px] font-normal text-faint">/ 5.0</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </details>
                  )}

                  {/* 📊 勝ちパターン分析 (Victory Blueprint) */}
                  {victoryBlueprint && (
                    <details
                      open={analysisOpen}
                      onToggle={(e) => {
                        const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                        if (nextOpen !== analysisOpen) setAnalysisOpen(nextOpen);
                      }}
                      className="group bg-gradient-to-br from-surface/90 via-surface/80 to-surface/70 backdrop-blur-2xl border border-primary-edge-strong/30 rounded-3xl p-6 shadow-xl lg:col-span-2 relative overflow-hidden"
                    >
                      <div className="absolute -top-12 -right-12 w-48 h-48 bg-primary-500/15 rounded-full blur-3xl pointer-events-none"></div>
                      <summary className="flex items-center justify-between cursor-pointer list-none [&::-webkit-details-marker]:hidden border-b border-black/10 dark:border-white/10 pb-3">
                        <span className="flex items-center gap-2">
                          <Trophy className="w-5 h-5 text-primary-600" />
                          <span className="text-base font-black bg-gradient-to-r from-primary-700 via-primary-600 to-primary-700 bg-clip-text text-transparent">
                            勝ちパターン分析 (Victory Blueprint)
                          </span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] bg-primary-100 text-primary-700 dark:bg-primary-950/60 dark:text-primary-300 px-2.5 py-0.5 rounded-full border border-primary-edge-soft font-mono font-black">
                            勝率 {victoryBlueprint.winRate}% ({victoryBlueprint.bestChamp})
                          </span>
                          <span className="text-xs text-muted-strong font-bold group-open:rotate-180 transition-transform">▼ 開く</span>
                        </div>
                      </summary>
                      <div className="pt-4 space-y-4">
                        <div className="space-y-3.5">
                          <div className="inline-flex items-center gap-2 bg-gradient-to-r from-primary-500/15 via-primary-500/10 to-transparent border border-primary-edge-strong/40 text-primary-800 dark:text-primary-300 text-sm font-black px-4 py-1.5 rounded-xl shadow-xs">
                            <span>{victoryBlueprint.archetype}</span>
                          </div>
                          <p className="text-xs sm:text-sm text-foreground-soft leading-relaxed font-medium">
                            {victoryBlueprint.desc}
                          </p>
                        </div>
                        <div className="bg-black/5 dark:bg-white/5 border border-primary-edge-soft/40 p-4 rounded-2xl flex items-center gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-danger-500/10 border border-danger-edge-strong/30 flex items-center justify-center shrink-0">
                            <Flame className="w-5 h-5 text-danger-600" />
                          </div>
                          <div className="text-xs space-y-0.5 min-w-0">
                            <span className="text-muted-strong font-black block">勝率最大化のカギ:</span>
                            <span className="text-foreground font-bold break-words">{victoryBlueprint.keyFactor}</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-strong leading-relaxed break-words">
                          Victory Blueprint は、主力ロールとスタッツから勝ち方の型と「勝率最大化のカギ」を診断したものです。診断文中の専門用語は下の凡例で確認できます。
                        </p>
                        {/* 診断文中の専門用語の注釈（項目2）。診断文自体は変えず、近くに凡例を置く */}
                        <TermGlossary
                          title="📖 診断文の用語（CC・ピール・エンゲージ・ガンク・ロームなど）"
                          terms={DIAGNOSIS_TERMS}
                        />
                      </div>
                    </details>
                  )}

                  {/* MMRグラフ */}
                  <details className="group bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl lg:col-span-3 space-y-4">
                    <summary className="flex items-center justify-between cursor-pointer list-none [&::-webkit-details-marker]:hidden border-b border-black/10 pb-3">
                      <h3 className="text-lg font-black flex items-center gap-2">
                        <TrendingUp className="w-5 h-5 text-primary-700" />
                        <span>推定MMR推移グラフ</span>
                      </h3>
                      <span className="text-xs text-muted-strong font-bold group-open:rotate-180 transition-transform">▼ 開く</span>
                    </summary>

                    <div className="pt-2 space-y-6">
                      <div className="flex flex-wrap gap-2 items-center justify-end">
                        {/* 勝率トレンドの重ね表示（成長が「勝てるようになったか」でも見える） */}
                        <button
                          type="button"
                          onClick={() => setShowWinRate(v => !v)}
                          className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black transition-all border ${
                            showWinRate ? 'bg-success-500 text-white border-success-edge' : 'bg-black/5 text-muted-strong border-black/10 hover:text-foreground'
                          }`}
                          title="直近10戦の勝率を重ねて表示します"
                        >
                          📈 勝率
                        </button>
                        {/* 期間フィルタ（#49） */}
                        <div className="flex gap-1 bg-black/5 p-1 rounded-xl border border-black/10">
                          {([[10, '直近10'], [30, '直近30'], [0, '全期間']] as const).map(([v, label]) => (
                            <button
                              key={v}
                              onClick={() => setChartPeriod(v)}
                              type="button"
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                                chartPeriod === v ? 'bg-primary-500 text-white shadow-md shadow-primary-500/20' : 'text-muted-strong hover:text-foreground hover:bg-black/5'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        {/* レーン切り替えトグル */}
                        <div className="flex flex-wrap gap-1 bg-black/5 p-1 rounded-xl border border-black/10">
                          {(['TOTAL', 'ALL', 'TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map(lane => (
                            <button
                              key={lane}
                              onClick={() => setActiveLane(lane)}
                              type="button"
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
                                activeLane === lane
                                  ? 'bg-primary-500 text-black shadow-md shadow-primary-500/20'
                                  : 'text-muted-strong hover:text-foreground hover:bg-black/5'
                              }`}
                            >
                              {lane === 'TOTAL' ? '総合' : lane === 'ALL' ? '全レーン' : lane}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {activeLane === 'ALL' ? (
                      // 各レーンごとに別グラフを並べる（レーン別MMR推移）
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                        {(['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map(lane => {
                          const pts = perLaneChartData[lane];
                          const cur = player?.[`mmr_${lane.toLowerCase()}`];
                          return (
                            <div key={lane} className="bg-black/3 border border-black/10 rounded-2xl p-3">
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-xs font-black" style={{ color: LANE_COLORS[lane] }}>{lane}</span>
                                <span className="text-[10px] text-muted-strong">{pts.length}戦{cur ? ` / 現在 ${cur}` : ''}</span>
                              </div>
                              {pts.length > 0 ? (
                                <div className="w-full h-36">
                                  <MiniMmrChart pts={pts} lane={lane} />
                                </div>
                              ) : (
                                <div className="h-36 flex items-center justify-center text-[10px] text-muted">このレーンの試合なし</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : mmrChartData.length > 0 ? (
                      <div className="w-full h-72">
                        <MainMmrChart mmrChartData={mmrChartData} lane={activeLane} activeLane={activeLane} visibleTierBounds={visibleTierBounds} currentLaneMmr={currentLaneMmr} />

                        {/* 勝率トレンド（成長の可視化）: MMRとは軸が違うので独立グラフにする */}
                        {showWinRate && mmrChartData.length >= 3 && (
                          <div className="mt-4 pt-4 border-t border-black/10">
                            <p className="text-[10px] font-black text-success-600 mb-2">📈 勝率の推移（実線=直近10戦 / 点線=通算）</p>
                            <WinRateChart mmrChartData={mmrChartData} />
                            <p className="text-[9px] text-muted mt-1">50%より上なら勝ち越し。実線が右肩上がりなら調子が上向きです。</p>
                          </div>
                        )}

                        {/* 凡例 & レーンクイック切り替え */}
                        <div className="space-y-2 mt-3 pt-3 border-t border-black/10">
                          <div className="flex flex-wrap items-center justify-center gap-2 text-[10px]">
                            {([
                              ['TOTAL', '👑 総合', '#06b6d4'],
                              ['TOP', 'TOP', '#3b82f6'],
                              ['JG', 'JG', '#10b981'],
                              ['MID', 'MID', '#f59e0b'],
                              ['ADC', 'ADC', '#f43f5e'],
                              ['SUP', 'SUP', '#a855f7'],
                            ] as const).map(([l, name, col]) => {
                              const isSelected = activeLane === l;
                              const laneMmr = l === 'TOTAL' ? player?.mmr : player?.[`mmr_${l.toLowerCase()}`];
                              return (
                                <button
                                  key={l}
                                  type="button"
                                  onClick={() => setActiveLane(l)}
                                  className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg transition-all ${
                                    isSelected
                                      ? 'bg-black/10 font-black shadow-sm ring-1 ring-black/20 text-foreground'
                                      : 'text-muted-strong hover:text-foreground opacity-75 hover:opacity-100 hover:bg-black/5'
                                  }`}
                                  title={`${name}の推移を強調表示します`}
                                >
                                  <span className="w-3 h-1 rounded-full inline-block" style={{ backgroundColor: col }} />
                                  {l !== 'TOTAL' && <OfficialLaneIcon role={l} className="w-3 h-3" />}
                                  <span>{name}</span>
                                  {laneMmr && (
                                    <span className="text-[9px] opacity-75 font-normal">({laneMmr})</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-center gap-4 text-[9px] text-muted-strong">
                            <div className="flex items-center gap-1">
                              <div className="w-2 h-2 rounded-full bg-success-500"></div>
                              <span>勝利</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-2 h-2 rounded-full bg-danger-500"></div>
                              <span>敗北</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 border-t border-dashed border-primary-edge"></div>
                              <span>現在MMR</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <div className="w-4 border-t border-dashed border-amber-500"></div>
                              <span>5戦移動平均</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center text-muted-strong py-12 border border-dashed border-black/10 rounded-2xl">
                        まだ試合データがありません
                      </div>
                    )}
                  </details>


                </div>
              )}

              {/* 2. レーン ＆ チャンプ戦績タブ（旧lanes + 旧championsを統合） */}
              {activeTab === 'analytics' && (
                <div className="space-y-6">
                  {/* レーン別戦績詳細 */}
                  <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 border-b border-black/10 pb-3">
                      <h3 className="text-lg font-black flex items-center gap-2">
                        <Swords className="w-5 h-5 text-success-600" />
                        <span>KTM レーン別戦績詳細</span>
                      </h3>

                      {/* ソート切り替えボタン */}
                      <div className="flex items-center gap-1.5 bg-black/5 p-1.5 rounded-2xl border border-black/10 text-xs">
                        <span className="text-[10px] text-muted-strong font-bold px-1.5">並び替え:</span>
                        {([
                          ['winRate', '勝率順'],
                          ['games', '試合数順'],
                          ['kda', 'KDA順'],
                          ['default', 'デフォルト']
                        ] as const).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setLaneSortKey(k)}
                            className={`px-3 py-1 rounded-xl text-xs font-black transition-all ${
                              laneSortKey === k
                                ? 'bg-gradient-to-r from-success-500 to-secondary-500 text-black shadow-md shadow-success-500/20'
                                : 'text-muted-strong hover:text-foreground hover:bg-black/5'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    
                    {stats && Object.keys(stats).some(k => stats[k] !== null) ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {sortedLaneRoles.map(role => {
                          const s = stats[role];
                          if (!s) return null;
                          
                          return (
                            <div 
                              key={role} 
                              className="bg-black/5 border border-black/10 rounded-2xl p-5 hover:border-black/10 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg relative overflow-hidden group"
                            >
                              {/* ホバー時のバックグラウンド発光 */}
                              <div className="absolute top-0 left-0 w-full h-[3px] bg-gradient-to-r from-primary-500 to-primary-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                              
                              <div className="flex justify-between items-center mb-3.5">
                                <div className="flex items-center gap-2.5">
                                  <div className="p-1.5 bg-black/5 rounded-lg">
                                    {roleIcons[role]}
                                  </div>
                                  <span className="font-black text-lg tracking-wider text-foreground-soft">{role}</span>
                                </div>
                                <span className="text-[10px] text-primary-800 font-bold bg-primary-100 border border-primary-edge px-2 py-0.5 rounded-full">
                                  MMR {player[`mmr_${role.toLowerCase()}`] || 1200}
                                </span>
                              </div>
                              
                              <div className="space-y-1.5">
                                <div className="flex justify-between text-xs text-faint font-bold">
                                  <span>{s.totalGames}戦 {s.totalWins}勝</span>
                                  <span className={s.winRate >= 50 ? 'text-success-600' : 'text-danger-600'}>
                                    {s.winRate}%
                                  </span>
                                </div>
                                <div className="w-full bg-black/10 rounded-full h-2.5 shadow-inner overflow-hidden border border-black/10">
                                  <div 
                                    className={`h-full rounded-full ${s.winRate >= 50 ? 'bg-gradient-to-r from-success-500 to-secondary-400 shadow-md' : 'bg-gradient-to-r from-danger-500 to-danger-400 shadow-md'}`} 
                                    style={{ width: `${s.winRate}%` }}
                                  ></div>
                                </div>
                              </div>

                              <div className="space-y-2 mt-5 pt-4 border-t border-black/10">
                                <div className="text-[10px] text-muted-strong font-black uppercase tracking-wider mb-2 flex items-center gap-1">
                                  <Sparkles className="w-3 h-3 text-primary-600" />
                                  <span>使用率の高いキャラ</span>
                                </div>
                                {s.topChampions.map((champ: any, cIdx: number) => {
                                  if (champ.name === 'Unknown') {
                                    return (
                                      <div key={cIdx} className="flex items-center gap-3 bg-black/5 p-2 rounded-xl border border-black/10">
                                        <div className="w-8 h-8 rounded-full bg-black/5 flex items-center justify-center text-muted-strong text-xs border border-black/10">?</div>
                                        <div className="flex-1 font-bold text-muted-strong italic text-xs truncate">記録なし</div>
                                        <div className="text-xs font-semibold text-muted">
                                          {champ.wins}W - {champ.games - champ.wins}L
                                        </div>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div key={cIdx} className="flex items-center gap-3 bg-black/5 p-2 rounded-xl border border-black/10 hover:border-black/10 transition-colors">
                                      <Image
                                        src={getChampIcon(champ.name)}
                                        alt={champ.name}
                                        width={32}
                                        height={32}
                                        className="w-8 h-8 rounded-full border border-black/10 shadow-sm"
                                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                                      />
                                      <div className="flex-1 font-bold text-foreground-subtle text-xs truncate">{champ.name}</div>
                                      <div className="text-xs font-bold text-faint">
                                        <span className={champ.winRate >= 50 ? 'text-success-600' : 'text-faint'}>{champ.wins}W</span>
                                        <span className="text-muted mx-1">-</span>
                                        <span className="text-muted-strong">{champ.games - champ.wins}L</span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center text-muted-strong py-12 border border-dashed border-black/10 rounded-2xl">
                        まだKTMでの試合記録がありません。カスタムに参加してデータを集めましょう！
                      </div>
                    )}
                  </div>

                  {/* KTMカスタム対面マッチアップ勝率 */}
                  <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                    <h3 className="text-lg font-black flex items-center gap-2 mb-6 border-b border-black/10 pb-3">
                      <Crosshair className="w-5 h-5 text-danger-500" />
                      <span>⚔️ KTMカスタム 対面マッチアップ勝率</span>
                      <span className="text-xs text-muted-strong font-bold ml-1">（カスタムでの直接対決データ）</span>
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto pr-1">
                      {matchups.filter((m: any) => m.opponentChampion && m.games > 0).length > 0 ? matchups.filter((m: any) => m.opponentChampion && m.games > 0).map((m, idx) => (
                        <div key={idx} className="flex items-center justify-between bg-black/5 p-3 rounded-2xl border border-black/10 hover:border-black/20 transition-colors">
                          <div className="flex items-center gap-3">
                            <Image
                              src={getChampIcon(m.opponentChampion)}
                              alt={m.opponentChampion}
                              width={36}
                              height={36}
                              className="w-9 h-9 rounded-full border border-black/10 shadow-sm shrink-0"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                            />
                            <div className="font-bold text-foreground-soft text-sm truncate">vs {m.opponentChampion}</div>
                          </div>
                          <div className="text-right">
                            <div className={`font-black text-sm ${m.winRate >= 50 ? 'text-success-600' : 'text-danger-600'}`}>
                              {m.winRate}%
                            </div>
                            <div className="text-[10px] text-muted-strong font-bold mt-0.5">
                              {m.wins}W - {m.games - m.wins}L ({m.games}戦)
                            </div>
                          </div>
                        </div>
                      )) : (
                        <div className="col-span-full text-muted-strong text-sm py-12 text-center border border-dashed border-black/10 rounded-2xl">
                          まだKTMカスタムの対面データがありません
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 3. ソロキュー ＆ マスタリータブ（案B: ソロキュー情報を完全独立） */}
              {activeTab === 'soloq' && (
                <div className="space-y-6">
                  {/* ソロキュー公式ステータス ＆ Riot連携カード */}
                  <div className="bg-surface/70 backdrop-blur-xl border border-secondary-edge-strong/20 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/10 pb-4 mb-6">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-secondary-500 to-secondary-600 flex items-center justify-center text-white shadow-md">
                          <Award className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-lg font-black text-foreground">🎮 ソロキュー戦績 ＆ Riot公式データ</h2>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-secondary-100 text-secondary-800 border border-secondary-edge">
                              Riot API 連携
                            </span>
                          </div>
                          <p className="text-xs text-muted-strong font-bold">サモナー公式ランク・マスタリー・OP.GGデータ</p>
                        </div>
                      </div>

                      {/* ソロキュー戦績の同期ボタン */}
                      <div className="flex items-center gap-2">
                        {opggUrl && (
                          <a
                            href={opggUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-1.5 rounded-xl bg-[#5383e8] hover:bg-[#4168c4] text-white text-xs font-black transition-all flex items-center gap-1.5 shadow-sm"
                          >
                            <span>OP.GGで詳細を見る ↗</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={handleSyncSoloq}
                          disabled={syncingSoloq}
                          className="px-3.5 py-1.5 rounded-xl bg-surface-subtle hover:bg-surface-hover text-foreground-soft text-xs font-black transition-all border border-border flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw size={13} className={syncingSoloq ? 'animate-spin text-secondary-600' : ''} />
                          <span>{syncingSoloq ? '同期中...' : '最新戦績を同期'}</span>
                        </button>
                      </div>
                    </div>

                    {/* 同期の対象範囲と結果表示（項目5）＋ IGN・マスタリーの用語注記（項目2） */}
                    <div className="mb-6 -mt-2 space-y-2">
                      <p className="text-[11px] sm:text-xs text-muted-strong leading-relaxed break-words">
                        「最新戦績を同期」は、このプレイヤー（{player.name}）のソロキュー（ランク戦）直近15試合を取り込みます。本人のカルテでなくても実行でき、同じプレイヤーでは10分に1回までです（クールダウン中は失敗として表示されます）。
                      </p>
                      <p className="text-[11px] sm:text-xs text-muted-strong leading-relaxed break-words">
                        IGNはゲーム内の名前（名前#タグ）、マスタリーはRiot公式のチャンピオン習熟度（レベルとポイント）で、得意チャンピオンの目安です。
                      </p>
                      {syncNotice && (
                        <div
                          role="status"
                          aria-live="polite"
                          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold break-words ${
                            syncNotice.kind === 'success'
                              ? 'bg-success-50 dark:bg-success-950/40 border-success-edge-soft text-success-700 dark:text-success-300'
                              : 'bg-danger-50 dark:bg-danger-950/40 border-danger-edge-soft text-danger-700 dark:text-danger-300'
                          }`}
                        >
                          <span className="min-w-0 break-words">{syncNotice.message}</span>
                          <button
                            type="button"
                            aria-label="同期結果の通知を閉じる"
                            onClick={() => setSyncNotice(null)}
                            className="shrink-0 text-muted-strong hover:text-foreground text-xs font-black cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      {/* サモナー名 */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <span className="text-[11px] font-bold text-muted-strong uppercase tracking-wider">サモナー名 (IGN)</span>
                        <div className="my-2">
                          <span className="text-lg sm:text-xl font-black font-mono text-foreground truncate block">
                            {player.ign || "未登録"}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-faint">JP サーバー</span>
                      </div>

                      {/* 最高到達ランク */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <span className="text-[11px] font-bold text-muted-strong uppercase tracking-wider">最高到達ランク</span>
                        <div className="my-2">
                          <span className="text-2xl sm:text-3xl font-black text-primary-700">
                            {player.highest_rank && player.highest_rank !== "UNRANKED" ? player.highest_rank : "ランクなし"}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-muted-strong">ソロ/デュオ ランク基準</span>
                      </div>

                      {/* メインロール推定 */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <span className="text-[11px] font-bold text-muted-strong uppercase tracking-wider">得意ロール (マスタリー基準)</span>
                        <div className="my-2">
                          <span className="text-xl sm:text-2xl font-black text-foreground">
                            {mainDisplayTag || "FLEX"}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-faint">主力ピック傾向</span>
                      </div>

                      {/* 総マスタリーチャンピオン数 */}
                      <div className="bg-background/80 border border-border/80 rounded-2xl p-4 flex flex-col justify-between">
                        <span className="text-[11px] font-bold text-muted-strong uppercase tracking-wider">登録マスタリー数</span>
                        <div className="my-2">
                          <span className="text-2xl sm:text-3xl font-black text-secondary-700">
                            {riotMasteries.length} <span className="text-sm font-bold text-muted-strong">体</span>
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-faint">TOP チャンピオン表示</span>
                      </div>
                    </div>
                  </div>

                  {/* 魂のチャンピオン (Riot公式マスタリー) */}
                  <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                    <div className="flex items-center justify-between mb-6 border-b border-black/10 pb-3">
                      <h3 className="text-lg font-black flex items-center gap-2">
                        <Star className="w-5 h-5 text-primary-600" />
                        <span>魂のチャンピオン (Riot公式マスタリー)</span>
                      </h3>
                      <span className="text-xs text-muted-strong font-bold">上位ピック</span>
                    </div>
                    <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                      {riotMasteries.length > 0 ? riotMasteries.map((m, idx) => (
                        <div key={idx} className="flex items-center justify-between bg-black/5 p-3.5 rounded-2xl border border-black/10 hover:border-black/20 transition-colors">
                          <div className="flex items-center gap-3.5">
                            <Image
                              src={m.iconUrl}
                              alt={m.name}
                              width={44}
                              height={44}
                              className="w-11 h-11 rounded-full border border-black/10 shadow-sm shrink-0"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                            />
                            <div className="space-y-0.5">
                              <div className="font-black text-sm text-foreground">{m.name === 'Unknown' ? `ID:${m.championId}` : m.name}</div>
                              <div className="text-[10px] text-muted-strong font-bold">
                                マスタリーLv {m.championLevel}
                              </div>
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-xs font-mono font-black text-primary-800 bg-primary-50 border border-primary-edge-soft px-2 py-0.5 rounded-lg">
                              {m.championPoints?.toLocaleString()} pt
                            </span>
                          </div>
                        </div>
                      )) : (
                        <div className="text-muted-strong text-sm py-12 text-center border border-dashed border-black/10 rounded-2xl">
                          マスタリーデータがまだ登録されていません。右上の「最新戦績を同期」をお試しください。
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 4. 相性＆好敵手タブ
                  ⚠️ 2026-09-23 追加: タブ定義（tabItems）とデータ取得（/api/player/chemistry）は
                  最初から存在したが、**描画する JSX が一度も書かれていなかった**ため
                  タブを押しても何も表示されなかった（activeTab === 'chemistry' の分岐が皆無）。 */}
              {activeTab === 'chemistry' && (
                <div className="space-y-6">
                  {/* 味方との相性 */}
                  <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-4 sm:p-6 shadow-xl">
                    <h3 className="text-base sm:text-lg font-black flex items-center gap-2 mb-4 border-b border-black/10 pb-3">
                      <Users className="w-5 h-5 text-success-600 shrink-0" />
                      <span className="min-w-0">味方との相性（同チームで2戦以上）</span>
                    </h3>
                    {qualifiedChemistry.length === 0 ? (
                      <p className="text-sm text-muted-strong py-6 text-center">
                        まだデータが足りません。同じチームで2戦以上プレイすると表示されます。
                      </p>
                    ) : (
                      <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
                        <table className="w-full sm:min-w-[420px] text-sm">
                          <thead>
                            <tr className="text-left text-[11px] uppercase tracking-wide text-muted-strong">
                              <th className="py-2 pr-3 font-black">メンバー</th>
                              <th className="py-2 pr-3 font-black text-right">試合数</th>
                              <th className="py-2 pr-3 font-black text-right">勝利</th>
                              <th className="py-2 font-black text-right">勝率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[...qualifiedChemistry]
                              .sort((a: any, b: any) => b.winRate - a.winRate || b.games - a.games)
                              .map((m: any) => (
                                <tr key={m.name} className="border-t border-black/5">
                                  <td className="py-2 pr-3 font-bold text-foreground-soft truncate max-w-[160px]">{m.name}</td>
                                  <td className="py-2 pr-3 text-right tabular-nums text-muted">{m.games}</td>
                                  <td className="py-2 pr-3 text-right tabular-nums text-muted">{m.wins}</td>
                                  <td className={`py-2 text-right tabular-nums font-black ${
                                    m.winRate >= 60 ? 'text-success-600'
                                      : m.winRate >= 50 ? 'text-muted'
                                      : 'text-danger-500'
                                  }`}>
                                    {Math.round(m.winRate)}%
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* 好敵手・対面対決 */}
                  <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-4 sm:p-6 shadow-xl space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/10 pb-3">
                      <div className="flex items-center gap-2">
                        <Swords className="w-5 h-5 text-danger-500 shrink-0" />
                        <h3 className="text-base sm:text-lg font-black text-foreground">
                          {rivalMode === 'lane' ? '⚔️ レーン直接対面（同じロール対決）' : '🛡️ 敵チーム全体での対戦相手'}
                        </h3>
                      </div>

                      {/* モード切替タブ */}
                      <div className="flex items-center gap-1 bg-black/5 p-1 rounded-xl self-start sm:self-auto text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setRivalMode('lane')}
                          className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                            rivalMode === 'lane'
                              ? 'bg-danger-600 text-white shadow-sm'
                              : 'text-muted-strong hover:text-foreground'
                          }`}
                        >
                          ⚔️ レーン直接対面
                        </button>
                        <button
                          type="button"
                          onClick={() => setRivalMode('team')}
                          className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                            rivalMode === 'team'
                              ? 'bg-danger-600 text-white shadow-sm'
                              : 'text-muted-strong hover:text-foreground'
                          }`}
                        >
                          🛡️ 敵チーム全体
                        </button>
                      </div>
                    </div>

                    {/* コントロール（ソート＆フィルター） */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-strong font-bold">並び替え:</span>
                        <button
                          type="button"
                          onClick={() => setRivalSort('winRate_desc')}
                          className={`px-2.5 py-1 rounded-lg border font-bold transition cursor-pointer ${
                            rivalSort === 'winRate_desc'
                              ? 'bg-success-600 text-white border-success-600'
                              : 'bg-surface border-border text-muted-strong hover:text-foreground'
                          }`}
                        >
                          勝率が高い順 🟢
                        </button>
                        <button
                          type="button"
                          onClick={() => setRivalSort('winRate_asc')}
                          className={`px-2.5 py-1 rounded-lg border font-bold transition cursor-pointer ${
                            rivalSort === 'winRate_asc'
                              ? 'bg-danger-600 text-white border-danger-600'
                              : 'bg-surface border-border text-muted-strong hover:text-foreground'
                          }`}
                        >
                          勝率が低い順 🔴
                        </button>
                        <button
                          type="button"
                          onClick={() => setRivalSort('games')}
                          className={`px-2.5 py-1 rounded-lg border font-bold transition cursor-pointer ${
                            rivalSort === 'games'
                              ? 'bg-primary-600 text-white border-primary-600'
                              : 'bg-surface border-border text-muted-strong hover:text-foreground'
                          }`}
                        >
                          対戦数順 ⚔️
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-strong font-bold">絞り込み:</span>
                        {[1, 2, 3].map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setRivalMinGames(g)}
                            className={`px-2 py-0.5 rounded text-[11px] font-bold border transition cursor-pointer ${
                              rivalMinGames === g
                                ? 'bg-foreground text-background border-foreground'
                                : 'bg-surface border-border text-muted-strong hover:text-foreground'
                            }`}
                          >
                            {g}戦以上
                          </button>
                        ))}
                      </div>
                    </div>

                    {(() => {
                      const sourceList = rivalMode === 'lane' ? (laneRivals || []) : (rivals || []);
                      const filtered = sourceList.filter((r: any) => r.games >= rivalMinGames);
                      const sorted = [...filtered].sort((a: any, b: any) => {
                        if (rivalSort === 'winRate_desc') {
                          return b.winRate - a.winRate || b.games - a.games;
                        } else if (rivalSort === 'winRate_asc') {
                          return a.winRate - b.winRate || b.games - a.games;
                        } else {
                          return b.games - a.games || b.winRate - a.winRate;
                        }
                      });

                      if (sorted.length === 0) {
                        return (
                          <p className="text-sm text-muted-strong py-8 text-center bg-black/5 rounded-2xl">
                            条件に一致する対面データがありません（{rivalMinGames}戦以上の対戦後に表示されます）。
                          </p>
                        );
                      }

                      return (
                        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
                          <table className="w-full sm:min-w-[420px] text-sm">
                            <thead>
                              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-strong border-b border-black/10">
                                <th className="py-2.5 pr-3 font-black">対面相手</th>
                                {rivalMode === 'lane' && <th className="py-2.5 pr-3 font-black">対面レーン</th>}
                                <th className="py-2.5 pr-3 font-black text-right">対戦数</th>
                                <th className="py-2.5 pr-3 font-black text-right">勝利</th>
                                <th className="py-2.5 font-black text-right">対面勝率</th>
                              </tr>
                            </thead>
                            <tbody>
                              {sorted.map((r: any) => (
                                <tr key={r.name} className="border-t border-black/5 hover:bg-black/5 transition">
                                  <td className="py-2.5 pr-3 font-bold text-foreground-soft truncate max-w-[160px]">
                                    <Link href={`/player/${encodeURIComponent(r.name)}`} className="hover:underline hover:text-primary-600">
                                      {r.name}
                                    </Link>
                                  </td>
                                  {rivalMode === 'lane' && (
                                    <td className="py-2.5 pr-3 text-xs text-muted-strong">
                                      <span className="px-1.5 py-0.5 rounded bg-black/5 font-mono font-bold">
                                        {r.roles || '-'}
                                      </span>
                                    </td>
                                  )}
                                  <td className="py-2.5 pr-3 text-right tabular-nums text-muted">{r.games}戦</td>
                                  <td className="py-2.5 pr-3 text-right tabular-nums text-muted">{r.wins}勝</td>
                                  <td className={`py-2.5 text-right tabular-nums font-black ${
                                    r.winRate >= 60 ? 'text-success-600'
                                      : r.winRate >= 50 ? 'text-foreground'
                                      : 'text-danger-500'
                                  }`}>
                                    {Math.round(r.winRate)}%
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* 5. 試合履歴タブ */}
              {activeTab === 'history' && (
                <div className="bg-surface/60 backdrop-blur-xl border border-black/10 rounded-3xl p-6 shadow-xl">
                  <h3 className="text-lg font-black flex items-center gap-2 mb-6 border-b border-black/10 pb-3">
                    <Clock className="w-5 h-5 text-primary-700" />
                    <span>直近の戦績 (KTMカスタム)</span>
                  </h3>
                  <div className="space-y-3">
                    {history && history.length > 0 ? history.map((match, idx) => (
                      <div 
                        key={idx} 
                        className={`flex flex-col sm:flex-row items-center justify-between p-4 rounded-2xl border transition-all duration-300 hover:scale-[1.005] ${
                          match.isWin 
                            ? 'bg-success-500/[0.02] border-success-edge-strong/20 hover:border-success-edge-strong/40' 
                            : 'bg-danger-500/[0.02] border-danger-edge-strong/20 hover:border-danger-edge-strong/40'
                        }`}
                      >
                        <div className="flex items-center gap-5 w-full sm:w-auto">
                          <div className={`w-[3px] h-12 rounded-full ${match.isWin ? 'bg-success-500' : 'bg-danger-500'}`}></div>
                          <div className="flex items-center gap-4">
                            <div className="relative">
                              <Image
                                src={getChampIcon(match.champion)}
                                alt={match.champion}
                                width={48}
                                height={48}
                                className="w-12 h-12 rounded-full shadow-md border border-black/10"
                                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                              />
                              <div className="absolute -bottom-1 -right-1 bg-black p-0.5 rounded-full border border-black/15">
                                {roleIcons[match.role] || <div className="w-3 h-3 bg-gray-500 rounded-full"></div>}
                              </div>
                            </div>
                            <div className="space-y-1">
                              <div className={`font-black text-base ${match.isWin ? 'text-success-600' : 'text-danger-600'}`}>
                                {match.isWin ? 'WIN' : 'LOSS'}
                              </div>
                              <div className="text-[10px] text-muted-strong font-bold">
                                {new Date(match.date).toLocaleDateString('ja-JP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-8 mt-4 sm:mt-0 w-full sm:w-auto justify-between sm:justify-end">
                          <div className="text-center sm:text-left">
                            <div className="text-[9px] text-muted-strong font-black uppercase tracking-wider mb-1">K / D / A</div>
                            <div className="font-bold text-sm text-foreground-soft">
                              <span>{match.kills}</span>
                              <span className="text-muted mx-1">/</span>
                              <span className="text-danger-600">{match.deaths}</span>
                              <span className="text-muted mx-1">/</span>
                              <span>{match.assists}</span>
                            </div>
                          </div>
                          
                          <div className="text-right min-w-[80px]">
                            <div className="text-[9px] text-muted-strong font-black uppercase tracking-wider mb-1">MMRの変動</div>
                            <div className={`font-black text-sm ${match.mmrDelta > 0 ? 'text-success-600' : match.mmrDelta < 0 ? 'text-danger-600' : 'text-faint'}`}>
                              {match.mmrDelta > 0 ? '+' : ''}{match.mmrDelta}
                            </div>
                          </div>
                        </div>
                      </div>
                    )) : (
                      <div className="text-center text-muted-strong py-12 border border-dashed border-black/10 rounded-2xl">
                        直近の試合データがありません
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 6. 希望設定タブ (自分自身のみ表示)。教えて先輩の設定項目はここには無い（項目3） */}
              {/* 未ログイン・非本人で ?tab=settings を開いた場合の案内（空画面にしない。第8弾11） */}
              {activeTab === 'settings' && !isMe && (
                <div className="rounded-3xl border border-border bg-surface/80 px-5 py-10 text-center space-y-3">
                  <div className="text-4xl" aria-hidden="true">⚙️</div>
                  {currentUserLoading ? (
                    <>
                      <h2 className="text-base font-black text-foreground">ログイン状態を確認中...</h2>
                      <p className="text-xs sm:text-sm text-muted-strong leading-relaxed">
                        希望設定は本人のみ編集できます。確認が終わるまで少しお待ちください。
                      </p>
                    </>
                  ) : !currentUser ? (
                    <>
                      <h2 className="text-base font-black text-foreground">希望設定にはログインが必要です</h2>
                      <p className="text-xs sm:text-sm text-muted-strong leading-relaxed break-words">
                        希望レーンなどの設定は、ログインした本人のみ編集できます。Discordでログインすると、このページに戻ります。
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <a
                          href={`/api/auth/discord?returnTo=${encodeURIComponent(`${pathname ?? ''}?tab=settings`)}`}
                          className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-2xl text-xs font-black bg-[#5865F2] hover:bg-[#4752C4] text-white transition"
                        >
                          Discordでログインする
                        </a>
                        <button
                          type="button"
                          onClick={() => selectTab('summary')}
                          className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-2xl text-xs font-black border bg-surface hover:bg-surface-hover text-foreground-soft border-border transition cursor-pointer"
                        >
                          総合カルテを見る
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h2 className="text-base font-black text-foreground">希望設定は本人のみ編集できます</h2>
                      <p className="text-xs sm:text-sm text-muted-strong leading-relaxed break-words">
                        このカルテは{player?.name ? `「${player.name}」さん` : '他のメンバー'}のものです。自分の希望レーンなどは、自分のカルテの希望設定から変更できます。
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => selectTab('summary')}
                          className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-2xl text-xs font-black border bg-surface hover:bg-surface-hover text-foreground-soft border-border transition cursor-pointer"
                        >
                          総合カルテを見る
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {activeTab === 'settings' && isMe && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-3xl border border-border bg-surface/80 px-4 py-3.5 sm:px-5">
                    <p className="text-xs sm:text-sm text-muted-strong leading-relaxed break-words min-w-0">
                      🤝 <strong className="text-foreground">教えて先輩</strong>の募集・カード作成は、この希望設定ではなく専用ページで行います。
                    </p>
                    <Link
                      href="/mentorship"
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-black border bg-surface hover:bg-surface-hover text-foreground-soft border-border transition"
                    >
                      <HeartHandshake size={14} />
                      <span>教えて先輩ページへ →</span>
                    </Link>
                  </div>
                  <PlayerSettingsPanel
                    player={player} 
                    onSaved={(up) => {
                      setPlayer((prev: any) => ({ ...prev, ...up }));
                    }} 
                  />
                </div>
              )}

            </motion.div>
          </AnimatePresence>
        </div>

      </div>
    </div>
  );
}
