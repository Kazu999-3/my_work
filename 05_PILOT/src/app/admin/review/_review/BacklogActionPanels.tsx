'use client';

import React, { useState } from 'react';
import { Zap, Archive, RotateCcw, X, Scissors } from 'lucide-react';

// SPEC 58: オートパス／自動アーカイブの dryRun 結果（件数・内訳・候補）を表示し、
// 確認後にだけ実行できるようにするパネル。実行そのものは page.tsx のハンドラが持つ。

export interface AutoPassPreview {
  totalEligible: number;
  passBreakdown: { pass1: number; pass2: number };
  championWriteBackCount: number;
  skippedReasons: Record<string, number>;
  multiCandidates: { id: number; title: string }[];
  topEligibleChampions: string[];
  sample: { id: number; title: string; champion: string; length: number; pass: number; championWriteBack: boolean }[];
  // SPEC 58 §3.7: 対象全件（実行するとどの記事がどのチャンプへ承認されるか）
  eligible?: { id: number; title: string; champion: string; length: number; pass: number; championWriteBack: boolean }[];
}

export interface AutoArchivePreview {
  totalEligible: number;
  minAgeDays: number;
  reasonBreakdown: { triageSkipOnly: number; oldPatchOnly: number; both: number; otherGame?: number };
  skippedReasons: Record<string, number>;
  sample: { id: number; title: string; ageDays: number; reasons: string[] }[];
  // SPEC 58 §3.7: 対象全件（どの記事がなぜアーカイブされるか）
  eligible?: { id: number; title: string; champion?: string; ageDays: number; reasons: string[] }[];
}

/** 直近の操作結果1行分（SPEC 58 §3.7: 消えないパネルに残す） */
export interface ActionResultLine {
  id?: number;
  title: string;
  detail?: string;
  tone?: 'success' | 'error' | 'warning' | 'neutral';
  children?: ChildInsightView[];
  skippedChildren?: SkippedChildView[];
}

export interface ChildInsightView {
  id?: number;
  title: string;
  champion: string;
  championNameJa?: string;
  enemyChampion?: string;
  enemyChampionNameJa?: string;
  lane?: string;
  content: string;
  length?: number;
}

export interface SkippedChildView {
  title: string;
  champion: string;
  championNameJa?: string;
  reason: string;
  length: number;
  excerpt: string;
}

const SKIPPED_REASON_LABELS: Record<string, string> = {
  superseded_or_deleted: '削除・旧版・分解済みタグ付き',
  has_reanalysis_draft: '再解析版がある元記事',
  reanalysis_in_progress: '再解析進行中',
  atomic_item: '分割知見',
  multi_champion_tag: '複数チャンピオン／ティアリストタグ',
  multiple_champions: 'チャンピオン欄が複数指定',
  unknown_champion: 'チャンピオン未特定（欄も本文検出も不可）',
  unresolved_champion: 'チャンピオン名を解決できない',
  triage_skip: '見送り候補（triage=skip）',
  thin_density: '内容が薄い可能性',
  too_short: '文字数不足（第二パス条件も未達）',
  old_patch: '旧パッチ',
  already_archived: 'アーカイブ済み',
  not_multi_champion: '複数チャンプ指定ではない（確定・未特定）',
  multi_champions_unidentified: '複数指定だが分解先を2体以上特定できない',
  other_game: '別ゲーム（TFT等）',
  not_old_enough: '作成90日以内',
  no_archive_reason: '古いが見送り候補でも旧パッチでもない',
  empty_row: '空データ',
  other: 'その他',
};

const ARCHIVE_REASON_LABELS: Record<string, string> = {
  triage_skip: '見送り候補',
  old_patch: '旧パッチ',
  other_game: '別ゲーム（TFT等）',
};

function SkippedReasonsList({ skippedReasons }: { skippedReasons: Record<string, number> }) {
  const entries = Object.entries(skippedReasons).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  return (
    <div className="text-xs text-zinc-400">
      <span className="font-bold text-zinc-300">対象外の内訳:</span>{' '}
      {entries.map(([key, count]) => `${SKIPPED_REASON_LABELS[key] || key} ${count}件`).join(' / ')}
    </div>
  );
}

function childChampionLabel(c: { champion: string; championNameJa?: string; enemyChampion?: string; enemyChampionNameJa?: string }): string {
  const mine = c.championNameJa || c.champion;
  const enemy = c.enemyChampionNameJa || c.enemyChampion;
  return enemy ? `${mine}（対面: ${enemy}）` : mine;
}

/**
 * 分解された子知見の中身（SPEC 58 §3.7）。タイトル＋本文冒頭100字を出し、
 * 折りたたみで全文を開ける。品質ゲートで除外された分も理由付きで出す。
 */
export function ChildInsightsList({
  children,
  skippedChildren,
}: {
  children?: ChildInsightView[];
  skippedChildren?: SkippedChildView[];
}) {
  const hasChildren = !!children && children.length > 0;
  const hasSkipped = !!skippedChildren && skippedChildren.length > 0;
  if (!hasChildren && !hasSkipped) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      {hasChildren && (
        <ul className="space-y-1.5">
          {children!.map((c, i) => {
            const body = (c.content || '').trim();
            const excerpt = body.slice(0, 100);
            return (
              <li key={c.id || i} className="rounded-lg bg-zinc-950/60 border border-zinc-800 px-2.5 py-2">
                <div className="font-bold text-zinc-100">
                  {c.title}
                  <span className="ml-2 font-normal text-zinc-400">
                    → {childChampionLabel(c)}{c.lane ? ` / ${c.lane}` : ''} / {c.length ?? body.length}字
                  </span>
                </div>
                <div className="text-zinc-400 whitespace-pre-wrap break-words">
                  {excerpt}
                  {body.length > 100 ? '…' : ''}
                </div>
                {body.length > 100 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-purple-300 font-bold min-h-[44px] flex items-center">全文を見る</summary>
                    <div className="text-zinc-300 whitespace-pre-wrap break-words">{body}</div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {hasSkipped && (
        <div className="text-amber-200/80">
          <div className="font-bold">品質ゲートで除外した子知見 {skippedChildren!.length}件（統合されていません）:</div>
          <ul className="list-disc list-inside">
            {skippedChildren!.map((c, i) => (
              <li key={i}>
                {c.title}（{childChampionLabel(c)} / {c.length}字 / 理由: {c.reason}）
                {c.excerpt && <div className="text-zinc-500 break-words">{c.excerpt}…</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * 直近の操作結果（承認・却下・一括・オートパス・アーカイブ・復元・分解保存）。
 * トーストと違い閉じるまで残り、対象記事→結果を後から確認できる（SPEC 58 §3.7）。
 */
export function ActionResultPanel({
  title,
  lines,
  onClose,
}: {
  title: string;
  lines: ActionResultLine[];
  onClose: () => void;
}) {
  if (lines.length === 0) return null;
  const toneClass = (tone?: ActionResultLine['tone']) =>
    tone === 'error'
      ? 'text-red-200/90'
      : tone === 'warning'
        ? 'text-amber-200/90'
        : tone === 'neutral'
          ? 'text-zinc-300'
          : 'text-emerald-200/90';
  return (
    <div className="p-4 rounded-2xl bg-zinc-900/80 border border-zinc-700 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="font-black text-zinc-100">{title}</div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="閉じる">
          <X className="w-4 h-4" />
        </button>
      </div>
      <ul className="text-xs space-y-1.5 max-h-96 overflow-y-auto pr-1">
        {lines.map((line, i) => (
          <li key={line.id ?? i} className={toneClass(line.tone)}>
            {typeof line.id === 'number' && line.id > 0 ? `#${line.id} ` : ''}
            {line.title}
            {line.detail && <span className="text-zinc-400">（{line.detail}）</span>}
            <ChildInsightsList children={line.children} skippedChildren={line.skippedChildren} />
          </li>
        ))}
      </ul>
      <div className="text-xs text-zinc-400">この一覧は閉じるか、次の操作を実行するまで残ります。</div>
    </div>
  );
}

export function AutoPassPreviewPanel({
  preview,
  running,
  onExecute,
  onClose,
}: {
  preview: AutoPassPreview;
  running: boolean;
  onExecute: () => void;
  onClose: () => void;
}) {
  return (
    <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-800/60 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="font-black text-emerald-200 flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-300" />
          オートパス確認（dryRun）: 対象 {preview.totalEligible}件
        </div>
        <button onClick={onClose} disabled={running} className="text-zinc-400 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="閉じる">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="text-xs text-zinc-300 space-y-1">
        <div>
          第一パス（800字以上）{preview.passBreakdown.pass1}件 / 第二パス（400字以上＋事実8件以上）{preview.passBreakdown.pass2}件
          {preview.championWriteBackCount > 0 && (
            <> / うち本文検出でチャンピオンを特定し書き戻すもの {preview.championWriteBackCount}件</>
          )}
        </div>
        {preview.topEligibleChampions.length > 0 && (
          <div>主な対象チャンピオン: {preview.topEligibleChampions.join('、')}</div>
        )}
        {(preview.eligible && preview.eligible.length > 0 ? preview.eligible : preview.sample).length > 0 && (
          <>
            <div className="font-bold text-zinc-200">
              実行すると承認される記事（全{preview.totalEligible}件）:
            </div>
            <ul className="list-disc list-inside text-zinc-400 max-h-64 overflow-y-auto pr-1">
              {(preview.eligible && preview.eligible.length > 0 ? preview.eligible : preview.sample).map((s) => (
                <li key={s.id}>
                  #{s.id} {s.title} → {s.champion}の教本へ承認（{s.length}字 / 第{s.pass}パス{s.championWriteBack ? ' / チャンプ書き戻し' : ''}）
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <SkippedReasonsList skippedReasons={preview.skippedReasons} />
      {preview.multiCandidates.length > 0 && (
        <div className="text-xs text-purple-200">
          <span className="font-bold">複数チャンプ自動分解候補（分解案の全件確認は「複数チャンプ自動分解の確認」から）:</span>
          <ul className="list-disc list-inside text-purple-300/90">
            {preview.multiCandidates.map((c) => (
              <li key={c.id}>{c.title}</li>
            ))}
          </ul>
        </div>
      )}
      {preview.totalEligible > 0 ? (
        <button
          onClick={onExecute}
          disabled={running}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {running ? '自動承認中...' : `この${preview.totalEligible}件を自動承認して統合する`}
        </button>
      ) : (
        <div className="text-xs text-zinc-400">安全基準を満たす記事はありませんでした。上の内訳が対象外の理由です。</div>
      )}
    </div>
  );
}

export function AutoArchivePanel({
  preview,
  running,
  onExecute,
  onClose,
  restoreId,
  setRestoreId,
  onRestore,
  restoring,
}: {
  preview: AutoArchivePreview;
  running: boolean;
  onExecute: () => void;
  onClose: () => void;
  restoreId: string;
  setRestoreId: (v: string) => void;
  onRestore: () => void;
  restoring: boolean;
}) {
  return (
    <div className="p-4 rounded-2xl bg-zinc-900/90 border border-zinc-700 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="font-black text-zinc-100 flex items-center gap-2">
          <Archive className="w-4 h-4 text-amber-300" />
          自動アーカイブ確認（dryRun）: 対象 {preview.totalEligible}件
        </div>
        <button onClick={onClose} disabled={running} className="text-zinc-400 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="閉じる">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="text-xs text-zinc-300 space-y-1">
        <div>
          作成{preview.minAgeDays}日超のうち、見送り候補のみ {preview.reasonBreakdown.triageSkipOnly}件 /
          旧パッチのみ {preview.reasonBreakdown.oldPatchOnly}件 / 両方 {preview.reasonBreakdown.both}件。
          別ゲーム（TFT等、日数問わず） {preview.reasonBreakdown.otherGame ?? 0}件。
          行は消さずに不採用＋タグ付けし、あとから復元できます。
        </div>
        {(preview.eligible && preview.eligible.length > 0 ? preview.eligible : preview.sample).length > 0 && (
          <>
            <div className="font-bold text-zinc-200">
              実行するとアーカイブされる記事（全{preview.totalEligible}件）:
            </div>
            <ul className="list-disc list-inside text-zinc-400 max-h-64 overflow-y-auto pr-1">
              {(preview.eligible && preview.eligible.length > 0 ? preview.eligible : preview.sample).map((s) => (
                <li key={s.id}>
                  #{s.id} {s.title}（{s.ageDays}日前 / {s.reasons.map((r) => ARCHIVE_REASON_LABELS[r] || r).join('・')}）
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <SkippedReasonsList skippedReasons={preview.skippedReasons} />
      {preview.totalEligible > 0 && (
        <button
          onClick={onExecute}
          disabled={running}
          className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-black cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          {running ? 'アーカイブ中...' : `この${preview.totalEligible}件をアーカイブする`}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800">
        <span className="text-xs text-zinc-400 font-bold">アーカイブから復元:</span>
        <input
          value={restoreId}
          onChange={(e) => setRestoreId(e.target.value)}
          placeholder="記事ID（カンマ区切り可）"
          inputMode="numeric"
          className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/60 min-h-[44px]"
        />
        <button
          onClick={onRestore}
          disabled={restoring || !restoreId.trim()}
          className="px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {restoring ? '復元中...' : '承認待ちへ戻す'}
        </button>
      </div>
    </div>
  );
}

export interface AutoDecomposePreview {
  totalEligible: number;
  passBreakdown: { pass1: number; pass2: number };
  skippedReasons: Record<string, number>;
  plan: {
    id: number;
    title: string;
    length: number;
    pass: number;
    champions: { id: string; nameJa: string; factCount: number; sources: string[] }[];
  }[];
  unknown: {
    total: number;
    breakdown: { singleCandidate: number; multiCandidate: number; unidentified: number };
    singleCandidateAutoPassReady: number;
    sample: {
      id: number;
      title: string;
      classification: string;
      candidates: { id: string; nameJa: string; factCount: number; mentionCount: number }[];
      autoPassReady: boolean;
    }[];
  };
}

export interface AutoDecomposeResultItem {
  id: number;
  title?: string;
  status: 'decomposed' | 'failed' | 'skipped' | string;
  reason?: string;
  message?: string;
  childCount?: number;
  skippedLowQuality?: number;
  integratedChamps?: string[];
  integratedMatchups?: string[];
  // SPEC 58 §3.7: 子知見の中身と品質ゲート除外分
  children?: ChildInsightView[];
  skippedChildren?: SkippedChildView[];
}

const DECOMPOSE_RESULT_REASON_LABELS: Record<string, string> = {
  quality_gate_all_skipped: '品質ゲート全落ち（子知見がすべて薄口除外）',
  llm_error: 'LLM分解エラー',
  save_error: '保存エラー',
  not_found: '記事が見つからない',
  not_pending: '承認待ちではない',
};

const DECOMPOSE_RESULT_STATUS_LABELS: Record<string, string> = {
  decomposed: '分解済み',
  failed: '失敗（承認待ちのまま）',
  skipped: '見送り（承認待ちのまま）',
};

/**
 * 自動分解の実行結果（SPEC 58 §3.6）。API の reason/message/skippedLowQuality を
 * IDごとに表示し、閉じるか次の dryRun まで消えないパネルとして残す。
 */
export function AutoDecomposeResultsPanel({
  results,
  onClose,
}: {
  results: AutoDecomposeResultItem[];
  onClose: () => void;
}) {
  if (results.length === 0) return null;
  const decomposed = results.filter((r) => r.status === 'decomposed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  return (
    <div className="p-4 rounded-2xl bg-zinc-900/80 border border-purple-800/60 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="font-black text-purple-200 flex items-center gap-2">
          <Scissors className="w-4 h-4 text-purple-300" />
          複数チャンプ自動分解の実行結果: 分解済み {decomposed}件 / 失敗 {failed}件 / 見送り {skipped}件
        </div>
        <button onClick={onClose} className="text-zinc-400 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="閉じる">
          <X className="w-4 h-4" />
        </button>
      </div>
      <ul className="text-xs space-y-1.5 max-h-[32rem] overflow-y-auto pr-1">
        {results.map((r) => {
          const reasonLabel = r.reason
            ? DECOMPOSE_RESULT_REASON_LABELS[r.reason] || SKIPPED_REASON_LABELS[r.reason] || r.reason
            : '';
          const detail = [
            r.status === 'decomposed' && typeof r.childCount === 'number' ? `子知見${r.childCount}件を統合` : '',
            typeof r.skippedLowQuality === 'number' && r.skippedLowQuality > 0
              ? `薄口除外${r.skippedLowQuality}件`
              : '',
            r.integratedChamps && r.integratedChamps.length > 0 ? `統合: ${r.integratedChamps.join('、')}` : '',
            r.integratedMatchups && r.integratedMatchups.length > 0 ? `対面: ${r.integratedMatchups.join('、')}` : '',
          ].filter(Boolean).join(' / ');
          return (
            <li
              key={r.id}
              className={
                r.status === 'decomposed'
                  ? 'text-emerald-200/90'
                  : r.status === 'failed'
                    ? 'text-red-200/90'
                    : 'text-amber-200/90'
              }
            >
              #{r.id} {r.title || '(無題)'} — {DECOMPOSE_RESULT_STATUS_LABELS[r.status] || r.status}
              {reasonLabel && <>（理由: {reasonLabel}）</>}
              {detail && <>（{detail}）</>}
              {r.message && <div className="text-zinc-400 break-words">{r.message}</div>}
              <ChildInsightsList children={r.children} skippedChildren={r.skippedChildren} />
            </li>
          );
        })}
      </ul>
      <div className="text-xs text-zinc-400">
        この一覧は閉じるか、次のdryRunを実行するまで残ります。失敗・見送りの記事は承認待ちのままです。
      </div>
    </div>
  );
}

const DECOMPOSE_SOURCE_LABELS: Record<string, string> = {
  column: '欄指定',
  title_summary: '検出',
  facts: '事実',
};

const UNKNOWN_CLASSIFICATION_LABELS: Record<string, string> = {
  single_candidate: '1体推定',
  multi_candidate: '複数候補',
  unidentified: '推定不可',
};

function formatPlanChampion(c: { nameJa: string; factCount: number; sources: string[] }): string {
  const evidence =
    c.factCount > 0
      ? `事実${c.factCount}件`
      : c.sources.map((s) => DECOMPOSE_SOURCE_LABELS[s] || s).join('・');
  return `${c.nameJa}（${evidence}）`;
}

export function AutoDecomposePanel({
  preview,
  running,
  progress,
  onExecute,
  onClose,
}: {
  preview: AutoDecomposePreview;
  running: boolean;
  progress?: string;
  onExecute: (limit: number) => void;
  onClose: () => void;
}) {
  const { unknown } = preview;
  // 実行件数の上限（SPEC 58 §3.6 段階実行）。既定5件で試行し、様子を見て残りを進める
  const [limitInput, setLimitInput] = useState('5');
  const parsedLimit = Number(limitInput);
  const limitValid =
    Number.isInteger(parsedLimit) && parsedLimit > 0 && parsedLimit <= preview.totalEligible;
  const executeCount = limitValid ? parsedLimit : 0;
  return (
    <div className="p-4 rounded-2xl bg-purple-950/30 border border-purple-800/60 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="font-black text-purple-200 flex items-center gap-2">
          <Scissors className="w-4 h-4 text-purple-300" />
          複数チャンプ自動分解の確認（dryRun）: 対象 {preview.totalEligible}件
        </div>
        <button onClick={onClose} disabled={running} className="text-zinc-400 hover:text-white cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="閉じる">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="text-xs text-zinc-300 space-y-1">
        <div>
          第一パス（800字以上）{preview.passBreakdown.pass1}件 / 第二パス（400字以上＋事実8件以上）{preview.passBreakdown.pass2}件。
          分解先チャンプを2体以上特定できた記事だけが対象です。実行すると1件につきLLMを最大1回呼び、
          子知見を品質ゲート通過分だけ教本へ統合します。失敗した記事は承認待ちのまま残ります。
        </div>
        {preview.plan.length > 0 && (
          <>
            <div className="font-bold text-zinc-200">
              分解案（全{preview.plan.length}件）: 実行すると各記事をLLMで分解し、
              下の分解先チャンプの教本へ、品質ゲート（250字以上）を通過した子知見だけ統合します。
              子知見のタイトル・本文は実行後に結果パネルで確認できます。
            </div>
            <ul className="list-disc list-inside max-h-64 overflow-y-auto pr-1">
              {preview.plan.map((p, i) => {
                const willRun = limitValid && i < executeCount;
                return (
                  <li key={p.id} className={willRun ? 'text-zinc-100' : 'text-zinc-500'}>
                    <span className={willRun ? 'font-bold text-purple-200' : ''}>
                      {willRun ? '今回実行' : '今回は実行しない'}
                    </span>{' '}
                    #{p.id} {p.title}（{p.length}字 / 第{p.pass}パス）→ {p.champions.map(formatPlanChampion).join('、')}へ分解
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <SkippedReasonsList skippedReasons={preview.skippedReasons} />
      {unknown.total > 0 && (
        <div className="text-xs text-amber-200/90 space-y-1">
          <div>
            <span className="font-bold">チャンプ未特定 {unknown.total}件の推定（表示のみ・今回は実行しません）:</span>{' '}
            1体推定 {unknown.breakdown.singleCandidate}件（うちオートパス品質条件を満たすもの {unknown.singleCandidateAutoPassReady}件）/
            複数候補 {unknown.breakdown.multiCandidate}件 / 推定不可 {unknown.breakdown.unidentified}件
          </div>
          {unknown.sample.length > 0 && (
            <ul className="list-disc list-inside text-amber-200/70">
              {unknown.sample.map((s) => (
                <li key={s.id}>
                  #{s.id} {s.title}（{UNKNOWN_CLASSIFICATION_LABELS[s.classification] || s.classification}
                  {s.candidates.length > 0 &&
                    `: ${s.candidates.map((c) => `${c.nameJa} 事実${c.factCount}・言及${c.mentionCount}`).join('、')}`}
                  {s.autoPassReady ? ' / オートパス品質OK' : ''}）
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {progress && <div className="text-xs font-bold text-purple-200">{progress}</div>}
      {preview.totalEligible > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
            <span className="font-bold">実行件数の上限（先頭から）:</span>
            {[5, 20].map((n) => (
              <button
                key={n}
                onClick={() => setLimitInput(String(Math.min(n, preview.totalEligible)))}
                disabled={running}
                className="px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                {n}件
              </button>
            ))}
            <button
              onClick={() => setLimitInput(String(preview.totalEligible))}
              disabled={running}
              className="px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer disabled:opacity-50 min-h-[44px]"
            >
              全部（{preview.totalEligible}件）
            </button>
            <input
              type="number"
              min={1}
              max={preview.totalEligible}
              step={1}
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              disabled={running}
              aria-label="実行件数の上限"
              className="w-20 px-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 min-h-[44px] disabled:opacity-50"
            />
            <span>件</span>
            {!limitValid && (
              <span className="text-amber-300">1〜{preview.totalEligible}の整数で指定してください</span>
            )}
          </div>
          <button
            onClick={() => onExecute(executeCount)}
            disabled={running || !limitValid}
            className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-sm font-black cursor-pointer disabled:opacity-50 min-h-[44px]"
          >
            {running
              ? '自動分解中...'
              : `先頭${executeCount}件を自動分解する（LLM最大${executeCount}回）`}
          </button>
          {limitValid && executeCount < preview.totalEligible && (
            <div className="text-xs text-zinc-400">
              残り{preview.totalEligible - executeCount}件は実行されません。結果を見てから、再度dryRunして続きを実行できます。
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-zinc-400">自動分解の対象はありませんでした。上の内訳が対象外の理由です。</div>
      )}
    </div>
  );
}
