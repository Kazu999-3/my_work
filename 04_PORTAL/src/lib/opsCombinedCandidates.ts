export const LANES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const;
export type Lane = (typeof LANES)[number];

export interface CandidatePlayerRow {
  discord_id?: string | null;
  name: string;
  mmr?: number | null;
  mmr_top?: number | null;
  mmr_jg?: number | null;
  mmr_mid?: number | null;
  mmr_adc?: number | null;
  mmr_sup?: number | null;
  role_preferences?: any;
  allow_lower_support?: boolean | null;
  is_active?: boolean | null;
  metadata?: any;
}

/**
 * 候補抽出用の帯判定MMR（最高レーンMMR、全レーン未設定時は代表MMR、それも無ければ null）を返す。
 */
export function getCandidateBandMmr(p: CandidatePlayerRow): number | null {
  const laneValues = [p.mmr_top, p.mmr_jg, p.mmr_mid, p.mmr_adc, p.mmr_sup]
    .map((v) => (v != null ? Number(v) : NaN))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (laneValues.length > 0) return Math.max(...laneValues);
  return p.mmr != null && Number.isFinite(Number(p.mmr)) ? Number(p.mmr) : null;
}

export interface LowerBaseCandidate {
  name: string;
  discordId: string | null;
  mmr: number;
  lanes: string[];
  upgradeLabel: string;
}

export interface LowerBaseCandidatesResult {
  shortageLanes: Lane[];
  lowParticipantCount: number;
  candidates: LowerBaseCandidate[];
}

export function normalizeLane(raw: unknown): Lane | 'ALL' | null {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'ALL' || s === 'FILL') return 'ALL';
  if (s === 'JUNGLE' || s === 'JG') return 'JG';
  if (s === 'BOT' || s === 'BOTTOM' || s === 'ADC') return 'ADC';
  if (s === 'SUPPORT' || s === 'SUP') return 'SUP';
  if (s === 'TOP' || s === 'MID' || s === 'MIDDLE') return s === 'MIDDLE' ? 'MID' : (s as Lane);
  return null;
}

export function extractPlayerLanes(rolePreferences: any): string[] {
  if (!rolePreferences || typeof rolePreferences !== 'object') return [];
  const rawList = [rolePreferences.primary, rolePreferences.secondary];
  const out: string[] = [];
  for (const r of rawList) {
    const norm = normalizeLane(r);
    if (norm && !out.includes(norm)) out.push(norm);
  }
  return out;
}

/**
 * 直近7日間の土曜募集ログから、現在の参加者（最新アクションが JOIN / PROXY_ADD）の user_id 集合を復元する。
 */
export function extractCurrentSatParticipantIds(
  logs: { recruitment_type?: string | null; user_id?: string | null; action?: string | null; created_at?: string | null }[],
  nowMs = Date.now(),
): Set<string> {
  const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
  const satLogs = (Array.isArray(logs) ? logs : [])
    .filter((r) => {
      if (!r?.user_id || !r?.created_at) return false;
      const rType = String(r.recruitment_type || '').toLowerCase();
      if (rType !== 'sat' && rType !== 'periodic_sat') return false;
      const ms = new Date(r.created_at).getTime();
      return Number.isFinite(ms) && ms >= sevenDaysAgo;
    })
    .sort((a, b) => new Date(a.created_at!).getTime() - new Date(b.created_at!).getTime());

  const latestAction = new Map<string, string>();
  for (const r of satLogs) {
    const uid = String(r.user_id);
    const act = String(r.action || '').toUpperCase();
    if (act === 'JOIN' || act === 'PROXY_ADD' || act === 'LEAVE') {
      latestAction.set(uid, act);
    }
  }

  const activeIds = new Set<string>();
  for (const [uid, act] of latestAction.entries()) {
    if (act === 'JOIN' || act === 'PROXY_ADD') activeIds.add(uid);
  }
  return activeIds;
}

/**
 * 中初級参加者の希望レーンから不足レーン（2枠未満）を算出し、
 * 上位帯で不足レーン対応可能・繰り上げNGでない未参加者をMMR低い順に最大5名返す。
 */
export function computeLowerBaseCandidates(
  players: CandidatePlayerRow[],
  currentParticipantIds: Set<string>,
  tierBoundaryMmr = 1450,
  limit = 5,
): LowerBaseCandidatesResult {
  const laneCounts: Record<Lane, number> = { TOP: 0, JG: 0, MID: 0, ADC: 0, SUP: 0 };
  let lowParticipantCount = 0;

  for (const p of players) {
    const uid = p.discord_id ? String(p.discord_id) : null;
    if (!uid || !currentParticipantIds.has(uid)) continue;
    const mmr = getCandidateBandMmr(p);
    if (mmr === null || mmr >= tierBoundaryMmr) continue;

    lowParticipantCount += 1;
    const lanes = extractPlayerLanes(p.role_preferences);
    for (const l of lanes) {
      if (l !== 'ALL' && l in laneCounts) {
        laneCounts[l as Lane] += 1;
      }
    }
  }

  const shortageLanes = LANES.filter((l) => laneCounts[l] < 2);
  if (shortageLanes.length === 0) {
    return { shortageLanes: [], lowParticipantCount, candidates: [] };
  }

  const candidates: LowerBaseCandidate[] = [];
  for (const p of players) {
    if (p.is_active === false) continue;
    const uid = p.discord_id ? String(p.discord_id) : null;
    if (uid && currentParticipantIds.has(uid)) continue;

    const mmr = getCandidateBandMmr(p);
    if (mmr === null || mmr < tierBoundaryMmr) continue;

    // 繰り上げNG除外
    if (p.allow_lower_support === false) continue;
    if (p.metadata?.tier_promotion_pref === 'never') continue;

    const lanes = extractPlayerLanes(p.role_preferences);
    const canFillShortage =
      lanes.length === 0 ||
      lanes.includes('ALL') ||
      lanes.some((l) => shortageLanes.includes(l as Lane));
    if (!canFillShortage) continue;

    candidates.push({
      name: p.name,
      discordId: uid,
      mmr,
      lanes: lanes.length > 0 ? lanes : ['未設定'],
      upgradeLabel: p.allow_lower_support === true ? '下位支援可' : '繰り上げ可(未設定)',
    });
  }

  candidates.sort((a, b) => a.mmr - b.mmr || a.name.localeCompare(b.name));

  return {
    shortageLanes,
    lowParticipantCount,
    candidates: candidates.slice(0, limit),
  };
}
