import type { SupabaseClient } from '@supabase/supabase-js';
import { CHAMP_ALIASES } from './champAliases';
import { CHAMPION_JA } from './championDetector';
import { normalizeChampionName } from './championNames';
import { getChampionNameJa } from './championRoster';

/**
 * Pilot 指示文30・31: コーチ自由質問 (/api/coach/ask) 向けの
 * personal_knowledge（動画解析の知見）キーワード検索＆関連度スコアリングモジュール。
 *
 * - 既存の referenceSearch.ts と同じ流儀（キーワードマップ＋質問語＋レーン＋両チャンピオン）で
 *   上位3件までを抽出する。
 * - 無関係な質問では誤注入しないよう質問文由来のマッチを必須条件とする。
 * - Pilot 指示文31: 質問文で名指しされたチャンピオン（日英・エイリアスゆれ吸収）を特定し、
 *   そのチャンピオン専用知見（champion欄一致・タイトル含有）を汎用キーワード記事より優先して
 *   上位に並べる（二段方式＋DB二段取得）。
 */

export interface PersonalKnowledgeRecord {
  id: number | string;
  title: string;
  content?: string | null;
  champion?: string | null;
  author?: string | null;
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
  author: string | null;
  sourceKind: 'yunika' | 'video' | 'note';
  sourceUrl: string | null;
  libraryUrl: string;
  createdAt: string | null;
  publishedLabel: string | null;
  score: number;
}

export interface MentionedChampion {
  id: string;
  ja: string;
  terms: string[];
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

/**
 * チャンピオン検出で一般名詞（ドラゴン・フック・狼・鉄など）に誤爆しない、
 * 明確なチャンピオン略称・表記ゆれマップ。
 */
const SAFE_CHAMPION_ALIASES: Record<string, string[]> = {
  AurelionSol: ['asol', 'エーソル', 'オレリオンソル'],
  Belveth: ['ベルヴェス', 'ベルベス'],
  Blitzcrank: ['blitz', 'ブリッツ'],
  Cassiopeia: ['cass', 'カシオペア'],
  Chogath: ['チョガス'],
  DrMundo: ['mundo', 'ムンド', 'ドクタームンド'],
  Gangplank: ['gp', 'ガンプラ'],
  Heimerdinger: ['heimer', 'ハイマー'],
  JarvanIV: ['j4', 'jarvan', 'ジャーヴァン', 'ジャーバン'],
  Kaisa: ['カイサ'],
  Katarina: ['kata', 'カタリナ'],
  Khazix: ['カジックス'],
  KogMaw: ['kog', 'コグマウ'],
  KSante: ['カサンテ'],
  Leblanc: ['lb', 'leblanc', 'ルブラン'],
  LeeSin: ['lee', 'リーシン'],
  MasterYi: ['yi', 'マスターイー'],
  MissFortune: ['mf', 'ミスフォーチュン', 'ミスフォ'],
  MonkeyKing: ['wukong', 'ウーコン'],
  Mordekaiser: ['morde', 'モルデ'],
  Nautilus: ['naut', 'ノーチ'],
  Nocturne: ['noc', 'ノクターン'],
  Nunu: ['ヌヌ'],
  Pantheon: ['panth', 'パンテオン'],
  RekSai: ['レクサイ'],
  Renata: ['レナータ'],
  Sejuani: ['seju', 'セジュアニ'],
  TahmKench: ['tahm', 'タムケンチ'],
  Tryndamere: ['trynd', 'トリンダメア'],
  TwistedFate: ['tf', 'ツイフェイ', 'ツイステッドフェイト'],
  Velkoz: ['ヴェルコズ', 'ベルコズ'],
  Vladimir: ['vlad', 'ブラッドミア'],
  Warwick: ['ww', 'ワーウィック'],
  XinZhao: ['xin', 'シンジャオ'],
};

const KEYWORDS_MAP: { test: RegExp; terms: string[] }[] = [
  { test: /(ダイブ|タワーダイブ)/i, terms: ['ダイブ', 'タワー'] },
  { test: /(バロン|ナッシャー)/i, terms: ['バロン'] },
  { test: /(ドラゴン|ドラ|ソウル)/i, terms: ['ドラゴン', 'ドラ', 'ソウル'] },
  { test: /(抑制器|インヒビ|インヒビター)/i, terms: ['抑制器', 'インヒビター'] },
  { test: /(リコール|ゴールド|買い物|アイテム|ビルド|コア|所持金|シャットダウン)/i, terms: ['リコール', 'ゴールド', 'アイテム', 'ビルド', 'コア'] },
  { test: /(フリーズ|プッシュ|ウェーブ|ミニオン|スロープッシュ)/i, terms: ['ウェーブ', 'フリーズ', 'ミニオン', 'プッシュ'] },
  { test: /(ローム|ロテ|寄|寄り)/i, terms: ['ローム', 'ロテート'] },
  { test: /(インベード|カウンタージャングル|カジャ|荒らし|縦割り|敵jg侵入|相手jg)/i, terms: ['インベード', 'カウンタージャングル', '縦割り', '相手jg', 'カジャ'] },
  { test: /(クリア|周回|ルート|ラプター|ラプタースタート|中立|中立管理|キャンプ|ファーム|スマイト|2スマイト|初動|序盤|動き方|フルクリア|3キャンプ|5分)/i, terms: ['中立', '中立管理', 'ラプター', 'キャンプ', 'クリア', '周回', 'ルート', 'スマイト', 'フルクリア', '3キャンプ'] },
  { test: /(中盤|終盤|レイト|エンド判断)/i, terms: ['中盤', '終盤', 'エンド'] },
  { test: /(視界|ワード|デワード|レンズ|赤トリ|ピンク|コントロールワード)/i, terms: ['視界', 'ワード', 'レンズ', '赤トリ'] },
  { test: /(集団戦|ポジショニング|エンゲージ|ピール|ファイト)/i, terms: ['集団戦', 'ポジショニング', 'エンゲージ', 'ピール'] },
  { test: /(ガンク|カウンターガンク|カウンターアクション|レベル2ガンク|lv2ガンク)/i, terms: ['ガンク', 'カウンターガンク', 'カウンターアクション'] },
  { test: /(ターン制|ターン|主導権|jg差|ジャングル差|ファーム差|レベル差|負け展開|負けてる|負けレーン)/i, terms: ['ターン', '主導権', 'jg差', 'ファーム差', 'レベル差', '負けてる', '負けレーン'] },
  { test: /(スカトル|蟹|カニ|グラブ|幼虫|ヘラルド|オブジェクト)/i, terms: ['スカトル', '蟹', 'カニ', 'グラブ', 'ヘラルド', 'オブジェクト'] },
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripJaPunct(s: string): string {
  return s.replace(/[＝=・･\s＆&]/g, '');
}

function isAsciiWord(s: string): boolean {
  return /^[a-z0-9]+$/i.test(s);
}

/**
 * テキスト内に指定のチャンピオン語が含まれるか境界を考慮して判定する。
 * 短いカタカナ名（ルル・セト・ナー等）が「ルール」「リセット」「オーナー」に誤爆するのを防ぐ。
 */
function matchesTermInText(text: string, term: string): boolean {
  if (!text || !term) return false;
  if (isAsciiWord(term)) {
    const escaped = escapeRegExp(term);
    // 英語名は前後に英字が続かないこと（例: "vi" が "viego" や "vision" に誤爆しない）
    const re = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'i');
    return re.test(text);
  }
  const escaped = escapeRegExp(term);
  // 2文字以下のカタカナ・ひらがなは前後にカタカナ/長音記号が続かない境界を要求
  if (term.length <= 2 && /^[\u30A0-\u30FF\u3040-\u309Fー]+$/.test(term)) {
    const re = new RegExp(`(?<![\\u30A0-\\u30FFー])${escaped}(?![\\u30A0-\\u30FFー])`, 'i');
    return re.test(text);
  }
  return text.toLowerCase().includes(term.toLowerCase());
}

/**
 * 質問文から名指しされたチャンピオンを検出する（全チャンピオンの日英辞書＋安全なエイリアス対応）。
 */
export function detectMentionedChampions(query: string): MentionedChampion[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const found: MentionedChampion[] = [];
  const seenIds = new Set<string>();

  for (const [id, info] of Object.entries(CHAMPION_JA)) {
    const ja = info.ja;
    const jaCompact = stripJaPunct(ja);
    const aliases = SAFE_CHAMPION_ALIASES[id] || [];

    const candidates = Array.from(
      new Set([id, ja, jaCompact, ...aliases].filter((t) => t && t.length >= 2)),
    );

    const matched = candidates.some((term) => matchesTermInText(trimmed, term));
    if (matched && !seenIds.has(id)) {
      seenIds.add(id);
      const terms = Array.from(
        new Set(
          [id, normalizeChampionName(id), ja, jaCompact, ...aliases]
            .filter(Boolean)
            .map((t) => t.toLowerCase()),
        ),
      );
      found.push({ id, ja, terms });
    }
  }

  return found;
}

/**
 * レコード（champion欄またはタイトル）が名指しチャンピオンに一致するか判定する（日英ゆれ吸収）。
 */
export function matchesMentionedChampion(
  record: PersonalKnowledgeRecord,
  mentioned: MentionedChampion[],
): boolean {
  if (mentioned.length === 0) return false;

  const rawChamp = (record.champion || '').trim();
  const champTokens = rawChamp && rawChamp.toLowerCase() !== 'unknown'
    ? rawChamp
        .split(/[,、/|＆&]+|\s+vs\s+/i)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const title = (record.title || '').trim();

  for (const mc of mentioned) {
    // 1. champion 欄との照合（英語ID・日本語名・記号抜き表記ゆれ）
    for (const token of champTokens) {
      const tokenLower = token.toLowerCase();
      const tokenNorm = normalizeChampionName(token).toLowerCase();
      const tokenCompact = stripJaPunct(token).toLowerCase();
      if (
        mc.terms.includes(tokenLower) ||
        (tokenNorm && mc.terms.includes(tokenNorm)) ||
        (tokenCompact && mc.terms.includes(tokenCompact))
      ) {
        return true;
      }
    }

    // 2. タイトルへの含有チェック
    if (mc.terms.some((term) => matchesTermInText(title, term))) {
      return true;
    }
  }

  return false;
}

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
      const info = CHAMPION_JA[normalized];
      if (info?.ja) {
        terms.add(info.ja.toLowerCase());
        terms.add(stripJaPunct(info.ja).toLowerCase());
      }
      const aliases = CHAMP_ALIASES[normalized] || [];
      aliases.forEach((a) => {
        if (a.length >= 2) terms.add(a.toLowerCase());
      });
    }
  }
  const ja = (jaName || '').trim();
  if (ja && ja.length >= 2) {
    terms.add(ja.toLowerCase());
    terms.add(stripJaPunct(ja).toLowerCase());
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

  // 0. 名指しチャンピオン語を最優先で先頭に追加（DBフィルタの slice 落ち防止）
  const mentioned = detectMentionedChampions(trimmed);
  for (const mc of mentioned) {
    terms.add(mc.id.toLowerCase());
    terms.add(mc.ja.toLowerCase());
    const compact = stripJaPunct(mc.ja).toLowerCase();
    if (compact) terms.add(compact);
  }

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
 * - 質問文に名指しチャンピオンが含まれる場合は、そのチャンピオンの知見（champion欄一致または
 *   タイトル含有）を最優先グループ（Tier 1）として先に枠を確保し、残りを従来スコア順で埋める。
 */
export function rankPersonalKnowledge(
  records: PersonalKnowledgeRecord[],
  options: SearchPersonalKnowledgeOptions,
): RankedPersonalKnowledge[] {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const maxExcerptChars = options.maxExcerptChars ?? DEFAULT_MAX_EXCERPT_CHARS;
  const queryTerms = extractQuerySearchTerms(options.query);
  if (queryTerms.length === 0) return [];

  const mentionedChampions = detectMentionedChampions(options.query);
  const laneTerms = normalizeLaneTerms(options.lane);
  const myChampTerms = expandChampionTerms(options.myChampion, options.myChampionJa);
  const enemyChampTerms = expandChampionTerms(options.enemyChampion, options.enemyChampionJa);

  const queryTermSet = new Set(queryTerms);
  const contextChampTerms = new Set([...myChampTerms, ...enemyChampTerms]);
  const contextLaneTerms = new Set(laneTerms);

  const scored: { item: RankedPersonalKnowledge; mentionedMatched: boolean }[] = [];

  for (const record of records) {
    if (!isEligibleKnowledgeRecord(record)) continue;

    const titleLower = (record.title || '').toLowerCase();
    const contentLower = (record.content || '').toLowerCase();
    const champLower = (record.champion || '').toLowerCase();

    const mentionedMatched = matchesMentionedChampion(record, mentionedChampions);

    let score = 0;
    let queryMatchCount = 0;

    if (mentionedMatched) {
      // 名指しチャンピオン一致は日英ゆれ吸収済みなので確実にヒットとして計上
      score += 20;
      queryMatchCount += 1;
    }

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

    // 3. レーン文脈による関連度ブースト ＆ 異レーン誤混入ペナルティ
    for (const lTerm of contextLaneTerms) {
      if (queryTermSet.has(lTerm)) continue;
      if (titleLower.includes(lTerm)) {
        score += 3;
      } else if (contentLower.includes(lTerm)) {
        score += 1;
      }
    }

    // 非JGレーン（TOP/MID/ADC/SUP）の質問かつ質問文自体にJG系語が含まれない場合、
    // タイトルに明確にJG専用と分かる記事（Aatrox JG / Zyra JG / フルクリア等）が混入するのを防ぐ
    const normalizedLaneUpper = (options.lane || '').toUpperCase();
    const isNonJgLane = ['TOP', 'MID', 'MIDDLE', 'BOT', 'ADC', 'BOTTOM', 'SUP', 'SUPPORT', 'UTILITY'].includes(normalizedLaneUpper);
    const queryHasJgIntent = /(^|[^a-z])jg([^a-z]|$)|ジャングル|スカトル|蟹|カニ|ラプター|中立|フルクリア|カジャ|インベード|スマイト/i.test(options.query);
    if (isNonJgLane && !queryHasJgIntent) {
      const titleIsJgSpecific = /(^|[^a-z])jg([^a-z]|$)|ジャングル|フルクリア|ラプタースタート|カジャ|スマイト/i.test(titleLower);
      if (titleIsJgSpecific) {
        score -= 14;
      }
    }

    if (score < MIN_RELEVANCE_SCORE) continue;

    const srcUrl = record.source_url ? record.source_url.trim() : null;
    const authorName = record.author ? record.author.trim() : null;
    const sourceKind: 'yunika' | 'video' | 'note' =
      (authorName && authorName.includes('ゆにか')) || (srcUrl && srcUrl.includes('note.com/lol_yunika'))
        ? 'yunika'
        : srcUrl && /youtu(\.be|be\.com)/i.test(srcUrl)
          ? 'video'
          : 'note';
    const createdAt = record.created_at ? String(record.created_at) : null;
    const publishedLabel = formatPublishedLabel(createdAt);

    scored.push({
      mentionedMatched,
      item: {
        id: record.id,
        title: record.title.trim(),
        excerpt: buildKnowledgeExcerpt(record.content, maxExcerptChars),
        champion: record.champion && record.champion !== 'Unknown' ? record.champion : null,
        author: authorName,
        sourceKind,
        sourceUrl: srcUrl,
        libraryUrl: `/library?id=${encodeURIComponent(String(record.id))}`,
        createdAt,
        publishedLabel,
        score,
      },
    });
  }

  // 二段方式: 名指しチャンピオンが質問に含まれる場合、該当知見を最優先グループとして先に並べる
  let selected: RankedPersonalKnowledge[];
  if (mentionedChampions.length > 0) {
    const primary = scored
      .filter((s) => s.mentionedMatched)
      .sort((a, b) => b.item.score - a.item.score)
      .map((s) => s.item);
    const secondary = scored
      .filter((s) => !s.mentionedMatched)
      .sort((a, b) => b.item.score - a.item.score)
      .map((s) => s.item);
    selected = [...primary, ...secondary].slice(0, limit);
  } else {
    selected = scored
      .sort((a, b) => b.item.score - a.item.score)
      .slice(0, limit)
      .map((s) => s.item);
  }

  // ゆにか一般論（マクロ・中立・ガンク・オブジェクト判断等）の専用枠を最低1枠確保:
  // 関連度しきい値(MIN_RELEVANCE_SCORE)を満たすゆにか記事が存在するのに、
  // チャンピオン特化動画で全枠が埋まった場合、最下位1枠を最高スコアのゆにか記事に差し替える。
  if (limit >= 1 && !selected.some((item) => item.sourceKind === 'yunika')) {
    const bestYunika = scored
      .filter((s) => s.item.sourceKind === 'yunika')
      .sort((a, b) => b.item.score - a.item.score)[0]?.item;
    if (bestYunika) {
      if (selected.length < limit) {
        selected = [...selected, bestYunika];
      } else {
        selected = [...selected.slice(0, limit - 1), bestYunika];
      }
    }
  }

  return selected;
}

function formatPublishedLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`;
}

function sanitizeForPostgrestIlike(term: string): string {
  return term.replace(/[%_,()*\\]/g, '').trim();
}

const SELECT_COLUMNS = 'id, title, content, champion, author, source_url, tags, created_at, reanalysis_of, review_status';

/**
 * Supabase の personal_knowledge から候補を取得し、関連度上位3件を返す。
 * 名指しチャンピオンがある場合は専用クエリとキーワードクエリを並列二段取得してマージし、
 * 汎用記事に埋もれて取りこぼすのを防ぐ。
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
    const mentionedChampions = detectMentionedChampions(options.query);
    const [myChampionJa, enemyChampionJa] = await Promise.all([
      options.myChampion ? getChampionNameJa(options.myChampion).catch(() => '') : Promise.resolve(''),
      options.enemyChampion ? getChampionNameJa(options.enemyChampion).catch(() => '') : Promise.resolve(''),
    ]);

    const filterTerms = queryTerms
      .map(sanitizeForPostgrestIlike)
      .filter((t) => t.length >= 2)
      .slice(0, 12);

    if (filterTerms.length === 0 && mentionedChampions.length === 0) return [];

    // ① 名指しチャンピオン専用クエリ（最新150件の汎用記事に埋もれる取りこぼしを防止）
    const champPromise = (async (): Promise<PersonalKnowledgeRecord[]> => {
      if (mentionedChampions.length === 0) return [];
      const champFilterTerms = Array.from(
        new Set(
          mentionedChampions.flatMap((mc) => [mc.id, mc.ja, stripJaPunct(mc.ja)])
            .map(sanitizeForPostgrestIlike)
            .filter((t) => t.length >= 2),
        ),
      ).slice(0, 8);
      if (champFilterTerms.length === 0) return [];

      const champOr = champFilterTerms.flatMap((t) => [
        `champion.ilike.%${t}%`,
        `title.ilike.%${t}%`,
      ]);
      const { data, error } = await supabase
        .from('personal_knowledge')
        .select(SELECT_COLUMNS)
        .or(champOr.join(','))
        .not('content', 'is', null)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) {
        console.warn('[personalKnowledgeSearch] チャンピオン専用DB取得エラー（続行）:', error.message);
        return [];
      }
      return (data || []) as PersonalKnowledgeRecord[];
    })();

    // ② 汎用キーワードクエリ
    const keywordPromise = (async (): Promise<PersonalKnowledgeRecord[]> => {
      if (filterTerms.length === 0) return [];
      const orClauses = filterTerms.flatMap((t) => [
        `title.ilike.%${t}%`,
        `champion.ilike.%${t}%`,
        `content.ilike.%${t}%`,
      ]);
      const { data, error } = await supabase
        .from('personal_knowledge')
        .select(SELECT_COLUMNS)
        .or(orClauses.join(','))
        .not('content', 'is', null)
        .order('created_at', { ascending: false })
        .limit(150);
      if (error) {
        console.warn('[personalKnowledgeSearch] DB取得エラー（続行）:', error.message);
        return [];
      }
      return (data || []) as PersonalKnowledgeRecord[];
    })();

    // ③ ゆにか記事専用クエリ（created_at が元投稿日で古いため、最新150件の動画記事に埋もれて門前払いされるのを防ぐ）
    const yunikaPromise = (async (): Promise<PersonalKnowledgeRecord[]> => {
      if (filterTerms.length === 0) return [];
      const orClauses = filterTerms.flatMap((t) => [
        `title.ilike.%${t}%`,
        `content.ilike.%${t}%`,
      ]);
      const { data, error } = await supabase
        .from('personal_knowledge')
        .select(SELECT_COLUMNS)
        .ilike('author', '%ゆにか%')
        .or(orClauses.join(','))
        .not('content', 'is', null)
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) {
        console.warn('[personalKnowledgeSearch] ゆにか専用DB取得エラー（続行）:', error.message);
        return [];
      }
      return (data || []) as PersonalKnowledgeRecord[];
    })();

    const [champRows, keywordRows, yunikaRows] = await Promise.all([champPromise, keywordPromise, yunikaPromise]);

    // id で重複排除してマージ
    const mergedMap = new Map<string, PersonalKnowledgeRecord>();
    for (const row of [...champRows, ...keywordRows, ...yunikaRows]) {
      const key = String(row.id);
      if (!mergedMap.has(key)) mergedMap.set(key, row);
    }

    return rankPersonalKnowledge(Array.from(mergedMap.values()), {
      ...options,
      myChampionJa,
      enemyChampionJa,
    });
  } catch (e) {
    console.warn('[personalKnowledgeSearch] 検索処理エラー（続行）:', e);
    return [];
  }
}
