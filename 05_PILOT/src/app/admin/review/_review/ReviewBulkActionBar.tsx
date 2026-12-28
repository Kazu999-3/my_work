'use client';

import type React from 'react';
import { CheckCircle2, HelpCircle, RotateCcw, X, XCircle } from 'lucide-react';
import type { ReviewItem } from './types';

interface ReviewBulkActionBarProps {
  items: ReviewItem[];
  selected: Set<number>;
  setSelected: React.Dispatch<React.SetStateAction<Set<number>>>;
  collapsedDetails: Set<number>;
  setCollapsedDetails: React.Dispatch<React.SetStateAction<Set<number>>>;
  showHelp: boolean;
  setShowHelp: React.Dispatch<React.SetStateAction<boolean>>;
  busy: boolean;
  onBatch: (action: 'approve' | 'reject') => void;
  onStartBatchReanalysis: () => void;
}

export default function ReviewBulkActionBar({
  items,
  selected,
  setSelected,
  collapsedDetails,
  setCollapsedDetails,
  showHelp,
  setShowHelp,
  busy,
  onBatch,
  onStartBatchReanalysis,
}: ReviewBulkActionBarProps) {
  if (items.length === 0) return null;

  const determinedItems = items.filter((i) => (!i.isLaneGeneral || !!i.detectedChampionsJa) && !i.isMultiChampion);
  const isAllDeterminedSelected = determinedItems.length > 0 && determinedItems.every((i) => selected.has(i.id));
  const allCollapsed = items.length > 0 && items.every((i) => collapsedDetails.has(i.id));

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-zinc-900/60 rounded-xl border border-zinc-800 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none min-h-[44px]">
          <input
            type="checkbox"
            className="w-5 h-5 accent-amber-500 cursor-pointer"
            checked={selected.size === items.length && items.length > 0}
            onChange={() => setSelected(selected.size === items.length ? new Set() : new Set(items.map((i) => i.id)))}
          />
          表示中を全選択（{selected.size}/{items.length}）
          <span className="text-xs text-zinc-500 ml-1">※重複は除外して表示</span>
        </label>

        {/* 🎯 チャンプ確定のみ全選択ボタン */}
        {determinedItems.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (isAllDeterminedSelected) {
                setSelected((prev) => {
                  const next = new Set(prev);
                  determinedItems.forEach((i) => next.delete(i.id));
                  return next;
                });
              } else {
                setSelected((prev) => {
                  const next = new Set(prev);
                  determinedItems.forEach((i) => next.add(i.id));
                  return next;
                });
              }
            }}
            className={`px-3 py-2.5 rounded-lg border text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
              isAllDeterminedSelected
                ? 'bg-emerald-500/20 border-emerald-500/80 text-emerald-300 shadow-xs'
                : 'bg-zinc-800/80 border-zinc-700 text-zinc-300 hover:text-white hover:border-emerald-500/50'
            } min-h-[44px]`}
            title="チャンピオンが1体特定できている安全な記事のみを一括選択"
          >
            <span>🎯 チャンプ確定のみ選択（{determinedItems.length}件）</span>
          </button>
        )}

        {/* カード一括開閉トグル */}
        <button
          type="button"
          onClick={() => setCollapsedDetails(allCollapsed ? new Set() : new Set(items.map((i) => i.id)))}
          className="px-3 py-2.5 rounded-lg border border-zinc-700 bg-zinc-800/80 hover:border-amber-500/60 text-zinc-300 hover:text-white text-xs font-bold transition cursor-pointer min-h-[44px] inline-flex items-center justify-center"
          title="表示中のカードの詳細を一括で開閉します"
        >
          {allCollapsed ? 'すべて展開' : 'すべて折りたたむ'}
        </button>

        {/* ℹ️ 操作ヘルプ＆凡例ボタン（常時表示を廃止しポップアップ化） */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowHelp((prev) => !prev)}
            className={`px-3 py-2.5 rounded-lg border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
              showHelp
                ? 'bg-amber-500/20 border-amber-500/70 text-amber-200'
                : 'bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
            } min-h-[44px]`}
            title="ショートカット操作と画面用語（選択中・分解・再解析）の凡例"
          >
            <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
            <span>操作ガイド & 凡例</span>
          </button>

          {showHelp && (
            <div className="absolute left-0 top-full mt-2 z-40 w-80 sm:w-96 p-4 rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl space-y-3 text-sm animate-in fade-in duration-100">
              <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800">
                <span className="font-bold text-white flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-amber-400" />
                  操作ガイド ＆ 凡例
                </span>
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  className="text-zinc-500 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] px-3 py-2 inline-flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* ショートカット */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-zinc-400 tracking-wider">キーボードショートカット</span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-amber-300">J / K</kbd><span>次 / 前のカード</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-cyan-300">Space</kbd><span>選択の切り替え</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-emerald-300">A</kbd><span>承認（統合）※確認あり</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-rose-300">X</kbd><span>却下 / 破棄</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-purple-300">D</kbd><span>知見の分解</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-200">P / Enter</kbd><span>プレビュー確認</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-amber-300">E</kbd><span>詳細・修正展開</span></div>
                  <div className="flex items-center gap-2"><kbd className="font-mono bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-400">Esc</kbd><span>小窓を閉じる</span></div>
                </div>
              </div>

              {/* 用語凡例 */}
              <div className="space-y-2 pt-1.5 border-t border-zinc-800 text-xs text-zinc-300">
                <span className="text-xs font-bold text-zinc-400 tracking-wider">用語・表示の凡例</span>
                <ul className="space-y-2 leading-relaxed">
                  <li>
                    <span className="font-bold text-amber-300 bg-amber-950/60 px-1 rounded mr-1">選択中（黄色枠）</span>
                    現在キーボード操作の対象になっているカードです。AやXキーで直接操作できます。
                  </li>
                  <li>
                    <span className="font-bold text-purple-300 bg-purple-950/60 px-1 rounded mr-1">分解 (D)</span>
                    複数チャンピオンが混在した動画から、チャンプ別の知見を個別分割して教本へ統合します。
                  </li>
                  <li>
                    <span className="font-bold text-amber-300 bg-amber-950/60 px-1 rounded mr-1">再解析</span>
                    動画字幕から事実・タイムスタンプ・数値をAIで再抽出し直します。
                  </li>
                  <li>
                    <span className="font-bold text-rose-300 bg-rose-950/60 px-1 rounded mr-1">却下 と 破棄</span>
                    「却下」は記事を不採用として一覧から削除。「破棄」は再解析の下書き版を取り消して元記事に戻します。
                  </li>
                  <li>
                    <span className="font-bold text-teal-300 bg-teal-950/60 px-1 rounded mr-1">教本・統合</span>
                    教本はチャンピオンごとの攻略まとめです。「統合」は、承認した知見をその教本やレーンガイドへ取り込むことです。
                  </li>
                  <li>
                    <span className="font-bold text-sky-300 bg-sky-950/60 px-1 rounded mr-1">まとめて自動承認</span>
                    安全基準（チャンピオンが1体に特定でき、800文字以上）を満たす記事だけを、まとめて自動で承認・統合します。
                  </li>
                  <li>
                    <span className="font-bold text-emerald-300 bg-emerald-950/60 px-1 rounded mr-1">👑 即承認推奨</span>
                    チャンピオンが1体に特定でき、800文字以上の情報量が多い記事で、安全にそのまま統合できます。
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => onBatch('approve')} disabled={busy} className="px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]">
            <CheckCircle2 className="w-3.5 h-3.5" /> 選択分を一括承認（複数チャンプは自動で分解）
          </button>
          <button
            onClick={onStartBatchReanalysis}
            disabled={busy}
            className="px-3 py-2.5 rounded-lg bg-amber-600/30 border border-amber-500/60 hover:bg-amber-600/50 text-amber-200 text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
            title="選択した記事のうち、YouTube動画の記事をまとめて再解析します"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" /> 選択分を一括再解析
          </button>
          <button onClick={() => onBatch('reject')} disabled={busy} className="px-3 py-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-400 text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]">
            <XCircle className="w-3.5 h-3.5" /> 選択分を却下
          </button>
        </div>
      )}
    </div>
  );
}
