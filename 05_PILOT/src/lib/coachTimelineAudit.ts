import { classifyJungleTerritory, type MapPosition } from './mapCoordinates';
import { calcHpPercent } from './coachBuildContext';
import {
  MATCH_CLASSIFICATION_WEIGHTS,
  resolveClassificationForAnalysisRow,
  type CoachAnalysisClassificationRow,
} from './matchClassification';

export interface EarlyJungleRouteSummary {
  startSide: '自陣赤側' | '自陣青側' | '敵陣インベード' | '不明';
  startCamp: string | null;
  minute3Location: string | null;
  jungleCsAt4Min: number | null;
  summaryLine: string;
}

export interface ObjectivePrepEvent {
  min: number;
  objectiveName: string;
  killerTeam: '味方' | '敵';
  prepMin: number;
  unspentGoldAtPrep: number | null;
  hpPctAtPrep: number | null;
  warning: string | null;
}

export interface RecurringHabitSummary {
  sampleCount: number;
  winRatePct: number;
  unavoidableLossCount: number;
  topWeaknesses: { label: string; count: number; weightedScore: number }[];
  summaryText: string;
}

/**
 * 1〜4分フレームの位置座標とジャングルCS増分から JG 初動ルートを決定論的に復元する。
 */
export function extractEarlyJungleRoute(
  frames: any[],
  myParticipantId: number,
  myTeamId: number,
): EarlyJungleRouteSummary | null {
  if (!Array.isArray(frames) || frames.length < 2) return null;

  let startSide: EarlyJungleRouteSummary['startSide'] = '不明';
  let startCamp: string | null = null;
  let minute3Location: string | null = null;
  let jungleCsAt4Min: number | null = null;

  const f1 = frames[1]?.participantFrames?.[String(myParticipantId)];
  const pos1: MapPosition | undefined = f1?.position;
  if (pos1 && typeof pos1.x === 'number' && typeof pos1.y === 'number') {
    const cls = classifyJungleTerritory(pos1, myTeamId);
    if (cls.territory === 'ENEMY_JUNGLE') {
      startSide = '敵陣インベード';
      startCamp = cls.campName;
    } else if (cls.campName) {
      startCamp = cls.campName;
      if (cls.campName.includes('赤') || cls.campName.includes('ラプター') || cls.campName.includes('クルーグ')) {
        startSide = '自陣赤側';
      } else if (cls.campName.includes('青') || cls.campName.includes('グロンプ') || cls.campName.includes('ウルフ')) {
        startSide = '自陣青側';
      }
    }
  }

  const f3 = frames[3]?.participantFrames?.[String(myParticipantId)];
  const pos3: MapPosition | undefined = f3?.position;
  if (pos3 && typeof pos3.x === 'number' && typeof pos3.y === 'number') {
    if (pos3.y > 8500 && pos3.x < 7500) {
      minute3Location = 'トップ側リバー・スカトル周辺';
    } else if (pos3.y < 6500 && pos3.x > 7500) {
      minute3Location = 'ボット側リバー・スカトル周辺';
    } else {
      const cls3 = classifyJungleTerritory(pos3, myTeamId);
      minute3Location = cls3.campName
        ? `${cls3.territory === 'ENEMY_JUNGLE' ? '敵陣' : '自陣'}${cls3.campName}`
        : 'レーン/リバー付近';
    }
  }

  const f4 = frames[4]?.participantFrames?.[String(myParticipantId)];
  if (typeof f4?.jungleMinionsKilled === 'number') {
    jungleCsAt4Min = f4.jungleMinionsKilled;
  }

  if (startSide === '不明' && !minute3Location && jungleCsAt4Min === null) return null;

  const parts = [
    `開始: ${startSide}${startCamp ? `（1分時点: ${startCamp}）` : ''}`,
    minute3Location ? `3分時点位置: ${minute3Location}` : '',
    jungleCsAt4Min !== null ? `4分JG CS: ${jungleCsAt4Min}` : '',
  ].filter(Boolean);

  return {
    startSide,
    startCamp,
    minute3Location,
    jungleCsAt4Min,
    summaryLine: parts.join(' / '),
  };
}

const OBJ_LABELS: Record<string, string> = {
  DRAGON: 'ドラゴン',
  HORDE: 'ヴォイドグラブ',
  RIFTHERALD: 'リフトヘラルド',
  BARON_NASHOR: 'バロン',
};

/**
 * 重要オブジェクト討伐（または喪失）の約60秒前フレームから、未消費ゴールドとHP％を実測する。
 */
export function auditObjectivePrep(
  frames: any[],
  myParticipantId: number,
  myTeamId: number,
): ObjectivePrepEvent[] {
  if (!Array.isArray(frames) || frames.length < 3) return [];

  const events: ObjectivePrepEvent[] = [];
  for (let fIdx = 2; fIdx < frames.length; fIdx++) {
    const frame = frames[fIdx];
    for (const ev of frame.events || []) {
      if (ev.type !== 'ELITE_MONSTER_KILL') continue;
      const mType = String(ev.monsterType || '');
      const objLabel = OBJ_LABELS[mType];
      if (!objLabel) continue;

      const evMin = Math.floor(ev.timestamp / 60000);
      const prepIdx = Math.max(0, fIdx - 1);
      const prepFrame = frames[prepIdx]?.participantFrames?.[String(myParticipantId)];
      const unspentGold = typeof prepFrame?.currentGold === 'number' ? prepFrame.currentGold : null;
      const hpPct = calcHpPercent(prepFrame?.championStats?.health, prepFrame?.championStats?.healthMax);
      const killerTeam: '味方' | '敵' = ev.killerTeamId === myTeamId ? '味方' : '敵';

      let warning: string | null = null;
      if (unspentGold !== null && unspentGold >= 1300) {
        warning = `${prepIdx}分時点で${unspentGold.toLocaleString()}G未消費のまま${objLabel}時間帯へ突入`;
      } else if (hpPct !== null && hpPct < 45) {
        warning = `${prepIdx}分時点でHP${hpPct}%と消耗した状態で${objLabel}時間帯へ突入`;
      }

      events.push({
        min: evMin,
        objectiveName: objLabel,
        killerTeam,
        prepMin: prepIdx,
        unspentGoldAtPrep: unspentGold,
        hpPctAtPrep: hpPct,
        warning,
      });
    }
  }
  return events.slice(0, 6);
}

const RECURRING_HABIT_MIN_WEIGHTED_SCORE = 1.5;

/**
 * 過去の coach_analyses から頻出している課題（反復悪癖）を集計する。
 * 不可抗力負けは重み 0.35 で軽減し、不可抗力負けだけで反復悪癖が誤採用されるのを防ぐ。
 */
export function summarizeRecurringHabits(
  pastRows: (CoachAnalysisClassificationRow & {
    weaknesses?: string[] | null;
    champion?: string | null;
  })[],
): RecurringHabitSummary | null {
  if (!Array.isArray(pastRows) || pastRows.length < 3) return null;

  const total = pastRows.length;
  const wins = pastRows.filter((r) => r.win === true).length;
  const stats = new Map<string, { rawCount: number; weightedScore: number }>();
  let unavoidableLossCount = 0;

  for (const row of pastRows) {
    const { category, weaknessWeight } = resolveClassificationForAnalysisRow(row);
    if (category === 'unavoidable_loss') unavoidableLossCount++;

    const list = Array.isArray(row.weaknesses) ? row.weaknesses : [];
    const seenInMatch = new Set<string>();
    for (const w of list) {
      const normalized = String(w || '')
        .replace(/\s*\(.*?\)/g, '')
        .replace(/[\d.]+/g, '#')
        .trim();
      if (!normalized || seenInMatch.has(normalized)) continue;
      seenInMatch.add(normalized);
      const cur = stats.get(normalized) || { rawCount: 0, weightedScore: 0 };
      cur.rawCount += 1;
      cur.weightedScore += weaknessWeight;
      stats.set(normalized, cur);
    }
  }

  const topWeaknesses = Array.from(stats.entries())
    .map(([label, st]) => ({
      label,
      count: st.rawCount,
      weightedScore: Math.round(st.weightedScore * 100) / 100,
    }))
    .filter((item) => item.count >= 2 && item.weightedScore >= RECURRING_HABIT_MIN_WEIGHTED_SCORE)
    .sort((a, b) => b.weightedScore - a.weightedScore || b.count - a.count)
    .slice(0, 3);

  if (topWeaknesses.length === 0) return null;

  const winRatePct = Math.round((wins / total) * 100);
  const weightNote =
    unavoidableLossCount > 0
      ? `（うち不可抗力負け${unavoidableLossCount}戦は重み×${MATCH_CLASSIFICATION_WEIGHTS.unavoidable_loss}で軽減）`
      : '';
  const summaryText =
    `直近${total}試合（勝率${winRatePct}%）で反復している課題${weightNote}: ` +
    topWeaknesses.map((w) => `${w.label} (${w.count}/${total}試合・重み${w.weightedScore})`).join(' / ');

  return {
    sampleCount: total,
    winRatePct,
    unavoidableLossCount,
    topWeaknesses,
    summaryText,
  };
}
