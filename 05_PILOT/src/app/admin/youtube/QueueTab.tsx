'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  Search, Plus, RefreshCw, RotateCcw, ExternalLink, CheckCircle2, AlertTriangle,
  Play, Sparkles, Pause, XCircle, ListVideo,
} from 'lucide-react';

interface QueueItem {
  id: string;
  title: string;
  channel_name?: string;
  url: string;
  status: string;
  priority?: 'high' | 'medium' | 'low';
  retry_count: number;
  /** UNIX秒（DBはbigint） */
  date_added: number | null;
  published_at?: string | null;
  articles?: { id: number | string; title: string; archived: boolean }[];
}

const PAGE_SIZE = 50;

// ワーカーの失敗理由はタイトル末尾に「[エラー: ...]」として追記されている。
// 過去の二重処理で複数積み重なっている行があるため、全部剥がして最後のものを理由として使う。
function parseTitleAndError(fullTitle: string): { title: string; errorMessage: string | null } {
  let title = fullTitle || '';
  let lastError: string | null = null;
  while (true) {
    const m = title.match(/^(.*?)\s*\[エラー:([^\]]*)\]\s*$/);
    if (!m) break;
    title = m[1];
    lastError = m[2].trim();
  }
  return { title, errorMessage: lastError };
}

const STATUS_META: Record<string, { label: string; cls: string; hint?: string }> = {
  pending: { label: '⏳ 解析待ち', cls: 'bg-amber-950/40 text-amber-300 border-amber-800/60', hint: 'PCで動く解析プログラムが順番に解析します（PCが起動していないと進みません）。' },
  processing: { label: '⚡ 解析中', cls: 'bg-teal-950/40 text-teal-300 border-teal-800/60' },
  completed: { label: '✅ 解析完了', cls: 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60' },
  on_hold: { label: '⏸️ 保留中', cls: 'bg-zinc-800 text-zinc-300 border-zinc-600', hint: '自動解析の対象外です。解除すると次回巡回で解析されます。' },
  error_generation: { label: '⚠️ AI要約の制限', cls: 'bg-amber-950/40 text-amber-300 border-amber-800/60', hint: 'AI要約サービス（Gemini）の利用上限による一時的な失敗です。時間をおいて再試行してください。' },
  error_no_transcript: { label: '🎙️ 字幕・音声なし', cls: 'bg-rose-950/30 text-rose-400 border-rose-800/60', hint: '字幕が無く、音声の文字起こし（Whisper）も失敗しました。自動では解析できないため、解析対象から外す（クローズ）ことを検討してください。' },
  failed: { label: '❌ 解析不可', cls: 'bg-rose-950/30 text-rose-400 border-rose-800/60', hint: '動画の削除・非公開・地域制限の可能性があります。解析対象から外す（クローズ）ことを推奨します。' },
  manually_closed: { label: '🔒 対象外（クローズ済み）', cls: 'bg-zinc-900 text-zinc-500 border-zinc-700', hint: '対応不可と判断して解析対象から外した記録です。監視で再び見つかっても解析待ちリスト（キュー）に戻りません。' },
};

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: '全件' },
  { key: 'pending', label: '解析待ち' },
  { key: 'errors', label: '失敗' },
  { key: 'on_hold', label: '保留' },
  { key: 'completed', label: '完了' },
  { key: 'manually_closed', label: '対象外（クローズ済み）' },
];

const PRIORITY_NEXT: Record<string, 'high' | 'medium' | 'low'> = { high: 'medium', medium: 'low', low: 'high' };
const PRIORITY_LABEL: Record<string, { label: string; cls: string }> = {
  high: { label: '優先: 高', cls: 'text-amber-300 border-amber-700/60 bg-amber-950/40' },
  medium: { label: '優先: 中', cls: 'text-zinc-300 border-zinc-700 bg-zinc-900' },
  low: { label: '優先: 低', cls: 'text-zinc-500 border-zinc-800 bg-zinc-950' },
};

const isErrorStatus = (s: string) => s === 'error_generation' || s === 'error_no_transcript' || s === 'failed';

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

// children は通常解析の入口（ブックマークレット）の折りたたみを、一覧の下の追加フォームの直下に差し込むための受け口（SPEC 69 §5.1）
export default function QueueTab({ children }: { children?: React.ReactNode }) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [channels, setChannels] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [filter, setFilter] = useState('all');
  const [channel, setChannel] = useState('');
  const [sort, setSort] = useState<'date_added' | 'published_at'>('date_added');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const [newUrl, setNewUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error'; link?: { url: string; label: string } } | null>(null);

  // SPEC 66 #27: 失敗は自動で消さず「閉じる」まで残す。成功だけ一定時間で消す。
  const messageTimerRef = useRef<number | null>(null);
  const showMessage = (text: string, type: 'success' | 'error', link?: { url: string; label: string }) => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage({ text, type, link });
    if (type === 'success') {
      messageTimerRef.current = window.setTimeout(() => setMessage(null), 8000);
    }
  };
  const closeMessage = () => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage(null);
  };

  const buildQuery = useCallback((offset: number, meta: boolean) => {
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), status: filter, sort });
    if (channel) qs.set('channel', channel);
    if (search) qs.set('q', search);
    if (meta) qs.set('meta', '1');
    return `/api/youtube/queue?${qs.toString()}`;
  }, [filter, channel, sort, search]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(buildQuery(0, true));
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '解析待ちリスト（キュー）の取得に失敗しました');
      setItems(json.items || []);
      setTotal(json.total || 0);
      if (json.counts) setCounts(json.counts);
      if (json.channels) setChannels(json.channels);
      setSelected(new Set());
    } catch (e: any) {
      showMessage(userErrorMessage(e, '解析待ちリスト（キュー）の取得'), 'error');
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await fetch(buildQuery(items.length, false));
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取得に失敗しました');
      setItems((prev) => [...prev, ...(json.items || [])]);
    } catch (e: any) {
      showMessage(userErrorMessage(e, '続きの読み込み'), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const callApi = async (key: string, init: RequestInit & { body?: string }, url = '/api/youtube/queue') => {
    setBusy(key);
    try {
      const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || '処理に失敗しました');
      return json;
    } catch (e: any) {
      showMessage(userErrorMessage(e, '操作'), 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setSubmitting(true);
    const json = await callApi('add', { method: 'POST', body: JSON.stringify({ url: newUrl.trim() }) });
    setSubmitting(false);
    if (json) {
      showMessage(json.message || '動画を解析待ちリスト（キュー）に登録しました', 'success');
      setNewUrl('');
      load(true);
    }
  };

  const setStatus = async (id: string, status: string, okText: string) => {
    const json = await callApi(`st_${id}`, { method: 'PATCH', body: JSON.stringify({ id, status, resetRetries: status === 'pending' }) });
    if (json) { showMessage(okText, 'success'); load(true); }
  };

  const cyclePriority = async (item: QueueItem) => {
    const next = PRIORITY_NEXT[item.priority || 'medium'];
    const json = await callApi(`pr_${item.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'set_priority', id: item.id, priority: next }) });
    if (json) setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, priority: next } : x)));
  };

  const retryAllErrors = async () => {
    const n = (counts.error_generation || 0) + (counts.error_no_transcript || 0) + (counts.failed || 0);
    if (!confirm(`失敗状態の動画（最大${n}件）を解析待ちに戻しますか？\n字幕も音声も取得できず諦めた動画は対象外です（個別の再試行ボタンで戻せます）。`)) return;
    const json = await callApi('retry_all', { method: 'PATCH', body: JSON.stringify({ action: 'retry_all_errors' }) });
    if (json) { showMessage(json.message, 'success'); load(true); }
  };

  const closeSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`選択した${selected.size}件を解析対象から外しますか（クローズ）？（記録は残り、監視で再登録されなくなります）`)) return;
    const json = await callApi('close', { method: 'PATCH', body: JSON.stringify({ action: 'close', ids: Array.from(selected) }) });
    if (json) { showMessage(json.message, 'success'); load(true); }
  };

  const closeToPlaylist = async (ids: string[]) => {
    if (ids.length === 0) return;
    const isMultiple = ids.length > 1;
    const confirmMsg = isMultiple
      ? `選択した${ids.length}件の動画をYouTubeプレイリストへ追加し、解析待ちリスト（キュー）から外しますか（クローズ）？`
      : 'この動画をYouTubeプレイリストへ追加し、解析待ちリスト（キュー）から外しますか（クローズ）？';
    if (!confirm(confirmMsg)) return;

    const json = await callApi('close_to_playlist', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'close_to_playlist', ids }),
    });

    if (json) {
      if (json.urls && Array.isArray(json.urls) && json.urls.length > 0) {
        try {
          await navigator.clipboard.writeText(json.urls.join('\n'));
        } catch (_) {}
      }
      const playlistLink = json.playlistId
        ? { url: `https://www.youtube.com/playlist?list=${json.playlistId}`, label: 'YouTubeプレイリストを開く ↗' }
        : undefined;
      showMessage(json.message, 'success', playlistLink);
      if (isMultiple) setSelected(new Set());
      load(true);
    }
  };

  const toggleSelect = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const errorCount = (counts.error_generation || 0) + (counts.error_no_transcript || 0) + (counts.failed || 0);
  const countFor = (key: string) =>
    key === 'all' ? Object.values(counts).reduce((a, b) => a + b, 0) : key === 'errors' ? errorCount : counts[key] || 0;

  return (
    <div className="space-y-4">
      {message && (
        <div className={`p-4 rounded-xl border text-sm font-semibold flex items-center justify-between gap-3 ${
          message.type === 'success' ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-400' : 'bg-rose-950/30 border-rose-800/60 text-rose-400'
        }`}>
          <div className="flex items-center gap-2 min-w-0">
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span className="break-words">{message.text}</span>
          </div>
          {message.link && (
            <a
              href={message.link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 px-3 py-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-bold flex items-center gap-1 transition min-h-[44px]"
            >
              {message.link.label}
            </a>
          )}
          <button type="button" onClick={closeMessage} aria-label="通知を閉じる" className="shrink-0 px-2 py-1 rounded-lg border border-current/30 text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer">閉じる</button>
        </div>
      )}

      <div>
        <h2 className="text-sm font-black text-white">解析待ち一覧（キュー）</h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          解析待ちの順番リストです。状態の絞り込み、優先度の変更、失敗した動画の再試行や対象外（クローズ）ができます。
        </p>
      </div>

      {/* ステータス絞り込み */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`shrink-0 px-3 py-2.5 rounded-lg border text-sm font-bold cursor-pointer ${
              filter === f.key ? 'bg-amber-500/10 border-amber-500/60 text-white' : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white'
            } min-h-[44px] inline-flex items-center justify-center`}
          >
            {f.label} <span className="font-mono text-zinc-400">{countFor(f.key)}</span>
          </button>
        ))}
      </div>

      {/* 検索・絞り込み・一括操作 */}
      <div className="flex flex-col lg:flex-row gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); }} className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="タイトル・チャンネル・動画IDで検索（Enter）"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
          />
        </form>
        <div className="flex flex-wrap gap-2">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="px-3 py-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800 text-sm text-zinc-200 max-w-[12rem] min-h-[44px]"
          >
            <option value="">全チャンネル</option>
            {channels.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as any)}
            className="px-3 py-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800 text-sm text-zinc-200 min-h-[44px]"
          >
            <option value="date_added">追加が新しい順</option>
            <option value="published_at">投稿が新しい順</option>
          </select>
          <button
            onClick={() => load()}
            disabled={loading}
            className="px-3 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-300 hover:bg-zinc-800 flex items-center gap-2 cursor-pointer min-h-[44px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> 更新
          </button>
          {errorCount > 0 && (
            <button
              onClick={retryAllErrors}
              disabled={busy !== null}
              className="px-3 py-2.5 rounded-lg bg-amber-950/40 border border-amber-800/60 text-sm font-bold text-amber-300 hover:bg-amber-950/70 flex items-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
            >
              <RotateCcw className="w-3.5 h-3.5" /> 失敗{errorCount}件を一括再試行
            </button>
          )}
          {selected.size > 0 && (
            <>
              <button
                onClick={() => closeToPlaylist(Array.from(selected))}
                disabled={busy !== null}
                className="px-3 py-2.5 rounded-lg bg-amber-950/60 border border-amber-700/60 text-sm font-bold text-amber-300 hover:bg-amber-900/60 flex items-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
                title="選択した動画をYouTube手動確認用プレイリストへ追加して、解析対象から外します（クローズ）"
              >
                <ListVideo className="w-3.5 h-3.5" /> 選択した{selected.size}件をプレイリストへ送る
              </button>
              <button
                onClick={closeSelected}
                disabled={busy !== null}
                className="px-3 py-2.5 rounded-lg bg-rose-950/30 border border-rose-800/60 text-sm font-bold text-rose-400 hover:bg-rose-950/60 flex items-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                <XCircle className="w-3.5 h-3.5" /> 選択した{selected.size}件を対象外にする
              </button>
            </>
          )}
        </div>
      </div>

      {/* 一覧 */}
      <div className="space-y-2">
        {items.length > 0 && (
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-900/60 border border-zinc-800 text-sm">
            <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none min-h-[44px]">
              <input
                type="checkbox"
                className="accent-amber-500 w-5 h-5 cursor-pointer"
                checked={selected.size === items.length && items.length > 0}
                onChange={() => setSelected(selected.size === items.length ? new Set() : new Set(items.map((i) => i.id)))}
              />
              <span className="font-bold">表示中を全選択（{selected.size}/{items.length}）</span>
            </label>
            {selected.size > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => closeToPlaylist(Array.from(selected))}
                  disabled={busy !== null}
                  className="px-3 py-2.5 rounded-lg bg-amber-950/60 border border-amber-700/60 text-xs font-bold text-amber-300 hover:bg-amber-900/60 flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                  title="選択した動画をYouTube手動確認用プレイリストへ追加して、解析対象から外します（クローズ）"
                >
                  <ListVideo className="w-3 h-3" /> プレイリストへ送る ({selected.size})
                </button>
                <button
                  type="button"
                  onClick={closeSelected}
                  disabled={busy !== null}
                  className="px-3 py-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs font-bold text-rose-400 hover:bg-rose-950/70 flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                >
                  <XCircle className="w-3 h-3" /> 一括で対象外にする ({selected.size})
                </button>
              </div>
            )}
          </div>
        )}
        {loading ? (
          <div className="py-12 text-center text-zinc-500 text-sm">解析待ちリスト（キュー）を取得中...</div>
        ) : items.length === 0 ? (
          <div className="py-10 px-4 text-center text-zinc-400 text-sm bg-zinc-900/40 border border-zinc-800 rounded-xl leading-relaxed">
            対象の動画はありません。一覧の下の「通常解析」の登録欄にYouTubeのURLを入れて解析待ちに追加するか、状態の絞り込みを「全件」に戻してください。
          </div>
        ) : (
          items.map((item) => {
            const { title, errorMessage } = parseTitleAndError(item.title);
            const meta = STATUS_META[item.status] || { label: '状態不明', cls: 'bg-zinc-900 text-zinc-400 border-zinc-700', hint: '状態を確認できませんでした。「最新化」で再取得してください。' };
            const pr = PRIORITY_LABEL[item.priority || 'medium'];
            const retryLimit = item.status === 'error_no_transcript' ? 3 : 5;
            const closable = item.status !== 'manually_closed' && item.status !== 'completed';
            return (
              <div key={item.id} className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-2">
                <div className="flex items-start gap-3">
                  {closable ? (
                    <input
                      type="checkbox"
                      checked={selected.has(item.id)}
                      onChange={() => toggleSelect(item.id)}
                      className="w-5 h-5 mt-1 accent-amber-500 shrink-0 cursor-pointer"
                      aria-label="選択"
                    />
                  ) : <span className="w-[13px] shrink-0" />}

                  {/* YouTube サムネイル（CDN直接参照・コスト完全ゼロ） */}
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="relative shrink-0 w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 group block min-h-[44px]"
                    title="YouTubeで視聴"
                  >
                    <img
                      src={`https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`}
                      alt={title}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.includes('hqdefault')) {
                          target.src = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
                        }
                      }}
                    />
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Play className="w-5 h-5 text-white/90 drop-shadow fill-white/80" />
                    </div>
                  </a>

                  <div className="min-w-0 flex-1 space-y-1">
                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-bold text-sm text-zinc-200 hover:text-amber-400 flex items-start gap-2 min-h-[44px]">
                      <span className="break-words">{title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-60" />
                    </a>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                      <span className={`px-2 py-0.5 rounded-md border font-bold ${meta.cls}`} title={meta.hint}>{meta.label}</span>
                      <button onClick={() => cyclePriority(item)} disabled={busy !== null} className={`px-3 py-2.5 rounded-md border font-bold cursor-pointer ${pr.cls} min-h-[44px] inline-flex items-center justify-center`} title="クリックで優先度を変更">
                        {pr.label}
                      </button>
                      {item.channel_name && <span className="text-zinc-400">{item.channel_name}</span>}
                      {item.retry_count > 0 && item.status !== 'completed' && (
                        <span className="text-amber-400">再試行 {item.retry_count}/{retryLimit}</span>
                      )}
                      <span>追加 {item.date_added ? new Date(Number(item.date_added) * 1000).toLocaleDateString('ja-JP') : '-'}</span>
                      {item.published_at && <span>投稿 {item.published_at}</span>}
                    </div>
                  </div>
                </div>

                {(isErrorStatus(item.status) || errorMessage) && item.status !== 'completed' && (
                  <div className="ml-6 p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs space-y-1">
                    {meta.hint && <p className="text-zinc-300">💡 {meta.hint}</p>}
                    {!meta.hint && <p className="text-zinc-300">💡 解析に失敗しました。「再試行」で解析待ちに戻すか、不要なら解析対象から外してください。</p>}
                    {errorMessage && (
                      <details className="text-zinc-500">
                        <summary className="cursor-pointer min-h-[44px] flex items-center">技術詳細を見る</summary>
                        <p className="break-all">最後のエラー: {errorMessage}</p>
                      </details>
                    )}
                  </div>
                )}

                <div className="ml-6 flex flex-wrap items-center gap-2">
                  {item.status === 'completed' && (
                    <>
                      {item.articles && item.articles.length > 0 ? (
                        item.articles.map((a) => (
                          <Link
                            key={a.id}
                            href={`/library?id=${a.id}`}
                            title={a.archived ? `${a.title}（辞典/ガイドへ統合済み）` : a.title}
                            className={`px-3 py-2.5 rounded-md text-xs font-bold flex items-center gap-1 border max-w-[280px] truncate transition ${
                              a.archived
                                ? 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                                : 'bg-amber-950/40 text-amber-300 border-amber-800/60 hover:bg-amber-900/40'
                            } min-h-[44px]`}
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span className="truncate">{a.archived ? '統合済: ' : ''}{a.title}</span>
                          </Link>
                        ))
                      ) : (
                        <Link
                          href={`/library?src=${encodeURIComponent(item.url)}`}
                          className="px-3 py-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold flex items-center gap-1 min-h-[44px]"
                        >
                          <Sparkles className="w-3 h-3" /> 記事を見る
                        </Link>
                      )}
                    </>
                  )}
                  {(isErrorStatus(item.status) || item.status === 'manually_closed') && (
                    <button
                      onClick={() => setStatus(item.id, 'pending', '解析待ちに戻しました')}
                      disabled={busy !== null}
                      className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <RotateCcw className="w-3 h-3" /> 再試行
                    </button>
                  )}
                  {(item.status === 'pending' || isErrorStatus(item.status)) && (
                    <button
                      onClick={() => setStatus(item.id, 'on_hold', '保留にしました（自動解析の対象外）')}
                      disabled={busy !== null}
                      className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <Pause className="w-3 h-3" /> 保留
                    </button>
                  )}
                  {item.status === 'on_hold' && (
                    <button
                      onClick={() => setStatus(item.id, 'pending', '保留を解除しました')}
                      disabled={busy !== null}
                      className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-teal-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                    >
                      <Play className="w-3 h-3" /> 保留を解除
                    </button>
                  )}
                  {closable && (
                    <>
                      <button
                        onClick={() => closeToPlaylist([item.id])}
                        disabled={busy !== null}
                        className="px-3 py-2.5 rounded-md bg-amber-950/40 border border-amber-800/60 text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 hover:bg-amber-900/50 min-h-[44px]"
                        title="YouTubeの確認用プレイリストへ追加して、解析対象から外します（クローズ）"
                      >
                        <ListVideo className="w-3 h-3" /> プレイリストへ送る
                      </button>
                      <button
                        onClick={async () => {
                          if (!confirm('この動画を解析対象から外しますか（クローズ）？（記録は残り、監視で再登録されなくなります）')) return;
                          const json = await callApi(`cl_${item.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'close', ids: [item.id] }) });
                          if (json) { showMessage('解析対象から外しました（クローズ）', 'success'); load(true); }
                        }}
                        disabled={busy !== null}
                        className="px-3 py-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-rose-400 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                      >
                        <XCircle className="w-3 h-3" /> 対象外にする
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {!loading && items.length < total && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="w-full py-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {loadingMore ? '読み込み中...' : `さらに表示（${items.length} / ${total}件）`}
        </button>
      )}

      {/* SPEC 69-224 / §5.1: 通常解析の入口は解析待ち一覧の下に置く */}
      {/* SPEC 69-224: 入口の3分類のうち「通常解析」 */}
      <div>
        <h2 className="text-sm font-black text-white">通常解析（1本ずつ入れる）</h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          YouTubeのURLを1本ずつ登録すると解析待ち（キュー）に入り、PCで動く解析プログラムが順番に処理します（PCが起動していないと進みません）。ブックマークレットから入れても同じ解析待ちに入ります。
        </p>
      </div>

      {/* 追加フォーム */}
      <form onSubmit={handleAdd} className="p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          placeholder="YouTube URL（通常・Shorts・ライブ・youtu.be に対応）"
          value={newUrl}
          onChange={(e) => setNewUrl(e.target.value)}
          className="flex-1 px-3 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
        />
        <button
          type="submit"
          disabled={submitting || !newUrl.trim()}
          className="px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
        >
          {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          解析待ちに追加（キュー）
        </button>
      </form>

      {children}
    </div>
  );
}
