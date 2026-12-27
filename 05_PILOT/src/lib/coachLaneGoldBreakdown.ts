/**
 * SPEC 75: コーチ振り返りのレーン別ゴールド差内訳と低関与時の具体アクション。
 *
 * 背景: レーン別ゴールド差は coachPostGame が算出してAIプロンプトへ渡していたが、
 * AIが集計値（他4レーン合計）だけ書いて内訳を省略すると、保存された振り返りから
 * 「どのレーンが勝っていたか」を復元できなかった（2026-12-23グウェンJG戦）。
 * そのため内訳はAI生成文とは別に、プログラム側で決定的に本文末尾へ追記する。
 *
 * 方針:
 * - 数値はタイムライン実測のみ。取れないレーンは推測で埋めず「データなし」と明記する。
 * - 低関与の判定は既存閾値 FREE_WIN_LOW_KP_PCT（KP40%）を流用し、KP不明時は断定しない。
 * - 合流先は自分以外のレーン側（TOP側／MID側／BOT側=ADC+SUP合算、自分がJGでない場合はJG側も含む）
 *   のうち15分時点で最もリードしていた側。リードしている側が無ければアクションを追加しない。
 */

import { MATCH_CLASSIFICATION_THRESHOLDS } from './matchClassification';

export type LaneGoldRole = 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP';

export interface LaneGoldDiff {
  role: string;
  ally: string;
  enemy: string;
  diff: number;
  isMe: boolean;
}

export const LANE_GOLD_ROLE_ORDER: LaneGoldRole[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

/** 低関与とみなすKP閾値（既存の拾い勝ち低関与ガードと同一値）。 */
export const LOW_INVOLVEMENT_KP_PCT = MATCH_CLASSIFICATION_THRESHOLDS.FREE_WIN_LOW_KP_PCT;

function fmtSignedGold(v: number): string {
  const rounded = Math.round(v);
  return `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString()}G`;
}

function normalizeRole(role: string): LaneGoldRole | null {
  const u = (role || '').toUpperCase();
  if (u === 'TOP') return 'TOP';
  if (u === 'JG' || u === 'JUNGLE') return 'JG';
  if (u === 'MID' || u === 'MIDDLE') return 'MID';
  if (u === 'ADC' || u === 'BOTTOM' || u === 'BOT') return 'ADC';
  if (u === 'SUP' || u === 'UTILITY' || u === 'SUPPORT') return 'SUP';
  return null;
}

/**
 * レーン別ゴールド差を TOP/JG/MID/ADC/SUP の固定順に正規化する。
 * 同じレーンが複数ある場合（レーン対応が崩れた試合）は最初の1件だけ残す。
 * 数値でない diff は除外する。
 */
export function normalizeLaneGoldDiffs(
  laneGold: LaneGoldDiff[] | null | undefined,
): Array<LaneGoldDiff & { role: LaneGoldRole }> {
  if (!Array.isArray(laneGold)) return [];
  const byRole = new Map<LaneGoldRole, LaneGoldDiff & { role: LaneGoldRole }>();
  for (const entry of laneGold) {
    const role = normalizeRole(entry?.role);
    if (!role || byRole.has(role)) continue;
    if (typeof entry.diff !== 'number' || !Number.isFinite(entry.diff)) continue;
    byRole.set(role, { ...entry, role, diff: Math.round(entry.diff) });
  }
  return LANE_GOLD_ROLE_ORDER.filter((r) => byRole.has(r)).map((r) => byRole.get(r)!);
}

/**
 * 振り返り本文末尾へ追記するレーン別ゴールド差セクションを組み立てる。
 * 内訳が全く取れない場合も「データなし」を明記したセクションを返す
 * （どのレーンが勝っていたかを断定しないため）。
 */
export function buildLaneGoldBreakdownBlock(
  laneGold: LaneGoldDiff[] | null | undefined,
  minute: number | null | undefined,
): string {
  const normalized = normalizeLaneGoldDiffs(laneGold);
  const minuteLabel =
    typeof minute === 'number' && Number.isFinite(minute) ? `${Math.round(minute)}分時点` : '15分時点';

  if (normalized.length === 0) {
    return [
      `**${minuteLabel}のレーン別ゴールド差（実測）**`,
      '・データなし（タイムライン未取得またはレーン対応を特定できないため、どのレーンが勝っていたかは断定しません）',
    ].join('\n');
  }

  const lines = normalized.map(
    (l) => `・${l.role}: ${l.ally}${l.isMe ? '（自分）' : ''} vs ${l.enemy} ${fmtSignedGold(l.diff)}`,
  );
  const present = new Set(normalized.map((l) => l.role));
  const missing = LANE_GOLD_ROLE_ORDER.filter((r) => !present.has(r));
  if (missing.length > 0) {
    lines.push(`・${missing.join(' / ')}: データなし（レーン対応を特定できませんでした）`);
  }

  return [`**${minuteLabel}のレーン別ゴールド差（実測）**`, ...lines].join('\n');
}

export interface LowInvolvementAction {
  action: string;
  why: string;
}

interface LaneSide {
  label: string;
  roles: LaneGoldRole[];
  diff: number;
  detail: string;
}

/**
 * 自分以外のレーン側（TOP側／MID側／BOT側、自分がJGでない場合はJG側も含む）の
 * 合計ゴールド差を算出する。BOT側はADC+SUP合算（片方だけ取れた場合はその分のみで、
 * detail に内訳を明記する）。
 */
function computeOtherLaneSides(
  normalized: Array<LaneGoldDiff & { role: LaneGoldRole }>,
): LaneSide[] {
  const byRole = new Map(normalized.map((l) => [l.role, l]));
  const myRole = normalized.find((l) => l.isMe)?.role ?? null;

  const sideDefs: Array<{ label: string; roles: LaneGoldRole[] }> = [
    { label: 'TOP側', roles: ['TOP'] },
    { label: 'MID側', roles: ['MID'] },
    { label: 'BOT側', roles: ['ADC', 'SUP'] },
  ];
  if (myRole !== 'JG') {
    sideDefs.push({ label: 'JG側', roles: ['JG'] });
  }

  const sides: LaneSide[] = [];
  for (const def of sideDefs) {
    const entries = def.roles
      .map((r) => byRole.get(r))
      .filter((e): e is LaneGoldDiff & { role: LaneGoldRole } => Boolean(e) && !e!.isMe);
    if (entries.length === 0) continue;
    sides.push({
      label: def.label,
      roles: entries.map((e) => e.role),
      diff: entries.reduce((s, e) => s + e.diff, 0),
      detail: entries
        .map((e) => `${e.role} ${e.ally} vs ${e.enemy} ${fmtSignedGold(e.diff)}`)
        .join(' / '),
    });
  }
  return sides;
}

/**
 * 関与が低い試合（KP40%以下）で、15分時点でリードしているレーン側がある場合に、
 * その側への合流を次戦アクションとして返す。
 *
 * - KPが算出できない（null）場合は低関与と断定せず null。
 * - リードしている側が無い場合は合流先を断定できないため null。
 */
export function deriveLowInvolvementAction(params: {
  laneGold: LaneGoldDiff[] | null | undefined;
  minute: number | null | undefined;
  killParticipationPct: number | null | undefined;
}): LowInvolvementAction | null {
  const { laneGold, minute, killParticipationPct } = params;
  if (
    typeof killParticipationPct !== 'number' ||
    !Number.isFinite(killParticipationPct) ||
    killParticipationPct > LOW_INVOLVEMENT_KP_PCT
  ) {
    return null;
  }

  const normalized = normalizeLaneGoldDiffs(laneGold);
  if (normalized.length === 0) return null;

  const sides = computeOtherLaneSides(normalized)
    .filter((s) => s.diff > 0)
    .sort((a, b) => b.diff - a.diff);
  const best = sides[0];
  if (!best) return null;

  const minuteLabel =
    typeof minute === 'number' && Number.isFinite(minute) ? `${Math.round(minute)}分時点` : '15分時点';
  const kp = Math.round(killParticipationPct);

  return {
    action: `${best.label}に寄せて合流する（KP${kp}%）`,
    why: `${minuteLabel}で${best.label}が${fmtSignedGold(best.diff)}リード（${best.detail}）していたため、勝っている側でオブジェクト・タワーを一緒に取る`,
  };
}
