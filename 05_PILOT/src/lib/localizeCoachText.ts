import championsSummary from '@/data/champions_summary.json';
import { formatRankJa } from './rankDisplay';
import { VISION_TARGET_BY_ROLE } from './visionTarget';

/**
 * SPEC 54/55: AI生成文・対面メモ・分析テキスト内に残る英語表記
 * （Vision/min、Control Ward、Emerald IV、Gwen/Sylas/Elise等のチャンピオン英語名）を
 * URLを壊さずに自然な日本語へ正規化する表示用ヘルパー。
 */

interface ChampReplaceEntry {
  re: RegExp;
  ja: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 公式英語表記（アポストロフィ・スペース・ドット・別名・短縮名）の網羅マップ
const EXTRA_CHAMP_ALIASES: [string, string][] = [
  ["Rek'Sai", 'レク＝サイ'],
  ['RekSai', 'レク＝サイ'],
  ["Bel'Veth", 'ベル＝ヴェス'],
  ['BelVeth', 'ベル＝ヴェス'],
  ["Kha'Zix", 'カ＝ジックス'],
  ['KhaZix', 'カ＝ジックス'],
  ["Cho'Gath", 'チョ＝ガス'],
  ['ChoGath', 'チョ＝ガス'],
  ["Kai'Sa", 'カイ＝サ'],
  ['KaiSa', 'カイ＝サ'],
  ["Kog'Maw", 'コグ＝マウ'],
  ['KogMaw', 'コグ＝マウ'],
  ["Vel'Koz", 'ヴェル＝コズ'],
  ['VelKoz', 'ヴェル＝コズ'],
  ["K'Sante", 'カ・サンテ'],
  ['KSante', 'カ・サンテ'],
  ['Ksante', 'カ・サンテ'],
  ['Dr. Mundo', 'ドクター・ムンド'],
  ['Dr Mundo', 'ドクター・ムンド'],
  ['Wukong', 'ウーコン'],
  ['MonkeyKing', 'ウーコン'],
  ['Aurelion Sol', 'オレリオン・ソル'],
  ['Miss Fortune', 'ミス・フォーチュン'],
  ['Tahm Kench', 'タム・ケンチ'],
  ['Twisted Fate', 'ツイステッド・フェイト'],
  ['Xin Zhao', 'シン・ジャオ'],
  ['Nunu & Willump', 'ヌヌ＆ウィルンプ'],
  ['Renata Glasc', 'レナータ・グラスク'],
  ['LeBlanc', 'ルブラン'],
  ['Jarvan IV', 'ジャーヴァンⅣ'],
  ['JarvanIV', 'ジャーヴァンⅣ'],
  ['Jarvan', 'ジャーヴァンⅣ'],
  ['Master Yi', 'マスター・イー'],
  ['Lee Sin', 'リー・シン'],
  ['FiddleSticks', 'フィドルスティックス'],
];

const CHAMP_REPLACEMENTS: ChampReplaceEntry[] = (() => {
  const pairs: { en: string; ja: string }[] = [];
  const seen = new Set<string>();

  for (const [en, ja] of EXTRA_CHAMP_ALIASES) {
    if (!seen.has(en)) {
      seen.add(en);
      pairs.push({ en, ja });
    }
  }

  for (const c of championsSummary as any[]) {
    const id = String(c?.id || '').trim();
    const name = String(c?.name || '').trim();
    const ja = String(c?.jpName || '').trim();
    if (!ja) continue;

    for (const candidate of [name, id]) {
      if (!candidate || candidate.length < 2) continue;
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      pairs.push({ en: candidate, ja });
    }
  }

  // 長い表記（例: "Aurelion Sol", "Nunu & Willump", "Rek'Sai"）を優先的に置換
  pairs.sort((a, b) => b.en.length - a.en.length);

  return pairs.map(({ en, ja }) => ({
    // 英数字に挟まれていない位置のみ置換して誤爆を防止
    re: new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(en)}(?![A-Za-z0-9])`, 'g'),
    ja,
  }));
})();

const TERM_REPLACEMENTS: [RegExp, string][] = [
  [/\bVision\s*\/\s*min\b/gi, '視界スコア/分'],
  [/\bControl\s+Wards?\b/gi, 'コントロールワード'],
  [/\bCS\s*\/\s*min\b/gi, 'CS/分'],
  [/\bKill\s+Participation\b/gi, 'キル関与率'],
  [/\bFirst\s+Blood\b/gi, 'ファーストブラッド'],
  [/\bLee\s+Sin\b/g, 'リー・シン'],
  [/\bMaster\s+Yi\b/g, 'マスター・イー'],
  [/(?<![A-Za-z0-9])Yi(?![A-Za-z0-9])/g, 'マスター・イー'],
  [/\bJarvan\s+IV\b/g, 'ジャーヴァンⅣ'],
  [/\bTrinity\s+Force\b/gi, 'トリニティ・フォース'],
  [/\bZhonya's\s+Hourglass\b/gi, 'ゾーニャの砂時計'],
  [/\bRylai's\s+Crystal\s+Scepter\b/gi, 'リーライ・クリスタルセプター'],
  [/\bLiandry's\s+Torment\b/gi, 'ライアンドリーの仮面'],
  [/\bBlackfire\s+Torch\b/gi, 'ブラックファイア・トーチ'],
  [/\bMorellonomicon\b/gi, 'モレロノミコン'],
  [/\bMalignance\b/gi, 'マリグナンス'],
  [/\bVoid\s+Staff\b/gi, 'ヴォイドスタッフ'],
  [/\bRabadon's\s+Deathcap\b/gi, 'ラバドン・デスキャップ'],
  [/\bSundered\s+Sky\b/gi, 'サンダード・スカイ'],
  [/\bBlack\s+Cleaver\b/gi, 'ブラック・クリーバー'],
  [/\bSpear\s+of\s+Shojin\b/gi, 'ショウジンの矛'],
  [/\bSterak's\s+Gage\b/gi, 'ステラックの篭手'],
  [/\bDeath's\s+Dance\b/gi, 'デスダンス'],
  [/\bGuardian\s+Angel\b/gi, 'ガーディアン・エンジェル'],
  [/\bPlated\s+Steelcaps\b/gi, 'プレートスチールキャップ'],
  [/\bMercury's\s+Treads\b/gi, 'マーキュリーブーツ'],
  [/\bIonian\s+Boots\s+of\s+Lucidity\b/gi, 'アイオニアブーツ'],
  [/\bSorcerer's\s+Shoes\b/gi, 'ソーサラーシューズ'],
  [/\bLich\s+Bane\b/gi, 'リッチベイン'],
  [/\bShadowflame\b/gi, 'シャドウフレイム'],
  [/\bStormsurge\b/gi, 'ストームサージ'],
  [/\bEclipse\b/g, '赤月の刃'],
  [/\bDragon\b/g, 'ドラゴン'],
  [/^\s*#+\s*Summary\b/gim, '### 要約'],
  [/^\s*#+\s*Strengths?\b/gim, '### 強み・良かった点'],
  [/^\s*#+\s*Weaknesses?\b/gim, '### 弱点・課題'],
  [/^\s*#+\s*Bottleneck\b/gim, '### 最優先課題'],
  [/^\s*#+\s*Action\s+Plan\b/gim, '### 次戦アクション'],
  [/^\s*#+\s*Overview\b/gim, '### 全体振り返り'],
  [/^\s*#+\s*Next\s+Match\b/gim, '### 次の試合の意識点'],
  [/^\s*#+\s*Key\s+Takeaways?\b/gim, '### 重要ポイント'],
  [/^\s*#+\s*Win\s+Conditions?\b/gim, '### 勝ち筋'],
  [/^\s*#+\s*Vision\b/gim, '### 視界管理'],
  [/^\s*#+\s*Early(?:\s+Game)?\b/gim, '### 序盤'],
  [/^\s*#+\s*Mid(?:\s+Game)?\b/gim, '### 中盤'],
  [/^\s*#+\s*Late(?:\s+Game)?\b/gim, '### 終盤'],
  [/^\s*#+\s*Phase\s*1\b/gim, '### 序盤（フェーズ1）'],
  [/^\s*#+\s*Phase\s*2\b/gim, '### 中盤（フェーズ2）'],
  [/^\s*#+\s*Phase\s*3\b/gim, '### 終盤（フェーズ3）'],
  [/\bStrengths?\s*[:：]/gi, '強み：'],
  [/\bWeaknesses?\s*[:：]/gi, '弱点・課題：'],
  [/\bBottleneck\s*[:：]/gi, '最優先課題：'],
  [/\bWin\s+Conditions?\s*[:：]/gi, '勝ち筋：'],
  [/\bAction\s+Plan\s*[:：]/gi, '次戦アクション：'],
  [/\bSummary\s*[:：]/gi, '要約：'],
  [/\bKey\s+Takeaways?\s*[:：]/gi, '重要ポイント：'],
  [/\bVision\s*[:：]/gi, '視界管理：'],
  [/\bEarly\s+Game\s*[:：]/gi, '序盤：'],
  [/\bMid\s+Game\s*[:：]/gi, '中盤：'],
  [/\bLate\s+Game\s*[:：]/gi, '終盤：'],
  [/\bWIN\b/g, '勝利'],
  [/\bLOSS\b/g, '敗北'],
];

export function localizeCoachText(
  text?: string | null,
  options?: { visionTarget?: number; role?: string | null }
): string {
  if (!text) return '';
  let result = String(text);

  // URLを退避して壊さないようにする
  const urls: string[] = [];
  result = result.replace(/https?:\/\/[^\s)）>」』]+/g, (m) => {
    const token = `__URL_PLACEHOLDER_${urls.length}__`;
    urls.push(m);
    return token;
  });

  // 0. 過去AI文・検証文に埋め込まれた旧視界基準（0.5以上 / 0.7以上）を単一基準へ正規化
  const unifiedTarget =
    typeof options?.visionTarget === 'number' && Number.isFinite(options.visionTarget) && options.visionTarget > 0
      ? options.visionTarget
      : VISION_TARGET_BY_ROLE[(options?.role || 'TOP').toUpperCase()] ?? 0.8;
  const targetStr = unifiedTarget.toFixed(1);
  result = result
    .replace(/(基準[:：]\s*)0\.[57](\s*以上)?/g, `$1${targetStr}$2`)
    .replace(/(目標[:：\s]*)0\.[57](\s*(?:\/分|以上))/g, `$1${targetStr}$2`);

  // 1. 英語ランク表記の日本語化（Emerald IV -> エメラルドIV 等）
  result = formatRankJa(result);

  // 2. 英語指標・用語の日本語化
  for (const [re, ja] of TERM_REPLACEMENTS) {
    result = result.replace(re, ja);
  }

  // 3. 英語チャンピオン名の日本語化（173体＋公式アポストロフィ/スペース/別名表記）
  for (const { re, ja } of CHAMP_REPLACEMENTS) {
    result = result.replace(re, ja);
  }

  // 4. 置換によって「ザイラ (ザイラ)」のように同一名が括弧重複した場合を1本化
  result = result.replace(/([ァ-ヶー一-龥＝・＆Ⅳ]+)\s*[\(（]\s*\1\s*[\)）]/g, '$1');

  // URLを復元
  result = result.replace(/__URL_PLACEHOLDER_(\d+)__/g, (_, idx) => urls[Number(idx)] ?? '');

  return result;
}
