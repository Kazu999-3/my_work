/**
 * オーバーレイ（/overlay）向けミッション1行連携基盤
 * 優先順位: KnowledgeCard.actionTrigger > coach_missions.action_rule > nextMatchRule.actionRule
 * いずれも存在しない場合は null を返す（出さない勇気）。
 */

import type { KnowledgeCard } from './knowledgeCard';
import type { NextMatchRule } from './nextMatchRule';

export interface OverlayMissionSource {
  // SPEC 62 §5.2: 軽量取得（actionTriggerのみ）でも渡せるよう Pick に緩める
  pinnedCard?: Pick<KnowledgeCard, 'actionTrigger'> | null;
  missionActionRule?: string | null;
  nextRule?: NextMatchRule | null;
}

const MAX_OVERLAY_LINE_CHARS = 60;

export function buildOverlayMissionLine(source: OverlayMissionSource): string | null {
  const raw =
    source.pinnedCard?.actionTrigger?.trim() ||
    source.missionActionRule?.trim() ||
    source.nextRule?.actionRule?.trim() ||
    '';

  if (!raw) return null;
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= MAX_OVERLAY_LINE_CHARS) return singleLine;
  return `${singleLine.slice(0, MAX_OVERLAY_LINE_CHARS - 1)}…`;
}
