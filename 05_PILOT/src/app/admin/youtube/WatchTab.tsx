'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, RefreshCw, ExternalLink, CheckCircle2, AlertTriangle, Power, Trash2, Radar, Inbox } from 'lucide-react';

interface WatchItem {
  id: string;
  name: string | null;
  handle?: string | null;
  url?: string | null;
  active: boolean;
  last_fetched_at: string | null;
}

interface ResolveTask {
  id: string;
  status: string;
  payload: { url?: string } | null;
  error_message: string | null;
  created_at: string;
}

const LABEL = { channel: 'チャンネル', playlist: 'プレイリスト' } as const;
const PLACEHOLDER = {
  channel: 'https://www.youtube.com/@ChannelName',
  playlist: 'https://www.youtube.com/playlist?list=...',
} as const;
const TASK_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '依頼済み（PC待ち）', cls: 'text-amber-300' },
  running: { label: '処理中', cls: 'text-teal-300' },
  completed: { label: '登録完了', cls: 'text-emerald-400' },
  failed: { label: '失敗（要確認）', cls: 'text-rose-400' },
};

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

export default function WatchTab({ kind }: { kind: 'channel' | 'playlist' }) {
  const label = LABEL[kind];
  const [items, setItems] = useState<WatchItem[]>([]);
  const [tasks, setTasks] = useState<ResolveTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // SPEC 66 #27: 失敗は自動で消さず「閉じる」まで残す。成功だけ一定時間で消す。
  const messageTimerRef = useRef<number | null>(null);
  const showMessage = (text: string, type: 'success' | 'error') => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage({ text, type });
    if (type === 'success') {
      messageTimerRef.current = window.setTimeout(() => setMessage(null), 6000);
    }
  };
  const closeMessage = () => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage(null);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/youtube/watch?kind=${kind}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取得に失敗しました');
      setItems(json.items || []);
      setTasks(json.recentTasks || []);
    } catch (e: any) {
      showMessage(userErrorMessage(e, '登録済み一覧の取得'), 'error');
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => { load(); }, [load]);

  const call = async (key: string, init: RequestInit, qs = '') => {
    setBusy(key);
    try {
      const res = await fetch(`/api/youtube/watch?kind=${kind}${qs}`, { headers: { 'Content-Type': 'application/json' }, ...init });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || '処理に失敗しました');
      showMessage(json.message || '完了しました', 'success');
      load();
    } catch (e: any) {
      showMessage(userErrorMessage(e, '操作'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const linkOf = (it: WatchItem) =>
    kind === 'channel' ? `https://www.youtube.com/channel/${it.id}` : it.url || `https://www.youtube.com/playlist?list=${it.id}`;

  return (
    <div className="space-y-4">
      {message && (
        <div className={`p-4 rounded-xl border text-sm font-semibold flex items-center gap-2 ${
          message.type === 'success' ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-400' : 'bg-rose-950/30 border-rose-800/60 text-rose-400'
        }`}>
          {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span className="break-words">{message.text}</span>
          <button type="button" onClick={closeMessage} aria-label="通知を閉じる" className="ml-auto shrink-0 px-2 py-1 rounded-lg border border-current/30 text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer">閉じる</button>
        </div>
      )}

      {kind === 'playlist' && (
        <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/30 space-y-2">
          <div className="text-sm font-bold text-amber-300 flex items-center gap-2">
            <Inbox className="w-4 h-4" /> 受け箱プレイリストの使い方
          </div>
          <ol className="text-xs text-zinc-300 space-y-1 list-decimal pl-4">
            <li>YouTubeで解析用のプレイリストを作ります。公開範囲は<b>「公開」か「限定公開」</b>にしてください（非公開は読み取れません）。</li>
            <li>そのプレイリストのURLを下に登録します（登録済みなら不要）。</li>
            <li>あとはPCでもスマホでも、YouTubeの「保存」でそのプレイリストに入れるだけです。1日3回（8時・14時・20時）の新着チェック（巡回）で解析待ちリスト（キュー）に追加されます。すぐ入れたいときは「今すぐ巡回」を押してください。</li>
          </ol>
          <p className="text-xs text-zinc-500">新着チェック（巡回）と解析は、PCで動く解析プログラムが行います。解析待ちリスト（キュー）に入った動画はプレイリストから外しても問題ありません（解析済みの記録が残るため二重に登録されません）。</p>
        </div>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); if (url.trim()) call('add', { method: 'POST', body: JSON.stringify({ url: url.trim() }) }).then(() => setUrl('')); }}
        className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2"
      >
        <div className="text-sm font-bold text-zinc-200">監視する{label}を追加</div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={PLACEHOLDER[kind]}
            className="flex-1 px-3 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
          />
          <button
            type="submit"
            disabled={busy !== null || !url.trim()}
            className="px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
          >
            <Plus className="w-3.5 h-3.5" /> 登録を依頼
          </button>
        </div>
        <p className="text-xs text-zinc-500">URLからチャンネルIDを特定する処理は、PCで動く解析プログラムが行います（PCが起動していないと進みません）。登録結果は下の「最近の登録依頼」に表示されます。</p>
      </form>

      {tasks.length > 0 && (
        <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
          <div className="text-xs font-bold text-zinc-300">最近の登録依頼</div>
          {tasks.map((t) => {
            const st = TASK_STATUS[t.status] || { label: '状態不明', cls: 'text-zinc-400' };
            return (
              <div key={t.id} className="text-xs flex flex-wrap gap-x-2">
                <span className="text-zinc-500">{new Date(t.created_at).toLocaleString('ja-JP')}</span>
                <span className={`font-bold ${st.cls}`}>{st.label}</span>
                <span className="text-zinc-400 break-all">{t.payload?.url}</span>
                {t.status === 'failed' && (
                  <span className="w-full text-rose-300">
                    登録に失敗しました。URLが正しいか、プレイリストが「公開」か「限定公開」になっているか確認して、もう一度依頼してください。
                    {t.error_message && (
                      <details className="text-zinc-500">
                        <summary className="cursor-pointer min-h-[44px] flex items-center">技術詳細を見る</summary>
                        <span className="break-all">{t.error_message.split('\n').slice(-1)[0].slice(0, 200)}</span>
                      </details>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-sm font-bold text-zinc-300">登録済みの{label}（{items.length}件）</span>
        <div className="flex items-center gap-3">
          <button
            onClick={() => call('scan', { method: 'POST', body: JSON.stringify({ action: 'scan' }) })}
            disabled={busy !== null}
            className="px-3 py-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
            title="チャンネルとプレイリストの新着を今すぐ確認して解析待ちリスト（キュー）へ追加します（通常は1日3回: 8時・14時・20時）"
          >
            <Radar className="w-3.5 h-3.5" /> 今すぐ巡回
          </button>
          <button onClick={load} disabled={loading} className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer min-h-[44px] min-w-[44px] px-3 py-2">
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> 更新
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {!loading && items.length === 0 && (
          <div className="py-8 px-4 text-center text-sm text-zinc-400 bg-zinc-900/40 border border-zinc-800 rounded-xl leading-relaxed">
            登録された{label}はありません。上の登録欄から追加すると、新着動画が自動で解析待ちに入ります。
          </div>
        )}
        {items.map((it) => (
          <div key={it.id} className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div className="min-w-0 space-y-1">
              <a href={linkOf(it)} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-zinc-200 hover:text-amber-400 flex items-center gap-2 min-h-[44px]">
                <span className="truncate">{it.name || it.id}</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
              </a>
              <div className="text-xs text-zinc-500 flex flex-wrap gap-x-2">
                {it.handle && <span>{it.handle}</span>}
                <span className="font-mono">{it.id}</span>
                <span>最終巡回: {it.last_fetched_at ? new Date(it.last_fetched_at).toLocaleString('ja-JP') : '未巡回'}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${
                it.active ? 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60' : 'bg-zinc-900 text-zinc-500 border-zinc-700'
              }`}>
                {it.active ? '監視中' : '停止中'}
              </span>
              <button
                onClick={() => call(`tg_${it.id}`, { method: 'PATCH', body: JSON.stringify({ id: it.id, active: !it.active }) })}
                disabled={busy !== null}
                className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                <Power className="w-3 h-3" /> {it.active ? '停止' : '再開'}
              </button>
              <button
                onClick={() => {
                  if (!confirm(`「${it.name || it.id}」の監視登録を解除しますか？（解析待ちに入った動画や記事は消えません）`)) return;
                  call(`rm_${it.id}`, { method: 'DELETE' }, `&id=${encodeURIComponent(it.id)}`);
                }}
                disabled={busy !== null}
                className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-rose-400 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                <Trash2 className="w-3 h-3" /> 解除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
