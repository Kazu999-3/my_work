"use client";

import { useEffect, useState, type ReactNode } from "react";
import { RefreshCw, Users, TrendingUp, AlertCircle, ChevronDown, MessageCircle, BarChart2, CheckCircle2 } from "lucide-react";
import { Skeleton } from "../../components/Feedback";

// 管理画面「運営」タブ（2026-10-20）。Bot の定期実行の記録・週ごとの数字・最高ランクとメインレーンの分布。
// 中身は /api/admin/ops-summary。スマホで見る前提で、表は列を絞り、分布は横棒で出す。

type Run = { id: number; job: string; source: string; status: string; detail: any; started_at: string; finished_at: string | null };
type Week = { label: string; matches: number; people: number; firstTime: number; secondTime: number; joined: number };
type Dist = {
  total: number;
  rank: { key: string; count: number }[];
  lane: { key: string; count: number }[];
  // レーン×ランクのクロス集計（2026-12-27追加。旧API応答では無い場合があるため任意）
  cross?: { lane: string; counts: Record<string, number> }[];
};
type RecruitLog = { id: string; recruitment_type: string | null; user_name: string | null; action: string; style: string | null; created_at: string };
type CombinedPromotionItem = { id: string; userId: string; userName: string; messageId: string | null; promotedAt: string; rejoinedWithin4Weeks: boolean; rejoinedAt: string | null };
type Summary = {
  botRuns: Run[];
  recruitLogs: RecruitLog[];
  botRunsError: string | null;
  weeks: Week[];
  monthly: { month: string; firstTime: number; cameBack: number }[];
  lapsed: { name: string; days: number; lastDay: string }[];
  oneTimeFollowups?: { name: string; firstDay: string; daysSince: number }[];
  distribution: { laneSource?: 'discord' | 'prefs'; all: Dist; active: Dist };
  combinedPromotions?: { total: number; rejoinedCount: number; retentionPct: number; items: CombinedPromotionItem[] };
  lowerBaseCandidates?: {
    shortageLanes: string[];
    lowParticipantCount: number;
    candidates: { name: string; discordId: string | null; mmr: number; lanes: string[]; upgradeLabel: string }[];
  };
};

const JOB_LABELS: Record<string, string> = {
  weekly_recruit: '水曜の募集カード',
  event_notify: '残り枠のお知らせ',
  check_2000: '20:00の開催判定',
  weekly_report: '月曜の週報',
};
const ACTION_LABELS: Record<string, { text: string; cls: string }> = {
  JOIN: { text: '参加', cls: 'bg-success-100 text-success-700 border-success-edge' },
  LEAVE: { text: '辞退', cls: 'bg-danger-100 text-danger-700 border-danger-edge-soft' },
  PROXY_ADD: { text: '代理で追加', cls: 'bg-primary-100 text-primary-700 border-primary-edge-soft' },
  STYLE_CHANGE: { text: '参加方法を変更', cls: 'bg-black/5 text-muted-strong border-border' },
  COMBINED_PROMOTE: { text: '合同卓繰上', cls: 'bg-primary-100 text-primary-700 border-primary-edge-soft' },
  COMBINED_EXCLUDED_NOTIFIED: { text: '上の帯NG案内', cls: 'bg-black/5 text-muted-strong border-border' },
  COMBINED_FEEDBACK: { text: '合同卓感想', cls: 'bg-success-100 text-success-700 border-success-edge' },
};
const SOURCE_LABELS: Record<string, string> = { cloudflare: '本命', pg_cron: '保険', manual: '手動' };
const RANK_LABELS: Record<string, string> = {
  IRON: 'アイアン', BRONZE: 'ブロンズ', SILVER: 'シルバー', GOLD: 'ゴールド', PLATINUM: 'プラチナ', EMERALD: 'エメラルド',
  DIAMOND: 'ダイヤ', MASTER: 'マスター', GRANDMASTER: 'GM', CHALLENGER: 'チャレンジャー', UNRANKED: 'ランクなし',
};

function fmtTime(iso: string) {
  return new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function statusBadge(r: Run) {
  const action = r.detail?.action;
  if (r.status === 'error') return { text: '失敗', cls: 'bg-danger-100 text-danger-700 border-danger-edge-soft' };
  if (r.status === 'running') return { text: '実行中', cls: 'bg-primary-100 text-primary-700 border-primary-edge-soft' };
  if (action === 'posted') return { text: '投稿', cls: 'bg-success-100 text-success-700 border-success-edge' };
  if (action === 'skipped') return { text: '飛ばした', cls: 'bg-black/5 text-muted-strong border-border' };
  return { text: '完了', cls: 'bg-success-100 text-success-700 border-success-edge' };
}

/** 集計期間の統一表記（UX改善第2弾）: 全カード・セクションで「期間：〜」バッジに揃える */
function PeriodBadge({ children }: { children: ReactNode }) {
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary-500/10 text-primary-700 font-bold whitespace-nowrap shrink-0">
      期間：{children}
    </span>
  );
}

function Bars({ items, labelOf }: { items: { key: string; count: number }[]; labelOf?: (k: string) => string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((s, i) => s + i.count, 0) || 1;
  return (
    <div className="space-y-1.5">
      {items.map((i) => (
        <div key={i.key} className="flex items-center gap-2 text-xs">
          <span className="w-20 shrink-0 text-foreground-subtle font-bold">{labelOf ? labelOf(i.key) : i.key}</span>
          <div className="flex-1 min-w-0 h-4 bg-black/5 rounded">
            <div className="h-4 rounded bg-primary-500/70" style={{ width: `${(i.count / max) * 100}%` }} />
          </div>
          <span className="w-16 shrink-0 text-right font-mono text-muted-strong">{i.count}人 <span className="text-faint">{Math.round((i.count / total) * 100)}%</span></span>
        </div>
      ))}
    </div>
  );
}

// 列はランクなしを一番左に置き、アイアン〜ダイヤモンドまで（ダイヤより上は現状いないため省略。2026-12-27 本人指示）
const CROSS_RANKS = ['UNRANKED', 'IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
const CROSS_LANES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

/**
 * レーン×ランク分布表（2026-12-27）。
 * 「プラチナJGが少ない」のような特定ランク×レーンの薄さを見るためのクロス集計。
 * 0人は赤系・1人は黄系で強調。表は枠内横スクロール（レーン列固定）で、ページ全体は横スクロールさせない。
 */
function LaneRankCrossTable({ dist, laneSource }: { dist: Dist; laneSource?: 'discord' | 'prefs' }) {
  if (!dist.cross) return null;
  const rowOf = (lane: string) => dist.cross!.find((r) => r.lane === lane)?.counts || {};
  const rowTotal = (lane: string) => CROSS_RANKS.reduce((s, r) => s + (rowOf(lane)[r] || 0), 0);
  const extraLanes = ['ALL', '未設定'].filter((lane) => rowTotal(lane) > 0);
  const lanes = [...CROSS_LANES, ...extraLanes];
  const colTotal = (rank: string) => lanes.reduce((s, lane) => s + (rowOf(lane)[rank] || 0), 0);
  const cellCls = (n: number) =>
    n === 0
      ? 'bg-danger-100 text-danger-700 font-black'
      : n === 1
        ? 'bg-amber-500/15 text-amber-700 font-black'
        : 'text-foreground';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="text-xs font-bold text-muted-strong">レーン×ランク分布（メインレーン×最高ランク・人数）</div>
        <span className="text-[10px] text-muted-strong">
          <span className="inline-block px-1 rounded bg-danger-100 text-danger-700 font-black">0</span> 0人
          <span className="inline-block px-1 rounded bg-amber-500/15 text-amber-700 font-black ml-1.5">1</span> 1人
          <span className="ml-1.5">＝薄い組み合わせ</span>
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-black/5 text-muted-strong">
            <tr>
              <th className="p-1.5 text-left font-bold sticky left-0 bg-surface z-10 whitespace-nowrap">レーン＼ランク</th>
              {CROSS_RANKS.map((r) => (
                <th key={r} className="p-1.5 text-center font-bold whitespace-nowrap">{RANK_LABELS[r] || r}</th>
              ))}
              <th className="p-1.5 text-center font-bold whitespace-nowrap">合計</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {lanes.map((lane) => (
              <tr key={lane} className={extraLanes.includes(lane) ? 'text-muted-strong' : ''}>
                <th className="p-1.5 text-left font-black sticky left-0 bg-surface z-10 whitespace-nowrap">
                  {lane === 'ALL' ? 'どこでも' : lane}
                </th>
                {CROSS_RANKS.map((r) => {
                  const n = rowOf(lane)[r] || 0;
                  // 主レーン5行だけ薄さを強調（どこでも/未設定は参考行）
                  const highlight = CROSS_LANES.includes(lane);
                  return (
                    <td key={r} className={`p-1.5 text-center font-mono ${highlight ? cellCls(n) : 'text-muted-strong'}`}>{n}</td>
                  );
                })}
                <td className="p-1.5 text-center font-mono font-black text-foreground bg-black/3">{rowTotal(lane)}</td>
              </tr>
            ))}
            <tr className="bg-black/3 font-bold">
              <th className="p-1.5 text-left sticky left-0 bg-surface z-10 whitespace-nowrap">合計</th>
              {CROSS_RANKS.map((r) => (
                <td key={r} className="p-1.5 text-center font-mono">{colTotal(r)}</td>
              ))}
              {/* 総計は表示列（ランクなし〜ダイヤモンド）の範囲で数える */}
              <td className="p-1.5 text-center font-mono font-black">{CROSS_RANKS.reduce((s, r) => s + colTotal(r), 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-strong">
        例: プラチナ列のJG行が0〜1人なら、その帯でJGを任せられる人が薄いという見方です。対象の切り替え（直近60日／名簿全員）は上の分布と共通です。メインレーンは{laneSource === 'prefs' ? 'Discordから取得できなかったため希望設定の第1希望で代用しています' : 'Discordのレーンロールから取得しています'}。
      </p>
    </div>
  );
}

export default function OpsSummaryPanel() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [showDetailSection, setShowDetailSection] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/ops-summary', { credentials: 'include', cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '読み込みに失敗しました');
      setData(json);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const dist = data?.distribution[scope];
  const latestWeek = data?.weeks?.[data.weeks.length - 1];
  const [currentMonth] = useState(() => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 7));
  const currentMonthly = data?.monthly?.find((m) => m.month === currentMonth);
  const retentionPct = currentMonthly && currentMonthly.firstTime
    ? Math.round((currentMonthly.cameBack / currentMonthly.firstTime) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* ヘッダー */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-foreground flex items-center gap-2">
            <span>📊</span> 運営の状況（健康診断ダッシュボード）
          </h2>
          <p className="text-xs text-muted-strong mt-0.5">
            今週のコミュニティ活気、新人の定着率、フォローが必要な常連メンバーの状況を確認できます。
          </p>
        </div>
        <button onClick={load} disabled={loading} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-black/5 hover:bg-black/10 text-xs font-bold disabled:opacity-50 transition cursor-pointer">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 更新
        </button>
      </div>

      {error && <div className="p-3 rounded-xl border bg-danger-100 text-danger-700 border-danger-edge-soft text-sm">{error}</div>}
      {/* UX改善第3弾: 読み込み中はカード形スケルトン＋読み込み対象の説明文を表示し、止まって見えないようにする */}
      {loading && !data && (
        <div className="space-y-4" role="status" aria-busy="true" aria-label="運営データを読み込み中">
          <p className="text-xs text-muted-strong flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary-600" />
            運営データを集計中… 今週のアクティブ・新規定着率・要フォロー常連、参加者の動きなどを読み込んでいます。
          </p>
          {/* 健康状態サマリー3カードのプレースホルダー */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {['今週のアクティブ', '新規定着率（2回目参加）', '要フォロー常連'].map((label) => (
              <div key={label} className="p-4 rounded-2xl bg-surface border border-border shadow-xs space-y-2.5">
                <div className="text-xs text-muted-strong font-bold">{label}</div>
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
          {/* 声かけ・参加者の動き2セクションのプレースホルダー */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {['最近顔を出していない常連さん', 'カスタム参加・辞退の動き'].map((label) => (
              <section key={label} className="bg-surface border border-border rounded-2xl shadow-xs p-4 space-y-3">
                <div className="text-sm font-black text-foreground">{label}</div>
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-5/6" />
                <Skeleton className="h-3.5 w-4/6" />
              </section>
            ))}
          </div>
        </div>
      )}

      {data && (
        <>
          {/* ① 【健康状態サマリー（今週の勢い）】 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* カード1: 今週の活気（0件なら1行に畳む） */}
            {(latestWeek?.people ?? 0) === 0 && (latestWeek?.matches ?? 0) === 0 ? (
              <div className="px-4 py-2.5 rounded-2xl bg-surface border border-border shadow-xs flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-black text-foreground flex items-center gap-1.5"><Users className="w-4 h-4 text-primary-600" /> 今週のアクティブ 0名</span>
                <PeriodBadge>最新週{latestWeek ? `（${latestWeek.label}〜・月曜はじまり）` : ''}</PeriodBadge>
                <span className="text-muted-strong">試合もまだありません（期間：直近60日に出た人は{data.distribution.active.total}名）</span>
              </div>
            ) : (
            <div className="p-4 rounded-2xl bg-surface border border-border shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-strong font-bold">
                <span className="flex items-center gap-1.5"><Users className="w-4 h-4 text-primary-600" /> 今週のアクティブ</span>
                <PeriodBadge>最新週{latestWeek ? `（${latestWeek.label}〜・月曜はじまり）` : ''}</PeriodBadge>
              </div>
              <div className="text-3xl font-black text-foreground pt-1">
                {latestWeek?.people ?? 0} <span className="text-sm font-normal text-muted-strong">名参加</span>
              </div>
              <div className="text-xs text-muted-strong flex flex-wrap items-center gap-2 pt-1 border-t border-border/40">
                <span>試合数: <b className="text-foreground">{latestWeek?.matches ?? 0}</b> 試合</span>
                <span className="text-faint">|</span>
                <span>期間：直近60日に出た人 <b className="text-foreground">{data.distribution.active.total}</b> 名</span>
              </div>
            </div>
            )}

            {/* カード2: 新規リピート定着率（初参加0名なら1行に畳む） */}
            {(currentMonthly?.firstTime ?? 0) === 0 ? (
              <div className="px-4 py-2.5 rounded-2xl bg-surface border border-border shadow-xs flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-black text-foreground flex items-center gap-1.5"><TrendingUp className="w-4 h-4 text-emerald-600" /> 新規定着率（2回目参加）</span>
                <PeriodBadge>{currentMonth.replace('-', '年')}月に初参加した人</PeriodBadge>
                <span className="text-muted-strong">初参加はまだ0名です</span>
              </div>
            ) : (
            <div className="p-4 rounded-2xl bg-surface border border-border shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-strong font-bold">
                <span className="flex items-center gap-1.5"><TrendingUp className="w-4 h-4 text-emerald-600" /> 新規定着率（2回目参加）</span>
                <PeriodBadge>{currentMonth.replace('-', '年')}月に初参加した人</PeriodBadge>
              </div>
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-3xl font-black text-emerald-600">{retentionPct}%</span>
                <span className="text-xs text-muted-strong font-mono">
                  初参加 {currentMonthly?.firstTime ?? 0}名 ➔ 2回目 {currentMonthly?.cameBack ?? 0}名
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-black/8 overflow-hidden mt-1.5">
                <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${Math.min(retentionPct, 100)}%` }} />
              </div>
            </div>
            )}

            {/* カード3: 声かけ対象（来なくなった常連。0名なら1行に畳む） */}
            {data.lapsed.length === 0 ? (
              <div className="px-4 py-2.5 rounded-2xl bg-surface border border-border shadow-xs flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-black text-foreground flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-amber-600" /> 要フォロー常連 0名</span>
                <PeriodBadge>30日以上未参加</PeriodBadge>
                <span className="text-muted-strong">全員定期的に参加しています</span>
              </div>
            ) : (
            <div className="p-4 rounded-2xl bg-surface border border-border shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-strong font-bold">
                <span className="flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-amber-600" /> 要フォロー常連</span>
                <PeriodBadge>30日以上未参加</PeriodBadge>
              </div>
              <div className="text-3xl font-black text-amber-600 pt-1">
                {data.lapsed.length} <span className="text-sm font-normal text-muted-strong">名</span>
              </div>
              <p className="text-[11px] text-muted-strong pt-1 border-t border-border/40 truncate">
                個別案内で「ひさしぶりにどう？」を送信可能
              </p>
            </div>
            )}
          </div>

          {/* ② 【声かけ ＆ 参加者の動き（アクション）】 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 来なくなった常連さんリスト */}
            <section className={`bg-surface border border-border rounded-2xl shadow-xs ${data.lapsed.length === 0 ? 'px-4 py-2.5' : 'p-4 space-y-3'}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-sm font-black text-foreground flex items-center gap-1.5">
                  <span className="text-amber-500">⏳</span>
                  <span>最近顔を出していない常連さん（{data.lapsed.length}名）</span>
                </h3>
                <PeriodBadge>30日以上未参加</PeriodBadge>
                {data.lapsed.length === 0 && <span className="text-xs text-muted-strong">現在、参加が途絶えている常連はいません</span>}
              </div>
              {data.lapsed.length > 0 && (
                <p className="text-xs text-muted-strong">
                  以前よく出ていたが30日以上空いているメンバーです。「個別案内」タブで定型文「ひさしぶりにどう？」を送って気軽に誘えます。
                </p>
              )}
              {data.lapsed.length === 0 ? null : (
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-1">
                  {data.lapsed.map((p) => (
                    <span key={p.name} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-xl border border-border bg-black/3 shadow-2xs">
                      <span className="font-bold text-foreground">{p.name}</span>
                      <span className="text-[10px] text-amber-700 bg-amber-500/10 px-1.5 py-0.2 rounded font-bold">{p.days}日ぶり</span>
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* カスタム募集の直近の動き */}
            <section className={`bg-surface border border-border rounded-2xl shadow-xs ${data.recruitLogs.length === 0 ? 'px-4 py-2.5' : 'p-4 space-y-3'}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="text-sm font-black text-foreground flex items-center gap-1.5">
                  <span>⚡</span>
                  <span>カスタム参加・辞退の動き</span>
                </h3>
                <PeriodBadge>最新10件</PeriodBadge>
                {data.recruitLogs.length === 0 && <span className="text-xs text-muted-strong">記録がありません</span>}
              </div>
              {data.recruitLogs.length === 0 ? null : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {data.recruitLogs.slice(0, 10).map((l) => {
                    const a = ACTION_LABELS[l.action] || { text: l.action, cls: 'bg-black/5 text-muted-strong border-border' };
                    return (
                      <div key={l.id} className="flex items-center justify-between text-xs p-1.5 rounded-lg border border-border/60 bg-black/2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-foreground truncate">{l.user_name || '名前なし'}</span>
                          {l.style && <span className="text-[10px] text-faint">({l.style})</span>}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${a.cls}`} title={l.action === 'COMBINED_PROMOTE' ? '合同卓繰上＝中初級ベースの卓に上位帯メンバーが繰り上がって参加した記録' : undefined}>{a.text}</span>
                          <span className="font-mono text-[10px] text-muted-strong">{fmtTime(l.created_at).slice(5)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* ②-1.5 【初参加1回きり・早期フォロー（14〜28日未参加）】 */}
          <section className={`bg-surface border border-border rounded-2xl shadow-xs ${!data.oneTimeFollowups || data.oneTimeFollowups.length === 0 ? 'px-4 py-2.5' : 'p-4 space-y-2.5'}`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-black text-foreground flex items-center gap-1.5">
                <span>🌱</span>
                <span>初参加1回きり・早期フォロー（{(data.oneTimeFollowups || []).length}名）</span>
              </h3>
              <PeriodBadge>14〜28日未参加</PeriodBadge>
              {(!data.oneTimeFollowups || data.oneTimeFollowups.length === 0) && <span className="text-xs text-muted-strong">現在、該当メンバーはいません</span>}
            </div>
            {!data.oneTimeFollowups || data.oneTimeFollowups.length === 0 ? null : (
              <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1">
                {data.oneTimeFollowups.map((p) => (
                  <span key={p.name} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-xl border border-border bg-black/3 shadow-2xs">
                    <span className="font-bold text-foreground">{p.name}</span>
                    <span className="text-[10px] text-emerald-700 bg-emerald-500/10 px-1.5 py-0.2 rounded font-bold">{p.daysSince}日前</span>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* ②-2 【合同卓繰り上げ参加者・4週間以内再参加フォロー】 */}
          <section className={`bg-surface border border-border rounded-2xl shadow-xs ${!data.combinedPromotions || data.combinedPromotions.items.length === 0 ? 'px-4 py-2.5' : 'p-4 space-y-3'}`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-black text-foreground flex items-center gap-1.5">
                <span>🛡️</span>
                <span>合同卓繰り上げ参加者</span>
              </h3>
              <PeriodBadge>繰上後4週間以内の再参加</PeriodBadge>
              {(!data.combinedPromotions || data.combinedPromotions.items.length === 0) && <span className="text-xs text-muted-strong">まだ繰り上げ参加記録がありません</span>}
              {data.combinedPromotions && data.combinedPromotions.total > 0 && (
                <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  data.combinedPromotions.retentionPct >= 50
                    ? 'bg-emerald-500/10 text-emerald-700'
                    : 'bg-amber-500/10 text-amber-700'
                }`}>
                  再参加 {data.combinedPromotions.rejoinedCount}/{data.combinedPromotions.total}名（{data.combinedPromotions.retentionPct}%）
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-strong">合同卓繰上＝中初級ベースの卓に上位帯メンバーが繰り上がって参加した記録です。その後4週間以内にまた参加したかを見ています。</p>
            {!data.combinedPromotions || data.combinedPromotions.items.length === 0 ? null : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {data.combinedPromotions.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs p-2 rounded-lg border border-border/60 bg-black/2 gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-foreground truncate">{item.userName}</span>
                      <span className="font-mono text-[10px] text-muted-strong shrink-0">
                        繰上: {fmtTime(item.promotedAt).slice(5)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.rejoinedWithin4Weeks ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-success-100 text-success-700 border-success-edge">
                          ✅ 4週以内再参加あり{item.rejoinedAt ? ` (${fmtTime(item.rejoinedAt).slice(5)})` : ''}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded border bg-black/5 text-muted-strong border-border">
                          ⏳ 4週以内再参加なし
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ③ 【詳細データ・分析（アコーディオン折りたたみ）】 */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowDetailSection(!showDetailSection)}
              className={`w-full p-3 rounded-2xl border text-xs font-bold transition flex items-center justify-between cursor-pointer shadow-2xs ${
                showDetailSection
                  ? 'bg-primary-500/10 border-primary-500 text-primary-800'
                  : 'bg-surface border-border hover:bg-black/5 text-muted-strong hover:text-foreground'
              }`}
            >
              <div className="flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-primary-600" />
                <span>過去の週次推移・ランク分布・Bot実行ログを詳細表示</span>
              </div>
              <ChevronDown className={`w-4 h-4 transform transition-transform duration-300 ${showDetailSection ? 'rotate-180' : ''}`} />
            </button>

            {showDetailSection && (
              <div className="space-y-6 pt-4 animate-fade-in">
                {/* 最高ランクとメインレーンの分布 */}
                <section className={`bg-surface border border-border rounded-2xl shadow-xs ${dist && dist.total === 0 ? 'px-4 py-2.5' : 'p-4 space-y-4'}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-sm font-black text-foreground">最高ランクとメインレーンの分布</h3>
                      <PeriodBadge>{scope === 'active' ? '直近60日に出た人' : '名簿全員（全期間）'}</PeriodBadge>
                      {dist && dist.total === 0 && <span className="text-xs text-muted-strong">対象は0名です</span>}
                    </div>
                    <div className="flex gap-1 text-xs">
                      <button onClick={() => setScope('active')} className={`px-2.5 py-1 rounded-full border cursor-pointer ${scope === 'active' ? 'bg-primary-500 text-white border-primary-edge-strong font-bold' : 'border-border hover:bg-black/5'}`}>
                        直近60日に出た人（{data.distribution.active.total}名）
                      </button>
                      <button onClick={() => setScope('all')} className={`px-2.5 py-1 rounded-full border cursor-pointer ${scope === 'all' ? 'bg-primary-500 text-white border-primary-edge-strong font-bold' : 'border-border hover:bg-black/5'}`}>
                        名簿全員（{data.distribution.all.total}名）
                      </button>
                    </div>
                  </div>
                  {dist && dist.total > 0 && (
                    <div className="grid gap-5 md:grid-cols-2">
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-muted-strong">最高ランク</div>
                        <Bars items={dist.rank} labelOf={(k) => RANK_LABELS[k] || k} />
                      </div>
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-muted-strong">メインレーン（{data?.distribution.laneSource === 'prefs' ? '希望設定の第1希望で代用中' : 'Discordのレーンロール'}）</div>
                        <Bars items={dist.lane} labelOf={(k) => (k === 'ALL' ? 'どこでも' : k)} />
                      </div>
                    </div>
                  )}
                  {dist && dist.total > 0 && <LaneRankCrossTable dist={dist} laneSource={data?.distribution.laneSource} />}
                </section>

                {/* 週ごとの詳細数字テーブル（APIは直近8週分） */}
                <section className="bg-surface border border-border rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="text-sm font-black text-foreground">週ごとの詳細数字</h3>
                    <PeriodBadge>直近{data.weeks.length}週（月曜はじまり）</PeriodBadge>
                  </div>
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-xs">
                      <thead className="text-muted-strong bg-black/5 rounded sticky top-0">
                        <tr className="border-b border-border">
                          <th className="p-2 text-left font-bold">週</th>
                          <th className="p-2 text-right font-bold">試合</th>
                          <th className="p-2 text-right font-bold">参加</th>
                          <th className="p-2 text-right font-bold">初参加</th>
                          <th className="p-2 text-right font-bold">2回目</th>
                          <th className="p-2 text-right font-bold">名簿入り</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {[...data.weeks].reverse().map((w, idx) => (
                          <tr key={w.label} className={`hover:bg-black/5 transition ${idx === 0 ? 'bg-primary-500/5 font-bold' : idx % 2 === 1 ? 'bg-black/2' : ''}`}>
                            <td className="p-2 font-mono whitespace-nowrap">
                              {w.label}〜
                              {idx === 0 && <span className="ml-1.5 px-1.5 py-0.2 rounded text-[10px] bg-primary-600 text-white font-bold">最新</span>}
                            </td>
                            <td className="p-2 text-right font-mono text-primary-700">{w.matches}</td>
                            <td className="p-2 text-right font-mono">{w.people}</td>
                            <td className="p-2 text-right font-mono text-emerald-600">{w.firstTime}</td>
                            <td className="p-2 text-right font-mono text-primary-600">{w.secondTime}</td>
                            <td className="p-2 text-right font-mono">{w.joined}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* 中初級ベース合同卓の上位帯候補提示 */}
                {data.lowerBaseCandidates && (
                  <section className={`bg-surface border border-border rounded-2xl shadow-xs ${data.lowerBaseCandidates.candidates.length === 0 ? 'px-4 py-2.5' : 'p-4 space-y-2'}`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-sm font-black text-foreground">中初級ベース合同卓・上位帯候補（MMR低い順・最大5名）</h3>
                      <PeriodBadge>今週土曜の参加表明時点</PeriodBadge>
                      <span className="text-[11px] text-muted-strong">
                        中初級参加 {data.lowerBaseCandidates.lowParticipantCount}名
                        {data.lowerBaseCandidates.shortageLanes.length > 0
                          ? ` ／ 不足レーン: ${data.lowerBaseCandidates.shortageLanes.join('・')}`
                          : ' ／ 不足レーンなし'}
                      </span>
                    </div>
                    {data.lowerBaseCandidates.shortageLanes.length === 0 ? (
                      <span className="text-xs text-muted-strong">中初級帯の希望レーンは全レーン2枠以上揃っています</span>
                    ) : data.lowerBaseCandidates.candidates.length === 0 ? (
                      <span className="text-xs text-muted-strong">条件に合う上位帯の未参加候補は0名でした</span>
                    ) : (
                      <div className="divide-y divide-border/60">
                        {data.lowerBaseCandidates.candidates.map((c) => (
                          <div key={c.discordId || c.name} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <span className="font-bold text-foreground">{c.name}</span>
                              <span className="ml-2 font-mono text-primary-700">MMR {c.mmr}</span>
                              <span className="ml-2 text-muted-strong">[{c.lanes.join('/')}]</span>
                            </div>
                            <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded border bg-primary-100 text-primary-700 border-primary-edge-soft">
                              {c.upgradeLabel}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Bot の定期実行ログ */}
                <section className={`bg-surface border border-border rounded-2xl shadow-xs ${data.botRuns.length === 0 && !data.botRunsError ? 'px-4 py-2.5' : 'p-4 space-y-2'}`}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="text-sm font-black text-foreground">Bot の定期実行</h3>
                    <PeriodBadge>最新30件（新しい順）</PeriodBadge>
                    {data.botRuns.length === 0 && !data.botRunsError && <span className="text-xs text-muted-strong">まだ記録がありません</span>}
                  </div>
                  <p className="text-[11px] text-muted-strong">実行経路の表示：本命＝通常の実行（Cloudflare）／保険＝本命が動かなかったときの予備実行（pg_cron）／手動＝人が実行した記録です。</p>
                  {data.botRunsError && <div className="text-xs text-danger-700">記録の読み込みに失敗: {data.botRunsError}</div>}
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {data.botRuns.map((r) => {
                      const b = statusBadge(r);
                      return (
                        <div key={r.id} className="flex items-start gap-2 text-xs border-b border-border/60 pb-1.5">
                          <span className="font-mono text-muted-strong whitespace-nowrap w-24 shrink-0">{fmtTime(r.started_at)}</span>
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-foreground">
                              {JOB_LABELS[r.job] || r.job}
                              <span className="ml-1.5 text-[10px] text-faint font-normal">{SOURCE_LABELS[r.source] || r.source}</span>
                            </div>
                            {(r.detail?.reason || r.detail?.message) && <div className="text-muted-strong break-words text-[11px]">{r.detail.reason || r.detail.message}</div>}
                          </div>
                          <span className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded border ${b.cls}`}>{b.text}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
