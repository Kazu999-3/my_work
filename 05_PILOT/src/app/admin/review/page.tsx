'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { CheckCircle2, XCircle, AlertTriangle, ClipboardCheck, Compass, RotateCcw, HelpCircle, X } from 'lucide-react';
import AdminNavHeader from '@/components/AdminNavHeader';
import ReviewBacklogSummary from './_review/ReviewBacklogSummary';
import {
  summarizeReviewBacklog,
  groupItemsByChampionOldestFirst,
  type ReviewBacklogSummaryData,
} from './_review/backlogSummary';
import ReviewControlBar from './_review/ReviewControlBar';
import { AutoPassPreviewPanel, AutoArchivePanel, AutoDecomposePanel, AutoDecomposeResultsPanel, ActionResultPanel, type AutoPassPreview, type AutoArchivePreview, type AutoDecomposePreview, type AutoDecomposeResultItem, type ActionResultLine } from './_review/BacklogActionPanels';
import RecentAutoApprovedPanel from './_review/RecentAutoApprovedPanel';
import ReviewItemCard from './_review/ReviewItemCard';
import PreviewModal from './_review/PreviewModal';
import DecomposeModal from './_review/DecomposeModal';
import ReanalyzeModal from './_review/ReanalyzeModal';
import CompareModal from './_review/CompareModal';
import { useVisiblePolling } from '@/lib/useVisiblePolling';
import type { DecomposedInsight } from '@/lib/knowledgeDecompose';
import { buildFactOverrides, initialSelections, routedLinesBlock, type RoutedLaneLine } from './_review/factRouting';
import {
  defaultEdit,
  type ItemEditState, type LaneKey, type LineDestination, type PreviewResult, type ReanalyzeRequest, type ReviewItem, type RosterChampion,
} from './_review/types';

// 生成記事の承認画面。状態と通信だけをここに置き、表示は _review/ の部品が持つ。
// 2026-10-07: 1,691行から分割（表示・動作は分割前と同じ。一括操作の失敗時に一覧から消えていた不具合のみ修正）。
// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、ページを再読み込みしてください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

// SPEC 68 #211: プレビュー生成に使った条件と現在の条件が同じか（タイトル・統合先等の変更検知）
function samePreviewConditions(a: ItemEditState, b: ItemEditState): boolean {
  return a.title === b.title
    && a.champion === b.champion
    && a.enemyChampion === b.enemyChampion
    && a.lane === b.lane
    && a.includeLaneGuide === b.includeLaneGuide
    && a.includeFactMerge === b.includeFactMerge
    && a.content === b.content;
}

export default function ReviewPage() {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAll, setTotalAll] = useState(0);
  const [backlogSummary, setBacklogSummary] = useState<ReviewBacklogSummaryData | null>(null);
  const [roster, setRoster] = useState<RosterChampion[]>([]);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState<'' | 'video' | 'atomic'>('');
  const [channel, setChannel] = useState<string>('');
  const [lane, setLane] = useState<LaneKey | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sort, setSort] = useState<string>('created_asc');
  const [displayLimit, setDisplayLimit] = useState<number>(10);
  const [groupByChampion, setGroupByChampion] = useState<boolean>(false);
  const [channels, setChannels] = useState<{ name: string; count: number }[]>([]);
  const [laneCounts, setLaneCounts] = useState<Record<string, number>>({});
  // 2026-10-19: 薄い可能性・再解析版、2026-10-26: チャンプ確定・未定の絞り込み
  const [quality, setQuality] = useState<string>('');
  const [qualityCounts, setQualityCounts] = useState<{ thin?: number; reanalyzed?: number; reanalyzing?: number; multi?: number; determined?: number; unknown?: number; approve?: number; check?: number; skip?: number }>({});
  const [reanalyzeItems, setReanalyzeItems] = useState<ReviewItem[] | null>(null);
  const [compareItem, setCompareItem] = useState<ReviewItem | null>(null);
  const [edits, setEdits] = useState<Record<number, ItemEditState>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  // デフォルトで全カード展開し、手動で閉じたカードIDのみ管理する（2026-12-12）
  const [collapsedDetails, setCollapsedDetails] = useState<Set<number>>(new Set());
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [processingMap, setProcessingMap] = useState<Record<number, "approving" | "rejecting">>({});
  const [busy, setBusy] = useState(false);
  const [recentAutoRefresh, setRecentAutoRefresh] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  // SPEC 58 §3.7: 直近の操作結果（対象記事→結果）を消えないパネルに残す
  const [actionResult, setActionResult] = useState<{ title: string; lines: ActionResultLine[] } | null>(null);

  // 統合プレビューモーダル用ステート
  const [previewModalItem, setPreviewModalItem] = useState<ReviewItem | null>(null);
  const [previewData, setPreviewData] = useState<PreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewTab, setPreviewTab] = useState<'facts' | 'strategy' | 'lane' | 'matchup'>('strategy');
  const [selectedFactFields, setSelectedFactFields] = useState<Record<string, boolean>>({});
  // 文単位の宛先管理: `${champId}::${diffKey}::${lineIdx}` -> 'champion' | 'lane' | 'skip'
  const [lineDestinations, setLineDestinations] = useState<Record<string, LineDestination>>({});
  const [editedLaneSectionText, setEditedLaneSectionText] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);
  // SPEC 68 #211: 直近のプレビュー生成に使った条件。再計算が成功するまで更新しない
  const [previewBaseline, setPreviewBaseline] = useState<{ id: number; edit: ItemEditState } | null>(null);
  // SPEC 68 #198: 直近の1件承認の取り消し導線（rollback_auto）。次の統合操作で無効化する
  const [lastApproval, setLastApproval] = useState<{ id: number; title: string } | null>(null);
  const [undoingApproval, setUndoingApproval] = useState(false);

  // ✂️ 攻略メモの分解モーダル用ステート
  const [decomposeModalItem, setDecomposeModalItem] = useState<ReviewItem | null>(null);
  const [decomposeInsights, setDecomposeInsights] = useState<DecomposedInsight[]>([]);
  const [decomposeLoading, setDecomposeLoading] = useState(false);
  const [decomposeError, setDecomposeError] = useState<string | null>(null);

  // SPEC 66 #27: 失敗は自動で消さず「閉じる」まで残す。成功だけ一定時間で消す。
  const messageTimerRef = useRef<number | null>(null);
  const showMessage = (text: string, t: 'success' | 'error') => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage({ text, type: t });
    if (t === 'success') {
      messageTimerRef.current = window.setTimeout(() => setMessage(null), 7000);
    }
  };
  const closeMessage = () => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage(null);
  };

  // 検索入力のデバウンス（1文字ごとのAPI連打・大量Egressを防止）
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // silent: 再解析の完了待ちの自動更新。読み込み表示を出さず、編集中の内容と選択は残す
  // bypassCache: 承認・却下・再解析等の操作直後のみAPIキャッシュをバイパスする
  const load = useCallback(async (opts: { silent?: boolean; bypassCache?: boolean } = {}) => {
    if (!opts.silent) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (type) qs.set('type', type);
      if (channel) qs.set('channel', channel);
      if (lane && lane !== 'ALL') qs.set('lane', lane);
      if (debouncedSearch) qs.set('q', debouncedSearch);
      if (sort) qs.set('sort', sort);
      if (quality) qs.set('quality', quality);
      qs.set('limit', String(displayLimit));
      if (opts.bypassCache || opts.silent) {
        qs.set('t', String(Date.now()));
      }

      const res = await fetch(`/api/knowledge/review?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '取得に失敗しました');

      const loadedItems: ReviewItem[] = json.items || [];
      setItems(loadedItems);
      setTotal(json.total || 0);
      setTotalAll(json.totalAll ?? json.total ?? 0);
      if (json.channels) setChannels(json.channels);
      if (json.laneCounts) setLaneCounts(json.laneCounts);
      if (json.qualityCounts) setQualityCounts(json.qualityCounts);
      if (json.backlogSummary) setBacklogSummary(json.backlogSummary);
      if (json.roster?.length) setRoster(json.roster);
      if (!opts.silent) {
        setSelected(new Set());
        setFocusedIndex(loadedItems.length > 0 ? 0 : -1);
      }

      // 各アイテムの初期編集ステートを自動判定値から構築
      const initialEdits: Record<number, ItemEditState> = {};
      for (const item of loadedItems) {
        initialEdits[item.id] = {
          champion: item.currentChampNamesJa || item.detectedChampionsJa || (item.isLaneGeneral ? '' : item.champion || ''),
          enemyChampion: item.enemyChampionJa || item.enemyChampion || '',
          title: item.title || '',
          content: item.content || '',
          lane: item.detectedLane || 'COMMON',
          includeLaneGuide: item.isLaneMacro,
          includeFactMerge: true, // デフォルトで項目マージも実行
        };
      }
      // 自動更新では、すでに編集中の記事の入力を上書きしない（新しく届いた記事だけ初期値を入れる）
      setEdits((prev) => (opts.silent ? { ...initialEdits, ...prev } : initialEdits));
    } catch (e: any) {
      if (!opts.silent) showMessage(userErrorMessage(e, '承認待ち記事一覧の取得'), 'error');
    } finally {
      if (!opts.silent) setLoading(false);
    }
  }, [type, channel, lane, debouncedSearch, sort, quality, displayLimit]);

  useEffect(() => { load(); }, [load]);

  // 再解析の依頼中は1分おきに一覧を更新し、新しい版が届いたら入れ替える（画面が見えている時だけ）
  const hasActiveReanalysis = items.some((i) => i.reanalysisTask && ['pending', 'running'].includes(i.reanalysisTask.status));
  useVisiblePolling(() => { load({ silent: true }); }, 60_000, hasActiveReanalysis);

  const requestReanalysis = async (targetItems: ReviewItem[], req: ReanalyzeRequest) => {
    const ids = targetItems.map((i) => i.id);
    // ⚡ 楽観的消去: 再解析依頼をかけた記事はキューへ移動した扱いとし、承認一覧から即座に消去
    removeFromList(ids);
    const result = await post({ action: 'reanalyze', ids, ...req });
    if (result.ok) {
      setReanalyzeItems(null);
      setCompareItem(null);
      load({ silent: true });
    } else {
      load({ silent: true });
    }
  };

  const startBatchReanalysis = () => {
    const selectedIds = Array.from(selected);
    const targets = items.filter(
      (i) => selectedIds.includes(i.id) && !i.is_atomic && /youtu/.test(i.source_url || '')
    );
    if (targets.length === 0) {
      showMessage('再解析できるYouTube動画の記事が選択されていません。YouTube動画から作られた記事にチェックを入れてから、もう一度お試しください。', 'error');
      return;
    }
    setReanalyzeItems(targets);
  };

  const discardReanalysis = async (item: ReviewItem) => {
    if (!confirm('この再解析版は使わず、元の記事に戻しますか？（再解析版は履歴として残ります）')) return;
    const result = await post({ action: 'discard_reanalysis', id: item.id });
    if (result.ok) {
      setCompareItem(null);
      load({ silent: true });
    }
  };

  const post = async (payload: Record<string, any>): Promise<{ ok: boolean; message?: string; error?: string; data?: any }> => {
    setBusy(true);
    try {
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          const errText = 'ログインセッションが切れました。ログイン画面へ移動します...';
          showMessage(errText, 'error');
          setTimeout(() => {
            window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
          }, 1200);
          return { ok: false, error: errText };
        }
        const errText = userErrorMessage(json.error || '処理に失敗しました', '操作');
        showMessage(errText, 'error');
        return { ok: false, error: errText };
      }
      showMessage(json.message, 'success');
      return { ok: true, message: json.message, data: json };
    } catch (e: any) {
      const errText = userErrorMessage(e, '操作');
      showMessage(errText, 'error');
      return { ok: false, error: errText };
    } finally {
      setBusy(false);
    }
  };

  const removeFromList = (ids: number[]) => {
    const s = new Set(ids);
    setItems((prev) => {
      const nextItems = prev.filter((i) => !s.has(i.id));
      setFocusedIndex((cur) => {
        if (nextItems.length === 0) return -1;
        const nextIdx = Math.min(cur, nextItems.length - 1);
        // ⚡ 次のカードへ自動スクロール連動（Aキー連打・連続承認のテンポを最大化）
        setTimeout(() => {
          const nextTarget = nextItems[nextIdx];
          if (nextTarget) {
            const el = document.querySelector(`[data-review-card="${nextTarget.id}"]`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }, 50);
        return nextIdx;
      });
      return nextItems;
    });
    setTotal((t) => Math.max(0, t - ids.length));
    // SPEC 68 #191: 全体件数も楽観的消去に合わせて減らし、再取得まで古い件数を出さない
    setTotalAll((t) => Math.max(0, t - ids.length));
    setSelected((prev) => new Set(Array.from(prev).filter((id) => !s.has(id))));
  };

  // SPEC 58 §3.7: APIレスポンスの明細から「対象記事→結果」の行を組み立てる
  const resultLinesFromData = (data: any, fallbackTitle: string): ActionResultLine[] => {
    if (!data) return [{ title: fallbackTitle }];
    const lines: ActionResultLine[] = [];
    if (Array.isArray(data.approvedItems)) {
      for (const a of data.approvedItems) {
        lines.push({
          id: a.id,
          title: a.title || '(無題)',
          detail: [
            `承認 → ${a.championNameJa || a.champion || 'チャンプ不明'}`,
            a.pass ? `第${a.pass}パス` : '',
            a.championWriteBack ? 'チャンプ書き戻し' : '',
          ].filter(Boolean).join(' / '),
        });
      }
    }
    if (Array.isArray(data.rejectedItems)) {
      for (const a of data.rejectedItems) {
        lines.push({ id: a.id, title: a.title || '(無題)', detail: `却下して削除${a.champion ? `（${a.champion}）` : ''}`, tone: 'warning' });
      }
    }
    if (Array.isArray(data.children) || Array.isArray(data.skippedChildren)) {
      lines.push({
        title: fallbackTitle,
        detail: `子知見${Array.isArray(data.children) ? data.children.length : 0}件を統合`,
        children: data.children || [],
        skippedChildren: data.skippedChildren || [],
      });
    }
    if (Array.isArray(data.skippedIds) && data.skippedIds.length > 0) {
      lines.push({
        title: `処理できなかった記事: ${data.skippedIds.map((id: number) => `#${id}`).join(', ')}`,
        detail: '承認待ちではない等の理由で対象外',
        tone: 'warning',
      });
    }
    if (data.integration) {
      const parts = [
        data.integration.champions?.length ? `教本: ${data.integration.champions.join('、')}` : '',
        data.integration.matchupDetails?.length ? `対面DB: ${data.integration.matchupDetails.join('、')}` : '',
        data.integration.laneDetails?.length ? `レーンガイド: ${data.integration.laneDetails.join('、')}` : '',
        data.integration.factUpdatedChamps > 0 ? `辞典項目を更新: ${data.integration.factUpdatedChamps}チャンプ` : '',
      ].filter(Boolean);
      if (parts.length > 0) lines.push({ title: '統合先の内訳', detail: parts.join(' / '), tone: 'neutral' });
    }
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      lines.push({ title: `エラー: ${data.errors.join(' / ')}`, tone: 'error' });
    }
    return lines.length > 0 ? lines : [{ title: fallbackTitle, detail: data.message || '' }];
  };

  // 1件承認（楽観的UI更新で即座に一覧から消去して二重承認を根絶）
  // 1件承認（通常クリックは即時承認、複数チャンプ自動分解またはキーボードA経由時は確認あり）
  // SPEC 68 #211: プレビュー条件を変更した後、再計算が成功するまでは未確認内容として扱う
  const previewConditionsDirty = !!previewModalItem && (
    !previewBaseline
    || previewBaseline.id !== previewModalItem.id
    || !samePreviewConditions(previewBaseline.edit, edits[previewModalItem.id] || defaultEdit(previewModalItem))
  );

  const approveOne = async (item: ReviewItem | null, options?: { fromKeyboard?: boolean }) => {
    if (!item) return;
    const isPreviewing = previewModalItem?.id === item.id;
    // SPEC 68 #211: モーダルのボタン無効化に加え、経路によらずここでも止める
    if (isPreviewing && (previewLoading || !previewData || previewConditionsDirty)) {
      showMessage('プレビュー条件を変更したため、再計算して内容を確認するまで承認できません。「プレビューを再計算」を押してください。', 'error');
      return;
    }
    // ✂️ 複数チャンプ記事の場合、中身確認不要の自動分解＆教本直接統合を実行（2026-10-28）
    const isAutoDecompose = !isPreviewing && item.isMultiChampion && !item.is_atomic;

    if (isAutoDecompose) {
      if (!confirm(`「${item.title}」を承認しますか？（複数チャンピオンの教本へ自動で分解・統合されます）`)) {
        return;
      }
    } else if (options?.fromKeyboard) {
      if (!confirm(`「${item.title}」を承認して統合しますか？`)) {
        return;
      }
    }

    setModalError(null);
    // SPEC 68 #198: 前回の承認の取り消しは、今回の統合で上書きされうるためここで無効化する
    setLastApproval(null);
    const edit = edits[item.id] || defaultEdit(item);

    // ⚡ 楽観的消去: ユーザーの操作感（Vibe）最優先で0秒消去
    removeFromList([item.id]);
    if (isPreviewing) setPreviewModalItem(null);

    // モーダルでプレビュー表示中の場合、各行（文）の宛先（辞典/レーン/スキップ）に応じてテキストを合成
    let customFactOverrides: Record<string, Record<string, string>> | undefined;
    let routedToLaneLines: RoutedLaneLine[] = [];
    if (isPreviewing && previewData?.factPreviews) {
      ({ customFactOverrides, routedToLaneLines } = buildFactOverrides(previewData, selectedFactFields, lineDestinations));
    }

    // レーンガイドへ振り分けられた文があれば、レーンガイドテキスト末尾へ合流（その場合はレーンガイド統合を自動でON）
    let finalLaneSectionText = (isPreviewing && editedLaneSectionText) ? editedLaneSectionText : undefined;
    let shouldIncludeLaneGuide = edit.includeLaneGuide;
    if (routedToLaneLines.length > 0) {
      shouldIncludeLaneGuide = true;
      finalLaneSectionText = (finalLaneSectionText || (previewData?.laneGuidePreview?.sectionText || '')) + routedLinesBlock(routedToLaneLines);
    }

    const result = await post(
      isAutoDecompose
        ? { id: item.id, action: 'decompose_auto' }
        : {
            id: item.id,
            action: 'approve',
            champion: edit.champion,
            enemyChampion: edit.enemyChampion,
            title: edit.title,
            content: edit.content,
            lane: edit.lane,
            includeLaneGuide: shouldIncludeLaneGuide,
            includeFactMerge: edit.includeFactMerge,
            customLaneSectionText: finalLaneSectionText,
            customFactOverrides,
          }
    );

    if (!result.ok) {
      showMessage(`「${item.title}」の承認は完了していません。一覧を再読み込みしたので、内容を確認してもう一度お試しください。`, 'error');
      setActionResult({
        title: '承認の実行結果',
        lines: [{ id: item.id, title: item.title || '(無題)', detail: '承認は完了していません', tone: 'error' }],
      });
      // 失敗時のみ一覧を再同期して復元
      load({ silent: true });
    } else {
      if (result.message) showMessage(result.message, 'success');
      setActionResult({
        title: isAutoDecompose ? '自動分解して承認した結果' : '承認の実行結果',
        lines: resultLinesFromData(result.data, `#${item.id} ${item.title || '(無題)'}`),
      });
      // SPEC 68 #198: 実際に承認された場合だけ、直後の取り消し導線を出す
      // （対象外で0件・別ゲーム見送り等、統合されていない場合は出さない）
      const actuallyApproved = result.data?.success !== false
        && (isAutoDecompose || (typeof result.data?.count === 'number' ? result.data.count > 0 : true));
      if (actuallyApproved) {
        setLastApproval({ id: item.id, title: item.title || '(無題)' });
      }
    }
  };

  // SPEC 68 #198: 直近の1件承認を取り消し、未承認一覧へ戻す（既存 rollback_auto を流用）。
  // 実態: 教本・辞典項目の変更前テキストと記事ステータスは復元されるが、
  // レーンガイド・対面DBへの追記は記事IDに紐付いていないため戻らない。
  const undoLastApproval = async () => {
    if (!lastApproval || undoingApproval) return;
    if (!confirm(
      `「${lastApproval.title}」の承認を取り消して未承認一覧へ戻しますか？\n`
      + '教本・辞典項目は統合前の内容に復元されます。\n'
      + '※レーンガイド・対面DBへ追記された分は戻りません。\n'
      + '※承認後に同じ教本・辞典へ別の統合をしていた場合、その分も上書きされるため、直後の取り消し専用です。'
    )) return;
    setUndoingApproval(true);
    try {
      const result = await post({ action: 'rollback_auto', id: lastApproval.id, nextStatus: 'pending' });
      if (result.ok) {
        setLastApproval(null);
        setActionResult({
          title: '承認を取り消した結果',
          lines: [{ id: lastApproval.id, title: lastApproval.title, detail: '統合を取り消し、未承認一覧へ戻しました（レーンガイド・対面DBへの追記は戻りません）', tone: 'warning' }],
        });
        setRecentAutoRefresh((n) => n + 1);
        load({ silent: true, bypassCache: true });
      }
    } finally {
      setUndoingApproval(false);
    }
  };

  // 1件却下（楽観的UI更新）
  const rejectOne = async (item: ReviewItem) => {
    if (!confirm(`「${item.title}」を却下して削除しますか？`)) return;
    removeFromList([item.id]);
    if (previewModalItem?.id === item.id) setPreviewModalItem(null);
    const result = await post({ id: item.id, action: 'reject' });
    if (!result.ok) {
      showMessage('却下は完了していません。一覧を再読み込みしたので、もう一度お試しください。', 'error');
      setActionResult({
        title: '却下の実行結果',
        lines: [{ id: item.id, title: item.title || '(無題)', detail: '却下は完了していません', tone: 'error' }],
      });
      load({ silent: true });
    } else {
      setActionResult({
        title: '却下の実行結果',
        lines: resultLinesFromData(result.data, `#${item.id} ${item.title || '(無題)'}`),
      });
    }
  };

  // 一括承認・却下（楽観的UI更新）
  const batch = async (action: 'approve' | 'reject') => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    if (!confirm(action === 'approve'
      ? `選択した${ids.length}件を承認して統合しますか？（複数チャンプ記事は自動分解、その他は教本・レーンガイドへ自動分配されます）`
      : `選択した${ids.length}件を却下して削除しますか？`)) return;
    if (action === 'approve') setLastApproval(null); // SPEC 68 #198: 次の統合で前回の取り消しを無効化

    // ⚡ 0秒楽観的消去
    removeFromList(ids);

    if (action === 'reject') {
      const result = await post({ ids, action });
      if (!result.ok) {
        showMessage('一括却下は完了していません。一覧を再読み込みしたので、もう一度お試しください。', 'error');
        load({ silent: true });
      } else {
        setActionResult({
          title: `一括却下の実行結果（${ids.length}件選択）`,
          lines: resultLinesFromData(result.data, '一括却下'),
        });
      }
      return;
    }

    // approve の場合: 複数チャンプ記事は decompose_auto、通常記事は approve
    const multiItems = items.filter((i) => ids.includes(i.id) && i.isMultiChampion && !i.is_atomic);
    const standardIds = ids.filter((id) => !multiItems.some((m) => m.id === id));

    const jobs: { label: string; promise: Promise<any> }[] = [];
    if (standardIds.length > 0) {
      jobs.push({ label: `通常承認${standardIds.length}件`, promise: post({ ids: standardIds, action: 'approve' }) });
    }
    for (const m of multiItems) {
      jobs.push({ label: `#${m.id} ${m.title || '(無題)'}`, promise: post({ id: m.id, action: 'decompose_auto' }) });
    }

    const results = await Promise.allSettled(jobs.map((j) => j.promise));
    const hasError = results.some((r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value?.ok));
    // SPEC 58 §3.7: 記事ごとの結果明細をパネルに残す
    const lines: ActionResultLine[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value?.ok) {
        lines.push(...resultLinesFromData(r.value.data, jobs[i].label));
      } else {
        lines.push({ title: jobs[i].label, detail: '統合に失敗しました', tone: 'error' });
      }
    });
    setActionResult({ title: `一括承認の実行結果（${ids.length}件選択）`, lines });
    if (hasError) {
      showMessage('一部の記事の統合に失敗しました。最新状態を再読み込みするので、残っている記事をもう一度承認してください。', 'error');
      load({ silent: true });
    } else {
      showMessage(`選択した${ids.length}件をすべて教本へ統合しました！${multiItems.length > 0 ? `（うち${multiItems.length}件を自動分解）` : ''}`, 'success');
    }
  };

  // ⚡ 自動承認一括自動承認（良質記事の自動承認・SPEC 58: dryRun内訳を表示してから確認実行）
  const [autoPassRunning, setAutoPassRunning] = useState(false);
  const [autoPassPreview, setAutoPassPreview] = useState<AutoPassPreview | null>(null);
  const handleAutoPass = async () => {
    if (autoPassRunning) return;
    try {
      setAutoPassRunning(true);
      const checkRes = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auto_pass', dryRun: true }),
      });
      const checkJson = await checkRes.json();
      if (!checkRes.ok) throw new Error(checkJson.error || '事前チェックに失敗しました');
      setAutoPassPreview({
        totalEligible: checkJson.totalEligible || 0,
        passBreakdown: checkJson.passBreakdown || { pass1: 0, pass2: 0 },
        championWriteBackCount: checkJson.championWriteBackCount || 0,
        skippedReasons: checkJson.skippedReasons || {},
        multiCandidates: checkJson.multiCandidates || [],
        topEligibleChampions: checkJson.topEligibleChampions || [],
        sample: checkJson.sample || [],
        eligible: checkJson.eligible || [],
      });
    } catch (e: any) {
      showMessage(userErrorMessage(e, 'まとめて自動承認の事前確認'), 'error');
    } finally {
      setAutoPassRunning(false);
    }
  };

  const executeAutoPass = async () => {
    if (!autoPassPreview || autoPassPreview.totalEligible === 0 || autoPassRunning) return;
    if (!confirm(`表示中の${autoPassPreview.totalEligible}件（第一パス${autoPassPreview.passBreakdown.pass1}件・第二パス${autoPassPreview.passBreakdown.pass2}件）を自動で教本・レーンガイド・対面情報へ一括承認して統合しますか？`)) {
      return;
    }
    setLastApproval(null); // SPEC 68 #198
    try {
      setAutoPassRunning(true);
      let remaining = autoPassPreview.totalEligible;
      let totalProcessed = 0;
      const approvedLines: ActionResultLine[] = [];
      while (remaining > 0) {
        const execRes = await fetch('/api/knowledge/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'auto_pass', dryRun: false, limit: 30 }),
        });
        const execJson = await execRes.json();
        if (!execRes.ok) throw new Error(execJson.error || '自動承認処理中にエラーが発生しました');
        const count = execJson.processedCount || 0;
        totalProcessed += count;
        remaining = execJson.remainingCount ?? 0;
        // SPEC 58 §3.7: 承認された記事と承認先を蓄積してパネルに残す
        approvedLines.push(...resultLinesFromData(execJson, '自動承認'));
        setActionResult({ title: `自動承認の実行結果（${totalProcessed}件承認）`, lines: [...approvedLines] });
        showMessage(`⚡ 自動承認中... 計${totalProcessed}件統合完了（残り対象: ${remaining}件）`, 'success');
        if (count === 0) break;
      }
      showMessage(`🎉 合計${totalProcessed}件の良質記事を教本・レーンガイドへ自動統合しました！`, 'success');
      setAutoPassPreview(null);
      setRecentAutoRefresh((n) => n + 1);
      load();
    } catch (e: any) {
      showMessage(userErrorMessage(e, 'まとめて自動承認'), 'error');
      load({ silent: true });
    } finally {
      setAutoPassRunning(false);
    }
  };

  // 🗄️ 自動保管（SPEC 58: 作成90日超かつ見送り候補/旧パッチ。dryRun内訳→確認→実行、復元付き）
  const [autoArchiveRunning, setAutoArchiveRunning] = useState(false);
  const [autoArchivePreview, setAutoArchivePreview] = useState<AutoArchivePreview | null>(null);
  const [restoreArchiveId, setRestoreArchiveId] = useState('');
  const [restoreArchiveRunning, setRestoreArchiveRunning] = useState(false);
  const handleAutoArchive = async () => {
    if (autoArchiveRunning) return;
    try {
      setAutoArchiveRunning(true);
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auto_archive', dryRun: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '保管へ移す対象の確認に失敗しました');
      setAutoArchivePreview({
        totalEligible: json.totalEligible || 0,
        minAgeDays: json.minAgeDays ?? 90,
        reasonBreakdown: json.reasonBreakdown || { triageSkipOnly: 0, oldPatchOnly: 0, both: 0 },
        skippedReasons: json.skippedReasons || {},
        sample: json.sample || [],
        eligible: json.eligible || [],
      });
    } catch (e: any) {
      showMessage(userErrorMessage(e, '古い記事を保管へ移す事前確認'), 'error');
    } finally {
      setAutoArchiveRunning(false);
    }
  };

  const executeAutoArchive = async () => {
    if (!autoArchivePreview || autoArchivePreview.totalEligible === 0 || autoArchiveRunning) return;
    if (!confirm(`表示中の${autoArchivePreview.totalEligible}件を保管へ移しますか？（消さずに不採用＋タグ付けし、ID指定で戻せます）`)) {
      return;
    }
    try {
      setAutoArchiveRunning(true);
      let remaining = autoArchivePreview.totalEligible;
      let totalProcessed = 0;
      const archivedLines: ActionResultLine[] = [];
      const archiveReasonLabel = (r: string) =>
        r === 'triage_skip' ? '見送り候補' : r === 'old_patch' ? '旧パッチ' : r === 'other_game' ? '別ゲーム（TFT等）' : r;
      while (remaining > 0) {
        const res = await fetch('/api/knowledge/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'auto_archive', dryRun: false, limit: 100 }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || '保管へ移す処理中にエラーが発生しました');
        const count = json.processedCount || 0;
        totalProcessed += count;
        remaining = json.remainingCount ?? 0;
        // SPEC 58 §3.7: 保管した記事と理由を蓄積してパネルに残す
        for (const a of json.archivedItems || []) {
          archivedLines.push({
            id: a.id,
            title: a.title || '(無題)',
            detail: `保管へ移動（${a.ageDays}日前 / ${(a.reasons || []).map(archiveReasonLabel).join('・')}）`,
            tone: 'warning',
          });
        }
        setActionResult({ title: `古い記事を保管へ移した結果（${totalProcessed}件）`, lines: [...archivedLines] });
        if (count === 0) break;
      }
      showMessage(`🗄️ 合計${totalProcessed}件を保管へ移しました（戻せます）`, 'success');
      setAutoArchivePreview(null);
      load();
    } catch (e: any) {
      showMessage(userErrorMessage(e, '古い記事を保管へ移す処理'), 'error');
      load({ silent: true });
    } finally {
      setAutoArchiveRunning(false);
    }
  };

  const handleRestoreArchive = async () => {
    const ids = restoreArchiveId.split(/[,、\s]+/).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length === 0 || restoreArchiveRunning) return;
    try {
      setRestoreArchiveRunning(true);
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore_archive', ids }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '復元に失敗しました');
      showMessage(json.message || '復元しました', json.restoredCount > 0 ? 'success' : 'error');
      setActionResult({
        title: '保管から戻した結果',
        lines: [
          ...(json.restoredItems || []).map((a: any) => ({
            id: a.id,
            title: a.title || '(無題)',
            detail: '承認待ちへ復元',
          })),
          ...(json.skippedIds?.length
            ? [{
                title: `復元できなかった記事: ${json.skippedIds.map((id: number) => `#${id}`).join(', ')}`,
                detail: '保管へ移した記事ではないため対象外',
                tone: 'warning' as const,
              }]
            : []),
        ],
      });
      if (json.restoredCount > 0) {
        setRestoreArchiveId('');
        load({ silent: true, bypassCache: true });
      }
    } catch (e: any) {
      showMessage(userErrorMessage(e, '保管から戻す処理'), 'error');
    } finally {
      setRestoreArchiveRunning(false);
    }
  };

  // 🧩 複数チャンプ自動分解（SPEC 58 §3.6: dryRunで分解案全件＋未特定推定を確認→確認ダイアログ→3件ずつ実行）
  const [autoDecomposeRunning, setAutoDecomposeRunning] = useState(false);
  const [autoDecomposePreview, setAutoDecomposePreview] = useState<AutoDecomposePreview | null>(null);
  const [autoDecomposeProgress, setAutoDecomposeProgress] = useState('');
  // 実行結果は理由付きで消えないパネルに残す（SPEC 58 §3.6）。次のdryRunでクリアする
  const [autoDecomposeResults, setAutoDecomposeResults] = useState<AutoDecomposeResultItem[]>([]);
  const handleAutoDecompose = async () => {
    if (autoDecomposeRunning) return;
    try {
      setAutoDecomposeRunning(true);
      setAutoDecomposeProgress('');
      setAutoDecomposeResults([]);
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auto_decompose', dryRun: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || '自動分解対象の確認に失敗しました');
      setAutoDecomposePreview({
        totalEligible: json.totalEligible || 0,
        passBreakdown: json.passBreakdown || { pass1: 0, pass2: 0 },
        skippedReasons: json.skippedReasons || {},
        plan: json.plan || [],
        unknown: json.unknown || {
          total: 0,
          breakdown: { singleCandidate: 0, multiCandidate: 0, unidentified: 0 },
          singleCandidateAutoPassReady: 0,
          sample: [],
        },
      });
    } catch (e: any) {
      showMessage(userErrorMessage(e, '複数チャンプ自動分解の事前確認'), 'error');
    } finally {
      setAutoDecomposeRunning(false);
    }
  };

  const executeAutoDecompose = async (limit: number) => {
    if (!autoDecomposePreview || autoDecomposePreview.totalEligible === 0 || autoDecomposeRunning) return;
    // 実行件数の上限（SPEC 58 §3.6 段階実行）: 分解案の先頭から limit 件だけ実行する
    const ids = autoDecomposePreview.plan.map((p) => p.id).slice(0, limit);
    if (ids.length === 0) return;
    if (!confirm(`表示中の分解案の先頭${ids.length}件を自動分解しますか？（LLM呼び出しは最大${ids.length}回。子知見は品質ゲート通過分だけ教本へ統合し、失敗した記事は承認待ちのまま残ります）`)) {
      return;
    }
    const allResults: AutoDecomposeResultItem[] = [];
    setLastApproval(null); // SPEC 68 #198
    try {
      setAutoDecomposeRunning(true);
      setAutoDecomposeResults([]);
      let decomposed = 0;
      const failedIds: number[] = [];
      const skippedIds: number[] = [];
      // 1件＝LLM 1回のため3件ずつ順次送る。失敗しても残りを続行し、最後に集計する
      for (let i = 0; i < ids.length; i += 3) {
        const batch = ids.slice(i, i + 3);
        setAutoDecomposeProgress(`自動分解中... ${Math.min(i + batch.length, ids.length)}/${ids.length}件（分解済み${decomposed}件・失敗${failedIds.length}件・見送り${skippedIds.length}件）`);
        const res = await fetch('/api/knowledge/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'auto_decompose', dryRun: false, ids: batch, limit: batch.length }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || '自動分解処理中にエラーが発生しました');
        for (const r of json.results || []) {
          // reason/message/skippedLowQuality を捨てず、IDごとの結果一覧に残す
          allResults.push(r as AutoDecomposeResultItem);
          if (r.status === 'decomposed') decomposed++;
          else if (r.status === 'failed') failedIds.push(r.id);
          else skippedIds.push(r.id);
        }
        setAutoDecomposeResults([...allResults]);
      }
      const detail = [
        failedIds.length > 0 ? `失敗ID: ${failedIds.join(', ')}` : '',
        skippedIds.length > 0 ? `見送りID: ${skippedIds.join(', ')}` : '',
      ].filter(Boolean).join(' / ');
      showMessage(
        `🧩 ${decomposed}件を自動分解して統合しました（失敗${failedIds.length}件・見送り${skippedIds.length}件は承認待ちのまま${detail ? `。${detail}` : ''}。理由は実行結果パネルに表示しています）`,
        failedIds.length > 0 ? 'error' : 'success'
      );
      setAutoDecomposePreview(null);
      setAutoDecomposeProgress('');
      setRecentAutoRefresh((n) => n + 1);
      load();
    } catch (e: any) {
      // 途中まで終わった分の結果・理由はパネルに残す
      if (allResults.length > 0) setAutoDecomposeResults([...allResults]);
      showMessage(userErrorMessage(e, '複数チャンプ自動分解'), 'error');
      load({ silent: true });
    } finally {
      setAutoDecomposeRunning(false);
    }
  };

  // プレビューの読み込み
  const openPreview = async (item: ReviewItem) => {
    setPreviewModalItem(item);
    setPreviewLoading(true);
    setPreviewData(null);
    setModalError(null);
    try {
      const edit = edits[item.id] || defaultEdit(item);
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          title: edit.title,
          content: edit.content,
          champion: edit.champion,
          enemyChampion: edit.enemyChampion,
          lane: edit.lane,
          includeLaneGuide: edit.includeLaneGuide,
          includeFactMerge: edit.includeFactMerge,
          source_url: item.source_url,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
          return;
        }
        throw new Error(json.error || 'プレビューの生成に失敗しました');
      }
      setPreviewData(json);
      // SPEC 68 #211: このプレビューを生成した条件を記録し、以後の変更を検知する
      setPreviewBaseline({ id: item.id, edit: { ...edit } });
      setEditedLaneSectionText(json.laneGuidePreview?.sectionText || '');

      // 各フィールドの選択ステート初期化（更新がある項目はデフォルトでチェックON）
      const init = initialSelections(Array.isArray(json.factPreviews) ? json.factPreviews : []);
      setSelectedFactFields(init.fields);
      setLineDestinations(init.lines);

      // 初期タブの決定（対面記事指定時は対面優先、それ以外は教本優先）
      if (json.matchupPreviews?.length > 0 && edit.enemyChampion) {
        setPreviewTab('matchup');
      } else if (json.championPreviews?.length > 0) {
        setPreviewTab('strategy');
      } else if (json.laneGuidePreview) {
        setPreviewTab('lane');
      } else {
        setPreviewTab('facts');
      }
    } catch (e: any) {
      showMessage(userErrorMessage(e, '統合先プレビューの生成'), 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  // ✂️ 攻略メモの分解プレビューの読み込み
  const openDecompose = async (item: ReviewItem) => {
    setDecomposeModalItem(item);
    setDecomposeLoading(true);
    setDecomposeError(null);
    setDecomposeInsights([]);
    try {
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'decompose_preview',
          id: item.id,
          title: item.title,
          content: item.content,
          source_url: item.source_url,
        }),
      });
      const rawText = await res.text();
      let json: any = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error(`サーバー側で問題が発生しました（詳細コード: HTTP ${res.status}）`);
      }
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
          return;
        }
        throw new Error(json.error || '知見の分解に失敗しました');
      }
      setDecomposeInsights(json.insights || []);
    } catch (e: any) {
      setDecomposeError(userErrorMessage(e, '知見の分解'));
    } finally {
      setDecomposeLoading(false);
    }
  };

  // ✂️ 分割知見の保存実行
  const saveDecomposed = async (selectedInsights: DecomposedInsight[]) => {
    if (!decomposeModalItem || selectedInsights.length === 0) return;
    setLastApproval(null); // SPEC 68 #198
    setBusy(true);
    try {
      const res = await fetch('/api/knowledge/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'decompose_save',
          parentId: decomposeModalItem.id,
          insights: selectedInsights,
          source_url: decomposeModalItem.source_url,
        }),
      });
      const rawText = await res.text();
      let json: any = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error(`サーバー側で問題が発生しました（詳細コード: HTTP ${res.status}）`);
      }
      if (!res.ok) {
        if (res.status === 401) {
          window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
          return;
        }
        throw new Error(json.error || '分割知見の保存に失敗しました');
      }
      const parentId = decomposeModalItem.id;
      const parentTitle = decomposeModalItem.title || '(無題)';
      const count = selectedInsights.length;
      // 親記事を画面の一覧から即座に除外（分解完了扱い）
      removeFromList([parentId]);
      showMessage(json.message || `⚡ 元記事を完了とし、${count}件の知見を教本へ直接統合しました！`, 'success');
      setActionResult({
        title: '分解保存の実行結果',
        lines: resultLinesFromData(json, `#${parentId} ${parentTitle}`),
      });
      setDecomposeModalItem(null);
      // 未承認一覧の件数再取得
      load({ silent: true });
    } catch (e: any) {
      setDecomposeError(userErrorMessage(e, '分割した知見の保存'));
    } finally {
      setBusy(false);
    }
  };

  const updateEditField = (id: number, patch: Partial<ItemEditState>) => {
    setEdits((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || { champion: '', title: '', content: '', lane: 'COMMON', includeLaneGuide: false, includeFactMerge: true }),
        ...patch,
      },
    }));
  };

  const toggle = (set: Set<number>, id: number) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  };

  // ⌨️ キーボードショートカット (J/K:移動 A:即時承認 X:却下 D:分解 P:プレビュー Esc:モーダル閉じる)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // フォーム入力中（input, textarea, select）はキー操作を安全にスキップ
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toUpperCase();
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
      if (isInput) return;

      // モーダルが開いている時の Esc キー操作
      if (previewModalItem || decomposeModalItem || reanalyzeItems || compareItem) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPreviewModalItem(null);
          setDecomposeModalItem(null);
          setReanalyzeItems(null);
          setCompareItem(null);
        }
        return;
      }

      if (items.length === 0) return;

      const key = e.key.toLowerCase();

      // J / ArrowDown: 次のカードへフォーカス
      if (key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev < items.length - 1 ? prev + 1 : 0;
          const targetId = items[next]?.id;
          const el = document.querySelector(`[data-review-card="${targetId}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
        return;
      }

      // K / ArrowUp: 前のカードへフォーカス
      if (key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = prev > 0 ? prev - 1 : items.length - 1;
          const targetId = items[next]?.id;
          const el = document.querySelector(`[data-review-card="${targetId}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return next;
        });
        return;
      }

      // 現在フォーカスされているアイテムの取得
      const currentItem = focusedIndex >= 0 && focusedIndex < items.length ? items[focusedIndex] : null;
      if (!currentItem) return;

      // Space: 選択トグル（チェックボックスのON/OFF）
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        setSelected((prev) => toggle(prev, currentItem.id));
        return;
      }

      // Enter / P: プレビュー確認
      if (e.key === 'Enter' || key === 'p') {
        e.preventDefault();
        openPreview(currentItem);
        return;
      }

      // A: 確認付き承認（統合）
      if (key === 'a') {
        e.preventDefault();
        approveOne(currentItem, { fromKeyboard: true });
        return;
      }

      // X: 却下
      if (key === 'x') {
        e.preventDefault();
        rejectOne(currentItem);
        return;
      }

      // D: 攻略メモの分解
      if (key === 'd') {
        e.preventDefault();
        if (!currentItem.is_atomic) {
          openDecompose(currentItem);
        }
        return;
      }

      // E: 詳細・修正アコーディオンの開閉トグル
      if (key === 'e') {
        e.preventDefault();
        setCollapsedDetails((prev) => toggle(prev, currentItem.id));
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [items, focusedIndex, previewModalItem, decomposeModalItem, reanalyzeItems, compareItem, edits]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <AdminNavHeader
          title="攻略メモの確認と取り込み"
          subtitle="YouTube解析で作られた攻略メモを確認し、承認したものを辞典とレーン別の基本へ取り込みます。"
          action={
            <Link
              href="/lane-guides"
              target="_blank"
              className="text-sm text-amber-400 hover:text-amber-300 flex items-center gap-1 font-bold px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 min-h-[44px]"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>レーン別の基本 ↗</span>
            </Link>
          }
        />

        {/* メッセージ */}
        {message && (
          <div className={`p-4 rounded-xl border text-sm font-semibold flex items-center gap-2 ${
            message.type === 'success' ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-400' : 'bg-rose-950/30 border-rose-800/60 text-rose-400'
          }`}>
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span className="break-words">{message.text}</span>
            <button type="button" onClick={closeMessage} aria-label="通知を閉じる" className="ml-auto shrink-0 px-2 py-1 rounded-lg border border-current/30 text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer">閉じる</button>
          </div>
        )}

        {/* SPEC 58 §3.7: 直近の操作結果は閉じるまで残し、何が起きたか後から確認できる */}
        {actionResult && (
          <ActionResultPanel
            title={actionResult.title}
            lines={actionResult.lines}
            onClose={() => setActionResult(null)}
          />
        )}

        {/* SPEC 68 #198: 1件承認の直後だけ出す取り消し導線（次の統合操作で消える） */}
        {lastApproval && (
          <div
            role="status"
            className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-40 p-3.5 rounded-2xl bg-zinc-900 border border-emerald-700/70 shadow-2xl space-y-2"
          >
            <p className="text-xs text-zinc-200 leading-relaxed">
              「<span className="font-bold text-white">{lastApproval.title}</span>」を承認しました。
              誤承認なら今のうちに取り消せます（教本・辞典は統合前に復元。レーンガイド・対面DBへの追記は戻りません）。
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={undoLastApproval}
                disabled={undoingApproval || busy}
                className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black cursor-pointer disabled:opacity-50 min-h-[44px] inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {undoingApproval ? '取り消し中...' : '承認を取り消して未承認へ戻す'}
              </button>
              <button
                type="button"
                onClick={() => setLastApproval(null)}
                disabled={undoingApproval}
                className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer disabled:opacity-50 min-h-[44px]"
              >
                閉じる
              </button>
            </div>
          </div>
        )}

        {/* 内訳・優先順位は常時表示し、どこから何件残っているかを見て1件ずつ判断できるようにする */}
        <ReviewBacklogSummary
          summary={backlogSummary || summarizeReviewBacklog(items)}
          activeSearchQuery={searchQuery}
          onSelectChampionFilter={(term) => setSearchQuery(term)}
          groupByChampion={groupByChampion}
          setGroupByChampion={setGroupByChampion}
          activeQuality={quality}
          onSelectQuality={setQuality}
          sortLabel={
            ({
              priority: '優先度順（承認候補・鮮度・古さ）',
              facts_desc: '事実・知見数順',
              created_asc: '登録古い順',
              created_desc: '登録新しい順',
              channel_asc: 'チャンネル順',
              volume_desc: 'ボリューム順',
              title_asc: 'タイトル順',
            } as Record<string, string>)[sort] || sort
          }
        />

        {/* 🤖 最近の自動承認履歴（おかしな統合を1クリックで取り消す） */}
        <RecentAutoApprovedPanel
          refreshSignal={recentAutoRefresh}
          onRolledBack={() => load({ silent: true, bypassCache: true })}
          onNotify={showMessage}
        />

        <ReviewControlBar
          type={type} setType={setType} channel={channel} setChannel={setChannel} channels={channels}
          totalAll={totalAll} total={total} displayedCount={items.length} sort={sort} setSort={setSort} searchQuery={searchQuery} setSearchQuery={setSearchQuery}
          lane={lane} setLane={setLane} laneCounts={laneCounts} loading={loading} onReload={() => load()}
          quality={quality} setQuality={setQuality} qualityCounts={qualityCounts}
          onAutoPass={handleAutoPass} autoPassRunning={autoPassRunning}
          onAutoArchive={handleAutoArchive} autoArchiveRunning={autoArchiveRunning}
          onAutoDecompose={handleAutoDecompose} autoDecomposeRunning={autoDecomposeRunning}
        />

        {autoPassPreview && (
          <AutoPassPreviewPanel
            preview={autoPassPreview}
            running={autoPassRunning}
            onExecute={executeAutoPass}
            onClose={() => setAutoPassPreview(null)}
          />
        )}
        {autoDecomposePreview && (
          <AutoDecomposePanel
            preview={autoDecomposePreview}
            running={autoDecomposeRunning}
            progress={autoDecomposeProgress}
            onExecute={executeAutoDecompose}
            onClose={() => setAutoDecomposePreview(null)}
          />
        )}
        {autoDecomposeResults.length > 0 && (
          <AutoDecomposeResultsPanel
            results={autoDecomposeResults}
            onClose={() => setAutoDecomposeResults([])}
          />
        )}
        {autoArchivePreview && (
          <AutoArchivePanel
            preview={autoArchivePreview}
            running={autoArchiveRunning}
            onExecute={executeAutoArchive}
            onClose={() => setAutoArchivePreview(null)}
            restoreId={restoreArchiveId}
            setRestoreId={setRestoreArchiveId}
            onRestore={handleRestoreArchive}
            restoring={restoreArchiveRunning}
          />
        )}

        {/* 一括操作バー ＆ キーボードショートカットガイド */}
        {items.length > 0 && (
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
              {(() => {
                const determinedItems = items.filter((i) => (!i.isLaneGeneral || !!i.detectedChampionsJa) && !i.isMultiChampion);
                if (determinedItems.length === 0) return null;
                const isAllDeterminedSelected = determinedItems.length > 0 && determinedItems.every((i) => selected.has(i.id));
                return (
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
                );
              })()}

              {/* カード一括開閉トグル */}
              <button
                type="button"
                onClick={() => {
                  const allCollapsed = items.length > 0 && items.every((i) => collapsedDetails.has(i.id));
                  setCollapsedDetails(allCollapsed ? new Set() : new Set(items.map((i) => i.id)));
                }}
                className="px-3 py-2.5 rounded-lg border border-zinc-700 bg-zinc-800/80 hover:border-amber-500/60 text-zinc-300 hover:text-white text-xs font-bold transition cursor-pointer min-h-[44px] inline-flex items-center justify-center"
                title="表示中のカードの詳細を一括で開閉します"
              >
                {items.length > 0 && items.every((i) => collapsedDetails.has(i.id)) ? 'すべて展開' : 'すべて折りたたむ'}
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
                <button onClick={() => batch('approve')} disabled={busy} className="px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 選択分を一括承認（複数チャンプは自動で分解）
                </button>
                <button
                  onClick={startBatchReanalysis}
                  disabled={busy}
                  className="px-3 py-2.5 rounded-lg bg-amber-600/30 border border-amber-500/60 hover:bg-amber-600/50 text-amber-200 text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]"
                  title="選択した記事のうち、YouTube動画の記事をまとめて再解析します"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" /> 選択分を一括再解析
                </button>
                <button onClick={() => batch('reject')} disabled={busy} className="px-3 py-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-400 text-sm font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 min-h-[44px]">
                  <XCircle className="w-3.5 h-3.5" /> 選択分を却下
                </button>
              </div>
            )}
          </div>
        )}

        <datalist id="roster-champions">
          {roster.map((c) => <option key={c.id} value={c.name}>{c.id}</option>)}
        </datalist>

        {/* 記事カード一覧（SPEC 56 高10: フィルター切替時のローディング表示と未承認0件の誤表示解消） */}
        <div className="space-y-4">
          {loading && (
            <div className="text-sm text-amber-300 text-center py-4 bg-zinc-900/60 border border-amber-500/30 rounded-xl animate-pulse">
              絞り込み結果を読み込み中...
            </div>
          )}
          {!loading && items.length === 0 && (
            <div className="text-sm text-zinc-400 text-center py-12 px-4 bg-zinc-900/40 border border-zinc-800 rounded-xl space-y-3">
              <p>
                {totalAll === 0
                  ? '承認待ちの記事はありません。新しい記事が届くと、ここに表示されます。'
                  : `現在の絞り込み条件に一致する記事はありません（承認待ちは全${totalAll}件あります）。`}
              </p>
              {totalAll > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setType('');
                    setChannel('');
                    setLane('ALL');
                    setSearchQuery('');
                    setQuality('');
                  }}
                  className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black cursor-pointer transition min-h-[44px]"
                >
                  絞り込みをすべて解除して全件を見る
                </button>
              )}
            </div>
          )}

          {groupByChampion
            ? groupItemsByChampionOldestFirst(items).map((grp) => (
                <div key={grp.champLabel} className="space-y-2.5">
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-zinc-900/90 border border-zinc-800 text-sm">
                    <span className="font-black text-amber-300">
                      🎯 {grp.champLabel}
                    </span>
                    <span className="text-xs font-mono text-zinc-400">
                      {grp.items.length}件（古い順）
                    </span>
                  </div>
                  {grp.items.map((item) => {
                    const idx = items.findIndex((x) => x.id === item.id);
                    return (
                      <ReviewItemCard
                        key={item.id}
                        item={item}
                        edit={edits[item.id] || defaultEdit(item)}
                        isOpen={expanded.has(item.id)}
                        isDetailsOpen={!collapsedDetails.has(item.id)}
                        isSelected={selected.has(item.id)}
                        isFocused={focusedIndex === idx}
                        channel={channel}
                        busy={busy}
                        onCardClick={() => setFocusedIndex(idx)}
                        onToggleSelect={() => setSelected((s) => toggle(s, item.id))}
                        onToggleExpand={() => setExpanded((s) => toggle(s, item.id))}
                        onToggleDetails={() => setCollapsedDetails((s) => toggle(s, item.id))}
                        setChannel={setChannel}
                        onEdit={(patch) => updateEditField(item.id, patch)}
                        onApprove={() => approveOne(item)}
                        onPreview={() => openPreview(item)}
                        onReject={() => rejectOne(item)}
                        onDecompose={() => openDecompose(item)}
                        onReanalyze={() => setReanalyzeItems([item])}
                        onCompare={() => setCompareItem(item)}
                        onDiscardReanalysis={() => discardReanalysis(item)}
                        onReload={() => load({ silent: true })}
                        processingAction={processingMap[item.id] || null}
                        queuePosition={`表示中 ${idx + 1} / ${items.length}件目`}
                      />
                    );
                  })}
                </div>
              ))
            : items.map((item, idx) => (
                <ReviewItemCard
                  key={item.id}
                  item={item}
                  edit={edits[item.id] || defaultEdit(item)}
                  isOpen={expanded.has(item.id)}
                  isDetailsOpen={!collapsedDetails.has(item.id)}
                  isSelected={selected.has(item.id)}
                  isFocused={focusedIndex === idx}
                  channel={channel}
                  busy={busy}
                  onCardClick={() => setFocusedIndex(idx)}
                  onToggleSelect={() => setSelected((s) => toggle(s, item.id))}
                  onToggleExpand={() => setExpanded((s) => toggle(s, item.id))}
                  onToggleDetails={() => setCollapsedDetails((s) => toggle(s, item.id))}
                  setChannel={setChannel}
                  onEdit={(patch) => updateEditField(item.id, patch)}
                  onApprove={() => approveOne(item)}
                  onPreview={() => openPreview(item)}
                  onReject={() => rejectOne(item)}
                  onDecompose={() => openDecompose(item)}
                  onReanalyze={() => setReanalyzeItems([item])}
                  onCompare={() => setCompareItem(item)}
                  onDiscardReanalysis={() => discardReanalysis(item)}
                  onReload={() => load({ silent: true })}
                  processingAction={processingMap[item.id] || null}
                  queuePosition={`表示中 ${idx + 1} / ${items.length}件目`}
                />
              ))}
        </div>

        {/* 描画上限と総件数の明示＋さらに読み込む */}
        {!loading && total > 0 && (
          <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 rounded-xl bg-zinc-900/70 border border-zinc-800 text-sm text-zinc-400">
            <span>
              該当 <b className="text-zinc-100 font-mono">{total}</b> 件中{' '}
              <b className="text-amber-300 font-mono">{items.length}</b> 件を表示中
            </span>
            {items.length < total && (
              <button
                type="button"
                onClick={() => setDisplayLimit((prev) => prev + 10)}
                className="px-4 py-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-bold transition-colors min-h-[44px] inline-flex items-center justify-center"
              >
                さらに10件読み込む（残り {total - items.length} 件）
              </button>
            )}
          </div>
        )}

        {/* 👁️ 統合先プレビュー＆修正モーダル */}
        {previewModalItem && (
          <PreviewModal
            edit={edits[previewModalItem.id]}
            previewData={previewData}
            previewLoading={previewLoading}
            conditionsDirty={previewConditionsDirty}
            previewTab={previewTab}
            setPreviewTab={setPreviewTab}
            modalError={modalError}
            busy={busy}
            selectedFactFields={selectedFactFields}
            setSelectedFactFields={setSelectedFactFields}
            lineDestinations={lineDestinations}
            setLineDestinations={setLineDestinations}
            editedLaneSectionText={editedLaneSectionText}
            setEditedLaneSectionText={setEditedLaneSectionText}
            onClose={() => setPreviewModalItem(null)}
            onEdit={(patch) => updateEditField(previewModalItem.id, patch)}
            onRecalculate={() => openPreview(previewModalItem)}
            onApprove={() => approveOne(previewModalItem)}
          />
        )}

        {/* 🔁 再解析の依頼 */}
        {reanalyzeItems && reanalyzeItems.length > 0 && (
          <ReanalyzeModal
            items={reanalyzeItems}
            busy={busy}
            onClose={() => setReanalyzeItems(null)}
            onSubmit={(req) => requestReanalysis(reanalyzeItems, req)}
          />
        )}

        {/* 🆚 再解析版と元の記事の比較 */}
        {compareItem && (
          <CompareModal
            item={compareItem}
            busy={busy}
            onClose={() => setCompareItem(null)}
            onAdopt={() => { const it = compareItem; setCompareItem(null); openPreview(it); }}
            onDiscard={() => discardReanalysis(compareItem)}
            onReanalyzeAgain={() => { setReanalyzeItems([compareItem]); setCompareItem(null); }}
          />
        )}

        {/* ✂️ 複数チャンピオンへの攻略メモの分解モーダル */}
        {decomposeModalItem && (
          <DecomposeModal
            parentTitle={decomposeModalItem.title}
            parentId={decomposeModalItem.id}
            sourceUrl={decomposeModalItem.source_url}
            loading={decomposeLoading}
            insights={decomposeInsights}
            error={decomposeError}
            busy={busy}
            onClose={() => setDecomposeModalItem(null)}
            onSave={(selectedInsights) => saveDecomposed(selectedInsights)}
            onRetry={() => openDecompose(decomposeModalItem)}
          />
        )}
      </div>
    </div>
  );
}
