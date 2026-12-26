'use client';

import React, { useState } from 'react';
import { Scissors, CheckCircle2, AlertTriangle, RefreshCw, X, Shield, BookOpen, Compass, Tag, ExternalLink, Swords, Clock } from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';
import { LANE_OPTIONS, type LaneKey } from './types';
import type { DecomposedInsight } from '@/lib/knowledgeDecompose';

// 本文冒頭の強制プレフィックス（> 📺 **元動画・親記事**: ...）を除去するサニタイズ
const cleanDecomposedContent = (text: string) => {
  if (!text) return '';
  return text.replace(/^>\s*📺\s*\*\*元動画・親記事\*\*:.*?\n+---\n+/s, '').trim();
};

interface DecomposeModalProps {
  parentTitle: string;
  parentId: number;
  sourceUrl?: string | null;
  loading: boolean;
  insights: DecomposedInsight[];
  error: string | null;
  busy: boolean;
  onClose: () => void;
  onSave: (selectedInsights: DecomposedInsight[]) => void;
  onRetry: () => void;
}

export default function DecomposeModal({
  parentTitle,
  parentId,
  sourceUrl,
  loading,
  insights: initialInsights,
  error,
  busy,
  onClose,
  onSave,
  onRetry,
}: DecomposeModalProps) {
  const [items, setItems] = useState<DecomposedInsight[]>(() => 
    initialInsights.map(i => ({ ...i, content: cleanDecomposedContent(i.content) }))
  );

  // 初期インサイトが親から渡されたときに更新
  React.useEffect(() => {
    setItems(initialInsights.map(i => ({ ...i, content: cleanDecomposedContent(i.content) })));
  }, [initialInsights]);

  const toggleSelect = (index: number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, selected: !item.selected } : item))
    );
  };

  const toggleAll = (select: boolean) => {
    setItems((prev) => prev.map((item) => ({ ...item, selected: select })));
  };

  const updateItem = (index: number, patch: Partial<DecomposedInsight>) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  };

  const selectedCount = items.filter((i) => i.selected).length;

  // SPEC 68 #216: 直接統合の前に、対象件数・統合先・戻せるかどうかを確認表示する。
  // 実態: 手動分解（decompose_save）は自動承認タグが付かず「最近の自動承認履歴」に載らないため、
  // この画面から取り消す導線はない。対面DBへの追記も記事IDに紐付かず戻らない。
  // チャンピオン未特定の知見は教本へ統合されず、分割知見として保存されるだけ。
  const handleConfirmSave = () => {
    const selected = items.filter((i) => i.selected);
    if (busy || loading || selected.length === 0) return;
    const lines = selected.map((i) => {
      const dest = i.champion && i.champion !== 'Unknown'
        ? `${i.championNameJa || i.champion}の教本${i.enemyChampion ? `＋対面DB（vs ${i.enemyChampionNameJa || i.enemyChampion}）` : ''}`
        : '教本統合先なし（分割知見として保存のみ）';
      return `・「${i.title}」→ ${dest}`;
    });
    const unselectedCount = items.length - selected.length;
    const ok = confirm(
      `選択した${selected.length}件を、未承認リストを挟まず直接統合しますか？\n\n`
      + `${lines.join('\n')}\n\n`
      + (unselectedCount > 0 ? `未選択の${unselectedCount}件は統合されません。\n` : '')
      + '品質基準に満たない知見は除外される場合があります。\n'
      + `元記事「${parentTitle}」は完了扱いになります。\n\n`
      + '※実行後はこの画面から戻せません（自動承認履歴にも載りません）。対面DBへの追記も戻りません。'
    );
    if (ok) onSave(selected);
  };

  // キーボードショートカット対応 (Esc: 閉じる, Ctrl+Enter: 即時統合, Space: 全選択トグル)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toUpperCase();
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      // Ctrl + Enter または Cmd + Enter で即時教本統合
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!busy && !loading && selectedCount > 0) {
          handleConfirmSave();
        }
        return;
      }

      // 入力フォームフォーカス中でない時の Space で全選択/全解除トグル
      if (!isInput && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        const allSelected = items.length > 0 && items.every((i) => i.selected);
        toggleAll(!allSelected);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, loading, items, selectedCount, onClose, onSave, parentTitle]);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150">
      <div className="bg-[#141418] border border-zinc-700/80 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden font-sans">
        {/* ヘッダー */}
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Scissors className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-2">
                <span>✂️ 複数チャンピオンへの攻略メモの分解 ＆ 教本直接統合</span>
                <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-amber-400 font-mono">
                  ID: {parentId}
                </span>
              </h2>
              <p className="text-xs text-zinc-400 truncate max-w-xl">
                元記事: {parentTitle}（登録すると未承認リストを挟まず各教本へ直接統合されます）
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-white text-sm font-bold p-1 cursor-pointer min-h-[44px]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* コンテンツエリア */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {error && (
            <div className={`p-3.5 rounded-xl border text-xs flex items-start gap-3 shadow-md ${
              error.includes('⏳') || error.includes('無料枠') || error.includes('429')
                ? 'bg-amber-950/80 border-amber-600/80 text-amber-200'
                : 'bg-rose-950/80 border-rose-600 text-rose-200'
            }`}>
              {error.includes('⏳') || error.includes('無料枠') || error.includes('429') ? (
                <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 animate-pulse" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <div className="font-bold text-[13px] leading-snug">
                  {error.includes('⏳') ? 'APIの利用枠上限（待機中）' : '攻略メモの分解エラー'}
                </div>
                <div className="text-xs leading-relaxed opacity-90 whitespace-pre-wrap">
                  {error}
                </div>
              </div>
              <button
                onClick={onRetry}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-white text-xs font-bold shrink-0 transition-colors min-h-[44px]"
              >
                再試行
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
              <div className="text-sm font-bold text-zinc-200">
                Gemini AI が記事を精査し、チャンピオン別の知見へ分解中...
              </div>
              <p className="text-xs text-zinc-500">
                各チャンピオンのパッチ調整、スキル運用、立ち回り、アイテムビルドを抽出しています
              </p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-zinc-400">
              分解可能な知見が見つかりませんでした。
            </div>
          ) : (
            <div className="space-y-4">
              {/* 操作バー */}
              <div className="flex items-center justify-between p-2.5 bg-zinc-950/60 rounded-xl border border-zinc-800">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-zinc-300">
                    抽出された知見: <span className="text-amber-400">{items.length}件</span>（選択中: {selectedCount}件）
                  </span>
                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      onClick={() => toggleAll(true)}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer min-h-[44px]"
                    >
                      すべて選択
                    </button>
                    <button
                      onClick={() => toggleAll(false)}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 cursor-pointer min-h-[44px]"
                    >
                      全解除
                    </button>
                  </div>
                </div>
                <span className="text-xs text-zinc-500">
                  ※ 実行すると元記事を完了とし、選択した知見が未承認リストを挟まず各教本へ直接統合されます
                </span>
              </div>

              {/* カード一覧 */}
              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-xl border transition space-y-2.5 ${
                      item.selected
                        ? 'bg-zinc-950/80 border-amber-500/40'
                        : 'bg-zinc-950/30 border-zinc-800/80 opacity-60'
                    }`}
                  >
                    {/* カード上部 */}
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() => toggleSelect(idx)}
                        className="mt-1 accent-amber-500 shrink-0 cursor-pointer"
                      />

                      {/* チャンピオンアイコン */}
                      {item.champion && item.champion !== 'Unknown' ? (
                        <img
                          src={getChampIcon(item.champion)}
                          alt={item.champion}
                          className="w-10 h-10 rounded-xl object-cover border border-amber-500/40 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-400 shrink-0 font-bold text-xs">
                          <Compass className="w-5 h-5 text-emerald-400" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-zinc-100 text-xs">
                            {item.championNameJa || (item.champion !== 'Unknown' ? item.champion : '一般・マクロ')}
                          </span>
                          {item.champion !== 'Unknown' && (
                            <span className="text-xs text-zinc-500 font-mono">({item.champion})</span>
                          )}
                          <span className={`text-xs font-bold px-1.5 py-0.5 rounded border ${
                            item.scope === 'champion_specific'
                              ? 'bg-blue-950/60 text-blue-300 border-blue-800/60'
                              : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                          }`}>
                            {item.scope === 'champion_specific' ? 'チャンピオン個別' : 'レーン/メタ全般'}
                          </span>
                          {item.enemyChampion && (
                            <span className="text-xs font-bold px-1.5 py-0.5 rounded border bg-rose-950/60 text-rose-300 border-rose-800/60 flex items-center gap-1 shadow-sm">
                              <Swords className="w-2.5 h-2.5 text-rose-400" />
                              <span>vs {item.enemyChampionNameJa || item.enemyChampion}</span>
                            </span>
                          )}
                          <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">
                            {item.laneLabel || item.lane}
                          </span>
                        </div>

                        {/* タイトル入力欄 */}
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => updateItem(idx, { title: e.target.value })}
                          className="w-full px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-bold text-xs focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    {/* レーン設定 ＆ タグ ＆ 元動画リンク */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-zinc-800/60">
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-500 text-xs font-bold">推奨レーン:</span>
                          <select
                            value={item.lane}
                            onChange={(e) => updateItem(idx, { lane: e.target.value as LaneKey })}
                            className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs focus:outline-none min-h-[44px]"
                          >
                            {LANE_OPTIONS.map((l) => (
                              <option key={l.key} value={l.key}>{l.label}</option>
                            ))}
                          </select>
                        </div>

                        {/* 対面相手入力 */}
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-500 text-xs font-bold">対面相手:</span>
                          <input
                            type="text"
                            value={item.enemyChampion || ''}
                            placeholder="なし (例: Poppy)"
                            onChange={(e) => updateItem(idx, { enemyChampion: e.target.value.trim() || undefined })}
                            className="w-28 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs focus:outline-none focus:border-rose-500"
                          />
                        </div>

                        <div className="flex items-center gap-1 text-xs text-zinc-400">
                          <Tag className="w-3 h-3 text-zinc-500" />
                          <span>{item.tags.join(', ')}</span>
                        </div>
                      </div>

                      {sourceUrl && (
                        <a
                          href={sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 font-medium bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 min-h-[44px]"
                        >
                          <ExternalLink className="w-2.5 h-2.5" /> 元動画を開く
                        </a>
                      )}
                    </div>

                    {/* 本文プレビュー / 編集（6〜7行でゆったり確認・編集可能に） */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-zinc-500 font-bold px-0.5">
                        <span>💡 抽出された戦術本文（直接編集可能）:</span>
                        <span>{item.content.length.toLocaleString()} 文字</span>
                      </div>
                      <textarea
                        value={item.content}
                        onChange={(e) => updateItem(idx, { content: e.target.value })}
                        rows={7}
                        placeholder="知見の本文がここに表示されます..."
                        className="w-full px-3 py-2 rounded-xl bg-zinc-900/90 border border-zinc-800 text-zinc-200 text-xs leading-relaxed font-mono focus:outline-none focus:border-amber-500/80 shadow-inner"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* フッター操作バー */}
        <div className="p-4 border-t border-zinc-800 bg-zinc-900/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs transition cursor-pointer min-h-[44px]"
            >
              キャンセル
            </button>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-zinc-500 font-mono">
              <span className="px-1.5 py-0.5 rounded bg-zinc-800/80 border border-zinc-700/50 text-zinc-400">Space</span>
              <span>全選択</span>
              <span className="text-zinc-600">・</span>
              <span className="px-1.5 py-0.5 rounded bg-zinc-800/80 border border-zinc-700/50 text-zinc-400">Ctrl+Enter</span>
              <span>即時統合</span>
              <span className="text-zinc-600">・</span>
              <span className="px-1.5 py-0.5 rounded bg-zinc-800/80 border border-zinc-700/50 text-zinc-400">Esc</span>
              <span>閉じる</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleConfirmSave}
              disabled={busy || loading || selectedCount === 0}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white font-black text-xs transition cursor-pointer flex items-center gap-1.5 shadow-md disabled:opacity-50 min-h-[44px]"
            >
              {busy ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>教本へ統合中...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>⚡ 選択した {selectedCount} 件を教本へ直接承認・統合する</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
