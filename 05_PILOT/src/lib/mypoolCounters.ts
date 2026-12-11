import { normalizeChampionName } from './championNames';
import {
  extractPersonalMatchupMemos,
  stripPersonalMatchupMemos,
  isMatchupErrorLine,
  type PersonalMatchupMemo,
} from '@/app/pregame/_pregame/pregameHelpers';

/**
 * Pilot 指示文32: 自分のプール専用対策画面（苦手対面トップ3）の純粋ロジック。
 *
 * - 対象は固定6体（JG前提）: ザイラ、ウーコン、ジャーヴァンIV、リリア、シヴァーナ、ヴァイ
 * - 苦手対面トップ3: Lolalytics の敵JG対面勝率（低い順、サンプル80戦以上）
 * - 個人戦績: coach_analyses から Solo/Duo (420/null) と Flex (440) を区別して集計
 * - 対策要点・本人のメモ: matchup_sentinel.strategy から汎用要点と「本人のメモ」を分離抽出
 * - データ不足は推測で埋めず、呼び出し側で「データ不足」と明示できる形で返す
 */

export interface PoolChampionDef {
  id: string;
  jpName: string;
  lolalyticsSlug: string;
  aliases: string[];
}

export const MY_POOL_CHAMPIONS: PoolChampionDef[] = [
  { id: 'Zyra', jpName: 'ザイラ', lolalyticsSlug: 'zyra', aliases: ['zyra', 'ザイラ'] },
  { id: 'MonkeyKing', jpName: 'ウーコン', lolalyticsSlug: 'wukong', aliases: ['monkeyking', 'wukong', 'ウーコン'] },
  { id: 'JarvanIV', jpName: 'ジャーヴァンIV', lolalyticsSlug: 'jarvaniv', aliases: ['jarvaniv', 'j4', 'ジャーヴァンiv', 'ジャーヴァンⅳ', 'ジャーヴァン'] },
  { id: 'Lillia', jpName: 'リリア', lolalyticsSlug: 'lillia', aliases: ['lillia', 'リリア'] },
  { id: 'Shyvana', jpName: 'シヴァーナ', lolalyticsSlug: 'shyvana', aliases: ['shyvana', 'シヴァーナ'] },
  { id: 'Vi', jpName: 'ヴァイ', lolalyticsSlug: 'vi', aliases: ['vi', 'ヴァイ'] },
];

export interface LolalyticsCounterRaw {
  cid: number;
  vsWr: number;
  n: number;
  defaultLane?: string;
}

export interface DDragonChampEntry {
  id: string;
  key: number;
  name: string;
}

export interface DifficultJgCounter {
  enemyId: string;
  enemyJpName: string;
  winRate: number;
  games: number;
}

export interface CoachAnalysisSummaryRow {
  champion: string | null;
  enemy_champion: string | null;
  win: boolean | null;
  queue_id?: number | null;
}

export interface QueueWinLoss {
  wins: number;
  losses: number;
  games: number;
}

export interface PersonalMatchupRecord {
  solo: QueueWinLoss;
  flex: QueueWinLoss;
  normal?: QueueWinLoss;
  totalGames: number;
}

export interface CounterTacticsSummary {
  tacticPoints: string[];
  personalMemos: PersonalMatchupMemo[];
  hasSentinelData: boolean;
}

const MIN_LOLALYTICS_GAMES = 80;

/**
 * Lolalytics の counter レスポンスから、敵JG（defaultLane === 'jungle'）の
 * 苦手対面トップN（勝率低い順・サンプル80戦以上）を抽出する。
 */
export function selectTopDifficultJgCounters(
  rawCounters: Record<string, LolalyticsCounterRaw> | null | undefined,
  champByKey: Map<number, DDragonChampEntry>,
  limit: number = 3,
): DifficultJgCounter[] {
  if (!rawCounters || typeof rawCounters !== 'object') return [];

  // SPEC 56 (高6): 苦手対面の定義を「対面勝率 50.0%未満 かつ サンプル80戦以上」に厳格化
  const filtered = Object.values(rawCounters).filter(
    (c) =>
      c &&
      typeof c.cid === 'number' &&
      Number.isFinite(c.vsWr) &&
      c.vsWr < 50 &&
      Number(c.n) >= MIN_LOLALYTICS_GAMES &&
      c.defaultLane === 'jungle',
  );

  return filtered
    .sort((a, b) => a.vsWr - b.vsWr)
    .slice(0, limit)
    .map((c) => {
      const opp = champByKey.get(c.cid);
      return {
        enemyId: opp?.id || String(c.cid),
        enemyJpName: opp?.name || `ID:${c.cid}`,
        winRate: Number(c.vsWr.toFixed(2)),
        games: Number(c.n) || 0,
      };
    });
}

function normalizeMatchKey(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const norm = normalizeChampionName(s);
  return (norm || s).toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]/g, '');
}

function matchesChampionName(raw: string | null | undefined, targetId: string, extraAliases: string[] = []): boolean {
  const key = normalizeMatchKey(raw);
  if (!key) return false;
  const candidates = new Set<string>([
    normalizeMatchKey(targetId),
    ...extraAliases.map((a) => normalizeMatchKey(a)),
  ]);
  if (targetId === 'MonkeyKing') {
    candidates.add('wukong');
    candidates.add('monkeyking');
  }
  return candidates.has(key);
}

/**
 * coach_analyses の行から、指定の自分×敵JGペアの個人戦績をキュー別（Solo/Duo vs Flex）で集計する。
 * キューを混ぜず、Solo (420 / null) と Flex (440) を分離して返す。
 */
export function aggregatePersonalMatchupRecord(
  rows: CoachAnalysisSummaryRow[],
  myChamp: PoolChampionDef,
  enemyId: string,
  enemyJpName?: string,
): PersonalMatchupRecord {
  const solo: QueueWinLoss = { wins: 0, losses: 0, games: 0 };
  const flex: QueueWinLoss = { wins: 0, losses: 0, games: 0 };
  const normal: QueueWinLoss = { wins: 0, losses: 0, games: 0 };

  const enemyAliases = enemyJpName ? [enemyJpName] : [];

  for (const r of rows) {
    if (!matchesChampionName(r.champion, myChamp.id, myChamp.aliases)) continue;
    if (!matchesChampionName(r.enemy_champion, enemyId, enemyAliases)) continue;

    const q = r.queue_id;
    const isNormal = q === 400 || q === 430 || q === 480 || q === 490;
    const bucket = q === 440 ? flex : isNormal ? normal : solo;
    bucket.games += 1;
    if (r.win === true) bucket.wins += 1;
    else if (r.win === false) bucket.losses += 1;
  }

  return {
    solo,
    flex,
    normal,
    totalGames: solo.games + flex.games + normal.games,
  };
}

/**
 * matchup_sentinel.strategy から、汎用的な対策要点（最大3点）と
 * 本人のメモ（「あなたのメモ」最新2件）を分離して抽出する。
 * strategy が空の場合は推測で埋めず hasSentinelData: false を返す。
 */
export function extractCounterTacticsAndMemos(strategyText: string | null | undefined): CounterTacticsSummary {
  const raw = (strategyText || '').trim();
  if (!raw) {
    return { tacticPoints: [], personalMemos: [], hasSentinelData: false };
  }

  const personalMemos = extractPersonalMatchupMemos(raw, 2);
  const genericBody = stripPersonalMatchupMemos(raw);

  const lines = genericBody
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•・\d.\s#]+/, '').trim())
    .filter(
      (line) =>
        line.length >= 6 &&
        !/^【.*】$/.test(line) &&
        !/^---+$/.test(line) &&
        !isMatchupErrorLine(line),
    );

  const tacticPoints: string[] = [];
  for (const line of lines) {
    if (tacticPoints.length >= 3) break;
    const clipped = line.length > 110 ? line.slice(0, 109).trimEnd() + '…' : line;
    if (!tacticPoints.includes(clipped)) {
      tacticPoints.push(clipped);
    }
  }

  return {
    tacticPoints,
    personalMemos,
    hasSentinelData: tacticPoints.length > 0 || personalMemos.length > 0,
  };
}

/**
 * matchup_sentinel の取得行から、指定の自分×敵ペアの strategy を見つける。
 */
export function findSentinelStrategyForPair(
  rows: { champion?: string | null; enemy?: string | null; strategy?: string | null }[],
  myChamp: PoolChampionDef,
  enemyId: string,
  enemyJpName?: string,
): string | null {
  const enemyAliases = enemyJpName ? [enemyJpName] : [];
  for (const row of rows) {
    if (!row.strategy || !row.strategy.trim()) continue;
    if (
      matchesChampionName(row.champion, myChamp.id, myChamp.aliases) &&
      matchesChampionName(row.enemy, enemyId, enemyAliases)
    ) {
      return row.strategy;
    }
  }
  return null;
}
