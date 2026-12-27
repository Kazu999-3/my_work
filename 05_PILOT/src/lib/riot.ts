/**
 * Riot API クライアント
 * Match-V5などからKTM用のカスタムゲームスタッツを取得する
 */

const RIOT_API_BASE_ASIA = "https://asia.api.riotgames.com";

// 429を他のエラーと区別できないと、呼び出し側は「1件失敗」として黙って握りつぶし、
// レート制限に当たった試合が二度と再試行されないまま欠落する(soloq/history-sync等)。
export class RiotRateLimitError extends Error {
  retryAfterSec: number | null;
  constructor(message: string, retryAfterSec: number | null = null) {
    super(message);
    this.name = 'RiotRateLimitError';
    this.retryAfterSec = retryAfterSec;
  }
}

export interface RateLimitRetryOptions {
  maxRetries?: number;
  maxWaitSec?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Riot API の一時的な 429 (Too Many Requests) に対して Retry-After を尊重しつつ
 * 短時間だけ自動リトライするヘルパー（04_PORTAL と統一）。
 */
export async function fetchWithRateLimitRetry(
  url: string,
  options: RateLimitRetryOptions = {},
): Promise<Response> {
  const maxRetries = options.maxRetries ?? 2;
  const maxWaitSec = options.maxWaitSec ?? 15;
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;

  let res = await fetchFn(url, { cache: 'no-store' });
  for (let attempt = 0; attempt < maxRetries && res.status === 429; attempt++) {
    const rawRetryAfter = Number(res.headers.get('retry-after'));
    const baseWaitSec =
      Number.isFinite(rawRetryAfter) && rawRetryAfter > 0
        ? rawRetryAfter
        : 2 * Math.pow(2, attempt); // 2秒 → 4秒
    const waitSec = Math.min(Math.max(baseWaitSec, 1), maxWaitSec);
    await sleepFn(waitSec * 1000);
    res = await fetchFn(url, { cache: 'no-store' });
  }
  return res;
}

interface ParticipantStats {
  participantId?: number;
  puuid: string;
  riotIdName: string;
  riotIdTagline: string;
  championName: string;
  teamId: number; // 100=Blue, 200=Red
  kills: number;
  deaths: number;
  assists: number;
  visionScore: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  damageDealtToChampions: number;
  totalDamageTaken: number;
  damageDealtToObjectives: number;
  totalHeal: number;
  damageSelfMitigated: number;
  /** ビルド監査用: 敵の回復量(重傷の要否)とダメージ属性(靴の選択)を実測で判定する */
  rawTotalHeal?: number;
  physicalDamageDealtToChampions?: number;
  magicDamageDealtToChampions?: number;
  trueDamageDealtToChampions?: number;
  goldEarned?: number;
  /** ペンタキル数（Riot Match-V5）。※ジャックポット総取りの判定は 04 の記録画面で入力した値で行う（2026-10-07） */
  pentaKills?: number;
  /** ファーストブラッドを取った / アシストした（スタッツ分析の実測値に使う。04 と同じ。2026-10-08） */
  firstBloodKill?: boolean;
  firstBloodAssist?: boolean;
  /** タワー破壊に関与した数。※challenges.turretPlatesTaken は実際と合わない値が返るため使わない */
  turretTakedowns?: number | null;
  /** レーン戦終了時にゴールド・経験値で対面に勝っていたか（challenges.laningPhaseGoldExpAdvantage、1/0） */
  laningPhaseGoldExpAdvantage?: number | null;
  /** 試合後詳細分析で対面と並べて比較する視界系の実測値 */
  wardsPlaced?: number;
  wardsKilled?: number;
  visionWardsBoughtInGame?: number;
  champLevel?: number;
  item0?: number;
  item1?: number;
  item2?: number;
  item3?: number;
  item4?: number;
  item5?: number;
  item6?: number;
  gameEndedInEarlySurrender?: boolean;
  win: boolean;
  lane: string; // TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY
}

interface MatchResult {
  matchId: string;
  gameDuration: number; // seconds
  gameStartTimestamp: number; // epoch ms (UTC)
  participants: ParticipantStats[];
  teams?: any[];
  queueId?: number;
  gameType?: string;
}

// コピペで混入する不可視文字（方向制御 U+2066〜2069・U+202A〜202E、ゼロ幅 U+200B〜200F、BOM）を除く。
// 2026-10-15: 「Veylith⁩#⁦Sae⁩」のように混入したRiot IDが、同期のたびに Not Found で失敗し続けていた。
export function stripInvisibleChars(s: string): string {
  return s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim();
}

export async function fetchPuuidByRiotId(
  rawGameName: string,
  rawTagLine: string,
  apiKey: string,
  retryOptions?: RateLimitRetryOptions,
): Promise<string> {
  const gameName = stripInvisibleChars(rawGameName);
  const tagLine = stripInvisibleChars(rawTagLine);
  const url = `${RIOT_API_BASE_ASIA}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}?api_key=${apiKey}`;
  const res = await fetchWithRateLimitRetry(url, retryOptions);
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after'));
    throw new RiotRateLimitError(
      `Riot IDの検索に失敗しました (${gameName}#${tagLine}): Too Many Requests`,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  if (!res.ok) {
    throw new Error(`Riot IDの検索に失敗しました (${gameName}#${tagLine}): ${res.statusText}`);
  }
  const data = await res.json();
  return data.puuid;
}

export async function fetchRecentCustomMatchId(puuid: string, apiKey: string): Promise<string> {
  // 直近20試合から検索 (type=custom は Riot APIでエラーになるため指定しない)
  const url = `${RIOT_API_BASE_ASIA}/lol/match/v5/matches/by-puuid/${puuid}/ids?start=0&count=20&api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  
  if (!res.ok) {
    throw new Error(`Riot API: 試合履歴の取得に失敗しました。(${res.statusText})`);
  }

  let data = await res.json();

  if (data.length === 0) {
    throw new Error("Riot API: 試合履歴がありません。");
  }
  
  return data[0]; // 最新の試合ID
}

export async function fetchRecentMatchIds(
  puuid: string,
  apiKey: string,
  count: number = 20,
  queue?: number,
  start: number = 0,
  retryOptions?: RateLimitRetryOptions,
  type?: 'ranked' | 'normal' | 'tourney' | 'tutorial',
): Promise<string[]> {
  let url = `${RIOT_API_BASE_ASIA}/lol/match/v5/matches/by-puuid/${puuid}/ids?start=${start}&count=${count}&api_key=${apiKey}`;
  if (queue !== undefined) {
    url += `&queue=${queue}`;
  }
  if (type) {
    url += `&type=${type}`;
  }
  const res = await fetchWithRateLimitRetry(url, retryOptions);
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after'));
    throw new RiotRateLimitError(
      `Riot API: 試合履歴の取得がレート制限に到達しました。`,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  if (!res.ok) {
    throw new Error(`Riot API: 試合履歴の取得に失敗しました。(${res.statusText})`);
  }

  return await res.json();
}

// ランクソロ(queue=420)の試合だけを取得する。
// パーソナルコーチはランク戦を前提に助言するため、ノーマル/ARAM等を混ぜない。
// 以前は「420で取得 → 失敗したらキュー無指定で再取得」というフォールバックがあり、
// ランク戦が無い人にはノーマルの試合が紛れ込んでいた。ここでは失敗時も空を返す。
// ただし 429 レート制限は「0件」と誤認させないよう呼び出し元へ再スローする。
export async function fetchRankedSoloMatchIds(
  puuid: string,
  apiKey: string,
  count: number = 20,
  start: number = 0,
  retryOptions?: RateLimitRetryOptions,
): Promise<string[]> {
  try {
    return await fetchRecentMatchIds(puuid, apiKey, count, 420, start, retryOptions);
  } catch (e) {
    if (e instanceof RiotRateLimitError) throw e;
    return [];
  }
}

export async function fetchRankedFlexMatchIds(
  puuid: string,
  apiKey: string,
  count: number = 20,
  start: number = 0,
  retryOptions?: RateLimitRetryOptions,
): Promise<string[]> {
  try {
    return await fetchRecentMatchIds(puuid, apiKey, count, 440, start, retryOptions);
  } catch (e) {
    if (e instanceof RiotRateLimitError) throw e;
    return [];
  }
}

/** サモナーズリフトのノーマル系キューID（ドラフト400 / ブラインド430 / スイフト480 / クイック490） */
export const NORMAL_SR_QUEUE_IDS = new Set<number>([400, 430, 480, 490]);

export function isNormalSrQueue(queueId: number | null | undefined): boolean {
  return typeof queueId === 'number' && NORMAL_SR_QUEUE_IDS.has(queueId);
}

/** ノーマル戦（type=normal）の試合ID一覧を取得する。
 * 429以外の失敗は空配列を返すが、SPEC 76 で onError へ理由を伝える形にした
 * （「新試合なし」と取得失敗を区別するため）。onError 未指定の呼び出し元は従来どおり。 */
export async function fetchNormalMatchIds(
  puuid: string,
  apiKey: string,
  count: number = 20,
  start: number = 0,
  retryOptions?: RateLimitRetryOptions,
  onError?: (error: unknown) => void,
): Promise<string[]> {
  try {
    return await fetchRecentMatchIds(puuid, apiKey, count, undefined, start, retryOptions, 'normal');
  } catch (e) {
    if (e instanceof RiotRateLimitError) throw e;
    onError?.(e);
    return [];
  }
}

/**
 * コーチ機能用の直近試合ID取得。
 * ソロQ(420)を優先し、ランク戦が0件のアカウント（例: Kazu#4036）はノーマル戦(type=normal)へフォールバックする。
 */
export async function fetchCoachMatchIds(
  puuid: string,
  apiKey: string,
  count: number = 10,
  start: number = 0,
  retryOptions?: RateLimitRetryOptions,
): Promise<string[]> {
  const solo = await fetchRankedSoloMatchIds(puuid, apiKey, count, start, retryOptions);
  if (solo.length > 0) return solo;
  const normal = await fetchNormalMatchIds(puuid, apiKey, count, start, retryOptions);
  if (normal.length > 0) return normal;
  try {
    return await fetchRecentMatchIds(puuid, apiKey, count, undefined, start, retryOptions);
  } catch (e) {
    if (e instanceof RiotRateLimitError) throw e;
    return [];
  }
}

// ---- 終わった試合の詳細・タイムラインのメモリキャッシュ（2026-10-06）----
// RIOT_API_KEY は開発者キーで「2分間に100回」まで。コーチの試合後タブは開く・試合を切り替えるたびに
// 試合詳細6件＋タイムラインを取り直しており、数回切り替えると上限に達してタイムラインだけ拒否されていた
// （画面には理由の無い「タイムラインを取得できませんでした」）。終わった試合のデータは変わらないので、
// 同じサーバーインスタンス内では使い回す。タイムラインは1件1MB前後あるため件数を絞る。
const MATCH_CACHE_MAX = 200;
const TIMELINE_CACHE_MAX = 30;
const matchDetailsCache = new Map<string, MatchResult>();
const timelineCache = new Map<string, any>();
function cachePut<T>(cache: Map<string, T>, key: string, value: T, max: number) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > max) cache.delete(cache.keys().next().value as string);
}

/** Riot API GET。429 は待ち時間が短ければ1回だけ待って再試行し、それでも駄目なら RiotRateLimitError */
async function riotFetchJson(url: string, label: string): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const sec = Number.isFinite(retryAfter) ? retryAfter : null;
      if (attempt === 0 && sec !== null && sec <= 3) {
        await new Promise((r) => setTimeout(r, (sec + 0.5) * 1000));
        continue;
      }
      throw new RiotRateLimitError(
        `Riot APIの回数制限に達しました（${label}）。${sec !== null ? `${sec}秒後に` : 'しばらくしてから'}再読み込みしてください`,
        sec,
      );
    }
    if (!res.ok) throw new Error(`${label}の取得に失敗しました: HTTP ${res.status} ${res.statusText}`);
    return res.json();
  }
}

export async function fetchMatchDetails(matchId: string, apiKey: string): Promise<MatchResult> {
  const cached = matchDetailsCache.get(matchId);
  if (cached) return cached;
  const url = `${RIOT_API_BASE_ASIA}/lol/match/v5/matches/${matchId}?api_key=${apiKey}`;
  const data = await riotFetchJson(url, `試合詳細 ${matchId}`);
  
  const gameDuration = data.info.gameDuration;
  const gameStartTimestamp = data.info.gameStartTimestamp || data.info.gameCreation;

  const SUPPORT_ITEM_IDS = new Set([
    3865, 3866, 3867, 3869, 3870, 3871, 3876, 3877, // S14 World Atlas & upgrades
    3850, 3851, 3853, 3854, 3855, 3857, 3858, 3859, 3860, // S13 Supp items
    3301, 3302, 3303, // Legacy
  ]);

  const detectPosition = (p: any): string => {
    // 1. Smite (ID 11) 所持なら100% ジャングル
    if (p.summoner1Id === 11 || p.summoner2Id === 11) {
      return 'JUNGLE';
    }

    // 2. teamPosition / individualPosition の正規化
    const rawPos = (p.teamPosition || p.individualPosition || '').toUpperCase();
    if (rawPos === 'TOP') return 'TOP';
    if (rawPos === 'JUNGLE' || rawPos === 'JUG') return 'JUNGLE';
    if (rawPos === 'MIDDLE' || rawPos === 'MID') return 'MIDDLE';
    if (rawPos === 'BOTTOM' || rawPos === 'BOT' || rawPos === 'ADC') return 'BOTTOM';
    if (rawPos === 'UTILITY' || rawPos === 'SUPPORT' || rawPos === 'SUP') return 'UTILITY';

    // 3. サポートアイテム所持チェック
    const items = [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6];
    const hasSupportItem = items.some((it) => SUPPORT_ITEM_IDS.has(it));
    if (hasSupportItem || p.role === 'SUPPORT') {
      return 'UTILITY';
    }

    // 4. lane と role のフォールバック
    const rawLane = (p.lane || '').toUpperCase();
    if (rawLane === 'TOP') return 'TOP';
    if (rawLane === 'JUNGLE') return 'JUNGLE';
    if (rawLane === 'MIDDLE' || rawLane === 'MID') return 'MIDDLE';
    if (rawLane === 'BOTTOM' || rawLane === 'BOT') {
      return p.role === 'SUPPORT' ? 'UTILITY' : 'BOTTOM';
    }

    // 5. ニュートラルCS多ければジャングル
    if ((p.neutralMinionsKilled || 0) > 40) {
      return 'JUNGLE';
    }

    return 'MIDDLE';
  };

  const participants: ParticipantStats[] = data.info.participants.map((p: any, idx: number) => ({
    participantId: typeof p.participantId === 'number' ? p.participantId : idx + 1,
    puuid: p.puuid,
    riotIdName: p.riotIdGameName || p.summonerName,
    riotIdTagline: p.riotIdTagline || '',
    championName: p.championName,
    teamId: p.teamId,
    kills: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    visionScore: p.visionScore || 0,
    totalMinionsKilled: p.totalMinionsKilled || 0,
    neutralMinionsKilled: p.neutralMinionsKilled || 0,
    damageDealtToChampions: p.totalDamageDealtToChampions || 0,
    totalDamageTaken: p.totalDamageTaken || 0,
    damageDealtToObjectives: p.damageDealtToObjectives || 0,
    totalHeal: (p.totalHeal || 0) + (p.totalDamageShieldedOnTeammates || 0),
    damageSelfMitigated: p.damageSelfMitigated || 0,
    // totalHeal は上で味方へのシールド量と合算しているため、回復量そのものは別に持つ
    rawTotalHeal: p.totalHeal || 0,
    physicalDamageDealtToChampions: p.physicalDamageDealtToChampions || 0,
    magicDamageDealtToChampions: p.magicDamageDealtToChampions || 0,
    trueDamageDealtToChampions: p.trueDamageDealtToChampions || 0,
    goldEarned: p.goldEarned || 0,
    // Riot Match-V5 の participant.pentaKills。ここでマッピングし忘れると
    // ジャックポットの総取り判定が永久に発火しない（2026-09-22に実際そうなっていた）。
    pentaKills: p.pentaKills || 0,
    firstBloodKill: !!p.firstBloodKill,
    firstBloodAssist: !!p.firstBloodAssist,
    turretTakedowns: typeof p.turretTakedowns === 'number' ? p.turretTakedowns : null,
    laningPhaseGoldExpAdvantage: typeof p.challenges?.laningPhaseGoldExpAdvantage === 'number' ? p.challenges.laningPhaseGoldExpAdvantage : null,
    wardsPlaced: p.wardsPlaced || 0,
    wardsKilled: p.wardsKilled || 0,
    visionWardsBoughtInGame: p.visionWardsBoughtInGame || 0,
    champLevel: p.champLevel || 1,
    item0: p.item0 || 0,
    item1: p.item1 || 0,
    item2: p.item2 || 0,
    item3: p.item3 || 0,
    item4: p.item4 || 0,
    item5: p.item5 || 0,
    item6: p.item6 || 0,
    gameEndedInEarlySurrender: !!p.gameEndedInEarlySurrender,
    win: p.win,
    lane: detectPosition(p) // TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY
  }));

  const result: MatchResult = {
    matchId,
    gameDuration,
    gameStartTimestamp,
    participants,
    teams: data.info.teams,
    queueId: data.info.queueId,
    gameType: data.info.gameType
  };
  cachePut(matchDetailsCache, matchId, result, MATCH_CACHE_MAX);
  return result;
}


// ==========================================
// 追加: League-V4 (Rank Sync)
// ※ Summoner ID への変換が必要
// ==========================================
const RIOT_API_BASE_JP = "https://jp1.api.riotgames.com";

export async function fetchSummonerByPuuid(puuid: string, apiKey: string): Promise<any> {
  const url = `${RIOT_API_BASE_JP}/lol/summoner/v4/summoners/by-puuid/${puuid}?api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Summoner fetch error: ${res.statusText}`);
  return await res.json();
}

/**
 * @deprecated Riotが2025年6月20日にこのエンドポイント(by-summoner)を廃止済み。
 * さらにsummoner-v4のby-puuidレスポンスも同時期に`id`フィールドを返さなくなったため、
 * このencryptedSummonerId経由のルートは事実上ずっと404/410で失敗し続けていた。
 * 新規実装は必ず fetchLeagueByPuuid を使うこと。
 */
export async function fetchLeagueBySummonerId(summonerId: string, apiKey: string): Promise<any[]> {
  const url = `${RIOT_API_BASE_JP}/lol/league/v4/entries/by-summoner/${summonerId}?api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`League fetch error: ${res.statusText}`);
  return await res.json();
}

/**
 * PUUIDからランク情報(League-V4 entries)を取得する。
 * by-summoner系エンドポイントの廃止に伴う正式な後継エンドポイント。
 */
export async function fetchLeagueByPuuid(puuid: string, apiKey: string): Promise<any[]> {
  const url = `${RIOT_API_BASE_JP}/lol/league/v4/entries/by-puuid/${puuid}?api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`League fetch error: ${res.statusText}`);
  return await res.json();
}

/**
 * PUUIDからチャンピオンマスタリー(熟練度)の上位3件を取得します
 */
export async function fetchChampionMasteryByPuuid(puuid: string, apiKey: string, count: number = 3): Promise<any[]> {
  const url = `${RIOT_API_BASE_JP}/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}/top?count=${count}&api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    if (res.status === 404) return []; // マスタリーがないプレイヤー
    throw new Error(`Mastery fetch error: ${res.statusText}`);
  }
  return await res.json();
}

/**
 * PUUIDから最新の Riot ID（gameName, tagLine）を取得します
 */
export async function fetchRiotIdByPuuid(puuid: string, apiKey: string): Promise<{ gameName: string; tagLine: string }> {
  const url = `${RIOT_API_BASE_ASIA}/riot/account/v1/accounts/by-puuid/${puuid}?api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Riot IDの逆引きに失敗しました (PUUID: ${puuid}): ${res.statusText}`);
  }
  const data = await res.json();
  return { gameName: data.gameName, tagLine: data.tagLine };
}

/**
 * 試合のタイムラインデータを取得します (9分時点のゴールド/XP/CS差の計算用)
 */
export async function fetchMatchTimeline(matchId: string, apiKey: string): Promise<any> {
  const cached = timelineCache.get(matchId);
  if (cached) return cached;
  const url = `${RIOT_API_BASE_ASIA}/lol/match/v5/matches/${matchId}/timeline?api_key=${apiKey}`;
  const data = await riotFetchJson(url, `タイムライン ${matchId}`);
  cachePut(timelineCache, matchId, data, TIMELINE_CACHE_MAX);
  return data;
}

/**
 * PUUIDから現在進行中のアクティブゲーム情報を取得します (Spectator-V5)
 */
export async function fetchActiveGameByPuuid(puuid: string, apiKey: string): Promise<any> {
  const url = `${RIOT_API_BASE_JP}/lol/spectator/v5/active-games/by-summoner/${puuid}?api_key=${apiKey}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error("ACTIVE_GAME_NOT_FOUND");
    }
    throw new Error(`進行中の試合取得に失敗しました: ${res.statusText}`);
  }
  return await res.json();
}

