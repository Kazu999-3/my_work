export interface FeedbackAnalysisRow {
  champion?: string | null;
  enemy_champion?: string | null;
  win?: boolean | null;
  created_at?: string | null;
}

export interface FeedbackScoutTarget {
  champion: string;
  score: number;
  articleCount: number;
  reason: string;
}

export interface FeedbackScoutInput {
  analyses: FeedbackAnalysisRow[];
  knowledgeCounts: Record<string, number>;
  pendingQueueTitles: string[];
  recentScoutedChamps: string[];
  favoriteChampions?: string[];
  threshold?: number;
  maxTargets?: number;
}

/**
 * 直近の敗戦（対面・自チャンプ）とお気に入りプールから、知識補強が必要なチャンピオンを優先抽出する。
 */
export function selectFeedbackScoutTargets(input: FeedbackScoutInput): FeedbackScoutTarget[] {
  const threshold = input.threshold ?? 3;
  const maxTargets = input.maxTargets ?? 2;
  const favSet = new Set((input.favoriteChampions || []).map((c) => c.toLowerCase()));
  const recentSet = new Set((input.recentScoutedChamps || []).map((c) => c.toLowerCase()));
  const pendingLower = (input.pendingQueueTitles || []).map((t) => t.toLowerCase());

  const scores = new Map<string, { canonical: string; score: number; lossEnemy: number; lossSelf: number }>();

  const bump = (rawName: string | null | undefined, points: number, kind: 'enemy' | 'self') => {
    const clean = String(rawName || '').trim();
    if (!clean || clean.toLowerCase() === 'unknown') return;
    const key = clean.toLowerCase();
    const cur = scores.get(key) || { canonical: clean, score: 0, lossEnemy: 0, lossSelf: 0 };
    cur.score += points;
    if (kind === 'enemy') cur.lossEnemy += 1;
    else cur.lossSelf += 1;
    if (favSet.has(key) && cur.score === points) {
      cur.score += 1;
    }
    scores.set(key, cur);
  };

  for (const row of input.analyses || []) {
    if (row.win !== false) continue;
    bump(row.enemy_champion, 2, 'enemy');
    bump(row.champion, 1, 'self');
  }

  const results: FeedbackScoutTarget[] = [];
  for (const [key, entry] of scores.entries()) {
    const articleCount = input.knowledgeCounts[key] || 0;
    if (articleCount >= threshold) continue;
    if (recentSet.has(key)) continue;
    if (pendingLower.some((t) => t.includes(key))) continue;

    const reasonParts: string[] = [];
    if (entry.lossEnemy > 0) reasonParts.push(`直近敗戦の対面(${entry.lossEnemy}回)`);
    if (entry.lossSelf > 0) reasonParts.push(`直近敗戦の使用(${entry.lossSelf}回)`);
    if (favSet.has(key)) reasonParts.push('マイプール');

    results.push({
      champion: entry.canonical,
      score: entry.score,
      articleCount,
      reason: reasonParts.join('・') || '直近敗戦',
    });
  }

  return results
    .sort((a, b) => b.score - a.score || a.articleCount - b.articleCount || a.champion.localeCompare(b.champion))
    .slice(0, maxTargets);
}
