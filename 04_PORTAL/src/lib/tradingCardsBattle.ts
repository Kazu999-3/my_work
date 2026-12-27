/**
 * KTMデジタルトレカ Phase 2 & 3 純粋ロジック
 * - 5v5 ドリームチーム編成（レーン一致ボーナス・レアリティ/Foil/調子補正）
 * - 3フェーズ 5v5 オートバトル＆実況ログ生成
 * - ファンタジーKTM（リアルカスタム試合結果からの連動スコア＆報酬計算）
 */
import type { CardRarity, PlayerCardCatalogItem } from './tradingCards';

export const DECK_ROLES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const;
export type DeckRole = (typeof DECK_ROLES)[number];

export const DAILY_BATTLE_LIMIT = 3;
export const FANTASY_MAX_PICKS = 3;

export type BattleDifficulty = 'easy' | 'normal' | 'boss';

export const BATTLE_REWARDS: Record<BattleDifficulty, { label: string; win: number; lose: number; targetPower: number }> = {
  easy: { label: '🌱 初級KTM選抜', win: 100, lose: 30, targetPower: 68 },
  normal: { label: '⚔️ 中級KTM選抜', win: 160, lose: 30, targetPower: 80 },
  boss: { label: '👑 KTM王者オールスター', win: 250, lose: 40, targetPower: 93 },
};

const RARITY_POWER_BONUS: Record<CardRarity, number> = {
  N: 0,
  R: 3,
  SR: 6,
  SSR: 10,
  UR: 15,
};

export interface DeckSlotSelection {
  playerId: number;
  playerName: string;
  rarity: CardRarity;
  isFoil: boolean;
}

export type DeckSlotsMap = Partial<Record<DeckRole, DeckSlotSelection>>;

export interface EvaluatedDeckMember {
  role: DeckRole;
  playerId: number;
  playerName: string;
  rarity: CardRarity;
  isFoil: boolean;
  roleMatched: boolean;
  atk: number;
  def: number;
  spd: number;
  power: number;
  condition: PlayerCardCatalogItem['condition'];
  signatureChamp: string | null;
}

export interface LaneMatchupResult {
  role: DeckRole;
  myPlayer: string;
  enemyPlayer: string;
  myPower: number;
  enemyPower: number;
  winner: 'MY' | 'ENEMY' | 'DRAW';
}

export interface BattleSimulationResult {
  winner: 'MY' | 'ENEMY';
  myTotalPower: number;
  enemyTotalPower: number;
  myScore: number;
  enemyScore: number;
  lanes: LaneMatchupResult[];
  phases: Array<{
    phase: '序盤（レーン戦）' | '中盤（オブジェクト戦）' | '終盤（ネクサス攻防）';
    winner: 'MY' | 'ENEMY';
    summary: string;
  }>;
  mvpName: string;
  rewardCoins: number;
}

/**
 * 1枚のカードを特定レーンに配置したときの実効戦力を算出する純粋関数。
 * - レアリティ補正（N:0 / R:+3 / SR:+6 / SSR:+10 / UR:+15）
 * - Foil補正（+4）
 * - 調子補正（🔥絶好調: ×1.08 / 💧スランプ: ×0.94）
 * - レーン一致ボーナス（得意ロール一致またはALL: ×1.10）
 */
export function evaluateDeckMember(
  role: DeckRole,
  slot: DeckSlotSelection,
  stats: PlayerCardCatalogItem | null
): EvaluatedDeckMember {
  const baseAtk = stats?.atk ?? 60;
  const baseDef = stats?.def ?? 60;
  const baseSpd = stats?.spd ?? 60;
  const mainRole = (stats?.mainRole || 'ALL').toUpperCase();
  const roleMatched = mainRole === role || mainRole === 'ALL' || (role === 'ADC' && mainRole === 'BOT');
  const condition = stats?.condition ?? 'normal';

  const rarityBonus = RARITY_POWER_BONUS[slot.rarity] ?? 0;
  const foilBonus = slot.isFoil ? 4 : 0;
  const condMult = condition === 'hot' ? 1.08 : condition === 'cold' ? 0.94 : 1.0;
  const roleMult = roleMatched ? 1.1 : 1.0;

  const atk = Math.round((baseAtk + rarityBonus + foilBonus) * condMult * roleMult);
  const def = Math.round((baseDef + rarityBonus + foilBonus) * condMult * roleMult);
  const spd = Math.round((baseSpd + rarityBonus + foilBonus) * condMult * roleMult);
  const power = Math.round((atk + def + spd) / 3);

  return {
    role,
    playerId: slot.playerId,
    playerName: slot.playerName,
    rarity: slot.rarity,
    isFoil: slot.isFoil,
    roleMatched,
    atk,
    def,
    spd,
    power,
    condition,
    signatureChamp: stats?.signatureChamp ?? null,
  };
}

/** CPU対戦相手チーム（5名）を難易度に応じて生成する */
export function buildCpuOpponentTeam(
  difficulty: BattleDifficulty,
  catalog: PlayerCardCatalogItem[],
  rng: () => number = Math.random
): EvaluatedDeckMember[] {
  const cfg = BATTLE_REWARDS[difficulty] || BATTLE_REWARDS.normal;
  const rarityByDiff: Record<BattleDifficulty, CardRarity> = {
    easy: 'N',
    normal: 'SR',
    boss: 'SSR',
  };
  const used = new Set<number>();

  return DECK_ROLES.map((role, idx) => {
    const candidates = catalog.filter((c) => !used.has(c.playerId) && (c.mainRole === role || c.mainRole === 'ALL'));
    const fallback = catalog.filter((c) => !used.has(c.playerId));
    const pool = candidates.length > 0 ? candidates : fallback;
    const picked = pool.length > 0 ? pool[Math.floor(rng() * pool.length)] : null;
    if (picked) used.add(picked.playerId);

    const spread = Math.round((rng() - 0.5) * 10);
    const power = Math.max(45, Math.min(115, cfg.targetPower + spread));
    return {
      role,
      playerId: picked?.playerId ?? -(idx + 1),
      playerName: picked?.playerName ?? `CPU ${role}`,
      rarity: rarityByDiff[difficulty],
      isFoil: difficulty === 'boss',
      roleMatched: true,
      atk: power + Math.round((rng() - 0.5) * 6),
      def: power + Math.round((rng() - 0.5) * 6),
      spd: power + Math.round((rng() - 0.5) * 6),
      power,
      condition: 'normal',
      signatureChamp: picked?.signatureChamp ?? null,
    };
  });
}

/**
 * 5v5 オートバトルを実行し、3フェーズ実況ハイライトログと勝敗・報酬を返す純粋関数。
 */
export function simulateDreamTeamBattle(
  myTeam: EvaluatedDeckMember[],
  enemyTeam: EvaluatedDeckMember[],
  difficulty: BattleDifficulty,
  rng: () => number = Math.random
): BattleSimulationResult {
  const myByRole = new Map(myTeam.map((m) => [m.role, m]));
  const enemyByRole = new Map(enemyTeam.map((m) => [m.role, m]));

  const lanes: LaneMatchupResult[] = DECK_ROLES.map((role) => {
    const my = myByRole.get(role)!;
    const en = enemyByRole.get(role)!;
    const myRoll = my.power + (rng() - 0.5) * 12;
    const enRoll = en.power + (rng() - 0.5) * 12;
    const winner = myRoll > enRoll + 1 ? 'MY' : enRoll > myRoll + 1 ? 'ENEMY' : 'DRAW';
    return {
      role,
      myPlayer: my.playerName,
      enemyPlayer: en.playerName,
      myPower: my.power,
      enemyPower: en.power,
      winner,
    };
  });

  const sum = (arr: EvaluatedDeckMember[], key: 'atk' | 'def' | 'spd' | 'power') =>
    arr.reduce((acc, m) => acc + m[key], 0);

  const myTotalPower = sum(myTeam, 'power');
  const enemyTotalPower = sum(enemyTeam, 'power');

  // 3フェーズ判定: 序盤=SPD重視、中盤=ATK+SPD、終盤=ATK+DEF
  const laneWinsMy = lanes.filter((l) => l.winner === 'MY').length;
  const laneWinsEn = lanes.filter((l) => l.winner === 'ENEMY').length;

  const p1My = sum(myTeam, 'spd') * 1.05 + laneWinsMy * 18 + (rng() - 0.5) * 35;
  const p1En = sum(enemyTeam, 'spd') * 1.05 + laneWinsEn * 18 + (rng() - 0.5) * 35;
  const p1Win: 'MY' | 'ENEMY' = p1My >= p1En ? 'MY' : 'ENEMY';

  const p2My = (sum(myTeam, 'atk') + sum(myTeam, 'spd')) * 0.55 + (rng() - 0.5) * 40;
  const p2En = (sum(enemyTeam, 'atk') + sum(enemyTeam, 'spd')) * 0.55 + (rng() - 0.5) * 40;
  const p2Win: 'MY' | 'ENEMY' = p2My >= p2En ? 'MY' : 'ENEMY';

  const p3My = (sum(myTeam, 'atk') + sum(myTeam, 'def')) * 0.55 + (rng() - 0.5) * 45;
  const p3En = (sum(enemyTeam, 'atk') + sum(enemyTeam, 'def')) * 0.55 + (rng() - 0.5) * 45;
  const p3Win: 'MY' | 'ENEMY' = p3My >= p3En ? 'MY' : 'ENEMY';

  const myScore = (p1Win === 'MY' ? 1 : 0) + (p2Win === 'MY' ? 1 : 0) + (p3Win === 'MY' ? 1 : 0);
  const enemyScore = 3 - myScore;
  const winner: 'MY' | 'ENEMY' = myScore >= 2 ? 'MY' : 'ENEMY';

  const bestMy = [...myTeam].sort((a, b) => b.power - a.power)[0];
  const bestEn = [...enemyTeam].sort((a, b) => b.power - a.power)[0];
  const jgMy = myByRole.get('JG') || bestMy;
  const adcMy = myByRole.get('ADC') || bestMy;

  const phases: BattleSimulationResult['phases'] = [
    {
      phase: '序盤（レーン戦）',
      winner: p1Win,
      summary:
        p1Win === 'MY'
          ? `${jgMy.playerName}の序盤ガンクが刺さり、レーン主導権（${laneWinsMy}レーン優位）を掌握！`
          : `敵の序盤テンポに押され、タワープレートと主導権を先行された…`,
    },
    {
      phase: '中盤（オブジェクト戦）',
      winner: p2Win,
      summary:
        p2Win === 'MY'
          ? `${bestMy.playerName}を中心にドラゴンファイトを制圧！ゴールド差を一気に広げた！`
          : `敵${bestEn.playerName}のエンゲージを許し、中盤のオブジェクトを奪われた。`,
    },
    {
      phase: '終盤（ネクサス攻防）',
      winner: p3Win,
      summary:
        p3Win === 'MY'
          ? `バロン前の決定打で${adcMy.playerName}が火力を出し切り、そのままネクサスを破壊！`
          : `最終集団戦でわずかに押し切られ、敵にバロンからエンドを許した。`,
    },
  ];

  const rewardCfg = BATTLE_REWARDS[difficulty] || BATTLE_REWARDS.normal;
  const rewardCoins = winner === 'MY' ? rewardCfg.win : rewardCfg.lose;

  return {
    winner,
    myTotalPower,
    enemyTotalPower,
    myScore,
    enemyScore,
    lanes,
    phases,
    mvpName: winner === 'MY' ? bestMy.playerName : bestEn.playerName,
    rewardCoins,
  };
}

export interface FantasyMatchParticipantRow {
  player_name: string;
  mmr_delta: number | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  damage_dealt: number | null;
}

export interface FantasySettlementBreakdown {
  playerName: string;
  played: boolean;
  won: boolean;
  highKda: boolean;
  topDamage: boolean;
  coins: number;
}

/**
 * ファンタジーKTM: リアルカスタム試合参加者一覧から、エントリー選手の報酬を純粋計算する。
 * - 試合勝利: +100コイン
 * - 高KDA（KDA 4.0以上）: +80コイン
 * - 試合内トップダメージ: +120コイン
 */
export function evaluateFantasySettlement(
  pickedPlayerNames: string[],
  matchParticipants: FantasyMatchParticipantRow[]
): { totalCoins: number; breakdown: FantasySettlementBreakdown[] } {
  const maxDamage = matchParticipants.reduce(
    (max, r) => (typeof r.damage_dealt === 'number' && r.damage_dealt > max ? r.damage_dealt : max),
    0
  );
  const byName = new Map<string, FantasyMatchParticipantRow>();
  for (const row of matchParticipants) {
    const key = String(row.player_name || '').trim().toLowerCase();
    if (key) byName.set(key, row);
  }

  let totalCoins = 0;
  const breakdown: FantasySettlementBreakdown[] = pickedPlayerNames.map((name) => {
    const row = byName.get(name.trim().toLowerCase());
    if (!row) {
      return { playerName: name, played: false, won: false, highKda: false, topDamage: false, coins: 0 };
    }
    const won = typeof row.mmr_delta === 'number' && row.mmr_delta > 0;
    const hasKda = row.kills != null && row.deaths != null && row.assists != null;
    const kda = hasKda ? (row.kills! + row.assists!) / Math.max(1, row.deaths!) : 0;
    const highKda = hasKda && kda >= 4.0;
    const topDamage = maxDamage > 0 && row.damage_dealt === maxDamage;

    const coins = (won ? 100 : 0) + (highKda ? 80 : 0) + (topDamage ? 120 : 0);
    totalCoins += coins;
    return { playerName: name, played: true, won, highKda, topDamage, coins };
  });

  return { totalCoins, breakdown };
}
