import { computeTrendAggregates } from './coachTrends';
import { MISSION_METRIC_BY_KEY, type MissionMetricKey } from './missionLoop';

/** 5分（300秒）未満はリメイク・極端な早期終了として同期スキップ */
export const REMAKE_SKIP_SEC = 300;

export interface BridgeWeaknessItem {
  label: string;
  count: number;
  weightedScore: number;
}

export interface BridgeMissionSummary {
  id?: string | number | null;
  metric: string;
  label: string;
  target: number;
  unit: string;
  baseline: number | null;
  role: string | null;
  actionRule: string | null;
  summaryLine: string;
}

export interface BridgeNextMatchRule {
  title: string;
  actionRule: string;
  savedAt: string | null;
}

export interface BridgeBenchmark {
  tier: string;
  role: string;
  csPerMin: number | null;
  visionPerMin: number | null;
  deaths: number | null;
}

export interface BridgeScouterTag {
  label: string;
  tone: 'positive' | 'warning' | 'info';
}

export function normalizeRoleForBenchmark(raw: unknown): string {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'JG' || up === 'JUNGLE') return 'JUNGLE';
  if (up === 'MID' || up === 'MIDDLE') return 'MIDDLE';
  if (up === 'ADC' || up === 'BOT' || up === 'BOTTOM') return 'BOTTOM';
  if (up === 'SUP' || up === 'SUPPORT' || up === 'UTILITY') return 'UTILITY';
  if (up === 'TOP') return 'TOP';
  return 'JUNGLE';
}

export function formatBridgeBenchmark(
  row: any,
  tier: string,
  role: string,
): BridgeBenchmark | null {
  if (!row || typeof row !== 'object') return null;
  const toNum = (v: unknown, digits: number): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    const f = 10 ** digits;
    return Math.round(n * f) / f;
  };
  const csPerMin = toNum(row.cs_per_min, 1);
  const visionPerMin = toNum(row.vision_per_min, 2);
  const deaths = toNum(row.deaths, 1);
  if (csPerMin === null && visionPerMin === null && deaths === null) return null;
  return {
    tier: tier || 'EMERALD IV',
    role: normalizeRoleForBenchmark(role),
    csPerMin,
    visionPerMin,
    deaths,
  };
}

/**
 * 確定済みの過去実戦ログ（coach_analyses）のみから、試合開始90秒限定の
 * Porofessor式スカウタータグ（最大3件・推測ゼロ）を生成する。
 */
export function buildScouterTags(params: {
  analyses: any[];
  myChampion?: string | null;
  enemyChampion?: string | null;
}): BridgeScouterTag[] {
  const rows = Array.isArray(params.analyses) ? params.analyses : [];
  if (rows.length === 0) return [];

  const tags: BridgeScouterTag[] = [];
  const myNorm = String(params.myChampion || '').trim().toLowerCase();
  const enemyNorm = String(params.enemyChampion || '').trim().toLowerCase();

  // 1. vs 対面チャンピオンの過去実戦勝敗（1戦以上）
  if (enemyNorm) {
    const vsRows = rows.filter(
      (r) => String(r?.enemy_champion || '').trim().toLowerCase() === enemyNorm,
    );
    if (vsRows.length > 0) {
      const wins = vsRows.filter((r) => r?.win === true).length;
      const losses = vsRows.length - wins;
      const wr = Math.round((wins / vsRows.length) * 100);
      tags.push({
        label: `vs対面 ${wins}勝${losses}敗(${wr}%)`,
        tone: wr >= 55 ? 'positive' : wr <= 40 ? 'warning' : 'info',
      });
    }
  }

  // 2. 自チャンピオンの直近勝率（2戦以上）
  if (myNorm) {
    const myRows = rows.filter(
      (r) => String(r?.champion || '').trim().toLowerCase() === myNorm,
    );
    if (myRows.length >= 2) {
      const wins = myRows.filter((r) => r?.win === true).length;
      const wr = Math.round((wins / myRows.length) * 100);
      tags.push({
        label: `自チャンプ直近${myRows.length}戦 ${wr}%`,
        tone: wr >= 60 ? 'positive' : wr <= 40 ? 'warning' : 'info',
      });
    }
  }

  // 3. 現在の連勝 / 連敗バイオリズム（2連続以上）
  const firstWin = rows[0]?.win;
  if (typeof firstWin === 'boolean') {
    let streak = 0;
    for (const r of rows) {
      if (r?.win === firstWin) streak += 1;
      else break;
    }
    if (streak >= 2) {
      tags.push({
        label: firstWin ? `🔥 ${streak}連勝中` : `⚠️ ${streak}連敗中(冷静重視)`,
        tone: firstWin ? 'positive' : 'warning',
      });
    }
  }

  return tags.slice(0, 3);
}

export function isRemakeDuration(gameTimeSec: unknown): boolean {
  if (gameTimeSec === null || gameTimeSec === undefined || gameTimeSec === '') return false;
  const n = Number(gameTimeSec);
  if (!Number.isFinite(n) || n < 0) return false;
  return n < REMAKE_SKIP_SEC;
}

/**
 * coach_analyses の直近行から、試合分類の重み（不可抗力負け0.35等）を加味した
 * 「自分の悪癖トップN」を抽出する。データ0件なら空配列を返す（推測で埋めない）。
 */
export function extractTopWeaknesses(analyses: any[], limit = 3): BridgeWeaknessItem[] {
  if (!Array.isArray(analyses) || analyses.length === 0 || limit <= 0) return [];
  const agg = computeTrendAggregates(analyses);
  return agg.topWeaknesses.slice(0, limit).map((w) => ({
    label: w.label,
    count: w.rawCount,
    weightedScore: w.weightedScore,
  }));
}

/**
 * matchup_sentinel.strategy から HUD 向けに最大 N 行の確定メモを抽出する。
 * 「あなたのメモ」「振り返り」「実戦メモ」等の本人追記を優先し、無ければ本文の箇条書きを使う。
 */
export function extractMatchupNotesFromStrategy(
  strategy: string | null | undefined,
  maxLines = 3,
): string[] {
  if (!strategy || typeof strategy !== 'string' || maxLines <= 0) return [];
  const rawLines = strategy
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('---'));

  if (rawLines.length === 0) return [];

  const personalLines: string[] = [];
  const generalLines: string[] = [];

  for (const line of rawLines) {
    const cleaned = line
      .replace(/^[-*•・]+\s*/, '')
      .replace(/\*\*/g, '')
      .trim();
    if (cleaned.length < 4) continue;
    const clipped = cleaned.length > 72 ? `${cleaned.slice(0, 71)}…` : cleaned;
    if (/【(振り返り|実戦メモ|あなたのメモ|メモ)/.test(cleaned)) {
      personalLines.push(clipped);
    } else {
      generalLines.push(clipped);
    }
  }

  // 本人の最新メモ（末尾ほど新しい傾向）を優先し、不足分を汎用要点で補完
  const picked: string[] = [];
  const seen = new Set<string>();
  const ordered = [...personalLines.reverse(), ...generalLines];
  for (const item of ordered) {
    if (seen.has(item)) continue;
    seen.add(item);
    picked.push(item);
    if (picked.length >= maxLines) break;
  }
  return picked;
}

/**
 * coach_missions の active レコードを HUD 向けの 1行サマリーへ整形する。
 */
export function formatBridgeMission(row: any): BridgeMissionSummary | null {
  if (!row || typeof row !== 'object' || !row.metric) return null;
  const metricKey = String(row.metric) as MissionMetricKey;
  const def = MISSION_METRIC_BY_KEY[metricKey];
  const targetNum = Number(row.target);
  if (!Number.isFinite(targetNum)) return null;

  const label = def ? def.label : metricKey;
  const unit = def ? def.unit : '';
  const targetStr = def && def.digits > 0 ? targetNum.toFixed(def.digits) : String(Math.round(targetNum));
  const actionRule =
    typeof row.action_rule === 'string' && row.action_rule.trim()
      ? row.action_rule.trim()
      : def?.focus || null;

  return {
    id: row.id ?? null,
    metric: metricKey,
    label,
    target: targetNum,
    unit,
    baseline: row.baseline != null && Number.isFinite(Number(row.baseline)) ? Number(row.baseline) : null,
    role: typeof row.role === 'string' ? row.role : null,
    actionRule,
    summaryLine: `${label} ${targetStr}${unit}`,
  };
}

export function normalizeNextMatchRuleForBridge(raw: unknown): BridgeNextMatchRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const actionRule = typeof obj.actionRule === 'string' ? obj.actionRule.trim() : '';
  if (!actionRule) return null;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '次戦ルール';
  const savedAt = typeof obj.savedAt === 'string' && obj.savedAt.trim() ? obj.savedAt.trim() : null;
  return { title, actionRule, savedAt };
}

export interface BridgeRecentMistakeFocus {
  category: 'early_solo' | 'mid_solo' | 'behind_fight' | 'late_fatal';
  label: string;
  count: number;
  tip: string;
}

/**
 * 試合後「再生時刻付きミス集」の元データ（coach_analyses.death_timeline）から、
 * 直近試合で最も多い悪質デスパターン1件を抽出し、次戦HUDの開幕90秒カードへバトン渡しする純粋関数。
 */
export function extractRecentMistakeFocus(analyses: any[]): BridgeRecentMistakeFocus | null {
  const rows = Array.isArray(analyses) ? analyses.slice(0, 15) : [];
  if (rows.length === 0) return null;

  const counts: Record<BridgeRecentMistakeFocus['category'], number> = {
    early_solo: 0,
    mid_solo: 0,
    behind_fight: 0,
    late_fatal: 0,
  };
  let earlyConfirmedIsolatedCount = 0;

  for (const row of rows) {
    const timeline = Array.isArray(row?.death_timeline) ? row.death_timeline : [];
    for (const d of timeline) {
      const min = Number(d?.min);
      if (!Number.isFinite(min)) continue;
      const nearby = Number(d?.nearbyFightKills ?? 0);
      const goldDiff = Number(d?.teamGoldDiffAtDeath ?? 0);
      const hasExplicitIsolation = typeof d?.isIsolated === 'boolean';
      const isSolo = hasExplicitIsolation ? d.isIsolated : nearby === 0;

      if (min <= 10 && isSolo) {
        counts.early_solo += 1;
        if (d?.isIsolated === true) {
          earlyConfirmedIsolatedCount += 1;
        }
      } else if (min >= 20) {
        counts.late_fatal += 1;
      } else if (goldDiff <= -2500) {
        counts.behind_fight += 1;
      } else if (min > 10 && min < 20 && isSolo) {
        counts.mid_solo += 1;
      }
    }
  }

  const isEarlyConfirmedIsolated =
    counts.early_solo > 0 && earlyConfirmedIsolatedCount === counts.early_solo;

  const catalog: Record<BridgeRecentMistakeFocus['category'], { label: string; tip: string }> = {
    early_solo: {
      label: isEarlyConfirmedIsolated ? '序盤(10分以内)の孤立デス' : '序盤(10分以内)の単独デス',
      tip: 'Lv3〜6は敵JG位置を確認してから前へ出る',
    },
    mid_solo: {
      label: '中盤の視界なし単独行動',
      tip: '味方と距離が離れるサイド深入りを止める',
    },
    behind_fight: {
      label: '不利状況での無理ファイト',
      tip: '2500G以上不利時はファーム＆受けに徹する',
    },
    late_fatal: {
      label: '20分以降の致命的デス',
      tip: 'オブジェクト前は味方合流まで顔を出さない',
    },
  };

  let bestCat: BridgeRecentMistakeFocus['category'] | null = null;
  let bestCount = 0;
  for (const cat of Object.keys(counts) as Array<BridgeRecentMistakeFocus['category']>) {
    if (counts[cat] > bestCount) {
      bestCount = counts[cat];
      bestCat = cat;
    }
  }

  if (!bestCat || bestCount < 2) return null;
  return {
    category: bestCat,
    label: catalog[bestCat].label,
    count: bestCount,
    tip: catalog[bestCat].tip,
  };
}
