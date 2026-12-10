/**
 * Riot Match-V5 タイムラインの未活用一次データを使った「高解像度コーチ分析エンジン」（5機能フルセット）
 *
 * 1. デス直前の被ダメ内訳自動解剖（tower_dive / isolated_catch / solo_kill / teamfight_burst）
 * 2. 敵JG露出 → 60秒以内のカウンターアクション成功率採点
 * 3. 序盤 4:00 通信簿（1周目クリア速度・Lv4到達・対面差）
 * 4. オブジェクト出現 60秒前の準備自動採点（先行買い物・視界設置・直前デス回避）
 * 5. 15分間ミニマップ動線データ（自分 vs 敵対面＋秒単位イベントピン）
 */

import { fetchMatchDetails } from './riot';

type MatchResult = Awaited<ReturnType<typeof fetchMatchDetails>>;

export type DeathCauseCategory = 'tower_dive' | 'isolated_catch' | 'solo_kill' | 'teamfight_burst';

export interface DeathAutopsyItem {
  timeStr: string;
  minute: number;
  category: DeathCauseCategory;
  categoryLabel: string;
  killerName: string;
  attackersCount: number;
  towerDamagePct: number;
  topDamageSource: string;
  summary: string;
}

export interface CounterActionEvent {
  timeStr: string;
  enemySide: 'TOP' | 'BOT';
  mySide: 'TOP' | 'BOT';
  succeeded: boolean;
  actionSummary: string;
}

export interface EarlyFourMinAudit {
  isJungle: boolean;
  min3Cs: number;
  min4Cs: number;
  min4Level: number;
  min4Gold: number;
  oppMin4Cs: number | null;
  firstActionStr: string | null;
  grade: 'S' | 'A' | 'B' | 'C';
  verdict: string;
}

export interface ObjectivePrepItem {
  timeStr: string;
  monsterLabel: string;
  securedByUs: boolean;
  preBought: boolean;
  preWarded: boolean;
  noPreDeath: boolean;
  prepScore: number; // 0..3
}

export interface MinimapPoint {
  minute: number;
  xPct: number; // 0..100 (left -> right)
  yPct: number; // 0..100 (top -> bottom, SVG座標系)
}

export interface MinimapEventPin {
  minute: number;
  timeStr: string;
  kind: 'kill' | 'death' | 'objective' | 'enemy_jg';
  label: string;
  xPct: number;
  yPct: number;
}

export interface HighResMatchAnalytics {
  deathAutopsies: DeathAutopsyItem[];
  topDeathCauseSummary: string | null;
  counterActionAudit: {
    opportunities: number;
    succeeded: number;
    ratePct: number | null;
    events: CounterActionEvent[];
  };
  earlyFourMin: EarlyFourMinAudit | null;
  objectivePreps: ObjectivePrepItem[];
  minimap: {
    myPath: MinimapPoint[];
    enemyPath: MinimapPoint[];
    pins: MinimapEventPin[];
  };
}

const MAP_MAX = 14870;
const MONSTER_JA: Record<string, string> = {
  DRAGON: 'ドラゴン',
  RIFTHERALD: 'ヘラルド',
  HORDE: 'ヴォイドグラブ',
  BARON_NASHOR: 'バロン',
  ATAKHAN: 'アタカン',
};

const DEATH_CATEGORY_LABEL: Record<DeathCauseCategory, string> = {
  tower_dive: '🗼 タワーダイブ事故',
  isolated_catch: '🌫️ 孤立・フェイスチェック',
  solo_kill: '⚔️ 1v1 タイマン負け',
  teamfight_burst: '💥 集団戦・フォーカス被弾',
};

function fmtMs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function toMapPct(pos: { x?: number; y?: number } | null | undefined): { xPct: number; yPct: number } | null {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return null;
  const xPct = Math.max(2, Math.min(98, Math.round((pos.x / MAP_MAX) * 1000) / 10));
  // サモナーズリフトは y=0 が左下、SVG は y=0 が上なので反転
  const yPct = Math.max(2, Math.min(98, Math.round((1 - pos.y / MAP_MAX) * 1000) / 10));
  return { xPct, yPct };
}

function dist(a?: { x?: number; y?: number }, b?: { x?: number; y?: number }): number {
  if (!a || !b || typeof a.x !== 'number' || typeof a.y !== 'number' || typeof b.x !== 'number' || typeof b.y !== 'number') {
    return Infinity;
  }
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function analyzeHighResMatch(
  match: MatchResult,
  timeline: any,
  puuid: string,
): HighResMatchAnalytics {
  const frames: any[] = timeline?.info?.frames || [];
  const allEvents: any[] = frames.flatMap((f: any) => f.events || []);

  const me = match.participants.find((p) => p.puuid === puuid);
  const myPid = me?.participantId ?? (match.participants.findIndex((p) => p.puuid === puuid) + 1);
  const opp = match.participants.find((p) => p.teamId !== me?.teamId && p.lane === me?.lane);
  const oppPid = opp?.participantId ?? (opp ? match.participants.indexOf(opp) + 1 : null);
  const enemyJg = match.participants.find((p) => p.teamId !== me?.teamId && p.lane === 'JUNGLE');
  const enemyJgPid = enemyJg?.participantId ?? (enemyJg ? match.participants.indexOf(enemyJg) + 1 : null);
  const allyPids = match.participants
    .filter((p) => p.teamId === me?.teamId && p.puuid !== puuid)
    .map((p) => p.participantId ?? match.participants.indexOf(p) + 1);

  const champOfPid = new Map<number, string>();
  match.participants.forEach((p, idx) => {
    champOfPid.set(p.participantId ?? idx + 1, p.championName);
  });

  // ── 1. デス原因の自動解剖 ──
  const myDeaths = allEvents.filter((e) => e.type === 'CHAMPION_KILL' && e.victimId === myPid);
  const deathAutopsies: DeathAutopsyItem[] = myDeaths.map((d) => {
    const minute = Math.floor((d.timestamp || 0) / 60000);
    const dmgList: any[] = Array.isArray(d.victimDamageReceived) ? d.victimDamageReceived : [];
    let totalDmg = 0;
    let towerDmg = 0;
    const champDmg = new Map<string, number>();
    let topSourceName = champOfPid.get(d.killerId) || '敵';
    let topSourceVal = -1;

    for (const dm of dmgList) {
      const val = (dm.physicalDamage || 0) + (dm.magicDamage || 0) + (dm.trueDamage || 0);
      totalDmg += val;
      if (dm.type === 'TOWER' || /turret|tower/i.test(String(dm.name || ''))) {
        towerDmg += val;
      } else if (dm.type === 'OTHER' || dm.name) {
        const key = String(dm.name || '不明');
        champDmg.set(key, (champDmg.get(key) || 0) + val);
      }
      if (val > topSourceVal) {
        topSourceVal = val;
        const slot = dm.spellSlot;
        const slotLabel = slot === 0 ? 'Q' : slot === 1 ? 'W' : slot === 2 ? 'E' : slot === 3 ? 'R' : dm.basic ? 'AA' : '';
        topSourceName = `${dm.name || '敵'}${slotLabel ? `(${slotLabel})` : ''}`;
      }
    }

    const towerDamagePct = totalDmg > 0 ? Math.round((towerDmg / totalDmg) * 100) : 0;
    const attackersCount = 1 + (Array.isArray(d.assistingParticipantIds) ? d.assistingParticipantIds.length : 0);

    // 同時刻フレームの味方距離で孤立判定
    const frameIdx = Math.min(frames.length - 1, Math.max(0, Math.round((d.timestamp || 0) / 60000)));
    const fParts = frames[frameIdx]?.participantFrames || {};
    const nearAllies = allyPids.filter((apid) => dist(d.position, fParts[apid]?.position) <= 2200).length;

    let category: DeathCauseCategory;
    if (towerDamagePct >= 30) {
      category = 'tower_dive';
    } else if (attackersCount === 1) {
      category = 'solo_kill';
    } else if (nearAllies === 0 && attackersCount >= 2) {
      category = 'isolated_catch';
    } else {
      category = 'teamfight_burst';
    }

    const killerName = champOfPid.get(d.killerId) || 'タワー/ミニオン';
    const summary =
      category === 'tower_dive'
        ? `タワー被ダメ ${towerDamagePct}%（ダイブ時のアグロ・ヘルス管理要見直し）`
        : category === 'isolated_catch'
          ? `味方不在で敵${attackersCount}人にキャッチ（最大被弾: ${topSourceName}）`
          : category === 'solo_kill'
            ? `${killerName} との1v1で敗北（最大被弾: ${topSourceName}）`
            : `敵${attackersCount}人のフォーカス被弾（最大被弾: ${topSourceName}）`;

    return {
      timeStr: fmtMs(d.timestamp || 0),
      minute,
      category,
      categoryLabel: DEATH_CATEGORY_LABEL[category],
      killerName,
      attackersCount,
      towerDamagePct,
      topDamageSource: topSourceName,
      summary,
    };
  });

  let topDeathCauseSummary: string | null = null;
  if (deathAutopsies.length > 0) {
    const counts = new Map<DeathCauseCategory, number>();
    for (const item of deathAutopsies) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    const [topCat, topCnt] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    const pct = Math.round((topCnt / deathAutopsies.length) * 100);
    topDeathCauseSummary = `全${deathAutopsies.length}デス中、最多原因は「${DEATH_CATEGORY_LABEL[topCat]}」（${topCnt}回 / ${pct}%）`;
  }

  // ── 2. 敵JG露出 → 60秒以内のカウンターアクション成功率 ──
  const counterEvents: CounterActionEvent[] = [];
  if (me?.lane === 'JUNGLE' && enemyJgPid) {
    let lastCheckedTs = -999_999;
    const enemyJgKills = allEvents.filter(
      (e) =>
        e.type === 'CHAMPION_KILL' &&
        (e.timestamp || 0) <= 15 * 60000 &&
        (e.killerId === enemyJgPid || e.assistingParticipantIds?.includes(enemyJgPid)) &&
        e.victimId !== myPid &&
        e.killerId !== myPid &&
        e.position,
    );
    for (const ev of enemyJgKills) {
      const ts = ev.timestamp || 0;
      if (ts - lastCheckedTs < 45_000) continue; // 同一交戦の重複除外
      const mIdx = Math.min(frames.length - 1, Math.max(0, Math.round(ts / 60000)));
      const myPos = frames[mIdx]?.participantFrames?.[myPid]?.position;
      if (!myPos) continue;
      const enemySide: 'TOP' | 'BOT' = (ev.position.y ?? 0) > (ev.position.x ?? 0) ? 'TOP' : 'BOT';
      const mySide: 'TOP' | 'BOT' = (myPos.y ?? 0) > (myPos.x ?? 0) ? 'TOP' : 'BOT';
      if (enemySide === mySide) continue;
      lastCheckedTs = ts;

      // 直後 60 秒以内のカウンターアクション判定
      const winEnd = ts + 60_000;
      const objHit = allEvents.find(
        (e) =>
          e.type === 'ELITE_MONSTER_KILL' &&
          e.timestamp > ts &&
          e.timestamp <= winEnd &&
          (e.killerId === myPid || e.killerTeamId === me.teamId),
      );
      const killHit = allEvents.find(
        (e) =>
          e.type === 'CHAMPION_KILL' &&
          e.timestamp > ts &&
          e.timestamp <= winEnd &&
          (e.killerId === myPid || e.assistingParticipantIds?.includes(myPid)),
      );
      const plateHit = allEvents.find(
        (e) =>
          e.type === 'TURRET_PLATE_DESTROYED' &&
          e.timestamp > ts &&
          e.timestamp <= winEnd &&
          e.killerId === myPid,
      );
      const nextIdx = Math.min(frames.length - 1, mIdx + 1);
      const myJgCsBefore = frames[mIdx]?.participantFrames?.[myPid]?.jungleMinionsKilled ?? 0;
      const myJgCsAfter = frames[nextIdx]?.participantFrames?.[myPid]?.jungleMinionsKilled ?? 0;
      const csDelta = myJgCsAfter - myJgCsBefore;

      let succeeded = false;
      let actionSummary = '60秒以内の明確なリターンなし（縦割り・逆側介入の余地あり）';
      if (objHit) {
        succeeded = true;
        actionSummary = `${MONSTER_JA[objHit.monsterType] || objHit.monsterType}を獲得（最良の交換）`;
      } else if (killHit) {
        succeeded = true;
        actionSummary = `逆${mySide}側でキル/アシスト獲得`;
      } else if (plateHit) {
        succeeded = true;
        actionSummary = `逆${mySide}側でタワープレート獲得`;
      } else if (csDelta >= 4) {
        succeeded = true;
        actionSummary = `即座にキャンプ消化（中立+${csDelta}CS）`;
      }

      counterEvents.push({
        timeStr: fmtMs(ts),
        enemySide,
        mySide,
        succeeded,
        actionSummary,
      });
    }
  }
  const counterSucc = counterEvents.filter((e) => e.succeeded).length;
  const counterActionAudit = {
    opportunities: counterEvents.length,
    succeeded: counterSucc,
    ratePct: counterEvents.length > 0 ? Math.round((counterSucc / counterEvents.length) * 100) : null,
    events: counterEvents,
  };

  // ── 3. 序盤 4:00 通信簿 ──
  let earlyFourMin: EarlyFourMinAudit | null = null;
  if (frames.length > 4 && me) {
    const isJungle = me.lane === 'JUNGLE';
    const f3 = frames[3]?.participantFrames?.[myPid];
    const f4 = frames[4]?.participantFrames?.[myPid];
    const oppF4 = oppPid ? frames[4]?.participantFrames?.[oppPid] : null;
    if (f3 && f4) {
      const csOf = (pf: any) => (isJungle ? (pf.jungleMinionsKilled ?? 0) : (pf.minionsKilled ?? 0) + (pf.jungleMinionsKilled ?? 0));
      const min3Cs = csOf(f3);
      const min4Cs = csOf(f4);
      const min4Level = f4.level ?? 1;
      const min4Gold = f4.totalGold ?? 0;
      const oppMin4Cs = oppF4 ? csOf(oppF4) : null;
      const earlyEv = allEvents.find(
        (e) =>
          e.type === 'CHAMPION_KILL' &&
          (e.timestamp || 0) <= 270_000 &&
          (e.killerId === myPid || e.victimId === myPid || e.assistingParticipantIds?.includes(myPid)),
      );
      const earlyDied = earlyEv?.victimId === myPid;
      const firstActionStr = earlyEv
        ? `${fmtMs(earlyEv.timestamp)} ${earlyEv.victimId === myPid ? 'デス' : earlyEv.killerId === myPid ? 'キル' : 'アシスト'}`
        : null;

      let grade: EarlyFourMinAudit['grade'] = 'B';
      let verdict = '標準的な立ち上がり';
      if (isJungle) {
        if (!earlyDied && min4Cs >= 24 && min4Level >= 4) {
          grade = 'S';
          verdict = '4:00時点で理想的なフルクリア＆Lv4到達（最良の初動）';
        } else if (!earlyDied && min4Cs >= 20 && min4Level >= 4) {
          grade = 'A';
          verdict = '安定した初動クリア＆Lv4到達';
        } else if (earlyDied || min4Cs < 16) {
          grade = 'C';
          verdict = earlyDied ? '4:30以内の序盤デスで1周目テンポ崩壊' : '4:00時点の中立CS不足（クリア速度・ルート要見直し）';
        } else {
          grade = 'B';
          verdict = 'やや遅めの1周目（もう1キャンプ分速められる余地あり）';
        }
      } else {
        if (!earlyDied && min4Cs >= 26) {
          grade = 'S';
          verdict = '4:00まで高CS＆無死の理想的な序盤レーン';
        } else if (!earlyDied && min4Cs >= 20) {
          grade = 'A';
          verdict = '安定した序盤CS維持';
        } else if (earlyDied) {
          grade = 'C';
          verdict = '序盤デスによりレーン主導権を喪失';
        }
      }

      earlyFourMin = {
        isJungle,
        min3Cs,
        min4Cs,
        min4Level,
        min4Gold,
        oppMin4Cs,
        firstActionStr,
        grade,
        verdict,
      };
    }
  }

  // ── 4. オブジェクト出現 60秒前の準備自動採点 ──
  const objEvents = allEvents.filter((e) => e.type === 'ELITE_MONSTER_KILL' && MONSTER_JA[e.monsterType]);
  const objectivePreps: ObjectivePrepItem[] = objEvents.slice(0, 8).map((ev) => {
    const ts = ev.timestamp || 0;
    const securedByUs = ev.killerId === myPid || ev.killerTeamId === me?.teamId || allyPids.includes(ev.killerId);
    const preBought = allEvents.some(
      (e) =>
        e.type === 'ITEM_PURCHASED' &&
        e.participantId === myPid &&
        e.timestamp >= ts - 75_000 &&
        e.timestamp <= ts - 10_000,
    );
    const preWarded = allEvents.some(
      (e) =>
        e.type === 'WARD_PLACED' &&
        e.creatorId === myPid &&
        e.timestamp >= ts - 75_000 &&
        e.timestamp <= ts,
    );
    const noPreDeath = !myDeaths.some((d) => d.timestamp >= ts - 45_000 && d.timestamp <= ts);
    const prepScore = (preBought ? 1 : 0) + (preWarded ? 1 : 0) + (noPreDeath ? 1 : 0);
    return {
      timeStr: fmtMs(ts),
      monsterLabel: MONSTER_JA[ev.monsterType] || ev.monsterType,
      securedByUs,
      preBought,
      preWarded,
      noPreDeath,
      prepScore,
    };
  });

  // ── 5. 15分間ミニマップ動線データ ──
  const maxMin = Math.min(15, frames.length - 1);
  const myPath: MinimapPoint[] = [];
  const enemyPath: MinimapPoint[] = [];
  for (let m = 1; m <= maxMin; m++) {
    const mp = toMapPct(frames[m]?.participantFrames?.[myPid]?.position);
    if (mp) myPath.push({ minute: m, ...mp });
    if (oppPid) {
      const ep = toMapPct(frames[m]?.participantFrames?.[oppPid]?.position);
      if (ep) enemyPath.push({ minute: m, ...ep });
    }
  }

  const pins: MinimapEventPin[] = [];
  for (const e of allEvents) {
    const ts = e.timestamp || 0;
    if (ts > 15 * 60000) continue;
    const m = Math.max(1, Math.ceil(ts / 60000));
    const p = toMapPct(e.position);
    if (!p) continue;

    if (e.type === 'CHAMPION_KILL') {
      if (e.victimId === myPid) {
        pins.push({ minute: m, timeStr: fmtMs(ts), kind: 'death', label: `デス (${champOfPid.get(e.killerId) || '?'})`, ...p });
      } else if (e.killerId === myPid) {
        pins.push({ minute: m, timeStr: fmtMs(ts), kind: 'kill', label: `キル (${champOfPid.get(e.victimId) || '?'})`, ...p });
      } else if (enemyJgPid && (e.killerId === enemyJgPid || e.assistingParticipantIds?.includes(enemyJgPid))) {
        pins.push({ minute: m, timeStr: fmtMs(ts), kind: 'enemy_jg', label: `敵JG露出`, ...p });
      }
    } else if (e.type === 'ELITE_MONSTER_KILL' && MONSTER_JA[e.monsterType]) {
      pins.push({ minute: m, timeStr: fmtMs(ts), kind: 'objective', label: MONSTER_JA[e.monsterType], ...p });
    }
  }

  return {
    deathAutopsies,
    topDeathCauseSummary,
    counterActionAudit,
    earlyFourMin,
    objectivePreps,
    minimap: { myPath, enemyPath, pins },
  };
}

// ============================================================
// 直近 10〜20 試合横断の「高解像度まとめ診断」
// ============================================================

export interface HighResMatchSnapshot {
  matchId: string;
  champion: string;
  analyzedAt: string;
  deathsByCategory: Record<DeathCauseCategory, number>;
  counterOpportunities: number;
  counterSucceeded: number;
  earlyGrade: 'S' | 'A' | 'B' | 'C' | null;
  objCount: number;
  objScoreSum: number;
  objPreBoughtCount: number;
  objPreWardedCount: number;
  objNoPreDeathCount: number;
}

export interface HighResTrendSummary {
  sampleSize: number;
  totalDeaths: number;
  deathBreakdown: {
    category: DeathCauseCategory;
    label: string;
    count: number;
    pct: number;
  }[];
  topDeathCategory: DeathCauseCategory | null;
  counterOpportunities: number;
  counterSucceeded: number;
  counterRatePct: number | null;
  earlyGrades: Record<'S' | 'A' | 'B' | 'C', number>;
  objCount: number;
  objAvgScore: number | null;
  objBuyRatePct: number | null;
  objWardRatePct: number | null;
  objSurviveRatePct: number | null;
  objWeakestAxis: 'buy' | 'ward' | 'survive' | null;
  focusHeadline: string;
}

const DEATH_LABEL_MAP: Record<DeathCauseCategory, string> = {
  tower_dive: 'タワーダイブ死',
  isolated_catch: '孤立キャッチ死',
  solo_kill: 'ソロキル敗北',
  teamfight_burst: '集団戦バースト死',
};

/** 1試合の HighResMatchAnalytics から複数試合集計用の軽量スナップショットを抽出 */
export function extractHighResSnapshot(
  matchId: string,
  champion: string,
  highRes: HighResMatchAnalytics,
): HighResMatchSnapshot {
  const deathsByCategory: Record<DeathCauseCategory, number> = {
    tower_dive: 0,
    isolated_catch: 0,
    solo_kill: 0,
    teamfight_burst: 0,
  };
  for (const d of highRes.deathAutopsies) {
    deathsByCategory[d.category] = (deathsByCategory[d.category] || 0) + 1;
  }

  let objScoreSum = 0;
  let objPreBoughtCount = 0;
  let objPreWardedCount = 0;
  let objNoPreDeathCount = 0;
  for (const o of highRes.objectivePreps) {
    objScoreSum += o.prepScore;
    if (o.preBought) objPreBoughtCount += 1;
    if (o.preWarded) objPreWardedCount += 1;
    if (o.noPreDeath) objNoPreDeathCount += 1;
  }

  return {
    matchId,
    champion,
    analyzedAt: new Date().toISOString(),
    deathsByCategory,
    counterOpportunities: highRes.counterActionAudit.opportunities,
    counterSucceeded: highRes.counterActionAudit.succeeded,
    earlyGrade: highRes.earlyFourMin?.grade ?? null,
    objCount: highRes.objectivePreps.length,
    objScoreSum,
    objPreBoughtCount,
    objPreWardedCount,
    objNoPreDeathCount,
  };
}

/** 複数試合スナップショットを横断集計し、1試合のブレを除いた「本当の癖」を抽出 */
export function aggregateHighResTrends(snapshots: HighResMatchSnapshot[]): HighResTrendSummary {
  const deduped = new Map<string, HighResMatchSnapshot>();
  for (const s of snapshots) {
    if (s && s.matchId) deduped.set(s.matchId, s);
  }
  const list = [...deduped.values()].slice(0, 20);
  const sampleSize = list.length;

  const deathCounts: Record<DeathCauseCategory, number> = {
    tower_dive: 0,
    isolated_catch: 0,
    solo_kill: 0,
    teamfight_burst: 0,
  };
  let counterOpportunities = 0;
  let counterSucceeded = 0;
  const earlyGrades: Record<'S' | 'A' | 'B' | 'C', number> = { S: 0, A: 0, B: 0, C: 0 };
  let objCount = 0;
  let objScoreSum = 0;
  let objPreBoughtCount = 0;
  let objPreWardedCount = 0;
  let objNoPreDeathCount = 0;

  for (const s of list) {
    for (const k of Object.keys(deathCounts) as DeathCauseCategory[]) {
      deathCounts[k] += s.deathsByCategory?.[k] || 0;
    }
    counterOpportunities += s.counterOpportunities || 0;
    counterSucceeded += s.counterSucceeded || 0;
    if (s.earlyGrade && earlyGrades[s.earlyGrade] !== undefined) {
      earlyGrades[s.earlyGrade] += 1;
    }
    objCount += s.objCount || 0;
    objScoreSum += s.objScoreSum || 0;
    objPreBoughtCount += s.objPreBoughtCount || 0;
    objPreWardedCount += s.objPreWardedCount || 0;
    objNoPreDeathCount += s.objNoPreDeathCount || 0;
  }

  const totalDeaths = Object.values(deathCounts).reduce((a, b) => a + b, 0);
  const deathBreakdown = (Object.keys(deathCounts) as DeathCauseCategory[])
    .map((category) => ({
      category,
      label: DEATH_LABEL_MAP[category],
      count: deathCounts[category],
      pct: totalDeaths > 0 ? Math.round((deathCounts[category] / totalDeaths) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const topDeathCategory = deathBreakdown[0]?.count > 0 ? deathBreakdown[0].category : null;
  const counterRatePct =
    counterOpportunities > 0 ? Math.round((counterSucceeded / counterOpportunities) * 100) : null;

  const objAvgScore = objCount > 0 ? Math.round((objScoreSum / objCount) * 10) / 10 : null;
  const objBuyRatePct = objCount > 0 ? Math.round((objPreBoughtCount / objCount) * 100) : null;
  const objWardRatePct = objCount > 0 ? Math.round((objPreWardedCount / objCount) * 100) : null;
  const objSurviveRatePct = objCount > 0 ? Math.round((objNoPreDeathCount / objCount) * 100) : null;

  let objWeakestAxis: 'buy' | 'ward' | 'survive' | null = null;
  if (objCount > 0) {
    const axes: { key: 'buy' | 'ward' | 'survive'; pct: number }[] = [
      { key: 'buy', pct: objBuyRatePct ?? 100 },
      { key: 'ward', pct: objWardRatePct ?? 100 },
      { key: 'survive', pct: objSurviveRatePct ?? 100 },
    ];
    axes.sort((a, b) => a.pct - b.pct);
    objWeakestAxis = axes[0].key;
  }

  // 最優先テーマの自動サマリー
  let focusHeadline = '試合データを蓄積中です。直近試合を開くか一括集計すると癖が見えてきます。';
  if (sampleSize > 0) {
    if (topDeathCategory === 'isolated_catch' && deathBreakdown[0].pct >= 40) {
      focusHeadline = `全${totalDeaths}デスの ${deathBreakdown[0].pct}% が「孤立キャッチ死」。敵JGが見えていない時の深追いを最優先で減らしましょう。`;
    } else if (objWardRatePct !== null && objWardRatePct < 45) {
      focusHeadline = `オブジェクト60秒前の視界設置率が ${objWardRatePct}% と最大のボトルネック。湧き1分前のコントロールワード設置を習慣化しましょう。`;
    } else if (counterRatePct !== null && counterRatePct < 45) {
      focusHeadline = `敵JG露出時の60秒以内カウンター率が ${counterRatePct}%。逆サイド露出を見たら即座に中立・プレート・オブジェクトへ変換しましょう。`;
    } else if (topDeathCategory) {
      focusHeadline = `直近${sampleSize}試合の最多デス要因は「${DEATH_LABEL_MAP[topDeathCategory]}（${deathBreakdown[0].pct}%）」。ここを1試合1回減らすだけで勝率が安定します。`;
    } else {
      focusHeadline = `直近${sampleSize}試合は全体的に高水準の安定感です。今のプロセスを維持しましょう。`;
    }
  }

  return {
    sampleSize,
    totalDeaths,
    deathBreakdown,
    topDeathCategory,
    counterOpportunities,
    counterSucceeded,
    counterRatePct,
    earlyGrades,
    objCount,
    objAvgScore,
    objBuyRatePct,
    objWardRatePct,
    objSurviveRatePct,
    objWeakestAxis,
    focusHeadline,
  };
}
