import type { SupabaseClient } from '@supabase/supabase-js';
import { CHAMP_ALIASES } from './champAliases';
import { normalizeChampionName } from './championNames';
import { getChampionNameJa } from './championRoster';

/**
 * Pilot 指示文30: コーチ自由質問 (/api/coach/ask) 向けの
 * personal_knowledge（動画解析の知見）キーワード検索＆関連度スコアリングモジュール。
 *
 * 既存の referenceSearch.ts と同じ流儀（キーワードマップ＋質問語＋レーン＋両チャンピオン）で
 * 上位3件までを抽出し、無関係な質問では誤注入しないよう質問文由来のマッチを必須条件とする。
 */

export interface PersonalKnowledgeRecord {
  id: number | string;
  title: string;
  content?: string | null;
  champion?: string | null;
  source_url?: string | null;
  tags?: string[] | null;
  created_at?: string | null;
  reanalysis_of?: number | string | null;
  review_status?: string | null;
}

export interface RankedPersonalKnowledge {
  id: number | string;
  title: string;
  excerpt: string;
  champion: string | null;
  sourceUrl: string | null;
  libraryUrl: string;
  score: number;
}

export interface SearchPersonalKnowledgeOptions {
  query: string;
  lane?: string;
  myChampion?: string;
  enemyChampion?: string;
  myChampionJa?: string;
  enemyChampionJa?: string;
  limit?: number;
  maxExcerptChars?: number;
}

const DEFAULT_LIMIT = 3;
const DEFAULT_MAX_EXCERPT_CHARS = 320;
const MIN_RELEVANCE_SCORE = 8;

const KEYWORDS_MAP: { test: RegExp; terms: string[] }[] = [
  { test: /(ダイブ|タワーダイブ)/i, terms: ['ダイブ', 'タワー'] },
  { test: /(バロン|ナッシャー)/i, terms: ['バロン'] },
  { test: /(ドラゴン|ドラ|ソウル)/i, terms: ['ドラゴン', 'ドラ', 'ソウル'] },
  { test: /(抑制器|インヒビ|インヒビター)/i, terms: ['抑制器', 'インヒビター'] },
  { test: /(リコール|ゴールド|買い物|アイテム|ビルド|コア|所持金|シャットダウン)/i, terms: ['リコール', 'ゴールド', 'アイテム', 'ビルド', 'コア'] },
  { test: /(フリーズ|プッシュ|ウェーブ|ミニオン|スロープッシュ)/i, terms: ['ウェーブ', 'フリーズ', 'ミニオン', 'プッシュ'] },
  { test: /(ローム|ロテ|寄|寄り)/i, terms: ['ローム', 'ロテート'] },
  { test: /(インベード|カウンタージャングル|荒らし)/i, terms: ['インベード', 'カウンタージャングル'] },
  { test: /(クリア|周回|ルート|ラプター|スマイト|初動|序盤|動き方|フルクリア|5分)/i, terms: ['クリア', '周回', 'ルート', '初動', '序盤', 'フルクリア'] },
  { test: /(中盤|終盤|レイト)/i, terms: ['中盤', '終盤'] },
  { test: /(視界|ワード|デワード|レンズ|ピンク)/i, terms: ['視界', 'ワード', 'レンズ'] },
  { test: /(集団戦|ポジショニング|エンゲージ|ピール|ファイト)/i, terms: ['集団戦', 'ポジショニング', 'エンゲージ', 'ピール'] },
  { test: /(ガンク|カウンターガンク)/i, terms: ['ガンク'] },
  { test: /(スカトル|蟹|カニ|グラブ|幼虫|ヘラルド|オブジェクト)/i, terms: ['スカトル', 'カニ', 'グラブ', 'ヘラルド', 'オブジェクト'] },
  { test: /(トレード|オールイン|キルライン|パワースパイク|lv1|lv2|lv3|lv6|レベル)/i, terms: ['トレード', 'オールイン', 'キルライン', 'パワースパイク'] },
  { test: /(ルーン|コンボ|スキル|立ち回り|対面|カウンター|テンポ|マクロ)/i, terms: ['ルーン', 'コンボ', 'スキル', '立ち回り', '対面', 'テンポ', 'マクロ'] },
  { test: /(ザイラ|zyra)/i, terms: ['ザイラ', 'zyra'] },
  { test: /(モルガナ|morgana)/i, terms: ['モルガナ', 'morgana'] },
  { test: /(リリア|lillia)/i, terms: ['リリア', 'lillia'] },
  { test: /(ジャーヴァン|j4|jarvan)/i, terms: ['j4', 'ジャーヴァン', 'jarvaniv'] },
  { test: /(ダリウス|darius)/i, terms: ['ダリウス', 'darius'] },
  { test: /(エイトロックス|aatrox)/i, terms: ['エイトロックス', 'aatrox'] },
  { test: /(アムム|amumu)/i, terms: ['アムム', 'amumu'] },
  { test: /(ノクターン|nocturne)/i, terms: ['ノクターン', 'nocturne'] },
  { test: /(ヴィエゴ|viego)/i, terms: ['ヴィエゴ', 'viego'] },
  { test: /(リーシン|leesin|lee sin)/i, terms: ['リーシン', 'leesin'] },
  { test: /(シンジャオ|xinzhao|xin zhao)/i, terms: ['シンジャオ', 'xinzhao'] },
  { test: /(グレイブス|graves)/i, terms: ['グレイブス', 'graves'] },
  { test: /(カジックス|khazix)/i, terms: ['カジックス', 'khazix'] },
  { test: /(キンドレッド|kindred)/i, terms: ['キンドレッド', 'kindred'] },
  { test: /(シヴァーナ|shyvana)/i, terms: ['シヴァーナ', 'shyvana'] },
  { test: /(ウーコン|wukong|monkeyking)/i, terms: ['ウーコン', 'wukong', 'monkeyking'] },
  { test: /(ヴァイ|\bvi\b)/i, terms: ['ヴァイ', 'vi'] },
];

const QUERY_STOPWORDS = new Set([
  '教えて', 'おしえて', 'について', 'どう', 'なぜ', 'いつ', 'なに', '何',
  'こと', 'もの', 'ため', '気をつける', '気を付ける', '気をつけ', '注意',
  'ポイント', 'コツ', '方法', 'やり方', 'おすすめ', 'ですか', 'ますか',
  'ください', 'お願い', 'よろしく', 'こんにちは', 'こんばんは', 'おはよう',
  'ありがとう', 'テスト', '質問', 'あり', 'なし', 'する', 'ある', 'いる',
  'なる', 'できる', 'いい', 'よい', '良い', '悪い', '強い', '弱い',
]);

function normalizeLaneTerms(lane?: string): string[] {
  const normalized = (lane || '').toUpperCase();
  if (normalized === 'JG' || normalized === 'JUNGLE') return ['jg', 'ジャングル'];
  if (normalized === 'MID' || normalized === 'MIDDLE') return ['mid', 'ミッド'];
  if (normalized === 'TOP') return ['top', 'トップ'];
  if (normalized === 'BOT' || normalized === 'ADC' || normalized === 'BOTTOM') return ['bot', 'adc', 'ボット'];
  if (normalized === 'SUP' || normalized === 'SUPPORT' || normalized === 'UTILITY') return ['sup', 'サポート'];
  return [];
}

function expandChampionTerms(champion?: string, jaName?: string): string[] {
  const terms = new Set<string>();
  const raw = (champion || '').trim();
  if (raw) {
    terms.add(raw.toLowerCase());
    const normalized = normalizeChampionName(raw);
    if (normalized) {
      terms.add(normalized.toLowerCase());
      const aliases = CHAMP_ALIASES[normalized] || [];
      aliases.forEach((a) => {
        if (a.length >= 2) terms.add(a.toLowerCase());
      });
    }
  }
  const ja = (jaName || '').trim();
  if (ja && ja.length >= 2) {
    terms.add(ja.toLowerCase());
  }
  return Array.from(terms);
}

/**
 * 質問文から実質的な検索語を抽出する（助詞や汎用質問語を除き、ノイズヒットを防ぐ）。
 */
export function extractQuerySearchTerms(query: string): string[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const lower = trimmed.toLowerCase();
  const terms = new Set<string>();

  // 1. キーワードマップ由来の語
  for (const k of KEYWORDS_MAP) {
    if (k.test.test(lower)) {
      k.terms.forEach((t) => terms.add(t.toLowerCase()));
    }
  }

  // 2. 質問文中のレーン略語
  if (/(^|[^a-z])jg([^a-z]|$)|ジャングル/i.test(trimmed)) {
    terms.add('jg');
    terms.add('ジャングル');
  }
  if (/(^|[^a-z])top([^a-z]|$)|トップ/i.test(trimmed)) {
    terms.add('top');
    terms.add('トップ');
  }
  if (/(^|[^a-z])mid([^a-z]|$)|ミッド/i.test(trimmed)) {
    terms.add('mid');
    terms.add('ミッド');
  }
  if (/(^|[^a-z])(bot|adc)([^a-z]|$)|ボット/i.test(trimmed)) {
    terms.add('bot');
    terms.add('adc');
  }
  if (/(^|[^a-z])sup([^a-z]|$)|サポート/i.test(trimmed)) {
    terms.add('sup');
    terms.add('サポート');
  }

  // 3. 質問文から名詞・カタカナ・漢字・英数字トークンを抽出（助詞・記号で分割）
  const rawTokens = trimmed
    .replace(/[？?！!。、.,・/／()（）「」【】\[\]\s]+/g, ' ')
    .split(/(?:\s+|の|は|が|を|に|で|と|も|へ|から|まで|より|って|ですか|ますか|でしょうか)+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of rawTokens) {
    // 漢字・カタカナ・英数字のまとまりも分解して抽出（例: 「ザイラJG」→「ザイラ」「JG」）
    const subTokens = token.match(/([a-zA-Z0-9]{2,}|[\u30A0-\u30FFー]{2,}|[\u4E00-\u9FFF]{2,}|[\u3040-\u309F]{3,})/g) || [];
    for (const sub of subTokens) {
      const s = sub.toLowerCase();
      if (QUERY_STOPWORDS.has(s)) continue;
      if (s.length < 2) continue;
      terms.add(s);
    }
  }

  return Array.from(terms).slice(0, 16);
}

/**
 * personal_knowledge レコードが検索対象として有効か判定する（api/library と同一基準）。
 */
export function isEligibleKnowledgeRecord(record: PersonalKnowledgeRecord): boolean {
  const tags = Array.isArray(record.tags) ? record.tags : [];
  if (tags.includes('__USER_DELETED__') || tags.includes('__HIDDEN__')) return false;
  if (tags.includes('__DELETED__') && tags.length > 1) return false;
  if (record.reanalysis_of != null && record.review_status !== 'approved') return false;
  const title = (record.title || '').trim();
  const content = (record.content || '').trim();
  if (!title || content.length < 30) return false;
  return true;
}

/**
 * プロンプト注入用の抜粋テキストを作成する（上限文字数で切り詰め）。
 */
export function buildKnowledgeExcerpt(content: string | null | undefined, maxChars: number = DEFAULT_MAX_EXCERPT_CHARS): string {
  if (!content) return '';
  const cleaned = content
    .replace(/^#+\s*/gm, '')
    .replace(/^元動画URL[:：].*$/gm, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return cleaned.slice(0, Math.max(0, maxChars - 1)).trimEnd() + '…';
}

/**
 * personal_knowledge の候補レコード群を関連度順に採点し、上位N件を返す純粋関数。
 *
 * - 質問文由来の語が1つもマッチしない場合は、コンテキスト（デフォルト選択チャンプ等）だけで
 *   無関係な記事が誤注入されるのを防ぐため採用しない。
 */
export function rankPersonalKnowledge(
  records: PersonalKnowledgeRecord[],
  options: SearchPersonalKnowledgeOptions,
): RankedPersonalKnowledge[] {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const maxExcerptChars = options.maxExcerptChars ?? DEFAULT_MAX_EXCERPT_CHARS;
  const queryTerms = extractQuerySearchTerms(options.query);
  if (queryTerms.length === 0) return [];

  const laneTerms = normalizeLaneTerms(options.lane);
  const myChampTerms = expandChampionTerms(options.myChampion, options.myChampionJa);
  const enemyChampTerms = expandChampionTerms(options.enemyChampion, options.enemyChampionJa);

  const queryTermSet = new Set(queryTerms);
  const contextChampTerms = new Set([...myChampTerms, ...enemyChampTerms]);
  const contextLaneTerms = new Set(laneTerms);

  const scored: RankedPersonalKnowledge[] = [];

  for (const record of records) {
    if (!isEligibleKnowledgeRecord(record)) continue;

    const titleLower = (record.title || '').toLowerCase();
    const contentLower = (record.content || '').toLowerCase();
    const champLower = (record.champion || '').toLowerCase();

    let score = 0;
    let queryMatchCount = 0;

    // 1. 質問文由来の語でのマッチング（必須軸）
    for (const term of queryTermSet) {
      let matched = false;
      if (champLower && champLower !== 'unknown' && champLower.includes(term)) {
        score += 10;
        matched = true;
      }
      if (titleLower.includes(term)) {
        score += 8;
        matched = true;
      }
      if (contentLower.includes(term)) {
        score += 2;
        matched = true;
      }
      if (matched && titleLower.includes(term) && contentLower.includes(term)) {
        score += 3;
      }
      if (matched) {
        queryMatchCount += 1;
      }
    }

    // 質問文由来の語が1件もヒットしなければ無関係とみなして除外
    if (queryMatchCount === 0) continue;

    // 2. チャンピオン文脈（自チャンプ・敵チャンプ）による関連度ブースト
    let champContextMatched = false;
    for (const cTerm of contextChampTerms) {
      if (queryTermSet.has(cTerm)) continue; // 二重加点防止
      if (champLower && champLower !== 'unknown' && champLower.includes(cTerm)) {
        score += 6;
        champContextMatched = true;
      } else if (titleLower.includes(cTerm)) {
        score += 4;
        champContextMatched = true;
      } else if (contentLower.includes(cTerm)) {
        score += 1;
      }
    }
    if (champContextMatched && queryMatchCount >= 1) {
      score += 2;
    }

    // 3. レーン文脈による関連度ブースト
    for (const lTerm of contextLaneTerms) {
      if (queryTermSet.has(lTerm)) continue;
      if (titleLower.includes(lTerm)) {
        score += 3;
      } else if (contentLower.includes(lTerm)) {
        score += 1;
      }
    }

    if (score < MIN_RELEVANCE_SCORE) continue;

    scored.push({
      id: record.id,
      title: record.title.trim(),
      excerpt: buildKnowledgeExcerpt(record.content, maxExcerptChars),
      champion: record.champion && record.champion !== 'Unknown' ? record.champion : null,
      sourceUrl: record.source_url ? record.source_url.trim() : null,
      libraryUrl: `/library?id=${encodeURIComponent(String(record.id))}`,
      score,
    });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function sanitizeForPostgrestIlike(term: string): string {
  return term.replace(/[%_,()*\\]/g, '').trim();
}

/**
 * Supabase の personal_knowledge から候補を取得し、関連度上位3件を返す。
 * DBエラーや未設定時は空配列を返し、自由質問本体を止めない。
 */
export async function searchPersonalKnowledgeFromDb(
  supabase: SupabaseClient | null,
  options: Omit<SearchPersonalKnowledgeOptions, 'myChampionJa' | 'enemyChampionJa'>,
): Promise<RankedPersonalKnowledge[]> {
  if (!supabase) return [];

  const queryTerms = extractQuerySearchTerms(options.query);
  if (queryTerms.length === 0) return [];

  try {
    const [myChampionJa, enemyChampionJa] = await Promise.all([
      options.myChampion ? getChampionNameJa(options.myChampion).catch(() => '') : Promise.resolve(''),
      options.enemyChampion ? getChampionNameJa(options.enemyChampion).catch(() => '') : Promise.resolve(''),
    ]);

    // DB側で候補を絞るための ilike 条件を質問文由来の語から最大8語構築
    const filterTerms = queryTerms
      .map(sanitizeForPostgrestIlike)
      .filter((t) => t.length >= 2)
      .slice(0, 8);

    if (filterTerms.length === 0) return [];

    const orClauses = filterTerms.flatMap((t) => [
      `title.ilike.%${t}%`,
      `champion.ilike.%${t}%`,
      `content.ilike.%${t}%`,
    ]);

    const { data, error } = await supabase
      .from('personal_knowledge')
      .select('id, title, content, champion, source_url, tags, created_at, reanalysis_of, review_status')
      .or(orClauses.join(','))
      .not('content', 'is', null)
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) {
      console.warn('[personalKnowledgeSearch] DB取得エラー（続行）:', error.message);
      return [];
    }

    return rankPersonalKnowledge((data || []) as PersonalKnowledgeRecord[], {
      ...options,
      myChampionJa,
      enemyChampionJa,
    });
  } catch (e) {
    console.warn('[personalKnowledgeSearch] 検索処理エラー（続行）:', e);
    return [];
  }
}
