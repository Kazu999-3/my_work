// 承認滞留解消の判定ポリシー（SPEC 58）。
// 自動アーカイブの対象判定、優先度ソートの合成スコア、複数チャンプ自動分解の
// 対象判定・分解案生成、未特定記事のチャンプ推定を純粋関数で持つ。
// 実行（DB更新・LLM呼び出し）は route.ts 側。ここでは数値根拠のある決定的判定だけを行い、
// 外部通信（ロースター取得等）もしない（チャンプ名の正規化はローカル辞書 CHAMPION_JA のみ）。

import { assessArticleDensity, detectIsShortVideo, extractArticleSummary } from './articleDensity';
import { calculateFreshness } from './patchFreshness';
import { CHAMPION_JA, countChampionMentions, detectChampionsFromText } from './championDetector';
import {
  AUTO_APPROVE_SECOND_PASS_MIN_FACT_COUNT,
  AUTO_APPROVE_SECOND_PASS_MIN_LENGTH,
  evaluateAutoApproveEligibility,
} from './autoApproveFilter';
import { detectOtherGameArticle } from './otherGameFilter';

export const AUTO_ARCHIVED_TAG = '__AUTO_ARCHIVED__';
export const ARCHIVE_REASON_TAGS = {
  triage_skip: '__ARCHIVE_REASON_TRIAGE_SKIP__',
  old_patch: '__ARCHIVE_REASON_OLD_PATCH__',
  // SPEC 63: 別ゲーム（TFT等）。経過日数を問わずアーカイブ対象にする
  other_game: '__ARCHIVE_REASON_OTHER_GAME__',
} as const;
export type ArchiveReason = keyof typeof ARCHIVE_REASON_TAGS;

/** 自動アーカイブの対象になる経過日数の下限（作成からこの日数を超えたもの） */
export const AUTO_ARCHIVE_MIN_AGE_DAYS = 90;

const SUPERSEDED_TAGS = ['__DELETED__', '__SUPERSEDED__', '__DECOMPOSED__'];

export interface ArchiveCandidate {
  id: number;
  title?: string | null;
  content?: string | null;
  raw_content?: string | null;
  tags?: string[] | null;
  is_atomic?: boolean | null;
  source_url?: string | null;
  analysis_meta?: any;
  created_at?: string | null;
}

export interface ArchiveDecision {
  eligible: boolean;
  /** 対象になった理由（eligible のとき1つ以上） */
  reasons: ArchiveReason[];
  /** 対象外の理由キー（skippedReasons 集計用） */
  skipReason?: string;
  ageDays: number;
}

export function ageDaysFrom(createdAt: string | null | undefined, now: Date = new Date()): number {
  if (!createdAt) return 0;
  const t = new Date(createdAt).getTime();
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((now.getTime() - t) / (24 * 3600 * 1000)));
}

/**
 * 自動アーカイブ対象の判定（SPEC 58 §3.4）。
 * 対象: 作成から90日超 かつ（triage=skip または 旧パッチ）。
 * 分割知見（is_atomic）・削除/旧版/分解済みタグ・アーカイブ済みは対象外。
 * 再解析進行中・再解析版のある元記事の除外は route.ts 側で行う（DB状態が要るため）。
 */
export function evaluateAutoArchiveEligibility(
  row: ArchiveCandidate | null | undefined,
  options: { now?: Date; minAgeDays?: number; currentCalendarPatch?: string } = {}
): ArchiveDecision {
  const now = options.now ?? new Date();
  if (!row) return { eligible: false, reasons: [], skipReason: 'empty_row', ageDays: 0 };
  const ageDays = ageDaysFrom(row.created_at, now);
  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => SUPERSEDED_TAGS.includes(t))) {
    return { eligible: false, reasons: [], skipReason: 'superseded_or_deleted', ageDays };
  }
  if (tags.includes(AUTO_ARCHIVED_TAG)) {
    return { eligible: false, reasons: [], skipReason: 'already_archived', ageDays };
  }
  if (row.is_atomic) {
    return { eligible: false, reasons: [], skipReason: 'atomic_item', ageDays };
  }
  // SPEC 63: 別ゲーム（TFT等）は LoL 知見として使えないことが確定しているため、
  // 90日待ちにせず即アーカイブ対象にする（既存 pending の掃除経路）
  if (detectOtherGameArticle(row)) {
    return { eligible: true, reasons: ['other_game'], ageDays };
  }
  const minAgeDays = typeof options.minAgeDays === 'number' ? options.minAgeDays : AUTO_ARCHIVE_MIN_AGE_DAYS;
  if (ageDays <= minAgeDays) {
    return { eligible: false, reasons: [], skipReason: 'not_old_enough', ageDays };
  }

  const body = row.content || row.raw_content || '';
  const isShort = detectIsShortVideo({
    source_url: row.source_url,
    tags: row.tags,
    title: row.title,
    analysis_meta: row.analysis_meta,
  });
  const density = assessArticleDensity(body, row.analysis_meta, { isShort, isAtomic: !!row.is_atomic });
  const freshness = calculateFreshness(row.title || '', body, row.created_at, options.currentCalendarPatch);

  const reasons: ArchiveReason[] = [];
  if (density.triage === 'skip') reasons.push('triage_skip');
  if (freshness.isOldPatch) reasons.push('old_patch');
  if (reasons.length === 0) {
    return { eligible: false, reasons: [], skipReason: 'no_archive_reason', ageDays };
  }
  return { eligible: true, reasons, ageDays };
}

/**
 * 優先度ソート（GET sort=priority、SPEC 58 §3.5）の合成スコア。大きいほど先に見る。
 * triage（approve 300 / check 150 / skip 0）＞ 鮮度（fresh 100 / moderate 50 / stale 0）
 * ＞ 経過日数（上限40。同条件では古いものを先にし、上位軸を逆転させない）。
 */
export function computeReviewPriority(input: {
  triage?: 'approve' | 'check' | 'skip' | null;
  freshness?: 'fresh' | 'moderate' | 'stale' | null;
  created_at?: string | null;
  now?: Date;
}): number {
  const triageScore = input.triage === 'approve' ? 300 : input.triage === 'check' ? 150 : 0;
  const freshnessScore = input.freshness === 'fresh' ? 100 : input.freshness === 'moderate' ? 50 : 0;
  const ageScore = Math.min(ageDaysFrom(input.created_at, input.now ?? new Date()), 40);
  return triageScore + freshnessScore + ageScore;
}

/** 一括自動分解で保存した子知見・親記事に付ける監査タグ（SPEC 58 §3.6） */
export const AUTO_DECOMPOSED_TAG = '__AUTO_DECOMPOSED__';
/** auto_decompose 実行1リクエストの上限件数（1件＝LLM 1回、実行時間上限のため） */
export const AUTO_DECOMPOSE_MAX_BATCH = 5;
/** 未特定推定で本文言及を数える範囲（文字数上限） */
export const UNKNOWN_ESTIMATE_BODY_LIMIT = 20000;

const MULTI_CHAMPION_TAGS = ['複数チャンピオン', 'ティアリスト'];
const INVALID_CHAMPION_VALUES = new Set(['', 'UNKNOWN', 'NONE', 'NULL', 'なし', '未設定', '全般', '共通', '未指定']);

/** 日本語名・表記ゆれからチャンピオンIDを引くための逆引き（ローカル辞書のみ） */
const CHAMPION_ID_BY_JA = new Map<string, string>(
  Object.entries(CHAMPION_JA).map(([id, info]) => [info.ja, id])
);

export interface DecomposeCandidateRow extends ArchiveCandidate {
  champion?: string | null;
}

export type DecomposeChampionSource = 'column' | 'title_summary' | 'facts';

export interface DecomposeChampionCandidate {
  /** チャンピオン英語ID（辞書で解決できない欄指定は原文のまま） */
  id: string;
  nameJa: string;
  /** 抽出事実の主語になった件数 */
  factCount: number;
  sources: DecomposeChampionSource[];
}

export interface AutoDecomposePlan {
  eligible: boolean;
  /** 対象になったパス。1=800字以上 / 2=400字以上＋事実8件以上（オートパスと同水準） */
  pass?: 1 | 2;
  /** 対象外の理由キー（skippedReasons 集計用） */
  skipReason?: string;
  /** GET 一覧と同じ複数チャンプ信号に当たるか */
  isMultiChampion: boolean;
  /** 分解案: どのチャンプへ分解するか（根拠付き）。対象外でも特定できた分は入る */
  champions: DecomposeChampionCandidate[];
  bodyLength: number;
}

export interface AutoDecomposeOptions {
  minLength?: number;
  excludeOldPatch?: boolean;
  currentCalendarPatch?: string;
}

function splitChampionColumn(champion: string | null | undefined): string[] {
  return String(champion || '')
    .split(/[,、/|]+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function isInvalidChampionColumn(champion: string | null | undefined): boolean {
  return INVALID_CHAMPION_VALUES.has(String(champion || '').trim().toUpperCase());
}

/** 欄指定の1要素を {id, nameJa} に正規化する。辞書に無ければ原文をそのまま使う */
function normalizeColumnChampion(part: string): { id: string; nameJa: string } {
  if (CHAMPION_JA[part]) return { id: part, nameJa: CHAMPION_JA[part].ja };
  const byJa = CHAMPION_ID_BY_JA.get(part);
  if (byJa) return { id: byJa, nameJa: part };
  const byIdCase = Object.keys(CHAMPION_JA).find((id) => id.toLowerCase() === part.toLowerCase());
  if (byIdCase) return { id: byIdCase, nameJa: CHAMPION_JA[byIdCase].ja };
  return { id: part, nameJa: part };
}

/** 抽出事実の主語チャンプを集計する（対面 enemy_champion は分解先に含めない） */
function countFactSubjectChampions(row: DecomposeCandidateRow): Map<string, { nameJa: string; count: number }> {
  const counts = new Map<string, { nameJa: string; count: number }>();
  const facts = Array.isArray(row.analysis_meta?.facts) ? row.analysis_meta.facts : [];
  for (const fact of facts) {
    const subject = typeof fact?.subject_champion === 'string' ? fact.subject_champion.trim() : '';
    if (!subject || isInvalidChampionColumn(subject)) continue;
    const detected = detectChampionsFromText(subject).main;
    const normalized = detected
      ? { id: detected.id, nameJa: detected.nameJa }
      : normalizeColumnChampion(subject);
    const entry = counts.get(normalized.id);
    if (entry) entry.count++;
    else counts.set(normalized.id, { nameJa: normalized.nameJa, count: 1 });
  }
  return counts;
}

/**
 * 分解先チャンプ候補を3源泉（champion欄／タイトル＋要約検出／抽出事実の主語）から統合する。
 * 本文全文の言及は使わない（対面・言及だけのチャンプ混入を防ぐ。SPEC 58 §3.6）。
 */
function collectDecomposeChampions(
  row: DecomposeCandidateRow,
  detection: ReturnType<typeof detectChampionsFromText>
): DecomposeChampionCandidate[] {
  const byId = new Map<string, DecomposeChampionCandidate & { order: number }>();
  let order = 0;
  const add = (id: string, nameJa: string, source: DecomposeChampionSource, factCount = 0) => {
    const entry = byId.get(id);
    if (entry) {
      if (!entry.sources.includes(source)) entry.sources.push(source);
      entry.factCount += factCount;
    } else {
      byId.set(id, { id, nameJa, factCount, sources: [source], order: order++ });
    }
  };

  for (const part of splitChampionColumn(row.champion)) {
    if (isInvalidChampionColumn(part)) continue;
    const normalized = normalizeColumnChampion(part);
    add(normalized.id, normalized.nameJa, 'column');
  }
  for (const champ of detection.allChampions || []) {
    add(champ.id, champ.nameJa, 'title_summary');
  }
  for (const [id, info] of countFactSubjectChampions(row)) {
    add(id, info.nameJa, 'facts', info.count);
  }

  // 事実件数の多い順（同数は欄指定→検出→事実の登場順）
  return Array.from(byId.values())
    .sort((a, b) => b.factCount - a.factCount || a.order - b.order)
    .map(({ id, nameJa, factCount, sources }) => ({ id, nameJa, factCount, sources }));
}

/** GET 一覧と同じ複数チャンプ信号（画面の分類と一括対象を一致させる） */
function hasMultiChampionSignal(
  row: DecomposeCandidateRow,
  detection: ReturnType<typeof detectChampionsFromText>
): boolean {
  if (row.is_atomic) return false;
  const tags = Array.isArray(row.tags) ? row.tags : [];
  return (
    tags.some((t) => MULTI_CHAMPION_TAGS.includes(t)) ||
    splitChampionColumn(row.champion).filter((p) => !isInvalidChampionColumn(p)).length > 1 ||
    !!detection.isMultiChampion ||
    !!row.analysis_meta?.is_multi_champion
  );
}

/**
 * 複数チャンプ自動分解の対象判定＋分解案（SPEC 58 §3.6）。
 * 対象: 複数チャンプ信号があり、品質ゲート（triage≠skip・thinでない・
 * 第一パス800字以上または第二パス400字以上＋事実8件以上・旧パッチでない）を満たし、
 * 分解先チャンプを2体以上特定できる記事。
 * 再解析進行中・再解析版のある元記事の除外は route.ts 側で行う（DB状態が要るため）。
 */
export function planAutoDecompose(
  row: DecomposeCandidateRow | null | undefined,
  options: AutoDecomposeOptions = {}
): AutoDecomposePlan {
  if (!row) {
    return { eligible: false, skipReason: 'empty_row', isMultiChampion: false, champions: [], bodyLength: 0 };
  }
  const body = (row.content || row.raw_content || '').trim();
  const summary = extractArticleSummary(row.content || row.raw_content || '');
  const detection = detectChampionsFromText(row.title || '', summary);
  const isMultiChampion = hasMultiChampionSignal(row, detection);
  const champions = collectDecomposeChampions(row, detection);
  const base = { isMultiChampion, champions, bodyLength: body.length };

  const tags = Array.isArray(row.tags) ? row.tags : [];
  if (tags.some((t) => SUPERSEDED_TAGS.includes(t))) {
    return { ...base, eligible: false, skipReason: 'superseded_or_deleted' };
  }
  if (tags.includes(AUTO_ARCHIVED_TAG)) {
    return { ...base, eligible: false, skipReason: 'already_archived' };
  }
  if (row.is_atomic) {
    return { ...base, eligible: false, skipReason: 'atomic_item' };
  }
  // SPEC 63: 別ゲーム（TFT等）はチャンプ名が共通でも分解・統合しない
  if (detectOtherGameArticle(row)) {
    return { ...base, eligible: false, skipReason: 'other_game' };
  }
  if (!isMultiChampion) {
    return { ...base, eligible: false, skipReason: 'not_multi_champion' };
  }

  const density = assessArticleDensity(body, row.analysis_meta);
  if (density.triage === 'skip') {
    return { ...base, eligible: false, skipReason: 'triage_skip' };
  }
  if (density.level === 'thin') {
    return { ...base, eligible: false, skipReason: 'thin_density' };
  }
  const minLength = typeof options.minLength === 'number' ? Math.max(300, options.minLength) : 800;
  let pass: 1 | 2;
  if (body.length >= minLength) {
    pass = 1;
  } else if (
    body.length >= AUTO_APPROVE_SECOND_PASS_MIN_LENGTH &&
    density.factCount !== null &&
    density.factCount >= AUTO_APPROVE_SECOND_PASS_MIN_FACT_COUNT
  ) {
    pass = 2;
  } else {
    return { ...base, eligible: false, skipReason: 'too_short' };
  }
  if (options.excludeOldPatch !== false) {
    const freshness = calculateFreshness(row.title || '', body, row.created_at, options.currentCalendarPatch);
    if (freshness.isOldPatch) {
      return { ...base, eligible: false, skipReason: 'old_patch' };
    }
  }
  if (champions.length < 2) {
    return { ...base, eligible: false, skipReason: 'multi_champions_unidentified' };
  }
  return { ...base, eligible: true, pass };
}

export type UnknownChampionClassification = 'single_candidate' | 'multi_candidate' | 'unidentified';

export interface UnknownChampionCandidate {
  id: string;
  nameJa: string;
  /** 抽出事実の主語になった件数 */
  factCount: number;
  /** 本文全文での言及回数 */
  mentionCount: number;
}

export interface UnknownChampionEstimate {
  /** GET 一覧の「チャンプ未定」に当たるか（複数でなく、欄もタイトル＋要約検出も特定不可） */
  isUnknown: boolean;
  classification?: UnknownChampionClassification;
  candidates: UnknownChampionCandidate[];
  /** 1体推定のとき、そのチャンプでオートパス品質条件を満たすか（将来の対象化判断用） */
  autoPassReady?: boolean;
}

/**
 * 未特定記事のチャンプ推定（SPEC 58 §3.6、dryRun 表示のみ・実行対象にはしない）。
 * 材料は抽出事実の主語集計と本文全文の言及回数。決定的ルールで
 * 1体推定／複数候補／推定不可に分類する。
 */
export function estimateUnknownChampion(
  row: DecomposeCandidateRow | null | undefined,
  options: AutoDecomposeOptions = {}
): UnknownChampionEstimate {
  if (!row) return { isUnknown: false, candidates: [] };
  const summary = extractArticleSummary(row.content || row.raw_content || '');
  const detection = detectChampionsFromText(row.title || '', summary);
  const isUnknown =
    !hasMultiChampionSignal(row, detection) &&
    isInvalidChampionColumn(row.champion) &&
    (detection.allChampions || []).length === 0;
  if (!isUnknown) return { isUnknown: false, candidates: [] };

  const factCounts = countFactSubjectChampions(row);
  const body = (row.content || row.raw_content || '').slice(0, UNKNOWN_ESTIMATE_BODY_LIMIT);
  const mentionCounts = new Map(countChampionMentions(body).map((m) => [m.id, m]));

  const byId = new Map<string, UnknownChampionCandidate>();
  for (const [id, info] of factCounts) {
    byId.set(id, { id, nameJa: info.nameJa, factCount: info.count, mentionCount: mentionCounts.get(id)?.count || 0 });
  }
  for (const mention of mentionCounts.values()) {
    if (!byId.has(mention.id)) {
      byId.set(mention.id, { id: mention.id, nameJa: mention.nameJa, factCount: 0, mentionCount: mention.count });
    }
  }
  // 主語事実を言及より重く見る（対面言及の混入を順位で抑える）
  const candidates = Array.from(byId.values()).sort(
    (a, b) => b.factCount - a.factCount || b.mentionCount - a.mentionCount
  );

  const totalFacts = candidates.reduce((sum, c) => sum + c.factCount, 0);
  const totalMentions = candidates.reduce((sum, c) => sum + c.mentionCount, 0);
  const topByFacts = [...candidates].sort((a, b) => b.factCount - a.factCount)[0];
  const topByMentions = [...candidates].sort((a, b) => b.mentionCount - a.mentionCount)[0];

  let classification: UnknownChampionClassification = 'unidentified';
  let singleCandidate: UnknownChampionCandidate | undefined;
  if (topByFacts && totalFacts >= 3 && topByFacts.factCount / totalFacts >= 0.6) {
    classification = 'single_candidate';
    singleCandidate = topByFacts;
  } else if (
    topByMentions &&
    totalMentions >= 5 &&
    topByMentions.mentionCount >= 3 &&
    topByMentions.mentionCount / totalMentions >= 0.5
  ) {
    classification = 'single_candidate';
    singleCandidate = topByMentions;
  } else if (
    candidates.filter((c) => c.factCount >= 2).length >= 2 ||
    candidates.filter((c) => c.mentionCount >= 3).length >= 2
  ) {
    classification = 'multi_candidate';
  }

  const autoPassReady = singleCandidate
    ? evaluateAutoApproveEligibility(row, singleCandidate.id, {
        minLength: options.minLength,
        excludeOldPatch: options.excludeOldPatch,
        currentCalendarPatch: options.currentCalendarPatch,
      }).eligible
    : undefined;

  return { isUnknown: true, classification, candidates: candidates.slice(0, 5), autoPassReady };
}
