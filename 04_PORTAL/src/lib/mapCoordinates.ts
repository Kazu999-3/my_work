// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/mapCoordinates.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/mapCoordinates.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

/**
 * サモナーズリフトの空間座標（X, Y: 0〜15000）の解析ユーティリティ
 * - エリア判定（自陣/敵陣ジャングル、ピット、リバー、レーン）
 * - 最寄り味方距離、孤立度判定
 * - 周囲2500ユニット以内の敵味方人数判定（数的優勢/劣勢）
 * - ミニマップ描画用パーセント座標変換
 */

export interface MapPosition {
  x: number;
  y: number;
}

export interface SpatialEvent {
  min: number;
  sec: number;
  timestamp: number;
  type: 'KILL' | 'DEATH' | 'OBJECTIVE';
  position: MapPosition;
  areaName: string;
  isolationLevel: 'ISOLATED' | 'FAR' | 'CLOSE';
  closestAllyDistance: number | null;
  alliesCountNearby: number;
  enemiesCountNearby: number;
  summary: string;
  killer?: string;
  victim?: string;
  objName?: string;
}

/**
 * 2点間のユークリッド距離を計算
 */
export function calculateDistance(p1: MapPosition, p2: MapPosition): number {
  const dx = p1.x - p2.x;
  const dy = p1.y - p2.y;
  return Math.round(Math.sqrt(dx * dx + dy * dy));
}

export const BARON_PIT_CENTER: MapPosition = { x: 5007, y: 10471 };
export const DRAGON_PIT_CENTER: MapPosition = { x: 9866, y: 4414 };
const PIT_RADIUS = 900;

interface JungleCampDef {
  name: string;
  teamId: 100 | 200;
  pos: MapPosition;
  radius: number;
}

/** サモナーズリフト主要ジャングルキャンプ座標（自陣/敵陣・赤青バフ周辺を正確に判別する） */
const JUNGLE_CAMPS: JungleCampDef[] = [
  // Blue側 (左下: teamId=100)
  { name: '青バフ付近', teamId: 100, pos: { x: 3872, y: 7900 }, radius: 1150 },
  { name: 'グロンプ付近', teamId: 100, pos: { x: 2110, y: 8450 }, radius: 1000 },
  { name: 'ウルフ付近', teamId: 100, pos: { x: 3780, y: 6440 }, radius: 1000 },
  { name: 'ラプター付近', teamId: 100, pos: { x: 6950, y: 5350 }, radius: 1000 },
  { name: '赤バフ付近', teamId: 100, pos: { x: 7760, y: 4020 }, radius: 1300 },
  { name: 'クルーグ付近', teamId: 100, pos: { x: 8400, y: 2660 }, radius: 1000 },
  // Red側 (右上: teamId=200)
  { name: '赤バフ付近', teamId: 200, pos: { x: 7017, y: 10775 }, radius: 1350 },
  { name: 'ラプター付近', teamId: 200, pos: { x: 7860, y: 9540 }, radius: 1000 },
  { name: 'クルーグ付近', teamId: 200, pos: { x: 6480, y: 12190 }, radius: 1000 },
  { name: '青バフ付近', teamId: 200, pos: { x: 11030, y: 6990 }, radius: 1150 },
  { name: 'ウルフ付近', teamId: 200, pos: { x: 11000, y: 8390 }, radius: 1000 },
  { name: 'グロンプ付近', teamId: 200, pos: { x: 12700, y: 6440 }, radius: 1000 },
];

/**
 * 座標がジャングル領域（自陣 / 敵陣）にあるか判定する。
 * ピット内（半径900以内）はジャングルではなくオブジェクトピット扱いとする。
 */
export function classifyJungleTerritory(
  pos: MapPosition,
  myTeamId: number = 100,
): { territory: 'MY_JUNGLE' | 'ENEMY_JUNGLE' | null; campName: string | null } {
  if (calculateDistance(pos, BARON_PIT_CENTER) <= PIT_RADIUS) {
    return { territory: null, campName: null };
  }
  if (calculateDistance(pos, DRAGON_PIT_CENTER) <= PIT_RADIUS) {
    return { territory: null, campName: null };
  }

  let bestCamp: JungleCampDef | null = null;
  let bestDist = Infinity;
  for (const camp of JUNGLE_CAMPS) {
    const d = calculateDistance(pos, camp.pos);
    if (d <= camp.radius && d < bestDist) {
      bestCamp = camp;
      bestDist = d;
    }
  }
  if (bestCamp) {
    return {
      territory: bestCamp.teamId === myTeamId ? 'MY_JUNGLE' : 'ENEMY_JUNGLE',
      campName: bestCamp.name,
    };
  }
  return { territory: null, campName: null };
}

/**
 * 座標からサモナーズリフトのエリア名を特定する
 * teamId: 100 (Blue, 左下) / 200 (Red, 右上)
 */
export function getAreaName(pos: MapPosition, myTeamId: number = 100): string {
  const { x, y } = pos;

  // 1. 重要オブジェクトピット内（円形距離で厳密判定し、隣接する自陣ジャングル入口への誤爆を防ぐ）
  if (calculateDistance(pos, DRAGON_PIT_CENTER) <= PIT_RADIUS) {
    return '🐉 ドラゴンピット周辺';
  }
  if (calculateDistance(pos, BARON_PIT_CENTER) <= PIT_RADIUS) {
    return '👾 バロン/グラブピット周辺';
  }

  // 2. ジャングルキャンプ周辺（赤バフ・青バフ・ラプター等）を自陣/敵陣で正確に判定
  const campInfo = classifyJungleTerritory(pos, myTeamId);
  if (campInfo.territory && campInfo.campName) {
    return campInfo.territory === 'MY_JUNGLE'
      ? `🌲 自陣${campInfo.campName}ジャングル`
      : `⚠️ 敵陣${campInfo.campName}ジャングル (侵入)`;
  }

  // 3. リバー（河川）帯 (左上〜右下の対角線帯)
  const sum = x + y;
  const isRiver = sum >= 13200 && sum <= 16800;

  if (isRiver) {
    if (y > 9000) return '🌊 トップ側リバー（上側スカトル地点）';
    if (y < 6000) return '🌊 ボット側リバー（下側スカトル地点）';
    return '🌊 ミッド周辺リバー';
  }

  // 4. レーン判定
  // TOPレーン (左上外周)
  if (x <= 3500 && y >= 7000) return '🛡️ TOPレーン沿い';
  if (x <= 7000 && y >= 11800) return '🛡️ TOPレーン沿い';

  // BOTレーン (右下外周)
  if (x >= 11500 && y <= 8000) return '🏹 BOTレーン沿い';
  if (x >= 8000 && y <= 3200) return '🏹 BOTレーン沿い';

  // MIDレーン (中央対角線 y ≈ x 付近)
  const diff = Math.abs(y - x);
  if (diff <= 1500 && x >= 4000 && x <= 11000) {
    return '⚔️ MIDレーン中央';
  }

  // 5. ジャングル一般領域（自陣 vs 敵陣）
  const isBlueSideTerritory = sum < 14500;
  const isMyTerritory = (myTeamId === 100 && isBlueSideTerritory) || (myTeamId === 200 && !isBlueSideTerritory);

  if (isBlueSideTerritory) {
    if (x < y) {
      return isMyTerritory ? '🌲 自陣青バフ側ジャングル' : '⚠️ 敵陣青バフ側ジャングル (侵入深部)';
    } else {
      return isMyTerritory ? '🌲 自陣赤バフ側ジャングル' : '⚠️ 敵陣赤バフ側ジャングル (侵入深部)';
    }
  } else {
    if (x > y) {
      return isMyTerritory ? '🌲 自陣青バフ側ジャングル' : '⚠️ 敵陣青バフ側ジャングル (侵入深部)';
    } else {
      return isMyTerritory ? '🌲 自陣赤バフ側ジャングル' : '⚠️ 敵陣赤バフ側ジャングル (侵入深部)';
    }
  }
}

/**
 * 孤立度と周囲人数を解析
 */
export function analyzeSpatialContext({
  eventPos,
  myParticipantId,
  myTeamId,
  allParticipantsPositions,
}: {
  eventPos: MapPosition;
  myParticipantId: number;
  myTeamId: number;
  allParticipantsPositions: { participantId: number; teamId: number; pos: MapPosition }[];
}) {
  let closestAllyDistance: number | null = null;
  let alliesCountNearby = 0;
  let enemiesCountNearby = 0;
  const NEARBY_RADIUS = 2800;

  for (const p of allParticipantsPositions) {
    if (p.participantId === myParticipantId) continue;
    const dist = calculateDistance(eventPos, p.pos);

    if (p.teamId === myTeamId) {
      if (closestAllyDistance === null || dist < closestAllyDistance) {
        closestAllyDistance = dist;
      }
      if (dist <= NEARBY_RADIUS) alliesCountNearby++;
    } else {
      if (dist <= NEARBY_RADIUS) enemiesCountNearby++;
    }
  }

  let isolationLevel: 'ISOLATED' | 'FAR' | 'CLOSE' = 'CLOSE';
  if (closestAllyDistance === null || closestAllyDistance >= 3500) {
    isolationLevel = 'ISOLATED';
  } else if (closestAllyDistance >= 2200) {
    isolationLevel = 'FAR';
  }

  const areaName = getAreaName(eventPos, myTeamId);
  const isInMyJungle = areaName.includes('自陣') && areaName.includes('ジャングル');
  const isInEnemyJungle = areaName.includes('敵陣') && areaName.includes('ジャングル');

  return {
    areaName,
    isolationLevel,
    closestAllyDistance,
    alliesCountNearby,
    enemiesCountNearby,
    isInMyJungle,
    isInEnemyJungle,
  };
}

/**
 * サモナーズリフト座標(0〜15000)を、ミニマップCSS用パーセンテージに変換
 * LoL座標系は Y=0 が下、Y=15000 が上。CSSは top=0% が上、top=100% が下なので反転。
 */
export function posToPercent(pos: MapPosition): { left: string; top: string } {
  const left = Math.max(0, Math.min(100, (pos.x / 15000) * 100));
  const top = Math.max(0, Math.min(100, (1 - pos.y / 15000) * 100));
  return {
    left: `${left.toFixed(1)}%`,
    top: `${top.toFixed(1)}%`,
  };
}
