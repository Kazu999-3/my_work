'use client';

import { useState, useCallback, useEffect } from 'react';
import { Bot, ExternalLink, Loader2, RefreshCw, RotateCcw, Undo2 } from 'lucide-react';

interface RecentAutoItem {
  id: number;
  title: string;
  champion: string;
  championNameJa: string;
  source_url: string | null;
  created_at: string;
  revisionCount: number;
}

export default function RecentAutoApprovedPanel({
  refreshSignal,
  onRolledBack,
  onNotify,
}: {
  refreshSignal: number;
  onRolledBack: () => void;
  onNotify: (text: string, type: 'success' | 'error') => void;
}) {
  const [items, setItems] = useState<RecentAutoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  // SPEC 63: 直近一覧に載らない自動承認記事をIDで引いて取り消す
  const [searchId, setSearchId] = useState('');
  const [searching, setSearching] = useState(false);

  const loadRecent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/knowledge/review?mode=recent_auto&limit=30&t=${Date.now()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '自動承認履歴の取得に失敗しました');
      setItems(Array.isArray(json.items) ? json.items : []);
      setLoadedOnce(true);
    } catch (e: any) {
      onNotify('自動承認履歴の取得に失敗しました。時間をおいて「更新」ボタンで再取得してください。', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadRecent();
  }, [loadRecent, refreshSignal]);

  const handleSearchById = async () => {
    const id = Number(searchId.trim());
    if (!Number.isFinite(id) || id <= 0) {
      onNotify('記事IDを数字で入力してください（例: 40489）', 'error');
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/knowledge/review?mode=recent_auto&id=${id}&t=${Date.now()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '検索に失敗しました');
      const found = Array.isArray(json.items) ? json.items[0] : null;
      if (!found) {
        onNotify(`#${id} は自動承認済み記事として見つかりませんでした（未承認・取り消し済みの可能性があります）`, 'error');
        return;
      }
      // 検索結果を一覧の先頭に出し、既存の取り消しボタンで操作できるようにする
      setItems((prev) => [found, ...prev.filter((x) => x.id !== found.id)]);
    } catch (e: any) {
      onNotify('ID検索に失敗しました。時間をおいてもう一度お試しください。', 'error');
    } finally {
      setSearching(false);
    }
  };

  const handleRollback = async (item: RecentAutoItem, nextStatus: 'rejected' | 'pending') => {
    const label = nextStatus === 'rejected' ? '取り消して不採用にする' : '取り消して未承認一覧へ戻す';
    if (!confirm(`「${item.title}」の自動統合を取り消し、${label}でよろしいですか？\n（教本・辞典の変更前テキストが復元されます）`)) {
      return;
    }
    setBusyId(item.id);
    try {
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rollback_auto', id: item.id, nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取り消しに失敗しました');
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      onNotify(json.message || '自動統合を取り消しました', 'success');
      onRolledBack();
    } catch (e: any) {
      onNotify('取り消しに失敗しました。時間をおいてもう一度お試しください。繰り返す場合はページを再読み込みしてください。', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <details className="rounded-xl border border-emerald-800/50 bg-emerald-950/15 px-3.5 py-2.5">
      <summary className="cursor-pointer text-xs font-bold text-emerald-300 hover:text-emerald-200 select-none flex flex-wrap items-center justify-between gap-2 min-h-[44px]">
        <span className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>最近の自動承認履歴（おかしな統合を1クリックで取り消す）</span>
          <span className="px-1.5 py-0.5 rounded bg-emerald-900/60 border border-emerald-700/60 font-mono text-xs text-emerald-200">
            {loadedOnce ? `${items.length}件` : '読込中'}
          </span>
        </span>
        <span className="text-xs font-normal text-zinc-400">
          毎日 06:17 JST 自動実行（単一チャンプ・800字以上・現行パッチ相当）
        </span>
      </summary>

      <div className="pt-3 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
          <span>
            教本・辞典への統合前テキストは自動保存されています。変な記事が混ざっていたら右のボタンで元に戻せます。
          </span>
          <button
            type="button"
            onClick={loadRecent}
            disabled={loading}
            className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-emerald-500/60 text-zinc-300 hover:text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 min-h-[44px]"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>更新</span>
          </button>
        </div>

        {/* SPEC 63: 直近一覧に載らない記事もIDで引いて取り消せるようにする */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
          <span>一覧にない記事はIDで検索:</span>
          <input
            type="number"
            inputMode="numeric"
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchById();
            }}
            placeholder="例: 40489"
            className="w-28 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 text-xs min-h-[44px]"
            aria-label="取り消したい記事のID"
          />
          <button
            type="button"
            onClick={handleSearchById}
            disabled={searching}
            className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-emerald-500/60 text-zinc-300 hover:text-white text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50 min-h-[44px]"
          >
            {searching ? '検索中...' : 'IDで検索'}
          </button>
        </div>

        {items.length === 0 ? (
          <div className="p-3 rounded-lg bg-zinc-950/50 border border-zinc-800 text-xs text-zinc-500 text-center">
            {loading ? '自動承認履歴を読み込み中...' : 'まだ自動承認された記事はありません'}
          </div>
        ) : (
          <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {items.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <li
                  key={item.id}
                  className="p-2 rounded-lg bg-zinc-950/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-700/60 text-emerald-300 text-xs font-bold">
                        🎯 {item.championNameJa}
                      </span>
                      <span className="font-bold text-zinc-100 truncate max-w-md" title={item.title}>
                        {item.title}
                      </span>
                      {item.source_url && (
                        <a
                          href={item.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-400 hover:text-amber-300 inline-flex items-center gap-0.5 text-xs min-h-[44px]"
                        >
                          <ExternalLink className="w-2.5 h-2.5" /> 元動画
                        </a>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500 flex items-center gap-2">
                      <span>ID: #{item.id}</span>
                      <span>登録: {new Date(item.created_at).toLocaleDateString('ja-JP')}</span>
                      <span>復元履歴: {item.revisionCount}件</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRollback(item, 'pending')}
                      className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-amber-500/70 text-zinc-300 hover:text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                      title="統合を取り消し、未承認一覧へ戻して手動確認します"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                      <span>未承認へ戻す</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRollback(item, 'rejected')}
                      className="px-2 py-1 rounded-lg bg-rose-950/60 border border-rose-800/70 hover:bg-rose-900/70 text-rose-300 hover:text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                      title="統合を取り消し、この記事を不採用にします"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Undo2 className="w-3 h-3" />}
                      <span>↩ 取り消して不採用</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </details>
  );
}
