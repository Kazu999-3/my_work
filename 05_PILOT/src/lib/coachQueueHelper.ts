// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/coachQueueHelper.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/coachQueueHelper.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

/**
 * 自動振り返り (soloq-coach) におけるキュー別の未分析試合抽出ヘルパー。
 *
 * - ソロ (420) とフレックス (440) で独立したマーカーを管理する（Pilot 指示文29）。
 * - 取得済みの直近 matchIds（新しい順）から、マーカーより新しい未分析試合を
 *   古い順（過去 → 最新）で返す。
 * - 実際の処理順は最新1件先行＋残り古い順（SPEC 76、orderUnanalyzedForProcessing）。
 * - マーカーは古い側から連続完了した範囲の末尾だけを指す（contiguousMarkerAfter）。
 *   途中で時間予算により打ち切られても、次回実行時に残りの試合から再開できる。
 */

export const QUEUE_SOLO_DUO = 420;
export const QUEUE_FLEX = 440;
export const QUEUE_NORMAL_DRAFT = 400;
export const QUEUE_NORMAL_BLIND = 430;
export const QUEUE_SWIFTPLAY = 480;
export const QUEUE_QUICKPLAY = 490;

/** サモナーズリフトのノーマル系キューID（ARAM 450 や特殊モードは除外） */
export const NORMAL_SR_QUEUE_IDS = new Set<number>([
  QUEUE_NORMAL_DRAFT,
  QUEUE_NORMAL_BLIND,
  QUEUE_SWIFTPLAY,
  QUEUE_QUICKPLAY,
]);

export const DEFAULT_COACH_NORMAL_RIOT_IDS = 'Kazu#4036';

export function isNormalSrQueue(queueId: number | null | undefined): boolean {
  return typeof queueId === 'number' && NORMAL_SR_QUEUE_IDS.has(queueId);
}

export interface RiotIdTarget {
  riotId: string;
  gameName: string;
  tagLine: string;
}

/**
 * 環境変数 COACH_NORMAL_RIOT_IDS（カンマ区切り、未設定時は既定値 Kazu#4036）をパースする。
 * 空文字（明示無効化: "none" / "-"）の場合は空配列を返す。
 */
export function parseNormalCoachRiotIds(raw?: string | null): RiotIdTarget[] {
  const source = raw === undefined || raw === null || raw.trim() === ''
    ? DEFAULT_COACH_NORMAL_RIOT_IDS
    : raw.trim();
  if (source.toLowerCase() === 'none' || source === '-') return [];

  const seen = new Set<string>();
  const targets: RiotIdTarget[] = [];
  for (const part of source.split(',')) {
    const trimmed = part.trim();
    const hashIdx = trimmed.indexOf('#');
    if (hashIdx <= 0 || hashIdx === trimmed.length - 1) continue;
    const gameName = trimmed.slice(0, hashIdx).trim();
    const tagLine = trimmed.slice(hashIdx + 1).trim();
    if (!gameName || !tagLine) continue;
    const riotId = `${gameName}#${tagLine}`;
    const key = riotId.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ riotId, gameName, tagLine });
  }
  return targets;
}

/**
 * ノーマル解析の対象アカウント一覧を組み立てる（SPEC 65）。
 * メインアカウント（例: Kazurin#4036）のノーマルもランクとは別枠で解析するため、
 * サブアカウント一覧（既定値含む）の先頭にメインアカウントを加え、重複を除く。
 * 明示無効化（"none" / "-"）の場合はメインアカウントも含めて対象なしとする。
 */
export function buildNormalCoachTargets(
  mainRiotId: string | null | undefined,
  raw?: string | null,
): RiotIdTarget[] {
  if (typeof raw === 'string' && (raw.trim().toLowerCase() === 'none' || raw.trim() === '-')) {
    return [];
  }
  const targets: RiotIdTarget[] = [];
  const seen = new Set<string>();
  const push = (t: RiotIdTarget) => {
    const key = t.riotId.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(t);
  };
  if (mainRiotId && mainRiotId.trim() !== '') {
    // メインアカウントは単体パース（既定値フォールバックを使わない）
    for (const t of parseNormalCoachRiotIds(mainRiotId)) push(t);
  }
  for (const t of parseNormalCoachRiotIds(raw)) push(t);
  return targets;
}

export type CoachQueueGroup = 'solo' | 'flex' | 'normal' | 'other';

/**
 * 弱点集計などを混ぜないためのキューグループ判定（SPEC 65）。
 * queue_id が null/undefined の旧行はソロQ扱い（既存の集計条件と一致させる）。
 */
export function coachQueueGroupOf(queueId: number | null | undefined): CoachQueueGroup {
  if (queueId === null || queueId === undefined || queueId === QUEUE_SOLO_DUO) return 'solo';
  if (queueId === QUEUE_FLEX) return 'flex';
  if (isNormalSrQueue(queueId)) return 'normal';
  return 'other';
}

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

/**
 * SPEC 76: 未分析試合（古い順）の処理順を決める。
 * 最新1件を先に処理し、残りは古い順のままにする。
 * 時間予算で打ち切られても最新試合はその日の実行で解析され、
 * 弱点再発集計の時系列逆転は最新1件分に限定される。
 */
export function orderUnanalyzedForProcessing(unanalyzedOldestFirst: string[]): string[] {
  if (unanalyzedOldestFirst.length <= 1) return [...unanalyzedOldestFirst];
  const newest = unanalyzedOldestFirst[unanalyzedOldestFirst.length - 1];
  return [newest, ...unanalyzedOldestFirst.slice(0, -1)];
}

/**
 * SPEC 76: マーカーとして保存してよい matchId を返す。
 * マーカーは「古い側から連続して完了している範囲の末尾」だけを指す。
 * 最新1件を先行完了しても間の未完了分がある間は進めず、
 * 途中の1件が失敗したらその手前で止める（翌日その試合から再試行できる）。
 * 連続完了が1件もなければ fallback（従来のマーカー）を返す。
 */
export function contiguousMarkerAfter(
  unanalyzedOldestFirst: string[],
  completed: ReadonlySet<string>,
  fallback: string | null | undefined,
): string | null {
  let marker: string | null = fallback ?? null;
  for (const matchId of unanalyzedOldestFirst) {
    if (!completed.has(matchId)) break;
    marker = matchId;
  }
  return marker;
}

export function getQueueDisplayLabel(queueId: number | null | undefined): string {
  if (queueId === QUEUE_FLEX) return 'フレックス';
  if (isNormalSrQueue(queueId)) return 'ノーマル';
  return 'ソロQ';
}
