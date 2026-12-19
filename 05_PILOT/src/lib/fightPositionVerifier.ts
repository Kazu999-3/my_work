/**
 * SPEC 45: ファイト位置・流れ検証エンジン (fightPositionVerifier.ts)
 *
 * Riot Match-V5 タイムラインの「1分ごとの全参加者座標（スナップショット）」と
 * 「イベント発生座標（キル・デス・オブジェクト）」を用いて、
 *   1. whatIfAnalyzer が検出した「分かれ目の1分」
 *   2. オブジェクト（ドラゴン / ヘラルド / バロン / グラブ）獲得前後のファイト
 *   3. 本人のデス全件
 * について、ファイト地点・本人距離・半径内の味方/敵人数・キル関与・最寄り味方距離を算出する。
 *
 * ※位置データは1分ごとのスナップショットのため、イベント時刻に最も近いフレームを参照する近似値。
 */

export const FIGHT_VERIFICATION_THRESHOLDS = {
  /** ファイト参加・周囲人数カウント半径（サモナーズリフト座標ユニット：約1画面幅・即合流圏） */
  FIGHT_PRESENCE_RADIUS: 2500,
  /** ファイト不在と判定する本人距離（別エリア・徒歩12秒以上） */
  ABSENT_DISTANCE_THRESHOLD: 4500,
  /** デス時の孤立判定に使う最寄り味方距離（徒歩8秒以上・即時カバー圏外） */
  ISOLATION_ALLY_DISTANCE_THRESHOLD: 3000,
  /** オブジェクト獲得前後のファイト抽出時間窓（±秒） */
  OBJECTIVE_FIGHT_WINDOW_SEC: 45,
  /** オブジェクト地点周辺のキルをオブジェクト戦とみなす半径 */
  OBJECTIVE_FIGHT_RADIUS: 3500,
  /** 連続撃破されるヴォイドグラブ等を同一オブジェクト戦に束ねる秒数 */
  OBJECTIVE_GROUP_GAP_SEC: 60,
} as const;

/** SPEC 48: バックドア検出・スプリットプッシュ検知用の新規閾値（既存閾値は変更しない） */
export const BACKDOOR_AND_SPLIT_THRESHOLDS = {
  /** 建造物破壊地点とキル中心地点が大きく離れているとみなす距離（ベース〜川・中盤超え、徒歩約10秒超） */
  BACKDOOR_KILL_SEPARATION_DISTANCE: 4000,
  /** 破壊された建造物周辺の防衛味方カウント半径（既存交戦半径2500と統一） */
  BACKDOOR_DEFENDER_RADIUS: 2500,
  /** ファイト地点から離れていたプレイヤーをスプリットプッシュ候補とみなす距離（既存不在閾値4500と統一） */
  SPLIT_PUSH_MIN_DISTANCE_FROM_FIGHT: 4500,
  /** 前後1分間のレーンミニオンCS増加（約1ウェーブ分）で「スプリットプッシュ中」と確定寄りに判定 */
  SPLIT_PUSH_LANE_CS_GAIN_CONFIRMED: 6,
  /** 前後1分間のレーンミニオンCS増加（半ウェーブ分）で「スプリットプッシュ（推定）」と判定 */
  SPLIT_PUSH_LANE_CS_GAIN_ESTIMATED: 3,
  /** SPEC 49: スプリットプッシュ検知を適用する最小試合経過秒数（14:00 = 840秒以降） */
  SPLIT_PUSH_MIN_TIME_SEC: 840,
} as const;

export type FightEventKind = 'turning_point' | 'objective_fight' | 'self_death';

export type FightPositionTag =
  | 'BACKDOOR_LOSS'      // SPEC 48: 建造物喪失（バックドア）が主因
  | 'BACKDOOR_AND_FIGHT' // SPEC 48: バックドアと集団戦の両方が発生
  | 'ABSENT'             // ファイト不在（距離4500以上かつ未関与）
  | 'LATE_ARRIVAL'       // 到着遅れ・寄り途中（距離2500〜4499かつ未関与）
  | 'ISOLATED'           // 孤立デス（最寄り味方3000以上かつ半径内に味方なし）
  | 'OUTNUMBERED'        // 数的不利（半径内の敵人数 > 味方人数）
  | 'PARTICIPATED'       // 参加・同エリア（交戦圏内またはキル関与あり）
  | 'CONTESTED'          // 交戦圏内でのデス（味方カバー圏内）
  | 'NO_FIGHT_POSITION'; // 位置座標が取得できず裏付け不可

export interface FightParticipantPlot {
  participantId: number;
  championName: string;
  lane: string;
  team: 'ally' | 'enemy';
  isMe: boolean;
  x: number;
  y: number;
  distanceToFight: number | null;
  inRadius: boolean;
}

/** SPEC 46: 分かれ目・オブジェクトファイトで死んだ味方の孤立判定結果 */
export interface AllyDeathIsolation {
  participantId: number;
  championName: string;
  timestampMs: number;
  timeFormatted: string;
  killerChampion: string;
  /** 当該フレームでの位置から最寄り味方（本人含む）までの距離 */
  nearestAllyDistance: number | null;
  /** 最寄り味方のチャンピオン名 */
  nearestAllyChampion: string | null;
  /** 最寄り味方が本人か */
  nearestAllyIsMe: boolean;
  /** 半径2500（FIGHT_PRESENCE_RADIUS）内にいた他の味方人数 */
  alliesInRadius: number;
  /** 孤立していたか（nearestAllyDistance >= 3000 かつ半径内に他の味方なし） */
  isIsolated: boolean;
  /** 表示用サマリー文 */
  summaryText: string;
}

/** SPEC 48: 建造物破壊イベントの位置プロット・バックドア判定結果 */
export interface BuildingLossPlot {
  timestampMs: number;
  timeFormatted: string;
  /** 破壊された建造物の所属（ally = 自軍の建造物が喪失） */
  team: 'ally' | 'enemy';
  buildingType: string;
  towerType: string;
  laneType: string;
  label: string;
  isInhibitorOrHigher: boolean;
  killerChampion: string | null;
  x: number;
  y: number;
  distanceFromKillCenter: number | null;
  defendersInRadius: number;
  isBackdoor: boolean;
}

/** SPEC 48: ファイト地点から離れていたプレイヤーのスプリットプッシュ検知結果 */
export interface SplitPushDetection {
  participantId: number;
  championName: string;
  team: 'ally' | 'enemy';
  isMe: boolean;
  confidence: 'confirmed' | 'estimated';
  distanceFromFight: number;
  laneArea: 'TOP' | 'MID' | 'BOT' | 'OTHER';
  minionCsGain: number;
  buildingInvolved: boolean;
  summaryText: string;
}

export interface FightVerificationItem {
  id: string;
  kind: FightEventKind;
  /** SPEC 47: 分かれ目の順位（第1〜第3分岐点） */
  turningPointRank?: number;
  title: string;
  timestampMs: number;
  timeFormatted: string;
  /** 参照した1分スナップショットの分インデックス */
  snapshotMinute: number;
  /** イベント時刻と参照スナップショットの差（秒） */
  snapshotDiffSec: number;
  /** 位置の裏付けが取れたか */
  positionVerified: boolean;
  /** ファイト発生地点（座標）。裏付け不可なら null */
  fightPosition: { x: number; y: number } | null;
  /** 本人の位置（デス時は正確なデス座標、それ以外は参照フレームの近似座標） */
  selfPosition: { x: number; y: number } | null;
  /** 本人位置からファイト地点までの距離（ユニット） */
  selfDistance: number | null;
  /** 半径内（2500ユニット）の味方人数（本人含む） */
  alliesInRadius: number;
  /** 半径内（2500ユニット）の敵人数 */
  enemiesInRadius: number;
  /** 本人のキル／デス／アシスト／オブジェクト関与の有無 */
  selfInvolved: boolean;
  /** デス時の最寄り味方（本人除く）までの距離 */
  nearestAllyDistance: number | null;
  /** デス時の最寄り味方のチャンピオン名 */
  nearestAllyChampion: string | null;
  /** 位置検証タグ */
  positionTag: FightPositionTag;
  /** 事実ベースの日本語サマリー文章 */
  summaryText: string;
  /** 該当場面で起きた関連イベントの時刻付き一覧 */
  relatedEvents: string[];
  /** SPEC 46: 分かれ目・オブジェクト戦の時間帯に死んだ味方（本人除く）の孤立判定一覧 */
  allyDeathIsolations: AllyDeathIsolation[];
  /** SPEC 48: 当該時間帯の建造物破壊イベント一覧（ミニマッププロット用含む） */
  buildingEvents: BuildingLossPlot[];
  /** SPEC 48: 自軍インヒビター以上の建造物喪失（バックドア）が検知されたか */
  backdoorDetected: boolean;
  /** SPEC 48: バックドアと集団戦の両方が同時に起きたか */
  backdoorAndFight: boolean;
  /** SPEC 48: ファイト地点から離れていたプレイヤーのスプリットプッシュ検知一覧 */
  splitPushers: SplitPushDetection[];
  /** ミニマッププロット用の全参加者位置 */
  participants: FightParticipantPlot[];
}

export interface FightVerificationReport {
  thresholds: typeof FIGHT_VERIFICATION_THRESHOLDS;
  items: FightVerificationItem[];
}

interface ParticipantMeta {
  participantId: number;
  puuid: string;
  teamId: number;
  championName: string;
  lane: string;
}

const MONSTER_LABELS: Record<string, string> = {
  DRAGON: 'ドラゴン',
  BARON_NASHOR: 'バロン',
  RIFTHERALD: 'ヘラルド',
  HORDE: 'ヴォイドグラブ',
};

const TARGET_MONSTERS = new Set(Object.keys(MONSTER_LABELS));

function fmtMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y));
}

function validPos(pos: any): pos is { x: number; y: number } {
  return Boolean(pos && typeof pos.x === 'number' && typeof pos.y === 'number' && Number.isFinite(pos.x) && Number.isFinite(pos.y));
}

function centroid(points: { x: number; y: number }[]): { x: number; y: number } | null {
  if (points.length === 0) return null;
  const sx = points.reduce((acc, p) => acc + p.x, 0);
  const sy = points.reduce((acc, p) => acc + p.y, 0);
  return { x: Math.round(sx / points.length), y: Math.round(sy / points.length) };
}

function resolveParticipants(match: any, timeline: any, puuid: string): {
  me: ParticipantMeta | null;
  byPid: Map<number, ParticipantMeta>;
} {
  const byPid = new Map<number, ParticipantMeta>();
  const tlParticipants: any[] = timeline?.info?.participants || [];
  const matchParticipants: any[] = match?.participants || [];

  const pidByPuuid = new Map<string, number>();
  for (const tp of tlParticipants) {
    if (tp?.puuid && typeof tp.participantId === 'number') {
      pidByPuuid.set(tp.puuid, tp.participantId);
    }
  }

  for (const mp of matchParticipants) {
    const pid = typeof mp.participantId === 'number'
      ? mp.participantId
      : pidByPuuid.get(mp.puuid);
    if (typeof pid !== 'number') continue;
    byPid.set(pid, {
      participantId: pid,
      puuid: mp.puuid || '',
      teamId: mp.teamId ?? (pid <= 5 ? 100 : 200),
      championName: mp.championName || `P${pid}`,
      lane: mp.lane || mp.teamPosition || '',
    });
  }

  // match.participants が無い場合のフォールバック（単体テスト等）
  if (byPid.size === 0) {
    for (const tp of tlParticipants) {
      if (typeof tp?.participantId !== 'number') continue;
      byPid.set(tp.participantId, {
        participantId: tp.participantId,
        puuid: tp.puuid || '',
        teamId: tp.participantId <= 5 ? 100 : 200,
        championName: `P${tp.participantId}`,
        lane: '',
      });
    }
  }

  let me: ParticipantMeta | null = null;
  for (const p of byPid.values()) {
    if (p.puuid === puuid) {
      me = p;
      break;
    }
  }
  return { me, byPid };
}

export function pickNearestFrameIndex(frames: any[], timestampMs: number): { index: number; diffSec: number } {
  if (frames.length === 0) return { index: 0, diffSec: 0 };
  let bestIdx = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const fTs = typeof frames[i]?.timestamp === 'number' ? frames[i].timestamp : i * 60000;
    const d = Math.abs(fTs - timestampMs);
    if (d < bestDiff) {
      bestDiff = d;
      bestIdx = i;
    }
  }
  return { index: bestIdx, diffSec: Math.round(bestDiff / 1000) };
}

/**
 * デス時刻に最も近い分のスナップショット（最大30秒差）から最寄り味方距離を算出し、孤立デスか判定する。
 */
export function evaluateDeathIsolationFromFrame(params: {
  frames: any[];
  timestampMs: number;
  deathPos: { x: number; y: number };
  myParticipantId: number;
  myTeamId: number;
}): {
  isIsolated: boolean;
  nearestAllyDistance: number | null;
  snapshotMinute: number;
  snapshotDiffSec: number;
} {
  const { frames, timestampMs, deathPos, myParticipantId, myTeamId } = params;
  const { index: snapshotMinute, diffSec: snapshotDiffSec } = pickNearestFrameIndex(frames, timestampMs);
  const pFrames = frames[snapshotMinute]?.participantFrames || {};
  const allyIds = myTeamId === 100 ? [1, 2, 3, 4, 5] : [6, 7, 8, 9, 10];

  let nearestAllyDistance: number | null = null;
  for (const pid of allyIds) {
    if (pid === myParticipantId) continue;
    const allyPos = pFrames[pid]?.position ?? pFrames[String(pid)]?.position;
    if (!validPos(allyPos)) continue;
    const d = dist(deathPos, allyPos);
    if (nearestAllyDistance == null || d < nearestAllyDistance) {
      nearestAllyDistance = d;
    }
  }

  const isIsolated =
    nearestAllyDistance == null ||
    nearestAllyDistance >= FIGHT_VERIFICATION_THRESHOLDS.ISOLATION_ALLY_DISTANCE_THRESHOLD;

  return {
    isIsolated,
    nearestAllyDistance,
    snapshotMinute,
    snapshotDiffSec,
  };
}

function buildSnapshotAnalysis(params: {
  frames: any[];
  timestampMs: number;
  fightPosition: { x: number; y: number } | null;
  me: ParticipantMeta;
  byPid: Map<number, ParticipantMeta>;
  overrideSelfPos?: { x: number; y: number } | null;
}) {
  const { frames, timestampMs, fightPosition, me, byPid, overrideSelfPos } = params;
  const { index: snapshotMinute, diffSec: snapshotDiffSec } = pickNearestFrameIndex(frames, timestampMs);
  const pFrames = frames[snapshotMinute]?.participantFrames || {};
  const radius = FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS;

  const participants: FightParticipantPlot[] = [];
  let selfPosition: { x: number; y: number } | null = null;
  let alliesInRadius = 0;
  let enemiesInRadius = 0;
  let nearestAllyDistance: number | null = null;
  let nearestAllyChampion: string | null = null;

  for (const [pid, meta] of byPid.entries()) {
    const rawPos = pFrames[pid]?.position ?? pFrames[String(pid)]?.position;
    const isMe = pid === me.participantId;
    const pos = isMe && validPos(overrideSelfPos)
      ? overrideSelfPos
      : validPos(rawPos)
      ? { x: rawPos.x, y: rawPos.y }
      : null;

    if (!pos) continue;
    if (isMe) selfPosition = pos;

    const d = fightPosition ? dist(pos, fightPosition) : null;
    const inRadius = d != null && d <= radius;
    const isAlly = meta.teamId === me.teamId;

    if (inRadius) {
      if (isAlly) alliesInRadius++;
      else enemiesInRadius++;
    }

    participants.push({
      participantId: pid,
      championName: meta.championName,
      lane: meta.lane,
      team: isAlly ? 'ally' : 'enemy',
      isMe,
      x: pos.x,
      y: pos.y,
      distanceToFight: d,
      inRadius,
    });
  }

  // 最寄り味方（本人除く）の距離を算出（デス位置または本人位置基準）
  const refPos = selfPosition ?? fightPosition;
  if (refPos) {
    for (const p of participants) {
      if (p.team !== 'ally' || p.isMe) continue;
      const d = dist(refPos, { x: p.x, y: p.y });
      if (nearestAllyDistance == null || d < nearestAllyDistance) {
        nearestAllyDistance = d;
        nearestAllyChampion = p.championName;
      }
    }
  }

  const selfDistance = selfPosition && fightPosition ? dist(selfPosition, fightPosition) : null;
  const positionVerified = Boolean(fightPosition && selfPosition);

  return {
    snapshotMinute,
    snapshotDiffSec,
    positionVerified,
    selfPosition,
    selfDistance,
    alliesInRadius,
    enemiesInRadius,
    nearestAllyDistance,
    nearestAllyChampion,
    participants,
  };
}

function classifyTag(params: {
  kind: FightEventKind;
  positionVerified: boolean;
  selfDistance: number | null;
  selfInvolved: boolean;
  selfDied: boolean;
  alliesInRadius: number;
  enemiesInRadius: number;
  nearestAllyDistance: number | null;
}): FightPositionTag {
  const {
    kind,
    positionVerified,
    selfDistance,
    selfInvolved,
    selfDied,
    alliesInRadius,
    enemiesInRadius,
    nearestAllyDistance,
  } = params;

  if (!positionVerified) return 'NO_FIGHT_POSITION';

  const {
    FIGHT_PRESENCE_RADIUS,
    ABSENT_DISTANCE_THRESHOLD,
    ISOLATION_ALLY_DISTANCE_THRESHOLD,
  } = FIGHT_VERIFICATION_THRESHOLDS;

  if (kind === 'self_death' || selfDied) {
    const otherAlliesInRadius = Math.max(0, alliesInRadius - 1);
    if (
      nearestAllyDistance != null &&
      nearestAllyDistance >= ISOLATION_ALLY_DISTANCE_THRESHOLD &&
      otherAlliesInRadius === 0
    ) {
      return 'ISOLATED';
    }
    if (enemiesInRadius > alliesInRadius) return 'OUTNUMBERED';
    return 'CONTESTED';
  }

  if (!selfInvolved && selfDistance != null) {
    if (selfDistance >= ABSENT_DISTANCE_THRESHOLD) return 'ABSENT';
    if (selfDistance >= FIGHT_PRESENCE_RADIUS) return 'LATE_ARRIVAL';
  }

  if (enemiesInRadius > alliesInRadius) return 'OUTNUMBERED';
  return 'PARTICIPATED';
}

function buildSummaryText(item: {
  kind: FightEventKind;
  snapshotMinute: number;
  snapshotDiffSec: number;
  positionVerified: boolean;
  selfDistance: number | null;
  alliesInRadius: number;
  enemiesInRadius: number;
  selfInvolved: boolean;
  nearestAllyDistance: number | null;
  nearestAllyChampion: string | null;
  positionTag: FightPositionTag;
}): string {
  const r = FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS;
  if (!item.positionVerified) {
    return 'タイムライン上の位置座標が不足しているため、立ち位置の裏付けは行えませんでした。';
  }

  const snapNote = `${item.snapshotMinute}:00時点（約${item.snapshotDiffSec}秒差の1分近似）`;
  const countText = `半径${r}内は味方${item.alliesInRadius}人 vs 敵${item.enemiesInRadius}人`;

  if (item.kind === 'self_death') {
    const allyText =
      item.nearestAllyDistance != null
        ? `最寄り味方（${item.nearestAllyChampion || '味方'}）まで約${item.nearestAllyDistance.toLocaleString()}`
        : '近くに味方なし';
    if (item.positionTag === 'ISOLATED') {
      return `${snapNote}で${allyText}離れており孤立状態（${countText}）でのデスでした。`;
    }
    if (item.positionTag === 'OUTNUMBERED') {
      return `${snapNote}で${countText}の数的不利状態でのデスでした（${allyText}）。`;
    }
    return `${snapNote}で${countText}の交戦圏内でのデスでした（${allyText}）。`;
  }

  if (item.positionTag === 'BACKDOOR_LOSS') {
    return `${snapNote}で自軍の重要建造物（インヒビター以上）が防衛手薄・別軸で破壊され、建造物喪失（バックドア）が急落の主因となりました。`;
  }
  if (item.positionTag === 'BACKDOOR_AND_FIGHT') {
    return `${snapNote}で${countText}の交戦と同時に、自軍の重要建造物（インヒビター以上）の喪失（バックドア）が併発しました。`;
  }

  const distText = item.selfDistance != null ? `ファイト地点から約${item.selfDistance.toLocaleString()}` : '距離不明';
  const invText = item.selfInvolved ? 'キル関与あり' : 'キル関与なし';

  if (item.positionTag === 'ABSENT') {
    return `${snapNote}で本人は${distText}離れた別エリア（${invText}）。${countText}で交戦が発生しました。`;
  }
  if (item.positionTag === 'LATE_ARRIVAL') {
    return `${snapNote}で本人は${distText}の位置におり合流が間に合わず（${invText}）、${countText}でした。`;
  }
  if (item.positionTag === 'ISOLATED') {
    const allyText = item.nearestAllyDistance != null ? `最寄り味方まで約${item.nearestAllyDistance.toLocaleString()}` : '味方圏外';
    return `${snapNote}で${allyText}の孤立状態でデスが発生（${countText}）。`;
  }
  if (item.positionTag === 'OUTNUMBERED') {
    return `${snapNote}で本人は${distText}（${invText}）。${countText}の数的不利での交戦でした。`;
  }
  return `${snapNote}で本人は${distText}の交戦圏内（${invText}）。${countText}でした。`;
}

/**
 * SPEC 46: 分かれ目・オブジェクトファイトで死んだ味方（本人除く）全員について、
 * 当該フレームでの位置から最寄り味方（本人含む）までの距離と孤立判定を算出する。
 * 閾値は既存の ISOLATION_ALLY_DISTANCE_THRESHOLD (3000) と FIGHT_PRESENCE_RADIUS (2500) を使用。
 */
function evaluateAllyDeathIsolations(params: {
  allyDeathEvents: any[];
  participants: FightParticipantPlot[];
  champOf: (pid: number) => string;
}): AllyDeathIsolation[] {
  const { allyDeathEvents, participants, champOf } = params;
  const radius = FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS;
  const isoThreshold = FIGHT_VERIFICATION_THRESHOLDS.ISOLATION_ALLY_DISTANCE_THRESHOLD;

  const sorted = [...allyDeathEvents].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  const results: AllyDeathIsolation[] = [];

  for (const ev of sorted) {
    const victimPid: number = ev.victimId;
    const victimChamp = champOf(victimPid);
    const killerChamp = champOf(ev.killerId);
    const ts = ev.timestamp || 0;
    const timeFormatted = fmtMs(ts);

    // 当該フレーム上の位置を優先し、欠損時のみイベント地点へフォールバック
    const victimPlot = participants.find((p) => p.participantId === victimPid);
    const victimPos = victimPlot
      ? { x: victimPlot.x, y: victimPlot.y }
      : validPos(ev.position)
      ? { x: ev.position.x, y: ev.position.y }
      : null;

    let nearestAllyDistance: number | null = null;
    let nearestAllyChampion: string | null = null;
    let nearestAllyIsMe = false;
    let alliesInRadius = 0;

    if (victimPos) {
      for (const p of participants) {
        if (p.team !== 'ally' || p.participantId === victimPid) continue;
        const d = dist(victimPos, { x: p.x, y: p.y });
        if (d <= radius) alliesInRadius++;
        if (nearestAllyDistance == null || d < nearestAllyDistance) {
          nearestAllyDistance = d;
          nearestAllyChampion = p.championName;
          nearestAllyIsMe = p.isMe;
        }
      }
    }

    const isIsolated =
      nearestAllyDistance != null &&
      nearestAllyDistance >= isoThreshold &&
      alliesInRadius === 0;

    const nearestLabel = nearestAllyChampion
      ? nearestAllyIsMe
        ? `自分(${nearestAllyChampion})`
        : nearestAllyChampion
      : '味方';

    const summaryText =
      nearestAllyDistance == null
        ? `味方${victimChamp}（${timeFormatted}デス）は位置データ不足のため孤立判定不可`
        : isIsolated
        ? `味方${victimChamp}（${timeFormatted}デス）は最寄りの味方（${nearestLabel}）から約${nearestAllyDistance.toLocaleString()}離れており孤立していた`
        : `味方${victimChamp}（${timeFormatted}デス）は最寄りの味方（${nearestLabel}）まで約${nearestAllyDistance.toLocaleString()}でカバー圏内だった`;

    results.push({
      participantId: victimPid,
      championName: victimChamp,
      timestampMs: ts,
      timeFormatted,
      killerChampion: killerChamp,
      nearestAllyDistance,
      nearestAllyChampion,
      nearestAllyIsMe,
      alliesInRadius,
      isIsolated,
      summaryText,
    });
  }

  return results;
}

const LANE_LABEL_JP: Record<string, string> = {
  TOP_LANE: 'TOP',
  MID_LANE: 'MID',
  BOT_LANE: 'BOT',
};

function formatBuildingLabel(ev: any, isAllyBuilding: boolean): { label: string; isInhibitorOrHigher: boolean } {
  const side = isAllyBuilding ? '自軍' : '敵軍';
  const lane = LANE_LABEL_JP[ev.laneType] || '';
  const bType = String(ev.buildingType || '');
  const tType = String(ev.towerType || '');

  if (bType === 'INHIBITOR_BUILDING' || /INHIBITOR/i.test(bType)) {
    return { label: `${side}${lane}インヒビター`, isInhibitorOrHigher: true };
  }
  if (tType === 'NEXUS_TURRET' || /NEXUS/i.test(bType)) {
    return { label: `${side}ネクサスタワー`, isInhibitorOrHigher: true };
  }
  if (tType === 'BASE_TURRET') {
    return { label: `${side}${lane}ベースタワー`, isInhibitorOrHigher: false };
  }
  if (tType === 'INNER_TURRET') {
    return { label: `${side}${lane}インナータワー`, isInhibitorOrHigher: false };
  }
  if (tType === 'OUTER_TURRET') {
    return { label: `${side}${lane}アウタータワー`, isInhibitorOrHigher: false };
  }
  return { label: `${side}${lane}タワー`, isInhibitorOrHigher: false };
}

/**
 * SPEC 48: 当該時間帯の建造物破壊イベントを解析し、ミニマッププロット用データとバックドア判定を返す。
 */
function evaluateBuildingEvents(params: {
  buildingRawEvents: any[];
  myTeamId: number;
  killCenter: { x: number; y: number } | null;
  participants: FightParticipantPlot[];
  champOf: (pid: number) => string;
  allyDeathCount: number;
  totalKillCount: number;
}): {
  buildingEvents: BuildingLossPlot[];
  backdoorDetected: boolean;
  backdoorAndFight: boolean;
} {
  const {
    buildingRawEvents,
    myTeamId,
    killCenter,
    participants,
    champOf,
    allyDeathCount,
    totalKillCount,
  } = params;

  const sepThreshold = BACKDOOR_AND_SPLIT_THRESHOLDS.BACKDOOR_KILL_SEPARATION_DISTANCE;
  const defRadius = BACKDOOR_AND_SPLIT_THRESHOLDS.BACKDOOR_DEFENDER_RADIUS;

  const buildingEvents: BuildingLossPlot[] = [];

  for (const ev of buildingRawEvents) {
    if (!validPos(ev.position)) continue;
    const isAllyBuilding = ev.teamId === myTeamId;
    const { label, isInhibitorOrHigher } = formatBuildingLabel(ev, isAllyBuilding);
    const pos = { x: ev.position.x, y: ev.position.y };
    const distanceFromKillCenter = killCenter ? dist(pos, killCenter) : null;

    // 破壊された自軍建造物の防衛半径内にいた味方人数
    const defendersInRadius = isAllyBuilding
      ? participants.filter((p) => p.team === 'ally' && dist(pos, { x: p.x, y: p.y }) <= defRadius).length
      : participants.filter((p) => p.team === 'enemy' && dist(pos, { x: p.x, y: p.y }) <= defRadius).length;

    const isBackdoor =
      isAllyBuilding &&
      isInhibitorOrHigher &&
      (defendersInRadius === 0 ||
        (distanceFromKillCenter != null && distanceFromKillCenter >= sepThreshold));

    const killerId = typeof ev.killerId === 'number' && ev.killerId > 0 ? ev.killerId : null;
    buildingEvents.push({
      timestampMs: ev.timestamp || 0,
      timeFormatted: fmtMs(ev.timestamp || 0),
      team: isAllyBuilding ? 'ally' : 'enemy',
      buildingType: String(ev.buildingType || ''),
      towerType: String(ev.towerType || ''),
      laneType: String(ev.laneType || ''),
      label,
      isInhibitorOrHigher,
      killerChampion: killerId ? champOf(killerId) : null,
      x: pos.x,
      y: pos.y,
      distanceFromKillCenter,
      defendersInRadius,
      isBackdoor,
    });
  }

  const backdoorDetected = buildingEvents.some((b) => b.isBackdoor);
  const backdoorAndFight = backdoorDetected && (allyDeathCount >= 2 || totalKillCount >= 3);

  return { buildingEvents, backdoorDetected, backdoorAndFight };
}

function classifyLaneArea(x: number, y: number): 'TOP' | 'MID' | 'BOT' | 'OTHER' {
  // サモナーズリフト座標 (0〜14870 × 0〜14980) でのレーン帯判定
  // 自陣・敵陣ベース泉付近（左下 <2600, 右上 >12300）はレーンプッシュとみなさない
  if ((x < 2600 && y < 2600) || (x > 12300 && y > 12300)) return 'OTHER';
  if ((x <= 3200 && y >= 3200) || (y >= 11800 && x <= 11800)) return 'TOP';
  if ((x >= 11600 && y <= 11800) || (y <= 3200 && x >= 3200)) return 'BOT';
  if (Math.abs(x - y) <= 2200 && x >= 3200 && x <= 11600) return 'MID';
  return 'OTHER';
}

function isDeepInEnemySide(x: number, y: number, teamId: number): boolean {
  // Blue(100) は右上(x+y > 16500)が敵陣側、Red(200) は左下(x+y < 13300)が敵陣側
  const diag = x + y;
  return teamId === 100 ? diag >= 16500 : diag <= 13300;
}

/**
 * SPEC 48: ファイト地点から離れていた全プレイヤー（本人・味方・敵）について、
 * 前後1分のミニオンCS増加・レーン位置・建造物関与からスプリットプッシュを検知する。
 */
function detectSplitPushers(params: {
  frames: any[];
  snapshotMinute: number;
  eventTimestampMs: number;
  fightPosition: { x: number; y: number } | null;
  participants: FightParticipantPlot[];
  byPid: Map<number, ParticipantMeta>;
  killInvolvedPids: Set<number>;
}): SplitPushDetection[] {
  const { frames, snapshotMinute, eventTimestampMs, fightPosition, participants, byPid, killInvolvedPids } = params;
  // SPEC 49: 14:00（840秒）未満の序盤レーン戦フェーズではスプリットプッシュ検知を適用しない
  if (eventTimestampMs < BACKDOOR_AND_SPLIT_THRESHOLDS.SPLIT_PUSH_MIN_TIME_SEC * 1000) {
    return [];
  }
  if (!fightPosition || frames.length === 0) return [];

  const minDist = BACKDOOR_AND_SPLIT_THRESHOLDS.SPLIT_PUSH_MIN_DISTANCE_FROM_FIGHT;
  const csConfirmed = BACKDOOR_AND_SPLIT_THRESHOLDS.SPLIT_PUSH_LANE_CS_GAIN_CONFIRMED;
  const csEstimated = BACKDOOR_AND_SPLIT_THRESHOLDS.SPLIT_PUSH_LANE_CS_GAIN_ESTIMATED;

  const prevIdx = Math.max(0, snapshotMinute - 1);
  const nextIdx = Math.min(frames.length - 1, snapshotMinute + 1);
  const prevPFrames = frames[prevIdx]?.participantFrames || {};
  const nextPFrames = frames[nextIdx]?.participantFrames || {};

  // 前後1分窓の建造物破壊イベントへの関与者を抽出
  const buildingInvolvedPids = new Set<number>();
  for (let idx = prevIdx; idx <= nextIdx; idx++) {
    for (const ev of frames[idx]?.events || []) {
      if (ev.type !== 'BUILDING_KILL') continue;
      if (typeof ev.killerId === 'number' && ev.killerId > 0) {
        buildingInvolvedPids.add(ev.killerId);
      }
      if (Array.isArray(ev.assistingParticipantIds)) {
        for (const aid of ev.assistingParticipantIds) {
          if (typeof aid === 'number') buildingInvolvedPids.add(aid);
        }
      }
    }
  }

  const results: SplitPushDetection[] = [];

  for (const p of participants) {
    if (p.distanceToFight == null || p.distanceToFight < minDist) continue;
    if (killInvolvedPids.has(p.participantId)) continue;

    const prevCs = prevPFrames[p.participantId]?.minionsKilled ?? prevPFrames[String(p.participantId)]?.minionsKilled ?? 0;
    const nextCs = nextPFrames[p.participantId]?.minionsKilled ?? nextPFrames[String(p.participantId)]?.minionsKilled ?? prevCs;
    const minionCsGain = Math.max(0, nextCs - prevCs);

    const laneArea = classifyLaneArea(p.x, p.y);
    const buildingInvolved = buildingInvolvedPids.has(p.participantId);
    const teamId = byPid.get(p.participantId)?.teamId ?? 100;
    const deepEnemySide = isDeepInEnemySide(p.x, p.y, teamId);

    let confidence: 'confirmed' | 'estimated' | null = null;
    if (buildingInvolved || (laneArea !== 'OTHER' && minionCsGain >= csConfirmed)) {
      confidence = 'confirmed';
    } else if (
      (laneArea !== 'OTHER' && minionCsGain >= csEstimated) ||
      ((laneArea === 'TOP' || laneArea === 'BOT') && deepEnemySide && minionCsGain >= 1)
    ) {
      confidence = 'estimated';
    }

    if (!confidence) continue;

    const who = p.isMe
      ? `自分(${p.championName})`
      : p.team === 'ally'
      ? `味方${p.championName}`
      : `敵${p.championName}`;
    const statusLabel = confidence === 'confirmed' ? 'スプリットプッシュ中' : 'スプリットプッシュ（推定）';
    const details: string[] = [];
    if (laneArea !== 'OTHER') details.push(laneArea);
    if (minionCsGain > 0) details.push(`+${minionCsGain}CS`);
    if (buildingInvolved) details.push('建造物破壊関与');
    details.push(`地点から約${p.distanceToFight.toLocaleString()}`);

    results.push({
      participantId: p.participantId,
      championName: p.championName,
      team: p.team,
      isMe: p.isMe,
      confidence,
      distanceFromFight: p.distanceToFight,
      laneArea,
      minionCsGain,
      buildingInvolved,
      summaryText: `${who}: ${statusLabel}（${details.join('・')}）`,
    });
  }

  // 本人 → 味方 → 敵 の順、かつ確定優先
  results.sort((a, b) => {
    if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
    if (a.team !== b.team) return a.team === 'ally' ? -1 : 1;
    if (a.confidence !== b.confidence) return a.confidence === 'confirmed' ? -1 : 1;
    return b.distanceFromFight - a.distanceFromFight;
  });

  return results;
}

/**
 * 分かれ目の1分間（minuteEnd のフレームイベント）に対する位置検証を単体算出する。
 * whatIfAnalyzer.ts からも直接利用する。
 */
export function verifyTurningPointPosition(params: {
  match: any;
  timeline: any;
  puuid: string;
  minuteStart: number;
  minuteEnd: number;
  rank?: number;
}): FightVerificationItem | null {
  const { match, timeline, puuid, minuteStart, minuteEnd, rank } = params;
  const frames: any[] = timeline?.info?.frames || [];
  if (frames.length === 0 || minuteEnd < 0 || minuteEnd >= frames.length) return null;

  const { me, byPid } = resolveParticipants(match, timeline, puuid);
  if (!me) return null;

  const champOf = (pid: number) => byPid.get(pid)?.championName || `P${pid}`;
  const isAllyPid = (pid: number) => byPid.get(pid)?.teamId === me.teamId;

  const events: any[] = frames[minuteEnd]?.events || [];
  const killPoints: { x: number; y: number }[] = [];
  const objPoints: { x: number; y: number }[] = [];
  const buildingPoints: { x: number; y: number }[] = [];
  const buildingRawEvents: any[] = [];
  const eventTimestamps: number[] = [];
  const relatedEvents: string[] = [];
  const allyDeathEvents: any[] = [];
  const killInvolvedPids = new Set<number>();

  let selfInvolved = false;
  let selfDied = false;
  let selfDeathPos: { x: number; y: number } | null = null;
  let allyDeathCount = 0;
  let totalKillCount = 0;

  for (const ev of events) {
    if (ev.type === 'CHAMPION_KILL') {
      totalKillCount++;
      if (typeof ev.killerId === 'number') killInvolvedPids.add(ev.killerId);
      if (typeof ev.victimId === 'number') killInvolvedPids.add(ev.victimId);
      if (Array.isArray(ev.assistingParticipantIds)) {
        for (const aid of ev.assistingParticipantIds) {
          if (typeof aid === 'number') killInvolvedPids.add(aid);
        }
      }
      const killerIsMe = ev.killerId === me.participantId;
      const victimIsMe = ev.victimId === me.participantId;
      const assistIsMe = Array.isArray(ev.assistingParticipantIds) && ev.assistingParticipantIds.includes(me.participantId);
      if (killerIsMe || victimIsMe || assistIsMe) selfInvolved = true;
      if (isAllyPid(ev.victimId)) allyDeathCount++;
      if (victimIsMe) {
        selfDied = true;
        if (validPos(ev.position)) selfDeathPos = { x: ev.position.x, y: ev.position.y };
      } else if (isAllyPid(ev.victimId)) {
        allyDeathEvents.push(ev);
      }
      if (validPos(ev.position)) {
        killPoints.push({ x: ev.position.x, y: ev.position.y });
        if (typeof ev.timestamp === 'number') eventTimestamps.push(ev.timestamp);
      }
      const victimSide = isAllyPid(ev.victimId) ? '味方' : '敵';
      relatedEvents.push(`${fmtMs(ev.timestamp || minuteEnd * 60000)} ${victimSide}${champOf(ev.victimId)}デス（by ${champOf(ev.killerId)}）`);
    } else if (ev.type === 'ELITE_MONSTER_KILL' && TARGET_MONSTERS.has(ev.monsterType)) {
      if (ev.killerId === me.participantId || (ev.assistingParticipantIds || []).includes(me.participantId)) {
        selfInvolved = true;
      }
      if (validPos(ev.position)) {
        objPoints.push({ x: ev.position.x, y: ev.position.y });
        if (typeof ev.timestamp === 'number') eventTimestamps.push(ev.timestamp);
      }
      const ours = isAllyPid(ev.killerId) || ev.killerTeamId === me.teamId;
      relatedEvents.push(`${fmtMs(ev.timestamp || minuteEnd * 60000)} ${ours ? '味方' : '敵'}が${MONSTER_LABELS[ev.monsterType]}獲得`);
    } else if (ev.type === 'BUILDING_KILL') {
      buildingRawEvents.push(ev);
      if (validPos(ev.position)) {
        buildingPoints.push({ x: ev.position.x, y: ev.position.y });
        if (typeof ev.timestamp === 'number') eventTimestamps.push(ev.timestamp);
      }
      const { label } = formatBuildingLabel(ev, ev.teamId === me.teamId);
      const killerSuffix = typeof ev.killerId === 'number' && ev.killerId > 0 ? `（by ${champOf(ev.killerId)}）` : '';
      relatedEvents.push(`${fmtMs(ev.timestamp || minuteEnd * 60000)} ${label}破壊${killerSuffix}`);
    }
  }

  const killCenter = centroid(killPoints);
  const fightPosition =
    killCenter ?? centroid(objPoints) ?? centroid(buildingPoints);

  const avgTs =
    eventTimestamps.length > 0
      ? Math.round(eventTimestamps.reduce((a, b) => a + b, 0) / eventTimestamps.length)
      : minuteEnd * 60000;

  const snap = buildSnapshotAnalysis({
    frames,
    timestampMs: avgTs,
    fightPosition,
    me,
    byPid,
    overrideSelfPos: selfDeathPos,
  });

  const { buildingEvents, backdoorDetected, backdoorAndFight } = evaluateBuildingEvents({
    buildingRawEvents,
    myTeamId: me.teamId,
    killCenter,
    participants: snap.participants,
    champOf,
    allyDeathCount,
    totalKillCount,
  });

  let positionTag = classifyTag({
    kind: 'turning_point',
    positionVerified: snap.positionVerified,
    selfDistance: snap.selfDistance,
    selfInvolved,
    selfDied,
    alliesInRadius: snap.alliesInRadius,
    enemiesInRadius: snap.enemiesInRadius,
    nearestAllyDistance: snap.nearestAllyDistance,
  });

  // SPEC 48: インヒビター以上の自軍建造物がバックドア条件で落ちた場合は主因を切り替える
  if (backdoorDetected) {
    positionTag = backdoorAndFight ? 'BACKDOOR_AND_FIGHT' : 'BACKDOOR_LOSS';
  }

  const summaryText = buildSummaryText({
    kind: 'turning_point',
    ...snap,
    selfInvolved,
    positionTag,
  });

  const allyDeathIsolations = evaluateAllyDeathIsolations({
    allyDeathEvents,
    participants: snap.participants,
    champOf,
  });

  const splitPushers = detectSplitPushers({
    frames,
    snapshotMinute: snap.snapshotMinute,
    eventTimestampMs: avgTs,
    fightPosition,
    participants: snap.participants,
    byPid,
    killInvolvedPids,
  });

  return {
    id: `tp-${minuteStart}-${minuteEnd}`,
    kind: 'turning_point',
    turningPointRank: rank,
    title: rank != null ? `第${rank}分岐点（${minuteStart}:00〜${minuteEnd}:00）` : `分かれ目（${minuteStart}:00〜${minuteEnd}:00）`,
    timestampMs: avgTs,
    timeFormatted: `${minuteStart}:00〜${minuteEnd}:00`,
    snapshotMinute: snap.snapshotMinute,
    snapshotDiffSec: snap.snapshotDiffSec,
    positionVerified: snap.positionVerified || buildingEvents.length > 0,
    fightPosition,
    selfPosition: snap.selfPosition,
    selfDistance: snap.selfDistance,
    alliesInRadius: snap.alliesInRadius,
    enemiesInRadius: snap.enemiesInRadius,
    selfInvolved,
    nearestAllyDistance: snap.nearestAllyDistance,
    nearestAllyChampion: snap.nearestAllyChampion,
    positionTag,
    summaryText,
    relatedEvents,
    allyDeathIsolations,
    buildingEvents,
    backdoorDetected,
    backdoorAndFight,
    splitPushers,
    participants: snap.participants,
  };
}

/**
 * 試合全体のファイト位置検証レポートを生成する。
 * ① 分かれ目、② オブジェクト前後のファイト、③ 本人のデス全件
 */
export function buildFightVerification(params: {
  match: any;
  timeline: any;
  puuid: string;
  turningPoint?: { minuteStart: number; minuteEnd: number; rank?: number } | null;
  turningPoints?: { minuteStart: number; minuteEnd: number; rank?: number }[] | null;
}): FightVerificationReport | null {
  const { match, timeline, puuid, turningPoint, turningPoints } = params;
  const frames: any[] = timeline?.info?.frames || [];
  if (frames.length === 0) return null;

  const { me, byPid } = resolveParticipants(match, timeline, puuid);
  if (!me) return null;

  const champOf = (pid: number) => byPid.get(pid)?.championName || `P${pid}`;
  const isAllyPid = (pid: number) => byPid.get(pid)?.teamId === me.teamId;

  const items: FightVerificationItem[] = [];

  // 全イベントをフラット化
  const allKills: any[] = [];
  const allObjectives: any[] = [];
  const allBuildings: any[] = [];
  for (const f of frames) {
    for (const ev of f?.events || []) {
      if (ev.type === 'CHAMPION_KILL') allKills.push(ev);
      else if (ev.type === 'ELITE_MONSTER_KILL' && TARGET_MONSTERS.has(ev.monsterType)) {
        allObjectives.push(ev);
      } else if (ev.type === 'BUILDING_KILL') {
        allBuildings.push(ev);
      }
    }
  }

  // ① whatIfAnalyzer が検出した分かれ目（SPEC 47: 最大3件の複数分岐点に対応）
  const tpList =
    turningPoints && turningPoints.length > 0
      ? turningPoints
      : turningPoint
      ? [turningPoint]
      : [];
  tpList.forEach((tp, idx) => {
    const tpItem = verifyTurningPointPosition({
      match,
      timeline,
      puuid,
      minuteStart: tp.minuteStart,
      minuteEnd: tp.minuteEnd,
      rank: tp.rank ?? (tpList.length > 1 ? idx + 1 : undefined),
    });
    if (tpItem) items.push(tpItem);
  });

  // ② オブジェクト獲得前後のファイト（連続グラブ等は60秒以内を1つに束ねる）
  const groupedObjectives: {
    monsterType: string;
    events: any[];
    repTs: number;
    repPos: { x: number; y: number } | null;
  }[] = [];

  const sortedObjs = [...allObjectives].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  for (const ev of sortedObjs) {
    const last = groupedObjectives[groupedObjectives.length - 1];
    const gapSec = last ? Math.abs((ev.timestamp || 0) - last.repTs) / 1000 : Infinity;
    if (last && last.monsterType === ev.monsterType && gapSec <= FIGHT_VERIFICATION_THRESHOLDS.OBJECTIVE_GROUP_GAP_SEC) {
      last.events.push(ev);
    } else {
      groupedObjectives.push({
        monsterType: ev.monsterType,
        events: [ev],
        repTs: ev.timestamp || 0,
        repPos: validPos(ev.position) ? { x: ev.position.x, y: ev.position.y } : null,
      });
    }
  }

  const windowMs = FIGHT_VERIFICATION_THRESHOLDS.OBJECTIVE_FIGHT_WINDOW_SEC * 1000;
  const objFightRadius = FIGHT_VERIFICATION_THRESHOLDS.OBJECTIVE_FIGHT_RADIUS;

  groupedObjectives.forEach((group, idx) => {
    const objPos =
      group.repPos ??
      centroid(group.events.map((e) => e.position).filter(validPos));
    if (!objPos) return;

    const nearbyKills = allKills.filter((k) => {
      if (Math.abs((k.timestamp || 0) - group.repTs) > windowMs) return false;
      if (!validPos(k.position)) return false;
      return dist(k.position, objPos) <= objFightRadius;
    });

    // 「獲得の前後で起きたファイト」なので、近傍キルが1件以上あるもののみ抽出
    if (nearbyKills.length === 0) return;

    const fightPoints = [objPos, ...nearbyKills.map((k) => ({ x: k.position.x, y: k.position.y }))];
    const fightPosition = centroid(fightPoints) ?? objPos;

    let selfInvolved = false;
    let selfDied = false;
    let selfDeathPos: { x: number; y: number } | null = null;
    const relatedEvents: string[] = [];

    for (const oe of group.events) {
      if (oe.killerId === me.participantId || (oe.assistingParticipantIds || []).includes(me.participantId)) {
        selfInvolved = true;
      }
    }
    const firstObj = group.events[0];
    const oursObj = isAllyPid(firstObj.killerId) || firstObj.killerTeamId === me.teamId;
    const monsterName = MONSTER_LABELS[group.monsterType] || group.monsterType;
    const countSuffix = group.events.length > 1 ? `×${group.events.length}` : '';
    relatedEvents.push(`${fmtMs(group.repTs)} ${oursObj ? '味方' : '敵'}が${monsterName}${countSuffix}を獲得`);

    for (const k of nearbyKills) {
      const killerIsMe = k.killerId === me.participantId;
      const victimIsMe = k.victimId === me.participantId;
      const assistIsMe = Array.isArray(k.assistingParticipantIds) && k.assistingParticipantIds.includes(me.participantId);
      if (killerIsMe || victimIsMe || assistIsMe) selfInvolved = true;
      if (victimIsMe) {
        selfDied = true;
        if (validPos(k.position)) selfDeathPos = { x: k.position.x, y: k.position.y };
      }
      const victimSide = isAllyPid(k.victimId) ? '味方' : '敵';
      relatedEvents.push(`${fmtMs(k.timestamp || 0)} ${victimSide}${champOf(k.victimId)}デス（by ${champOf(k.killerId)}）`);
    }

    const snap = buildSnapshotAnalysis({
      frames,
      timestampMs: group.repTs,
      fightPosition,
      me,
      byPid,
      overrideSelfPos: selfDeathPos,
    });

    const objKillInvolvedPids = new Set<number>();
    let objAllyDeaths = 0;
    for (const k of nearbyKills) {
      if (typeof k.killerId === 'number') objKillInvolvedPids.add(k.killerId);
      if (typeof k.victimId === 'number') objKillInvolvedPids.add(k.victimId);
      if (isAllyPid(k.victimId)) objAllyDeaths++;
      if (Array.isArray(k.assistingParticipantIds)) {
        for (const aid of k.assistingParticipantIds) {
          if (typeof aid === 'number') objKillInvolvedPids.add(aid);
        }
      }
    }

    const nearbyBuildings = allBuildings.filter(
      (b) => Math.abs((b.timestamp || 0) - group.repTs) <= windowMs
    );
    for (const b of nearbyBuildings) {
      const { label } = formatBuildingLabel(b, b.teamId === me.teamId);
      const killerSuffix = typeof b.killerId === 'number' && b.killerId > 0 ? `（by ${champOf(b.killerId)}）` : '';
      relatedEvents.push(`${fmtMs(b.timestamp || 0)} ${label}破壊${killerSuffix}`);
    }

    const objKillCenter = centroid(nearbyKills.map((k) => ({ x: k.position.x, y: k.position.y })));
    const { buildingEvents, backdoorDetected, backdoorAndFight } = evaluateBuildingEvents({
      buildingRawEvents: nearbyBuildings,
      myTeamId: me.teamId,
      killCenter: objKillCenter,
      participants: snap.participants,
      champOf,
      allyDeathCount: objAllyDeaths,
      totalKillCount: nearbyKills.length,
    });

    let positionTag = classifyTag({
      kind: 'objective_fight',
      positionVerified: snap.positionVerified,
      selfDistance: snap.selfDistance,
      selfInvolved,
      selfDied,
      alliesInRadius: snap.alliesInRadius,
      enemiesInRadius: snap.enemiesInRadius,
      nearestAllyDistance: snap.nearestAllyDistance,
    });
    if (backdoorDetected) {
      positionTag = backdoorAndFight ? 'BACKDOOR_AND_FIGHT' : 'BACKDOOR_LOSS';
    }

    const allyDeathEvents = nearbyKills.filter(
      (k) => isAllyPid(k.victimId) && k.victimId !== me.participantId
    );
    const allyDeathIsolations = evaluateAllyDeathIsolations({
      allyDeathEvents,
      participants: snap.participants,
      champOf,
    });

    const splitPushers = detectSplitPushers({
      frames,
      snapshotMinute: snap.snapshotMinute,
      eventTimestampMs: group.repTs,
      fightPosition,
      participants: snap.participants,
      byPid,
      killInvolvedPids: objKillInvolvedPids,
    });

    items.push({
      id: `obj-${idx}-${group.repTs}`,
      kind: 'objective_fight',
      title: `${monsterName}${countSuffix}戦（${oursObj ? '味方獲得' : '敵獲得'}・${nearbyKills.length}キル）`,
      timestampMs: group.repTs,
      timeFormatted: fmtMs(group.repTs),
      snapshotMinute: snap.snapshotMinute,
      snapshotDiffSec: snap.snapshotDiffSec,
      positionVerified: snap.positionVerified,
      fightPosition,
      selfPosition: snap.selfPosition,
      selfDistance: snap.selfDistance,
      alliesInRadius: snap.alliesInRadius,
      enemiesInRadius: snap.enemiesInRadius,
      selfInvolved,
      nearestAllyDistance: snap.nearestAllyDistance,
      nearestAllyChampion: snap.nearestAllyChampion,
      positionTag,
      summaryText: buildSummaryText({
        kind: 'objective_fight',
        ...snap,
        selfInvolved,
        positionTag,
      }),
      relatedEvents,
      allyDeathIsolations,
      buildingEvents,
      backdoorDetected,
      backdoorAndFight,
      splitPushers,
      participants: snap.participants,
    });
  });

  // ③ 本人のデス全件
  const selfDeaths = allKills
    .filter((k) => k.victimId === me.participantId)
    .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  selfDeaths.forEach((ev, idx) => {
    const deathPos = validPos(ev.position) ? { x: ev.position.x, y: ev.position.y } : null;
    const ts = ev.timestamp || 0;
    const snap = buildSnapshotAnalysis({
      frames,
      timestampMs: ts,
      fightPosition: deathPos,
      me,
      byPid,
      overrideSelfPos: deathPos,
    });

    const positionTag = classifyTag({
      kind: 'self_death',
      positionVerified: snap.positionVerified,
      selfDistance: snap.selfDistance,
      selfInvolved: true,
      selfDied: true,
      alliesInRadius: snap.alliesInRadius,
      enemiesInRadius: snap.enemiesInRadius,
      nearestAllyDistance: snap.nearestAllyDistance,
    });

    const assisters: string[] = Array.isArray(ev.assistingParticipantIds)
      ? ev.assistingParticipantIds.map((pid: number) => champOf(pid))
      : [];
    const killerName = champOf(ev.killerId);
    const relatedEvents = [
      `${fmtMs(ts)} ${killerName}にデス${assisters.length > 0 ? `（アシスト: ${assisters.join(', ')}）` : '（ソロキル）'}`,
    ];

    items.push({
      id: `death-${idx}-${ts}`,
      kind: 'self_death',
      title: `デス #${idx + 1}（vs ${killerName}）`,
      timestampMs: ts,
      timeFormatted: fmtMs(ts),
      snapshotMinute: snap.snapshotMinute,
      snapshotDiffSec: snap.snapshotDiffSec,
      positionVerified: snap.positionVerified,
      fightPosition: deathPos,
      selfPosition: snap.selfPosition,
      selfDistance: snap.selfDistance,
      alliesInRadius: snap.alliesInRadius,
      enemiesInRadius: snap.enemiesInRadius,
      selfInvolved: true,
      nearestAllyDistance: snap.nearestAllyDistance,
      nearestAllyChampion: snap.nearestAllyChampion,
      positionTag,
      summaryText: buildSummaryText({
        kind: 'self_death',
        ...snap,
        selfInvolved: true,
        positionTag,
      }),
      relatedEvents,
      allyDeathIsolations: [],
      buildingEvents: [],
      backdoorDetected: false,
      backdoorAndFight: false,
      splitPushers: [],
      participants: snap.participants,
    });
  });

  // 分かれ目を先頭に固定（急落が大きい順: 第1→第2→第3分岐点）、残りは時系列順
  items.sort((a, b) => {
    if (a.kind === 'turning_point' && b.kind !== 'turning_point') return -1;
    if (a.kind !== 'turning_point' && b.kind === 'turning_point') return 1;
    if (a.kind === 'turning_point' && b.kind === 'turning_point') {
      const ra = a.turningPointRank ?? 99;
      const rb = b.turningPointRank ?? 99;
      if (ra !== rb) return ra - rb;
    }
    return a.timestampMs - b.timestampMs;
  });

  return {
    thresholds: FIGHT_VERIFICATION_THRESHOLDS,
    items,
  };
}

// ==========================================
// 10. 集団戦の位置取り評価（キル関与時とデス時の最寄り味方距離）
// ==========================================
export interface TeamfightPositioningEvaluation {
  hasData: boolean;
  killSampleCount: number;
  deathSampleCount: number;
  avgKillAllyDistance: number | null;
  avgDeathAllyDistance: number | null;
  verdict: '連動良好' | 'デス時孤立傾向' | '要調整' | 'データなし';
  summaryLine: string;
}

export function evaluateTeamfightPositioning(params: {
  killAllyDistances: number[];
  deathAllyDistances: number[];
}): TeamfightPositioningEvaluation {
  const kills = (params.killAllyDistances || []).filter((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0);
  const deaths = (params.deathAllyDistances || []).filter((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0);

  if (kills.length === 0 && deaths.length === 0) {
    return {
      hasData: false,
      killSampleCount: 0,
      deathSampleCount: 0,
      avgKillAllyDistance: null,
      avgDeathAllyDistance: null,
      verdict: 'データなし',
      summaryLine: '集団戦位置取り評価: データなし',
    };
  }

  const avgKillAllyDistance =
    kills.length > 0 ? Math.round(kills.reduce((a, b) => a + b, 0) / kills.length) : null;
  const avgDeathAllyDistance =
    deaths.length > 0 ? Math.round(deaths.reduce((a, b) => a + b, 0) / deaths.length) : null;

  let verdict: TeamfightPositioningEvaluation['verdict'] = '要調整';
  if (avgDeathAllyDistance != null && avgDeathAllyDistance >= FIGHT_VERIFICATION_THRESHOLDS.ISOLATION_ALLY_DISTANCE_THRESHOLD) {
    verdict = 'デス時孤立傾向';
  } else if (
    avgKillAllyDistance != null &&
    avgKillAllyDistance <= FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS &&
    (avgDeathAllyDistance == null || avgDeathAllyDistance < FIGHT_VERIFICATION_THRESHOLDS.ISOLATION_ALLY_DISTANCE_THRESHOLD)
  ) {
    verdict = '連動良好';
  }

  const kStr = avgKillAllyDistance != null ? `キル関与時 ${avgKillAllyDistance} (${kills.length}件)` : 'キル関与時 データなし';
  const dStr = avgDeathAllyDistance != null ? `デス時 ${avgDeathAllyDistance} (${deaths.length}件)` : 'デス時 データなし';

  return {
    hasData: true,
    killSampleCount: kills.length,
    deathSampleCount: deaths.length,
    avgKillAllyDistance,
    avgDeathAllyDistance,
    verdict,
    summaryLine: `集団戦位置取り[${verdict}]: 最寄り味方距離 ${kStr} / ${dStr}`,
  };
}
