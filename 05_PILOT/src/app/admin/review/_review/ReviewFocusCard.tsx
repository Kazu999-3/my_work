'use client';

import { useMemo, useState } from 'react';
import {
  Crown,
  ExternalLink,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  Scissors,
  SkipForward,
  SlidersHorizontal,
  Tv,
  XCircle,
  Zap,
  Compass,
} from 'lucide-react';
import { LANE_OPTIONS, type ItemEditState, type LaneKey, type ReviewItem } from './types';
import { partitionReadableFacts } from './factFilter';
import { canQuickApproveItem, resolveEffectiveChampion } from './reviewQuickHelpers';
import { extractArticleSummary, stripArticleChrome } from '@/lib/articleDensity';
import { detectChampionsFromText } from '@/lib/championDetector';
import { calculateFreshness } from '@/lib/patchFreshness';

interface ReviewFocusCardProps {
  item: ReviewItem;
  edit: ItemEditState;
  currentIndex: number;
  visibleCount: number;
  remainingTotal: number;
  busy: boolean;
  processingAction?: 'approving' | 'rejecting' | null;
  onEdit: (patch: Partial<ItemEditState>) => void;
  onApprove: () => void;
  onReject: () => void;
  onDefer: () => void;
  onPreview: () => void;
  onReanalyze?: () => void;
  onCompare?: () => void;
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-black text-zinc-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function renderFormattedArticle(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-zinc-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1.5" />;
        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} className="pt-2 text-sm font-black text-amber-400">
              {renderInlineBold(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="pt-2.5 pb-1 border-b border-zinc-800 text-sm font-black text-zinc-100">
              {renderInlineBold(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h3 key={idx} className="pt-2 text-base font-black text-zinc-100">
              {renderInlineBold(line.slice(2))}
            </h3>
          );
        }
        if (/^(?:[-*・•]\s+)/.test(line)) {
          return (
            <p key={idx} className="pl-3.5 relative">
              <span className="absolute left-0 text-amber-500 font-bold">・</span>
              {renderInlineBold(line.replace(/^(?:[-*・•]\s+)/, ''))}
            </p>
          );
        }
        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

/**
 * サクサク1枚モード用の集中審査カード。
 * 1件だけを大きく表示し、要点確認 → 却下[X] / 後回し[S] / 承認[A] でテンポよく回す。
 */
export default function ReviewFocusCard({
  item,
  edit,
  currentIndex,
  visibleCount,
  remainingTotal,
  busy,
  processingAction,
  onEdit,
  onApprove,
  onReject,
  onDefer,
  onPreview,
  onReanalyze,
  onCompare,
}: ReviewFocusCardProps) {
  const [showRoutingEditor, setShowRoutingEditor] = useState(false);
  const [expandBody, setExpandBody] = useState(false);

  const isDraft = item.reanalysis_of != null;
  const task = item.reanalysisTask;
  const taskActive = task && (task.status === 'pending' || task.status === 'running');
  const canReanalyze = !!onReanalyze && !item.is_atomic && /youtu/.test(item.source_url || '') && !taskActive;

  const summary = useMemo(() => extractArticleSummary(item.content), [item.content]);
  const cleanBody = useMemo(() => stripArticleChrome(item.content), [item.content]);
  const detected = useMemo(() => detectChampionsFromText(item.title, summary), [item.title, summary]);
  const freshness = useMemo(
    () => calculateFreshness(item.title, item.content, item.created_at),
    [item.title, item.content, item.created_at],
  );
  const { readable: readableFacts } = useMemo(
    () => partitionReadableFacts(item.analysis_meta?.facts),
    [item.analysis_meta?.facts],
  );

  const effectiveChampion = resolveEffectiveChampion(edit.champion, item.champion);
  const canApprove = canQuickApproveItem({
    isMultiChampion: item.isMultiChampion,
    editChampion: edit.champion,
    itemChampion: item.champion,
  });
  const needsChampionFix = !canApprove;
  const displayTargetChamp = effectiveChampion || item.currentChampNamesJa || item.detectedChampionsJa;

  return (
    <article
      data-review-card={item.id}
      className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-lg p-4 sm:p-6 space-y-4"
    >
      {processingAction && (
        <div className="absolute inset-0 z-30 bg-zinc-950/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2.5">
          <Loader2 className="w-7 h-7 text-amber-500 animate-spin" />
          <div className="text-sm font-black text-zinc-100">
            {processingAction === 'approving' ? '⚡ 承認統合を実行中...' : '🗑️ 却下を実行中...'}
          </div>
        </div>
      )}

      {/* 1. ヘッダー帯：進捗・鮮度・判定・元動画 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-xs font-black">
            {currentIndex + 1} / {visibleCount}件目（残り {remainingTotal}件）
          </span>

          {item.density?.triage === 'approve' && !freshness.isOldPatch && (
            <span className="px-2 py-0.5 rounded-full border border-emerald-500/60 bg-emerald-950/60 text-emerald-300 text-xs font-black inline-flex items-center gap-1">
              <Crown className="w-3 h-3" /> 即承認推奨
            </span>
          )}
          {item.density?.triage === 'check' && (
            <span className="px-2 py-0.5 rounded-full border border-amber-600/60 bg-amber-950/60 text-amber-300 text-xs font-bold">
              👀 要確認
            </span>
          )}
          {item.density?.triage === 'skip' && (
            <span className="px-2 py-0.5 rounded-full border border-rose-600/60 bg-rose-950/60 text-rose-300 text-xs font-bold">
              ⚠️ 見送り候補
            </span>
          )}

          <span
            className={`px-2 py-0.5 rounded-md border text-xs font-bold ${
              freshness.freshness === 'fresh'
                ? 'bg-emerald-950/50 border-emerald-600/60 text-emerald-300'
                : freshness.freshness === 'moderate'
                ? 'bg-amber-950/50 border-amber-600/60 text-amber-300'
                : 'bg-rose-950/50 border-rose-600/60 text-rose-300'
            }`}
          >
            {freshness.label} {freshness.estimatedPatch}
          </span>

          <span className="px-2 py-0.5 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 text-xs font-medium">
            {item.is_atomic ? '✂️ 分割知見' : item.isShortVideo ? '⚡ Shorts' : '🎬 通常動画'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isDraft && onCompare && (
            <button
              type="button"
              onClick={onCompare}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              🆚 元記事と比較
            </button>
          )}
          {item.source_url && (
            <a
              href={item.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-amber-400 hover:border-amber-500/50 text-xs font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" /> 元動画 ↗
            </a>
          )}
        </div>
      </div>

      {/* 2. タイトル＆メタ情報 */}
      <div className="space-y-1.5">
        <h2 className="text-base sm:text-lg font-black text-zinc-100 leading-snug break-words">
          {item.title}
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
          {item.channel && (
            <span className="inline-flex items-center gap-1 font-bold text-zinc-300">
              <Tv className="w-3.5 h-3.5 text-rose-500" />
              {item.channel}
            </span>
          )}
          <span className="font-mono">
            📚 {(item.char_count || item.content?.length || 0).toLocaleString()}文字
          </span>
          <span>登録: {new Date(item.created_at).toLocaleDateString('ja-JP')}</span>
        </div>
      </div>

      {/* 3. 統合先バー ＆ 未確定時の1タップ候補適用 */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-zinc-400 inline-flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-amber-500" /> 統合先:
            </span>
            {item.isMultiChampion ? (
              <span className="px-2 py-0.5 rounded-md font-bold bg-teal-950/60 border border-teal-500/50 text-teal-300">
                ✂️ 各チャンピオンへ自動分解
              </span>
            ) : displayTargetChamp ? (
              <span className="px-2 py-0.5 rounded-md font-bold bg-emerald-950/60 border border-emerald-500/50 text-emerald-300">
                🎯 {displayTargetChamp} 教本
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md font-bold bg-amber-950/60 border border-amber-500/60 text-amber-300">
                ❓ 対象チャンピオン未確定
              </span>
            )}
            {(edit.enemyChampion || item.enemyChampionJa) && (
              <span className="px-2 py-0.5 rounded-md font-bold bg-rose-950/60 border border-rose-500/50 text-rose-300">
                ⚔️ vs {edit.enemyChampion || item.enemyChampionJa}
              </span>
            )}
            {edit.includeLaneGuide && (
              <span className="px-2 py-0.5 rounded-md font-bold bg-blue-950/60 border border-blue-500/50 text-blue-300">
                🗺️ {edit.lane} レーン基本
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowRoutingEditor((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-bold text-zinc-300 hover:text-amber-400 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showRoutingEditor || needsChampionFix ? '編集を閉じる' : '統合先を変更'}</span>
          </button>
        </div>

        {(needsChampionFix || showRoutingEditor) && (
          <div className="pt-2 border-t border-zinc-800 space-y-2.5">
            {(detected.main || detected.enemy) && (
              <div className="flex flex-wrap items-center gap-2">
                {detected.main && edit.champion.trim() !== detected.main.id && (
                  <button
                    type="button"
                    onClick={() => onEdit({ champion: detected.main!.id })}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                  >
                    🎯 {detected.main.nameJa} を1タップ適用
                  </button>
                )}
                {detected.enemy && edit.enemyChampion.trim() !== detected.enemy.id && (
                  <button
                    type="button"
                    onClick={() => onEdit({ enemyChampion: detected.enemy!.id })}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                  >
                    ⚔️ 対面 {detected.enemy.nameJa} を適用
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-end gap-2.5 text-xs">
              <label className="flex flex-col gap-1 flex-1 min-w-[160px] text-zinc-400 font-bold">
                <span>対象チャンピオン</span>
                <input
                  list="roster-champions"
                  value={edit.champion}
                  onChange={(e) => onEdit({ champion: e.target.value })}
                  placeholder="例: ノクターン, シン・ジャオ"
                  className="px-2.5 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </label>
              <label className="flex flex-col gap-1 w-40 text-zinc-400 font-bold">
                <span>対面相手</span>
                <input
                  list="roster-champions"
                  value={edit.enemyChampion}
                  onChange={(e) => onEdit({ enemyChampion: e.target.value })}
                  placeholder="例: トリンダメア"
                  className="px-2.5 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </label>
              <label className="flex flex-col gap-1 w-32 text-zinc-400 font-bold">
                <span>レーン</span>
                <select
                  value={edit.lane}
                  onChange={(e) => onEdit({ lane: e.target.value as LaneKey })}
                  className="px-2 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  {LANE_OPTIONS.map((l) => (
                    <option key={l.key} value={l.key}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* 4. 要点ブロック（字幕事実最大5件）または解析本文全文 */}
      {readableFacts.length > 0 ? (
        <>
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-amber-300">
              <Lightbulb className="w-4 h-4 text-amber-500" />
              <span>要点（字幕から抽出・{readableFacts.length}件中 上位{Math.min(5, readableFacts.length)}件）</span>
            </div>
            <ul className="space-y-1.5 text-sm text-zinc-100">
              {readableFacts.slice(0, 5).map((f, idx) => (
                <li key={idx} className="flex items-start gap-2 leading-relaxed">
                  <span className="shrink-0 font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-zinc-900 border border-amber-500/40 text-amber-400 mt-0.5">
                    {f.ts || '•'}
                  </span>
                  <span>
                    {f.uncertain && <span className="text-rose-400 font-bold mr-1">[要確認]</span>}
                    {f.claim}
                    {f.numbers && <span className="ml-1.5 font-mono text-xs text-emerald-400">[{f.numbers}]</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <details className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5">
            <summary className="cursor-pointer text-xs font-bold text-zinc-300 hover:text-amber-400 select-none">
              📝 解析本文の全文を読む
            </summary>
            <div className="pt-2.5 max-h-[460px] overflow-y-auto pr-1">
              {renderFormattedArticle(cleanBody || item.content)}
            </div>
          </details>
        </>
      ) : (
        <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-zinc-300">📝 解析本文</span>
            <button
              type="button"
              onClick={() => setExpandBody((v) => !v)}
              className="text-xs font-bold text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              {expandBody ? 'スクロール枠に戻す' : '枠を広げて全文表示'}
            </button>
          </div>
          <div className={expandBody ? 'pr-1' : 'max-h-[460px] overflow-y-auto pr-1'}>
            {renderFormattedArticle(cleanBody || item.content)}
          </div>
        </div>
      )}

      {/* 6. 下部メインアクションバー（却下 / 後回し / 承認） */}
      <div className="pt-3 border-t border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onReject}
            disabled={busy}
            className="flex-1 sm:flex-none px-4 py-3 rounded-xl bg-rose-950/50 hover:bg-rose-600 hover:text-white border border-rose-500/50 text-rose-300 text-sm font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition min-h-[48px]"
          >
            <XCircle className="w-4 h-4" />
            <span>却下</span>
            <kbd className="text-xs font-mono opacity-80">[X]</kbd>
          </button>

          <button
            type="button"
            onClick={onDefer}
            disabled={busy || visibleCount <= 1}
            className="flex-1 sm:flex-none px-4 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition min-h-[48px]"
            title="今は判断せず末尾へ回す (S)"
          >
            <SkipForward className="w-4 h-4" />
            <span>後回し</span>
            <kbd className="text-xs font-mono opacity-80">[S]</kbd>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button
            type="button"
            onClick={onPreview}
            disabled={busy}
            className="px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>プレビュー [P]</span>
          </button>

          {canReanalyze && (
            <button
              type="button"
              onClick={onReanalyze}
              disabled={busy}
              className="px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-amber-500/50 text-zinc-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-500" />
              <span>再解析</span>
            </button>
          )}

          <button
            type="button"
            onClick={onApprove}
            disabled={busy || !canApprove}
            className="flex-1 sm:flex-none px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-md transition min-h-[48px]"
            title={
              !canApprove
                ? '対象チャンピオンを指定すると承認できます'
                : item.isMultiChampion
                ? '複数チャンプ記事を自動分解して教本へ統合 (A)'
                : '教本へ統合して承認 (A)'
            }
          >
            {item.isMultiChampion ? <Scissors className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
            <span>
              {!canApprove
                ? '統合先を指定してください'
                : item.isMultiChampion
                ? '自動分解して承認'
                : '承認（教本統合）'}
            </span>
            <kbd className="text-xs font-mono opacity-85">[A]</kbd>
          </button>
        </div>
      </div>
    </article>
  );
}
