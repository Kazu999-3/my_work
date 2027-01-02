// 内戦バランサーの参加者診断（格差診断・卓分割）。2026-10-07 app/balancer/page.tsx から分離（処理は分離前と同じ）。
import { getPlayerBandMmr } from "./tierBand";

export interface GapDiagnosis {
  orphans: { player: any; gap: number; nearest: number; mmr: number }[];
  spread: number;
}

/**
 * 格差診断: 参加中（見学固定を除く）メンバーを最高レーンMMR順に2人ずつペアにし、「近い実力の相手がいない人」を検出する。
 * チーム全体のMMR幅より「レーン対面の格差」が体験に効くため、対面を組めない外れ値を警告する。
 * 2027-01-02: 見学固定（is_spectator_fixed）を除外し、帯分け基準と揃えて最高レーンMMR（getPlayerBandMmr）で比較するよう是正。
 */
export function diagnoseMmrGaps(players: any[], GAP_THRESHOLD: number): GapDiagnosis | null {
  const act = (players || []).filter((p: any) => p?.is_active && !p?.is_spectator_fixed);
  if (act.length < 10) return null;
  const sorted = [...act].sort((a: any, b: any) => getPlayerBandMmr(b) - getPlayerBandMmr(a));
  const orphans: { player: any; gap: number; nearest: number; mmr: number }[] = [];
  for (let i = 0; i < sorted.length; i += 2) {
    const a = sorted[i], b = sorted[i + 1];
    if (!b) break; // 奇数余りは観戦候補なのでスキップ
    const aMmr = getPlayerBandMmr(a);
    const bMmr = getPlayerBandMmr(b);
    const gap = aMmr - bMmr;
    if (gap > GAP_THRESHOLD) {
      // ペアの相手と離れすぎ＝この2人のどちらかが浮いている。上側を外れ値として報告
      orphans.push({ player: a, gap, nearest: bMmr, mmr: aMmr });
    }
  }
  return orphans.length > 0
    ? { orphans, spread: getPlayerBandMmr(sorted[0]) - getPlayerBandMmr(sorted[sorted.length - 1]) }
    : null;
}

/**
 * 卓分割: 参加者が20人以上のとき、代表MMR順で「上位卓/下位卓」に自動分割する。
 * 卓分け=代表MMR(ktm_players.mmr)、卓の中のチーム分け=レーン別MMR、という役割分担。
 * 20人超の場合は上位10名（上位卓）と最下位10名（初中級卓）を確実に抽出し、中間層を待機枠（観戦・次戦交代候補）とする。
 */
export function splitTables(players: any[]) {
  const act = players.filter((p: any) => p.is_active);
  if (act.length < 20) return null;
  const sorted = [...act].sort((a: any, b: any) => (b.mmr || 1200) - (a.mmr || 1200));
  // 上位10名と最下位10名を確実に抽出
  const upper = sorted.slice(0, 10);
  const lower = sorted.slice(sorted.length - 10);
  // どちらにも入らなかった中間層は待機・観戦枠（20名ピッタリ時は0名）
  const spectators = sorted.slice(10, sorted.length - 10);
  return {
    upper: { label: '上位卓', members: upper, ids: upper.map((p: any) => p.id) },
    lower: { label: '下位卓', members: lower, ids: lower.map((p: any) => p.id) },
    spectators: { label: '待機枠', members: spectators, ids: spectators.map((p: any) => p.id) },
    total: act.length,
  };
}
