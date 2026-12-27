// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/coachBuildContext.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/coachBuildContext.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

/**
 * 試合後コーチ向けのビルド・耐久装備コンテキスト抽出ユーティリティ。
 *
 * - タイムラインのアイテム売買イベントから「デス時点」で相手が所持していた
 *   耐久・防御装備（マーキュリーブーツ、シールドボウ、デスダンス、ゾーニャ等）を復元する。
 * - 自分のコア購入順（時刻付き）＋最終ビルドと、相手構成の最終ビルド・耐久装備を
 *   AIプロンプト用の実測ブロックとして整形する。
 */

export interface TimelineItemEvent {
  type: string;
  timestamp: number;
  participantId?: number;
  itemId?: number;
  beforeId?: number;
  afterId?: number;
}

export interface MyItemPurchase {
  timestamp: number;
  sec: number;
  min: number;
  itemId: number;
  itemName: string;
}

export interface ParticipantBuildInput {
  puuid?: string;
  championName: string;
  lane?: string;
  kills: number;
  deaths: number;
  assists: number;
  item0?: number;
  item1?: number;
  item2?: number;
  item3?: number;
  item4?: number;
  item5?: number;
  item6?: number;
}

/** ワンコン・バースト計算やファイト判断に直結する主要耐久・防御アイテムID */
export const DEFENSIVE_ITEM_FALLBACK_NAMES: Record<number, string> = {
  // ブーツ
  3111: 'マーキュリー ブーツ',
  3047: 'プレート スチールキャップ',
  // ファイター / ADC 耐久・シールド
  6673: 'イモータル シールドボウ',
  6333: 'デス ダンス',
  3053: 'ステラックの篭手',
  3156: 'マルモティウスの胃袋',
  3026: 'ガーディアン エンジェル',
  3091: 'ウィッツ エンド',
  3139: 'マーキュリアル シミター',
  3814: 'ナイト エッジ',
  // AP / メイジ耐久
  3157: 'ゾーニャの砂時計',
  3102: 'バンシー ヴェール',
  3027: 'ロッド オブ エイジス',
  // タンク防具
  3065: 'スピリット ビサージュ',
  4401: '自然の力',
  2504: 'ケイニック ルーケルン',
  3075: 'ソーンメイル',
  3143: 'ランデュイン オーメン',
  3110: 'フローズン ハート',
  3742: 'デッド マン プレート',
  3068: 'サンファイア イージス',
  6665: '変幻自在のジャック＝ショー',
  3084: '心の鋼',
  3083: 'ワーモグ アーマー',
  3190: 'ソラリのロケット',
  3109: '騎士の誓い',
  // ワンコン阻害が大きい主要防具素材
  3155: 'ヘクスドリンカー',
  1057: 'ネガトロン クローク',
  3191: 'シーカー アームガード',
};

export function isDefensiveItem(itemId: number): boolean {
  return Object.prototype.hasOwnProperty.call(DEFENSIVE_ITEM_FALLBACK_NAMES, itemId);
}

export function resolveItemLabel(itemId: number, itemNames?: Map<number, string>): string {
  return itemNames?.get(itemId) || DEFENSIVE_ITEM_FALLBACK_NAMES[itemId] || `Item#${itemId}`;
}

/**
 * タイムラインのアイテムイベントを再生し、指定時刻時点で対象プレイヤーが所持していた
 * 耐久・防御アイテム名の一覧を返す（重複排除・購入順）。
 */
export function getDefensiveItemsAtTimestamp(
  events: TimelineItemEvent[],
  participantId: number,
  atTimestamp: number,
  itemNames?: Map<number, string>,
): string[] {
  const inventory: number[] = [];

  for (const ev of events) {
    if (ev.timestamp > atTimestamp) break;
    if (ev.participantId !== participantId) continue;

    if (ev.type === 'ITEM_PURCHASED' && typeof ev.itemId === 'number' && ev.itemId > 0) {
      inventory.push(ev.itemId);
    } else if (
      (ev.type === 'ITEM_SOLD' || ev.type === 'ITEM_DESTROYED') &&
      typeof ev.itemId === 'number'
    ) {
      const idx = inventory.lastIndexOf(ev.itemId);
      if (idx !== -1) inventory.splice(idx, 1);
    } else if (ev.type === 'ITEM_UNDO') {
      if (typeof ev.beforeId === 'number' && ev.beforeId > 0) {
        const idx = inventory.lastIndexOf(ev.beforeId);
        if (idx !== -1) inventory.splice(idx, 1);
      }
      if (typeof ev.afterId === 'number' && ev.afterId > 0) {
        inventory.push(ev.afterId);
      }
    }
  }

  const seen = new Set<number>();
  const labels: string[] = [];
  for (const id of inventory) {
    if (!isDefensiveItem(id) || seen.has(id)) continue;
    seen.add(id);
    labels.push(resolveItemLabel(id, itemNames));
  }
  return labels;
}

/** HP と最大 HP から 0〜100 の整数パーセントを算出する（無効値時は null） */
export function calcHpPercent(health: unknown, healthMax: unknown): number | null {
  const h = Number(health);
  const m = Number(healthMax);
  if (!Number.isFinite(h) || !Number.isFinite(m) || m <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((h / m) * 100)));
}

function extractFinalItemIds(p: ParticipantBuildInput): number[] {
  return [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5].filter(
    (id): id is number => typeof id === 'number' && id > 0,
  );
}

function formatSecShort(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 自分の購入順・最終ビルドと、相手5人の最終ビルド・耐久装備をまとめた
 * AIコーチ用の実測ブロックを組み立てる。
 */
export function buildBuildAuditBlock(params: {
  me: ParticipantBuildInput;
  enemyLaner?: ParticipantBuildInput | null;
  enemies: ParticipantBuildInput[];
  myItemPurchases: MyItemPurchase[];
  itemNames?: Map<number, string>;
}): string {
  const { me, enemyLaner, enemies, myItemPurchases, itemNames } = params;

  const purchaseOrder =
    myItemPurchases.length > 0
      ? myItemPurchases.map((it) => `${formatSecShort(it.sec)} ${it.itemName}`).join(' → ')
      : 'タイムライン記録なし';

  const myFinalNames = extractFinalItemIds(me).map((id) => resolveItemLabel(id, itemNames));
  const lines: string[] = [
    `・自分のコア購入順: ${purchaseOrder}`,
    `・自分の最終ビルド(${me.championName}): ${myFinalNames.join(' / ') || 'なし'}`,
  ];

  // 対面＋育っている順に敵の最終ビルドと耐久装備を列挙
  const sortedEnemies = [...enemies].sort((a, b) => {
    const aIsOpp = enemyLaner && a.championName === enemyLaner.championName ? 1 : 0;
    const bIsOpp = enemyLaner && b.championName === enemyLaner.championName ? 1 : 0;
    if (aIsOpp !== bIsOpp) return bIsOpp - aIsOpp;
    return b.kills - a.kills;
  });

  for (const en of sortedEnemies) {
    const ids = extractFinalItemIds(en);
    const allNames = ids.map((id) => resolveItemLabel(id, itemNames));
    const defNames = ids.filter(isDefensiveItem).map((id) => resolveItemLabel(id, itemNames));
    const oppTag = enemyLaner && en.championName === enemyLaner.championName ? '[対面]' : '';
    const defNote = defNames.length > 0 ? ` 〔耐久: ${defNames.join(', ')}〕` : '';
    lines.push(
      `・敵 ${en.championName}${oppTag} (${en.kills}/${en.deaths}/${en.assists}): ${allNames.join(' / ') || 'なし'}${defNote}`,
    );
  }

  return lines.join('\n');
}
