/**
 * Pilot SPEC 57: 振り返り根拠グラウンディング（決定的判定・数値根拠・矛盾バリデーション）
 *
 * 大原則:
 * - 判定は数値閾値の決定的計算で行い、LLMは計算済みの判定と根拠数値を文章化するだけ。
 * - 主張には必ず根拠数値を併記し、データなしは「データなし」と明記する。
 * - 閾値はすべて REVIEW_GROUNDING_THRESHOLDS に集約する。
 */

import { BARON_PIT_CENTER, DRAGON_PIT_CENTER, calculateDistance, type MapPosition } from './mapCoordinates';
import { calcHpPercent, resolveItemLabel, type TimelineItemEvent } from './coachBuildContext';
import { FIGHT_VERIFICATION_THRESHOLDS, evaluateDeathIsolationFromFrame } from './fightPositionVerifier';

/**
 * 判定閾値定数（確定済み: 2026-12-17 本人確認済み）
 * 変更時はテスト期待値変更とセットで理由を DAILY_LOG.md に残すこと。
 */
export const REVIEW_GROUNDING_THRESHOLDS = {
  /** オブジェクト発生前チェックウィンドウ (ms) */
  OBJECTIVE_PRE_WINDOW_MS: 60_000,
  /** 交換妥当とみなす別オブジェクト獲得ウィンドウ (ms) */
  OBJECTIVE_TRADE_WINDOW_MS: 90_000,
  /** 同種モンスター（例: グラブ複数体）を1争奪イベントにまとめるウィンドウ (ms) */
  OBJECTIVE_GROUP_WINDOW_MS: 60_000,
  /** ピット周辺人数を数える半径 (units) */
  PIT_NEARBY_RADIUS: 3000,
  /** ピット周辺生存者判定で直前死亡者を除外するウィンドウ (ms) */
  RECENT_DEATH_EXCLUDE_MS: 35_000,
  /** 直前60秒以内の味方デスがこの人数以上なら「争えなかった」 */
  UNCONTESTABLE_PRIOR_ALLY_DEATHS: 2,
  /** 近接レーン合計ゴールド差がこの値以下かつ不利条件ありなら「争えなかった」 */
  UNCONTESTABLE_NEARBY_GOLD_DIFF: -1500,
  /** 近接レーン合計ゴールド差がこの値以下なら単独で「争えなかった」 */
  SEVERE_NEARBY_GOLD_DIFF: -2500,
  /** ピット周辺人数差 (味方 - 敵) がこの値以下なら人数大幅不利 */
  PIT_OUTNUMBERED_DIFF: -2,
  /** 15分までの序盤集計境界 (ms) */
  EARLY_15M_CUTOFF_MS: 15 * 60 * 1000,
  /** 直前HPがこの値以上なら「高HP」とみなしHP管理助言を禁止する (%) */
  HIGH_HP_PCT: 70,
  /** デス直前の帰還購入を検出するウィンドウ (ms) */
  RECENT_RECALL_WINDOW_MS: 90_000,
  /** 連続デスとみなす前回デスからの経過時間上限 (ms: 150秒) */
  CONSECUTIVE_DEATH_WINDOW_MS: 150_000,
  /** デス直後のオブジェクト喪失とみなすウィンドウ (ms: 90秒) */
  DEATH_OBJECTIVE_LOSS_WINDOW_MS: 90_000,
  /** 孤立デス判定で周囲に生存味方がいるかを見る半径 (units: fightPositionVerifier.ts の ISOLATION_ALLY_DISTANCE_THRESHOLD 3000 と一致) */
  DEATH_ISOLATION_RADIUS: FIGHT_VERIFICATION_THRESHOLDS.ISOLATION_ALLY_DISTANCE_THRESHOLD,
} as const;

export type ObjectiveContestVerdict = '争えた' | '争えなかった' | '交換妥当';

export interface ObjectiveContestEvaluation {
  timestamp: number;
  min: number;
  sec: number;
  timeLabel: string;
  monsterType: string;
  objectiveName: string;
  killerTeam: '味方' | '敵';
  pitSide: 'BOT_SIDE' | 'TOP_SIDE';
  nearbyLanes: { role: string; goldDiff: number }[];
  nearbyLaneGoldDiffSum: number | null;
  priorAllyDeaths60s: { champ: string; role: string; secBefore: number }[];
  pitAlliesCount: number | null;
  pitEnemiesCount: number | null;
  tradeObjective: string | null;
  verdict: ObjectiveContestVerdict;
  reasonWithNumbers: string;
}

export interface EarlyLaneDeaths15m {
  total: number;
  byLane: Record<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP', number>;
  summaryLine: string;
}

export type DeathHpStatus = 'HIGH' | 'LOW' | 'UNKNOWN_RECALLED' | 'UNKNOWN_NO_DATA';

export interface DeathGroundingInfo {
  timestamp: number;
  min: number;
  sec: number;
  timeLabel: string;
  killerId: number;
  killerChamp: string;
  assistingChamps: string[];
  involvedEnemyCount: number;
  isSoloKill: boolean;
  snapshotMin: number | null;
  hpFreshnessSec: number | null;
  myHpPct: number | null;
  hpStatus: DeathHpStatus;
  recalledAfterSnapshot: boolean;
  recentPurchases: { timeLabel: string; secBefore: number; items: string[] }[];
  summaryLine: string;
}

export type ConsecutiveDeathSeverity = 'severe' | 'moderate' | 'reference';

export interface ConsecutiveDeathChain {
  severity: ConsecutiveDeathSeverity;
  deaths: { timeLabel: string; timestamp: number }[];
  label: string;
  hasIsolatedOrNoTrade: boolean;
  hasObjectiveLoss: boolean;
}

export interface DeathQualitySummary {
  totalDeaths: number;
  isolatedDeaths: number;
  isolatedDeathDetails: string[];
  inFightDeaths: number;
  /** 弱点・スコア減点対象となる連続デス組数（深刻 + 中） */
  consecutiveDeaths150s: number;
  consecutiveDeathPairs: string[];
  /** 深刻・中・参考の内訳（3連続以上のチェーンは1組として数える） */
  consecutiveDeathSeverityCounts: {
    severe: number;
    moderate: number;
    reference: number;
    total: number;
  };
  consecutiveDeathChains: ConsecutiveDeathChain[];
  objectiveLossesAfterDeath90s: number;
  objectiveLossDetails: string[];
  soloKillDeaths: number;
  summaryLine: string;
}

export interface ReviewViolation {
  code: 'UNCONTESTABLE_BLAME' | 'UNGROUNDED_HP_ADVICE' | 'SOLO_AS_MULTI' | 'UNGROUNDED_EVALUATION' | 'DEATH_COUNT_ONLY_BLAME';
  message: string;
  snippet: string;
}

export interface ReviewValidationResult {
  isValid: boolean;
  violations: ReviewViolation[];
  cleanedAdvice: string;
  cleanedRootCauses: string[];
  cleanedActionItems: { action: string; why: string }[];
  cleanedWeaknesses: string[];
}

const ROLE_NORM: Record<string, 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP'> = {
  TOP: 'TOP',
  JUNGLE: 'JG',
  MIDDLE: 'MID',
  MID: 'MID',
  BOTTOM: 'ADC',
  ADC: 'ADC',
  UTILITY: 'SUP',
  SUPPORT: 'SUP',
};

const OBJECTIVE_NAMES: Record<string, string> = {
  DRAGON: 'ドラゴン',
  HORDE: 'ヴォイドグラブ',
  RIFTHERALD: 'リフトヘラルド',
  BARON_NASHOR: 'バロン',
};

function fmtTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtSignedGold(g: number): string {
  const rounded = Math.round(g);
  return `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString('en-US')}G`;
}

function normalizeRole(lane: string | undefined): 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'OTHER' {
  const key = String(lane || '').toUpperCase();
  return ROLE_NORM[key] || 'OTHER';
}

/**
 * 指定タイムスタンプ以前の最新フレームを取得する。
 */
function findSnapshotFrameBefore(frames: any[], timestampMs: number): { frame: any; min: number; timestamp: number } | null {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  let bestIdx = 0;
  for (let i = 0; i < frames.length; i++) {
    const fTs = typeof frames[i]?.timestamp === 'number' ? frames[i].timestamp : i * 60_000;
    if (fTs <= timestampMs) {
      bestIdx = i;
    } else {
      break;
    }
  }
  const frame = frames[bestIdx];
  const ts = typeof frame?.timestamp === 'number' ? frame.timestamp : bestIdx * 60_000;
  return { frame, min: Math.floor(ts / 60_000), timestamp: ts };
}

/**
 * 15分までの味方レーン別デス数を決定的に集計する。
 */
export function computeEarlyLaneDeathsBy15m(
  frames: any[],
  matchParticipants: any[],
  timelineParticipants: any[],
  myTeamId: number,
): EarlyLaneDeaths15m {
  const byLane: Record<'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP', number> = {
    TOP: 0,
    JG: 0,
    MID: 0,
    ADC: 0,
    SUP: 0,
  };
  let total = 0;

  const pidToRole = new Map<number, 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'OTHER'>();
  const pidToTeam = new Map<number, number>();
  for (const tp of timelineParticipants || []) {
    const mp = (matchParticipants || []).find((p: any) => p.puuid === tp.puuid);
    if (mp) {
      pidToRole.set(tp.participantId, normalizeRole(mp.lane || mp.teamPosition));
      pidToTeam.set(tp.participantId, mp.teamId);
    }
  }

  for (const frame of frames || []) {
    for (const ev of frame?.events || []) {
      if (ev.type !== 'CHAMPION_KILL') continue;
      if (ev.timestamp > REVIEW_GROUNDING_THRESHOLDS.EARLY_15M_CUTOFF_MS) continue;
      const vTeam = pidToTeam.get(ev.victimId);
      if (vTeam !== myTeamId) continue;
      total++;
      const role = pidToRole.get(ev.victimId) || 'OTHER';
      if (role !== 'OTHER') {
        byLane[role]++;
      }
    }
  }

  const summaryLine = `15分までの味方デス数: 計${total}デス (TOP ${byLane.TOP} / JG ${byLane.JG} / MID ${byLane.MID} / ADC ${byLane.ADC} / SUP ${byLane.SUP})`;
  return { total, byLane, summaryLine };
}

/**
 * オブジェクト争奪可否（争えた / 争えなかった / 交換妥当）を数値閾値から決定的に計算する。
 */
export function evaluateObjectiveContests(params: {
  frames: any[];
  matchParticipants: any[];
  timelineParticipants: any[];
  myTeamId: number;
}): ObjectiveContestEvaluation[] {
  const { frames, matchParticipants, timelineParticipants, myTeamId } = params;
  if (!Array.isArray(frames) || frames.length === 0) return [];

  const pidToInfo = new Map<number, { teamId: number; championName: string; role: string }>();
  const myLanes = new Map<string, number[]>();
  const enemyLanes = new Map<string, number[]>();

  for (const tp of timelineParticipants || []) {
    const mp = (matchParticipants || []).find((p: any) => p.puuid === tp.puuid);
    if (!mp) continue;
    const role = normalizeRole(mp.lane || mp.teamPosition);
    pidToInfo.set(tp.participantId, {
      teamId: mp.teamId,
      championName: mp.championName || 'Unknown',
      role,
    });
    if (role !== 'OTHER') {
      const targetMap = mp.teamId === myTeamId ? myLanes : enemyLanes;
      const list = targetMap.get(role) || [];
      list.push(tp.participantId);
      targetMap.set(role, list);
    }
  }

  const kills: { timestamp: number; victimId: number; victimTeam: number; victimChamp: string; victimRole: string }[] = [];
  const rawMonsterEvents: { timestamp: number; monsterType: string; killerTeam: '味方' | '敵'; killerTeamId: number }[] = [];
  const buildingEvents: { timestamp: number; killerTeam: '味方' | '敵'; label: string }[] = [];

  for (const frame of frames) {
    for (const ev of frame?.events || []) {
      if (ev.type === 'CHAMPION_KILL') {
        const vInfo = pidToInfo.get(ev.victimId);
        if (vInfo) {
          kills.push({
            timestamp: ev.timestamp,
            victimId: ev.victimId,
            victimTeam: vInfo.teamId,
            victimChamp: vInfo.championName,
            victimRole: vInfo.role,
          });
        }
      } else if (ev.type === 'ELITE_MONSTER_KILL') {
        const mType = String(ev.monsterType || '');
        if (!OBJECTIVE_NAMES[mType]) continue;
        const kTeam: '味方' | '敵' = ev.killerTeamId === myTeamId ? '味方' : '敵';
        rawMonsterEvents.push({
          timestamp: ev.timestamp,
          monsterType: mType,
          killerTeam: kTeam,
          killerTeamId: ev.killerTeamId,
        });
      } else if (ev.type === 'BUILDING_KILL' && ev.buildingType === 'TOWER_BUILDING') {
        // ev.teamId は破壊されたタワーの所有チーム
        const destroyedByMe = ev.teamId !== myTeamId;
        buildingEvents.push({
          timestamp: ev.timestamp,
          killerTeam: destroyedByMe ? '味方' : '敵',
          label: '敵タワー破壊',
        });
      }
    }
  }

  // 同種・同チームの60秒以内の連続討伐（ヴォイドグラブ3体等）を1争奪イベントへ統合
  const groupedMonsters: typeof rawMonsterEvents = [];
  for (const ev of rawMonsterEvents) {
    const prev = groupedMonsters.find(
      (g) =>
        g.monsterType === ev.monsterType &&
        g.killerTeam === ev.killerTeam &&
        Math.abs(ev.timestamp - g.timestamp) <= REVIEW_GROUNDING_THRESHOLDS.OBJECTIVE_GROUP_WINDOW_MS,
    );
    if (!prev) {
      groupedMonsters.push(ev);
    }
  }

  // 1交換を最も近い1つの敵獲得オブジェクトにのみ割り当てる（二重カウント防止）
  const tradeCandidates: {
    id: string;
    kind: 'MONSTER' | 'TOWER';
    monsterType: string | null;
    timestamp: number;
    label: string;
  }[] = [];
  groupedMonsters.forEach((g, idx) => {
    if (g.killerTeam === '味方') {
      tradeCandidates.push({
        id: `M_${idx}`,
        kind: 'MONSTER',
        monsterType: g.monsterType,
        timestamp: g.timestamp,
        label: `${fmtTime(g.timestamp)} 味方${OBJECTIVE_NAMES[g.monsterType] || g.monsterType}`,
      });
    }
  });
  buildingEvents.forEach((b, idx) => {
    if (b.killerTeam === '味方') {
      tradeCandidates.push({
        id: `T_${idx}`,
        kind: 'TOWER',
        monsterType: null,
        timestamp: b.timestamp,
        label: `${fmtTime(b.timestamp)} ${b.label}`,
      });
    }
  });

  const tradePairs: {
    enemyMonsterIdx: number;
    candId: string;
    candKind: 'MONSTER' | 'TOWER';
    diffMs: number;
    label: string;
  }[] = [];
  groupedMonsters.forEach((g, eIdx) => {
    if (g.killerTeam !== '敵') return;
    for (const cand of tradeCandidates) {
      if (cand.kind === 'MONSTER' && cand.monsterType === g.monsterType) continue;
      const diffMs = Math.abs(cand.timestamp - g.timestamp);
      if (diffMs <= REVIEW_GROUNDING_THRESHOLDS.OBJECTIVE_TRADE_WINDOW_MS) {
        tradePairs.push({
          enemyMonsterIdx: eIdx,
          candId: cand.id,
          candKind: cand.kind,
          diffMs,
          label: cand.label,
        });
      }
    }
  });
  tradePairs.sort((a, b) => {
    if (a.diffMs !== b.diffMs) return a.diffMs - b.diffMs;
    if (a.candKind !== b.candKind) return a.candKind === 'MONSTER' ? -1 : 1;
    return a.enemyMonsterIdx - b.enemyMonsterIdx;
  });

  const assignedTradeByMonsterIdx = new Map<number, string>();
  const usedTradeCandIds = new Set<string>();
  for (const pair of tradePairs) {
    if (assignedTradeByMonsterIdx.has(pair.enemyMonsterIdx)) continue;
    if (usedTradeCandIds.has(pair.candId)) continue;
    assignedTradeByMonsterIdx.set(pair.enemyMonsterIdx, pair.label);
    usedTradeCandIds.add(pair.candId);
  }

  const evaluations: ObjectiveContestEvaluation[] = [];

  for (let evIdx = 0; evIdx < groupedMonsters.length; evIdx++) {
    const ev = groupedMonsters[evIdx];
    const objName = OBJECTIVE_NAMES[ev.monsterType] || ev.monsterType;
    const isDragon = ev.monsterType === 'DRAGON';
    const pitSide: 'BOT_SIDE' | 'TOP_SIDE' = isDragon ? 'BOT_SIDE' : 'TOP_SIDE';
    const pitCenter: MapPosition = isDragon ? DRAGON_PIT_CENTER : BARON_PIT_CENTER;
    const targetRoles: ('TOP' | 'MID' | 'ADC' | 'SUP')[] = isDragon ? ['MID', 'ADC', 'SUP'] : ['TOP', 'MID'];

    const snap = findSnapshotFrameBefore(frames, ev.timestamp);
    const pFrames = snap?.frame?.participantFrames || {};

    // 1. 近接レーンのゴールド差
    const nearbyLanes: { role: string; goldDiff: number }[] = [];
    for (const r of targetRoles) {
      const aPids = myLanes.get(r) || [];
      const ePids = enemyLanes.get(r) || [];
      if (aPids.length === 0 || ePids.length === 0) continue;
      const aGold = aPids.reduce((acc, pid) => acc + (pFrames[String(pid)]?.totalGold ?? 0), 0);
      const eGold = ePids.reduce((acc, pid) => acc + (pFrames[String(pid)]?.totalGold ?? 0), 0);
      if (pFrames[String(aPids[0])] && pFrames[String(ePids[0])]) {
        nearbyLanes.push({ role: r, goldDiff: aGold - eGold });
      }
    }
    const nearbyLaneGoldDiffSum =
      nearbyLanes.length > 0 ? nearbyLanes.reduce((acc, l) => acc + l.goldDiff, 0) : null;

    // 2. 発生前60秒の味方デス
    const priorAllyDeaths60s = kills
      .filter(
        (k) =>
          k.victimTeam === myTeamId &&
          k.timestamp <= ev.timestamp &&
          ev.timestamp - k.timestamp <= REVIEW_GROUNDING_THRESHOLDS.OBJECTIVE_PRE_WINDOW_MS,
      )
      .map((k) => ({
        champ: k.victimChamp,
        role: k.victimRole,
        secBefore: Math.max(0, Math.round((ev.timestamp - k.timestamp) / 1000)),
      }));

    // 3. ピット周辺人数（直前35秒以内の死亡者を除外）
    let pitAlliesCount: number | null = null;
    let pitEnemiesCount: number | null = null;
    const snapTs = snap?.timestamp ?? ev.timestamp;
    const recentDeadPids = new Set(
      kills
        .filter((k) => k.timestamp <= snapTs && snapTs - k.timestamp <= REVIEW_GROUNDING_THRESHOLDS.RECENT_DEATH_EXCLUDE_MS)
        .map((k) => k.victimId),
    );

    let hasAnyPos = false;
    let aCount = 0;
    let eCount = 0;
    for (const [pidStr, pf] of Object.entries<any>(pFrames)) {
      const pid = Number(pidStr);
      if (recentDeadPids.has(pid)) continue;
      const pos: MapPosition | undefined = pf?.position;
      if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') continue;
      hasAnyPos = true;
      const dist = calculateDistance(pos, pitCenter);
      if (dist <= REVIEW_GROUNDING_THRESHOLDS.PIT_NEARBY_RADIUS) {
        const info = pidToInfo.get(pid);
        if (info?.teamId === myTeamId) aCount++;
        else if (info) eCount++;
      }
    }
    if (hasAnyPos) {
      pitAlliesCount = aCount;
      pitEnemiesCount = eCount;
    }

    // 4. 交換妥当のチェック（1対1で最も近い別オブジェクトまたは敵タワーが割り当てられているか）
    const tradeObjective: string | null =
      ev.killerTeam === '敵' ? (assignedTradeByMonsterIdx.get(evIdx) ?? null) : null;

    // 5. 決定的判定
    let verdict: ObjectiveContestVerdict = '争えた';
    if (ev.killerTeam === '味方') {
      verdict = '争えた';
    } else if (tradeObjective) {
      verdict = '交換妥当';
    } else {
      const pitDiff =
        pitAlliesCount !== null && pitEnemiesCount !== null ? pitAlliesCount - pitEnemiesCount : null;
      const allNearbyLanesBehind = nearbyLanes.length > 0 && nearbyLanes.every((l) => l.goldDiff < 0);
      const manyPriorDeaths =
        priorAllyDeaths60s.length >= REVIEW_GROUNDING_THRESHOLDS.UNCONTESTABLE_PRIOR_ALLY_DEATHS;
      const severeGoldBehind =
        nearbyLaneGoldDiffSum !== null &&
        nearbyLaneGoldDiffSum <= REVIEW_GROUNDING_THRESHOLDS.SEVERE_NEARBY_GOLD_DIFF;
      const goldAndDisadvantage =
        nearbyLaneGoldDiffSum !== null &&
        nearbyLaneGoldDiffSum <= REVIEW_GROUNDING_THRESHOLDS.UNCONTESTABLE_NEARBY_GOLD_DIFF &&
        (allNearbyLanesBehind ||
          priorAllyDeaths60s.length >= 1 ||
          (pitDiff !== null && pitDiff <= -1));
      const outnumberedWithDeath =
        pitDiff !== null &&
        pitDiff <= REVIEW_GROUNDING_THRESHOLDS.PIT_OUTNUMBERED_DIFF &&
        priorAllyDeaths60s.length >= 1;

      if (manyPriorDeaths || severeGoldBehind || goldAndDisadvantage || outnumberedWithDeath) {
        verdict = '争えなかった';
      }
    }

    // 6. 根拠数値文字列
    const laneStr =
      nearbyLaneGoldDiffSum !== null
        ? `近接レーン(${nearbyLanes.map((l) => l.role).join('/')})計 ${fmtSignedGold(nearbyLaneGoldDiffSum)} [${nearbyLanes.map((l) => `${l.role} ${fmtSignedGold(l.goldDiff)}`).join(' / ')}]`
        : '近接レーンゴールド差: データなし';
    const deathStr = `直前60秒味方デス ${priorAllyDeaths60s.length}人${priorAllyDeaths60s.length > 0 ? `(${priorAllyDeaths60s.map((d) => `${d.champ}-${d.secBefore}s`).join(',')})` : ''}`;
    const pitStr =
      pitAlliesCount !== null && pitEnemiesCount !== null
        ? `ピット周辺 味方${pitAlliesCount} vs 敵${pitEnemiesCount}`
        : 'ピット周辺人数: データなし';
    const tradeStr = tradeObjective ? ` / 反対側で${tradeObjective}獲得` : '';

    evaluations.push({
      timestamp: ev.timestamp,
      min: Math.floor(ev.timestamp / 60_000),
      sec: Math.floor((ev.timestamp % 60_000) / 1000),
      timeLabel: fmtTime(ev.timestamp),
      monsterType: ev.monsterType,
      objectiveName: objName,
      killerTeam: ev.killerTeam,
      pitSide,
      nearbyLanes,
      nearbyLaneGoldDiffSum,
      priorAllyDeaths60s,
      pitAlliesCount,
      pitEnemiesCount,
      tradeObjective,
      verdict,
      reasonWithNumbers: `${laneStr} / ${deathStr} / ${pitStr}${tradeStr}`,
    });
  }

  return evaluations;
}

/**
 * 自分の各デスについて、関与人数・直前HP%(鮮度付き)・帰還購入記録を決定的に解析する。
 */
export function analyzeDeathGroundings(params: {
  frames: any[];
  myParticipantId: number;
  participantIdToChampion: Map<number, string>;
  timelineItemEvents: TimelineItemEvent[];
  itemNames?: Map<number, string>;
}): DeathGroundingInfo[] {
  const { frames, myParticipantId, participantIdToChampion, timelineItemEvents, itemNames } = params;
  if (!Array.isArray(frames) || frames.length === 0) return [];

  // UNDOを考慮した有効な ITEM_PURCHASED を抽出
  const validPurchases: { timestamp: number; itemId: number; itemName: string }[] = [];
  for (const ev of timelineItemEvents || []) {
    if (ev.participantId !== myParticipantId) continue;
    if (ev.type === 'ITEM_PURCHASED' && typeof ev.itemId === 'number' && ev.itemId > 0) {
      validPurchases.push({
        timestamp: ev.timestamp,
        itemId: ev.itemId,
        itemName: resolveItemLabel(ev.itemId, itemNames),
      });
    } else if (ev.type === 'ITEM_UNDO' && typeof ev.beforeId === 'number' && ev.beforeId > 0) {
      for (let i = validPurchases.length - 1; i >= 0; i--) {
        if (validPurchases[i].itemId === ev.beforeId) {
          validPurchases.splice(i, 1);
          break;
        }
      }
    }
  }

  const results: DeathGroundingInfo[] = [];

  for (const frame of frames) {
    for (const ev of frame?.events || []) {
      if (ev.type !== 'CHAMPION_KILL' || ev.victimId !== myParticipantId) continue;

      const killerId: number = typeof ev.killerId === 'number' ? ev.killerId : 0;
      const killerChamp = killerId > 0 ? participantIdToChampion.get(killerId) || `Enemy#${killerId}` : 'タワー/ミニオン';
      const assistingIds: number[] = Array.isArray(ev.assistingParticipantIds) ? ev.assistingParticipantIds : [];
      const assistingChamps = assistingIds.map((id) => participantIdToChampion.get(id) || `Enemy#${id}`);
      const involvedEnemyCount = (killerId > 0 ? 1 : 0) + assistingIds.length;
      const isSoloKill = killerId > 0 && assistingIds.length === 0;

      const snap = findSnapshotFrameBefore(frames, ev.timestamp);
      const snapshotTs = snap?.timestamp ?? null;
      const snapshotMin = snap?.min ?? null;
      const hpFreshnessSec = snapshotTs !== null ? Math.max(0, Math.round((ev.timestamp - snapshotTs) / 1000)) : null;

      // デス直前90秒以内の帰還購入をタイムスタンプ近接（10秒以内）でまとめる
      const rawRecent = validPurchases.filter(
        (p) =>
          p.timestamp < ev.timestamp &&
          ev.timestamp - p.timestamp <= REVIEW_GROUNDING_THRESHOLDS.RECENT_RECALL_WINDOW_MS,
      );
      const recentPurchases: { timeLabel: string; secBefore: number; items: string[]; timestamp: number }[] = [];
      for (const p of rawRecent) {
        const last = recentPurchases[recentPurchases.length - 1];
        if (last && Math.abs(p.timestamp - last.timestamp) <= 10_000) {
          if (!last.items.includes(p.itemName)) last.items.push(p.itemName);
        } else {
          recentPurchases.push({
            timestamp: p.timestamp,
            timeLabel: fmtTime(p.timestamp),
            secBefore: Math.max(1, Math.round((ev.timestamp - p.timestamp) / 1000)),
            items: [p.itemName],
          });
        }
      }

      const recalledAfterSnapshot =
        snapshotTs !== null && rawRecent.some((p) => p.timestamp > snapshotTs && p.timestamp < ev.timestamp);

      let myHpPct: number | null = null;
      let hpStatus: DeathHpStatus = 'UNKNOWN_NO_DATA';

      if (recalledAfterSnapshot) {
        myHpPct = null;
        hpStatus = 'UNKNOWN_RECALLED';
      } else if (snap) {
        const stats = snap.frame?.participantFrames?.[String(myParticipantId)]?.championStats;
        const pct = calcHpPercent(stats?.health, stats?.healthMax);
        if (pct !== null) {
          myHpPct = pct;
          hpStatus = pct >= REVIEW_GROUNDING_THRESHOLDS.HIGH_HP_PCT ? 'HIGH' : 'LOW';
        }
      }

      const actorStr = isSoloKill
        ? `ソロキル(関与1人: ${killerChamp})`
        : `複数人関与(関与${involvedEnemyCount}人: ${[killerChamp, ...assistingChamps].join(' + ')})`;

      let hpStr = '直前HP: データなし';
      if (hpStatus === 'UNKNOWN_RECALLED') {
        const latestRec = recentPurchases[recentPurchases.length - 1];
        hpStr = `直前HP: 不明（${snapshotMin}:00スナップショット後の${latestRec?.timeLabel || ''}に帰還購入あり）`;
      } else if (myHpPct !== null) {
        hpStr = `直前HP: ${myHpPct}%（${hpFreshnessSec}秒前の${snapshotMin}:00スナップショット）`;
      }

      const purchaseStr =
        recentPurchases.length > 0
          ? ` / 帰還購入: ${recentPurchases.map((r) => `${r.timeLabel}(${r.items.join('・')})`).join(', ')}`
          : ' / 直前90秒以内の帰還購入なし';

      const timeLabel = fmtTime(ev.timestamp);
      results.push({
        timestamp: ev.timestamp,
        min: Math.floor(ev.timestamp / 60_000),
        sec: Math.floor((ev.timestamp % 60_000) / 1000),
        timeLabel,
        killerId,
        killerChamp,
        assistingChamps,
        involvedEnemyCount,
        isSoloKill,
        snapshotMin,
        hpFreshnessSec,
        myHpPct,
        hpStatus,
        recalledAfterSnapshot,
        recentPurchases: recentPurchases.map(({ timeLabel: tl, secBefore, items }) => ({
          timeLabel: tl,
          secBefore,
          items,
        })),
        summaryLine: `${timeLabel} ${actorStr} / ${hpStr}${purchaseStr}`,
      });
    }
  }

  return results;
}

/**
 * 150秒以内の短間隔デスをチェーン（組）にまとめ、深刻度を決定的に判定する共通関数。
 * 詳細スコア（tacticVerifier）・VODタブ（postgameJgMetrics）・AIレビュー（coachReviewGrounding）で共有する。
 */
export function evaluateConsecutiveDeathChains(params: {
  deaths: {
    timestamp: number;
    timeLabel?: string;
    isIsolated: boolean;
    hasTradeKill: boolean;
    hasObjectiveLossAfter90s: boolean;
  }[];
  windowMs?: number;
}): {
  chains: ConsecutiveDeathChain[];
  counts: { severe: number; moderate: number; reference: number; total: number };
  actionableCount: number;
} {
  const windowMs = params.windowMs ?? REVIEW_GROUNDING_THRESHOLDS.CONSECUTIVE_DEATH_WINDOW_MS;
  const sorted = [...params.deaths].sort((a, b) => a.timestamp - b.timestamp);
  const chains: ConsecutiveDeathChain[] = [];

  let currentGroup: typeof sorted = [];
  for (const d of sorted) {
    if (currentGroup.length === 0) {
      currentGroup.push(d);
    } else {
      const prev = currentGroup[currentGroup.length - 1];
      if (d.timestamp - prev.timestamp <= windowMs) {
        currentGroup.push(d);
      } else {
        if (currentGroup.length >= 2) {
          chains.push(buildChain(currentGroup));
        }
        currentGroup = [d];
      }
    }
  }
  if (currentGroup.length >= 2) {
    chains.push(buildChain(currentGroup));
  }

  const counts = {
    severe: chains.filter((c) => c.severity === 'severe').length,
    moderate: chains.filter((c) => c.severity === 'moderate').length,
    reference: chains.filter((c) => c.severity === 'reference').length,
    total: chains.length,
  };

  return {
    chains,
    counts,
    actionableCount: counts.severe + counts.moderate,
  };
}

function buildChain(
  group: {
    timestamp: number;
    timeLabel?: string;
    isIsolated: boolean;
    hasTradeKill: boolean;
    hasObjectiveLossAfter90s: boolean;
  }[],
): ConsecutiveDeathChain {
  const hasIsolatedOrNoTrade = group.some((d) => d.isIsolated || !d.hasTradeKill);
  const hasObjectiveLoss = group.some((d) => d.hasObjectiveLossAfter90s);

  let severity: ConsecutiveDeathSeverity = 'reference';
  if (hasIsolatedOrNoTrade && hasObjectiveLoss) {
    severity = 'severe';
  } else if (hasIsolatedOrNoTrade || hasObjectiveLoss) {
    severity = 'moderate';
  }

  const deaths = group.map((d) => ({
    timestamp: d.timestamp,
    timeLabel: d.timeLabel || fmtTime(d.timestamp),
  }));
  const firstTs = deaths[0].timestamp;
  const lastTs = deaths[deaths.length - 1].timestamp;
  const spanSec = Math.round((lastTs - firstTs) / 1000);
  const label = `${deaths.map((d) => d.timeLabel).join('→')}(${spanSec}秒)`;

  return {
    severity,
    deaths,
    label,
    hasIsolatedOrNoTrade,
    hasObjectiveLoss,
  };
}

/**
 * デスの質（孤立・連続デス・直後オブジェクト喪失・ソロキル・交戦圏内）を決定的に集計する。
 */
export function summarizeDeathQuality(params: {
  frames: any[];
  myParticipantId: number;
  myTeamId: number;
  deathGroundings: DeathGroundingInfo[];
  allyParticipantIds?: Set<number>;
}): DeathQualitySummary {
  const { frames, myParticipantId, myTeamId, deathGroundings, allyParticipantIds } = params;
  const totalDeaths = deathGroundings.length;
  if (totalDeaths === 0 || !Array.isArray(frames) || frames.length === 0) {
    return {
      totalDeaths: 0,
      isolatedDeaths: 0,
      isolatedDeathDetails: [],
      inFightDeaths: 0,
      consecutiveDeaths150s: 0,
      consecutiveDeathPairs: [],
      consecutiveDeathSeverityCounts: { severe: 0, moderate: 0, reference: 0, total: 0 },
      consecutiveDeathChains: [],
      objectiveLossesAfterDeath90s: 0,
      objectiveLossDetails: [],
      soloKillDeaths: 0,
      summaryLine: 'デスなし（孤立0回・連続デス0回・短間隔デス0組・直後オブジェクト喪失0件・ソロキル0回・交戦圏内0回）',
    };
  }

  // 全イベントを時系列で収集（デス位置、敵オブジェクト獲得・味方建造物破壊、味方キル）
  const myDeathPositions = new Map<number, MapPosition>();
  const enemyObjectiveEvents: { timestamp: number; label: string }[] = [];
  const allyKillTimestamps: number[] = [];

  for (const frame of frames) {
    for (const ev of frame?.events || []) {
      if (ev.type === 'CHAMPION_KILL') {
        if (ev.victimId === myParticipantId && ev.position) {
          myDeathPositions.set(ev.timestamp, ev.position);
        }
        if (allyParticipantIds && typeof ev.killerId === 'number' && allyParticipantIds.has(ev.killerId)) {
          allyKillTimestamps.push(ev.timestamp);
        }
      } else if (ev.type === 'ELITE_MONSTER_KILL') {
        const killerTeamId = Number(ev.killerTeamId);
        if (killerTeamId && killerTeamId !== myTeamId) {
          const mType = String(ev.monsterType || '');
          const label =
            mType === 'DRAGON' ? 'ドラゴン' :
            mType === 'BARON_NASHOR' ? 'バロン' :
            mType === 'RIFTHERALD' ? 'ヘラルド' :
            mType === 'HORDE' ? 'グラブ' : mType || 'エリートモンスター';
          enemyObjectiveEvents.push({ timestamp: ev.timestamp, label });
        }
      } else if (ev.type === 'BUILDING_KILL') {
        // BUILDING_KILL の teamId は破壊された建造物のチームID
        if (Number(ev.teamId) === myTeamId) {
          const bType = String(ev.buildingType || '');
          const label = bType === 'INHIBITOR_BUILDING' ? 'インヒビター' : 'タワー';
          enemyObjectiveEvents.push({ timestamp: ev.timestamp, label });
        }
      }
    }
  }

  let isolatedDeaths = 0;
  const isolatedDeathDetails: string[] = [];
  let inFightDeaths = 0;
  let objectiveLossesAfterDeath90s = 0;
  const objectiveLossDetails: string[] = [];
  const usedObjectiveIndices = new Set<number>();
  const soloKillDeaths = deathGroundings.filter((d) => d.isSoloKill).length;

  const sortedDeaths = [...deathGroundings].sort((a, b) => a.timestamp - b.timestamp);
  const chainInputs: {
    timestamp: number;
    timeLabel: string;
    isIsolated: boolean;
    hasTradeKill: boolean;
    hasObjectiveLossAfter90s: boolean;
  }[] = [];

  for (let i = 0; i < sortedDeaths.length; i++) {
    const d = sortedDeaths[i];

    // 1. デス直後90秒以内のオブジェクト喪失（同一オブジェクト喪失イベントが複数デスに重複紐づけされないよう管理）
    const lostObjs = enemyObjectiveEvents.filter(
      (o, idx) =>
        !usedObjectiveIndices.has(idx) &&
        o.timestamp > d.timestamp &&
        o.timestamp - d.timestamp <= REVIEW_GROUNDING_THRESHOLDS.DEATH_OBJECTIVE_LOSS_WINDOW_MS,
    );
    const hasObjectiveLossAfter90s = lostObjs.length > 0;
    if (hasObjectiveLossAfter90s) {
      enemyObjectiveEvents.forEach((o, idx) => {
        if (o.timestamp > d.timestamp && o.timestamp - d.timestamp <= REVIEW_GROUNDING_THRESHOLDS.DEATH_OBJECTIVE_LOSS_WINDOW_MS) {
          usedObjectiveIndices.add(idx);
        }
      });
      objectiveLossesAfterDeath90s += 1;
      const counts = new Map<string, number>();
      for (const o of lostObjs) {
        counts.set(o.label, (counts.get(o.label) || 0) + 1);
      }
      const desc = Array.from(counts.entries())
        .map(([k, v]) => (v > 1 ? `${k}${v}本` : k))
        .join('+');
      objectiveLossDetails.push(`${d.timeLabel}→${desc}`);
    }

    // 2. 孤立デス vs 交戦圏内デス（深層分析の fightPositionVerifier と同じくデス時刻に最も近い分のスナップショットで最寄り味方距離 >= 3000 を孤立判定）
    let isIsolated = false;
    const pos = myDeathPositions.get(d.timestamp);
    if (pos) {
      const iso = evaluateDeathIsolationFromFrame({
        frames,
        timestampMs: d.timestamp,
        deathPos: pos,
        myParticipantId,
        myTeamId,
      });
      isIsolated = iso.isIsolated;
      if (iso.isIsolated) {
        isolatedDeaths++;
        const distLabel = iso.nearestAllyDistance != null ? `最寄り味方${iso.nearestAllyDistance}` : '最寄り味方不明';
        isolatedDeathDetails.push(`${d.timeLabel}(${distLabel})`);
      } else {
        inFightDeaths++;
      }
    }

    // 3. 交換有無（前後15秒以内の味方キル）
    const hasTradeKill = allyKillTimestamps.some((kt) => Math.abs(kt - d.timestamp) <= 15_000);

    chainInputs.push({
      timestamp: d.timestamp,
      timeLabel: d.timeLabel,
      isIsolated,
      hasTradeKill,
      hasObjectiveLossAfter90s,
    });
  }

  const { chains, counts: severityCounts, actionableCount } = evaluateConsecutiveDeathChains({
    deaths: chainInputs,
  });
  const consecutiveDeaths150s = actionableCount;
  const consecutiveDeathPairs = chains
    .filter((c) => c.severity !== 'reference')
    .map((c) => c.label);
  const referencePairs = chains
    .filter((c) => c.severity === 'reference')
    .map((c) => c.label);

  const parts = [
    `総デス${totalDeaths}回`,
    `孤立デス${isolatedDeaths}回${isolatedDeathDetails.length > 0 ? `(${isolatedDeathDetails.join(', ')})` : ''}`,
    `交戦圏内デス${inFightDeaths}回`,
    `150秒以内連続デス${consecutiveDeaths150s}回(深刻${severityCounts.severe}組・中${severityCounts.moderate}組)${consecutiveDeathPairs.length > 0 ? `(${consecutiveDeathPairs.join(', ')})` : ''}`,
    `短間隔デス${severityCounts.reference}組(参考)${referencePairs.length > 0 ? `(${referencePairs.join(', ')})` : ''}`,
    `デス直後90秒以内オブジェクト喪失${objectiveLossesAfterDeath90s}件${objectiveLossDetails.length > 0 ? `(${objectiveLossDetails.join(', ')})` : ''}`,
    `ソロキル${soloKillDeaths}回`,
  ];

  return {
    totalDeaths,
    isolatedDeaths,
    isolatedDeathDetails,
    inFightDeaths,
    consecutiveDeaths150s,
    consecutiveDeathPairs,
    consecutiveDeathSeverityCounts: severityCounts,
    consecutiveDeathChains: chains,
    objectiveLossesAfterDeath90s,
    objectiveLossDetails,
    soloKillDeaths,
    summaryLine: parts.join(' / '),
  };
}

/**
 * プロンプトに埋め込む決定的な根拠ブロックを生成する。
 */
export function buildGroundingPromptSection(params: {
  earlyLaneDeaths15m: EarlyLaneDeaths15m;
  objectiveContests: ObjectiveContestEvaluation[];
  deathGroundings: DeathGroundingInfo[];
  deathQualitySummary?: DeathQualitySummary;
}): string {
  const { earlyLaneDeaths15m, objectiveContests, deathGroundings, deathQualitySummary } = params;

  const objLines =
    objectiveContests.length > 0
      ? objectiveContests.map(
          (o) =>
            `・${o.timeLabel} ${o.objectiveName}(${o.killerTeam}獲得) → 判定:【${o.verdict}】| 根拠: ${o.reasonWithNumbers}`,
        )
      : ['・エリートモンスター記録なし（データなし）'];

  const uncontestableObjs = objectiveContests.filter((o) => o.verdict === '争えなかった');
  const deathLines =
    deathGroundings.length > 0
      ? deathGroundings.map((d) => `・${d.summaryLine}`)
      : ['・デスなし'];

  const noLowHpDeaths =
    deathGroundings.length > 0 && deathGroundings.every((d) => d.hpStatus !== 'LOW');
  const soloKillDeaths = deathGroundings.filter((d) => d.isSoloKill);

  const prohibitionLines: string[] = [];
  if (uncontestableObjs.length > 0) {
    prohibitionLines.push(
      `・【争えなかったオブジェクトの免責（厳守）】${uncontestableObjs.map((o) => `${o.timeLabel}の${o.objectiveName}`).join('・')}は数値上「争えなかった」と確定しているため、本人の視界不足・位置取り・セットアップ不足の責任として絶対に書かないこと。`,
    );
  }
  if (noLowHpDeaths) {
    prohibitionLines.push(
      `・【HP管理助言の禁止（厳守）】低HP(<${REVIEW_GROUNDING_THRESHOLDS.HIGH_HP_PCT}%)が確認されたデスが0件（全て高HPまたは帰還後のためHP不明）のため、「HPを最大維持」「体力を保って」「低HPで戦った」等のHP管理助言を書かないこと。`,
    );
  } else {
    const highOrUnknown = deathGroundings.filter((d) => d.hpStatus !== 'LOW');
    if (highOrUnknown.length > 0) {
      prohibitionLines.push(
        `・【個別デスHP制約】${highOrUnknown.map((d) => d.timeLabel).join('・')}のデスは低HP根拠がない（高HPまたは帰還後HP不明）ため、HP管理不足を原因にしないこと。`,
      );
    }
  }
  if (soloKillDeaths.length > 0) {
    prohibitionLines.push(
      `・【ソロキル表現の厳守】${soloKillDeaths.map((d) => `${d.timeLabel}(vs ${d.killerChamp})`).join('・')}は関与1人のソロキルのため、「複数人に囲まれた」「人数不利」「ガンクを受けた」等の複数人表現を絶対に使わないこと。`,
    );
  }
  if (deathQualitySummary) {
    prohibitionLines.push(
      `・【デス総数だけの弱点断定禁止（厳守）】「デス数${deathQualitySummary.totalDeaths}（要改善）」「弱点はデス数${deathQualitySummary.totalDeaths}」のようにデス総数だけを根拠に弱点と断定しないこと。必ず上記のデスの質（孤立デス${deathQualitySummary.isolatedDeaths}回・150秒以内連続デス${deathQualitySummary.consecutiveDeaths150s}回・直後90秒以内オブジェクト喪失${deathQualitySummary.objectiveLossesAfterDeath90s}件・ソロキル${deathQualitySummary.soloKillDeaths}回・交戦圏内デス${deathQualitySummary.inFightDeaths}回）の数値と該当場面を根拠に述べること。`,
    );
  }

  return [
    `【序盤15分までの味方デス集計（実測）】`,
    `・${earlyLaneDeaths15m.summaryLine}`,
    ...(deathQualitySummary ? ['', `【デスの質サマリー（決定的判定）】`, `・${deathQualitySummary.summaryLine}`] : []),
    ``,
    `【オブジェクト争奪可否の決定的判定（数値根拠付き）】`,
    ...objLines,
    ``,
    `【デス詳細ファクト（関与人数・直前HP鮮度・帰還購入記録）】`,
    ...deathLines,
    ...(prohibitionLines.length > 0 ? ['', `【矛盾表現の禁止制約（違反時は自動除去対象。この見出しや【】タグ名自体は本文に転記しないこと）】`, ...prohibitionLines] : []),
  ].join('\n');
}

const BLAME_PATTERNS = [
  /視界(不足|確保|が足り|を取れ|を広げ|セットアップ|管理)/,
  /ディープワード/,
  /ワード(が少な|不足|を置)/,
  /位置取り(が悪|のミス|を誤|の問題)/,
  /寄り(が遅|ができ|不足)/,
  /セットアップ(不足|ができ|を怠)/,
];

const HP_ADVICE_PATTERNS = [
  /HPを最大(限)?(に)?維持/,
  /HP(が|の)低い/,
  /低HP/,
  /体力(が|の)低い/,
  /体力(を)?維持/,
  /HP管理/,
  /体力管理/,
  /削られた(状態|まま)/,
];

const MULTI_ENEMY_PATTERNS = [
  /複数人/,
  /囲まれ/,
  /人数不利/,
  /挟まれ/,
  /[2-5]対1/,
  /[2-5]v1/i,
  /集団で/,
  /ガンク(を|に|で)(受|食|倒)/,
];

const DEATH_COUNT_ONLY_PATTERNS = [
  /デス数\s*\d+\s*[（(]要改善[）)]/,
  /弱点はデス数\s*\d+/,
  /デス(?:が|数)?\s*\d+\s*(?:回|デス)?\s*(?:と|で)?\s*(?:多く|多い|要改善|課題|問題)/,
];

const DEATH_QUALITY_EVIDENCE_PATTERNS = [
  /孤立/,
  /連続デス/,
  /オブジェクト喪失/,
  /ソロキル/,
  /交戦圏内/,
  /タワー|インヒビター|バロン|ドラゴン|ヘラルド|グラブ/,
];

/**
 * SPEC 57: 数値根拠が必須の評価語（感想ベースの抽象評価を防ぐ）
 * - STRICT_QUANTIFIED_EVALUATION_PATTERNS: 時刻1つだけではなく定量・比較数値（G, %, /min, 差, 平均, 個数等）の併記が必須
 * - GENERAL_EVALUATION_PATTERNS: 定量数値または時刻等の実測数値の併記が必須
 */
const STRICT_QUANTIFIED_EVALUATION_PATTERNS = [
  /テンポ/,
  /最適(性|解|だっ|でし|と|な|に|化)?/,
];

const GENERAL_EVALUATION_PATTERNS = [
  /(経済|ファーム)?(効率|非効率)/,
  /(有効|効果的|重要|不可欠|必須)(だっ|でし|です|と|な)/,
  /(優れて|優秀|理想的|完璧|十分|不十分|適切|不適切|頑健)/,
  /(安定(して|的)|堅実|慎重)(に|な|で)/,
];

const QUANTIFIED_EVIDENCE_PATTERNS = [
  /[+-]?\d[\d,]*\s*G\b/,
  /\d+(?:\.\d+)?\s*%/,
  /\d+(?:\.\d+)?\s*(?:\/分|\/min)/i,
  /(?:CS\/min|Vision\/min|KDA|比率|スコア)\s*[:：]?\s*\d+(?:\.\d+)?/i,
  /\d+\s*\/\s*\d+\s*\/\s*\d+/,
  /\d+(?:\.\d+)?\s*(?:本|体|個|回|デス|キル|アシスト|人|秒)/,
  /\d+\s*-\s*\d+/,
  /\d+(?:\.\d+)?\s*vs\s*\d+(?:\.\d+)?/i,
  /(?:平均|基準|差)\s*[+-]?\d+(?:\.\d+)?/,
];

const TIME_EVIDENCE_PATTERNS = [
  /\d{1,2}:\d{2}/,
  /\d+分(?:\d+秒)?/,
];

function stripNonEvidenceNumbers(text: string): string {
  return text
    .replace(/^\s*\d+\.\s*/g, '')
    .replace(/\b[1-5](?:st|nd|rd|th)\b/gi, '')
    .replace(/\bLv\.?\s*\d+\b/gi, '')
    .replace(/レベル\s*\d+/g, '');
}

export function hasNumericEvidence(text: string, strictQuantified = false): boolean {
  const cleaned = stripNonEvidenceNumbers(text);
  const forQuantified = cleaned.replace(/\d+分\d+秒/g, '');
  if (QUANTIFIED_EVIDENCE_PATTERNS.some((re) => re.test(forQuantified))) {
    return true;
  }
  if (!strictQuantified && TIME_EVIDENCE_PATTERNS.some((re) => re.test(cleaned))) {
    return true;
  }
  return false;
}

function isHeadingOnlyLine(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/^【[^】]+】$/.test(t)) return true;
  if (/^\*\*[^*]+\*\*$/.test(t)) return true;
  if (/^#{1,4}\s+/.test(t) && !t.includes('。')) return true;
  return false;
}

function containsAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

function getObjectKeywords(monsterType: string): string[] {
  switch (monsterType) {
    case 'DRAGON':
      return ['ドラゴン'];
    case 'HORDE':
      return ['グラブ', 'ヴォイドグラブ'];
    case 'RIFTHERALD':
      return ['ヘラルド', 'リフトヘラルド'];
    case 'BARON_NASHOR':
      return ['バロン'];
    default:
      return [];
  }
}

/**
 * 生成後のレビュー文・rootCauses・actionItems から、決定的ファクトと矛盾する定型表現を検出し除去する純関数。
 */
export function validateAndCleanPostGameReview(params: {
  advice: string;
  rootCauses: string[];
  actionItems: { action: string; why: string }[];
  weaknesses?: string[];
  objectiveContests: ObjectiveContestEvaluation[];
  deathGroundings: DeathGroundingInfo[];
}): ReviewValidationResult {
  const { advice, rootCauses, actionItems, weaknesses = [], objectiveContests, deathGroundings } = params;
  const violations: ReviewViolation[] = [];

  const uncontestableObjs = objectiveContests.filter((o) => o.verdict === '争えなかった');
  const uncontestableKeywords = Array.from(
    new Set(uncontestableObjs.flatMap((o) => getObjectKeywords(o.monsterType))),
  );
  // 同じ種類のオブジェクトで「争えた」ものが1つも無い場合、そのオブジェクト名全般への責任転嫁を禁止
  const strictlyUncontestableKeywords = uncontestableKeywords.filter((kw) => {
    const sameTypeObjs = objectiveContests.filter((o) => getObjectKeywords(o.monsterType).includes(kw));
    return sameTypeObjs.length > 0 && sameTypeObjs.every((o) => o.verdict === '争えなかった');
  });

  const allDeathsNoLowHp = deathGroundings.length > 0 && deathGroundings.every((d) => d.hpStatus !== 'LOW');
  const highOrUnknownDeaths = deathGroundings.filter((d) => d.hpStatus !== 'LOW');
  const allDeathsSolo = deathGroundings.length > 0 && deathGroundings.every((d) => d.isSoloKill);
  const soloDeaths = deathGroundings.filter((d) => d.isSoloKill);

  const checkSentenceViolation = (sentence: string): ReviewViolation | null => {
    const s = sentence.trim();
    if (!s) return null;

    // 1. 争えなかったオブジェクトへの責任転嫁
    if (containsAny(s, BLAME_PATTERNS)) {
      const hitKw = strictlyUncontestableKeywords.find((kw) => s.includes(kw));
      const hitTimeObj = uncontestableObjs.find(
        (o) => s.includes(o.timeLabel) || s.includes(`${o.min}分`),
      );
      if (hitKw || hitTimeObj) {
        return {
          code: 'UNCONTESTABLE_BLAME',
          message: `「争えなかった」判定のオブジェクト（${hitKw || hitTimeObj?.objectiveName}）に対して視界・位置取り等の責任表現が含まれています`,
          snippet: s,
        };
      }
    }

    // 2. HP高/不明デスへのHP管理助言
    if (containsAny(s, HP_ADVICE_PATTERNS)) {
      const mentionsHighOrUnknownTime = highOrUnknownDeaths.some(
        (d) => s.includes(d.timeLabel) || s.includes(`${d.min}分`),
      );
      if (allDeathsNoLowHp || mentionsHighOrUnknownTime) {
        return {
          code: 'UNGROUNDED_HP_ADVICE',
          message: 'HP高(70%以上)または帰還後HP不明のデスに対してHP管理助言が含まれています',
          snippet: s,
        };
      }
    }

    // 3. ソロキルの複数人表現
    if (containsAny(s, MULTI_ENEMY_PATTERNS)) {
      const mentionsSoloTime = soloDeaths.some(
        (d) => s.includes(d.timeLabel) || s.includes(`${d.min}分`),
      );
      if (allDeathsSolo || mentionsSoloTime) {
        return {
          code: 'SOLO_AS_MULTI',
          message: '関与1人のソロキルに対して複数人関与の表現が含まれています',
          snippet: s,
        };
      }
    }

    // 4. デス総数だけの断定表現（「デス数10（要改善）」等、デスの質の根拠なし）
    if (containsAny(s, DEATH_COUNT_ONLY_PATTERNS) && !containsAny(s, DEATH_QUALITY_EVIDENCE_PATTERNS)) {
      return {
        code: 'DEATH_COUNT_ONLY_BLAME',
        message: 'デス総数だけを根拠に「デス数○（要改善）」等と断定しています。孤立デス・連続デス・直後オブジェクト喪失等のデスの質を根拠にしてください',
        snippet: s,
      };
    }

    // 5. 数値根拠のない評価語（見出し行のみは除外）
    if (!isHeadingOnlyLine(s)) {
      if (containsAny(s, STRICT_QUANTIFIED_EVALUATION_PATTERNS) && !hasNumericEvidence(s, true)) {
        return {
          code: 'UNGROUNDED_EVALUATION',
          message: '「テンポ」「最適」等の評価語に対して定量・比較数値の根拠（G・%・/min・個数・平均差等）が併記されていません',
          snippet: s,
        };
      }
      if (containsAny(s, GENERAL_EVALUATION_PATTERNS) && !hasNumericEvidence(s, false)) {
        return {
          code: 'UNGROUNDED_EVALUATION',
          message: '評価語（重要・効率・優れて・慎重等）に対して根拠数値が併記されていません',
          snippet: s,
        };
      }
    }

    return null;
  };

  // advice を行ごと・文ごとに分割してチェック
  const lines = advice.split('\n');
  const cleanedLines: string[] = [];

  for (const line of lines) {
    // 「。」で区切られた文単位で検査（末尾の改行構造は保持）
    const parts = line.split(/(?<=。)/);
    const keptParts: string[] = [];
    for (const part of parts) {
      const v = checkSentenceViolation(part);
      if (v) {
        violations.push(v);
      } else {
        keptParts.push(part);
      }
    }
    const joined = keptParts.join('').trim();
    if (joined || line.trim() === '') {
      cleanedLines.push(joined);
    }
  }

  const cleanedAdvice = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  const cleanedRootCauses = (rootCauses || []).filter((rc) => {
    const v = checkSentenceViolation(rc);
    if (v) {
      violations.push(v);
      return false;
    }
    return true;
  });

  const cleanedActionItems = (actionItems || []).filter((item) => {
    const combined = `${item.action} ${item.why}`;
    const v = checkSentenceViolation(combined);
    if (v) {
      violations.push(v);
      return false;
    }
    return true;
  });

  const cleanedWeaknesses = (weaknesses || []).filter((w) => {
    const v = checkSentenceViolation(w);
    if (v) {
      violations.push(v);
      return false;
    }
    return true;
  });

  return {
    isValid: violations.length === 0,
    violations,
    cleanedAdvice,
    cleanedRootCauses,
    cleanedActionItems,
    cleanedWeaknesses,
  };
}

export interface DeathQualityMatchRecord {
  matchId: string;
  playedAt?: string;
  champion?: string;
  summary: DeathQualitySummary;
}

export interface DeathQualityTrendEntry {
  matchId: string;
  playedAt?: string;
  champion?: string;
  totalDeaths: number;
  isolatedDeaths: number;
  consecutiveDeaths150s: number;
  objectiveLossesAfterDeath90s: number;
  line: string;
}

export interface DeathQualityTrendResult {
  hasData: boolean;
  sampleMatches: number;
  totalDeaths: number;
  totalIsolatedDeaths: number;
  totalConsecutiveDeaths150s: number;
  totalObjectiveLossesAfterDeath90s: number;
  isolatedRatePct: number | null;
  entries: DeathQualityTrendEntry[];
  summaryLine: string;
}

/**
 * 2. デスの質の推移: 孤立・連続・直後喪失を試合ごとに記録し、直近10試合の推移を算出する
 */
export function buildDeathQualityTrend(
  records: DeathQualityMatchRecord[],
  limit = 10,
): DeathQualityTrendResult {
  const sliced = records.slice(0, Math.max(1, limit));
  if (sliced.length === 0) {
    return {
      hasData: false,
      sampleMatches: 0,
      totalDeaths: 0,
      totalIsolatedDeaths: 0,
      totalConsecutiveDeaths150s: 0,
      totalObjectiveLossesAfterDeath90s: 0,
      isolatedRatePct: null,
      entries: [],
      summaryLine: 'デスの質推移: データなし',
    };
  }

  const entries: DeathQualityTrendEntry[] = sliced.map((r) => {
    const s = r.summary;
    const champ = r.champion ? `${r.champion} ` : '';
    const date = r.playedAt ? `[${r.playedAt}] ` : '';
    return {
      matchId: r.matchId,
      playedAt: r.playedAt,
      champion: r.champion,
      totalDeaths: s.totalDeaths,
      isolatedDeaths: s.isolatedDeaths,
      consecutiveDeaths150s: s.consecutiveDeaths150s,
      objectiveLossesAfterDeath90s: s.objectiveLossesAfterDeath90s,
      line: `${date}${champ}(${r.matchId}): 計${s.totalDeaths}デス / 孤立${s.isolatedDeaths} / 連続${s.consecutiveDeaths150s} / 直後喪失${s.objectiveLossesAfterDeath90s}`,
    };
  });

  const totalDeaths = entries.reduce((a, e) => a + e.totalDeaths, 0);
  const totalIsolatedDeaths = entries.reduce((a, e) => a + e.isolatedDeaths, 0);
  const totalConsecutiveDeaths150s = entries.reduce((a, e) => a + e.consecutiveDeaths150s, 0);
  const totalObjectiveLossesAfterDeath90s = entries.reduce((a, e) => a + e.objectiveLossesAfterDeath90s, 0);
  const isolatedRatePct = totalDeaths > 0 ? Math.round((totalIsolatedDeaths / totalDeaths) * 100) : null;

  return {
    hasData: true,
    sampleMatches: entries.length,
    totalDeaths,
    totalIsolatedDeaths,
    totalConsecutiveDeaths150s,
    totalObjectiveLossesAfterDeath90s,
    isolatedRatePct,
    entries,
    summaryLine: `デスの質推移(直近${entries.length}戦): 計${totalDeaths}デス / 孤立${totalIsolatedDeaths}回(${isolatedRatePct ?? 0}%) / 連続${totalConsecutiveDeaths150s}回 / 直後喪失${totalObjectiveLossesAfterDeath90s}回`,
  };
}
