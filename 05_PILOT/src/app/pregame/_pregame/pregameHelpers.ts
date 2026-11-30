import championsDetailMap from '@/data/champions_detail_map.json';
import { JG_MATCHUP_PROFILES } from '@/data/jg_matchups';
import { detectChampionArchetype, getPresetBuildDetails } from '@/lib/archetype';
import { translateItem } from '@/lib/itemTranslator';
import type { LiveRosterEntry } from '@/app/coach/ScoutTab';
import type { ChampionDetail } from '@/app/_champions/types';

export interface GankLaneReport {
  lane: 'TOP' | 'MID' | 'BOT';
  laneLabel: string;
  allyChamp: string;
  enemyChamp: string;
  status: '狙い目' | '普通' | '危険' | 'データ不足（未判定）';
  statusColor: 'green' | 'yellow' | 'red' | 'gray';
  reason: string;
  missingDataNotes: string[];
}

export interface PregameBriefData {
  myChamp: string;
  enemyChamp: string;
  isLiveDetected: boolean;
  riotIdUsed: string;
  // 1. ヘッダー情報
  header: {
    myChampJa: string;
    enemyChampJa: string;
  };
  // 2. 対面の要点（最重要3点）
  matchupPoints: string[];
  // 3. 序盤プラン
  earlyPlan: {
    planType: string;
    badge: string;
    summary: string;
    steps: string[];
  };
  // 4. ガンク判断パネル（3レーン）
  gankLanes: GankLaneReport[];
  // 5. 敵JGの警戒タイミング
  enemyAlert: {
    spikes: string[];
    invadeRisk: string;
    keySkills: string[];
  };
  // 6. 自分のビルド・ルーン要点
  myBuild: {
    firstCore: string;
    coreItems: string[];
    runes: string;
    skillOrder: string;
  };
  // 7. 関連資料
  relatedIntel: Array<{
    id: string | number;
    title: string;
    type: 'article' | 'video';
    url?: string;
  }>;
}

const map = championsDetailMap as unknown as Record<string, ChampionDetail>;

export function resolveChampionDetail(champId: string): ChampionDetail | null {
  if (!champId) return null;
  if (map[champId]) return map[champId];
  const foundKey = Object.keys(map).find(
    (k) => k.toLowerCase() === champId.toLowerCase()
  );
  return foundKey ? map[foundKey] : null;
}

export function getChampionJaName(champId: string): string {
  const d = resolveChampionDetail(champId);
  return d?.jpName || champId;
}

/**
 * 2. 対面の要点：敵JGとのマッチアップ知識から最重要3点
 */
export function extractKeyMatchupPoints(
  myChampId: string,
  enemyChampId: string,
  sentinelStrategy?: string | null
): string[] {
  const points: string[] = [];

  // ① matchup_sentinel の直接メモがあれば最優先
  if (sentinelStrategy && sentinelStrategy.trim()) {
    const lines = sentinelStrategy
      .split(/\n+/)
      .map((l) => l.replace(/^[・\-\*\d\.\s]+/, '').trim())
      .filter(Boolean);
    for (const l of lines) {
      if (points.length < 3 && l.length > 5) points.push(l);
    }
  }

  // ② 敵JGのプロファイル（JG_MATCHUP_PROFILES）
  const enemyProf = JG_MATCHUP_PROFILES[enemyChampId];
  if (enemyProf) {
    const specificAdvice = enemyProf.adviceList?.find(
      (a) => a.myChampId.toLowerCase() === myChampId.toLowerCase()
    );
    if (specificAdvice && points.length < 3) {
      points.push(`【対面法則】${specificAdvice.headline}（${specificAdvice.keyRule}）`);
    }
    if (enemyProf.coreWeakness && points.length < 3) {
      points.push(`【敵JGの急所】${enemyProf.coreWeakness}`);
    }
  }

  // ③ 自分の詳細 facts
  const myDetail = resolveChampionDetail(myChampId);
  if (myDetail?.facts?.weaknesses && myDetail.facts.weaknesses.length > 0 && points.length < 3) {
    const w = myDetail.facts.weaknesses[0].replace(/^[・\s]+/, '').slice(0, 90);
    points.push(`【自陣の隙】${w}`);
  }

  // ④ 敵の詳細 facts
  const enemyDetail = resolveChampionDetail(enemyChampId);
  if (enemyDetail?.facts?.strengths && enemyDetail.facts.strengths.length > 0 && points.length < 3) {
    const s = enemyDetail.facts.strengths[0].replace(/^[・\s]+/, '').slice(0, 90);
    points.push(`【敵の強み】${s}`);
  }

  // 不足時のフォールバック
  if (points.length === 0) {
    points.push('対面固有の登録メモはありません。敵主要スキルのCDとLv3/Lv6スパイクを意識して立ち回りましょう。');
  }

  return points.slice(0, 3);
}

/**
 * 3. 序盤プラン：EarlyJunglePathingCardのロジック再利用
 */
export function getEarlyJunglePlan(
  myChampId: string,
  enemyChampId: string,
  myClearSec?: number | null,
  enemyClearSec?: number | null
): PregameBriefData['earlyPlan'] {
  const myDetail = resolveChampionDetail(myChampId);
  const enemyDetail = resolveChampionDetail(enemyChampId);

  const myArchetype = detectChampionArchetype(myChampId, myDetail?.tags || [], myDetail?.info, '', 'JG');
  const enemyArchetype = detectChampionArchetype(enemyChampId, enemyDetail?.tags || [], enemyDetail?.info, '', 'JG');

  const mySpikeEarly = myArchetype === 'ad_assassin' || myArchetype === 'ad_fighter' ? 4 : 3;
  const enemySpikeEarly = enemyArchetype === 'ad_assassin' || enemyArchetype === 'ad_fighter' ? 4 : 3;

  const isEarlyStronger = mySpikeEarly > enemySpikeEarly;
  const isEarlyWeaker = mySpikeEarly < enemySpikeEarly;
  const hasBothClearTimes = myClearSec != null && enemyClearSec != null;
  const isFasterClear = hasBothClearTimes ? (myClearSec! < enemyClearSec!) : false;

  let planType = '2:55 スカトル勝負型';
  let badge = '⚔️ スカトル勝負';
  let summary = '';
  const steps: string[] = [];

  if (isEarlyStronger) {
    planType = '2:55 スカトル勝負型';
    badge = '⚔️ スカトル勝負';
    summary = `Lv3でのタイマンが有利。同サイドスカトル（2:55〜）で強気に衝突・キルを狙うプラン。`;
    steps.push('敵JGと同サイドで終わるよう周回（敵赤予想ならボット側スタートフルクリア）。');
    steps.push('2:55スカトルで敵JGと遭遇時はレーン主導権を確認して強気に交戦。');
    steps.push('スカトル確保後、隣接レーンへのLv4即時ガンクまたは敵ジャングル侵入。');
  } else if (isEarlyWeaker) {
    planType = '逆サイド回避・ファーム型';
    badge = '🛡️ 逆サイド回避';
    summary = `序盤タイマンで不利。敵JGと逆サイドのスカトルを安全に取り、Lv6先行を目指すプラン。`;
    steps.push('敵JGと逆サイドで終わる周回ルートを選択して衝突を完全回避。');
    steps.push('2:55スカトルは敵と鉢合わない逆側を狩り、無駄な交戦を拒否。');
    steps.push('フルクリア後は無理なガンクをせず即リコール（靴＋素材購入）でテンポ維持。');
  } else {
    planType = isFasterClear ? '2:55 スカトル先着型' : 'レーン主導権連動型';
    badge = isFasterClear ? '⚡ 速度先着' : '⚖️ 状況対応';
    summary = isFasterClear
      ? `クリア速度で先行できるため、2:55スカトルに先着して視界確保・有利トレードを狙うプラン。`
      : `レーナーの初期主導権（プッシュ状況）に合わせてスカトル争奪を判断する柔軟プラン。`;
    steps.push('味方リーシュを受けて最速フルクリアを開始。');
    steps.push('2:50時点で隣接レーナーの寄りを確認し、寄れない場合は逆スカトルへ反転。');
    steps.push('スカトル確保後、HP8割以上ならガンク、削られていれば即リコール。');
  }

  return { planType, badge, summary, steps };
}

/**
 * 4. ガンク判断パネル：TOP/MID/BOT
 * SPEC: ガンク判定のデータが不足する場合はロジックを発明せず、不足分をDAILY_LOGに報告して止まること
 */
export function evaluateGankLanes(
  lanes: { lane: 'TOP' | 'MID' | 'BOT'; ally: string; enemy: string; enemyParticipant?: any }[]
): GankLaneReport[] {
  const LANE_LABELS: Record<string, string> = {
    TOP: 'TOP レーン',
    MID: 'MID レーン',
    BOT: 'BOT (ADC+SUP)',
  };

  return lanes.map(({ lane, ally, enemy, enemyParticipant }) => {
    const allyName = ally ? getChampionJaName(ally) : '味方未設定';
    const enemyName = enemy ? getChampionJaName(enemy) : '敵未設定';

    const missingNotes: string[] = [];
    missingNotes.push('CC/セットアップ性能の構造化データ未整備');
    missingNotes.push('逃げ性能（ブリンク/離脱）の構造化データ未整備');
    missingNotes.push('レーン直接対面相性勝率データの未整備');

    // 既存の実測データ（ライブ参加者の直近戦績）がある場合のみ客観的事実を理由に反映
    if (enemyParticipant) {
      if (enemyParticipant.isTilted) {
        return {
          lane,
          laneLabel: LANE_LABELS[lane],
          allyChamp: ally || 'Unknown',
          enemyChamp: enemy || 'Unknown',
          status: '狙い目',
          statusColor: 'green',
          reason: `敵${enemyName}が直近${enemyParticipant.consecutiveLosses}連敗中（ティルト警戒）。精神的隙あり。`,
          missingDataNotes: missingNotes,
        };
      }
      if (enemyParticipant.winRate != null && enemyParticipant.winRate <= 35) {
        return {
          lane,
          laneLabel: LANE_LABELS[lane],
          allyChamp: ally || 'Unknown',
          enemyChamp: enemy || 'Unknown',
          status: '狙い目',
          statusColor: 'green',
          reason: `敵${enemyName}の直近勝率が${enemyParticipant.winRate}%と低調。レーン圧殺の好機。`,
          missingDataNotes: missingNotes,
        };
      }
      if (enemyParticipant.isOtp && enemyParticipant.otpChampion === enemy) {
        return {
          lane,
          laneLabel: LANE_LABELS[lane],
          allyChamp: ally || 'Unknown',
          enemyChamp: enemy || 'Unknown',
          status: '普通',
          statusColor: 'yellow',
          reason: `敵${enemyName}はOTP（熟練度高）。ガンク時のスキル回避や返り討ちに警戒。`,
          missingDataNotes: missingNotes,
        };
      }
    }

    // 判定ロジックを発明せず、データ不足を明記して安全側に倒す
    return {
      lane,
      laneLabel: LANE_LABELS[lane],
      allyChamp: ally || '未指定',
      enemyChamp: enemy || '未指定',
      status: 'データ不足（未判定）',
      statusColor: 'gray',
      reason: ally && enemy
        ? `${allyName} vs ${enemyName}: 詳細CC・相性判定データ不足のため自動判定を停止。レーン状況を目視確認。`
        : '参加者情報が不足しています。',
      missingDataNotes: missingNotes,
    };
  });
}

/**
 * 5. 敵JGの警戒タイミング
 */
export function getEnemyJgAlertTiming(
  enemyChampId: string
): PregameBriefData['enemyAlert'] {
  const detail = resolveChampionDetail(enemyChampId);
  const profile = JG_MATCHUP_PROFILES[enemyChampId];

  const spikes: string[] = [];
  let invadeRisk = profile?.invadeRisk || '中（標準的）';

  if (profile?.clearStyle) {
    spikes.push(`【周回傾向】${profile.clearStyle}`);
  }

  if (detail?.facts?.powerSpikes) {
    const firstLine = detail.facts.powerSpikes.split('\n')[0].replace(/^[・\s]+/, '').slice(0, 100);
    spikes.push(`【スパイク】${firstLine}`);
  } else {
    spikes.push('【スパイク】Lv3（全スキル解禁）およびLv6（アルティメット習得時）に警戒。');
  }

  // 主要スキル
  const keySkills: string[] = [];
  if (detail?.spells) {
    detail.spells.forEach((s: any) => {
      if (s.name && (s.id.endsWith('Q') || s.id.endsWith('R') || s.id.endsWith('E'))) {
        const cd = s.cooldownBurn ? `CD: ${s.cooldownBurn}秒` : '';
        keySkills.push(`${s.name} (${s.id.slice(-1)}): ${cd}`);
      }
    });
  }

  return {
    spikes: spikes.slice(0, 2),
    invadeRisk,
    keySkills: keySkills.slice(0, 3),
  };
}

/**
 * 6. 自分のビルド・ルーン要点
 */
export function getMyBuildSummary(
  myChampId: string,
  customDict?: Record<string, string>
): PregameBriefData['myBuild'] {
  const detail = resolveChampionDetail(myChampId);
  const archetype = detectChampionArchetype(myChampId, detail?.tags || [], detail?.info, '', 'JG');

  // 実測ビルドがあれば優先
  const measured = detail?.facts?.measuredBuilds?.JG;
  const rawItems: string[] = measured?.core?.length
    ? measured.core.map((c: any) => c.name)
    : (detail?.facts?.trendItems || []);
  const coreItems = rawItems.map((it: string) => translateItem(it, customDict));

  const preset = getPresetBuildDetails(archetype, 'standard', rawItems, '', customDict, myChampId);

  const keystone = measured?.keystone?.name || detail?.facts?.trendRunes?.keystone || preset.runes || '電撃 / 征服者';
  const skillOrder = detail?.facts?.skillOrder?.join(' > ') || 'Q > E > W';

  return {
    firstCore: coreItems[0] || preset.firstCore || '標準1stコア',
    coreItems: coreItems.slice(0, 3),
    runes: keystone,
    skillOrder,
  };
}

/**
 * 7. 関連資料：ライブラリ・動画へのリンク
 */
export function getRelatedIntelArticles(
  myChampId: string,
  enemyChampId: string
): PregameBriefData['relatedIntel'] {
  const detail = resolveChampionDetail(myChampId);
  const related: PregameBriefData['relatedIntel'] = [];

  const q = enemyChampId.toLowerCase();

  // ライブラリ記事から対面相手に言及しているものを抽出
  if (detail?.libraryKnowledge) {
    for (const item of detail.libraryKnowledge) {
      const text = `${item.title} ${item.snippet || ''}`.toLowerCase();
      if (text.includes(q)) {
        related.push({
          id: item.id,
          title: item.title,
          type: 'article',
          url: `/library?id=${item.id}`,
        });
      }
    }
  }

  // 動画バイブルから抽出
  if (detail?.videoBibles) {
    for (const vb of detail.videoBibles) {
      const text = `${vb.title} ${vb.videoTitle || ''}`.toLowerCase();
      if (text.includes(q)) {
        related.push({
          id: vb.id,
          title: vb.title || vb.videoTitle || '実戦解析動画',
          type: 'video',
          url: vb.videoUrl,
        });
      }
    }
  }

  return related.slice(0, 3);
}

/**
 * 参加者リスト（LiveRosterEntry[]）から各レーンの顔ぶれを割り振る
 */
export function assignParticipantsToLanes(
  roster: LiveRosterEntry[],
  preferredRoles: Record<string, string> = {}
): { ally: Record<string, string>; enemy: Record<string, string> } {
  const assignTeam = (isEnemy: boolean) => {
    const team = roster.filter((p) => p.isEnemy === isEnemy);
    const jg = team.find((p) => p.isJungle);
    const laners = team.filter((p) => !p.isJungle);

    const assigned: Record<string, string> = {
      TOP: '',
      JG: jg?.champion || '',
      MID: '',
      BOT: '',
      SUP: '',
    };

    let remainingSlots: string[] = ['TOP', 'MID', 'BOT', 'SUP'];
    let remainingLaners = [...laners];

    // 1巡目: 希望ロールが空いていれば配置
    remainingLaners = remainingLaners.filter((l) => {
      const pref = preferredRoles[l.champion];
      if (pref && remainingSlots.includes(pref) && !assigned[pref]) {
        assigned[pref] = l.champion;
        remainingSlots = remainingSlots.filter((s) => s !== pref);
        return false;
      }
      return true;
    });

    // 2巡目: 残りを空きスロットへ
    remainingLaners.forEach((l, i) => {
      const slot = remainingSlots[i];
      if (slot) assigned[slot] = l.champion;
    });

    return assigned;
  };

  return {
    ally: assignTeam(false),
    enemy: assignTeam(true),
  };
}
