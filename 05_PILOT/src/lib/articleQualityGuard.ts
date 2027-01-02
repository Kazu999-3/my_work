// 動画解析・分解記事・自動承認で共通利用する決定論的品質ガード純粋関数。
// 将来の完全自動承認化を見据え、AIが素通りさせがちな数値増減矛盾と汎用動画のチャンプ誤分類を機械的に止める。

const INCREASE_VERBS = new Set(['増加', '上昇', '延長', '強化', 'アップ']);
const DECREASE_VERBS = new Set(['減少', '低下', '短縮', '半減', 'ダウン']);

const NUMERIC_CHANGE_RE =
  /(\d+(?:\.\d+)?)(?:[-〜~]\d+(?:\.\d+)?)?\s*(?:秒|%|％|G|ゴールド|ダメージ|AD|AP|HP|MS|マナ)?\s*から\s*(\d+(?:\.\d+)?)(?:[-〜~]\d+(?:\.\d+)?)?\s*(?:秒|%|％|G|ゴールド|ダメージ|AD|AP|HP|MS|マナ)?\s*(?:へ|へと|に)\s*(増加|上昇|延長|強化|アップ|減少|低下|短縮|半減|ダウン)/g;

const GENERIC_TOPIC_RE =
  /連敗|MMR|メンタル|撤退戦略|ランク停滞|ソロQ.*戦略|ダメージ計算|物理防御|魔法防御|リコール妨害|ホームガード|オブジェクト獲得術|視界.*基本/i;

export interface NumericMismatchResult {
  matched: boolean;
  excerpt?: string;
}

/**
 * 「AからBへ(と)増加/減少」の大小関係が矛盾している表現を検出する。
 * 例: 「35-38秒から23-26秒へと増加」 → matched: true
 */
export function detectNumericDirectionMismatch(text: string): NumericMismatchResult {
  if (!text) return { matched: false };
  NUMERIC_CHANGE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUMERIC_CHANGE_RE.exec(text)) !== null) {
    const before = Number(m[1]);
    const after = Number(m[2]);
    const verb = m[3];
    if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) continue;
    if (INCREASE_VERBS.has(verb) && before > after) {
      return { matched: true, excerpt: m[0] };
    }
    if (DECREASE_VERBS.has(verb) && before < after) {
      return { matched: true, excerpt: m[0] };
    }
  }
  return { matched: false };
}

/**
 * 汎用テーマ（メンタル・連敗対策・MMR・ダメージ計算等）の動画が、
 * タイトルに含まれない特定チャンピオンへ誤分類されていないか判定する。
 */
export function isGenericTopicMismatchedChampion(
  title: string,
  championId: string,
  championNameJa?: string | null,
  facts?: unknown,
): boolean {
  const cleanTitle = String(title || '').trim();
  const cleanChamp = String(championId || '').trim();
  if (!cleanTitle || !cleanChamp || cleanChamp.toLowerCase() === 'unknown') {
    return false;
  }
  if (!GENERIC_TOPIC_RE.test(cleanTitle)) {
    return false;
  }

  const lowerTitle = cleanTitle.toLowerCase();
  if (lowerTitle.includes(cleanChamp.toLowerCase())) {
    return false;
  }
  const cleanJa = String(championNameJa || '').trim();
  if (cleanJa && cleanTitle.includes(cleanJa)) {
    return false;
  }

  // facts 配列がある場合は、主題チャンプが過半数を占めていれば正当な特化記事とみなす
  if (Array.isArray(facts) && facts.length > 0) {
    const matchedFacts = facts.filter((f: any) => {
      const subj = String(f?.subject_champion || '').trim().toLowerCase();
      return subj && subj === cleanChamp.toLowerCase();
    }).length;
    if (matchedFacts * 2 >= facts.length) {
      return false;
    }
  }

  return true;
}
