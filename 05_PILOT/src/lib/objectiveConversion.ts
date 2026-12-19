/**
 * SPEC 55: キル後オブジェクト接続率
 * 自分がキルまたはアシストで関与した敵キルイベントから2分（120秒）以内に、
 * 自チームが主要オブジェクト（ドラゴン・ヴォイドグラブ・ヘラルド・バロン・アタカン・タワー・インヒビター）
 * の取得へ繋がった割合を実測算出する純粋関数モジュール。
 */

export const OBJECTIVE_CONVERSION_WINDOW_MS = 120_000; // 2分
export const OBJECTIVE_CONVERSION_DEFINITION =
  '対象: 自分のキル/アシスト関与後 2分以内に自チームが取得したドラゴン・ヴォイドグラブ・ヘラルド・バロン・アタカン・タワー・インヒビター（分母=自分のキル関与総数）';

export interface ObjectiveConversionHit {
  killTimestampMs: number;
  objectiveTimestampMs: number;
  delaySec: number;
  objectiveLabel: string;
}

export interface ObjectiveConversionResult {
  totalKillInvolvements: number;
  convertedCount: number;
  conversionRate: number | null; // 0-100%, 分母0ならnull
  windowSec: number;
  definition: string;
  hits: ObjectiveConversionHit[];
}

export interface AggregatedObjectiveConversion {
  sampleMatches: number;
  totalKillInvolvements: number;
  convertedCount: number;
  conversionRate: number | null;
  windowSec: number;
  definition: string;
}

const ELITE_MONSTER_LABELS: Record<string, string> = {
  DRAGON: 'ドラゴン',
  RIFTHERALD: 'リフトヘラルド',
  BARON_NASHOR: 'バロン',
  HORDE: 'ヴォイドグラブ',
  ATAKHAN: 'アタカン',
};

function getTeamIdByParticipantId(pid: number): number | null {
  if (!Number.isFinite(pid) || pid <= 0) return null;
  return pid <= 5 ? 100 : 200;
}

/**
 * 1試合のタイムラインデータからキル後オブジェクト接続率を算出する
 */
export function calculateObjectiveConversion(params: {
  timelineData: any;
  targetPuuid: string;
  windowMs?: number;
}): ObjectiveConversionResult {
  const { timelineData, targetPuuid, windowMs = OBJECTIVE_CONVERSION_WINDOW_MS } = params;
  const windowSec = Math.round(windowMs / 1000);

  const empty: ObjectiveConversionResult = {
    totalKillInvolvements: 0,
    convertedCount: 0,
    conversionRate: null,
    windowSec,
    definition: OBJECTIVE_CONVERSION_DEFINITION,
    hits: [],
  };

  const frames: any[] = timelineData?.info?.frames || [];
  const participants: any[] = timelineData?.info?.participants || [];
  if (frames.length === 0 || participants.length === 0) return empty;

  const me = participants.find((p: any) => p.puuid === targetPuuid);
  if (!me || typeof me.participantId !== 'number') return empty;

  const myPid: number = me.participantId;
  const myTeamId = getTeamIdByParticipantId(myPid);
  if (!myTeamId) return empty;

  const killTimestamps: number[] = [];
  const teamObjectives: { timestamp: number; label: string }[] = [];

  for (const frame of frames) {
    const events: any[] = frame?.events || [];
    for (const ev of events) {
      const ts = typeof ev?.timestamp === 'number' ? ev.timestamp : null;
      if (ts === null) continue;

      if (ev.type === 'CHAMPION_KILL') {
        const isKiller = ev.killerId === myPid;
        const isAssist = Array.isArray(ev.assistingParticipantIds) && ev.assistingParticipantIds.includes(myPid);
        if ((isKiller || isAssist) && ev.victimId !== myPid) {
          killTimestamps.push(ts);
        }
      } else if (ev.type === 'ELITE_MONSTER_KILL') {
        const label = ELITE_MONSTER_LABELS[String(ev.monsterType || '').toUpperCase()];
        if (!label) continue;
        const killerTeam =
          typeof ev.killerTeamId === 'number'
            ? ev.killerTeamId
            : getTeamIdByParticipantId(Number(ev.killerId || 0));
        if (killerTeam === myTeamId) {
          teamObjectives.push({ timestamp: ts, label });
        }
      } else if (ev.type === 'BUILDING_KILL') {
        const bType = String(ev.buildingType || '').toUpperCase();
        if (bType !== 'TOWER_BUILDING' && bType !== 'INHIBITOR_BUILDING') continue;
        // BUILDING_KILL の teamId は破壊された建物の所有チーム → 自チーム以外なら自チームが破壊
        if (typeof ev.teamId === 'number' && ev.teamId !== myTeamId) {
          teamObjectives.push({
            timestamp: ts,
            label: bType === 'INHIBITOR_BUILDING' ? 'インヒビター' : 'タワー',
          });
        }
      }
    }
  }

  if (killTimestamps.length === 0) return empty;

  const hits: ObjectiveConversionHit[] = [];
  for (const kTs of killTimestamps) {
    const matched = teamObjectives.find((o) => o.timestamp >= kTs && o.timestamp <= kTs + windowMs);
    if (matched) {
      hits.push({
        killTimestampMs: kTs,
        objectiveTimestampMs: matched.timestamp,
        delaySec: Math.round((matched.timestamp - kTs) / 1000),
        objectiveLabel: matched.label,
      });
    }
  }

  const convertedCount = hits.length;
  const totalKillInvolvements = killTimestamps.length;
  const conversionRate = Math.round((convertedCount / totalKillInvolvements) * 100);

  return {
    totalKillInvolvements,
    convertedCount,
    conversionRate,
    windowSec,
    definition: OBJECTIVE_CONVERSION_DEFINITION,
    hits,
  };
}

/**
 * 複数試合のキル後オブジェクト接続率を合算する（スタッツ分析用）
 */
export function aggregateObjectiveConversions(
  results: ObjectiveConversionResult[],
): AggregatedObjectiveConversion {
  const totalKillInvolvements = results.reduce((acc, r) => acc + r.totalKillInvolvements, 0);
  const convertedCount = results.reduce((acc, r) => acc + r.convertedCount, 0);
  const conversionRate =
    totalKillInvolvements > 0 ? Math.round((convertedCount / totalKillInvolvements) * 100) : null;

  return {
    sampleMatches: results.length,
    totalKillInvolvements,
    convertedCount,
    conversionRate,
    windowSec: Math.round(OBJECTIVE_CONVERSION_WINDOW_MS / 1000),
    definition: OBJECTIVE_CONVERSION_DEFINITION,
  };
}

export interface ObjectiveConversionTrendRecord {
  matchId: string;
  playedAt?: string;
  champion?: string;
  result: ObjectiveConversionResult;
}

export interface ObjectiveConversionTrendEntry {
  matchId: string;
  playedAt?: string;
  champion?: string;
  totalKillInvolvements: number;
  convertedCount: number;
  conversionRate: number | null;
  diffFromTarget: number | null;
  line: string;
}

export interface ObjectiveConversionTrendResult {
  hasData: boolean;
  sampleMatches: number;
  targetRate: number;
  overallRate: number | null;
  diffFromTarget: number | null;
  totalKillInvolvements: number;
  convertedCount: number;
  entries: ObjectiveConversionTrendEntry[];
  summaryLine: string;
}

/**
 * 5. オブジェクト接続率の推移:
 * キル→オブジェクト接続率を継続記録し、目標値との差を表示する。
 */
export function buildObjectiveConversionTrend(
  records: ObjectiveConversionTrendRecord[],
  targetRate = 35,
  limit = 10,
): ObjectiveConversionTrendResult {
  const sliced = records.slice(0, Math.max(1, limit));
  if (sliced.length === 0) {
    return {
      hasData: false,
      sampleMatches: 0,
      targetRate,
      overallRate: null,
      diffFromTarget: null,
      totalKillInvolvements: 0,
      convertedCount: 0,
      entries: [],
      summaryLine: `オブジェクト接続率推移: データなし (目標 ${targetRate}%)`,
    };
  }

  const entries: ObjectiveConversionTrendEntry[] = sliced.map((r) => {
    const rate = r.result.conversionRate;
    const diff = rate != null ? rate - targetRate : null;
    const diffStr = diff != null ? `${diff >= 0 ? '+' : ''}${diff}%` : 'N/A';
    const date = r.playedAt ? `[${r.playedAt}] ` : '';
    const champ = r.champion ? `${r.champion} ` : '';
    return {
      matchId: r.matchId,
      playedAt: r.playedAt,
      champion: r.champion,
      totalKillInvolvements: r.result.totalKillInvolvements,
      convertedCount: r.result.convertedCount,
      conversionRate: rate,
      diffFromTarget: diff,
      line: `${date}${champ}(${r.matchId}): ${rate != null ? `${rate}%` : 'データなし'} (${r.result.convertedCount}/${r.result.totalKillInvolvements}, 目標比 ${diffStr})`,
    };
  });

  const totalKillInvolvements = entries.reduce((a, e) => a + e.totalKillInvolvements, 0);
  const convertedCount = entries.reduce((a, e) => a + e.convertedCount, 0);
  const overallRate =
    totalKillInvolvements > 0 ? Math.round((convertedCount / totalKillInvolvements) * 100) : null;
  const diffFromTarget = overallRate != null ? overallRate - targetRate : null;

  if (overallRate == null) {
    return {
      hasData: false,
      sampleMatches: entries.length,
      targetRate,
      overallRate: null,
      diffFromTarget: null,
      totalKillInvolvements: 0,
      convertedCount: 0,
      entries,
      summaryLine: `オブジェクト接続率推移(直近${entries.length}戦): データなし（キル関与0回 / 目標 ${targetRate}%）`,
    };
  }

  const sign = diffFromTarget! >= 0 ? '+' : '';
  return {
    hasData: true,
    sampleMatches: entries.length,
    targetRate,
    overallRate,
    diffFromTarget,
    totalKillInvolvements,
    convertedCount,
    entries,
    summaryLine: `オブジェクト接続率推移(直近${entries.length}戦): ${overallRate}% (${convertedCount}/${totalKillInvolvements}) / 目標${targetRate}%との差 ${sign}${diffFromTarget}%`,
  };
}
