/**
 * /admin/review（記事の承認）の高速回遊・安全判定用純粋ヘルパー。
 */

function normalizeCandidateChampion(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.toLowerCase() === 'unknown') return '';
  return s;
}

/**
 * 編集欄のチャンピオン入力値を優先し、空または unknown なら元の item.champion へフォールバックする。
 */
export function resolveEffectiveChampion(
  editChampion: string | null | undefined,
  itemChampion: string | null | undefined,
): string {
  return normalizeCandidateChampion(editChampion) || normalizeCandidateChampion(itemChampion);
}

/**
 * 即時承認ボタンを有効にできるか判定する。
 * 複数チャンプ記事は自動分解承認できるため常に true、単一記事は編集後を含む有効チャンピオン名が必要。
 */
export function canQuickApproveItem(params: {
  isMultiChampion?: boolean;
  editChampion?: string | null;
  itemChampion?: string | null;
}): boolean {
  if (params.isMultiChampion) return true;
  return resolveEffectiveChampion(params.editChampion, params.itemChampion) !== '';
}

/**
 * 1枚モードの「後回し」用。対象記事を配列の末尾へ回した新しい配列を返す。
 */
export function rotateDeferredItem<T extends { id: number }>(
  items: readonly T[],
  targetId: number,
): T[] {
  if (items.length <= 1) return [...items];
  const idx = items.findIndex((i) => i.id === targetId);
  if (idx < 0 || idx === items.length - 1) return [...items];
  const next = items.slice(0, idx).concat(items.slice(idx + 1));
  next.push(items[idx]);
  return next;
}

/**
 * 表示中バッチをすべてさばき終えた際、サーバー側に残件があれば自動補充すべきか判定する。
 */
export function shouldAutoRefillAfterRemoval(params: {
  remainingVisibleCount: number;
  remainingServerTotal: number;
  isLoading: boolean;
  isBusy: boolean;
}): boolean {
  return (
    params.remainingVisibleCount === 0 &&
    params.remainingServerTotal > 0 &&
    !params.isLoading &&
    !params.isBusy
  );
}
