import type { AnalysisMeta } from './types';

export type ReviewFact = NonNullable<AnalysisMeta['facts']>[number];

const JA_CHAR_RE = /[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]/g;

/**
 * 字幕から抽出した事実が日本語として読める有効な項目かを判定する。
 * ローカルLLMの抽出失敗時に混入する英語プロンプトのオウム返し
 * （例: "Player's item selection reasoning"）をUI表示から除外するためのフィルタ。
 */
export function isReadableJapaneseFact(fact: ReviewFact | null | undefined): boolean {
  const claim = (fact?.claim || '').trim();
  if (!claim) return false;
  const jaMatches = claim.match(JA_CHAR_RE);
  return (jaMatches?.length ?? 0) >= 2;
}

/**
 * 表示用の日本語事実リストと、除外された非日本語（英語ゴミ等）件数を返す。
 */
export function partitionReadableFacts(facts: ReviewFact[] | null | undefined): {
  readable: ReviewFact[];
  hiddenCount: number;
} {
  if (!Array.isArray(facts) || facts.length === 0) {
    return { readable: [], hiddenCount: 0 };
  }
  const readable = facts.filter(isReadableJapaneseFact);
  return {
    readable,
    hiddenCount: facts.length - readable.length,
  };
}
