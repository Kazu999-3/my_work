export interface ActiveMatchupState {
  my: string;
  enemy: string;
  lane: string;
  updatedAt: string;
}

const ACTIVE_MATCHUP_KEY = 'pilot_active_matchup_v1';

export function saveActiveMatchup(state: { my?: string; enemy?: string; lane?: string }): void {
  if (typeof window === 'undefined') return;
  const my = String(state.my || '').trim();
  const enemy = String(state.enemy || '').trim();
  const lane = String(state.lane || 'JUNGLE').trim() || 'JUNGLE';
  if (!my && !enemy) return;
  try {
    const payload: ActiveMatchupState = {
      my,
      enemy,
      lane,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(ACTIVE_MATCHUP_KEY, JSON.stringify(payload));
  } catch {}
}

export function loadActiveMatchup(): ActiveMatchupState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_MATCHUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.my && !parsed.enemy)) return null;
    return parsed as ActiveMatchupState;
  } catch {
    return null;
  }
}

/**
 * Ctrl+K コマンドパレットの入力文字列（1体または2体）からチャンピオン候補を解決する純粋関数。
 */
export function matchChampionToken(
  token: string,
  champions: { id: string; name: string; jpName: string }[],
  aliases: Record<string, string[]>,
): { id: string; name: string; jpName: string }[] {
  const q = token.trim().toLowerCase();
  if (!q) return [];
  const scored: { champ: { id: string; name: string; jpName: string }; score: number }[] = [];

  for (const c of champions) {
    const idL = c.id.toLowerCase();
    const nameL = c.name.toLowerCase();
    const jpL = (c.jpName || '').toLowerCase();
    const aliasList = (aliases[c.id] || []).map((a) => a.toLowerCase());

    let score = 0;
    if (idL === q || jpL === q || aliasList.includes(q)) score = 100;
    else if (idL.startsWith(q) || jpL.startsWith(q) || nameL.startsWith(q)) score = 80;
    else if (aliasList.some((a) => a.startsWith(q))) score = 70;
    else if (idL.includes(q) || jpL.includes(q) || nameL.includes(q) || aliasList.some((a) => a.includes(q))) score = 40;

    if (score > 0) scored.push({ champ: c, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.champ.jpName.localeCompare(b.champ.jpName))
    .map((x) => x.champ);
}
