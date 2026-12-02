import type { ReviewItem } from './types';

/**
 * Pilot 指示文39: 記事承認画面（/admin/review）の滞留サマリー集計＆
 * 同一チャンピオン連続処理用グルーピングの純粋関数。
 */

export interface ChampionBacklogCount {
  label: string;
  count: number;
  searchTerm: string;
}

export interface ReviewBacklogSummaryData {
  totalPending: number;
  oldestDays: number | null;
  oldestDate: string | null;
  byChampion: ChampionBacklogCount[];
}

export interface ChampionReviewGroup {
  champLabel: string;
  items: ReviewItem[];
  oldestCreatedAtMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function resolveItemChampionLabel(item: Pick<ReviewItem, 'currentChampNamesJa' | 'detectedChampionsJa' | 'champion' | 'isLaneGeneral' | 'isMultiChampion'>): string {
  if (item.isMultiChampion) return '複数チャンプ';
  const raw = (item.currentChampNamesJa || item.detectedChampionsJa || item.champion || '').trim();
  if (!raw || raw.toLowerCase() === 'unknown' || raw === '未定') {
    return item.isLaneGeneral ? 'レーン一般・マクロ' : 'チャンプ未定';
  }
  return raw;
}

/**
 * 承認待ち一覧から滞留サマリー（総数・最古の承認待ち日数・チャンピオン別内訳）を集計する。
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
      byChampion: [],
    };
  }

  let oldestMs = Infinity;
  const champCounts = new Map<string, number>();

  for (const item of items) {
    const ms = new Date(item.created_at).getTime();
    if (Number.isFinite(ms) && ms < oldestMs) {
      oldestMs = ms;
    }
    const label = resolveItemChampionLabel(item);
    champCounts.set(label, (champCounts.get(label) || 0) + 1);
  }

  const oldestDays =
    Number.isFinite(oldestMs) && oldestMs !== Infinity
      ? Math.max(0, Math.floor((now.getTime() - oldestMs) / DAY_MS))
      : null;

  const oldestDate =
    Number.isFinite(oldestMs) && oldestMs !== Infinity
      ? new Date(oldestMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : null;

  const byChampion: ChampionBacklogCount[] = Array.from(champCounts.entries())
    .map(([label, count]) => ({
      label,
      count,
      searchTerm:
        label === '複数チャンプ' || label === 'レーン一般・マクロ' || label === 'チャンプ未定'
          ? ''
          : label.split(/[,、/]/)[0].trim(),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja'));

  return {
    totalPending: items.length,
    oldestDays,
    oldestDate,
    byChampion,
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
