/**
 * SPEC 55: 気づきプール（@yuumisokuhou「たった一つの気づき」取り入れ）
 * 既存6指標（missionLoop.ts の MISSION_METRICS.focus）と重複しない実践的なワンポイント気づき集。
 * 「今の課題（MissionCard）」および「試合前ブリーフ」で共通表示・切替する。
 */

export interface InsightItem {
  id: string;
  title: string;
  detail: string;
  category: 'テンポ' | 'レーン' | 'マップ' | '交戦' | 'メンタル';
}

export const INSIGHT_POOL: InsightItem[] = [
  {
    id: 'recall-timing',
    title: 'マップに長居せずリコールする',
    detail: '1,000G以上抱えたまま戦うと実質アイテム差で負ける。押し切ったら欲張らず即リコール。',
    category: 'テンポ',
  },
  {
    id: 'xp-over-cs',
    title: 'ミニオンよりまず経験値',
    detail: '不利対面で1CSのために大ダメージを受けると経験値ごと失う。まずは経験値圏内に残ってレベル先行を許さない。',
    category: 'レーン',
  },
  {
    id: 'track-jg-30s',
    title: 'ジャングラーの位置を30秒に1回ミニマップで確認する',
    detail: '敵JGが見えた瞬間に逆サイドの安全が確定する。見えない時間だけ警戒ラインを下げる。',
    category: 'マップ',
  },
  {
    id: 'hold-key-skill',
    title: '相手の主力スキルを見てから自分の移動・CCを返す',
    detail: '先撃ちして外すと一気に反撃される。相手のQ/Eが空振りした直後が最も安全な仕掛け時。',
    category: '交戦',
  },
  {
    id: 'no-revenge-after-death',
    title: 'デス直後の30秒は取り返しに走らない',
    detail: '復活直後の無理な戦闘は連続デスの最大原因。まずは安全なファームで体勢を立て直す。',
    category: 'メンタル',
  },
  {
    id: 'objective-90s-reset',
    title: 'オブジェクト90秒前にリコールして装備とHPを整える',
    detail: '湧き直前に買い物へ戻ると陣形が崩れる。1分前には河へ着けるよう逆算して戻る。',
    category: 'テンポ',
  },
  {
    id: 'respect-weakside',
    title: '味方JGが逆側にいる時は無理に仕掛けず耐える',
    detail: '人数不利のサイドでデスしないだけで、逆サイドの味方が有利を広げられる。',
    category: 'マップ',
  },
  {
    id: 'convert-kill-to-objective',
    title: 'キルを取った直後2分はタワーかオブジェクトへ繋げる',
    detail: 'キルだけで満足してリコールすると差が広がらない。プレート1枚・視界・中立のどれかを必ず回収する。',
    category: 'テンポ',
  },
  {
    id: 'two-loss-break',
    title: '2連敗したら一度席を立って頭を冷やす',
    detail: '焦りが出ると判断が雑になりやすい。短い休憩を挟むだけで次の勝率が安定する。',
    category: 'メンタル',
  },
];

/**
 * 日付ベースで「今日の気づき」を安定選択する（同日は同じ項目が出る）
 */
export function getDailyInsight(date: Date = new Date()): { item: InsightItem; index: number } {
  const jstMs = date.getTime() + 9 * 60 * 60 * 1000;
  const dayNumber = Math.floor(jstMs / (24 * 60 * 60 * 1000));
  const index = ((dayNumber % INSIGHT_POOL.length) + INSIGHT_POOL.length) % INSIGHT_POOL.length;
  return { item: INSIGHT_POOL[index], index };
}

export function getInsightByIndex(index: number): { item: InsightItem; index: number } {
  const safeIdx = ((index % INSIGHT_POOL.length) + INSIGHT_POOL.length) % INSIGHT_POOL.length;
  return { item: INSIGHT_POOL[safeIdx], index: safeIdx };
}
