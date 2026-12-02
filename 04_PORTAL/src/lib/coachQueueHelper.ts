/**
 * 自動振り返り (soloq-coach) におけるキュー別の未分析試合抽出ヘルパー。
 *
 * - ソロ (420) とフレックス (440) で独立したマーカーを管理する（Pilot 指示文29）。
 * - 取得済みの直近 matchIds（新しい順）から、マーカーより新しい未分析試合を
 *   古い順（過去 → 最新）で返す。
 * - マーカーは1試合分析が完了するたびに進めるため、途中で時間予算により打ち切られても
 *   次回実行時に残りの試合から再開できる。
 */

export const QUEUE_SOLO_DUO = 420;
export const QUEUE_FLEX = 440;

export function selectUnanalyzedMatchIds(
  matchIds: string[],
  lastAnalyzed: string | null | undefined,
): string[] {
  if (!matchIds.length) return [];

  if (!lastAnalyzed) {
    // 初回（マーカー未設定）: 直近リストの全件を古い順に処理する。
    // 時間予算で途中打ち切りしても、完了した分だけマーカーが進み翌日に再開できる。
    return [...matchIds].reverse();
  }

  const idx = matchIds.indexOf(lastAnalyzed);
  if (idx === -1) {
    // マーカーが直近リストに含まれないほど古い場合も、直近リスト全件を古い順に処理する。
    return [...matchIds].reverse();
  }

  if (idx === 0) {
    return [];
  }

  // lastAnalyzed より新しくプレイされた試合を古い順（過去 → 最新）に並べる
  return matchIds.slice(0, idx).reverse();
}

export function getQueueDisplayLabel(queueId: number | null | undefined): string {
  if (queueId === QUEUE_FLEX) return 'フレックス';
  return 'ソロQ';
}
