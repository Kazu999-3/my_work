import { getGroup } from "../../app/balancer/_parts/helpers";

// 内戦バランサーの参加者リストの並び替え・絞り込み。2026-10-07 app/balancer/page.tsx から分離（処理は分離前と同じ）。

/** グループ優先ソート（固定 > 通常参加 > 見学固定 > 不参加）→ 指定列 */
// ソロQランクは文字の順ではなく強さの順（以前は GOLD → PLATINUM → SILVER の文字順になっていた。2026-10-17）
const RANK_ORDER = ['UNRANKED', 'IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
// 第1希望はレーン順（TOP → JG → MID → ADC → SUP → ALL）
const LANE_ORDER = ['TOP', 'JG', 'MID', 'ADC', 'SUP', 'ALL'];

function sortValue(p: any, key: string): any {
  if (key === 'highest_rank') return RANK_ORDER.indexOf(String(p.highest_rank || 'UNRANKED').split(' ')[0].toUpperCase());
  if (key === 'primary_lane') {
    const i = LANE_ORDER.indexOf(String(p.role_preferences?.primary || 'ALL').toUpperCase());
    return i < 0 ? LANE_ORDER.length : i;
  }
  return p[key];
}

export function sortPlayers(players: any[], sortConfig: { key: string; direction: string }): any[] {
  return [...players].sort((a, b) => {
    const ga = getGroup(a), gb = getGroup(b);
    if (ga !== gb) return ga - gb;
    // 名前順は日本語の読み順に近い localeCompare で比べる（単純な文字コード順だと漢字・かな混在で探しにくい）
    if (sortConfig.key === 'name') {
      const cmp = String(a.name || a.ign || '').localeCompare(String(b.name || b.ign || ''), 'ja');
      return sortConfig.direction === 'asc' ? cmp : -cmp;
    }
    let aVal = sortValue(a, sortConfig.key);
    let bVal = sortValue(b, sortConfig.key);
    const numericKeys = ["mmr", "no", "pity", "off_role_pity", "spectator_pity", "weight", "highest_rank", "primary_lane"];
    if (numericKeys.includes(sortConfig.key)) { aVal = Number(aVal)||0; bVal = Number(bVal)||0; }
    if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
    if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
    return 0;
  });
}

/** 最近参加（直近30日以内）か。名簿APIの days_since_last_match（最終参加からの日数）で判定し、null/未定義は対象外 */
export function isRecentPlayer(p: any): boolean {
  const days = p?.days_since_last_match;
  return typeof days === 'number' && Number.isFinite(days) && days >= 0 && days <= 30;
}

/** 名前検索・希望ロール・参加状態・最近参加で絞り込む（recentOnly は状態フィルターと併用可。statusFilter='recent' でも同じ判定） */
export function filterPlayers(sortedPlayers: any[], { searchQuery, roleFilter, statusFilter, recentOnly }: { searchQuery: string; roleFilter: string | null; statusFilter: string | null; recentOnly?: boolean }): any[] {
  return sortedPlayers.filter(p => {
    if (!p) return false;
    const pName = (p.name || p.ign || '').toLowerCase();
    const prefs = p.role_preferences || { primary: 'ALL', secondary: '-' };
    if (searchQuery && !pName.includes(searchQuery.trim().toLowerCase())) {
      return false;
    }
    if (roleFilter && prefs.primary !== roleFilter) {
      return false;
    }
    if (statusFilter) {
      if (statusFilter === 'active' && (!p.is_active || p.is_spectator_fixed)) return false;
      if (statusFilter === 'spectator' && !p.is_spectator_fixed) return false;
      if (statusFilter === 'inactive' && p.is_active) return false;
      if (statusFilter === 'recent' && !isRecentPlayer(p)) return false;
    }
    if (recentOnly && !isRecentPlayer(p)) return false;
    return true;
  });
}

/**
 * 同名（表示名が重複する）プレイヤーの識別子を id → 識別子文字列 で返す。
 * 別名（riot_id / Discord名 / ign など名簿が持つもの）を優先し、なければ No. を使う。
 * 表示名と同じ別名は識別にならないので使わない。同名でない人はマップに入らない。
 */
export function duplicateNameIdentifiers(players: any[]): Map<any, string> {
  const normalize = (v: any) => String(v ?? '').trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const p of players || []) {
    const key = normalize(p?.name || p?.ign);
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const result = new Map<any, string>();
  for (const p of players || []) {
    const displayName = String(p?.name || p?.ign || '').trim();
    if (!displayName || (counts.get(normalize(displayName)) || 0) < 2) continue;
    const aliases = [p.riot_id, p.riotId, p.discord_name, p.discordName, p.discord_username, p.ign];
    const alias = aliases
      .map((v: any) => String(v ?? '').trim())
      .find((v: string) => v && normalize(v) !== normalize(displayName));
    result.set(p.id, alias || (p.no != null ? `No.${p.no}` : `ID:${p.id}`));
  }
  return result;
}
