/**
 * 試合後1タップ状態チェック × 連敗ストッパー連動ブレーキ（純粋ロジック）
 *
 * APIでは取れない「今の自分の集中度・疲労感」と、実測の連敗数・2連敗後勝率を掛け合わせ、
 * 惰性の連戦でLPを溶かす事故を構造的に防ぐ。
 */

export type PlayerReadiness = 'focused' | 'normal' | 'tired';

export interface SessionBrakeDecision {
  status: 'go' | 'caution' | 'stop';
  cooldownMinutes: 0 | 15 | 30;
  headline: string;
  reason: string;
}

export function evaluateSessionBrake(params: {
  readiness: PlayerReadiness;
  lossStreak: number;
  after2LossesWinRate: number | null;
}): SessionBrakeDecision {
  const { readiness, lossStreak, after2LossesWinRate } = params;
  const wrText =
    after2LossesWinRate !== null ? `（2連敗後の実測勝率 ${Math.round(after2LossesWinRate)}%）` : '';

  if (readiness === 'tired') {
    return {
      status: 'stop',
      cooldownMinutes: 30,
      headline: '🛑 今は休憩がベスト（30分クールダウン推奨）',
      reason: `疲れやイライラがある状態での連戦はLPの下振れ要因になります${wrText}。ここで一度切り上げましょう。`,
    };
  }

  if (lossStreak >= 3) {
    return {
      status: 'stop',
      cooldownMinutes: 30,
      headline: `🛑 ${lossStreak}連敗中：強制クールダウン推奨（30分）`,
      reason: `3連敗以上は判断が雑になりやすい危険帯です${wrText}。30分休むか今日は終了が最もLPを守れます。`,
    };
  }

  if (lossStreak >= 2) {
    const lowAfter2 = after2LossesWinRate !== null && after2LossesWinRate < 45;
    if (readiness === 'normal' || lowAfter2) {
      return {
        status: 'stop',
        cooldownMinutes: 15,
        headline: '🛑 2連敗ストッパー発動（15分休憩推奨）',
        reason: `直近2連敗中です${wrText}。15分だけ席を立ってリセットしてから次戦を判断しましょう。`,
      };
    }
    return {
      status: 'caution',
      cooldownMinutes: 15,
      headline: '⚠️ 2連敗中：次戦は1試合だけ慎重に（負けたら即終了）',
      reason: `集中できていても2連敗中です${wrText}。次で負けたら必ず休憩を入れてください。`,
    };
  }

  if (readiness === 'normal') {
    return {
      status: 'caution',
      cooldownMinutes: 0,
      headline: '😐 まあまあ状態：次戦は「今の1課題」だけ意識してGO',
      reason:
        lossStreak === 1
          ? '直近1敗中。欲張らず、1課題とギブ判断だけ丁寧に通しましょう。'
          : 'コンディション普通。無理なファイトを避けて安定進行でいきましょう。',
    };
  }

  return {
    status: 'go',
    cooldownMinutes: 0,
    headline: '🔥 集中OK：そのまま次戦GO！',
    reason:
      lossStreak === 1
        ? '直近1敗ですが集中は良好。今の1課題を意識して取り返しましょう。'
        : 'コンディション良好。今のペースを維持していきましょう。',
  };
}
