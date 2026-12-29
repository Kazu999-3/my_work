/**
 * Sovereign HUD v3.0 - チャンピオンピック時 ドラフトアドバイス純粋エンジン
 *
 * 味方・敵のピック状況から:
 * 1) 味方構成バランス診断（AD/AP比率、前衛・エンゲージ・CCの有無）
 * 2) 対面カウンター評価（Lolalytics実測勝率 + 敵構成特性への有利不利）
 * 3) 味方シナジー評価（ノックアップ連携、AOEコンボ、属性補完、前衛補完、キャッチ連携）
 * を統合スコアリングし、自分のプールから上位推奨ピック候補を理由付きで返す。
 */

import { MY_POOL_CHAMPIONS } from './mypoolCounters';
import { normalizeChampionName } from './championNames';

export type DamageProfile = 'AD' | 'AP' | 'HYBRID';

export type ChampTag =
  | 'frontline'
  | 'engage'
  | 'knockup'
  | 'aoe_combo'
  | 'hard_cc'
  | 'anti_tank'
  | 'anti_dive'
  | 'pick_catch'
  | 'immobile_carry'
  | 'dive_assassin'
  | 'tank_bruiser'
  | 'yasuo_synergy';

export interface ChampDraftProfile {
  id: string;
  jpName: string;
  damage: DamageProfile;
  roles: Array<'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP'>;
  tags: ChampTag[];
  /** 特に有利を取れる敵チャンピオンID */
  strongAgainst?: string[];
  /** 特に苦手な敵チャンピオンID */
  weakAgainst?: string[];
  /** 特に相性が良い味方チャンピオンID */
  synergyWith?: string[];
}

export interface OpggLaneMetaEntry {
  championName: string;
  winRate?: number;
  pickRate?: number;
  banRate?: number;
  tier?: string;
  tierNum?: number;
  rank?: number;
}

export interface BanRecommendation {
  championId: string;
  jpName: string;
  score: number;
  tierLabel: string;
  winRate: number | null;
  banRate: number | null;
  reason: string;
}

export interface DraftInput {
  myRole?: string | null;
  allyChampions: string[];
  enemyChampions: string[];
  bannedChampions?: string[];
  poolChampions?: string[];
  /** 任意: 候補ID -> 敵ID -> 勝率(%) の実測マップ */
  counterWinRates?: Record<string, Record<string, number>>;
  /** 任意: 候補ID -> 敵ID -> matchup_sentinel 対策メモ1行 */
  matchupMemos?: Record<string, Record<string, string>>;
  /** 任意: 対象ロールの最新メタ辞書（Lolalytics優先 / OP.GGフォールバック） */
  laneMeta?: Record<string, OpggLaneMetaEntry> | null;
  /** 任意: メタデータ出典名（例: 'Lolalytics' | 'OP.GG'） */
  metaSource?: string | null;
}

export interface TeamCompDiagnosis {
  adCount: number;
  apCount: number;
  hasFrontline: boolean;
  hasEngage: boolean;
  hasHardCc: boolean;
  warnings: string[];
  summary: string;
}

export interface DraftCandidateRecommendation {
  championId: string;
  jpName: string;
  score: number;
  tier: 'S' | 'A' | 'B';
  damage: DamageProfile;
  counterReasons: string[];
  synergyReasons: string[];
  caution: string | null;
  matchupMemo: string | null;
}

export interface DraftAdviceResult {
  myRole: string;
  metaSource: string;
  diagnosis: TeamCompDiagnosis;
  recommendations: DraftCandidateRecommendation[];
  banRecommendations: BanRecommendation[];
}

/** 主要チャンピオンの特性プロファイル辞書（主力プール＋頻出対面・味方） */
export const CHAMP_DRAFT_PROFILES: Record<string, ChampDraftProfile> = {
  // === 主力JGプール ===
  JarvanIV: {
    id: 'JarvanIV',
    jpName: 'ジャーヴァンIV',
    damage: 'AD',
    roles: ['JUNGLE', 'TOP'],
    tags: ['frontline', 'engage', 'knockup', 'aoe_combo', 'hard_cc', 'pick_catch'],
    strongAgainst: ['Jinx', 'KogMaw', 'Ashe', 'Varus', 'Orianna', 'Syndra', 'Lux', 'Xerath', 'Brand', 'Karthus', 'Zyra'],
    weakAgainst: ['Kindred', 'Graves', 'Poppy', 'Trundle', 'Vayne', 'Ezreal'],
    synergyWith: ['Yasuo', 'Orianna', 'MissFortune', 'Rumble', 'Galio', 'Viktor', 'Ahri', 'Lux', 'Zyra'],
  },
  MonkeyKing: {
    id: 'MonkeyKing',
    jpName: 'ウーコン',
    damage: 'AD',
    roles: ['JUNGLE', 'TOP'],
    tags: ['frontline', 'engage', 'knockup', 'aoe_combo', 'hard_cc', 'anti_dive'],
    strongAgainst: ['LeeSin', 'Viego', 'Khazix', 'Graves', 'Zed', 'Talon', 'Jinx', 'Caitlyn', 'Yasuo'],
    weakAgainst: ['Lillia', 'Mordekaiser', 'Rumble', 'Poppy', 'Sylas', 'Fiddlesticks'],
    synergyWith: ['Yasuo', 'Orianna', 'MissFortune', 'Rumble', 'Samira', 'Ahri', 'Syndra'],
  },
  Vi: {
    id: 'Vi',
    jpName: 'ヴァイ',
    damage: 'AD',
    roles: ['JUNGLE'],
    tags: ['frontline', 'engage', 'knockup', 'hard_cc', 'pick_catch'],
    strongAgainst: ['Zeri', 'Kaisa', 'Ahri', 'LeBlanc', 'Katarina', 'Jinx', 'Akali', 'MasterYi'],
    weakAgainst: ['Morgana', 'Kindred', 'Trundle', 'Poppy', 'Olaf', 'Nocturne'],
    synergyWith: ['Yasuo', 'Ahri', 'Orianna', 'Syndra', 'Kaisa', 'Galio', 'Lux'],
  },
  Lillia: {
    id: 'Lillia',
    jpName: 'リリア',
    damage: 'AP',
    roles: ['JUNGLE', 'TOP'],
    tags: ['aoe_combo', 'anti_tank', 'hard_cc'],
    strongAgainst: ['Sejuani', 'Amumu', 'Maokai', 'Sion', 'Ornn', 'DrMundo', 'Mordekaiser', 'MonkeyKing', 'Darius', 'Volibear'],
    weakAgainst: ['Kindred', 'MasterYi', 'JarvanIV', 'Vi', 'Nocturne', 'Khazix'],
    synergyWith: ['MissFortune', 'Rumble', 'Jhin', 'Ornn', 'Leona', 'Nautilus', 'JarvanIV', 'Aatrox'],
  },
  Zyra: {
    id: 'Zyra',
    jpName: 'ザイラ',
    damage: 'AP',
    roles: ['JUNGLE', 'SUP'],
    tags: ['aoe_combo', 'anti_tank', 'anti_dive', 'hard_cc'],
    strongAgainst: ['Leona', 'Nautilus', 'Thresh', 'Alistar', 'Amumu', 'Sejuani', 'Darius', 'Mordekaiser', 'Volibear'],
    weakAgainst: ['Khazix', 'Nocturne', 'Rengar', 'Zed', 'Fizz', 'JarvanIV', 'Vi'],
    synergyWith: ['Jhin', 'Ashe', 'Varus', 'Caitlyn', 'MissFortune', 'JarvanIV', 'Ornn', 'Malphite'],
  },
  Shyvana: {
    id: 'Shyvana',
    jpName: 'シヴァーナ',
    damage: 'AP',
    roles: ['JUNGLE'],
    tags: ['aoe_combo', 'anti_tank'],
    strongAgainst: ['Amumu', 'Sejuani', 'Karthus', 'Fiddlesticks', 'Maokai'],
    weakAgainst: ['LeeSin', 'Elise', 'Kindred', 'Graves', 'Khazix', 'XinZhao'],
    synergyWith: ['Leona', 'Nautilus', 'Ornn', 'Malphite', 'Orianna', 'Galio'],
  },
  // === サブ・汎用プール＆頻出チャンプ ===
  Amumu: {
    id: 'Amumu',
    jpName: 'アムム',
    damage: 'AP',
    roles: ['JUNGLE', 'SUP'],
    tags: ['frontline', 'engage', 'aoe_combo', 'hard_cc'],
    strongAgainst: ['MasterYi', 'Yasuo', 'Yone', 'Samira', 'Katarina'],
    weakAgainst: ['Lillia', 'Mordekaiser', 'Trundle', 'Olaf', 'Morgana'],
    synergyWith: ['MissFortune', 'Rumble', 'Orianna', 'Katarina', 'Samira', 'Brand'],
  },
  XinZhao: {
    id: 'XinZhao',
    jpName: 'シン・ジャオ',
    damage: 'AD',
    roles: ['JUNGLE'],
    tags: ['frontline', 'engage', 'knockup', 'pick_catch'],
    strongAgainst: ['Shyvana', 'Karthus', 'Lillia', 'Jinx', 'Lux'],
    weakAgainst: ['Jax', 'Trundle', 'Rammus', 'Poppy', 'Volibear'],
    synergyWith: ['Yasuo', 'Orianna', 'Ahri', 'Galio'],
  },
  Nocturne: {
    id: 'Nocturne',
    jpName: 'ノクターン',
    damage: 'AD',
    roles: ['JUNGLE'],
    tags: ['engage', 'pick_catch', 'dive_assassin'],
    strongAgainst: ['Zyra', 'Jinx', 'Lux', 'Xerath', 'Lillia', 'Karthus'],
    weakAgainst: ['Rammus', 'Trundle', 'Poppy', 'Jax', 'Fiddlesticks'],
    synergyWith: ['Orianna', 'Galio', 'Shen', 'TwistedFate', 'Ahri'],
  },
  Viego: {
    id: 'Viego',
    jpName: 'ヴィエゴ',
    damage: 'AD',
    roles: ['JUNGLE'],
    tags: ['pick_catch', 'dive_assassin'],
    strongAgainst: ['Karthus', 'Nidalee', 'Shyvana'],
    weakAgainst: ['Rammus', 'MonkeyKing', 'Poppy', 'Kindred'],
    synergyWith: ['Leona', 'Nautilus', 'Lissandra', 'Ahri', 'Galio'],
  },
  // === 頻出レーナー（診断＆シナジー/カウンター判定用） ===
  Yasuo: { id: 'Yasuo', jpName: 'ヤスオ', damage: 'AD', roles: ['MID', 'TOP', 'ADC'], tags: ['yasuo_synergy', 'knockup', 'dive_assassin'] },
  Yone: { id: 'Yone', jpName: 'ヨネ', damage: 'AD', roles: ['MID', 'TOP'], tags: ['engage', 'knockup', 'aoe_combo', 'dive_assassin'] },
  Orianna: { id: 'Orianna', jpName: 'オリアナ', damage: 'AP', roles: ['MID'], tags: ['aoe_combo', 'immobile_carry'] },
  Ahri: { id: 'Ahri', jpName: 'アーリ', damage: 'AP', roles: ['MID'], tags: ['pick_catch', 'hard_cc'] },
  Syndra: { id: 'Syndra', jpName: 'シンドラ', damage: 'AP', roles: ['MID'], tags: ['pick_catch', 'immobile_carry'] },
  Lux: { id: 'Lux', jpName: 'ラックス', damage: 'AP', roles: ['MID', 'SUP'], tags: ['pick_catch', 'immobile_carry'] },
  Galio: { id: 'Galio', jpName: 'ガリオ', damage: 'AP', roles: ['MID', 'SUP'], tags: ['frontline', 'engage', 'aoe_combo', 'hard_cc'] },
  Zed: { id: 'Zed', jpName: 'ゼド', damage: 'AD', roles: ['MID'], tags: ['dive_assassin'] },
  Talon: { id: 'Talon', jpName: 'タロン', damage: 'AD', roles: ['MID', 'JUNGLE'], tags: ['dive_assassin'] },
  Akali: { id: 'Akali', jpName: 'アカリ', damage: 'AP', roles: ['MID', 'TOP'], tags: ['dive_assassin'] },
  Katarina: { id: 'Katarina', jpName: 'カタリナ', damage: 'AP', roles: ['MID'], tags: ['aoe_combo', 'dive_assassin'] },
  Viktor: { id: 'Viktor', jpName: 'ビクター', damage: 'AP', roles: ['MID'], tags: ['aoe_combo', 'immobile_carry'] },
  Aatrox: { id: 'Aatrox', jpName: 'エイトロックス', damage: 'AD', roles: ['TOP'], tags: ['frontline', 'tank_bruiser', 'knockup'] },
  Darius: { id: 'Darius', jpName: 'ダリウス', damage: 'AD', roles: ['TOP'], tags: ['frontline', 'tank_bruiser'] },
  Ornn: { id: 'Ornn', jpName: 'オーン', damage: 'AP', roles: ['TOP'], tags: ['frontline', 'engage', 'knockup', 'aoe_combo', 'hard_cc', 'tank_bruiser'] },
  Malphite: { id: 'Malphite', jpName: 'マルファイト', damage: 'AP', roles: ['TOP'], tags: ['frontline', 'engage', 'knockup', 'aoe_combo', 'tank_bruiser'] },
  Sion: { id: 'Sion', jpName: 'サイオン', damage: 'AD', roles: ['TOP'], tags: ['frontline', 'engage', 'knockup', 'tank_bruiser'] },
  Rumble: { id: 'Rumble', jpName: 'ランブル', damage: 'AP', roles: ['TOP', 'MID'], tags: ['aoe_combo'] },
  Mordekaiser: { id: 'Mordekaiser', jpName: 'モルデカイザー', damage: 'AP', roles: ['TOP'], tags: ['frontline', 'tank_bruiser'] },
  Jax: { id: 'Jax', jpName: 'ジャックス', damage: 'HYBRID', roles: ['TOP', 'JUNGLE'], tags: ['frontline', 'tank_bruiser'] },
  Fiora: { id: 'Fiora', jpName: 'フィオラ', damage: 'AD', roles: ['TOP'], tags: ['tank_bruiser'] },
  Garen: { id: 'Garen', jpName: 'ガレン', damage: 'AD', roles: ['TOP'], tags: ['frontline', 'tank_bruiser'] },
  DrMundo: { id: 'DrMundo', jpName: 'ドクター・ムンド', damage: 'AD', roles: ['TOP', 'JUNGLE'], tags: ['frontline', 'tank_bruiser'] },
  Jinx: { id: 'Jinx', jpName: 'ジンクス', damage: 'AD', roles: ['ADC'], tags: ['immobile_carry'] },
  MissFortune: { id: 'MissFortune', jpName: 'ミス・フォーチュン', damage: 'AD', roles: ['ADC'], tags: ['aoe_combo', 'immobile_carry'] },
  Jhin: { id: 'Jhin', jpName: 'ジン', damage: 'AD', roles: ['ADC'], tags: ['pick_catch', 'immobile_carry'] },
  Ashe: { id: 'Ashe', jpName: 'アッシュ', damage: 'AD', roles: ['ADC', 'SUP'], tags: ['engage', 'pick_catch', 'hard_cc', 'immobile_carry'] },
  Caitlyn: { id: 'Caitlyn', jpName: 'ケイトリン', damage: 'AD', roles: ['ADC'], tags: ['immobile_carry'] },
  Kaisa: { id: 'Kaisa', jpName: 'カイ＝サ', damage: 'HYBRID', roles: ['ADC'], tags: ['dive_assassin'] },
  Ezreal: { id: 'Ezreal', jpName: 'エズリアル', damage: 'AD', roles: ['ADC'], tags: [] },
  Varus: { id: 'Varus', jpName: 'ヴァルス', damage: 'AD', roles: ['ADC'], tags: ['engage', 'hard_cc', 'immobile_carry'] },
  Samira: { id: 'Samira', jpName: 'サミーラ', damage: 'AD', roles: ['ADC'], tags: ['aoe_combo', 'dive_assassin'] },
  Leona: { id: 'Leona', jpName: 'レオナ', damage: 'AP', roles: ['SUP'], tags: ['frontline', 'engage', 'hard_cc', 'tank_bruiser'] },
  Nautilus: { id: 'Nautilus', jpName: 'ノーチラス', damage: 'AP', roles: ['SUP'], tags: ['frontline', 'engage', 'knockup', 'hard_cc', 'tank_bruiser'] },
  Thresh: { id: 'Thresh', jpName: 'スレッシュ', damage: 'AP', roles: ['SUP'], tags: ['frontline', 'pick_catch', 'hard_cc'] },
  Alistar: { id: 'Alistar', jpName: 'アリスター', damage: 'AP', roles: ['SUP'], tags: ['frontline', 'engage', 'knockup', 'hard_cc', 'tank_bruiser'] },
  Lulu: { id: 'Lulu', jpName: 'ルル', damage: 'AP', roles: ['SUP'], tags: ['anti_dive'] },
  Nami: { id: 'Nami', jpName: 'ナミ', damage: 'AP', roles: ['SUP'], tags: ['aoe_combo', 'hard_cc'] },
  Morgana: { id: 'Morgana', jpName: 'モルガナ', damage: 'AP', roles: ['SUP', 'MID'], tags: ['anti_dive', 'pick_catch'] },
  LeeSin: { id: 'LeeSin', jpName: 'リー・シン', damage: 'AD', roles: ['JUNGLE'], tags: ['dive_assassin', 'pick_catch'] },
  Khazix: { id: 'Khazix', jpName: 'カ＝ジックス', damage: 'AD', roles: ['JUNGLE'], tags: ['dive_assassin'] },
  Graves: { id: 'Graves', jpName: 'グレイブス', damage: 'AD', roles: ['JUNGLE'], tags: [] },
  Kindred: { id: 'Kindred', jpName: 'キンドレッド', damage: 'AD', roles: ['JUNGLE'], tags: ['anti_dive'] },
  Sejuani: { id: 'Sejuani', jpName: 'セジュアニ', damage: 'AP', roles: ['JUNGLE'], tags: ['frontline', 'engage', 'hard_cc', 'tank_bruiser'] },
  Maokai: { id: 'Maokai', jpName: 'マオカイ', damage: 'AP', roles: ['JUNGLE', 'SUP', 'TOP'], tags: ['frontline', 'engage', 'hard_cc', 'tank_bruiser'] },
  MasterYi: { id: 'MasterYi', jpName: 'マスター・イー', damage: 'AD', roles: ['JUNGLE'], tags: ['dive_assassin'] },
  Poppy: { id: 'Poppy', jpName: 'ポッピー', damage: 'AD', roles: ['JUNGLE', 'TOP', 'SUP'], tags: ['frontline', 'anti_dive', 'tank_bruiser'] },
  Trundle: { id: 'Trundle', jpName: 'トランドル', damage: 'AD', roles: ['JUNGLE', 'TOP'], tags: ['frontline', 'anti_tank', 'tank_bruiser'] },
  Volibear: { id: 'Volibear', jpName: 'ボリベア', damage: 'HYBRID', roles: ['JUNGLE', 'TOP'], tags: ['frontline', 'engage', 'tank_bruiser'] },
};

function resolveCanonicalId(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (CHAMP_DRAFT_PROFILES[s]) return s;
  const norm = normalizeChampionName(s);
  if (norm && CHAMP_DRAFT_PROFILES[norm]) return norm;
  const lower = (norm || s).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (lower === 'wukong') return 'MonkeyKing';
  for (const key of Object.keys(CHAMP_DRAFT_PROFILES)) {
    if (key.toLowerCase() === lower) return key;
  }
  return norm || s;
}

function getProfile(raw: string): ChampDraftProfile | null {
  const id = resolveCanonicalId(raw);
  return CHAMP_DRAFT_PROFILES[id] || null;
}

/**
 * 1. 味方構成バランス診断（AD/AP比率、前衛、エンゲージ、ハードCC）
 */
export function analyzeTeamComposition(allyChampions: string[]): TeamCompDiagnosis {
  const profiles = allyChampions
    .map((c) => getProfile(c))
    .filter((p): p is ChampDraftProfile => p !== null);

  let adCount = 0;
  let apCount = 0;
  for (const p of profiles) {
    if (p.damage === 'AD') adCount += 1;
    else if (p.damage === 'AP') apCount += 1;
    else {
      adCount += 0.5;
      apCount += 0.5;
    }
  }

  const hasFrontline = profiles.some((p) => p.tags.includes('frontline'));
  const hasEngage = profiles.some((p) => p.tags.includes('engage'));
  const hasHardCc = profiles.some((p) => p.tags.includes('hard_cc'));

  const warnings: string[] = [];
  if (profiles.length >= 2) {
    if (apCount === 0 && adCount >= 2) warnings.push('AP不足（全員AD寄り）');
    if (adCount === 0 && apCount >= 2) warnings.push('AD不足（全員AP寄り）');
    if (!hasFrontline) warnings.push('前衛・タンク不足');
    if (!hasEngage) warnings.push('エンゲージ手段不足');
    if (!hasHardCc) warnings.push('確定CC不足');
  }

  const summary =
    profiles.length === 0
      ? 'ピック情報待機中'
      : `AD ${Math.round(adCount)} / AP ${Math.round(apCount)}${hasFrontline ? '・前衛あり' : '・前衛なし'}${hasEngage ? '・開戦可' : ''}`;

  return {
    adCount: Math.round(adCount),
    apCount: Math.round(apCount),
    hasFrontline,
    hasEngage,
    hasHardCc,
    warnings,
    summary,
  };
}

function normalizeRoleKey(raw?: string | null): 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUP' {
  const r = String(raw || 'JUNGLE').trim().toUpperCase();
  if (r === 'TOP') return 'TOP';
  if (r === 'JUNGLE' || r === 'JG') return 'JUNGLE';
  if (r === 'MID' || r === 'MIDDLE') return 'MID';
  if (r === 'ADC' || r === 'BOT' || r === 'BOTTOM') return 'ADC';
  if (r === 'SUP' || r === 'SUPPORT' || r === 'UTILITY') return 'SUP';
  return 'JUNGLE';
}

/**
 * 配属ロールに応じた候補プールを返す。
 * - customPool 指定時はそれを優先
 * - JUNGLE は自分の主力プール（MY_POOL_CHAMPIONS）＋サブJG
 * - TOP/MID/ADC/SUP はそのロール適正チャンピオン群を自動選出
 */
export function resolvePoolForRole(
  myRole?: string | null,
  customPool?: string[] | null,
): string[] {
  if (Array.isArray(customPool) && customPool.length > 0) {
    return customPool.map(resolveCanonicalId).filter(Boolean);
  }
  const role = normalizeRoleKey(myRole);
  if (role === 'JUNGLE') {
    return MY_POOL_CHAMPIONS.map((c) => c.id);
  }
  return Object.values(CHAMP_DRAFT_PROFILES)
    .filter((p) => p.roles.includes(role))
    .map((p) => p.id);
}

/**
 * Lolalytics `ep=tier` API レスポンスから対象レーンのメタ辞書を抽出する純粋関数。
 */
export function parseLolalyticsTierToLaneMeta(
  rawJson: unknown,
  lolalyticsLane: string,
  champIdByNumericKey: Map<number, string>,
): Record<string, OpggLaneMetaEntry> {
  const result: Record<string, OpggLaneMetaEntry> = {};
  if (!rawJson || typeof rawJson !== 'object') return result;
  const tierMap = (rawJson as Record<string, any>).tier;
  if (!tierMap || typeof tierMap !== 'object') return result;

  for (const tierBlock of Object.values(tierMap) as any[]) {
    const cidMap = tierBlock?.lane?.[lolalyticsLane]?.cid;
    if (!cidMap || typeof cidMap !== 'object') continue;
    for (const [cidStr, info] of Object.entries(cidMap) as Array<[string, any]>) {
      const cidNum = parseInt(cidStr, 10);
      const champId = champIdByNumericKey.get(cidNum);
      if (!champId || !info || typeof info !== 'object') continue;
      const rank = typeof info.rank === 'number' ? info.rank : 99;
      const wr = typeof info.wr === 'number' ? info.wr : undefined;
      const pr = typeof info.pr === 'number' ? info.pr : undefined;
      const br = typeof info.br === 'number' ? info.br : undefined;
      const tierNum = rank <= 10 ? 1 : rank <= 22 ? 2 : rank <= 38 ? 3 : 4;
      const tierLabel = rank <= 5 ? 'S+' : rank <= 12 ? 'S' : rank <= 24 ? 'A' : 'B';

      const prev = result[champId];
      if (!prev || (prev.rank ?? 999) > rank) {
        result[champId] = {
          championName: champId,
          winRate: wr,
          pickRate: pr,
          banRate: br,
          tier: tierLabel,
          tierNum,
          rank,
        };
      }
    }
  }
  return result;
}

/**
 * 1.5. 現行メタ（Lolalytics / OP.GG） × 自分の主力プール天敵 からおすすめBAN候補 TOP3 を算出する。
 */
export function buildBanRecommendations(params: {
  laneMeta?: Record<string, OpggLaneMetaEntry> | null;
  poolChampions: string[];
  unavailableIds: Set<string>;
}): BanRecommendation[] {
  const { laneMeta, poolChampions, unavailableIds } = params;
  if (!laneMeta || typeof laneMeta !== 'object') return [];

  const poolSet = new Set(poolChampions);
  // 主力プール各チャンプの天敵カウント（例: Kindred が 3体の天敵なら高優先BAN）
  const counterThreatMap = new Map<string, string[]>();
  for (const pid of poolChampions) {
    const prof = CHAMP_DRAFT_PROFILES[pid];
    if (!prof?.weakAgainst) continue;
    for (const enemyId of prof.weakAgainst) {
      const list = counterThreatMap.get(enemyId) || [];
      list.push(prof.jpName);
      counterThreatMap.set(enemyId, list);
    }
  }

  const results: BanRecommendation[] = [];
  for (const [rawKey, entry] of Object.entries(laneMeta)) {
    if (!entry) continue;
    const cid = resolveCanonicalId(entry.championName || rawKey);
    if (!cid || unavailableIds.has(cid) || poolSet.has(cid)) continue;

    const winRate = typeof entry.winRate === 'number' && Number.isFinite(entry.winRate) ? entry.winRate : null;
    const pickRate = typeof entry.pickRate === 'number' && Number.isFinite(entry.pickRate) ? entry.pickRate : 0;
    const banRate = typeof entry.banRate === 'number' && Number.isFinite(entry.banRate) ? entry.banRate : null;
    const tierNum = typeof entry.tierNum === 'number' ? entry.tierNum : 3;

    // メタ強さスコア + 自プール天敵スコア
    let score = 0;
    if (tierNum === 1) score += 28;
    else if (tierNum === 2) score += 16;
    else if (tierNum === 3) score += 6;

    if (winRate !== null) score += Math.max(0, (winRate - 49.0) * 4.5);
    if (banRate !== null) score += Math.min(24, banRate * 0.8);
    score += Math.min(12, pickRate * 0.9);

    const threats = counterThreatMap.get(cid) || [];
    if (threats.length > 0) {
      score += threats.length * 14;
    }

    const prof = CHAMP_DRAFT_PROFILES[cid];
    const jpName = prof?.jpName || entry.championName || cid;
    const tierLabel = entry.tier || `Tier ${tierNum}`;

    const reasons: string[] = [];
    if (threats.length > 0) {
      reasons.push(`自プール(${threats.slice(0, 2).join('・')})天敵`);
    }
    if (tierNum <= 2) {
      reasons.push(
        `現メタ${tierLabel}${winRate !== null ? ` 勝率${winRate.toFixed(0)}%` : ''}${banRate !== null && banRate >= 8 ? ` BAN${banRate.toFixed(0)}%` : ''}`,
      );
    } else if (banRate !== null && banRate >= 10) {
      reasons.push(`高BAN率(${banRate.toFixed(0)}%)`);
    }

    results.push({
      championId: cid,
      jpName,
      score: Math.round(score),
      tierLabel,
      winRate,
      banRate,
      reason: reasons.join(' / ') || `現メタ上位(${tierLabel})`,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 3);
}

/**
 * 2. 対面カウンター × 味方シナジー × 構成補完 を統合したドラフト推奨候補（上位3体）を生成する。
 */
export function buildDraftRecommendations(input: DraftInput): DraftAdviceResult {
  const myRole = normalizeRoleKey(input.myRole);
  const allyIds = (input.allyChampions || []).map(resolveCanonicalId).filter(Boolean);
  const enemyIds = (input.enemyChampions || []).map(resolveCanonicalId).filter(Boolean);
  const unavailable = new Set<string>([
    ...allyIds,
    ...enemyIds,
    ...(input.bannedChampions || []).map(resolveCanonicalId).filter(Boolean),
  ]);

  const diagnosis = analyzeTeamComposition(allyIds);
  const enemyProfiles = enemyIds
    .map((id) => CHAMP_DRAFT_PROFILES[id])
    .filter((p): p is ChampDraftProfile => Boolean(p));
  const allyProfiles = allyIds
    .map((id) => CHAMP_DRAFT_PROFILES[id])
    .filter((p): p is ChampDraftProfile => Boolean(p));

  const rawPool = resolvePoolForRole(myRole, input.poolChampions);

  const candidates: DraftCandidateRecommendation[] = [];

  for (const candId of rawPool) {
    if (unavailable.has(candId)) continue;
    const profile = CHAMP_DRAFT_PROFILES[candId];
    if (!profile) continue;

    let score = 50;
    const counterReasons: string[] = [];
    const synergyReasons: string[] = [];
    let caution: string | null = null;
    let matchupMemo: string | null = null;

    // --- A. 対面カウンター評価 ---
    const wrMap = input.counterWinRates?.[candId] || {};
    const memoMap = input.matchupMemos?.[candId] || {};

    for (const enemyId of enemyIds) {
      const enemyProfile = CHAMP_DRAFT_PROFILES[enemyId];
      const enemyName = enemyProfile?.jpName || enemyId;

      if (!matchupMemo && memoMap[enemyId]) {
        matchupMemo = `vs ${enemyName}: ${memoMap[enemyId]}`;
      }

      // 実測勝率があれば最優先で反映
      const wr = wrMap[enemyId];
      if (typeof wr === 'number' && Number.isFinite(wr)) {
        if (wr >= 52) {
          score += 14;
          counterReasons.push(`vs ${enemyName} 強カウンター（勝率${wr.toFixed(1)}%）`);
        } else if (wr <= 47.5) {
          score -= 14;
          caution = `vs ${enemyName} 苦手対面（勝率${wr.toFixed(1)}%）`;
        }
      }

      // 構造的カウンター判定
      if (profile.strongAgainst?.includes(enemyId)) {
        score += 10;
        counterReasons.push(`vs ${enemyName} 相性有利`);
      }
      if (profile.weakAgainst?.includes(enemyId)) {
        score -= 12;
        if (!caution) caution = `vs ${enemyName} 不利対面（対策意識）`;
      }
    }

    // 敵構成全体へのカウンター特性
    const enemyTanks = enemyProfiles.filter((e) => e.tags.includes('tank_bruiser')).length;
    const enemyImmobile = enemyProfiles.filter((e) => e.tags.includes('immobile_carry'));
    const enemyDivers = enemyProfiles.filter((e) => e.tags.includes('dive_assassin'));

    if (enemyTanks >= 2 && profile.tags.includes('anti_tank')) {
      score += 12;
      counterReasons.push(`敵タンク${enemyTanks}体へ高火力（溶かし役）`);
    }
    if (enemyImmobile.length >= 2 && (profile.tags.includes('engage') || profile.tags.includes('pick_catch'))) {
      score += 10;
      counterReasons.push(`敵ベタ足（${enemyImmobile.slice(0, 2).map((e) => e.jpName).join('・')}）へ確定キャッチ`);
    }
    if (enemyDivers.length >= 2 && profile.tags.includes('anti_dive')) {
      score += 10;
      counterReasons.push(`敵ダイブ構成へのカウンター性能◎`);
    }

    // --- B. 味方シナジー評価 ---
    for (const allyId of allyIds) {
      const allyProfile = CHAMP_DRAFT_PROFILES[allyId];
      const allyName = allyProfile?.jpName || allyId;

      if (profile.synergyWith?.includes(allyId)) {
        score += 10;
        if (allyId === 'Yasuo' && profile.tags.includes('knockup')) {
          synergyReasons.push(`ヤスオRとノックアップ即連携`);
        } else if (allyProfile?.tags.includes('aoe_combo') && profile.tags.includes('aoe_combo')) {
          synergyReasons.push(`${allyName}とAOE集団戦コンボ`);
        } else {
          synergyReasons.push(`${allyName}と高シナジー連携`);
        }
      } else if (allyId === 'Yasuo' && profile.tags.includes('knockup')) {
        score += 12;
        synergyReasons.push(`ヤスオR用のノックアップ供給`);
      }
    }

    // 味方AOE持ちとのシナジー（個別リスト外でも）
    if (
      synergyReasons.length === 0 &&
      profile.tags.includes('engage') &&
      allyProfiles.some((a) => a.tags.includes('aoe_combo'))
    ) {
      score += 7;
      synergyReasons.push(`味方AOE火力を活かす開戦役`);
    }

    // --- C. 構成バランス補完 ---
    if (allyProfiles.length >= 2) {
      if (diagnosis.apCount === 0 && diagnosis.adCount >= 2 && profile.damage === 'AP') {
        score += 12;
        synergyReasons.push('味方AD偏重をAP火力で補完');
      }
      if (diagnosis.adCount === 0 && diagnosis.apCount >= 2 && profile.damage === 'AD') {
        score += 12;
        synergyReasons.push('味方AP偏重をAD火力で補完');
      }
      if (!diagnosis.hasFrontline && profile.tags.includes('frontline')) {
        score += 10;
        synergyReasons.push('不足している前衛・タンク枠を補完');
      }
      if (!diagnosis.hasEngage && profile.tags.includes('engage')) {
        score += 8;
        synergyReasons.push('エンゲージ（開戦）手段を補完');
      }
    }

    // --- D. 現行メタ（Lolalytics等）の強さ加点 ---
    const metaEntry = input.laneMeta?.[candId];
    if (metaEntry) {
      if (metaEntry.tierNum === 1) {
        score += 8;
        if (counterReasons.length < 2 && typeof metaEntry.winRate === 'number') {
          counterReasons.push(`現メタ${metaEntry.tier || 'Tier1'} (勝率${metaEntry.winRate.toFixed(1)}%)`);
        }
      } else if (metaEntry.tierNum === 2) {
        score += 4;
      }
    }

    const clampedScore = Math.max(10, Math.min(99, Math.round(score)));
    const tier: 'S' | 'A' | 'B' = clampedScore >= 72 ? 'S' : clampedScore >= 58 ? 'A' : 'B';

    candidates.push({
      championId: profile.id,
      jpName: profile.jpName,
      score: clampedScore,
      tier,
      damage: profile.damage,
      counterReasons: counterReasons.slice(0, 2),
      synergyReasons: synergyReasons.slice(0, 2),
      caution,
      matchupMemo,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  const banRecommendations = buildBanRecommendations({
    laneMeta: input.laneMeta,
    poolChampions: rawPool,
    unavailableIds: unavailable,
  });

  return {
    myRole,
    metaSource: input.metaSource || 'Lolalytics',
    diagnosis,
    recommendations: candidates.slice(0, 3),
    banRecommendations,
  };
}
