/**
 * HUD (/overlay) 改良メトリクス計算の純粋ロジック。
 *
 * 原則: データが取れない項目は推測で埋めず、必ず「データなし」を返す。
 */

export type SightingTone = 'recent' | 'mid' | 'stale' | 'none';

export interface LiveEventLike {
  EventName?: string;
  EventTime?: number;
}

export interface MetricDisplay {
  status: 'ready' | 'no_data';
  label: string;
  remainingSec: number | null;
}

export interface MissionProgressDisplay {
  status: 'ready' | 'no_data';
  percent: number | null;
  label: string;
}

export const DRAGON_FIRST_SPAWN_SEC = 300;
export const DRAGON_RESPAWN_SEC = 300;
export const BARON_FIRST_SPAWN_SEC = 1200;
export const BARON_RESPAWN_SEC = 360;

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

  const matching = Array.isArray(events)
    ? events.filter(
        (e) =>
          e &&
          e.EventName === targetEvent &&
          typeof e.EventTime === 'number' &&
          Number.isFinite(e.EventTime),
      )
    : [];

  if (matching.length === 0) {
    return { status: 'no_data', label: 'データなし', remainingSec: null };
  }

  const lastKillTime = Math.max(...matching.map((e) => e.EventTime as number));
  const nextSpawn = lastKillTime + respawn;
  const rem = Math.max(0, Math.ceil(nextSpawn - gameTimeSec));
  return {
    status: 'ready',
    label: rem === 0 ? '湧き中' : formatMmSs(rem),
    remainingSec: rem,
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
