'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  loopSummary?: {
    youtubePending: { high: number; medium: number; low: number };
    loopBRecentScouts: { champion: string; scoutedAt: string }[];
    currentPatch: string;
  };
  needsAttention: { failedTasks: FailedTask[]; youtubeErrorCount: number };
  tasks24h: { completed: number; failed: number; pending: number; running: number };
  cloudWorkers: Record<string, CloudWorker>;
  knowledge: { facts: number; library: number; laneGuides: number; matchupMemos: number; matchupLog: number };
  dictHealth: { verified: number; aiGenerated: number; stale: number };
  roleCoverage?: Record<string, { total: number; covered: number; pct: number }>;
  pendingReviews?: number;
  generatedAt: string;
}

// SPEC 69-248: 「要対応」一覧とヘルススコアの「要対応アラート」で数え方を1つに統一する。
// 従来は一覧だけ辞典の要更新が1体でもあれば1行出し、スコア側は要更新率50%以上だけを数えていたため
// 件数が食い違っていた。スコア側の定義（SPEC 56）に一覧を合わせ、配点・閾値は変えていない。
// 要更新率50%未満の辞典は要対応に数えず、上部のショートカットと「辞典の鮮度」で確認する。
const NEEDS_ATTENTION_DEFINITION =
  '要対応の数え方（ヘルススコアの「要対応アラート」と共通）：失敗タスクは1件ずつ数え、YouTubeエラー・未承認記事は実件数によらず各1件、辞典は要更新率50%以上のときだけ1件として数えます。行内の数字は内訳の実数です。要更新率50%未満の辞典は要対応に数えず、上部の「辞書メンテナンス」と「辞典の鮮度」で確認します。';

function dictStalePct(stats: Stats): number {
  const totalDict = stats.dictHealth.verified + stats.dictHealth.aiGenerated + stats.dictHealth.stale;
  return totalDict > 0 ? (stats.dictHealth.stale / totalDict) * 100 : 0;
}

function needsAttentionCount(stats: Stats): number {
  return (
    stats.needsAttention.failedTasks.length +
    (stats.needsAttention.youtubeErrorCount > 0 ? 1 : 0) +
    ((stats.pendingReviews ?? 0) > 0 ? 1 : 0) +
    (dictStalePct(stats) >= 50 ? 1 : 0)
  );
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
  const stalePct = dictStalePct(stats);
  // SPEC 56 (×2): 未承認記事・辞典メンテナンス（要更新50%以上）も要対応アラートに含め、
  // 総合スコア＝内訳4項目の厳密合計とする（キャップによる不一致を根絶）
  // SPEC 69-248: 件数は「要対応」一覧と共通の needsAttentionCount で数える（配点・閾値は従来どおり）
  const naCount = needsAttentionCount(stats);
  const errorScore = naCount === 0 ? 25 : naCount === 1 ? 15 : naCount === 2 ? 10 : naCount <= 4 ? 5 : 0;
  const dictScore = stalePct <= 5 ? 25 : stalePct <= 20 ? 20 : stalePct <= 40 ? 12 : stalePct < 80 ? 5 : 0;
  const libCount = stats.knowledge.library;
  const kbScore = libCount >= 50 ? 25 : libCount >= 20 ? 20 : libCount >= 5 ? 15 : 10;
  const total = taskScore + errorScore + dictScore + kbScore;

  const breakdown = [
    { label: 'タスク実績', score: taskScore, max: 25, desc: failed24h === 0 ? '直近24h失敗なし' : `${failed24h}件失敗` },
    { label: '要対応アラート', score: errorScore, max: 25, desc: naCount === 0 ? '要対応0件（一覧と同定義）' : `要対応${naCount}件（一覧と同定義）` },
    { label: '辞典の鮮度', score: dictScore, max: 25, desc: `要更新率 ${Math.round(stalePct)}%` },
    { label: '攻略メモの保管庫', score: kbScore, max: 25, desc: `${libCount}記事蓄積中` },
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
  youtube_worker: 'YouTube解析プログラム',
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
  // SPEC 69-251: 再実行の結果は「要対応」カードの外に残す（成功でカードが消えても結果が残る）。
  // SPEC 66-27方針: 失敗は自動で消さず「閉じる」まで表示し、成功だけ一定時間で消す。
  const [retryMessage, setRetryMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const retryMessageTimerRef = useRef<number | null>(null);
  const showRetryMessage = (text: string, type: 'success' | 'error') => {
    if (retryMessageTimerRef.current !== null) window.clearTimeout(retryMessageTimerRef.current);
    retryMessageTimerRef.current = null;
    setRetryMessage({ text, type });
    if (type === 'success') {
      retryMessageTimerRef.current = window.setTimeout(() => setRetryMessage(null), 7000);
    }
  };
  const closeRetryMessage = () => {
    if (retryMessageTimerRef.current !== null) window.clearTimeout(retryMessageTimerRef.current);
    retryMessageTimerRef.current = null;
    setRetryMessage(null);
  };
  useEffect(() => () => {
    if (retryMessageTimerRef.current !== null) window.clearTimeout(retryMessageTimerRef.current);
  }, []);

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
    closeRetryMessage();
    try {
      const res = await fetch('/api/admin/tasks/retry-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: stats.needsAttention.failedTasks.map((t) => t.id) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '再実行に失敗しました');
      // 一部失敗（errors）がある場合は失敗として扱い、閉じるまで残す
      showRetryMessage(
        `${json.retried}件を再起票しました` +
        (json.skipped ? `（${json.skipped}件は対象外または待機中のため見送り）` : '') +
        (json.retried > 0 ? (json.dispatched ? '。クラウドワーカーを即時起動しました。' : '。次の定期実行で処理されます。') : '') +
        (json.errors?.length ? ` / 失敗: ${json.errors.join(', ')}` : ''),
        json.errors?.length ? 'error' : 'success',
      );
      load();
    } catch (e: any) {
      showRetryMessage(`❌ ${e.message}`, 'error');
    } finally {
      setRetrying(false);
    }
  };

  const na = stats?.needsAttention;
  // SPEC 69-248: 一覧の表示条件・件数もヘルススコアと同じ定義（needsAttentionCount）で判定する
  const attentionCount = stats ? needsAttentionCount(stats) : 0;
  const hasAttention = attentionCount > 0;
  const stalePct = stats ? dictStalePct(stats) : 0;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <AdminNavHeader
          title="運用の状態"
          subtitle="解析プログラム（PC・クラウド）とKTM Botが動いているか、対応が必要な処理がないかを一覧します（60秒ごとに自動更新）。"
          action={
            <button
              onClick={load}
              disabled={loading}
              title="この画面の表示を最新の状態に読み直します（60秒ごとの自動更新と同じ内容です）"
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
                  <p className="text-[10px] text-zinc-500">
                    100点満点＝下の4項目（各25点）の合計。90点以上：絶好調／70点以上：安定稼働／50点以上：軽度アラート／50点未満：要対応。
                  </p>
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
                    <span>🎬 YouTube解析待ち</span>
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

              {/* 算出根拠（calculateOverallHealth の閾値をそのまま明記） */}
              <details className="text-[11px] text-zinc-400">
                <summary className="cursor-pointer font-bold text-zinc-300 hover:text-white select-none">
                  スコアの算出根拠を見る
                </summary>
                <ul className="mt-2 space-y-1 list-disc pl-4 leading-relaxed">
                  <li>タスク実績（25点）：直近24時間のタスク失敗数。0件＝25点／1〜2件＝18点／3〜5件＝10点／6件以上＝0点。</li>
                  <li>要対応アラート（25点）：{NEEDS_ATTENTION_DEFINITION}合計0件＝25点／1件＝15点／2件＝10点／3〜4件＝5点／5件以上＝0点（配点・閾値は従来どおりで、一覧側の数え方をこの定義に合わせました）。</li>
                  <li>辞典の鮮度（25点）：辞典全レコード中の要更新（旧パッチ・空）割合。5%以下＝25点／20%以下＝20点／40%以下＝12点／80%未満＝5点／80%以上＝0点。</li>
                  <li>攻略メモの保管庫（25点）：攻略メモの蓄積数。50件以上＝25点／20件以上＝20点／5件以上＝15点／5件未満＝10点。</li>
                </ul>
              </details>
            </div>
          );
        })()}

        {/* SPEC 69-251: 再実行の結果はカードの外（操作場所の近く）に残す。失敗は閉じるまで表示 */}
        {retryMessage && (
          <div
            role={retryMessage.type === 'error' ? 'alert' : 'status'}
            aria-live={retryMessage.type === 'error' ? 'assertive' : 'polite'}
            className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              retryMessage.type === 'error'
                ? 'bg-rose-950/30 text-rose-300 border-rose-800/60'
                : 'bg-emerald-950/30 text-emerald-300 border-emerald-800/60'
            }`}
          >
            <span className="break-all">{retryMessage.text}</span>
            <button
              type="button"
              onClick={closeRetryMessage}
              aria-label="再実行の結果を閉じる"
              className={`ml-auto shrink-0 px-2 py-1 rounded-lg border text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer ${
                retryMessage.type === 'error' ? 'border-rose-800/60' : 'border-emerald-800/60'
              }`}
            >
              閉じる
            </button>
          </div>
        )}

        {/* 要対応 */}
        {stats && (
          hasAttention ? (
            <Card
              title={`要対応（${attentionCount}件）`}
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
              <p className="text-[10px] text-zinc-500 leading-relaxed">{NEEDS_ATTENTION_DEFINITION}</p>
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
                {stalePct >= 50 && (
                  <Link href="/admin/dict-maintenance" className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-amber-800/50 hover:border-amber-600 text-xs">
                    <span className="font-bold text-white">辞典メンテナンス：要更新データ（{stats.dictHealth.stale}体・要更新率{Math.round(stalePct)}%）</span>
                    <span className="font-bold text-amber-400">辞書メンテナンスへ →</span>
                  </Link>
                )}
              </div>
            </Card>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-950/30 text-emerald-400 border border-emerald-800/60 text-xs font-bold space-y-1">
              <p>要対応はありません（0件。Gemini利用枠切れ等、時間で解消する失敗は除外しています）</p>
              <p className="text-[10px] font-normal text-emerald-400/80 leading-relaxed">{NEEDS_ATTENTION_DEFINITION}</p>
            </div>
          )
        )}

        {/* SPEC 53: 要対応以外は折りたたみセクションへ分離 */}
        <details className="group rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-4">
          <summary className="cursor-pointer text-xs font-black text-zinc-200 hover:text-white select-none">
            <span className="group-open:hidden">詳しい状態を開く</span><span className="hidden group-open:inline">詳しい状態を閉じる</span>（解析プログラム{stats ? ' / クラウドワーカーとタスク実績' : ''}{stats?.loopSummary ? ' / 自動化ループ' : ''}{stats ? ' / 攻略メモと辞典' : ''}）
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

            {/* 🔄 完全自動化 3ループ監視（Loop A / Loop B / Loop C） */}
            {stats.loopSummary && (
              <Card
                title="完全自動化 3ループ監視"
                icon={<Cloud className="w-4 h-4 text-amber-400" />}
                action={
                  <span className="text-[11px] font-mono font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-lg">
                    現行パッチ {stats.loopSummary.currentPatch}
                  </span>
                }
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1">
                    <div className="text-[11px] font-black text-amber-300">Loop A: 攻略メモの供給待ち</div>
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="text-rose-300">HIGH: {stats.loopSummary.youtubePending.high}</span>
                      <span className="text-zinc-400">MED: {stats.loopSummary.youtubePending.medium}</span>
                      <span className="text-zinc-500">LOW: {stats.loopSummary.youtubePending.low}</span>
                    </div>
                    <div className="text-[10px] text-zinc-500">PC起動時に high から優先消化 ➔ 自動承認連鎖</div>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1">
                    <div className="text-[11px] font-black text-emerald-300">Loop B: 実戦フィードバック</div>
                    {stats.loopSummary.loopBRecentScouts.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {stats.loopSummary.loopBRecentScouts.map((s) => (
                          <span key={s.champion} className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/40 text-emerald-300 border border-emerald-800/50">
                            {s.champion} ({ago(s.scoutedAt)})
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-zinc-400">直近の敗因自動スカウト待機中</div>
                    )}
                    <div className="text-[10px] text-zinc-500">毎朝05:23の振り返り完了直後に不足対面を high 投入</div>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1">
                    <div className="text-[11px] font-black text-sky-300">Loop C: 鮮度・自己修復</div>
                    <div className="text-xs font-bold text-white">
                      24h タスク完了 {stats.tasks24h.completed} / 失敗 {stats.tasks24h.failed}
                    </div>
                    <div className="text-[10px] text-zinc-500">毎時 auto-retry ＋ Watchdog 連続3回異常停止保護</div>
                  </div>
                </div>
              </Card>
            )}

            {/* 攻略メモ */}
            <Card title="攻略メモと辞典" icon={<Database className="w-4 h-4 text-teal-400" />}>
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
                <Stat label="攻略メモ" value={stats.knowledge.library} />
                <Stat label="レーン別の基本" value={stats.knowledge.laneGuides} />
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
