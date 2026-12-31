/**
 * Sovereign HUD v3.5 行動トリガー判定エンジン（純粋関数・LLM不要）
 *
 * 1. リコールタイミング通知（オブジェクト60〜75秒前 ＋ 通常時1,200G+）
 * 2. オブジェクト「ギブ推奨」ブレーキ（出現60秒前〜湧き中・確定4条件のみ）
 *
 * すべての閾値は seasonConstants.ts の単一正本を参照する。
 */

import type { MacroPriorityReport } from './lanePriorityCalculator';
import type { LiveEventLike } from './hudOverlayMetrics';
import {
  CONTROL_WARD_ITEM_ID,
  HUD_ACTION_THRESHOLDS,
} from './seasonConstants';

export type HudActionTone = 'cyan' | 'amber' | 'rose';

export interface HudRecallAlert {
  kind: 'objective_prep' | 'normal_gold';
  targetObjective: 'dragon' | 'baron' | null;
  eventKey: string;
  label: string;
  voiceText: string | null;
  tone: HudActionTone;
}

export type GiveReasonCode =
  | 'early_dragon_gold_deficit'
  | 'unspent_gold'
  | 'enemy_jg_level_gap'
  | 'side_lane_behind';

export interface HudObjectiveGiveAlert {
  severity: 'give' | 'caution' | 'high_stakes_warn';
  targetObjective: 'dragon' | 'baron';
  isHighStakes: boolean;
  eventKey: string;
  headline: string;
  reasons: Array<{ code: GiveReasonCode; label: string }>;
  oneLineText: string;
  voiceText: string | null;
  tone: HudActionTone;
}

export interface HudActionAdviceResult {
  recallAlert: HudRecallAlert | null;
  objectiveGiveAlert: HudObjectiveGiveAlert | null;
  /** HUDの1行バーで最優先表示するアクション（ギブ推奨 > オブジェクト前リコール > 警告 > 通常買い物） */
  primaryBanner: {
    id: string;
    eventKey: string;
    text: string;
    voiceText: string | null;
    tone: HudActionTone;
    priority: number;
  } | null;
}

export interface DragonCountSummary {
  allyDragons: number;
  enemyDragons: number;
}

/**
 * Live Client Data のイベント配列とプレイヤー一覧から、味方・敵のドラゴン獲得数を算出する。
 */
export function countDragonsByTeam(params: {
  events: LiveEventLike[] | null | undefined;
  allPlayers: Array<{ summonerName?: string; riotIdGameName?: string; team?: string }> | null | undefined;
  myTeam: string | null | undefined;
}): DragonCountSummary {
  const { events, allPlayers, myTeam } = params;
  if (!Array.isArray(events) || !Array.isArray(allPlayers) || !myTeam) {
    return { allyDragons: 0, enemyDragons: 0 };
  }

  const teamByName = new Map<string, string>();
  for (const p of allPlayers) {
    if (!p.team) continue;
    if (p.summonerName) {
      const full = p.summonerName.trim().toLowerCase();
      teamByName.set(full, p.team);
      const base = full.split('#')[0];
      if (base) teamByName.set(base, p.team);
    }
    if (p.riotIdGameName) {
      teamByName.set(p.riotIdGameName.trim().toLowerCase(), p.team);
    }
  }

  let allyDragons = 0;
  let enemyDragons = 0;
  for (const ev of events) {
    if (ev?.EventName !== 'DragonKill') continue;
    if (ev.DragonType === 'Elder') continue;
    const killer = String(ev.KillerName || '').trim().toLowerCase();
    const killerTeam = teamByName.get(killer) ?? teamByName.get(killer.split('#')[0]);
    if (!killerTeam) continue;
    if (killerTeam === myTeam) allyDragons += 1;
    else enemyDragons += 1;
  }

  return { allyDragons, enemyDragons };
}

function formatGoldComma(g: number): string {
  return `${Math.round(g).toLocaleString('en-US')}G`;
}

/**
 * 試合中HUDの行動トリガー（リコール通知 ＆ オブジェクトギブ推奨ブレーキ）を判定する。
 */
export function evaluateHudActionAdvice(params: {
  gameTimeSec: number;
  isDead: boolean;
  currentGold: number;
  myLevel: number;
  enemyJgLevel: number | null;
  items: number[];
  dragonRemainingSec: number | null;
  dragonIsElder?: boolean;
  baronRemainingSec: number | null;
  allyDragonCount: number;
  enemyDragonCount: number;
  teamGoldDiff: number | null;
  prioReport: MacroPriorityReport | null;
}): HudActionAdviceResult {
  const {
    gameTimeSec,
    isDead,
    currentGold,
    myLevel,
    enemyJgLevel,
    items,
    dragonRemainingSec,
    dragonIsElder,
    baronRemainingSec,
    allyDragonCount,
    enemyDragonCount,
    teamGoldDiff,
    prioReport,
  } = params;

  const hasControlWard = Array.isArray(items) && items.includes(CONTROL_WARD_ITEM_ID);
  const T = HUD_ACTION_THRESHOLDS;

  // ----------------------------------------
  // 1. リコールタイミング通知
  // ----------------------------------------
  let recallAlert: HudRecallAlert | null = null;
  if (!isDead && gameTimeSec >= 120) {
    const inDragonRecallWindow =
      typeof dragonRemainingSec === 'number' &&
      dragonRemainingSec >= T.OBJ_RECALL_WINDOW_MIN_SEC &&
      dragonRemainingSec <= T.OBJ_RECALL_WINDOW_MAX_SEC;
    const inBaronRecallWindow =
      typeof baronRemainingSec === 'number' &&
      baronRemainingSec >= T.OBJ_RECALL_WINDOW_MIN_SEC &&
      baronRemainingSec <= T.OBJ_RECALL_WINDOW_MAX_SEC;

    if ((inBaronRecallWindow || inDragonRecallWindow) && (currentGold >= T.OBJ_RECALL_MIN_GOLD || !hasControlWard)) {
      const target: 'baron' | 'dragon' = inBaronRecallWindow ? 'baron' : 'dragon';
      const remSec = Math.round(target === 'baron' ? baronRemainingSec! : dragonRemainingSec!);
      const targetJa = target === 'baron' ? 'バロン' : dragonIsElder ? 'エルダー' : 'ドラ';
      const reasonStr =
        currentGold >= T.OBJ_RECALL_MIN_GOLD
          ? formatGoldComma(currentGold)
          : 'ピンク未所持';
      const cycleId = Math.floor((gameTimeSec + remSec) / 180);

      recallAlert = {
        kind: 'objective_prep',
        targetObjective: target,
        eventKey: `recall_obj_${target}_${cycleId}`,
        label: `🔄 ${targetJa}前リコール（残${remSec}s / ${reasonStr}）`,
        voiceText: `${targetJa}前、リコール準備`,
        tone: 'cyan',
      };
    } else if (currentGold >= T.NORMAL_RECALL_MIN_GOLD) {
      const bucket = Math.floor(gameTimeSec / 90);
      recallAlert = {
        kind: 'normal_gold',
        targetObjective: null,
        eventKey: `recall_gold_${bucket}`,
        label: `💰 買い物ライン（${formatGoldComma(currentGold)}）`,
        voiceText: null,
        tone: 'amber',
      };
    }
  }

  // ----------------------------------------
  // 2. オブジェクト「ギブ推奨」ブレーキ（出現60秒前〜湧き中）
  // ----------------------------------------
  let objectiveGiveAlert: HudObjectiveGiveAlert | null = null;
  const dragonActive =
    typeof dragonRemainingSec === 'number' &&
    dragonRemainingSec >= 0 &&
    dragonRemainingSec <= T.OBJ_ADVISOR_ACTIVE_WINDOW_SEC;
  const baronActive =
    typeof baronRemainingSec === 'number' &&
    baronRemainingSec >= 0 &&
    baronRemainingSec <= T.OBJ_ADVISOR_ACTIVE_WINDOW_SEC;

  if (dragonActive || baronActive) {
    // 両方60秒以内ならより残り時間が短い方（同値ならバロン優先）
    const target: 'baron' | 'dragon' =
      baronActive && (!dragonActive || baronRemainingSec! <= dragonRemainingSec!)
        ? 'baron'
        : 'dragon';

    const isHighStakes =
      target === 'baron' ||
      Boolean(dragonIsElder) ||
      enemyDragonCount >= 3 ||
      allyDragonCount >= 3;

    const reasons: Array<{ code: GiveReasonCode; label: string }> = [];

    // 条件①：ドラ1〜2本目 かつ チーム総アイテムGが大幅不利（-2,000G以下）
    if (
      target === 'dragon' &&
      !isHighStakes &&
      enemyDragonCount <= T.GIVE_EARLY_DRAGON_MAX_COUNT &&
      typeof teamGoldDiff === 'number' &&
      teamGoldDiff <= T.GIVE_TEAM_GOLD_DEFICIT
    ) {
      reasons.push({
        code: 'early_dragon_gold_deficit',
        label: `ドラ${enemyDragonCount + 1}本目・総G${teamGoldDiff.toLocaleString('en-US')}`,
      });
    }

    // 条件②：自分が1,000G以上未消費のまま
    if (!isDead && currentGold >= T.GIVE_UNSPENT_GOLD) {
      reasons.push({
        code: 'unspent_gold',
        label: `未消費${formatGoldComma(currentGold)}`,
      });
    }

    // 条件③：敵JGとのレベル差あり（Lv6先行またはLv+1以上）
    if (
      typeof enemyJgLevel === 'number' &&
      Number.isFinite(enemyJgLevel) &&
      enemyJgLevel > 0
    ) {
      const lv6Advantage =
        enemyJgLevel >= T.ULT_UNLOCK_LEVEL && myLevel < T.ULT_UNLOCK_LEVEL;
      const levelBehind = enemyJgLevel - myLevel >= T.GIVE_ENEMY_JG_LEVEL_GAP;
      if (lv6Advantage) {
        reasons.push({
          code: 'enemy_jg_level_gap',
          label: `敵JG Lv6先行`,
        });
      } else if (levelBehind) {
        reasons.push({
          code: 'enemy_jg_level_gap',
          label: `敵JG Lv+${enemyJgLevel - myLevel}`,
        });
      }
    }

    // 条件④：対象サイドのレーナーが明確に不利
    if (prioReport && Array.isArray(prioReport.lanes)) {
      const targetLanes = target === 'baron' ? ['TOP', 'MID'] : ['MID', 'BOT'];
      const behindLanes = prioReport.lanes
        .filter((l) => targetLanes.includes(l.lane) && l.prio === 'enemy_prio')
        .map((l) => l.lane);
      if (behindLanes.length > 0) {
        reasons.push({
          code: 'side_lane_behind',
          label: `${behindLanes.join('/')}不利`,
        });
      }
    }

    if (reasons.length > 0) {
      const reasonSummary = reasons.map((r) => r.label).join('・');
      const targetJa = target === 'baron' ? 'バロン' : dragonIsElder ? 'エルダー' : 'ドラ';
      const hasEarlyGoldDeficit = reasons.some((r) => r.code === 'early_dragon_gold_deficit');
      const remSec = target === 'baron' ? baronRemainingSec! : dragonRemainingSec!;
      const cycleId = Math.floor((gameTimeSec + remSec) / 180);

      if (isHighStakes) {
        const headline = `⚠️ ${targetJa}劣勢警告（正面衝突NG・キャッチ/スティール意識）`;
        objectiveGiveAlert = {
          severity: 'high_stakes_warn',
          targetObjective: target,
          isHighStakes: true,
          eventKey: `give_high_${target}_${cycleId}`,
          headline,
          reasons,
          oneLineText: `${headline}｜${reasonSummary}`,
          voiceText: reasons.length >= 2 ? `${targetJa}劣勢、正面衝突に注意` : null,
          tone: 'amber',
        };
      } else if (reasons.length >= 2 || hasEarlyGoldDeficit) {
        const headline = `🛑 ${targetJa}ギブ推奨 → 逆サイド交換`;
        objectiveGiveAlert = {
          severity: 'give',
          targetObjective: target,
          isHighStakes: false,
          eventKey: `give_rec_${target}_${cycleId}`,
          headline,
          reasons,
          oneLineText: `${headline}（${reasonSummary}）`,
          voiceText: `${targetJa}不利、ギブして逆サイド交換`,
          tone: 'rose',
        };
      } else {
        const headline = `⚠️ ${targetJa}不利要素あり（無理ファイト注意）`;
        objectiveGiveAlert = {
          severity: 'caution',
          targetObjective: target,
          isHighStakes: false,
          eventKey: `give_caution_${target}_${cycleId}`,
          headline,
          reasons,
          oneLineText: `${headline}（${reasonSummary}）`,
          voiceText: null,
          tone: 'amber',
        };
      }
    }
  }

  // ----------------------------------------
  // 3. 最優先1行バナー選定
  // ----------------------------------------
  let primaryBanner: HudActionAdviceResult['primaryBanner'] = null;
  if (objectiveGiveAlert?.severity === 'give') {
    primaryBanner = {
      id: 'obj_give',
      eventKey: objectiveGiveAlert.eventKey,
      text: objectiveGiveAlert.oneLineText,
      voiceText: objectiveGiveAlert.voiceText,
      tone: objectiveGiveAlert.tone,
      priority: 100,
    };
  } else if (recallAlert?.kind === 'objective_prep') {
    primaryBanner = {
      id: 'obj_recall',
      eventKey: recallAlert.eventKey,
      text: recallAlert.label,
      voiceText: recallAlert.voiceText,
      tone: recallAlert.tone,
      priority: 90,
    };
  } else if (objectiveGiveAlert) {
    primaryBanner = {
      id: 'obj_warn',
      eventKey: objectiveGiveAlert.eventKey,
      text: objectiveGiveAlert.oneLineText,
      voiceText: objectiveGiveAlert.voiceText,
      tone: objectiveGiveAlert.tone,
      priority: 80,
    };
  } else if (recallAlert?.kind === 'normal_gold') {
    primaryBanner = {
      id: 'normal_recall',
      eventKey: recallAlert.eventKey,
      text: recallAlert.label,
      voiceText: null,
      tone: recallAlert.tone,
      priority: 40,
    };
  }

  return {
    recallAlert,
    objectiveGiveAlert,
    primaryBanner,
  };
}
