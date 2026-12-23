/**
 * 知識の実戦検証スコア エンジン (Tactic Verifier)
 * 
 * 攻略記事や動画バイブルで語られる「チャンピオンごとの定石・NG行動」が、
 * 実際の試合ログ（Match Details & Match Timeline）で守れていたかを機械照合し、
 * 遵守スコア（Compliance Score）と勝敗との相関を言語化する。
 */

import { getVisionPerMinTarget } from './visionTarget';
import { evaluateConsecutiveDeathChains } from './coachReviewGrounding';
import { evaluateDeathIsolationFromFrame } from './fightPositionVerifier';
import {
  classifyMatchFromMatchData,
  type MatchClassificationResult,
} from './matchClassification';

export interface TacticRuleCheck {
  id: string;
  category: 'VISION' | 'EARLY_SAFETY' | 'OBJECTIVE' | 'FARMING' | 'DEATH_SPIKE';
  title: string;
  description: string;
  complied: boolean;
  scoreImpact: number; // 0 to 100
  evidence: string;
}

export interface TacticVerificationReport {
  championName: string;
  win: boolean;
  totalScore: number; // 0 to 100
  rating: 'PERFECT' | 'GOOD' | 'NEEDS_WORK' | 'POOR';
  rules: TacticRuleCheck[];
  summaryMessage: string;
  matchClassification?: MatchClassificationResult;
}

/**
 * タイムラインから特定プレイヤーのイベントを走査し、戦術ルールの遵守判定を行う
 */
export function verifyMatchTactics(
  matchDetails: any,
  timelineData: any,
  puuid: string
): TacticVerificationReport | null {
  // Riot Match-V5 生形式 (matchDetails.info.participants) と
  // fetchMatchDetails() のフラット形式 (matchDetails.participants) の両方に対応
  const participants: any[] | undefined =
    matchDetails?.info?.participants || matchDetails?.participants;
  if (!Array.isArray(participants) || participants.length === 0 || !timelineData || !timelineData.info) {
    return null;
  }

  const participantIdx = participants.findIndex((p: any) => p.puuid === puuid);
  if (participantIdx < 0) return null;
  const participant = participants[participantIdx];

  const timelineParticipants: any[] = timelineData.info.participants || [];
  const participantId: number =
    typeof participant.participantId === 'number'
      ? participant.participantId
      : (timelineParticipants.find((tp: any) => tp.puuid === puuid)?.participantId ?? participantIdx + 1);
  const championName = participant.championName || 'Unknown';
  const win = Boolean(participant.win);
  const frames = timelineData.info.frames || [];
  const rawDuration = matchDetails?.info?.gameDuration ?? matchDetails?.gameDuration ?? 0;
  const durationMin = Math.max(1, rawDuration / 60);

  const rules: TacticRuleCheck[] = [];

  // ============================================================
  // ルール1: 【序盤安全性】Lv6未満（〜6分）の不用意な孤立デスを回避したか
  // ============================================================
  let earlyDeaths = 0;
  for (let i = 0; i < Math.min(frames.length, 7); i++) {
    const events = frames[i].events || [];
    for (const ev of events) {
      if (ev.type === 'CHAMPION_KILL' && ev.victimId === participantId) {
        earlyDeaths++;
      }
    }
  }

  const earlySafetyComplied = earlyDeaths === 0;
  rules.push({
    id: 'early_safety',
    category: 'EARLY_SAFETY',
    title: 'Lv6前のセーフティプレイ（不用意な被キル回避）',
    description: 'バイブルの鉄則：序盤のデスはパワースパイク到達を著しく遅らせるため回避必須',
    complied: earlySafetyComplied,
    scoreImpact: earlySafetyComplied ? 25 : 0,
    evidence: earlySafetyComplied
      ? '6分以内のデス 0回。安全にレーン戦を立ち上げられました。'
      : `6分以内に ${earlyDeaths} 回デスが発生。序盤の主導権を失う要因となりました。`,
  });

  // ============================================================
    // ルール2: 【視界管理】初手ワード（3分以内）の設置と分間視界スコア
  // ============================================================
  let firstWardPlacedAtMs: number | null = null;
  for (let i = 0; i < Math.min(frames.length, 4); i++) {
    const events = frames[i].events || [];
    for (const ev of events) {
      if (ev.type === 'WARD_PLACED' && ev.creatorId === participantId) {
        if (firstWardPlacedAtMs === null) {
          firstWardPlacedAtMs = ev.timestamp;
        }
      }
    }
  }

  const visionPerMin = (participant.visionScore || 0) / durationMin;
  const visionTarget = getVisionPerMinTarget(participant.lane).target;
  const visionComplied = firstWardPlacedAtMs !== null && firstWardPlacedAtMs <= 200000 && visionPerMin >= visionTarget;
  const firstWardMinSec = firstWardPlacedAtMs
    ? `${Math.floor(firstWardPlacedAtMs / 60000)}:${String(Math.floor((firstWardPlacedAtMs % 60000) / 1000)).padStart(2, '0')}`
    : '未設置';

  rules.push({
    id: 'vision_control',
    category: 'VISION',
    title: '序盤防壁ワード ＆ 視界スコアの維持',
    description: '敵JGの3分前後ガンクを防ぐ初手ワード設置と視界確保',
    complied: visionComplied,
    scoreImpact: visionComplied ? 25 : (firstWardPlacedAtMs !== null ? 15 : 0),
    evidence: `初手ワード設置時刻: ${firstWardMinSec} / 分間視界: ${visionPerMin.toFixed(2)} (基準: ${visionTarget.toFixed(1)}以上)`,
  });

  // ============================================================
  // ルール3: 【ファーム規律】10分時点でのCSペース（分間6.5以上）
  // ============================================================
  let csAt10 = 0;
  if (frames.length > 10) {
    const pFrame10 = frames[10].participantFrames?.[String(participantId)];
    if (pFrame10) {
      csAt10 = (pFrame10.minionsKilled || 0) + (pFrame10.jungleMinionsKilled || 0);
    }
  } else {
    csAt10 = (participant.totalMinionsKilled || 0) + (participant.neutralMinionsKilled || 0);
  }

  const isSupport =
    participant.teamPosition === 'UTILITY' ||
    participant.individualPosition === 'UTILITY' ||
    participant.lane === 'UTILITY';
  const farmComplied = isSupport || csAt10 >= 65;

  rules.push({
    id: 'farming_discipline',
    category: 'FARMING',
    title: isSupport ? 'サポートの視界献身度' : '10分CSペースの維持（基準65CS以上）',
    description: isSupport ? '視界アイテムの完遂とマップコントロール' : '基礎ゴールドを確保しコアアイテムを完成させるためのCS基準',
    complied: farmComplied,
    scoreImpact: farmComplied ? 25 : 10,
    evidence: isSupport
      ? `サポートロール（CS基準免除、視界スコア: ${participant.visionScore || 0}）`
      : `10分時点CS: ${csAt10} (目標: 65以上)`,
  });

  // ============================================================
  // ルール4: 【集団戦・デス連鎖回避】連続デス（ティルトInting）の抑制
  // ============================================================
  const myTeamId = participant.teamId;
  const allyParticipantIds = new Set<number>(
    participants
      .map((p: any, idx: number) => ({
        teamId: p.teamId,
        pid:
          typeof p.participantId === 'number'
            ? p.participantId
            : (timelineParticipants.find((tp: any) => tp.puuid === p.puuid)?.participantId ?? idx + 1),
      }))
      .filter((x) => x.teamId === myTeamId)
      .map((x) => x.pid),
  );
  const allEventsForDeathCheck = frames.flatMap((f: any) => f.events || []);
  const allyKillTs = allEventsForDeathCheck
    .filter((ev: any) => ev.type === 'CHAMPION_KILL' && allyParticipantIds.has(ev.killerId))
    .map((ev: any) => ev.timestamp as number);
  const enemyObjTs = allEventsForDeathCheck
    .filter(
      (ev: any) =>
        (ev.type === 'ELITE_MONSTER_KILL' && Number(ev.killerTeamId) && Number(ev.killerTeamId) !== myTeamId) ||
        (ev.type === 'BUILDING_KILL' && Number(ev.teamId) === myTeamId),
    )
    .map((ev: any) => ev.timestamp as number);

  const deathInputs: {
    timestamp: number;
    isIsolated: boolean;
    hasTradeKill: boolean;
    hasObjectiveLossAfter90s: boolean;
  }[] = [];
  for (const f of frames) {
    for (const ev of f.events || []) {
      if (ev.type === 'CHAMPION_KILL' && ev.victimId === participantId) {
        const isIsolated = ev.position
          ? evaluateDeathIsolationFromFrame({
              frames,
              timestampMs: ev.timestamp,
              deathPos: ev.position,
              myParticipantId: participantId,
              myTeamId,
            }).isIsolated
          : false;
        const hasTradeKill = allyKillTs.some((kt: number) => Math.abs(kt - ev.timestamp) <= 15_000);
        const hasObjectiveLossAfter90s = enemyObjTs.some(
          (ot: number) => ot > ev.timestamp && ot - ev.timestamp <= 90_000,
        );
        deathInputs.push({
          timestamp: ev.timestamp,
          isIsolated,
          hasTradeKill,
          hasObjectiveLossAfter90s,
        });
      }
    }
  }

  const { counts: deathChainCounts, actionableCount: rapidSuccessiveDeaths } =
    evaluateConsecutiveDeathChains({ deaths: deathInputs });

  const noTiltComplied = rapidSuccessiveDeaths === 0;
  const refNote =
    deathChainCounts.reference > 0 ? `（参考: 短間隔デス${deathChainCounts.reference}組）` : '';
  rules.push({
    id: 'mental_discipline',
    category: 'DEATH_SPIKE',
    title: 'メンタルコントロール（連続デスの抑制）',
    description: 'リスポーン直後の無理な仕掛けによるデススパイラルを防ぐ',
    complied: noTiltComplied,
    scoreImpact: noTiltComplied ? 25 : (rapidSuccessiveDeaths === 1 ? 10 : 0),
    evidence: noTiltComplied
      ? `連続デス(深刻・中) 0回。冷静にリセットできています。${refNote}`
      : `150秒以内の連続デス(深刻${deathChainCounts.severe}組・中${deathChainCounts.moderate}組)が ${rapidSuccessiveDeaths} 組発生。${refNote}`,
  });

  // ============================================================
  // ルール5 & 6（ジャングル専用）: 実戦チェックリスト基準
  // ============================================================
  const isJungle =
    participant.teamPosition === 'JUNGLE' ||
    participant.individualPosition === 'JUNGLE' ||
    participant.lane === 'JUNGLE';

  if (isJungle) {
    const myTeamId = participant.teamId;
    const teammateIds = new Set<number>(
      participants
        .map((p: any, idx: number) => ({
          teamId: p.teamId,
          pid:
            typeof p.participantId === 'number'
              ? p.participantId
              : (timelineParticipants.find((tp: any) => tp.puuid === p.puuid)?.participantId ?? idx + 1),
        }))
        .filter((x) => x.teamId === myTeamId)
        .map((x) => x.pid)
    );

    const allEvents = frames.flatMap((f: any) => f.events || []);
    const objectiveEvents = allEvents.filter(
      (ev: any) =>
        ev.type === 'ELITE_MONSTER_KILL' &&
        ['DRAGON', 'BARON_NASHOR', 'RIFTHERALD', 'HORDE'].includes(ev.monsterType)
    );
    const allyWardEvents = allEvents.filter(
      (ev: any) => ev.type === 'WARD_PLACED' && teammateIds.has(ev.creatorId)
    );

    // ルール5: オブジェクト前の視界準備（90秒前〜発生時刻に味方ワード設置があるか）
    // ※ウェーブ押し出し状況・ワード設置座標はTimelineに存在しないため視界準備アクションのみ計測
    let preppedObjectives = 0;
    for (const obj of objectiveEvents) {
      const hasPrepWard = allyWardEvents.some(
        (w: any) => w.timestamp >= obj.timestamp - 90_000 && w.timestamp <= obj.timestamp
      );
      if (hasPrepWard) preppedObjectives++;
    }

    const objTotal = objectiveEvents.length;
    const objVisionComplied = objTotal === 0 || preppedObjectives / objTotal >= 0.5;
    rules.push({
      id: 'jg_objective_vision_prep',
      category: 'OBJECTIVE',
      title: 'オブジェクト前の視界準備（40秒前セットアップ）',
      description: 'ジャングル実戦基準：ドラゴン/バロン等の前に味方が視界ワードを準備できたか',
      complied: objVisionComplied,
      scoreImpact: objVisionComplied ? 25 : 10,
      evidence:
        objTotal === 0
          ? '対象オブジェクト戦なし（基準クリア扱い）'
          : `オブジェクト ${objTotal}回中 ${preppedObjectives}回で事前視界準備を確認（達成率 ${Math.round((preppedObjectives / objTotal) * 100)}%）`,
    });

    // ルール6: 勝ち側で反対側ファームしない（ゴールドリード時にオブジェクトと逆サイドでファームした時間）
    let oppositeFarmMinutes = 0;
    let prevJgCs: number | null = null;
    for (let m = 0; m < frames.length; m++) {
      const pFrames = frames[m].participantFrames || {};
      const myFrame = pFrames[String(participantId)];
      if (!myFrame) continue;

      const curJgCs = myFrame.jungleMinionsKilled || 0;
      const didJgFarm = prevJgCs !== null && curJgCs > prevJgCs;
      prevJgCs = curJgCs;

      if (m < 14 || !didJgFarm || !myFrame.position) continue;

      let myTeamGold = 0;
      let enemyTeamGold = 0;
      for (const [pidStr, pf] of Object.entries<any>(pFrames)) {
        const pidNum = Number(pidStr);
        if (teammateIds.has(pidNum)) myTeamGold += pf.totalGold || 0;
        else enemyTeamGold += pf.totalGold || 0;
      }

      if (myTeamGold <= enemyTeamGold) continue;

      // 直近のオブジェクトイベント（前後3分以内）を探し、そのサイドと逆側にいるか判定
      const frameTs = frames[m].timestamp ?? m * 60_000;
      const nearObj = objectiveEvents.find(
        (ev: any) => Math.abs(ev.timestamp - frameTs) <= 180_000 && ev.position
      );
      if (nearObj && nearObj.position) {
        const objTopSide = nearObj.position.y - nearObj.position.x > 0;
        const myTopSide = myFrame.position.y - myFrame.position.x > 0;
        if (objTopSide !== myTopSide) {
          oppositeFarmMinutes++;
        }
      }
    }

    const winningSideComplied = oppositeFarmMinutes <= 2;
    rules.push({
      id: 'jg_winning_side_discipline',
      category: 'FARMING',
      title: '勝ち側での反対側ファーム回避',
      description: 'ジャングル実戦基準：ゴールドリード時にオブジェクトと逆サイドで孤立ファームしない',
      complied: winningSideComplied,
      scoreImpact: winningSideComplied ? 25 : 0,
      evidence: winningSideComplied
        ? `ゴールドリード時のオブジェクト逆側ファーム: ${oppositeFarmMinutes}分（許容範囲内）`
        : `ゴールドリード時にオブジェクト逆側で ${oppositeFarmMinutes}分間ファームを検出。有利時はオブジェクト側へ寄せる意識を。`,
    });
  }

  // ============================================================
  // 総合スコア計算（ルール数に関わらず100点満点に正規化）
  // ============================================================
  const rawScore = rules.reduce((sum, r) => sum + r.scoreImpact, 0);
  const maxScore = Math.max(1, rules.length * 25);
  const totalScore = Math.round((rawScore / maxScore) * 100);
  let rating: TacticVerificationReport['rating'] = 'POOR';
  if (totalScore >= 90) rating = 'PERFECT';
  else if (totalScore >= 70) rating = 'GOOD';
  else if (totalScore >= 50) rating = 'NEEDS_WORK';

  let summaryMessage = '';
  if (rating === 'PERFECT') {
    summaryMessage = 'バイブルの教えを100%体現した完璧な立ち回りです。勝率を最大化できています。';
  } else if (rating === 'GOOD') {
    summaryMessage = '基本定石の大部分を守れています。あと一歩の改善でさらに勝ちやすくなります。';
  } else if (rating === 'NEEDS_WORK') {
    summaryMessage = '序盤の被デスまたは視界確保に課題があります。教えを意識して修正しましょう。';
  } else {
    summaryMessage = '焦りによる連続デスや序盤の被キルが目立ちます。一度セーフティの基本に立ち返りましょう。';
  }

  const matchClassification = classifyMatchFromMatchData({
    match: matchDetails,
    timeline: timelineData,
    myPuuid: puuid,
  });

  return {
    championName,
    win,
    totalScore,
    rating,
    rules,
    summaryMessage,
    matchClassification,
  };
}
