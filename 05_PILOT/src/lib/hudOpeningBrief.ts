/**
 * 開幕90秒自動ブリーフ用：軽量3レーンガンク優先度計算（0ms・バンドル軽量）
 *
 * 巨大な champions_detail_map.json (50MB) を読み込まず、
 * champion_gank_dict.json（数KB）と Live Client Data の10人構成のみから
 * TOP / MID / BOT のガンクしやすさ（狙い目 / 普通 / 危険）を判定する。
 */

import championGankDict from '@/data/champion_gank_dict.json';
import { normalizeChampionName } from './championNames';
import { normalizeToHudLane } from './roleNormalizer';

interface GankProfile {
  hasHardCC: boolean;
  hasSoftCC: boolean;
  hasMobility: boolean;
}

export interface OpeningGankLaneItem {
  lane: 'TOP' | 'MID' | 'BOT';
  status: '狙い目' | '普通' | '危険';
  tone: 'emerald' | 'amber' | 'rose';
  reason: string;
}

const gankMap = (championGankDict as unknown as {
  champions: Record<string, GankProfile>;
}).champions;

function lookupProfile(rawChamp: string): GankProfile | null {
  if (!rawChamp) return null;
  const norm = normalizeChampionName(rawChamp);
  if (gankMap[norm]) return gankMap[norm];
  const lower = norm.toLowerCase();
  const key = Object.keys(gankMap).find((k) => k.toLowerCase() === lower);
  return key ? gankMap[key] : null;
}

export function computeOpeningGankLanes(params: {
  allPlayers: Array<{ championName: string; team: string; position?: string }> | null | undefined;
  myTeam: string | null | undefined;
}): OpeningGankLaneItem[] {
  const { allPlayers, myTeam } = params;
  if (!Array.isArray(allPlayers) || allPlayers.length === 0 || !myTeam) return [];

  const lanes: Array<{ key: 'TOP' | 'MID' | 'BOT'; hudKeys: string[] }> = [
    { key: 'TOP', hudKeys: ['TOP'] },
    { key: 'MID', hudKeys: ['MID'] },
    { key: 'BOT', hudKeys: ['BOT', 'SUP'] },
  ];

  const results: OpeningGankLaneItem[] = [];
  for (const cfg of lanes) {
    const allies = allPlayers.filter(
      (p) => p.team === myTeam && cfg.hudKeys.includes(normalizeToHudLane(p.position) ?? ''),
    );
    const enemies = allPlayers.filter(
      (p) => p.team !== myTeam && cfg.hudKeys.includes(normalizeToHudLane(p.position) ?? ''),
    );
    if (allies.length === 0 || enemies.length === 0) continue;

    const allyProfiles = allies.map((p) => lookupProfile(p.championName)).filter(Boolean) as GankProfile[];
    const enemyProfiles = enemies.map((p) => lookupProfile(p.championName)).filter(Boolean) as GankProfile[];
    if (allyProfiles.length === 0 || enemyProfiles.length === 0) continue;

    const allyHardCC = allyProfiles.some((p) => p.hasHardCC);
    const enemyMobility = enemyProfiles.some((p) => p.hasMobility);

    if (allyHardCC && !enemyMobility) {
      results.push({
        lane: cfg.key,
        status: '狙い目',
        tone: 'emerald',
        reason: '味方確定CC＋敵ベタ足',
      });
    } else if (!allyHardCC && enemyMobility) {
      results.push({
        lane: cfg.key,
        status: '危険',
        tone: 'rose',
        reason: '味方CC薄＋敵ブリンク有',
      });
    } else {
      results.push({
        lane: cfg.key,
        status: '普通',
        tone: 'amber',
        reason: allyHardCC ? '味方CC有・敵機動力注意' : 'ウェーブ引き込み待ち',
      });
    }
  }

  return results;
}
