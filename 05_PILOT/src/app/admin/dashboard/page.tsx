'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useVisiblePolling } from '../../../lib/useVisiblePolling';
import Link from 'next/link';
import { Shield, RefreshCw, ShieldAlert, Cloud, Trophy, Coins, Database, ExternalLink, Users, UserX, UserCheck } from 'lucide-react';
import WorkerStatusPanel from '../youtube/WorkerStatusPanel';
import AdminNavHeader from '@/components/AdminNavHeader';

// 運用ダッシュボード（旧ポータル /admin/dashboard の移植）。2026-10-04
// 旧版の「常に稼働中」と出すカードや固定値のヘルス表示は移さず、DBの実測値だけを出す。

const LEGACY_PORTAL_URL = 'https://my-work-8jbd.vercel.app';

interface FailedTask { id: string; task_type: string; payload: any; error_message: string | null; updated_at: string }
interface CloudWorker { status?: string; summary?: string; details?: string[]; updated_at?: string }
export interface RecruitmentActivity {
  id: string;
  message_id: string;
  recruitment_type: string;
  channel_id: string | null;
  user_id: string;
  user_name: string;
  action: 'JOIN' | 'LEAVE' | 'SWITCH_STYLE' | 'PROXY_ADD';
  style: string | null;
  metadata?: any;
  created_at: string;
}

interface Stats {
  totalCanonicalChampions?: number;
  needsAttention: { failedTasks: FailedTask[]; youtubeErrorCount: number };
  tasks24h: { completed: number; failed: number; pending: number; running: number };
  cloudWorkers: Record<string, CloudWorker>;
  bot: { lastRecruitmentAt: string | null };
  ktm: { activePlayers: number; totalMatches: number; recentMatches: number; latestMatchAt: string | null };
  casino: {
    totalCirculatingCoins: number;
    topPlayers: { id: number; name: string; coins: number }[];
    pendingBet: { blueAmount: number; redAmount: number; blueCount: number; redCount: number };
  };
  knowledge: { facts: number; library: number; laneGuides: number; matchupMemos: number; matchupLog: number };
  dictHealth: { verified: number; aiGenerated: number; stale: number };
  roleCoverage?: Record<string, { total: number; covered: number; pct: number }>;
  pendingReviews?: number;
  recruitmentActivities?: RecruitmentActivity[];
  generatedAt: string;
}

function calculateOverallHealth(stats: Stats): {
  score: number;
  status: 'optimal' | 'healthy' | 'attention' | 'critical';
  label: string;
  colorCls: string;
  badgeCls: string;
  breakdown: { label: string; score: number; max: number; desc: string }[];
} {
  const failed24h = stats.tasks24h.failed;
  const taskScore = failed24h === 0 ? 25 : failed24h <= 2 ? 18 : failed24h <= 5 ? 10 : 0;
  const totalDict = stats.dictHealth.verified + stats.dictHealth.aiGenerated + stats.dictHealth.stale;
  const stalePct = totalDict > 0 ? (stats.dictHealth.stale / totalDict) * 100 : 0;
  // SPEC 56 (×2): 未承認記事・辞典メンテナンス（要更新50%以上）も要対応アラートに含め、
  // 総合スコア＝内訳4項目の厳密合計とする（キャップによる不一致を根絶）
  const pendingCount = stats.pendingReviews ?? 0;
  const hasDictMaintenanceAlert = stalePct >= 50;
  const naCount =
    stats.needsAttention.failedTasks.length +
    (stats.needsAttention.youtubeErrorCount > 0 ? 1 : 0) +
    (pendingCount > 0 ? 1 : 0) +
    (hasDictMaintenanceAlert ? 1 : 0);
  const errorScore = naCount === 0 ? 25 : naCount === 1 ? 15 : naCount === 2 ? 10 : naCount <= 4 ? 5 : 0;
  const dictScore = stalePct <= 5 ? 25 : stalePct <= 20 ? 20 : stalePct <= 40 ? 12 : stalePct < 80 ? 5 : 0;
  const libCount = stats.knowledge.library;
  const kbScore = libCount >= 50 ? 25 : libCount >= 20 ? 20 : libCount >= 5 ? 15 : 10;
  const total = taskScore + errorScore + dictScore + kbScore;

  const breakdown = [
    { label: 'タスク実績', score: taskScore, max: 25, desc: failed24h === 0 ? '直近24h失敗なし' : `${failed24h}件失敗` },
    { label: '要対応アラート', score: errorScore, max: 25, desc: naCount === 0 ? 'アラートゼロ' : `${naCount}件の要対応（失敗/未承認/辞典）` },
    { label: '辞典の鮮度', score: dictScore, max: 25, desc: `要更新率 ${Math.round(stalePct)}%` },
    { label: '戦術ライブラリ', score: kbScore, max: 25, desc: `${libCount}記事蓄積中` },
  ];

  if (total >= 90) {
    return { score: total, status: 'optimal', label: '絶好調 (OPTIMAL)', colorCls: 'text-emerald-400', badgeCls: 'bg-emerald-950/40 border-emerald-600/70 text-emerald-300', breakdown };
  }
  if (total >= 70) {
    return { score: total, status: 'healthy', label: '安定稼働 (HEALTHY)', colorCls: 'text-teal-400', badgeCls: 'bg-teal-950/40 border-teal-600/70 text-teal-300', breakdown };
  }
  if (total >= 50) {
    return { score: total, status: 'attention', label: '軽度アラート (ATTENTION)', colorCls: 'text-amber-400', badgeCls: 'bg-amber-950/40 border-amber-600/70 text-amber-300', breakdown };
  }
  return { score: total, status: 'critical', label: '要対応 (CRITICAL)', colorCls: 'text-rose-400', badgeCls: 'bg-rose-950/40 border-rose-600/70 text-rose-300', breakdown };
}

const TASK_LABELS: Record<string, string> = {
  champion_trend: 'チャンピオントレンド更新',
  resolve_youtube_channel: 'YouTubeチャンネル登録',
  resolve_youtube_playlist: 'YouTubeプレイリスト登録',
  youtube_channel_monitor: 'YouTubeチャンネル監視',
  reddit_scout: 'Redditスカウト',
  lol_trend_collect: 'LoLトレンド収集',
  dict_synthesizer: '辞典シンセサイザー',
  champion_db_bulk_update: 'チャンピオン辞典一括更新',
};

const CLOUD_WORKER_LABELS: Record<string, string> = {
  youtube_worker: 'YouTube解析ワーカー',
  cloud_youtube_monitor: 'YouTube新着検知',
  prospector: '動画自動発掘',
};

function summarizeError(msg: string | null): string {
  const s = String(msg || '').toLowerCase();
  if (!s) return 'エラー詳細なし';
  if (s.includes('404') || s.includes('not found') || s.includes('private') || s.includes('deleted')) return '動画が非公開/削除済み';
  if (s.includes('timeout') || s.includes('econnreset') || s.includes('network')) return 'タイムアウト';
  if (s.includes('syntax') || s.includes('parse')) return 'JSONパース失敗';
  return '処理失敗';
}

function ago(iso: string | null | undefined): string {
  if (!iso) return '記録なし';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 5) return 'たった今';
  if (sec < 60) return `${sec}秒前`;
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return `${Math.floor(sec / 86400)}日前`;
}

const STATUS_STYLE: Record<string, string> = {
  ok: 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60',
  warn: 'bg-amber-950/30 text-amber-400 border-amber-800/60',
  error: 'bg-rose-950/30 text-rose-400 border-rose-800/60',
};

function Card({ title, icon, children, action }: { title: string; icon: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-black text-white flex items-center gap-2">{icon}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
      <div className="text-[10px] font-bold text-zinc-400">{label}</div>
      <div className="text-lg font-black text-white mt-0.5">{value}</div>
      {sub && <div className="text-[10px] text-zinc-500 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function OpsDashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'leave' | 'join'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/ops-dashboard');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取得に失敗しました');
      setStats(json);
      setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // 画面が表に出ている間だけ1分おき（Vercel の Fluid Active CPU 節約。2026-10-19）
  useVisiblePolling(load, 60000);

  const retryAll = async () => {
    if (!stats || stats.needsAttention.failedTasks.length === 0) return;
    if (
      !confirm(
        `失敗しているタスク（${stats.needsAttention.failedTasks.length}件）を再起票して再実行しますか？\n（対象外・待機中のタスクは見送られ、該当タスクはクラウドワーカーまたは定期実行で再処理されます）`
      )
    ) {
      return;
    }
    setRetrying(true);
    setRetryMessage('');
    try {
      const res = await fetch('/api/admin/tasks/retry-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: stats.needsAttention.failedTasks.map((t) => t.id) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '再実行に失敗しました');
      setRetryMessage(
        `${json.retried}件を再起票しました` +
        (json.skipped ? `（${json.skipped}件は対象外または待機中のため見送り）` : '') +
        (json.retried > 0 ? (json.dispatched ? '。クラウドワーカーを即時起動しました。' : '。次の定期実行で処理されます。') : '') +
        (json.errors?.length ? ` / 失敗: ${json.errors.join(', ')}` : ''),
      );
      load();
    } catch (e: any) {
      setRetryMessage(`❌ ${e.message}`);
    } finally {
      setRetrying(false);
    }
  };

  const na = stats?.needsAttention;
  const hasAttention =
    !!na &&
    (na.failedTasks.length > 0 ||
      na.youtubeErrorCount > 0 ||
      (stats?.pendingReviews ?? 0) > 0 ||
      (stats?.dictHealth?.stale ?? 0) > 0);
  const bet = stats?.casino.pendingBet;
  const betTotal = bet ? bet.blueAmount + bet.redAmount : 0;
  const bluePct = betTotal > 0 && bet ? Math.round((bet.blueAmount / betTotal) * 100) : 50;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <AdminNavHeader
          title="運用ダッシュボード"
          subtitle="PCワーカー・クラウドワーカー・KTM Botの稼働と、要対応タスクを実測値で一覧します（60秒ごとに自動更新）。"
          action={
            <button
              onClick={load}
              disabled={loading}
              className="shrink-0 self-start sm:self-auto px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {stats ? `更新（${ago(stats.generatedAt)}）` : '更新'}
            </button>
          }
        />

        {error && (
          <div className="p-3 rounded-xl bg-rose-950/30 text-rose-400 border border-rose-800/60 text-xs font-bold">{error}</div>
        )}

        {/* 🏛️ 総合ヘルススコア 100点満点メーター ＆ ショートカット */}
        {stats && (() => {
          const health = calculateOverallHealth(stats);
          return (
            <div className="p-4 sm:p-5 rounded-2xl bg-zinc-900/90 border border-zinc-800 space-y-3.5 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-zinc-400">🏛️ システム総合ヘルススコア</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${health.badgeCls}`}>
                      {health.label}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-3xl font-black font-mono tracking-tight ${health.colorCls}`}>
                      {health.score}
                    </span>
                    <span className="text-xs text-zinc-500 font-bold font-mono">/ 100 点</span>
                  </div>
                </div>

                {/* ⚡ 重要運用アクション直行ショートカット群 */}
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/admin/review"
                    className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                  >
                    <span>📝 記事承認（全未承認）</span>
                    {typeof stats.pendingReviews === 'number' && stats.pendingReviews > 0 && (
                      <span
                        className="px-1.5 py-0.2 rounded-full bg-amber-500 text-zinc-950 font-mono text-[10px] font-black"
                        title="DB上の全未承認件数です（/admin/review の一覧は最大200件・再解析重複除外で表示されます）"
                      >
                        {stats.pendingReviews}件
                      </span>
                    )}
                  </Link>

                  <Link
                    href="/admin/youtube"
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-zinc-300 hover:text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                  >
                    <span>🎬 YouTubeキュー</span>
                    {stats.needsAttention.youtubeErrorCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-mono text-[10px] font-black">
                        {stats.needsAttention.youtubeErrorCount}
                      </span>
                    )}
                  </Link>

                  <Link
                    href="/admin/dict-maintenance"
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-750 text-zinc-300 hover:text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
                  >
                    <span>📖 辞書メンテナンス</span>
                    {stats.dictHealth.stale > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-600/60 text-amber-200 font-mono text-[10px] font-bold">
                        {stats.dictHealth.stale}
                      </span>
                    )}
                  </Link>
                </div>
              </div>

              {/* 4大指標の内訳グリッド */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-zinc-800/80">
                {health.breakdown.map((b, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-zinc-400">{b.label}</span>
                      <span className="font-mono text-zinc-200">{b.score}/{b.max}</span>
                    </div>
                    <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${(b.score / b.max) * 100}%` }}
                        className={`h-full ${b.score === b.max ? 'bg-emerald-400' : b.score >= 15 ? 'bg-teal-400' : 'bg-amber-400'}`}
                      />
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate">{b.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* 要対応 */}
        {stats && (
          hasAttention ? (
            <Card
              title="要対応"
              icon={<ShieldAlert className="w-4 h-4 text-rose-400" />}
              action={na!.failedTasks.length > 0 && (
                <button
                  onClick={retryAll}
                  disabled={retrying}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                  失敗タスクを再実行（{na!.failedTasks.length}件）
                </button>
              )}
            >
              {retryMessage && <p className="text-[11px] text-zinc-300">{retryMessage}</p>}
              <div className="space-y-2">
                {na!.failedTasks.map((t) => (
                  <div key={t.id} className="p-2.5 rounded-xl bg-zinc-950 border border-rose-800/40">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-white">
                        {TASK_LABELS[t.task_type] || t.task_type}
                        {t.payload?.champion && <span className="text-zinc-400 font-normal">（{t.payload.champion}{t.payload.role ? `/${t.payload.role}` : ''}）</span>}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-rose-950/30 text-rose-400 border-rose-800/60">{summarizeError(t.error_message)}</span>
                      <span className="text-[10px] text-zinc-500">{ago(t.updated_at)}</span>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono mt-1 break-all">{(t.error_message || '').slice(0, 160)}</div>
                  </div>
                ))}
                {na!.youtubeErrorCount > 0 && (
                  <Link href="/admin/youtube" className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-rose-800/40 hover:border-rose-700 text-xs">
                    <span className="font-bold text-white">YouTube動画キューのエラー（{na!.youtubeErrorCount}件）</span>
                    <span className="font-bold text-rose-400">YouTube解析へ →</span>
                  </Link>
                )}
                {(stats.pendingReviews ?? 0) > 0 && (
                  <Link href="/admin/review" className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-amber-800/50 hover:border-amber-600 text-xs">
                    <span className="font-bold text-white">未承認の記事・知見（{stats.pendingReviews}件）</span>
                    <span className="font-bold text-amber-400">記事承認へ →</span>
                  </Link>
                )}
                {stats.dictHealth.stale > 0 && (
                  <Link href="/admin/dict-maintenance" className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-amber-800/50 hover:border-amber-600 text-xs">
                    <span className="font-bold text-white">辞典メンテナンス：要更新データ（{stats.dictHealth.stale}体）</span>
                    <span className="font-bold text-amber-400">辞書メンテナンスへ →</span>
                  </Link>
                )}
              </div>
            </Card>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-950/30 text-emerald-400 border border-emerald-800/60 text-xs font-bold">
              要対応のタスクはありません（Gemini利用枠切れ等、時間で解消する失敗は除外しています）
            </div>
          )
        )}

        {/* SPEC 53: 要対応以外は折りたたみセクションへ分離 */}
        <details className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-4">
          <summary className="cursor-pointer text-xs font-black text-zinc-200 hover:text-white select-none">
            運用詳細を開く（PC・クラウドワーカー / 定期カスタム・カジノ / 辞典カバー率）
          </summary>
          <div className="pt-3 space-y-4">
        {/* PCワーカー */}
        <WorkerStatusPanel />

        {stats && (
          <>
            {/* クラウド側 */}
            <Card title="クラウドワーカー ＆ タスク実績（直近24時間）" icon={<Cloud className="w-4 h-4 text-teal-400" />}>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Stat label="完了" value={stats.tasks24h.completed} />
                <Stat label="失敗" value={<span className={stats.tasks24h.failed > 0 ? 'text-rose-400' : ''}>{stats.tasks24h.failed}</span>} />
                <Stat label="待機中" value={stats.tasks24h.pending} />
                <Stat label="実行中" value={stats.tasks24h.running} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {Object.keys(stats.cloudWorkers).length === 0 && (
                  <p className="text-[11px] text-zinc-500">クラウドワーカーの実行記録がありません。</p>
                )}
                {Object.entries(stats.cloudWorkers).map(([key, w]) => {
                  const ageMs = w.updated_at ? Math.max(0, Date.now() - new Date(w.updated_at).getTime()) : Infinity;
                  // SPEC 56 (高9): hud_heartbeatのLIVE判定をヘッダーHUDバッジ（2分以内）と統一
                  const staleLimitMs = key === 'hud_heartbeat' ? 2 * 60 * 1000 : 48 * 3600 * 1000;
                  const isStale = ageMs > staleLimitMs;
                  const displayLabel = CLOUD_WORKER_LABELS[key] || (key === 'hud_heartbeat' ? '試合中HUD連動' : key);
                  const displayStatus =
                    key === 'hud_heartbeat'
                      ? (isStale ? '待機中' : '接続中 (LIVE)')
                      : (isStale ? '停止・待機中' : (w.status || '不明'));
                  const statusCls = isStale
                    ? 'bg-zinc-900 text-zinc-400 border-zinc-700'
                    : (STATUS_STYLE[w.status || ''] || 'bg-zinc-900 text-zinc-400 border-zinc-700');
                  return (
                  <div key={key} className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-white">{displayLabel}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusCls}`}>
                        {displayStatus}
                      </span>
                    </div>
                    <div className="text-[10px] text-zinc-500">最終実行: {ago(w.updated_at)}</div>
                    {w.details && w.details.length > 0 && (
                      <div className="text-[10px] text-zinc-400 space-y-0.5 max-h-24 overflow-y-auto">
                        {w.details.slice(0, 5).map((d, i) => <div key={i} className="break-all">{d.replace(/\*\*/g, '')}</div>)}
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            </Card>

            {/* 定期カスタム・カジノ（04側の機能なのでリンクは旧ポータルへ） */}
            <Card
              title="定期カスタム ＆ カジノ"
              icon={<Trophy className="w-4 h-4 text-amber-400" />}
              action={
                <a href={`${LEGACY_PORTAL_URL}/ktm-admin`} target="_blank" rel="noopener noreferrer" className="text-[11px] font-bold text-amber-400 flex items-center gap-1">
                  大会管理（旧ポータル） <ExternalLink className="w-3 h-3" />
                </a>
              }
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Stat label="登録メンバー" value={`${stats.ktm.activePlayers}名`} />
                <Stat
                  label="試合数（直近200件中）"
                  value={stats.ktm.totalMatches}
                  sub={`直近7日 +${stats.ktm.recentMatches} / 最終 ${ago(stats.ktm.latestMatchAt)}`}
                />
                <Stat label="Botの最終書き込み" value={ago(stats.bot.lastRecruitmentAt)} sub="募集(recruitments)の作成時刻" />
                <Stat label="総流通コイン" value={<span className="text-amber-400">🪙 {stats.casino.totalCirculatingCoins.toLocaleString()}</span>} />
              </div>
              {betTotal > 0 && bet && (
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-zinc-300">未精算の勝敗予想: {betTotal.toLocaleString()}pt（{bet.blueCount + bet.redCount}票）</div>
                  <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden flex">
                    <div style={{ width: `${bluePct}%` }} className="bg-teal-500 h-full" />
                    <div style={{ width: `${100 - bluePct}%` }} className="bg-rose-500 h-full" />
                  </div>
                  <div className="flex justify-between text-[10px] font-bold">
                    <span className="text-teal-400">青 {bluePct}%（{bet.blueCount}票）</span>
                    <span className="text-rose-400">赤 {100 - bluePct}%（{bet.redCount}票）</span>
                  </div>
                </div>
              )}
              {stats.casino.topPlayers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {stats.casino.topPlayers.map((p, i) => (
                    <span key={p.id} className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-300">
                      {i + 1}. {p.name} <Coins className="inline w-3 h-3 text-amber-400" /> {p.coins.toLocaleString()}
                    </span>
                  ))}
                </div>
              )}
            </Card>

            {/* カスタム募集エントリー＆辞退履歴（管理者限定） */}
            <Card
              title="カスタム募集 エントリー ＆ 辞退履歴（管理者監査）"
              icon={<Users className="w-4 h-4 text-emerald-400" />}
              action={
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setActivityFilter('all')}
                    className={`px-2 py-0.5 rounded-lg border font-bold transition ${
                      activityFilter === 'all'
                        ? 'bg-zinc-700 text-white border-zinc-600'
                        : 'bg-zinc-900/60 text-zinc-400 border-zinc-800 hover:text-white'
                    }`}
                  >
                    すべて ({stats.recruitmentActivities?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('leave')}
                    className={`px-2 py-0.5 rounded-lg border font-bold transition ${
                      activityFilter === 'leave'
                        ? 'bg-rose-900/40 text-rose-300 border-rose-700'
                        : 'bg-zinc-900/60 text-zinc-400 border-zinc-800 hover:text-rose-300'
                    }`}
                  >
                    ❌ 辞退のみ ({stats.recruitmentActivities?.filter((a) => a.action === 'LEAVE').length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFilter('join')}
                    className={`px-2 py-0.5 rounded-lg border font-bold transition ${
                      activityFilter === 'join'
                        ? 'bg-emerald-900/40 text-emerald-300 border-emerald-700'
                        : 'bg-zinc-900/60 text-zinc-400 border-zinc-800 hover:text-emerald-300'
                    }`}
                  >
                    🟢 参加のみ ({stats.recruitmentActivities?.filter((a) => a.action === 'JOIN').length || 0})
                  </button>
                </div>
              }
            >
              {(() => {
                const logs = (stats.recruitmentActivities || []).filter((act) => {
                  if (activityFilter === 'leave') return act.action === 'LEAVE';
                  if (activityFilter === 'join') return act.action === 'JOIN';
                  return true;
                });

                if (logs.length === 0) {
                  return (
                    <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center text-xs text-zinc-500">
                      記録された参加・辞退ログはありません（Discord募集でボタンが押されると自動的にここに蓄積されます）。
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-zinc-800/80 border border-zinc-800 rounded-xl overflow-hidden bg-zinc-950">
                    <div className="max-h-80 overflow-y-auto">
                      {logs.map((log) => {
                        const typeBadge =
                          log.recruitment_type === 'periodic_sat'
                            ? { label: '土曜本戦', cls: 'bg-amber-950/40 text-amber-300 border-amber-800/60' }
                            : log.recruitment_type === 'periodic_sun'
                            ? { label: '日曜お祭り', cls: 'bg-emerald-950/40 text-emerald-300 border-emerald-800/60' }
                            : { label: '突発募集', cls: 'bg-sky-950/40 text-sky-300 border-sky-800/60' };

                        const actionBadge =
                          log.action === 'LEAVE'
                            ? { label: '❌ 辞退', cls: 'bg-rose-950/50 text-rose-300 border-rose-800/80 font-bold' }
                            : log.action === 'JOIN'
                            ? { label: '🟢 参加', cls: 'bg-emerald-950/50 text-emerald-300 border-emerald-800/80' }
                            : log.action === 'SWITCH_STYLE'
                            ? { label: '🔄 変更', cls: 'bg-amber-950/50 text-amber-300 border-amber-800/80' }
                            : { label: '👤 代理追加', cls: 'bg-purple-950/50 text-purple-300 border-purple-800/80' };

                        const styleDisplay =
                          log.style === 'full'
                            ? { icon: '🌕', label: 'フル参加' }
                            : log.style === 'single'
                            ? { icon: '⚡', label: '1戦のみ' }
                            : log.style === 'late'
                            ? { icon: '⏳', label: '途中参加' }
                            : log.style
                            ? { icon: '📝', label: String(log.style) }
                            : null;

                        const rawRole = (log.metadata?.role || log.metadata?.lane || '').toUpperCase();
                        const roleInfo = rawRole.includes('TOP')
                          ? { icon: '⚔️', label: 'TOP' }
                          : rawRole.includes('JG') || rawRole.includes('JUNGLE')
                          ? { icon: '🌲', label: 'JG' }
                          : rawRole.includes('MID')
                          ? { icon: '🧙', label: 'MID' }
                          : rawRole.includes('ADC') || rawRole.includes('BOT')
                          ? { icon: '🏹', label: 'ADC' }
                          : rawRole.includes('SUP')
                          ? { icon: '🛡️', label: 'SUP' }
                          : rawRole.includes('ALL') || rawRole.includes('FILL')
                          ? { icon: '🌟', label: 'ALL' }
                          : null;

                        const rankStr = log.metadata?.rank ? String(log.metadata.rank).toUpperCase() : null;
                        const rankCls = !rankStr
                          ? 'bg-zinc-800/60 text-zinc-400 border-zinc-700/60'
                          : rankStr.includes('CHALLENGER')
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                          : rankStr.includes('MASTER')
                          ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 font-bold'
                          : rankStr.includes('DIAMOND')
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                          : rankStr.includes('EMERALD')
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : rankStr.includes('PLATINUM')
                          ? 'bg-teal-500/20 text-teal-300 border-teal-500/40'
                          : rankStr.includes('GOLD')
                          ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
                          : rankStr.includes('SILVER')
                          ? 'bg-zinc-400/20 text-zinc-300 border-zinc-400/40'
                          : rankStr.includes('BRONZE')
                          ? 'bg-amber-900/30 text-amber-400 border-amber-800/40'
                          : rankStr.includes('IRON')
                          ? 'bg-zinc-700/30 text-zinc-400 border-zinc-600/40'
                          : 'bg-zinc-800/60 text-zinc-400 border-zinc-700/60';

                        const reasonText = log.metadata?.reason || log.metadata?.note;

                        return (
                          <div
                            key={log.id}
                            className={`p-2.5 flex items-center justify-between gap-3 text-xs hover:bg-zinc-900/60 transition ${
                              log.action === 'LEAVE' ? 'bg-rose-950/10' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap sm:flex-nowrap">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${typeBadge.cls}`}>
                                {typeBadge.label}
                              </span>
                              <span className="font-bold text-white truncate max-w-[120px] sm:max-w-[180px]" title={log.user_name}>
                                {log.user_name}
                              </span>
                              {rankStr && (
                                <span className={`px-1.5 py-0.2 rounded text-[10px] border shrink-0 font-medium ${rankCls}`}>
                                  {log.metadata.rank}
                                </span>
                              )}
                              {roleInfo && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-sky-950/40 border border-sky-800/50 text-[10px] text-sky-300 shrink-0 font-medium">
                                  <span>{roleInfo.icon}</span>
                                  <span>{roleInfo.label}</span>
                                </span>
                              )}
                              {reasonText && (
                                <span className="text-[10px] text-rose-300/80 bg-rose-950/30 px-1.5 py-0.2 rounded border border-rose-900/40 truncate max-w-[140px]" title={String(reasonText)}>
                                  💬 {String(reasonText)}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`px-2 py-0.5 rounded text-[11px] border flex items-center gap-1 ${actionBadge.cls}`}>
                                {actionBadge.label}
                                {styleDisplay && (
                                  <span className="text-[10px] opacity-90 font-normal flex items-center gap-0.5">
                                    <span>{styleDisplay.icon}</span>
                                    <span>{styleDisplay.label}</span>
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] text-zinc-500 font-mono w-16 text-right shrink-0" title={log.created_at}>
                                {ago(log.created_at)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </Card>

            {/* ナレッジ */}
            <Card title="ナレッジ ＆ 辞典" icon={<Database className="w-4 h-4 text-teal-400" />}>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <Stat
                  label={`辞典（本文レコード数/全${stats.totalCanonicalChampions ?? 173}体）`}
                  value={
                    <>
                      {stats.knowledge.facts}
                      {typeof (stats.knowledge as any).anomalyFactsCount === 'number' && (stats.knowledge as any).anomalyFactsCount > 0 && (
                        <span className="text-[10px] text-amber-400 font-normal ml-1">
                          （異常行 {(stats.knowledge as any).anomalyFactsCount}件）
                        </span>
                      )}
                    </>
                  }
                />
                <Stat label="ライブラリ記事" value={stats.knowledge.library} />
                <Stat label="レーン攻略バイブル" value={stats.knowledge.laneGuides} />
                <Stat label="対面メモ" value={stats.knowledge.matchupMemos} />
                <Stat label="対面ログ" value={stats.knowledge.matchupLog} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Stat label="検証済み" value={<span className="text-emerald-400">{stats.dictHealth.verified}</span>} />
                <Stat label="AI生成（最新パッチ）" value={stats.dictHealth.aiGenerated} />
                <Stat label="要更新（旧パッチ・空）" value={<span className={stats.dictHealth.stale > 0 ? 'text-amber-400' : ''}>{stats.dictHealth.stale}</span>} />
              </div>

              {/* 🗺️ ロール別・戦術カバー率プログレスバー */}
              {stats.roleCoverage && (
                <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-zinc-300">
                    <span className="flex items-center gap-1.5">
                      <span>🗺️ レーン・ロール別 戦術カバー率</span>
                      <span className="text-[10px] text-zinc-500 font-normal">（解説記事の存在するチャンピオン比率）</span>
                    </span>
                    <Link href="/admin/review" className="text-[11px] text-amber-400 hover:underline">
                      未承認記事の審査へ →
                    </Link>
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    ※各ロールの分母は正本全{stats.totalCanonicalChampions ?? 173}体のうち適性を持つチャンピオン延べ数（複数ロール兼任含む）です。
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                    {(['TOP', 'JG', 'MID', 'BOT', 'SUP'] as const).map((r) => {
                      const data = stats.roleCoverage![r] || { total: 0, covered: 0, pct: 0 };
                      const roleIcons: Record<string, string> = { TOP: '⚔️', JG: '🌲', MID: '🧙', BOT: '🏹', SUP: '🛡️' };
                      return (
                        <div key={r} className="p-2.5 rounded-lg bg-zinc-900/80 border border-zinc-850 space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="flex items-center gap-1 text-zinc-200">
                              <span>{roleIcons[r]}</span>
                              <span>{r}</span>
                            </span>
                            <span className="font-mono text-amber-400">{data.pct}%</span>
                          </div>
                          <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${data.pct}%` }}
                              className={`h-full ${data.pct >= 80 ? 'bg-emerald-400' : data.pct >= 50 ? 'bg-teal-400' : 'bg-amber-400'}`}
                            />
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono text-right">
                            カバー {data.covered} / 全 {data.total} 体
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>
          </>
        )}
          </div>
        </details>
      </div>
    </div>
  );
}
