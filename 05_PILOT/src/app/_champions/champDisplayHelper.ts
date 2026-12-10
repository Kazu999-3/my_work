import championsSummary from '@/data/champions_summary.json';

/**
 * DataDragon 内部 ID（MonkeyKing, Nunu, Renata 等）を自然な英語表示名・日本語名へ整形し、
 * laneMeta（opgg_lane_meta_stats）のキー名表記揺れ（Nunu & Willump / Renata Glasc 等）を吸収する。
 */

const JP_NAME_BY_LOWER: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const c of championsSummary as { id: string; jpName: string }[]) {
    if (c.id && c.jpName) {
      map[c.id.toLowerCase()] = c.jpName;
    }
  }
  map['wukong'] = map['monkeyking'] || 'ウーコン';
  return map;
})();

export function getChampionJaName(idOrName: string | null | undefined): string {
  if (!idOrName) return '';
  const trimmed = String(idOrName).trim();
  const normalized = trimmed.toLowerCase().replace(/[\s'.&]/g, '');
  return JP_NAME_BY_LOWER[trimmed.toLowerCase()] || JP_NAME_BY_LOWER[normalized] || trimmed;
}

const DISPLAY_NAME_MAP: Record<string, string> = {
  MonkeyKing: 'Wukong',
  Nunu: 'Nunu & Willump',
  Renata: 'Renata Glasc',
  AurelionSol: 'Aurelion Sol',
  Belveth: "Bel'Veth",
  Chogath: "Cho'Gath",
  DrMundo: 'Dr. Mundo',
  FiddleSticks: 'Fiddlesticks',
  JarvanIV: 'Jarvan IV',
  Kaisa: "Kai'Sa",
  Khazix: "Kha'Zix",
  KogMaw: "Kog'Maw",
  KSante: "K'Sante",
  Leblanc: 'LeBlanc',
  LeeSin: 'Lee Sin',
  MasterYi: 'Master Yi',
  MissFortune: 'Miss Fortune',
  RekSai: "Rek'Sai",
  TahmKench: 'Tahm Kench',
  TwistedFate: 'Twisted Fate',
  Velkoz: "Vel'Koz",
  XinZhao: 'Xin Zhao',
};

const META_KEY_ALIASES: Record<string, string[]> = {
  Nunu: ['Nunu', 'Nunu & Willump', 'Nunu&Willump'],
  Renata: ['Renata', 'Renata Glasc', 'RenataGlasc'],
  MonkeyKing: ['MonkeyKing', 'Wukong'],
};

export function formatChampionEnglishName(id: string): string {
  return DISPLAY_NAME_MAP[id] || id;
}

export function lookupLaneMetaEntry(laneMeta: any, laneKey: string, champId: string): any {
  const bucket = laneMeta?.lanes?.[laneKey];
  if (!bucket) return null;
  const candidates = META_KEY_ALIASES[champId] || [champId, formatChampionEnglishName(champId)];
  for (const key of candidates) {
    if (bucket[key]) return bucket[key];
  }
  return null;
}
