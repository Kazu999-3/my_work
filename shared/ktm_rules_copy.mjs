/**
 * KTM 定期カスタム ルール定数・文面正本（Single Source of Truth）
 * Portal (04_PORTAL) および Bot (03_SYSTEMS/ktm_bot) の双方から参照する。
 * 仕様値を変更した場合は、このファイルの定数を更新することで全画面・全通知の文面が自動追随する。
 */

export const KTM_RULE_CONSTANTS = Object.freeze({
  /** 上位帯 / 中初級帯の境界となる最高レーンMMR */
  TIER_BOUNDARY_MMR: 1450,
  /** 繰り上げ設定の初期値 */
  DEFAULT_UPGRADE_PREFERENCE: 'fill_only',
  /** 繰り上げ設定の初期値ラベル */
  DEFAULT_UPGRADE_LABEL: '人数不足時の繰り上げ可',
  /** 繰り上げ対象外設定のラベル */
  NEVER_UPGRADE_LABEL: '自分の帯のみ',
  /** 対面保護の目安となるMMR差 */
  LANE_PROTECT_MMR_DIFF: 200,
  /** 当日の開催判定時刻（JST） */
  DECISION_TIME_JST: '20:00',
  /** 1卓の定員 */
  CAPACITY_PER_LOBBY: 10,
  /** 交代制になる人数閾値 */
  ROTATION_THRESHOLD: 11,
  /** 合同卓ベース表示ラベル（上位帯ベース） */
  COMBINED_BASE_UPPER_LABEL: '上位ベース',
  /** 合同卓ベース表示ラベル（中初級帯ベース） */
  COMBINED_BASE_LOWER_LABEL: '中初級ベース',
});

/**
 * 定数からルール文面を生成するファクトリ（テストでの定数変更追随検証にも使用）
 * @param {typeof KTM_RULE_CONSTANTS} c
 */
export function buildKtmRuleCopy(c = KTM_RULE_CONSTANTS) {
  return {
    // 個別案内（onboardingProcessor.ts）用の短い帯・繰り上げ・保護説明
    onboardingTierLines: [
      `🍀 帯分けは最高レーンMMR ${c.TIER_BOUNDARY_MMR} 基準です（ソロランク名や総合MMRと一致しない場合があります）`,
      `・初期設定は「${c.DEFAULT_UPGRADE_LABEL}」です。${c.NEVER_UPGRADE_LABEL}にしたい場合はマイページで変更できます`,
      `・合同卓の日は上位帯と混ざります。対面保護はMMR差${c.LANE_PROTECT_MMR_DIFF}以内が目安です（構成次第で残る場合があります）`,
    ],

    // Bot welcomeメッセージ（embeds.js getWelcomeContent）用
    botWelcomeRuleLine:
      `・帯分けは最高レーンMMR ${c.TIER_BOUNDARY_MMR} 基準、初期設定は「${c.DEFAULT_UPGRADE_LABEL}」です（${c.NEVER_UPGRADE_LABEL}はマイページで変更可）。`,

    // Bot 募集カードフッター（embeds.js PERIODIC_FOOTER_TEXT）用
    periodicFooterText:
      `⚖️ 帯分けは最高レーンMMR ${c.TIER_BOUNDARY_MMR}基準・初期設定は「${c.DEFAULT_UPGRADE_LABEL}」です | ⚠️ 開催確定後の辞退は希望レーン優先権がリセットされます`,

    // Bot 繰り上げDM（eventNotify.js）用
    upgradeDmDeclineNote:
      '・もし参加が難しい場合は辞退できます（開催確定後の辞退は希望レーン優先権が0にリセットされます）。',

    // ガイド（GuideRulesTab.tsx）①出場ルール
    guideParticipationTitle: `${c.CAPACITY_PER_LOBBY}人以上で開催・${c.ROTATION_THRESHOLD}人以上は交代制`,
    guideParticipationBody:
      `参加ボタンを押したメンバーで試合を組みます。${c.ROTATION_THRESHOLD}人以上いる場合は試合ごとの交代制（休んだ回数が多い人から優先出場）です。なお、合同卓の日は「${c.NEVER_UPGRADE_LABEL}」設定の方は出場できない場合があります。`,

    // ガイド（GuideRulesTab.tsx）②ランク差・保護
    guideTierAndProtectionBody:
      `帯分けは最高レーンMMR ${c.TIER_BOUNDARY_MMR} 基準です（ソロランク名や総合MMRと一致しない場合があります）。合同卓の日は上位帯と混ざります。「格上との対面」を🛡️守ってほしいにした場合はMMR差${c.LANE_PROTECT_MMR_DIFF}以内を目安に配慮しますが、構成次第で残る場合があります。`,

    // ガイド（GuideRulesTab.tsx）③20:00判定
    guideDecision2000Summary:
      `当日${c.DECISION_TIME_JST}に第1戦の人数・帯構成で判定します。各帯${c.CAPACITY_PER_LOBBY}人未満の場合、繰り上げ可（初期設定）のメンバーを含めて合同卓を組めるか判定します。${c.CAPACITY_PER_LOBBY}人いても「${c.NEVER_UPGRADE_LABEL}」設定者がいると合同卓が確定せず中止になる場合があります。`,

    // ガイド（GuidePortalTab.tsx）合同卓判定の正確な説明
    guidePortalCombinedLobbyNote:
      `各帯が${c.CAPACITY_PER_LOBBY}人未満の時は、初期設定「${c.DEFAULT_UPGRADE_LABEL}」のメンバーを含めて合同卓として開催できるか当日${c.DECISION_TIME_JST}に判定します（「${c.NEVER_UPGRADE_LABEL}」設定者は繰り上げ対象外）。`,
  };
}

export const KTM_RULE_COPY = Object.freeze(buildKtmRuleCopy(KTM_RULE_CONSTANTS));
