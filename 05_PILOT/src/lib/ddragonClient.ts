// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/ddragonClient.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/ddragonClient.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

// ⚠️ 2026-09-29: フェッチ失敗時のフォールバック。**この定数が唯一の正**とする。
// 調査時点でコードベース内に DDragon バージョンのハードコードが7箇所あり、
// 値が `14.1.1` / `14.24.1` / `16.15.1` の**3種類にバラけていた**（実際の最新は 16.19.1）。
// 特に `coachPostGame.ts` の `14.1.1` は約2年前で、アイテムデータが大きく異なる。
// 「同じものの既定値が複数ある」＝誰も実データを見ていないサインなので、
// 新しい箇所でハードコードせず `getLatestPatch()` を使うこと。
export const DDRAGON_FALLBACK_PATCH = "16.21.1";

let cachedLatestPatch = DDRAGON_FALLBACK_PATCH;

export async function initLatestPatch() {
  try {
    const res = await fetch("https://ddragon.leagueoflegends.com/api/versions.json", {
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const versions = await res.json();
      if (Array.isArray(versions) && versions.length > 0 && versions[0]) {
        cachedLatestPatch = versions[0];
      }
    }
  } catch (e) {
    console.warn("Failed to fetch latest patch version, using fallback", e);
  }
}

// 起動時に非同期で実行。以前はブラウザ限定のガードがあり、サーバー側(SSR/APIルート)の
// warm instanceではgetChampIcon()等の同期関数が更新前のcachedLatestPatch(フォールバック値)
// を参照し続けていた。initLatestPatch()はfetchのみで安全なため、環境を問わず起動時に開始する。
initLatestPatch().catch(() => {});

// サーバー側(APIルート等)は上記の起動時フックが効かず、Zaahen/Yunara/Locke等の
// 新チャンピオンがずっと未追加の14.24.1データのまま扱われ続けるバグがあった
// (2026-08-04発覚)。getAllChampionIds/getChampionAbilityNamesの初回呼び出し時に
// 一度だけ最新パッチを取得するようにする(以降はモジュールキャッシュを再利用)。
let patchInitPromise: Promise<void> | null = null;
async function ensureLatestPatch(): Promise<void> {
  if (!patchInitPromise) patchInitPromise = initLatestPatch();
  await patchInitPromise;
}

/**
 * 現行のDDragonパッチバージョンを返す（2026-09-29 新設）。
 *
 * これまで `fetch('.../versions.json')` を各所で独立に叩き、失敗時のフォールバックを
 * それぞれハードコードしていた（7箇所・3種類の値）。`res.ok` を確認していない箇所もあり、
 * DDragonがHTMLエラーを返すと `.json()` で例外になる作りだった。
 * このモジュールは既に `res.ok` 確認・配列検証・キャッシュを持っているので、そこへ寄せる。
 *
 * 初回だけ実際に取得し、以降はモジュールキャッシュを返す（サーバー側のwarm instanceでも
 * 古い値に固定されないよう `ensureLatestPatch()` を通す）。
 */
export async function getLatestPatch(): Promise<string> {
  await ensureLatestPatch();
  return cachedLatestPatch;
}

/**
 * 辞典・戦術ノート等で使われる西暦表記パッチ（例: "26.19"）を返す（2026-09-29 新設）。
 *
 * DDragonのメジャー番号はシーズン通し番号（例: 14=2024, 16=2026）となっており、
 * 辞典側（champion_facts.patch）の西暦下2桁表記（24.x / 26.x）と10ズレる。
 * 本関数を唯一のSSoTとする。
 */
export async function getCalendarPatch(): Promise<string> {
  const patch = await getLatestPatch();
  const [rawMajor, rawMinor] = patch.split('.');
  const majorNum = parseInt(rawMajor, 10);
  if (isNaN(majorNum)) return '26.19';
  // DDragonのメジャー番号(14=2024, 16=2026)に+10すると西暦下2桁(24.x, 26.x)になる
  return `${majorNum + 10}.${rawMinor || '1'}`;
}

// DDragon の特殊ID・表記揺れ・スペース削除マッピングテーブル
const ID_CORRECTION_MAP: Record<string, string> = {
  "wukong": "MonkeyKing",
  "ksante": "KSante",
  "k'sante": "KSante",
  "belveth": "Belveth",
  "bel'veth": "Belveth",
  "kaisa": "Kaisa",
  "kai'sa": "Kaisa",
  "chogath": "Chogath",
  "cho'gath": "Chogath",
  "khazix": "Khazix",
  "kha'zix": "Khazix",
  "velkoz": "Velkoz",
  "vel'koz": "Velkoz",
  "renata": "Renata",
  "renata glasc": "Renata",
  "renataglasc": "Renata",
  "nunu": "Nunu",
  "nunu & willump": "Nunu",
  "nunuwillump": "Nunu",
  "drmundo": "DrMundo",
  "dr. mundo": "DrMundo",
  "doctormundo": "DrMundo",
  "leblanc": "Leblanc",
  "le blanc": "Leblanc",
  "jarvan iv": "JarvanIV",
  "jarvaniv": "JarvanIV",
  "master yi": "MasterYi",
  "masteryi": "MasterYi",
  "miss fortune": "MissFortune",
  "missfortune": "MissFortune",
  "tahm kench": "TahmKench",
  "tahmkench": "TahmKench",
  "twisted fate": "TwistedFate",
  "twistedfate": "TwistedFate",
  "xin zhao": "XinZhao",
  "xinzhao": "XinZhao",
  "aurelion sol": "AurelionSol",
  "aurelionsol": "AurelionSol",
  "kog'maw": "KogMaw",
  "kogmaw": "KogMaw",
  "rek'sai": "RekSai",
  "reksai": "RekSai",
  "ambessa": "Ambessa",
  "aurora": "Aurora",
  "smolder": "Smolder",
  "hwei": "Hwei",
  "briar": "Briar",
  "naafiri": "Naafiri",
  "milio": "Milio",
  "mel": "Mel"
};

export function formatChampId(champId: string): string {
  if (!champId) return "Aatrox";
  const cleanId = champId.trim();
  const key = cleanId.toLowerCase();
  if (ID_CORRECTION_MAP[key]) {
    return ID_CORRECTION_MAP[key];
  }
  // スペースやクォートを取り除き、単語の頭文字を大文字化
  return cleanId
    .replace(/['.\s]/g, '')
    .replace(/^(.)/, match => match.toUpperCase());
}

/**
 * チャンピオンIDからアイコン画像のURLを取得します (404 割れ対策完了版)
 */
export function getChampIcon(champId: string): string {
  if (!champId || champId === "Unknown" || champId === "未選択") {
    return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/profileicon/29.png`;
  }
  const formattedId = formatChampId(champId);
  return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/champion/${formattedId}.png`;
}

/**
 * チャンピオンIDからスプラッシュアート(背景画像)のURLを取得します
 */
export function getChampSplash(champId: string): string {
  if (!champId) return "";
  const formattedId = formatChampId(champId);
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${formattedId}_0.jpg`;
}

/**
 * チャンピオンIDから縦長ローディングアート(トレカ用)のURLを取得します
 */
export function getChampLoadingArt(champId: string): string {
  if (!champId || champId === "Unknown" || champId === "未選択") return "";
  const formattedId = formatChampId(champId);
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${formattedId}_0.jpg`;
}

/**
 * スキル画像 (Q/W/E/R) のURLを取得します
 */
export function getSpellIcon(spellImageFull: string): string {
  if (!spellImageFull) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/spell/${spellImageFull}`;
}

/**
 * パッシブ画像のURLを取得します
 */
export function getPassiveIcon(passiveImageFull: string): string {
  if (!passiveImageFull) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/passive/${passiveImageFull}`;
}

// チャンピオンIDとNameのキャッシュ
let champDataCache: Record<string, string> | null = null;

/**
 * チャンピオンID(数値)からチャンピオン名(英字)を取得します
 */
export async function getChampNameById(id: number): Promise<string> {
  if (!champDataCache) {
    try {
      await ensureLatestPatch();
      const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/data/en_US/champion.json`);
      if (res.ok) {
        const data = await res.json();
        const champDict: Record<string, string> = {};
        for (const key in data.data) {
          const champ = data.data[key];
          champDict[champ.key] = champ.id; // key="103", id="Ahri"
        }
        champDataCache = champDict;
      }
    } catch (e) {
      console.error("Failed to fetch DDragon champion data", e);
      return "Unknown";
    }
  }
  
  if (champDataCache && champDataCache[id.toString()]) {
    return champDataCache[id.toString()];
  }
  return "Unknown";
}

// 実在するチャンピオンIDの全件セット（表記揺れ・ゴミ値の検出用）
let championIdSetCache: Set<string> | null = null;

export async function getAllChampionIds(): Promise<Set<string>> {
  if (championIdSetCache) return championIdSetCache;
  try {
    await ensureLatestPatch();
    const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/data/en_US/champion.json`);
    if (res.ok) {
      const data = await res.json();
      championIdSetCache = new Set(Object.keys(data.data || {}));
    }
  } catch (e) {
    console.error("Failed to fetch DDragon champion id list", e);
  }
  return championIdSetCache || new Set();
}

// チャンピオンのスキル名一覧（パッシブ＋QWER）。ファクトチェックでAIに公式情報として渡す。
const abilityNameCache = new Map<string, string[]>();

export async function getChampionAbilityNames(champId: string): Promise<string[]> {
  const formatted = formatChampId(champId);
  if (abilityNameCache.has(formatted)) return abilityNameCache.get(formatted)!;
  try {
    await ensureLatestPatch();
    const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/data/en_US/champion/${formatted}.json`);
    if (res.ok) {
      const data = await res.json();
      const champ = data.data?.[formatted];
      const names: string[] = [];
      if (champ?.passive?.name) names.push(`Passive: ${champ.passive.name}`);
      const keys = ['Q', 'W', 'E', 'R'];
      (champ?.spells || []).forEach((s: any, i: number) => {
        if (s?.name) names.push(`${keys[i] || '?'}: ${s.name}`);
      });
      abilityNameCache.set(formatted, names);
      return names;
    }
  } catch (e) {
    console.error(`Failed to fetch DDragon ability names for ${formatted}`, e);
  }
  abilityNameCache.set(formatted, []);
  return [];
}

/**
 * アイテムIDからDataDragonのアイコン画像URLを取得（未所持・0の場合はnull）
 */
export function getItemIcon(itemId?: number | string | null): string | null {
  if (!itemId) return null;
  const idNum = Number(itemId);
  if (!idNum || idNum <= 0) return null;
  return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/item/${idNum}.png`;
}

const SPELL_ID_TO_NAME: Record<number, string> = {
  1: 'SummonerBoost',
  3: 'SummonerExhaust',
  4: 'SummonerFlash',
  6: 'SummonerHaste',
  7: 'SummonerHeal',
  11: 'SummonerSmite',
  12: 'SummonerTeleport',
  13: 'SummonerMana',
  14: 'SummonerDot',
  21: 'SummonerBarrier',
  32: 'SummonerSnowball',
};

/**
 * サモナースペルIDからDataDragonのアイコン画像URLを取得
 */
export function getSummonerSpellIcon(spellId?: number | string | null): string | null {
  if (!spellId) return null;
  const idNum = Number(spellId);
  const name = SPELL_ID_TO_NAME[idNum];
  if (!name) return null;
  return `https://ddragon.leagueoflegends.com/cdn/${cachedLatestPatch}/img/spell/${name}.png`;
}


