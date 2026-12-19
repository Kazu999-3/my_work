/**
 * 試合後ディープアナリティクス（15分テンポ逆再生 ＋ ビルド監査）
 *
 * Match-V5 の試合詳細とタイムラインだけを入力にした純粋関数。
 * 旧ポータル(04_PORTAL)の postgame-deep-analytics はリコール評価・ビルド評価を
 * 固定値や勝敗から出していたため流用していない。ここで返す値はすべて
 * タイムラインの実測値から計算し、判定に使うしきい値は下の定数に明示する。
 *
 * 計測上の限界:
 * - Riot API にリコールイベントは無い。「アイテム購入のまとまり」を帰還とみなすため、
 *   何も買わなかった帰還は検出できない。
 * - フレームは1分刻み。帰還の前後比較は分単位のスナップショット同士の差になる。
 */

import { fetchMatchDetails } from './riot';
import { getLatestPatch } from './ddragonClient';
import { analyzeHighResMatch, type HighResMatchAnalytics } from './coachHighResAnalytics';

type MatchResult = Awaited<ReturnType<typeof fetchMatchDetails>>;

// ---- 判定しきい値（目安。根拠のある公式値ではないためUIにもそのまま表示する） ----
/** この秒数以内に連続した購入は1回の帰還とみなす */
const TRIP_GAP_MS = 60_000;
/** 開始からこの時間内の購入は初期購入 */
const START_ITEMS_MS = 90_000;
/** デスからこの時間内の購入はデス帰還（復活後の買い物）とみなす */
const DEATH_TRIP_WINDOW_MS = 90_000;
/** 1分間でこれ以上ゴールド差/CS差が悪化した区間を「テンポロス区間」とする */
const LOSS_GOLD_PER_MIN = -150;
const LOSS_CS_PER_MIN = -3;
/** 回復主体の敵: 試合全体の回復量中央値のこの倍率以上、かつ毎分この量以上 */
const HEAVY_HEAL_MEDIAN_RATIO = 2;
const HEAVY_HEAL_PER_MIN = 400;
/**
 * 戦闘中サステイン主体でない敵（JGペット回復や通常ライフスティールで totalHeal が増えるケース）向けの厳格基準。
 * Riot API の totalHeal にはジャングルペット・スマイト・ミニオンLS・ベース回復が含まれるため、
 * Khazix / Zeri / Lillia 等への重傷誤推奨を防ぐ。
 */
const NON_HEALER_MEDIAN_RATIO = 2.5;
const NON_HEALER_PER_MIN = 750;
const NON_HEALER_JG_PER_MIN = 900;
const COMBAT_HEALER_CHAMPIONS = new Set([
  'Aatrox', 'Briar', 'DrMundo', 'Fiddlesticks', 'Hecarim', 'Illaoi',
  'Kayn', 'Maokai', 'Nami', 'Nilah', 'Nunu', 'Olaf', 'Renekton',
  'Samira', 'Seraphine', 'Sona', 'Soraka', 'Swain', 'Sylas',
  'Trundle', 'Vladimir', 'Volibear', 'Warwick', 'Yuumi', 'Zac',
]);
/** 靴の属性ミスマッチ判定: 敵のダメージのうちこの割合以上が片方の属性 */
const DAMAGE_SKEW_RATIO = 0.6;
/** 上位靴（2段階目）の完成目安（分） */
const BOOTS_T2_TARGET_MIN = 15;
const BOOTS_T2_TARGET_MIN_SUPPORT = 18;
const BOOTS_LATE_MARGIN_MIN = 5;
/** 重傷アイテムの購入タイミング目安（分） */
const GW_EARLY_MIN = 15;
const GW_STANDARD_MIN = 20;

export const TEMPO_THRESHOLDS = {
  LOSS_GOLD_PER_MIN,
  LOSS_CS_PER_MIN,
  HEAVY_HEAL_MEDIAN_RATIO,
  HEAVY_HEAL_PER_MIN,
  DAMAGE_SKEW_RATIO,
  BOOTS_T2_TARGET_MIN,
  BOOTS_T2_TARGET_MIN_SUPPORT,
  GW_EARLY_MIN,
  GW_STANDARD_MIN,
};

// ==========================================
// DDragon アイテム情報
// ==========================================
export interface ItemMeta {
  name: string;
  /** 0=靴以外 / 1=ブーツ / 2=上位靴 / 3=上位靴の強化版 */
  bootsTier: 0 | 1 | 2 | 3;
  armor: number;
  magicResist: number;
  /** 重傷（Wounds）を付与するアイテムか */
  appliesWounds: boolean;
}

let cachedItemMeta: { patch: string; map: Map<number, ItemMeta> } | null = null;

// 重傷アイテムや靴のIDは手書きしない。パッチでIDや効果が変わっても追従できるよう
// DDragon の説明文（英語版の "Wounds" キーワード）とタグから毎回判定する。
export async function loadItemMeta(): Promise<Map<number, ItemMeta>> {
  const patch = await getLatestPatch();
  if (cachedItemMeta && cachedItemMeta.patch === patch) return cachedItemMeta.map;

  const [jaRes, enRes] = await Promise.all([
    fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}/data/ja_JP/item.json`),
    fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/item.json`),
  ]);
  if (!jaRes.ok || !enRes.ok) {
    throw new Error(`DDragon item.json の取得に失敗しました (ja: ${jaRes.status}, en: ${enRes.status})`);
  }
  const ja = (await jaRes.json()).data || {};
  const en = (await enRes.json()).data || {};

  const map = new Map<number, ItemMeta>();
  for (const [idStr, raw] of Object.entries<any>(en)) {
    const id = Number(idStr);
    const isBoots = Array.isArray(raw.tags) && raw.tags.includes('Boots');
    const depth = Number(raw.depth) || 1;
    map.set(id, {
      name: ja[idStr]?.name || raw.name || `Item_${id}`,
      bootsTier: isBoots ? (Math.min(3, depth) as 1 | 2 | 3) : 0,
      armor: Number(raw.stats?.FlatArmorMod) || 0,
      magicResist: Number(raw.stats?.FlatSpellBlockMod) || 0,
      appliesWounds: /\bWounds\b/.test(String(raw.description || '')),
    });
  }
  cachedItemMeta = { patch, map };
  return map;
}

// ==========================================
// 出力の型
// ==========================================
export interface ShoppingTrip {
  kind: 'start' | 'recall' | 'death';
  startMs: number;
  timeStr: string;
  items: string[];
  /** 直前フレーム（分単位）時点の所持金 */
  goldBefore: number | null;
  goldBeforeAtMin: number | null;
}

export interface RecallTempo extends ShoppingTrip {
  /** 帰還を含む2分間で、自分のCS増加 − 対面のCS増加 */
  relCs: number | null;
  /** 同じ2分間のゴールド差の変化 */
  relGold: number | null;
  windowStr: string;
  /** 対面も前後60秒以内に帰還していた（＝テンポは相殺） */
  opponentAlsoBacked: boolean;
}

export interface MinuteRow {
  minute: number;
  myCs: number;
  oppCs: number | null;
  csDiff: number | null;
  goldDiff: number | null;
  xpDiff: number | null;
  dCsDiff: number | null;
  dGoldDiff: number | null;
  cause: 'death' | 'recall' | 'lane';
  /** 分末スナップショット時点の自エリア */
  myArea?: string;
  /** 秒単位イベント座標（キル/デス/オブジェクト/プレート/敵JG視認）を統合した出来事リスト */
  events: string[];
}

export interface TempoLossSegment {
  minute: number;
  dCsDiff: number;
  dGoldDiff: number;
  cause: MinuteRow['cause'];
  events: string[];
}

export interface BuildAuditCheck {
  status: 'good' | 'ok' | 'warn' | 'na';
  verdict: string;
  details: string[];
}

export interface TempoPrescription {
  id: 'low_gold_recall' | 'counter_jungle' | 'late_cw_gap' | 'ally_collapse_vision';
  severity: 'high' | 'medium';
  title: string;
  triggerEvidence: string;
  actionRule: string;
}

export interface PostgameTempoReport {
  matchId: string;
  myChampion: string;
  opponentChampion: string | null;
  position: string;
  isWin: boolean;
  durationStr: string;
  kdaStr: string;
  analyzedUntilMin: number;
  replay: {
    rows: MinuteRow[];
    lossSegments: TempoLossSegment[];
    breakdown: { cause: MinuteRow['cause']; minutes: number; csDiff: number; goldDiff: number }[];
    final: { csDiff: number | null; goldDiff: number | null; xpDiff: number | null };
    invadeEvents?: { minute: number; enemyJgCsDelta: number; side?: 'TOP' | 'BOT' }[];
  };
  recalls: RecallTempo[];
  buildAudit: {
    boots: BuildAuditCheck;
    grievousWounds: BuildAuditCheck;
  };
  prescriptions?: TempoPrescription[];
  highRes?: HighResMatchAnalytics;
  firstCoreDelay?: FirstCoreDelayAnalysis;
  thresholds: typeof TEMPO_THRESHOLDS;
}

// ==========================================
// ヘルパー
// ==========================================
const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const MONSTER_LABEL: Record<string, string> = {
  DRAGON: 'ドラゴン',
  RIFTHERALD: 'ヘラルド',
  HORDE: 'ヴォイドグラブ',
  BARON_NASHOR: 'バロン',
  ATAKHAN: 'アタカン',
};

/** サモナーズリフト座標（0〜14870）から簡易エリア名を返す */
function classifyMapArea(pos: { x?: number; y?: number } | undefined, myTeamId: number): string {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return '';
  const { x, y } = pos;
  const inBlueBase = x < 3500 && y < 3500;
  const inRedBase = x > 11400 && y > 11400;
  if (inBlueBase) return myTeamId === 100 ? '自陣ベース' : '敵陣ベース';
  if (inRedBase) return myTeamId === 200 ? '自陣ベース' : '敵陣ベース';
  if (x < 2500 || y > 12400) return 'TOP';
  if (y < 2500 || x > 12400) return 'BOT';
  if (Math.abs(x - y) < 1300) return 'MID';
  if (Math.abs(x + y - 14870) < 1500) return 'リバー';
  const isBlueSide = x + y < 14870;
  const isAllySide = myTeamId === 100 ? isBlueSide : !isBlueSide;
  return isAllySide ? '自陣森' : '敵陣森';
}

interface Purchase { itemId: number; ts: number }

/** ITEM_UNDO（購入取り消し）を反映した購入履歴 */
function collectPurchases(events: any[], pid: number): Purchase[] {
  const list: Purchase[] = [];
  for (const ev of events) {
    if (ev.participantId !== pid) continue;
    if (ev.type === 'ITEM_PURCHASED') {
      list.push({ itemId: ev.itemId, ts: ev.timestamp });
    } else if (ev.type === 'ITEM_UNDO' && ev.beforeId && !ev.afterId) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].itemId === ev.beforeId) { list.splice(i, 1); break; }
      }
    }
  }
  return list;
}

function groupTrips(purchases: Purchase[], deathTimes: number[]): { kind: ShoppingTrip['kind']; startMs: number; purchases: Purchase[] }[] {
  const trips: { kind: ShoppingTrip['kind']; startMs: number; purchases: Purchase[] }[] = [];
  for (const p of purchases) {
    const last = trips[trips.length - 1];
    const lastTs = last ? last.purchases[last.purchases.length - 1].ts : -Infinity;
    if (last && p.ts - lastTs <= TRIP_GAP_MS) {
      last.purchases.push(p);
    } else {
      trips.push({ kind: 'recall', startMs: p.ts, purchases: [p] });
    }
  }
  for (const t of trips) {
    if (t.startMs < START_ITEMS_MS) t.kind = 'start';
    else if (deathTimes.some((d) => d <= t.startMs && t.startMs - d <= DEATH_TRIP_WINDOW_MS)) t.kind = 'death';
  }
  return trips;
}

// ==========================================
// 本体
// ==========================================
export function analyzePostgameTempo(
  match: MatchResult,
  timeline: any,
  puuid: string,
  items: Map<number, ItemMeta>,
): PostgameTempoReport {
  const me = match.participants.find((p) => p.puuid === puuid);
  if (!me) throw new Error('試合内に対象プレイヤーが見つかりませんでした。');

  // 対面は「同じポジションの敵」に限定する。見つからない試合で別レーンの敵と
  // 比べると差分が無意味になるため、その場合は対面比較を出さない。
  const opp = match.participants.find((p) => p.teamId !== me.teamId && p.lane === me.lane) || null;

  const tlParticipants: any[] = timeline?.info?.participants || [];
  const pidOf = (pu: string) => tlParticipants.find((p) => p.puuid === pu)?.participantId as number | undefined;
  const myPid = pidOf(me.puuid);
  if (!myPid) throw new Error('タイムライン内に対象プレイヤーが見つかりませんでした。');
  const oppPid = opp ? pidOf(opp.puuid) : undefined;

  const frames: any[] = timeline?.info?.frames || [];
  const events: any[] = frames.flatMap((f) => f.events || []);
  const champOfPid = new Map<number, string>();
  for (const p of match.participants) {
    const pid = pidOf(p.puuid);
    if (pid) champOfPid.set(pid, p.championName);
  }
  const allyPids = match.participants.filter((p) => p.teamId === me.teamId).map((p) => pidOf(p.puuid)).filter((x): x is number => !!x);
  const enemyPids = match.participants.filter((p) => p.teamId !== me.teamId).map((p) => pidOf(p.puuid)).filter((x): x is number => !!x);
  const enemyJg = match.participants.find((p) => p.teamId !== me.teamId && p.lane === 'JUNGLE') || null;
  const enemyJgPid = enemyJg ? pidOf(enemyJg.puuid) : undefined;

  const kills = events.filter((e) => e.type === 'CHAMPION_KILL');
  const deathTimesOf = (pid: number) => kills.filter((e) => e.victimId === pid).map((e) => e.timestamp as number);

  const csAt = (min: number, pid: number) => {
    const pf = frames[min]?.participantFrames?.[pid];
    return pf ? (pf.minionsKilled || 0) + (pf.jungleMinionsKilled || 0) : 0;
  };
  const jgCsAt = (min: number, pid: number) => frames[min]?.participantFrames?.[pid]?.jungleMinionsKilled ?? 0;
  const goldAt = (min: number, pid: number) => frames[min]?.participantFrames?.[pid]?.totalGold ?? 0;
  const xpAt = (min: number, pid: number) => frames[min]?.participantFrames?.[pid]?.xp ?? 0;
  const curGoldAt = (min: number, pid: number) => frames[min]?.participantFrames?.[pid]?.currentGold ?? null;

  // 最終フレームは試合終了時点（分の途中）なので、15分以内に終わった試合では1つ手前までにする
  const lastFullMin = Math.max(0, frames.length - 2);
  const untilMin = Math.min(15, lastFullMin);

  // ---- 帰還（購入のまとまり） ----
  const myPurchases = collectPurchases(events, myPid);
  const myTrips = groupTrips(myPurchases, deathTimesOf(myPid));
  const oppTrips = oppPid ? groupTrips(collectPurchases(events, oppPid), deathTimesOf(oppPid)) : [];

  const toTrip = (t: { kind: ShoppingTrip['kind']; startMs: number; purchases: Purchase[] }): ShoppingTrip => {
    const minBefore = Math.floor(t.startMs / 60000);
    return {
      kind: t.kind,
      startMs: t.startMs,
      timeStr: fmt(t.startMs),
      items: t.purchases.map((p) => items.get(p.itemId)?.name || `アイテム #${p.itemId}`),
      goldBefore: t.kind === 'start' ? null : curGoldAt(minBefore, myPid),
      goldBeforeAtMin: t.kind === 'start' ? null : minBefore,
    };
  };

  const recalls: RecallTempo[] = myTrips
    .filter((t) => t.kind !== 'start' && t.startMs <= 15 * 60000)
    .map((t) => {
      const base = toTrip(t);
      const a = Math.floor(t.startMs / 60000);
      const b = Math.min(a + 2, frames.length - 1);
      const hasOpp = !!oppPid && b > a;
      const relCs = hasOpp ? (csAt(b, myPid) - csAt(a, myPid)) - (csAt(b, oppPid!) - csAt(a, oppPid!)) : null;
      const relGold = hasOpp
        ? (goldAt(b, myPid) - goldAt(b, oppPid!)) - (goldAt(a, myPid) - goldAt(a, oppPid!))
        : null;
      return {
        ...base,
        relCs,
        relGold,
        windowStr: `${a}:00〜${b}:00`,
        opponentAlsoBacked: oppTrips.some((o) => o.kind !== 'start' && Math.abs(o.startMs - t.startMs) <= 60_000),
      };
    });

  // ---- 分単位の逆再生テーブル ----
  const myDeathTimes = deathTimesOf(myPid);
  const myRecallTimes = myTrips.filter((t) => t.kind === 'recall').map((t) => t.startMs);
  const rows: MinuteRow[] = [];
  const invadeEvents: { minute: number; enemyJgCsDelta: number; side: 'TOP' | 'BOT' }[] = [];
  let earlyAllyDeaths = 0;
  for (let m = 1; m <= untilMin; m++) {
    const lo = (m - 1) * 60000;
    const hi = m * 60000;
    const timed: { ts: number; text: string }[] = [];
    const push = (ts: number, icon: string, text: string) => timed.push({ ts, text: `${icon} ${fmt(ts)} ${text}` });
    for (const k of kills) {
      if (k.timestamp <= lo || k.timestamp > hi) continue;
      const area = classifyMapArea(k.position, me.teamId);
      const areaSuffix = area ? `・${area}` : '';
      const byEnemyJg =
        !!enemyJgPid && (k.killerId === enemyJgPid || k.assistingParticipantIds?.includes(enemyJgPid));

      if (k.victimId === myPid) {
        push(k.timestamp, '💀', `デス（${champOfPid.get(k.killerId) || 'タワー/ミニオン'}${areaSuffix}）`);
      } else if (k.killerId === myPid) {
        push(k.timestamp, '⚔️', `キル（${champOfPid.get(k.victimId) || '?'}${areaSuffix}）`);
      } else if (k.assistingParticipantIds?.includes(myPid)) {
        push(k.timestamp, '🤝', `アシスト（${champOfPid.get(k.victimId) || '?'}${areaSuffix}）`);
      } else if (oppPid && k.victimId === oppPid) {
        push(k.timestamp, '🎯', `対面デス${area ? `（${area}）` : ''}`);
      } else if (allyPids.includes(k.victimId)) {
        earlyAllyDeaths++;
        const tags = [area, byEnemyJg ? '敵JG関与' : ''].filter(Boolean).join('・');
        push(k.timestamp, '⚠️', `味方${champOfPid.get(k.victimId) || '?'}デス${tags ? `（${tags}）` : ''}`);
      }

      // 座標ハイブリッド補完：敵JGがキル/アシストで秒単位座標に露出した瞬間、自分の位置が逆サイドならカウンター好機として明示
      if (me.lane === 'JUNGLE' && byEnemyJg && k.position && k.victimId !== myPid && k.killerId !== myPid) {
        const enemySide: 'TOP' | 'BOT' = (k.position.y ?? 0) > (k.position.x ?? 0) ? 'TOP' : 'BOT';
        const myPos = frames[Math.min(m, frames.length - 1)]?.participantFrames?.[myPid]?.position;
        if (myPos) {
          const mySide: 'TOP' | 'BOT' = (myPos.y ?? 0) > (myPos.x ?? 0) ? 'TOP' : 'BOT';
          if (mySide !== enemySide) {
            push(k.timestamp, '📍', `敵JG${enemySide}側露出（秒単位座標）→ 逆${mySide}側カウンター好機`);
          }
        }
      }
    }
    // 自分がJGのとき、敵JGが自陣森に侵入して中立CSを増やしていたらカジャ疑いとして記録
    if (me.lane === 'JUNGLE' && enemyJgPid && m >= 2) {
      const enemyJgFrame = frames[m]?.participantFrames?.[enemyJgPid];
      const dEnemyJgCs = jgCsAt(m, enemyJgPid) - jgCsAt(m - 1, enemyJgPid);
      if (enemyJgFrame?.position && classifyMapArea(enemyJgFrame.position, me.teamId) === '自陣森' && dEnemyJgCs >= 2) {
        const side: 'TOP' | 'BOT' = (enemyJgFrame.position.y ?? 0) > (enemyJgFrame.position.x ?? 0) ? 'TOP' : 'BOT';
        invadeEvents.push({ minute: m, enemyJgCsDelta: dEnemyJgCs, side });
        timed.push({ ts: hi, text: `🚨 ${m}:00 敵JG自陣${side}森侵入（カジャ疑い: +${dEnemyJgCs}CS）` });
      }
    }
    for (const t of myTrips) {
      if (t.kind !== 'start' && t.startMs > lo && t.startMs <= hi) {
        push(t.startMs, '🏠', `${t.kind === 'death' ? 'デス後の買い物' : '帰還'}`);
      }
    }
    for (const t of oppTrips) {
      if (t.kind === 'recall' && t.startMs > lo && t.startMs <= hi) push(t.startMs, '↩️', `対面が帰還`);
    }
    for (const e of events) {
      if (e.timestamp <= lo || e.timestamp > hi) continue;
      if (e.type === 'ELITE_MONSTER_KILL') {
        const ours = allyPids.includes(e.killerId) || e.killerTeamId === me.teamId;
        push(e.timestamp, '🐉', `${ours ? '味方' : '敵'}が${MONSTER_LABEL[e.monsterType] || e.monsterType}を獲得`);
      } else if (e.type === 'TURRET_PLATE_DESTROYED' && e.killerId === myPid) {
        const plateArea = classifyMapArea(e.position, me.teamId);
        push(e.timestamp, '🏰', `プレート獲得${plateArea ? `（${plateArea}）` : ''}`);
      } else if (e.type === 'BUILDING_KILL' && e.buildingType === 'TOWER_BUILDING') {
        const lostOurs = e.teamId === me.teamId;
        const bArea = classifyMapArea(e.position, me.teamId);
        push(e.timestamp, '🗼', `${lostOurs ? '味方' : '敵'}タワー破壊${bArea ? `（${bArea}）` : ''}`);
      }
    }

    const myFramePos = frames[m]?.participantFrames?.[myPid]?.position;
    const myArea = myFramePos ? classifyMapArea(myFramePos, me.teamId) : undefined;

    const windowLo = (m - 2) * 60000;
    const inWindow = (ts: number) => ts > windowLo && ts <= hi;
    const cause: MinuteRow['cause'] = myDeathTimes.some(inWindow) ? 'death' : myRecallTimes.some(inWindow) ? 'recall' : 'lane';

    const myCs = csAt(m, myPid);
    const oppCs = oppPid ? csAt(m, oppPid) : null;
    const csDiff = oppPid ? myCs - oppCs! : null;
    const goldDiff = oppPid ? goldAt(m, myPid) - goldAt(m, oppPid) : null;
    const xpDiff = oppPid ? xpAt(m, myPid) - xpAt(m, oppPid) : null;
    const prevCsDiff = oppPid ? csAt(m - 1, myPid) - csAt(m - 1, oppPid) : null;
    const prevGoldDiff = oppPid ? goldAt(m - 1, myPid) - goldAt(m - 1, oppPid) : null;
    rows.push({
      minute: m,
      myCs,
      oppCs,
      csDiff,
      goldDiff,
      xpDiff,
      dCsDiff: csDiff !== null && prevCsDiff !== null ? csDiff - prevCsDiff : null,
      dGoldDiff: goldDiff !== null && prevGoldDiff !== null ? goldDiff - prevGoldDiff : null,
      cause,
      myArea,
      events: timed.sort((a, b) => a.ts - b.ts).map((t) => t.text),
    });
  }

  const lossSegments: TempoLossSegment[] = rows
    .filter((r) => r.dGoldDiff !== null && r.dCsDiff !== null && (r.dGoldDiff <= LOSS_GOLD_PER_MIN || r.dCsDiff <= LOSS_CS_PER_MIN))
    .map((r) => ({ minute: r.minute, dCsDiff: r.dCsDiff!, dGoldDiff: r.dGoldDiff!, cause: r.cause, events: r.events }))
    .sort((a, b) => a.dGoldDiff - b.dGoldDiff)
    .slice(0, 5);

  const breakdown = (['death', 'recall', 'lane'] as const).map((cause) => {
    const rs = rows.filter((r) => r.cause === cause);
    return {
      cause,
      minutes: rs.length,
      csDiff: rs.reduce((s, r) => s + (r.dCsDiff ?? 0), 0),
      goldDiff: rs.reduce((s, r) => s + (r.dGoldDiff ?? 0), 0),
    };
  });

  const lastRow = rows[rows.length - 1];

  // ==========================================
  // ビルド監査: 靴
  // ==========================================
  const enemyDamageAt = (min: number) => {
    let phys = 0, magic = 0, trueDmg = 0;
    for (const pid of enemyPids) {
      const ds = frames[min]?.participantFrames?.[pid]?.damageStats;
      phys += ds?.physicalDamageDoneToChampions || 0;
      magic += ds?.magicDamageDoneToChampions || 0;
      trueDmg += ds?.trueDamageDoneToChampions || 0;
    }
    const total = phys + magic + trueDmg;
    return { phys, magic, total, physRatio: total > 0 ? phys / total : null, magicRatio: total > 0 ? magic / total : null };
  };

  const isSupport = me.lane === 'UTILITY';
  const bootsTarget = isSupport ? BOOTS_T2_TARGET_MIN_SUPPORT : BOOTS_T2_TARGET_MIN;
  const durationMin = match.gameDuration / 60;
  const bootsBuys = myPurchases.filter((p) => (items.get(p.itemId)?.bootsTier || 0) > 0);
  const firstBoots = bootsBuys[0];
  const t2Boots = bootsBuys.find((p) => (items.get(p.itemId)?.bootsTier || 0) >= 2);

  let boots: BuildAuditCheck;
  if (bootsBuys.length === 0 && me.championName === 'Cassiopeia') {
    boots = { status: 'na', verdict: 'カシオペアは靴を購入できないため対象外', details: [] };
  } else if (!t2Boots) {
    const late = durationMin >= bootsTarget + BOOTS_LATE_MARGIN_MIN;
    boots = {
      status: late ? 'warn' : 'na',
      verdict: late
        ? `上位靴を完成させないまま試合終了（試合時間 ${Math.floor(durationMin)}分）`
        : `試合が短く上位靴の判定対象外（試合時間 ${Math.floor(durationMin)}分）`,
      details: firstBoots ? [`ブーツ購入: ${fmt(firstBoots.ts)}`] : ['ブーツの購入なし'],
    };
  } else {
    const meta = items.get(t2Boots.itemId)!;
    // 「15分以内」は15分台まで含める（15:04 を遅いと判定しない）
    const t2Min = Math.floor(t2Boots.ts / 60000);
    const details: string[] = [];
    if (firstBoots) details.push(`ブーツ購入: ${fmt(firstBoots.ts)}`);
    details.push(`上位靴「${meta.name}」完成: ${fmt(t2Boots.ts)}（目安 ${bootsTarget}分台まで${isSupport ? '・サポート基準' : ''}）`);

    let status: BuildAuditCheck['status'] = t2Min <= bootsTarget ? 'good' : t2Min <= bootsTarget + BOOTS_LATE_MARGIN_MIN ? 'ok' : 'warn';
    const timingText = status === 'good' ? '完成タイミング良好' : status === 'ok' ? '完成はやや遅め' : '完成が遅い';

    // 購入時点で見えていた敵のダメージ内訳で判定する（試合終了時の数値で評価すると後知恵になる）
    const dmg = enemyDamageAt(Math.min(t2Min, frames.length - 1));
    let choiceText = '';
    if (dmg.physRatio !== null && dmg.magicRatio !== null) {
      details.push(`購入時点の敵ダメージ内訳: 物理 ${Math.round(dmg.physRatio * 100)}% / 魔法 ${Math.round(dmg.magicRatio * 100)}%`);
      if (meta.armor > 0 && dmg.magicRatio >= DAMAGE_SKEW_RATIO) {
        choiceText = '・物理防御の靴だが敵は魔法ダメージ主体';
        status = 'warn';
      } else if (meta.magicResist > 0 && dmg.physRatio >= DAMAGE_SKEW_RATIO) {
        choiceText = '・魔法防御の靴だが敵は物理ダメージ主体';
        status = 'warn';
      } else if (meta.armor > 0 || meta.magicResist > 0) {
        choiceText = '・防御靴の属性は敵構成と矛盾なし';
      } else {
        choiceText = '・攻撃系の靴のため属性判定は対象外';
      }
    }
    boots = { status, verdict: `${timingText}${choiceText}`, details };
  }

  // ==========================================
  // ビルド監査: 重傷
  // ==========================================
  const heals = match.participants.map((p) => p.rawTotalHeal ?? 0).sort((a, b) => a - b);
  const medianHeal = heals.length ? (heals[Math.floor((heals.length - 1) / 2)] + heals[Math.ceil((heals.length - 1) / 2)]) / 2 : 0;
  const heavyHealers = match.participants
    .filter((p) => p.teamId !== me.teamId)
    .filter((p) => {
      const h = p.rawTotalHeal ?? 0;
      const perMin = h / Math.max(1, durationMin);
      if (COMBAT_HEALER_CHAMPIONS.has(p.championName)) {
        return h >= medianHeal * HEAVY_HEAL_MEDIAN_RATIO && perMin >= HEAVY_HEAL_PER_MIN;
      }
      // 戦闘中サステイン主体外の敵（JGペット回復や通常LSによる誤判定を防ぐ）
      const minPerMin = p.lane === 'JUNGLE' ? NON_HEALER_JG_PER_MIN : NON_HEALER_PER_MIN;
      return h >= medianHeal * NON_HEALER_MEDIAN_RATIO && perMin >= minPerMin;
    })
    .sort((a, b) => (b.rawTotalHeal ?? 0) - (a.rawTotalHeal ?? 0));

  const firstWoundsBuy = (pid: number) => collectPurchases(events, pid).find((p) => items.get(p.itemId)?.appliesWounds);
  const myGw = firstWoundsBuy(myPid);
  const allyGw = allyPids
    .filter((pid) => pid !== myPid)
    .map((pid) => ({ champ: champOfPid.get(pid) || '?', buy: firstWoundsBuy(pid) }))
    .filter((x) => x.buy)
    .sort((a, b) => a.buy!.ts - b.buy!.ts);

  const gwDetails: string[] = [];
  gwDetails.push(`回復量の試合中央値: ${Math.round(medianHeal).toLocaleString()}（戦闘中回復主体: ${HEAVY_HEAL_MEDIAN_RATIO}倍以上かつ毎分${HEAVY_HEAL_PER_MIN}以上／それ以外はペット回復等の誤判定防止のため厳格基準）`);
  for (const h of heavyHealers) {
    gwDetails.push(`回復主体の敵: ${h.championName} ${Math.round(h.rawTotalHeal ?? 0).toLocaleString()}（毎分 ${Math.round((h.rawTotalHeal ?? 0) / Math.max(1, durationMin))}）`);
  }
  if (myGw) gwDetails.push(`自分の重傷アイテム: ${items.get(myGw.itemId)?.name} ${fmt(myGw.ts)}`);
  for (const a of allyGw) gwDetails.push(`味方の重傷アイテム: ${a.champ}「${items.get(a.buy!.itemId)?.name}」${fmt(a.buy!.ts)}`);

  // 自分か味方のうち最も早い購入で判定する。味方が買っていても31分では間に合っていない
  const timingOf = (ts: number): BuildAuditCheck['status'] => {
    const min = Math.floor(ts / 60000);
    return min <= GW_EARLY_MIN ? 'good' : min <= GW_STANDARD_MIN ? 'ok' : 'warn';
  };
  const timingLabel = { good: '早期', ok: '標準', warn: '遅い', na: '' } as const;

  let grievousWounds: BuildAuditCheck;
  if (heavyHealers.length > 0) {
    const teamFirst = [
      ...(myGw ? [{ champ: '自分', ts: myGw.ts }] : []),
      ...allyGw.map((a) => ({ champ: a.champ, ts: a.buy!.ts })),
    ].sort((a, b) => a.ts - b.ts)[0];
    if (teamFirst) {
      const status = timingOf(teamFirst.ts);
      const who = teamFirst.champ === '自分' ? '自分が' : `味方の${teamFirst.champ}が`;
      grievousWounds = {
        status,
        verdict: `回復主体の敵がいる試合で、チーム最初の重傷は${who} ${fmt(teamFirst.ts)} に購入（${timingLabel[status]}・目安 ${GW_STANDARD_MIN}分台まで）${myGw ? '' : '。自分は未購入'}`,
        details: gwDetails,
      };
    } else {
      grievousWounds = {
        status: 'warn',
        verdict: `回復主体の敵（${heavyHealers.map((h) => h.championName).join(' / ')}）がいたのに、チームの誰も重傷アイテムを買っていない`,
        details: gwDetails,
      };
    }
  } else {
    grievousWounds = {
      status: myGw ? 'ok' : 'good',
      verdict: myGw
        ? `回復主体の敵はいなかった（${fmt(myGw.ts)} の重傷購入は優先度が低かった可能性）`
        : '回復主体の敵はおらず、重傷アイテムは不要な試合',
      details: gwDetails,
    };
  }

  // ==========================================
  // 具体的解決ルール（If-Then処方箋）の自動生成
  // ==========================================
  const prescriptions: TempoPrescription[] = [];

  // 1. 低ゴールドの細切れリコール検知（原因切り分け: 小競り合い被弾 / 味方デス直後 / 自発的早帰り）
  const normalRecalls = recalls.filter((r) => r.kind === 'recall');
  const lowGoldRecalls = normalRecalls.filter((r) => r.goldBefore !== null && r.goldBefore < 500);
  const rapidLowGoldRecall = normalRecalls.find((r, idx) => {
    if (idx === 0 || r.goldBefore === null || r.goldBefore >= 500) return false;
    return r.startMs - normalRecalls[idx - 1].startMs <= 180_000;
  });
  if (lowGoldRecalls.length >= 2 || rapidLowGoldRecall) {
    const targets = lowGoldRecalls.length >= 2 ? lowGoldRecalls : [rapidLowGoldRecall!];
    const champDmgAt = (min: number) =>
      frames[min]?.participantFrames?.[myPid]?.damageStats?.totalDamageDoneToChampions ?? 0;

    let hadSkirmish = false;
    let hadAllyDeathBefore = false;
    const details = targets.map((r) => {
      const m = Math.max(1, Math.min(frames.length - 1, Math.floor(r.startMs / 60_000)));
      const dChampDmg = champDmgAt(m) - champDmgAt(Math.max(0, m - 1));
      const allyDeathsNearby = kills.filter(
        (k) => allyPids.includes(k.victimId) && k.victimId !== myPid && k.timestamp >= r.startMs - 60_000 && k.timestamp <= r.startMs,
      ).length;
      if (dChampDmg >= 250) hadSkirmish = true;
      if (allyDeathsNearby > 0) hadAllyDeathBefore = true;
      const reasonTag =
        dChampDmg >= 250
          ? `対人交戦あり:+${dChampDmg}dmg`
          : allyDeathsNearby > 0
          ? `直前味方デス${allyDeathsNearby}件`
          : '交戦なし';
      const area = classifyMapArea(frames[m]?.participantFrames?.[myPid]?.position, me.teamId);
      const areaStr = area ? `・${area}` : '';
      return `${r.timeStr}(${r.goldBefore}G・${reasonTag}${areaStr})`;
    });

    if (hadSkirmish) {
      prescriptions.push({
        id: 'low_gold_recall',
        severity: 'high',
        title: '500G未満での対人交戦→強制帰還の原因を切り分ける',
        triggerEvidence: `${details.join(' / ')}（直前の対人交戦に伴う低ゴールド帰還）`,
        actionRule:
          '該当時刻のリプレイを30秒だけ見て「仕掛けたか／襲われたか」を切り分ける。①自分から仕掛けたなら500G未満での勝算の薄い交戦を抑え800〜1,200G帯まで完走、②襲われたなら敵JGの位置予測・入口ワード・遭遇時の距離管理（スキル温存）を修正する。',
      });
    } else if (hadAllyDeathBefore) {
      prescriptions.push({
        id: 'low_gold_recall',
        severity: 'high',
        title: '味方デス直後の「釣られ早帰り」を止め、残存キャンプを狩り切る',
        triggerEvidence: `${details.join(' / ')}（対人交戦なし・味方デス直後の低ゴールド帰還）`,
        actionRule:
          '味方デスでガンク先が消えた直後に手持ち無沙汰で早帰りしている。対人被弾がないなら対面帰還に釣られず、残っている自陣キャンプを2〜3個狩り切って800〜1,200G帯で1回に統合する（狩れるキャンプ自体が無かった場合は直前の周回順を見直す）。',
      });
    } else {
      prescriptions.push({
        id: 'low_gold_recall',
        severity: 'high',
        title: '自発的な細切れリコールを統合して1stコア遅延を防ぐ',
        triggerEvidence: `${details.join(' / ')}（交戦・味方デスなしの低ゴールド帰還）`,
        actionRule:
          '狩れるキャンプが残っていた状態で自発的に早帰りしている可能性が高い。所持金500G未満なら対面が帰還しても帰らず、残り2〜3キャンプを狩り切って800〜1,200G帯の1回帰還に統合する。',
      });
    }
  }

  // 2. カジャ（敵JGの自陣森侵入）被弾検知（逆サイドのレーン主導権から縦割り可否まで判定）
  if (invadeEvents.length > 0) {
    const firstInvade = invadeEvents[0];
    const invadeMin = firstInvade.minute;
    const invadeTs = invadeMin * 60_000;
    const oppSide: 'TOP' | 'BOT' = firstInvade.side === 'TOP' ? 'BOT' : 'TOP';
    const oppLanes = oppSide === 'BOT' ? ['BOTTOM', 'UTILITY'] : ['TOP'];

    const allyOppPids = match.participants
      .filter((p) => p.teamId === me.teamId && oppLanes.includes(p.lane))
      .map((p) => pidOf(p.puuid))
      .filter((x): x is number => !!x);
    const enemyOppPids = match.participants
      .filter((p) => p.teamId !== me.teamId && oppLanes.includes(p.lane))
      .map((p) => pidOf(p.puuid))
      .filter((x): x is number => !!x);

    const recentOppAllyDeath = kills.find(
      (k) => allyOppPids.includes(k.victimId) && k.timestamp >= invadeTs - 45_000 && k.timestamp <= invadeTs,
    );
    const allyOppGold = allyOppPids.reduce((s, pid) => s + goldAt(invadeMin, pid), 0);
    const enemyOppGold = enemyOppPids.reduce((s, pid) => s + goldAt(invadeMin, pid), 0);
    const oppGoldDiff = allyOppPids.length > 0 && enemyOppPids.length > 0 ? allyOppGold - enemyOppGold : 0;
    const oppLaneType = oppSide === 'BOT' ? 'BOT_LANE' : 'TOP_LANE';
    const oppOuterLost = events.some(
      (e) =>
        e.type === 'BUILDING_KILL' &&
        e.buildingType === 'TOWER_BUILDING' &&
        e.towerType === 'OUTER_TURRET' &&
        e.teamId === me.teamId &&
        e.laneType === oppLaneType &&
        e.timestamp <= invadeTs,
    );

    const canVertical = !recentOppAllyDeath && oppGoldDiff >= -500 && !oppOuterLost;
    const evList = invadeEvents.map((e) => `${e.minute}:00(自陣${e.side}森・+${e.enemyJgCsDelta}CS)`).join(' / ');
    const gStr = `${oppGoldDiff >= 0 ? '+' : ''}${oppGoldDiff}G`;

    if (canVertical) {
      prescriptions.push({
        id: 'counter_jungle',
        severity: 'high',
        title: `自陣${firstInvade.side}森カジャ時は「逆サイド(${oppSide})へ縦割り」で相殺できた`,
        triggerEvidence: `${evList} ／ 逆サイド${oppSide}は味方生存・G差${gStr}・タワー残存で主導権あり`,
        actionRule: `逆サイド（${oppSide}）にレーン主導権があったため、自陣${firstInvade.side}森を守りに戻らず「縦割りジャングル」で敵${oppSide}側森へ侵入し、クロスファームでCS差を相殺するのが最適解。`,
      });
    } else {
      const blockReasons = [
        recentOppAllyDeath ? `直前${fmt(recentOppAllyDeath.timestamp)}に味方デス` : '',
        oppGoldDiff < -500 ? `G差${gStr}で劣勢` : '',
        oppOuterLost ? `${oppSide}アウター喪失済み` : '',
      ]
        .filter(Boolean)
        .join('・');
      prescriptions.push({
        id: 'counter_jungle',
        severity: 'medium',
        title: `自陣${firstInvade.side}森カジャ：逆サイド(${oppSide})も主導権なし（割り切り対象）`,
        triggerEvidence: `${evList} ／ 逆サイド${oppSide}は主導権なし（${blockReasons}）`,
        actionRule: `逆サイド（${oppSide}）にもレーン主導権が無いため縦割り侵入は危険。この瞬間単体は盤面上の必然的な失点として割り切り（反省対象から外してOK）、無理に突っ込まず安全圏のミニオン処理・視界確保・次のオブジェクト準備へ切り替える。`,
      });
    }
  }

  // 3. 20分以降のコントロールワード空白検知（25分以上の試合・JG/SUP対象）
  if (match.gameDuration >= 1500 && (me.lane === 'JUNGLE' || me.lane === 'UTILITY')) {
    const cwBuys = myPurchases.filter((p) => p.itemId === 2055);
    const lateCwBuys = cwBuys.filter((p) => p.ts >= 20 * 60_000);
    // 20分台前半（20:30まで）の1回を最後に以降10分以上途絶えた場合も空白として検知
    const lastCwTs = cwBuys.length > 0 ? cwBuys[cwBuys.length - 1].ts : null;
    const gapAfterLastCwSec = lastCwTs !== null ? match.gameDuration - Math.floor(lastCwTs / 1000) : match.gameDuration;
    if (lateCwBuys.length === 0 || gapAfterLastCwSec >= 600) {
      prescriptions.push({
        id: 'late_cw_gap',
        severity: 'medium',
        title: '2コア完成後のスロット圧迫による視界空白を防ぐ',
        triggerEvidence:
          lastCwTs !== null
            ? `最後のCW購入 ${fmt(lastCwTs)} 以降、試合終了（${fmt(match.gameDuration * 1000)}）まで約${Math.floor(gapAfterLastCwSec / 60)}分間CW購入なし`
            : `試合全体でコントロールワード購入 0個`,
        actionRule:
          '2コア完成後は安い素材（400G帯）で6枠目を埋めず、バロン・ドラゴン湧き90秒前の帰還ではあえて1枠空けてCWを1〜2本確保する。',
      });
    }
  }

  // 4. 序盤15分の味方多発デスによるライン押し下げ検知
  if (earlyAllyDeaths >= 8) {
    prescriptions.push({
      id: 'ally_collapse_vision',
      severity: 'medium',
      title: '味方序盤崩壊時の「単独視界取り禁止 ＆ 有利後即撤退」',
      triggerEvidence: `15分までに味方が計${earlyAllyDeaths}デス（レーン主導権・マップ前線が押し下げられた展開）`,
      actionRule:
        '単独でリバー・森へフェイスチェックせず、味方2〜3人と合流できるターンだけ1段階ずつ視界を押し返す。バロン等で有利を掴んだ後も、キャリーが1人落ちた瞬間に即撤退してバフを温存する。',
    });
  }

  const highRes = analyzeHighResMatch(match, timeline, puuid);
  const firstCorePurchaseTs =
    recalls.find((r) => r.kind !== 'start' && r.goldBefore != null && r.goldBefore >= 2600)?.startMs ?? null;
  const firstCoreDelay = analyzeFirstCoreDelay({
    firstCorePurchaseTs,
    firstCoreGoldCost: 3000,
    recalls: recalls.map((r) => ({ ts: r.startMs, goldBefore: r.goldBefore, goldAfter: null })),
    frames: (timeline.info?.frames || []).map((f: any) => ({
      timestamp: typeof f.timestamp === 'number' ? f.timestamp : 0,
      currentGold: f.participantFrames?.[String(myPid)]?.currentGold ?? null,
    })),
    targetMin: 13,
  });

  return {
    matchId: match.matchId,
    myChampion: me.championName,
    opponentChampion: opp?.championName || null,
    position: me.lane,
    isWin: me.win,
    durationStr: fmt(match.gameDuration * 1000),
    kdaStr: `${me.kills}/${me.deaths}/${me.assists}`,
    analyzedUntilMin: untilMin,
    replay: {
      rows,
      lossSegments,
      breakdown,
      final: {
        csDiff: lastRow?.csDiff ?? null,
        goldDiff: lastRow?.goldDiff ?? null,
        xpDiff: lastRow?.xpDiff ?? null,
      },
      invadeEvents,
    },
    recalls,
    buildAudit: { boots, grievousWounds },
    prescriptions,
    highRes,
    firstCoreDelay,
    thresholds: TEMPO_THRESHOLDS,
  };
}

export type FirstCoreDelayVerdict =
  | '遅延なし'
  | '帰還が遅い'
  | 'ゴールドを使い切れていない'
  | '両方（帰還が遅い・ゴールドを使い切れていない）'
  | 'ゴールド不足'
  | 'データなし';

export interface FirstCoreDelayAnalysis {
  verdict: FirstCoreDelayVerdict;
  purchaseMin: number | null;
  targetMin: number;
  delaySec: number | null;
  goldReachedMin: number | null;
  lastRecallMin: number | null;
  goldAtLastRecall: number | null;
  evidence: string;
  summaryLine: string;
}

/**
 * 3. 1stコア完成時間の遅延要因分解:
 * リコール時刻・所持ゴールド・購入時刻から、遅延が「帰還が遅い」のか「ゴールドを使い切れていない」のかを決定的に判定する。
 */
export function analyzeFirstCoreDelay(params: {
  firstCorePurchaseTs: number | null;
  firstCoreGoldCost: number | null;
  recalls: { ts: number; goldBefore: number | null; goldAfter: number | null }[];
  frames: { timestamp: number; currentGold: number | null }[];
  targetMin?: number;
}): FirstCoreDelayAnalysis {
  const { firstCorePurchaseTs, firstCoreGoldCost, recalls, frames, targetMin = 13 } = params;
  const targetMs = targetMin * 60_000;

  if (firstCorePurchaseTs == null || (recalls.length === 0 && frames.length === 0)) {
    return {
      verdict: 'データなし',
      purchaseMin: firstCorePurchaseTs != null ? Number((firstCorePurchaseTs / 60_000).toFixed(1)) : null,
      targetMin,
      delaySec: null,
      goldReachedMin: null,
      lastRecallMin: null,
      goldAtLastRecall: null,
      evidence: '1stコア購入時刻またはタイムラインデータが不足しています',
      summaryLine: '1stコア遅延要因: データなし',
    };
  }

  const purchaseMin = Number((firstCorePurchaseTs / 60_000).toFixed(1));
  const delaySec = Math.round((firstCorePurchaseTs - targetMs) / 1000);

  if (firstCorePurchaseTs <= targetMs) {
    return {
      verdict: '遅延なし',
      purchaseMin,
      targetMin,
      delaySec,
      goldReachedMin: null,
      lastRecallMin: null,
      goldAtLastRecall: null,
      evidence: `${fmt(firstCorePurchaseTs)}完成（目標${targetMin}:00以内）`,
      summaryLine: `1stコア完成 ${fmt(firstCorePurchaseTs)}（目標${targetMin}:00以内・遅延なし）`,
    };
  }

  // 必要ゴールド到達時刻（framesから最初に firstCoreGoldCost 以上になった時刻）
  const reachedFrame =
    firstCoreGoldCost != null
      ? frames.find((f) => f.timestamp <= firstCorePurchaseTs && f.currentGold != null && f.currentGold >= firstCoreGoldCost)
      : undefined;
  const goldReachedMin = reachedFrame ? Number((reachedFrame.timestamp / 60_000).toFixed(1)) : null;

  // 購入前のリコール履歴
  const priorRecalls = recalls.filter((r) => r.ts < firstCorePurchaseTs);
  const lastRecall = priorRecalls[priorRecalls.length - 1] ?? null;
  const lastRecallMin = lastRecall ? Number((lastRecall.ts / 60_000).toFixed(1)) : null;
  const goldAtLastRecall = lastRecall?.goldBefore ?? null;

  // 1) 「ゴールドを使い切れていない」判定:
  //    購入前のリコールで必要ゴールド以上を持っていたのに買わなかった
  const missedBuyAtRecall =
    firstCoreGoldCost != null &&
    priorRecalls.some((r) => r.goldBefore != null && r.goldBefore >= firstCoreGoldCost);

  // 2) 「帰還が遅い」判定:
  //    必要ゴールド到達から購入まで120秒以上経過、または購入前4分以上リコールなし
  const heldGoldTooLong =
    reachedFrame != null && firstCorePurchaseTs - reachedFrame.timestamp >= 120_000;
  const longGapBeforePurchase =
    lastRecall != null
      ? firstCorePurchaseTs - lastRecall.ts >= 240_000
      : firstCorePurchaseTs >= targetMs;
  const lateRecall = heldGoldTooLong || (longGapBeforePurchase && reachedFrame != null);

  let verdict: FirstCoreDelayVerdict;
  if (missedBuyAtRecall && lateRecall) {
    verdict = '両方（帰還が遅い・ゴールドを使い切れていない）';
  } else if (missedBuyAtRecall) {
    verdict = 'ゴールドを使い切れていない';
  } else if (lateRecall) {
    verdict = '帰還が遅い';
  } else {
    verdict = 'ゴールド不足';
  }

  const parts: string[] = [`購入 ${fmt(firstCorePurchaseTs)} (目標+${delaySec}秒)`];
  if (reachedFrame) parts.push(`必要G到達 ${fmt(reachedFrame.timestamp)}`);
  if (lastRecall) parts.push(`直前帰還 ${fmt(lastRecall.ts)}(所持${lastRecall.goldBefore ?? '?'}G)`);
  const evidence = parts.join(' / ');

  return {
    verdict,
    purchaseMin,
    targetMin,
    delaySec,
    goldReachedMin,
    lastRecallMin,
    goldAtLastRecall,
    evidence,
    summaryLine: `1stコア遅延要因: ${verdict}（${evidence}）`,
  };
}

// ==========================================
// 8. ビルド完成タイミングの推移（1st・2ndコア完成時刻と辞典平均との差）
// ==========================================
export interface CoreTimingSample {
  matchId: string;
  firstCoreMin: number | null;
  secondCoreMin: number | null;
}

export interface CoreTimingTrendResult {
  hasData: boolean;
  sampleMatches: number;
  avgFirstCoreMin: number | null;
  avgSecondCoreMin: number | null;
  dictAvg1stMin: number;
  dictAvg2ndMin: number;
  diff1stMin: number | null;
  diff2ndMin: number | null;
  summaryLine: string;
}

export function buildCoreTimingTrend(
  samples: CoreTimingSample[],
  dictAvg1stMin = 13.0,
  dictAvg2ndMin = 21.0,
  limit = 10,
): CoreTimingTrendResult {
  const sliced = samples.slice(0, Math.max(1, limit));
  const firsts = sliced.map((s) => s.firstCoreMin).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const seconds = sliced.map((s) => s.secondCoreMin).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (firsts.length === 0 && seconds.length === 0) {
    return {
      hasData: false,
      sampleMatches: 0,
      avgFirstCoreMin: null,
      avgSecondCoreMin: null,
      dictAvg1stMin,
      dictAvg2ndMin,
      diff1stMin: null,
      diff2ndMin: null,
      summaryLine: `ビルド完成タイミング推移: データなし（辞典基準 1st:${dictAvg1stMin}分 / 2nd:${dictAvg2ndMin}分）`,
    };
  }

  const avgFirstCoreMin = firsts.length > 0 ? Number((firsts.reduce((a, b) => a + b, 0) / firsts.length).toFixed(1)) : null;
  const avgSecondCoreMin = seconds.length > 0 ? Number((seconds.reduce((a, b) => a + b, 0) / seconds.length).toFixed(1)) : null;
  const diff1stMin = avgFirstCoreMin != null ? Number((avgFirstCoreMin - dictAvg1stMin).toFixed(1)) : null;
  const diff2ndMin = avgSecondCoreMin != null ? Number((avgSecondCoreMin - dictAvg2ndMin).toFixed(1)) : null;

  const p1 = avgFirstCoreMin != null ? `1st ${avgFirstCoreMin}分(基準比 ${diff1stMin! >= 0 ? '+' : ''}${diff1stMin}分)` : '1st データなし';
  const p2 = avgSecondCoreMin != null ? `2nd ${avgSecondCoreMin}分(基準比 ${diff2ndMin! >= 0 ? '+' : ''}${diff2ndMin}分)` : '2nd データなし';

  return {
    hasData: true,
    sampleMatches: sliced.length,
    avgFirstCoreMin,
    avgSecondCoreMin,
    dictAvg1stMin,
    dictAvg2ndMin,
    diff1stMin,
    diff2ndMin,
    summaryLine: `ビルド完成推移(直近${sliced.length}戦): ${p1} / ${p2}`,
  };
}

// ==========================================
// 9. 視界スコアの内訳推移（ワード設置・破壊・コントロールワード購入）
// ==========================================
export interface VisionSample {
  matchId: string;
  wardsPlaced: number;
  wardsKilled: number;
  controlWardsBought: number;
  visionPerMin?: number | null;
}

export interface VisionBreakdownTrendResult {
  hasData: boolean;
  sampleMatches: number;
  avgWardsPlaced: number | null;
  avgWardsKilled: number | null;
  avgControlWardsBought: number | null;
  bottleneck: 'コントロールワード購入不足' | 'ワード破壊不足' | 'ワード設置不足' | '良好' | 'データなし';
  summaryLine: string;
}

export function buildVisionBreakdownTrend(
  samples: VisionSample[],
  limit = 10,
): VisionBreakdownTrendResult {
  const sliced = samples.slice(0, Math.max(1, limit));
  if (sliced.length === 0) {
    return {
      hasData: false,
      sampleMatches: 0,
      avgWardsPlaced: null,
      avgWardsKilled: null,
      avgControlWardsBought: null,
      bottleneck: 'データなし',
      summaryLine: '視界スコア内訳推移: データなし',
    };
  }

  const n = sliced.length;
  const avgWardsPlaced = Number((sliced.reduce((a, s) => a + s.wardsPlaced, 0) / n).toFixed(1));
  const avgWardsKilled = Number((sliced.reduce((a, s) => a + s.wardsKilled, 0) / n).toFixed(1));
  const avgControlWardsBought = Number((sliced.reduce((a, s) => a + s.controlWardsBought, 0) / n).toFixed(1));

  let bottleneck: VisionBreakdownTrendResult['bottleneck'] = '良好';
  if (avgControlWardsBought < 1.5) {
    bottleneck = 'コントロールワード購入不足';
  } else if (avgWardsKilled < 2.0) {
    bottleneck = 'ワード破壊不足';
  } else if (avgWardsPlaced < 6.0) {
    bottleneck = 'ワード設置不足';
  }

  return {
    hasData: true,
    sampleMatches: n,
    avgWardsPlaced,
    avgWardsKilled,
    avgControlWardsBought,
    bottleneck,
    summaryLine: `視界内訳(直近${n}戦平均): 設置 ${avgWardsPlaced} / 破壊 ${avgWardsKilled} / CW購入 ${avgControlWardsBought}個 [${bottleneck}]`,
  };
}
