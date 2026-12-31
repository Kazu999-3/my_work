/**
 * HUD (/overlay) 改良メトリクス計算の純粋ロジック。
 *
 * 原則: データが取れない項目は推測で埋めず、必ず「データなし」を返す。
 */

export type SightingTone = 'recent' | 'mid' | 'stale' | 'none';

export interface LiveEventLike {
  EventName?: string;
  EventTime?: number;
  DragonType?: string;
  KillerName?: string;
  Stolen?: string;
}

export interface MetricDisplay {
  status: 'ready' | 'no_data';
  label: string;
  remainingSec: number | null;
  isElder?: boolean;
}

export interface ObjectiveBuffDisplay {
  active: boolean;
  type: 'baron' | 'elder';
  owner: 'ally' | 'enemy' | 'unknown';
  remainingSec: number;
  label: string;
  percent: number;
}

export interface ScoreboardPlayerLike {
  championName?: string;
  summonerName?: string;
  team: string;
  position?: string;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  itemGold?: number;
}

export interface LaneGoldDiffItem {
  lane: 'TOP' | 'JUNGLE' | 'MID' | 'BOT' | 'SUP';
  laneLabel: string;
  allyChamp: string;
  enemyChamp: string;
  allyGold: number;
  enemyGold: number;
  goldDiff: number; // 味方 - 敵
}

export interface ScoreboardGoldDiffSummary {
  hasData: boolean;
  allyTotalGold: number;
  enemyTotalGold: number;
  teamGoldDiff: number; // 味方 - 敵
  laneGoldDiffs: LaneGoldDiffItem[];
}

export interface MissionProgressDisplay {
  status: 'ready' | 'no_data';
  percent: number | null;
  label: string;
}

import { OBJECTIVE_TIMERS } from './seasonConstants';

export const DRAGON_FIRST_SPAWN_SEC = OBJECTIVE_TIMERS.DRAGON_FIRST_SPAWN_SEC;
export const DRAGON_RESPAWN_SEC = OBJECTIVE_TIMERS.DRAGON_RESPAWN_SEC;
export const ELDER_RESPAWN_SEC = OBJECTIVE_TIMERS.ELDER_RESPAWN_SEC;
export const BARON_FIRST_SPAWN_SEC = OBJECTIVE_TIMERS.BARON_FIRST_SPAWN_SEC;
export const BARON_RESPAWN_SEC = OBJECTIVE_TIMERS.BARON_RESPAWN_SEC;
export const BARON_BUFF_DURATION_SEC = OBJECTIVE_TIMERS.BARON_BUFF_DURATION_SEC;
export const ELDER_BUFF_DURATION_SEC = OBJECTIVE_TIMERS.ELDER_BUFF_DURATION_SEC;

export function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/**
 * 1. 敵JG最終目撃の経過時間で色トーンを返す。
 * - recent (< 30秒): 赤
 * - mid (30〜89秒): 黄
 * - stale (>= 90秒): 灰色
 */
export function getEnemyJgSightingTone(
  sightingGameTimeSec: number | null | undefined,
  currentGameTimeSec: number | null | undefined,
): SightingTone {
  if (
    typeof sightingGameTimeSec !== 'number' ||
    !Number.isFinite(sightingGameTimeSec) ||
    typeof currentGameTimeSec !== 'number' ||
    !Number.isFinite(currentGameTimeSec)
  ) {
    return 'none';
  }
  const elapsed = Math.max(0, currentGameTimeSec - sightingGameTimeSec);
  if (elapsed < 30) return 'recent';
  if (elapsed < 90) return 'mid';
  return 'stale';
}

/**
 * 2. ドラゴン・バロン湧きまでのカウントダウン。
 * - 初回湧き前（gameTimeSec < 初回湧き時刻）は初回湧きまでの残り秒数を返す。
 * - 対応するキルイベント（DragonKill / BaronKill）がある場合は、最新キル時刻 + リスポーン秒数から残り秒数を返す。
 * - イベントが取得できない場合は推測せず「データなし」を返す。
 */
export function computeObjectiveCountdown(params: {
  type: 'dragon' | 'baron';
  gameTimeSec: number | null | undefined;
  events: LiveEventLike[] | null | undefined;
}): MetricDisplay {
  const { type, gameTimeSec, events } = params;
  if (typeof gameTimeSec !== 'number' || !Number.isFinite(gameTimeSec) || gameTimeSec < 0) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }

  const firstSpawn = type === 'dragon' ? DRAGON_FIRST_SPAWN_SEC : BARON_FIRST_SPAWN_SEC;
  const respawn = type === 'dragon' ? DRAGON_RESPAWN_SEC : BARON_RESPAWN_SEC;
  const targetEvent = type === 'dragon' ? 'DragonKill' : 'BaronKill';

  if (gameTimeSec < firstSpawn) {
    const rem = Math.ceil(firstSpawn - gameTimeSec);
    return { status: 'ready', label: formatMmSs(rem), remainingSec: rem };
  }

  if (!Array.isArray(events) || events.length === 0) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }

  const matching = events.filter(
    (e) =>
      e &&
      e.EventName === targetEvent &&
      typeof e.EventTime === 'number' &&
      Number.isFinite(e.EventTime),
  );

  if (matching.length === 0) {
    // 試合イベント(GameStart等)は正常受信できており、初回湧き以降まだ未討伐＝現在ピットに湧き中
    return { status: 'ready', label: '湧き中', remainingSec: 0 };
  }

  const latestEvent = matching.reduce((best, cur) =>
    (cur.EventTime as number) > (best.EventTime as number) ? cur : best,
  );
  const lastKillTime = latestEvent.EventTime as number;
  const isElderNext =
    type === 'dragon' &&
    (String(latestEvent.DragonType || '').toLowerCase() === 'elder' || matching.length >= 4);
  const effectiveRespawn = isElderNext ? ELDER_RESPAWN_SEC : respawn;
  const nextSpawn = lastKillTime + effectiveRespawn;
  const rem = Math.max(0, Math.ceil(nextSpawn - gameTimeSec));
  return {
    status: 'ready',
    label: rem === 0 ? '湧き中' : formatMmSs(rem),
    remainingSec: rem,
    isElder: isElderNext,
  };
}

/**
 * 2.5. バロンバフ（180秒）およびエルダーバフ（150秒）の残り時間カウントダウン。
 * - バロン: BaronKill イベントから180秒
 * - エルダー: DragonKill かつ DragonType === 'Elder' イベントから150秒
 * - 取得者(KillerName)と allPlayers から味方/敵を判定する。
 */
export function computeObjectiveBuffRemaining(params: {
  type: 'baron' | 'elder';
  gameTimeSec: number | null | undefined;
  events: LiveEventLike[] | null | undefined;
  allPlayers?: ScoreboardPlayerLike[] | null;
  myTeam?: string | null;
}): ObjectiveBuffDisplay | null {
  const { type, gameTimeSec, events, allPlayers, myTeam } = params;
  if (typeof gameTimeSec !== 'number' || !Number.isFinite(gameTimeSec) || gameTimeSec < 0) {
    return null;
  }
  if (!Array.isArray(events) || events.length === 0) return null;

  const duration = type === 'baron' ? BARON_BUFF_DURATION_SEC : ELDER_BUFF_DURATION_SEC;
  const matching = events.filter((e) => {
    if (!e || typeof e.EventTime !== 'number' || !Number.isFinite(e.EventTime)) return false;
    if (type === 'baron') return e.EventName === 'BaronKill';
    return (
      e.EventName === 'DragonKill' &&
      String(e.DragonType || '').toLowerCase() === 'elder'
    );
  });

  if (matching.length === 0) return null;

  const latest = matching.reduce((best, cur) =>
    (cur.EventTime as number) > (best.EventTime as number) ? cur : best,
  );
  const killTime = latest.EventTime as number;
  const elapsed = gameTimeSec - killTime;
  if (elapsed < 0 || elapsed >= duration) return null;

  const remainingSec = Math.max(0, Math.ceil(duration - elapsed));
  let owner: 'ally' | 'enemy' | 'unknown' = 'unknown';
  if (latest.KillerName && Array.isArray(allPlayers) && myTeam) {
    const killerLower = String(latest.KillerName).toLowerCase();
    const killerRow = allPlayers.find((p) => {
      const s = String(p.summonerName || '').toLowerCase();
      const sBase = s.split('#')[0];
      return s === killerLower || (sBase && sBase === killerLower.split('#')[0]);
    });
    if (killerRow) {
      owner = killerRow.team === myTeam ? 'ally' : 'enemy';
    }
  }

  return {
    active: true,
    type,
    owner,
    remainingSec,
    label: formatMmSs(remainingSec),
    percent: Math.max(0, Math.min(100, Math.round((remainingSec / duration) * 100))),
  };
}

/**
 * 2.6. キル関与率（KP%: (自キル + 自アシスト) / 味方チーム総キル × 100）。
 */
export function computeKillParticipation(params: {
  myKills: number;
  myAssists: number;
  allPlayers: ScoreboardPlayerLike[] | null | undefined;
  myTeam: string | null | undefined;
}): number {
  const { myKills, myAssists, allPlayers, myTeam } = params;
  if (!Array.isArray(allPlayers) || !myTeam) return 0;
  const teamKills = allPlayers
    .filter((p) => p.team === myTeam)
    .reduce((sum, p) => sum + Math.max(0, Number(p.kills) || 0), 0);
  if (teamKills <= 0) return 0;
  const myContrib = Math.max(0, Number(myKills) || 0) + Math.max(0, Number(myAssists) || 0);
  return Math.max(0, Math.min(100, Math.round((myContrib / teamKills) * 100)));
}

/**
 * 2.7. 実効ゴールド/分（GPM）の算出。
 * Live Client の所持ゴールド + 自分のアイテム総額から1分あたりの獲得ペースを算出する。
 */
export function computeEffectiveGoldPerMin(params: {
  itemGold: number;
  currentGold: number;
  gameTimeSec: number;
}): number {
  const mins = Math.max(1, params.gameTimeSec / 60);
  const total = Math.max(0, Number(params.itemGold) || 0) + Math.max(0, Number(params.currentGold) || 0);
  return Math.round(total / mins);
}

/**
 * 2.8. スコアボードのゴールド差（チーム総アイテムゴールド差 ＆ レーン別対面ゴールド差）。
 * Riot Live Client API は敵の手持ちゴールドを返さないため、アイテム総額（price * count）で比較する。
 */
export function computeScoreboardGoldDiff(params: {
  allPlayers: ScoreboardPlayerLike[] | null | undefined;
  myTeam: string | null | undefined;
}): ScoreboardGoldDiffSummary {
  const { allPlayers, myTeam } = params;
  if (!Array.isArray(allPlayers) || allPlayers.length === 0 || !myTeam) {
    return {
      hasData: false,
      allyTotalGold: 0,
      enemyTotalGold: 0,
      teamGoldDiff: 0,
      laneGoldDiffs: [],
    };
  }

  const hasAnyItemGold = allPlayers.some((p) => typeof p.itemGold === 'number' && Number.isFinite(p.itemGold));
  if (!hasAnyItemGold) {
    return {
      hasData: false,
      allyTotalGold: 0,
      enemyTotalGold: 0,
      teamGoldDiff: 0,
      laneGoldDiffs: [],
    };
  }

  const allies = allPlayers.filter((p) => p.team === myTeam);
  const enemies = allPlayers.filter((p) => p.team !== myTeam);

  const allyTotalGold = allies.reduce((s, p) => s + Math.max(0, Number(p.itemGold) || 0), 0);
  const enemyTotalGold = enemies.reduce((s, p) => s + Math.max(0, Number(p.itemGold) || 0), 0);

  const lanes: Array<{ key: LaneGoldDiffItem['lane']; label: string; aliases: string[] }> = [
    { key: 'TOP', label: 'TOP', aliases: ['TOP'] },
    { key: 'JUNGLE', label: 'JG', aliases: ['JUNGLE', 'JG'] },
    { key: 'MID', label: 'MID', aliases: ['MIDDLE', 'MID'] },
    { key: 'BOT', label: 'BOT', aliases: ['BOTTOM', 'BOT', 'ADC'] },
    { key: 'SUP', label: 'SUP', aliases: ['UTILITY', 'SUPPORT', 'SUP'] },
  ];

  const laneGoldDiffs: LaneGoldDiffItem[] = [];
  for (const lane of lanes) {
    const a = allies.find((p) => lane.aliases.includes(String(p.position || '').toUpperCase()));
    const e = enemies.find((p) => lane.aliases.includes(String(p.position || '').toUpperCase()));
    if (!a || !e) continue;
    const aGold = Math.max(0, Number(a.itemGold) || 0);
    const eGold = Math.max(0, Number(e.itemGold) || 0);
    laneGoldDiffs.push({
      lane: lane.key,
      laneLabel: lane.label,
      allyChamp: a.championName || 'Unknown',
      enemyChamp: e.championName || 'Unknown',
      allyGold: aGold,
      enemyGold: eGold,
      goldDiff: aGold - eGold,
    });
  }

  return {
    hasData: true,
    allyTotalGold,
    enemyTotalGold,
    teamGoldDiff: allyTotalGold - enemyTotalGold,
    laneGoldDiffs,
  };
}

/**
 * 3. 自分のフラッシュ残り時間（取得不可時は「データなし」）。
 */
export function formatFlashRemaining(flashRemainingSec: number | null | undefined): MetricDisplay {
  if (typeof flashRemainingSec !== 'number' || !Number.isFinite(flashRemainingSec) || flashRemainingSec < 0) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }
  const rem = Math.ceil(flashRemainingSec);
  return {
    status: 'ready',
    label: rem === 0 ? '使用可能' : formatMmSs(rem),
    remainingSec: rem,
  };
}

/**
 * 4. ワード残り時間の最小値（取得不可時は「データなし」）。
 */
export function formatMinWardRemaining(
  wardRemainingSeconds: number[] | null | undefined,
): MetricDisplay {
  if (!Array.isArray(wardRemainingSeconds)) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }
  const valid = wardRemainingSeconds.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0,
  );
  if (valid.length === 0) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }
  const minSec = Math.ceil(Math.min(...valid));
  return {
    status: 'ready',
    label: formatMmSs(minSec),
    remainingSec: minSec,
  };
}

/**
 * 5. ミッション達成率のバー表示用計算（取得不可時は「データなし」）。
 */
export function computeMissionProgress(
  mission: { current?: number | null; target?: number | null } | null | undefined,
): MissionProgressDisplay {
  if (
    !mission ||
    typeof mission.current !== 'number' ||
    !Number.isFinite(mission.current) ||
    typeof mission.target !== 'number' ||
    !Number.isFinite(mission.target) ||
    mission.target <= 0
  ) {
    return { status: 'no_data', percent: null, label: 'データなし' };
  }
  const rawPct = Math.round((mission.current / mission.target) * 100);
  const percent = Math.min(100, Math.max(0, rawPct));
  return {
    status: 'ready',
    percent,
    label: `${percent}%`,
  };
}
