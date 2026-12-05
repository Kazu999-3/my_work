import { callGemini } from './geminiClient';

// ============================================================
// Pilot SPEC 50: 前日解析ダイジェスト生成ロジック
// ============================================================

export const PILOT_BASE_URL = 'https://ktm-pilot.vercel.app';

export interface PersonalKnowledgeDigestRow {
  id: number;
  title: string | null;
  content: string | null;
  champion: string | null;
  source_url: string | null;
  tags: string[] | null;
  genre: string | null;
  created_at: string;
  reanalysis_of?: number | null;
  review_status?: string | null;
}

export type DailyDigestPriority = 'featured' | 'other';

export const FEATURED_MAX_ITEMS = 5;

export interface DailyDigestItem {
  id: number;
  title: string;
  gist: string;
  one_liner: string;
  priority: DailyDigestPriority;
  lane: string | null;
  article_url: string;
  source_url: string | null;
  champion: string | null;
  merged_count: number;
}

export interface DailyDigestMeta {
  total: number;
  delivered: number;
  merged: number;
  omitted: number;
  omitted_reasons: string[];
  generated_at: string;
}

export interface DailyDigestPayload {
  date: string;
  items: DailyDigestItem[];
  meta: DailyDigestMeta;
}

// メインピック6体（SPEC 50指定: ザイラ、ウーコン、ジャーヴァンIV、リリア、シヴァーナ、ヴァイ）
const MAIN_PICK_PATTERNS: RegExp[] = [
  /\bzyra\b/i,
  /ザイラ/,
  /\b(monkeyking|wukong)\b/i,
  /ウーコン/,
  /\b(jarvaniv|jarvan\s*iv|jarvan|j4)\b/i,
  /ジャーヴァン|ジャーバン/,
  /\blillia\b/i,
  /リリア/,
  /\bshyvana\b/i,
  /シヴァーナ|シバーナ/,
  /\bvi\b/i,
  /ヴァイ/,
];

const EXCLUDED_TAGS = new Set([
  '__USER_DELETED__',
  '__SUPERSEDED__',
  '__DECOMPOSED__',
  '__HIDDEN__',
  '__NOTE_DRAFT__',
  'note_draft',
  'self_note',
]);

const ALLOWED_REVIEW_STATUSES = new Set(['pending', 'approved']);

/**
 * YYYY-MM-DD 形式の厳密な日付バリデーション
 */
export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * JST 基準の前日（YYYY-MM-DD）を返す
 */
export function getJstYesterdayDateString(now: Date = new Date()): string {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jstYesterday = new Date(jstMs - 24 * 60 * 60 * 1000);
  const y = jstYesterday.getUTCFullYear();
  const m = String(jstYesterday.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jstYesterday.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * JST 暦日（YYYY-MM-DD）の開始・終了 UTC ISO 範囲を返す [startIso, endIso)
 */
export function getJstDayUtcRange(dateStr: string): { startIso: string; endIso: string } {
  const start = new Date(`${dateStr}T00:00:00+09:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

/**
 * /note 由来（ユーザー自身の下書き・自著記事）かどうかを判定する
 */
export function isSelfNoteRecord(row: PersonalKnowledgeDigestRow): boolean {
  const src = (row.source_url || '').trim().toLowerCase();
  if (
    src.startsWith('/note') ||
    src.includes('ktm-pilot.vercel.app/note') ||
    src.includes('note_drafts') ||
    src.includes('02_factory/note')
  ) {
    return true;
  }
  const genre = (row.genre || '').trim().toLowerCase();
  if (genre === 'note_draft' || genre === '自著' || genre === 'note下書き') {
    return true;
  }
  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => t === '__NOTE_DRAFT__' || t === 'note_draft' || t === 'self_note')) {
    return true;
  }
  return false;
}

/**
 * ダイジェスト対象として有効な personal_knowledge レコードか判定する。
 * - review_status: pending / approved / null を対象（rejected 等は除外）
 * - 論理削除・置換・分解済みタグ・未承認の再解析下書き・/note 由来を除外
 */
export function isDigestEligibleRecord(row: PersonalKnowledgeDigestRow): boolean {
  if (row.review_status != null && row.review_status !== '' && !ALLOWED_REVIEW_STATUSES.has(row.review_status)) {
    return false;
  }
  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => EXCLUDED_TAGS.has(t))) return false;
  if (tags.includes('__DELETED__') && tags.length > 1) return false;
  if (row.reanalysis_of != null && row.review_status !== 'approved') return false;
  if (isSelfNoteRecord(row)) return false;

  const title = (row.title || '').trim();
  const content = (row.content || '').trim();
  if (!title || !content) return false;

  return true;
}

/**
 * チャンピオン名を正規化する（Unknown / null / 空文字は null）
 */
export function normalizeChampion(champion: string | null | undefined): string | null {
  const v = (champion || '').trim();
  if (!v) return null;
  const lower = v.toLowerCase();
  if (lower === 'unknown' || lower === 'null' || lower === 'general' || lower === 'none') {
    return null;
  }
  return v;
}

/**
 * 元動画・一次ソースの URL を正規化する（http/https のみ採用）
 */
export function normalizeSourceUrl(url: string | null | undefined): string | null {
  const v = (url || '').trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  return null;
}

/**
 * 記事詳細を ID で直接開ける個別リンクを生成する
 */
export function buildArticleUrl(id: number): string {
  return `${PILOT_BASE_URL}/library?id=${encodeURIComponent(String(id))}`;
}

// その他 JG 関連キーワード・主要 JG チャンピオン（Tier 1 判定用）
const JG_PATTERNS: RegExp[] = [
  /\b(jg|jungle|jungler)\b/i,
  /ジャングル|ジャングラー|カジャン|カウンタージャングル|フルクリア|初動ルート|ガンク|スカトル|赤バフ|青バフ|スマイト|オブジェクト管理/,
  /\b(nocturne|leesin|lee\s*sin|viego|graves|amumu|khazix|kha'zix|kindred|xinzhao|xin\s*zhao|elise|evelynn|hecarim|nidalee|reksai|rek'sai|sejuani|warwick|zac|briar|belveth|bel'veth|masteryi|master\s*yi|kayn|ekko|diana|fiddlesticks|ivern|karthus|nunu|poppy|rammus|rengar|shaco|skarner|taliyah|udyr|volibear)\b/i,
  /ノクターン|リー・?シン|ヴィエゴ|グレイブス|アムム|カ＝?ジックス|キンドレッド|シン・?ジャオ|エリス|イブリン|ヘカリム|ニダリー|レク＝?サイ|セジュアニ|ワーウィック|ザック|ブライアー|ベル＝?ヴェス|マスター・?イー|ケイン|フィドルスティックス|アイバーン|カーサス|ヌヌ|ラムス|レンガー|シャコ|スカーナー|ウディア|ボリベア/,
];

/**
 * 並び順優先度（小さいほど先頭）:
 *   0: メインピック6体（ザイラ、ウーコン、ジャーヴァンIV、リリア、シヴァーナ、ヴァイ）関連
 *   1: JG（ジャングル）関連
 *   2: その他
 */
export function getDigestPriorityTier(
  item: Pick<DailyDigestItem, 'title' | 'gist' | 'champion'>,
  sourceRow?: Pick<PersonalKnowledgeDigestRow, 'title' | 'champion' | 'tags' | 'genre'> | null,
): number {
  const combined = [
    item.champion || '',
    item.title || '',
    item.gist || '',
    sourceRow?.champion || '',
    sourceRow?.title || '',
    sourceRow?.genre || '',
    Array.isArray(sourceRow?.tags) ? sourceRow.tags.join(' ') : '',
  ].join(' ');

  if (MAIN_PICK_PATTERNS.some((re) => re.test(combined))) {
    return 0;
  }

  if (JG_PATTERNS.some((re) => re.test(combined))) {
    return 1;
  }

  return 2;
}

/**
 * レーン表記を正規化する（TOP / JG / MID / ADC / SUP / MACRO）
 */
export function normalizeLane(lane: string | null | undefined): string | null {
  const raw = (lane || '').trim().toUpperCase();
  if (!raw || raw === 'NULL' || raw === 'UNKNOWN' || raw === 'NONE') return null;
  if (raw === 'JUNGLE' || raw === 'JUNGLER' || raw === 'JG') return 'JG';
  if (raw === 'TOP' || raw === 'TOPLANE') return 'TOP';
  if (raw === 'MID' || raw === 'MIDDLE') return 'MID';
  if (raw === 'ADC' || raw === 'BOT' || raw === 'BOTTOM') return 'ADC';
  if (raw === 'SUP' || raw === 'SUPPORT') return 'SUP';
  if (raw === 'MACRO' || raw === 'GENERAL' || raw === 'ALL' || raw === '汎用' || raw === 'マクロ') return 'MACRO';
  return raw.slice(0, 12);
}

/**
 * 1行要約を正規化する。未指定時は gist の1行目からフォールバック生成する。
 */
export function normalizeOneLiner(oneLiner: unknown, gist: string): string {
  if (typeof oneLiner === 'string' && oneLiner.trim().length > 0) {
    const cleaned = oneLiner.replace(/\s+/g, ' ').trim();
    return cleaned.length > 90 ? `${cleaned.slice(0, 89)}…` : cleaned;
  }
  const firstLine = (gist || '')
    .split('\n')
    .map((line) => line.replace(/^[・•\-*]\s*/, '').trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '（要点なし）';
  return firstLine.length > 90 ? `${firstLine.slice(0, 89)}…` : firstLine;
}

/**
 * featured を先頭に、同一 priority 内はメインピック6体 -> JG -> その他 の順で安定ソートする
 */
export function sortDigestItems(
  items: DailyDigestItem[],
  rowMap: Map<number, PersonalKnowledgeDigestRow>,
): DailyDigestItem[] {
  return items
    .map((item, idx) => ({
      item,
      idx,
      priorityRank: item.priority === 'featured' ? 0 : 1,
      tier: getDigestPriorityTier(item, rowMap.get(item.id) || null),
    }))
    .sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
      if (a.tier !== b.tier) return a.tier - b.tier;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

/**
 * 0件日の空ダイジェストを生成する
 */
export function buildEmptyDigestPayload(date: string, generatedAt: string = new Date().toISOString()): DailyDigestPayload {
  return {
    date,
    items: [],
    meta: {
      total: 0,
      delivered: 0,
      merged: 0,
      omitted: 0,
      omitted_reasons: [],
      generated_at: generatedAt,
    },
  };
}

/**
 * Gemini に渡す JSON 精査プロンプトを構築する
 */
export function buildDigestPrompt(date: string, rows: PersonalKnowledgeDigestRow[]): string {
  // コンテキスト上限を守るため、件数に応じて1件あたり本文上限を調整（全体目安 ~36,000字）
  const perItemMaxChars = Math.max(900, Math.min(4000, Math.floor(36000 / Math.max(1, rows.length))));

  const articlesBlock = rows
    .map((r) => {
      const champ = normalizeChampion(r.champion) || '不明';
      const rawContent = (r.content || '').replace(/\r\n/g, '\n').trim();
      const body =
        rawContent.length > perItemMaxChars
          ? `${rawContent.slice(0, perItemMaxChars)}\n...(以下省略)`
          : rawContent;
      return [
        `--- ARTICLE id=${r.id} ---`,
        `title: ${(r.title || '').trim()}`,
        `champion: ${champ}`,
        `source_url: ${normalizeSourceUrl(r.source_url) || 'なし'}`,
        `content:`,
        body,
      ].join('\n');
    })
    .join('\n\n');

  return `あなたは League of Legends（LoL）の個人戦術アナリストです。
対象日（${date}・JST）に解析された記事群を読み、毎朝 Discord DM で読むための「前日解析ダイジェスト」を精査・生成してください。

## 読者プロフィールと目的
- 読者は **JGメイン（メインピック: ザイラ、ウーコン、ジャーヴァンIV、リリア、シヴァーナ、ヴァイ）** だが、**全レーン（TOP/JG/MID/ADC/SUP）の急浮上した新メタ・ビルド変化・環境トレンド**をいち早くキャッチしたい。
- また、新メタ以外の**マクロ理論や戦術的な考え方**についても、初心者向けの一般論ではなく「読者にまだない新しい視点・一段深い判断基準・再現性のあるセオリー」であれば欲しい。
- 逆に、誰でも知っている基礎解説や単なる実況の書き起こしはノイズになるため厳しく除外してほしい。

## 必須ルール
1. **残す記事（items）の基準（全レーン対象）**:
   - パッチ影響や環境変化による**急浮上メタ・新ビルド・新ルーン・OP対策・構成トレンド**
   - 既存の常識をアップデートする**一段深いマクロ理論・新しい判断基準・具体的なセオリー**
   - メインピック6体および JG の具体的な実戦知見（数値・時刻・ルート・判断基準あり）
   - 他レーンの具体的なマッチアップや新戦術
2. **除外する記事（omitted）の基準（厳格に足切り）**:
   - 初心者〜ゴールド帯向けの**既知の一般論・どのパッチでも同じ定番の基礎解説**（「ミニマップを見よう」「デスを減らそう」「CSを取ろう」レベル）
   - 新しいメタ情報や再現できる判断基準がない**単なる試合実況の書き起こし**
   - 具体的な学びがほとんど無いもの、タイトルだけの焼き直し、字幕取得失敗や解析エラーの残骸
   - 除外する場合は \`id\` と具体的な \`reason\`（20〜60字程度）を必ず書く。
3. **2段階のランク付け（priority）**:
   - \`"featured"\`（**最大 ${FEATURED_MAX_ITEMS} 本まで**）：特に見逃せない記事（急浮上した新メタ・ビルド変化／ハッとする新しいマクロ視点・高度なセオリー／メインピック6体の濃い実戦知見）。
   - \`"other"\`：上記以外の通過記事（全レーンの有用な新着情報）。
4. **要点（gist）と1行要約（one_liner）の品質**:
   - タイトルの言い換えは絶対禁止。本文に書かれていない数値や事実を捏造しない。
   - \`gist\`：本文から抽出した具体的な学び（数値・時刻・手順・判断基準・局面）を 2〜3 行の箇条書き（各行「・」始まり、改行区切り）で書く。
   - \`one_liner\`：DM一覧でパッと見て中身が分かる **35〜65字の1行要約**（箇条書き記号なし）。
   - \`lane\`：\`"TOP"\` / \`"JG"\` / \`"MID"\` / \`"ADC"\` / \`"SUP"\` / \`"MACRO"\` のいずれか（不明なら \`null\`）。
5. **重複の統合**:
   - 同じ動画・同じ新メタ・同じテーマで主張や手順が実質的に重複する記事は 1 件に統合する。
   - 最も内容が濃い記事の \`id\` を代表 \`id\` とし、畳んだ側の記事 ID 配列を \`merged_ids\` に列挙する（統合なしなら \`[]\`）。
   - 統合先の \`gist\` には、統合元の有用な補足も含めて 1 本にまとめる。
6. **網羅性**:
   - 入力された全記事 \`id\` は、必ず「\`items\` の代表 \`id\`」「いずれかの \`items[].merged_ids\`」「\`omitted[].id\`」のちょうど 1 箇所に振り分けること。
   - 入力に存在しない \`id\` を作ってはいけない。

## 出力形式（JSON のみ。マークダウン記法や説明文は一切付けない）
{
  "items": [
    {
      "id": 123,
      "priority": "featured",
      "lane": "JG",
      "title": "記事タイトル（簡潔・分かりやすく整えてよいが元趣旨は維持）",
      "one_liner": "初手ラプターから3:10フルクリアで2周目テンポを握る手順と基準",
      "gist": "・具体的な学び1（数値・局面・判断基準）\\n・具体的な学び2\\n・具体的な学び3",
      "champion": "Zyra（対象チャンプが明確な場合。汎用マクロなら null）",
      "merged_ids": [124]
    }
  ],
  "omitted": [
    {
      "id": 125,
      "reason": "既知の基礎解説・一般論のみで新しいメタや判断基準が無いため除外"
    }
  ]
}

## 対象記事一覧（全 ${rows.length} 件）
${articlesBlock}`;
}

interface RawGeminiItem {
  id?: unknown;
  priority?: unknown;
  lane?: unknown;
  title?: unknown;
  one_liner?: unknown;
  gist?: unknown;
  champion?: unknown;
  merged_ids?: unknown;
}

interface RawGeminiOmitted {
  id?: unknown;
  reason?: unknown;
}

interface RawGeminiDigestResponse {
  items?: RawGeminiItem[];
  omitted?: RawGeminiOmitted[];
}

/**
 * Gemini 応答テキストから JSON オブジェクトを取り出す
 */
export function parseGeminiDigestJson(rawText: string): RawGeminiDigestResponse {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = fenced ? fenced[1].trim() : trimmed;
  const startIdx = jsonText.indexOf('{');
  const endIdx = jsonText.lastIndexOf('}');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('Gemini 応答から JSON を抽出できませんでした');
  }
  return JSON.parse(jsonText.slice(startIdx, endIdx + 1)) as RawGeminiDigestResponse;
}

/**
 * Gemini 応答を元レコードと突き合わせて検証・正規化し、SPEC 50 準拠の Payload を組み立てる
 */
export function normalizeDigestPayload(
  date: string,
  rows: PersonalKnowledgeDigestRow[],
  raw: RawGeminiDigestResponse,
  generatedAt: string = new Date().toISOString(),
): DailyDigestPayload {
  const rowMap = new Map<number, PersonalKnowledgeDigestRow>();
  for (const r of rows) {
    rowMap.set(Number(r.id), r);
  }

  const accountedIds = new Set<number>();
  const normalizedItems: DailyDigestItem[] = [];
  const omittedReasons: string[] = [];

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  for (const entry of rawItems) {
    const id = Number(entry?.id);
    if (!Number.isFinite(id) || !rowMap.has(id) || accountedIds.has(id)) continue;

    const src = rowMap.get(id)!;
    const gist = typeof entry?.gist === 'string' ? entry.gist.trim() : '';
    if (!gist) continue;

    accountedIds.add(id);

    const validMergedIds: number[] = [];
    if (Array.isArray(entry?.merged_ids)) {
      for (const midRaw of entry.merged_ids) {
        const mid = Number(midRaw);
        if (Number.isFinite(mid) && mid !== id && rowMap.has(mid) && !accountedIds.has(mid)) {
          accountedIds.add(mid);
          validMergedIds.push(mid);
        }
      }
    }

    const title =
      typeof entry?.title === 'string' && entry.title.trim().length > 0
        ? entry.title.trim()
        : (src.title || '').trim();

    const champFromRow = normalizeChampion(src.champion);
    const champFromAi = typeof entry?.champion === 'string' ? normalizeChampion(entry.champion) : null;
    const priority: DailyDigestPriority = entry?.priority === 'featured' ? 'featured' : 'other';
    const laneFromAi = typeof entry?.lane === 'string' ? normalizeLane(entry.lane) : null;
    const laneFromRow = normalizeLane(src.genre);

    normalizedItems.push({
      id,
      title,
      gist,
      one_liner: normalizeOneLiner(entry?.one_liner, gist),
      priority,
      lane: laneFromAi || laneFromRow,
      article_url: buildArticleUrl(id),
      source_url: normalizeSourceUrl(src.source_url),
      champion: champFromRow || champFromAi,
      merged_count: validMergedIds.length,
    });
  }

  const rawOmitted = Array.isArray(raw.omitted) ? raw.omitted : [];
  for (const entry of rawOmitted) {
    const id = Number(entry?.id);
    if (!Number.isFinite(id) || !rowMap.has(id) || accountedIds.has(id)) continue;
    accountedIds.add(id);
    const src = rowMap.get(id)!;
    const title = (src.title || `ID:${id}`).trim();
    const reason =
      typeof entry?.reason === 'string' && entry.reason.trim().length > 0
        ? entry.reason.trim()
        : '精査により除外';
    omittedReasons.push(`${title}: ${reason}`);
  }

  // LLM が振り分け漏れした記事があれば安全に除外理由へ計上して total と整合させる
  for (const r of rows) {
    const id = Number(r.id);
    if (!accountedIds.has(id)) {
      accountedIds.add(id);
      const title = (r.title || `ID:${id}`).trim();
      omittedReasons.push(`${title}: ダイジェスト生成時に未選出のため省略`);
    }
  }

  const sortedItems = sortDigestItems(normalizedItems, rowMap);
  // featured が上限を超えた場合は上位 FEATURED_MAX_ITEMS 件だけ残し、超過分は other へ降格する
  let featuredCount = 0;
  const cappedItems: DailyDigestItem[] = sortedItems.map((item) => {
    if (item.priority === 'featured') {
      featuredCount += 1;
      if (featuredCount > FEATURED_MAX_ITEMS) {
        return { ...item, priority: 'other' };
      }
    }
    return item;
  });
  const mergedTotal = cappedItems.reduce((sum, item) => sum + item.merged_count, 0);

  return {
    date,
    items: cappedItems,
    meta: {
      total: rows.length,
      delivered: cappedItems.length,
      merged: mergedTotal,
      omitted: omittedReasons.length,
      omitted_reasons: omittedReasons,
      generated_at: generatedAt,
    },
  };
}

/**
 * 対象日の personal_knowledge 群から Gemini を使ってダイジェスト JSON を生成する
 */
export async function generateDailyDigest(
  date: string,
  rows: PersonalKnowledgeDigestRow[],
  options: {
    geminiCaller?: typeof callGemini;
    now?: Date;
  } = {},
): Promise<DailyDigestPayload> {
  const generatedAt = (options.now || new Date()).toISOString();
  const eligibleRows = rows.filter(isDigestEligibleRecord);

  if (eligibleRows.length === 0) {
    return buildEmptyDigestPayload(date, generatedAt);
  }

  const prompt = buildDigestPrompt(date, eligibleRows);
  const caller = options.geminiCaller || callGemini;
  const rawText = await caller(prompt, {
    temperature: 0.2,
    maxOutputTokens: 8192,
    responseMimeType: 'application/json',
    timeoutMs: 55000,
  });

  const parsed = parseGeminiDigestJson(rawText);
  return normalizeDigestPayload(date, eligibleRows, parsed, generatedAt);
}
