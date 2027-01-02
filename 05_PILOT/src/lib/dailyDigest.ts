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
  /** 解析時に抽出した構造化事実（analysis_meta.facts）。SPEC 50 改善（2026-12-25）でダイジェスト入力に使う */
  analysis_meta?: unknown;
  author?: string | null;
  /** youtube_queue から補った出典メタ（route 側で付与） */
  channel_name?: string | null;
  published_at?: string | null;
}

export type DailyDigestPriority = 'featured' | 'other';

/** featured（注目）の上限。希少性を保つため最大5本（SPEC 50 改善 2026-12-25） */
export const FEATURED_MAX_ITEMS = 5;

/** 新規性判定で突き合わせる過去ダイジェストの日数 */
export const NOVELTY_LOOKBACK_DAYS = 14;

export interface DigestEvidenceLink {
  /** 元動画内の時刻表記（例: "03:25"） */
  ts: string;
  /** 該当時刻から再生できる元動画リンク */
  url: string;
}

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
  /** なぜ注目か（featured のみ、15〜25字の短い切り口ラベル） */
  featured_reason?: string | null;
  /** この動画の核心（featured のみ、勘違い/罠 vs 正解と効く理由・因果を2〜3文） */
  core_takeaway?: string | null;
  /** 対面チャンピオン（facts の enemy_champion 由来） */
  enemy_champion?: string | null;
  /** 元動画の該当時刻リンク（facts の ts 由来、最大3件） */
  evidence_links?: DigestEvidenceLink[];
  /** 出典メタ: チャンネル名 */
  channel_name?: string | null;
  /** 出典メタ: 動画投稿日（YYYY-MM-DD 等、取れた場合のみ） */
  published_at?: string | null;
  /** 出典メタ: 解析経路（再解析／旧パッチ動画／YouTube解析 等） */
  origin_label?: string | null;
}

export interface DailyDigestMeta {
  total: number;
  delivered: number;
  merged: number;
  omitted: number;
  omitted_reasons: string[];
  generated_at: string;
  /** 直近14日と実質同じ主張として既出除外した件数 */
  known_omitted?: number;
}

/** 新規性判定に使う過去ダイジェスト項目（直近14日分） */
export interface PastDigestItemSummary {
  date: string;
  title: string;
  one_liner: string;
  champion: string | null;
  /** 元動画・一次ソースURL（同一動画の機械的既出除外用） */
  source_url?: string | null;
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

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'igshid',
]);

/**
 * 同一動画・同一記事を機械判定するための正規化キーを返す。
 * - YouTube 各種URL（watch?v=, youtu.be/, shorts/, embed/）は `yt:{11桁ID}` に統一
 * - その他URLはホスト小文字化・フラグメント除去・utm_*等の除去・末尾スラッシュ除去で `url:{正規化URL}`
 */
export function normalizeSourceKey(url: string | null | undefined): string | null {
  const normalized = normalizeSourceUrl(url);
  if (!normalized) return null;
  const ytMatch = normalized.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
  if (ytMatch && /youtube\.com|youtu\.be/i.test(normalized)) {
    return `yt:${ytMatch[1]}`;
  }
  try {
    const parsed = new URL(normalized);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.searchParams.sort();
    const cleanedPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
    parsed.pathname = cleanedPath;
    return `url:${parsed.toString()}`;
  } catch {
    return `url:${normalized.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase()}`;
  }
}

/**
 * 本文冒頭の「> 📺 **元動画情報**」引用ブロック（連続する > 行と直後の空行）を除去する。
 * プロンプトの限られた文字数予算を動画の核心・理由部分に回すため。
 */
export function stripVideoInfoHeader(content: string): string {
  const text = (content || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  let startIdx = 0;
  while (startIdx < lines.length && lines[startIdx].trim() === '') {
    startIdx += 1;
  }
  if (startIdx >= lines.length) return '';
  const firstLine = lines[startIdx].trim();
  if (!firstLine.startsWith('>') || !firstLine.includes('元動画情報')) {
    return text.trim();
  }
  let endIdx = startIdx + 1;
  while (endIdx < lines.length && lines[endIdx].trim().startsWith('>')) {
    endIdx += 1;
  }
  while (endIdx < lines.length && lines[endIdx].trim() === '') {
    endIdx += 1;
  }
  return lines.slice(endIdx).join('\n').trim();
}

function formatDateMonthDayJa(dateStr: string): string {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(dateStr || '');
  return `${Number(m[2])}月${Number(m[3])}日`;
}

export interface PreOmittedDigestEntry {
  row: PersonalKnowledgeDigestRow;
  reason: string;
}

export interface PreparedDigestCandidates {
  /** LLM に渡す代表記事一覧（重複URLを1本に集約済み） */
  candidates: PersonalKnowledgeDigestRow[];
  /** 過去14日配信済みの同一動画URLとして機械的に事前除外した記事一覧 */
  preOmitted: PreOmittedDigestEntry[];
  /** 代表記事ID -> 同じ動画URLで事前に束ねた他の記事一覧 */
  groupMap: Map<number, PersonalKnowledgeDigestRow[]>;
}

/**
 * 過去14日配信済みURLの機械的除外と、当日同一動画URLの事前グルーピングを行う。
 * 代表記事は facts数 → 元動画情報ヘッダー除去後の本文長 → id昇順 の優先度で1本選出する。
 */
export function prepareDigestCandidates(
  rows: PersonalKnowledgeDigestRow[],
  pastItems: PastDigestItemSummary[] = [],
): PreparedDigestCandidates {
  const pastSourceDates = new Map<string, string>();
  for (const p of pastItems) {
    const key = normalizeSourceKey(p.source_url);
    if (!key) continue;
    if (!pastSourceDates.has(key) || String(p.date) > String(pastSourceDates.get(key))) {
      pastSourceDates.set(key, String(p.date || ''));
    }
  }

  const preOmitted: PreOmittedDigestEntry[] = [];
  const grouped = new Map<string, PersonalKnowledgeDigestRow[]>();
  const ungrouped: PersonalKnowledgeDigestRow[] = [];

  for (const row of rows) {
    const key = normalizeSourceKey(row.source_url);
    if (key && pastSourceDates.has(key)) {
      const prevDate = pastSourceDates.get(key) || '';
      const dateLabel = prevDate ? formatDateMonthDayJa(prevDate) : '直近';
      preOmitted.push({
        row,
        reason: `既出（${dateLabel}配信済みの同一動画）`,
      });
      continue;
    }
    if (!key) {
      ungrouped.push(row);
      continue;
    }
    const list = grouped.get(key) || [];
    list.push(row);
    grouped.set(key, list);
  }

  const candidates: PersonalKnowledgeDigestRow[] = [];
  const groupMap = new Map<number, PersonalKnowledgeDigestRow[]>();

  const pickRepresentative = (group: PersonalKnowledgeDigestRow[]): PersonalKnowledgeDigestRow => {
    return [...group].sort((a, b) => {
      const factDiff = selectTopFacts(b, 20).length - selectTopFacts(a, 20).length;
      if (factDiff !== 0) return factDiff;
      const lenDiff =
        stripVideoInfoHeader(b.content || '').length - stripVideoInfoHeader(a.content || '').length;
      if (lenDiff !== 0) return lenDiff;
      return Number(a.id) - Number(b.id);
    })[0];
  };

  // 元の登場順をできるだけ保つため、最初の行位置を記録する
  const orderIndex = new Map<number, number>();
  rows.forEach((r, idx) => orderIndex.set(Number(r.id), idx));

  for (const group of grouped.values()) {
    const rep = pickRepresentative(group);
    candidates.push(rep);
    const others = group.filter((item) => Number(item.id) !== Number(rep.id));
    if (others.length > 0) {
      groupMap.set(Number(rep.id), others);
    }
  }
  for (const row of ungrouped) {
    candidates.push(row);
  }

  candidates.sort((a, b) => (orderIndex.get(Number(a.id)) ?? 0) - (orderIndex.get(Number(b.id)) ?? 0));

  return { candidates, preOmitted, groupMap };
}

/**
 * 除外理由テキストが誤って items（one_liner / gist）に混入していないかを判定する
 */
export function isAccidentalOmissionText(oneLiner: string | null | undefined, gist: string | null | undefined): boolean {
  const combined = `${oneLiner || ''}\n${gist || ''}`;
  return /(?:のため|により)除外|ゲームプレイ解説なし|解説なしのため|雑談であり.*(?:除外|なし)|解説がないため除外/.test(combined);
}

/**
 * 記事詳細を ID で直接開ける個別リンクを生成する
 */
export function buildArticleUrl(id: number): string {
  return `${PILOT_BASE_URL}/library?id=${encodeURIComponent(String(id))}`;
}

// ============================================================
// SPEC 50 改善（2026-12-25）: analysis_meta.facts の直接利用
// ============================================================

export interface DigestFact {
  claim: string;
  condition: string | null;
  reason: string | null;
  numbers: string | null;
  ts: string | null;
  action_trigger: string | null;
  subject_champion: string | null;
  enemy_champion: string | null;
  uncertain: boolean;
}

function factText(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'none') return null;
  return s;
}

/**
 * analysis_meta.facts から、数値・理由・トリガー付きを優先して上位 facts を選ぶ。
 * 本文の再要約ではなく構造化事実をダイジェストの根拠にするための選別。
 */
export function selectTopFacts(row: PersonalKnowledgeDigestRow, maxFacts = 6): DigestFact[] {
  const meta = row.analysis_meta as { facts?: unknown } | null | undefined;
  const rawFacts = Array.isArray(meta?.facts) ? meta.facts : [];
  const facts: DigestFact[] = [];
  for (const raw of rawFacts) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw as Record<string, unknown>;
    const claim = factText(f.claim);
    if (!claim) continue;
    facts.push({
      claim,
      condition: factText(f.condition),
      reason: factText(f.reason),
      numbers: factText(f.numbers),
      ts: factText(f.ts),
      action_trigger: factText(f.action_trigger),
      subject_champion: factText(f.subject_champion),
      enemy_champion: normalizeChampion(factText(f.enemy_champion)),
      uncertain: f.uncertain === true,
    });
  }
  const score = (f: DigestFact): number =>
    (f.numbers ? 3 : 0) +
    (f.action_trigger ? 2 : 0) +
    (f.reason ? 2 : 0) +
    (f.condition ? 1 : 0) +
    (f.enemy_champion ? 1 : 0) +
    (f.ts ? 1 : 0) -
    (f.uncertain ? 2 : 0);
  return facts
    .map((fact, idx) => ({ fact, idx, score: score(fact) }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, Math.max(0, maxFacts))
    .map((entry) => entry.fact);
}

/**
 * fact 1件を「条件→行動（数値・時刻）→理由」の1行に整形する（プロンプト入力用）
 */
export function formatFactLine(fact: DigestFact): string {
  const parts: string[] = [];
  if (fact.ts) parts.push(`[${fact.ts}]`);
  if (fact.enemy_champion) parts.push(`(vs ${fact.enemy_champion})`);
  if (fact.condition) parts.push(`条件: ${fact.condition} →`);
  if (fact.action_trigger) parts.push(`契機: ${fact.action_trigger} →`);
  parts.push(`行動: ${fact.claim}`);
  if (fact.numbers) parts.push(`(数値: ${fact.numbers})`);
  if (fact.reason) parts.push(`理由: ${fact.reason}`);
  if (fact.uncertain) parts.push('[要確認]');
  return `- ${parts.join(' ')}`;
}

/**
 * 元動画 URL と時刻表記（MM:SS / H:MM:SS）から、該当時刻から再生できるリンクを作る。
 * YouTube 以外・時刻不正の場合は null。
 */
export function buildTimestampUrl(sourceUrl: string | null | undefined, ts: string | null | undefined): string | null {
  const url = normalizeSourceUrl(sourceUrl);
  const tsText = (ts || '').trim();
  if (!url || !tsText) return null;
  const idMatch = url.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
  if (!idMatch) return null;
  const tsMatch = tsText.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!tsMatch) return null;
  const hours = tsMatch[1] ? Number(tsMatch[1]) : 0;
  const minutes = Number(tsMatch[2]);
  const seconds = Number(tsMatch[3]);
  if (minutes >= 60 || seconds >= 60) return null;
  const totalSec = hours * 3600 + minutes * 60 + seconds;
  return `https://youtu.be/${idMatch[1]}?t=${totalSec}`;
}

/**
 * facts の ts から元動画の該当時刻リンクを最大3件作る（時刻の重複は除く）
 */
export function buildEvidenceLinks(row: PersonalKnowledgeDigestRow, facts: DigestFact[]): DigestEvidenceLink[] {
  const links: DigestEvidenceLink[] = [];
  const seen = new Set<string>();
  for (const fact of facts) {
    if (links.length >= 3) break;
    if (!fact.ts || seen.has(fact.ts)) continue;
    const url = buildTimestampUrl(row.source_url, fact.ts);
    if (!url) continue;
    seen.add(fact.ts);
    links.push({ ts: fact.ts, url });
  }
  return links;
}

/**
 * 出典メタ（チャンネル名・投稿日・解析経路）を組み立てる。
 * チャンネル名・投稿日は youtube_queue 由来（row.channel_name / published_at）を優先し、
 * 無ければ本文冒頭の「元動画情報」ヘッダー、それも無ければ author から補う。取れなければ null。
 */
export function buildSourceMeta(row: PersonalKnowledgeDigestRow): {
  channel_name: string | null;
  published_at: string | null;
  origin_label: string | null;
} {
  const content = row.content || '';
  const headerChannel = content.match(/\*\*チャンネル\*\*:\s*([^\n]+)/)?.[1]?.trim() || null;
  const headerPublished = content.match(/\*\*公開日\*\*:\s*([^\n]+)/)?.[1]?.trim() || null;

  const channelName =
    factText(row.channel_name) || headerChannel || factText(row.author) || null;
  const publishedAt = factText(row.published_at) || headerPublished || null;

  const tags = Array.isArray(row.tags) ? row.tags : [];
  let originLabel: string | null = null;
  if (row.reanalysis_of != null) {
    originLabel = '再解析';
  } else if (tags.includes('旧パッチ') || (row.title || '').startsWith('[旧]')) {
    originLabel = '旧パッチ動画';
  } else if (/youtube\.com|youtu\.be/i.test(row.source_url || '')) {
    originLabel = 'YouTube解析';
  } else if (normalizeSourceUrl(row.source_url)) {
    originLabel = 'Web記事';
  }

  return { channel_name: channelName, published_at: publishedAt, origin_label: originLabel };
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
    return cleaned.length > 110 ? `${cleaned.slice(0, 109)}…` : cleaned;
  }
  const firstLine = (gist || '')
    .split('\n')
    .map((line) => line.replace(/^[・•\-*]\s*/, '').trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '（要点なし）';
  return firstLine.length > 110 ? `${firstLine.slice(0, 109)}…` : firstLine;
}

/**
 * この動画の核心（core_takeaway）を正規化する（featured 用、最大240字）
 */
export function normalizeCoreTakeaway(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 240 ? `${cleaned.slice(0, 239)}…` : cleaned;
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
      known_omitted: 0,
    },
  };
}

/**
 * Gemini に渡す JSON 精査プロンプトを構築する。
 * SPEC 50 改善（2026-12-25）: 本文冒頭の再要約ではなく analysis_meta.facts を根拠にし、
 * 直近14日の配信済み項目と突き合わせて既出を除外させる。
 * 2027-01-02 改善: 元動画情報ヘッダーを除去して核心の入力枠を広げ、4要素の役割分担（重複・3行水増し禁止）を徹底する。
 */
export function buildDigestPrompt(
  date: string,
  rows: PersonalKnowledgeDigestRow[],
  pastItems: PastDigestItemSummary[] = [],
  options: {
    groupedExtras?: Map<number, PersonalKnowledgeDigestRow[]>;
  } = {},
): string {
  // コンテキスト上限を守るため、件数に応じて1件あたり入力上限を調整（全体目安 ~36,000字）。
  // facts がある記事は入力予算の過半を facts に配分し、本文は補足に回す。
  const perItemMaxChars = Math.max(900, Math.min(4000, Math.floor(36000 / Math.max(1, rows.length))));

  const articlesBlock = rows
    .map((r) => {
      const champ = normalizeChampion(r.champion) || '不明';
      const facts = selectTopFacts(r);
      const factsBlock = facts.length > 0 ? facts.map(formatFactLine).join('\n') : '';
      const extras = options.groupedExtras?.get(Number(r.id)) || [];
      const extraLines = extras.slice(0, 4).map((ex) => {
        const exFacts = selectTopFacts(ex, 2).map(formatFactLine).join(' / ');
        const exHead = stripVideoInfoHeader(ex.content || '').replace(/\s+/g, ' ').slice(0, 140);
        const detail = exFacts || exHead;
        return `- ${(ex.title || '').trim()}${detail ? `: ${detail}` : ''}`;
      });
      const extraBlock =
        extraLines.length > 0
          ? [`同一動画の他記事からの補足（全${extras.length}件中${extraLines.length}件抜粋。1本に統合すること）:`, ...extraLines].join('\n')
          : '';
      const reservedChars = Math.min(factsBlock.length, Math.floor(perItemMaxChars * 0.6)) + Math.min(extraBlock.length, 400);
      const bodyBudget = factsBlock || extraBlock ? Math.max(400, perItemMaxChars - reservedChars) : perItemMaxChars;
      const rawContent = stripVideoInfoHeader(r.content || '');
      const body =
        rawContent.length > bodyBudget
          ? `${rawContent.slice(0, bodyBudget)}\n...(以下省略)`
          : rawContent;
      const sourceMeta = buildSourceMeta(r);
      const sourceLine = [
        sourceMeta.channel_name ? `channel: ${sourceMeta.channel_name}` : null,
        sourceMeta.published_at ? `published: ${sourceMeta.published_at}` : null,
        sourceMeta.origin_label ? `origin: ${sourceMeta.origin_label}` : null,
      ]
        .filter(Boolean)
        .join(' / ');
      return [
        `--- ARTICLE id=${r.id} ---`,
        `title: ${(r.title || '').trim()}`,
        `champion: ${champ}`,
        `source_url: ${normalizeSourceUrl(r.source_url) || 'なし'}`,
        ...(sourceLine ? [sourceLine] : []),
        ...(factsBlock ? [`facts（字幕から抽出済みの構造化事実。これを gist の根拠にすること）:`, factsBlock] : []),
        ...(extraBlock ? [extraBlock] : []),
        `content:`,
        body,
      ].join('\n');
    })
    .join('\n\n');

  const pastBlock =
    pastItems.length > 0
      ? pastItems
          .slice(0, 120)
          .map((p) => `- [${p.date}] ${p.champion ? `(${p.champion}) ` : ''}${p.title} — ${p.one_liner}`)
          .join('\n')
      : '';

  return `あなたは League of Legends（LoL）の個人戦術アナリストです。
対象日（${date}・JST）に解析された記事群を読み、毎朝 Discord DM で「読むだけで為になる動画だと腑に落ちる」前日解析ダイジェストを精査・生成してください。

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
   - 具体的な学びがほとんど無いもの、タイトルだけの焼き直し、雑談、字幕取得失敗や解析エラーの残骸
   - 除外する場合は \`items\` には絶対に入れず、\`omitted\` に \`id\` と簡潔な \`reason\`（**10〜25字程度**。例：「既知の基礎解説」「雑談・学びなし」「既出（12月29日と同内容）」）を書く。
3. **新規性判定（既出の除外）**:
   - 末尾の「直近${NOVELTY_LOOKBACK_DAYS}日に配信済みの項目」と突き合わせ、**実質同じ主張・同じ手順の記事は既出として除外**し、\`reason\` は「既出（◯月◯日配信済みと同内容）」の形で書く。同じチャンネルの実況動画から似た主張が毎日出る場合は特に厳しく見る。
   - ただし、新しい数値・新パッチでの変化・対面が違う具体策・一段深い判断基準がある場合は既出にせず残す。チャンピオンが同じだけでは既出にしない。
4. **2段階のランク付け（priority）**:
   - \`"featured"\`（**最大${FEATURED_MAX_ITEMS}本まで**）：特に見逃せない記事（急浮上した新メタ・ビルド変化／ハッとする新しいマクロ視点・高度なセオリー／メインピック6体の濃い実戦知見）。**同一チャンピオンの重複選出は避け**、上限を超える場合は最も価値の高い${FEATURED_MAX_ITEMS}本だけを \`"featured"\` にし、残りは \`"other"\` にすること。
   - \`"other"\`：上記以外の通過記事（本当に有用な新着だけに厳選し、**目安最大12本まで**。薄いものは \`omitted\` へ回す）。
5. **4要素の役割分担（オウム返し・3行水増しの厳禁）**:
   - facts・本文に書かれていない数値や事実を捏造しない。同じ内容を言い換えて何度も繰り返さないこと。
   - \`title\`：何の動画かが一瞬で分かる簡潔な見出し（装飾過多な煽り文句は削る）。
   - \`featured_reason\`：内容の再要約を禁止。**15〜25字の短い切り口ラベルのみ**（例：「罠ビルド警告 ／ 2手目最適化」「メインピック対面対策」「新パッチOP解説」）。\`other\` では \`null\`。
   - \`core_takeaway\`：\`featured\` のみ必須（\`other\` では \`null\`）。**「よくある勘違い・罠 vs この動画の正解」と「なぜそれが効くのか（仕組み・数値・因果）」**を **2〜3文（80〜140字）** で言い切り、読むだけで為になる動画だと納得できる核心を書く。
   - \`gist\`：\`featured\` では **1行＝1つの独立した実戦アクション**。\`・**場面/トリガー**：具体行動（数値・時刻・対象）→ 得られる効果\` の形式で **2〜3行**（各行「・」始まり、改行区切り）。\`other\` はDMで \`one_liner\` のみ表示するため、\`gist\` は **1行の簡潔な要点**に留め長文を書かない（出力トークン節約のため）。
     - **厳禁**：1つの主張を「・条件→ / ・行動→ / ・理由→」の3行に引き伸ばす水増し、\`title\` や \`core_takeaway\` の言い換え、「無理な戦闘は避ける」等の一般論の埋め草。
     - 具体的なネタが2つしかない場合は無理に3行目を書かず、**2行で止める**こと。
   - \`one_liner\`：タイトルの言い換え厳禁。**「何をどう変えるとどう得するか（数値・理由つき、50〜95字）」**の結論を書く（箇条書き記号なし）。
   - \`lane\`：\`"TOP"\` / \`"JG"\` / \`"MID"\` / \`"ADC"\` / \`"SUP"\` / \`"MACRO"\` のいずれか（不明なら \`null\`）。
   - \`enemy_champion\`：対面チャンピオンが明確な場合のみ書く（facts の vs 表記を優先）。不明なら \`null\`。
6. **重複の統合**:
   - 同じ動画・同じ新メタ・同じテーマで主張や手順が実質的に重複する記事は 1 件に統合する。
   - 最も内容が濃い記事の \`id\` を代表 \`id\` とし、畳んだ側の記事 ID 配列を \`merged_ids\` に列挙する（統合なしなら \`[]\`）。
   - 統合先の \`core_takeaway\`・\`gist\` には、統合元の有用な補足も含めて 1 本にまとめる。
7. **網羅性**:
   - 入力された全記事 \`id\` は、必ず「\`items\` の代表 \`id\`」「いずれかの \`items[].merged_ids\`」「\`omitted[].id\`」のちょうど 1 箇所に振り分けること。
   - 入力に存在しない \`id\` を作ってはいけない。

## 出力形式（JSON のみ。マークダウン記法や説明文は一切付けない）
{
  "items": [
    {
      "id": 123,
      "priority": "featured",
      "featured_reason": "罠ビルド警告 ／ 2手目最適化",
      "lane": "JG",
      "title": "ボリベアJG：エッセンスリバーが罠な理由と2手目黒斧の勝ち筋",
      "one_liner": "HPゼロで即死するエッセンスリバーを避け、2手目を黒斧に変えるとダイブ耐久とAD/MSを同時確保できる",
      "core_takeaway": "エッセンスリバーはHPがゼロでダイブ時に即死する罠ビルド。2手目はWとパッシブでスタックを即最大化し、HP・AD・MSが同時に揃うブラッククリーバーが勝率を最大化する。",
      "gist": "・**バフ湧き5秒前**：ブラストコーンを叩いてパッシブ1スタック状態で開始 → 1周目クリア速度を底上げできる\\n・**対バースト対面（キアナ等）**：発動前に削られるリーサルテンポを捨ててプレスアタックを選択 → 瞬間トレードで勝ち切れる",
      "champion": "Volibear",
      "enemy_champion": null,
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
${articlesBlock}${pastBlock ? `\n\n## 直近${NOVELTY_LOOKBACK_DAYS}日に配信済みの項目（新規性判定用。実質同じ主張は既出として除外すること）\n${pastBlock}` : ''}`;
}

interface RawGeminiItem {
  id?: unknown;
  priority?: unknown;
  featured_reason?: unknown;
  core_takeaway?: unknown;
  lane?: unknown;
  title?: unknown;
  one_liner?: unknown;
  gist?: unknown;
  champion?: unknown;
  enemy_champion?: unknown;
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
 * Gemini が featured_reason を出さなかった場合の機械的な補完（推測の新メタ主張はしない）
 */
export function fallbackFeaturedReason(row: PersonalKnowledgeDigestRow, facts: DigestFact[]): string {
  const tier = getDigestPriorityTier(
    { title: row.title || '', gist: '', champion: normalizeChampion(row.champion) },
    row,
  );
  const hasNumbers = facts.some((f) => f.numbers || f.ts);
  if (tier === 0) return hasNumbers ? 'メインピックの数値・時刻付き実戦知見' : 'メインピック関連の実戦知見';
  if (tier === 1) return hasNumbers ? 'JGの数値・時刻付き判断基準' : 'JG関連の判断基準';
  return hasNumbers ? '数値・時刻付きの具体的な新着知見' : '具体的な判断基準のある新着知見';
}

/**
 * Gemini 応答を元レコードと突き合わせて検証・正規化し、SPEC 50 準拠の Payload を組み立てる
 */
export function normalizeDigestPayload(
  date: string,
  rows: PersonalKnowledgeDigestRow[],
  raw: RawGeminiDigestResponse,
  generatedAt: string = new Date().toISOString(),
  options: {
    preOmitted?: PreOmittedDigestEntry[];
    groupMap?: Map<number, PersonalKnowledgeDigestRow[]>;
  } = {},
): DailyDigestPayload {
  const preOmitted = options.preOmitted || [];
  const groupMap = options.groupMap || new Map<number, PersonalKnowledgeDigestRow[]>();
  const rowMap = new Map<number, PersonalKnowledgeDigestRow>();
  for (const r of rows) {
    rowMap.set(Number(r.id), r);
  }

  const accountedIds = new Set<number>();
  const normalizedItems: DailyDigestItem[] = [];
  const omittedReasons: string[] = [];

  const pushGroupOmitted = (row: PersonalKnowledgeDigestRow, reason: string) => {
    const title = (row.title || `ID:${row.id}`).trim();
    omittedReasons.push(`${title}: ${reason}`);
    for (const extra of groupMap.get(Number(row.id)) || []) {
      const extraTitle = (extra.title || `ID:${extra.id}`).trim();
      omittedReasons.push(`${extraTitle}: ${reason}`);
    }
  };

  for (const pre of preOmitted) {
    const title = (pre.row.title || `ID:${pre.row.id}`).trim();
    omittedReasons.push(`${title}: ${pre.reason}`);
  }

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  for (const entry of rawItems) {
    const id = Number(entry?.id);
    if (!Number.isFinite(id) || !rowMap.has(id) || accountedIds.has(id)) continue;

    const src = rowMap.get(id)!;
    const gist = typeof entry?.gist === 'string' ? entry.gist.trim() : '';
    if (!gist) continue;

    const oneLiner = normalizeOneLiner(entry?.one_liner, gist);
    // 誤混入ガード: LLM が「〜のため除外」「解説なし」等を items に入れてしまった場合は自動的に omitted へ弾く
    if (isAccidentalOmissionText(oneLiner, gist)) {
      accountedIds.add(id);
      pushGroupOmitted(src, '誤混入ガードにより除外（解説なし／除外文言を検出）');
      if (Array.isArray(entry?.merged_ids)) {
        for (const midRaw of entry.merged_ids) {
          const mid = Number(midRaw);
          if (Number.isFinite(mid) && mid !== id && rowMap.has(mid) && !accountedIds.has(mid)) {
            accountedIds.add(mid);
            pushGroupOmitted(rowMap.get(mid)!, '誤混入ガードにより除外（解説なし／除外文言を検出）');
          }
        }
      }
      continue;
    }

    accountedIds.add(id);

    // 事前グルーピングで同一動画URLとして束ねた件数を合算
    let mergedCount = (groupMap.get(id) || []).length;
    if (Array.isArray(entry?.merged_ids)) {
      for (const midRaw of entry.merged_ids) {
        const mid = Number(midRaw);
        if (Number.isFinite(mid) && mid !== id && rowMap.has(mid) && !accountedIds.has(mid)) {
          accountedIds.add(mid);
          mergedCount += 1 + (groupMap.get(mid) || []).length;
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

    // SPEC 50 改善（2026-12-25）: facts 由来の対面・時刻リンクと出典メタを機械的に付ける
    const topFacts = selectTopFacts(src);
    const enemyFromAi =
      typeof entry?.enemy_champion === 'string' ? normalizeChampion(entry.enemy_champion) : null;
    const enemyFromFacts = topFacts.find((f) => f.enemy_champion)?.enemy_champion || null;
    const sourceMeta = buildSourceMeta(src);
    const featuredReason =
      priority === 'featured'
        ? factText(entry?.featured_reason) || fallbackFeaturedReason(src, topFacts)
        : null;
    const coreTakeaway = priority === 'featured' ? normalizeCoreTakeaway(entry?.core_takeaway) : null;

    normalizedItems.push({
      id,
      title,
      gist,
      one_liner: oneLiner,
      priority,
      lane: laneFromAi || laneFromRow,
      article_url: buildArticleUrl(id),
      source_url: normalizeSourceUrl(src.source_url),
      champion: champFromRow || champFromAi,
      merged_count: mergedCount,
      featured_reason: featuredReason,
      core_takeaway: coreTakeaway,
      enemy_champion: enemyFromAi || enemyFromFacts,
      evidence_links: buildEvidenceLinks(src, topFacts),
      channel_name: sourceMeta.channel_name,
      published_at: sourceMeta.published_at,
      origin_label: sourceMeta.origin_label,
    });
  }

  const rawOmitted = Array.isArray(raw.omitted) ? raw.omitted : [];
  for (const entry of rawOmitted) {
    const id = Number(entry?.id);
    if (!Number.isFinite(id) || !rowMap.has(id) || accountedIds.has(id)) continue;
    accountedIds.add(id);
    const src = rowMap.get(id)!;
    const reason =
      typeof entry?.reason === 'string' && entry.reason.trim().length > 0
        ? entry.reason.trim()
        : '精査により除外';
    pushGroupOmitted(src, reason);
  }

  // LLM が振り分け漏れした記事があれば安全に除外理由へ計上して total と整合させる
  for (const r of rows) {
    const id = Number(r.id);
    if (!accountedIds.has(id)) {
      accountedIds.add(id);
      pushGroupOmitted(r, 'ダイジェスト生成時に未選出のため省略');
    }
  }

  // featured 上限（最大5本）＋同一チャンピオン重複抑止: 優先度の高い順に残し、超過分は other へ降格する
  const preSorted = sortDigestItems(normalizedItems, rowMap);
  let featuredKept = 0;
  const featuredChamps = new Set<string>();
  for (const item of preSorted) {
    if (item.priority !== 'featured') continue;
    const champKey = item.champion ? item.champion.trim().toLowerCase() : null;
    const isDupChamp = champKey != null && featuredChamps.has(champKey);
    if (featuredKept >= FEATURED_MAX_ITEMS || isDupChamp) {
      item.priority = 'other';
      item.featured_reason = null;
      item.core_takeaway = null;
      continue;
    }
    featuredKept += 1;
    if (champKey != null) featuredChamps.add(champKey);
  }
  const sortedItems = sortDigestItems(preSorted, rowMap);
  const mergedTotal = sortedItems.reduce((sum, item) => sum + item.merged_count, 0);
  const knownOmitted = omittedReasons.filter((reason) => reason.includes('既出')).length;
  const groupedExtraCount = Array.from(groupMap.values()).reduce((sum, list) => sum + list.length, 0);
  const totalCount = rows.length + preOmitted.length + groupedExtraCount;

  return {
    date,
    items: sortedItems,
    meta: {
      total: totalCount,
      delivered: sortedItems.length,
      merged: mergedTotal,
      omitted: omittedReasons.length,
      omitted_reasons: omittedReasons,
      generated_at: generatedAt,
      known_omitted: knownOmitted,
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
    /** 直近14日の配信済み項目（新規性判定用）。省略時は判定なし */
    pastItems?: PastDigestItemSummary[];
  } = {},
): Promise<DailyDigestPayload> {
  const generatedAt = (options.now || new Date()).toISOString();
  const eligibleRows = rows.filter(isDigestEligibleRecord);

  if (eligibleRows.length === 0) {
    return buildEmptyDigestPayload(date, generatedAt);
  }

  const pastItems = options.pastItems || [];
  const { candidates, preOmitted, groupMap } = prepareDigestCandidates(eligibleRows, pastItems);

  if (candidates.length === 0) {
    return {
      date,
      items: [],
      meta: {
        total: eligibleRows.length,
        delivered: 0,
        merged: 0,
        omitted: preOmitted.length,
        omitted_reasons: preOmitted.map((p) => `${(p.row.title || `ID:${p.row.id}`).trim()}: ${p.reason}`),
        generated_at: generatedAt,
        known_omitted: preOmitted.length,
      },
    };
  }

  const prompt = buildDigestPrompt(date, candidates, pastItems, { groupedExtras: groupMap });
  const caller = options.geminiCaller || callGemini;
  const rawText = await caller(prompt, {
    temperature: 0.2,
    maxOutputTokens: 16384,
    responseMimeType: 'application/json',
    timeoutMs: 55000,
  });

  const parsed = parseGeminiDigestJson(rawText);
  return normalizeDigestPayload(date, candidates, parsed, generatedAt, { preOmitted, groupMap });
}
