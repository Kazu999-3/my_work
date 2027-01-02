'use client';

import React, { useState, useCallback } from 'react';
import { useVisiblePolling } from '../../../lib/useVisiblePolling';
import { RefreshCw, Cpu, Gamepad2, MapPin, Terminal, CheckCircle2, AlertTriangle, RotateCcw, Play, Zap, Loader2, BookOpen, ChevronDown } from 'lucide-react';

interface Status {
  worker: { active: boolean; lastHeartbeat: string | null; diffSeconds: number | null; status: string | null };
  tasks: {
    running?: { id: string; task_type: string; status: string; created_at: string; payload?: any } | null;
    waiting: { id: string; task_type: string; status: string; created_at: string }[];
    failed24h: number;
    failedTaskIds?: string[];
    latestFailure: { task_type: string; error_message: string; updated_at: string } | null;
  };
  videos: {
    pending: number;
    processing?: { id: string; title: string; channel_name?: string; url?: string; updated_at?: string } | null;
    completed24h: number;
    lastCompletedAt: string | null;
  };
}

function timeLabel(iso: string | null): string {
  if (!iso) return '記録なし';
  return new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function ago(iso: string | null): string {
  if (!iso) return '記録なし';
  const sec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 60) return `${sec}秒前`;
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return `${Math.floor(sec / 86400)}日${Math.floor((sec % 86400) / 3600)}時間前`;
}

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいて「最新化」ボタンで再取得してください。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

// 内部の処理名（task_type）を、画面表示用の日本語に変換する。未知の処理はそのまま出す
const TASK_TYPE_LABEL: Record<string, string> = {
  dict_synthesizer: '辞典への反映（合成）',
  youtube_channel_monitor: 'YouTube新着チェック（巡回）',
  hud_heartbeat: '試合中画面表示（HUD）の生存確認',
  youtube_queue: '動画解析',
};
const taskTypeLabel = (t: string) => TASK_TYPE_LABEL[t] || 'その他の自動処理';

export default function WorkerStatusPanel() {
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  // SPEC 69-223: 稼働状況は要約を常時表示し、詳細・遠隔操作は既定で閉じる（異常警告は要約側に常時出す）
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/youtube/worker-status');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取得に失敗しました');
      setData(json);
      setError('');
    } catch (e: any) {
      setError(userErrorMessage(e, '稼働状況の取得'));
    } finally {
      setLoading(false);
    }
  }, []);

  // 画面が表に出ている間だけ30秒おき
  useVisiblePolling(load, 30_000);

  const active = data?.worker.active;

  // ⚡ 失敗タスクの一括リトライ実行
  const handleRetryFailedTasks = async () => {
    if (!data?.tasks.failedTaskIds || data.tasks.failedTaskIds.length === 0) return;
    if (
      !confirm(
        `直近24時間に失敗した処理（${data.tasks.failedTaskIds.length}件）を、まとめて再実行待ちに戻しますか？\n（クラウド側の自動実行サービス（GitHub Actions）が起動して、順番に再実行します）`
      )
    ) {
      return;
    }
    setActionBusy('retry');
    setActionMessage(null);
    try {
      const res = await fetch('/api/admin/tasks/retry-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: data.tasks.failedTaskIds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '再実行に失敗しました');
      setActionMessage({
        text: `⚡ ${json.retried}件の処理を再実行待ちに戻しました${json.dispatched ? '（クラウド側の自動実行（GitHub Actions）を起動済み）' : ''}`,
        type: 'success',
      });
      await load();
    } catch (err: any) {
      setActionMessage({ text: userErrorMessage(err, '失敗した処理の再実行依頼'), type: 'error' });
    } finally {
      setActionBusy(null);
    }
  };

  // 🚀 タスクの手動トリガー実行（YouTube巡回・辞典合成等）
  const handleTriggerTask = async (taskType: string, label: string) => {
    const detail =
      taskType === 'dict_synthesizer'
        ? '集めた知見を各チャンピオンの教本へまとめて反映します。'
        : '監視中チャンネルの新着動画を確認し、解析待ちリスト（キュー）へ追加します。';
    if (!confirm(`${label}を実行しますか？（${detail}）`)) return;
    setActionBusy(taskType);
    setActionMessage(null);
    try {
      const res = await fetch('/api/admin/tasks/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_type: taskType }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `${label}の実行に失敗しました`);
      setActionMessage({ text: `🚀 ${json.message || `${label}を起動しました`}`, type: 'success' });
      await load();
    } catch (err: any) {
      setActionMessage({ text: userErrorMessage(err, `${label}の実行依頼`), type: 'error' });
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 transition shadow-lg ${
      !data ? 'bg-zinc-900/80 border-zinc-800' : active ? 'bg-zinc-900/90 border-emerald-800/60 shadow-emerald-950/20' : 'bg-rose-950/20 border-rose-800/60'
    }`}>
      {/* ヘッダー部（要約）: 実測値だけを1〜2行で常時表示する（SPEC 69-223/225） */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-white">自動処理の稼働状況（実測）</h3>
            <p className="text-xs text-zinc-300 mt-0.5">
              {!data
                ? error
                  ? '稼働状況を取得できていません（下のエラーを参照してください）'
                  : '稼働状況を取得中…'
                : `動画解析（PCの解析プログラム）: ${data.worker.lastHeartbeat ? `最終応答 ${ago(data.worker.lastHeartbeat)}` : '応答の記録なし'}（${active ? '応答あり' : '応答なし'}）／解析待ち ${data.videos.pending}件／直近24時間 完了${data.videos.completed24h}件・失敗${data.tasks.failed24h}件`}
            </p>
            {data?.videos.processing && (
              <p className="text-xs text-amber-300 mt-0.5 truncate">🎬 解析中: {data.videos.processing.title}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={load}
            disabled={loading}
            className="whitespace-nowrap px-3 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-sm text-zinc-300 hover:text-white flex items-center gap-2 cursor-pointer disabled:opacity-50 transition shadow-xs min-h-[44px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">最新化</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="whitespace-nowrap px-3 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-sm font-bold text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer transition min-h-[44px]"
          >
            {expanded ? '詳細を閉じる' : '詳細・遠隔操作を開く'}
            <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* 異常警告は折りたたみの中に入れず常時表示する */}
      {data && !active && (
        <p className="text-sm font-bold text-rose-200 bg-rose-950/50 p-3.5 rounded-xl border border-rose-700/70 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            動画解析プログラムから2分以上応答がありません（最終応答: {data.worker.lastHeartbeat ? `${ago(data.worker.lastHeartbeat)}・${timeLabel(data.worker.lastHeartbeat)}` : '記録なし'}）。
            解析待ちの動画は進みません。PC側の解析プログラムが起動しているか確認してください。
          </span>
        </p>
      )}
      {data && data.tasks.failed24h > 0 && (
        <p className="text-sm font-bold text-amber-200 bg-amber-950/40 p-3.5 rounded-xl border border-amber-700/60 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            直近24時間に失敗した自動処理が{data.tasks.failed24h}件あります。「詳細・遠隔操作を開く」から、まとめて再試行できます。
          </span>
        </p>
      )}

      {error && <p className="text-sm text-rose-400 bg-rose-950/40 p-3.5 rounded-xl border border-rose-800/60">{error}</p>}
      {actionMessage && (
        <div className={`p-4 rounded-xl border text-sm font-bold flex items-center gap-2 animate-in fade-in duration-150 ${
          actionMessage.type === 'success'
            ? 'bg-emerald-950/50 border-emerald-600/70 text-emerald-200'
            : 'bg-rose-950/50 border-rose-600/70 text-rose-200'
        }`}>
          {actionMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {data && expanded && (
        <>
          {/* 🚦 各デーモンの状態バッジグリッド（実測できるものだけ状態として出す） */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 1. Edge Worker */}
            <div className={`p-4 rounded-xl border flex items-center justify-between gap-2 ${
              active ? 'bg-emerald-950/25 border-emerald-800/50' : 'bg-rose-950/20 border-rose-800/50'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${active ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`} />
                <div className="min-w-0">
                  <div className="text-sm font-black text-zinc-100 truncate">動画解析（PCの解析プログラム）</div>
                  <div className={`text-xs font-bold ${active ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {data.worker.lastHeartbeat
                      ? `${active ? '応答あり' : '応答なし'}・最終応答 ${ago(data.worker.lastHeartbeat)}（${timeLabel(data.worker.lastHeartbeat)}）`
                      : '応答の記録なし'}
                  </div>
                  <div className="text-xs text-zinc-500">判定: 最終応答から2分以内を「応答あり」とします（応答は5秒おきに送られます）</div>
                </div>
              </div>
            </div>

            {/* 2. リプレイ道筋ワーカー */}
            <div className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-black text-zinc-100 truncate">リプレイ道筋の取り込み</div>
                  <div className="text-xs text-zinc-400">状態はこの画面では確認できません</div>
                </div>
              </div>
              <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            </div>

            {/* 3. 実戦HUDオーバーレイ */}
            <div className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-zinc-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-black text-zinc-100 truncate">試合中の画面表示（HUD）</div>
                  <div className="text-xs text-zinc-400">状態はこの画面では確認できません</div>
                </div>
              </div>
              <Gamepad2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            </div>
          </div>

          {/* ⚡ リアルタイム処理中ライブモニター（SPEC 56 高9追補: 2分超経過した古いhud_heartbeatはLIVE表示から除外） */}
          {(() => {
            const runningTask = data.tasks.running;
            const isStaleHudHeartbeat =
              runningTask?.task_type === 'hud_heartbeat' &&
              (!runningTask.created_at || Date.now() - new Date(runningTask.created_at).getTime() > 2 * 60 * 1000);
            const activeRunningTask = runningTask && !isStaleHudHeartbeat ? runningTask : null;
            if (!activeRunningTask && !data.videos.processing) return null;
            return (
            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/60 shadow-md shadow-amber-950/30 space-y-2 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-black text-amber-300">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>⚡ 現在実行中の処理</span>
                </div>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40">
                  実行中
                </span>
              </div>
              {data.videos.processing && (
                <div className="text-sm text-zinc-200 bg-zinc-950/70 p-3.5 rounded-lg border border-amber-800/40 space-y-1">
                  <div className="flex items-center justify-between text-xs text-zinc-400 font-bold">
                    <span>🎬 動画を解析中</span>
                    <span className="text-amber-400 font-mono text-xs">{ago(data.videos.processing.updated_at || null)} 開始</span>
                  </div>
                  <div className="font-bold text-white truncate">{data.videos.processing.title}</div>
                  {data.videos.processing.channel_name && (
                    <div className="text-xs text-zinc-400">📺 {data.videos.processing.channel_name}</div>
                  )}
                </div>
              )}
              {activeRunningTask && !data.videos.processing && (
                <div className="text-sm text-zinc-200 bg-zinc-950/70 p-3.5 rounded-lg border border-amber-800/40 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-amber-300">⚙️ {taskTypeLabel(activeRunningTask.task_type)}</span>
                  </div>
                  <span className="text-zinc-400 font-mono text-xs">{ago(activeRunningTask.created_at)} 経過</span>
                </div>
              )}
            </div>
            );
          })()}

          {/* 実測数値カード */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
              <div className="text-zinc-500 font-bold">解析待ちの動画</div>
              <div className="text-sm font-black text-amber-300 font-mono mt-0.5">{data.videos.pending} 件</div>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
              <div className="text-zinc-500 font-bold">直近24時間の完了</div>
              <div className="text-sm font-black text-white font-mono mt-0.5">{data.videos.completed24h} 件</div>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
              <div className="text-zinc-500 font-bold">最後の解析完了</div>
              <div className="text-sm font-black text-white mt-0.5">{ago(data.videos.lastCompletedAt)}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80">
              <div className="text-zinc-500 font-bold">直近24時間の失敗</div>
              <div className={`text-sm font-black font-mono mt-0.5 ${data.tasks.failed24h > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {data.tasks.failed24h} 件
              </div>
            </div>
          </div>

          {/* 🎮 スマホから呼べるクイック遠隔操作バー */}
          <div className="p-4 rounded-xl bg-zinc-950/90 border border-zinc-800/90 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-300">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>ワンタップ遠隔操作（クラウド側の自動実行と連携）:</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* ① 失敗タスクの一括リトライ（失敗がある時だけ目立つボタンとして出現） */}
              {data.tasks.failed24h > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailedTasks}
                  disabled={!!actionBusy}
                  className="px-3 py-2.5 rounded-lg bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white text-sm font-black flex items-center gap-2 cursor-pointer disabled:opacity-50 transition shadow-md shadow-rose-950/40 min-h-[44px]"
                  title="直近24時間で失敗した処理をまとめて再実行待ちに戻し、クラウド側の自動実行（GitHub Actions）を起動します"
                >
                  {actionBusy === 'retry' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  <span>⚡ 失敗した処理を一括再試行 ({data.tasks.failed24h}件)</span>
                </button>
              )}

              {/* ② YouTubeチャンネル新着監視の即時起動 */}
              <button
                type="button"
                onClick={() => handleTriggerTask('youtube_channel_monitor', 'YouTube新着チェック（巡回）')}
                disabled={!!actionBusy}
                className="px-3 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 transition shadow-xs min-h-[44px]"
                title="監視中チャンネルの新着動画を今すぐ確認して、解析待ちリスト（キュー）に追加します"
              >
                {actionBusy === 'youtube_channel_monitor' ? (
                  <Loader2 className="w-3.5 h-3.5 text-red-400 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 text-red-400" />
                )}
                <span>新着チェック（巡回）を実行</span>
              </button>

              {/* ③ 辞典合成の即時起動 */}
              <button
                type="button"
                onClick={() => handleTriggerTask('dict_synthesizer', '辞典への反映（合成）')}
                disabled={!!actionBusy}
                className="px-3 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 transition shadow-xs min-h-[44px]"
                title="集めた知見を各チャンピオンの教本へまとめて反映します"
              >
                {actionBusy === 'dict_synthesizer' ? (
                  <Loader2 className="w-3.5 h-3.5 text-purple-400 animate-spin" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5 text-purple-400" />
                )}
                <span>辞典への反映を実行</span>
              </button>
            </div>
          </div>

          {data.tasks.waiting.length > 0 && (
            <p className="text-xs text-zinc-400 bg-zinc-950/40 p-2 rounded-lg border border-zinc-800/60">
              実行待ちの処理（解析待ち動画とは別の、自動処理タスクの待ち行列） {data.tasks.waiting.length}件: {Array.from(new Set(data.tasks.waiting.map((t) => taskTypeLabel(t.task_type)))).join(' / ')}
            </p>
          )}

          {data.tasks.latestFailure && (
            <div className="text-xs text-rose-300 bg-rose-950/20 p-4 rounded-lg border border-rose-900/40">
              <p>
                最新の失敗（{ago(data.tasks.latestFailure.updated_at)}・{taskTypeLabel(data.tasks.latestFailure.task_type)}）:
                上の「失敗した処理を一括再試行」で再実行できます。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。
              </p>
              <details className="text-zinc-500">
                <summary className="cursor-pointer min-h-[44px] flex items-center">技術詳細を見る</summary>
                <p className="break-all">{data.tasks.latestFailure.error_message.split('\n').filter((l) => l.trim()).slice(-1)[0]}</p>
              </details>
            </div>
          )}

          <p className="text-xs text-zinc-500">
            表示の基準: この画面は表示中30秒おきに最新化します。動画解析の「応答あり／なし」は、PCの解析プログラムが5秒おきに送る応答の最終時刻から2分以内かどうかで判定します。「現在実行中の処理」では、2分以上前の試合中画面表示（HUD）の生存確認は古い記録として除きます。リプレイ道筋の取り込みと試合中の画面表示（HUD）は、この画面では状態を確認できません。
          </p>

          {/* 💡 操作ガイド（統合ランチャーへの誘導） */}
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 text-amber-300 font-bold">
              <Terminal className="w-4 h-4 shrink-0" />
              <span>PCのデスクトップにある起動用ファイル「👑 Sovereign 統合ランチャー.bat」で、自動処理プログラムをまとめて起動・停止できます</span>
            </div>
            <span className="text-xs text-zinc-400 font-mono">
              [1] 全起動 / [2] 全停止 / [3] 道筋取り込み
            </span>
          </div>
        </>
      )}
    </div>
  );
}
