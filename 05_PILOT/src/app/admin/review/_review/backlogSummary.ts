import type { ReviewItem } from './types';

/**
 * Pilot 指示文39・42: 記事承認画面（/admin/review）の滞留サマリー集計＆
 * 同一チャンピオン連続処理用グルーピングの純粋関数。
 *
 * - 分類（チャンプ確定／複数チャンプ／チャンプ未定）は /api/knowledge/review の絞り込み側と
 *   完全に同一の判定を使い、3区分の合計が承認待ち総数と必ず一致することを保証する（SPEC 42）。
 */

export type ReviewCategoryKey = 'determined' | 'multi' | 'unknown';

export interface ChampionBacklogCount {
  label: string;
  count: number;
  searchTerm: string;
}

export interface ReviewBacklogBreakdown {
  determined: number;
  multi: number;
  unknown: number;
}

export interface ReviewBacklogSummaryData {
  totalPending: number;
  oldestDays: number | null;
  oldestDate: string | null;
  breakdown: ReviewBacklogBreakdown;
  determinedByChampion: ChampionBacklogCount[];
}

export interface ChampionReviewGroup {
  champLabel: string;
  items: ReviewItem[];
  oldestCreatedAtMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * /api/knowledge/review の絞り込み側（qualityCounts）と完全に同一の3区分判定。
 */
export function classifyReviewItemCategory(
  item: Partial<Pick<ReviewItem, 'isMultiChampion' | 'isLaneGeneral' | 'detectedChampionsJa'>>,
): ReviewCategoryKey {
  if (item.isMultiChampion) return 'multi';
  if (!item.isLaneGeneral || Boolean(item.detectedChampionsJa)) return 'determined';
  return 'unknown';
}

export function resolveItemChampionLabel(
  item: Pick<ReviewItem, 'currentChampNamesJa' | 'detectedChampionsJa' | 'champion' | 'isLaneGeneral' | 'isMultiChampion'>,
): string {
  const cat = classifyReviewItemCategory(item);
  if (cat === 'multi') return '複数チャンプ';
  if (cat === 'unknown') return 'チャンプ未定';
  const raw = (item.currentChampNamesJa || item.detectedChampionsJa || item.champion || '').trim();
  if (!raw || raw.toLowerCase() === 'unknown' || raw === '未定') {
    return 'チャンプ未定';
  }
  return raw;
}

/**
 * 承認待ち一覧（全件）から滞留サマリー（総数・最古日数・3区分内訳・チャンプ確定時のチャンピオン別内訳）を集計する。
 */
export function summarizeReviewBacklog(
  items: Pick<ReviewItem, 'created_at' | 'currentChampNamesJa' | 'detectedChampionsJa' | 'champion' | 'isLaneGeneral' | 'isMultiChampion'>[],
  now: Date = new Date(),
): ReviewBacklogSummaryData {
  if (items.length === 0) {
    return {
      totalPending: 0,
      oldestDays: null,
      oldestDate: null,
      breakdown: { determined: 0, multi: 0, unknown: 0 },
      determinedByChampion: [],
    };
  }

  let oldestMs = Infinity;
  const breakdown: ReviewBacklogBreakdown = { determined: 0, multi: 0, unknown: 0 };
  const determinedChampCounts = new Map<string, number>();

  for (const item of items) {
    const ms = new Date(item.created_at).getTime();
    if (Number.isFinite(ms) && ms < oldestMs) {
      oldestMs = ms;
    }

    const cat = classifyReviewItemCategory(item);
    breakdown[cat] += 1;

    if (cat === 'determined') {
      const label = resolveItemChampionLabel(item);
      determinedChampCounts.set(label, (determinedChampCounts.get(label) || 0) + 1);
    }
  }

  const oldestDays =
    Number.isFinite(oldestMs) && oldestMs !== Infinity
      ? Math.max(0, Math.floor((now.getTime() - oldestMs) / DAY_MS))
      : null;

  const oldestDate =
    Number.isFinite(oldestMs) && oldestMs !== Infinity
      ? new Date(oldestMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : null;

  const determinedByChampion: ChampionBacklogCount[] = Array.from(determinedChampCounts.entries())
    .map(([label, count]) => ({
      label,
      count,
      searchTerm: label.split(/[,、/]/)[0].trim(),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja'));

  return {
    totalPending: items.length,
    oldestDays,
    oldestDate,
    breakdown,
    determinedByChampion,
  };
}

/**
 * 承認待ち記事を同一チャンピオンごとにグルーピングする。
 * 各グループ内は古い順（created_at 昇順）、グループ同士も最古記事が古い順に並べる。
 */
export function groupItemsByChampionOldestFirst(items: ReviewItem[]): ChampionReviewGroup[] {
  const map = new Map<string, ReviewItem[]>();
  for (const item of items) {
    const label = resolveItemChampionLabel(item);
    const list = map.get(label) || [];
    list.push(item);
    map.set(label, list);
  }

  return Array.from(map.entries())
    .map(([champLabel, groupItems]) => {
      const sorted = [...groupItems].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
      const oldestCreatedAtMs = sorted.length > 0 ? new Date(sorted[0].created_at).getTime() : Infinity;
      return {
        champLabel,
        items: sorted,
        oldestCreatedAtMs,
      };
    })
    .sort((a, b) => a.oldestCreatedAtMs - b.oldestCreatedAtMs);
}
