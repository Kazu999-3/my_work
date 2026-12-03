/**
 * ==============================================================================
 * KTM 「もしもの世界（What-If）」タイムライン逆再生アナライザー (whatIfAnalyzer.ts)
 * ==============================================================================
 *
 * 【設計思想】
 * 1. 敗因の分岐点を客観特定:
 *    試合全体のチームゴールド差推移から、最も急激に試合が傾いた「1〜2分（致命的ターン）」を
 *    微分値（ゴールド差の最大落差）から機械的に特定する。
 *
 * 2. トレードオフ（代償）の可視化:
 *    その瞬間に「自分が得たもの（プッシュ、タワー、ファーム等）」と
 *    「チーム・味方が失ったもの（集団戦デス、オブジェクト献上等）」を数値で並べて対比し、
 *    感情論・他責・自己否定を排除した客観的な教訓を言語化する。
 */

import {
  verifyTurningPointPosition,
  FIGHT_VERIFICATION_THRESHOLDS,
  type FightPositionTag,
} from './fightPositionVerifier';

/** SPEC 47: 複数分岐点の抽出閾値（1分間のチームゴールド差急落が -2,000G 以下） */
export const MULTI_TURNING_POINT_GOLD_DROP_THRESHOLD = -2000;
/** SPEC 47: 複数分岐点の抽出上限（最大3件） */
export const MAX_TURNING_POINTS = 3;

export interface TurningPointEvent {
  timestampMs: number;
  timeFormatted: string; // "17:30"
  type: 'KILL' | 'DEATH' | 'TOWER' | 'DRAGON' | 'BARON' | 'HERALD' | 'FARM';
  description: string;
  goldImpact: number; // プラスまたはマイナスのゴールド概算
  isSelfInvolved: boolean; // 自分が関与していたか
}

export interface WhatIfTurningPoint {
  minuteStart: number; // 例: 17
  minuteEnd: number;   // 例: 18
  timeFormatted: string; // "17:00 〜 18:00"
  goldSwing: number;   // この1分間のチームゴールド落差 (例: -2400)
  
  // トレードオフ対比
  selfGained: {
    totalGold: number;
    actions: string[]; // 例: ["Bot 1stタワー破壊 (+300G)", "ミニオン2ウェーブ (+210G)"]
  };
  teamLost: {
    totalGoldLoss: number;
    actions: string[]; // 例: ["バロン付近で3デッド (-900G)", "ドラゴン献上 (-450G)"]
  };

  // 結論・教訓
  tradeoffVerdict: 'CRITICAL_SPLIT_FAULT' | 'UNAVOIDABLE_COLLAPSE' | 'WORTHWHILE_TRADE' | 'BALANCED';
  verdictTitle: string;
  verdictAdvice: string;
  /** SPEC 45: 位置座標による裏付けが取れたか */
  positionVerified?: boolean;
  /** SPEC 45: 位置検証タグ */
  positionTag?: FightPositionTag;
  /** SPEC 47: 急落が大きい順の順位（1〜3） */
  rank?: number;
  /** SPEC 47: 表示ラベル（第1分岐点・第2分岐点・第3分岐点） */
  rankLabel?: string;
}

export interface WhatIfAnalysisReport {
  analyzedMatchId: string;
  isLoss: boolean;
  gameDurationMinutes: number;
  /** 既存互換：最大の急落（第1分岐点） */
  turningPoint: WhatIfTurningPoint | null;
  /** SPEC 47: -2,000G以下の急落を急落が大きい順に最大3件（該当なし時は従来の最大急落1件） */
  turningPoints: WhatIfTurningPoint[];
  goldHistoryByMinute: { minute: number; myTeamGold: number; enemyTeamGold: number; goldDiff: number }[];
}

/** ミリ秒を "分:秒" 表記にフォーマット */
function fmtMs(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

/**
 * タイムラインから「もしもの世界（What-If）」敗因分岐点を解析
 */
export function analyzeWhatIfTimeline(params: {
  timelineData: any;
  targetPuuid: string;
  matchDetails?: any;
}): WhatIfAnalysisReport {
  const { timelineData, targetPuuid, matchDetails } = params;

  if (!timelineData?.info?.frames || !timelineData?.info?.participants) {
    return {
      analyzedMatchId: matchDetails?.matchId || 'unknown',
      isLoss: false,
      gameDurationMinutes: 0,
      turningPoint: null,
      turningPoints: [],
      goldHistoryByMinute: []
    };
  }

  // 1. 対象プレイヤーの特定と所属チーム（Blue 100 vs Red 200）
  const targetP = timelineData.info.participants.find((p: any) => p.puuid === targetPuuid);
  const targetParticipantId = targetP?.participantId || 1;
  
  let myTeamId = 100;
  let isLoss = false;
  if (matchDetails?.participants) {
    const pDetail = matchDetails.participants.find((p: any) => p.puuid === targetPuuid);
    if (pDetail) {
      myTeamId = pDetail.teamId;
      isLoss = !pDetail.win;
    }
  }

  // 自チームの participantId リスト（通常 1〜5 が Blue 100、6〜10 が Red 200）
  const myTeamParticipantIds = new Set<number>();
  const enemyTeamParticipantIds = new Set<number>();

  if (matchDetails?.participants) {
    matchDetails.participants.forEach((p: any) => {
      if (p.teamId === myTeamId) {
        myTeamParticipantIds.add(p.participantId);
      } else {
        enemyTeamParticipantIds.add(p.participantId);
      }
    });
  } else {
    // フォールバック: 1〜5 を自陣、6〜10 を敵陣と仮定
    if (targetParticipantId <= 5) {
      for (let i = 1; i <= 5; i++) myTeamParticipantIds.add(i);
      for (let i = 6; i <= 10; i++) enemyTeamParticipantIds.add(i);
    } else {
      for (let i = 6; i <= 10; i++) myTeamParticipantIds.add(i);
      for (let i = 1; i <= 5; i++) enemyTeamParticipantIds.add(i);
    }
  }

  // 2. 毎分のチームゴールド推移と急変点（デルタ）の算出
  const frames = timelineData.info.frames;
  const goldHistory: { minute: number; myTeamGold: number; enemyTeamGold: number; goldDiff: number }[] = [];
  const minuteSwings: { minute: number; swing: number }[] = [];

  let maxGoldDrop = 0;
  let turningPointMinute = -1;

  for (let m = 0; m < frames.length; m++) {
    const pFrames = frames[m].participantFrames || {};
    let myGold = 0;
    let enemyGold = 0;

    Object.keys(pFrames).forEach((idStr) => {
      const pid = Number(idStr);
      const totalGold = pFrames[pid]?.totalGold || 0;
      if (myTeamParticipantIds.has(pid)) {
        myGold += totalGold;
      } else {
        enemyGold += totalGold;
      }
    });

    const diff = myGold - enemyGold;
    goldHistory.push({ minute: m, myTeamGold: myGold, enemyTeamGold: enemyGold, goldDiff: diff });

    // 前の分からの落差を計測（自チーム視点でのマイナス変化量）
    if (m > 0) {
      const prevDiff = goldHistory[m - 1].goldDiff;
      const swing = diff - prevDiff; // マイナスなら自チームが損害

      if (m >= 5) {
        minuteSwings.push({ minute: m, swing });
        if (swing < maxGoldDrop) {
          maxGoldDrop = swing;
          turningPointMinute = m;
        }
      }
    }
  }

  // SPEC 47: 5分以降の全1分窓から -2,000G 以下の急落を抽出し、前後1分以内の重複を最大急落で代表化（最大3件）
  const selectedCandidates: { minute: number; swing: number }[] = [];
  const multiCandidates = minuteSwings
    .filter((c) => c.swing <= MULTI_TURNING_POINT_GOLD_DROP_THRESHOLD)
    .sort((a, b) => (a.swing !== b.swing ? a.swing - b.swing : a.minute - b.minute));

  for (const cand of multiCandidates) {
    if (selectedCandidates.length >= MAX_TURNING_POINTS) break;
    const overlaps = selectedCandidates.some((acc) => Math.abs(acc.minute - cand.minute) <= 1);
    if (overlaps) continue;
    selectedCandidates.push(cand);
  }

  // 既存互換：-2,000G以下が0件でも、従来の最大急落（-800G未満）があれば第1分岐点として採用
  if (selectedCandidates.length === 0 && turningPointMinute > 0 && maxGoldDrop < -800) {
    selectedCandidates.push({ minute: turningPointMinute, swing: maxGoldDrop });
  }

  // 3. 各分岐点の詳細イベント解析
  const buildTurningPoint = (minute: number, goldDrop: number, rank: number): WhatIfTurningPoint => {
    const targetFrame = frames[minute];
    const prevFrame = frames[minute - 1];
    const events = targetFrame?.events || [];

    const selfActions: string[] = [];
    const teamLossActions: string[] = [];
    let selfGoldGain = 0;
    let teamLossGold = 0;

    // 自プレイヤーのこの1分間のゴールド増加量
    const currentSelfGold = targetFrame?.participantFrames?.[targetParticipantId]?.totalGold || 0;
    const prevSelfGold = prevFrame?.participantFrames?.[targetParticipantId]?.totalGold || 0;
    const selfNetGain = Math.max(0, currentSelfGold - prevSelfGold);
    selfGoldGain = selfNetGain;

    // イベント走査
    for (const ev of events) {
      // 自チームのデス
      if (ev.type === 'CHAMPION_KILL' && myTeamParticipantIds.has(ev.victimId)) {
        const isSelf = ev.victimId === targetParticipantId;
        const victimName = isSelf ? 'あなた' : '味方';
        teamLossActions.push(`${victimName}がキルされる (${fmtMs(ev.timestamp)})`);
        teamLossGold += 300;
      }

      // 敵のタワー破壊
      if (ev.type === 'BUILDING_KILL' && ev.teamId === myTeamId) {
        teamLossActions.push(`自軍のタワーが破壊される (${fmtMs(ev.timestamp)})`);
        teamLossGold += 500;
      }

      // 自軍のタワー破壊（自分が関与）
      if (ev.type === 'BUILDING_KILL' && ev.teamId !== myTeamId) {
        if (ev.killerId === targetParticipantId || (ev.assistingParticipantIds || []).includes(targetParticipantId)) {
          selfActions.push(`タワー破壊に関与 (+300G) (${fmtMs(ev.timestamp)})`);
        }
      }

      // 敵のエピックモンスター獲得
      if (ev.type === 'ELITE_MONSTER_KILL' && enemyTeamParticipantIds.has(ev.killerId)) {
        const monster = ev.monsterType === 'BARON_NASHOR' ? 'バロン' : ev.monsterType === 'DRAGON' ? 'ドラゴン' : 'ヘラルド/ヴォイド';
        teamLossActions.push(`敵に${monster}を獲得される (${fmtMs(ev.timestamp)})`);
        teamLossGold += ev.monsterType === 'BARON_NASHOR' ? 1500 : 500;
      }
    }

    // 自アクションのフォールバック
    if (selfActions.length === 0) {
      selfActions.push(`レーンプッシュ＆ファーム継続 (+${selfGoldGain}G)`);
    }
    if (teamLossActions.length === 0) {
      teamLossActions.push(`集団戦またはマップコントロール喪失 (-${Math.abs(goldDrop)}G)`);
    }

    // トレードオフの判定（検出条件・tradeoffVerdict の閾値は変更しない）
    let verdict: WhatIfTurningPoint['tradeoffVerdict'] = 'UNAVOIDABLE_COLLAPSE';
    if (Math.abs(goldDrop) >= 1500 && Math.abs(goldDrop) > selfGoldGain * 2) {
      verdict = 'CRITICAL_SPLIT_FAULT';
    } else if (selfGoldGain >= 600 && Math.abs(goldDrop) <= 1200) {
      verdict = 'WORTHWHILE_TRADE';
    } else {
      verdict = 'BALANCED';
    }

    // SPEC 45: タイムラインの位置座標から立ち位置の裏付けを検証し、裏付けがある場合のみ位置指摘を出す
    const posCheck = verifyTurningPointPosition({
      match: matchDetails,
      timeline: timelineData,
      puuid: targetPuuid,
      minuteStart: minute - 1,
      minuteEnd: minute,
      rank,
    });

    const radius = FIGHT_VERIFICATION_THRESHOLDS.FIGHT_PRESENCE_RADIUS;
    let verdictTitle = '⚖️ ゴールド変動';
    let verdictAdvice = `この1分間でチームゴールド差が${goldDrop}G変動しました（自身のゴールド増減: +${selfGoldGain}G）。`;

    if (posCheck?.positionVerified) {
      const distStr = posCheck.selfDistance != null ? `約${posCheck.selfDistance.toLocaleString()}` : '不明';
      const countStr = `半径${radius}内: 味方${posCheck.alliesInRadius}人 vs 敵${posCheck.enemiesInRadius}人`;
      const snapStr = `${posCheck.snapshotMinute}:00近似`;
      const isCritical = verdict === 'CRITICAL_SPLIT_FAULT';
      const criticalSuffix = isCritical ? ' (致命的分岐点)' : '';

      switch (posCheck.positionTag) {
        case 'BACKDOOR_LOSS': {
          const backdoors = posCheck.buildingEvents.filter((b) => b.isBackdoor);
          const bDesc = backdoors
            .map((b) => `${b.label}（${b.timeFormatted}${b.killerChampion ? `・by ${b.killerChampion}` : ''}、周辺味方${b.defendersInRadius}人${b.distanceFromKillCenter != null ? `・キル中心から約${b.distanceFromKillCenter.toLocaleString()}` : ''}）`)
            .join(' / ');
          verdictTitle = `🏰 建造物喪失（バックドア）${criticalSuffix}`;
          verdictAdvice = `${bDesc || '自軍の重要建造物'}が防衛手薄・別軸で破壊され、この1分間で${goldDrop}G急落しました（${snapStr}・自身+${selfGoldGain}G）。終盤のベース防衛配置・裏抜け経路の視界確保・敵単体が見えない時の早期帰還判断が振り返りポイントです。`;
          break;
        }
        case 'BACKDOOR_AND_FIGHT': {
          const backdoors = posCheck.buildingEvents.filter((b) => b.isBackdoor);
          const bDesc = backdoors
            .map((b) => `${b.label}（${b.timeFormatted}${b.killerChampion ? `・by ${b.killerChampion}` : ''}、周辺味方${b.defendersInRadius}人）`)
            .join(' / ');
          verdictTitle = `🏰 バックドア＋交戦失点${criticalSuffix}`;
          verdictAdvice = `${bDesc || '自軍の重要建造物'}の喪失（バックドア）と、${countStr}の交戦失点が同時に発生し${goldDrop}G急落しました（${snapStr}・自身+${selfGoldGain}G）。交戦前にベース側への裏抜け視界と帰還タイミングの分担を確認したい場面です。`;
          break;
        }
        case 'ABSENT':
          verdictTitle = isCritical
            ? `⚠️ ファイト不在での大幅失点${criticalSuffix}`
            : verdict === 'WORTHWHILE_TRADE'
            ? '✅ 別サイドでのトレード成立'
            : '⚠️ ファイト不在時の失点';
          verdictAdvice = `ファイト地点から${distStr}離れた別エリアにおり（${snapStr}・キル関与なし）、${countStr}の交戦でチームゴールド差が${goldDrop}G急落しました（自身+${selfGoldGain}G）。`;
          break;
        case 'LATE_ARRIVAL':
          verdictTitle = `⚠️ 到着遅れでの失点${criticalSuffix}`;
          verdictAdvice = `ファイト地点から${distStr}の位置（${snapStr}・キル関与なし）で合流が間に合わず、${countStr}の交戦で${goldDrop}G急落しました（自身+${selfGoldGain}G）。`;
          break;
        case 'ISOLATED': {
          const allyDistStr =
            posCheck.nearestAllyDistance != null
              ? `最寄り味方（${posCheck.nearestAllyChampion || '味方'}）から約${posCheck.nearestAllyDistance.toLocaleString()}`
              : '味方カバー圏外';
          verdictTitle = `⚠️ 孤立デスからの失点${criticalSuffix}`;
          verdictAdvice = `${allyDistStr}離れた孤立状態（${snapStr}・${countStr}）でデスし、この1分間で${goldDrop}G急落しました（自身+${selfGoldGain}G）。`;
          break;
        }
        case 'OUTNUMBERED':
          verdictTitle = `⚠️ 数的不利での失点${criticalSuffix}`;
          verdictAdvice = `ファイト地点周辺（${snapStr}・本人距離${distStr}）で${countStr}の数的不利となり、この1分間で${goldDrop}G急落しました（自身+${selfGoldGain}G）。`;
          break;
        default:
          verdictTitle = isCritical
            ? `⚠️ 交戦敗北での大幅失点${criticalSuffix}`
            : verdict === 'WORTHWHILE_TRADE'
            ? '✅ 交戦下の損害抑制トレード'
            : '⚖️ 交戦によるゴールド変動';
          verdictAdvice = `本人はファイト地点から${distStr}の交戦圏内（${snapStr}・${countStr}）で交戦し、この1分間で${goldDrop}G急落しました（自身+${selfGoldGain}G）。`;
          break;
      }
    } else {
      // 位置の裏付けが取れない場合は、テンプレによる位置の断定を廃止しゴールド急落の事実のみを書く
      if (verdict === 'CRITICAL_SPLIT_FAULT') {
        verdictTitle = '📉 大幅ゴールド急落 (致命的分岐点)';
        verdictAdvice = `この1分間でチームゴールド差が${goldDrop}G急落しました（自身のゴールド増減: +${selfGoldGain}G）。位置データの裏付けがないため、立ち位置の断定は行っていません。`;
      } else if (verdict === 'WORTHWHILE_TRADE') {
        verdictTitle = '✅ 損害抑制トレード';
        verdictAdvice = `この1分間でチームゴールド差は${goldDrop}Gでしたが、自身は+${selfGoldGain}Gを獲得しました。`;
      } else {
        verdictTitle = '⚖️ ゴールド変動';
        verdictAdvice = `この1分間でチームゴールド差が${goldDrop}G変動しました（自身のゴールド増減: +${selfGoldGain}G）。`;
      }
    }

    return {
      minuteStart: minute - 1,
      minuteEnd: minute,
      timeFormatted: `${minute - 1}:00 〜 ${minute}:00`,
      goldSwing: goldDrop,
      selfGained: {
        totalGold: selfGoldGain,
        actions: selfActions
      },
      teamLost: {
        totalGoldLoss: teamLossGold || Math.abs(goldDrop),
        actions: teamLossActions
      },
      tradeoffVerdict: verdict,
      verdictTitle,
      verdictAdvice,
      positionVerified: Boolean(posCheck?.positionVerified),
      positionTag: posCheck?.positionTag,
      rank,
      rankLabel: `第${rank}分岐点`,
    };
  };

  const turningPoints: WhatIfTurningPoint[] = selectedCandidates.map((c, idx) =>
    buildTurningPoint(c.minute, c.swing, idx + 1)
  );
  const turningPoint: WhatIfTurningPoint | null = turningPoints[0] ?? null;

  const durationMin = Math.floor((frames[frames.length - 1]?.events?.[0]?.timestamp || 1800000) / 60000);

  return {
    analyzedMatchId: matchDetails?.matchId || 'unknown',
    isLoss,
    gameDurationMinutes: durationMin,
    turningPoint,
    turningPoints,
    goldHistoryByMinute: goldHistory
  };
}
