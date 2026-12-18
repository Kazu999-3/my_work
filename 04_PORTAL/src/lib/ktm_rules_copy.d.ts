export declare const KTM_RULE_CONSTANTS: Readonly<{
  TIER_BOUNDARY_MMR: number;
  DEFAULT_UPGRADE_PREFERENCE: string;
  DEFAULT_UPGRADE_LABEL: string;
  NEVER_UPGRADE_LABEL: string;
  LANE_PROTECT_MMR_DIFF: number;
  DECISION_TIME_JST: string;
  CAPACITY_PER_LOBBY: number;
  ROTATION_THRESHOLD: number;
  COMBINED_BASE_UPPER_LABEL: string;
  COMBINED_BASE_LOWER_LABEL: string;
}>;

export interface KtmRuleCopy {
  onboardingTierLines: string[];
  botWelcomeRuleLine: string;
  periodicFooterText: string;
  upgradeDmDeclineNote: string;
  guideParticipationTitle: string;
  guideParticipationBody: string;
  guideTierAndProtectionBody: string;
  guideDecision2000Summary: string;
  guidePortalCombinedLobbyNote: string;
}

export declare function buildKtmRuleCopy(c?: typeof KTM_RULE_CONSTANTS): KtmRuleCopy;
export declare const KTM_RULE_COPY: Readonly<KtmRuleCopy>;
